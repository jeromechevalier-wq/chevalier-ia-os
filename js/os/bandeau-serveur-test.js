// Bandeau permanent du serveur de test (PR 2, 06/12/2026, spec « environnement-test », exigence E1) : affiché sur le site de test, JAMAIS sur la production.
// Pas de bouton pour le fermer, pas de mémoire dans le navigateur : il revient à chaque chargement. Il est bleu (information) : le bandeau orange du « mode test » (données marquées test) est
// un autre sujet et reste distinct. Même code chez Jérôme et chez les clients ; le bandeau ne s'allume que sur un site dont l'hôte est celui d'un site de test (js/os/serveur.js).
import { estServeurTest, titreOnglet, TEXTE_BANDEAU_SERVEUR_TEST } from './serveur.js';

/** Pose le bandeau et décale la page ; sans effet sur la production et si le bandeau est déjà là. `w` et `doc` : injectés dans les tests. Renvoie l'élément (ou null). */
export function afficherBandeauServeurTest(doc = document, w = globalThis) {
  if (!estServeurTest(w) || doc.querySelector('.bandeau-serveur-test')) return null;
  const bandeau = doc.createElement('div');
  bandeau.className = 'bandeau-serveur-test';
  bandeau.setAttribute('role', 'status');
  bandeau.dataset.role = 'bandeau-serveur-test';
  bandeau.textContent = TEXTE_BANDEAU_SERVEUR_TEST;
  doc.body.prepend(bandeau);
  doc.documentElement.classList.add('avec-bandeau-serveur-test');
  try { doc.title = titreOnglet(doc.title, w); } catch { /* le titre de l'onglet est un confort, pas une barrière */ }
  return bandeau;
}
