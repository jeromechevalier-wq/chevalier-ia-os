-- 088 : RETOUR ARRIÈRE (pas une migration ; joué par le test 88). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme
-- et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table reglages_ia reste, avec toutes ses lignes (ajout seul).
--   Il retire seulement le droit d'AJOUTER de `porte` (il garde la lecture) : plus personne n'écrit de réglage ; le service répond « Le réglage n'a pas pu être enregistré ».
-- GARDÉ exprès : « robot:regles » dans est_par_ou_valide et acteurs_sans_personne (des lignes d'historique pourraient porter cette valeur), la table, ses lignes, ses déclencheurs et son registre.
-- Pour tout remettre : migrations/088_reglages_ia.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
revoke insert on public.reglages_ia from porte;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
