-- 198 : « CE SONT DEUX FACTURES DIFFÉRENTES » (migration 198, brief R9d). Données INVENTÉES seulement (espaces espace-a et espace-b).
-- Chaque message commence par le nom du test du brief (R9d-Bn). Base allumée. « node outils/base/tester.js --seul 198 ». La routine de lecture réelle : tester-lecture.mjs (R9d-L1).
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ R9d-B16 : le retour arrière se joue deux fois (base sans aucune annulation), puis 128 seul et 198 se rejouent
\ir ../scripts/198-revenir.sql
\ir ../scripts/198-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.factures_defaire_meme(uuid, uuid)')::text, null, 'R9d-B16 : la fonction est retirée');
  perform pg_temp.egal(has_column_privilege('porte', 'public.lignes_facture_lues', 'archive_le', 'update'), false, 'R9d-B16 : le droit neuf est repris');
end $$;
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/198_deux_factures_differentes.sql
\ir ../migrations/198_deux_factures_differentes.sql
-- 128 SEULE, par-dessus 198 : les règles de lecture et l'index refait restent (vérifié AVANT tout nouveau passage de 198).
\ir ../migrations/128_meme_facture_oui.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_policies where policyname in ('factures_scans_defaits', 'factures_meme_confirmes_defaits', 'lignes_facture_lues_defaites') and permissive = 'RESTRICTIVE'), 3, 'R9d-B16 : après un rejeu de 128 seul, les trois règles de lecture restent');
  perform pg_temp.egal((select indexdef like '%autre_id%' from pg_indexes where indexname = 'factures_meme_confirmes_une_par_saisie'), true, 'R9d-B16 : après un rejeu de 128 seul, l''index refait reste');
end $$;
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/198_deux_factures_differentes.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_policies where policyname in ('factures_scans_defaits', 'factures_meme_confirmes_defaits', 'lignes_facture_lues_defaites') and permissive = 'RESTRICTIVE'), 3, 'R9d-B16 : les trois règles de lecture');
  perform pg_temp.egal((select indexdef like '%autre_id%' from pg_indexes where indexname = 'factures_meme_confirmes_une_par_saisie'), true, 'R9d-B16 : l''index refait');
end $$;

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' else 'alice-marqb@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
create temp table p198 (nom text primary key, v text);
grant select, insert, update on p198 to public;
create or replace function pg_temp.garder(p text, v text) returns text language sql as $$ insert into p198 values (p, v) on conflict (nom) do update set v = excluded.v returning v $$;
create or replace function pg_temp.lu(p text) returns uuid language sql as $$ select v::uuid from p198 where nom = p $$;
-- porte(requête) : la requête jouée SOUS LE RÔLE DE LA PORTE (comme en production), son résultat en texte, puis retour au rôle d'avant.
create or replace function pg_temp.porte(p_sql text) returns text language plpgsql as $$
declare v_role text := current_user; v text;
begin
  set role porte;
  begin execute p_sql into v; exception when others then execute format('set role %I', v_role); raise; end;
  execute format('set role %I', v_role);
  return v;
end $$;
-- refus(rôle, requête) : le code du refus (« detail »), ou le code SQL ; « ok » si elle passe. Rien n'est gardé.
create or replace function pg_temp.refus(p_role text, p_sql text) returns text language plpgsql as $$
declare v_role text := current_user; v_d text;
begin
  begin
    execute format('set role %I', p_role);
    execute p_sql;
    raise exception 'annuler' using errcode = 'P0002';
  exception
    when sqlstate 'P0002' then v_d := 'ok';
    when others then get stacked diagnostics v_d = pg_exception_detail; v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  execute format('set role %I', v_role);
  return v_d;
end $$;
-- tout(table) : TOUTES les lignes de la table, hors sécurité par ligne (le propriétaire, le temps du comptage) : les scans cachés y sont.
create or replace function pg_temp.tout(p_table text) returns integer language plpgsql as $$
declare v_role text := current_user; n integer;
begin
  reset role;
  execute format('alter table public.%I no force row level security', p_table);
  execute format('select count(*) from public.%I', p_table) into n;
  execute format('alter table public.%I force row level security', p_table);
  execute format('set role %I', v_role);
  return n;
