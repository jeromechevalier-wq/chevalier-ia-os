-- 142-comptage : les COMPTAGES avant / après l'installation de 142 dans un espace (règle du 15/12 : comptages identiques). LECTURE SEULE (transaction en lecture seule, annulée).
-- À jouer AVANT puis APRÈS l'installation, par le compte d'administration, dans la base de la maison, ESPACE PAR ESPACE : la sécurité par ligne est forcée (propriétaire
-- compris) et ne montre que l'espace posé ; sans espace, tout compterait zéro (relecture Fable du 22/12). Dans psql, pour chaque espace de la maison :
--   select set_config('app.espace_id', '<espace>', false);  puis  \ir outils/base/scripts/142-comptage.sql
-- Le script s'arrête si aucun espace n'est posé (même garde que 108-avant.sql).
-- 142 n'écrit aucune ligne existante : les nombres des tables existantes doivent être identiques avant et après ; la table neuve (absente avant) a 0 ligne après.
-- Aucun nom, aucun montant, aucune valeur ne sort : seulement des nombres par table.
do $$ begin
  if public.espace_courant() is null then
    raise exception '142-comptage : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', false) d''abord)';
  end if;
end $$;
begin transaction read only;
select public.espace_courant() as espace;
select current_database() as base;
select 'factures_identite' as quoi, count(*) as nombre from public.factures_identite
union all select 'factures_decisions', count(*) from public.factures_decisions
union all select 'factures_corrections', count(*) from public.factures_corrections
union all select 'factures_controles', count(*) from public.factures_controles
union all select 'factures_controles_a_refaire', count(*) from public.factures_controles_a_refaire
union all select 'lignes_facture_lues', count(*) from public.lignes_facture_lues
union all select 'ibans_reconnus', count(*) from public.ibans_reconnus
order by 1;
-- (Le registre et le mode d'emploi gagnent les lignes de la table neuve : c'est voulu, ils ne sont pas comptés ici.)
-- La table neuve (après l'installation seulement) : 0 ligne attendue.
select case when to_regclass('public.factures_points_acquittes') is null then 'factures_points_acquittes : absente (avant 142)'
            else 'factures_points_acquittes : présente' end as etat;
rollback;
