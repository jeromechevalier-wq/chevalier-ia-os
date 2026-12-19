-- 127 : les repères de la lecture des factures d'achat (migration 127, PR 12c-1). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés, adresses en exemple.test).
--   127.1  la table : espace_id, sécurité par ligne forcée, UNE seule règle (celle du socle), journal gardé, registre et mode d'emploi, aucun SECURITY DEFINER, droits par rôle ;
--   127.2  la fonction, SOUS robot_lecture (voie robot:lecture) : elle écrit vraiment ; repère identique ignoré ; différent : l'ancien est archivé ; position sans ligne active : tout refusé ;
--   127.3  les contrôles : nature, page, x + largeur et y + hauteur au plus 1, un seul repère ACTIF par ligne et par nature, lien vers une ligne de la même facture ;
--   127.4  l'archivage est la SEULE modification (autre colonne refusée, désarchivage refusé, aucune suppression) ; « remplacer » archive tout ; des lignes remplacées font archiver leurs repères ;
--   127.5  cloisonnement : un autre espace ne voit rien ; porte (assistant, routine), robot_reflets (n8n), robot_lecture (voie écran), robot_courrier, indicateurs : refusés ; le journal ne contient aucun texte ;
--   127.6  le retour arrière (scripts/127-revenir.sql) retire la table sans toucher aux lignes ni aux scans ; la migration se rejoue (table vide), et se rejoue deux fois.
\ir aides.inc

-- ------------------------------------------------------------------ Mise en place : deux factures dans espace-a (A1, A2), une dans espace-b (B1) ; trois lignes lues chacune
create temp table fix_127 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_127 to public;
create or replace function pg_temp.fiche_127(p_espace text, p_cle text) returns void language plpgsql as $$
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
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-127-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":"R127-1","designation":"Ligne 1 (inventée)","quantite":10,"montant_ht":60},{"reference_fournisseur":"R127-2","designation":"Ligne 2 (inventée)","quantite":4,"montant_ht":30},{"reference_fournisseur":"R127-3","designation":"Ligne 3 (inventée)","quantite":1,"montant_ht":10}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_127 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_127('espace-a', 'a1');
select pg_temp.fiche_127('espace-a', 'a2');
select pg_temp.fiche_127('espace-b', 'b1');
select set_config('app.par_ou', '', false);

-- 127.1
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.factures_reperes'::regclass), true, '127.1 : sécurité par ligne forcée');
  perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = 'public.factures_reperes'::regclass and a.attname = 'espace_id'), true, '127.1 : espace_id obligatoire');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes'::regclass), 1, '127.1 : UNE seule règle (celle du socle)');
  perform pg_temp.egal((select p.polname from pg_policy p where p.polrelid = 'public.factures_reperes'::regclass), 'espace_courant', '127.1 : la règle d''espace du socle');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_reperes'::regclass and g.tgname = 'zz_socle_journal'), 1, '127.1 : le journal automatique est gardé');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_reperes'::regclass and g.tgname in ('aa_socle_qui_et_quand', 'az_socle_par_ou', 'ab_socle_id_fige', 'aa_socle_pas_de_suppression', 'factures_reperes_garde')), 5, '127.1 : qui et quand, par où, identifiant figé, pas de suppression, garde d''écriture');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%factures%reperes%' and p.prosecdef), 0, '127.1 : aucune fonction SECURITY DEFINER');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'factures_reperes' and nature = 'source' and archive_le is null), 1, '127.1 : au registre de l''espace');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'factures_reperes'), 1, '127.1 : au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet = 'factures_reperes'),
    (select count(*)::int from pg_attribute a where a.attrelid = 'public.factures_reperes'::regclass and a.attnum > 0 and not a.attisdropped), '127.1 : une ligne du mode d''emploi par colonne');
  -- Les droits, rôle par rôle.
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes', 'DELETE'), false, '127.1 : aucun delete pour la porte');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_reperes', 'DELETE'), false, '127.1 : aucun delete pour robot_lecture');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes', 'UPDATE'), false, '127.1 : pas de update de table entière pour la porte');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_reperes', 'UPDATE'), false, '127.1 : pas de update de table entière pour robot_lecture');
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.factures_reperes', 'archive_le', 'UPDATE'), true, '127.1 : archive_le modifiable par robot_lecture');
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.factures_reperes', 'x', 'UPDATE'), false, '127.1 : x non modifiable');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures_reperes', 'SELECT') and has_table_privilege('robot_lecture', 'public.factures_reperes', 'INSERT'), true, '127.1 : robot_lecture lit et ajoute');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_reperes', 'SELECT') and has_table_privilege('porte', 'public.factures_reperes', 'INSERT'), true, '127.1 : la porte lit et ajoute');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.factures_reperes', 'SELECT') or has_table_privilege('robot_reflets', 'public.factures_reperes', 'INSERT'), false, '127.1 : rien pour robot_reflets (n8n)');
  perform pg_temp.egal(has_table_privilege('indicateurs', 'public.factures_reperes', 'SELECT'), false, '127.1 : rien pour indicateurs');
  perform pg_temp.egal(has_table_privilege('robot_courrier', 'public.factures_reperes', 'SELECT'), false, '127.1 : rien pour robot_courrier');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), true, '127.1 : la porte exécute la fonction');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), true, '127.1 : robot_lecture exécute la fonction');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '127.1 : pas robot_reflets');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE') or has_function_privilege('robot_courrier', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '127.1 : ni indicateurs ni robot_courrier');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '127.1 : la liste fermée est exécutable par ceux qui écrivent (la contrainte l''appelle)');