end $$;
create or replace function pg_temp.instantane() returns jsonb language sql as $$
  select jsonb_object_agg(t, pg_temp.tout(t)) from unnest(array['factures_scans', 'factures_meme_confirmes', 'factures_meme_refus', 'factures_meme_defaits', 'lignes_facture_lues', 'lignes_facture_articles', 'factures_decisions', 'factures_corrections', 'journal_modifications']) t
$$;
create or replace function pg_temp.lire_scan(p_scan uuid, p_siren text, p_num text, p_ttc numeric, p_ht numeric, p_date date) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', s.id || '/1', s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur lu', p_num, p_date, p_ht, p_ttc - p_ht, p_ttc, 'facture',
         jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren))
    from public.factures_scans s where s.id = p_scan;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- arrivee(SIREN, TTC, HT, numéro) : une facture arrivée par Courrier, puis lue.
create or replace function pg_temp.arrivee(p_siren text, p_ttc numeric, p_ht numeric, p_num text, p_date date default date '2026-12-01') returns uuid language plpgsql as $$
declare v_role text := current_user; v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid;
begin
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, public.factures_scans.facture_id into v_s, v_f;
  execute format('set role %I', v_role);
  perform pg_temp.lire_scan(v_s, p_siren, p_num, p_ttc, p_ht, p_date);
  return v_f;
end $$;
create or replace function pg_temp.saisir(p_four uuid, p_ttc numeric, p_ht numeric, p_ch uuid default null, p_date date default date '2026-12-01') returns jsonb language sql as $$
  select pg_temp.porte(format('select public.factures_saisir_main(%L, %L, %L, null, %L, %L, null)', p_four, p_ttc, p_date, p_ht, p_ch))::jsonb
$$;
create or replace function pg_temp.oui(m uuid, a uuid) returns jsonb language sql as $$ select pg_temp.porte(format('select public.factures_confirmer_meme(%L, %L)', m, a))::jsonb $$;
create or replace function pg_temp.defaire(m uuid, a uuid) returns jsonb language sql as $$ select pg_temp.porte(format('select public.factures_defaire_meme(%L, %L)', m, a))::jsonb $$;
create or replace function pg_temp.sql_defaire(m uuid, a uuid) returns text language sql as $$ select format('select public.factures_defaire_meme(%L, %L)', m, a) $$;
-- lignes_du_pdf(M) : la routine lit le scan du « Oui », pose les lignes (une fois) et leurs liens.
create or replace function pg_temp.lignes_du_pdf(p_m uuid, p_siren text, p_num text, p_ttc numeric, p_ht numeric, p_date date default date '2026-12-01') returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true); v_scan uuid;
begin
  select scan_id into v_scan from public.factures_meme_confirmes where manuelle_id = p_m;
  perform pg_temp.lire_scan(v_scan, p_siren, p_num, p_ttc, p_ht, p_date);
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  perform public.saisie_main_poser_lignes(p_m, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'REF-1', 'designation', 'Ciment (inventé)', 'quantite', 2, 'unite', 'sac', 'prix_unitaire_ht', p_ht / 2, 'montant_ht', p_ht)), 'robot:lecture');
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', 'robot:routine', false); perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.porte('select public.relier_lignes_saisies_main(50)');
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false); perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
create or replace function pg_temp.f(p uuid, p_col text) returns text language plpgsql as $$
declare v text; begin execute format('select %s::text from public.factures where id = %L', p_col, p) into v; return v; end $$;
-- ce_que_lisent_les_controles(A) : la facture, ses lignes en cours, ses scans lus et les « doublons possibles » qui la nomment (hors dates de modification et de décision).
create or replace function pg_temp.ce_que_lisent_les_controles(p uuid) returns text language sql as $$
  select jsonb_build_object(
    'facture', (select to_jsonb(f) - array['modifie_le', 'modifie_par', 'par_ou', 'decide_le', 'decide_par', 'date_decision'] from public.factures f where f.id = p),
    'lignes', (select count(*) from public.lignes_facture_lues l where l.facture_id = p and l.archive_le is null),
    'scans', (select count(*) from public.factures_scans s where s.facture_id = p),
    'doublons', (select count(*) from public.v_factures_doublons_possibles d where p in (d.facture_id, d.autre_facture_id)))::text
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7121001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7121002');
grant select on ids_a, ids_b to public;
reset role;
select pg_temp.devant('espace-a');
set role porte;
select public.regler_lecture_factures_moteur('notre_code', 'alice-marqa@exemple.test');
reset role;

