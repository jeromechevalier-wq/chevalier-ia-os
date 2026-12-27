-- 59 : le PONT du module Courrier vers Achats (migration 057, module Courrier V1, PR 4). Données INVENTÉES (espaces espace-a et espace-b, adresses en exemple.test).
-- Chaque message d'erreur commence par le numéro du critère de la PR 4 qu'il prouve. Ce fichier prouve ce que la BASE garantit seule ; le service (porte d'Achats, copie du fichier,
-- verrous, liste des appels) est prouvé en JavaScript (tests/courrier-pont-achats.test.js) ET contre un vrai PostgreSQL par outils/base/tester-porte.mjs (section C4).
--   4.1  un scan « courriel:courrier » inséré par la porte, la fiche créée par le déclencheur, aucune mise à jour ;   4.2  la table des BL (source, RLS, ajout seul, isolement) ;
--   4.3  même bordereau = refusé par l'unicité, AUCUNE fiche de plus ;   4.4  pas de retour en arrière (D33) ;   4.9  rangement en échec, « Réessayer » = une ligne de plus, la pièce reste à valider ;
--   4.14 lien interne seulement ;   4.16 voie d'insertion du scan (cadenas propre, de bout en bout sous le rôle porte ; après un rejeu complet : test 56) ;
--   4.18 aucun expéditeur côté Achats ;   droits : robot_courrier, robot_reflets, indicateurs n'ont rien sur les rangements ni sur les BL ;   isolement entre espaces.
\ir aides.inc
create or replace function pg_temp.boite(p_espace text, p_code text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_boites (code, adresse, nom_secret)
  values (p_code, 'assistant-' || p_code || '@exemple.test', upper(replace(p_espace, '-', '')) || '_COURRIER_IMAP_' || upper(p_code)) returning id into v;
  return v;
end $$;
create or replace function pg_temp.courriel(p_espace text, p_boite uuid, p_cle text, p_objet text default 'Objet (inventé)') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, corps_texte)
  values (p_boite, md5(p_cle) || md5(p_cle || '-bis'), 'message_id', now(), p_objet, 'Fournisseur Exemple <compta@exemple.test>', 'Fournisseur Exemple', 'Bonjour (inventé)') returning id into v;
  return v;
end $$;
create or replace function pg_temp.piece(p_espace text, p_courriel uuid, p_rang int) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path)
  values (p_courriel, p_rang, 'facture-' || p_rang || '.pdf', 'application/pdf', 1234, 'courrier/1/' || md5(p_courriel::text) || '/' || p_rang) returning id into v;
  return v;
end $$;
-- Un tri, comme la porte l'écrit (sans proposition : justesse vide).
create or replace function pg_temp.trier(p_espace text, p_personne text, p_piece uuid, p_etiquette text) returns uuid language plpgsql as $$
declare v uuid; c uuid;
begin
  perform pg_temp.entrer(p_espace, p_personne);
  select pi.courriel_id into c from public.courrier_pieces pi where pi.id = p_piece;
  insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (c, p_piece, p_etiquette) returning id into v;
  return v;
