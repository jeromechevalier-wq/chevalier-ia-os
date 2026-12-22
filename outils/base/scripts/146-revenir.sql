-- 146 : RETOUR ARRIÈRE (pas une migration ; joué par le test 146). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), avec l'accord du propriétaire. Rejouable, et sans effet si 137 n'est pas installée.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : aucun carnet n'est refait ni modifié. Il remet, mot pour mot, les trois corps de 137 (carnets_refaire_tout,
-- carnets_reprendre, carnets_passage_du_jour) : ces trois fonctions comptent de nouveau sur la sécurité par ligne pour se limiter à l'espace posé (justes pour
-- un compte soumis à la sécurité par ligne ; refus « l'article n'est pas dans l'espace posé » pour un compte qui passe outre).
-- Pour tout remettre : migrations/146_carnets_reprise_par_espace.sql (rejouable).
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $revenir$ begin
  if to_regprocedure('public.refaire_carnets_article(uuid)') is null then
    raise notice '146-revenir : la migration 137 n''est pas installée, rien à remettre';
    return;
  end if;

  -- Corps de 137 (4.4), mot pour mot.
  execute $f$
create or replace function public.carnets_refaire_tout() returns integer
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid; v_n integer := 0; v_ids uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null) s;
  if cardinality(v_ids) > 2000 then
    raise exception 'Carnets : % articles dans l''espace %, utilise la reprise par lots (call public.carnets_reprendre())', cardinality(v_ids), v_espace
      using errcode = 'P0001', detail = 'trop_d_articles';
  end if;
  foreach v_a in array v_ids loop
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$
  $f$;

  -- Corps de 137 (4.5), mot pour mot.
  execute $f$
create or replace procedure public.carnets_reprendre(p_lot integer default 200, inout p_refaits integer default 0)
language plpgsql as $$
declare
  v_espaces text[]; v_e text; v_ids uuid[]; v_i integer; v_j integer; v_n integer; v_lot integer := greatest(coalesce(p_lot, 200), 1);
  v_qui text := coalesce(nullif(btrim(coalesce(current_setting('app.utilisateur', true), '')), ''), 'migration');
begin
  p_refaits := 0;
  v_espaces := public.espaces_connus();
  commit;   -- espaces_connus() touche un instant le journal (050) : on relâche tout de suite
  foreach v_e in array v_espaces loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.utilisateur', v_qui, true);
    select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
      from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null) s;
    commit;
    v_i := 1;
    while v_i <= cardinality(v_ids) loop
      -- L'espace et la personne sont perdus à chaque validation : on les repose.
      perform set_config('app.espace_id', v_e, true);
      perform set_config('app.utilisateur', v_qui, true);
      v_n := 0;
      for v_j in v_i .. least(v_i + v_lot - 1, cardinality(v_ids)) loop
        if public.refaire_carnets_article(v_ids[v_j]) = 'refait' then v_n := v_n + 1; end if;
      end loop;
      commit;
      p_refaits := p_refaits + v_n;
      raise notice '137 reprise : espace %, articles % à % sur %, % refait(s)', v_e, v_i, least(v_i + v_lot - 1, cardinality(v_ids)), cardinality(v_ids), v_n;
      v_i := v_i + v_lot;
    end loop;
  end loop;
end $$
  $f$;

  -- Corps de 137 (4.6), mot pour mot.
  execute $f$
create or replace function public.carnets_passage_du_jour(p_lot integer default 200) returns jsonb
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare
  v_espace text := public.espace_obligatoire(); v_ids uuid[]; v_a uuid; v_n integer := 0; v_t integer := 0; v_lot integer := greatest(coalesce(p_lot, 200), 1);
  v_janvier date := make_date(extract(year from (now() at time zone 'Europe/Paris'))::integer, 1, 1);
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select e.article_fournisseur_id as x from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id is not null and e.sens <> 'date_trop_ancienne'
          union
          select c.article_fournisseur_id from public.carnets_hausses c
           where c.espace_id = v_espace and c.sorte = 'annuel' and c.archive_le is null
           group by c.article_fournisseur_id having max(c.date_depart) < v_janvier) s;
  foreach v_a in array v_ids[1:v_lot] loop
    v_t := v_t + 1;
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('traites', v_t, 'refaits', v_n, 'restants', greatest(cardinality(v_ids) - v_lot, 0));
end $$
  $f$;

  -- Les droits de 137, redits.
  revoke all on function public.carnets_refaire_tout() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  revoke all on procedure public.carnets_reprendre(integer, integer) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  revoke all on function public.carnets_passage_du_jour(integer) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  grant execute on function public.carnets_passage_du_jour(integer) to porte;
end $revenir$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
