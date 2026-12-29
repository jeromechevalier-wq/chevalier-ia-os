-- 191 : « OUI, C'EST LA MÊME FACTURE » SUR UNE SAISIE QUI COMPTE, ET LA LECTURE DE SON PDF (migration 191, brief A3, lot 2). Données INVENTÉES seulement (espaces espace-a, espace-b, espace-t).
-- Chaque message commence par le numéro du critère du brief (A3-n) ou du point de la relecture du lot 1 (R1 à R6). « node outils/base/tester.js --seul 191 ».
-- La lecture est simulée ici par les MÊMES écritures que la routine (rôle de lecture) ; la vraie routine est jouée par tester-lecture.mjs (A3-15).
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

-- ------------------------------------------------------------------ A3-13 : deux passages, après un rejeu de 113, 128 et 189 ; aucune ligne écrite ; base neuve : interrupteur allumé (182)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/113_rejet_factures.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/189_facture_main_compte.sql
create temp table avant191 as select (select count(*) from public.factures_identite) as i, (select count(*) from public.factures_decisions) as d, (select count(*) from public.journal_modifications) as j;
\ir ../migrations/191_facture_main_oui_comptee.sql
create temp table corps191 as select p.oid::regprocedure::text as sig, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%%';
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir aides.inc
do $$
declare x record;
begin
  select * into x from avant191;
  perform pg_temp.egal((select count(*) from public.factures_identite) = x.i and (select count(*) from public.factures_decisions) = x.d and (select count(*) from public.journal_modifications) = x.j, true, 'A3-13 : l''installation n''écrit aucune ligne');
  perform pg_temp.egal((select count(*)::int from corps191 c where c.def is distinct from (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(c.sig))), 0, 'A3-13 : le second passage ne change aucune fonction');
  perform pg_temp.egal(public.sans_validation_actif(), true, 'A3 : base neuve allumée');
end $$;
-- 193 redéfinit le tri rapide de 191 : un rejeu de 191 seul le remet au TTC seul, on rejoue donc 193 (voir son en-tête) avant la suite.
\ir ../migrations/193_meme_facture_hors_taxe.sql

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
create or replace function pg_temp.scan_du_oui(p uuid) returns uuid language sql as $$ select scan_id from public.factures_meme_confirmes where manuelle_id = p $$;
create or replace function pg_temp.interrupteur(p boolean) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select %s $f$', p::text);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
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

-- ------------------------------------------------------------------ A3-7, A3-18 (a), A3-15, A3-16 : la saisie compte, la facture arrive, « Oui », son PDF est lu
do $$
declare r jsonb; m uuid; a uuid; ch uuid := pg_temp.id('CH'); s text := pg_temp.siren('7190001'); e0 numeric; v_scan uuid; v_lu uuid; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  r := pg_temp.saisir(pg_temp.id('F1'), 12000, 10000, ch); m := pg_temp.garder('M1', (r ->> 'facture_id')::uuid);
  e0 := pg_temp.engage(ch);
  perform pg_temp.egal(e0, 10000::numeric, 'A3-7 : la saisie compte');
  a := pg_temp.garder('A1', pg_temp.arrivee(s, 12000, 10150, 'FA-12000'));
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal(r, jsonb_build_object('ok', true, 'facture_id', m, 'rejetee_id', a, 'lecture', 'en_attente', 'autre_ancien_statut', 'a_valider', 'autre_suivis_en_cours', 0, 'compte', true, 'raison', null), 'A3-7 : la réponse');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), 'acceptee/refusee', 'A3-7 : la saisie compte toujours, l''arrivée est rejetée');
  perform pg_temp.egal((select string_agg(decision, ',' order by rang) from public.factures_decisions where facture_id = m), 'accepter', 'A3-7 : une seule décision, jamais rouverte');
  perform pg_temp.egal((select d.motif_refus from public.factures d where d.id = a) is not null, true, 'A3-7 : le motif du rejet est écrit');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-7 : l''engagé est identique avant et après');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a)), 'deja_rattachee', 'A3-7 : un second clic');
  -- La lecture
  v_scan := pg_temp.scan_du_oui(m);
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), true, 'A3-15 : ce scan est à lire');
  perform pg_temp.egal((select count(*)::int from public.factures_scans x where public.scan_du_oui_a_lire(x.id)), 1, 'A3-15 : et c''est le seul sur une facture décidée');
  perform pg_temp.egal(pg_temp.lignes(m), 'scan_refuse', 'A3-15 : aucune ligne avant la lecture');
  v_lu := pg_temp.lire(v_scan, s, 'FA-12000', 12000, 10150, date '2026-12-09');
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), false, 'A3-15 : lu, il ne l''est plus');
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'A3-18 (a) : le scan affiché est la lecture du PDF');
  perform pg_temp.egal(public.valeur_lue_entete(m, 'montant_ht')::numeric, 10150::numeric, 'A3-18 (a) : la valeur lue est celle du PDF');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m) > 0, true, 'A3-18 (a) : l''écart se voit');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-7 : lue, le montant saisi reste celui qui compte');
  -- Les lignes, une seule fois ; leurs liens
  perform pg_temp.egal(pg_temp.lignes(m), '2', 'A3-15 : les deux lignes sont posées');
  perform pg_temp.egal(pg_temp.lignes(m), 'lignes_deja_la', 'A3-15 : jamais une seconde fois');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = m and scan_id = v_lu and archive_le is null), 2, 'A3-15 : rattachées à la lecture');
  perform pg_temp.egal(pg_temp.relier(), '{"factures": 1, "erreurs": 0}'::jsonb, 'A3-15 : la passe les relie');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = m and la.archive_le is null), 2, 'A3-15 : deux liens d''articles');
  perform pg_temp.egal(pg_temp.relier(), '{"factures": 0, "erreurs": 0}'::jsonb, 'A3-15 : une seconde passe ne fait rien');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-7 : les lignes ne changent pas l''engagé');
  -- A3-16 : les deux gestes de l'écart, sur une saisie qui compte
  perform public.factures_trancher_ecart_saisie(m, 'date_facture', 'garder');
  perform pg_temp.egal((select date_facture from public.factures where id = m), date '2026-12-01', 'A3-16 : garder ma saisie');
  perform public.factures_trancher_ecart_saisie(m, 'montant_ht', 'pdf');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 150::numeric, 'A3-16 : prendre la valeur du PDF : l''engagé suit le HT retenu');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m), 0, 'A3-16 : plus d''écart');
  perform pg_temp.egal(pg_temp.statut(m) || (select count(*)::text from public.factures_decisions where facture_id = m), 'acceptee1', 'A3-16 : elle compte toujours, sans autre décision');
