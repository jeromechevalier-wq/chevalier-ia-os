-- 117-volume.sql : la MESURE avant l'installation de 117 (pas une migration). LECTURE SEULE, à jouer AVANT 117, UN PASSAGE PAR ESPACE qui a des factures.
-- La sécurité par ligne est forcée : sans espace posé, les vues ne rendent rien et la mesure dirait « 0 » à tort. Le script pose donc l'espace donné en variable, dans SA
-- transaction (lecture seule, annulée à la fin), et refuse de tourner sans lui :
--   psql -X -v ON_ERROR_STOP=1 -v espace=<espace> -v porte=1 -d <base> -f outils/base/scripts/117-volume.sql
-- « -v porte=1 » (conseillé) : la mesure se fait sous le rôle porte, comme le vrai service ; sans lui, sous le compte qui joue le script.
-- Il rend des NOMBRES seulement : les factures au total, les factures archivées (celles que 117 désarchive), et parmi elles les acceptées, les refusées et les « à valider »
-- (ce dernier cas ne devrait pas exister). Aucun nom, aucun numéro de facture, aucun montant. Rien n'est écrit.
\set ON_ERROR_STOP on
begin transaction read only;
\if :{?porte}
set local role porte;
\endif
\if :{?espace}
select set_config('app.espace_id', :'espace', true) as espace_pose;
\endif
do $$
begin
  if public.espace_courant() is null then
    raise exception '117-volume : aucun espace posé (relancer avec -v espace=<espace>)';
  end if;
end $$;
select count(*)::integer as factures_au_total,
       (count(*) filter (where i.archive_le is not null))::integer as archivees_a_desarchiver,
       (count(*) filter (where i.archive_le is not null and public.statut_de_facture(i.id) = 'acceptee'))::integer as dont_acceptees,
       (count(*) filter (where i.archive_le is not null and public.statut_de_facture(i.id) = 'refusee'))::integer as dont_refusees,
       (count(*) filter (where i.archive_le is not null and public.statut_de_facture(i.id) = 'a_valider'))::integer as dont_a_valider
  from public.factures_identite i;
rollback;
