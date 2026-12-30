-- 251 : ON NE SUPPRIME QU'UNE FACTURE REJETÉE, ET UNE SUPPRIMÉE NE GARDE PLUS SON NUMÉRO (migration 251). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses en
-- exemple.fr, « Fournisseur Libre », factures à 100 €). Chaque message commence par le numéro du point : 1 (supprimer : rejetée seulement), 2 (même règle par l'assistant), 3 (le numéro est libre),
-- 4 (remettre), 5 (les supprimées d'avant), 6 (rien n'est effacé), 7 (droits, espaces, rejeu, retour arrière).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/251_supprimer_seulement_rejetee.sql
\ir ../migrations/251_supprimer_seulement_rejetee.sql
\ir aides.inc

create temp table p251 (nom text primary key, id uuid);
grant select, insert, update on p251 to public;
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p251 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p251 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7251001' else '7251002' end)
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
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-251', 'designation', 'Ciment 251', 'quantite', 10,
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

create or replace function pg_temp.supprimer(p_f uuid) returns jsonb language sql as $$ select public.supprimer_facture(p_f, null, current_setting('app.utilisateur')) $$;
create or replace function pg_temp.remettre(p_f uuid) returns jsonb language sql as $$ select public.remettre_facture(p_f, current_setting('app.utilisateur')) $$;
create or replace function pg_temp.nb_dec(p_f uuid) returns int language sql as $$ select count(*)::int from public.factures_decisions where facture_id = p_f $$;
create or replace function pg_temp.cachee(p_f uuid) returns boolean language sql as $$ select exists (select 1 from public.v_achats_supprimes where facture_id = p_f) $$;
grant execute on function pg_temp.supprimer(uuid), pg_temp.remettre(uuid), pg_temp.nb_dec(uuid), pg_temp.cachee(uuid) to public;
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

-- ------------------------------------------------------------------ 1, 2 et 3 : à traiter, comptée, rejetée ; à l'écran et par l'assistant
do $$
declare v text; a uuid; c uuid; b uuid; n int;
begin
  foreach v in array array['ecran', 'assistant'] loop
    a := pg_temp.fa('1-a-' || v, 'S-10' || v); c := pg_temp.fa('1-c-' || v, 'S-11' || v);
    perform pg_temp.accepter(c);
    perform set_config('app.par_ou', v, false);
    n := pg_temp.nb_dec(a) + pg_temp.nb_dec(c);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.supprimer(%L)', a)), 'rejeter_avant_supprimer', '1 et 2 : à traiter : refusé, ' || v);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.supprimer(%L)', c)), 'rejeter_avant_supprimer', '1 et 2 : comptée : refusé, ' || v);
    perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.statut(c) || '/' || (pg_temp.nb_dec(a) + pg_temp.nb_dec(c) - n), 'a_valider/acceptee/0', '1 : rien n''est écrit, ' || v);
    perform pg_temp.rejeter(a, null, 'erreur'); perform pg_temp.rejeter(c, null, 'erreur');
    perform pg_temp.supprimer(a); perform pg_temp.supprimer(c);
    perform pg_temp.egal((pg_temp.cachee(a) and pg_temp.cachee(c))::text || '/' || pg_temp.cle(a) || '/' || pg_temp.cle(c), 'true/-/-', '1 et 3 : rejetées : supprimées, numéros libres, ' || v);
    perform pg_temp.egal((select motif_refus from public.factures_decisions where facture_id = a order by rang desc limit 1) like '%Essai de rejet%', true, '1 : le motif du rejet reste, ' || v);
    perform set_config('app.par_ou', 'ecran', false);
    -- 3 : le même numéro renvoyé : une fiche neuve « à traiter », qui peut compter.
    b := pg_temp.fa('3-b-' || v, 'S-10' || v);
    perform pg_temp.egal((b <> a)::text || '/' || pg_temp.statut(b) || '/' || pg_temp.cle(b), 'true/a_valider/' || (select k.numero_normalise from public.cles_facture('{}'::jsonb, 'S-10' || v) k), '3 : le même numéro renvoyé fait une facture neuve, ' || v);
    perform pg_temp.accepter(b);
    perform pg_temp.egal(pg_temp.statut(b), 'acceptee', '3 : elle compte, ' || v);
  end loop;
  -- Rejet annulé : elle n'est plus rejetée, donc plus supprimable.
  a := pg_temp.fa('1-r', 'S-12');
  perform pg_temp.rejeter(a); perform pg_temp.annuler(a);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.supprimer(%L)', a)), 'rejeter_avant_supprimer', '1 : rejet annulé : refusé');
  -- 3 : un rejet dont le motif ressemble à l'ancienne suppression libère aussi le numéro.
  perform public.rejeter_facture(a, 'erreur', 'Facture supprimée', null, 'a_valider', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.cle(a), '-', '3 : aucune exception de motif');