end $$;

-- ------------------------------------------------------------------ A3-7 (fin) : une saisie rejetée ; une arrivée qui comptait déjà ailleurs
do $$
declare m uuid; a uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 480, 400) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(s, 480, 400, 'FA-480');
  perform public.rejeter_facture(m, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a)), 'saisie_decidee', 'A3-7 : une saisie rejetée refuse le « Oui »');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), 'refusee/a_valider', 'A3-7 : rien n''a bougé');
end $$;

-- ------------------------------------------------------------------ A3-9, A3-18 (b) : la facture était déjà arrivée (et comptait) ; un second couple possible ; « Oui » : la saisie compte dans la même transaction
do $$
declare r jsonb; m uuid; a uuid; b uuid; ch uuid := pg_temp.id('CH2'); s text := pg_temp.siren('7190001'); v_lu uuid; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(s, 600, 510, 'FA-600');
  update public.factures set chantier_id = ch where id = a;
  perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'A3-9 : l''arrivée compte');
  b := pg_temp.arrivee(s, 600, 510, 'FA-601');
  r := pg_temp.saisir(pg_temp.id('F1'), 600, 500, ch); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'raison') || jsonb_array_length(r -> 'meme_possible'), 'meme_facture_a_trancher2', 'A3-9 : deux factures sont peut-être la même');
  perform pg_temp.egal(pg_temp.engage(ch), 510::numeric, 'A3-9 : l''arrivée seule est engagée');
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal((r ->> 'compte') || coalesce(r ->> 'raison', '-') || (r ->> 'autre_ancien_statut'), 'true-acceptee', 'A3-9 : « Oui » la fait compter malgré le second couple');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a), 'acceptee/refusee', 'A3-9 : elle prend la place de l''arrivée');
  perform pg_temp.egal(pg_temp.engage(ch), 500::numeric, 'A3-9 : une seule fois, avec le montant saisi');
  perform pg_temp.egal(public.facture_meme_a_trancher(b), false, 'A3-9 : la saisie a son PDF, l''autre arrivée n''est plus en question');
  perform pg_temp.egal(coalesce(nullif(current_setting('app.oui_meme_en_cours', true), ''), 'vide'), 'vide', 'A3-9 : la marque est rendue');
  -- (b) le scan du « Oui » est arrivé APRÈS la décision : la lecture s'affiche
  v_lu := pg_temp.lire(pg_temp.scan_du_oui(m), s, 'FA-600', 600, 510);
  perform pg_temp.egal((select x.id from public.scan_affiche_facture(m) x), v_lu, 'A3-18 (b) : le scan affiché est la lecture du PDF');
  perform pg_temp.egal(public.valeur_lue_entete(m, 'montant_ht')::numeric, 510::numeric, 'A3-18 (b) : la valeur lue est celle du PDF');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts where facture_id = m) > 0, true, 'A3-18 (b) : l''écart se voit');
  perform pg_temp.egal(pg_temp.lignes(m), '2', 'A3-18 (b) : ses lignes aussi');
end $$;

