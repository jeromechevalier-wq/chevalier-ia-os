-- 133 : le cadre du NUMÉRO DE LA FACTURE (migration 133 : la nature « facture » dans la liste fermée des repères). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés).
--   133.1  la liste a neuf valeurs depuis la migration 154 (L11 : « bon_entier » ; CAD : la date et les totaux ; le plan joue toutes les migrations), les trois d'avant gardées ainsi que « facture » ; droits d'exécution comme en 127 ; la contrainte de 127 est validée ; rien d'autre n'a changé (table, règle, fonction d'écriture) ;
--   133.2  SOUS robot_lecture (voie robot:lecture) : le cadre « facture » est rangé avec les autres, rattaché à la première ligne lue ; identique : ignoré ; différent : l'ancien archivé (un seul actif par facture) ;
--   133.3  une facture DÉJÀ repérée par la LECTURE (robot_lecture) est rattrapée SOUS porte (voie écran) : elle reçoit le seul cadre qui manque, sans toucher aux autres (1 noté, 0 archivé) ; les
--          comptages « sans le numéro » des passages ; un cadre qui DIFFÈRE : l'appel réussit, l'ancien (rangé par l'autre voie) est archivé (migration 134) ;
--   133.4  n8n (robot_reflets) et la porte par une autre voie restent refusés ;
--   133.5  base SANS 133 (127 rejouée seule) : aucun repère retiré ; la nature « facture » fait refuser TOUT l'appel (les autres cadres avec) : d'où la question que le serveur pose avant d'écrire ;
--   133.6  127 puis 133 et 134 rejouées (133 deux fois) : la liste a l'état « après 127 + 133 » (quatre valeurs, SANS « bon_entier » : piège du rejeu de 153), les droits, la contrainte validée,
--          les repères : rien n'est perdu ; puis 153 rejouée : cinq valeurs de nouveau (L11) ; puis 154 rejouée : neuf valeurs (CAD).
\ir aides.inc

-- ------------------------------------------------------------------ Mise en place : deux factures dans espace-a (a1, a2), trois lignes lues chacune
create temp table fix_133 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_133 to public;
create or replace function pg_temp.fiche_133(p_espace text, p_cle text) returns void language plpgsql as $$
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
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-133-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":"R133-1","designation":"Ligne 1 (inventée)","quantite":10,"montant_ht":60},{"reference_fournisseur":"R133-2","designation":"Ligne 2 (inventée)","quantite":4,"montant_ht":30},{"reference_fournisseur":"R133-3","designation":"Ligne 3 (inventée)","quantite":1,"montant_ht":10}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_133 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_133('espace-a', 'a1');
select pg_temp.fiche_133('espace-a', 'a2');
select set_config('app.par_ou', '', false);
select public.preparer_espace('espace-a');
create temp table essai_133 as select (select fiche from fix_133 where cle = 'a1') as f1, (select fiche from fix_133 where cle = 'a2') as f2;
grant select on essai_133 to public;

-- 133.1
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '133.1 : neuf natures depuis 154 (CAD), les trois d''avant et « facture » gardées');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE')
    and has_function_privilege('robot_reflets', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '133.1 : la liste reste exécutable par ceux qui écrivent (comme 127)');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE') or has_function_privilege('robot_courrier', 'public.liste_factures_natures_reperes()', 'EXECUTE'), false, '133.1 : ni indicateurs ni robot_courrier');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '133.1 : la contrainte de 127 est validée');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes'::regclass), 1, '133.1 : toujours UNE seule règle (celle du socle)');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_noter_reperes', 'factures_reperes_garde', 'liste_factures_natures_reperes') and p.prosecdef), 0, '133.1 : aucun SECURITY DEFINER');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '133.1 : la fonction d''écriture reste fermée à n8n');
end $$;