end $$;

-- ------------------------------------------------------------------ 4 : remettre
do $$
declare a uuid; b uuid; c uuid; r jsonb; n int;
begin
  -- Elle comptait avant son rejet : remise, elle ne compte pas ; son rejet annulé, elle retrouve son agence et son numéro.
  a := pg_temp.fa('4-a', 'S-40');
  perform pg_temp.accepter(a); perform pg_temp.rejeter(a, null, 'erreur'); perform pg_temp.supprimer(a);
  n := pg_temp.nb_dec(a);
  r := pg_temp.remettre(a);
  perform pg_temp.egal((r ->> 'resultat') || '/' || (r ->> 'retour') || '/' || pg_temp.statut(a) || '/' || (pg_temp.nb_dec(a) - n), 'remise/rejetee/refusee/0', '4 : elle revient rejetée, aucune décision de plus');
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'acceptee', '4 : puis « Annuler le rejet » comme toute rejetée');
  perform pg_temp.egal(pg_temp.cle(a), 'S-40', '4 : et elle reprend son numéro');
  -- Une autre copie du même numéro compte : refusé, elle reste supprimée ; l'autre rejetée : la remise passe.
  a := pg_temp.fa('4-b', 'S-41');
  perform pg_temp.rejeter(a, null, 'erreur'); perform pg_temp.supprimer(a);
  b := pg_temp.fa('4-c', 'S-41');
  perform pg_temp.accepter(b);
  select count(*) into n from public.achats_suppressions;
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.remettre(%L)', a)), 'remise_doublon', '4 : une autre copie compte : refusé, avec son code');
  perform pg_temp.egal(pg_temp.cachee(a)::text || '/' || ((select count(*) from public.achats_suppressions) - n), 'true/0', '4 : elle reste supprimée, rien n''est écrit');
  perform pg_temp.rejeter(b, null, 'erreur');
  perform pg_temp.egal(pg_temp.remettre(a) ->> 'retour', 'rejetee', '4 : l''autre rejetée : la remise passe');
  -- Une autre copie « à traiter » ne compte pas : la remise passe.
  a := pg_temp.fa('4-d', 'S-42');
  perform pg_temp.rejeter(a, null, 'erreur'); perform pg_temp.supprimer(a);
  b := pg_temp.fa('4-e', 'S-42');
  perform pg_temp.egal(pg_temp.remettre(a) ->> 'retour', 'rejetee', '4 : l''autre à traiter ne compte pas : la remise passe');
  perform pg_temp.egal(pg_temp.cle(b), 'S-42', '4 : l''autre garde son numéro');
  -- Après « Oui, c'est la même facture » : la reçue supprimée ne revient pas à côté de la saisie qui compte (numéro pas encore affiché).
  perform public.regler_lecture_factures_moteur('notre_code', current_setting('app.utilisateur'));
  perform pg_temp.rattacher('4-oui', 'S-43', true, 9300);
  perform public.factures_confirmer_meme(pg_temp.id('4-oui-m'), pg_temp.id('4-oui-a'));
  perform pg_temp.supprimer(pg_temp.id('4-oui-a'));
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('4-oui-m')) || '/' || pg_temp.detail_de(format('select pg_temp.remettre(%L)', pg_temp.id('4-oui-a'))), 'S-43/remise_doublon', '4 : après un « Oui » : refusé, la saisie garde le numéro');
end $$;
-- 7 : la copie qui compte dans un autre espace ne bloque rien ici ; un autre espace ne supprime ni ne remet rien.
do $$
declare a uuid := pg_temp.fa('7-a', 'S-70'); b uuid;
begin
  perform pg_temp.rejeter(a, null, 'erreur'); perform pg_temp.supprimer(a);
  perform pg_temp.devant('espace-b');
  b := pg_temp.fa('7-a', 'S-70');
  perform pg_temp.accepter(b);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.remettre(%L)', a)), 'pas_supprimee', '7 : un autre espace ne remet rien');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.remettre(a) ->> 'retour', 'rejetee', '7 : une facture d''un autre espace ne bloque rien');
end $$;

