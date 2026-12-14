-- 091 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les tables ecarts_lecture et ecarts_causes, leurs lignes, la vue et le registre restent. Il retire seulement les droits de `porte` : plus personne n'enregistre
-- d'écart ni de cause, et plus rien ne lit la vue par la porte ; les lignes déjà écrites restent lisibles par le propriétaire.
-- GARDÉ exprès : les tables, leurs cadenas (déclencheurs), la vue, le registre et le mode d'emploi.
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select, insert, update sur les deux tables et select sur la vue : le retour arrière est défait sans bruit. Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/091_ecarts_lecture.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.ecarts_lecture, public.ecarts_causes from porte;
revoke all on public.v_ecarts_lecture from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
