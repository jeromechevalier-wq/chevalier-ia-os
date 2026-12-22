-- 137 : LA REPRISE DE L'HISTORIQUE DES CARNETS DU COÛT DES HAUSSES (pas une migration ; un geste À PART, après l'installation de migrations/137_carnets_hausses.sql).
-- Elle refait les carnets permanents de tous les articles achetés, espace par espace, PAR LOTS de 200 articles, et VALIDE après chaque lot (une longue transaction
-- unique tiendrait des verrous trop longtemps). Elle se rejoue sans danger : un article déjà juste n'écrit rien. Interrompue, elle se relance : ce qui est fait reste.
-- Elle ne crée AUCUN carnet de négociation (les négociations ouvertes avant la machine restent « sans carnet »).
-- Compte propriétaire des tables, HORS de toute transaction (surtout pas « psql -1 » : la procédure valide elle-même), depuis outils/base :
--   psql -X -v ON_ERROR_STOP=1 -f scripts/137-reprise.sql
-- Puis le contrôle, dans chaque espace : select count(*) from public.v_carnets_hausses_ecarts;   (0 attendu)
-- Durée : voir la mesure de scripts/137-volume.sql (écrite dans la PR de 137).
do $$ begin
  if to_regprocedure('public.carnets_reprendre(integer, integer)') is null then
    raise exception '137-reprise : la migration 137 n''est pas installée';
  end if;
end $$;
select set_config('app.utilisateur', 'migration', false);
call public.carnets_reprendre(200);
-- Les statistiques des deux tables qui viennent d'être remplies (sans elles, la première lecture de la vue de contrôle peut être très lente).
analyze public.carnets_hausses;
analyze public.carnets_hausses_lignes;
select set_config('app.utilisateur', '', false);
select set_config('app.espace_id', '', false);
