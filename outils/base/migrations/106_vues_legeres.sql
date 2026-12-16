-- 106 : une VUE LÉGÈRE des négociations, v_negociations_etats (PERF1 · P3, performance des écrans, 15/12/2026). Lecture seule : aucune table, aucune colonne, aucun index,
-- aucune fonction, aucune ligne écrite ni réécrite.
-- PLAN : PAS ENCORE INSTALLÉE. Installable SEULE, par son fichier, sur une base qui a 043 (decisions_hausses) et 048 (resultats_decisions), avec le compte propriétaire des vues,
-- en une transaction (psql -1, lock_timeout=5s). Sauvegarde avant, répétition à blanc, accord de Jérôme, chaque espace.
-- APRÈS UN REJEU DE 007 (droits des robots), REJOUER 106 : 007 redonne des droits sur les vues ; les « revoke » de 106 remettent les siens.
--
-- Pourquoi : v_negociations (052) recalcule à chaque lecture le surcoût de TOUS les articles (CTE « materialized » cartes et calcul, sur v_hausses_cartes et
-- v_hausses_calcul_surcout) ; le chiffre « Négociations » du menu et la colonne des statuts des fournisseurs ne lisent aucune colonne de surcoût.
-- Ce que fait ce fichier : UNE vue, v_negociations_etats (security_invoker), la liste des négociations avec seulement leur état et leurs dates.
--   - Elle lit SEULEMENT trois tables : decisions_hausses, resultats_decisions, articles_fournisseur. Aucune autre vue (pas de vues imbriquées), aucune valeur « à la date de ».
--   - Douze colonnes, mêmes noms, mêmes types et mêmes expressions que v_negociations (052, section 7, recopiées mot pour mot) : decision_id, article_fournisseur_id,
--     fournisseur_id, etat, depuis, decide_le, decision_archivee_le, terminee_sans_resultat, designation, reference_fournisseur, saisi_le, fin_le.
--   - Mêmes lignes que v_negociations : celle-ci n'a en plus que des jointures qui ne changent pas le nombre de lignes (jour et mois : une ligne chacune ;
--     fournisseurs et articles_reference : jointures gauches par clé primaire ; cartes et calcul : jointures gauches, une ligne par article). Prouvé par le test 106.
-- Calculs : jointures par égalité et un « case » recopié. Rien de stocké.
-- Droits : comme v_negociations : lecture pour porte, robot_reflets et indicateurs ; rien pour public, robot_courrier, robot_lecture.
-- Le navigateur la lit d'abord (statuts des fournisseurs, chiffre « Négociations » du menu) ; sans elle, il se replie seul sur v_negociations.
-- Rejouable (deux fois de suite sans erreur). Retour arrière : scripts/106-revenir.sql (retire la vue, rien d'autre). Prouvée par tests/106_vues_legeres.sql.

do $$ begin
  if to_regclass('public.decisions_hausses') is null or to_regclass('public.resultats_decisions') is null or to_regclass('public.articles_fournisseur') is null
     or not exists (select 1 from pg_roles where rolname = 'porte') or not exists (select 1 from pg_roles where rolname = 'robot_reflets')
     or not exists (select 1 from pg_roles where rolname = 'indicateurs') then
    raise exception '106 demande les migrations 043 et 048 (decisions_hausses, resultats_decisions, articles_fournisseur) et les rôles porte, robot_reflets et indicateurs';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La vue légère (expressions de v_negociations, 052, recopiées mot pour mot)
create or replace view public.v_negociations_etats with (security_invoker = true) as
select d.id as decision_id, d.article_fournisseur_id, af.fournisseur_id, e.etat,
       coalesce((r.saisi_le at time zone 'Europe/Paris')::date, (d.decide_le at time zone 'Europe/Paris')::date) as depuis,
       d.decide_le, d.archive_le as decision_archivee_le,
       (r.id is null and d.archive_le is not null) as terminee_sans_resultat,
       af.designation, af.reference as reference_fournisseur, r.saisi_le,
       case when e.etat = 'terminee' then (d.archive_le at time zone 'Europe/Paris')::date end as fin_le
  from public.decisions_hausses d
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null
  join public.articles_fournisseur af on af.id = d.article_fournisseur_id
  -- L'état, calculé une fois (le « case » de 052 mot pour mot) : fin_le le relit.
  cross join lateral (
    select case when r.resultat = 'refuse' then 'refusee'
                when r.resultat = 'obtenu' and d.archive_le is null then 'negociee'
                when r.resultat = 'obtenu' then 'terminee'
                when d.archive_le is not null then 'terminee'
                else 'a_negocier' end as etat
  ) e
 where d.decision = 'a_negocier';
comment on view public.v_negociations_etats is 'Les négociations, sans le surcoût (106) : état et dates seulement, mêmes lignes et mêmes valeurs que v_negociations sur ces douze colonnes. Lue par le chiffre « Négociations » du menu et les statuts des fournisseurs ; repli sur v_negociations si elle manque.';

-- ------------------------------------------------------------------ 2. Les droits (comme v_negociations ; 007 les redonne à chaque rejeu : ces « revoke » les reprennent)
revoke all on public.v_negociations_etats from public, porte, robot_reflets, indicateurs;
grant select on public.v_negociations_etats to porte, robot_reflets, indicateurs;
