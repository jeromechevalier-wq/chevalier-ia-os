-- 169 : COMPTAGE (pas une migration ; lecture seule ; un espace à la fois : poser app.espace_id avant). À jouer AVANT et APRÈS 169 : mêmes nombres (rien n'est écrit).
--   articles_concernes : articles dont la date plancher va apparaître ou reculer vers aujourd'hui, à cause d'une négociation terminée sans carnet arrêté ;
--   negociations_trop_tot : négociations en cours, pas terminées, réglées avant ce plancher : leur avoir peut compter des achats déjà négociés. 169 ne les change pas (la date a pu
--   être tapée exprès) : une personne décide.
with fins as materialized (
  select d.id as decision_id, d.article_fournisseur_id, public.carnets_date_arret(d.id) as fin
    from public.decisions_hausses d
   where d.espace_id = public.espace_courant() and d.decision = 'a_negocier'
     and not exists (select 1 from public.carnets_hausses c where c.espace_id = d.espace_id and c.decision_id = d.id and c.sorte = 'negociation' and c.date_arret is not null)
), sans_carnet as materialized (
  select f.article_fournisseur_id, max(f.fin) + 1 as plancher from fins f where f.fin is not null group by f.article_fournisseur_id
), avec_carnet as materialized (
  select c.article_fournisseur_id, max(c.date_arret) + 1 as plancher from public.carnets_hausses c
   where c.espace_id = public.espace_courant() and c.sorte = 'negociation' and c.date_arret is not null group by c.article_fournisseur_id
)
select (select count(*) from sans_carnet s left join avec_carnet a using (article_fournisseur_id) where a.plancher is null or s.plancher > a.plancher) as articles_concernes,
       (select count(*) from public.negociations_references n
          join public.decisions_hausses d on d.id = n.decision_id and d.espace_id = n.espace_id and d.archive_le is null
          join sans_carnet s on s.article_fournisseur_id = d.article_fournisseur_id
         where n.espace_id = public.espace_courant() and n.archive_le is null and n.date_reference < s.plancher and public.carnets_date_arret(d.id) is null) as negociations_trop_tot
-- Le test 169 range les deux nombres (variable comptage169) ; à la main, ils s'affichent.
\if :{?comptage169}
\gset c169_
\else
;
\endif
