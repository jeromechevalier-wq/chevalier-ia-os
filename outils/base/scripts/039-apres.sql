-- 039 : COMPARAISON « APRÈS » des trois vues des prix avec leur photo de scripts/039-avant.sql, pour l'espace posé (app.espace_id).
-- Ce n'est PAS une migration (le test 41 le joue sur une base jetable). Procédure complète : en tête de scripts/039-avant.sql.
-- Pour chaque vue : nombre de lignes, « en trop » (lignes de la vue absentes de la photo) et « en moins » (lignes de la photo absentes de la vue),
-- comparées avec « except all » (les doublons comptent). Au moindre écart : erreur « 039 : résultat différent », ce qui fait échouer la transaction
-- (rien n'est installé). Lecture seule : rien n'est écrit, pas même dans les tables temporaires.

do $$
declare
  v_vue text; v_photo text; v_cols text; v_n bigint; v_trop bigint; v_moins bigint; v_ecart text := '';
begin
  if public.espace_courant() is null then
    raise exception '039-apres : aucun espace posé (select set_config(''app.espace_id'', ''<espace>'', true) d''abord)';
  end if;
  if to_regclass('pg_temp.avant_039_lignes') is null then
    raise exception '039-apres : pas de photo « avant » dans cette séance (jouer scripts/039-avant.sql d''abord)';
  end if;
  foreach v_vue in array array['v_td_prix_lignes', 'v_td_prix_evolution', 'v_td_articles_poids'] loop
    v_photo := case v_vue when 'v_td_prix_lignes' then 'avant_039_lignes' when 'v_td_prix_evolution' then 'avant_039_evolution' else 'avant_039_poids' end;
    -- Les colonnes de la vue, dans son ordre (la photo a en plus la colonne « espace », laissée de côté).
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_attribute a where a.attrelid = ('public.' || v_vue)::regclass and a.attnum > 0 and not a.attisdropped;
    execute format('select count(*) from public.%I', v_vue) into v_n;
    execute format('select count(*) from (select %s from public.%I except all select %s from pg_temp.%I where espace = $1) d',
                   v_cols, v_vue, v_cols, v_photo) into v_trop using public.espace_courant();
    execute format('select count(*) from (select %s from pg_temp.%I where espace = $1 except all select %s from public.%I) d',
                   v_cols, v_photo, v_cols, v_vue) into v_moins using public.espace_courant();
    raise notice '039-apres, espace %, % : % lignes, en trop = %, en moins = %', public.espace_courant(), v_vue, v_n, v_trop, v_moins;
    if v_trop <> 0 or v_moins <> 0 then
      v_ecart := v_ecart || format(' %s (en trop %s, en moins %s)', v_vue, v_trop, v_moins);
    end if;
  end loop;
  if v_ecart <> '' then
    raise exception '039 : résultat différent, espace % :%', public.espace_courant(), v_ecart;
  end if;
end $$;
