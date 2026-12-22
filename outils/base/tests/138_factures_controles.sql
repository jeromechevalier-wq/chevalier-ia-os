-- 138 : le STATUT DES CONTRÔLES des factures (migration 138, PR A1a). Données INVENTÉES seulement (espaces espace-a et espace-b, « Fournisseur MARQA », adresses en exemple.test,
-- montants à partir de 100 €). Chaque message commence par le numéro du critère du brief (A1-2, A1-6, A1-9, A1-10, A1-11, A1-13, A1-14, A1-15) ou du point de la migration (138.x).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- A1-9 : la migration se rejoue (second passage sans erreur, données gardées : voir aussi la fin du fichier).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/138_factures_controles.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
-- attente(facture) : demandes en attente de la facture dans l'espace posé ; attente_cle(clé) ; attente_toutes() ; attente_total() : toutes les demandes en attente de l'espace.
create or replace function pg_temp.attente(p_f uuid) returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and facture_id = p_f $$;
create or replace function pg_temp.attente_raison(p_f uuid, p_raison text) returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and facture_id = p_f and raison = p_raison $$;
create or replace function pg_temp.attente_cle(p_cle text) returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and portee = 'fournisseur' and cle = p_cle $$;
create or replace function pg_temp.attente_toutes() returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and portee = 'toutes' $$;
create or replace function pg_temp.attente_total() returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null $$;
create or replace function pg_temp.journal_controles() returns integer language sql as $$
  select count(*)::int from public.journal_modifications where table_nom = 'factures_controles' $$;
-- voie(par où) : la voie de la session (comme la porte la pose).
create or replace function pg_temp.voie(p text) returns void language plpgsql as $$ begin perform set_config('app.par_ou', coalesce(p, ''), false); end $$;
-- nouvelle_facture(espace, numéro, siren) : une facture À VALIDER arrivée par n8n (rôle robot_reflets, vue factures), comme peupler ; rend son identifiant.
create or replace function pg_temp.nouvelle_facture(p_espace text, p_numero text, p_siren text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true);
begin
  perform pg_temp.entrer(p_espace, 'n8n');
  perform pg_temp.voie('n8n');
  set role robot_reflets;
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur ' || p_espace, p_numero, date '2032-03-01', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  execute format('set role %I', v_role);
  perform pg_temp.entrer(p_espace, coalesce(nullif(v_qui, ''), 'alice@exemple.test'));
  return v_f;
end $$;
-- pastille(niveau, rouge, texte) : une pastille inventée, de la forme de niveauPastille.
create or replace function pg_temp.pastille(p_niveau text, p_rouge boolean, p_texte text) returns jsonb language sql as $$
  select jsonb_build_object('niveau', p_niveau, 'rouge', p_rouge, 'texte', p_texte) $$;
create or replace function pg_temp.ligne(p_f uuid, p_cle text, p_etat text, p_pastille jsonb, p_version int default 1, p_nb_a int default 0, p_nb_v int default 0) returns jsonb language sql as $$
  select jsonb_build_object('facture_id', p_f, 'cle', p_cle, 'etat', p_etat, 'pastille', p_pastille, 'version_regle', p_version, 'nb_anomalies', p_nb_a, 'nb_a_verifier', p_nb_v) $$;
create temp table p138 (nom text primary key, id uuid, texte text);
grant select, insert, update on p138 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p138 where nom = p $$;
create or replace function pg_temp.txt(p text) returns text language sql as $$ select texte from p138 where nom = p $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : deux espaces peuplés, une facture à valider dans chacun
reset role;
select pg_temp.voie('ecran');
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7138001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7138002');
grant select on ids_a, ids_b to public;   -- par leur propriétaire (porte) : le compte d'administration de Cloud SQL n'est pas superutilisateur
reset role;
insert into p138 values ('siren_a', null, pg_temp.siren('7138001')), ('siren_b', null, pg_temp.siren('7138002'));
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into p138 values ('fa', pg_temp.nouvelle_facture('espace-a', 'F-138-A', pg_temp.txt('siren_a')), null);
insert into p138 values ('fb', pg_temp.nouvelle_facture('espace-b', 'F-138-B', pg_temp.txt('siren_b')), null);

-- ------------------------------------------------------------------ 138.1 : structure, registre, mode d'emploi, aucun « security definer »
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
declare t text;
begin
  foreach t in array array['factures_controles', 'factures_controles_a_refaire', 'factures_controles_reglage'] loop
    perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = ('public.' || t)::regclass), true, '138.1 : ' || t || ' sécurité par ligne forcée');
    perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = ('public.' || t)::regclass), 1, '138.1 : ' || t || ' UNE seule règle (celle du socle)');
    perform pg_temp.egal((select count(*)::int from pg_temp.registre() r where r.nom_table = t and r.nature = 'source' and r.archive_le is null), 1, '138.1 : ' || t || ' au registre');
    perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() c where c.objet = t and c.archive_le is null),
      (select count(*)::int from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped), '138.1 : ' || t || ' une ligne du mode d''emploi par colonne');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_controles'::regclass and g.tgname = 'zz_socle_journal'), 0, '138.1 : statut sans journal automatique (la fonction journalise)');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_controles_a_refaire'::regclass and g.tgname = 'zz_socle_journal'), 0, '138.1 : file sans journal automatique');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.factures_controles_reglage'::regclass and g.tgname = 'zz_socle_journal'), 1, '138.1 : réglage avec journal automatique');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef), 0, '138.1 : aucune fonction « security definer » (règle C2)');
  perform pg_temp.egal(public.liste_controles_etats(), array['aucun', 'a_verifier', 'anomalie', 'non_controle'], '138.1 : quatre états');
  perform pg_temp.egal(public.liste_controles_sources(), array['ecran', 'statut'], '138.1 : deux sources');
