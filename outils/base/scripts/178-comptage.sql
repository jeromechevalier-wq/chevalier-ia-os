-- 178 : À LIRE AVANT D'INSTALLER (lecture seule, un espace à la fois). Les fournisseurs réglés « sans IA » pour le chantier ou l'agence : chez eux, les propositions reviendront.
select r.case_code, count(*) as fournisseurs_sans_ia
  from (select distinct on (x.case_code, x.cible_cle) x.case_code, x.cible_cle, x.mode from public.reglages_ia x
         where x.module = 'achatsfactures' and x.cible_type = 'fournisseur' and x.case_code in ('chantier', 'agence') order by x.case_code, x.cible_cle, x.ordre desc) r
 where r.mode = 'sans_ia' group by r.case_code order by r.case_code;
