-- 134 : un repère de facture s'archive par l'AUTRE voie aussi (migration 134 : `par_ou` hors de la comparaison d'archivage de la garde). Données INVENTÉES seulement.
--   134.1  la garde est toujours celle du déclencheur de 127 (un seul déclencheur, aucun SECURITY DEFINER, aucun droit d'exécution donné) ;
--   134.2  un cadre écrit SOUS robot_lecture (voie robot:lecture) est archivé SOUS porte (voie écran) : remplacement par la fonction d'écriture, puis archivage direct ;
--   134.3  l'inverse : un cadre écrit sous porte (écran) est archivé sous robot_lecture ;
--   134.4  n8n (robot_reflets), la porte par une autre voie (assistant, n8n) et robot_lecture par une autre voie : toujours refusés, à l'écriture comme à l'archivage ;
--   134.5  toute autre colonne modifiée reste refusée par la garde (même avec le droit sur la colonne) ; un repère archivé ne se désarchive pas, sa date d'archivage ne change jamais ;
--   134.6  127 rejouée seule remet la garde d'avant (l'autre voie est de nouveau refusée) ; 133 et 134 rejouées (134 deux fois) : tout est revenu, aucun repère perdu.
\ir aides.inc

-- ------------------------------------------------------------------ Mise en place : deux factures dans espace-a (a1, a2), trois lignes lues chacune
create temp table fix_134 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_134 to public;
create or replace function pg_temp.fiche_134(p_espace text, p_cle text) returns void language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_id uuid; v_f uuid; v_nouveau uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_id, v_f;
  reset role;
  perform pg_temp.entrer(p_espace, 'robot:lecture');
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-134-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":"R134-1","designation":"Ligne 1 (inventée)","quantite":10,"montant_ht":60},{"reference_fournisseur":"R134-2","designation":"Ligne 2 (inventée)","quantite":4,"montant_ht":30},{"reference_fournisseur":"R134-3","designation":"Ligne 3 (inventée)","quantite":1,"montant_ht":10}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_134 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_134('espace-a', 'a1');
select pg_temp.fiche_134('espace-a', 'a2');
select set_config('app.par_ou', '', false);
select public.preparer_espace('espace-a');
create temp table essai_134 as select (select fiche from fix_134 where cle = 'a1') as f1, (select fiche from fix_134 where cle = 'a2') as f2;
grant select on essai_134 to public;
-- un cadre de ligne, à la position et à la hauteur données
create or replace function pg_temp.cadre_134(p_position int, p_y numeric) returns jsonb language sql as $$
  select jsonb_build_object('nature', 'ligne', 'position', p_position, 'page', 1, 'x', 0.1, 'y', p_y, 'largeur', 0.8, 'hauteur', 0.02) $$;
grant execute on function pg_temp.cadre_134(int, numeric) to public;

-- 134.1
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_reperes'::regclass and g.tgname = 'factures_reperes_garde' and g.tgfoid = 'public.factures_reperes_garde()'::regprocedure), 1, '134.1 : le déclencheur de 127 appelle toujours la garde');
  perform pg_temp.egal((select prosecdef from pg_proc where oid = 'public.factures_reperes_garde()'::regprocedure), false, '134.1 : aucun SECURITY DEFINER');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_reperes_garde()', 'EXECUTE') or has_function_privilege('robot_lecture', 'public.factures_reperes_garde()', 'EXECUTE')
    or has_function_privilege('robot_reflets', 'public.factures_reperes_garde()', 'EXECUTE'), false, '134.1 : aucun droit d''exécution donné sur la garde (comme 127)');
  perform pg_temp.egal(has_column_privilege('porte', 'public.factures_reperes', 'page', 'UPDATE') or has_column_privilege('robot_lecture', 'public.factures_reperes', 'par_ou', 'UPDATE'), false, '134.1 : les droits par colonnes n''ont pas changé');
end $$;

-- 134.2 : écrit sous robot_lecture (robot:lecture), archivé sous porte (ecran)
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f1 from essai_134), jsonb_build_array(pg_temp.cadre_134(1, 0.30), pg_temp.cadre_134(2, 0.33)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '2|0', '134.2 : deux cadres rangés par la lecture');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb; v_f uuid := (select f1 from essai_134);
begin
  -- par la fonction d'écriture : le cadre de la ligne 1 a bougé, l'ancien (de la lecture) est archivé par l'écran
  v_j := public.factures_noter_reperes(v_f, jsonb_build_array(pg_temp.cadre_134(1, 0.31), pg_temp.cadre_134(2, 0.33)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '134.2 : sous la porte, le cadre rangé par la lecture est remplacé (1 noté, 1 archivé)');
  perform pg_temp.egal((select par_ou || '|' || (archive_par is not null)::text from public.factures_reperes where facture_id = v_f and archive_le is not null), 'ecran|true', '134.2 : le cadre archivé dit qui l''a archivé et par où');
  perform pg_temp.egal((select string_agg(par_ou, ',' order by y) from public.factures_reperes where facture_id = v_f and archive_le is null), 'ecran,robot:lecture', '134.2 : le nouveau cadre vient de l''écran, l''autre n''a pas bougé');
  -- par un archivage direct (les deux seules colonnes ouvertes)
  update public.factures_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where facture_id = v_f and archive_le is null and par_ou = 'robot:lecture';
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v_f and archive_le is null), 1, '134.2 : archivage direct, sous la porte, d''un cadre de la lecture');
end $$;
reset role;

