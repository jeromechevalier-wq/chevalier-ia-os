-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
-- 130 : les passages du rattrapage des repères (migration 130, PR 12d-1). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés, adresses en exemple.test).
--   130.1  la table : espace_id, sécurité par ligne forcée, UNE seule règle, journal gardé, registre et mode d'emploi, listes fermées, aucun SECURITY DEFINER, droits par rôle (robot_lecture et n8n : rien) ;
--   130.2  l'écriture : recensement par la fonction (voie écran seulement), naissance « recensé », une seule ligne non annulée par lot et par facture, identité figée, issue finale figée, tentatives qui ne reculent pas ;
--   130.3  l'annulation EXACTE de l'essai : seuls les repères de reperes_ids sont archivés (jamais un repère posé par la lecture), lot « suite » refusé, appel répété sans effet ;
--   130.4  cloisonnement : un autre espace ne voit rien ; assistant, routine, robot_lecture, robot_reflets (n8n), robot_courrier, indicateurs refusés ; le journal ne contient aucun texte ;
--   130.5  la définition d'une facture rattrapable (la même requête que le serveur) ;
--   130.6  le retour arrière (scripts/130-revenir.sql) retire la table sans toucher aux factures, lignes, scans ni repères ; la migration se rejoue (table vide), deux fois ; la 127 reste entière.
\ir aides.inc

-- ------------------------------------------------------------------ Mise en place : trois factures dans espace-a (A1, A2, A3), une dans espace-b (B1) ; deux lignes lues chacune
create temp table fix_130 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_130 to public;
create or replace function pg_temp.fiche_130(p_espace text, p_cle text) returns void language plpgsql as $$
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
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-130-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":"R130-1","designation":"Ligne 1 (inventée)","quantite":10,"montant_ht":60},{"reference_fournisseur":"R130-2","designation":"Ligne 2 (inventée)","quantite":4,"montant_ht":40}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_130 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_130('espace-a', 'a1');
select pg_temp.fiche_130('espace-a', 'a2');
select pg_temp.fiche_130('espace-a', 'a3');
select pg_temp.fiche_130('espace-b', 'b1');
select set_config('app.par_ou', '', false);
create temp table essai_130 as select (select fiche from fix_130 where cle = 'a1') as f1, (select fiche from fix_130 where cle = 'a2') as f2, (select fiche from fix_130 where cle = 'a3') as f3,
  (select fiche from fix_130 where cle = 'b1') as fb, gen_random_uuid() as lot_essai, gen_random_uuid() as lot_suite;
grant select on essai_130 to public;