end $$;

-- ------------------------------------------------------------------ A1-11 : les droits, rôle par rôle
do $$
declare r text; f text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_controles', 'SELECT') and has_table_privilege('porte', 'public.factures_controles_etat', 'SELECT')
    and has_table_privilege('porte', 'public.v_factures_controles_source', 'SELECT'), true, 'A1-11 : la porte lit le statut et l''interrupteur');
  foreach r in array array['porte', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_controles', 'DELETE') or has_table_privilege(r, 'public.factures_controles_a_refaire', 'DELETE')
      or has_table_privilege(r, 'public.factures_controles_reglage', 'DELETE'), false, 'A1-11 : aucun delete pour ' || r);
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_controles', 'UPDATE') or has_table_privilege(r, 'public.factures_controles_a_refaire', 'UPDATE'), false, 'A1-11 : pas de mise à jour de table entière pour ' || r);
  end loop;
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_controles', 'SELECT') or has_table_privilege(r, 'public.factures_controles', 'INSERT')
      or has_table_privilege(r, 'public.factures_controles_a_refaire', 'SELECT') or has_table_privilege(r, 'public.factures_controles_reglage', 'SELECT')
      or has_table_privilege(r, 'public.factures_controles_etat', 'SELECT'), false, 'A1-11 : ' || r || ' ne lit rien du statut et n''écrit pas le statut');
    foreach f in array array['public.factures_controles_ecrire(jsonb, text)', 'public.factures_controles_retirer(uuid[])', 'public.factures_controles_file_prendre(integer)', 'public.factures_controles_file_clore(uuid[])',
                             'public.factures_controles_demander(text, text, text)', 'public.factures_controles_noter_empreinte(text, integer)',
                             'public.regler_controles_factures_source(text, text, uuid)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'EXECUTE'), false, 'A1-11 : ' || r || ' n''exécute pas ' || f);
    end loop;
  end loop;
  -- Les robots qui écrivent une table source ont SEULEMENT le droit d'ajouter dans la file (le déclencheur s'exécute avec leurs droits).
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.factures_controles_a_refaire', 'INSERT') and has_table_privilege('robot_lecture', 'public.factures_controles_a_refaire', 'INSERT'), true,
    'A1-11 : n8n et la lecture peuvent ajouter une demande (par le déclencheur seulement)');
  perform pg_temp.egal(has_table_privilege('robot_courrier', 'public.factures_controles_a_refaire', 'INSERT') or has_table_privilege('indicateurs', 'public.factures_controles_a_refaire', 'INSERT'), false,
    'A1-11 : ni robot_courrier ni indicateurs n''ajoutent de demande');
end $$;

-- A1-11 : n8n (robot_reflets) n'appelle pas les fonctions ; une demande ajoutée À LA MAIN est refusée (même par un rôle qui a le droit d'ajouter).
select pg_temp.voie('n8n');
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
select pg_temp.doit_echouer('select public.factures_controles_ecrire(''[]''::jsonb, ''ouverture'')', null);
select pg_temp.doit_echouer('select public.factures_controles_file_prendre(10)', null);
select pg_temp.doit_echouer('insert into public.factures_controles_a_refaire (portee, raison) values (''toutes'', ''serveur'')', 'controles_file_par_base');
reset role;
select pg_temp.voie('robot:lecture');
select pg_temp.entrer('espace-a', 'robot:lecture');
set role robot_lecture;
select pg_temp.doit_echouer('insert into public.factures_controles_a_refaire (portee, raison) values (''toutes'', ''serveur'')', 'controles_file_par_base');
select pg_temp.doit_echouer('select public.factures_controles_ecrire(''[]''::jsonb, ''ouverture'')', null);
reset role;
-- La porte : écriture directe refusée (statut, file, réglage) ; fonctions refusées hors des voies écran et routine (assistants, courrier, copie, règles).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
declare v text;
begin
  perform pg_temp.doit_echouer(format('insert into public.factures_controles (facture_id, cle, etat, pastille, version_regle, raison) values (%L, ''n:x'', ''aucun'', %L, 1, ''ouverture'')',
    pg_temp.id('fa'), pg_temp.pastille('ok', false, 'Contrôles automatiques : tout va bien')), 'controles_par_fonction');
  perform pg_temp.doit_echouer('insert into public.factures_controles_a_refaire (portee, raison) values (''toutes'', ''serveur'')', 'controles_file_par_base');
  perform pg_temp.doit_echouer('update public.factures_controles_a_refaire set archive_le = now() where archive_le is null', 'controles_file_par_base');
  perform pg_temp.doit_echouer('insert into public.factures_controles_reglage (controles_factures_source) values (''statut'')', 'reglage_par_fonction');
  foreach v in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'robot:courrier', 'robot:copie', 'robot:regles', 'n8n'] loop
    perform pg_temp.voie(v);
    perform pg_temp.doit_echouer('select public.factures_controles_ecrire(''[]''::jsonb, ''ouverture'')', 'controles_voie_refusee');
    perform pg_temp.doit_echouer('select public.factures_controles_retirer(array[]::uuid[])', 'controles_voie_refusee');
    perform pg_temp.doit_echouer('select public.factures_controles_file_prendre(10)', 'controles_voie_refusee');
    perform pg_temp.doit_echouer('select public.factures_controles_file_clore(array[]::uuid[])', 'controles_voie_refusee');
    perform pg_temp.doit_echouer(format('select public.factures_controles_noter_empreinte(%L, 1)', repeat('b', 64)), 'controles_voie_refusee');
    perform pg_temp.doit_echouer('select public.regler_controles_factures_source(''statut'', ''alice@exemple.test'')', 'reglage_par_ecran');
  end loop;
  perform pg_temp.voie('ecran');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-2 : chaque écriture qui compte ajoute une demande, dans la même transaction, pour chaque rôle qui écrit
