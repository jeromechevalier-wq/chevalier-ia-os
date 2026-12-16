-- 103 : PHOTO « AVANT » des six vues de chiffres par chantier, pour l'espace posé (app.espace_id). Ce n'est PAS une migration : tester.js ne le joue pas avec les
-- migrations (le test AF2 le joue sur une base jetable, avec des données inventées). Modèle : scripts/039-avant.sql.
-- Lecture seule sur les tables de la maison : seules des tables TEMPORAIRES sont écrites (avant_103_<vue> : colonne « espace » + toutes les colonnes de la vue).
-- Rejouable : la photo de l'espace posé est refaite (celle des autres espaces est gardée). Refus si aucun espace n'est posé. Avec le compte propriétaire, la sécurité par
-- ligne forcée limite la lecture à l'espace posé.
--
-- PROCÉDURE D'INSTALLATION DE 103 (sur la vraie base, avec Jérôme ; aucune donnée n'est modifiée par 103) :
--   0. 100 doit être installée (103 refuse sinon : « 103 demande la migration 100 (affectations des factures) »).
--   1. Sauvegarde à la demande de l'instance juste avant. Le retour arrière normal est scripts/103-revenir.sql ; la sauvegarde est le filet.
--   2. Mesure « avant » (lecture seule), sous le rôle porte :
--        begin read only; set local role porte; set local statement_timeout = '120s'; select set_config('app.espace_id', '<espace>', true);
--        explain (analyze, buffers) select * from public.v_td_chantiers;   (puis v_budget_chantiers, et v_td_factures where chantier_id = '<un chantier>')
--        rollback;
--   3. Répétition à blanc, compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1 depuis outils/base, UNE transaction :
--        begin; set local lock_timeout = '5s'; set local statement_timeout = '120s';
--        pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/103-avant.sql
--        \ir migrations/103_chiffres_par_parts.sql
--        pour chaque espace : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/103-apres.sql
--        les mesures « explain (analyze, buffers) » ci-dessus, plus v_td_factures_chantiers where chantier_id = '<le même chantier>' et where affectee
--        rollback;
--      Tout est dans la même transaction : now() y est figé (les mois sont les mêmes avant et après).
--   4. Lire le résultat : « en trop = 0, en moins = 0 » partout (103-apres.sql s'arrête sur « 103 : résultat différent » au moindre écart). Dans la vraie base, aucune
--      facture n'est encore affectée à la main (AF3 n'existe pas) : la comparaison doit être exacte.
--   5. Installation : la même séquence terminée par « commit; ». Si lock_timeout saute, recommencer un peu plus tard : rien n'a été changé.
--   6. Plus tard : tout rejeu de 006 ou 036 va jusqu'à 103 ; après un rejeu de 100, rejouer 103 (en-tête de la migration).

do $$ begin
  if public.espace_courant() is null then
    raise exception '103-avant : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
end $$;

create temp table if not exists avant_103_budget as select ''::text as espace, v.* from public.v_budget_chantiers v with no data;
create temp table if not exists avant_103_depense_article as select ''::text as espace, v.* from public.v_depense_article_chantier v with no data;
create temp table if not exists avant_103_chantiers as select ''::text as espace, v.* from public.v_td_chantiers v with no data;
create temp table if not exists avant_103_depenses_mois as select ''::text as espace, v.* from public.v_td_depenses_mois_chantier v with no data;
create temp table if not exists avant_103_pareto as select ''::text as espace, v.* from public.v_td_pareto_chantiers v with no data;
create temp table if not exists avant_103_sans_chantier as select ''::text as espace, v.* from public.v_td_sans_chantier v with no data;

delete from avant_103_budget where espace = public.espace_courant();
delete from avant_103_depense_article where espace = public.espace_courant();
delete from avant_103_chantiers where espace = public.espace_courant();
delete from avant_103_depenses_mois where espace = public.espace_courant();
delete from avant_103_pareto where espace = public.espace_courant();
delete from avant_103_sans_chantier where espace = public.espace_courant();
insert into avant_103_budget select public.espace_courant(), v.* from public.v_budget_chantiers v;
insert into avant_103_depense_article select public.espace_courant(), v.* from public.v_depense_article_chantier v;
insert into avant_103_chantiers select public.espace_courant(), v.* from public.v_td_chantiers v;
insert into avant_103_depenses_mois select public.espace_courant(), v.* from public.v_td_depenses_mois_chantier v;
insert into avant_103_pareto select public.espace_courant(), v.* from public.v_td_pareto_chantiers v;
insert into avant_103_sans_chantier select public.espace_courant(), v.* from public.v_td_sans_chantier v;
