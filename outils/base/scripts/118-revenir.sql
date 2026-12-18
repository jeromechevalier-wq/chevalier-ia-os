-- 118 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une
-- sauvegarde avant. Rejouable. Retire la fonction accepter_hausses ; n'écrit ni ne retire aucune ligne (les décisions déjà acceptées par un lot restent des décisions comme les autres).
-- Le serveur le voit (fonction absente : « pas installé ») et répond comme avant 118. Pour tout remettre : migrations/118_accepter_hausses.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.accepter_hausses(jsonb, text, uuid);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