-- La liste qui fait foi (le même tableau que la migration) : chaque table a ses deux déclencheurs.
do $$
declare t text;
begin
  foreach t in array array['factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues', 'lignes_facture_corrigees', 'ibans_reconnus',
                           'factures_a_la_main', 'factures_meme_confirmes', 'fournisseurs'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname in ('zy_controles_ajout', 'zy_controles_modification') and not g.tgisinternal), 2,
      'A1-2 : ' || t || ' a ses deux déclencheurs (ajout, modification)');
  end loop;
  -- Agences (relecture du 22/12) : la vue des factures de test passe par le fournisseur de l'agence : un déclencheur de MODIFICATION seulement (une agence neuve n'a pas de facture).
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.etablissements_fournisseur'::regclass and g.tgname = 'zy_controles_modification' and not g.tgisinternal), 1,
    'A1-2 : etablissements_fournisseur a son déclencheur de modification (fournisseur de l''agence)');
  -- 142 (points acquittés), si installée : un déclencheur d'AJOUT seulement (la table ne se modifie pas). Test 142 : AB-7.
  if to_regclass('public.factures_points_acquittes') is not null then
    perform pg_temp.egal((select string_agg(g.tgname, ',') from pg_trigger g where g.tgrelid = 'public.factures_points_acquittes'::regclass and g.tgname like 'zy_controles%' and not g.tgisinternal),
      'zy_controles_ajout', 'A1-2 : factures_points_acquittes (142) a son déclencheur d''ajout, et lui seul');
    perform pg_temp.egal((select string_agg(r, ', ') from unnest(array['porte', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs']) r
                           where has_table_privilege(r, 'public.factures_points_acquittes', 'INSERT') and not has_table_privilege(r, 'public.factures_controles_a_refaire', 'INSERT')), null,
      'A1-2 : factures_points_acquittes : chaque rôle qui l''écrit peut ajouter une demande');
  end if;
  -- Pas besoin (aucun contrôle ne les lit) : chantiers, affectations, refus « pas la même facture ».
  foreach t in array array['chantiers', 'affectations_achats', 'factures_meme_refus'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname like 'zy_controles%'), 0, 'A1-2 : ' || t || ' sans déclencheur (aucun contrôle ne la lit)');
  end loop;
  -- Tout rôle qui peut écrire une table à déclencheur peut ajouter dans la file (sinon son écriture échouerait) : vérifié rôle par rôle, table par table.
  foreach t in array array['factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues', 'lignes_facture_corrigees', 'ibans_reconnus',
                           'factures_a_la_main', 'factures_meme_confirmes', 'fournisseurs', 'etablissements_fournisseur'] loop
    perform pg_temp.egal((select string_agg(r, ', ') from unnest(array['porte', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs']) r
                           where (has_table_privilege(r, ('public.' || t)::regclass, 'INSERT') or has_table_privilege(r, ('public.' || t)::regclass, 'UPDATE')
                                  or has_any_column_privilege(r, ('public.' || t)::regclass, 'INSERT') or has_any_column_privilege(r, ('public.' || t)::regclass, 'UPDATE'))
                             and not has_table_privilege(r, 'public.factures_controles_a_refaire', 'INSERT')), null,
      'A1-2 : ' || t || ' : chaque rôle qui l''écrit peut ajouter une demande');
  end loop;
end $$;

-- n8n (robot_reflets, par la vue factures) : la facture arrivée a ses demandes (identité et scan), l'écriture a réussi.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.attente_raison(pg_temp.id('fa'), 'facture') >= 1 and pg_temp.attente_raison(pg_temp.id('fa'), 'scan') >= 1, true, 'A1-2 : n8n (vue factures) : demandes identité et scan');
end $$;

-- n8n : 100 lignes écrites d'un coup = UNE demande « lignes_lues » (déclencheur par instruction : le regroupement commence dans la base).
select pg_temp.entrer('espace-a', 'n8n');
select pg_temp.voie('n8n');
set role robot_reflets;
select public.remplacer_lignes_facture(pg_temp.id('fa'), (select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R' || i, 'designation', 'Ligne inventée ' || i, 'quantite', 1, 'montant_ht', 1)) from generate_series(1, 100) i), 'n8n');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.attente_raison(pg_temp.id('fa'), 'lignes_lues'), 1, 'A1-2 : 100 lignes écrites = UNE demande');
end $$;

-- robot_lecture : un scan de lecture et ses lignes (le chemin de la lecture des factures du Courrier) : l'écriture réussit et la demande est là.
do $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_id uuid; v_f uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.voie('ecran');
  set local role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_id, v_f;
  insert into p138 values ('fl', v_f, v_id::text);
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select pg_temp.voie('robot:lecture');
set role robot_lecture;
insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur Lecture', 'FL-138', '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur Lecture"}}'::jsonb
  from public.factures_scans where id = (select texte::uuid from p138 where nom = 'fl');
select public.remplacer_lignes_facture(pg_temp.id('fl'), '[{"reference_fournisseur":"R1","designation":"Ligne inventée","quantite":1,"montant_ht":100}]'::jsonb, 'robot:lecture');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.attente_raison(pg_temp.id('fl'), 'scan') >= 1, true, 'A1-2 : robot_lecture : scan de lecture écrit, demande « scan »');
  perform pg_temp.egal(pg_temp.attente_raison(pg_temp.id('fl'), 'lignes_lues') >= 1, true, 'A1-2 : robot_lecture : lignes écrites, demande « lignes_lues »');
end $$;

-- La porte (voie écran) : test, correction d'en-tête, correction de ligne, IBAN reconnu, fournisseur ; chaque geste ajoute sa demande. Le chantier n'en ajoute aucune.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
declare v_f uuid := pg_temp.id('fa'); v_n int; v_l uuid; v_four uuid := (select fournisseur_id from ids_a); v_s text := pg_temp.txt('siren_a');
begin
  v_n := pg_temp.attente_raison(v_f, 'facture');
  perform public.marquer_test_facture(v_f, true, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_raison(v_f, 'facture'), v_n + 1, 'A1-2 : marquer comme test (porte) : une demande « facture »');
  perform public.marquer_test_facture(v_f, false, 'alice@exemple.test');
  -- Changer le chantier d'une facture acceptée : aucun contrôle ne lit le chantier → aucune demande.
  v_l := public.creer_chantier('Chantier 138', null, 'Client 138', 'Adresse 138', 1000, 'en_cours', null, null, 'alice@exemple.test');
  v_n := pg_temp.attente_total();
  perform public.changer_chantier_facture((select facture_id from ids_a), (select chantier_id from ids_a), v_l, 'alice@exemple.test');
  perform pg_temp.egal((select chantier_id from public.factures where id = (select facture_id from ids_a)), v_l, 'A1-2 : le chantier a bien changé');
  perform pg_temp.egal(pg_temp.attente_total(), v_n, 'A1-2 : changer le chantier : aucune demande');
  -- Corriger l'en-tête (factures_corrections) puis une ligne (lignes_facture_corrigees).
  v_n := pg_temp.attente_raison(v_f, 'correction');
  perform public.corriger_champ(v_f, 'montant_ht', '101');
  perform pg_temp.egal(pg_temp.attente_raison(v_f, 'correction'), v_n + 1, 'A1-2 : corriger l''en-tête : une demande « correction »');
  select l.id into v_l from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null order by l."position" limit 1;
  perform public.corriger_ligne(v_l, 'ligne_designation', 'Ligne corrigée (inventée)');
  perform pg_temp.egal(pg_temp.attente_raison(v_f, 'lignes_corrigees') >= 1, true, 'A1-2 : corriger une ligne : une demande « lignes_corrigees »');
  -- Reconnaître l'IBAN de la facture acceptée de peupler.
  perform public.reconnaitre_iban((select facture_id from ids_a), v_s, null, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_raison((select facture_id from ids_a), 'iban_reconnu'), 1, 'A1-2 : reconnaître un IBAN : une demande « iban_reconnu »');
  -- Fournisseur : une retouche hors SIREN, nom, essai n'ajoute rien ; le nom changé ajoute la clé « s:<SIREN> ».
  v_n := pg_temp.attente_total();
  perform public.modifier_fournisseur(v_four, '{"vend": "services"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_total(), v_n, 'A1-2 : fournisseur retouché hors SIREN, nom, essai : aucune demande');
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA renommé"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_cle('s:' || v_s) >= 1, true, 'A1-2 : fournisseur renommé : une demande « s:<SIREN> » (la fonction écrit le fournisseur en plusieurs instructions ; la file les regroupe en un seul groupe)');
  -- La case « essai » (relecture du 22/12) : « toutes », même AVEC un SIREN (la vue des tests passe aussi par l'agence de la facture).
  v_n := pg_temp.attente_toutes();
  perform public.modifier_fournisseur(v_four, '{"essai": true}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_toutes() > v_n, true, 'A1-2 : fournisseur avec SIREN coché « essai » : une demande « toutes »');
  v_n := pg_temp.attente_toutes();
  perform public.modifier_fournisseur(v_four, '{"essai": false}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.attente_toutes() > v_n, true, 'A1-2 : fournisseur décoché « essai » : une demande « toutes »');
end $$;
reset role;

-- Agence rattachée à un autre fournisseur (relecture du 22/12) : « toutes » ; une retouche de l'agence sans changer son fournisseur : rien (compte d'administration, comme une décision).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_autre uuid; v_n int; v_ag uuid := (select agence_id from ids_a); v_four uuid := (select fournisseur_id from ids_a);
begin
  insert into public.fournisseurs (nom) values ('Autre fournisseur 138') returning id into v_autre;
  v_n := pg_temp.attente_toutes();
  update public.etablissements_fournisseur set fournisseur_id = fournisseur_id where id = v_ag;
  perform pg_temp.egal(pg_temp.attente_toutes(), v_n, 'A1-2 : agence retouchée sans changer de fournisseur : aucune demande');
  -- Aujourd'hui une agence ne change jamais d'entreprise (garde de 002) : le déclencheur est un filet si cette règle s'assouplit un jour (fusion de fournisseurs).
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set fournisseur_id = %L where id = %L', v_autre, v_ag), null);
  perform pg_temp.egal(pg_temp.attente_toutes(), v_n, 'A1-2 : changement d''entreprise refusé (002) : aucune demande');
end $$;
-- Le filet lui-même : la garde de 002 retirée le temps d'une transaction annulée, le changement d'entreprise pose « toutes ».
begin;
select set_config('test138.n', pg_temp.attente_toutes()::text, true);
do $$ declare g record; begin
  for g in select t.tgname from pg_trigger t where t.tgrelid = 'public.etablissements_fournisseur'::regclass and not t.tgisinternal and t.tgname not like 'zy_controles%'
             and exists (select 1 from pg_proc p where p.oid = t.tgfoid and p.prosrc like '%ne change pas d''''entreprise%') loop
    execute format('alter table public.etablissements_fournisseur disable trigger %I', g.tgname);
  end loop;
end $$;
update public.etablissements_fournisseur set fournisseur_id = (select id from public.fournisseurs where nom = 'Autre fournisseur 138') where id = (select agence_id from ids_a);
select pg_temp.egal(pg_temp.attente_toutes(), current_setting('test138.n')::int + 1, 'A1-2 : agence rattachée à un autre fournisseur : une demande « toutes »');
rollback;

-- Une décision (admin, comme peupler) : demande « decision ».
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := pg_temp.id('fl'); v_n int;
begin
  v_n := pg_temp.attente_raison(v_f, 'decision');
  update public.factures set statut = 'refusee', motif_refus = 'Essai 138', decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
  perform pg_temp.egal(pg_temp.attente_raison(v_f, 'decision'), v_n + 1, 'A1-2 : une décision : une demande « decision »');
end $$;

-- Annulation : une écriture annulée ne laisse aucune demande (même transaction).
select pg_temp.voie('ecran');
begin;
set local role porte;
select set_config('test138.avant', pg_temp.attente_total()::text, true);
select public.marquer_test_facture(pg_temp.id('fa'), true, 'alice@exemple.test');
select pg_temp.egal(pg_temp.attente_total(), current_setting('test138.avant')::int + 1, 'A1-2 : la demande existe dans la transaction');
rollback;
select set_config('test138.n', pg_temp.attente_total()::text, false);
begin;
set local role porte;
select public.marquer_test_facture(pg_temp.id('fa'), true, 'alice@exemple.test');
rollback;
select pg_temp.egal(pg_temp.attente_total(), current_setting('test138.n')::int, 'A1-2 : écriture annulée = aucune demande');

-- ------------------------------------------------------------------ La file : prendre, regrouper, clore ; « demande en attente »
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v jsonb; v_ids uuid[]; v_n int; v_total int := pg_temp.attente_total();
begin
  v := public.factures_controles_file_prendre(10000);
  perform pg_temp.egal(jsonb_array_length(v -> 'demandes'), v_total, 'file : toutes les demandes en attente sont prises');
  perform pg_temp.egal((v ->> 'numero_max')::bigint, (select max(numero) from public.factures_controles_a_refaire where archive_le is null), 'file : le plus grand numéro pris');
  perform pg_temp.egal(jsonb_array_length(v -> 'groupes') < jsonb_array_length(v -> 'demandes'), true, 'A1-2 : regroupement : moins de groupes que de demandes');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'groupes') g where g ->> 'facture_id' = pg_temp.id('fa')::text), 1, 'A1-2 : toutes les demandes d''une facture = UN groupe');
  select array_agg((d ->> 'id')::uuid) into v_ids from jsonb_array_elements(v -> 'demandes') d;
  v_n := public.factures_controles_file_clore(v_ids);
  perform pg_temp.egal(v_n, v_total, 'file : tout est clos');
  perform pg_temp.egal(pg_temp.attente_total(), 0, 'file : plus rien en attente');
  perform pg_temp.egal(public.factures_controles_file_clore(v_ids), 0, 'file : clore deux fois ne change rien');
  perform pg_temp.egal(jsonb_array_length(public.factures_controles_file_prendre(10) -> 'demandes'), 0, 'A1-13 : file vide : aucune demande prise');
  perform pg_temp.doit_echouer('select public.factures_controles_file_prendre(0)', 'controles_invalides');
  -- Une demande close garde sa ligne (archivée, jamais supprimée).
  perform pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire where archive_le is not null) >= v_total, true, 'file : les demandes closes restent (archive)');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-15 : écrire le statut ; pas de boucle ; journal seulement quand la pastille change
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v jsonb; v_j int; v_p jsonb := pg_temp.pastille('danger', true, 'Anomalie : Totaux incohérents');
  v_cle text := 's:' || pg_temp.txt('siren_a'); v_le timestamptz;
begin
  v_j := pg_temp.journal_controles();
  v := public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'anomalie', v_p, 1, 1, 0)), 'apres_ecriture');
  perform pg_temp.egal(v ->> 'creees', '1', 'A1-15 : création');
  perform pg_temp.egal(pg_temp.journal_controles(), v_j + 1, 'A1-15 : la création est au journal');
  perform pg_temp.egal(pg_temp.attente_total(), 0, 'A1-15 : écrire le statut n''ajoute aucune demande');
  perform pg_temp.egal((select pastille from public.factures_controles where facture_id = pg_temp.id('fa')), v_p, 'A1-15 : la pastille est rangée telle quelle');
  -- Même résultat, deux fois : aucune ligne de journal, aucune demande ; seul calcule_le bouge.
  select pastille_changee_le into v_le from public.factures_controles where facture_id = pg_temp.id('fa');
  v_j := pg_temp.journal_controles();
  v := public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'anomalie', v_p, 1, 1, 0)), 'ouverture');
  v := public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'anomalie', v_p, 1, 1, 0)), 'ouverture');
  perform pg_temp.egal(v ->> 'inchangees', '1', 'A1-15 : inchangée');
  perform pg_temp.egal(pg_temp.journal_controles(), v_j, 'A1-15 : deux recalculs sans changement = zéro ligne de journal');
  perform pg_temp.egal(pg_temp.attente_total(), 0, 'A1-15 : deux recalculs sans changement = zéro demande');
  perform pg_temp.egal((select pastille_changee_le from public.factures_controles where facture_id = pg_temp.id('fa')), v_le, 'A1-15 : pastille_changee_le ne bouge pas sans changement');
  -- La pastille change : une ligne de journal avant / après.
  v := public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'aucun', pg_temp.pastille('ok', false, 'Contrôles automatiques : tout va bien'))), 'ouverture');
  perform pg_temp.egal(v ->> 'changees', '1', 'A1-15 : changée');
  perform pg_temp.egal(pg_temp.journal_controles(), v_j + 1, 'A1-15 : un changement de pastille = une ligne de journal');
  perform pg_temp.egal((select (avant -> 'pastille' ->> 'niveau') || '>' || (apres -> 'pastille' ->> 'niveau') from public.journal_modifications where table_nom = 'factures_controles' order by id desc limit 1),
    'danger>ok', 'A1-15 : le journal dit avant et après');
  -- Les refus de forme.
  perform pg_temp.doit_echouer(format('select public.factures_controles_ecrire(%L::jsonb, ''ouverture'')', jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'rouge', v_p))), 'controles_invalides');
  perform pg_temp.doit_echouer(format('select public.factures_controles_ecrire(%L::jsonb, ''ouverture'')', jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'aucun', v_p))), null);   -- état ≠ pastille
  perform pg_temp.doit_echouer(format('select public.factures_controles_ecrire(%L::jsonb, ''partout'')', '[]'), 'controles_invalides');
  perform pg_temp.doit_echouer(format('select public.factures_controles_ecrire(%L::jsonb, ''ouverture'')', jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), 'x', 'aucun', pg_temp.pastille('ok', false, 'x')))), null);  -- clé mal formée
end $$;
reset role;

-- ------------------------------------------------------------------ A1-10 : la version est rangée telle quelle ; la vue ne décide pas « périmé » ; le temps ne périme rien
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v_cle text := 's:' || pg_temp.txt('siren_a');
begin
  perform public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'aucun', pg_temp.pastille('ok', false, 'Contrôles automatiques : tout va bien'), 7)), 'ouverture');
  perform pg_temp.egal((select version_regle from public.factures_controles_etat where facture_id = pg_temp.id('fa')), 7, 'A1-10 : la version est rangée telle quelle (le code compare)');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_name = 'factures_controles_etat' and column_name like '%perime%'), 0, 'A1-10 : la vue ne calcule pas « périmé »');
  perform pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), false, 'A1-10 : sans demande, pas en attente (quel que soit l''âge du calcul)');
end $$;
reset role;
-- Le temps seul : un calcul vieux de 48 h reste « sans demande » (on vieillit la ligne en contournant la garde, compte d'administration du test seulement).
select set_config('app.controles_par_fonction', 'oui', false);
update public.factures_controles set calcule_le = now() - interval '48 hours' where facture_id = pg_temp.id('fa');
select set_config('app.controles_par_fonction', '', false);
set role porte;   -- lu comme le serveur (sécurité par ligne : seulement l'espace A)
select pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), false, 'A1-10 : une ligne de 48 h sans demande n''est pas en attente');
reset role;

-- « demande en attente » : la facture elle-même, une facture du même groupe, la clé, « toutes ».
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
declare v_cle text := 's:' || pg_temp.txt('siren_a');
begin
  perform public.marquer_test_facture(pg_temp.id('fa'), true, 'alice@exemple.test');
  perform pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), true, 'vue : une demande de la facture = en attente');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-6 : l'empreinte de l'identité et la version des règles
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v jsonb; v_t int;
begin
  v_t := pg_temp.attente_toutes();
  v := public.factures_controles_noter_empreinte(repeat('c', 64), 3);
  perform pg_temp.egal((v ->> 'changee')::boolean, true, 'A1-6 : première empreinte = changée');
  perform pg_temp.egal(pg_temp.attente_toutes(), v_t + 1, 'A1-6 : une demande « toutes »');
  v := public.factures_controles_noter_empreinte(repeat('c', 64), 3);
  perform pg_temp.egal((v ->> 'changee')::boolean, false, 'A1-6 : même empreinte = rien');
  perform pg_temp.egal(pg_temp.attente_toutes(), v_t + 1, 'A1-6 : même empreinte = aucune demande');
  v := public.factures_controles_noter_empreinte(repeat('d', 64), 3);
  perform pg_temp.egal((v ->> 'identite_changee')::boolean, true, 'A1-6 : empreinte différente = « toutes »');
  perform pg_temp.egal(pg_temp.attente_toutes(), v_t + 2, 'A1-6 : une demande « toutes » de plus');
  v := public.factures_controles_noter_empreinte(repeat('d', 64), 4);
  perform pg_temp.egal((v ->> 'version_changee')::boolean, true, 'A1-6 : version des règles différente = « toutes »');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire where archive_le is null and portee = 'toutes' and raison = 'version_regle'), 1, 'A1-6 : raison version_regle');
  perform pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), true, 'vue : « toutes » = en attente');
  perform pg_temp.doit_echouer('select public.factures_controles_noter_empreinte(''pas une empreinte'', 1)', 'controles_invalides');
  -- Le réglage ne garde que l'empreinte (64 chiffres hexadécimaux), jamais l'identité.
  perform pg_temp.egal((select identite_empreinte from public.factures_controles_reglage), repeat('d', 64), 'A1-6 : seule l''empreinte est rangée');
end $$;
reset role;

-- ------------------------------------------------------------------ Vue : une facture NEUVE (sans statut) met ses voisines en attente (relecture du 22/12)
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v jsonb; v_ids uuid[];
begin
  v := public.factures_controles_file_prendre(10000);
  select array_agg((d ->> 'id')::uuid) into v_ids from jsonb_array_elements(v -> 'demandes') d;
  perform public.factures_controles_file_clore(coalesce(v_ids, array[]::uuid[]));
  perform pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), false, 'vue : file vidée = pas en attente');
end $$;
reset role;
insert into p138 values ('fn', pg_temp.nouvelle_facture('espace-a', 'F-138-N', pg_temp.txt('siren_a')), null);
select pg_temp.entrer('espace-a', 'robot:routine');
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.factures_controles where facture_id = pg_temp.id('fn')), 0, 'vue : la facture neuve n''a pas de statut');
  perform pg_temp.egal((select demande_en_attente from public.factures_controles_etat where facture_id = pg_temp.id('fa')), true,
    'vue : une facture neuve du même fournisseur (sans statut) = la voisine est en attente');
end $$;
reset role;

-- ------------------------------------------------------------------ Retirer le statut d'une facture décidée (relecture du 22/12) : fonction seulement, journal « archiver »
select pg_temp.entrer('espace-a', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v_j int := pg_temp.journal_controles(); v_cle text := 's:' || pg_temp.txt('siren_a');
begin
  perform pg_temp.doit_echouer(format('update public.factures_controles set archive_le = now() where facture_id = %L', pg_temp.id('fa')), 'controles_par_fonction');
  perform pg_temp.egal(public.factures_controles_retirer(array[pg_temp.id('fa')]), 1, 'retirer : une ligne retirée');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_etat where facture_id = pg_temp.id('fa')), 0, 'retirer : la vue ne la montre plus');
  perform pg_temp.egal((select count(*)::int from public.factures_controles where facture_id = pg_temp.id('fa') and archive_le is not null) >= 1, true, 'retirer : la ligne reste (archivée)');
  perform pg_temp.egal(pg_temp.journal_controles(), v_j + 1, 'retirer : une ligne de journal');
  perform pg_temp.egal((select action from public.journal_modifications where table_nom = 'factures_controles' order by id desc limit 1), 'archiver', 'retirer : journal « archiver »');
  perform pg_temp.egal(public.factures_controles_retirer(array[pg_temp.id('fa')]), 0, 'retirer deux fois : rien');
  perform pg_temp.egal(public.factures_controles_retirer(array[]::uuid[]), 0, 'A1-13 : retirer rien : 0');
  perform pg_temp.doit_echouer(format('select public.factures_controles_retirer(%L::uuid[])', (select array_agg(gen_random_uuid()) from generate_series(1, 1001))), 'controles_invalides');
  -- Revenue à valider : un nouveau statut se crée (l'ancien reste archivé).
  perform pg_temp.egal(public.factures_controles_ecrire(jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), v_cle, 'aucun', pg_temp.pastille('ok', false, 'Contrôles automatiques : tout va bien'))), 'ouverture') ->> 'creees',
    '1', 'retirer puis écrire : un nouveau statut');
end $$;
reset role;

-- ------------------------------------------------------------------ L'interrupteur (A1-11) : écran seulement ; endormi (« ecran ») par défaut ; rien d'écrit sans changement
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.voie('ecran');
set role porte;
do $$
declare v_j int := (select count(*)::int from public.journal_modifications where table_nom = 'factures_controles_reglage');
begin
  perform pg_temp.egal((select controles_factures_source from public.v_factures_controles_source), 'ecran', 'interrupteur : « ecran » par défaut (endormi)');
  perform pg_temp.egal(public.regler_controles_factures_source('ecran', 'bob@exemple.test'), 'ecran', 'interrupteur : « ecran » sans réglage = rien à écrire');
  perform pg_temp.egal((select count(*)::int from public.factures_controles_reglage), 0, 'interrupteur : aucune ligne écrite');
  perform pg_temp.doit_echouer('select public.regler_controles_factures_source(''partout'', ''bob@exemple.test'')', 'source_inconnue');
  perform pg_temp.doit_echouer('select public.regler_controles_factures_source(''statut'', ''n8n'')', 'qui_obligatoire');
  perform pg_temp.egal(public.regler_controles_factures_source('statut', 'bob@exemple.test'), 'statut', 'interrupteur : allumé');
  perform pg_temp.egal((select controles_factures_source from public.v_factures_controles_source), 'statut', 'interrupteur : la vue le dit');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures_controles_reglage'), v_j + 1, 'interrupteur : au journal');
  perform pg_temp.egal(public.regler_controles_factures_source('ecran', 'bob@exemple.test'), 'ecran', 'interrupteur : éteint');
  perform pg_temp.voie('assistant:claude');
  perform pg_temp.doit_echouer('select public.regler_controles_factures_source(''statut'', ''bob@exemple.test'')', 'reglage_par_ecran');
  perform pg_temp.voie('ecran');
end $$;
reset role;

-- ------------------------------------------------------------------ A1-14 : isolement des espaces
select pg_temp.entrer('espace-b', 'robot:routine');
select pg_temp.voie('robot:routine');
set role porte;
do $$
declare v jsonb;
begin
  perform pg_temp.egal((select count(*)::int from public.factures_controles_etat), 0, 'A1-14 : B ne voit aucun statut de A');
  v := public.factures_controles_file_prendre(10000);
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'demandes') d where (d ->> 'facture_id')::uuid = pg_temp.id('fa')), 0, 'A1-14 : B ne prend aucune demande de A');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'demandes') d where (d ->> 'facture_id')::uuid = pg_temp.id('fb')) >= 1, true, 'A1-14 : B prend les siennes');
  -- Écrire dans B le statut d'une facture de A : refusé (le lien vise la facture DANS l'espace).
  perform pg_temp.doit_echouer(format('select public.factures_controles_ecrire(%L::jsonb, ''ouverture'')',
    jsonb_build_array(pg_temp.ligne(pg_temp.id('fa'), 'n:x', 'aucun', pg_temp.pastille('ok', false, 'Contrôles automatiques : tout va bien')))), null);
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.egal((select count(*)::int from public.factures_controles_a_refaire where facture_id = pg_temp.id('fb')), 0, 'A1-14 : A ne voit aucune demande de B');
reset role;

-- ------------------------------------------------------------------ A1-9 : le retour arrière, puis la réinstallation (rien n'est perdu)
reset role;
select pg_temp.entrer('espace-a', 'migration');
select set_config('test138.statuts', (select count(*)::text from public.factures_controles), false);
\ir ../scripts/138-revenir.sql
\ir aides.inc
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname like 'zy_controles%'), 0, 'A1-9 : retour arrière : plus aucun déclencheur');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_controles_ecrire(jsonb, text)', 'EXECUTE'), false, 'A1-9 : retour arrière : la porte n''écrit plus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_controles_etat', 'SELECT'), false, 'A1-9 : retour arrière : la porte ne lit plus (le serveur dit « pas installé »)');
  perform pg_temp.egal((select count(*)::text from public.factures_controles), current_setting('test138.statuts'), 'A1-9 : retour arrière : aucune ligne supprimée');
end $$;
-- Sans déclencheur, une écriture de facture réussit et n'ajoute rien.
select pg_temp.voie('ecran');
select set_config('test138.n', (select count(*)::text from public.factures_controles_a_refaire), false);
set role porte;
select public.marquer_test_facture(pg_temp.id('fa'), false, 'alice@exemple.test');
reset role;
select pg_temp.egal((select count(*)::text from public.factures_controles_a_refaire), current_setting('test138.n'), 'A1-9 : sans déclencheur, l''écriture réussit et n''ajoute rien');
-- Réinstallation (deux fois) : tout revient.
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.voie('');
\ir ../migrations/138_factures_controles.sql
\ir ../migrations/138_factures_controles.sql
\ir aides.inc
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'zy_controles_ajout'), 10, 'A1-9 : réinstallée : les déclencheurs reviennent');
  perform pg_temp.egal((select count(*)::text from public.factures_controles), current_setting('test138.statuts'), 'A1-9 : réinstallée : statuts gardés');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_controles_ecrire(jsonb, text)', 'EXECUTE'), true, 'A1-9 : réinstallée : la porte écrit de nouveau');
end $$;