-- 133.2 : SOUS robot_lecture, voie robot:lecture (la lecture neuve)
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_133;
  -- la question que le serveur pose avant d'écrire (functions/src/base/factures-reperes.js, SQL_REPERES.natures_connues, L11)
  perform pg_temp.egal((select 'facture' = any (public.liste_factures_natures_reperes())), true, '133.2 : sous robot_lecture, la base dit qu''elle connaît la nature « facture »');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02),
    jsonb_build_object('nature', 'facture', 'position', 1, 'page', 1, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '4|0', '133.2 : sous robot_lecture, le cadre du numéro est rangé avec les autres');
  perform pg_temp.egal((select l."position" from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = v.f1 and r.nature = 'facture' and r.archive_le is null), 1, '133.2 : rattaché à la première ligne lue');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null and ligne_id = (select ligne_id from public.factures_reperes where facture_id = v.f1 and nature = 'facture' and archive_le is null)), 3,
    '133.2 : la première ligne porte ses trois cadres (ligne, bon, numéro de facture)');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'facture', 'position', 1, 'page', 1, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '133.2 : un cadre de numéro identique est ignoré');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'facture', 'position', 1, 'page', 2, 'x', 0.5, 'y', 0.06, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '133.2 : un cadre de numéro différent archive l''ancien');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature = 'facture' and archive_le is null), 1, '133.2 : un seul cadre de numéro actif par facture');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature <> 'facture' and archive_le is null), 3, '133.2 : les autres cadres n''ont pas bougé');
end $$;
-- un second cadre de numéro pour la même ligne, par un insert direct : refusé par l'index (un seul actif par ligne et par nature)
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, l.scan_id, 'facture', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_133) and l."position" = 1 and l.archive_le is null$q$, null);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_133), jsonb_build_array(jsonb_build_object('nature', 'numero', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
reset role;

-- 133.3 : la facture a2 est DÉJÀ repérée par la LECTURE (robot_lecture : deux lignes, un bon) ; le rattrapage d'UNE facture, SOUS porte (voie écran), ajoute le seul cadre qui manque
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_133), jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 3, '133.3 : la facture est repérée par la lecture, comme avant (trois cadres)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record; v_j jsonb; v_avant uuid[];
begin
  select * into v from essai_133;
  perform pg_temp.egal((select 'facture' = any (public.liste_factures_natures_reperes())), true, '133.3 : sous la porte, la base dit qu''elle connaît la nature « facture »');
  select array_agg(id order by id) into v_avant from public.factures_reperes where facture_id = v.f2 and archive_le is null;
  -- le rattrapage d'aujourd'hui : les MÊMES cadres, plus celui du numéro
  v_j := public.factures_noter_reperes(v.f2, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02),
    jsonb_build_object('nature', 'facture', 'position', 1, 'page', 1, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|0', '133.3 : le seul cadre qui manque est ajouté, rien n''est archivé');
  perform pg_temp.egal((select array_agg(id order by id) from public.factures_reperes where facture_id = v.f2 and archive_le is null and nature <> 'facture'), v_avant, '133.3 : les cadres déjà rangés sont les MÊMES lignes (aucun n''a été refait)');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is not null), 0, '133.3 : aucun repère archivé');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v.f2 and nature = 'facture'), 'ecran', '133.3 : par où = écran');
  -- les comptages des passages (functions/src/base/factures-reperes-lot.js, SQL.actifs) : le cadre du numéro ne fait pas une facture « trouvée »
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null and nature <> 'facture'), 3, '133.3 : trois repères comptés, sans le numéro');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null), 4, '133.3 : quatre repères actifs en tout');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null and par_ou = 'robot:lecture'), 3, '133.3 : les trois cadres de la lecture gardent leur voie');
  -- un cadre DIFFÈRE (la ligne 2 a bougé) : l'appel réussit, l'ancien cadre, rangé par la LECTURE, est archivé par l'écran (134) ; les autres ne bougent pas
  v_j := public.factures_noter_reperes(v.f2, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.34, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02),
    jsonb_build_object('nature', 'facture', 'position', 1, 'page', 1, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '133.3 : un cadre diffère : l''appel réussit, l''ancien (rangé par la lecture) est archivé par l''écran');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null), 4, '133.3 : toujours quatre repères actifs');
  perform pg_temp.egal((select y::text from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = v.f2 and r.nature = 'ligne' and l."position" = 2 and r.archive_le is null), '0.340000', '133.3 : le cadre actif de la ligne 2 est le nouveau');
end $$;
reset role;

-- 133.4 : les voies refusées le restent
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'mcp:claude', false);
set role porte;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_133), jsonb_build_array(jsonb_build_object('nature', 'facture', 'position', 1, 'page', 3, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_voie_refusee');
reset role;
select set_config('app.par_ou', '', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_133), '[]'::jsonb)$q$, null);
reset role;