end $$;
-- Un rangement réussi (comme la porte d'Achats le rend) et un rangement en échec.
create or replace function pg_temp.ranger(p_espace text, p_tri uuid, p_cible text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court, lien_libelle, lien_cible)
  values (p_tri, 'range', 'achats', p_cible, 'Rangé dans Factures › À valider', 'Rangé dans Factures', 'Voir la facture →', 'achatsfactures/examiner/' || p_cible) returning id into v;
  return v;
end $$;
create or replace function pg_temp.rater(p_espace text, p_tri uuid, p_erreur text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (p_tri, 'range', 'achats', p_erreur) returning id into v;
  return v;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.entrer('espace-a', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-a');
select pg_temp.entrer('espace-b', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-b');
select pg_temp.boite('espace-a', '1') as boite_a \gset
select pg_temp.boite('espace-b', '1') as boite_b \gset
-- Trois pièces dans A (P1 : Facture réussie ; P2 : Facture en échec puis réessayée ; P3 : Sans suite puis Facture) et une dans B.
select pg_temp.courriel('espace-a', :'boite_a', 'pont-1') as c1 \gset
select pg_temp.piece('espace-a', :'c1', 1) as p1 \gset
select pg_temp.piece('espace-a', :'c1', 2) as p2 \gset
select pg_temp.piece('espace-a', :'c1', 3) as p3 \gset
select pg_temp.courriel('espace-b', :'boite_b', 'pont-b') as cb \gset
select pg_temp.piece('espace-b', :'cb', 1) as pb \gset
select set_config('t.c1', :'c1', false), set_config('t.p1', :'p1', false), set_config('t.p2', :'p2', false), set_config('t.p3', :'p3', false), set_config('t.cb', :'cb', false), set_config('t.pb', :'pb', false);

-- ------------------------------------------------------------------ 4.16 (a) et 4.1 : le scan « courriel:courrier » inséré PAR LA PORTE, la fiche créée par le déclencheur, le journal
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_c text := current_setting('t.c1'); v_p text := current_setting('t.p1'); v_scan uuid; v_fiche uuid; v_n_avant int; v_n int; v_j int;
begin
  select count(*)::int into v_n_avant from public.factures_identite;
  -- 4.16 (c) de bout en bout sous le rôle porte : le scan est inséré (facture_id vide), le déclencheur crée la fiche, le journal reçoit ses lignes.
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  values ('courriel:courrier', v_c || '/' || v_p, 'courrier/' || v_c || '/' || v_p, v_c || '/' || v_p, 'lecture non branchée') returning id, facture_id into v_scan, v_fiche;
  perform pg_temp.egal(v_fiche is not null, true, '4.1 : le déclencheur factures_scans_avant rattache le scan à une fiche (facture_id était vide)');
  select count(*)::int into v_n from public.factures_identite;
  perform pg_temp.egal(v_n, v_n_avant + 1, '4.1 : UNE nouvelle fiche dans factures_identite (« À valider », sans SIREN ni numéro)');
  perform pg_temp.egal((select statut from public.factures where id = v_fiche), 'a_valider'::public.statut_facture, '4.1 : la fiche créée au tri est « À valider »');
  perform pg_temp.egal((select source_nom from public.factures_scans where id = v_scan), 'courriel:courrier', '4.1 : source_nom = courriel:courrier');
  perform pg_temp.egal((select source_ref from public.factures_scans where id = v_scan), v_c || '/' || v_p, '4.1 : source_ref = <e-mail>/<pièce> (identifiants seulement)');
  perform pg_temp.egal((select extraction_erreur from public.factures_scans where id = v_scan), 'lecture non branchée', '4.11 : le scan est INSÉRÉ avec extraction_erreur = lecture non branchée');
  perform pg_temp.egal((select cree_par from public.factures_scans where id = v_scan), 'alice@exemple.test', '4.16 (c) : cree_par = la personne qui trie');
  perform pg_temp.egal((select par_ou from public.factures_scans where id = v_scan), 'ecran', '4.16 (c) : par_ou = la voie de l''écran');
  select count(*)::int into v_j from public.journal_modifications where table_nom = 'factures_scans' and enregistrement_id = v_scan and action = 'insert' and qui = 'alice@exemple.test';
  perform pg_temp.egal(v_j, 1, '4.16 (c) : le journal automatique reçoit la ligne du scan (droits de l''appelant)');
  select count(*)::int into v_j from public.journal_modifications where table_nom = 'factures_identite' and enregistrement_id = v_fiche and action = 'insert';
  perform pg_temp.egal(v_j, 1, '4.16 (c) : le journal automatique reçoit la ligne de la fiche créée par le déclencheur');
  -- 4.18 : aucune adresse d'expéditeur côté Achats.
  perform pg_temp.egal((select email_expediteur from public.factures_scans where id = v_scan), null::text, '4.18 : le scan venu de Courrier a email_expediteur vide');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where id = v_scan and source_ref ~ '@'), 0, '4.18 : source_ref ne contient aucune adresse');
  create temp table scan_p1 as select v_scan as scan, v_fiche as fiche;
  grant select on scan_p1 to public;
end $$;
-- 4.16 (a) : un ajout sans source_nom, ou avec une autre source, est refusé ; toute mise à jour et toute suppression sont refusées.
do $$
declare v_col text; v_c text := current_setting('t.c1'); v_p2 text := current_setting('t.p2'); v_n_avant int; v_scan uuid := (select scan from scan_p1);
begin
  select count(*)::int into v_n_avant from public.factures_identite;
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_ref, fichier_path) values (%L, %L)', v_c || '/' || v_p2, 'courrier/x/y'), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (%L, %L)', 'depot', v_c || '/' || v_p2), 'reflet_robot_seulement');
  -- 128 : (facture_id n'est plus dans cette liste : la porte l'écrit depuis la 128, le cadenas refuse toute forme autre que celle du « Oui » : 56 et 128_meme_facture_oui.sql.)
  -- 057 (relecture) : seules cinq colonnes sont ouvertes à la porte ; une fiche existante, une extraction, un SIREN, un numéro ou un montant ne s'écrivent pas par ce chemin.
  for v_col in select unnest(array['extraction', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'fournisseur_siren', 'email_expediteur', 'courriel_id']) loop
    perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, fichier_path, %I) select %L, %L, %L, null', v_col, 'courriel:courrier', v_c || '/' || v_p2, 'courrier/' || v_c || '/' || v_p2), 'MESSAGE:permission denied');
  end loop;
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (%L, %L)', 'courriel', v_c || '/' || v_p2), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (%L, %L)', 'lecture:courrier', v_c || '/' || v_p2), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (%L, %L)', 'courriel:courrier', 'pas-un-identifiant'), 'reflet_robot_seulement');
  -- 4.18 : le cadenas refuse un scan « courriel:courrier » qui porte une adresse d'expéditeur, un identifiant de message ou un lien vers l'ancienne table.
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, email_expediteur) values (%L, %L, %L)', 'courriel:courrier', v_c || '/' || v_p2, 'compta@exemple.test'), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, email_message_id) values (%L, %L, %L)', 'courriel:courrier', v_c || '/' || v_p2, '<x@exemple.test>'), 'MESSAGE:permission denied');
  -- Le chemin du fichier doit être celui de la pièce (cadenas) : un autre chemin est refusé.
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, fichier_path) values (%L, %L, %L)', 'courriel:courrier', v_c || '/' || v_p2, 'courrier/x/y'), 'reflet_robot_seulement');
  perform pg_temp.egal((select count(*)::int from public.factures_identite), v_n_avant, '4.16 (a) : un ajout refusé ne laisse aucune fiche vide');
  perform pg_temp.doit_echouer(format('update public.factures_scans set fournisseur = %L where id = %L', 'X', v_scan), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('delete from public.factures_scans where id = %L', v_scan), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('update public.factures_scans set extraction_erreur = null where id = %L', v_scan), 'MESSAGE:permission denied');
  -- 4.16 : les lignes lues et couts_ia (aussi des reflets) restent refusées à la porte.
  perform pg_temp.doit_echouer('insert into public.couts_ia (workflow, etape, execution_id, declencheur, modele, cout_eur, taux_usd_eur, date_taux) values (''lecture'', ''x'', ''e'', ''courriel'', ''m'', 0.01, 0.9, date ''2026-11-01'')', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.lignes_facture_lues (facture_id, position, designation) values (%L, 1, %L)', (select fiche from scan_p1), 'x'), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('insert into public.courriels_recus (client, boite, workflow, email_message_id, resultat) values (''c'', ''b'', ''w'', ''<z@exemple.test>'', ''accepte'')', 'MESSAGE:permission denied');
end $$;
-- 4.3 : le MÊME bordereau rejoué est refusé par l'unicité et ne laisse AUCUNE fiche de plus (la ligne de fiche créée par le déclencheur est annulée avec l'insertion refusée).
do $$
declare v_c text := current_setting('t.c1'); v_p text := current_setting('t.p1'); v_n_avant int; v_n_scans int;
begin
  select count(*)::int into v_n_avant from public.factures_identite;
  select count(*)::int into v_n_scans from public.factures_scans;
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, fichier_path) values (%L, %L, %L)', 'courriel:courrier', v_c || '/' || v_p, 'courrier/' || v_c || '/' || v_p),
    'MESSAGE:factures_scans_source_unique');
  perform pg_temp.egal((select count(*)::int from public.factures_identite), v_n_avant, '4.3 : le même bordereau rejoué ne crée AUCUNE ligne de plus dans factures_identite');
  perform pg_temp.egal((select count(*)::int from public.factures_scans), v_n_scans, '4.3 : le même bordereau rejoué ne crée aucun scan de plus');
  -- La recherche d'abord (ce que fait la porte) rend le même scan et la même fiche.
  perform pg_temp.egal((select s.facture_id from public.factures_scans s where s.source_nom = 'courriel:courrier' and s.source_ref = v_c || '/' || v_p), (select fiche from scan_p1), '4.3 : la recherche par (source_nom, source_ref) rend la même fiche');
