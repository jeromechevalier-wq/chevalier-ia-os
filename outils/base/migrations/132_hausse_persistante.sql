-- 132 : LA HAUSSE RESTE VISIBLE TANT QU'ELLE N'EST PAS DÉCIDÉE (décision de Jérôme du 20/12/2026 : « si ça passe de 10 à 12 et que ça reste à 12, la hausse ne doit pas disparaître, surtout pas :
-- c'est le cas du prix qui augmente pendant l'été quand personne regarde ; il faut la tracer »).
-- La règle de 131 : « en hausse » = au moins 2 dates de prix ET dernier prix > prix de l'achat PRÉCÉDENT. Défaut : 10 -> 12 -> 12 n'était plus en hausse au 2e achat à 12 (dernier = précédent).
-- La règle d'aujourd'hui : le « prix d'avant » est le prix du DERNIER jour d'achat dont le prix est DIFFÉRENT du dernier prix (le prix d'avant le dernier changement de prix), sur la même période
-- (periode_mois de l'espace), au même arrondi (6 décimales). 10, 12, 12 : avant 10, dernier 12 : en hausse (+20 %). 10, 12, 11, 11 : avant 12, dernier 11 : pas en hausse. 10, 10 : aucun prix différent :
-- pas de prix d'avant, pas en hausse. Même tolérance d'arrondi que 131 : écart de prix × quantité du dernier jour >= 0,01 €. Une décision déjà prise ne change pas (a_traiter : texte de 131 mot pour mot).
-- Ce que fait ce fichier, et RIEN d'autre (aucune table, colonne, fonction ni donnée) :
--   1. v_hausses_passage (NOUVELLE vue, UNE ligne par article) : nb_dates, date_avant, prix_avant (le prix d'avant le dernier changement), date_passage (le PREMIER jour d'achat au prix d'aujourd'hui : le jour où le prix a
--      changé ; sert à la phrase « Le prix est passé de 10 € (le 31/07) à 12 € (le 30/09) »). Passes triées, fonctions de fenêtre (lead, last_value), aucun lateral : rapide comme 131.
--   2. v_hausses_avant refaite (« create or replace », MÊMES 4 colonnes que 131, mêmes types) : une simple lecture de v_hausses_passage. Les lecteurs d'avant (assistant, MCP) suivent sans être touchés.
--   3. v_hausses_etat refaite par « create or replace » : texte de 131 mot pour mot, MÊMES colonnes dans le même ordre, sauf la règle « en hausse » (colonne interne est_hausse), qui lit le prix d'avant ci-dessus.
--      Elle ne lit pas v_hausses_passage (elle se calcule à part : aucun surcoût pour le compteur du menu) ; le test 132 prouve que les deux disent la même chose pour tous les articles.
-- POURQUOI UNE VUE NOUVELLE pour la date du passage : « create or replace view » ne retire ni n'ajoute une colonne au milieu : le 2e passage des migrations (131 rejouée après 132) échouerait sur v_hausses_avant ;
-- v_hausses_etat et v_hausses_avant gardent donc leurs colonnes exactes.
-- Les vues v_hausses_a_traiter (compteur « Prix en hausse » du menu), v_hausses_cartes et la fonction decider_hausse LISENT v_hausses_etat : elles suivent sans être touchées.
-- Effet sur les données : AUCUNE ligne écrite. Le NOMBRE d'articles en hausse change (il ne peut que MONTER ou rester : un article qui a changé de prix et dont le dernier prix a été racheté au même prix reste en hausse) :
-- à dire à Jérôme avec les comptages avant / après (règle du 15/12/2026). Une décision déjà prise reste telle quelle (acceptee, a_negocier).
-- Simplicité (règle de Jérôme du 01/12/2026) : tout est sommes, regroupements par jour et fonctions de fenêtre ; rien d'imbriqué ni de « valeur à la date de ». Un seul point un peu plus fin : « le dernier jour dont le prix diffère
-- du dernier prix » (distinct on trié) : version simple retenue (pas d'historique des changements de prix, pas de seuil sur le bruit de prix autre que l'arrondi à 6 décimales et la tolérance d'un centime).
-- Application : avec le compte propriétaire des vues, en une transaction (psql -1, lock_timeout=5s), APRÈS 131. Rejouable.
-- NE JAMAIS rejouer 131 seule sur la vraie base après 132 (elle remettrait « avant = achat précédent ») ; sinon rejouer 132 derrière.
-- Prouvée par le test 132_hausse_persistante.sql. Retour arrière : scripts/132-revenir.sql (remet le texte de 131 mot pour mot, retire v_hausses_passage).

do $$ begin
  if to_regclass('public.v_hausses_avant') is null or to_regclass('public.v_hausses_etat') is null or to_regclass('public.resultats_decisions') is null then
    raise exception '132 demande la migration 131 (v_hausses_avant, v_hausses_etat)';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. v_hausses_passage : le prix d'avant le dernier changement de prix, et le jour du changement
create or replace view public.v_hausses_passage with (security_invoker = true) as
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
  -- 132 : par fonction de fenêtre (une seule passe triée) : le jour d'achat SUIVANT et le prix du DERNIER jour de l'article, sur chaque ligne.
  select j.*, lead(j.date_prix) over w as date_suivant, last_value(j.prix_jour) over wt as prix_dernier, last_value(j.quantite_jour) over wt as quantite_dernier
    from jours0 j window w as (partition by j.article_fournisseur_id order by j.date_prix),
                        wt as (partition by j.article_fournisseur_id order by j.date_prix rows between unbounded preceding and unbounded following)
), bornes as materialized (
  select j.article_fournisseur_id, count(*)::integer as nb_dates from jours j group by j.article_fournisseur_id
), avant as materialized (
  -- Le DERNIER jour dont le prix diffère du dernier prix (au sens de la tolérance d'un centime : écart × la plus petite des deux quantités >= 0,01 €, écrit pareil dans v_hausses_etat) : c'est le prix d'avant le dernier changement ; le jour suivant est le jour du changement.
  select distinct on (j.article_fournisseur_id) j.article_fournisseur_id, j.date_prix as date_avant, j.prix_jour as prix_avant, j.date_suivant as date_passage
    from jours j
   where round(abs(j.prix_jour - j.prix_dernier) * least(j.quantite_jour, j.quantite_dernier), 6) >= 0.01
   order by j.article_fournisseur_id, j.date_prix desc
)
select b.article_fournisseur_id, b.nb_dates, a.date_avant, a.prix_avant, a.date_passage
  from bornes b
  left join avant a on a.article_fournisseur_id = b.article_fournisseur_id;

revoke all on public.v_hausses_passage from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_passage to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. v_hausses_avant : mêmes colonnes que 131, lues dans v_hausses_passage (une seule définition du prix d'avant)
create or replace view public.v_hausses_avant with (security_invoker = true) as
select p.article_fournisseur_id, p.nb_dates, p.date_avant, p.prix_avant from public.v_hausses_passage p;

revoke all on public.v_hausses_avant from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_avant to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 3. v_hausses_etat : le texte de 131, le prix d'avant = le dernier prix DIFFÉRENT du dernier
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
  -- 132 : le prix du DERNIER jour de l'article sur chaque ligne (fonction de fenêtre : une seule passe triée).
  select j.*, last_value(j.prix_jour) over wt as prix_dernier, last_value(j.quantite_jour) over wt as quantite_dernier
    from jours0 j window wt as (partition by j.article_fournisseur_id order by j.date_prix rows between unbounded preceding and unbounded following)
), bornes as materialized (
  -- 132 (VITESSE) : le premier et le dernier jour avec leur prix, et la quantité du dernier jour, en UNE passe par article (agrégats triés). Avant : jours relu deux fois par article (jointures j1 et j2 sur une CTE
  -- sans index : 49 millions de lignes écartées, 3 s pour 1 500 articles et 33 000 jours, et v_hausses_a_traiter, qui lit cette vue, jusqu'à 68 s).
  select j.article_fournisseur_id, min(j.date_prix) as date_premier, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates,
         (array_agg(j.prix_jour order by j.date_prix))[1] as prix_premier, (array_agg(j.prix_jour order by j.date_prix desc))[1] as prix_dernier,
         (array_agg(j.quantite_jour order by j.date_prix desc))[1] as quantite_dernier
    from jours j group by j.article_fournisseur_id
), avant as materialized (
  -- 132 : le DERNIER jour dont le prix diffère du dernier prix (même arrondi que les décisions) : le prix d'avant le dernier changement de prix (même règle que v_hausses_passage).
  select distinct on (j.article_fournisseur_id) j.article_fournisseur_id, j.prix_jour as prix_avant
    from jours j
   where round(abs(j.prix_jour - j.prix_dernier) * least(j.quantite_jour, j.quantite_dernier), 6) >= 0.01
   order by j.article_fournisseur_id, j.date_prix desc
), rapprochement as (
  -- Le rapprochement EN COURS (v_td_prix_lignes le joint à chaque ligne) : celui de la ligne la plus récente.
  select l.article_fournisseur_id,
         (array_agg(l.article_reference_id order by l.date_prix desc, l.ligne_id))[1] as article_reference_id,
         (array_agg(l.coefficient order by l.date_prix desc, l.ligne_id))[1] as coefficient
    from l group by l.article_fournisseur_id
), chiffres as (
  select b.article_fournisseur_id, b.nb_dates, b.date_premier, b.date_dernier,
         b.prix_premier, b.prix_dernier,
         case when b.nb_dates >= 2 then round(100 * (b.prix_dernier - b.prix_premier) / nullif(b.prix_premier, 0), 2) end as variation_pct,
         r.article_reference_id, r.coefficient,
         -- 132 : « en hausse » = au moins 2 dates de prix ET le prix du dernier jour dépasse le prix d'AVANT le dernier changement de prix (a.prix_avant : le prix du dernier jour d'achat dont le prix diffère du
         -- dernier prix), sans seuil en pourcentage : une hausse réelle, même petite, est signalée, et elle le reste tant qu'elle n'est pas décidée (10 -> 12 -> 12 : avant 10, dernier 12 : en hausse).
         -- Seule TOLÉRANCE : le bruit d'arrondi au centime du fournisseur (décision de la session du 19/12/2026) : l'écart de prix multiplié par la quantité du dernier jour doit valoir au moins 0,01 €
         -- (7 u = 10,00 € puis 3 u = 4,29 € : 0,004 € d'écart, pas une hausse). Même arrondi à 6 décimales que les décisions ; un prix d'avant nul ou négatif (avoir) ne compte pas.
         coalesce(b.nb_dates >= 2 and a.prix_avant > 0 and round(b.prix_dernier, 6) > round(a.prix_avant, 6)
                  and round((b.prix_dernier - a.prix_avant) * b.quantite_dernier, 6) >= 0.01, false) as est_hausse
    from bornes b
    left join avant a on a.article_fournisseur_id = b.article_fournisseur_id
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
