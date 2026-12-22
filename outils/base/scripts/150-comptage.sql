-- 150-comptage : les COMPTAGES avant / après l'installation de 150 dans un espace (règle du 15/12 : comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro. Dans psql, pour chaque espace :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/150-comptage.sql
-- Le script s'arrête si aucun espace n'est posé.
-- 150 n'écrit AUCUNE ligne : tous les nombres doivent être identiques avant et après. Plus tard (lancement de la relecture du dépôt, PR AD1b, essai d'abord), seuls s'ajoutent
-- des scans « relecture:depot », des coûts du workflow « relecture-depot » et des lignes de journal : les factures, les décisions et les lignes lues restent IDENTIQUES.
-- Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres.
do $$ begin
  if public.espace_courant() is null then
    raise exception '150-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select to_regprocedure('public.relecture_depot()') is not null as relecture_depot_installee;
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_decisions', count(*) from public.factures_decisions
union all select 'factures a_valider', count(*) from public.factures where statut = 'a_valider'
union all select 'factures acceptee', count(*) from public.factures where statut = 'acceptee'
union all select 'factures refusee', count(*) from public.factures where statut = 'refusee'
union all select 'factures_scans', count(*) from public.factures_scans
union all select 'factures_scans relecture:depot', count(*) from public.factures_scans where source_nom = 'relecture:depot'
union all select 'factures_scans avec la clé depot', count(*) from public.factures_scans where jsonb_typeof(extraction) = 'object' and extraction ? 'depot'
union all select 'lignes_facture_lues', count(*) from public.lignes_facture_lues
union all select 'couts_ia', count(*) from public.couts_ia
union all select 'couts_ia relecture-depot', count(*) from public.couts_ia where workflow = 'relecture-depot'
order by 1;
-- Une empreinte des scans (identifiant et rang, mêlés) : identique avant / après l'installation ; seul le résultat du hachage sort.
select 'empreinte scans' as quoi, md5(coalesce(string_agg(id::text || ':' || rang::text, ',' order by id), '')) as valeur from public.factures_scans;
rollback;
