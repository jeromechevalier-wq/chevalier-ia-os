-- 125 : les repères du module Prévisionnel (migration 125). Données INVENTÉES seulement (« Salarié 1 », comptes 6xxxxx / 7xxxxx, montants en euros).
--   125.1  la table : espace_id, sécurité par ligne forcée, deux règles dont « écran seulement » restrictive, aucun journal, registre et mode d'emploi, aucun SECURITY DEFINER ;
--   125.2  la porte (voie écran) range un repère de bulletin et ceux d'une balance ; la fonction ignore un repère identique, archive l'ancien quand il change, refuse une valeur lue d'un AUTRE document ;
--   125.3  les contrôles : cohérence (nature / compte / valeur lue), page, x + largeur et y + hauteur au plus 1, nature inconnue, un seul repère ACTIF par chiffre ;
--   125.4  l'archivage est la SEULE modification (autre colonne refusée, désarchivage refusé, aucune suppression) ; « remplacer » archive tout le document ;
--   125.5  cloisonnement : un autre espace ne voit rien et ne peut rien lier ; un autre rôle, une autre voie (n8n, assistant) : refusés ; la porte hors voie écran : refusée ;
--   125.6  le retour arrière (scripts/125-revenir.sql) retire la table, la fonction et sa ligne du registre, sans toucher aux valeurs lues ; la migration se rejoue (table vide), et se rejoue deux fois.
\ir aides.inc

