// MCP1-C (19/12/2026) : le jeu INVENTÉ et la fausse base des tests de lister_articles_achat pilotable (copie du jeu de tests/mcp-achats-articles.test.js, qui n'exporte rien).
// Aucune donnée réelle, aucun prénom : fournisseurs « Négoce A » et « Négoce B », adresses en exemple.test.
import { fausseBase, donneesDeBase, FONCTIONS, COLONNES_VUE_TEST, id } from './_achats-essai.js';

export { id };
// ————— le jeu —————
export const FA = id(3001), FB = id(3002);                 // fournisseurs « Négoce A », « Négoce B »
export const R1 = id(3101), R2 = id(3102), R3 = id(3103);   // articles internes
export const A1 = id(3201), A2 = id(3202), A3 = id(3203), A4 = id(3204), A5 = id(3205), A6 = id(3206);
const AG = id(3301);
export const AUTRE = id(3999);
const fac = (n, x = {}) => ({ id: id(3400 + n), fournisseur: 'Négoce A', numero: `FA-${n}`, date_facture: '2026-11-01', montant_ht: 100, montant_ttc: 120, statut: 'acceptee', archivee_le: null,
  type_document: 'facture', chantier_id: null, created_at: '2026-11-01T10:00:00Z', etablissement_id: AG, ...x });
const ligne = (n, article, facture, x = {}) => ({ id: id(3500 + n), facture_id: facture, article_fournisseur_id: article, position: 1, designation: 'Ligne essai', reference_fournisseur: 'REF',
  quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: null, montant_ht: 100, taux_tva: 20, created_at: '2026-11-01T10:00:00Z', ...x });

export const COLONNES = {
  articles_fournisseur: ['id', 'fournisseur_id', 'reference', 'designation', 'unite', 'nom_court'],
  fournisseurs: ['nom_court'],
  articles_reference: ['id', 'nom', 'unite_reference', 'actif'],
  rapprochements_articles: ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'],
  lignes_facture: ['article_fournisseur_id', 'created_at'],
  v_refus_rapprochements: ['article_fournisseur_id', 'article_reference_id', 'refuse_par', 'refuse_le', 'par_ou'],
  v_articles_nature: ['article_fournisseur_id', 'nature', 'raison'],
  v_suggestions_ia_raisons: ['article_fournisseur_id', 'article_reference_id', 'raison_ia', 'confiance_ia'],
  v_reglages_achats: ['periode_mois'],
  v_td_articles_poids: ['article_fournisseur_id', 'achete_ht_12_mois', 'nb_factures_12_mois', 'poids'],
  ...COLONNES_VUE_TEST,
};
const LISTE_UNITES = { nom: 'liste_unites', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] };
const UNITES = ['u', 'kg', 'm2', 'planche'];

