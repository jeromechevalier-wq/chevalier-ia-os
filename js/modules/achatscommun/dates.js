// Date lisible des Achats (A53, 29/11/2026) : copie EXACTE de `dateFr` de js/modules/achatsfactures/logique.js. Ce fichier-là est copié tel quel vers le serveur
// (scripts/preparer-fonctions.js) et ne peut rien importer : la fiche fournisseur commune (achatscommun) prend donc cette copie. Verrou : tests/achats-fiche-fournisseur.test.js
// vérifie que les deux donnent le même texte.

const FUSEAU = 'Europe/Paris';

/** Date sans heure (AAAA-MM-JJ) écrite telle quelle, jamais convertie en fuseau (sinon décalage d'un jour). Un horodatage complet est converti en date de Paris. */
export const dateFr = (valeur) => {
  if (!valeur) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valeur).toLocaleDateString('fr-FR', { timeZone: FUSEAU });
};

/** Durée d'un message court (ms) : la même que `DUREE_MESSAGE` de js/modules/achatsfactures/logique.js (verrou dans le même test). */
export const DUREE_MESSAGE = 4000;
