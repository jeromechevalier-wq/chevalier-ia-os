-- 250 : UNE FACTURE REJETÉE LIBÈRE TOUJOURS SON NUMÉRO, ET JAMAIS DEUX COPIES QUI COMPTENT APRÈS UN REJET (migration 250). Données INVENTÉES seulement (espaces espace-a et
-- espace-b, adresses en exemple.fr, « Fournisseur Libre », factures à 100 €). Chaque message commence par le numéro du point : 1 (libéré au rejet), 2 (l'autre copie compte),
-- 3 (annuler le rejet refusé), 4 (annuler le rejet permis), 5 (jamais deux copies), 6 (les rejetées d'avant), 7 (droits, espaces, rejeu, retour arrière), 8 (parties risquées), 9 (« Oui, c'est la même facture »).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

reset role;
select pg_temp.entrer('espace-a', 'migration');
-- Ce fichier prouve 250 SEULE : 251 (qui change la règle des supprimées, preuve dans tests/251) est retirée ici, puis remise à la fin.
\ir ../scripts/251-revenir.sql
\ir ../migrations/250_rejetee_libere_numero.sql
\ir ../migrations/250_rejetee_libere_numero.sql
\ir aides.inc

create temp table p250 (nom text primary key, id uuid);
grant select, insert, update on p250 to public;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p250 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p250 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7250001' else '7250002' end)
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- fa(nom, numéro) : une facture « à valider » lue par le robot, avec sa clé (SIREN + numéro) et une ligne de 100 €. Numéro nul : lue sans SIREN ni numéro, donc sans clé.
create or replace function pg_temp.fa(p_nom text, p_numero text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Libre', p_numero, current_date - 3, 100, 0, 100,
          case when p_numero is null then '{}'::jsonb else jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) end)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-250', 'designation', 'Ciment 250', 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', 10, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- scan(facture, numéro) : une lecture de plus, rattachée à CETTE facture (elle dit maintenant ce numéro).
