-- LECTURE SEULE. Les codes courts (3 caractères au plus) portés par au moins 3 désignations différentes : des CANDIDATS à écarter avec
-- ecarter_code_fourre_tout (073), à regarder un par un. Une désignation qui ne change que par une date ou un chantier n'est PAS un fourre-tout.
-- Poser d'abord l'espace : select set_config('app.espace_id', '<espace>', false);
select f.nom as fournisseur, a.fournisseur_id, a.reference_normalisee as code,
       count(distinct l.designation_normalisee) as designations, count(*) as lignes,
       (array_agg(distinct l.designation))[1:5] as exemples
  from public.articles_fournisseur a
  join public.lignes_facture l on l.article_fournisseur_id = a.id
  join public.fournisseurs f on f.id = a.fournisseur_id
 where char_length(a.reference_normalisee) <= 3 and a.code_fourre_tout is null
 group by f.nom, a.fournisseur_id, a.reference_normalisee
having count(distinct l.designation_normalisee) >= 3
 order by designations desc, fournisseur, code;
