-- 160 : UNE COPIE REJETÉE NE COMPTE PLUS (migration 160, DBL1). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses en exemple.fr, « Fournisseur Copie »,
-- factures à 100 €). Chaque message commence par le numéro du point : 2 (alerte retirée de la fiche gardée), 3 (et de la fiche rejetée), 4 (la clé passe à la fiche gardée),
-- 5 (annuler le rejet), 6 (rattrapage), 7 (rien d'autre ne bouge ; droits, marque, rejeu, retour arrière). Le point 1 est du code (tests/achatsfactures-doublon-contenu.test.js).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- 7 : la migration se rejoue deux fois sans erreur (et remet la vue et le garde-fou que les tests d'avant ont pu rejouer).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir aides.inc

create temp table p160 (nom text primary key, id uuid);
create temp table t160 (nom text primary key, texte text);
grant select, insert, update on p160, t160 to public;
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
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p160 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p160 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7160001' else '7160002' end)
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
  values ('Fournisseur Copie', p_numero, current_date - 3, 100, 0, 100,
          case when p_numero is null then '{}'::jsonb else jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) end)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-160', 'designation', 'Ciment 160', 'quantite', 10,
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
  values (p_f, 'depot', gen_random_uuid()::text, 'Fournisseur Copie', p_numero, current_date - 3, 100, 0, 100,
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())));
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- copie(nom, numéro) : le cas du constat : une fiche « à valider » SANS clé, dont la lecture porte le numéro d'une autre fiche.
create or replace function pg_temp.copie(p_nom text, p_numero text) returns uuid language plpgsql as $$
declare v_f uuid := pg_temp.fa(p_nom, null);
begin
  perform pg_temp.scan(v_f, p_numero);
  return v_f;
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
create or replace function pg_temp.alerte(p_f uuid) returns uuid language sql as $$ select autre_facture_id from public.v_factures_doublons_possibles where facture_id = p_f order by 1 limit 1 $$;
-- La comparaison de functions/src/base/relecture-facture.js (cles_a_jour), mot pour mot.
create or replace function pg_temp.cles_a_jour(p_f uuid) returns boolean language sql as $$
  select (k.siren, k.numero_normalise) is not distinct from (i.fournisseur_siren, i.numero_normalise)
    from public.factures_identite i cross join lateral public.cles_lues_facture(i.id) k where i.id = p_f
$$;
create or replace function pg_temp.traces(p_f uuid) returns text language sql as $$
  select coalesce(string_agg(j.qui || ' : ' || (j.apres ->> 'quoi') || ' : ' || coalesce(j.avant ->> 'numero_normalise', '-') || ' > ' || coalesce(j.apres ->> 'numero_normalise', '-'), ' | ' order by j.id), '-')
    from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = p_f and j.apres ->> 'quoi' like 'clé du numéro%'
