-- 149-comptage : les COMPTAGES avant / après l'installation de 149 dans un espace (règle du 15/12 : comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro. Dans psql, pour chaque espace :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/149-comptage.sql
-- Le script s'arrête si aucun espace n'est posé.
-- 149 n'écrit AUCUNE ligne : tous les nombres doivent être identiques avant et après. Plus tard (PR AD3, passe du robot des règles), seules les lignes de propositions_ia
-- (case agence, avec une raison) s'ajoutent : les décisions, les statuts et les agences des factures restent IDENTIQUES.
-- Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres.
do $$ begin
  if public.espace_courant() is null then
    raise exception '149-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_identite avec agence', count(*) from public.factures_identite where etablissement_id is not null
union all select 'factures_decisions', count(*) from public.factures_decisions
union all select 'factures a_valider', count(*) from public.factures where statut = 'a_valider'
union all select 'factures acceptee', count(*) from public.factures where statut = 'acceptee'
union all select 'factures refusee', count(*) from public.factures where statut = 'refusee'
union all select 'etablissements_fournisseur', count(*) from public.etablissements_fournisseur
union all select 'validations_ia', count(*) from public.validations_ia
union all select 'propositions_ia', count(*) from public.propositions_ia
union all select 'propositions_ia (case agence)', count(*) from public.propositions_ia where case_code = 'agence'
order by 1;
-- Une empreinte des agences des factures (identifiant de la facture et de son agence, mêlés) : identique avant / après ; seul le résultat du hachage sort.
select 'empreinte agences des factures' as quoi, md5(coalesce(string_agg(id::text || ':' || coalesce(etablissement_id::text, '-'), ',' order by id), '')) as valeur
  from public.factures_identite;
-- Après l'installation seulement : les propositions d'agence par raison (toutes vides tant que la PR AD3 n'a pas tourné), et les agences avec un code postal (0 attendu).
do $$ begin
  if exists (select 1 from pg_attribute where attrelid = 'public.propositions_ia'::regclass and attname = 'raison' and not attisdropped) then
    raise notice '149 installée : voir les deux requêtes suivantes';
  else
    raise notice 'avant 149 : pas de colonne raison ni de code postal';
  end if;
end $$;
select coalesce(p ->> 'raison', '(sans raison)') as raison, count(*) as nombre
  from (select to_jsonb(x) as p from public.propositions_ia x where x.case_code = 'agence') t group by 1 order by 1;
select 'agences avec code postal' as quoi, count(*) filter (where (to_jsonb(e) ->> 'code_postal') is not null) as nombre from public.etablissements_fournisseur e;
rollback;
