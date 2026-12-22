-- 153 : le cadre du BON ENTIER (migration 153 : la nature « bon_entier » dans la liste fermée des repères). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés).
-- Le test REJOUE sa migration en tête, puis 154 (qui refait la même liste après elle : tout rejeu va jusqu'à la dernière) (la migration est déjà jouée par le plan : ce rejeu prouve qu'il est sans effet).
--   153.1  la liste complète, après toutes les migrations, a neuf valeurs depuis 154 (CAD : la date et les totaux), les cinq de 153 gardées ; droits d'exécution comme en 127 et 133 ; la contrainte de 127 est validée ; rien d'autre n'a changé (règle, fonctions) ;
--   153.2  SOUS robot_lecture (voie robot:lecture) : un bon sur DEUX pages : deux cadres « bon_entier » actifs, chacun sur sa ligne (la première du bon, la première du bon sur la page 2),
--          rangés avec le numéro du bon (« bl ») et le chantier ; identique : ignoré ; différent : l'ancien archivé ; une nature inconnue fait refuser l'appel ;
--   153.3  SOUS porte (voie écran) : le rattrapage d'une facture reçoit le cadre « bon_entier » qui manque, rien d'autre n'est refait ;
--   153.4  n8n (robot_reflets) reste refusé ;
--   153.5  133 rejouée seule (piège du rejeu) : la liste revient à quatre valeurs, aucun repère retiré ; « bon_entier » fait refuser TOUT l'appel ; 153 rejouée (deux fois) : tout est revenu.
--   153.6  127 rejouée sur une base qui a des cadres « bon_entier », puis 153 DIRECTEMENT (sans 133) : liste à cinq valeurs, contrainte validée, aucun repère perdu.
\ir aides.inc
\ir ../migrations/153_reperes_bon_entier.sql
\ir ../migrations/154_reperes_champs_facture.sql

-- ------------------------------------------------------------------ Mise en place : une facture dans espace-a, quatre lignes lues (un bon : lignes 1 à 3, la ligne 3 sur la page 2 ; la ligne 4 hors bon)
create temp table fix_153 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_153 to public;
create or replace function pg_temp.fiche_153(p_espace text, p_cle text) returns void language plpgsql as $$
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
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-153-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":null,"designation":"Produit inventé","quantite":5,"montant_ht":50},{"reference_fournisseur":null,"designation":"Attente inventée","quantite":1,"montant_ht":20},{"reference_fournisseur":null,"designation":"Pompe inventée","quantite":1,"montant_ht":25},{"reference_fournisseur":null,"designation":"Frais inventés","quantite":null,"montant_ht":5}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_153 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_153('espace-a', 'a1');
select pg_temp.fiche_153('espace-a', 'a2');
select set_config('app.par_ou', '', false);
select public.preparer_espace('espace-a');
create temp table essai_153 as select (select fiche from fix_153 where cle = 'a1') as f1, (select fiche from fix_153 where cle = 'a2') as f2;
grant select on essai_153 to public;

-- 153.1
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '153.1 : neuf natures depuis 154, les cinq de 153 gardées');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE')
    and has_function_privilege('robot_reflets', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '153.1 : la liste reste exécutable par ceux qui écrivent (comme 127 et 133)');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE') or has_function_privilege('robot_courrier', 'public.liste_factures_natures_reperes()', 'EXECUTE'), false, '153.1 : ni indicateurs ni robot_courrier');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '153.1 : la contrainte de 127 est validée');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes'::regclass), 1, '153.1 : toujours UNE seule règle (celle du socle)');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_noter_reperes', 'factures_reperes_garde', 'liste_factures_natures_reperes') and p.prosecdef), 0, '153.1 : aucun SECURITY DEFINER');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '153.1 : la fonction d''écriture reste fermée à n8n');
  perform pg_temp.egal((select count(*)::int from pg_indexes where tablename = 'factures_reperes' and indexname = 'factures_reperes_un' and indexdef like '%(espace_id, ligne_id, nature)%'), 1, '153.1 : l''index unique de 127 est inchangé');
end $$;

-- 153.2 : SOUS robot_lecture, voie robot:lecture (la lecture neuve) ; un bon sur deux pages
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_153;
  -- la question que le serveur pose avant d'écrire (functions/src/base/factures-reperes.js, SQL_REPERES.natures_connues)
  perform pg_temp.egal((select 'bon_entier' = any (public.liste_factures_natures_reperes())), true, '153.2 : sous robot_lecture, la base dit qu''elle connaît la nature « bon_entier »');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.17, 'y', 0.80, 'largeur', 0.04, 'hauteur', 0.01),
    jsonb_build_object('nature', 'chantier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.70, 'largeur', 0.2, 'hauteur', 0.05),
    jsonb_build_object('nature', 'bon_entier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.12),
    jsonb_build_object('nature', 'bon_entier', 'position', 3, 'page', 2, 'x', 0.03, 'y', 0.10, 'largeur', 0.6, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '5|0', '153.2 : sous robot_lecture, les deux cadres du bon entier sont rangés avec les autres');
  perform pg_temp.egal((select array_agg(l."position" || ':' || r.page order by l."position") from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id
    where r.facture_id = v.f1 and r.nature = 'bon_entier' and r.archive_le is null), array['1:1', '3:2'], '153.2 : DEUX cadres actifs pour ce bon, sur la première ligne du bon et sur la première ligne de la page 2');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'bon_entier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.12)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '153.2 : un cadre de bon entier identique est ignoré');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'bon_entier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.13)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '153.2 : un cadre de bon entier différent archive l''ancien');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature = 'bon_entier' and archive_le is null), 2, '153.2 : toujours deux cadres de bon entier actifs (un par page)');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature <> 'bon_entier' and archive_le is null), 3, '153.2 : les autres cadres n''ont pas bougé');