-- Mise en place : espace A, par la porte, voie écran, données inventées.
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_d uuid; v_d2 uuid; v_s uuid; v_l uuid;
begin
  perform public.previsionnel_ajouter_fichier(2032, 'prevision-2032.xlsx', md5('f125') || md5('125'), 'previsionnel/2032/fichier-1', 4096, 0);
  perform public.previsionnel_ajouter_rubrique(2032, 'salaires125', 'Salaires', 'salaires_bruts', 1);
  perform public.previsionnel_ajouter_ligne(2032, 'salarie125', 'salaires125', 'Salarié 1', '641100', false, 1);
  v_l := (select id from public.previsionnel_lignes where cle = 'salarie125');
  v_d := (public.previsionnel_ajouter_document('bulletin', 'bulletin-125.pdf', md5('b125') || md5('125b'), 'previsionnel/2032/bulletin-125', 'application/pdf', date '2032-03-01', '000125', 'actif') ->> 'document_id')::uuid;
  v_d2 := (public.previsionnel_ajouter_document('balance', 'balance-125.pdf', md5('c125') || md5('125c'), 'previsionnel/2032/balance-125', 'application/pdf', date '2032-03-01') ->> 'document_id')::uuid;
  v_s := (public.previsionnel_ajouter_solde(v_d2, '601000', 1000, 0) ->> 'solde_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(v_l, 3, 2600, v_d, 'code', null, null, null, null, null, null, null);
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- 125.1
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.previsionnel_reperes'::regclass), true, '125.1 : sécurité par ligne forcée');
  perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = 'public.previsionnel_reperes'::regclass and a.attname = 'espace_id'), true, '125.1 : espace_id obligatoire');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.previsionnel_reperes'::regclass), 2, '125.1 : deux règles exactement');
  perform pg_temp.egal((select not p.polpermissive from pg_policy p where p.polrelid = 'public.previsionnel_reperes'::regclass and p.polname = 'previsionnel_ecran_seulement'), true, '125.1 : la règle « écran seulement » est restrictive');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.previsionnel_reperes'::regclass and g.tgname = 'zz_socle_journal'), 0, '125.1 : pas de journal automatique');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.previsionnel_reperes'::regclass and g.tgname in ('aa_socle_qui_et_quand', 'az_socle_par_ou', 'ab_socle_id_fige', 'aa_socle_pas_de_suppression', 'previsionnel_reperes_archivage_seul')), 5, '125.1 : qui et quand, par où, identifiant figé, pas de suppression, archivage seul');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%reperes%' and p.prosecdef), 0, '125.1 : aucune fonction SECURITY DEFINER');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'previsionnel_reperes' and nature = 'source' and archive_le is null), 1, '125.1 : au registre de l''espace');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'previsionnel_reperes'), 1, '125.1 : au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet = 'previsionnel_reperes'),
    (select count(*)::int from pg_attribute a where a.attrelid = 'public.previsionnel_reperes'::regclass and a.attnum > 0 and not a.attisdropped), '125.1 : une ligne du mode d''emploi par colonne');
  perform pg_temp.egal(has_table_privilege('porte', 'public.previsionnel_reperes', 'DELETE'), false, '125.1 : aucun delete pour la porte');
  perform pg_temp.egal(has_table_privilege('porte', 'public.previsionnel_reperes', 'UPDATE'), false, '125.1 : pas de update de table entière (seulement deux colonnes)');
  perform pg_temp.egal(has_column_privilege('porte', 'public.previsionnel_reperes', 'archive_le', 'UPDATE'), true, '125.1 : archive_le modifiable');
  perform pg_temp.egal(has_column_privilege('porte', 'public.previsionnel_reperes', 'x', 'UPDATE'), false, '125.1 : x non modifiable');
  perform pg_temp.egal(has_function_privilege('porte', 'public.previsionnel_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), true, '125.1 : la porte exécute la fonction');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.previsionnel_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '125.1 : pas les robots');
end $$;

-- 125.2 et 125.3
set role porte;
select set_config('app.par_ou', 'ecran', false);
create temp table essai_125 as select (select id from public.previsionnel_documents where nom = 'bulletin-125.pdf') as doc_b,
  (select id from public.previsionnel_documents where nom = 'balance-125.pdf') as doc_c,
  (select id from public.previsionnel_valeurs_lues limit 1) as vl;
grant select on essai_125 to public;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_125;
  v_j := public.previsionnel_noter_reperes(v.doc_b, jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', v.vl, 'page', 1, 'x', 0.5, 'y', 0.15, 'largeur', 0.05, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 1, '125.2 : un repère de bulletin rangé');
  perform pg_temp.egal((v_j ->> 'archives')::int, 0, '125.2 : rien archivé');
  -- identique : rien d'écrit
  v_j := public.previsionnel_noter_reperes(v.doc_b, jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', v.vl, 'page', 1, 'x', 0.5, 'y', 0.15, 'largeur', 0.05, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '125.2 : un repère identique est ignoré');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 1, '125.2 : toujours un seul repère');
  -- différent : l'ancien est archivé, le nouveau actif
  v_j := public.previsionnel_noter_reperes(v.doc_b, jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', v.vl, 'page', 2, 'x', 0.4, 'y', 0.2, 'largeur', 0.05, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '125.2 : un repère différent archive l''ancien');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes where archive_le is null), 1, '125.2 : un seul actif');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes where archive_le is not null and archive_par is not null), 1, '125.2 : l''ancien est archivé (qui et quand)');
  -- une balance : débit et crédit d'un compte
  v_j := public.previsionnel_noter_reperes(v.doc_c, jsonb_build_array(
    jsonb_build_object('nature', 'debit', 'cle', '601000', 'page', 1, 'x', 0.55, 'y', 0.06, 'largeur', 0.05, 'hauteur', 0.01),
    jsonb_build_object('nature', 'credit', 'cle', '601000', 'page', 1, 'x', 0.7, 'y', 0.06, 'largeur', 0.05, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 2, '125.2 : débit et crédit d''un compte rangés');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes where archive_le is null), 3, '125.2 : trois repères actifs');
end $$;
-- Un bulletin relu : une NOUVELLE valeur lue du même document ; l'ancien repère (de l'ancienne valeur lue) est archivé, le nouveau actif.
do $$
declare v record; v_nouv uuid; v_j jsonb;
begin
  select * into v from essai_125;
  v_nouv := (public.previsionnel_ajouter_valeur_lue((select ligne_id from public.previsionnel_valeurs_lues where id = v.vl), 3, 2700, v.doc_b, 'code', null, null, null, null, null, null, null) ->> 'valeur_lue_id')::uuid;
  v_j := public.previsionnel_noter_reperes(v.doc_b, jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', v_nouv, 'page', 2, 'x', 0.4, 'y', 0.2, 'largeur', 0.05, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '125.2 : bulletin relu : l''ancien repère (ancienne valeur lue) est archivé');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes where document_id = v.doc_b and nature = 'brut' and archive_le is null), 1, '125.2 : un seul repère actif pour le brut');
  update public.previsionnel_reperes set archive_le = now() where document_id = v.doc_b and nature = 'brut' and archive_le is null;   -- on remet l'état d'avant pour la suite
  v_j := public.previsionnel_noter_reperes(v.doc_b, jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', v.vl, 'page', 2, 'x', 0.4, 'y', 0.2, 'largeur', 0.05, 'hauteur', 0.01)));
end $$;
-- une valeur lue d'un autre document : refusée ; un document inconnu ; des repères qui ne sont pas un tableau
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', (select vl from essai_125), 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'valeur_lue_autre_document');
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes(gen_random_uuid(), '[]'::jsonb)$q$, 'document_introuvable');
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), '{}'::jsonb)$q$, 'reperes_invalides');
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), jsonb_build_array(jsonb_build_object('nature', 'inconnue', 'cle', '601000', 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
-- 125.3 : contrôles directs
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '601001', 'page', 1, 'x', 0.95, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'MESSAGE:previsionnel_reperes_dans_la_page');   -- x + largeur > 1
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '601001', 'page', 1, 'x', 0.1, 'y', 0.95, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'MESSAGE:previsionnel_reperes_dans_la_page');   -- y + hauteur > 1
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '601001', 'page', 0, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);   -- page 0
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '401000', 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);   -- compte hors classes 6 et 7
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_c from essai_125), jsonb_build_array(jsonb_build_object('nature', 'brut', 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);   -- un brut sans valeur lue
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '601000', 'valeur_lue_id', (select vl from essai_125), 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, null);   -- un débit avec une valeur lue
-- un seul actif par chiffre : un second insert direct est refusé par l'index
select pg_temp.doit_echouer($q$insert into public.previsionnel_reperes (document_id, nature, cle, page, x, y, largeur, hauteur) values ((select doc_c from essai_125), 'debit', '601000', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);
-- clé étrangère inter-espaces : l'identifiant d'un document inexistant (ou d'un autre espace) est refusé
select pg_temp.doit_echouer($q$insert into public.previsionnel_reperes (document_id, nature, cle, page, x, y, largeur, hauteur) values (gen_random_uuid(), 'debit', '601002', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);

-- 125.4 : l'archivage est la seule modification
select pg_temp.doit_echouer($q$update public.previsionnel_reperes set x = 0.3 where archive_le is null$q$, null);   -- droit par colonnes
select pg_temp.doit_echouer($q$delete from public.previsionnel_reperes$q$, null);
do $$
declare v_id uuid;
begin
  select id into v_id from public.previsionnel_reperes where nature = 'credit' and archive_le is null;
  update public.previsionnel_reperes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_id;
  perform pg_temp.egal((select archive_le is not null from public.previsionnel_reperes where id = v_id), true, '125.4 : l''archivage est permis');
  begin
    update public.previsionnel_reperes set archive_le = null, archive_par = null where id = v_id;
    raise exception '125.4 : un désarchivage aurait dû être refusé';
  exception when others then
    if sqlerrm like '125.4%' then raise; end if;
  end;
  -- Un second archivage ne change pas la date (le socle garde la première, le déclencheur refuse le reste).
  declare v_date timestamptz := (select archive_le from public.previsionnel_reperes where id = v_id);
  begin
    update public.previsionnel_reperes set archive_le = now() + interval '1 day' where id = v_id;
    perform pg_temp.egal((select archive_le from public.previsionnel_reperes where id = v_id), v_date, '125.4 : la date du premier archivage est gardée');
  end;
end $$;
do $$
declare v_j jsonb; v_c uuid := (select doc_c from essai_125);
begin
  v_j := public.previsionnel_noter_reperes(v_c, '[]'::jsonb, true);
  perform pg_temp.egal((v_j ->> 'archives')::int, 1, '125.4 : « remplacer » archive les repères actifs du document (le crédit était déjà archivé)');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes where document_id = v_c and archive_le is null), 0, '125.4 : plus aucun actif sur la balance');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 6, '125.4 : rien n''est supprimé');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- 125.5 : cloisonnement
