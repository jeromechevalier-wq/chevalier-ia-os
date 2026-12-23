// Les factures d'UN fournisseur, pour le bloc de sa fiche (07/12/2026). Lecture seule, par le client de la base : table `factures` et colonnes que la liste Factures lit déjà (aucune porte nouvelle).
// Un module Achats n'en importe pas un autre : les mots d'état et la règle de rattachement d'une facture à sa fiche sont RECOPIÉS de achatsfactures (logique.js, donnees.js),
// et le verrou tests/achats-factures-fournisseur.test.js casse si les deux s'écartent.
import { lireInterrupteur } from './sans-validation.js';
import { lireEssais, lireFacturesTest } from './essai.js';

export const COLONNES_FACTURES_DU_FOURNISSEUR = ['id', 'fournisseur_siren', 'etablissement_id', 'numero', 'date_facture', 'montant_ttc', 'statut', 'type_document', 'acceptee_malgre_alerte', 'created_at', 'extraction_erreur'];
export const MAXIMUM_FACTURES_LUES = 10000;
export const LIBELLE_STATUT_FACTURE = Object.freeze({ a_valider: 'À valider', acceptee: 'Acceptée', refusee: 'Refusée' });
export const BULLE_NON_LU = 'Non lu sur la facture.';

/** Le montant TTC écrit comme dans la liste : un avoir s'affiche en négatif. null s'il manque. */
export function montantAffiche(f) {
  if (f.montant_ttc === null || f.montant_ttc === undefined) return null;
  const n = f.type_document === 'avoir' ? -Math.abs(f.montant_ttc) : f.montant_ttc;
  return n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

/** L'identifiant de la fiche d'une facture, ou null : par le SIREN (lu sur la facture, sinon celui du SIRET de son agence), sinon par l'agence reliée. */
export function idFicheDeFacture(f, fiches, agences) {
  const agence = f.etablissement_id ? agences.find((a) => a.id === f.etablissement_id) : null;
  const siretAgence = agence?.siret && /^\d{14}$/.test(agence.siret.trim()) ? agence.siret.trim().slice(0, 9) : null;
  const siren = (f.fournisseur_siren && /^\d{9}$/.test(String(f.fournisseur_siren).trim()) ? String(f.fournisseur_siren).trim() : null) ?? siretAgence;
  const fiche = (siren ? fiches.find((x) => x.siren === siren) : null) ?? (agence?.fournisseur_id ? fiches.find((x) => x.id === agence.fournisseur_id) : null);
  return fiche && fiche.nom?.trim() ? fiche.id : null;
}

/** { liste, complete, allume } (`allume` : « plus de validation », les mots d'état changent) : les factures de la fiche `id`, marquées `test` comme dans la liste. Une lecture en échec ou coupée des fiches LÈVE (jamais « aucune facture » sur une panne). */
export async function lireFacturesDuFournisseur(c, id) {
  const [fa, fo, ag, interrupteur] = await Promise.all([
    c.lire('factures', { colonnes: COLONNES_FACTURES_DU_FOURNISSEUR, tri: [{ col: 'created_at', asc: false }, 'id'] }),
    c.lire('fournisseurs', { colonnes: ['id', 'siren', 'nom'], tri: ['id'] }),
    c.lire('etablissements_fournisseur', { colonnes: ['id', 'siret', 'fournisseur_id'], tri: ['id'] }),
    lireInterrupteur(c), // ne lève jamais
  ]);
  if (fo.tronque || ag.tronque) throw new Error('Fiches fournisseurs incomplètes');
  const miennes = fa.lignes.filter((f) => String(idFicheDeFacture(f, fo.lignes, ag.lignes)) === String(id));
  const tests = await lireFacturesTest(c);
  const essais = tests ? null : await lireEssais(c);
  const fournisseurDeTest = !!essais && [...essais.ids].some((x) => String(x) === String(id));
  return { liste: miennes.map((f) => ({ ...f, test: tests ? tests.has(f.id) : fournisseurDeTest })), complete: !fa.tronque && fa.lignes.length < MAXIMUM_FACTURES_LUES, allume: interrupteur.allume };
}
