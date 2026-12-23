-- 170 : RETOUR ARRIÈRE (pas une migration ; joué par le test 170). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire. Rejouable. À jouer AVANT 162-revenir.sql et 137-revenir.sql. Retire la vue et la fonction de 170 : aucune ligne écrite, aucun autre objet touché.
-- L'écran dit alors « pas encore installé » à la place de l'enjeu des hausses à décider.
drop view if exists public.v_enjeux_hausses;
drop function if exists public.enjeu_hausse_article(uuid);
