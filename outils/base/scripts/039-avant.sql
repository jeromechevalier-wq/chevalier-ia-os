-- 039 : PHOTO « AVANT » des trois vues des prix, pour l'espace posé (app.espace_id). Ce n'est PAS une migration : tester.js ne le joue pas avec les
-- migrations (le test 41 le joue sur une base jetable, avec des données inventées).
-- Lecture seule sur les tables de la maison : seules trois tables TEMPORAIRES sont écrites (avant_039_lignes, avant_039_evolution, avant_039_poids :
-- colonne « espace » + toutes les colonnes de la vue). Rejouable : la photo de l'espace posé est refaite (celle des autres espaces est gardée).
-- Refus si aucun espace n'est posé. Avec le compte propriétaire, la sécurité par ligne forcée limite la lecture à l'espace posé.
--
-- PROCÉDURE D'INSTALLATION DE 039 (sur la vraie base, avec Jérôme ; aucune donnée n'est modifiée par 039) :
--   1. Sauvegarde à la demande de l'instance juste avant (comme pour toute installation). Le retour arrière normal est scripts/039-revenir.sql ;
--      la sauvegarde est le filet.
--   2. Mesure « avant » (lecture seule), sous le rôle porte :
--        begin read only; set local role porte; set local statement_timeout = '120s'; select set_config('app.espace_id', '<espace>', true);
--        explain (analyze, buffers) select * from public.v_td_articles_poids;   (puis v_td_prix_lignes et v_td_prix_evolution ; garder les trois plans)
--        rollback;
--      Attention : plusieurs secondes par vue aujourd'hui.
--   3. Répétition à blanc, compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1 depuis outils/base, UNE transaction :
--        begin; set local lock_timeout = '5s'; set local statement_timeout = '120s';
--        pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/039-avant.sql
--        \ir migrations/039_vues_prix_rapides.sql
--        pour chaque espace : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/039-apres.sql
--        les trois « explain (analyze, buffers) » ci-dessus
--        rollback;
--      Tout est dans la même transaction : now() y est figé, la fenêtre « 12 mois » est la même avant et après.
--   4. Lire le résultat : « en trop = 0, en moins = 0 » partout (039-apres.sql s'arrête sur une erreur au moindre écart) ; plans conformes
--      (plus de « Seq Scan » des lignes de facture répété à chaque facture, plus de « Rows Removed by Join Filter » en millions).
--   5. Installation : la même séquence terminée par « commit; ». Si lock_timeout saute (une lecture longue tient la vue), recommencer un peu plus
--      tard : rien n'a été changé.
--   6. Mesure « après » par la porte (écran Articles, onglet « Prix et hausses ») : noter les durées.
--   7. Moment : de préférence quand personne n'a l'écran Articles ou Prix ouvert. Pendant les quelques millisecondes de l'installation, une lecture
--      attend ; 039 ne remplace que deux vues, la vue qui lit d'abord : pas d'interblocage possible avec une lecture.
--   8. Plus tard, tout rejeu de 006 ou 036 doit aller jusqu'à 039 (sinon les vues lentes reviennent ; 039-apres.sql ne le verrait pas, la lenteur oui).

do $$ begin
  if public.espace_courant() is null then
    raise exception '039-avant : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
end $$;

create temp table if not exists avant_039_lignes as select ''::text as espace, v.* from public.v_td_prix_lignes v with no data;
create temp table if not exists avant_039_evolution as select ''::text as espace, v.* from public.v_td_prix_evolution v with no data;
create temp table if not exists avant_039_poids as select ''::text as espace, v.* from public.v_td_articles_poids v with no data;

delete from avant_039_lignes where espace = public.espace_courant();
delete from avant_039_evolution where espace = public.espace_courant();
delete from avant_039_poids where espace = public.espace_courant();
insert into avant_039_lignes select public.espace_courant(), v.* from public.v_td_prix_lignes v;
insert into avant_039_evolution select public.espace_courant(), v.* from public.v_td_prix_evolution v;
insert into avant_039_poids select public.espace_courant(), v.* from public.v_td_articles_poids v;
