-- 103 : RETOUR ARRIÈRE (pas une migration). Remet les six vues de chiffres dans leur version d'avant 103, texte recopié MOT POUR MOT de migrations/036_facture_test.sql
-- (v_budget_chantiers, v_depense_article_chantier) et de migrations/006_vues.sql (v_td_chantiers, v_td_depenses_mois_chantier, v_td_pareto_chantiers, v_td_sans_chantier),
-- puis retire v_td_factures_chantiers, v_factures_destinations et v_factures_affectees (dans cet ordre), et reprend à indicateurs et robot_reflets (n8n) la lecture de
-- v_affectation_lignes (100 la donne à porte seul). N'ÉCRIT NI NE RETIRE AUCUNE LIGNE DE DONNÉES. Les chiffres redeviennent « une facture = un chantier » (le cadre).
-- L'écran se replie seul : sans v_td_factures_chantiers, la fiche d'un chantier et le tableau de bord lisent v_td_factures comme avant.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, EN UNE TRANSACTION, avec l'accord de Jérôme et une sauvegarde avant :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/103-revenir.sql
--   commit;
-- Rejouable. Pour tout remettre : migrations/103_chiffres_par_parts.sql (rejouable). Le test AF2 (outils/base/tests/AF2_chiffres_par_parts.sql) vérifie que ce texte est
-- celui que 006 et 036 installent (rejeu de 006 et 036, définitions comparées).
-- Depuis 108 (AF3a, 16/12/2026) : si 108 est installée (fonction repère repartition_rangee()), son retour arrière (scripts/108-revenir.sql) est joué D'ABORD, dans la
-- même transaction : la vue de contrôle de 108 dépend des vues que ce fichier retire, et les déclencheurs de 108 liraient des vues absentes. 108-revenir n'efface
-- aucune ligne (la table affectations_reparties reste). Pour tout remettre : 103 puis 108.
-- Depuis 187 (24/12/2026) : si 187 est installée (fonction repère rentabilite_socle()), son retour arrière (scripts/187-revenir.sql) est joué D'ABORD, dans la même transaction :
-- v_rentabilite_chantiers dépend de v_td_factures_chantiers, que ce fichier retire. Aucune ligne effacée. Pour tout remettre : 103, 108 puis 187.
select (to_regprocedure('public.rentabilite_socle()') is not null) as revenir_187_d_abord \gset
\if :revenir_187_d_abord
do $$ begin raise notice '187 est installée : jouer scripts/187-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 187-revenir.sql
\endif
select (to_regprocedure('public.repartition_rangee()') is not null) as revenir_108_d_abord \gset
\if :revenir_108_d_abord
do $$ begin raise notice '108 est installée : jouer scripts/108-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 108-revenir.sql
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