-- ------------------------------------------------------------------ 5 : les factures supprimées avant 251 (faites par les fonctions d'avant : retour arrière, puis réinstallation)
reset role;
\ir ../scripts/251-revenir.sql
select pg_temp.devant('espace-a');
set role porte;
do $$
declare a uuid := pg_temp.fa('5-a', 'S-50'); r uuid := pg_temp.fa('5-r', 'S-51'); c uuid := pg_temp.fa('5-c', 'S-52');
begin
  perform pg_temp.accepter(c);
  perform pg_temp.supprimer(a); perform pg_temp.supprimer(r); perform pg_temp.supprimer(c);
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(r) || '/' || pg_temp.cle(c), 'S-50/S-51/S-52', '5 : départ : supprimées d''avant, elles gardent leur numéro (retour arrière : la règle de 250 et 206)');
end $$;
reset role;
\ir ../migrations/251_supprimer_seulement_rejetee.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('5-a')) || '/' || pg_temp.cle(pg_temp.id('5-r')), 'S-50/S-51', '5 : installer 251 ne libère rien tout seul');
  -- Remise : l'ancienne suppression l'avait rejetée elle-même, elle comptait ; elle revient quand même rejetée, et son numéro est libre.
  perform pg_temp.egal((select rejet_pose from public.v_achats_supprimes where facture_id = pg_temp.id('5-c')), true, '5 : départ : rejetée par sa suppression');
  perform pg_temp.egal(pg_temp.remettre(pg_temp.id('5-c')) ->> 'retour', 'rejetee', '5 : supprimée d''avant : remise, elle revient rejetée');
  perform pg_temp.egal(pg_temp.statut(pg_temp.id('5-c')) || '/' || pg_temp.cle(pg_temp.id('5-c')), 'refusee/-', '5 : jamais directement comptée, numéro libre');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare v_250 jsonb; v_essai jsonb; v_fait jsonb;
begin
  v_250 := public.liberer_numeros_rejetees(false);
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('5-a')) || '/' || (v_250 ->> 'supprimees_gardees'), 'S-50/2', '5 : le rattrapage de 250 laisse toujours les supprimées');
  v_essai := public.liberer_numeros_supprimees(true);
  perform pg_temp.egal(v_essai::text, jsonb_build_object('essai', true, 'cles_rendues', 0, 'numeros_liberes', 2)::text, '5 : l''essai compte');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('5-a')), 'S-50', '5 : l''essai n''écrit rien');
end $$;
\o /dev/null
\set espace espace-a
\ir ../scripts/251-rattrapage.sql
\o
do $$ begin perform pg_temp.egal(pg_temp.cle(pg_temp.id('5-a')), 'S-50', '5 : le script sans option n''écrit rien'); end $$;
\o /dev/null
\set ecrire oui
\ir ../scripts/251-rattrapage.sql
\o
do $$
declare v jsonb;
begin
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('5-a')) || '/' || pg_temp.cle(pg_temp.id('5-r')), '-/-', '5 : avec l''accord : les numéros sont libres');
  perform pg_temp.egal((pg_temp.cachee(pg_temp.id('5-a')) and pg_temp.cachee(pg_temp.id('5-r'))), true, '5 : elles restent supprimées');
  perform pg_temp.egal(pg_temp.traces(pg_temp.id('5-a')), 'migration : clé du numéro libérée par le rejet : S-50 > -', '5 : une trace');
  v := public.liberer_numeros_supprimees(false);
  perform pg_temp.egal((v ->> 'cles_rendues') || '/' || (v ->> 'numeros_liberes'), '0/0', '5 : second passage : 0');
end $$;

-- ------------------------------------------------------------------ 6 et 7 : rien n'est effacé ; droits ; retour arrière
do $$
declare f text;
begin
  perform pg_temp.egal((select count(*)::int from p251 p where p.nom like 'espace-a/%' and p.nom <> 'espace-a/AG' and not exists (select 1 from public.factures_identite i where i.id = p.id)), 0, '6 : toutes les fiches sont encore en base');
  foreach f in array array['liberer_numeros_supprimees(boolean)', 'factures_decisions_cle_numero()'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), false, '7 : la porte n''appelle pas ' || f);
  end loop;
  foreach f in array array['supprimer_facture(uuid, text, text, uuid)', 'remettre_facture(uuid, text, uuid)', 'liberer_numero_facture(uuid, text, uuid)', 'facture_autre_copie_compte(uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), true, '7 : la porte appelle ' || f);
    perform pg_temp.egal((select bool_or(has_function_privilege(r, 'public.' || f, 'execute')) from unnest(array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r), false, '7 : aucun robot n''appelle ' || f);
  end loop;
end $$;
\ir ../scripts/251-revenir.sql
\ir ../scripts/251-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.liberer_numero_facture(uuid, text, uuid)') is null and to_regprocedure('public.facture_autre_copie_compte(uuid)') is null
    and to_regprocedure('public.liberer_numeros_supprimees(boolean)') is null, true, '7 : retour arrière : les fonctions de 251 ne sont plus là');
  perform pg_temp.egal(has_function_privilege('porte', 'public.supprimer_facture(uuid, text, text, uuid)', 'execute'), true, '7 : retour arrière : « Supprimer » marche encore');
end $$;
\ir ../migrations/251_supprimer_seulement_rejetee.sql