-- ------------------------------------------------------------------ R9d-B1, B2, B5, B7, B8, B13, B14 : « Oui » sur une saisie qui compte, lignes posées, clic
set role porte;
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_ch uuid := (select chantier_id from ids_a); v_siren text := pg_temp.siren('7121001');
  v_m uuid; v_a uuid; v_avant jsonb; v_r jsonb; v_cpt jsonb; v_apres jsonb; v_engage numeric; v_lignes int; v_liens int; v_q text;
begin
  perform pg_temp.devant('espace-a');
  select engage_ht into v_engage from public.v_budget_chantiers where chantier_id = v_ch;
  v_m := (pg_temp.saisir(v_four, 1200, 1000, v_ch) ->> 'facture_id')::uuid;
  perform pg_temp.egal(public.statut_de_facture(v_m)::text, 'acceptee', 'R9d-B1 : la saisie compte');
  select to_jsonb(f) - array['modifie_le', 'modifie_par', 'par_ou'] into v_avant from public.factures f where f.id = v_m;
  v_a := pg_temp.arrivee(v_siren, 1200, 1000, 'FA-1200');
  perform pg_temp.egal((pg_temp.oui(v_m, v_a) ->> 'ok')::boolean, true, 'R9d-B1 : le « Oui »');
  perform pg_temp.lignes_du_pdf(v_m, v_siren, 'FA-1200', 1200, 1000);
  select count(*) into v_lignes from public.lignes_facture_lues where facture_id = v_m and archive_le is null;
  select count(*) into v_liens from public.lignes_facture_articles x join public.lignes_facture_lues l on l.id = x.ligne_id where l.facture_id = v_m and x.archive_le is null;
  perform pg_temp.egal(v_lignes, 1, 'R9d-B5 : une ligne posée par la routine');
  perform pg_temp.egal(v_liens, 1, 'R9d-B5 : son lien d''article');
  perform pg_temp.egal((select a_defaire from public.v_factures_meme_confirmees where manuelle_id = v_m), true, 'R9d-B1 : le bouton est proposé');
  v_cpt := pg_temp.instantane();
  v_r := pg_temp.defaire(v_m, v_a);
  perform pg_temp.egal((v_r ->> 'ok')::boolean, true, 'R9d-B1 : ok');
  perform pg_temp.egal(v_r ->> 'recue_retour', 'a_traiter', 'R9d-B3 : A n''avait pas d''agence : elle revient « à traiter »');
  perform pg_temp.egal((v_r ->> 'saisie_compte')::boolean, true, 'R9d-B1 : la saisie compte');
  perform pg_temp.egal((v_r ->> 'lignes_archivees')::int, 1, 'R9d-B5 : lignes_archivees');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_m), true, 'R9d-B1 : M est « à réclamer »');
  perform pg_temp.egal(pg_temp.f(v_m, 'numero'), null, 'R9d-B1 : M sans numéro');
  perform pg_temp.egal(pg_temp.f(v_m, 'fichier_path'), null, 'R9d-B1 : M sans fichier');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_m), 0, 'R9d-B1 : aucun scan lu pour M');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_m and archive_le is null), 0, 'R9d-B5 : aucune ligne en cours');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles x join public.lignes_facture_lues l on l.id = x.ligne_id where l.facture_id = v_m and x.archive_le is null), 0, 'R9d-B5 : aucun lien en cours');
  select to_jsonb(f) - array['modifie_le', 'modifie_par', 'par_ou'] into v_apres from public.factures f where f.id = v_m;
  perform pg_temp.egal((select coalesce(string_agg(k, ',' order by k), '') from jsonb_object_keys(v_apres) k where v_apres -> k is distinct from v_avant -> k and k not in ('decide_le')), '', 'R9d-B2 : la saisie dit la même chose qu''avant le « Oui »');
  perform pg_temp.egal(pg_temp.f(v_a, 'numero'), 'FA-1200', 'R9d-B1 : A garde son numéro');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = v_ch) - v_engage, 1000::numeric, 'R9d-B1 : la saisie dans « engagé », une fois');
  -- B7
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = v_m and autre_id = v_a), 0, 'R9d-B7 : la question n''est plus posée');
  perform pg_temp.egal(public.facture_meme_a_trancher(v_m) or public.facture_meme_a_trancher(v_a) or public.facture_meme_confirmee(v_m) or public.facture_meme_confirmee(v_a), false, 'R9d-B7 : ni à trancher ni confirmée');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_confirmees where manuelle_id = v_m), 0, 'R9d-B7 : plus de bandeau');
  -- B8
  perform pg_temp.egal((select count(*)::int from public.v_factures_doublons_possibles d where d.facture_id in (v_m, v_a) or d.autre_facture_id in (v_m, v_a)), 0, 'R9d-B8 : aucun doublon de numéro');
  perform pg_temp.egal((select i.numero_normalise from public.factures_identite i where i.id = v_m), null, 'R9d-B8 : M sans clé de numéro');
  -- B13 : rien n'est supprimé
  perform pg_temp.egal((select coalesce(string_agg(k, ','), '') from jsonb_object_keys(v_cpt) k where (pg_temp.instantane() ->> k)::int < (v_cpt ->> k)::int), '', 'R9d-B13 : aucune table ne perd une ligne');
  -- B14
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where apres ->> 'quoi' = 'deux factures différentes' and enregistrement_id in (v_m, v_a) and qui = 'alice-marqa@exemple.test' and par_ou = 'ecran'), 2, 'R9d-B14 : une ligne sur M, une sur A');
  perform pg_temp.egal((select decision from public.factures_decisions where facture_id = v_a order by rang desc limit 1)::text, 'rejet_annule', 'R9d-B14 : la décision sur A');
  -- B12
  v_cpt := pg_temp.instantane();
  v_r := pg_temp.defaire(v_m, v_a);
  perform pg_temp.egal((v_r ->> 'deja_fait')::boolean, true, 'R9d-B12 : second clic : déjà fait');
  perform pg_temp.egal(pg_temp.instantane(), v_cpt, 'R9d-B12 : second clic : rien d''écrit');
  -- B9 : plus tard, une autre facture du même montant : question, « Oui », PDF lu et lignes posées
  v_a := pg_temp.arrivee(v_siren, 1200, 1000, 'FA-1201');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = v_m and autre_id = v_a), 1, 'R9d-B9 : la question est posée de nouveau, pour l''autre facture');
  perform pg_temp.egal((pg_temp.oui(v_m, v_a) ->> 'ok')::boolean, true, 'R9d-B9 : « Oui » marche');
  perform pg_temp.lignes_du_pdf(v_m, v_siren, 'FA-1201', 1200, 1000);
  perform pg_temp.egal(pg_temp.f(v_m, 'numero'), 'FA-1201', 'R9d-B9 : son PDF se lit');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_m and archive_le is null), 1, 'R9d-B9 : ses lignes sont posées');
  -- et ce second « Oui » s'annule aussi
  perform pg_temp.egal((pg_temp.defaire(v_m, v_a) ->> 'ok')::boolean, true, 'R9d-B9 : un second « Oui » s''annule aussi');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_m), true, 'R9d-B9 : M de nouveau « à réclamer »');