$$;
-- Ce que 160 ne réécrit jamais : décisions, scans, corrections de l'espace.
create or replace function pg_temp.intact() returns text language sql as $$
  select (select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from public.factures_decisions d)
      || '/' || (select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' order by s.id), '')) from public.factures_scans s)
      || '/' || (select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' order by c.id), '')) from public.factures_corrections c)
$$;
create or replace function pg_temp.toutes_les_cles() returns text language sql as $$
  select md5(coalesce(string_agg(id || ':' || coalesce(fournisseur_siren, '-') || ':' || coalesce(numero_normalise, '-'), '|' order by id), '')) from public.factures_identite
$$;
-- Répartition rangée (108) et carnets des hausses (137), sans l'heure de rangement.
create or replace function pg_temp.ranges() returns text language sql as $$
  select md5(coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.affectations_reparties a), ''))
      || '/' || md5(coalesce((select string_agg((to_jsonb(c) - 'refait_le' - 'modifie_le' - 'modifie_par')::text, '|' order by c.id) from public.carnets_hausses c), ''))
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
    select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_espace()), null, 'Fournisseur Copie', 'Agence Copie', 'Ville', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG', x.agence_id);
  end loop;
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 2 et 4 : la copie AVEC la clé est rejetée, la fiche gardée est « à valider »
do $$
declare a uuid := pg_temp.fa('2-a', 'C-20'); b uuid := pg_temp.copie('2-b', 'C-20'); r jsonb;
begin
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), 'C-20/-', '4 : départ : la première lue a la clé, l''autre n''en a pas');
  perform pg_temp.egal(pg_temp.alerte(b), a, '2 : départ : l''alerte désigne l''autre facture');
  perform pg_temp.egal((select 'doublon_possible' = any (x.avertissements) from public.avertissements_correction_facture(b, 'fournisseur', 'x') x), true, '2 : départ : avertissement doublon_possible');
  perform pg_temp.egal(pg_temp.cles_a_jour(b), false, '4 : départ : la relecture par le code refuserait la fiche (cles)');
  r := pg_temp.rejeter(a, b);
  perform pg_temp.egal(r, jsonb_build_object('statut', 'refusee', 'ancien_statut', 'a_valider', 'suivis_en_cours', 0), '7 : la réponse de rejeter_facture garde sa forme');
  perform pg_temp.egal(pg_temp.alerte(b), null::uuid, '2 : la fiche gardée n''a plus l''alerte');
  perform pg_temp.egal((select count(*)::int from public.v_factures_doublons_fournisseur where facture_id in (a, b)), 0, '2 : v_factures_doublons_fournisseur suit');
  perform pg_temp.egal((select 'doublon_possible' = any (x.avertissements) or x.autre_facture_id is not null from public.avertissements_correction_facture(b, 'fournisseur', 'x') x), false, '2 : plus d''avertissement doublon_possible');
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), '-/C-20', '4 : la clé passe à la fiche gardée');
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = a), pg_temp.siren_espace(), '4 : le SIREN de la rejetée ne bouge pas');
  perform pg_temp.egal(pg_temp.cles_a_jour(b), true, '4 : la relecture par le code voit des clés à jour');
  perform pg_temp.egal(pg_temp.traces(a), 'personne1@exemple.fr : clé du numéro rendue à la fiche gardée : C-20 > -', '4 : une trace sur la rejetée, au nom de la personne du rejet');
  perform pg_temp.egal(pg_temp.traces(b), 'personne1@exemple.fr : clé du numéro reçue d''une facture rejetée : - > C-20', '4 : une trace sur la fiche gardée');
  perform pg_temp.egal(coalesce(current_setting('app.cle_rendue', true), ''), '', '7 : la marque est effacée');
  -- 3 : la rejetée est maintenant sans clé : elle ne GAGNE pas l'alerte.
  perform pg_temp.egal(pg_temp.alerte(a), null::uuid, '3 : la fiche rejetée, sans clé, n''a pas d''alerte');
  -- Un nouveau dépôt de la même facture rejoint la fiche gardée, plus la rejetée.
  perform pg_temp.egal(pg_temp.fa('2-c', 'C-20'), b, '4 : un nouveau dépôt rejoint la fiche gardée');
end $$;

-- 4 : la fiche gardée a son agence choisie (numéro corrigé sur celui de l'autre : le cas A21).
do $$
declare a uuid := pg_temp.fa('4-a', 'C-40'); b uuid := pg_temp.fa('4-b', 'C-41'); v text; v_dec text;
begin
  perform pg_temp.accepter(b);
  perform public.corriger_champ(b, 'numero', 'C-40');
  perform pg_temp.egal(pg_temp.cle(b) || '/' || (pg_temp.alerte(b) = a), 'C-41/true', '4 : départ : agence choisie, ancienne clé, alerte');
  v := pg_temp.ranges();
  v_dec := (select string_agg(to_jsonb(d)::text, '|' order by d.rang) from public.factures_decisions d where d.facture_id = b);
  perform pg_temp.rejeter(a, b);
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), '-/C-40', '4 : fiche gardée « agence choisie » : elle reçoit la clé');
  perform pg_temp.egal(pg_temp.statut(b), 'acceptee', '4 : son agence reste choisie');
  perform pg_temp.egal(pg_temp.alerte(b), null::uuid, '2 : plus d''alerte');
  perform pg_temp.egal(pg_temp.ranges(), v, '7 : répartition et carnets inchangés quand seule la clé bouge');
  perform pg_temp.egal((select string_agg(to_jsonb(d)::text, '|' order by d.rang) from public.factures_decisions d where d.facture_id = b), v_dec, '7 : aucune décision de la fiche gardée réécrite');