-- ------------------------------------------------------------------ A3-9 : « Oui » gardé quand la saisie ne peut pas compter (agence à choisir, chantier terminé, interrupteur éteint)
do $$
declare r jsonb; m uuid; a uuid; s2 text := pg_temp.siren('7190003'); s text := pg_temp.siren('7190001'); ch uuid; q text := 'alice-marqa@exemple.test'; c record;
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(s2, 360, 300, 'FB-360');
  m := (pg_temp.saisir(pg_temp.id('F2'), 360, 300, pg_temp.id('CH')) ->> 'facture_id')::uuid;
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison'), 'falseagence_a_choisir', 'A3-9 : sans agence connue');
  perform pg_temp.egal(pg_temp.statut(m) || '/' || pg_temp.statut(a) || '/' || public.facture_est_a_reclamer(m)::text, 'a_valider/refusee/false', 'A3-9 : le « Oui » est gardé, avec son PDF');
  perform pg_temp.egal(public.scan_du_oui_a_lire(pg_temp.scan_du_oui(m)), false, 'A3-9 : à traiter : la routine la lit comme les autres, sans l''exception');
  perform pg_temp.lire(pg_temp.scan_du_oui(m), s2, 'FB-360', 360, 300);
  perform pg_temp.egal(pg_temp.lignes(m), 'ne_compte_pas', 'A3-15 : la fonction des lignes est pour une saisie qui compte');
  perform pg_temp.egal((public.factures_compter(m, pg_temp.id('AG2S'), q) ->> 'comptee')::boolean, true, 'A3-9 : elle compte ensuite par le chemin habituel');
  -- Chantier terminé entre la saisie et le « Oui »
  ch := public.creer_chantier('Chantier qui finit', null, null, null, 0, 'en_cours', null, null, q);
  a := pg_temp.arrivee(s, 720, 600, 'FA-720');
  m := (pg_temp.saisir(pg_temp.id('F1'), 720, 600, ch) ->> 'facture_id')::uuid;
  update public.chantiers set statut = 'termine' where id = ch;
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison') || pg_temp.statut(m) || pg_temp.statut(a), 'falsechantier_terminea_validerrefusee', 'A3-9 : chantier terminé : raison nommée, « Oui » gardé');
  -- Interrupteur éteint
  perform pg_temp.interrupteur(false);
  a := pg_temp.arrivee(s, 840, 700, 'FA-840');
  m := (pg_temp.saisir(pg_temp.id('F1'), 840, 700) ->> 'facture_id')::uuid;
  r := public.factures_confirmer_meme(m, a);
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison') || pg_temp.statut(m), 'falsepas_allumea_valider', 'A3-9 : interrupteur éteint');
  perform pg_temp.interrupteur(true);
end $$;

-- ------------------------------------------------------------------ A3-15 : les autres factures décidées ne se lisent toujours pas ; une lecture en erreur ferme l'affaire ; rejetée après le « Oui »
do $$
declare m uuid; a uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test'; v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid;
begin
  perform pg_temp.devant('espace-a');
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée') returning id, facture_id into v_s, v_f;
  perform public.poser_agence_facture(v_f, null, pg_temp.id('AG1'), q);
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG1'), decide_par = q, decide_par_id = gen_random_uuid() where id = v_f;
  perform pg_temp.egal(pg_temp.statut(v_f) || public.scan_du_oui_a_lire(v_s)::text, 'accepteefalse', 'A3-15 : une autre facture décidée, pas lue, ne se lit pas');
  perform pg_temp.egal(pg_temp.lignes(v_f), 'pas_une_saisie', 'A3-15 : ni ne reçoit de lignes');
  m := (pg_temp.saisir(pg_temp.id('F1'), 96, 80) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 96, 80, 'FA-96');
  perform public.factures_confirmer_meme(m, a);
  perform public.rejeter_facture(m, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal(public.scan_du_oui_a_lire(pg_temp.scan_du_oui(m)), false, 'A3-15 : rejetée après le « Oui » : elle ne se lit plus');
  m := (pg_temp.saisir(pg_temp.id('F1'), 97, 80) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 97, 80, 'FA-97');
  perform public.factures_confirmer_meme(m, a);
  perform pg_temp.lire(pg_temp.scan_du_oui(m), s, null, null, null, null, 'Lecture impossible : trois essais sans résultat.');
  perform pg_temp.egal(public.scan_du_oui_a_lire(pg_temp.scan_du_oui(m))::text || pg_temp.lignes(m) || (select montant_ht from public.factures where id = m)::text, 'falsescan_refuse80.00', 'A3-15 : lue en erreur : fermée, sans ligne, le montant saisi reste');
end $$;

-- ------------------------------------------------------------------ A3-15 : un lien impossible ou en erreur est noté, et repris au plus une fois par jour
do $$
declare m uuid; a uuid; s text := pg_temp.siren('7190001'); v_n int; r jsonb; v_corps text;
begin
  perform pg_temp.devant('espace-a');
  m := pg_temp.garder('M_LIENS', (pg_temp.saisir(pg_temp.id('F1'), 180, 150) ->> 'facture_id')::uuid); a := pg_temp.arrivee(s, 180, 150, 'FA-180');
  perform public.factures_confirmer_meme(m, a);
  perform pg_temp.lire(pg_temp.scan_du_oui(m), s, 'FA-180', 180, 150);
  perform pg_temp.egal(pg_temp.lignes(m), '2', 'A3-15 : les lignes');
  reset role;
  select pg_get_functiondef('public.lier_ligne_article(uuid, uuid)'::regprocedure) into v_corps;
  execute $f$ create or replace function public.lier_ligne_article(p_ligne_id uuid, p_article_fournisseur_id uuid) returns void language plpgsql as $x$ begin raise exception 'panne inventée'; end $x$ $f$;
  set role porte;
  r := pg_temp.relier();
  reset role; execute v_corps; set role porte;
  perform pg_temp.egal((r ->> 'erreurs')::int >= 1 and (r ->> 'factures')::int = 0, true, 'A3-15 : liens en échec : comptés, rien n''est perdu : ' || r::text);
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = m and archive_le is null), 2, 'A3-15 : les lignes restent');
  r := pg_temp.relier();
  perform pg_temp.egal((r ->> 'erreurs')::int, 0, 'A3-15 : le même jour, elle n''est pas retentée toutes les deux minutes');
  perform pg_temp.egal(public.liens_arrivee_dernier(m) ->> 'raison' || (public.liens_arrivee_dernier(m) ->> 'non_reliees'), 'lien_en_erreur2', 'A3-15 : l''échec est au journal');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = m and la.archive_le is null), 0, 'A3-15 : pas encore de lien');
  reset role;   -- un jour plus tard
  alter table public.journal_modifications disable trigger user;
  update public.journal_modifications set quand = quand - interval '25 hours' where enregistrement_id = m and apres ->> 'raison' = 'lien_en_erreur';
  alter table public.journal_modifications enable trigger user;
  set role porte;
  r := pg_temp.relier();
  perform pg_temp.egal((r ->> 'erreurs')::int = 0 and (r ->> 'factures')::int >= 1, true, 'A3-15 : reprise le lendemain : ' || r::text);
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = m and la.archive_le is null), 2, 'A3-15 : les deux liens sont là');
end $$;