end $$;
reset role;

-- ------------------------------------------------------------------ 4.16 : robot_reflets garde ses droits (l'insertion d'un scan d'une autre source passe toujours par lui)
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$
declare v_n int;
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path) values ('depot', 'essai-robot-' || gen_random_uuid()::text, 'factures/essai.pdf');
  select count(*)::int into v_n from public.factures_scans where source_nom = 'depot';
  perform pg_temp.egal(v_n, 1, '4.16 (d) : robot_reflets insère toujours ses scans (autre source)');
  -- Il peut aussi, comme avant, écrire les autres reflets.
  insert into public.n8n_executions (workflow_id, workflow_nom, resultat) values ('wf', 'Lecture', 'ok');
end $$;
reset role;

-- ------------------------------------------------------------------ 4.2 : la table des BL (source, ajout seul, sans expéditeur, source unique, RLS)
do $$
declare v_n int;
begin
  perform pg_temp.egal((select nature from public.registre_modele_tables() where nom_table = 'achats_bl_recus'), 'source', '4.2 : achats_bl_recus est inscrite au registre comme SOURCE (la porte l''écrit)');
  perform pg_temp.egal((select count(*)::int from public.registre_modele_tables() where nom_table = 'courrier_rangements'), 1, '4.1 : courrier_rangements est inscrite au registre');
  select count(*)::int into v_n from information_schema.columns where table_schema = 'public' and table_name = 'achats_bl_recus' and column_name ~ '(exped|from|email|adresse|mail)';
  perform pg_temp.egal(v_n, 0, '4.18 : la table des BL n''a AUCUNE colonne d''expéditeur ni d''adresse (D37)');
  perform pg_temp.egal((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.achats_bl_recus'::regclass), true, '4.2 : sécurité par ligne forcée sur achats_bl_recus');
  perform pg_temp.egal((select count(*)::int from pg_class where relname = 'achats_bl_recus_journal'), 0, '4.2 : pas de journal des BL en V1 (D33)');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_c text := current_setting('t.c1'); v_p text := current_setting('t.p2'); v_bl uuid;
begin
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le)
  values ('courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p, 'bl-1.pdf', 'application/pdf', now()) returning id into v_bl;
  perform pg_temp.egal((select cree_par from public.achats_bl_recus where id = v_bl), 'alice@exemple.test', '4.2 : cree_par = la personne qui trie');
  perform pg_temp.egal((select par_ou from public.achats_bl_recus where id = v_bl), 'ecran', '4.2 : par_ou = la voie de l''écran');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'achats_bl_recus' and enregistrement_id = v_bl), 1, '4.2 : le journal automatique reçoit la ligne du BL');
  -- Aucune mise à jour, aucune suppression ; la même origine deux fois est refusée ; une autre source, un chemin hors de courrier/, un faux identifiant aussi.
  perform pg_temp.doit_echouer(format('update public.achats_bl_recus set nom_fichier = %L where id = %L', 'x.pdf', v_bl), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('delete from public.achats_bl_recus where id = %L', v_bl), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le) values (%L, %L, %L, %L, %L, %L, now())',
    'courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p), 'MESSAGE:achats_bl_recus_source_un');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le) values (%L, %L, %L, %L, %L, %L, now())',
    'depot', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/x'), 'MESSAGE:achats_bl_recus_origine_forme');   -- 233 : le contrôle de table dit les deux formes permises
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le) values (%L, %L, %L, %L, %L, %L, now())',
    'courriel:courrier', v_c || '/' || current_setting('t.p3'), 'courrier', v_c, current_setting('t.p3'), 'ailleurs/x'), 'MESSAGE:achats_bl_recus_fichier_path_check');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le) values (%L, %L, %L, %L, %L, %L, now())',
    'courriel:courrier', v_c || '/' || current_setting('t.p3'), 'courrier', v_c, current_setting('t.p1'), 'courrier/x'), 'MESSAGE:achats_bl_recus_source_coherente');
  create temp table bl_p2 as select v_bl as bl;
  grant select on bl_p2 to public;
