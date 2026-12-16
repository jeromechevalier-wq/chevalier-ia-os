-- 103 : LES CHIFFRES PAR CHANTIER LISENT LES PARTS (PR AF2, sans écran nouveau, sans outil d'assistant, sans appel à une IA, aucune donnée écrite).
-- Aujourd'hui une facture compte en entier pour UN chantier (le cadre « Chantier », factures_identite.chantier_id). Depuis AF1 (migration 100), une personne peut dire
-- où va chaque morceau d'une facture (ligne, bon, toute la facture ; partage d'une ligne en quantités) : la vue v_affectation_lignes rend une rangée PAR PART.
-- 103 fait additionner, chantier par chantier, ces parts au lieu de la facture entière : budget, dépenses par mois, par article, classement, « Sans chantier ».
-- Calcul annoncé à Jérôme avant d'être codé (brief AF2, règle « calcul compliqué ») : la règle d'héritage reste à UN seul endroit (v_affectation_lignes, AF1) ; ici,
-- seulement des sommes.
-- PLAN : pas encore installée. Installation SEULE, par son fichier, APRÈS 100 : sauvegarde avant, répétition à blanc avec scripts/103-avant.sql et scripts/103-apres.sql
-- (procédure en tête de 103-avant.sql), une transaction, accord de Jérôme, maison pilote prévenue. Elle ne demande AUCUNE des migrations 094 à 102.
--
-- LE RACCOURCI (garantie « mêmes chiffres tant que rien n'est partagé ») : la vue v_factures_affectees liste les factures qui ont une réponse « Où » posée par une
-- PERSONNE (à n'importe quel niveau). Une facture ABSENTE de cette liste va EN ENTIER sur le chantier du cadre, avec EXACTEMENT l'ancien calcul (la vue qui compte
-- garde son propre montant : rien n'est recalculé). Exact : une réponse de bon ou de ligne a toujours origine = personne (contrainte affectations_achats_origine_regle),
-- et sans réponse d'une personne v_affectation_lignes lit le cadre en direct. Une facture PRÉSENTE lit ses parts dans v_affectation_lignes (elle y reste pour toujours,
-- même revenue à « Comme au-dessus » : le chemin long donne alors le même total, test AF2.3). Aucune fonction (une fonction SQL qui contient une sous-requête ou
-- porte « set search_path » n'est pas dépliée : le filtre « ce chantier » ne descendrait plus jusqu'à la table) ; aucune fonction fenêtre dans les vues neuves.
--
-- Ce que fait ce fichier :
--   1. v_factures_affectees (l'aiguillage), v_factures_destinations (où va chaque facture : bras 1 = le cadre, sans rien calculer ; bras 2 = la somme des parts par
--      endroit) et v_td_factures_chantiers (une rangée par facture ET par endroit, mêmes filtres que v_td_factures ; lue par la fiche d'un chantier et le tableau de bord).
--   2. Six vues de chiffres remplacées, MÊMES colonnes, même ordre, mêmes types (texte de la dernière version recopié, lignes changées marquées « -- 103 ») :
--      v_budget_chantiers (036), v_depense_article_chantier (036), v_td_chantiers, v_td_depenses_mois_chantier, v_td_pareto_chantiers, v_td_sans_chantier (006).
--      Suivent sans être réécrites : v_td_chantiers_en_cours, v_td_chantiers_a_surveiller, v_td_resume_jour, v_td_pareto_resume.
--      NE SONT PAS touchées : v_td_factures (une rangée par facture, chantier du cadre), v_td_prix_lignes, v_prix_articles et leurs suites (l'étiquette « chantier » des
--      prix par ligne est un mot visible nouveau : AF3, avec dessin), v_td_fournisseurs_factures (AF3), v_factures_detail, les vues de coût d'IA.
--   3. Les mots d'un endroit (une seule règle) : un chantier → son nom ; stock → « Stock » ; aucun → « Aucun chantier » (mêmes mots que
--      js/modules/achatsfactures/affectation-mots.js, un test compare) ; a_choisir → « Sans chantier » (le mot des chiffres depuis 006 ; l'écran d'affectation dit
--      « À choisir » : un seul mot sera choisi avec AF3). « Sans chantier » = seulement ce qui reste à choisir : Stock et Aucun chantier sont des réponses données.
--      Une part « partage à revoir » est « à choisir » : l'argent ne disparaît jamais.
--   4. Les droits (point 12).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 100 ; rejouable (deux passages ne changent rien).
--   (2) TOUT REJEU DE 006 OU DE 036 VA JUSQU'À 103 : sinon les six vues reviennent à l'ancien calcul, sans erreur (et 039 / 045 aussi, pour les prix).
--   (3) APRÈS UN REJEU DE 100, REJOUER 103 : 100 reprend à n8n (robot_reflets) et aux indicateurs la lecture de v_affectation_lignes ; sans 103 ensuite, ils ne lisent
--       plus v_td_chantiers (les vues « security_invoker » vérifient les droits de toute la chaîne). Un rejeu de 007 seul ne casse rien ici (il donne toutes les vues
--       aux trois rôles ; rejouer 100 puis 103 ensuite, comme le dit 100).
--   (4) n8n ne lit JAMAIS les vues d'affectation par la porte : la base lui donne la lecture seule de v_affectation_lignes seulement parce que la chaîne l'exige ; la
--       porte refuse la lecture directe par nom (LECTURES_INTERDITES_N8N de functions/src/base/porte-base.js). n8n lisait déjà la table affectations_achats et le
--       journal depuis AF1 : aucune information de plus.
--   (5) Le code de l'écran peut être déployé AVANT : sans v_td_factures_chantiers (404, relation inconnue ou lecture refusée), il lit v_td_factures comme avant.
--   (6) Aucune fonction, aucune « security definer », aucune écriture de données.
-- Retour arrière : scripts/103-revenir.sql (remet les six vues mot pour mot, retire les trois vues neuves et les droits ajoutés). scripts/100-revenir.sql joue
-- d'abord 103-revenir.sql quand 103 est installée (même transaction).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or to_regclass('public.affectations_achats') is null
     or to_regprocedure('public.affectation_achats()') is null
     or to_regclass('public.v_td_factures') is null or to_regclass('public.v_factures_test') is null then
    raise exception '103 demande la migration 100 (affectations des factures)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'aiguillage, écrit une fois
-- Une vue, pas une fonction : « not exists (select 1 from v_factures_affectees …) » devient une anti-jointure (pas un appel par rangée). L'index
-- affectations_achats_endroit_idx (espace_id, facture_id, …) de 100 sert.
create or replace view public.v_factures_affectees with (security_invoker = true) as
select distinct a.facture_id
  from public.affectations_achats a
 where a.question = 'ou' and a.origine = 'personne';
comment on view public.v_factures_affectees is 'Les factures qui ont une réponse « Où » posée par une personne (ligne, bon ou toute la facture) : leurs chiffres par chantier lisent les parts (v_affectation_lignes) ; les autres vont en entier sur le chantier de la fiche.';

-- ------------------------------------------------------------------ 2. Où va chaque facture
-- Bras 1 (facture non affectée à la main) : lu dans factures_identite SEULEMENT, rien n'est calculé ; entiere = vrai : la vue qui compte prend SON montant (l'ancien calcul).
-- Bras 2 (facture affectée à la main) : la somme des parts par endroit (ou, chantier), au signe de l'en-tête (positive pour un avoir : la vue qui compte applique son
-- signe). Une somme dont toutes les parts sont vides reste VIDE (jamais 0). nb_destinations : une sous-requête groupée par facture (brief §4.2), pas une fonction fenêtre
-- (critère AF2.12). La forme jsonb_agg + jsonb_array_elements est abandonnée (relecture Fable du 15/12 : boucle imbriquée, 6,5 s à 10 000 factures). Mesuré le 15/12/2026
-- (scripts/103-volume.sql, 10 000 factures TOUTES affectées) : v_affectation_lignes (AF1) est lue deux fois, ≈ 1,8 s chacune ; une fonction fenêtre la lirait une fois.
create or replace view public.v_factures_destinations with (security_invoker = true) as
select i.id as facture_id,
       (case when i.chantier_id is null then 'a_choisir' else 'chantier' end)::text as ou,
       i.chantier_id,
       null::numeric as part_montant_ht,
       true as entiere,
       1::integer as nb_destinations
  from public.factures_identite i
 where not exists (select 1 from public.v_factures_affectees m where m.facture_id = i.id)
