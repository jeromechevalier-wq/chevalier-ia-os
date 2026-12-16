-- 107 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table ecarts_acquittements, ses lignes, les deux vues, la garde et le registre restent. Il retire seulement les droits de `porte` : plus personne n'acquitte un écart,
-- plus rien ne lit le suivi par la porte. Le serveur le voit (droit de lecture absent) et répond comme avant 107 : la liste des écarts sans « suivi », le registre sans « pris en compte »,
-- l'acquittement et « pris en compte » répondent « pas encore installé ».
-- La liste des gestes du journal et sa garde gardent pris_en_compte (aucune ligne n'est retirée ; personne ne peut plus l'écrire par la porte sans la vue v_erreurs_connues_suivi : refus lisible).
-- ATTENTION : un rejeu de 007 (droits des robots) APRÈS ce retour arrière redonne à `porte` select, insert, update sur la table et select sur les vues : le retour arrière est défait sans bruit.
-- Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/107_lecture_ia_acquittements.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke all on public.ecarts_acquittements from porte;
revoke all on public.v_ecarts_suivi, public.v_erreurs_connues_suivi from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