end $$;
reset role;

-- ------------------------------------------------------------------ 4.4 et 4.9 : les rangements, « Réessayer » = une ligne de plus, pas de retour en arrière (D33)
select pg_temp.trier('espace-a', 'alice@exemple.test', :'p1', 'facture') as t1 \gset
select pg_temp.trier('espace-a', 'alice@exemple.test', :'p2', 'facture') as t2 \gset
select pg_temp.trier('espace-a', 'alice@exemple.test', :'p3', 'sans_suite') as t3 \gset
select set_config('t.t1', :'t1', false), set_config('t.t2', :'t2', false), set_config('t.t3', :'t3', false);
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare t1 uuid := current_setting('t.t1')::uuid; t2 uuid := current_setting('t.t2')::uuid; t3 uuid := current_setting('t.t3')::uuid; p1 text := current_setting('t.p1'); p2 text := current_setting('t.p2');
  p3 text := current_setting('t.p3'); v_r uuid; v_n int;
begin
  -- 4.9 : avant tout rangement, une pièce triée Facture compte « à valider » ? Non : le rangement est écrit dans la MÊME transaction que le tri. Ici le tri est seul : « à valider » = faux.
  -- (Le cas « tri sans rangement » n'existe pas côté service ; la vue le traite comme rangé.) On prouve les trois états réels :
  -- P2 : un rangement EN ÉCHEC → la pièce compte « à valider », l'erreur est dite.
  v_r := pg_temp.rater('espace-a', t2, 'Achats ne lit pour l''instant que les PDF : choisis une autre étiquette.');
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = p2::uuid), true, '4.9 : un rangement en échec laisse la pièce « à valider » (Réessayer)');
  perform pg_temp.egal((select rangement_erreur from public.v_courrier where piece_id = p2::uuid), 'Achats ne lit pour l''instant que les PDF : choisis une autre étiquette.', '4.9 : l''erreur est rendue par la vue');
  perform pg_temp.egal((select rangement_cible_id from public.v_courrier where piece_id = p2::uuid), null::text, '4.9 : pas de cible en cas d''échec');
  -- 4.9 : « Réessayer » = UNE LIGNE DE PLUS, jamais une mise à jour.
  perform pg_temp.doit_echouer(format('update public.courrier_rangements set erreur = null where id = %L', v_r), 'MESSAGE:permission denied');
  v_r := pg_temp.rater('espace-a', t2, 'Deuxième échec (inventé)');
  select count(*)::int into v_n from public.courrier_rangements where tri_id = t2;
  perform pg_temp.egal(v_n, 2, '4.9 : « Réessayer » ajoute une ligne (deux lignes pour le tri)');
  perform pg_temp.egal((select rangement_erreur from public.v_courrier where piece_id = p2::uuid), 'Deuxième échec (inventé)', '4.9 : la dernière ligne fait foi');
  -- Un échec puis un nouveau tri (Sans suite → Facture, ou Facture → BL après un refus) est PERMIS tant qu'aucun rangement n'a réussi (4.4).
  perform pg_temp.trier('espace-a', 'alice@exemple.test', p2::uuid, 'bl');
  perform pg_temp.egal((select tri_etiquette from public.v_courrier where piece_id = p2::uuid), 'bl', '4.4 : une pièce dont le rangement a échoué peut être triée de nouveau');
  perform pg_temp.egal((select rangement_erreur from public.v_courrier where piece_id = p2::uuid), null::text, '4.9 : le nouveau tri n''a pas encore de rangement (aucune erreur d''avant ne le suit)');
  -- 4.4 : une pièce triée « Sans suite » (rangée dans Courrier, sans ligne de rangement) peut être triée de nouveau.
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = p3::uuid), false, '4.4 : Sans suite = rangée dans Courrier (pas « à valider »)');
  perform pg_temp.trier('espace-a', 'alice@exemple.test', p3::uuid, 'facture');
  perform pg_temp.egal((select tri_etiquette from public.v_courrier where piece_id = p3::uuid), 'facture', '4.4 : Sans suite → Facture est permis');
  -- Le rangement réussi de P1 : tout est rempli, le lien est une route interne.
  v_r := pg_temp.ranger('espace-a', t1, (select fiche::text from scan_p1));
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = p1::uuid), false, '4.9 : un rangement réussi sort la pièce de « à valider »');
  perform pg_temp.egal((select rangement_texte_court from public.v_courrier where piece_id = p1::uuid), 'Rangé dans Factures', '4.14 : le texte court est rendu tel quel (figé)');
  perform pg_temp.egal((select rangement_lien_cible from public.v_courrier where piece_id = p1::uuid), 'achatsfactures/examiner/' || (select fiche::text from scan_p1), '4.14 : le lien mène à la fiche (route interne)');
  perform pg_temp.egal((select a_valider from public.v_courrier_compteurs), 0::bigint, '4.9 : plus aucune pièce « à valider » (les rangements sont écrits avec leur tri par le service)');
  perform pg_temp.egal((select ranges from public.v_courrier_compteurs), 3::bigint, '4.9 : le compteur « Rangés » compte les trois pièces de A (rien de B)');
