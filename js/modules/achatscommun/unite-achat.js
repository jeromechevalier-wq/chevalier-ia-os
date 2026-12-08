// Code partagé des Achats (décision de Jérôme du 07/12/2026) : un prix d'article dit toujours son unité, écrit pareil partout :
// « 10,00 € / unité », « 1,18 € / kg ». UNE seule fonction (`prixParUnite` pour un texte, `prixAvecUnite` pour un écran), pas de variante par écran.
// Les unités lues sur les factures sont abrégées de façons diverses (Uni, Kil, ML, U, M2…) : la table ci-dessous les traduit ; une unité que la table ne connaît
// pas reste TELLE QUELLE (jamais devinée). Unité absente : le prix est écrit seul, suivi d'un ⓘ « Unité non lue sur la facture. ».
// Ce fichier est PUR (aucun navigateur) ; la version « écran » (avec le ⓘ) est dans prix-unite.js. Les exports (CSV, fichiers) gardent l'unité brute et ne changent pas.
import { formater } from './formats-prix.js';

export const BULLE_UNITE_NON_LUE = 'Unité non lue sur la facture.';

/** Clé de recherche d'une unité : sans casse, sans accent, sans point ni espace, ² et ³ en 2 et 3. */
const cleUnite = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.]/g, '').replace(/^par/, '');

/** Abréviations (clés déjà passées par `cleUnite`) → mot affiché. Seules celles-ci sont traduites : un mot écrit en entier (« tonne », « palette ») reste tel quel. */
const TABLE = Object.freeze({
  u: 'unité', un: 'unité', uni: 'unité', unit: 'unité', unite: 'unité', unites: 'unité', pce: 'unité', pces: 'unité', pc: 'unité', pcs: 'unité', ea: 'unité',
  kg: 'kg', kil: 'kg', kilo: 'kg', kilos: 'kg',
  m: 'm', ml: 'm',
  m2: 'm²', m3: 'm³',
  l: 'L', lit: 'L',
  t: 't',
});

/** L'unité écrite pour l'écran : traduite si la table la connaît, sinon telle quelle (nettoyée des espaces) ; `''` si elle est absente. */
export function libelleUniteAchat(unite) {
  const brut = String(unite ?? '').trim();
  if (brut === '') return '';
  return TABLE[cleUnite(brut)] ?? brut;
}

/** « 10,00 € / unité » (texte seul : phrases, infobulles, courbes). Prix absent : `''`. Unité absente : le prix seul. */
export function prixParUnite(prix, unite) {
  const p = formater(prix, 'prix');
  if (p === '') return '';
  const u = libelleUniteAchat(unite);
  return u ? `${p} / ${u}` : p;
}