-- 130.1
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.factures_reperes_passages'::regclass), true, '130.1 : sécurité par ligne forcée');
  perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = 'public.factures_reperes_passages'::regclass and a.attname = 'espace_id'), true, '130.1 : espace_id obligatoire');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes_passages'::regclass), 1, '130.1 : UNE seule règle (celle du socle)');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_reperes_passages'::regclass and g.tgname = 'zz_socle_journal'), 1, '130.1 : le journal automatique est gardé');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '%passages%' or p.proname like 'liste_factures_passages%') and p.prosecdef), 0, '130.1 : aucune fonction SECURITY DEFINER');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'factures_reperes_passages' and nature = 'source' and archive_le is null), 1, '130.1 : au registre de l''espace');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'factures_reperes_passages'), 1, '130.1 : au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet = 'factures_reperes_passages'),
    (select count(*)::int from pg_attribute a where a.attrelid = 'public.factures_reperes_passages'::regclass and a.attnum > 0 and not a.attisdropped), '130.1 : une ligne du mode d''emploi par colonne');
  -- les colonnes que l'exigence du brief demande
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.factures_reperes_passages'::regclass and a.attname in ('appel_le', 'cout_eur', 'tentatives', 'plan_appels', 'plan_estimation_centimes', 'reperes_ids', 'lot_confirme_le', 'appel_ia')), 8, '130.1 : les colonnes de suivi existent');
  perform pg_temp.egal(public.liste_factures_passages_issues() @> array['en_cours', 'recense', 'abandon', 'image_non_lue'], true, '130.1 : les issues en_cours, recense, abandon, image_non_lue existent');
  perform pg_temp.egal(public.liste_factures_passages_etapes(), array['essai', 'suite'], '130.1 : deux étapes');
  -- les droits, rôle par rôle
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes_passages', 'DELETE'), false, '130.1 : aucun delete pour la porte');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes_passages', 'UPDATE'), false, '130.1 : pas de update de table entière pour la porte');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes_passages', 'SELECT') and has_table_privilege('porte', 'public.factures_reperes_passages', 'INSERT'), true, '130.1 : la porte lit et ajoute');
  perform pg_temp.egal(has_column_privilege('porte', 'public.factures_reperes_passages', 'cout_eur', 'UPDATE') and has_column_privilege('porte', 'public.factures_reperes_passages', 'issue', 'UPDATE'), true, '130.1 : la porte met à jour l''issue et le coût');
  perform pg_temp.egal(has_column_privilege('porte', 'public.factures_reperes_passages', 'facture_id', 'UPDATE') or has_column_privilege('porte', 'public.factures_reperes_passages', 'genre', 'UPDATE') or has_column_privilege('porte', 'public.factures_reperes_passages', 'lot', 'UPDATE'), false, '130.1 : l''identité n''est pas modifiable');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_reperes_passages', 'SELECT') or has_table_privilege('robot_lecture', 'public.factures_reperes_passages', 'INSERT') or has_column_privilege('robot_lecture', 'public.factures_reperes_passages', 'issue', 'UPDATE'), false, '130.1 : rien pour robot_lecture');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.factures_reperes_passages', 'SELECT') or has_table_privilege('robot_reflets', 'public.factures_reperes_passages', 'INSERT') or has_column_privilege('robot_reflets', 'public.factures_reperes_passages', 'issue', 'UPDATE'), false, '130.1 : rien pour robot_reflets (n8n)');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.factures_reperes_passages', 'SELECT') or has_table_privilege('robot_courrier', 'public.factures_reperes_passages', 'SELECT'), false, '130.1 : rien pour indicateurs ni robot_courrier');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_passages_noter(uuid, text, jsonb)', 'EXECUTE') and has_function_privilege('porte', 'public.factures_passages_annuler_essai(uuid)', 'EXECUTE'), true, '130.1 : la porte exécute les deux fonctions');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.factures_passages_noter(uuid, text, jsonb)', 'EXECUTE') or has_function_privilege('robot_reflets', 'public.factures_passages_noter(uuid, text, jsonb)', 'EXECUTE')
    or has_function_privilege('robot_lecture', 'public.factures_passages_annuler_essai(uuid)', 'EXECUTE') or has_function_privilege('robot_reflets', 'public.factures_passages_annuler_essai(uuid)', 'EXECUTE'), false, '130.1 : ni robot_lecture ni n8n n''exécutent les fonctions');
  -- aucune table ni fonction de la 130 n'a de droit sur couts_ia (aucun droit ajouté)
end $$;

-- 130.2 : le recensement, par la voie écran
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_130;
  v_j := public.factures_passages_noter(v.lot_essai, 'essai', jsonb_build_array(
    jsonb_build_object('facture_id', v.f1, 'genre', 'pdf_texte'), jsonb_build_object('facture_id', v.f2, 'genre', 'pdf_scanne'), jsonb_build_object('facture_id', v.f3, 'genre', 'facturx')));
  perform pg_temp.egal((v_j ->> 'notes')::int, 3, '130.2 : trois passages recensés');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes_passages where lot = v.lot_essai and issue = 'recense' and tentatives = 0 and not appel_ia and reperes_ids = '{}'), 3, '130.2 : ils naissent « recensé », sans appel ni repère');
  perform pg_temp.egal((select par_ou from public.factures_reperes_passages where lot = v.lot_essai limit 1), 'ecran', '130.2 : par où = écran');
  v_j := public.factures_passages_noter(v.lot_essai, 'essai', jsonb_build_array(jsonb_build_object('facture_id', v.f1, 'genre', 'pdf_texte')));
  perform pg_temp.egal((v_j ->> 'notes')::int, 0, '130.2 : une facture déjà dans le lot est ignorée');