create or replace function pg_temp.scan(p_f uuid, p_numero text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, source_nom, source_ref, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (p_f, 'depot', gen_random_uuid()::text, 'Fournisseur Libre', p_numero, current_date - 3, 100, 0, 100,
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())));
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
create or replace function pg_temp.accepter(p_f uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), null, null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select statut::text from public.factures where id = p_f $$;
create or replace function pg_temp.rejeter(p_f uuid, p_original uuid default null, p_motif text default 'doublon') returns jsonb language sql as $$
  select public.rejeter_facture(p_f, p_motif, case when p_motif = 'doublon' then null else 'Essai de rejet' end, p_original, pg_temp.statut(p_f), current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.annuler(p_f uuid) returns jsonb language sql as $$
  select public.annuler_rejet_facture(p_f, 'Rejet fait par erreur', current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.cle(p_f uuid) returns text language sql as $$ select coalesce(numero_normalise, '-') from public.factures_identite where id = p_f $$;
create or replace function pg_temp.traces(p_f uuid) returns text language sql as $$
  select coalesce(string_agg(j.qui || ' : ' || (j.apres ->> 'quoi') || ' : ' || coalesce(j.avant ->> 'numero_normalise', '-') || ' > ' || coalesce(j.apres ->> 'numero_normalise', '-'), ' | ' order by j.id), '-')
    from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = p_f and j.apres ->> 'quoi' like 'clé du numéro%'
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, un fournisseur, une agence
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_espace()), null, 'Fournisseur Libre', 'Agence Libre', 'Ville', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG', x.agence_id);
  end loop;
end $$;
select pg_temp.devant('espace-a');

-- lue_sans_siren(nom, numéro) : une copie que le robot a lue sans SIREN : pas de clé, et son fournisseur n'est posé qu'au comptage.
create or replace function pg_temp.lue_sans_siren(p_nom text, p_numero text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Libre', p_numero, current_date - 3, 100, 0, 100, jsonb_build_object('numero', p_numero))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.nb_dec(p_f uuid) returns int language sql as $$ select count(*)::int from public.factures_decisions where facture_id = p_f $$;
grant execute on function pg_temp.lue_sans_siren(text, text), pg_temp.nb_dec(uuid) to public;

-- ------------------------------------------------------------------ 1 et 2 : rejetée comme doublon alors que personne ne réclame encore son numéro
do $$
declare a uuid := pg_temp.fa('1-a', 'L-10'); b uuid;
begin
  perform pg_temp.rejeter(a);
  perform pg_temp.egal(pg_temp.cle(a), '-', '1 : la facture rejetée libère son numéro');
  perform pg_temp.egal((select numero from public.factures where id = a), 'L-10', '1 : le numéro affiché ne change pas');
  perform pg_temp.egal(pg_temp.traces(a), 'personne1@exemple.fr : clé du numéro libérée par le rejet : L-10 > -', '1 : une trace, au nom de la personne du rejet');
  b := pg_temp.fa('1-b', 'L-10');
  perform pg_temp.egal((b <> a)::text || '/' || pg_temp.cle(b), 'true/L-10', '2 : un nouveau dépôt fait une fiche neuve, avec le numéro');
  perform pg_temp.accepter(b);
  perform pg_temp.egal(pg_temp.statut(b), 'acceptee', '2 : l''autre copie compte');
end $$;
-- 2 : le cas signalé : la copie lue sans SIREN ne réclamait rien au moment du rejet ; elle compte quand même.
do $$
declare a uuid := pg_temp.fa('2-a', 'L-20'); b uuid := pg_temp.lue_sans_siren('2-b', 'L-20');
begin
  perform pg_temp.rejeter(a, b);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.accepter(%L)', b)), 'ok', '2 : la copie lue sans SIREN compte (aucun refus « porte déjà ce numéro »)');
  perform pg_temp.egal(pg_temp.statut(b), 'acceptee', '2 : elle compte');
end $$;

-- ------------------------------------------------------------------ 3 et 4 : annuler le rejet
do $$
declare a uuid := pg_temp.id('2-a'); b uuid := pg_temp.id('2-b'); n int;
begin
  n := pg_temp.nb_dec(a);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.annuler(%L)', a)), 'rejet_annule_doublon', '3 : une autre copie compte : annuler le rejet est refusé, avec son code');
  perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.nb_dec(a) || '/' || pg_temp.cle(a), 'refusee/' || n || '/-', '3 : rien n''est écrit, le rejet reste');
  perform pg_temp.rejeter(b);
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'a_traiter', '4 : l''autre copie rejetée : annuler le rejet passe');
  perform pg_temp.egal(pg_temp.cle(a), 'L-20', '4 : la fiche reprend son numéro');
end $$;

-- 1 : « Supprimer » (206) n'est pas un refus de doublon : la fiche cachée garde sa clé, comme avant.
do $$
declare a uuid := pg_temp.fa('1-sup', 'L-15');
begin
  perform public.supprimer_facture(a, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(public.statut_de_facture(a)::text || '/' || pg_temp.cle(a), 'refusee/L-15', '1 : supprimée : elle garde sa clé');
end $$;

-- ------------------------------------------------------------------ 5 : jamais deux copies qui comptent
-- La facture avait son agence, l'autre copie (pas encore comptée) a pris le numéro : l'annulation passe, la seconde des deux ne peut plus compter.
do $$
declare a uuid := pg_temp.fa('5-a', 'L-50'); b uuid;
begin
  perform pg_temp.accepter(a);
  perform pg_temp.rejeter(a);
  b := pg_temp.fa('5-b', 'L-50');
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'acceptee', '5 : personne d''autre ne compte : l''annulation passe');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.accepter(%L)', b)), 'doublon_meme_numero', '5 : la seconde copie ne peut pas compter');
  perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.statut(b), 'acceptee/a_valider', '5 : une seule compte');
