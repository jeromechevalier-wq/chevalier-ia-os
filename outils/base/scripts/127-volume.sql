-- 127-volume.sql : la MESURE de la table des repères des factures (pas une migration). LECTURE SEULE, UN PASSAGE PAR ESPACE qui a le module Achats, APRÈS 127 et après un rattrapage :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/127-volume.sql
-- La sécurité par ligne est forcée : sans espace posé, la table paraît vide. Il rend des NOMBRES seulement : repères actifs, archivés, factures qui en ont, lignes lues actives avec un cadre,
-- taille de la table et de son journal. Aucun montant, aucun nom, aucune référence. Rien n'est écrit.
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
    raise exception '127-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
end $$;
select (count(*) filter (where archive_le is null))::integer as reperes_actifs,
       (count(*) filter (where archive_le is not null))::integer as reperes_archives,
       (count(distinct facture_id) filter (where archive_le is null))::integer as factures_avec_reperes,
       (count(*) filter (where archive_le is null and nature = 'ligne'))::integer as reperes_de_lignes,
       (count(*) filter (where archive_le is null and nature = 'bl'))::integer as reperes_de_bl,
       (count(*) filter (where archive_le is null and nature = 'chantier'))::integer as reperes_de_chantier,
       pg_total_relation_size('public.factures_reperes') as octets_toute_la_table_tous_espaces
  from public.factures_reperes;
select (select count(*) from public.lignes_facture_lues where archive_le is null)::integer as lignes_lues_actives,
       (select count(distinct r.ligne_id) from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id and l.archive_le is null
         where r.archive_le is null and r.nature = 'ligne')::integer as lignes_avec_cadre,
       (select count(*) from public.journal_modifications where table_nom = 'factures_reperes')::integer as lignes_de_journal;
rollback;
