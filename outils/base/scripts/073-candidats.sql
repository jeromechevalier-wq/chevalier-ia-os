-- LECTURE SEULE, à jouer AVANT (ou après) la migration 073. Les codes courts (3 caractères au plus) portés par au moins 3 désignations différentes.
--   « automatique » : un ou deux chiffres, l'installation de 073 les répartit ;
--   « à la main »   : à regarder un par un, puis ecarter_code_fourre_tout. Une désignation qui ne change que par un n° de bon, une date ou un chantier
--                     est UN SEUL produit : ne pas l'écarter.
-- Poser d'abord l'espace : select set_config('app.espace_id', '<espace>', false);
select case when a.reference_normalisee ~ '^[0-9]{1,2}$' then 'automatique' else 'à la main' end as traitement,
       f.nom as fournisseur, a.fournisseur_id, a.reference_normalisee as code,
       count(distinct l.designation_normalisee) as designations, count(*) as lignes,
       count(*) filter (where l.designation_normalisee is distinct from a.designation_normalisee or l.unite_normalisee is distinct from a.unite_normalisee) as lignes_a_deplacer_au_plus,
       (array_agg(distinct l.designation))[1:5] as exemples
  from public.articles_fournisseur a
  join public.lignes_facture l on l.article_fournisseur_id = a.id
  join public.fournisseurs f on f.id = a.fournisseur_id
 where char_length(a.reference_normalisee) <= 3
   and to_jsonb(a) ->> 'code_fourre_tout' is null   -- la colonne n'existe pas avant 073
 group by a.id, f.nom, a.fournisseur_id, a.reference_normalisee
having count(distinct l.designation_normalisee) >= 3
 order by traitement, designations desc, fournisseur, code;
