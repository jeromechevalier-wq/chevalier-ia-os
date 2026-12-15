// C3-2b (15/12/2026) : le CONTENU remplace le coefficient à l'écran. LOGIQUE PURE (aucun réseau, aucun écran), testée par tests/contenu-article.test.js.
// Le coefficient reste la SEULE donnée enregistrée (sept vues et les décisions de hausse le lisent) ; le contenu se CALCULE : contenu = 1 ÷ coefficient.
// Exemple : une plaque de 1,59 m² comparée au m² : contenu 1,59 ; coefficient 0,628931 ; prix payé 100 € la plaque → 62,89 € le m².
// Un contenu qu'on ne touche pas renvoie son coefficient d'origine EXACT (jamais recalculé) ; un contenu tapé donne le coefficient par la MÊME règle que C4
// (functions/src/base/suggestions-articles-consigne.js, coefficientDepuisContenu : 1 ÷ contenu, 6 chiffres significatifs ; un test compare les deux).
import { libellePrixAu } from '../achatscommun/unite-achat.js';

export const CONTENU_MIN = 0.000001;
export const CONTENU_MAX = 1_000_000;
export const TEXTE_CONTENU_INVALIDE = 'Indique un nombre plus grand que 0 (par exemple 1,59).';
/** La bulle d'un contenu inconnu (contenu, prix ramené et surcoût de la ligne). */
export const BULLE_CONTENU_INCONNU = 'Contenu inconnu : indique-le avec le crayon.';
/** La confirmation d'un contenu changé : la phrase d'avant (fenêtre « Groupe ») puis la décision de hausse. */
export const PHRASES_CONFIRMATION_CONTENU = Object.freeze(['Ça change les prix de tout l’historique de cet article.', 'La décision de hausse de cet article sera à reprendre.']);
export const TITRE_CONFIRMATION_CONTENU = 'Changer le contenu';
export const BOUTON_CONFIRMATION_CONTENU = 'Oui, changer le contenu';

const coefficientValide = (c) => typeof c === 'number' && Number.isFinite(c) && c > 0;
const nombre = (c) => (typeof c === 'string' && c.trim() !== '' ? Number(c) : c);

/** Le contenu d'un coefficient : 1 ÷ c arrondi à 4 décimales (les zéros inutiles disparaissent), ou null (coefficient absent, nul ou faux). */
export function contenuAffiche(c) {
  const k = nombre(c);
  if (!coefficientValide(k)) return null;
  return Math.round((1 / k) * 10000) / 10000;
}

/** Le contenu écrit en français, sans espace de milliers (« 1,5924 », « 35 ») : le texte du champ, relu tel quel. '' si inconnu. */
export function texteContenu(c) {
  const v = contenuAffiche(c);
  return v === null ? '' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4, useGrouping: false }).format(v);
}

/** Le coefficient d'un contenu : 1 ÷ x à 6 chiffres significatifs, x de 0,000001 à 1 000 000 ; sinon null. MÊME règle que C4. */
export function coefficientDepuisContenu(x) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < CONTENU_MIN || x > CONTENU_MAX) return null;
  return Number((1 / x).toPrecision(6));
}

/** Le contenu tapé : virgule ou point ; vide, 0, négatif, texte ou hors bornes → { erreur }. Sinon { valeur }. */
export function lireContenuSaisi(texte) {
  const t = String(texte ?? '').replace(/[\s  ]/g, '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return { erreur: TEXTE_CONTENU_INVALIDE };
  const n = Number(t);
  if (!Number.isFinite(n) || n < CONTENU_MIN || n > CONTENU_MAX) return { erreur: TEXTE_CONTENU_INVALIDE };
  return { valeur: n };
}

/**
 * Le coefficient à envoyer : texte saisi identique (blancs du bord retirés) au texte affiché à l'ouverture → le coefficient d'origine EXACT ;
 * sinon le coefficient du contenu tapé (null si la saisie est fausse : rien ne part).
 */
export function coefficientAEnvoyer({ coefficientOrigine, texteOrigine, texteSaisi }) {
  const origine = nombre(coefficientOrigine);
  if (String(texteSaisi ?? '').trim() === String(texteOrigine ?? '').trim() && coefficientValide(origine)) return origine;
  const lu = lireContenuSaisi(texteSaisi);
  return lu.erreur ? null : coefficientDepuisContenu(lu.valeur);
}

/** Deux colonnes de prix ? Vrai si au moins un membre a un coefficient connu différent de 1 (tolérance 1e-9). */
export const deuxPrix = (membres) => (membres ?? []).some((m) => { const k = nombre(m?.coefficient); return coefficientValide(k) && Math.abs(k - 1) > 1e-9; });

// « Prix au m² », « Prix à l’unité »… : rangé dans achatscommun/unite-achat.js (Prix et hausses l'emploie aussi : même mot sur tous les écrans).
export { libellePrixAu };