end $$;
reset role;

-- ------------------------------------------------------------------ R9d-B1 (suite), B6 : A comptait avant le « Oui » ; « Prendre la valeur du PDF » puis clic
set role porte;
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_ag uuid := (select agence_id from ids_a); v_ch uuid := (select chantier_id from ids_a); v_siren text := pg_temp.siren('7121001');
  v_m uuid; v_a uuid; v_r jsonb; v_engage numeric; v_de_a text;
begin
  perform pg_temp.devant('espace-a');
  v_a := pg_temp.arrivee(v_siren, 2400, 2000, 'FA-2400', date '2026-11-05');
  perform pg_temp.porte(format('select public.factures_compter(%L, %L, %L)', v_a, v_ag, 'alice-marqa@exemple.test'));
  perform pg_temp.porte(format('select public.relier_facture_chantier(%L, %L, %L)', v_a, v_ch, 'alice-marqa@exemple.test'));
  perform pg_temp.egal(public.statut_de_facture(v_a)::text, 'acceptee', 'R9d-B1 : A compte avant');
  v_de_a := pg_temp.ce_que_lisent_les_controles(v_a);
  select engage_ht into v_engage from public.v_budget_chantiers where chantier_id = v_ch;
  v_m := (pg_temp.saisir(v_four, 2400, 1900, v_ch, date '2026-11-04') ->> 'facture_id')::uuid;
  perform pg_temp.oui(v_m, v_a);
  perform pg_temp.lignes_du_pdf(v_m, v_siren, 'FA-2400', 2400, 2000, date '2026-11-05');
  perform pg_temp.porte(format('select public.factures_trancher_ecart_saisie(%L, %L, %L)', v_m, 'montant_ht', 'pdf'));
  perform pg_temp.porte(format('select public.factures_trancher_ecart_saisie(%L, %L, %L)', v_m, 'date_facture', 'pdf'));
  perform pg_temp.egal(pg_temp.f(v_m, 'montant_ht'), '2000.00', 'R9d-B6 : la valeur du PDF est prise');
  v_r := pg_temp.defaire(v_m, v_a);
  perform pg_temp.egal(v_r ->> 'recue_retour', 'acceptee', 'R9d-B1 : A compte de nouveau');
  perform pg_temp.egal(pg_temp.f(v_m, 'montant_ht'), '1900.00', 'R9d-B6 : le HT tapé');
  perform pg_temp.egal(pg_temp.f(v_m, 'montant_tva'), '500.00', 'R9d-B6 : la TVA tapée');
  perform pg_temp.egal(pg_temp.f(v_m, 'montant_ttc'), '2400.00', 'R9d-B6 : le TTC tapé');
  perform pg_temp.egal(pg_temp.f(v_m, 'date_facture'), '2026-11-04', 'R9d-B6 : la date tapée');
  perform pg_temp.egal((v_r -> 'champs_remis')::text, '["date_facture", "montant_ht", "montant_tva", "montant_ttc"]', 'R9d-B6 : champs_remis');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = v_ch) - v_engage, 1900::numeric, 'R9d-B1 : les deux comptent, chacune une fois (A déjà là, plus la saisie)');
  perform pg_temp.garder('M2', v_m::text); perform pg_temp.garder('A2', v_a::text);
  -- R9d-1 (C9) : ce que les contrôles de A lisent d'elle est le même qu'avant le « Oui »
  perform pg_temp.egal(pg_temp.ce_que_lisent_les_controles(v_a), v_de_a, 'R9d-1 : les entrées des contrôles de A sont celles d''avant le « Oui »');