end $$;
-- Par la réouverture (autre façon d'annuler un refus) : la facture rouverte ne compte pas à côté de l'autre.
do $$
declare a uuid := pg_temp.fa('5-c', 'L-51'); b uuid;
begin
  perform pg_temp.rejeter(a);
  b := pg_temp.fa('5-d', 'L-51');
  perform pg_temp.accepter(b);
  perform public.rouvrir_facture(a, 'Refus fait par erreur', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.accepter(%L)', a)), 'doublon_meme_numero', '5 : rouverte, elle ne compte pas à côté de l''autre');
  perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.statut(b), 'a_valider/acceptee', '5 : une seule compte');
end $$;
-- Deux espaces : la copie qui compte dans l'autre espace ne bloque rien ici.
do $$
declare a uuid; b uuid;
begin
  a := pg_temp.fa('7-esp', 'L-70');
  perform pg_temp.rejeter(a);
  perform pg_temp.devant('espace-b');
  b := pg_temp.fa('7-esp', 'L-70');
  perform pg_temp.accepter(b);
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'a_traiter', '7 : une facture d''un autre espace ne bloque rien');
end $$;

-- ------------------------------------------------------------------ 8 : les parties risquées
-- « Remettre » une facture supprimée qui a gardé son numéro, quand une autre copie compte : refusé, elle reste supprimée.
do $$
declare a uuid := pg_temp.fa('8-a', 'L-80'); b uuid := pg_temp.fa('8-b', 'L-80X');
begin
  perform public.supprimer_facture(a, null, current_setting('app.utilisateur'));
  perform pg_temp.accepter(b);
  perform public.corriger_champ(b, 'numero', 'L-80');   -- même numéro affiché, ancienne clé (143) : elle compte à côté de la supprimée
  perform pg_temp.egal(pg_temp.detail_de(format('select public.remettre_facture(%L, %L)', a, current_setting('app.utilisateur'))), 'rejet_annule_doublon', '8 : remettre à côté d''une copie qui compte : refusé');
  perform pg_temp.egal(public.statut_de_facture(a)::text || '/' || (select count(*) from public.v_achats_supprimes where facture_id = a), 'refusee/1', '8 : elle reste supprimée');
end $$;
-- La fiche qui réclame la clé ne la prend pas (son numéro affiché est un autre) : la rejetée la libère quand même.
do $$ begin perform pg_temp.fa('8-c', 'L-81'); perform pg_temp.fa('8-d', 'L-82'); perform pg_temp.accepter(pg_temp.id('8-d')); end $$;
do $$ begin perform pg_temp.scan(pg_temp.id('8-d'), 'L-81'); end $$;
do $$ begin
  perform pg_temp.rejeter(pg_temp.id('8-c'));
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('8-c')) || '/' || pg_temp.cle(pg_temp.id('8-d')), '-/L-82', '8 : clé non prise par l''autre : libérée ; l''autre garde la sienne');
end $$;
-- Une panne de la libération ne fait jamais échouer le rejet ; un interblocage n'est jamais avalé (transactions annulées).
do $$ begin perform pg_temp.fa('8-e', 'L-83'); end $$;
reset role;
begin;
create or replace function public.liberer_numero_rejetee(p_facture_id uuid, p_qui text, p_qui_id uuid default null) returns boolean language plpgsql as $$ begin raise exception 'panne d''essai' using errcode = '22012'; end $$;
set role porte;
select pg_temp.devant('espace-a');
set local client_min_messages = error;
do $$ begin
  perform pg_temp.egal(pg_temp.rejeter(pg_temp.id('8-e')) ->> 'statut', 'refusee', '8 : panne : le rejet est gardé');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('8-e')), 'L-83', '8 : panne : la clé reste où elle était');