end $$;
reset role;

-- 4.9 (compteurs) : le compteur « À valider » compte une pièce dont le rangement a échoué (photo juste après un échec, sur une pièce neuve).
select pg_temp.piece('espace-a', :'c1', 4) as p4 \gset
select pg_temp.trier('espace-a', 'alice@exemple.test', :'p4', 'facture') as t4 \gset
select pg_temp.rater('espace-a', :'t4', 'Échec (inventé)') as r4 \gset
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select a_valider from public.v_courrier_compteurs), 1::bigint, '4.9 : le compteur « À valider » compte la pièce triée dont le rangement a échoué');
  perform pg_temp.egal((select count(*)::int from public.v_courrier where a_valider), 1, '4.9 : v_courrier.a_valider est vrai pour cette seule pièce');
end $$;
reset role;

-- ------------------------------------------------------------------ 4.4 : les gardes de la base (pas de retour en arrière, D33 ; un seul rangement réussi, pour le dernier tri)
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare t1 uuid := current_setting('t.t1')::uuid; p1 uuid := current_setting('t.p1')::uuid; p2 uuid := current_setting('t.p2')::uuid; c1 uuid := current_setting('t.c1')::uuid;
  t2 uuid := current_setting('t.t2')::uuid;
begin
  -- P1 est rangée (rangement réussi) : un nouveau tri est REFUSÉ par la base (même si le service l'avait laissé passer), quelle que soit l'étiquette.
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, %L, %L)', c1, p1, 'sans_suite'), 'piece_rangee');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, %L, %L)', c1, p1, 'facture'), 'piece_rangee');
  -- Un second rangement réussi pour le même tri : refusé ; un rangement pour un tri qui n'est plus le dernier : refusé.
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court) values (%L, %L, %L, %L, %L, %L)', t1, 'range', 'achats', 'x1', 'Rangé', 'Rangé'), 'deja_range');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (%L, %L, %L, %L)', t2, 'range', 'achats', 'Trop tard (inventé)'), 'tri_perime');
  -- Même un échec n'est pas écrit pour un tri qui n'est plus le dernier ; un échec de plus pour le dernier tri d'une pièce non rangée est permis (« Réessayer »).
  -- (Le dernier tri de P2 est le tri BL fait plus haut : son rangement échoue, puis réussit.)
  perform pg_temp.egal((select count(*)::int from public.courrier_rangements r join public.courrier_tris t on t.id = r.tri_id where t.piece_id = p1 and r.erreur is null), 1, '4.4 : un seul rangement réussi pour P1');