select pg_temp.entrer('espace-b', 'personne-b@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$ begin perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 0, '125.5 : l''espace B ne voit aucun repère'); end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), '[]'::jsonb)$q$, 'document_introuvable');   -- le document de A est introuvable pour B
select pg_temp.doit_echouer($q$insert into public.previsionnel_reperes (document_id, nature, cle, page, x, y, largeur, hauteur) values ((select doc_c from essai_125), 'debit', '601003', 1, 0.1, 0.1, 0.1, 0.1)$q$, null);
reset role;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
set role robot_reflets;
select pg_temp.doit_echouer($q$select count(*) from public.previsionnel_reperes$q$, null);
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), '[]'::jsonb)$q$, null);
reset role;
set role robot_courrier;
select pg_temp.doit_echouer($q$select count(*) from public.previsionnel_reperes$q$, null);
reset role;
set role porte;
select set_config('app.par_ou', 'n8n', false);   -- le bon rôle, la mauvaise voie
do $$ begin perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 0, '125.5 : la porte hors voie écran ne voit rien'); end $$;
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), '[]'::jsonb)$q$, 'voie_refusee');
select set_config('app.par_ou', 'assistant:claude', false);
select pg_temp.doit_echouer($q$select public.previsionnel_noter_reperes((select doc_b from essai_125), '[]'::jsonb)$q$, 'voie_refusee');
reset role;
select set_config('app.par_ou', '', false);
do $$ begin perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'previsionnel_reperes'), 0, '125.5 : journal_modifications ne contient aucune ligne des repères'); end $$;

