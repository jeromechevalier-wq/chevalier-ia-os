-- 86 : l'origine de la lecture d'une balance PDF (migration 086). Données INVENTÉES seulement.
--   86.1  la porte (voie écran) pose les comptes lus par l'IA et le modèle sur un document ; la valeur lue peut porter « ia » et le modèle ;
--   86.2  une liste de comptes hors classes 6 et 7 (un compte de tiers, une phrase) est refusée ;
--   86.3  un autre rôle ne voit rien de ces colonnes ; chaque colonne est au mode d'emploi.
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
end $$;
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
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = 'espace-a' and c.objet = 'previsionnel_documents' and c.champ in ('comptes_lus_par_ia', 'modele_lecture')), 2, '86.3 : les deux colonnes sont au mode d''emploi');
end $$;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'alice-86@exemple.test');
select pg_temp.doit_echouer($q$select comptes_lus_par_ia, modele_lecture from public.previsionnel_documents$q$, null);   -- un autre rôle : refusé
reset role;