end $$;

-- 4 : trois fiches : l'original du rejet passe devant la plus ancienne ; l'autre reste dans la vue face à lui.
do $$
declare a uuid := pg_temp.fa('4-3a', 'C-43'); b uuid := pg_temp.copie('4-3b', 'C-43'); c uuid := pg_temp.copie('4-3c', 'C-43');
begin
  perform pg_temp.rejeter(a, c);
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b) || '/' || pg_temp.cle(c), '-/-/C-43', '4 : trois fiches : l''original désigné a la clé');
  perform pg_temp.egal(pg_temp.alerte(b), c, '4 : trois fiches : l''autre garde l''alerte, face à l''original');
end $$;
-- 4 : sans original : une fiche dont l'agence est choisie passe devant une plus ancienne ; puis la plus ancienne. (Un DO = une transaction : cree_le doit différer, d'où les blocs.)
do $$ begin perform pg_temp.fa('4-4a', 'C-44'); perform pg_temp.copie('4-4b', 'C-44'); end $$;
do $$ begin perform pg_temp.fa('4-4c', 'C-944'); perform pg_temp.accepter(pg_temp.id('4-4c')); perform public.corriger_champ(pg_temp.id('4-4c'), 'numero', 'C-44'); end $$;
do $$ begin
  perform pg_temp.rejeter(pg_temp.id('4-4a'));
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('4-4b')) || '/' || pg_temp.cle(pg_temp.id('4-4c')), '-/C-44', '4 : sans original : l''agence choisie passe devant la plus ancienne');
end $$;
do $$ begin perform pg_temp.fa('4-5a', 'C-45'); perform pg_temp.copie('4-5b', 'C-45'); end $$;
do $$ begin perform pg_temp.copie('4-5c', 'C-45'); end $$;
do $$ begin
  perform pg_temp.rejeter(pg_temp.id('4-5a'), null, 'fraude');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('4-5b')) || '/' || pg_temp.cle(pg_temp.id('4-5c')), 'C-45/-', '4 : tout motif : la plus ancienne reçoit la clé');
end $$;

-- 4 : tout ou rien : fiche « agence choisie » qui réclame par une lecture tardive, mais dont le numéro AFFICHÉ est un autre : elle ne prend pas la clé, la rejetée la garde.
do $$ begin perform pg_temp.fa('4-6a', 'C-46'); perform pg_temp.fa('4-6b', 'C-47'); perform pg_temp.accepter(pg_temp.id('4-6b')); end $$;
do $$ begin perform pg_temp.scan(pg_temp.id('4-6b'), 'C-46'); end $$;
do $$
declare a uuid := pg_temp.id('4-6a'); b uuid := pg_temp.id('4-6b');
begin
  perform pg_temp.egal(pg_temp.alerte(b), a, '4 : tout ou rien : départ : la lecture tardive réclame la clé');
  perform pg_temp.rejeter(a);
  perform pg_temp.egal(pg_temp.statut(a), 'refusee', '4 : tout ou rien : le rejet est gardé');
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), 'C-46/C-47', '4 : tout ou rien : chacune garde sa clé');
  perform pg_temp.egal(pg_temp.traces(a) || pg_temp.traces(b), '--', '4 : tout ou rien : aucune trace');
  perform pg_temp.egal(pg_temp.alerte(b), null::uuid, '2 : tout ou rien : l''alerte part quand même');
