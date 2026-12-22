-- 159-comptage : les COMPTAGES avant / après l'installation de 159 dans un espace (comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, ESPACE PAR ESPACE (la sécurité par ligne est forcée ; sans espace, tout compterait zéro). Dans psql :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/159-comptage.sql
-- Le script s'arrête si aucun espace n'est posé.
-- 159 n'écrit AUCUNE ligne : tous les nombres et l'empreinte sont identiques avant et après. Plus tard, chaque SIREN complété par une personne fait passer UNE fiche de « sans » à « avec ».
-- Aucun nom, aucun SIREN ne sort : seulement des nombres et une empreinte.
do $$ begin
  if public.espace_courant() is null then
    raise exception '159-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select to_regprocedure('public.completer_siren_fournisseur(uuid, text, text, uuid)') is not null as fonction_159_installee;
select 'fournisseurs' as quoi, count(*) as nombre from public.fournisseurs
union all select 'fournisseurs avec SIREN', count(*) from public.fournisseurs where siren is not null
union all select 'fournisseurs sans SIREN', count(*) from public.fournisseurs where siren is null
union all select 'etablissements_fournisseur', count(*) from public.etablissements_fournisseur
union all select 'factures_identite', count(*) from public.factures_identite
union all select 'factures dont le SIREN lu n''a pas de fiche', count(*) from public.factures_identite i
  where i.fournisseur_siren is not null and not exists (select 1 from public.fournisseurs f where f.siren = i.fournisseur_siren)
order by 1;
select 'empreinte des SIREN des fiches' as quoi, md5(coalesce(string_agg(id::text || ':' || coalesce(siren, '-'), ',' order by id), '')) as valeur from public.fournisseurs;
rollback;
