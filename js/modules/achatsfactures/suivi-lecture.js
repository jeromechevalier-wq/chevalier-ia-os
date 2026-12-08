// La fiche d'une facture dont la lecture est en cours (08/12/2026) : on regarde toutes les 10 s si elle est finie, au plus 5 minutes. Ni écran ni réseau ici :
// `verifier()` (donné par l'Examiner) lit la facture et rafraîchit la page quand c'est fini ; l'Examiner arrête alors le suivi.
export const INTERVALLE_SUIVI_MS = 10_000;
export const DUREE_SUIVI_MS = 5 * 60_000;
export const TEXTE_LECTURE_LONGUE = 'La lecture prend plus de temps que prévu';

/** Un seul minuteur à la fois, jamais deux vérifications en même temps. `demarrer` ne repart pas de zéro s'il tourne déjà ; `arreter` ne laisse aucun minuteur. */
export function creerSuiviLecture({ verifier, surDelaiDepasse, intervalle = INTERVALLE_SUIVI_MS, duree = DUREE_SUIVI_MS,
  poser = (f, ms) => setTimeout(f, ms), retirer = (m) => clearTimeout(m), maintenant = Date.now }) {
  let minuteur = null;
  let tour = null; // null : arrêté ; sinon l'objet du suivi en cours (une réponse d'un suivi arrêté est ignorée)
  const arreter = () => { if (minuteur !== null) retirer(minuteur); minuteur = null; tour = null; };
  const programmer = (moi) => {
    minuteur = poser(async () => {
      minuteur = null;
      try { await verifier(); } catch (e) { console.warn('Facture : suivi de la lecture', e?.code ?? e?.message); }
      if (tour !== moi) return;
      if (maintenant() - moi.debut >= duree) { arreter(); surDelaiDepasse(); return; }
      programmer(moi);
    }, intervalle);
  };
  return {
    demarrer() { if (tour) return; tour = { debut: maintenant() }; programmer(tour); },
    arreter,
    enMarche: () => tour !== null,
  };
}

/** La personne est-elle en train d'écrire dans la page, ou dans une fenêtre ouverte ? La page n'est alors pas redessinée : on attend le prochain tour. */
export function saisieEnCours(racine, doc = racine.ownerDocument) {
  if (doc.querySelector('.voile-dialogue')) return true;
  const a = doc.activeElement;
  return Boolean(a && racine.contains(a) && a.matches('textarea, select, input:not([type="checkbox"]):not([type="radio"]), [contenteditable="true"]'));
}