-- ------------------------------------------------------------------ R2 a : annuler le rejet d'une saisie, ou d'une arrivée, à côté de l'autre
do $$
declare m uuid; a uuid; ch uuid := pg_temp.id('CH2'); s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test'; r jsonb; e0 numeric;
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 1200, 1000, ch) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(s, 1200, 1000, 'FA-1200');
  perform public.rejeter_facture(m, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'R2 a : saisie rejetée, l''arrivée compte');
  e0 := pg_temp.engage(ch);
  r := public.annuler_rejet_facture(m, 'Essai du test', q);
  perform pg_temp.egal(r, '{"retour": "a_traiter", "raison": "meme_facture_a_trancher"}'::jsonb, 'R2 a : la saisie revient « à traiter », la raison est dite');
  perform pg_temp.egal(pg_temp.statut(m) || pg_temp.engage(ch)::text, 'a_valider' || e0::text, 'R2 a : une seule compte');
  perform pg_temp.egal((public.factures_confirmer_meme(m, a) ->> 'compte')::boolean, true, 'R2 a : « Oui » : elle prend la place de l''arrivée');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 1000::numeric, 'R2 a : avec son chantier');
  -- L'autre côté : l'arrivée qui comptait est rejetée, la saisie compte, puis on annule le rejet de l'arrivée.
  a := pg_temp.arrivee(s, 1320, 1100, 'FA-1320');
  perform public.factures_compter(a, pg_temp.id('AG1'), q);
  perform public.rejeter_facture(a, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  m := (pg_temp.saisir(pg_temp.id('F1'), 1320, 1100) ->> 'facture_id')::uuid;
  perform pg_temp.egal(pg_temp.statut(m), 'acceptee', 'R2 a : la saisie compte (l''arrivée est rejetée)');
  perform pg_temp.egal(public.annuler_rejet_facture(a, 'Essai du test', q) ->> 'raison', 'meme_facture_a_trancher', 'R2 a : l''arrivée revient « à traiter »');
  perform pg_temp.egal(pg_temp.statut(a), 'a_valider', 'R2 a : une seule compte');
end $$;

-- Le code du refus d'annuler un rejet (250), ou « ok ».
create or replace function pg_temp.rejet_refuse(p_f uuid, p_qui text) returns text language plpgsql as $$
declare v_d text;
begin
  perform public.annuler_rejet_facture(p_f, 'Essai du test', p_qui);
  return 'ok';
exception when raise_exception then
  get stacked diagnostics v_d = pg_exception_detail;
  return v_d;
end $$;
-- ------------------------------------------------------------------ R2 a bis : après un « Oui », annuler le rejet de la facture reçue, puis celui de la saisie : une seule compte
do $$
declare m uuid; a uuid; ch uuid := pg_temp.id('CH2'); s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test'; r jsonb; e0 numeric;
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  -- L'arrivée comptait, « Oui » : la saisie prend la place. Le journal dit d'où vient ce comptage.
  a := pg_temp.arrivee(s, 1440, 1200, 'FA-1440'); update public.factures set chantier_id = ch where id = a;
  perform public.factures_compter(a, pg_temp.id('AG1'), q);
  m := (pg_temp.saisir(pg_temp.id('F1'), 1440, 1200, ch) ->> 'facture_id')::uuid;
  perform pg_temp.egal((public.factures_confirmer_meme(m, a) ->> 'compte')::boolean, true, 'R2 a bis : « Oui »');
  perform pg_temp.egal((select j.apres ->> 'origine' from public.journal_modifications j where j.enregistrement_id = m and j.apres ->> 'quoi' = 'comptage'), 'oui_meme_facture', 'R2 a bis : le journal dit que c''est le « Oui »');
  -- 250 (décision du 29/12/2026) : après un « Oui », annuler un rejet qui referait un doublon est refusé (avant : elle revenait « à traiter » sans pouvoir compter).
  perform pg_temp.egal(pg_temp.rejet_refuse(a, q), 'rejet_annule_doublon', 'R2 a bis : la facture reçue ne revient pas à côté de la saisie');
  perform pg_temp.egal(pg_temp.statut(a), 'refusee', 'R2 a bis : son rejet reste');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 1200::numeric, 'R2 a bis : une seule fois le montant');
  -- La saisie rejetée laisse la place (le rejet de l'autre s'annule alors) ; puis son rejet annulé ne la fait pas revenir à côté.
  perform public.rejeter_facture(m, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal(public.annuler_rejet_facture(a, 'Essai du test', q) ->> 'retour', 'acceptee', 'R2 a bis : la saisie rejetée, la facture reçue compte de nouveau');
  perform pg_temp.egal(pg_temp.rejet_refuse(m, q), 'rejet_annule_doublon', 'R2 a bis : la saisie ne revient pas à côté');
  perform pg_temp.egal(pg_temp.statut(m), 'refusee', 'R2 a bis : son rejet reste');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 1200::numeric, 'R2 a bis : toujours une seule fois');
  -- Une arrivée qui n'avait jamais compté. (La saisie qui ne compte pas encore : test 193, R9b-B17, FA-B17b.)
  m := (pg_temp.saisir(pg_temp.id('F1'), 1560, 1300) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 1560, 1300, 'FA-1560');
  perform public.factures_confirmer_meme(m, a);
  perform pg_temp.egal(pg_temp.rejet_refuse(a, q), 'rejet_annule_doublon', 'R2 a bis : la saisie compte : le rejet reste');