end $$;

-- 4 : une panne de l'étape ne fait jamais échouer le rejet (la règle de recalage tombe en panne, dans une transaction annulée).
reset role;
begin;
create or replace function public.factures_recaler_cles(p_facture_id uuid) returns void language plpgsql as $$ begin raise exception 'panne d''essai' using errcode = '22012'; end $$;
set role porte;
select pg_temp.devant('espace-a');
set local client_min_messages = error;
do $$
declare a uuid; b uuid;
begin
  a := pg_temp.id('4-5b'); b := pg_temp.id('4-5c');
  perform pg_temp.egal(pg_temp.rejeter(a) ->> 'statut', 'refusee', '4 : panne : le rejet est gardé');
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), 'C-45/-', '4 : panne : la clé reste où elle était');
  perform pg_temp.egal(pg_temp.annuler(a) ->> 'retour', 'a_traiter', '5 : panne : l''annulation est gardée aussi');
end $$;
rollback;
-- 4 : un verrou indisponible n'est JAMAIS avalé : l'appelant recommence.
begin;
create or replace function public.factures_recaler_cles(p_facture_id uuid) returns void language plpgsql as $$ begin raise exception 'interblocage d''essai' using errcode = '40P01'; end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.rejeter(%L)', pg_temp.id('4-5b'))), 'sqlstate:40P01', '4 : interblocage rendu tel quel');
end $$;
rollback;
set role porte;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 3 : la fiche SANS clé est rejetée, l'autre gardée
do $$
declare a uuid := pg_temp.fa('3-a', 'C-30'); b uuid := pg_temp.copie('3-b', 'C-30');
begin
  perform pg_temp.egal(pg_temp.alerte(b), a, '3 : départ : l''alerte est sur la copie');
  perform pg_temp.rejeter(b, a);
  perform pg_temp.egal(pg_temp.alerte(b), null::uuid, '3 : la fiche rejetée n''a plus l''alerte');
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), 'C-30/-', '3 : la clé n''a pas bougé');
  perform pg_temp.egal((select motif_type || '/' || (original_id = a) from public.factures_rejets where facture_id = b), 'doublon/true', '3 : le bandeau de rejet garde son motif et sa facture d''origine');
end $$;

-- ------------------------------------------------------------------ 5 : annuler le rejet
do $$
declare a uuid := pg_temp.id('2-a'); b uuid := pg_temp.id('2-b'); r jsonb;
begin
  r := pg_temp.annuler(a);
  perform pg_temp.egal(r, jsonb_build_object('retour', 'a_traiter', 'raison', null), '7 : la réponse d''annuler_rejet_facture garde sa forme');
  perform pg_temp.egal(pg_temp.statut(a) || '/' || pg_temp.cle(a) || '/' || pg_temp.cle(b), 'a_valider/-/C-20', '5 : clé prise : la copie revient sans clé, la gardée garde la sienne');
  perform pg_temp.egal(pg_temp.alerte(a), b, '5 : c''est la copie qui porte l''alerte');
  perform pg_temp.egal(pg_temp.alerte(b), null::uuid, '5 : la fiche gardée n''a pas d''alerte');
  perform pg_temp.rejeter(b, a);
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), 'C-20/-', '5 : la gardée est rejetée à son tour : la copie reprend la clé');
end $$;
do $$
declare a uuid := pg_temp.fa('5-a', 'C-50'); b uuid := pg_temp.copie('5-b', 'C-50');
begin
  perform pg_temp.rejeter(a, b);
  perform public.corriger_champ(b, 'numero', 'C-59');   -- la gardée change de numéro : la clé C-50 est libre
  perform pg_temp.egal(pg_temp.cle(b), 'C-59', '5 : départ : la clé C-50 est libre');
  perform pg_temp.annuler(a);
  perform pg_temp.egal(pg_temp.cle(a), 'C-50', '5 : clé libre : la fiche la reprend');
  perform pg_temp.egal(split_part(pg_temp.traces(a), ' | ', 2), 'personne1@exemple.fr : clé du numéro reprise après l''annulation du rejet : - > C-50', '5 : une trace de la reprise');
