-- 132 : RETOUR ARRIÈRE. Remet v_hausses_etat et v_hausses_avant au texte de 131 (mot pour mot : « prix d'avant = l'achat précédent le dernier ») et retire la vue v_hausses_passage. Aucune table, aucune ligne touchée ;
-- les droits de v_hausses_etat restent, ceux de v_hausses_avant sont remis comme en 131.
-- Ce n'est PAS une migration (joué par le test 132, et EN TÊTE du test 131, qui prouve la règle de 131).
-- ORDRE : CE fichier d'abord, avant 131-revenir (qui remet le texte de 065). Sans v_hausses_passage (132 pas installée), il ne fait rien (rejouable).
-- Utilisation : compte propriétaire des vues, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

select (to_regclass('public.v_hausses_passage') is not null and to_regclass('public.v_hausses_etat') is not null) as r132_pass \gset
\if :r132_pass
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

drop view if exists public.v_hausses_avant;
drop view if exists public.v_hausses_passage;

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
\endif
