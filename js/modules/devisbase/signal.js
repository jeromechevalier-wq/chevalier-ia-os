// Devis 0.2.0, écran en direct (étude 3.4, PR 3a, 28/11/2026) : quand le serveur écrit dans la base, il touche le document devisbase_signaux/<espace> ;
// l'écran le suit et relit tout le catalogue. Ce fichier est PUR : l'écoute Firestore est injectée (donnees.js, `ecouterSignal`), il se teste seul.
//  - le premier instantané (l'état au moment où l'écoute commence) ne recharge rien ;
//  - ensuite, toute modification du document = UN rechargement, regroupé sur `delai` ms (plusieurs signaux rapprochés : un seul rechargement) ;
//  - le CONTENU du signal n'est jamais lu (ni compteur, ni objet, ni heure) : seul le fait qu'il change compte ;
//  - une erreur d'écoute = un avertissement dans la console, sans le texte de Firestore ; l'écran reste utilisable ;
//  - la fonction rendue arrête tout (écoute et minuteur en attente).

export const DELAI_SIGNAL_MS = 1000;
const MINUTEUR = Object.freeze({ poser: (f, ms) => setTimeout(f, ms), annuler: (t) => clearTimeout(t) });

/**
 * `ecouter(surChangement, surErreur)` : démarre l'écoute et rend la fonction qui l'arrête ; `recharger()` : relit le catalogue.
 * Rend la fonction d'arrêt.
 */
export function suivreSignal({ ecouter, recharger, delai = DELAI_SIGNAL_MS, minuteur = MINUTEUR, avertir = (m) => console.warn(m) }) {
  let premier = true;
  let attente = null;
  let fini = false;
  let arretEcoute = null;
  const surChangement = () => {
    if (fini) return;
    if (premier) { premier = false; return; }
    if (attente !== null) return;
    attente = minuteur.poser(() => { attente = null; if (!fini) recharger(); }, delai);
  };
  const surErreur = () => { if (!fini) avertir('Devis 0.2.0 : le suivi en direct du catalogue est interrompu ; la liste reste utilisable.'); };
  try { arretEcoute = ecouter(surChangement, surErreur); } catch { surErreur(); }
  return () => {
    if (fini) return;
    fini = true;
    if (attente !== null) minuteur.annuler(attente);
    attente = null;
    try { arretEcoute?.(); } catch { /* écoute déjà fermée */ }
  };
}
