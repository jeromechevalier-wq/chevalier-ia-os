-- 050 : PHOTO « AVANT » du registre et du mode d'emploi (registre_tables, mode_emploi_objets, mode_emploi_champs). Ce n'est PAS une migration :
-- tester.js ne le joue pas avec les migrations (le test 51 et outils/base/tester-espace-partout.mjs le jouent sur des bases jetables).
-- Lecture seule sur les tables de la maison : seule la table TEMPORAIRE avant_050 est écrite (table, clé, contenu de la ligne sans son
-- identifiant, son espace ni « qui, quand, par où » ; l'archivage est noté par oui / non). Rejouable : la photo est refaite.
--   - sur une base d'AVANT 050 (tables sans espace_id) : toutes les lignes ;
--   - sur une base déjà passée par 050 : les lignes de l'espace modèle.
--
-- PROCÉDURE D'INSTALLATION DE 050 (compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1 depuis outils/base ; accord écrit de Jérôme) :
--   0. La base doit déjà être À JOUR jusqu'à 049 (toutes les migrations d'avant installées). Sinon le rejeu apporte aussi les migrations
--      manquantes : leurs lignes de registre et de mode d'emploi seraient vues « en trop » par 050-apres.sql, qui refuserait (à raison :
--      ce ne serait plus « 050 seule »). Dans ce cas, mettre d'abord la base à jour par le flux d'avant, puis installer 050.
--   1. Sauvegarde à la demande de l'instance juste avant (le filet). Noter la liste des espaces de la maison.
--   2. Répétition à blanc, UNE transaction :
--        begin; set local lock_timeout = '5s';
--        \ir scripts/050-avant.sql
--        \ir migrations/050_espace_id_partout.sql
--        \ir migrations/001_socle.sql   … puis TOUTES les migrations dans l'ordre, jusqu'à la dernière (050 comprise, une 2e fois)
--        pour chaque espace de la maison : select set_config('app.espace_id', '<espace>', true);  puis  \ir scripts/050-apres.sql
--        rollback;
--   3. Lire le résultat : « en trop = 0, en moins = 0 » pour chaque table et chaque espace (050-apres.sql s'arrête sur une erreur au moindre
--      écart, et REFUSE un espace qui n'a aucune ligne : espace mal écrit ou non préparé).
--   4. Installation : la même séquence terminée par « commit; ». Si lock_timeout saute, recommencer un peu plus tard : rien n'a été changé.
--   5. Vérifier par l'écran (fiche d'un fournisseur : les cadenas et leurs phrases sont là) et par l'assistant (mode d'emploi lu).
--   6. Retour arrière : scripts/050-revenir.sql (voir son en-tête), sinon la sauvegarde.

create temp table if not exists avant_050 (table_nom text not null, cle text not null, contenu jsonb not null);
truncate avant_050;

do $$
declare
  v_tables text[] := array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
  v_cles text[] := array['x.nom_table', 'x.objet', 'x.objet || ''.'' || x.champ'];
  v_avec_espace boolean; v_modele text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
  i int; v_n bigint;
begin
  for i in 1 .. 3 loop
    continue when to_regclass('public.' || v_tables[i]) is null;
    v_avec_espace := exists (select 1 from pg_attribute a where a.attrelid = ('public.' || v_tables[i])::regclass and a.attname = 'espace_id' and not a.attisdropped);
    if v_avec_espace then
      execute 'select public.espace_modele()' into v_modele;
      perform set_config('app.espace_id', v_modele, true);
    end if;
    execute format(
      'insert into avant_050 (table_nom, cle, contenu)
       select %L, %s, (to_jsonb(x) - array[''id'', ''espace_id'', ''cree_le'', ''cree_par'', ''modifie_le'', ''modifie_par'', ''archive_le'', ''archive_par'', ''par_ou''])
                      || jsonb_build_object(''archive'', x.archive_le is not null)
         from public.%I x %s',
      v_tables[i], v_cles[i], v_tables[i], case when v_avec_espace then format('where x.espace_id = %L', v_modele) else '' end);
    get diagnostics v_n = row_count;
    perform set_config('app.espace_id', v_avant, true);
    raise notice '050-avant, % : % ligne(s) dans la photo', v_tables[i], v_n;
    if v_n = 0 then
      raise exception '050-avant : % est vide ou illisible (la photo ne prouverait rien)', v_tables[i];
    end if;
  end loop;
end $$;
