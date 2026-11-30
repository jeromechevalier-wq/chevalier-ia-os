-- 039 : RETOUR ARRIÈRE. Remet les deux vues de 006 (texte recopié MOT POUR MOT de migrations/006_vues.sql), v_td_prix_evolution d'abord,
-- v_td_prix_lignes ensuite (même ordre que 039 : la vue qui lit avant la vue lue), et rien d'autre. Les résultats sont les mêmes (prouvé par le test 41),
-- seules les vues redeviennent lentes. Ce n'est PAS une migration (le test 41 le joue sur une base jetable).
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/039-revenir.sql
--   commit;
-- Après un retour arrière, la prochaine installation se refait par migrations/039_vues_prix_rapides.sql (procédure en tête de scripts/039-avant.sql).
-- Depuis 045 : refuse de tourner tant que 045 est installée (sa jointure latérale des rapprochements, « rapprochements_articles r0 », est dans la vue) ;
-- jouer d'abord scripts/045-revenir.sql. Sinon un retour arrière de 039 remettrait la jointure lente de 006 sans le dire.
-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.

select (pg_get_viewdef('public.v_td_prix_lignes'::regclass) ~* 'rapprochements_articles r0') as revenir_039_bloque \gset
\if :revenir_039_bloque
do $$ begin raise exception '039-revenir : la migration 045 est installée : joue d''abord scripts/045-revenir.sql (rien n''a été fait).'; end $$;
\quit
\endif

create or replace view public.v_td_prix_evolution WITH (security_invoker='true') AS
 WITH l AS (
         SELECT v_td_prix_lignes.article_fournisseur_id,
            v_td_prix_lignes.date_prix,
            v_td_prix_lignes.fournisseur,
            v_td_prix_lignes.etablissement_id,
            v_td_prix_lignes.unite_normalisee,
            v_td_prix_lignes.quantite,
            v_td_prix_lignes.montant_ht,
            v_td_prix_lignes.prix_net,
            v_td_prix_lignes.article_reference_id,
            v_td_prix_lignes.libelle_reference,
            v_td_prix_lignes.unite_reference,
            v_td_prix_lignes.coefficient,
            v_td_prix_lignes.rapproche,
            v_td_prix_lignes.origine_rapprochement
           FROM public.v_td_prix_lignes
          WHERE (v_td_prix_lignes.article_fournisseur_id IS NOT NULL)
        ), jours AS (
         SELECT l.article_fournisseur_id,
            l.date_prix,
            (sum(l.montant_ht) / NULLIF(sum(l.quantite), (0)::numeric)) AS prix_jour
           FROM l
          GROUP BY l.article_fournisseur_id, l.date_prix
        ), bornes AS (
         SELECT jours.article_fournisseur_id,
            min(jours.date_prix) AS date_premier,
            max(jours.date_prix) AS date_dernier,
            count(*) AS nb_dates
           FROM jours
          GROUP BY jours.article_fournisseur_id
        ), tot AS (
         SELECT l.article_fournisseur_id,
            count(*) AS nb_achats,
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
    (b.nb_dates)::integer AS nb_dates,
    b.date_premier,
    b.date_dernier,
    j1.prix_jour AS prix_premier,
    j2.prix_jour AS prix_dernier,
    t.prix_min,
    t.prix_max,
        CASE
            WHEN (b.nb_dates >= 2) THEN round((((100)::numeric * (j2.prix_jour - j1.prix_jour)) / NULLIF(j1.prix_jour, (0)::numeric)), 2)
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
   FROM (((((tot t
     JOIN bornes b ON ((b.article_fournisseur_id = t.article_fournisseur_id)))
     JOIN jours j1 ON (((j1.article_fournisseur_id = t.article_fournisseur_id) AND (j1.date_prix = b.date_premier))))
     JOIN jours j2 ON (((j2.article_fournisseur_id = t.article_fournisseur_id) AND (j2.date_prix = b.date_dernier))))
     JOIN public.articles_fournisseur af ON ((af.id = t.article_fournisseur_id)))
     LEFT JOIN public.fournisseurs fo ON ((fo.id = af.fournisseur_id)));
create or replace view public.v_td_prix_lignes WITH (security_invoker='true') AS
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
   FROM ((((((((public.lignes_facture l
     JOIN public.v_td_factures vf ON (((vf.facture_id = l.facture_id) AND (vf.statut = 'acceptee'::text) AND (vf.type_document = 'facture'::text) AND (NOT vf.date_future))))
     JOIN public.factures f ON ((f.id = l.facture_id)))
     LEFT JOIN public.etablissements_fournisseur e0 ON ((e0.id = f.etablissement_id)))
     LEFT JOIN public.etablissements_fournisseur e ON ((e.id = COALESCE(e0.fusionne_dans, e0.id))))
     LEFT JOIN public.fournisseurs fo ON ((fo.id = COALESCE(e0.fournisseur_id, f.fournisseur_id))))
     LEFT JOIN public.rapprochements_articles rv ON (((rv.article_fournisseur_id = l.article_fournisseur_id) AND (rv.valide_le IS NOT NULL))))
     LEFT JOIN public.v_td_prix_ponts p ON (((p.article_source_id = l.article_fournisseur_id) AND p.applique AND (rv.article_fournisseur_id IS NULL))))
     LEFT JOIN public.articles_reference ar ON ((ar.id = COALESCE(rv.article_reference_id, p.article_reference_id))))
  WHERE ((l.quantite > (0)::numeric) AND (l.montant_ht > (0)::numeric));