end $$;

-- ------------------------------------------------------------------ R2 b : le TTC corrigé après coup : la question naît, « Oui » remet un seul comptage
do $$
declare m uuid; a uuid; ch uuid := pg_temp.id('CH2'); s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test'; e0 numeric;
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  m := (pg_temp.saisir(pg_temp.id('F1'), 2400, 2000, ch) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(s, 2412, 2010, 'FA-2412'); update public.factures set chantier_id = ch where id = a;
  perform pg_temp.egal(public.facture_meme_a_trancher(a), false, 'R2 b : TTC différents : pas de question');
  perform public.factures_compter(a, pg_temp.id('AG1'), q);
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 4010::numeric, 'R2 b : les deux comptent (limite connue)');
  perform public.corriger_champ(m, 'montant_ttc', '2412', 'information_du_fournisseur');
  perform pg_temp.egal(public.facture_meme_a_trancher(m) and public.facture_meme_a_trancher(a), true, 'R2 b : TTC corrigé : la question est posée des deux côtés');
  perform pg_temp.egal((public.factures_confirmer_meme(m, a) ->> 'compte')::boolean, true, 'R2 b : « Oui » marche alors que les deux comptent');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 2000::numeric, 'R2 b : une seule compte');
end $$;

-- ------------------------------------------------------------------ R2 c : la même facture saisie deux fois
do $$
declare r jsonb; m1 uuid; m2 uuid; ch uuid := pg_temp.id('CH2'); q text := 'alice-marqa@exemple.test'; e0 numeric;
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  m1 := (pg_temp.saisir(pg_temp.id('F1'), 84, 70, ch) ->> 'facture_id')::uuid;
  r := pg_temp.saisir(pg_temp.id('F1'), 84, 70, ch); m2 := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison') || (r ->> 'avertissements'), 'falsesaisie_en_double["doublon_probable"]', 'R2 c : la seconde est enregistrée mais ne compte pas');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 70::numeric, 'R2 c : une seule fois le montant');
  perform pg_temp.egal((pg_temp.saisir(pg_temp.id('F1'), 84, 70, ch, null, date '2026-12-02') ->> 'compte')::boolean, true, 'R2 c : une autre date : une autre facture');
  -- Rejeter la première, annuler son rejet pendant que la seconde compte
  perform public.rejeter_facture(m1, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal((public.factures_compter(m2, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'R2 c : la seconde peut compter');
  perform pg_temp.egal(public.annuler_rejet_facture(m1, 'Essai du test', q) ->> 'raison', 'saisie_en_double', 'R2 c : la première ne revient pas compter à côté');
  -- Ce sont bien deux factures : choisir l'agence le dit.
  perform pg_temp.egal((public.factures_compter(m1, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'R2 c : l''agence choisie par une personne la fait compter');
end $$;

-- ------------------------------------------------------------------ R3 : l'agence d'un autre fournisseur ; l'agence qui dit le fournisseur d'une arrivée sans SIREN
do $$
declare r jsonb; m uuid; a uuid; s text := pg_temp.siren('7190001'); q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F2'), 510, 425) ->> 'facture_id')::uuid;
  perform pg_temp.egal(public.factures_compter(m, pg_temp.id('AG1'), q), '{"comptee": false, "deja": false, "raison": "agence_autre_fournisseur"}'::jsonb, 'R3 : refusée');
  perform pg_temp.egal((select fournisseur_id from public.factures_identite where id = m), pg_temp.id('F2'), 'R3 : le fournisseur de la fiche ne change pas');
  perform public.poser_agence_facture(m, null, pg_temp.id('AG1'), q);   -- posée sur la fiche par l'autre geste (175)
  perform pg_temp.egal(public.facture_main_faire_compter(m), 'agence_autre_fournisseur', 'R3 : refusée aussi par le chemin de la saisie');
  perform pg_temp.egal((public.factures_compter(m, pg_temp.id('AG2N'), q) ->> 'comptee')::boolean, true, 'R3 : la bonne agence la fait compter');
  -- Une arrivée dont le SIREN n'a pas été lu : la question ne naît qu'avec l'agence.
  m := (pg_temp.saisir(pg_temp.id('F1'), 930, 775) ->> 'facture_id')::uuid;
  a := pg_temp.arrivee(null, 930, 775, 'FA-930');
  perform pg_temp.egal(public.facture_meme_a_trancher(a), false, 'R3 : fournisseur inconnu : pas encore de question');
  r := public.factures_compter(a, pg_temp.id('AG1'), q);
  perform pg_temp.egal(r, '{"comptee": false, "deja": false, "raison": "meme_facture_a_trancher"}'::jsonb, 'R3 : l''agence dit le fournisseur : la question passe avant');
  perform pg_temp.egal(pg_temp.statut(a) || (select count(*)::text from public.v_factures_meme_possible where manuelle_id = m and autre_id = a), 'a_valider1', 'R3 : elle ne compte pas, et la question se voit');
  perform pg_temp.egal((public.factures_confirmer_meme(m, a) ->> 'ok')::boolean, true, 'R3 : « Oui » marche');
end $$;

-- ------------------------------------------------------------------ R1 : le verrou est pris par chaque chemin qui fait compter ; R4 : le tri d'avant dit toujours comme la vue
do $$
declare v_n int; v_cle bigint := hashtextextended('meme_facture:' || pg_temp.id('F1')::text, 0);
begin
  select count(*)::int into v_n from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and ((l.classid::bigint << 32) | l.objid::bigint) = v_cle;
  perform pg_temp.egal(v_n, 0, 'R1 : rien n''est gardé d''une transaction à l''autre');
end $$;
do $$
declare v_n int; v_cle bigint := hashtextextended('meme_facture:' || pg_temp.id('F1')::text, 0);
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.saisir(pg_temp.id('F1'), 77, 60);
  select count(*)::int into v_n from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and ((l.classid::bigint << 32) | l.objid::bigint) = v_cle;
  perform pg_temp.egal(v_n, 1, 'R1 : la saisie prend le verrou du fournisseur');
end $$;
do $$
declare v_n int; v_cle bigint := hashtextextended('meme_facture:' || pg_temp.id('F1')::text, 0); a uuid;
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(pg_temp.siren('7190001'), 78, 60, 'FA-78');
  perform public.factures_compter(a, pg_temp.id('AG1'), 'alice-marqa@exemple.test');
  select count(*)::int into v_n from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and ((l.classid::bigint << 32) | l.objid::bigint) = v_cle;
  perform pg_temp.egal(v_n, 1, 'R1 : le comptage prend le même');
end $$;
do $$
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select count(*)::int from public.factures_identite i where public.facture_meme_a_trancher(i.id)
    is distinct from exists (select 1 from public.v_factures_meme_possible p where p.manuelle_id = i.id or p.autre_id = i.id)), 0, 'R4 : pour chaque facture, la réponse est celle de la vue');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible) > 0, true, 'R4 : et il y a des couples dans le jeu');
end $$;

-- ------------------------------------------------------------------ A3-12 : voies, rôles, espaces
do $$
declare v text; m uuid; a uuid; s text := pg_temp.siren('7190001'); v_scan uuid := pg_temp.scan_du_oui(pg_temp.id('M1'));
begin
  perform pg_temp.devant('espace-a');
  m := (pg_temp.saisir(pg_temp.id('F1'), 66, 55) ->> 'facture_id')::uuid; a := pg_temp.arrivee(s, 66, 55, 'FA-66');
  foreach v in array array['n8n', 'robot:routine', 'migration', ''] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a)), 'voie_refusee', 'A3-12 : « Oui », voie « ' || v || ' »');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.facture_main_faire_compter(%L)', m)), 'voie_refusee', 'A3-12 : faire compter, voie « ' || v || ' »');
  end loop;
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal(pg_temp.detail_de('select public.relier_lignes_saisies_main(50)'), 'appel_refuse', 'A3-12 : la passe des liens, seulement par la routine');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.saisie_main_poser_lignes(%L, ''[]''::jsonb, ''x'')', m)), 'sqlstate:42501', 'A3-12 : la porte ne pose pas de lignes');
  -- La marque posée à la main ne sert qu'à la saisie nommée, et jamais à une arrivée.
  perform set_config('app.oui_meme_en_cours', m::text, false);
  perform pg_temp.egal(public.factures_compter(a, pg_temp.id('AG1'), 'alice-marqa@exemple.test') ->> 'raison', 'meme_facture_a_trancher', 'A3-12 : la marque n''ouvre rien à l''arrivée');
  perform set_config('app.oui_meme_en_cours', '', false);
  perform pg_temp.devant('espace-a', 'assistant:claude');
  perform pg_temp.egal((public.factures_confirmer_meme(m, a) ->> 'compte')::boolean, true, 'A3-12 : l''assistant d''une personne peut dire « Oui »');
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(public.scan_du_oui_a_lire(v_scan), false, 'A3-12 : un autre espace ne voit pas le scan');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', pg_temp.id('M1'), pg_temp.id('A1'))) in ('lecture_n8n', 'couple_inconnu'), true, 'A3-12 : ni les factures');
end $$;
reset role;
do $$
declare r text; f text;
begin
  foreach f in array array['facture_meme_a_trancher(uuid)', 'facture_meme_verrou(uuid[])', 'facture_meme_confirmee(uuid)', 'facture_saisie_en_double(uuid)', 'agence_du_fournisseur_saisi(uuid, uuid)', 'facture_main_faire_compter(uuid)',
                           'factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)', 'factures_compter(uuid, uuid, text, uuid)', 'factures_confirmer_meme(uuid, uuid)',
                           'annuler_rejet_facture(uuid, text, text, uuid)', 'relier_lignes_saisies_main(integer)', 'scan_du_oui_a_lire(uuid)', 'saisie_main_poser_lignes(uuid, jsonb, text)'] loop
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || f, 'execute'), r = 'robot_lecture' and f ~ '^(scan_du_oui_a_lire|saisie_main_poser_lignes)', 'A3-12 : ' || r || ' et ' || f);
    end loop;
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), f !~ '^saisie_main_poser_lignes', 'A3-12 : la porte et ' || f);
  end loop;
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attname) from pg_attribute a where a.attrelid = 'public.factures_meme_confirmes'::regclass and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('robot_lecture', a.attrelid, a.attname, 'select')), 'espace_id,manuelle_id,scan_id', 'A3-12 : le rôle de lecture lit trois colonnes, pas une de plus');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_meme_confirmes', 'insert') or has_any_column_privilege('robot_courrier', 'public.factures_meme_confirmes', 'select'), false, 'A3-12 : ni écriture, ni le robot du courrier');
end $$;

