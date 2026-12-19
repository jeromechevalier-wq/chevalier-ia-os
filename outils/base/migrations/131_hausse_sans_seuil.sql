-- 131 : « EN HAUSSE » SANS SEUIL (décision de Jérôme du 19/12/2026 : « il faut qu'il y ait eu une hausse, aussi petite soit-elle, on doit le signaler »).
-- La règle d'avant (043, 044, 051, 065) : au moins 2 dates de prix ET une variation du PREMIER au dernier prix d'au moins 0,05 % (« variation_pct >= 0.05 »).
-- La règle d'aujourd'hui : au moins 2 dates de prix ET le prix du dernier jour est STRICTEMENT supérieur au prix du jour d'achat d'AVANT (l'achat précédent le dernier),
-- au même arrondi (6 décimales) que les décisions ; plus aucun seuil en %, seulement une tolérance d'arrondi (écart × quantité du dernier jour >= 0,01 €). Un prix d'avant nul ou négatif (avoir) ne compte pas (comme avant, où la variation restait vide).
-- Zigzag 10 -> 12 -> 11 : pas en hausse (11 contre 12) ; 12 -> 10 -> 11 : en hausse (11 contre 10). Décision prise seul (19/12) : « prix d'avant » = l'achat précédent
-- le dernier ; l'autre voie, comparer au premier prix de la période, ne change qu'une condition.
-- Ce que fait ce fichier, et RIEN d'autre (aucune table, colonne, fonction, droit ni donnée) :
--   1. v_hausses_etat refaite par « create or replace » : texte de 065 mot pour mot, MÊMES colonnes dans le même ordre, sauf la règle « en hausse » (colonne en_hausse et
--      début de a_traiter), calculée UNE fois dans la CTE « chiffres » (colonne interne est_hausse). Les conditions de a_traiter (065) ne changent pas, ni les prix de
--      référence (051), ni la colonne variation_pct (premier -> dernier : elle garde son sens, c'est une autre colonne de l'écran).
--   2. v_hausses_avant (NOUVELLE vue) : le prix et la date du jour d'achat d'avant le dernier, pour dire « Le prix est passé de X (le jj/mm) à Y (le jj/mm) » ;
--      même fenêtre, même prix du jour, même unité de référence que v_hausses_etat. v_hausses_etat ne la lit pas (elle se calcule à part : aucun surcoût de lecture pour
--      le compteur du menu) ; le test 131 prouve que les deux disent la même chose.
-- POURQUOI PAS deux colonnes de plus dans v_hausses_etat : « create or replace view » ne retire jamais une colonne ; les rejeux de 043, 044, 051 (le 2e passage de
-- tester.js, et les tests 45 à 54 qui repartent d'avant) échoueraient (« cannot drop columns from view »). Une vue à part se retire sans rien casser.
-- Les vues v_hausses_a_traiter (compteur « Prix en hausse » du menu), v_hausses_cartes et la fonction decider_hausse LISENT v_hausses_etat : elles suivent sans être touchées
-- (une seule définition de « en hausse », jamais deux).
-- Effet sur les données : AUCUNE ligne écrite. Le NOMBRE d'articles en hausse change (il peut monter OU baisser : les hausses sous 0,05 % entrent ; 10 -> 12 -> 12 et certains zigzags sortent) :
-- à dire à Jérôme avec les comptages avant / après (règle du 15/12/2026). Une décision déjà prise reste telle quelle (acceptee, a_negocier) ; sur un article qui n'est plus
-- en hausse elle ne se lit plus que par sa pastille (comportement de etatZone, hausses-logique.js).
-- Application : avec le compte propriétaire des vues, en une transaction (psql -1, lock_timeout=5s), APRÈS 065 (et 051). Rejouable.
-- NE JAMAIS rejouer 043, 044, 051 ou 065 seule sur la vraie base après 131 (elles remettraient le seuil de 0,05 %) ; sinon rejouer 131 derrière.
-- Prouvée par le test 131_hausse_sans_seuil.sql. Retour arrière : scripts/131-revenir.sql (remet le texte de 065 mot pour mot, retire v_hausses_avant).

do $$ begin
  if to_regclass('public.v_prix_reference') is null or to_regclass('public.v_hausses_etat') is null or to_regclass('public.resultats_decisions') is null then
    raise exception '131 demande la migration 065 (v_hausses_etat, prix de référence)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. v_hausses_avant : le prix et la date du jour d'achat d'avant le dernier (même fenêtre que v_hausses_etat)
create or replace view public.v_hausses_avant with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours0 as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour, sum(l.quantite) as quantite_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), jours as (
  -- 131 : le jour d'achat PRÉCÉDENT (date et prix) par fonction de fenêtre : une seule passe triée, au lieu d'une recherche par article.
  select j.*, lag(j.date_prix) over w as date_avant, lag(j.prix_jour) over w as prix_avant
    from jours0 j window w as (partition by j.article_fournisseur_id order by j.date_prix)
), bornes as (
  select j.article_fournisseur_id, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates
    from jours j group by j.article_fournisseur_id
)
select b.article_fournisseur_id, b.nb_dates, j2.date_avant, j2.prix_avant
  from bornes b
  join jours j2 on j2.article_fournisseur_id = b.article_fournisseur_id and j2.date_prix = b.date_dernier;

-- Droits comme les autres vues des hausses (043) : les trois rôles lisent, jamais public.
revoke all on public.v_hausses_avant from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_avant to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. v_hausses_etat : le texte de 065, la règle « en hausse » sans seuil
create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours0 as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour, sum(l.quantite) as quantite_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), jours as (
  -- 131 : le jour d'achat PRÉCÉDENT (date et prix) par fonction de fenêtre : une seule passe triée, au lieu d'une recherche par article.
  select j.*, lag(j.date_prix) over w as date_avant, lag(j.prix_jour) over w as prix_avant
    from jours0 j window w as (partition by j.article_fournisseur_id order by j.date_prix)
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
         r.article_reference_id, r.coefficient,
         -- 131 : « en hausse » = au moins 2 dates de prix ET le prix du dernier jour dépasse celui du jour d'achat d'avant (j2.prix_avant), sans seuil en pourcentage : une
         -- hausse réelle, même petite, est signalée. Seule TOLÉRANCE : le bruit d'arrondi au centime du fournisseur (décision de la session du 19/12/2026) : l'écart de prix
         -- multiplié par la quantité du dernier jour doit valoir au moins 0,01 € (7 u = 10,00 € puis 3 u = 4,29 € : 0,004 € d'écart, pas une hausse). Même arrondi à 6 décimales
         -- que les décisions ; un prix d'avant nul ou négatif (avoir) ne compte pas (comme avant : variation vide).
         coalesce(b.nb_dates >= 2 and j2.prix_avant > 0 and round(j2.prix_jour, 6) > round(j2.prix_avant, 6)
                  and round((j2.prix_jour - j2.prix_avant) * j2.quantite_jour, 6) >= 0.01, false) as est_hausse
    from bornes b
    join jours j1 on j1.article_fournisseur_id = b.article_fournisseur_id and j1.date_prix = b.date_premier
    join jours j2 on j2.article_fournisseur_id = b.article_fournisseur_id and j2.date_prix = b.date_dernier
    left join rapprochement r on r.article_fournisseur_id = b.article_fournisseur_id
)
select c.article_fournisseur_id, c.nb_dates, c.date_premier, c.date_dernier, c.prix_premier, c.prix_dernier, c.variation_pct,
       c.article_reference_id, c.coefficient,
       c.est_hausse as en_hausse,
       d.id as decision_id, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id as reference_decision, d.coefficient_decision,
       d.decide_par, d.decide_le, d.par_ou as decide_par_ou,
       c.est_hausse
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