end $$;
reset role;

-- ------------------------------------------------------------------ R9d-B4 : la saisie ne compte pas encore (agence à choisir)
set role porte;
do $$
declare v_qui text := 'alice-marqa@exemple.test'; v_four uuid; v_siren text := pg_temp.siren('7121003'); v_m uuid; v_a uuid; v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  select a.entreprise_id into v_four from public.creer_agence_et_fournisseur(v_siren || '00012', null, 'Fournisseur deux agences (inventé)', 'Agence une', 'Ville une', v_qui) a;
  perform public.creer_agence_et_fournisseur(v_siren || '00020', null, 'Fournisseur deux agences (inventé)', 'Agence deux', 'Ville deux', v_qui);
  perform pg_temp.devant('espace-a');
  v_m := (pg_temp.saisir(v_four, 360, 300) ->> 'facture_id')::uuid;
  v_a := pg_temp.arrivee(v_siren, 360, 300, 'FB-360');
  perform pg_temp.oui(v_m, v_a);
  v_r := pg_temp.defaire(v_m, v_a);
  perform pg_temp.egal((v_r ->> 'saisie_compte')::boolean, false, 'R9d-B4 : elle ne compte pas');
  perform pg_temp.egal(v_r ->> 'saisie_raison', 'agence_a_choisir', 'R9d-B4 : la raison');
  perform pg_temp.egal(public.statut_de_facture(v_a)::text, 'a_valider', 'R9d-B4 : A « à traiter »');
  perform pg_temp.egal(public.facture_est_a_reclamer(v_m), true, 'R9d-B4 : le clic est gardé');
