-- 087 : RETOUR ARRIÈRE (pas une migration ; joué par le test 87). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme
-- et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE ni aucune colonne.
--   Il retire seulement les deux fonctions de la reprise du classeur (tresorerie_reprise_appliquer, tresorerie_reprise_annuler) : plus personne ne peut reprendre ni annuler une reprise.
--   GARDÉE : tresorerie_reprise_nom (le nom sans accents) : la 101 et les index du répertoire cœur (120) s'en servent ; ne jamais la retirer, ne jamais ajouter « cascade ».
-- GARDÉ exprès : la colonne cle_reprise et TOUTES ses valeurs, son index unique et sa contrainte (la trace de ce qui vient du classeur, et ce qui permet de ne jamais reprendre deux fois la même
-- ligne), les lignes reprises elles-mêmes (elles se retirent une à une dans le tableau, avec « Retirées »), et « reprise » dans la liste des actions de l'historique (des lignes d'historique l'utilisent).
-- Pour tout remettre : migrations/087_tresorerie_reprise.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop function if exists public.tresorerie_reprise_appliquer(jsonb, boolean, text);
drop function if exists public.tresorerie_reprise_appliquer(jsonb, boolean);
drop function if exists public.tresorerie_reprise_annuler(text, text);
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
