-- 86 : l'origine de la lecture d'une balance PDF (migration 086). Données INVENTÉES seulement.
--   86.1  la porte (voie écran) pose les comptes lus par l'IA et le modèle sur un document ; la valeur lue peut porter « ia » et le modèle ;
--   86.2  une liste de comptes hors classes 6 et 7 (un compte de tiers, une phrase) est refusée ;
--   86.3  un autre rôle ne voit rien de ces colonnes ; chaque colonne est au mode d'emploi ;
--   86.4  les comptes NON LUS se posent comme les comptes lus (comptes de classes 6 et 7 d'au moins 3 chiffres) ;
--   86.5  le retour arrière (scripts/086-revenir.sql) ne retire ni colonne ni valeur, et la migration se rejoue.
\ir aides.inc

select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_d uuid; v_l uuid; v_s uuid;
begin
  perform public.previsionnel_ajouter_fichier(2031, 'prevision-2031.xlsx', md5('f86') || md5('86'), 'previsionnel/2031/fichier-1', 4096, 0);
  perform public.previsionnel_ajouter_rubrique(2031, 'charges86', 'Charges', 'autre', 1);
  perform public.previsionnel_ajouter_ligne(2031, 'achats86', 'charges86', 'Achats 1', '601000', false, 1);
  v_d := (public.previsionnel_ajouter_document('balance', 'balance-86.pdf', md5('b86') || md5('86b'), 'previsionnel/2031/balance-86', 'application/pdf', date '2031-03-01') ->> 'document_id')::uuid;
  v_s := (public.previsionnel_ajouter_solde(v_d, '601000', 1000, 0) ->> 'solde_id')::uuid;
  v_l := (select id from public.previsionnel_lignes where cle = 'achats86');
  -- 86.1
  update public.previsionnel_documents set comptes_lus_par_ia = array['601000'], modele_lecture = 'modele-essai' where id = v_d;
  perform pg_temp.egal((select comptes_lus_par_ia from public.previsionnel_documents where id = v_d), array['601000'], '86.1 : les comptes lus par l''IA sont gardés');
  perform pg_temp.egal((select modele_lecture from public.previsionnel_documents where id = v_d), 'modele-essai', '86.1 : le modèle est gardé');
  perform public.previsionnel_ajouter_valeur_lue(v_l, 3, 1000, v_d, 'ia', 'modele-essai', null, null, null, v_s, null, array['601000']);
  perform pg_temp.egal((select lecteur || '/' || modele from public.previsionnel_valeurs_lues where document_id = v_d), 'ia/modele-essai', '86.1 : la valeur lue garde son origine');
  -- 86.4
  update public.previsionnel_documents set comptes_non_lus = array['601010', '702000'] where id = v_d;
  perform pg_temp.egal((select comptes_non_lus from public.previsionnel_documents where id = v_d), array['601010', '702000'], '86.4 : les comptes non lus sont gardés');
end $$;
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_non_lus = array['60'] where nom = 'balance-86.pdf'$q$, null);   -- moins de 3 chiffres
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_lus_par_ia = array['60'] where nom = 'balance-86.pdf'$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_non_lus = array['401000'] where nom = 'balance-86.pdf'$q$, null);   -- tiers
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_non_lus = array[]::text[] where nom = 'balance-86.pdf'$q$, null);
-- 86.2
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_lus_par_ia = array['401000'] where nom = 'balance-86.pdf'$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_lus_par_ia = array['Dupont Jean'] where nom = 'balance-86.pdf'$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_lus_par_ia = array[]::text[] where nom = 'balance-86.pdf'$q$, null);
select pg_temp.doit_echouer($q$update public.previsionnel_documents set modele_lecture = repeat('x', 101) where nom = 'balance-86.pdf'$q$, null);
reset role;
select set_config('app.par_ou', '', false);
-- 86.3
select public.preparer_espace('espace-a');
select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet = 'previsionnel_documents' and c.champ in ('comptes_lus_par_ia', 'modele_lecture', 'comptes_non_lus')), 3, '86.3 : les trois colonnes sont au mode d''emploi');
end $$;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
select pg_temp.doit_echouer($q$select comptes_lus_par_ia, comptes_non_lus, modele_lecture from public.previsionnel_documents$q$, null);   -- un autre rôle : refusé
reset role;
-- 86.5 : le retour arrière ne retire rien ; la migration se rejoue
-- Les lignes se lisent et s'essaient par la porte (voie écran) : comme sur Cloud SQL, le compte d'administration n'est pas superutilisateur et la sécurité par ligne
-- forcée de previsionnel_documents ne lui montre rien (86.5 lisait NULL en --comme-cloudsql, et l'« update » refusé ne touchait aucune ligne au lieu d'être refusé).
\ir ../scripts/086-revenir.sql
select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$
begin
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_name = 'previsionnel_documents' and column_name in ('comptes_lus_par_ia', 'modele_lecture', 'comptes_non_lus')), 3, '86.5 : les colonnes sont gardées');
  perform pg_temp.egal((select comptes_non_lus from public.previsionnel_documents where nom = 'balance-86.pdf'), array['601010', '702000'], '86.5 : les valeurs sont gardées');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.previsionnel_documents'::regclass and conname = 'previsionnel_documents_comptes_non_lus'), 0, '86.5 : le retour arrière a bien retiré la contrainte');
end $$;
reset role;
select set_config('app.par_ou', '', false);
\ir ../migrations/086_previsionnel_balance_pdf.sql
select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
do $$ begin perform pg_temp.egal((select count(*)::int from public.previsionnel_documents where nom = 'balance-86.pdf'), 1, '86.5 : préparation : la porte voit le document'); end $$;
select pg_temp.doit_echouer($q$update public.previsionnel_documents set comptes_non_lus = array['60'] where nom = 'balance-86.pdf'$q$, 'MESSAGE:previsionnel_documents_comptes_non_lus');   -- les contraintes sont revenues
reset role;
select set_config('app.par_ou', '', false);
