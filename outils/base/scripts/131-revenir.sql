-- 131 : RETOUR ARRIÈRE (ORDRE : si 132 est installée, scripts/132-revenir.sql d'abord ; ce fichier retire aussi v_hausses_passage au cas où). Remet v_hausses_etat au texte de 065 (mot pour mot : le seuil de 0,05 % revient) et retire la vue v_hausses_avant. Aucune table, aucune ligne touchée ;
-- les droits de v_hausses_etat restent.
-- Ce n'est PAS une migration (joué par le test 131, et EN TÊTE des tests 45 à 50, 52, 53, 54 et 66, qui repartent d'une base d'avant : leur règle est celle de 065 et d'avant).
-- ORDRE : CE fichier d'abord, avant 066-revenir, 065-revenir et les suivants. Sans 065 (pas de v_prix_reference), il ne fait rien.
-- Utilisation : compte propriétaire des vues, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction (set local lock_timeout = '5s'). Rejouable.

select (to_regclass('public.v_prix_reference') is not null and to_regclass('public.v_hausses_etat') is not null) as r131_065 \gset
\if :r131_065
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

drop view if exists public.v_hausses_avant;
-- 132 (v_hausses_passage, la source de v_hausses_avant depuis 132) : retirée après elle (rien d'autre ne la lit). Sans 132, elle n'existe pas.
drop view if exists public.v_hausses_passage;
\endif
