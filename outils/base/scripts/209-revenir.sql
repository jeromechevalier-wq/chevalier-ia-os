-- 209 : RETOUR ARRIÈRE (pas une migration ; joué par le test 209). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les envois et la date de départ restent dans leurs tables, avec leurs cadenas,
-- que plus aucun rôle ne lit ni n'écrit. Retire les deux vues et les fonctions de 209. ORDRE : AVANT 207-revenir. Pour tout remettre : migrations/209_envois_tiers.sql.
do $$ begin
  if to_regclass('public.envois_tiers') is null then raise exception '209-revenir : la migration 209 n''est pas installée'; end if;
end $$;
drop view if exists public.v_envois_a_envoyer;
drop view if exists public.v_envois_tiers;
drop function if exists public.envois_creer_lot(text, text, text, jsonb, text);
drop function if exists public.envois_noter(text, jsonb, text);
drop function if exists public.envois_ajouter(uuid, text, jsonb, text);
drop function if exists public.envois_evenement(uuid, text, jsonb);
drop function if exists public.regler_date_envois(date, text, uuid);
drop function if exists public.envois_exiger_personne(text);
drop function if exists public.envois_bons(uuid);
drop function if exists public.envois_exiger_relie();
drop function if exists public.envois_verrouiller();
revoke all on public.envois_lots, public.envois_tiers, public.envois_tiers_parts, public.envois_evenements, public.rentabilite_reglages
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
revoke execute on function public.tiers_detail_propre(jsonb) from porte;
revoke execute on function public.rentabilite_mode_au(date) from robot_tiers;
