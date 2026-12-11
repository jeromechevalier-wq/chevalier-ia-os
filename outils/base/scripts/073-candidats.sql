-- LECTURE SEULE, à jouer AVANT (ou après) la migration 073. Deux listes.
-- Poser d'abord l'espace : select set_config('app.espace_id', '<espace>', false);
--
-- LISTE 1 : tous les codes d'un ou deux chiffres, et les autres codes courts (3 caractères au plus) portés par au moins 3 désignations.
--   « sera réparti »                 : l'installation de 073 sépare les produits. À REGARDER : si c'est un seul produit dont la désignation bouge
--                                      (n° de bon, date, chantier), le protéger avant avec la colonne « pour_le_garder » (set app.vraies_references = '…') ;
--   « laissé tel quel : décisions »  : rien ne bouge, des décisions ont été prises dessus (voir la liste 2) ;
--   « garde sa référence »           : moins de 3 désignations, rien ne bouge ; mais ensuite toute désignation autre que le nom de l'article,
--                                      nouvelle OU déjà connue (la 2e), aura son propre article. Si c'est le même produit : le protéger aussi ;
--   (colonne « jumeau » : un article sans référence de même nom et unité existe déjà ; toutes les lignes le rejoindraient)
--   « à la main »                    : rien d'automatique (lettres, 3 caractères).
with c as (
  select a.id, a.fournisseur_id, f.nom as fournisseur, a.reference_normalisee as code, a.designation,
         count(distinct l.designation_normalisee) as designations, count(*) as lignes,
         count(*) filter (where l.designation_normalisee is distinct from a.designation_normalisee or l.unite_normalisee is distinct from a.unite_normalisee) as autres,
         exists (select 1 from public.articles_fournisseur j where j.fournisseur_id = a.fournisseur_id and j.reference_normalisee is null
                    and j.designation_normalisee = a.designation_normalisee and j.unite_normalisee = a.unite_normalisee) as jumeau,
         (select count(*) from public.decisions_hausses d where d.article_fournisseur_id = a.id) as decisions,
         (select count(*) from public.contestations x where x.article_fournisseur_id = a.id) as contestations,
         exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id) as rapproche,
         (array_agg(distinct l.designation))[1:5] as exemples
    from public.articles_fournisseur a
    join public.lignes_facture l on l.article_fournisseur_id = a.id
    join public.fournisseurs f on f.id = a.fournisseur_id
   where char_length(a.reference_normalisee) <= 3
     and to_jsonb(a) ->> 'code_fourre_tout' is null   -- les deux colonnes n'existent pas avant 073
     and to_jsonb(a) ->> 'vraie_reference' is null
   group by a.id, f.nom, a.fournisseur_id, a.reference_normalisee, a.designation
)
select case when code !~ '^[0-9]{1,2}$' then 'à la main'
            when decisions + contestations > 0 then 'laissé tel quel : décisions'
            when designations >= 3 then 'sera réparti'
            else 'garde sa référence' end as traitement,
       fournisseur, code, designation as nom_de_l_article, designations, lignes,
       case when jumeau then lignes else autres end as lignes_a_deplacer_au_plus, jumeau,
       decisions, contestations, rapproche, exemples,
       fournisseur_id || ':' || code as pour_le_garder
  from c
 where code ~ '^[0-9]{1,2}$' or designations >= 3
 order by traitement, designations desc, fournisseur, code;

-- LISTE 2 : les décisions prises sur ces codes courts, à côté des désignations réellement achetées sous le code (pour juger de quel produit elles parlent).
select f.nom as fournisseur, a.reference_normalisee as code, a.designation as nom_de_l_article,
       d.decision, d.prix_decision, d.date_vue, d.archive_le is null as en_cours,
       (select string_agg(distinct l.designation || ' : ' || round(l.montant_ht / nullif(l.quantite, 0), 2), ' ; ')
          from public.lignes_facture l where l.article_fournisseur_id = a.id) as achats_sous_ce_code
  from public.decisions_hausses d
  join public.articles_fournisseur a on a.id = d.article_fournisseur_id
  join public.fournisseurs f on f.id = a.fournisseur_id
 where char_length(a.reference_normalisee) <= 3
 order by fournisseur, code, d.date_vue;