end $$;
rollback;
begin;
create or replace function public.liberer_numero_rejetee(p_facture_id uuid, p_qui text, p_qui_id uuid default null) returns boolean language plpgsql as $$ begin raise exception 'interblocage d''essai' using errcode = '40P01'; end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.rejeter(%L)', pg_temp.id('8-e'))), 'sqlstate:40P01', '8 : interblocage rendu tel quel');
end $$;
rollback;
-- Le comptage de l'écran (factures_compter, interrupteur allumé dans une transaction annulée) rend le refus nommé, sans rien écrire.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
begin;
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare a uuid := pg_temp.fa('8-f', 'L-84'); b uuid; r jsonb;
begin
  perform pg_temp.accepter(a);
  perform pg_temp.rejeter(a);
  b := pg_temp.fa('8-g', 'L-84');
  perform pg_temp.annuler(a);
  r := public.factures_compter(b, pg_temp.id('AG'), current_setting('app.utilisateur'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/doublon_meme_numero', '8 : factures_compter : refus nommé, aucune erreur brute');
  perform pg_temp.egal(pg_temp.statut(b) || '/' || pg_temp.nb_dec(b), 'a_valider/0', '8 : rien n''est écrit');
end $$;
rollback;
set role porte;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 9 : « Oui, c'est la même facture » : la saisie prend le numéro du PDF, qu'elle compte ou non
create or replace function pg_temp.rattacher(p_nom text, p_numero text, p_compte boolean, p_ttc numeric) returns void language plpgsql as $$
declare m uuid; a uuid; v_four uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_ref text := gen_random_uuid()::text || '/' || gen_random_uuid()::text;
begin
  select e.fournisseur_id into v_four from public.etablissements_fournisseur e where e.id = pg_temp.id('AG');
  m := (public.factures_saisir_main(v_four, p_ttc, current_date - 3, null, p_ttc) ->> 'facture_id')::uuid;
  if p_compte then perform pg_temp.accepter(m); end if;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  values ('courriel:courrier', v_ref, 'courrier/' || v_ref, 'essai.pdf', 'lecture non branchée') returning facture_id into a;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, source_nom, source_ref, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (a, 'depot', gen_random_uuid()::text, 'Fournisseur Libre', p_numero, current_date - 3, p_ttc, 0, p_ttc,
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())));
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.garder(p_nom || '-m', m); perform pg_temp.garder(p_nom || '-a', a);
end $$;
grant execute on function pg_temp.rattacher(text, text, boolean, numeric) to public;
do $$
declare m uuid; a uuid; b uuid; c record;
begin
  perform public.regler_lecture_factures_moteur('notre_code', current_setting('app.utilisateur'));
  for c in select * from (values ('9-compte', 'L-90', true, 9100), ('9-traiter', 'L-91', false, 9200)) as x(nom, numero, compte, ttc) loop
    perform pg_temp.rattacher(c.nom, c.numero, c.compte, c.ttc);
    m := pg_temp.id(c.nom || '-m'); a := pg_temp.id(c.nom || '-a');
    perform pg_temp.egal(pg_temp.cle(m) || '/' || pg_temp.cle(a), '-/' || c.numero, '9 : ' || c.nom || ' : avant');
    perform public.factures_confirmer_meme(m, a);
    perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), case when c.compte then 'acceptee' else 'a_valider' end || '/refusee', '9 : ' || c.nom || ' : la copie reçue est rejetée');
    perform pg_temp.egal(pg_temp.cle(m) || '/' || pg_temp.cle(a), c.numero || '/-', '9 : ' || c.nom || ' : la saisie a pris le numéro du PDF');
    perform pg_temp.egal(pg_temp.traces(a) || ' | ' || pg_temp.traces(m), 'personne1@exemple.fr : clé du numéro donnée à la facture saisie à la main : ' || c.numero || ' > - | personne1@exemple.fr : clé du numéro reçue d''une facture rejetée : - > ' || c.numero, '9 : ' || c.nom || ' : une trace sur chaque fiche');
  end loop;
  -- La saisie qui compte : une autre copie du même numéro ne peut pas compter, le rejet de la reçue ne s'annule pas (le numéro n'est pourtant pas encore affiché sur la saisie).
  m := pg_temp.id('9-compte-m'); a := pg_temp.id('9-compte-a');
  perform pg_temp.egal((select numero from public.factures where id = m), null, '9 : le numéro ne s''affiche qu''à la lecture du PDF');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.annuler(%L)', a)), 'rejet_annule_doublon', '9 : après un « Oui », annuler le rejet referait un doublon : refusé');
  perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.cle(m), 'refusee/L-90', '9 : rien n''a bougé');
  b := pg_temp.lue_sans_siren('9-b', 'L-90');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.accepter(%L)', b)) <> 'ok', true, '9 : une autre copie du même numéro ne compte pas');
  -- La saisie rejetée : le rejet de la reçue s'annule, elle reprend son numéro ; elle compte : le rejet de la saisie reste.
  perform pg_temp.rejeter(m, null, 'erreur');
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'a_traiter', '9 : la saisie rejetée : l''annulation passe');
  perform pg_temp.egal(pg_temp.cle(m) || '/' || pg_temp.cle(a), '-/L-90', '9 : la reçue a repris son numéro');
  perform pg_temp.accepter(a);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.annuler(%L)', m)), 'rejet_annule_doublon', '9 : dans l''autre sens aussi');
  -- « Ce sont deux factures différentes » : la saisie rend le numéro, la reçue le reprend.
  m := pg_temp.id('9-traiter-m'); a := pg_temp.id('9-traiter-a');
  perform public.factures_defaire_meme(m, a);
  perform pg_temp.egal(pg_temp.cle(m) || '/' || pg_temp.cle(a) || '/' || pg_temp.statut(a), '-/L-91/a_valider', '9 : deux factures différentes : chacune son numéro');
