// Filtre demandé à la liste des Factures par un autre écran (Q6, 06/12/2026) : « Voir les factures sans chantier » de la fiche d'un chantier pose le filtre « Chantier non affecté » dans les filtres de
// la liste (valeur visible dans la fenêtre « Filtres », pastille effaçable), au lieu d'un comportement à part. LOGIQUE PURE, sans écran : une seule demande en attente, lue UNE fois par la liste
// (module Factures) quand elle se monte ; le module Chantiers n'importe pas le module Factures, les deux passent ici (achatscommun). La demande ne s'écrit nulle part (ni base, ni stockage).
/** La valeur du filtre « Chantier » des factures sans chantier : la MÊME que SANS_CHANTIER de achatsfactures/logique.js (un test les rend solidaires). */
export const VALEUR_SANS_CHANTIER = 'Chantier non affecté';
export const FILTRE_SANS_CHANTIER = Object.freeze({ chantiers: Object.freeze([VALEUR_SANS_CHANTIER]) });

let demande = null;

/** Mémorise le filtre à poser à la prochaine ouverture de la liste des Factures ({ chantiers: [...] }). Une forme invalide est ignorée. */
export function demanderFiltreFactures(filtre) {
  const c = filtre?.chantiers;
  demande = Array.isArray(c) && c.length > 0 && c.every((v) => typeof v === 'string' && v !== '') ? { chantiers: [...c] } : null;
}

/** Rend la demande en attente (et l'efface), ou null. */
export function prendreFiltreFacturesDemande() {
  const d = demande;
  demande = null;
  return d;
}
