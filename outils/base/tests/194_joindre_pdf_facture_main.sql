-- 194 : « JOINDRE LE PDF » À UNE FACTURE SAISIE À LA MAIN (migration 194, brief A2). Données INVENTÉES seulement (espaces espace-a, espace-b). Chaque message commence par le critère (R13-Bn).
-- « node outils/base/tester.js --seul 194 ». La lecture est simulée par les MÊMES écritures que la routine ; la vraie routine est jouée par tester-lecture.mjs (R13-L1, L2).
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ R13-B8 : deux passages après un rejeu de 151 et de 191 ; aucune ligne écrite
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/196_facture_main_controles.sql
do $$
begin
  perform pg_temp.egal((select position('194 : début' in prosrc) from pg_proc where oid = to_regprocedure('public.factures_scans_cadenas()')), 0, 'R13-B8 : un rejeu de 151 seul retire la branche du cadenas');
  perform pg_temp.egal((select position('194 : début' in prosrc) from pg_proc where oid = to_regprocedure('public.scan_du_oui_a_lire(uuid)')), 0, 'R13-B8 : un rejeu de 191 seul remet ses trois fonctions');
end $$;
create temp table avant194 as select (select count(*) from public.factures_identite) as i, (select count(*) from public.factures_scans) as s, (select count(*) from public.journal_modifications) as j;
\ir ../migrations/194_joindre_pdf_facture_main.sql
create temp table corps194 as select p.oid::regprocedure::text as sig, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace;
\ir ../migrations/194_joindre_pdf_facture_main.sql
\ir aides.inc
do $$
declare x record;
begin
  select * into x from avant194;
  perform pg_temp.egal((select count(*) from public.factures_identite) = x.i and (select count(*) from public.factures_scans) = x.s and (select count(*) from public.journal_modifications) = x.j, true, 'R13-B8 : l''installation n''écrit aucune ligne');
  perform pg_temp.egal((select count(*)::int from corps194 c where c.def is distinct from (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(c.sig))), 0, 'R13-B8 : le second passage ne change aucune fonction');
  perform pg_temp.egal((select position('194 : début' in prosrc) > 0 from pg_proc where oid = to_regprocedure('public.factures_scans_cadenas()')), true, 'R13-B8 : 194 rejouée remet la branche');
  perform pg_temp.egal((select position('194 : début' in prosrc) > 0 from pg_proc where oid = to_regprocedure('public.scan_du_oui_a_lire(uuid)')), true, 'R13-B8 : et les trois fonctions');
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

-- ------------------------------------------------------------------ Les gestes du test
create or replace function pg_temp.ref(p uuid) returns text language sql as $$ select p::text || '/' || gen_random_uuid()::text $$;
create or replace function pg_temp.joindre(p uuid, p_ref text default null) returns text language sql as $$
  select pg_temp.detail_de(format('select public.factures_joindre_pdf(%L, %L, %L)', p, coalesce(p_ref, pg_temp.ref(p)), 'facture.pdf'))
$$;
create or replace function pg_temp.scan_joint(p uuid) returns uuid language sql as $$ select scan_id from public.factures_pdf_joints where facture_id = p $$;
create or replace function pg_temp.comptes() returns text language sql as $$
  select (select count(*) from public.factures_scans) || '/' || (select count(*) from public.factures_pdf_joints) || '/' || (select count(*) from public.factures_corrections) || '/' || (select count(*) from public.journal_modifications)
$$;
-- Une saisie qui compte, comme le test 196 : saisie, puis factures_compter (le serveur, contrôles passés).
create or replace function pg_temp.qui_compte(p_ttc numeric, p_ht numeric, p_ch uuid default null, p_date date default date '2026-12-01') returns uuid language plpgsql as $$
declare m uuid;
begin
  m := (pg_temp.saisir(pg_temp.id('F1'), p_ttc, p_ht, p_ch, null, p_date) ->> 'facture_id')::uuid;
  perform public.factures_compter(m, pg_temp.id('AG1'), 'alice-marqa@exemple.test');
  return m;