end $$;
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'inconnue', '[]'::jsonb)$q$, 'passages_invalides');
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', gen_random_uuid(), 'genre', 'pdf_texte')))$q$, 'facture_introuvable');
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', (select f1 from essai_130), 'genre', 'inconnu')))$q$, 'passages_invalides');
select pg_temp.doit_echouer($q$select public.factures_passages_noter((select lot_essai from essai_130), 'suite', '[]'::jsonb)$q$, 'passages_invalides');   -- un lot garde son étape
-- naissance : un insert direct qui naît autrement que « recensé » est refusé
select pg_temp.doit_echouer($q$insert into public.factures_reperes_passages (lot, etape, facture_id, genre, issue) values (gen_random_uuid(), 'essai', (select f1 from essai_130), 'pdf_texte', 'prevu')$q$, 'passages_naissance_invalide');
select pg_temp.doit_echouer($q$insert into public.factures_reperes_passages (lot, etape, facture_id, genre, appel_ia, appel_le) values (gen_random_uuid(), 'essai', (select f1 from essai_130), 'pdf_texte', true, now())$q$, 'passages_naissance_invalide');
-- une facture d'un AUTRE espace : refusée (clé étrangère avec espace_id)
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', (select fb from essai_130), 'genre', 'pdf_texte')))$q$, 'facture_introuvable');
-- l'identité est figée (aucun droit de colonne, puis déclencheur)
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set genre = 'image' where lot = (select lot_essai from essai_130)$q$, null);
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set lot = gen_random_uuid() where lot = (select lot_essai from essai_130)$q$, null);
select pg_temp.doit_echouer($q$delete from public.factures_reperes_passages$q$, null);
-- les transitions : prévu, puis en cours (réservation), puis final ; une issue finale ne revient pas ; « recensé » ne revient pas ; les tentatives ne reculent pas
update public.factures_reperes_passages set issue = 'prevu' where lot = (select lot_essai from essai_130);
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set issue = 'recense' where lot = (select lot_essai from essai_130)$q$, 'passages_transition');
update public.factures_reperes_passages set issue = 'en_cours', tentatives = tentatives + 1, appel_ia = true, appel_le = now() where facture_id = (select f2 from essai_130) and issue = 'prevu';
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set tentatives = 0 where facture_id = (select f2 from essai_130) and issue = 'en_cours'$q$, 'passages_appels');
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set appel_ia = false where facture_id = (select f2 from essai_130) and issue = 'en_cours'$q$, null);   -- appel_ia et appel_le vont ensemble
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set tentatives = 3 where facture_id = (select f2 from essai_130) and issue = 'en_cours'$q$, null);
do $$
begin
  update public.factures_reperes_passages set issue = 'ia_sans_cadre', cout_eur = 0.0123, nb_lignes = 2, nb_reperes = 0, traite_le = now() where facture_id = (select f2 from essai_130) and issue = 'en_cours';
  perform pg_temp.egal((select count(*)::int from public.factures_reperes_passages where facture_id = (select f2 from essai_130) and issue = 'ia_sans_cadre' and appel_ia and cout_eur = 0.0123), 1, '130.2 : une réservation puis une issue finale avec son coût');
end $$;
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set issue = 'prevu' where facture_id = (select f2 from essai_130) and issue = 'ia_sans_cadre'$q$, 'passages_issue_finale');
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set issue = 'trouves' where facture_id = (select f2 from essai_130) and issue = 'ia_sans_cadre'$q$, 'passages_issue_finale');
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set cout_eur = 5 where facture_id = (select f2 from essai_130) and issue = 'ia_sans_cadre'$q$, 'passages_issue_finale');
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set cout_eur = -1 where facture_id = (select f3 from essai_130)$q$, null);
-- un seul passage non annulé par lot et par facture : un insert direct du même couple est refusé
select pg_temp.doit_echouer($q$insert into public.factures_reperes_passages (lot, etape, facture_id, genre) values ((select lot_essai from essai_130), 'essai', (select f1 from essai_130), 'pdf_texte')$q$, null);
reset role;

-- 130.3 : l'annulation EXACTE de l'essai. A1 : un repère posé par la LECTURE (robot_lecture) AVANT le passage ; A3 : un repère posé par le passage (voie écran, par la fonction de la 127).
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select public.factures_noter_reperes((select f1 from essai_130), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02)));
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record; v_j jsonb; v_ids uuid[];
begin
  select * into v from essai_130;
  -- A3 : le passage pose ses repères (la 127 sous la voie écran) et en note les identifiants
  v_j := public.factures_noter_reperes(v.f3, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 2, '130.3 : deux repères posés sur A3');
  select array_agg(id order by id) into v_ids from public.factures_reperes where facture_id = v.f3 and archive_le is null;
  update public.factures_reperes_passages set issue = 'trouves', nb_lignes = 2, nb_reperes = 2, reperes_ids = v_ids, traite_le = now() where facture_id = v.f3 and lot = v.lot_essai;
  -- A1 : la lecture avait déjà posé un repère : le passage n'écrit rien (issue « trouves », aucun identifiant)
  update public.factures_reperes_passages set issue = 'trouves', nb_lignes = 2, nb_reperes = 0, traite_le = now() where facture_id = v.f1 and lot = v.lot_essai;
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null), 1, '130.3 : A1 garde le repère de la lecture');
  -- une suite et un essai : « lot_pas_essai » pour la suite
  perform public.factures_passages_noter(v.lot_suite, 'suite', jsonb_build_array(jsonb_build_object('facture_id', v.f1, 'genre', 'pdf_texte')));