-- 133.5 : base SANS 133 : 127 rejouée seule remet la liste d'avant
create temp table avant_rejeu_133 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs,
  (select count(*) from public.factures_reperes where archive_le is null and nature = 'facture') as numeros, (select count(*) from public.lignes_facture_lues) as lignes;
\ir ../migrations/127_factures_reperes.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'chantier', 'ligne']::text[], '133.5 : 127 rejouée seule remet la liste à trois valeurs');
  perform pg_temp.egal((select n || '|' || actifs || '|' || numeros || '|' || lignes from avant_rejeu_133),
    (select (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null) || '|' || (select count(*) from public.factures_reperes where archive_le is null and nature = 'facture')
       || '|' || (select count(*) from public.lignes_facture_lues)), '133.5 : 127 rejouée ne retire AUCUN repère, pas même ceux du numéro');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), false, '133.5 : la contrainte reposée ne vaut que pour les nouvelles lignes');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$ begin perform pg_temp.egal((select 'facture' = any (public.liste_factures_natures_reperes())), false, '133.5 : sous la porte, la base dit qu''elle ne connaît PAS la nature « facture »'); end $$;
-- la nature « facture » fait refuser TOUT l'appel : le cadre de ligne valide qui l'accompagne n'est pas rangé non plus (d'où le retrait de la nature par le serveur avant l'appel)
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_133), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 3, 'page', 1, 'x', 0.1, 'y', 0.36, 'largeur', 0.8, 'hauteur', 0.02),
  jsonb_build_object('nature', 'facture', 'position', 1, 'page', 2, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)))$q$, 'reperes_invalides');
do $$
declare v_j jsonb;
begin
  perform pg_temp.egal((select count(*)::int from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = (select f2 from essai_133) and l."position" = 3), 0, '133.5 : l''appel refusé n''a rien rangé');
  -- sans la nature « facture », les cadres habituels passent comme avant
  v_j := public.factures_noter_reperes((select f2 from essai_133), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 3, 'page', 1, 'x', 0.1, 'y', 0.36, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|0', '133.5 : sans 133, les cadres habituels sont rangés comme avant');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- 133.6 : 133 (deux fois) et 134 rejouées après 127 : tout est revenu
\ir ../migrations/133_reperes_numero_facture.sql
\ir ../migrations/133_reperes_numero_facture.sql
\ir ../migrations/134_reperes_archivage_autre_voie.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'chantier', 'facture', 'ligne']::text[], '133.6 : état après 127 + 133 : quatre valeurs, sans « bon_entier » (piège du rejeu : rejouer 153 ensuite)');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '133.6 : rejouée, la contrainte est de nouveau validée');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE')
    and has_function_privilege('robot_reflets', 'public.liste_factures_natures_reperes()', 'EXECUTE') and not has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '133.6 : rejouée, mêmes droits');
  perform pg_temp.egal((select numeros from avant_rejeu_133)::int, (select count(*)::int from public.factures_reperes where archive_le is null and nature = 'facture'), '133.6 : les cadres de numéro d''avant le rejeu sont toujours là');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where archive_le is null), (select actifs from avant_rejeu_133)::int + 1, '133.6 : rien de perdu (les repères d''avant, plus celui rangé sans 133)');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_133), jsonb_build_array(jsonb_build_object('nature', 'facture', 'position', 1, 'page', 2, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '133.6 : rejouée, le cadre du numéro est de nouveau accepté sous la porte');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f1 from essai_133), jsonb_build_array(jsonb_build_object('nature', 'facture', 'position', 1, 'page', 3, 'x', 0.6, 'y', 0.05, 'largeur', 0.2, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '133.6 : rejouée, le cadre du numéro est de nouveau accepté sous robot_lecture');
end $$;
reset role;
select set_config('app.par_ou', '', false);
-- 133.6 (L11) : le piège du rejeu se répare en rejouant 153 ensuite
\ir ../migrations/153_reperes_bon_entier.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$ begin perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'facture', 'ligne']::text[], '133.6 : 153 rejouée après 127 + 133 : cinq valeurs de nouveau'); end $$;
-- 133.6 (CAD) : puis 154, la dernière qui refait la liste
\ir ../migrations/154_reperes_champs_facture.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$ begin perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '133.6 : 154 rejouée ensuite : neuf valeurs de nouveau'); end $$;
