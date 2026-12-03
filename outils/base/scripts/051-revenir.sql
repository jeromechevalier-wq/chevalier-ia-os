-- 051 : RETOUR ARRIÈRE. Remet les deux vues que 051 a refaites (v_hausses_etat : texte de 044, à l'identique ; v_negociations : texte de 048, à l'identique),
-- retire ce que 051 a ajouté pour lire et écrire le prix de référence et les contestations : les cinq vues (v_lignes_prix_reference, v_prix_reference,
-- v_contestations, v_contestations_a_traiter, v_resultats_contestations) et les trois fonctions (contester_prix_ligne, noter_resultat_contestation,
-- accepter_prix_ligne) ; retire à la porte le droit d'écrire dans contestations et resultats_contestations (ajouter, archiver).
-- Ce n'est PAS une migration (le test 52 le joue sur une base jetable ; les tests 45 à 50 le jouent au début pour repartir de la base de 050 sans 051).
--
-- GARDÉ exprès : les tables contestations et resultats_contestations et leurs lignes (ce qui a été contesté et noté reste lisible et dans le journal), leurs
-- gardes, leur registre, leur mode d'emploi, et liste_resultats_contestation() (la contrainte de liste l'utilise). Aucune ligne n'est écrite ni effacée.
-- Une décision « Acceptée » écrite par accepter_prix_ligne reste une décision comme les autres (decisions_hausses, 043).
-- Après ce retour : la date de fin d'un prix obtenu refait passer la négociation « Terminée » (règle de 048), et un article ne revient plus « à traiter »
-- quand son prix dépasse le prix négocié (règle de 043 seule). L'écran et l'assistant se replient seuls (vues absentes : pas d'alarme, sans erreur).
--
-- ORDRE complet des retours arrière : 053-revenir, puis 052-revenir (ce fichier refuse tant que 052 est installée), CE fichier, puis 049-revenir, 048-revenir (qui refuse tant que 051 est installée), 047-revenir, 046-revenir,
-- 044-revenir, 043-revenir.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/051-revenir.sql
--   commit;
-- Rejouable : sans 051, il remet les deux vues à l'identique (sans effet) et ne retire rien. Après un retour arrière, la prochaine installation se refait
-- par migrations/051_prix_reference.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
-- 052 (03/12/2026) : refus tant que 052 est installée (052-revenir d'abord) : 052 a refait v_prix_reference, v_lignes_prix_reference et v_negociations, et ses vues et fonctions lisent les tables de 051.
select (to_regclass('public.v_discussions') is not null) as revenir_051_bloque_052 \gset
\if :revenir_051_bloque_052
do $$ begin raise exception '051-revenir : la migration 052 est installée : joue d''abord scripts/052-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

do $$ begin
  -- v_hausses_etat : le texte de 044 (seulement si 044 est installée : sa borne lit periode_mois()).
  if to_regclass('public.v_hausses_etat') is not null and to_regprocedure('public.periode_mois()') is not null then
    execute $v$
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
              or round(c.prix_dernier, 6) > round(d.prix_decision, 6)
              or c.article_reference_id is distinct from d.article_reference_id
              or c.coefficient is distinct from d.coefficient_decision
              or c.date_premier > d.date_vue) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
$v$;
  end if;
  -- v_negociations : le texte de 048 (seulement si 048 est installée).
  if to_regclass('public.v_negociations') is not null then
    execute $v$
create or replace view public.v_negociations with (security_invoker = true) as
with jour as (
  select (now() at time zone 'Europe/Paris')::date as j
), d as materialized (
  select d.id as decision_id, d.article_fournisseur_id, d.prix_decision, d.date_vue, d.article_reference_id, d.coefficient_decision, d.decide_par, d.decide_le,
         d.archive_le as decision_archivee_le
    from public.decisions_hausses d
   where d.decision = 'a_negocier'
), r as materialized (
  select r.id, r.decision_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.prix_avant, r.date_avant, r.prix_moyen_avant, r.mois_couverts_avant,
         r.saisi_par, r.saisi_le
    from public.resultats_decisions r
   where r.archive_le is null
), cartes as materialized (
  select c.article_fournisseur_id, c.quantite_periode, c.montant_periode, c.surcout_an from public.v_hausses_cartes c
), calcul as materialized (
  select s.article_fournisseur_id, s.mois_couverts, s.surcout_an_moyen, s.ecart_unitaire_moyen from public.v_hausses_calcul_surcout s
), mois as (
  -- Les mois couverts de l'espace : UN nombre (le même sur toutes les lignes de 047) ; vide si aucun article n'a de surcoût.
  select max(k.mois_couverts) as mois_couverts from calcul k
), lignes as (
  select d.*, r.id as resultat_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.saisi_par, r.saisi_le,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
         case when d.article_reference_id is not null and d.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
              else af.unite end as unite_prix,
         case when r.resultat = 'refuse' then 'refusee'
              when r.resultat = 'obtenu' and d.decision_archivee_le is null and (r.date_fin is null or r.date_fin >= jr.j) then 'negociee'
              when r.resultat = 'obtenu' then 'terminee'
              when d.decision_archivee_le is not null then 'terminee'
              else 'a_negocier' end as etat,
         (r.id is null and d.decision_archivee_le is not null) as terminee_sans_resultat,
         jr.j,
         coalesce(r.prix_avant, d.prix_decision) as prix_avant,
         coalesce(r.date_avant, d.date_vue) as date_avant,
         case when r.id is not null then r.prix_moyen_avant else nullif(round(c.montant_periode / nullif(c.quantite_periode, 0), 4), 0) end as prix_moyen_avant,
         case when r.id is not null then r.mois_couverts_avant else m.mois_couverts end as mois_couverts_avant,
         c.quantite_periode, m.mois_couverts, c.surcout_an as surcout_cartes,
         case when k.ecart_unitaire_moyen is not null then k.surcout_an_moyen end as surcout_moyen_calcul
    from d
    cross join jour jr
    cross join mois m
    left join r on r.decision_id = d.decision_id
    join public.articles_fournisseur af on af.id = d.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
    left join public.articles_reference ar on ar.id = d.article_reference_id
    left join cartes c on c.article_fournisseur_id = d.article_fournisseur_id
    left join calcul k on k.article_fournisseur_id = d.article_fournisseur_id
), chiffres as (
  select l.*,
         case when l.etat = 'terminee' then least(case when l.date_fin < l.j then l.date_fin end, (l.decision_archivee_le at time zone 'Europe/Paris')::date) end as fin_le,
         coalesce((l.saisi_le at time zone 'Europe/Paris')::date, (l.decide_le at time zone 'Europe/Paris')::date) as depuis,
         round(nullif(l.quantite_periode, 0) * 12 / l.mois_couverts, 3) as quantite_an,
         -- Une « refusée » dont la décision a été remplacée (archivée) ne garde plus de surcoût : la hausse n'est plus celle qu'on a refusée (décision prise seul).
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_cartes end as surcout_an,
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_moyen_calcul end as surcout_an_moyen,
         case when l.etat = 'negociee' then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' then
           case when l.prix_moyen_avant is not null then
             round(greatest(round(l.prix_moyen_avant, 4) - round(l.prix_obtenu, 4), 0) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end end as economies_an_moyen
    from lignes l
)
select x.decision_id, x.article_fournisseur_id, x.fournisseur_id, x.fournisseur, x.designation, x.reference_fournisseur, x.unite_prix,
       x.decide_par, x.decide_le, x.decision_archivee_le, x.resultat_id, x.resultat, x.prix_obtenu, x.date_fin, x.note, x.saisi_par, x.saisi_le,
       x.etat, x.terminee_sans_resultat, x.fin_le, x.depuis, (x.j - x.depuis)::integer as jours_depuis,
       (x.etat = 'a_negocier' and x.j - x.depuis > 14) as en_retard,
       x.prix_avant, x.date_avant, x.prix_moyen_avant, x.mois_couverts_avant,
       x.quantite_periode, x.mois_couverts, x.quantite_an,
       x.surcout_an, x.surcout_an_moyen, x.economies_an, x.economies_an_moyen,
       case when x.etat = 'negociee' then x.economies_an when x.etat in ('a_negocier', 'refusee') then x.surcout_an end as en_jeu_an,
       case when x.etat = 'negociee' then x.economies_an_moyen when x.etat in ('a_negocier', 'refusee') then x.surcout_an_moyen end as en_jeu_an_moyen,
       case when x.etat = 'negociee' then 'economies' when x.etat in ('a_negocier', 'refusee') then 'surcout' end as genre_en_jeu,
       x.article_reference_id as reference_decision_id
  from chiffres x
$v$;
  end if;
end $$;

drop view if exists public.v_lignes_prix_reference;
drop view if exists public.v_prix_reference;
drop view if exists public.v_contestations_a_traiter;
drop view if exists public.v_contestations;
drop view if exists public.v_resultats_contestations;
drop function if exists public.contester_prix_ligne(uuid, numeric, text, uuid);
drop function if exists public.noter_resultat_contestation(uuid, text, numeric, text, text, uuid);
drop function if exists public.accepter_prix_ligne(uuid, numeric, text, uuid);
do $$ begin
  if to_regclass('public.contestations') is not null then
    revoke insert, update on public.contestations from porte;
  end if;
  if to_regclass('public.resultats_contestations') is not null then
    revoke insert, update on public.resultats_contestations from porte;
  end if;
end $$;