end $$;
reset role;

-- ------------------------------------------------------------------ R9d-B11 : A déjà « à traiter » (rejet annulé à la main)
set role porte;
do $$
-- 250 : après un « Oui », le rejet de la reçue ne s'annule à la main que si la saisie ne compte pas : fournisseur à deux agences (celui de R9d-B4), agence à choisir.
declare v_four uuid; v_siren text := pg_temp.siren('7121003'); v_m uuid; v_a uuid; v_r jsonb;
begin
  perform pg_temp.devant('espace-a');
  select e.fournisseur_id into v_four from public.etablissements_fournisseur e join public.fournisseurs f on f.id = e.fournisseur_id where f.siren = v_siren limit 1;
  v_m := (pg_temp.saisir(v_four, 480, 400) ->> 'facture_id')::uuid;
  v_a := pg_temp.arrivee(v_siren, 480, 400, 'FA-480');
  perform pg_temp.oui(v_m, v_a);
  perform pg_temp.porte(format('select public.annuler_rejet_facture(%L, %L, %L)', v_a, 'Essai', 'alice-marqa@exemple.test'));
  v_r := pg_temp.defaire(v_m, v_a);
  perform pg_temp.egal(v_r ->> 'recue_retour', 'inchangee', 'R9d-B11 : rien à faire côté facture reçue');
end $$;
reset role;

-- ------------------------------------------------------------------ R9d-B10 : chaque refus, rien d'écrit
set role porte;
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_siren text := pg_temp.siren('7121001'); v_m uuid; v_a uuid; v_cpt jsonb; v_l uuid; v_n int := 0;
  -- un couple neuf avec son « Oui » et ses lignes
  v_ttc numeric;