end $$;

-- 127.2 : SOUS robot_lecture, voie robot:lecture : la fonction écrit vraiment (pas seulement sous la porte)
create temp table essai_127 as select (select fiche from fix_127 where cle = 'a1') as f1, (select fiche from fix_127 where cle = 'a2') as f2, (select fiche from fix_127 where cle = 'b1') as fb;
grant select on essai_127 to public;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_127;
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02),
    jsonb_build_object('nature', 'chantier', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.25, 'largeur', 0.4, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 4, '127.2 : sous robot_lecture, quatre repères rangés');
  perform pg_temp.egal((v_j ->> 'archives')::int, 0, '127.2 : rien archivé');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null), 4, '127.2 : quatre actifs');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id and l.facture_id = r.facture_id and l.scan_id is not distinct from r.scan_id where r.facture_id = v.f1), 4, '127.2 : chaque repère est lié à une ligne de la facture et recopie le scan de la ligne');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v.f1 limit 1), 'robot:lecture', '127.2 : par où = robot:lecture');
  -- identique : rien d'écrit
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '127.2 : un repère identique est ignoré');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1), 4, '127.2 : toujours quatre repères');
  -- différent : l'ancien est archivé, le nouveau actif
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 2, 'x', 0.1, 'y', 0.40, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '127.2 : un repère différent archive l''ancien');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null), 4, '127.2 : toujours quatre actifs');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is not null and archive_par = 'robot:lecture'), 1, '127.2 : l''ancien est archivé (qui et quand)');
  -- la liste vide ne fait rien
  v_j := public.factures_noter_reperes(v.f1, '[]'::jsonb);
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '127.2 : une liste vide ne fait rien');
end $$;
-- Tout l'appel est refusé : une position sans ligne active (le premier repère valide n'est pas gardé), une nature inconnue, un faux format, plus de 5000 repères, une facture inconnue.
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1),
  jsonb_build_object('nature', 'ligne', 'position', 9, 'page', 1, 'x', 0.1, 'y', 0.2, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'inconnue', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', '1', 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '{}'::jsonb)$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), (select jsonb_agg(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)) from generate_series(1, 5001)))$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes(gen_random_uuid(), '[]'::jsonb)$q$, 'facture_introuvable');
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = (select f2 from essai_127)), 0, '127.2 : les appels refusés n''ont rien écrit'); end $$;

-- 127.3 : contrôles directs (sous robot_lecture, voie robot:lecture, par un insert : le déclencheur et les contraintes tiennent aussi sans la fonction)
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.95, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'MESSAGE:factures_reperes_dans_la_page');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.95, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'MESSAGE:factures_reperes_dans_la_page');
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 0, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 1.5, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);
-- un seul actif par ligne et par nature : un second insert direct est refusé par l'index
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, l.scan_id, 'ligne', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_127) and l."position" = 2 and l.archive_le is null$q$, null);
-- une ligne d'une AUTRE facture, un scan qui n'est pas celui de la ligne : refusés
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select (select f2 from essai_127), l.id, l.scan_id, 'chantier', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_127) and l."position" = 3 and l.archive_le is null$q$, 'reperes_ligne_incoherente');
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, (select scan from fix_127 where cle = 'a2'), 'chantier', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_127) and l."position" = 3 and l.archive_le is null$q$, 'reperes_ligne_incoherente');
-- une ligne d'un autre espace : introuvable pour cet espace (clé étrangère avec espace_id)
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur) values (gen_random_uuid(), gen_random_uuid(), null, 'ligne', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);
reset role;

