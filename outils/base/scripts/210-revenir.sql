-- 210 : RETOUR ARRIÈRE (pas une migration ; joué par le test 210). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable ; ne casse rien si 210 n'est pas là. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE. Retire le refus de changer un statut venu du
-- logiciel de chantier (d'abord), la vue du statut, la fonction des parts, et reprend à n8n les colonnes données par 210. ORDRE : AVANT 207-revenir (qui le joue tout seul).
-- Depuis 221 : si 221 est installée, son retour arrière est joué D'ABORD (elle lit les mêmes colonnes que 210 reprend à n8n). La rejouer ensuite si on la garde.
select (to_regclass('public.v_chantiers_en_vigueur') is not null) as revenir_221_d_abord \gset
\if :revenir_221_d_abord
\ir 221-revenir.sql
\endif
drop trigger if exists ad_chantier_statut_relie on public.chantiers;
drop function if exists public.chantier_statut_relie_refus();
drop view if exists public.v_chantiers_statut;
drop function if exists public.rentabilite_parts_chantier(uuid);
do $$ begin
  if to_regclass('public.chantiers_correspondances') is not null then
    revoke select (espace_id, ordre, chantier_ref, chantier_id, geste) on public.chantiers_correspondances from robot_reflets;
  end if;
  if to_regclass('public.chantiers_tiers') is not null then
    revoke select (espace_id, chantier_ref, version, statut) on public.chantiers_tiers from robot_reflets;
  end if;
end $$;