end $$;
-- essayer(requête d'insertion d'un scan) : le refus, ou « ok » (l'écriture est annulée dans les deux cas).
create or replace function pg_temp.essayer_scan(p_facture uuid, p_marque uuid, p_chemin text default null, p_numero text default null, p_ref text default null) returns text language plpgsql as $$
declare v_ref text := coalesce(p_ref, pg_temp.ref(p_facture)); v_d text := 'ok';
begin
  begin
    perform set_config('app.joindre_pdf_porte', coalesce(p_marque::text, ''), true);
    if p_numero is null then
      insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, extraction_erreur)
      values ('courriel:courrier', v_ref, p_facture, coalesce(p_chemin, 'courrier/' || v_ref), 'x.pdf', 'lecture non branchée');
    else   -- la porte n'a pas le droit de colonne « numero » : refus avant même le cadenas
      insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, numero, extraction_erreur)
      values ('courriel:courrier', v_ref, p_facture, coalesce(p_chemin, 'courrier/' || v_ref), 'x.pdf', p_numero, 'lecture non branchée');
    end if;
    raise exception 'annule';
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    if coalesce(v_d, '') = '' then v_d := case when sqlerrm = 'annule' then 'ok' else 'sqlstate:' || sqlstate end; end if;
  end;
  return v_d;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ R13-B1, B5, L3 : une saisie qui compte reçoit son PDF, qui est lu
do $$
declare r jsonb; m uuid; ch uuid := pg_temp.id('CH'); e0 numeric; v_scan uuid; v_lu uuid; s text := pg_temp.siren('7190001'); v_ref text;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.garder('M1', pg_temp.qui_compte(12000, 10000, ch));
  e0 := pg_temp.engage(ch);
  perform pg_temp.egal(pg_temp.statut(m), 'acceptee', 'R13-B1 : la saisie compte');
  v_ref := pg_temp.ref(m);
  r := public.factures_joindre_pdf(m, v_ref, 'facture.pdf');
  perform pg_temp.egal(r, jsonb_build_object('ok', true, 'facture_id', m, 'lecture', 'en_attente', 'compte', true), 'R13-B1 : la réponse');
  perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = m), false, 'R13-B1 : plus à réclamer');
  perform pg_temp.egal(pg_temp.statut(m) || (select count(*)::text from public.factures_decisions where facture_id = m), 'acceptee1', 'R13-B1 : toujours acceptée, aucune décision de plus');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'R13-B1 : l''engagé est identique');
  perform pg_temp.egal((select count(*)::int from public.factures_pdf_joints where facture_id = m), 1, 'R13-B1 : une trace');
  perform pg_temp.egal((select fichier_path from public.factures where id = m), 'courrier/' || v_ref, 'R13-B1 : le PDF s''affiche');
  -- La lecture : ce scan, et lui seul sur une facture décidée ; une lecture qui dit « avoir » ne change ni le type ni le signe.
  v_scan := pg_temp.scan_joint(m);
  perform pg_temp.egal((select count(*)::int from public.factures_scans x where public.scan_du_oui_a_lire(x.id)), 1, 'R13-L3 : le scan joint est à lire, et lui seul');
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), true, 'R13-L3 : c''est lui');
  perform pg_temp.egal(pg_temp.lignes(m), 'scan_refuse', 'R13-L3 : aucune ligne avant la lecture');
  v_lu := pg_temp.lire(v_scan, s, 'FA-12000', 12000, 10150, date '2026-12-09');
  perform pg_temp.egal((select type_document from public.factures where id = m), 'facture', 'R13-B5 : le type reste « facture »');
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'R13-L3 : le scan affiché est la lecture du PDF');
  perform pg_temp.egal(public.valeur_lue_entete(m, 'montant_ht')::numeric, 10150::numeric, 'R13-L3 : la valeur lue est celle du PDF');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m) > 0, true, 'R13-L3 : l''écart se voit');
  perform pg_temp.egal((select montant_ht from public.factures where id = m), 10000::numeric, 'R13-L3 : la saisie reste en vigueur');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'R13-L3 : l''engagé ne bouge pas');
  perform pg_temp.egal(pg_temp.lignes(m), '2', 'R13-L3 : les lignes sont posées');
  perform pg_temp.egal(pg_temp.lignes(m), 'lignes_deja_la', 'R13-L3 : une seule fois');
  perform pg_temp.egal(pg_temp.relier(), '{"factures": 1, "erreurs": 0}'::jsonb, 'R13-L3 : la passe les relie');
  perform pg_temp.egal(pg_temp.joindre(m), 'deja_rattachee', 'R13-B3 : un second PDF');
end $$;

