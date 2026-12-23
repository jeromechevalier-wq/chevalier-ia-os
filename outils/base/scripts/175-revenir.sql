-- 175 : RETOUR ARRIÈRE. Retire poser_agence_facture et v_agences_posees. Aucune ligne touchée : les agences déjà posées restent sur leurs factures. Rejouable.
-- L'écran revient tout seul à l'ancien geste (l'agence part avec la décision). Ce n'est PAS une migration (joué par le test 175).
drop view if exists public.v_agences_posees;
drop function if exists public.poser_agence_facture(uuid, uuid, uuid, text, uuid);
