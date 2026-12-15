// C3-2b (15/12/2026) : le CONTENU remplace le coefficient à l'écran. LOGIQUE PURE (aucun réseau, aucun écran), testée par tests/achatsarticles-contenu.test.js.
// Le coefficient reste la SEULE donnée enregistrée (sept vues et les décisions de hausse le lisent) ; le contenu se CALCULE : contenu = 1 ÷ coefficient.
// Exemple : une plaque de 1,59 m² comparée au m² : contenu 1,59 ; coefficient 0,628931 ; prix payé 100 € la plaque → 62,89 € le m².
// Un contenu qu'on ne touche pas renvoie son coefficient d'origine EXACT (jamais recalculé) ; un contenu tapé donne le coefficient par la MÊME règle que C4
// (functions/src/base/suggestions-articles-consigne.js, coefficientDepuisContenu : 1 ÷ contenu, 6 chiffres significatifs ; un test compare les deux).
import { libellePrixAu } from '../achatscommun/unite-achat.js';
import { coefficientFr, lireNombre, verifierCoefficient } from './logique.js';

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

/** Le contenu d'un coefficient : 1 ÷ c, arrondi à 4 décimales s'il vaut au moins 1, sinon à 4 chiffres significatifs (un coefficient de 25 000 donne 0,00004, jamais 0) ; null si le coefficient est absent, nul ou faux. */
export function contenuAffiche(c) {
  const k = nombre(c);
  if (!coefficientValide(k)) return null;
  const v = 1 / k;
  return v >= 1 ? Math.round(v * 10000) / 10000 : Number(v.toPrecision(4));
}

/** Le contenu écrit en français, sans espace de milliers (« 1,5924 », « 35 ») : le texte du champ, relu tel quel. '' si inconnu. */
export function texteContenu(c) {
  const v = contenuAffiche(c);
  return v === null ? '' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 20, useGrouping: false }).format(v);
}

/** Le coefficient d'un contenu : 1 ÷ x à 6 chiffres significatifs, x de 0,000001 à 1 000 000 ; sinon null. MÊME règle que C4. */
export function coefficientDepuisContenu(x) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < CONTENU_MIN || x > CONTENU_MAX) return null;
  return Number((1 / x).toPrecision(6));
}

/** Le contenu tapé : virgule ou point, ou une fraction « 35/25 » (comme le champ « Coef. » d'avant : la fonction n'est pas perdue) ; lu par lireNombre (logique.js).
 *  Vide, 0, négatif, texte ou hors bornes → { erreur }. Sinon { valeur }. */
export function lireContenuSaisi(texte) {
  const n = lireNombre(String(texte ?? ''), true);
  if (n === null || !Number.isFinite(n) || n < CONTENU_MIN || n > CONTENU_MAX) return { erreur: TEXTE_CONTENU_INVALIDE };
  return { valeur: n };
}

/**
 * LA règle d'envoi (fiche ET fenêtre « Groupe ») : le contenu tapé, lu EN NOMBRE, égal au contenu affiché du coefficient d'origine (« 1,5924 », « 1.5924 », « 1,59240 »)
 * → le coefficient d'origine EXACT (jamais recalculé) ; sinon le coefficient du contenu tapé (règle de C4) ; null si la saisie est fausse : rien ne part.
 */
export function coefficientAEnvoyer({ coefficientOrigine, texteSaisi }) {
  const lu = lireContenuSaisi(texteSaisi);
  if (lu.erreur) return null;
  const origine = nombre(coefficientOrigine);
  if (coefficientValide(origine) && lu.valeur === contenuAffiche(origine)) return origine;
  return coefficientDepuisContenu(lu.valeur);
}
/**
 * Fenêtre « Groupe » : le coefficient (texte, comme saisiesDepart) d'un contenu tapé, par coefficientAEnvoyer. `departTexte` : le coefficient de départ de la ligne (texte) ;
 * contenu inchangé (en nombre) → ce texte tel quel ; vide → '' ; saisie fausse → '?' (refusé par le contrôle de la fenêtre).
 */
export function coefficientSaisiFenetre(departTexte, texte) {
  if (String(texte ?? '').trim() === '') return '';
  const origine = verifierCoefficient(String(departTexte ?? '')).valeur ?? null;
  const k = coefficientAEnvoyer({ coefficientOrigine: origine, texteSaisi: texte });
  if (k === null) return '?';
  return origine !== null && k === origine ? String(departTexte) : coefficientFr(k);
}
/** Vrai si le contenu tapé ne change rien (même nombre que le contenu affiché) : aucun envoi. */
export const contenuInchange = (coefficientOrigine, texteSaisi) => { const lu = lireContenuSaisi(texteSaisi); return !lu.erreur && lu.valeur === contenuAffiche(coefficientOrigine); };
/** Fiche : le lien a changé depuis l'ouverture (autre article interne, autre contenu, autre unité) : rien n'est écrit, la fiche se relit. */
export const TEXTE_CONTENU_PERIME = 'Cet article a changé depuis l’ouverture de la fiche (quelqu’un d’autre l’a modifié). Rien n’a été enregistré : la fiche se relit, vérifie le contenu puis recommence.';
export const TEXTE_CONTENU_RELECTURE = 'La fiche n’a pas pu être relue : rien n’a été enregistré. Vérifie ta connexion, puis réessaie.';
/** Le lien relu a-t-il changé ? `relu` : la ligne relue (construireListe) ou null ; `avant` : { refId, coefficient, unite }. */
export function lienContenuChange(relu, avant) {
  if (!relu) return true;
  if (String(relu.reference?.id ?? '') !== String(avant.refId ?? '')) return true;
  if (Number(relu.rapprochement?.coefficient) !== Number(avant.coefficient)) return true;
  return String(relu.reference?.unite_reference ?? '').trim().toLowerCase() !== String(avant.unite ?? '').trim().toLowerCase();
}

/** Deux colonnes de prix ? Vrai si au moins un membre a un coefficient connu différent de 1 (tolérance 1e-9). */
export const deuxPrix = (membres) => (membres ?? []).some((m) => { const k = nombre(m?.coefficient); return coefficientValide(k) && Math.abs(k - 1) > 1e-9; });

// « Prix au m² », « Prix à l’unité »… : rangé dans achatscommun/unite-achat.js (Prix et hausses l'emploie aussi : même mot sur tous les écrans).
export { libellePrixAu };
