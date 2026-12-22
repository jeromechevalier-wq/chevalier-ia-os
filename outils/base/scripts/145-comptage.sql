-- 145-comptage : les COMPTAGES avant / après l'installation de 145 dans un espace (règle du 15/12 : comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro (relecture Fable du 22/12, même garde que 142-comptage.sql). Dans psql, pour chaque espace :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/145-comptage.sql
-- Le script s'arrête si aucun espace n'est posé (même garde que 108-avant.sql).
-- 145 n'écrit AUCUNE ligne (aucune table neuve, aucune ligne existante touchée) : tous les nombres doivent être identiques avant et après.
-- Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres.
do $$ begin
  if public.espace_courant() is null then
    raise exception '145-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_decisions', count(*) from public.factures_decisions
union all select 'factures_decisions (accepter)', count(*) from public.factures_decisions where decision = 'accepter'
union all select 'factures a_valider', count(*) from public.factures where statut = 'a_valider'
union all select 'factures acceptee', count(*) from public.factures where statut = 'acceptee'
union all select 'factures refusee', count(*) from public.factures where statut = 'refusee'
union all select 'affectations_achats', count(*) from public.affectations_achats
union all select 'validations_ia', count(*) from public.validations_ia
union all select 'propositions_ia', count(*) from public.propositions_ia
union all select 'factures_points_acquittes', count(*) from public.factures_points_acquittes
union all select 'lignes_facture_articles', count(*) from public.lignes_facture_articles
union all select 'v_td_prix_lignes', count(*) from public.v_td_prix_lignes
order by 1;
-- L'interrupteur (après l'installation seulement) : ÉTEINT attendu, tant que le propriétaire n'a pas dit d'allumer.
select case when to_regprocedure('public.sans_validation_actif()') is null then 'interrupteur : absent (avant 145)' else 'interrupteur : présent' end as etat;
rollback;
