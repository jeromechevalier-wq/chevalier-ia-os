-- 225 : RETOUR ARRIÈRE (pas une migration ; joué par le test 225). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les liens retenus et leurs verdicts restent en base, fermés.
--   Plus rien ne s'apprend ; l'écran retrouve la liste « BL » sans proposition, la carte des Réglages disparaît. ORDRE : APRÈS 227-revenir si 227 est installée (ce script le refuse sinon) ; AVANT 222-revenir et 190-revenir.
--   Un rejeu de 007 redonne les vues à `porte` : rejouer ce script. Pour tout remettre : migrations/225_memoire_pas_de_bl.sql.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.carnet_pas_de_bl') is null then raise exception '225-revenir : la migration 225 n''est pas installée'; end if;
  if to_regprocedure('public.valider_pas_de_bl_auto(integer)') is not null then raise exception '225-revenir : jouer d''abord 227-revenir (la migration 227 est installée)'; end if;
end $$;
drop trigger if exists zz_achats_bl_choix_retenir on public.achats_bl_choix;
drop view if exists public.v_bl_habitudes_facture;
drop view if exists public.v_carnet_pas_de_bl;
drop function if exists public.habitudes_bl_de_facture(uuid);
drop function if exists public.achats_bl_choix_retenir();
drop function if exists public.retenir_pas_de_bl(uuid, uuid, text);
drop function if exists public.regler_mode_pas_de_bl(uuid, text, text);
drop function if exists public.supprimer_lien_pas_de_bl(uuid);
revoke all on public.carnet_pas_de_bl, public.carnet_pas_de_bl_verdicts from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