export function jeu() {
  const d = donneesDeBase();
  d.fournisseurs = [{ id: FA, siren: '111111111', nom: 'Négoce A', nom_court: 'NA', statut: 'actif' }, { id: FB, siren: '222222222', nom: 'Négoce B', nom_court: null, statut: 'actif' }];
  d.etablissements_fournisseur = [{ id: AG, fournisseur_id: FA, siret: '11111111100011', nom_agence: 'Agence Centre', ville: 'Ville Essai', actif: true, fusionne_dans: null }];
  d.articles_fournisseur = [
    { id: A1, fournisseur_id: FA, reference: 'S04-25', designation: 'Sable 0/4 en sac 25 kg', unite: 'sac', nom_court: 'Sable sac' },
    { id: A2, fournisseur_id: FB, reference: 'S04-V', designation: 'Sable 0/4 vrac', unite: 'kg', nom_court: null },
    { id: A3, fournisseur_id: FA, reference: 'TP165', designation: 'Tuile plate 165', unite: 'u', nom_court: null },
    { id: A4, fournisseur_id: FB, reference: null, designation: 'Éco-contribution', unite: 'u', nom_court: null },
    { id: A5, fournisseur_id: FA, reference: 'CG35', designation: 'Ciment gris 35 kg', unite: 'sac', nom_court: null },
  ];
  d.articles_reference = [
    { id: R1, nom: 'Sable 0/4', unite_reference: 'kg', actif: true },
    { id: R2, nom: 'Tuile plate', unite_reference: 'u', actif: true },
  ];
  d.rapprochements_articles = [
    { article_fournisseur_id: A1, article_reference_id: R1, coefficient: 0.04, valide_le: '2026-11-02T10:00:00Z', valide_par: 'achats@exemple.test', suggere_par_ia: false },
    { article_fournisseur_id: A2, article_reference_id: R1, coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true },
    { article_fournisseur_id: A3, article_reference_id: R2, coefficient: 1, valide_le: null, valide_par: null, suggere_par_ia: true }, // suggestion SEULE : à rapprocher
  ];
  d.v_refus_rapprochements = [{ article_fournisseur_id: A5, article_reference_id: R1, refuse_par: 'achats@exemple.test', refuse_le: '2026-11-20T09:00:00Z', par_ou: 'ecran' }];
  d.v_articles_nature = [{ article_fournisseur_id: A4, nature: 'frais', raison: 'Taxe sur la facture' }];
  d.v_suggestions_ia_raisons = [
    { article_fournisseur_id: A2, article_reference_id: R1, raison_ia: 'Même sable 0/4, vendu au kg', confiance_ia: 0.9 },
    { article_fournisseur_id: A3, article_reference_id: R2, raison_ia: 'À confirmer : format inconnu', confiance_ia: 0.4 },
  ];
  d.v_reglages_achats = [{ periode_mois: 12 }];
  d.v_td_articles_poids = [
    { article_fournisseur_id: A2, achete_ht_12_mois: 4400, nb_factures_12_mois: 1, poids: 'A' },
    { article_fournisseur_id: A1, achete_ht_12_mois: 310, nb_factures_12_mois: 2, poids: 'B' },
  ];
  d.factures = [
    fac(1, { date_facture: '2026-11-01' }), fac(2, { date_facture: '2026-10-01' }), fac(3, { date_facture: '2026-11-15', fournisseur: 'Négoce B', etablissement_id: null }),
    fac(4, { date_facture: '2026-12-01' }),                                 // facture de TEST (plus récente)
    fac(5, { date_facture: '2026-12-02', type_document: 'avoir' }),         // avoir
    fac(6, { date_facture: '2026-12-03', statut: 'refusee' }),              // refusée
  ];
  d.lignes_facture = [
    ligne(1, A1, id(3401), { quantite: 1, montant_ht: 100 }),
    ligne(2, A1, id(3402), { quantite: 2, montant_ht: 210 }),
    ligne(3, A2, id(3403), { quantite: 1000, montant_ht: 4400, unite: 'kg' }),
    ligne(4, A1, id(3404), { quantite: 1, montant_ht: 500 }),
    ligne(5, A1, id(3405), { quantite: 1, montant_ht: 1 }),
    ligne(6, A1, id(3406), { quantite: 1, montant_ht: 2 }),
  ];
  d.v_factures_test = [{ facture_id: id(3404), marquee: true, par_fournisseur: false }];
  return d;
}

/** Une base « à jour » ; `sans` : colonnes retirées du catalogue (base ancienne) ; `panne(sql)` ; `sansUnites` : la fonction liste_unites absente. */
export function base({ donnees = jeu(), sans = [], panne = null, sansUnites = false, enPlus = {}, fonctionsEnPlus = [] } = {}) {
  const colonnesEnPlus = Object.fromEntries(Object.entries({ ...COLONNES, ...enPlus }).filter(([t]) => !sans.includes(t))
    .map(([t, cols]) => [t, cols.filter((c) => !sans.includes(`${t}.${c}`))]));
  return fausseBase({
    donnees, colonnesEnPlus, fonctions: [...(sansUnites ? FONCTIONS : [...FONCTIONS, LISTE_UNITES]), ...fonctionsEnPlus],
    panne: (sql, valeurs) => {
      if (panne) { const r = panne(sql, valeurs); if (r) return r; }
      if (sql.includes('"liste_unites"')) return { rows: [{ valeur: UNITES }] };
      return null;
    },
  });
}