-- 125.6 : retour arrière, rejeu
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
create temp table avant_revenir_125 as select (select count(*) from public.previsionnel_valeurs_lues) as n_vl, (select count(*) from public.previsionnel_soldes) as n_soldes, (select count(*) from public.previsionnel_documents) as n_docs;
\ir ../scripts/125-revenir.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(to_regclass('public.previsionnel_reperes') is null, true, '125.6 : la table est retirée');
  perform pg_temp.egal(to_regprocedure('public.previsionnel_noter_reperes(uuid, jsonb, boolean)') is null, true, '125.6 : la fonction est retirée');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'previsionnel_reperes' and archive_le is null), 0, '125.6 : plus de ligne ACTIVE au registre (archivées, jamais supprimées)');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'previsionnel_reperes'), (select count(*)::int from public.registre_tables where nom_table = 'previsionnel_reperes' and archive_le is not null), '125.6 : les lignes du registre sont gardées');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where objet = 'previsionnel_reperes' and archive_le is null) + (select count(*)::int from public.mode_emploi_champs where objet = 'previsionnel_reperes' and archive_le is null), 0, '125.6 : plus de ligne ACTIVE au mode d''emploi');
  perform pg_temp.egal((select n_vl || '|' || n_soldes || '|' || n_docs from avant_revenir_125), (select (select count(*) from public.previsionnel_valeurs_lues) || '|' || (select count(*) from public.previsionnel_soldes) || '|' || (select count(*) from public.previsionnel_documents)), '125.6 : aucune autre table n''a changé');
end $$;
\ir ../migrations/125_previsionnel_reperes.sql
\ir ../migrations/125_previsionnel_reperes.sql
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.previsionnel_reperes), 0, '125.6 : rejouée, la table est revenue vide');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'previsionnel_reperes' and archive_le is null), 1, '125.6 : rejouée, de nouveau active au registre');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where objet = 'previsionnel_reperes' and archive_le is null), 1, '125.6 : rejouée, de nouveau active au mode d''emploi (objet)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'previsionnel_reperes' and archive_le is null), (select count(*)::int from pg_attribute a where a.attrelid = 'public.previsionnel_reperes'::regclass and a.attnum > 0 and not a.attisdropped), '125.6 : rejouée, les champs sont de nouveau actifs');
  perform pg_temp.egal((public.previsionnel_noter_reperes((select doc_b from essai_125), jsonb_build_array(jsonb_build_object('nature', 'brut', 'valeur_lue_id', (select vl from essai_125), 'page', 1, 'x', 0.5, 'y', 0.15, 'largeur', 0.05, 'hauteur', 0.01))) ->> 'notes')::int, 1, '125.6 : rejouée, la fonction marche');
end $$;
reset role;
select set_config('app.par_ou', '', false);