end $$;
-- Les rangements de P2 (dernier tri = BL) : échec, puis réussite ; ensuite la base refuse tout nouveau tri de P2.
do $$
declare p2 uuid := current_setting('t.p2')::uuid; c1 uuid := current_setting('t.c1')::uuid; v_dernier uuid; v_bl uuid := (select bl from bl_p2); v_r uuid;
begin
  select y.id into v_dernier from public.courrier_tris y where y.piece_id = p2 order by y.ordre desc limit 1;
  v_r := pg_temp.rater('espace-a', v_dernier, 'Échec de l''écriture du BL (inventé)');
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = p2), true, '4.9 bis : le dernier rangement du BL a échoué : la pièce est « à valider »');
  -- Un BL : texte et texte court, SANS lien (décision de Jérôme : « Rangé comme BL »).
  insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court) values (v_dernier, 'range', 'achats', v_bl::text, 'Rangé comme BL', 'Rangé comme BL');
  perform pg_temp.egal((select rangement_texte_court from public.v_courrier where piece_id = p2), 'Rangé comme BL', '4.2 : un BL rangé : texte court « Rangé comme BL »');
  perform pg_temp.egal((select rangement_lien_cible from public.v_courrier where piece_id = p2), null::text, '4.2 : un BL n''a ni lien ni libellé de lien');
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = p2), false, '4.4 : le rangement du BL a réussi : la pièce est rangée');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, %L, %L)', c1, p2, 'facture'), 'piece_rangee');
end $$;