-- R13-B5 : la lecture qui dit « avoir » (par les écritures de la routine) ne change ni le type ni le signe.
do $$
declare m uuid; v_scan uuid; s text := pg_temp.siren('7190001'); v_n uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.qui_compte(620, 500, null, date '2026-12-02');
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-B5 : joint');
  v_scan := pg_temp.scan_joint(m);
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', x.id || '/1', x.facture_id, x.fichier_path, x.piece_jointe, 'AV-1', date '2026-12-02', 500, 120, 620, 'avoir', jsonb_build_object('numero', 'AV-1', 'fournisseur', jsonb_build_object('siren', s))
    from public.factures_scans x where x.id = v_scan;
  set role porte;
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select type_document || '/' || montant_ttc::numeric(10,0)::text from public.factures where id = m), 'facture/620', 'R13-B5 : ni le type ni le signe ne changent');
end $$;

-- ------------------------------------------------------------------ R13-B2 : une saisie « à traiter » reste à traiter ; lue avant de compter, le PDF lu s'affiche
do $$
declare m uuid; v_scan uuid; v_lu uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.garder('M2', (pg_temp.saisir(pg_temp.id('F1'), 840, 700, null, null, date '2026-12-03') ->> 'facture_id')::uuid);
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-B2 : joint');
  perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = m), false, 'R13-B2 : plus à réclamer');
  perform pg_temp.egal(pg_temp.statut(m) || (select count(*)::text from public.factures_decisions where facture_id = m), 'a_valider0', 'R13-B2 : toujours « à traiter », elle ne compte pas');
  v_scan := pg_temp.scan_joint(m);
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), false, 'R13-B2 : lue par le chemin ordinaire d''une facture « à traiter »');
  v_lu := pg_temp.lire(v_scan, s, 'FA-840', 840, 710);
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'R13-L3 (C11) : le scan affiché est la lecture');
  perform public.factures_compter(m, pg_temp.id('AG1'), q);
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'R13-L3 (C11) : comptée ensuite, le PDF lu reste affiché');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m) > 0, true, 'R13-L3 (C11) : l''écart se voit');
end $$;

-- R13-L3 (C11) : une saisie qui s'est mise à compter ENTRE le dépôt et la lecture (forcée par la base : le serveur refuse tant qu'elle n'est pas lue, R13-C4) : le PDF lu s'affiche.
do $$
declare m uuid; v_scan uuid; v_lu uuid; s text := pg_temp.siren('7190001');
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 960, 800, null, null, date '2026-12-04') ->> 'facture_id')::uuid;
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-L3 : joint');
  v_scan := pg_temp.scan_joint(m);
  perform public.factures_compter(m, pg_temp.id('AG1'), 'alice-marqa@exemple.test');
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), true, 'R13-L3 : le PDF reste à lire');
  v_lu := pg_temp.lire(v_scan, s, 'FA-960', 960, 810);
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'R13-L3 (C11) : le scan affiché est la lecture');
end $$;

-- R13-L3 : « Rejeter » puis « Annuler le rejet » AVANT la fin de la lecture, sur une saisie qui compte : la lecture s'affiche quand même et ses lignes se posent ; même chose après un « Oui » (191).
do $$
declare m uuid; a uuid; v_scan uuid; v_lu uuid; v_voie text; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  foreach v_voie in array array['PDF joint', '« Oui »'] loop
    if v_voie = 'PDF joint' then
      m := pg_temp.qui_compte(1234.8, 1029, null, date '2026-12-08');
      perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-L3 : joint');
      v_scan := pg_temp.scan_joint(m);
    else
      m := pg_temp.qui_compte(1357.2, 1131, null, date '2026-12-11');
      a := pg_temp.arrivee((select siren from public.fournisseurs where id = pg_temp.id('F1')), 1357.2, 1131, 'OUI-1');
      perform public.factures_confirmer_meme(m, a);
      select c.scan_id into v_scan from public.factures_meme_confirmes c where c.manuelle_id = m;
    end if;
    perform pg_sleep(0.05);
    perform public.rejeter_facture(m, 'erreur', 'Essai du test', null, 'acceptee', q, null);
    perform pg_sleep(0.05);
    perform public.annuler_rejet_facture(m, 'Essai du test', q);
    perform pg_temp.egal(pg_temp.statut(m), 'acceptee', 'R13-L3 (' || v_voie || ') : elle compte de nouveau');
    perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), true, 'R13-L3 (' || v_voie || ') : le PDF reste à lire');
    perform pg_sleep(0.05);
    v_lu := pg_temp.lire(v_scan, s, 'FA-RJ-' || v_voie, case v_voie when 'PDF joint' then 1234.8 else 1357.2 end, case v_voie when 'PDF joint' then 1029 else 1131 end);
    perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'R13-L3 (' || v_voie || ') : rejet annulé avant la lecture : le scan affiché est la lecture');
    perform pg_temp.egal((select extraction_erreur from public.factures where id = m), null::text, 'R13-L3 (' || v_voie || ') : plus de « lecture non branchée »');
    perform pg_temp.egal(pg_temp.lignes(m), '2', 'R13-L3 (' || v_voie || ') : les lignes se posent');
  end loop;
