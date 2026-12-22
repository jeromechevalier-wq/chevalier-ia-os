-- 152-comptage : les COMPTAGES avant / après l'installation de 152 dans un espace (règle du 15/12 : comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro. Dans psql, pour chaque espace :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/152-comptage.sql
-- Le script s'arrête si aucun espace n'est posé.
-- 152 n'écrit AUCUNE ligne : tous les nombres sont identiques juste avant et juste après l'installation. Ensuite, la passe de la routine (functions/src/base/agence-depot.js) AJOUTE
-- des lignes de propositions_ia (case agence, avec une raison) : SEULES ces lignes changent. Les factures, leurs décisions, leurs agences (empreinte) et les agences restent IDENTIQUES.
-- Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres et une empreinte.
do $$ begin
  if public.espace_courant() is null then
    raise exception '152-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select to_regprocedure('public.agence_depot_suite()') is not null as agence_depot_suite_installee,
       to_regclass('public.factures_agence_trouvee') is not null as vue_agence_trouvee_installee;
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_identite avec une agence', count(*) from public.factures_identite where etablissement_id is not null
union all select 'factures_decisions', count(*) from public.factures_decisions
union all select 'factures a_valider', count(*) from public.factures where statut = 'a_valider'
union all select 'factures acceptee', count(*) from public.factures where statut = 'acceptee'
union all select 'factures refusee', count(*) from public.factures where statut = 'refusee'
union all select 'etablissements_fournisseur', count(*) from public.etablissements_fournisseur
union all select 'propositions_ia', count(*) from public.propositions_ia
union all select 'propositions_ia case agence', count(*) from public.propositions_ia where case_code = 'agence'
union all select 'validations_ia', count(*) from public.validations_ia
order by 1;
-- Les lignes de la case agence PAR RAISON (sans raison : les cases posées à l'arrivée) : seul endroit qui grandit après l'installation (la passe).
select coalesce(raison, '(sans raison)') as raison, count(*) as nombre from public.propositions_ia where case_code = 'agence' group by 1 order by 1;
-- Empreintes : l'agence de chaque facture et ses décisions (identiques avant / après, et après chaque passage de la passe) ; seul le résultat du hachage sort.
select 'empreinte agences des factures' as quoi, md5(coalesce(string_agg(id::text || ':' || coalesce(etablissement_id::text, '-'), ',' order by id), '')) as valeur from public.factures_identite
union all select 'empreinte décisions', md5(coalesce(string_agg(id::text || ':' || decision, ',' order by id), '')) from public.factures_decisions
union all select 'empreinte agences', md5(coalesce(string_agg(id::text || ':' || actif::text || ':' || coalesce(fusionne_dans::text, '-'), ',' order by id), '')) from public.etablissements_fournisseur;
rollback;
