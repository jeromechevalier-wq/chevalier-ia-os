-- 066 : RETOUR ARRIÈRE. Retire la vue v_avoirs_envisageables (« Avoir envisageable »). Aucune table, aucune ligne touchée. Rejouable.
-- Ce n'est PAS une migration (joué par le test 67, et avant 065-revenir dans les tests qui repartent d'une base d'avant : la vue lit v_prix_reference).
-- ORDRE : CE fichier d'abord, avant 065-revenir et les suivants.
drop view if exists public.v_avoirs_envisageables;
