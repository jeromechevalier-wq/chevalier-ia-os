-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
-- 130 : les passages du rattrapage des repères (migration 130, PR 12d-1). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés, adresses en exemple.test).
--   130.1  la table : espace_id, sécurité par ligne forcée, UNE seule règle, journal gardé, registre et mode d'emploi, listes fermées, aucun SECURITY DEFINER, droits par rôle (robot_lecture et n8n : rien) ;
--   130.2  l'écriture : recensement par la fonction (voie écran seulement), naissance « recensé », une seule ligne non annulée par lot et par facture, identité figée, issue finale figée, tentatives qui ne reculent pas ;
--   130.3  l'annulation EXACTE de l'essai : seuls les repères de reperes_ids sont archivés (jamais un repère posé par la lecture), lot « suite » refusé, appel répété sans effet ;
--   130.4  cloisonnement : un autre espace ne voit rien ; assistant, routine, robot_lecture, robot_reflets (n8n), robot_courrier, indicateurs refusés ; le journal ne contient aucun texte ;
--   130.5  la définition d'une facture rattrapable (la même requête que le serveur) ;
--   130.7  le garde-fou « lignes sans repère » compté en direct, sans les éco-contributions (les mêmes requêtes et le même motif que le serveur) ;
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
insert into rattrapables_130 select count(*)::int from (select f.id, f.date_facture from public.factures f where f.fichier_path is not null and exists (select 1 from public.lignes_facture_detail d where d.facture_id = f.id and not d.ajoutee_a_la_main) and not exists (select 1 from public.factures_reperes r where r.facture_id = f.id and r.archive_le is null and r.nature not in ('facture', 'date', 'total_ht', 'total_tva', 'total_ttc')) and not exists (select 1 from public.factures_reperes_passages p where p.facture_id = f.id and p.issue in ('trouves', 'aucun_cadre', 'ia_sans_cadre', 'sans_pdf', 'illisible', 'image_non_lue', 'abandon'))) x;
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

-- 130.7 : le garde-fou « lignes sans repère » compté EN DIRECT, sans les éco-contributions : les MÊMES requêtes et le MÊME motif que le serveur (SQL.non_retrouves, SQL.non_retrouves_genres, MOTIF_ECO ; un test JS vérifie la copie mot pour mot)
reset role;
create or replace function pg_temp.fiche_gf(p_cle text, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid;
begin
  perform pg_temp.fiche_130('espace-a', p_cle);
  select fiche into v_f from fix_130 where cle = p_cle;
  perform pg_temp.entrer('espace-a', 'robot:lecture');
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'robot:lecture');
  reset role;
  return v_f;
end $$;
create temp table gf (g1 uuid, g2 uuid, g3 uuid, g4 uuid, lot uuid, m text);
grant all on gf to public;
insert into gf (lot) values (gen_random_uuid());
-- G1 : une ligne normale trouvée, une éco-contribution, un article qui porte la mention plus loin ; G2 : seulement des éco ; G3 : deux lignes normales ; G4 : relue après son passage
update gf set g1 = pg_temp.fiche_gf('g1', '[{"reference_fournisseur":"G1","designation":"Tube (inventé)","quantite":1,"montant_ht":10},{"designation":"ÉCO-CONTRIBUTION DEEE","quantite":1,"montant_ht":1},{"reference_fournisseur":"G3","designation":"Sac (inventé) dont éco-contribution 0,10","quantite":1,"montant_ht":10}]'::jsonb);
update gf set g2 = pg_temp.fiche_gf('g2', '[{"designation":"Ecotaxe","quantite":1,"montant_ht":1},{"designation":"  éco participations","quantite":1,"montant_ht":1}]'::jsonb);
update gf set g3 = pg_temp.fiche_gf('g3', '[{"reference_fournisseur":"G5","designation":"Raccord (inventé)","quantite":1,"montant_ht":10},{"reference_fournisseur":"G6","designation":"Éco-mousse (inventée)","quantite":1,"montant_ht":10}]'::jsonb);
update gf set g4 = pg_temp.fiche_gf('g4', '[{"reference_fournisseur":"G7","designation":"Coude (inventé)","quantite":1,"montant_ht":10}]'::jsonb);
-- MOTIF-DEBUT
update gf set m = $motif$^\s*(?:(?:e\u0301?|[éÉ\uFFFD])co(?:\s|-)*(?:contributions?|participations?|taxes?|part\.?)|d(?:eee|3e)|taxe\s+activit(?:e\u0301?|[éÉ\uFFFD])\s+polluante\s+(?:e\u0301?|[éÉ\uFFFD])co)(?![0-9A-Za-zÀ-ÿ])$motif$;
-- MOTIF-FIN
create temp table gf_cas (texte text, eco boolean);
grant all on gf_cas to public;
-- CAS-DEBUT (la même table est jouée en JavaScript par tests/achatsfactures-reperes-lot.test.js)
insert into gf_cas values
  ('Éco-contribution', true),
  ('éco-contribution 0,12', true),
  ('ECO-CONTRIBUTION', true),
  ('eco contribution', true),
  ('ECOCONTRIBUTION DEEE', true),
  ('  Éco-participation mobilier', true),
  ('éco - participation', true),
  ('Ecotaxe', true),
  ('ÉCOTAXE', true),
  ('éco-taxes', true),
  ('Éco-participation', true),
  ('écotaxe', true),
  ('�co-contribution', true),
  ('ECO-PART', true),
  ('ECO PART', true),
  ('ECOPART.', true),
  ('Eco-part. 0,10', true),
  ('DEEE', true),
  ('D3E', true),
  ('d3e 0,50', true),
  ('Sac dont éco-contribution 0,10', false),
  ('ECOZUK dalle', false),
  ('ECO PARTITION', false),
  ('DEEERE', false),
  ('D3EX', false),
  ('Éco-mousse', false),
  ('Ecotaxerie', false),
  ('éco-contributionnel', false),
  ('éco-participation2', false),
  ('', false);