-- ------------------------------------------------------------------ R5 : le « Oui » sur une saisie encore à traiter, espace ALLUMÉ, avec la Trésorerie : une seule ligne vivante, le paiement intact
set role porte;
create temp table ids_t as select * from pg_temp.peupler('espace-t', 'MARQT', '7190004');
grant select on ids_t to public;
reset role;
select pg_temp.entrer('espace-t', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice-marqt@exemple.test');
select pg_temp.devant('espace-t');
set role porte;
select public.regler_lecture_factures_moteur('notre_code', 'alice-marqt@exemple.test');
select public.tresorerie_regler_depart(public.tresorerie_aujourdhui());
do $$
declare s text := pg_temp.siren('7190004'); f uuid := (select fournisseur_id from ids_t); r jsonb;
begin
  -- T1 : la saisie compte d'abord ; T2 : la facture était déjà arrivée, la saisie attend.
  perform pg_temp.garder('MT1', (public.factures_saisir_main(f, 960, public.tresorerie_aujourdhui(), null, 800) ->> 'facture_id')::uuid);
  perform pg_temp.garder('AT1', pg_temp.arrivee(s, 960, 800, 'FT-960'));
  perform pg_temp.garder('AT2', pg_temp.arrivee(s, 990, 825, 'FT-990'));
  r := public.factures_saisir_main(f, 990, public.tresorerie_aujourdhui(), null, 825);
  perform pg_temp.garder('MT2', (r ->> 'facture_id')::uuid);
  perform pg_temp.egal(pg_temp.statut(pg_temp.id('MT1')) || pg_temp.statut(pg_temp.id('MT2')), 'accepteea_valider', 'R5 : une saisie compte, l''autre attend');
end $$;
reset role;
alter table public.factures_identite disable trigger aa_socle_qui_et_quand;
update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id in (pg_temp.id('MT1'), pg_temp.id('AT1'), pg_temp.id('MT2'), pg_temp.id('AT2'));
alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
set role porte;
select pg_temp.entrer('espace-t', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
select public.tresorerie_pont_ajouter(cible_id) from public.tresorerie_pont_a_ajouter(null, null, 500);
select pg_temp.devant('espace-t');
do $$
declare e uuid; t record;
begin
  -- La saisie MT1 et la saisie MT2 sont payées avant le « Oui ».
  for t in select ec.id from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id where l.facture_id in (pg_temp.id('MT1'), pg_temp.id('MT2')) and ec.remplacee_le is null loop
    perform public.tresorerie_regler(t.id);
  end loop;
end $$;
create temp table paye as select l.facture_id, l.id as ligne, ec.id as echeance, ec.regle_le, ec.montant from public.tresorerie_echeances ec join public.tresorerie_lignes l on l.id = ec.ligne_id
  where l.facture_id in (pg_temp.id('MT1'), pg_temp.id('MT2')) and ec.remplacee_le is null;
select pg_temp.egal((select count(*)::int from paye where regle_le is not null), 2, 'R5 : les deux saisies sont payées');
do $$
declare r jsonb;
begin
  r := public.factures_confirmer_meme(pg_temp.id('MT1'), pg_temp.id('AT1'));
  perform pg_temp.egal((r ->> 'compte')::boolean, true, 'R5 : « Oui » sur la saisie qui compte');
  r := public.factures_confirmer_meme(pg_temp.id('MT2'), pg_temp.id('AT2'));
  perform pg_temp.egal((r ->> 'compte') || coalesce(r ->> 'raison', '-') || pg_temp.statut(pg_temp.id('MT2')), 'true-acceptee', 'R5 : « Oui » sur la saisie à traiter : elle compte');
end $$;
select pg_temp.entrer('espace-t', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
select public.tresorerie_pont_ajouter(cible_id) from public.tresorerie_pont_a_ajouter(null, null, 500);
select public.tresorerie_pont_retirer(cible_id) from public.tresorerie_pont_a_retirer(null, null, 500);
select pg_temp.devant('espace-t');
do $$
declare v text;
begin
  foreach v in array array['1', '2'] loop
    perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = pg_temp.id('MT' || v) and archive_le is null), 1, 'A3-7, R5 : une ligne pour la saisie ' || v);
    perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = pg_temp.id('AT' || v) and archive_le is null), 0, 'A3-7, R5 : plus de ligne pour l''arrivée ' || v);
  end loop;
  perform pg_temp.egal((select count(*)::int from paye p join public.tresorerie_echeances ec on ec.id = p.echeance and ec.regle_le = p.regle_le and ec.montant is not distinct from p.montant and ec.remplacee_le is null), 2, 'A3-7, R5 : les paiements sont intacts');
