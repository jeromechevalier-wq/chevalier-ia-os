-- 244 : REGROUPE tous les groupes PROUVÉS d'un espace. Compte propriétaire. Jamais sans : l'essai à blanc montré (scripts/244-essai.sql), l'accord du propriétaire, une sauvegarde.
--   psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace> -f outils/base/scripts/244-regrouper.sql
-- Un seul groupe (« à regarder » compris), même transaction et même espace posé :
--   select public.regrouper_groupe_fiches('<fournisseur>', '<désignation normalisée>', '<unité normalisée>', 'migration');
select set_config('app.espace_id', :'espace', false), set_config('app.utilisateur', 'migration', false), set_config('app.par_ou', 'migration', false);
select public.regrouper_fiches_prouvees('migration') as resultat;
select set_config('app.utilisateur', '', false), set_config('app.par_ou', '', false);
