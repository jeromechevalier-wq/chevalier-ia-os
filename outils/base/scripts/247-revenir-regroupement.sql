-- 247 : RETIRE une règle de fiche PUIS défait ses regroupements (eux seuls ; ceux de 244 restent). Compte propriétaire, avec l'accord du propriétaire et une sauvegarde avant.
--   psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace> -v regle=<identifiant de la règle> -f outils/base/scripts/247-revenir-regroupement.sql
--   psql ... -v forcer=true          (même si une décision a été prise depuis)
-- Rien n'est forcé par défaut : une ligne n'est rendue que si son lien est toujours celui posé par le regroupement. Le résultat liste ce qui a été laissé et pourquoi.
\if :{?forcer}
\else
  \set forcer false
\endif
select set_config('app.espace_id', :'espace', false), set_config('app.utilisateur', 'migration', false), set_config('app.par_ou', 'migration', false);
select public.retirer_regle_fiche(:'regle', 'migration') as regle_retiree;
select jsonb_pretty(public.defaire_regroupement_regle(:'regle', 'migration', :'forcer'::boolean)) as resultat;
select set_config('app.utilisateur', '', false), set_config('app.par_ou', '', false);