end $$;
-- 5 : une fiche qui avait son agence choisie : même réponse qu'avant.
do $$
declare a uuid := pg_temp.fa('5-c', 'C-51'); b uuid;
begin
  perform pg_temp.accepter(a);
  perform pg_temp.rejeter(a, null, 'erreur');
  perform pg_temp.egal(pg_temp.annuler(a), jsonb_build_object('retour', 'acceptee', 'raison', null), '5 : agence choisie remise');
  perform pg_temp.egal(pg_temp.cle(a), 'C-51', '5 : agence choisie remise : même clé');
  b := pg_temp.copie('5-d', 'C-51');
  perform pg_temp.rejeter(a, b);
  perform pg_temp.egal(pg_temp.cle(a) || '/' || pg_temp.cle(b), '-/C-51', '5 : départ : la clé est chez la fiche gardée');
  -- Comme avant 160 (la gardée n'avait alors pas de clé, donc rien ne bloquait non plus) : l'agence est remise ; la copie n'a pas de clé et c'est elle qui porte l'alerte.
  perform pg_temp.egal(pg_temp.annuler(a), jsonb_build_object('retour', 'acceptee', 'raison', null), '5 : clé prise, agence choisie avant : même réponse qu''avant');
  perform pg_temp.egal(pg_temp.cle(a) || '/' || (pg_temp.alerte(a) = b), '-/true', '5 : clé prise, agence choisie avant : la copie porte l''alerte');
  perform pg_temp.egal(pg_temp.cle(b), 'C-51', '5 : clé prise : la fiche gardée la garde');
end $$;

-- ------------------------------------------------------------------ 7 : rien d'autre ne bouge
do $$
declare v_motif text; f uuid; n int := 0;
begin
  foreach v_motif in array array['fraude', 'erreur', 'pas_une_facture', 'doublon'] loop
    n := n + 1;
    f := pg_temp.fa('7-' || v_motif, 'C-70' || n);
    perform pg_temp.rejeter(f, null, v_motif);
    perform pg_temp.egal(pg_temp.cle(f), 'C-70' || n, '7 : personne ne réclame la clé : elle reste (' || v_motif || ')');
    perform pg_temp.egal(pg_temp.traces(f), '-', '7 : aucune trace (' || v_motif || ')');
  end loop;
  -- Cas vide : une facture sans numéro ni SIREN.
  f := pg_temp.fa('7-vide', null);
  perform pg_temp.rejeter(f, null, 'pas_une_facture');
  perform pg_temp.egal(pg_temp.cle(f), '-', '7 : cas vide : rejet d''une facture sans clé');
  -- L'ancien chemin de refus (decider_facture) passe par la même règle.
  perform pg_temp.fa('7-anc-a', 'C-75'); perform pg_temp.copie('7-anc-b', 'C-75');
  perform public.decider_facture(pg_temp.id('7-anc-a'), 'refuser', null, null, 'Copie de la même facture', null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('7-anc-b')), 'C-75', '4 : par decider_facture aussi, la clé passe à la fiche gardée');