end $$;

-- 217 ferme la liste : rouverte pour ce bloc seulement, qui pose l'ancien réglage à la main.
reset role;
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['n8n','notre_code']::text[] $$;
set role porte;
-- ------------------------------------------------------------------ R13-B3 : chaque refus, rien d'écrit
do $$
declare m uuid; n uuid; a uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test'; c0 text;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.garder('M3', (pg_temp.saisir(pg_temp.id('F1'), 360, 300, null, null, date '2026-12-05') ->> 'facture_id')::uuid);
  c0 := pg_temp.comptes();
  perform pg_temp.devant('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.joindre(m), 'voie_refusee', 'R13-B3 : une autre voie');
  perform pg_temp.devant('espace-a');
  perform set_config('app.utilisateur', '', false);
  perform pg_temp.egal(pg_temp.joindre(m), 'qui_obligatoire', 'R13-B3 : sans personne connue');
  perform pg_temp.devant('espace-a');
  -- 217 : « n8n » ne se règle plus ; l'ancien réglage est posé à la main (comme scripts/217-revenir.sql) pour vérifier que le refus tient.
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  update public.reglages_lecture_factures set lecture_factures_moteur = 'n8n' where espace_id = 'espace-a';
  perform set_config('app.reglage_lecture_par_fonction', '', true);
  c0 := pg_temp.comptes();
  perform pg_temp.egal(pg_temp.joindre(m), 'lecture_n8n', 'R13-B3 : espace qui ne lit pas ses factures');
  perform public.regler_lecture_factures_moteur('notre_code', q);
  c0 := pg_temp.comptes();
  perform pg_temp.egal(pg_temp.joindre(gen_random_uuid()), 'facture_introuvable', 'R13-B3 : facture inconnue');
  perform pg_temp.egal(pg_temp.joindre((select facture_id from ids_a)), 'facture_introuvable', 'R13-B3 : une facture pas saisie à la main');
  perform pg_temp.egal(pg_temp.joindre(m, pg_temp.ref(gen_random_uuid())), 'demande_invalide', 'R13-B3 : la référence d''une autre facture');
  perform pg_temp.egal(pg_temp.joindre(m, m::text || '/n-importe'), 'demande_invalide', 'R13-B3 : une référence mal formée');
  perform pg_temp.egal(pg_temp.comptes(), c0, 'R13-B3 : rien d''écrit');
  perform pg_temp.devant('espace-b');
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  insert into public.reglages_lecture_factures (lecture_factures_moteur) values ('n8n');
  perform set_config('app.reglage_lecture_par_fonction', '', true);
  perform pg_temp.egal(pg_temp.joindre(m), 'lecture_n8n', 'R13-B3 : un autre espace (qui ne lit pas ses factures)');
  perform public.regler_lecture_factures_moteur('notre_code', 'alice-marqb@exemple.test');
  perform pg_temp.egal(pg_temp.joindre(m), 'facture_introuvable', 'R13-B3 : un autre espace ne la trouve pas');
  perform pg_temp.devant('espace-a');
  -- un couple « C'est la même facture ? » en attente
  a := pg_temp.arrivee(s, 360, 300, 'FA-360');
  c0 := pg_temp.comptes();
  perform pg_temp.egal(pg_temp.joindre(m), 'meme_facture_a_trancher', 'R13-B3 : la question attend');
  perform pg_temp.egal(pg_temp.comptes(), c0, 'R13-B3 : rien d''écrit (couple)');
  -- « même hors taxe » (193) bloque aussi
  n := (pg_temp.saisir(pg_temp.id('F1'), 4321, 250, null, null, date '2026-12-06') ->> 'facture_id')::uuid;
  perform pg_temp.arrivee(s, 4000, 250, 'FA-4000');
  perform pg_temp.egal(pg_temp.joindre(n), 'meme_facture_a_trancher', 'R13-B3 : même hors taxe : la question attend aussi');
  -- rejetée
  n := (pg_temp.saisir(pg_temp.id('F1'), 180, 150, null, null, date '2026-12-07') ->> 'facture_id')::uuid;
  perform public.rejeter_facture(n, 'erreur', 'Essai du test', null, 'a_valider', q, null);
  c0 := pg_temp.comptes();
  perform pg_temp.egal(pg_temp.joindre(n), 'saisie_decidee', 'R13-B3 : une saisie rejetée');
  perform pg_temp.egal(pg_temp.comptes(), c0, 'R13-B3 : rien d''écrit (rejetée)');
  -- « archivée » : l'archivage n'existe plus (la base refuse de l'écrire, 18/12) ; le refus « facture_archivee » reste dans la liste, par prudence, sans essai possible.
end $$;
reset role;
create or replace function public.liste_moteurs_lecture() returns text[] language sql immutable parallel safe as $$ select array['notre_code']::text[] $$;
set role porte;

-- ------------------------------------------------------------------ R13-B4 : le cadenas des scans
do $$
declare m uuid; n uuid; q text := 'alice-marqa@exemple.test'; v_pris text;
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 540, 450, null, null, date '2026-12-09') ->> 'facture_id')::uuid;
  n := (pg_temp.saisir(pg_temp.id('F1'), 660, 550, null, null, date '2026-12-10') ->> 'facture_id')::uuid;
  perform pg_temp.egal(pg_temp.essayer_scan(m, m), 'ok', 'R13-B4 : sous la marque, pour une saisie à réclamer');
  perform pg_temp.egal(pg_temp.essayer_scan(m, null), 'reflet_robot_seulement', 'R13-B4 : sans la marque');
  perform pg_temp.egal(pg_temp.essayer_scan(m, n), 'reflet_robot_seulement', 'R13-B4 : la marque d''une autre facture');
  perform pg_temp.egal(pg_temp.essayer_scan(m, m, 'courrier/ailleurs.pdf'), 'reflet_robot_seulement', 'R13-B4 : un chemin libre');
  perform pg_temp.egal(pg_temp.essayer_scan(m, m, null, 'FA-1'), 'sqlstate:42501', 'R13-B4 : un champ lu rempli');
  perform pg_temp.egal(pg_temp.essayer_scan(m, m, null, null, pg_temp.ref(n)), 'reflet_robot_seulement', 'R13-B4 : la référence d''une autre facture');
  perform pg_temp.egal(pg_temp.essayer_scan((select facture_id from ids_a), (select facture_id from ids_a)), 'reflet_robot_seulement', 'R13-B4 : une facture pas saisie à la main');
  perform pg_temp.egal(pg_temp.essayer_scan(pg_temp.id('M1'), pg_temp.id('M1')), 'reflet_robot_seulement', 'R13-B4 : une saisie qui a déjà son PDF');
  select fichier_path into v_pris from public.factures_scans where id = pg_temp.scan_joint(pg_temp.id('M1'));
  perform pg_temp.egal(pg_temp.essayer_scan(m, m, v_pris, null, substr(v_pris, 10)), 'reflet_robot_seulement', 'R13-B4 : un fichier déjà désigné par un autre scan');
  perform pg_temp.devant('espace-a', 'n8n');
  perform pg_temp.egal(pg_temp.essayer_scan(m, m), 'reflet_robot_seulement', 'R13-B4 : la voie n8n');
  perform pg_temp.devant('espace-a', 'robot:routine');
  perform pg_temp.egal(pg_temp.essayer_scan(m, m), 'reflet_robot_seulement', 'R13-B4 : un robot');
  perform pg_temp.devant('espace-a');