end $$;

-- ------------------------------------------------------------------ 6 : les factures rejetées avant 250
reset role;
alter table public.factures_decisions disable trigger zx_cle_numero;
set role porte;
select pg_temp.devant('espace-a');
do $$ begin perform pg_temp.rejeter(pg_temp.fa('6-a', 'L-60')); perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-a')), 'L-60', '6 : départ : rejetée d''avant, elle garde son numéro'); end $$;
-- Une supprimée, et une rejetée d'avant supprimée ensuite : ni l'une ni l'autre ne perd son numéro.
do $$ begin
  perform public.supprimer_facture(pg_temp.fa('6-s', 'L-61'), null, current_setting('app.utilisateur'));
  perform pg_temp.rejeter(pg_temp.fa('6-t', 'L-62'));
  perform public.supprimer_facture(pg_temp.id('6-t'), null, current_setting('app.utilisateur'));
end $$;
reset role;
alter table public.factures_decisions enable trigger zx_cle_numero;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare v_essai jsonb; v_fait jsonb;
begin
  v_essai := public.liberer_numeros_rejetees(true);
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-a')), 'L-60', '6 : l''essai n''écrit rien');
  v_fait := public.liberer_numeros_rejetees(false);
  perform pg_temp.egal(v_fait - 'essai', v_essai - 'essai', '6 : l''essai et l''écriture rendent les mêmes nombres');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-a')), '-', '6 : le numéro est libéré');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-s')) || '/' || pg_temp.cle(pg_temp.id('6-t')), 'L-61/L-62', '6 : les supprimées gardent leur numéro');
  perform pg_temp.egal((v_fait ->> 'supprimees_gardees')::int >= 2, true, '6 : elles sont comptées à part');
  v_fait := public.liberer_numeros_rejetees(false);
  perform pg_temp.egal((v_fait ->> 'cles_rendues') || '/' || (v_fait ->> 'numeros_liberes'), '0/0', '6 : second passage : 0');
end $$;
\o /dev/null
\set espace espace-a
\ir ../scripts/250-rattrapage.sql
\set ecrire oui
\ir ../scripts/250-rattrapage.sql
\o

-- ------------------------------------------------------------------ 7 : droits, retour arrière
do $$
declare f text;
begin
  foreach f in array array['liberer_numeros_rejetees(boolean)', 'factures_decisions_pas_deux_copies()', 'factures_decisions_cle_numero()'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), false, '7 : la porte n''appelle pas ' || f);
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.liberer_numero_rejetee(uuid, text, uuid)', 'execute'), true, '7 : la porte libère au rejet');
end $$;
\ir ../scripts/250-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.donner_numero_a_la_saisie(uuid, text, uuid)') is null, true, '7 : retour arrière : ni celle du « Oui »');
  perform pg_temp.egal(to_regprocedure('public.liberer_numero_rejetee(uuid, text, uuid)') is null, true, '7 : retour arrière : la fonction n''est plus là');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'zy_pas_deux_copies'), 0, '7 : retour arrière : le déclencheur non plus');
end $$;
\ir ../migrations/250_rejetee_libere_numero.sql
\ir ../migrations/251_supprimer_seulement_rejetee.sql
