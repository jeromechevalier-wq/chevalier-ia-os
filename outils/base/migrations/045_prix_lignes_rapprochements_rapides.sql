-- 045 : v_td_prix_lignes lit les rapprochements validés par l'index (30/11/2026, plan « lenteur à grosse base », L1). MÊME RÉSULTAT : mêmes colonnes,
-- même ordre, mêmes types, mêmes lignes. PLAN : pas encore appliquée. À installer APRÈS 044 (et donc après 039).
--
-- Le problème (mesuré sur une base jetable de 45 000 factures et 450 000 lignes) : v_td_prix_lignes de 039 mettait ≈ 20 s, et avec elle tout ce qui la
-- lit (v_td_prix_evolution, v_td_prix_controle_6mois, v_td_articles_poids, v_hausses_etat, v_hausses_a_traiter, v_hausses_cartes), au-delà du délai de
-- 10 s de la porte. 44 s sur 45 passaient dans UNE jointure, celle des rapprochements validés : PostgreSQL croit n'avoir qu'une ligne à traiter (il ne
-- sait pas estimer le statut calculé des factures), alors il compare CHAQUE ligne de prix à CHAQUE rapprochement (« Rows Removed by Join Filter » :
-- 950 millions). C'est le piège que 039 a réparé pour les lignes de facture, revenu par une autre porte quand le volume grandit.
--
-- Ce que fait ce fichier : UN « create or replace view » de v_td_prix_lignes, et RIEN d'autre (aucune table, colonne, index, fonction, droit ni donnée).
-- Le texte est celui de 039, mot pour mot, sauf une jointure :
--   avant : LEFT JOIN public.rapprochements_articles rv ON rv.article_fournisseur_id = l.article_fournisseur_id AND rv.valide_le IS NOT NULL
--   après : LEFT JOIN LATERAL (SELECT … FROM public.rapprochements_articles r0 WHERE r0.article_fournisseur_id = l.article_fournisseur_id
--             AND r0.valide_le IS NOT NULL OFFSET 0) rv ON true
-- Le « offset 0 » empêche PostgreSQL de « déplier » la sous-requête : il lit le rapprochement de CHAQUE ligne par l'index rapprochements_un_en_cours
-- (espace, article ; 002), quel que soit son (mauvais) pronostic. NE PAS RETIRER « offset 0 » pour simplifier : la lenteur reviendrait.
-- Même résultat : rapprochements_articles = rapprochements_articles_tous non archivés (004), et l'index unique partiel rapprochements_un_en_cours garantit
-- AU PLUS UN rapprochement en cours par article : la jointure gauche et la jointure latérale rendent les mêmes lignes (article vide : aucune des deux ne
-- trouve rien). Même sécurité par ligne (la vue rapprochements_articles est en security_invoker, l'espace est filtré pareil).
-- Colonnes, ordre et types inchangés (sinon « create or replace view » refuse) : les vues qui la lisent ne sont pas touchées ; droits et propriétaire
-- survivent à « create or replace view » ; security_invoker est redonné explicitement.
--
-- Prouvé par le test 41_vues_prix_rapides.sql (partie 045 : même résultat que la vue de 039 recopiée mot pour mot dans le test, et que celle de 006 ;
-- forme du plan ; seule cette vue change ; retour arrière). Retour arrière : scripts/045-revenir.sql (AVANT 039-revenir.sql, qui refuse sinon).
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (lock_timeout=5s), après 044. Rejouable.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE : rejouer 039 seule remettrait la jointure lente (sans erreur, même résultat).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_td_prix_lignes') is null or pg_get_viewdef('public.v_td_prix_lignes'::regclass) !~* 'offset 0' then
    raise exception '045 demande la migration 039 (v_td_prix_lignes rapide)';
  end if;
  if to_regclass('public.v_hausses_cartes') is null then
    raise exception '045 demande la migration 044 (v_hausses_cartes)';
  end if;
  if to_regclass('public.rapprochements_un_en_cours') is null then
    raise exception '045 demande l''index rapprochements_un_en_cours (002)';
  end if;
end $$;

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
     LEFT JOIN LATERAL ( SELECT r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient FROM public.rapprochements_articles r0
            WHERE r0.article_fournisseur_id = l.article_fournisseur_id AND r0.valide_le IS NOT NULL OFFSET 0) rv ON true
     LEFT JOIN ponts p ON p.article_source_id = l.article_fournisseur_id AND rv.article_fournisseur_id IS NULL
     LEFT JOIN public.articles_reference ar ON ar.id = COALESCE(rv.article_reference_id, p.article_reference_id)
  WHERE vf.statut = 'acceptee' AND vf.type_document = 'facture' AND NOT vf.date_future;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