end $$;

-- ------------------------------------------------------------------ R13-B9 : après « Ce sont deux factures différentes » (198), la saisie redevient à réclamer et reçoit SON PDF
do $$
declare m uuid; a uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.qui_compte(437.4, 364.5, null, date '2026-12-09');
  a := pg_temp.arrivee((select siren from public.fournisseurs where id = pg_temp.id('F1')), 437.4, 364.5, 'B9-1');
  perform public.factures_confirmer_meme(m, a);
  perform pg_temp.egal(pg_temp.joindre(m), 'deja_rattachee', 'R13-B9 : tant que le « Oui » tient, la saisie a son PDF');
  perform public.factures_defaire_meme(m, a);
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-B9 : le « Oui » annulé, la saisie reçoit le sien');
  perform pg_temp.egal((select a_reclamer from public.v_factures_a_reclamer where facture_id = m), false, 'R13-B9 : elle n''est plus à réclamer');
  perform pg_temp.egal(public.scan_du_oui_a_lire(pg_temp.scan_joint(m)), true, 'R13-B9 : son PDF est à lire');
end $$;

-- ------------------------------------------------------------------ R13-U5 : le PDF joint ne porte qu'UNE facture (contrôle à l'envoi, serveur : R13-U1 ; aucune autre fiche à la lecture : R13-U4).
-- La saisie garde son montant, prend le n° lu, l'écart de TTC se voit, et aucune autre fiche n'apparaît.
do $$
declare m uuid; v_avant int; s text := pg_temp.siren('7190001');
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.qui_compte(903.6, 753, null, date '2026-12-03');
  v_avant := (select count(*) from public.factures);
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-U5 : joint');
  perform pg_temp.lire(pg_temp.scan_joint(m), s, 'REL-1', 111.6, 93);
  perform pg_temp.egal((select numero || '/' || montant_ttc::numeric(10,1)::text from public.factures where id = m), 'REL-1/903.6', 'R13-U5 : la saisie garde son montant et prend le n° lu');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m and champ = 'montant_ttc'), 1, 'R13-U5 : l''écart de TTC existe (vue, lue par l''assistant)');
  perform pg_temp.egal((select count(*)::int from public.factures), v_avant, 'R13-U5 : aucune autre fiche');