-- 127.4 : l'archivage est la seule modification
set role robot_lecture;
select pg_temp.doit_echouer($q$update public.factures_reperes set x = 0.3 where archive_le is null$q$, null);   -- droit par colonnes
select pg_temp.doit_echouer($q$delete from public.factures_reperes$q$, null);
do $$
declare v_id uuid;
begin
  select id into v_id from public.factures_reperes where nature = 'bl' and archive_le is null;
  update public.factures_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_id;
  perform pg_temp.egal((select archive_le is not null from public.factures_reperes where id = v_id), true, '127.4 : l''archivage est permis');
  begin
    update public.factures_reperes set archive_le = null, archive_par = null where id = v_id;
    raise exception '127.4 : un désarchivage aurait dû être refusé';
  exception when others then
    if sqlerrm like '127.4%' then raise; end if;
  end;
end $$;
-- des lignes remplacées : leurs repères sont archivés au prochain appel, jamais rendus pour une nouvelle ligne
do $$
declare v record; v_j jsonb; v_avant integer;
begin
  select * into v from essai_127;
  perform public.factures_noter_reperes(v.f2, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02),
    jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null), 2, '127.4 : deux repères sur la facture A2');
  -- 12c.19 : les lignes sont remplacées SANS que les repères soient refaits : la lecture ne rend que les repères dont la ligne lue est ACTIVE
  perform public.remplacer_lignes_facture(v.f2, '[{"reference_fournisseur":"R127-1","designation":"Ligne 1 (inventée)","quantite":10,"montant_ht":60},{"reference_fournisseur":"R127-9","designation":"Autre ligne (inventée)","quantite":2,"montant_ht":5}]'::jsonb, 'robot:lecture');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id and l.archive_le is null where r.facture_id = v.f2 and r.archive_le is null), 0, '127.4 : aucun repère actif ne correspond à une ligne active (jamais le cadre d''une ancienne ligne pour une nouvelle)');
  -- l'appel suivant (même vide) archive les repères des anciennes lignes
  v_j := public.factures_noter_reperes(v.f2, '[]'::jsonb);
  perform pg_temp.egal((v_j ->> 'archives')::int, 2, '127.4 : les repères des lignes remplacées sont archivés');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f2 and archive_le is null), 0, '127.4 : plus aucun actif sur A2');
  -- « remplacer » archive tout, et la liste neuve est rangée
  v_j := public.factures_noter_reperes(v.f2, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.1, 'y', 0.33, 'largeur', 0.8, 'hauteur', 0.02)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 1, '127.4 : un repère rangé sur la nouvelle ligne 2');
  select count(*)::int into v_avant from public.factures_reperes where facture_id = v.f1 and archive_le is null;
  v_j := public.factures_noter_reperes(v.f1, '[]'::jsonb, true);
  perform pg_temp.egal((v_j ->> 'archives')::int, v_avant, '127.4 : « remplacer » archive tous les repères actifs de la facture');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and archive_le is null), 0, '127.4 : plus aucun actif sur A1');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1), 5, '127.4 : rien n''est supprimé');
  -- les lignes, les scans et les décisions de A1 ne bougent pas
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v.f1 and archive_le is null), 3, '127.4 : les trois lignes de A1 sont intactes');
end $$;
reset role;

-- 127.5 : cloisonnement
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-b', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes), 0, '127.5 : l''espace B ne voit aucun repère'); end $$;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_127), '[]'::jsonb)$q$, 'facture_introuvable');   -- la facture de A est introuvable pour B
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'facture_introuvable');
do $$ begin perform pg_temp.egal((public.factures_noter_reperes((select fb from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1))) ->> 'notes')::int, 1, '127.5 : B écrit dans son propre espace'); end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
-- robot_lecture, mauvaise voie : refusé
select set_config('app.par_ou', 'ecran', false);
set role robot_lecture;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, l.scan_id, 'chantier', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f2 from essai_127) and l."position" = 1 and l.archive_le is null$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'n8n', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
reset role;
-- porte : la voie écran écrit (le rattrapage) ; toute autre voie est refusée en écriture (assistant, routine, copie, règles, tri automatique)
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v record;
begin
  select * into v from essai_127;
  perform pg_temp.egal((public.factures_noter_reperes(v.f2, jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.50, 'largeur', 0.8, 'hauteur', 0.02))) ->> 'notes')::int, 1, '127.5 : la porte, voie écran, écrit (le rattrapage)');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v.f2 and archive_le is null and nature = 'ligne' and page = 1 and y = 0.5), 'ecran', '127.5 : par où = ecran');
