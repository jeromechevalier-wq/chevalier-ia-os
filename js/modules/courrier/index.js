// Module « Courrier » (V1, PR 2, 03/12/2026) : tables et dépôt (serveur) seulement. AUCUN écran avant la PR 8 : déclaré avec `ecrans: []` et sans `entreeMenu` dans js/os/registre.js,
// donc jamais au menu. Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien. Ce fichier existe pour que le module soit monté comme les autres.
export const actionsRapides = []; // rien à créer depuis le menu

export function demarrer() { /* aucune donnée Firebase à écouter */ }

export function arreter() { /* rien à arrêter */ }

/** Aucune route avant la PR 8 : si l'on arrive ici par un lien, on le dit simplement. */
export function afficher(conteneur) {
  const p = document.createElement('p');
  p.textContent = 'Le Courrier n’a pas encore d’écran.';
  conteneur.replaceChildren(p);
  return () => {};
}

export function rechercher() { return { groupes: [] }; }
