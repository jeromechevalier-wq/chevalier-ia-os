-- 147-comptage : AVANT l'installation de 147 dans un espace, combien de lignes et d'articles portent une unité « pie », « uni » ou « kil » (après nettoyage :
-- casse, accents, points et espaces ignorés, comme normaliser_unite), combien sont liés à un article, et les COLLISIONS prévues (articles sans référence qui
-- deviendraient jumeaux). LECTURE SEULE (transaction en lecture seule, annulée). Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres.
-- À jouer par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE (la sécurité par ligne forcée ne montre que l'espace posé) :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/147-comptage.sql
-- Après l'installation : la partie 1 doit donner les mêmes nombres de lignes (147 n'écrit aucune valeur), et « unite_normalisee » vaut u ou kg pour ces lignes.
do $$ begin
  if public.espace_courant() is null then
    raise exception '147-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
-- La clé comparée par normaliser_unite (casse, accents, points et espaces retirés) est écrite dans chaque requête.
-- 1. Les lignes lues (en cours et archivées), par valeur, et combien sont liées à un article (lien en cours).
select 'lignes_facture_lues' as quoi, k.cle, count(*) as lignes, count(*) filter (where l.archive_le is null) as en_cours,
       count(*) filter (where l.archive_le is null and exists (select 1 from public.lignes_facture_articles x where x.espace_id = l.espace_id and x.ligne_id = l.id and x.archive_le is null)) as en_cours_liees
  from public.lignes_facture_lues l
  cross join lateral (select replace(public.normaliser_texte(replace(replace(coalesce(l.unite, ''), '²', '2'), '³', '3')), ' ', '') as cle) k
 where l.espace_id = public.espace_courant() and k.cle in ('pie', 'uni', 'kil')
 group by k.cle
union all
-- 2. Les lignes corrigées à la main dont l'unité corrigée est l'une des trois.
select 'lignes_facture_corrigees', k.cle, count(*), count(*) filter (where c.archive_le is null), null
  from public.lignes_facture_corrigees c
  cross join lateral (select replace(public.normaliser_texte(replace(replace(coalesce(c.unite, ''), '²', '2'), '³', '3')), ' ', '') as cle) k
 where c.espace_id = public.espace_courant() and k.cle in ('pie', 'uni', 'kil')
 group by k.cle
union all
-- 3. Les articles fournisseur, par valeur ; « en_cours_liees » = ceux qui ont au moins une ligne liée en cours.
select 'articles_fournisseur', k.cle, count(*), count(*) filter (where a.archive_le is null),
       count(*) filter (where exists (select 1 from public.lignes_facture_articles x where x.espace_id = a.espace_id and x.article_fournisseur_id = a.id and x.archive_le is null))
  from public.articles_fournisseur a
  cross join lateral (select replace(public.normaliser_texte(replace(replace(coalesce(a.unite, ''), '²', '2'), '³', '3')), ' ', '') as cle) k
 where a.espace_id = public.espace_courant() and k.cle in ('pie', 'uni', 'kil')
 group by k.cle
order by 1, 2;
-- 4. Les collisions prévues : groupes d'articles SANS référence qui auraient la même (fournisseur, désignation normalisée, unité normalisée par 147). 0 attendu.
select 'collisions_prevues' as quoi, count(*) as groupes, coalesce(sum(n), 0) as articles
  from (select count(*) as n
          from public.articles_fournisseur a
          cross join lateral (select replace(public.normaliser_texte(replace(replace(coalesce(a.unite, ''), '²', '2'), '³', '3')), ' ', '') as cle) k
         where a.espace_id = public.espace_courant() and a.reference_normalisee is null
         group by a.fournisseur_id, a.designation_normalisee,
                  case when k.cle in ('pie', 'uni') then 'u' when k.cle = 'kil' then 'kg' else a.unite_normalisee end
        having count(*) > 1) g;
rollback;