-- 134.3 : l'inverse : écrit sous porte (ecran), archivé sous robot_lecture (robot:lecture)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_134), jsonb_build_array(pg_temp.cadre_134(1, 0.30), pg_temp.cadre_134(2, 0.33)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '2|0', '134.3 : deux cadres rangés par l''écran');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb; v_f uuid := (select f2 from essai_134);
begin
  v_j := public.factures_noter_reperes(v_f, jsonb_build_array(pg_temp.cadre_134(1, 0.31), pg_temp.cadre_134(2, 0.33)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '134.3 : sous robot_lecture, le cadre rangé par l''écran est remplacé (1 noté, 1 archivé)');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v_f and archive_le is not null), 'robot:lecture', '134.3 : le cadre archivé dit par où il l''a été');
  update public.factures_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where facture_id = v_f and archive_le is null and par_ou = 'ecran';
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v_f and archive_le is null), 1, '134.3 : archivage direct, sous robot_lecture, d''un cadre de l''écran');
end $$;
reset role;

-- 134.4 : les voies refusées le restent (écriture ET archivage)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'assistant:claude', false);
set role porte;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_134), jsonb_build_array(pg_temp.cadre_134(3, 0.36)))$q$, 'reperes_voie_refusee');
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where archive_le is null$q$, 'reperes_voie_refusee');
reset role;
select set_config('app.par_ou', 'n8n', false);
set role porte;
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where archive_le is null$q$, 'reperes_voie_refusee');
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'ecran', false);
set role robot_lecture;
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where archive_le is null$q$, 'reperes_voie_refusee');
reset role;
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_134), '[]'::jsonb)$q$, null);
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where archive_le is null$q$, null);
reset role;
select set_config('app.par_ou', '', false);
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id in ((select f1 from essai_134), (select f2 from essai_134)) and archive_le is null), 2, '134.4 : les refus n''ont rien archivé'); end $$;

-- 134.5 : toute autre colonne modifiée reste refusée PAR LA GARDE. Les droits par colonnes l'arrêtent déjà (127) ; pour prouver la garde elle-même, le droit est prêté le temps de l'essai (base jetable).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.doit_echouer($q$update public.factures_reperes set page = 2 where archive_le is null$q$, null);   -- droit par colonnes
reset role;
grant update (page, x, nature, ligne_id) on public.factures_reperes to porte, robot_lecture;
set role porte;
select pg_temp.doit_echouer($q$update public.factures_reperes set page = 2 where archive_le is null$q$, 'reperes_archivage_seul');
select pg_temp.doit_echouer($q$update public.factures_reperes set x = 0.2, archive_le = now(), archive_par = 'x' where archive_le is null$q$, 'reperes_archivage_seul');
select pg_temp.doit_echouer($q$update public.factures_reperes set nature = 'bl' where archive_le is null$q$, 'reperes_archivage_seul');
-- un repère archivé ne se désarchive pas, par aucune des deux voies
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = null, archive_par = null where archive_le is not null$q$, 'reperes_archivage_seul');
-- une nouvelle date d'archivage : le socle garde la date d'origine (001), rien ne change
do $$
declare v_avant text;
begin
  select string_agg(id || '=' || archive_le, ',' order by id) into v_avant from public.factures_reperes where archive_le is not null;
  update public.factures_reperes set archive_le = now() + interval '1 hour' where archive_le is not null;
  perform pg_temp.egal((select string_agg(id || '=' || archive_le, ',' order by id) from public.factures_reperes where archive_le is not null), v_avant, '134.5 : la date d''archivage d''un repère archivé ne change jamais');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select pg_temp.doit_echouer($q$update public.factures_reperes set page = 2 where archive_le is null$q$, 'reperes_archivage_seul');
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = null, archive_par = null where archive_le is not null$q$, 'reperes_archivage_seul');
reset role;
revoke update (page, x, nature, ligne_id) on public.factures_reperes from porte, robot_lecture;
select set_config('app.par_ou', '', false);

-- 134.6 : 127 rejouée seule remet la garde d'avant ; 133 et 134 rejouées : tout est revenu
create temp table avant_rejeu_134 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs;
\ir ../migrations/127_factures_reperes.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
-- le cadre actif de a2 a été rangé par la lecture (134.3) : sans 134, l'écran ne peut pas l'archiver
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where facture_id = (select f2 from essai_134) and archive_le is null$q$, 'reperes_archivage_seul');
reset role;
select set_config('app.par_ou', '', false);
\ir ../migrations/133_reperes_numero_facture.sql
\ir ../migrations/134_reperes_archivage_autre_voie.sql
\ir ../migrations/134_reperes_archivage_autre_voie.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal((select n || '|' || actifs from avant_rejeu_134), (select (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null)), '134.6 : les rejeux n''ont retiré ni archivé aucun repère');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_reperes_garde()', 'EXECUTE') or has_function_privilege('robot_lecture', 'public.factures_reperes_garde()', 'EXECUTE'), false, '134.6 : rejouée, toujours aucun droit d''exécution sur la garde');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_134), jsonb_build_array(pg_temp.cadre_134(1, 0.32)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '134.6 : rejouée, l''écran remplace de nouveau un cadre de la lecture');
end $$;
reset role;
select set_config('app.par_ou', '', false);