end $$;
-- un second cadre de bon entier pour la même ligne, par un insert direct : refusé par l'index (un seul actif par ligne et par nature)
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, l.scan_id, 'bon_entier', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_153) and l."position" = 1 and l.archive_le is null$q$, null);
-- une nature inconnue reste refusée (et fait refuser TOUT l'appel)
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_153), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 4, 'page', 2, 'x', 0.1, 'y', 0.3, 'largeur', 0.3, 'hauteur', 0.01),
  jsonb_build_object('nature', 'bon', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = (select f1 from essai_153) and l."position" = 4), 0, '153.2 : l''appel refusé n''a rien rangé'); end $$;
reset role;

-- 153.3 : la facture a2 est déjà repérée par la LECTURE (sans bon entier) ; le rattrapage SOUS porte (voie écran) ajoute le seul cadre qui manque
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_153), jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 2, '153.3 : la facture est repérée par la lecture, comme avant (deux cadres)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record; v_j jsonb; v_avant uuid[];
begin
  select * into v from essai_153;
  perform pg_temp.egal((select 'bon_entier' = any (public.liste_factures_natures_reperes())), true, '153.3 : sous la porte, la base dit qu''elle connaît la nature « bon_entier »');
  select array_agg(id order by id) into v_avant from public.factures_reperes where facture_id = v.f2 and archive_le is null;
  v_j := public.factures_noter_reperes(v.f2, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bon_entier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.12)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|0', '153.3 : le seul cadre qui manque est ajouté, rien n''est archivé');
  perform pg_temp.egal((select array_agg(id order by id) from public.factures_reperes where facture_id = v.f2 and archive_le is null and nature <> 'bon_entier'), v_avant, '153.3 : les cadres déjà rangés sont les MÊMES lignes');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v.f2 and nature = 'bon_entier'), 'ecran', '153.3 : par où = écran');
end $$;
reset role;

-- 153.4 : n8n reste refusé
select set_config('app.par_ou', '', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_153), '[]'::jsonb)$q$, null);
reset role;

-- 153.5 : piège du rejeu : 133 rejouée seule retire « bon_entier » de la liste ; 153 rejouée la remet
create temp table avant_rejeu_153 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs,
  (select count(*) from public.factures_reperes where archive_le is null and nature = 'bon_entier') as blocs, (select count(*) from public.lignes_facture_lues) as lignes;
\ir ../migrations/133_reperes_numero_facture.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'chantier', 'facture', 'ligne']::text[], '153.5 : 133 rejouée seule remet la liste à quatre valeurs, sans « bon_entier »');
  perform pg_temp.egal((select n || '|' || actifs || '|' || blocs || '|' || lignes from avant_rejeu_153),
    (select (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null) || '|' || (select count(*) from public.factures_reperes where archive_le is null and nature = 'bon_entier')
       || '|' || (select count(*) from public.lignes_facture_lues)), '153.5 : 133 rejouée ne retire AUCUN repère, pas même ceux du bon entier');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$ begin perform pg_temp.egal((select 'bon_entier' = any (public.liste_factures_natures_reperes())), false, '153.5 : sous la porte, la base dit qu''elle ne connaît PAS « bon_entier »'); end $$;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_153), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.03, 'y', 0.82, 'largeur', 0.5, 'hauteur', 0.01),
  jsonb_build_object('nature', 'bon_entier', 'position', 3, 'page', 2, 'x', 0.03, 'y', 0.10, 'largeur', 0.6, 'hauteur', 0.02)))$q$, 'reperes_invalides');
reset role;
select set_config('app.par_ou', '', false);
\ir ../migrations/153_reperes_bon_entier.sql
\ir ../migrations/153_reperes_bon_entier.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'facture', 'ligne']::text[], '153.5 : 153 rejouée (deux fois) : cinq natures de nouveau');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '153.5 : la contrainte est validée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE') and not has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '153.5 : mêmes droits');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where archive_le is null), (select actifs from avant_rejeu_153)::int, '153.5 : rien de perdu');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_153), jsonb_build_array(jsonb_build_object('nature', 'bon_entier', 'position', 3, 'page', 2, 'x', 0.03, 'y', 0.10, 'largeur', 0.6, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|0', '153.5 : rejouée, le cadre du bon entier est de nouveau accepté sous la porte');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- 153.6 : 127 rejouée alors que la base a des cadres « bon_entier » ; 153 jouée DIRECTEMENT (pas 133, qui revaliderait la contrainte avec sa liste à quatre valeurs)
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes where nature = 'bon_entier' and archive_le is null) > 0, true, '153.6 : la base a des cadres du bon entier avant le rejeu'); end $$;
create temp table avant_rejeu_127_153 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs,
  (select count(*) from public.factures_reperes where nature = 'bon_entier') as blocs, (select count(*) from public.lignes_facture_lues) as lignes;
\ir ../migrations/127_factures_reperes.sql
\ir ../migrations/153_reperes_bon_entier.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'facture', 'ligne']::text[], '153.6 : 127 puis 153 : cinq natures');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '153.6 : la contrainte est validée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '153.6 : droits redonnés');
  perform pg_temp.egal(
    (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null) || '|' || (select count(*) from public.factures_reperes where nature = 'bon_entier') || '|' || (select count(*) from public.lignes_facture_lues),
    (select n || '|' || actifs || '|' || blocs || '|' || lignes from avant_rejeu_127_153), '153.6 : aucun repère perdu, pas même ceux du bon entier');
end $$;
