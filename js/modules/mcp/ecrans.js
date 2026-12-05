// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module « Accès MCP » : page d'information (lecture seule) sur la connexion d'un assistant (Claude, ChatGPT) à l'espace du client.
// Route : mcp/infos. Présent chez Jérôme (racine) comme chez les clients ; à la racine la page ne lit rien dans Firestore.
import { vider, h, icone } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { rendreInfos } from './ecran.js';
import { maisonNeutre } from '../../os/identite-maison.js';

// Feuille de style propre au module, ajoutée au premier affichage.
function ajouterFeuille() {
  if (document.querySelector('link[data-mcp]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/mcp.css', import.meta.url).href;
  l.dataset.mcp = '1';
  document.head.append(l);
}

let montee = null;

function quitter() {
  montee?.quitter?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  if (segs[0] !== 'infos') {
    naviguer('mcp/infos', { remplacer: true });
    return quitter;
  }
  if (montee && conteneur.firstChild) return quitter;
  ajouterFeuille();
  quitter();
  vider(conteneur);
  montee = { quitter: rendreInfos(conteneur) };
  conteneur.scrollTop = 0;
  return quitter;
}

/** Réglages > Accès MCP : rien à régler, un renvoi vers la page d'information (lien de connexion, mode d'emploi, membres). */
export function reglages(page, { chezClient = true } = {}) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-mcp' },
    h('h2', {}, icone('link', { taille: 18 }), 'Connexion de ChatGPT'),
    h('p', { class: 'aide' }, 'Ce module n’a pas de réglage à toi : il s’allume ou s’éteint pour ton espace. ' + (chezClient ? 'Le lien de connexion, le mode d’emploi et la liste des membres autorisés sont sur la page Connexion.' : 'L’adresse de connexion et le mode d’emploi sont sur la page Connexion ; les comptes autorisés sont fixés par ' + (maisonNeutre() ? 'l’administrateur.' : 'Jérôme.'))),
    h('a', { class: 'bouton bouton-secondaire', href: lien('mcp/infos') }, icone('link', { taille: 16 }), 'Ouvrir la page Connexion')));
  return null;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
