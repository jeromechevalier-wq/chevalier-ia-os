-- 039 : les vues des prix et du « Poids € » deviennent rapides (30/11/2026). MÊME RÉSULTAT : mêmes colonnes, même ordre, mêmes types, mêmes lignes.
-- À installer après 036. Tout rejeu des migrations va jusqu'à la DERNIÈRE : rejouer 006 seule remettrait les vues lentes.
--
-- Le problème : v_td_prix_lignes (006) mettait plusieurs secondes sur la vraie base, et avec elle tout ce qui la lit : v_td_articles_poids (035, le
-- « Poids € » de l'écran Articles), v_td_prix_controle_6mois et v_td_prix_evolution (l'onglet « Prix et hausses »), parfois coupées par le délai de la porte.
-- La cause n'est PAS un index manquant (les bons index existent) : c'est la FORME de deux vues.
--   - v_td_prix_lignes filtre les factures sur des valeurs calculées (statut, type, date future : dernière décision, dernier scan, corrections).
--     PostgreSQL ne sait pas les estimer, il croit qu'il n'y a qu'UNE facture qui compte et choisit alors de relire TOUTES les lignes de facture pour
--     CHAQUE facture (et toute la table des identités de factures pour chacune). Le temps grandit comme « nombre de factures × nombre de lignes ».
--   - v_td_prix_evolution, en plus, joignait deux fois à lui-même son calcul « un prix par article et par jour » (« jours × jours »).
--
-- Ce que fait ce fichier : deux « create or replace view » et RIEN d'autre (aucune table, colonne, index, fonction, droit ni donnée).
--   1. v_td_prix_lignes : on part des factures qui comptent et on va chercher LEURS lignes par un « cross join lateral (… offset 0) ». Le « offset 0 »
--      empêche PostgreSQL de « déplier » la sous-requête : il lit les lignes de chaque facture par l'index lignes_facture_facture_idx, quel que soit son
--      (mauvais) pronostic. NE PAS RETIRER « offset 0 » pour simplifier : la lenteur reviendrait.
--      La 2e lecture de la vue « factures » (siren, agence, fournisseur) est remplacée par factures_identite : ces trois colonnes de la vue « factures »
--      (004) sont exactement celles de factures_identite, et la vue rend une ligne par ligne de factures_identite. Même sécurité par ligne (espace).
--      Les « ponts » (v_td_prix_ponts, lignes sans référence reliées à un article rapproché) sont calculés UNE fois (« with ponts as materialized »),
--      puis relus ligne à ligne : sans cela, PostgreSQL (qui croit toujours n'avoir qu'une ligne) recalculait toute la vue des ponts pour CHAQUE ligne
--      (mesuré : plus d'une seconde sur le jeu d'essai). Même condition qu'avant (« applique », et pas de rapprochement validé pour l'article).
--   2. v_td_prix_evolution sans auto-jointure : première et dernière date par deux fenêtres (min / max par article), puis UNE agrégation.
--      prix_premier = somme des montants du premier jour / somme des quantités du premier jour (la définition de « prix_jour » de 006), idem
--      prix_dernier ; nb_dates = nombre de dates distinctes (date_prix n'est jamais vide : date de la facture, sinon date d'arrivée).
--      « (array_agg(article_reference_id))[1] » est repris tel quel de 006 : il ne dépend pas de l'ordre (pour un article, la référence est la même sur
--      toutes ses lignes : un rapprochement en cours par article, un seul « pont » par article source).
--   Colonnes, ordre et types inchangés (sinon « create or replace view » refuse) ; droits et propriétaire survivent à « create or replace view » ;
--   security_invoker est redonné explicitement. v_td_articles_poids (035) et v_td_prix_controle_6mois (006) ne sont PAS redéfinies : elles lisent
--   v_td_prix_lignes et deviennent rapides seules (035 dit exprès « on ne recopie pas sa règle » : on répare la source).
--
-- Ordre voulu : v_td_prix_evolution (la vue qui LIT) d'abord, v_td_prix_lignes (la vue lue) ensuite. Une lecture prend ses verrous du haut vers le bas
-- (vue lue en premier, puis ce qu'elle lit) ; en remplaçant d'abord la vue du haut, l'installation suit le même ordre et ne peut pas former d'interblocage
-- (« deadlock detected ») avec une lecture en cours : au pire, l'une attend l'autre quelques millisecondes.
--
-- Prouvé par le test 41_vues_prix_rapides.sql (même résultat que les vues de 006 et 035, recopiées mot pour mot dans le test ; forme du plan ; vitesse ;
-- isolement ; droits) et par les scripts d'installation scripts/039-avant.sql, 039-apres.sql, 039-revenir.sql (procédure en tête de 039-avant.sql).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (lock_timeout=5s). Rejouable.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_td_factures') is null or to_regclass('public.lignes_facture') is null
     or to_regclass('public.factures_identite') is null or to_regclass('public.v_td_prix_ponts') is null then
    raise exception '039 demande 004 et 006';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. v_td_prix_evolution (la vue qui lit v_td_prix_lignes : d'abord)
create or replace view public.v_td_prix_evolution WITH (security_invoker='true') AS
 WITH l AS (
         SELECT v.article_fournisseur_id, v.date_prix, v.fournisseur, v.etablissement_id, v.unite_normalisee, v.quantite, v.montant_ht, v.prix_net,
            v.article_reference_id, v.libelle_reference, v.unite_reference, v.coefficient, v.rapproche, v.origine_rapprochement,
            min(v.date_prix) OVER (PARTITION BY v.article_fournisseur_id) AS date_premier,
            max(v.date_prix) OVER (PARTITION BY v.article_fournisseur_id) AS date_dernier
           FROM public.v_td_prix_lignes v
          WHERE (v.article_fournisseur_id IS NOT NULL)
        ), tot AS (
         SELECT l.article_fournisseur_id,
            count(*) AS nb_achats,
            count(DISTINCT l.date_prix) AS nb_dates,
            min(l.date_premier) AS date_premier,
            max(l.date_dernier) AS date_dernier,
            (sum(l.montant_ht) FILTER (WHERE l.date_prix = l.date_premier) / NULLIF(sum(l.quantite) FILTER (WHERE l.date_prix = l.date_premier), (0)::numeric)) AS prix_premier,
            (sum(l.montant_ht) FILTER (WHERE l.date_prix = l.date_dernier) / NULLIF(sum(l.quantite) FILTER (WHERE l.date_prix = l.date_dernier), (0)::numeric)) AS prix_dernier,
            min(l.prix_net) AS prix_min,
            max(l.prix_net) AS prix_max,
            sum(l.montant_ht) AS depense,
            sum(l.quantite) AS quantite_totale,
            count(DISTINCT l.etablissement_id) AS nb_agences,
            count(DISTINCT COALESCE(l.unite_normalisee, ''::text)) AS nb_unites,
            min(l.fournisseur) AS fournisseur_ligne,
            (array_agg(l.article_reference_id))[1] AS article_reference_id,
            max(l.libelle_reference) AS libelle_reference,
            max(l.unite_reference) AS unite_reference,
            max(l.coefficient) AS coefficient,
            bool_or(l.rapproche) AS rapproche,
            max(l.origine_rapprochement) AS origine_rapprochement
           FROM l
          GROUP BY l.article_fournisseur_id
        )
 SELECT t.article_fournisseur_id,
    af.fournisseur_id,
    COALESCE(NULLIF(btrim(fo.nom), ''::text), t.fournisseur_ligne) AS fournisseur,
    fo.siren,
    af.reference AS reference_fournisseur,
    af.designation,
    af.unite,
    af.unite_normalisee,
    (t.nb_achats)::integer AS nb_achats,
    (t.nb_dates)::integer AS nb_dates,
    t.date_premier,
    t.date_dernier,
    t.prix_premier,
    t.prix_dernier,
    t.prix_min,
    t.prix_max,
        CASE
            WHEN (t.nb_dates >= 2) THEN round((((100)::numeric * (t.prix_dernier - t.prix_premier)) / NULLIF(t.prix_premier, (0)::numeric)), 2)
            ELSE NULL::numeric
        END AS variation_pct,
    t.depense,
    t.quantite_totale,
    (t.nb_agences)::integer AS nb_agences,
    (t.nb_agences > 1) AS agences_differentes,
    (t.nb_unites)::integer AS nb_unites,
    (t.nb_unites > 1) AS unites_differentes,
    (t.nb_achats < 3) AS peu_de_donnees,
    t.article_reference_id,
    t.libelle_reference,
    t.unite_reference,
    t.coefficient,
    COALESCE(t.rapproche, false) AS rapproche,
    t.origine_rapprochement
   FROM tot t
     JOIN public.articles_fournisseur af ON af.id = t.article_fournisseur_id
     LEFT JOIN public.fournisseurs fo ON fo.id = af.fournisseur_id;


-- ------------------------------------------------------------------ 2. v_td_prix_lignes (factures qui comptent, puis LEURS lignes par l'index)
create or replace view public.v_td_prix_lignes WITH (security_invoker='true') AS
 WITH ponts AS MATERIALIZED (
         SELECT p0.article_source_id, p0.article_reference_id, p0.coefficient
           FROM public.v_td_prix_ponts p0
          WHERE p0.applique
        )
 SELECT l.id AS ligne_id,
    l.facture_id,
    vf.numero,
    vf.date_ref AS date_prix,
    vf.fournisseur_affiche AS fournisseur,
    COALESCE(fo.siren, f.fournisseur_siren) AS siren,
    e.id AS etablissement_id,
    e.nom_agence,
    e.ville,
    vf.chantier_id,
    vf.chantier,
    l.article_fournisseur_id,
    l.reference_fournisseur,
    l.designation,
    l.designation_normalisee,
    l.unite,
    l.unite_normalisee,
    l.quantite,
    l.montant_ht,
    (l.montant_ht / NULLIF(l.quantite, (0)::numeric)) AS prix_net,
    l.remise_pct,
    COALESCE(rv.article_reference_id, p.article_reference_id) AS article_reference_id,
    ar.nom AS libelle_reference,
    ar.unite_reference,
    COALESCE(rv.coefficient, p.coefficient) AS coefficient,
    ((l.montant_ht / NULLIF(l.quantite, (0)::numeric)) * COALESCE(rv.coefficient, p.coefficient)) AS prix_unite_reference,
    (COALESCE(rv.article_reference_id, p.article_reference_id) IS NOT NULL) AS rapproche,
        CASE
            WHEN (rv.article_fournisseur_id IS NOT NULL) THEN 'valide'::text
            WHEN (p.article_source_id IS NOT NULL) THEN 'automatique'::text
            ELSE NULL::text
        END AS origine_rapprochement
   FROM public.v_td_factures vf
     CROSS JOIN LATERAL ( SELECT i.fournisseur_siren, i.etablissement_id, i.fournisseur_id
            FROM public.factures_identite i WHERE i.id = vf.facture_id OFFSET 0) f
     CROSS JOIN LATERAL ( SELECT l0.id, l0.facture_id, l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation, l0.designation_normalisee, l0.unite, l0.unite_normalisee, l0.quantite, l0.montant_ht, l0.remise_pct FROM public.lignes_facture l0
            WHERE l0.facture_id = vf.facture_id AND l0.quantite > 0 AND l0.montant_ht > 0 OFFSET 0) l
     LEFT JOIN public.etablissements_fournisseur e0 ON e0.id = f.etablissement_id
     LEFT JOIN public.etablissements_fournisseur e ON e.id = COALESCE(e0.fusionne_dans, e0.id)
     LEFT JOIN public.fournisseurs fo ON fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id)
     LEFT JOIN public.rapprochements_articles rv ON rv.article_fournisseur_id = l.article_fournisseur_id AND rv.valide_le IS NOT NULL
     LEFT JOIN ponts p ON p.article_source_id = l.article_fournisseur_id AND rv.article_fournisseur_id IS NULL
     LEFT JOIN public.articles_reference ar ON ar.id = COALESCE(rv.article_reference_id, p.article_reference_id)
  WHERE vf.statut = 'acceptee' AND vf.type_document = 'facture' AND NOT vf.date_future;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