end $$;
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai((select lot_suite from essai_130))$q$, 'lot_pas_essai');
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai(gen_random_uuid())$q$, 'lot_introuvable');
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai(null)$q$, 'lot_introuvable');
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_130;
  v_j := public.factures_passages_annuler_essai(v.lot_essai);
  perform pg_temp.egal((v_j ->> 'archives')::int, 2, '130.3 : exactement les deux repères du passage sont archivés');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f3 and archive_le is null), 0, '130.3 : A3 n''a plus de repère actif');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null), 1, '130.3 : le repère posé par la LECTURE sur A1 n''est PAS archivé');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f3 and archive_le is not null and archive_par = 'alice@exemple.test'), 2, '130.3 : archivés (jamais supprimés), qui et quand');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes_passages where lot = v.lot_essai and issue = 'annule' and annule_le is not null), 3, '130.3 : les trois passages sont annulés');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes_passages where facture_id = v.f2 and appel_ia and issue = 'annule'), 1, '130.3 : un passage annulé garde la trace de son appel (plafond du jour)');
  -- second appel : sans effet
  v_j := public.factures_passages_annuler_essai(v.lot_essai);
  perform pg_temp.egal((v_j ->> 'archives')::int || '|' || (v_j ->> 'annules')::int, '0|0', '130.3 : un second appel n''a aucun effet');
  -- l'essai annulé ne gêne pas un nouvel essai des mêmes factures
  perform pg_temp.egal((public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', v.f3, 'genre', 'facturx'))) ->> 'notes')::int, 1, '130.3 : un nouvel essai peut reprendre la même facture');
end $$;
-- un passage annulé ne bouge plus (sauf le coût d'un appel encore en vol, une fois)
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set issue = 'prevu' where facture_id = (select f3 from essai_130) and issue = 'annule'$q$, 'passages_annule_fige');
reset role;

-- 130.4 : cloisonnement
select pg_temp.entrer('espace-b', 'personne-b@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes_passages), 0, '130.4 : un autre espace ne voit aucun passage'); end $$;
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai((select lot_essai from essai_130))$q$, 'lot_introuvable');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- les autres voies de la porte : refusées par le déclencheur
select set_config('app.par_ou', 'assistant', false);
set role porte;
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'essai', '[]'::jsonb)$q$, 'passages_voie_refusee');
select pg_temp.doit_echouer($q$update public.factures_reperes_passages set cout_eur = 1 where facture_id = (select f3 from essai_130)$q$, 'passages_voie_refusee');
reset role;
select set_config('app.par_ou', 'robot:routine', false);
set role porte;
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai((select lot_essai from essai_130))$q$, 'passages_voie_refusee');
reset role;
-- robot_lecture, robot_reflets (n8n), robot_courrier, indicateurs : aucun droit
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes_passages$q$, null);
select pg_temp.doit_echouer($q$select public.factures_passages_noter(gen_random_uuid(), 'essai', '[]'::jsonb)$q$, null);
reset role;
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes_passages$q$, null);
select pg_temp.doit_echouer($q$select public.factures_passages_annuler_essai(gen_random_uuid())$q$, null);
select pg_temp.doit_echouer($q$insert into public.factures_reperes_passages (lot, etape, facture_id, genre) values (gen_random_uuid(), 'essai', (select f1 from essai_130), 'pdf_texte')$q$, null);
reset role;
set role robot_courrier;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes_passages$q$, null);
reset role;
set role indicateurs;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes_passages$q$, null);
reset role;
-- le journal ne contient aucun texte de facture : seulement des identifiants, des mots d'état et des nombres
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures_reperes_passages' and (avant::text ~* 'Fournisseur 1|FA-130|R130|Ligne 1' or apres::text ~* 'Fournisseur 1|FA-130|R130|Ligne 1')), 0, '130.4 : le journal ne contient aucun nom, numéro ni libellé');
  perform pg_temp.egal((select count(*)::int > 0 from public.journal_modifications where table_nom = 'factures_reperes_passages'), true, '130.4 : le journal est gardé');
end $$;