-- ------------------------------------------------------------------ 4.14 : un lien est une route interne seulement ; 4.9 : un rangement est cohérent
reset role;
select pg_temp.piece('espace-a', :'c1', 5) as p5 \gset
select pg_temp.trier('espace-a', 'alice@exemple.test', :'p5', 'facture') as t5 \gset
select set_config('t.t5', :'t5', false);
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare t5 uuid := current_setting('t.t5')::uuid;
  v_base text := 'insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court, lien_libelle, lien_cible) values (%L, ''range'', ''achats'', ''f1'', ''Rangé'', ''Rangé'', ''Voir'', %L)';
begin
  perform pg_temp.doit_echouer(format(v_base, t5, 'https://exemple.test/facture/1'), 'MESSAGE:courrier_rangements_lien_cible_check');
  perform pg_temp.doit_echouer(format(v_base, t5, '//exemple.test/x'), 'MESSAGE:courrier_rangements_lien_cible_check');
  perform pg_temp.doit_echouer(format(v_base, t5, 'javascript:alert(1)'), 'MESSAGE:courrier_rangements_lien_cible_check');
  perform pg_temp.doit_echouer(format(v_base, t5, 'achatsfactures/examiner/a b'), 'MESSAGE:courrier_rangements_lien_cible_check');
  perform pg_temp.doit_echouer(format(v_base, t5, '#/achatsfactures/liste'), 'MESSAGE:courrier_rangements_lien_cible_check');
  -- Un lien sans libellé (ou l'inverse) est refusé ; un échec qui porte un texte ou une cible est refusé ; un réussi sans texte aussi.
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court, lien_cible) values (%L, ''range'', ''achats'', ''f1'', ''R'', ''R'', %L)', t5, 'achatsfactures/examiner/f1'), 'MESSAGE:courrier_rangements_lien');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, erreur, cible_id) values (%L, ''range'', ''achats'', ''Échec'', ''f1'')', t5), 'MESSAGE:courrier_rangements_coherent');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id) values (%L, ''range'', ''achats'', ''f1'')', t5), 'MESSAGE:courrier_rangements_coherent');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (%L, ''retire'', ''achats'', ''x'')', t5), 'MESSAGE:courrier_rangements_geste_check');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (%L, ''range'', ''courrier'', ''x'')', t5), 'MESSAGE:courrier_rangements_cible_module_check');
  -- La bonne forme passe.
  insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court, lien_libelle, lien_cible) values (t5, 'range', 'achats', 'f1', 'Rangé dans Factures › À valider', 'Rangé dans Factures', 'Voir la facture →', 'achatsfactures/examiner/f1');
  perform pg_temp.egal((select count(*)::int from public.courrier_rangements where tri_id = t5), 1, '4.14 : un lien interne passe');
