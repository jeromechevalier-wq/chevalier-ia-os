-- 105 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la colonne couts_ia.lecture_ref, ses valeurs, les deux vues et le repère restent. Il retire seulement les droits de `porte` sur les deux vues et sur le repère :
-- l'écran et l'assistant repassent alors à « L'historique de la facture n'est pas encore installé ». Le serveur de lecture continue d'écrire le lien (il teste la présence du repère, pas un droit) : sans effet visible.
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select sur les vues et execute sur le repère : le retour arrière est défait sans bruit. Le rejouer ensuite.
-- Pour tout remettre : migrations/105_historique_facture.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.v_historique_facture, public.v_historique_facture_total from porte;
revoke all on function public.historique_facture() from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
