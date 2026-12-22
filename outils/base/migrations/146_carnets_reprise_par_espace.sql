-- 146 : LA REPRISE DES CARNETS FILTRE EXPLICITEMENT PAR ESPACE (correctif de 137, 22/12/2026 ; après 137).
-- PAS ENCORE INSTALLÉE. MODIFIE DES DONNÉES EXISTANTES : NON. Ce fichier ne relance PAS la reprise, ne refait et ne modifie AUCUN carnet, n'écrit aucune ligne :
-- trois corps de fonctions redéfinis (« create or replace »), leurs droits redits, rien d'autre (aucune table, colonne, vue, déclencheur, ligne de registre ni de
-- mode d'emploi). Un fichier de comptage avant / après est donc inutile (aucune donnée ne change) : le contrôle d'installation est la lecture des trois corps.
--
-- LE DÉFAUT : dans 137, trois fonctions lisaient « les articles de l'espace posé » dans une vue (v_td_prix_lignes, v_carnets_hausses_ecarts) SANS condition
-- sur l'espace : elles comptaient sur la sécurité par ligne pour ne voir que l'espace posé. Un compte qui passe outre la sécurité par ligne (un superutilisateur,
-- un compte BYPASSRLS : le mode normal de outils/base/tester.js) lit alors les articles de TOUS les espaces ; la garde de refaire_carnets_article (« l'article
-- n'est pas dans l'espace posé ») refuse le premier article d'un autre espace, et tout est annulé. Dans une base où le compte propriétaire est soumis à la
-- sécurité par ligne forcée, le résultat était juste ; mais le code ne doit pas dépendre de la sécurité par ligne pour être juste.
--
-- CE QUE FAIT CE FICHIER (corps de 137 mot pour mot, UNE condition ajoutée dans chacun, marquée « 146 ») :
--   1. carnets_reprendre(lot, refaits) : dans la boucle sur les espaces, les identifiants d'articles lus dans v_td_prix_lignes sont ceux dont l'article
--      (articles_fournisseur) porte l'espace de la boucle.
--   2. carnets_refaire_tout() : même condition, avec l'espace posé (sans elle, un superutilisateur comptait les articles de tous les espaces : refus
--      « trop_d_articles » à tort, ou refus de la garde).
--   3. carnets_passage_du_jour(lot) : les articles montrés par la vue de contrôle sont ceux de l'espace posé (l'autre moitié de la lecture portait déjà
--      « c.espace_id = v_espace »).
-- Pour un compte soumis à la sécurité par ligne, la condition ajoutée ne retire rien : mêmes articles, même ordre, même résultat.
-- NON CHANGÉ : refaire_carnets_article et carnets_achats_article (elles filtraient déjà chaque lecture par l'espace posé) ; les cinq vues (security_invoker :
-- une vue se lit sous les droits et la sécurité par ligne de l'appelant, c'est leur contrat ; les fonctions ci-dessus ne s'y fient plus).
--
-- REJEU : tout rejeu va jusqu'à la DERNIÈRE migration. APRÈS un rejeu de 137 (qui remet les trois corps d'avant), REJOUER 146. Rejouable (create or replace).
-- Retour arrière : scripts/146-revenir.sql (remet les trois corps de 137 ; ne touche aucune donnée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.carnets_reprendre(integer, integer)') is null or to_regprocedure('public.carnets_refaire_tout()') is null
     or to_regprocedure('public.carnets_passage_du_jour(integer)') is null or to_regprocedure('public.refaire_carnets_article(uuid)') is null
     or to_regclass('public.v_carnets_hausses_ecarts') is null then
    raise exception '146 demande la migration 137 (carnets du coût des hausses)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Tous les articles achetés de l'espace posé (corps de 137, 4.4 ; seule la ligne « 146 » change)
create or replace function public.carnets_refaire_tout() returns integer
language plpgsql
set search_path = public, pg_temp
set plan_cache_mode = force_custom_plan as $$
declare v_a uuid; v_n integer := 0; v_ids uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(s.x order by s.x), '{}') into v_ids
    from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null
             and exists (select 1 from public.articles_fournisseur a where a.id = v.article_fournisseur_id and a.espace_id = v_espace)) s;   -- 146 : l'espace, explicitement
  if cardinality(v_ids) > 2000 then
    raise exception 'Carnets : % articles dans l''espace %, utilise la reprise par lots (call public.carnets_reprendre())', cardinality(v_ids), v_espace
      using errcode = 'P0001', detail = 'trop_d_articles';
  end if;
  foreach v_a in array v_ids loop
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ 2. La reprise de l'historique, par lots (corps de 137, 4.5 ; seule la ligne « 146 » change)
-- Pas de « set search_path » ici : PostgreSQL interdit de valider dans une procédure qui porte un réglage ; tous les noms sont écrits avec leur schéma.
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
      from (select distinct v.article_fournisseur_id as x from public.v_td_prix_lignes v where v.article_fournisseur_id is not null
               and exists (select 1 from public.articles_fournisseur a where a.id = v.article_fournisseur_id and a.espace_id = v_e)) s;   -- 146 : l'espace de la boucle, explicitement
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
end $$;

-- ------------------------------------------------------------------ 3. Le passage du jour (corps de 137, 4.6 ; seule la ligne « 146 » change)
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
             and exists (select 1 from public.articles_fournisseur a where a.id = e.article_fournisseur_id and a.espace_id = v_espace)   -- 146 : l'espace, explicitement
          union
          select c.article_fournisseur_id from public.carnets_hausses c
           where c.espace_id = v_espace and c.sorte = 'annuel' and c.archive_le is null
           group by c.article_fournisseur_id having max(c.date_depart) < v_janvier) s;
  foreach v_a in array v_ids[1:v_lot] loop
    v_t := v_t + 1;
    if public.refaire_carnets_article(v_a) = 'refait' then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('traites', v_t, 'refaits', v_n, 'restants', greatest(cardinality(v_ids) - v_lot, 0));
end $$;

-- ------------------------------------------------------------------ 4. Les droits, redits (ceux de 137 : « create or replace » les garde, on ne s'y fie pas)
-- carnets_refaire_tout() et la procédure carnets_reprendre() : à PERSONNE (propriétaire seul). Le passage du jour : la porte seulement.
revoke all on function public.carnets_refaire_tout() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on procedure public.carnets_reprendre(integer, integer) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.carnets_passage_du_jour(integer) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.carnets_passage_du_jour(integer) to porte;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