end $$;
reset role;

-- ------------------------------------------------------------------ Droits : les trois autres rôles n'ont RIEN sur les rangements, les BL ni les vues ; porte n'a pas la mise à jour
do $$
declare v_r text; v_t text;
begin
  foreach v_r in array array['robot_courrier', 'robot_reflets', 'indicateurs'] loop
    foreach v_t in array array['courrier_rangements', 'achats_bl_recus', 'v_courrier', 'v_courrier_compteurs'] loop
      if has_table_privilege(v_r, ('public.' || v_t)::regclass, 'SELECT') or has_table_privilege(v_r, ('public.' || v_t)::regclass, 'INSERT')
         or has_table_privilege(v_r, ('public.' || v_t)::regclass, 'UPDATE') or has_table_privilege(v_r, ('public.' || v_t)::regclass, 'DELETE') then
        raise exception '4.16 : le rôle % a un droit sur % (aucun attendu)', v_r, v_t;
      end if;
    end loop;
  end loop;
  foreach v_t in array array['courrier_rangements', 'achats_bl_recus'] loop
    if not has_table_privilege('porte', ('public.' || v_t)::regclass, 'SELECT') or not has_table_privilege('porte', ('public.' || v_t)::regclass, 'INSERT')
       or has_table_privilege('porte', ('public.' || v_t)::regclass, 'UPDATE') or has_table_privilege('porte', ('public.' || v_t)::regclass, 'DELETE')
       or has_table_privilege('porte', ('public.' || v_t)::regclass, 'TRUNCATE') then
      raise exception '4.16 : porte doit lire et AJOUTER dans % (jamais modifier, effacer ni vider)', v_t;
    end if;
  end loop;
  -- Le robot du Courrier n'a pas gagné le moindre droit sur Achats : ni factures_scans, ni les BL (il dépose, il ne trie ni ne range).
  if has_table_privilege('robot_courrier', 'public.factures_scans', 'INSERT') or has_table_privilege('robot_courrier', 'public.factures_scans', 'SELECT') then
    raise exception '4.16 : robot_courrier ne doit rien avoir sur factures_scans';
  end if;
  -- Les deux fonctions de garde ne sont pas « security definer » (règle C2).
  if exists (select 1 from pg_proc where proname in ('courrier_tri_piece_rangee', 'courrier_rangement_dernier_tri', 'factures_scans_cadenas') and prosecdef) then
    raise exception '4.16 : une fonction de garde est « security definer »';
  end if;
end $$;

-- ------------------------------------------------------------------ Isolement entre espaces : depuis B, rien de A (rangements, BL, scan, vue) ; depuis A, rien de B
set role porte;
select pg_temp.entrer('espace-b', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_cb text := current_setting('t.cb'); v_pb text := current_setting('t.pb'); v_tb uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_rangements), 0, '4.16 : B ne voit aucun rangement de A');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus), 0, '4.2 : B ne voit aucun BL de A');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where source_nom = 'courriel:courrier'), 0, '4.16 : B ne voit aucun scan de Courrier de A');
  -- B peut ranger le « même » bordereau que A sans collision (unicité PAR espace) et ne peut pas viser un tri de A.
  insert into public.factures_scans (source_nom, source_ref, fichier_path) values ('courriel:courrier', v_cb || '/' || v_pb, 'courrier/' || v_cb || '/' || v_pb);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where source_nom = 'courriel:courrier'), 1, '4.16 : B a son propre scan');
  perform pg_temp.doit_echouer(format('insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (%L, ''range'', ''achats'', ''x'')', current_setting('t.t5')), 'tri_perime');
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, recu_le)
  values ('courriel:courrier', current_setting('t.c1') || '/' || current_setting('t.p2'), 'courrier', current_setting('t.c1'), current_setting('t.p2'), 'courrier/x', now());
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus), 1, '4.2 : le même bordereau existe dans B sans collision avec A');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus), 1, '4.2 : A ne voit que son BL');
  perform pg_temp.egal((select count(*)::int from public.v_courrier where piece_id = current_setting('t.pb')::uuid), 0, '4.16 : A ne voit pas la pièce de B dans v_courrier');
end $$;
reset role;
