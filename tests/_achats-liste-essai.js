// MCP1-B (19/12/2026) : jeux de factures INVENTÉES pour les tests des listes pilotables (tests/mcp-achats-liste-pilotable.test.js) : aucun nom ni donnée réelle.
// Les lignes sont rangées comme la base les rend (date de facture décroissante, sans date en dernier, puis création décroissante).
import { id, fausseBase, donneesDeBase } from './_achats-essai.js';

export const CH_ALPHA = id(1101);
export const CH_BETA = id(1102);
export const CHANTIERS_LISTE = [
  { id: CH_ALPHA, nom: 'Chantier Alpha', client: 'Client A', adresse: '1 rue Essai', statut: 'en_cours', code: 'C-A', archive: false },
  { id: CH_BETA, nom: 'Chantier Beta', client: 'Client B', adresse: '2 rue Essai', statut: 'en_cours', code: 'C-B', archive: false },
];
export const idF = (k) => id(2000 + k);

// [k, fournisseur, numéro, date, TTC, statut, type, chantier, date de décision]
const LIGNES_12 = [
  [6, 'Peinture Essai', 'FA-106', '2026-12-02', 250.5, 'a_valider', 'facture', null, null],
  [5, 'Bois Essai', 'FA-105', '2026-11-30', 500, 'acceptee', 'facture', CH_ALPHA, '2026-12-01T09:00:00Z'],
  [11, 'Peinture Essai', 'FA-111', '2026-11-25', 499.99, 'acceptee', 'facture', CH_ALPHA, '2026-11-26T09:00:00Z'],
  [7, 'Ciment Essai', 'AV-107', '2026-11-20', 100, 'acceptee', 'avoir', CH_BETA, '2026-11-21T09:00:00Z'],
  [3, 'Acier Essai', 'FA-103', '2026-11-15', 1200, 'acceptee', 'facture', CH_BETA, '2026-11-16T09:00:00Z'],
  [12, 'Ciment Essai', null, '2026-11-12', 700, 'refusee', 'facture', null, '2026-11-13T09:00:00Z'],
  [2, 'Ciment Essai', 'FA-102', '2026-11-10', 150, 'a_valider', 'facture', null, null],
  [1, 'Bois Essai', 'FA-101', '2026-11-03', 600, 'acceptee', 'facture', CH_ALPHA, '2026-11-04T09:00:00Z'],
  [10, 'Bois Essai', 'FA-110', '2026-11-01', 1000, 'acceptee', 'facture', null, '2026-11-02T09:00:00Z'],
  [4, 'Zinc Essai', 'FA-104', '2026-10-28', 100, 'refusee', 'facture', null, '2026-10-29T09:00:00Z'],
  [9, 'Zinc Essai', 'FA-109', '2026-09-15', null, 'a_valider', 'facture', null, null],
  [8, 'Acier Essai', 'FA-108', null, 300, 'a_valider', 'facture', null, null],
];

const facture = ([k, fournisseur, numero, date, ttc, statut, type, chantier, decision]) => ({
  id: idF(k), fournisseur, numero, date_facture: date, montant_ht: ttc === null ? null : Math.round((ttc / 1.2) * 100) / 100, montant_ttc: ttc, statut, type_document: type, chantier_id: chantier,
  extraction_erreur: null, created_at: `2026-12-0${k % 9 + 1}T10:00:00Z`, date_decision: decision, decide_par: decision ? 'chef@exemple.test' : null,
});

/** Les 12 factures du jeu de base (dont un avoir, une sans date, une sans montant, une sans numéro). */
export const factures12 = () => LIGNES_12.map(facture);

/** 20 factures inventées (les 12, puis 8 de plus avec des fournisseurs, dates et montants variés), dans l'ordre de la base. */
export function factures20() {
  const plus = [];
  const f = ['Bois Essai', 'Zinc Essai', 'Acier Essai', 'Ciment Essai'];
  for (let i = 0; i < 8; i += 1) {
    plus.push([13 + i, f[i % 4], `FB-${200 + i}`, `2026-10-${String(5 + i * 3).padStart(2, '0')}`, 100 + i * 137.5, i % 3 === 0 ? 'a_valider' : 'acceptee', 'facture', i % 2 ? CH_BETA : null, i % 3 === 0 ? null : `2026-10-${String(6 + i * 3).padStart(2, '0')}T09:00:00Z`]);
  }
  const toutes = [...LIGNES_12, ...plus].map(facture);
  return toutes.sort((a, b) => (a.date_facture === null) - (b.date_facture === null) || String(b.date_facture).localeCompare(String(a.date_facture)) || String(b.created_at).localeCompare(String(a.created_at)) || a.id.localeCompare(b.id));
}

/** Les vues facultatives lues par la liste (migrations 036, 074/075 et 113) : leurs colonnes, pour le catalogue de la fausse base. */
const VUES_FACULTATIVES = {
  v_factures_test: ['facture_id', 'marquee', 'par_fournisseur'],
  v_factures_corrections_etat: ['facture_id', 'fournisseur_siren_affiche', 'fournisseur_siret_affiche', 'siren_saisi_a_la_main', 'nb_corrections_en_vigueur', 'lecture_corrigee'],
  factures_rejets: ['facture_id', 'motif_type', 'original_id', 'original_numero'],
};
/** Une fausse base avec ces factures (et deux chantiers) ; `vues` : lignes de ces vues facultatives ({ v_factures_test: [...] }), absentes du catalogue si on n'en donne pas. */
export function baseAvec(factures, vues = {}, chantiers = CHANTIERS_LISTE) {
  const donnees = donneesDeBase();
  donnees.factures = factures;
  donnees.chantiers = chantiers;
  const colonnesEnPlus = {};
  for (const [nom, lignes] of Object.entries(vues)) { donnees[nom] = lignes; colonnesEnPlus[nom] = VUES_FACULTATIVES[nom]; }
  return fausseBase({ donnees, colonnesEnPlus });
}

/** Les trois vues du jeu « avec test, corrigée et rejetée » : la facture 7 est de test, la 5 est corrigée, la 4 est rejetée comme doublon de la 1. */
export const vuesRichesListe = () => ({
  v_factures_test: [{ facture_id: idF(7), marquee: true, par_fournisseur: false }],
  v_factures_corrections_etat: [{ facture_id: idF(5), fournisseur_siren_affiche: null, fournisseur_siret_affiche: null, siren_saisi_a_la_main: false, nb_corrections_en_vigueur: 1, lecture_corrigee: true }],
  factures_rejets: [{ facture_id: idF(4), motif_type: 'doublon', original_id: idF(1), original_numero: 'FA-101' }],
});
