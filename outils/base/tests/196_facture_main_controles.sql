-- 196 : UNE SAISIE À LA MAIN SANS PDF NE COMPTE PLUS SANS CONTRÔLES (migration 196, brief A4). Données INVENTÉES seulement. Chaque message commence par le critère (A4-n).
-- « node outils/base/tester.js --seul 196 ». Les contrôles eux-mêmes sont calculés par le serveur (tests/facture-main-controles.test.js) ; ici : la base n'écrit plus rien, puis
-- factures_compter (appelée par le serveur quand les contrôles passent) fait compter.
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ A4-16 : rejeu de 196 sans effet ; aucune ligne écrite ; droits inchangés
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/196_facture_main_controles.sql
create temp table avant196 as select (select count(*) from public.factures_identite) as i, (select count(*) from public.factures_decisions) as d, (select count(*) from public.journal_modifications) as j,
  (select md5(prosrc) from pg_proc where oid = to_regprocedure('public.facture_main_faire_compter(uuid)')) as corps;
\ir ../migrations/196_facture_main_controles.sql
\ir aides.inc
do $$
declare x record;
begin
  select * into x from avant196;
  perform pg_temp.egal((select count(*) from public.factures_identite) = x.i and (select count(*) from public.factures_decisions) = x.d and (select count(*) from public.journal_modifications) = x.j, true, 'A4-16 : l''installation n''écrit aucune ligne');
  perform pg_temp.egal((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.facture_main_faire_compter(uuid)')), x.corps, 'A4-16 : le second passage ne change rien');
  perform pg_temp.egal(has_function_privilege('porte', 'public.facture_main_faire_compter(uuid)', 'execute'), true, 'A4-16 : la porte l''exécute');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.facture_main_faire_compter(uuid)', 'execute') or has_function_privilege('robot_reflets', 'public.facture_main_faire_compter(uuid)', 'execute'), false, 'A4-16 : ni les robots');
end $$;


create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' when 'espace-b' then 'alice-marqb@exemple.test' else 'alice-marqt@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p191 (nom text primary key, id uuid);
grant select, insert, update on p191 to public;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$ insert into p191 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p191 where nom = p $$;
create or replace function pg_temp.engage(p uuid) returns numeric language sql as $$ select engage_ht from public.v_budget_chantiers where chantier_id = p $$;
create or replace function pg_temp.saisir(p_four uuid, p_ttc numeric, p_ht numeric default null, p_ch uuid default null, p_ag uuid default null, p_date date default date '2026-12-01') returns jsonb language sql as $$
  select public.factures_saisir_main(p_four, p_ttc, p_date, null, p_ht, p_ch, p_ag)
$$;
create or replace function pg_temp.statut(p uuid) returns text language sql as $$ select public.statut_de_facture(p)::text $$;
-- lire(scan, SIREN, numéro, TTC, HT, date, erreur) : la lecture d'un scan, par les écritures de la routine (le scan « lecture:courrier », rôle de lecture). Sans ligne.
create or replace function pg_temp.lire(p_scan uuid, p_siren text, p_num text, p_ttc numeric, p_ht numeric, p_date date default date '2026-12-03', p_erreur text default null) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v_n uuid;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
  select 'lecture:courrier', s.id || '/1', s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur lu', p_num, p_date, p_ht, p_ttc - p_ht, p_ttc, 'facture',
         case when p_erreur is null then jsonb_build_object('numero', p_num, 'fournisseur', jsonb_strip_nulls(jsonb_build_object('siren', p_siren))) end, p_erreur
    from public.factures_scans s where s.id = p_scan returning id into v_n;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_n;
end $$;
-- lignes(facture, lignes) : ce que fait la routine pour les lignes d'une saisie qui compte. Rend le nombre, ou le refus.
create or replace function pg_temp.lignes(p_facture uuid, p_lignes jsonb default '[{"designation":"Ciment inventé","reference_fournisseur":"CIM-1","quantite":2,"unite":"sac","prix_unitaire_ht":50,"montant_ht":100},{"designation":"Sable inventé","quantite":1,"unite":"u","prix_unitaire_ht":50,"montant_ht":50}]') returns text language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v text;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin v := public.saisie_main_poser_lignes(p_facture, p_lignes, 'robot:lecture')::text;
  exception when others then get stacked diagnostics v = pg_exception_detail; v := coalesce(nullif(v, ''), 'sqlstate:' || sqlstate); end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v;
end $$;
-- relier() : la passe des liens de la routine (porte, voie routine).
create or replace function pg_temp.relier() returns jsonb language plpgsql as $$
declare v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v jsonb;
begin
  perform set_config('app.utilisateur', 'robot:routine', false); perform set_config('app.par_ou', 'robot:routine', false);
  v := public.relier_lignes_saisies_main(50);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v;
end $$;
-- arrivee(SIREN, TTC, HT, numéro) : une facture qui ARRIVE par Courrier, avec son PDF, lue par la routine, « à traiter ».
create or replace function pg_temp.arrivee(p_siren text, p_ttc numeric, p_ht numeric, p_num text) returns uuid language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid;
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_s, v_f;
  perform pg_temp.lire(v_s, p_siren, p_num, p_ttc, p_ht);
  return v_f;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7190001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7190002');
grant select on ids_a, ids_b to public;
do $$
declare q text := 'alice-marqa@exemple.test'; v uuid; s text := pg_temp.siren('7190003');
begin
  perform pg_temp.devant('espace-a');
  perform public.regler_lecture_factures_moteur('notre_code', q);
  perform pg_temp.garder('F1', (select fournisseur_id from ids_a)); perform pg_temp.garder('AG1', (select agence_id from ids_a));
  select agence_id into v from public.creer_agence_et_fournisseur(null, s, 'Fournisseur Deux', 'Agence Nord', 'Nord', q); perform pg_temp.garder('AG2N', v);
  perform pg_temp.garder('F2', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  select agence_id into v from public.creer_agence_et_fournisseur(null, s, 'Fournisseur Deux', 'Agence Sud', 'Sud', q); perform pg_temp.garder('AG2S', v);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier A3', null, null, null, 50000, 'en_cours', null, null, q));
  perform pg_temp.garder('CH2', public.creer_chantier('Chantier A3 bis', null, null, null, 50000, 'en_cours', null, null, q));
end $$;

-- ------------------------------------------------------------------ A4-3, A4-16 : la saisie n'est plus comptée par la base ; factures_compter (le serveur, contrôles passés) la fait compter
do $$
declare r jsonb; m uuid; ch uuid := pg_temp.id('CH'); n integer; e0 numeric; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  e0 := coalesce(pg_temp.engage(ch), 0);
  r := pg_temp.saisir(pg_temp.id('F1'), 1200, 1000, ch); m := pg_temp.garder('M1', (r ->> 'facture_id')::uuid);
  perform pg_temp.egal((r ->> 'compte') || '/' || (r ->> 'raison'), 'false/controles_a_passer', 'A4-16 : la base ne fait plus compter toute seule');
  perform pg_temp.egal(pg_temp.statut(m) || (select count(*)::text from public.factures_decisions where facture_id = m), 'a_valider0', 'A4-16 : rien d''écrit');
  perform pg_temp.egal(coalesce(pg_temp.engage(ch), 0), e0, 'A4-3 : rien d''engagé avant les contrôles');
  perform pg_temp.egal((public.factures_compter(m, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'A4-3 : contrôles passés, le serveur la fait compter');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 1000::numeric, 'A4-3 : le HT est engagé');
  perform pg_temp.egal(public.facture_main_faire_compter(m), null::text, 'A4-16 : une saisie qui compte : null, comme avant');
end $$;

-- ------------------------------------------------------------------ A4-5, A4-8 : la seconde saisie identique : la base ne la retient plus par « saisie_en_double », les contrôles le font
do $$
declare r jsonb; m uuid; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  r := pg_temp.saisir(pg_temp.id('F1'), 1200, 1000); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'raison'), 'controles_a_passer', 'A4-5 : enregistrée, à contrôler');
  perform pg_temp.egal((r -> 'avertissements') ? 'doublon_probable', true, 'A4-5 : l''avertissement reste');
  perform pg_temp.egal(public.facture_saisie_en_double(m), true, 'A4-5 : la base sait toujours que c''est la même saisie (annulation d''un rejet)');
  perform pg_temp.egal(pg_temp.statut(m), 'a_valider', 'A4-8 : elle ne compte pas');
end $$;

-- ------------------------------------------------------------------ A4-10, A4-13, A4-11 : la question passe avant les contrôles ; « Non » ; « Oui » sur une saisie qui ne comptait pas
do $$
declare r jsonb; m uuid; a uuid; m2 uuid; a2 uuid; s text := pg_temp.siren('7190001');
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(s, 700, 580, 'FA-700');
  r := pg_temp.saisir(pg_temp.id('F1'), 700, 600); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal(r ->> 'raison', 'meme_facture_a_trancher', 'A4-13 : la question passe avant les contrôles');
  r := public.factures_refuser_meme(m, a);
  perform pg_temp.egal((r ->> 'compte') || '/' || (r ->> 'raison'), 'false/controles_a_passer', 'A4-10 : après le « Non », à contrôler');
  perform pg_temp.egal(pg_temp.statut(m), 'a_valider', 'A4-10 : rien d''écrit par la base');
  perform pg_temp.egal((select count(distinct facture_id)::int from public.factures_controles_a_refaire where facture_id in (m, a) and raison = 'meme_facture'), 2, 'A4-10 : après le « Non », les deux factures sont à recontrôler');
  a2 := pg_temp.arrivee(s, 800, 660, 'FA-800');
  r := pg_temp.saisir(pg_temp.id('F1'), 800, 700); m2 := (r ->> 'facture_id')::uuid;
  r := public.factures_confirmer_meme(m2, a2);
  perform pg_temp.egal((r ->> 'compte') || '/' || (r ->> 'raison'), 'false/controles_a_passer', 'A4-11 : « Oui » : la saisie attend les contrôles du PDF');
  perform pg_temp.egal(pg_temp.statut(m2) || '/' || pg_temp.statut(a2), 'a_valider/refusee', 'A4-11 : elle reste « à traiter », l''arrivée est rejetée');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = m2 and nullif(fichier_path, '') is not null), 1, 'A4-11 : elle reçoit son PDF');
  perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = m2), false, 'A4-11 : elle n''est plus « sans PDF »');
end $$;

-- ------------------------------------------------------------------ A4-16 : retour arrière (deux fois) : le corps de 191 ; puis remise
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/196-revenir.sql
\ir ../scripts/196-revenir.sql
do $$
begin
  perform pg_temp.egal((select prosrc like '%saisie_en_double%' and prosrc like '%update public.factures set%' from pg_proc where oid = to_regprocedure('public.facture_main_faire_compter(uuid)')), true, 'A4-16 : retour arrière : le corps de 191');
end $$;
\ir ../migrations/196_facture_main_controles.sql
do $$ begin
  perform pg_temp.egal((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.facture_main_faire_compter(uuid)')), (select corps from avant196), 'A4-16 : rejouer 196 remet tout');
end $$;
reset role;
select set_config('app.par_ou', '', false);