-- CAS-FIN
do $$
declare v record;
begin
  for v in select * from gf_cas loop
    perform pg_temp.egal(v.texte ~* (select m from gf), v.eco, '130.7 G4 : le motif sur « ' || v.texte || ' »');
  end loop;
  -- la colonne designation refuse le nul et le vide : la branche « nulle = ligne attendue » des requêtes se prouve sur l'expression seule
  perform pg_temp.egal((select (x.d is null or x.d !~* (select m from gf)) from (select null::text as d) x), true, '130.7 : une désignation nulle reste une ligne attendue');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record;
begin
  select * into v from gf;
  perform public.factures_passages_noter(v.lot, 'essai', jsonb_build_array(jsonb_build_object('facture_id', v.g1, 'genre', 'pdf_texte'), jsonb_build_object('facture_id', v.g2, 'genre', 'pdf_scanne'),
    jsonb_build_object('facture_id', v.g3, 'genre', 'facturx'), jsonb_build_object('facture_id', v.g4, 'genre', 'facturx')));
  update public.factures_reperes_passages set issue = 'prevu' where lot = v.lot;
  -- G1 : la ligne 1 porte un cadre de ligne ET un cadre de bon (une seule fois) ; la ligne 3 ne porte qu'un cadre de bon et un de chantier (ne compense rien)
  perform public.factures_noter_reperes(v.g1, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.20, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 3, 'page', 1, 'x', 0.1, 'y', 0.40, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'chantier', 'position', 3, 'page', 1, 'x', 0.1, 'y', 0.43, 'largeur', 0.8, 'hauteur', 0.02)));
  -- G3 : deux cadres de ligne, puis un remplacement : la ligne 1 garde un cadre actif (et un archivé), la ligne 2 n'a plus qu'un cadre ARCHIVÉ
  perform public.factures_noter_reperes(v.g3, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02)));
  perform public.factures_noter_reperes(v.g3, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.2, 'y', 0.30, 'largeur', 0.7, 'hauteur', 0.02)), true);
  perform pg_temp.egal((select count(*)::int || '|' || (count(*) filter (where archive_le is null))::int from public.factures_reperes where facture_id = v.g3), '3|1', '130.7 : G3 a trois repères dont un seul actif');
  perform public.factures_noter_reperes(v.g4, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02)));
  update public.factures_reperes_passages set issue = 'trouves', nb_lignes = 3, nb_reperes = 4, traite_le = now() where lot = v.lot and facture_id = v.g1;
  update public.factures_reperes_passages set issue = 'aucun_cadre', nb_lignes = 2, nb_reperes = 0, traite_le = now() where lot = v.lot and facture_id = v.g2;
  update public.factures_reperes_passages set issue = 'trouves', nb_lignes = 2, nb_reperes = 2, traite_le = now() where lot = v.lot and facture_id = v.g3;
  update public.factures_reperes_passages set issue = 'trouves', nb_lignes = 1, nb_reperes = 1, traite_le = now() where lot = v.lot and facture_id = v.g4;
