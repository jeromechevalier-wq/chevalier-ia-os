-- 068 : RETOUR ARRIÈRE. Retire la vue v_reprise_reouverture (agence et chantier repris après une réouverture). Aucune table, aucune ligne touchée. Rejouable.
-- Ce n'est PAS une migration (joué par le test 69).
drop view if exists public.v_reprise_reouverture;
