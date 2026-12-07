-- 065 : LA RÈGLE D'ÉTAT « une négociation ne disparaît jamais d'un écran » (négociations PR 6, décision de Jérôme du 06/12/2026). Installée sur la base de test et la base réelle de l'espace pilote le 07/12/2026.
-- UNE seule vue refaite : v_hausses_etat (texte de 051 mot pour mot, mêmes colonnes dans le même ordre, jamais « drop view »). Seuls changent la colonne « a_traiter »
-- et la seconde jointure qu'il lui faut :
--   1. décision « a_negocier » SANS aucun résultat en cours (négociation ouverte) : jamais « à traiter », quoi qu'il arrive (prix remonté, rapprochement changé,
--      période glissante) ;
--   2. la branche « le prix a remonté depuis la décision » ne joue plus après un résultat « obtenu » : le prix de comparaison est le prix OBTENU (au centime, achat
--      daté après le jour du résultat, même rapprochement) ;
--   3. tout le reste (refusé, prix accepté, rapprochement ou coefficient changé, période glissante, article pas en hausse) est inchangé.
-- Aucune table, aucune fonction, aucune ligne touchée. v_hausses_a_traiter, v_hausses_cartes et decider_hausse suivent seuls (ils lisent la vue) : le compteur
-- « Hausses de prix » ne compte plus les négociations ouvertes, et un second « À négocier » sur une négociation ouverte ne crée rien.
-- Application sur la vraie base : avec le compte propriétaire des vues, en une transaction (psql -1, lock_timeout=5s), APRÈS 051 (063 et 064 non requises). Rejouable.
-- NE JAMAIS rejouer 044 ou 051 seule sur la vraie base après 065 (elles remettraient l'ancienne règle) ; sinon rejouer 065 derrière.
-- Prouvée par le test 66_regle_etat_negociation.sql. Retour arrière : scripts/065-revenir.sql.

do $$ begin
  if to_regclass('public.v_prix_reference') is null or to_regclass('public.v_hausses_etat') is null or to_regclass('public.resultats_decisions') is null then
    raise exception '065 demande la migration 051 (v_hausses_etat, prix de référence)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), bornes as (
  select j.article_fournisseur_id, min(j.date_prix) as date_premier, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates
    from jours j group by j.article_fournisseur_id
), rapprochement as (
  -- Le rapprochement EN COURS (v_td_prix_lignes le joint à chaque ligne) : celui de la ligne la plus récente.
  select l.article_fournisseur_id,
         (array_agg(l.article_reference_id order by l.date_prix desc, l.ligne_id))[1] as article_reference_id,
         (array_agg(l.coefficient order by l.date_prix desc, l.ligne_id))[1] as coefficient
    from l group by l.article_fournisseur_id
), chiffres as (
  select b.article_fournisseur_id, b.nb_dates, b.date_premier, b.date_dernier,
         j1.prix_jour as prix_premier, j2.prix_jour as prix_dernier,
         case when b.nb_dates >= 2 then round(100 * (j2.prix_jour - j1.prix_jour) / nullif(j1.prix_jour, 0), 2) end as variation_pct,
         r.article_reference_id, r.coefficient
    from bornes b
    join jours j1 on j1.article_fournisseur_id = b.article_fournisseur_id and j1.date_prix = b.date_premier
    join jours j2 on j2.article_fournisseur_id = b.article_fournisseur_id and j2.date_prix = b.date_dernier
    left join rapprochement r on r.article_fournisseur_id = b.article_fournisseur_id
)
select c.article_fournisseur_id, c.nb_dates, c.date_premier, c.date_dernier, c.prix_premier, c.prix_dernier, c.variation_pct,
       c.article_reference_id, c.coefficient,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false) as en_hausse,
       d.id as decision_id, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id as reference_decision, d.coefficient_decision,
       d.decide_par, d.decide_le, d.par_ou as decide_par_ou,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false)
         and (d.id is null
              or (not (d.decision = 'a_negocier' and rc.id is null)
                  and ((r.id is null and round(c.prix_dernier, 6) > round(d.prix_decision, 6) and c.date_dernier >= d.date_vue)
                       or c.article_reference_id is distinct from d.article_reference_id
                       or c.coefficient is distinct from d.coefficient_decision
                       or c.date_premier > d.date_vue
                       or (r.id is not null and c.date_dernier > (r.saisi_le at time zone 'Europe/Paris')::date
                           and c.article_reference_id is not distinct from d.article_reference_id
                           and c.coefficient is not distinct from d.coefficient_decision
                           and round(c.prix_dernier, 2) > round(r.prix_obtenu, 2))))) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu'
  -- 065 : le résultat en cours QUEL QU'IL SOIT (obtenu ou refusé) : sans lui, la négociation est ouverte. Un seul par décision (index unique de 048).
  left join public.resultats_decisions rc on rc.decision_id = d.id and rc.archive_le is null;