begin
  perform pg_temp.devant('espace-a');
  v_cpt := pg_temp.instantane();
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M2'), gen_random_uuid())), 'couple_inconnu', 'R9d-B10 : facture inconnue');
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire((select facture_id from ids_a), pg_temp.lu('A2'))), 'couple_inconnu', 'R9d-B10 : aucun « Oui »');
  perform pg_temp.egal(pg_temp.instantane(), v_cpt, 'R9d-B10 : rien d''écrit');

  foreach v_ttc in array array[600, 720, 840, 960]::numeric[] loop
    perform pg_temp.devant('espace-a');
    v_m := (pg_temp.saisir(v_four, v_ttc, v_ttc / 1.2) ->> 'facture_id')::uuid;
    v_a := pg_temp.arrivee(v_siren, v_ttc, v_ttc / 1.2, 'FR-' || v_ttc);
    perform pg_temp.oui(v_m, v_a);
    perform pg_temp.lignes_du_pdf(v_m, v_siren, 'FR-' || v_ttc, v_ttc, v_ttc / 1.2);
    select id into v_l from public.lignes_facture_lues where facture_id = v_m and archive_le is null;
    perform pg_temp.garder('M' || v_ttc, v_m::text); perform pg_temp.garder('A' || v_ttc, v_a::text); perform pg_temp.garder('L' || v_ttc, v_l::text);
  end loop;
  perform pg_temp.devant('espace-a');
  -- 600 : la saisie rejetée ; 720 : la facture reçue rejetée pour un autre motif ; 840 : une ligne corrigée à la main ; 960 : archivée
  perform pg_temp.porte(format('select public.rejeter_facture(%L, %L, %L, null, %L, %L, null)', pg_temp.lu('M600'), 'erreur', 'Essai inventé', 'acceptee', 'alice-marqa@exemple.test'));
  -- 250 : tant que la saisie compte, le rejet de la reçue ne s'annule pas : la saisie est rejetée le temps de changer le motif, puis elle revient.
  perform pg_temp.egal(pg_temp.refus('porte', format('select public.annuler_rejet_facture(%L, %L, %L)', pg_temp.lu('A720'), 'Essai', 'alice-marqa@exemple.test')), 'rejet_annule_doublon', 'R9d-B10 : 250 : le rejet reste');
  perform pg_temp.porte(format('select public.rejeter_facture(%L, %L, %L, null, %L, %L, null)', pg_temp.lu('M720'), 'erreur', 'Essai inventé', 'acceptee', 'alice-marqa@exemple.test'));
  perform pg_temp.porte(format('select public.annuler_rejet_facture(%L, %L, %L)', pg_temp.lu('A720'), 'Essai', 'alice-marqa@exemple.test'));
  perform pg_temp.porte(format('select public.rejeter_facture(%L, %L, %L, null, %L, %L, null)', pg_temp.lu('A720'), 'erreur', 'Essai inventé', 'a_valider', 'alice-marqa@exemple.test'));
  perform pg_temp.porte(format('select public.annuler_rejet_facture(%L, %L, %L)', pg_temp.lu('M720'), 'Essai', 'alice-marqa@exemple.test'));
  perform pg_temp.porte(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lu('L840'), 'ligne_designation', 'Désignation reprise (inventée)'));
  reset role;
  -- L'archivage des factures n'existe plus (117) : on le pose à la main pour prouver le refus.
  alter table public.factures_identite disable trigger user;
  update public.factures_identite set archive_le = now(), archive_par = 'alice-marqa@exemple.test' where id = pg_temp.lu('M960');
  alter table public.factures_identite enable trigger user;
  set role porte;
  perform pg_temp.devant('espace-a');
  v_cpt := pg_temp.instantane();
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M600'), pg_temp.lu('A600'))), 'saisie_rejetee', 'R9d-B10 : saisie rejetée');
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M720'), pg_temp.lu('A720'))), 'recue_rejetee_autrement', 'R9d-B10 : reçue rejetée autrement');
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M840'), pg_temp.lu('A840'))), 'travail_sur_les_lignes', 'R9d-B10 : ligne corrigée à la main');
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M960'), pg_temp.lu('A960'))), 'facture_archivee', 'R9d-B10 : archivée');
  -- robot, n8n, personne inconnue
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M840'), pg_temp.lu('A840'))), 'voie_refusee', 'R9d-B10 : voie n8n');
  perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M840'), pg_temp.lu('A840'))), 'voie_refusee', 'R9d-B10 : voie d''un robot');
  perform pg_temp.entrer('espace-a', 'n8n'); perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(pg_temp.lu('M840'), pg_temp.lu('A840'))), 'qui_obligatoire', 'R9d-B10 : pas une personne');
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.instantane(), v_cpt, 'R9d-B10 : rien d''écrit après les refus');
end $$;
reset role;