create or replace view public.v_budget_chantiers WITH (security_invoker='true') AS
 SELECT c.id AS chantier_id,
    c.nom AS chantier,
    c.client,
    c.statut,
    c.budget_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric) AS engage_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'a_valider'::public.statut_facture)), (0)::numeric) AS en_attente_ht,
    (c.budget_ht - COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
            ELSE f.montant_ht
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) AS reste_ht,
        CASE
            WHEN (c.budget_ht > (0)::numeric) THEN round((((100)::numeric * COALESCE(sum(
            CASE
                WHEN (f.type_document = 'avoir'::text) THEN (- f.montant_ht)
                ELSE f.montant_ht
            END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) / c.budget_ht), 1)
            ELSE NULL::numeric
        END AS pct_budget_consomme
   FROM (public.chantiers c
     LEFT JOIN public.factures f ON (((f.chantier_id = c.id) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036 : dans le ON, jamais dans un WHERE
  GROUP BY c.id;

create or replace view public.v_depense_article_chantier WITH (security_invoker='true') AS
 SELECT f.chantier_id,
    c.nom AS chantier,
    ar.id AS article_reference_id,
    ar.nom AS article_reference,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END AS article_fournisseur_id,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END AS designation_fournisseur,
    count(*) AS nb_lignes,
    sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN ((- l.montant_ht) * COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric))
            ELSE l.montant_ht
        END) AS depense_ht,
    sum(
        CASE
            WHEN (ar.id IS NULL) THEN NULL::numeric
            WHEN (f.type_document = 'avoir'::text) THEN ((- (l.quantite / r.coefficient)) * COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric))
            ELSE (l.quantite / r.coefficient)
        END) AS quantite_unite_reference
   FROM (((((public.lignes_facture l
     JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
     LEFT JOIN public.chantiers c ON ((c.id = f.chantier_id)))
     LEFT JOIN public.articles_fournisseur af ON ((af.id = l.article_fournisseur_id)))
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
  GROUP BY f.chantier_id, c.nom, ar.id, ar.nom,
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END;

create or replace view public.v_td_chantiers WITH (security_invoker='true') AS
 SELECT chantier_id,
    chantier,
    client,
    statut,
    statut_fr,
    archive,
    budget_ht,
    budget_renseigne,
    accepte_ht,
    en_attente_ht,
    reste_ht,
    pct_budget_consomme,
        CASE
            WHEN (NOT budget_renseigne) THEN 'budget_non_renseigne'::text
            WHEN (pct_budget_consomme >= (100)::numeric) THEN 'depasse'::text
            WHEN (pct_budget_consomme >= (90)::numeric) THEN 'a_surveiller'::text
            ELSE 'ok'::text
        END AS niveau
   FROM ( SELECT c.id AS chantier_id,
            c.nom AS chantier,
            c.client,
            (c.statut)::text AS statut,
                CASE (c.statut)::text
                    WHEN 'en_preparation'::text THEN 'En préparation'::text
                    WHEN 'en_cours'::text THEN 'En cours'::text
                    WHEN 'termine'::text THEN 'Terminé'::text
                    WHEN 'suspendu'::text THEN 'Suspendu'::text
                    ELSE (c.statut)::text
                END AS statut_fr,
            c.archive,
            c.budget_ht,
            (COALESCE(c.budget_ht, (0)::numeric) > (0)::numeric) AS budget_renseigne,
            COALESCE(sum(f.montant_ht) FILTER (WHERE (f.statut = 'acceptee'::text)), (0)::numeric) AS accepte_ht,
            COALESCE(sum(f.montant_ht) FILTER (WHERE (f.statut = 'a_valider'::text)), (0)::numeric) AS en_attente_ht,
                CASE
                    WHEN (COALESCE(c.budget_ht, (0)::numeric) > (0)::numeric) THEN (c.budget_ht - COALESCE(sum(f.montant_ht) FILTER (WHERE (f.statut = 'acceptee'::text)), (0)::numeric))
                    ELSE NULL::numeric
                END AS reste_ht,
                CASE
                    WHEN (COALESCE(c.budget_ht, (0)::numeric) > (0)::numeric) THEN round((((100)::numeric * COALESCE(sum(f.montant_ht) FILTER (WHERE (f.statut = 'acceptee'::text)), (0)::numeric)) / c.budget_ht), 1)
                    ELSE NULL::numeric
                END AS pct_budget_consomme
           FROM (public.chantiers c
             LEFT JOIN public.v_td_factures f ON ((f.chantier_id = c.id)))
          GROUP BY c.id) x;
create or replace view public.v_td_depenses_mois_chantier WITH (security_invoker='true') AS
 SELECT mois,
    chantier_id,
    chantier,
    COALESCE(sum(montant_ht), (0)::numeric) AS total_ht,
    (count(*))::integer AS nb_factures
   FROM public.v_td_factures
  WHERE ((statut = 'acceptee'::text) AND (mois <= (date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)))::date))
  GROUP BY mois, chantier_id, chantier;
create or replace view public.v_td_pareto_chantiers WITH (security_invoker='true') AS
 WITH t AS (
         SELECT v_td_factures.chantier_id,
            v_td_factures.chantier AS nom,
            sum(v_td_factures.montant_ht) AS m
           FROM public.v_td_factures
          WHERE (v_td_factures.statut = 'acceptee'::text)
          GROUP BY v_td_factures.chantier_id, v_td_factures.chantier
         HAVING (sum(v_td_factures.montant_ht) > (0)::numeric)
        ), r AS (
         SELECT t.chantier_id,
            t.nom,
            t.m,
            (row_number() OVER (ORDER BY t.m DESC, t.nom, t.chantier_id))::integer AS rang,
            (sum(t.m) OVER (ORDER BY t.m DESC, t.nom, t.chantier_id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) / sum(t.m) OVER ()) AS cum,
            (t.m / sum(t.m) OVER ()) AS part
           FROM t
        )
 SELECT rang,
    nom,
    m AS montant_ht,
    round(((100)::numeric * part), 1) AS part_pct,
    round(((100)::numeric * cum), 1) AS cumul_pct,
    (COALESCE(lag(cum) OVER (ORDER BY rang), (0)::numeric) < (0.8 - 0.0000001)) AS dans_80_pct,
    chantier_id
   FROM r;
create or replace view public.v_td_sans_chantier WITH (security_invoker='true') AS
 SELECT (count(*) FILTER (WHERE (statut <> 'refusee'::text)))::integer AS nb_factures,
    COALESCE(sum(montant_ht) FILTER (WHERE (statut <> 'refusee'::text)), (0)::numeric) AS montant_ht,
    COALESCE(sum(montant_ht) FILTER (WHERE (statut = 'acceptee'::text)), (0)::numeric) AS montant_accepte_ht,
    COALESCE(sum(montant_ht) FILTER (WHERE (statut = 'a_valider'::text)), (0)::numeric) AS montant_a_valider_ht,
    COALESCE(sum(montant_ht), (0)::numeric) AS montant_tous_statuts_ht
   FROM public.v_td_factures
  WHERE sans_chantier;

drop view if exists public.v_td_factures_chantiers;
drop view if exists public.v_factures_destinations;
drop view if exists public.v_factures_affectees;
do $$ begin
  if to_regclass('public.v_affectation_lignes') is not null then
    execute 'revoke select on public.v_affectation_lignes from robot_reflets, indicateurs';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