end $$;
select lot as gf_lot, m as gf_motif from gf \gset
-- GARDE-FOU-DEBUT
prepare gf_nr (uuid, text) as select count(distinct p.facture_id)::int as n, count(*)::int as lignes, (count(*) filter (where exists (select 1 from public.factures_reperes r where r.ligne_id = d.id and r.nature = 'ligne' and r.archive_le is null)))::int as reperes from public.factures_reperes_passages p join public.lignes_facture_detail d on d.facture_id = p.facture_id and not d.ajoutee_a_la_main and (d.valeur_lue_designation is null or d.valeur_lue_designation !~* $2::text) where p.lot = $1::uuid and p.nb_lignes > 0 and ((p.issue = 'trouves' and p.nb_reperes > 0) or p.issue in ('aucun_cadre', 'ia_sans_cadre')) and not exists (select 1 from public.lignes_facture_detail n where n.facture_id = p.facture_id and not n.ajoutee_a_la_main and n.created_at > p.traite_le);
prepare gf_genres (uuid, text) as select p.genre, (count(*) filter (where not exists (select 1 from public.factures_reperes r where r.ligne_id = d.id and r.nature = 'ligne' and r.archive_le is null)))::int as manquantes from public.factures_reperes_passages p join public.lignes_facture_detail d on d.facture_id = p.facture_id and not d.ajoutee_a_la_main and (d.valeur_lue_designation is null or d.valeur_lue_designation !~* $2::text) where p.lot = $1::uuid and p.nb_lignes > 0 and ((p.issue = 'trouves' and p.nb_reperes > 0) or p.issue in ('aucun_cadre', 'ia_sans_cadre')) and not exists (select 1 from public.lignes_facture_detail n where n.facture_id = p.facture_id and not n.ajoutee_a_la_main and n.created_at > p.traite_le) group by p.genre order by 2 desc;
prepare gf_eco (uuid, text) as select d."position"::int as "position" from public.lignes_facture_detail d where d.facture_id = $1::uuid and not d.ajoutee_a_la_main and d.valeur_lue_designation ~* $2::text;
-- GARDE-FOU-FIN
create temp table gf_r1 as execute gf_nr(:'gf_lot', :'gf_motif');
-- la pose : les positions des éco-contributions d'une facture (G1 : la ligne 2 ; G2 : les deux ; G3 : aucune, « Éco-mousse » est un article), lues aussi par le rôle de la lecture
select g1 as gf_g1, g2 as gf_g2, g3 as gf_g3 from gf \gset
create temp table gf_e1 as execute gf_eco(:'gf_g1', :'gf_motif');
create temp table gf_e2 as execute gf_eco(:'gf_g2', :'gf_motif');
create temp table gf_e3 as execute gf_eco(:'gf_g3', :'gf_motif');
grant all on gf_e1, gf_e2, gf_e3 to public;
do $$
begin
  perform pg_temp.egal((select string_agg("position"::text, ',' order by "position") from gf_e1), '2', '130.7 : la pose écarte la ligne 2 de G1');
  perform pg_temp.egal((select count(*)::int from gf_e2) || '|' || (select count(*)::int from gf_e3), '2|0', '130.7 : G2 n''a que des éco-contributions, G3 aucune');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
create temp table gf_e4 as execute gf_eco(:'gf_g1', :'gf_motif');
grant all on gf_e4 to public;
do $$ begin perform pg_temp.egal((select string_agg("position"::text, ',') from gf_e4), '2', '130.7 : le rôle de la lecture lit la même réponse'); end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table gf_g1 as execute gf_genres(:'gf_lot', :'gf_motif');
grant all on gf_r1, gf_g1 to public;
do $$
begin
  -- G1 : 2 lignes attendues (l'éco est hors compte), 1 trouvée ; G2 : hors compte ; G3 : 2 attendues, 1 trouvée ; G4 : 1 attendue, 1 trouvée
  perform pg_temp.egal((select n || '|' || lignes || '|' || reperes from gf_r1), '3|5|3', '130.7 : trois factures mesurées, cinq lignes attendues, trois trouvées (éco hors compte, bon et chantier sans effet, cadre archivé sans effet)');
  perform pg_temp.egal((select string_agg(genre || '=' || manquantes, ',' order by genre) from gf_g1), 'facturx=1,pdf_texte=1', '130.7 : les genres suivent le même compte');
end $$;
-- G8 : G4 est relue APRÈS son passage : hors mesure (ni dans n, ni dans les lignes) ; un lot sans aucune ligne attendue rend des zéros (pas de division par zéro côté serveur)
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select public.remplacer_lignes_facture((select g4 from gf), '[{"reference_fournisseur":"G7","designation":"Coude (inventé)","quantite":1,"montant_ht":10}]'::jsonb, 'robot:lecture');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table gf_r2 as execute gf_nr(:'gf_lot', :'gf_motif');
create temp table gf_g2 as execute gf_genres(:'gf_lot', :'gf_motif');
create temp table gf_r3 as execute gf_nr(gen_random_uuid(), :'gf_motif');
grant all on gf_r2, gf_g2, gf_r3 to public;
do $$
begin
  perform pg_temp.egal((select n || '|' || lignes || '|' || reperes from gf_r2), '2|4|2', '130.7 G8 : la facture relue après son passage sort de la mesure');
  perform pg_temp.egal((select string_agg(genre || '=' || manquantes, ',' order by genre) from gf_g2), 'facturx=1,pdf_texte=1', '130.7 G8 : les genres aussi');
  perform pg_temp.egal((select n || '|' || lignes || '|' || reperes from gf_r3), '0|0|0', '130.7 : un lot sans ligne attendue rend des zéros');
end $$;
deallocate gf_nr; deallocate gf_genres; deallocate gf_eco;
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
