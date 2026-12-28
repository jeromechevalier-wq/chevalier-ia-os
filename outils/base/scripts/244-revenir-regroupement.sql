-- 244 : DÉFAIT les regroupements d'un espace (tous, ou un seul). Compte propriétaire, avec l'accord du propriétaire et une sauvegarde avant.
--   psql -X -1 -v ON_ERROR_STOP=1 -v espace=<espace> -f outils/base/scripts/244-revenir-regroupement.sql                  (tous les groupes)
--   psql ... -v groupe=<identifiant du groupe>                                                                            (un seul)
--   psql ... -v forcer=true                                                                                               (même si une décision a été prise depuis)
-- Rien n'est forcé par défaut : une ligne n'est rendue que si son lien est toujours celui posé par le regroupement. Le résultat liste ce qui a été laissé et pourquoi.
\if :{?groupe}
\else
  \set groupe ''
\endif
\if :{?forcer}
\else
  \set forcer false
\endif
select set_config('app.espace_id', :'espace', false), set_config('app.utilisateur', 'migration', false), set_config('app.par_ou', 'migration', false);
select jsonb_pretty(public.defaire_regroupement_fiches(nullif(:'groupe', '')::uuid, 'migration', :'forcer'::boolean)) as resultat;
select set_config('app.utilisateur', '', false), set_config('app.par_ou', '', false);