end $$;
-- 7 : la marque posée à la main, hors de la fonction.
do $$
declare f uuid := pg_temp.id('7-fraude'); g uuid := pg_temp.id('5-c'); x text;
begin
  perform set_config('app.cle_rendue', f::text, false);
  foreach x in array array['numero_normalise = ''AUTRE''', 'fournisseur_siren = null', 'fournisseur_siren = null, numero_normalise = null', 'etablissement_id = ''' || pg_temp.id('AG') || '''',
                           'chantier_id = gen_random_uuid()', 'chantier_id = gen_random_uuid(), numero_normalise = null', 'fournisseur_id = gen_random_uuid(), numero_normalise = null'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set %s where id = %L', x, f)), 'facture_decidee_figee', '7 : la marque à la main ne permet pas : ' || x);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set numero_normalise = null where id = %L', pg_temp.id('7-erreur'))), 'facture_decidee_figee', '7 : la marque ne vaut que pour SA facture');
  perform set_config('app.cle_rendue', pg_temp.id('4-6b')::text, false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set numero_normalise = null where id = %L', pg_temp.id('4-6b'))), 'facture_decidee_figee', '7 : la marque ne vaut pas pour une facture « agence choisie »');
  perform set_config('app.cle_rendue', '', false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set numero_normalise = null where id = %L', f)), 'facture_decidee_figee', '7 : sans marque : figée comme avant');
  perform pg_temp.egal(pg_temp.cle(f), 'C-701', '7 : rien n''a été écrit');
end $$;
-- 7 : les espaces ne se mélangent pas : même SIREN, même numéro dans un autre espace.
do $$
declare a uuid; b uuid;
begin
  a := pg_temp.fa('7-esp', 'C-76');
  perform pg_temp.devant('espace-b');
  b := pg_temp.copie('7-esp', 'C-76');
  perform pg_temp.egal(pg_temp.cle(b), 'C-76', '7 : dans l''autre espace, la clé est libre');
  perform pg_temp.devant('espace-a');
  perform pg_temp.rejeter(a, null, 'erreur');
  perform pg_temp.egal(pg_temp.cle(a), 'C-76', '7 : une facture d''un autre espace ne réclame rien ici');
end $$;
-- 7 : droits et forme.
reset role;
do $$
declare v_role text; v_f text;
begin
  foreach v_f in array array['public.fiches_reclamant_cle(uuid)', 'public.rendre_cle_facture_rejetee(uuid, text, uuid)', 'public.factures_decisions_cle_numero()', 'public.rattraper_cles_rejetees(boolean)'] loop
    foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(v_role, v_f, 'execute'), false, '7 : ' || v_role || ' n''exécute pas ' || v_f);
    end loop;
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = v_f::regprocedure), false, '7 : pas de security definer : ' || v_f);
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.rendre_cle_facture_rejetee(uuid, text, uuid)', 'execute') and has_function_privilege('porte', 'public.fiches_reclamant_cle(uuid)', 'execute'), true, '7 : porte exécute l''étape du rejet');
  perform pg_temp.egal(has_function_privilege('porte', 'public.rattraper_cles_rejetees(boolean)', 'execute'), false, '6 : porte n''exécute pas le rattrapage');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_doublons_possibles', 'select'), true, '2 : porte lit toujours la vue');
  perform pg_temp.egal((select 'security_invoker=true' = any (c.reloptions) from pg_class c where c.oid = 'public.v_factures_doublons_possibles'::regclass), true, '2 : la vue garde security_invoker');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_factures_doublons_possibles'::regclass and a.attnum > 0),
    'facture_id:uuid,fournisseur_siren:text,numero_normalise:text,autre_facture_id:uuid', '2 : mêmes colonnes, même ordre, mêmes types');
end $$;

-- ------------------------------------------------------------------ 6 et 7 : retour arrière, état « d'avant » fabriqué sans 160, réinstallation, rattrapage
insert into t160 select 'droits', c.relacl::text from pg_class c where c.oid = 'public.v_factures_doublons_possibles'::regclass;
insert into t160 select 'vue160', pg_get_viewdef('public.v_factures_doublons_possibles'::regclass);
insert into t160 select 'garde160', pg_get_functiondef('public.factures_identite_garde()'::regprocedure);
select pg_temp.devant('espace-a');
insert into t160 select 'cles', pg_temp.toutes_les_cles();
\ir ../scripts/164-revenir.sql   -- 164 appelle fiches_reclamant_cle : son retour arrière d'abord
\ir ../scripts/160-revenir.sql
\ir ../scripts/160-revenir.sql
\ir aides.inc
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.rendre_cle_facture_rejetee(uuid, text, uuid)') is null and to_regprocedure('public.rattraper_cles_rejetees(boolean)') is null
    and to_regprocedure('public.fiches_reclamant_cle(uuid)') is null, true, '7 : 160-revenir retire les fonctions');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'zx_cle_numero'), 0, '7 : 160-revenir retire le déclencheur');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_factures_doublons_possibles'::regclass), 'statut_de_facture'), 0, '7 : 160-revenir remet la vue de 074');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.factures_identite_garde()'::regprocedure), 'cle_rendue'), 0, '7 : 160-revenir remet le garde-fou de 143');
  perform pg_temp.egal(pg_temp.toutes_les_cles(), (select texte from t160 where nom = 'cles'), '7 : 160-revenir n''écrit aucune clé');
end $$;
insert into t160 select 'vue074', pg_get_viewdef('public.v_factures_doublons_possibles'::regclass);
set role porte;
-- Sans 160 : le défaut du constat (la copie rejetée garde la clé, la gardée reste sans clé, avec l'alerte).
do $$ begin
  perform pg_temp.fa('6-a', 'C-60'); perform pg_temp.copie('6-b', 'C-60'); perform pg_temp.rejeter(pg_temp.id('6-a'), pg_temp.id('6-b'));
  perform pg_temp.fa('6-c', 'C-61'); perform pg_temp.fa('6-d', 'C-62'); perform pg_temp.accepter(pg_temp.id('6-d'));
  perform public.corriger_champ(pg_temp.id('6-d'), 'numero', 'C-61'); perform pg_temp.rejeter(pg_temp.id('6-c'), pg_temp.id('6-d'));
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-a')) || '/' || pg_temp.cle(pg_temp.id('6-b')) || '/' || pg_temp.cle(pg_temp.id('6-c')) || '/' || pg_temp.cle(pg_temp.id('6-d')), 'C-60/-/C-61/C-62', '6 : l''état d''avant 160');
  perform pg_temp.egal(pg_temp.alerte(pg_temp.id('6-b')), pg_temp.id('6-a'), '6 : l''alerte d''avant 160');
end $$;
reset role;
insert into t160 select 'cles6', pg_temp.toutes_les_cles();
insert into t160 select 'intact6', pg_temp.intact();
\o /dev/null
\ir ../scripts/160-comptage.sql
\o
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
\ir aides.inc
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_get_viewdef('public.v_factures_doublons_possibles'::regclass), (select texte from t160 where nom = 'vue160'), '7 : réinstallée : même vue');
  perform pg_temp.egal(pg_get_functiondef('public.factures_identite_garde()'::regprocedure), (select texte from t160 where nom = 'garde160'), '7 : réinstallée : même garde-fou');
  perform pg_temp.egal((select c.relacl::text from pg_class c where c.oid = 'public.v_factures_doublons_possibles'::regclass), (select texte from t160 where nom = 'droits'), '7 : les droits de la vue n''ont pas bougé');
  perform pg_temp.egal(pg_temp.toutes_les_cles(), (select texte from t160 where nom = 'cles6'), '6 : la migration n''écrit aucune clé');
  perform pg_temp.egal(pg_temp.alerte(pg_temp.id('6-b')), null::uuid, '2 : l''alerte part dès l''installation');
end $$;
-- La règle recopiée : pour chaque facture rejetée, fiches_reclamant_cle = les lignes de la vue de 074 (fiche non rejetée, autre = la rejetée).
do $$
declare v_074 text; v_160 text; v_n int;
begin
  execute format('select count(*), coalesce(md5(string_agg(v.facture_id || %L || v.autre_facture_id, %L order by v.facture_id, v.autre_facture_id)), %L) from (%s) v
                   where public.statut_de_facture(v.facture_id) <> %L and public.statut_de_facture(v.autre_facture_id) = %L', '>', '|', '-', rtrim((select texte from t160 where nom = 'vue074'), ';'), 'refusee', 'refusee')
    into v_n, v_074;
  select coalesce(md5(string_agg(x.facture_id || '>' || i.id, '|' order by x.facture_id, i.id)), '-') into v_160
    from public.factures_identite i cross join lateral public.fiches_reclamant_cle(i.id) x where public.statut_de_facture(i.id) = 'refusee';
  perform pg_temp.egal(v_n >= 3, true, '7 : la comparaison porte sur de vrais cas');
  perform pg_temp.egal(v_160, v_074, '7 : fiches_reclamant_cle dit la même chose que la vue de 074');
end $$;
-- Le rattrapage : essai, écriture, second passage.
do $$
declare v_essai jsonb; v_fait jsonb; v_j bigint;
begin
  v_j := (select count(*) from public.journal_modifications);
  v_essai := public.rattraper_cles_rejetees(true);
  perform pg_temp.egal(pg_temp.toutes_les_cles(), (select texte from t160 where nom = 'cles6'), '6 : l''essai n''écrit aucune clé');
  perform pg_temp.egal((select count(*) from public.journal_modifications), v_j, '6 : l''essai n''écrit aucune ligne de journal');
  v_fait := public.rattraper_cles_rejetees(false);
  perform pg_temp.egal(v_fait - 'essai', v_essai - 'essai', '6 : l''essai et l''écriture rendent les mêmes nombres');
  perform pg_temp.egal((v_fait ->> 'cles_rendues')::int >= 2, true, '6 : les deux clés d''essai sont rendues');
  perform pg_temp.egal((v_fait -> 'laissees' ->> 'cle_non_prise')::int >= 1, true, '6 : le cas « autre numéro affiché » est dit laissé');
  perform pg_temp.egal((v_fait -> 'laissees' ->> 'erreur')::int, 0, '6 : aucune erreur');
  perform pg_temp.egal(pg_temp.cle(pg_temp.id('6-a')) || '/' || pg_temp.cle(pg_temp.id('6-b')) || '/' || pg_temp.cle(pg_temp.id('6-c')) || '/' || pg_temp.cle(pg_temp.id('6-d')), '-/C-60/-/C-61', '6 : chaque fiche gardée a sa clé');
  perform pg_temp.egal(pg_temp.traces(pg_temp.id('6-b')), 'migration : clé du numéro reçue d''une facture rejetée : - > C-60', '6 : auteur de la trace : migration');
  perform pg_temp.egal(pg_temp.cles_a_jour(pg_temp.id('6-b')), true, '6 : la relecture par le code voit des clés à jour');
  perform pg_temp.egal(pg_temp.intact(), (select texte from t160 where nom = 'intact6'), '7 : aucune décision, aucun scan, aucune correction réécrit');
  perform pg_temp.egal((public.rattraper_cles_rejetees(false) ->> 'cles_rendues')::int, 0, '6 : second passage : 0 clé');
  perform pg_temp.entrer(null, 'migration');
  perform pg_temp.egal(pg_temp.detail_de('select public.rattraper_cles_rejetees(true)'), 'espace_obligatoire', '6 : sans espace posé : refusé');
end $$;
-- Les scripts se jouent (essai seulement, puis avec l'écriture : déjà rattrapé).
select pg_temp.devant('espace-a');
\o /dev/null
\ir ../scripts/160-comptage.sql
\set espace espace-a
\ir ../scripts/160-rattrapage.sql
\set ecrire oui
\ir ../scripts/160-rattrapage.sql
\o
do $$ begin
  perform set_config('app.espace_id', 'espace-a', false);
  perform pg_temp.egal((select count(*)::int from public.v_factures_doublons_possibles d where public.statut_de_facture(d.facture_id) = 'refusee' or public.statut_de_facture(d.autre_facture_id) = 'refusee'), 0, '2, 3 : plus aucune ligne de la vue avec un côté rejeté');
end $$;