end $$;

-- ------------------------------------------------------------------ R13-C2 : le PDF porte le SIREN et le n° d'une facture DÉJÀ comptée : la saisie les prend (le contrôle « Doublon » de l'écran s'en sert, e2e R13-E6)
do $$
declare m uuid; a uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(s, 505.2, 421, 'FA-DEJA');
  perform public.factures_compter(a, pg_temp.id('AG1'), q);
  m := pg_temp.qui_compte(620.4, 517, null, date '2026-12-07');
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-C2 : joint');
  perform pg_temp.lire(pg_temp.scan_joint(m), s, 'FA-DEJA', 505.2, 421);
  perform pg_temp.egal((select fournisseur_siren || '/' || numero from public.factures where id = m), s || '/FA-DEJA', 'R13-C2 : la saisie porte le même SIREN et le même n°');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), 'acceptee/acceptee', 'R13-C2 : les deux comptent toujours (rien n''est défait)');
end $$;

-- ------------------------------------------------------------------ R13-C3 : le PDF d'un AUTRE fournisseur, mêmes montants et même date : aucun écart, la saisie garde son fournisseur et son SIREN
do $$
declare m uuid;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.qui_compte(741.6, 618, null, date '2026-12-03');
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', 'R13-C3 : joint');
  perform pg_temp.lire(pg_temp.scan_joint(m), pg_temp.siren('7190003'), 'AUTRE-9', 741.6, 618);
  perform pg_temp.egal((select fournisseur_siren from public.factures where id = m), pg_temp.siren('7190001'), 'R13-C3 : le SIREN de la saisie reste');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 0, 'R13-C3 : LIMITE : aucun écart à montrer');
end $$;

-- ------------------------------------------------------------------ R13-B7 : les droits
reset role;
do $$
declare r text;
begin
  foreach r in array array['robot_courrier', 'robot_lecture', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.factures_joindre_pdf(uuid, text, text)', 'execute'), false, 'R13-B7 : ' || r || ' n''exécute pas factures_joindre_pdf');
    perform pg_temp.egal(has_any_column_privilege(r, 'public.factures_pdf_joints', 'insert') or has_table_privilege(r, 'public.factures_pdf_joints', 'delete'), false, 'R13-B7 : ' || r || ' n''écrit pas la trace');
  end loop;
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.factures_pdf_joints', 'scan_id', 'select') and not has_column_privilege('robot_lecture', 'public.factures_pdf_joints', 'cree_par', 'select'), true, 'R13-B7 : le rôle de lecture lit trois colonnes seulement');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_pdf_joints', 'delete'), false, 'R13-B7 : jamais d''effacement');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and p.proname in ('factures_joindre_pdf', 'factures_joindre_pdf_refus', 'scans_rattaches_aux_saisies', 'scan_du_oui_a_lire', 'saisie_main_poser_lignes', 'relier_lignes_saisies_main', 'factures_scans_cadenas')), 0, 'R13-B7 : aucune « security definer »');
  perform pg_temp.egal(has_function_privilege('porte', 'public.scan_du_oui_a_lire(uuid)', 'execute') and has_function_privilege('robot_lecture', 'public.scan_du_oui_a_lire(uuid)', 'execute')
    and has_function_privilege('robot_lecture', 'public.saisie_main_poser_lignes(uuid, jsonb, text)', 'execute') and not has_function_privilege('porte', 'public.saisie_main_poser_lignes(uuid, jsonb, text)', 'execute')
    and has_function_privilege('porte', 'public.relier_lignes_saisies_main(integer)', 'execute') and not has_function_privilege('robot_lecture', 'public.relier_lignes_saisies_main(integer)', 'execute'), true, 'R13-B7 : les droits des trois fonctions de 191 sont ceux d''avant');
