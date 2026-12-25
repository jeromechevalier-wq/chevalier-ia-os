-- 187 : RETOUR ARRIÈRE (pas une migration ; joué par le test 187). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : le vendu, son historique et le mode restent dans leurs deux tables, avec leur cadenas
-- (rentabilite_garde), que plus aucun rôle ne lit ni n'écrit.
--   Il retire les trois vues, les deux gestes, la lecture des factures d'un chantier, le mode et le repère rentabilite_socle().
--   ORDRE : AVANT 108-revenir, 103-revenir, 100-revenir et 177-revenir. 103-revenir (donc 100-revenir) le joue tout seul : v_rentabilite_chantiers dépend des vues qu'il retire.
--   Un rejeu de 007 redonne des droits sur les deux tables : rejouer ce script. Pour tout remettre : migrations/187_rentabilite_socle.sql.
-- Depuis 207 : si 207 est installée, son retour arrière est joué D'ABORD, dans la même transaction (ses vues et son refus de création lisent le socle de 187).
select (to_regprocedure('public.rentabilite_mode_au(date)') is not null) as revenir_207_d_abord \gset
\if :revenir_207_d_abord
do $$ begin raise notice '207 est installée : jouer scripts/207-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 207-revenir.sql
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.chantiers_vendus') is null then raise exception '187-revenir : la migration 187 n''est pas installée'; end if;
end $$;
drop view if exists public.v_rentabilite_chantiers;
drop view if exists public.v_chantiers_vendus_historique;
drop view if exists public.v_chantiers_vendu;
drop function if exists public.rentabilite_factures_chantier(uuid);
drop function if exists public.changer_vendu_chantier(uuid, numeric, text, uuid);
drop function if exists public.regler_mode_rentabilite(text, date, text, uuid);
drop function if exists public.rentabilite_mode();
drop function if exists public.rentabilite_socle();
revoke all on public.chantiers_vendus, public.rentabilite_modes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