union all
select g.facture_id,
       g.ou::text,
       g.chantier_id,
       g.montant::numeric,
       false,
       n.nb::integer
  from (select v.facture_id, v.ou, v.chantier_id, sum(v.part_montant_ht) as montant
          from public.v_affectation_lignes v
         where v.facture_id in (select m.facture_id from public.v_factures_affectees m)
         group by v.facture_id, v.ou, v.chantier_id) g
  join (select e.facture_id, count(*) as nb
          from (select distinct v.facture_id, v.ou, v.chantier_id
                  from public.v_affectation_lignes v
                 where v.facture_id in (select m.facture_id from public.v_factures_affectees m)) e
         group by e.facture_id) n on n.facture_id = g.facture_id;
comment on view public.v_factures_destinations is 'Où va chaque facture : une rangée par endroit (chantier, stock, aucun, a_choisir). entiere = vrai : toute la facture sur le chantier de la fiche, au montant de la vue qui compte (l''ancien calcul) ; sinon part_montant_ht = la somme de ses parts (v_affectation_lignes), au signe de l''en-tête.';

-- ------------------------------------------------------------------ 3. Une rangée par facture ET par endroit (écran : fiche d'un chantier, tableau de bord ; outil extérieur)
-- Mêmes filtres que v_td_factures (factures de test, fournisseurs « TEST… », signe des avoirs, mois, statuts) : elle la lit. Sans affectation à la main : exactement UNE rangée
-- par facture, mêmes chantier_id, chantier, sans_chantier, client et montant que v_td_factures. montant_ht : la part de l'endroit, au signe de v_td_factures (un avoir compte
-- en moins), VIDE si le montant de la facture est vide (un en-tête non lu reste non compté, comme aujourd'hui, même si la facture a des lignes).
-- Deux bras tout en haut (relecture Fable du 15/12 : 7 ms au lieu de 52 ms à 10 000 factures sans affectation) : bras 1 = v_td_factures telle quelle (l'ancienne vue,
-- littéralement) pour les factures non affectées à la main ; bras 2 = les parts des factures affectées (v_factures_destinations, not entiere).
create or replace view public.v_td_factures_chantiers with (security_invoker = true) as
select f.facture_id, f.numero, f.fournisseur, f.fournisseur_affiche, f.statut, f.statut_fr, f.type_document, f.date_facture, f.date_ref, f.mois, f.created_at,
       f.date_decision, f.archivee_le, f.jours_attente, f.date_future,
       (case when f.chantier_id is null then 'a_choisir' else 'chantier' end)::text as ou,
       f.chantier_id,
       f.chantier,
       f.sans_chantier,
       f.client,
       f.montant_ht,
       f.montant_ht as montant_facture_ht,
       false as partagee,
       false as affectee
  from public.v_td_factures f
 where not exists (select 1 from public.v_factures_affectees m where m.facture_id = f.facture_id)
union all
select f.facture_id, f.numero, f.fournisseur, f.fournisseur_affiche, f.statut, f.statut_fr, f.type_document, f.date_facture, f.date_ref, f.mois, f.created_at,
       f.date_decision, f.archivee_le, f.jours_attente, f.date_future,
       d.ou,
       d.chantier_id,
       (case d.ou when 'chantier' then coalesce(c.nom, 'Sans chantier') when 'stock' then 'Stock' when 'aucun' then 'Aucun chantier' else 'Sans chantier' end)::text,
       (d.ou = 'a_choisir'),
       c.client,
       (case when f.montant_ht is null then null
             when f.type_document = 'avoir' then - d.part_montant_ht
             else d.part_montant_ht end)::numeric,
       f.montant_ht,
       (d.nb_destinations > 1),
       true
  from public.v_td_factures f
  join public.v_factures_destinations d on d.facture_id = f.facture_id and not d.entiere
  left join public.chantiers c on c.id = d.chantier_id;
comment on view public.v_td_factures_chantiers is 'Les factures comptées par chantier : une rangée par facture et par endroit où elle va (chantier, Stock, Aucun chantier, Sans chantier), montant = la part de cet endroit. Une facture jamais affectée à la main : une seule rangée, comme v_td_factures. partagee : la facture va à plusieurs endroits ; affectee : elle a une réponse « Où » d''une personne.';

-- ------------------------------------------------------------------ 4. Les six vues de chiffres (texte de la dernière version, lignes changées marquées « -- 103 »)
-- 036 l. 245 : le montant compté est celui de la facture (entiere) ou la part du chantier ; toujours dans le ON (un chantier sans facture reste, à 0 €). Elle lit
-- « factures » (pas v_td_factures : pas de filtre des fournisseurs « TEST… », comme avant).
create or replace view public.v_budget_chantiers WITH (security_invoker='true') AS
 SELECT c.id AS chantier_id,
    c.nom AS chantier,
    c.client,
    c.statut,
    c.budget_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END))  -- 103
            ELSE (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END)  -- 103
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric) AS engage_ht,
    COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END))  -- 103
            ELSE (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END)  -- 103
        END) FILTER (WHERE (f.statut = 'a_valider'::public.statut_facture)), (0)::numeric) AS en_attente_ht,
    (c.budget_ht - COALESCE(sum(
        CASE
            WHEN (f.type_document = 'avoir'::text) THEN (- (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END))  -- 103
            ELSE (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END)  -- 103
        END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) AS reste_ht,
        CASE
            WHEN (c.budget_ht > (0)::numeric) THEN round((((100)::numeric * COALESCE(sum(
            CASE
                WHEN (f.type_document = 'avoir'::text) THEN (- (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END))  -- 103
                ELSE (CASE WHEN d.entiere THEN f.montant_ht WHEN f.montant_ht IS NULL THEN NULL::numeric ELSE d.part_montant_ht END)  -- 103
            END) FILTER (WHERE (f.statut = 'acceptee'::public.statut_facture)), (0)::numeric)) / c.budget_ht), 1)
            ELSE NULL::numeric
        END AS pct_budget_consomme
   FROM (public.chantiers c
     LEFT JOIN (public.factures f JOIN public.v_factures_destinations d ON ((d.facture_id = f.id)))  -- 103 : où va la facture (toute, ou ses parts)
       ON (((d.chantier_id = c.id) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036 : dans le ON, jamais dans un WHERE ; 103 : d.chantier_id
  GROUP BY c.id;

-- 036 l. 288 : deux bras AVANT le regroupement. Bras 1 (facture non affectée à la main) = l'ancien texte (une rangée par ligne, chantier de la facture). Bras 2 (facture
-- affectée) = ses lignes jointes à leurs parts (rangee = ligne) : une rangée PAR PART, chantier de la part (vide pour Stock, Aucun chantier, À choisir, comme « sans
-- chantier » aujourd'hui) ; dépense = la part (déjà au signe de l'en-tête : « − part » pour un avoir, sans remultiplier par le signe des lignes) ; quantité = la
-- formule d'avant avec la quantité de la part. Les rangées « reste » et « toute_la_facture » ne sont pas des lignes : absentes, comme aujourd'hui.
create or replace view public.v_depense_article_chantier WITH (security_invoker='true') AS
 SELECT x.chantier_id,  -- 103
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
    count(DISTINCT x.ligne_id) AS nb_lignes,  -- 103 : une ligne partagée sur deux chantiers compte une fois dans chacun (sans partage : count(*))
    sum(
        CASE
            WHEN (x.type_document = 'avoir'::text) THEN ((- x.montant_ht) * x.signe_lignes)  -- 103 : bras 1, COALESCE(NULLIF(sign(f.lignes_somme_ht), 0), 1) ; bras 2, 1
            ELSE x.montant_ht
        END) AS depense_ht,
    sum(
        CASE
            WHEN (ar.id IS NULL) THEN NULL::numeric
            WHEN (x.type_document = 'avoir'::text) THEN ((- (x.quantite / r.coefficient)) * x.signe_quantite)  -- 103 : quantité de la part (bras 2)
            ELSE (x.quantite / r.coefficient)
        END) AS quantite_unite_reference
   FROM ((((( SELECT f.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, l.montant_ht, l.quantite, f.type_document,  -- 103 : bras 1, l'ancien calcul
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM (public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
              WHERE (NOT (EXISTS ( SELECT 1 FROM public.v_factures_affectees m WHERE (m.facture_id = f.id))))
            UNION ALL
             SELECT p.chantier_id, l.id AS ligne_id, l.article_fournisseur_id, p.part_montant_ht, p.part_quantite, f.type_document,  -- 103 : bras 2, une rangée par part
                (1)::numeric AS signe_lignes,
                COALESCE(NULLIF(sign(f.lignes_somme_ht), (0)::numeric), (1)::numeric) AS signe_quantite
               FROM ((public.lignes_facture l
                 JOIN public.factures f ON (((f.id = l.facture_id) AND (f.statut = 'acceptee'::public.statut_facture) AND (NOT (EXISTS ( SELECT 1 FROM public.v_factures_test t WHERE (t.facture_id = f.id)))))))  -- 036
                 JOIN public.v_affectation_lignes p ON (((p.facture_id = f.id) AND (p.rangee = 'ligne'::text) AND (p.ligne_id = l.id))))
              WHERE (EXISTS ( SELECT 1 FROM public.v_factures_affectees m WHERE (m.facture_id = f.id)))) x
     LEFT JOIN public.chantiers c ON ((c.id = x.chantier_id)))  -- 103
     LEFT JOIN public.articles_fournisseur af ON ((af.id = x.article_fournisseur_id)))  -- 103
     LEFT JOIN public.rapprochements_articles r ON (((r.article_fournisseur_id = af.id) AND (r.valide_le IS NOT NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = r.article_reference_id)))
  GROUP BY x.chantier_id, c.nom, ar.id, ar.nom,  -- 103
        CASE
            WHEN (ar.id IS NULL) THEN af.id
            ELSE NULL::uuid
        END,
        CASE
            WHEN (ar.id IS NULL) THEN af.designation
            ELSE NULL::text
        END;

-- 006 l. 460 : seul le nom de la vue lue change (les parts de chaque chantier).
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
             LEFT JOIN public.v_td_factures_chantiers f ON ((f.chantier_id = c.id)))  -- 103
          GROUP BY c.id) x;

-- 006 l. 563 : les parts de chaque endroit ; nb_factures = factures distinctes (count(*) avant : une rangée par facture).
create or replace view public.v_td_depenses_mois_chantier WITH (security_invoker='true') AS
 SELECT mois,
    chantier_id,
    chantier,
    COALESCE(sum(montant_ht), (0)::numeric) AS total_ht,
    (count(DISTINCT facture_id))::integer AS nb_factures  -- 103
   FROM public.v_td_factures_chantiers  -- 103
  WHERE ((statut = 'acceptee'::text) AND (mois <= (date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)))::date))
  GROUP BY mois, chantier_id, chantier;

-- 006 l. 989 : les parts de chaque endroit (Stock et Aucun chantier ont leur rangée à leur nom, chantier_id vide ; « Sans chantier » comme aujourd'hui).
create or replace view public.v_td_pareto_chantiers WITH (security_invoker='true') AS
 WITH t AS (
         SELECT v_td_factures_chantiers.chantier_id,  -- 103
            v_td_factures_chantiers.chantier AS nom,
            sum(v_td_factures_chantiers.montant_ht) AS m
           FROM public.v_td_factures_chantiers  -- 103
          WHERE (v_td_factures_chantiers.statut = 'acceptee'::text)
          GROUP BY v_td_factures_chantiers.chantier_id, v_td_factures_chantiers.chantier
         HAVING (sum(v_td_factures_chantiers.montant_ht) > (0)::numeric)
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

-- 006 l. 1432 : les parts « à choisir » (Stock et Aucun chantier n'en sont pas) ; nb_factures = factures distinctes, mêmes filtres de statut.
create or replace view public.v_td_sans_chantier WITH (security_invoker='true') AS
 SELECT (count(DISTINCT facture_id) FILTER (WHERE (statut <> 'refusee'::text)))::integer AS nb_factures,  -- 103
    COALESCE(sum(montant_ht) FILTER (WHERE (statut <> 'refusee'::text)), (0)::numeric) AS montant_ht,
    COALESCE(sum(montant_ht) FILTER (WHERE (statut = 'acceptee'::text)), (0)::numeric) AS montant_accepte_ht,
    COALESCE(sum(montant_ht) FILTER (WHERE (statut = 'a_valider'::text)), (0)::numeric) AS montant_a_valider_ht,
    COALESCE(sum(montant_ht), (0)::numeric) AS montant_tous_statuts_ht
   FROM public.v_td_factures_chantiers  -- 103
  WHERE sans_chantier;

-- ------------------------------------------------------------------ 5. Les droits, refaits à chaque passage (007 donne toutes les vues aux trois rôles ; 100 reprend v_affectation_lignes)
revoke all on public.v_factures_affectees, public.v_factures_destinations, public.v_td_factures_chantiers from public, robot_courrier, robot_lecture;
grant select on public.v_factures_affectees, public.v_factures_destinations, public.v_td_factures_chantiers to porte, robot_reflets, indicateurs;
-- 15/12/2026 (AF2) : les vues de chiffres sont « security_invoker » : PostgreSQL vérifie les droits de TOUTE la chaîne, même la branche jamais exécutée. Sans lecture de
-- v_affectation_lignes, n8n (robot_reflets) et l'outil extérieur (indicateurs) ne liraient plus v_td_chantiers (test 02). Lecture SEULE ; n8n lit déjà la table
-- affectations_achats et le journal (100, en-tête point 5) : aucune information de plus. La porte, elle, refuse à n8n la lecture directe de ces vues par leur nom.
-- v_affectation_endroits, affecter_facture, affectation_au_dessus et bons_de_facture restent à porte seul (aucune vue de chiffres ne les lit).
grant select on public.v_affectation_lignes to robot_reflets, indicateurs;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
