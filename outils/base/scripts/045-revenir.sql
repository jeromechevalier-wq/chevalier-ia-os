-- 045 : RETOUR ARRIÈRE. Remet le texte de v_td_prix_lignes de 039 (recopié MOT POUR MOT de migrations/039_vues_prix_rapides.sql), et rien d'autre.
-- Les résultats sont les mêmes (prouvé par le test 41), seule la jointure des rapprochements validés redevient lente à gros volume.
-- Ce n'est PAS une migration (le test 41 le joue sur une base jetable).
-- ORDRE : 045-revenir AVANT 039-revenir (039-revenir refuse de tourner tant que 045 est installée).
-- Refuse si 039 n'est pas installée (la vue n'a pas « offset 0 ») : il remettrait sinon 039 sans le dire.
-- Utilisation : compte propriétaire des tables, psql -X -v ON_ERROR_STOP=1, depuis outils/base, en une transaction, une commande par ligne :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/045-revenir.sql
--   commit;
-- Rejouable. Après un retour arrière, la prochaine installation se refait par migrations/045_prix_lignes_rapprochements_rapides.sql.

-- Le refus arrête ce fichier (« \quit » : seul ce fichier s'arrête), même si l'appelant a mis ON_ERROR_STOP à 0.
select (to_regclass('public.v_td_prix_lignes') is null or pg_get_viewdef('public.v_td_prix_lignes'::regclass) !~* 'offset 0') as revenir_045_bloque \gset
\if :revenir_045_bloque
do $$ begin raise exception '045-revenir : la migration 039 n''est pas installée (v_td_prix_lignes sans « offset 0 ») : rien n''a été fait.'; end $$;
\quit
\endif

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