end $$;
set role porte;
do $$ begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal((select count(*)::int from public.factures_pdf_joints), 0, 'R13-B7 : un autre espace ne voit rien');
end $$;

-- ------------------------------------------------------------------ 222 (1.14) : « Pas de BL » sur la facture entière d'une saisie à la main n'empêche pas la pose des lignes du PDF
do $$
declare m uuid; v_scan uuid; s text := pg_temp.siren('7190001');
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.garder('M222', pg_temp.qui_compte(4321.20, 3601, null, date '2026-12-19'));
  perform pg_temp.egal(pg_temp.joindre(m), 'ok', '222 1.14 : le PDF est joint');
  v_scan := pg_temp.scan_joint(m);
  perform pg_temp.lire(v_scan, s, 'FA-4321', 4321.20, 3601, date '2026-12-19');
  perform public.choisir_bl(m, 'toute_la_facture', null, 'pas_de_bl', null, null);
  perform pg_temp.egal(pg_temp.lignes(m), '2', '222 1.14 : les lignes sont posées');
  -- Le choix reste en base ; les lignes neuves sont « à choisir » ; la facture entière n'existe plus comme endroit : elle ne retient rien.
  perform pg_temp.egal((select count(*)::int from public.achats_bl_choix where facture_id = m and endroit = 'toute_la_facture' and choix = 'pas_de_bl'), 1, '222 1.14 : le choix n''est pas effacé');
  perform pg_temp.egal((select string_agg(distinct e.origine, ',') from public.v_bl_endroits e where e.facture_id = m and e.rangee = 'ligne'), 'a_choisir', '222 1.14 : les lignes neuves sont à choisir');
  perform pg_temp.egal(public.facture_a_lignes_affectees(m), false, '222 1.14 : un endroit disparu ne retient pas');
end $$;

-- ------------------------------------------------------------------ R13-B8 : retour arrière (deux fois) puis remise ; aucune ligne perdue
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table comptes194 as select (select count(*) from public.factures_pdf_joints) as j, (select count(*) from public.factures_scans) as s, (select count(*) from public.lignes_facture_lues) as l;
\ir ../scripts/194-revenir.sql
\ir ../scripts/194-revenir.sql
do $$
declare x record;
begin
  select * into x from comptes194;
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_joindre_pdf(uuid, text, text)', 'execute'), false, 'R13-B8 : retour arrière : la porte ne joint plus');
  perform pg_temp.egal((select position('194 : début' in prosrc) from pg_proc where oid = to_regprocedure('public.factures_scans_cadenas()')), 0, 'R13-B8 : retour arrière : cadenas de 151');
  perform pg_temp.egal((select position('194 : début' in prosrc) from pg_proc where oid = to_regprocedure('public.saisie_main_poser_lignes(uuid, jsonb, text)')), 0, 'R13-B8 : retour arrière : fonctions de 191');
  perform pg_temp.egal((select count(*) from public.factures_pdf_joints) = x.j and (select count(*) from public.factures_scans) = x.s and (select count(*) from public.lignes_facture_lues) = x.l, true, 'R13-B8 : aucune ligne perdue');
end $$;
\ir ../migrations/194_joindre_pdf_facture_main.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from corps194 c where c.def is distinct from (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(c.sig))), 0, 'R13-B8 : rejouer 194 remet tout');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_joindre_pdf(uuid, text, text)', 'execute'), true, 'R13-B8 : et le droit');
end $$;
reset role;
select set_config('app.par_ou', '', false);
