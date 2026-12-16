-- 108 : COMPARAISON « APRÈS » des huit vues de chiffres par chantier avec leur photo de scripts/108-avant.sql, pour l'espace posé (app.espace_id), puis contrôle de la
-- répartition rangée (v_affectations_reparties_ecarts doit être vide). Ce n'est PAS une migration (le test AF3a le joue sur une base jetable). Procédure complète : en tête
-- de scripts/108-avant.sql. Modèle : scripts/103-apres.sql.
-- Pour chaque vue : nombre de lignes, « en trop » (lignes de la vue absentes de la photo) et « en moins » (lignes de la photo absentes de la vue), comparées avec
-- « except all » (les doublons comptent). Au moindre écart : erreur « 108 : résultat différent », ce qui fait échouer la transaction (rien n'est installé).
-- Lecture seule : rien n'est écrit, pas même dans les tables temporaires.

do $$
declare
  v_vue text; v_photo text; v_cols text; v_n bigint; v_trop bigint; v_moins bigint; v_ecart text := '';
begin
  if public.espace_courant() is null then
    raise exception '108-apres : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
  if to_regclass('pg_temp.avant_108_td_chantiers') is null then
    raise exception '108-apres : pas de photo « avant » dans cette séance (jouer scripts/108-avant.sql d''abord)';
  end if;
  if to_regclass('public.v_affectations_reparties_ecarts') is null then
    raise exception '108-apres : 108 n''est pas installée (jouer migrations/108_repartition_rangee.sql d''abord)';
  end if;
  foreach v_vue in array array['v_factures_destinations', 'v_td_factures_chantiers', 'v_depense_article_chantier', 'v_budget_chantiers', 'v_td_chantiers',
                               'v_td_depenses_mois_chantier', 'v_td_pareto_chantiers', 'v_td_sans_chantier'] loop
    v_photo := 'avant_108_' || substr(v_vue, 3);
    -- Les colonnes de la vue, dans son ordre (la photo a en plus la colonne « espace », laissée de côté).
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_attribute a where a.attrelid = ('public.' || v_vue)::regclass and a.attnum > 0 and not a.attisdropped;
    execute format('select count(*) from public.%I', v_vue) into v_n;
    execute format('select count(*) from (select %s from public.%I except all select %s from pg_temp.%I where espace = $1) d',
                   v_cols, v_vue, v_cols, v_photo) into v_trop using public.espace_courant();
    execute format('select count(*) from (select %s from pg_temp.%I where espace = $1 except all select %s from public.%I) d',
                   v_cols, v_photo, v_cols, v_vue) into v_moins using public.espace_courant();
    raise notice '108-apres, espace %, % : % lignes, en trop = %, en moins = %', public.espace_courant(), v_vue, v_n, v_trop, v_moins;
    if v_trop <> 0 or v_moins <> 0 then
      v_ecart := v_ecart || format(' %s (en trop %s, en moins %s)', v_vue, v_trop, v_moins);
    end if;
  end loop;
  -- La répartition rangée : rangé = calculé (espace posé).
  select count(*) into v_n from public.v_affectations_reparties_ecarts e
   where e.facture_id in (select i.id from public.factures_identite i where i.espace_id = public.espace_courant());
  raise notice '108-apres, espace % : écarts = %', public.espace_courant(), v_n;
  if v_n <> 0 then
    v_ecart := v_ecart || format(' v_affectations_reparties_ecarts (%s rangée(s))', v_n);
  end if;
  if v_ecart <> '' then
    raise exception '108 : résultat différent, espace % :%', public.espace_courant(), v_ecart;
  end if;
end $$;
