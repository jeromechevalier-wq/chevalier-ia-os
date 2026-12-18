-- 125-volume.sql : la MESURE de la table des repères (pas une migration). LECTURE SEULE, UN PASSAGE PAR ESPACE qui a le module Prévisionnel, APRÈS 125 et après un rattrapage :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/125-volume.sql
-- La sécurité par ligne est forcée : sans espace posé, la table paraît vide. Il rend des NOMBRES seulement : repères actifs, archivés, documents qui en ont, taille de la table.
-- Aucun montant, aucun nom, aucun compte. Rien n'est écrit.
\set ON_ERROR_STOP on
begin transaction read only;
\if :{?porte}
set local role porte;
\endif
\if :{?espace}
select set_config('app.espace_id', :'espace', true) as espace_pose;
\endif
select set_config('app.par_ou', 'ecran', true) as par_ou_pose;
do $$
begin
  if public.espace_courant() is null then
    raise exception '125-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
end $$;
select (count(*) filter (where archive_le is null))::integer as reperes_actifs,
       (count(*) filter (where archive_le is not null))::integer as reperes_archives,
       count(distinct document_id)::integer as documents_avec_reperes,
       pg_total_relation_size('public.previsionnel_reperes') as octets_toute_la_table_tous_espaces
  from public.previsionnel_reperes;
rollback;
