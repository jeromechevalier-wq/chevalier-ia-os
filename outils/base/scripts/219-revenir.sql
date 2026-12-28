-- 219 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION, avec l'accord du propriétaire et une sauvegarde avant. Rejouable.
-- N'écrit ni ne retire aucune ligne : les demandes et leurs événements restent dans leurs tables, que plus aucun rôle ne lit. AVANT 207-revenir.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop view if exists public.v_creations_tiers;
drop function if exists public.creation_tiers_enregistrer(uuid, text, text, uuid);
drop function if exists public.creation_tiers_noter(uuid, text, text, text);
drop function if exists public.creation_tiers_partir(uuid, text, jsonb, boolean, boolean, text);
drop function if exists public.creation_tiers_ajouter(uuid, text, integer, text, uuid, text);
drop function if exists public.creation_tiers_nom(text);
drop function if exists public.creation_tiers_entrer(text);
do $$ begin
  if to_regclass('public.creations_tiers') is not null then
    revoke all on public.creations_tiers, public.creations_tiers_evenements from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers;
  end if;
  perform set_config('app.utilisateur', '', false);
end $$;