-- ------------------------------------------------------------------ R9d-B15 : droits, autre espace, et le verrou des lignes (fermé à tout autre chemin que le bouton)
set role porte;
do $$
declare v_m uuid := pg_temp.lu('M840'); v_a uuid := pg_temp.lu('A840'); r text; v_maj text; v_marque text;
begin
  perform pg_temp.devant('espace-a');
  v_maj := format('update public.lignes_facture_lues set archive_le = now() where id = %L', pg_temp.lu('L960'));
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(pg_temp.refus(r, pg_temp.sql_defaire(v_m, v_a)), 'sqlstate:42501', 'R9d-B15 : fonction refusée à ' || r);
    perform pg_temp.egal(pg_temp.refus(r, 'select count(*) from public.v_factures_meme_confirmees'), 'sqlstate:42501', 'R9d-B15 : vue refusée à ' || r);
    perform pg_temp.egal(pg_temp.refus(r, 'select autre_id from public.factures_meme_defaits'), 'sqlstate:42501', 'R9d-B15 : la table (hors les colonnes de la règle) refusée à ' || r);
    perform pg_temp.egal(pg_temp.refus(r, 'insert into public.factures_meme_defaits (confirmation_id) values (null)'), 'sqlstate:42501', 'R9d-B15 : écriture refusée à ' || r);
  end loop;
  -- la porte sans la marque, avec les marques de la relecture, avec la marque du bouton mais sans annulation écrite ; l'assistant de même ; les robots de même
  perform pg_temp.egal(pg_temp.refus('porte', v_maj), 'sqlstate:42501', 'R9d-B15 : porte sans la marque');
  perform set_config('app.relecture_code', pg_temp.lu('M960')::text, false);
  perform set_config('app.rattachement_interne', pg_temp.lu('M960')::text, false);
  perform pg_temp.egal(pg_temp.refus('porte', v_maj), 'sqlstate:42501', 'R9d-B15 : porte avec les marques de la relecture');
  perform set_config('app.relecture_code', '', false); perform set_config('app.rattachement_interne', '', false);
  foreach v_marque in array array['ecran', 'assistant', 'assistant:claude', 'n8n', 'robot:routine'] loop
    perform set_config('app.par_ou', v_marque, false);
    perform set_config('app.defaire_meme', pg_temp.lu('M960')::text, false);
    perform pg_temp.egal(pg_temp.refus('porte', v_maj), 'sqlstate:42501', 'R9d-B15 : la marque seule, sans annulation écrite, voie ' || v_marque);
  end loop;
  perform set_config('app.par_ou', 'robot:lecture', false);
  perform pg_temp.egal(pg_temp.refus('robot_lecture', format('update public.lignes_facture_lues set archive_le = now() where id = %L', pg_temp.lu('L840'))), 'facture_decidee_figee', 'R9d-B15 : la marque du bouton n''ouvre rien au robot de lecture');
  perform pg_temp.egal(pg_temp.refus('porte', format('update public.lignes_facture_lues set designation = %L where id = %L', 'x', pg_temp.lu('L840'))), 'sqlstate:42501', 'R9d-B15 : la porte n''écrit que archive_le');
  perform set_config('app.defaire_meme', '', false);
  -- un autre espace ne voit ni n'annule rien
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.refus('porte', pg_temp.sql_defaire(v_m, v_a)), 'couple_inconnu', 'R9d-B15 : autre espace');
  perform pg_temp.egal(pg_temp.porte('select count(*) from public.v_factures_meme_confirmees'), '0', 'R9d-B15 : vue vide ailleurs');
  perform pg_temp.egal(pg_temp.porte('select count(*) from public.factures_meme_defaits'), '0', 'R9d-B15 : aucune annulation visible ailleurs');
end $$;
reset role;
-- Une ligne archivée par le bouton ne se désarchive pas par la porte, et la trace ne se modifie pas.
set role porte;
do $$ begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.refus('porte', 'update public.lignes_facture_lues set archive_le = null where archive_le is not null'), 'sqlstate:42501', 'R9d-B15 : pas de désarchivage');
  perform pg_temp.egal(pg_temp.refus('porte', 'update public.factures_meme_defaits set dernier_rang = 0'), 'sqlstate:42501', 'R9d-B15 : la trace ne se modifie pas');
end $$;
reset role;
-- Le retour arrière s'arrête dès qu'un clic a été fait (rien n'est retiré).
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.tout('factures_meme_defaits') > 0, true, 'R9d-B16 : des annulations existent');
end $$;
reset role;
\set ON_ERROR_STOP 0
begin;
\ir ../scripts/198-revenir.sql
rollback;
\set ON_ERROR_STOP 1
\ir aides.inc
set role porte;
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.factures_defaire_meme(uuid, uuid)') is not null, true, 'R9d-B16 : utilisé, le retour arrière ne retire rien (la fonction)');
end $$;
reset role;
