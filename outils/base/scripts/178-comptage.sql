-- 178 : À LIRE AVANT ET APRÈS L'INSTALLATION (lecture seule, un espace à la fois). Les nombres ne changent pas ; aucune étoile n'est automatique après l'installation.
select n.case_code, n.mode_ia, count(*) as liens from public.noms_chantiers_lus n where n.archive_le is null group by 1, 2 order by 1, 2;
select count(*) as verdicts from public.choix_ia_verdicts;
select count(*) as reponses_posees_par_l_automatique from public.affectations_achats a where a.cree_par = 'robot:regles';
-- Les fournisseurs réglés « sans IA » pour le chantier ou l'agence : ils repassent en « manuel », les propositions reviennent chez eux.
select r.case_code, count(*) as fournisseurs_sans_ia
  from (select distinct on (x.case_code, x.cible_cle) x.case_code, x.cible_cle, x.mode from public.reglages_ia x
         where x.module = 'achatsfactures' and x.cible_type = 'fournisseur' and x.case_code in ('chantier', 'agence') order by x.case_code, x.cible_cle, x.ordre desc) r
 where r.mode = 'sans_ia' group by r.case_code order by r.case_code;