-- 130.5 : la définition d'une facture rattrapable : la MÊME requête que le serveur (functions/src/base/factures-reperes-lot.js, SQL_RATTRAPABLES ; un test JS vérifie qu'elle est recopiée mot pour mot ici)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table rattrapables_130 (n int);
grant all on rattrapables_130 to public;
-- RATTRAPABLES-DEBUT
insert into rattrapables_130 select count(*)::int from (select f.id, f.date_facture from public.factures f where f.fichier_path is not null and exists (select 1 from public.lignes_facture_detail d where d.facture_id = f.id and not d.ajoutee_a_la_main) and not exists (select 1 from public.factures_reperes r where r.facture_id = f.id and r.archive_le is null) and not exists (select 1 from public.factures_reperes_passages p where p.facture_id = f.id and p.issue in ('trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'))) x;
-- RATTRAPABLES-FIN
do $$
begin
  -- A1 a un repère actif (posé par la lecture) ; A2 a un passage final (ia_sans_cadre, annulé avec l'essai : donc rattrapable de nouveau) ; A3 : repères archivés, passage annulé : rattrapable.
  perform pg_temp.egal((select n from rattrapables_130), 2, '130.5 : A2 et A3 sont rattrapables, A1 (repère actif) non');
end $$;
-- un passage final retire la facture de la liste (A2 devient « abandon »)
do $$
declare v record; v_lot uuid := gen_random_uuid();
begin
  select * into v from essai_130;
  perform public.factures_passages_noter(v_lot, 'suite', jsonb_build_array(jsonb_build_object('facture_id', v.f2, 'genre', 'sans_pdf')));
  update public.factures_reperes_passages set issue = 'prevu' where lot = v_lot;
  update public.factures_reperes_passages set issue = 'sans_pdf', traite_le = now() where lot = v_lot;
  perform pg_temp.egal((select count(*)::int from public.factures f where f.fichier_path is not null and exists (select 1 from public.lignes_facture_detail d where d.facture_id = f.id and not d.ajoutee_a_la_main)
    and not exists (select 1 from public.factures_reperes r where r.facture_id = f.id and r.archive_le is null)
    and not exists (select 1 from public.factures_reperes_passages p where p.facture_id = f.id and p.issue in ('trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'))), 1, '130.5 : un passage final retire la facture de la liste');
end $$;
reset role;

-- 130.6 : le retour arrière, puis le rejeu
select pg_temp.entrer('espace-a', 'migration');
create temp table avant_130 as select
  (select count(*)::int from public.factures) as factures, (select count(*)::int from public.factures_scans) as scans, (select count(*)::int from public.lignes_facture_lues) as lignes,
  (select count(*)::int from public.factures_reperes) as reperes_total, (select count(*)::int from public.factures_reperes where archive_le is null) as reperes_actifs;
\ir ../scripts/130-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regclass('public.factures_reperes_passages') is null, true, '130.6 : la table est retirée');
  perform pg_temp.egal(to_regprocedure('public.factures_passages_noter(uuid, text, jsonb)') is null and to_regprocedure('public.factures_passages_annuler_essai(uuid)') is null, true, '130.6 : les fonctions sont retirées');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'factures_reperes_passages' and archive_le is null), 0, '130.6 : le registre est archivé, pas supprimé');
  perform pg_temp.egal((select count(*)::int > 0 from public.registre_tables where nom_table = 'factures_reperes_passages'), true, '130.6 : la ligne du registre reste (archivée)');
  perform pg_temp.egal(to_regclass('public.factures_reperes') is not null, true, '130.6 : la table des repères de la 127 reste');
  perform pg_temp.egal((select count(*)::int from public.factures), (select factures from avant_130), '130.6 : mêmes factures');
  perform pg_temp.egal((select count(*)::int from public.factures_scans), (select scans from avant_130), '130.6 : mêmes scans');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues), (select lignes from avant_130), '130.6 : mêmes lignes');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes), (select reperes_total from avant_130), '130.6 : mêmes repères (rien n''est supprimé)');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where archive_le is null), (select reperes_actifs from avant_130), '130.6 : mêmes repères actifs');
end $$;
-- le rejeu : la table revient VIDE, les lignes archivées redeviennent actives ; deux rejeux de suite
\ir ../migrations/130_factures_reperes_passages.sql
\ir ../migrations/130_factures_reperes_passages.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regclass('public.factures_reperes_passages') is not null, true, '130.6 : la table est revenue');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'factures_reperes_passages' and archive_le is null and espace_id = 'espace-a'), 1, '130.6 : une seule ligne active au registre après deux rejeux');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where objet = 'factures_reperes_passages' and archive_le is null and espace_id = 'espace-a'), 1, '130.6 : une seule ligne active au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes_passages'::regclass), 1, '130.6 : toujours une seule règle');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where archive_le is null), (select reperes_actifs from avant_130), '130.6 : la 130 rejouée ne touche pas aux repères');
end $$;
-- la fonction marche de nouveau sous la voie écran
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$ begin perform pg_temp.egal((public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', (select f3 from essai_130), 'genre', 'pdf_texte'))) ->> 'notes')::int, 1, '130.6 : la fonction marche après le rejeu'); end $$;
reset role;
