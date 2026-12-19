-- 044 : RETOUR ARRIÈRE. Remet la fenêtre de 12 mois écrite en dur (textes de 035 et de 043, à l'identique) dans v_td_articles_poids et v_hausses_etat,
-- retire v_hausses_cartes, v_reglages_achats, regler_periode_achats et periode_mois(), et retire à la porte le droit d'écrire dans reglages_achats.
-- Ce n'est PAS une migration (le test 46 le joue sur une base jetable).
--
-- GARDÉ exprès : la table reglages_achats et ses lignes (le réglage choisi reste lisible et dans le journal), sa garde, son registre, son mode d'emploi,
-- et liste_periodes_mois() (la contrainte de liste de la table l'utilise). Aucune ligne n'est écrite ni effacée.
-- ORDRE : 044-revenir AVANT 043-revenir (043-revenir retire v_hausses_etat, que 044-revenir remet ; 043-revenir retire aussi v_hausses_cartes si elle
-- est encore là).
--
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/044-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/044_periode_achats.sql.
-- ORDRE avec 131 : 131-revenir AVANT (ce fichier refuse tant que 131 est installée).
-- ORDRE avec 046 : 046-revenir AVANT 044-revenir (ce fichier refuse tant que 046 est installée : il retirerait sans le dire la vue de 046).

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 051 (02/12/2026) : refus tant que 051 est installée (051-revenir d'abord) : 051 a refait v_hausses_etat et v_negociations, et ses vues lisent les tables de 043 et 048.
-- 131 (19/12/2026) : refus tant que 131 est installée (131-revenir d'abord) : 131 a refait v_hausses_etat (en hausse sans seuil) et ajouté v_hausses_avant ; ce retour arrière remettrait un
-- texte plus ancien par-dessus sans le dire. Ordre complet : 131-revenir, 065-revenir (ou celles qui sont installées), 051-revenir, 046-revenir, puis celui-ci.
select (to_regclass('public.v_hausses_avant') is not null) as revenir_044_bloque_131 \gset
\if :revenir_044_bloque_131
do $$ begin raise exception '044-revenir : la migration 131 est installée : joue d''abord scripts/131-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif
select (to_regclass('public.v_prix_reference') is not null) as revenir_044_bloque_051 \gset
\if :revenir_044_bloque_051
do $$ begin raise exception '044-revenir : la migration 051 est installée : joue d''abord scripts/051-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif
select coalesce(pg_get_viewdef(to_regclass('public.v_hausses_cartes')) ~ 'couverture', false) as revenir_044_bloque \gset
\if :revenir_044_bloque
do $$ begin raise exception '044-revenir : la migration 046 est installée : joue d''abord scripts/046-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

drop view if exists public.v_hausses_cartes;
drop view if exists public.v_reglages_achats;

do $$ begin
  if to_regclass('public.v_td_articles_poids') is not null then
    execute $v$
create or replace view public.v_td_articles_poids with (security_invoker = true) as
with lignes as (
  -- Chaque ligne de facture UNE fois (v_td_prix_lignes a des jointures), sur les 12 derniers mois (heure de Paris).
  select distinct on (l.ligne_id) l.ligne_id, l.article_fournisseur_id, l.facture_id, l.montant_ht
    from public.v_td_prix_lignes l
   where l.article_fournisseur_id is not null
     and l.date_prix >= (((now() at time zone 'Europe/Paris')::date - interval '12 months')::date)
   order by l.ligne_id
), par_article as (
  select a.id as article_fournisseur_id,
         coalesce(sum(x.montant_ht), 0)::numeric as achete,
         count(distinct x.facture_id)::integer as nb_factures
    from public.articles_fournisseur a
    left join lignes x on x.article_fournisseur_id = a.id
   group by a.id
), rangs as (
  select p.article_fournisseur_id, p.achete, p.nb_factures,
         sum(p.achete) over () as total,
         sum(p.achete) over (order by p.achete desc, p.article_fournisseur_id rows between unbounded preceding and current row) as cumul
    from par_article p
)
select r.article_fournisseur_id,
       r.achete as achete_ht_12_mois,
       r.nb_factures as nb_factures_12_mois,
       case when r.achete <= 0 or r.total <= 0 then 'C'
            else public.classe_poids(coalesce(lag(r.cumul / nullif(r.total, 0)) over (order by r.achete desc, r.article_fournisseur_id), 0))
       end as poids
  from rangs r
$v$;
  end if;
  if to_regclass('public.v_hausses_etat') is not null then
    execute $v$
create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - interval '12 months')::date)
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
              or round(c.prix_dernier, 6) > round(d.prix_decision, 6)
              or c.article_reference_id is distinct from d.article_reference_id
              or c.coefficient is distinct from d.coefficient_decision
              or c.date_premier > d.date_vue) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
$v$;
  end if;
end $$;

drop function if exists public.regler_periode_achats(integer, text, uuid);
drop function if exists public.periode_mois();
do $$ begin
  if to_regclass('public.reglages_achats') is not null then
    revoke insert, update on public.reglages_achats from porte;
  end if;
end $$;