end $$;
select set_config('app.par_ou', 'assistant:claude', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select pg_temp.doit_echouer($q$update public.factures_reperes set archive_le = now(), archive_par = 'x' where archive_le is null$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'assistant:chatgpt', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'robot:copie', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'robot:regles', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
select set_config('app.par_ou', 'robot:courrier', false);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, 'reperes_voie_refusee');
reset role;
-- n8n (robot_reflets), indicateurs, robot_courrier : aucun droit sur la table, aucun droit sur la fonction
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes$q$, null);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, null);
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, nature, page, x, y, largeur, hauteur) values (gen_random_uuid(), gen_random_uuid(), 'ligne', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);
reset role;
set role robot_courrier;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes$q$, null);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, null);
reset role;
set role indicateurs;
select pg_temp.doit_echouer($q$select count(*) from public.factures_reperes$q$, null);
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_127), '[]'::jsonb)$q$, null);
reset role;
select set_config('app.par_ou', '', false);
-- Le journal : seulement des positions et des identifiants (aucun texte, aucun montant, aucune référence).
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures_reperes') > 0, true, '127.5 : le journal automatique a des lignes pour les repères');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures_reperes'
    and exists (select 1 from jsonb_object_keys(j.apres) k where k <> all (array['id', 'espace_id', 'facture_id', 'ligne_id', 'scan_id', 'nature', 'page', 'x', 'y', 'largeur', 'hauteur', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou']))), 0,
    '127.5 : le journal ne contient que des colonnes de positions et d''identifiants');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures_reperes' and j.apres::text ~* '(R127|Ligne [0-9]|Fournisseur)'), 0, '127.5 : le journal ne contient aucun texte de la facture');
end $$;
-- Les comptages des tables existantes : rien n'a changé du côté des lignes, des scans, des décisions
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = (select f1 from essai_127) and archive_le is null), 3, '127.5 : les lignes de A1 sont intactes');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = (select f1 from essai_127)), 2, '127.5 : les scans de A1 sont intacts');
end $$;

-- 127.6 : retour arrière, rejeu
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
create temp table avant_revenir_127 as select (select count(*) from public.lignes_facture_lues) as n_lignes, (select count(*) from public.factures_scans) as n_scans, (select count(*) from public.factures_identite) as n_factures;
\ir ../scripts/127-revenir.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regclass('public.factures_reperes') is null, true, '127.6 : la table est retirée');
  perform pg_temp.egal(to_regprocedure('public.factures_noter_reperes(uuid, jsonb, boolean)') is null, true, '127.6 : la fonction est retirée');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'factures_reperes' and archive_le is null), 0, '127.6 : plus de ligne ACTIVE au registre (archivées, jamais supprimées)');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'factures_reperes'), (select count(*)::int from public.registre_tables where nom_table = 'factures_reperes' and archive_le is not null), '127.6 : les lignes du registre sont gardées');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where objet = 'factures_reperes' and archive_le is null) + (select count(*)::int from public.mode_emploi_champs where objet = 'factures_reperes' and archive_le is null), 0, '127.6 : plus de ligne ACTIVE au mode d''emploi');
  perform pg_temp.egal((select n_lignes || '|' || n_scans || '|' || n_factures from avant_revenir_127), (select (select count(*) from public.lignes_facture_lues) || '|' || (select count(*) from public.factures_scans) || '|' || (select count(*) from public.factures_identite)), '127.6 : aucune autre table n''a changé');
end $$;
\ir ../migrations/127_factures_reperes.sql
\ir ../migrations/127_factures_reperes.sql
select public.preparer_espace('espace-a');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.factures_reperes), 0, '127.6 : rejouée, la table est revenue vide');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'factures_reperes' and archive_le is null), 1, '127.6 : rejouée, de nouveau active au registre');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'factures_reperes' and archive_le is null), 1, '127.6 : rejouée, de nouveau active au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where espace_id = 'espace-a' and objet = 'factures_reperes' and archive_le is null), (select count(*)::int from pg_attribute a where a.attrelid = 'public.factures_reperes'::regclass and a.attnum > 0 and not a.attisdropped), '127.6 : rejouée, les champs sont de nouveau actifs');
end $$;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
begin
  perform pg_temp.egal((public.factures_noter_reperes((select f1 from essai_127), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.30, 'largeur', 0.8, 'hauteur', 0.02))) ->> 'notes')::int, 1, '127.6 : rejouée, la fonction marche sous robot_lecture');
end $$;
reset role;
select set_config('app.par_ou', '', false);