end $$;

-- ------------------------------------------------------------------ A3-13 : retour arrière (deux fois), puis remise
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table comptes191 as select (select count(*) from public.factures_decisions) as d, (select count(*) from public.factures_scans) as s, (select count(*) from public.lignes_facture_lues) as l, (select count(*) from public.factures_meme_confirmes) as c;
\ir ../scripts/191-revenir.sql
\ir ../scripts/191-revenir.sql
create temp table corps_retour as select p.oid::regprocedure::text as sig, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('facture_meme_a_trancher', 'facture_main_faire_compter', 'factures_saisir_main', 'factures_compter', 'factures_confirmer_meme', 'annuler_rejet_facture');
select pg_temp.entrer('espace-a', 'migration');
do $$
declare x record;
begin
  select * into x from comptes191;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('facture_meme_verrou', 'facture_meme_confirmee', 'facture_saisie_en_double', 'agence_du_fournisseur_saisi', 'scan_du_oui_a_lire', 'saisie_main_poser_lignes', 'relier_lignes_saisies_main')), 0, 'A3-13 : retour arrière : fonctions neuves retirées');
  perform pg_temp.egal(has_any_column_privilege('robot_lecture', 'public.factures_meme_confirmes', 'select'), false, 'A3-13 : retour arrière : droit de lecture retiré');
  perform pg_temp.egal((select count(*) from public.factures_decisions) = x.d and (select count(*) from public.factures_scans) = x.s and (select count(*) from public.lignes_facture_lues) = x.l and (select count(*) from public.factures_meme_confirmes) = x.c, true, 'A3-13 : retour arrière : aucune ligne touchée');
  perform pg_temp.egal(pg_temp.statut(pg_temp.id('M1')), 'acceptee', 'A3-13 : retour arrière : une saisie qui compte le reste');
end $$;
\ir ../migrations/113_rejet_factures.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/189_facture_main_compte.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from corps_retour c where c.def = (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(c.sig))), 6, 'A3-13 : retour arrière : les corps de 113, 128 et 189, mot pour mot');
end $$;
\ir ../migrations/191_facture_main_oui_comptee.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from corps191 c where c.def is distinct from (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(c.sig))), 0, 'A3-13 : rejouer 191 remet tout');
end $$;
\ir ../migrations/193_meme_facture_hors_taxe.sql   -- après la preuve « rejouer 191 remet tout » : 193 reprend sa fonction
reset role;
select set_config('app.par_ou', '', false);
