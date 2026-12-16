-- 108 : PHOTO « AVANT » des huit vues de chiffres par chantier, pour l'espace posé (app.espace_id). Ce n'est PAS une migration : tester.js ne le joue pas avec les
-- migrations (le test AF3a le joue sur une base jetable, avec des données inventées). Modèle : scripts/103-avant.sql.
-- Lecture seule sur les tables de la maison : seules des tables TEMPORAIRES sont écrites (avant_108_<vue> : colonne « espace » + toutes les colonnes de la vue).
-- Rejouable : la photo de l'espace posé est refaite (celle des autres espaces est gardée). Refus si aucun espace n'est posé. Avec le compte propriétaire, la sécurité par
-- ligne forcée limite la lecture à l'espace posé.
--
-- PROCÉDURE D'INSTALLATION DE 108 (sur la vraie base, avec Jérôme ; 108 range une copie des parts, elle ne modifie aucune donnée existante) :
--   0. 100 et 103 doivent être installées (108 refuse sinon : « 108 demande les migrations 100 et 103 »).
--   1. Sauvegarde à la demande de l'instance juste avant. Le retour arrière normal est scripts/108-revenir.sql ; la sauvegarde est le filet.
--   2. Mesure « avant » (lecture seule), sous le rôle porte :
--        begin read only; set local role porte; set local statement_timeout = '120s'; select set_config('app.espace_id', '<espace>', true);
--        explain (analyze, buffers) select * from public.v_td_chantiers;   (puis v_budget_chantiers, et v_td_factures_chantiers where chantier_id = '<un chantier>')
--        rollback;
--   3. Répétition à blanc, compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1 depuis outils/base, UNE transaction :
--        begin; set local lock_timeout = '5s'; set local statement_timeout = '600s';
--        pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/108-avant.sql
--        \ir migrations/108_repartition_rangee.sql
--        pour chaque espace : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/108-apres.sql
--        les mesures « explain (analyze, buffers) » ci-dessus
--        rollback;
--      Tout est dans la même transaction : now() y est figé (les mois sont les mêmes avant et après).
--   4. Lire le résultat : « en trop = 0, en moins = 0 » partout et « écarts : 0 » (108-apres.sql s'arrête sur « 108 : résultat différent » au moindre écart).
--   5. Installation : la même séquence terminée par « commit; ». Si lock_timeout saute, recommencer un peu plus tard : rien n'a été changé.
--   6. Après l'installation : une facture de test arrive encore par n8n ET par la lecture IA (déclencheurs de 108) avant de dire « installé ».
--   7. Plus tard : tout rejeu de 006, 036, 100 ou 103 va jusqu'à 108 dans la même transaction (en-tête de la migration, point 3).

do $$ begin
  if public.espace_courant() is null then
    raise exception '108-avant : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
end $$;

do $$
declare v_vue text;
begin
  foreach v_vue in array array['v_factures_destinations', 'v_td_factures_chantiers', 'v_depense_article_chantier', 'v_budget_chantiers', 'v_td_chantiers',
                               'v_td_depenses_mois_chantier', 'v_td_pareto_chantiers', 'v_td_sans_chantier'] loop
    execute format('create temp table if not exists %I as select ''''::text as espace, v.* from public.%I v with no data', 'avant_108_' || substr(v_vue, 3), v_vue);
    execute format('delete from pg_temp.%I where espace = $1', 'avant_108_' || substr(v_vue, 3)) using public.espace_courant();
    execute format('insert into pg_temp.%I select $1, v.* from public.%I v', 'avant_108_' || substr(v_vue, 3), v_vue) using public.espace_courant();
  end loop;
end $$;
