-- 247 : amène sur la fiche d'UNE règle les lignes déjà reliées ailleurs. Compte propriétaire, avec l'accord du propriétaire, l'essai à blanc montré et une sauvegarde avant.
--   psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace> -v regle=<identifiant de la règle> -f outils/base/scripts/247-regrouper.sql
select set_config('app.espace_id', :'espace', false), set_config('app.utilisateur', 'migration', false), set_config('app.par_ou', 'migration', false);
select jsonb_pretty(public.regrouper_par_regle(:'regle', 'migration')) as resultat;
select set_config('app.utilisateur', '', false), set_config('app.par_ou', '', false);
