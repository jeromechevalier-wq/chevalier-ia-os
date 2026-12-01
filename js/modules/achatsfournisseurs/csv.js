// Module Achats « Fournisseurs » : fabrication du fichier CSV (Excel français). LOGIQUE PURE (aucun réseau, aucun écran), testée par node.
// Séparateur « ; », UTF-8 avec BOM, dates JJ/MM/AAAA. Le fichier ne contient que ce que la personne voit déjà : volontairement SANS coordonnées bancaires (aucun IBAN).
// PR A15-2 : l'écran montre une ligne par fournisseur ; le fichier garde UNE LIGNE PAR IBAN (sans l'IBAN lui-même), avec son état en mots du lexique IBAN.
import { dateFr, LIBELLE_ETAT_FOURNISSEUR } from './logique.js';
import { montantsFournisseur, raisonsFournisseur } from '../achatscommun/surcout-fournisseurs.js';

export const BOM = '\uFEFF';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';
export const TEXTE_RIEN_A_EXPORTER = 'Rien à exporter';

/** Montant ou nombre : deux décimales, virgule décimale, pas d'espace de milliers (« -100,00 »). */
export const nombreCsv = (n) => n.toFixed(2).replace('.', ',');
/** Un texte qui commence par =, +, - ou @ (ou une tabulation, un retour chariot) est lu comme une formule par Excel : on le fait précéder d'une apostrophe. */
export const protegerFormule = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
/** Met entre guillemets (et double les guillemets) si la valeur contient « ; », un guillemet ou un saut de ligne. */
export const echapper = (t) => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);

/** Une cellule : du texte (protégé contre les formules Excel), un nombre (écrit tel quel, avec virgule) ou rien. */
export function formaterCellule(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? nombreCsv(c) : '';
  return echapper(protegerFormule(c));
}

/** Fichier complet : BOM, en-têtes, puis une ligne par enregistrement. */
export function construireCsv(entetes, lignes) {
  return BOM + [entetes, ...lignes].map((l) => l.map(formaterCellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}

const date = (v) => (v ? dateFr(v) : '');

export const ENTETES_FOURNISSEURS = Object.freeze(['Fournisseur', 'SIREN', 'État', 'Nombre de factures', 'Dernière facture', 'Surcoût sur un an au dernier prix (€)', 'Surcoût sur un an au prix moyen (€)']);

/**
 * Idée 33 : les deux dernières colonnes d'un fournisseur : le montant EXACT (deux décimales, virgule), ou le texte de la raison quand il manque (F1 à F5 : la cellule ne reste
 * jamais vide). `surcouts` : { lues, ligneDe(f), periodeMois } ; sans lecture (`lues` faux : vue absente, panne) : « pas disponible pour l'instant » (F4).
 */
export function cellulesSurcoutCsv(f, surcouts) {
  const lues = surcouts?.lues === true;
  const ligne = lues ? surcouts.ligneDe(f) : null;
  const m = lues ? montantsFournisseur(ligne) : null;
  const r = raisonsFournisseur(ligne, { vueLue: lues, periodeMois: surcouts?.periodeMois ?? null });
  const cellule = (montant, raison) => (montant ? montant.exact : raison?.texte ?? '');
  return [cellule(m?.dernier ?? null, r.dernier), cellule(m?.moyen ?? null, r.moyen)];
}

/**
 * Une ligne par IBAN des fournisseurs donnés (lignes de `fournisseursDepuis`) ; volontairement SANS coordonnées bancaires (l'export n'en contient jamais).
 * A35 : un fournisseur qui n'a encore aucun IBAN a lui aussi sa ligne, avec l'état vide. Idée 33 : le surcoût du fournisseur est répété sur chacune de ses lignes.
 */
export function fournisseursCsv(fournisseurs, surcouts = null) {
  const lignes = fournisseurs.flatMap((f) => {
    const sur = cellulesSurcoutCsv(f, surcouts);
    return f.ibans.length
      ? f.ibans.map((l) => [f.nom, f.siren, LIBELLE_ETAT_FOURNISSEUR[l.etat], l.nbFactures === null ? null : String(l.nbFactures), date(l.derniere), ...sur])
      : [[f.nom, f.siren, null, null, '', ...sur]];
  });
  return construireCsv(ENTETES_FOURNISSEURS, lignes);
}

export const nomFichierFournisseurs = (jour) => `fournisseurs-${jour}.csv`;
