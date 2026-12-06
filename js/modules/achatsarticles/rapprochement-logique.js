// Le sous-onglet « Rapprochement » : la part PURE (sans écran, sans réseau), pour être testée sans navigateur.
import { aUnRapprochement } from './selection.js';
import { estLienValide } from './association.js';
import { posteDeArticle } from '../achatscommun/onglet-article-liens.js';
import { jetonDeRapprochement, posteDeRapprochement } from '../achatscommun/onglet-rapprochement-liens.js';

/** Le libellé de l'action du message après « Enregistrer » : « Suivant (2 restants) ». */
export const libelleSuivant = (n) => `Suivant (${n} restant${n > 1 ? 's' : ''})`;
/** Le libellé quand il reste des suggestions mais qu'aucune ne s'ouvre en onglet (un seul article chacune) : on ouvre la liste. */
export const libelleVoirLaListe = (n) => `Voir la liste (${n} restant${n > 1 ? 's' : ''})`;
/** Durée du message « Suivant » : assez longue pour avoir le temps de cliquer (le message d'un refus, lui, dure 8 s). */
export const DUREE_MESSAGE_SUIVANT_MS = 15000;

/**
 * UNE seule façon de trouver l'onglet d'un rapprochement, pour la liste (« Rapprocher ces N articles », un clic de ligne) ET pour « Suivant » : les mêmes articles (`depart`, au moins 2), le même jeton,
 * et l'onglet de l'article interne quand son groupe a déjà un lien validé, sinon « Nouvel article ». Rend { jeton, cible, groupeValide } ou null (moins de 2 articles : pas d'onglet, la fenêtre prend le relais).
 */
export function cibleDeRapprochement(reference, depart) {
  if (!Array.isArray(depart) || depart.length < 2) return null;
  const jeton = jetonDeRapprochement(depart.map((x) => x.article.id));
  const groupeValide = !!reference && depart.some((x) => estLienValide(x, reference.id));
  const cible = groupeValide ? posteDeArticle(reference.id, reference.nom, { rapprochement: jeton }) : posteDeRapprochement(jeton);
  return cible ? { jeton, cible, groupeValide } : null;
}

/**
 * Les rapprochements à valider qu'il reste, UN par article interne qui porte au moins une suggestion de l'IA (état « suggéré », la même lecture que le compteur du menu et le filtre « Suggestions IA à valider »).
 * Chaque entrée : { reference, lignes } avec TOUTES les lignes liées à cet article interne (comme le clic d'une ligne de la liste). Une suggestion isolée (un seul article) compte aussi : ne pas la compter
 * ferait dire « plus aucune suggestion » alors que le menu en montre encore. Le menu compte des ARTICLES, « Suivant (N restants) » compte des RAPPROCHEMENTS.
 */
export function groupesRestants(liste) {
  const parReference = new Map();
  for (const x of Array.isArray(liste) ? liste : []) {
    if (x.etat === 'suggere' && aUnRapprochement(x) && x.reference) parReference.set(x.reference.id, x.reference);
  }
  return [...parReference.values()].map((reference) => ({ reference, lignes: liste.filter((y) => aUnRapprochement(y) && y.reference?.id === reference.id) }));
}

/** Le prochain rapprochement qui s'ouvre en onglet : le premier groupe à au moins 2 articles, avec sa cible ; null s'il n'y en a pas. */
export function suivantOuvrable(groupes) {
  for (const g of groupes) { const c = cibleDeRapprochement(g.reference, g.lignes); if (c) return { ...c, reference: g.reference }; }
  return null;
}
