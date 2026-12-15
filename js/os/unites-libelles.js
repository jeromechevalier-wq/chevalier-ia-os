// Les MOTS des unités : UNE seule table pour toute l'application (chantier C2, 15/12/2026). Fichier PUR (aucun navigateur, aucun import d'écran), dans le socle :
// les Achats (achatscommun/unite-achat.js, le menu des unités) et Devis 0.2 (devisbase/fiche-logique.js) l'importent, un module ne dépend pas d'un autre (règle du 05/11).
// La LISTE des unités, elle, n'est jamais écrite ici : elle vient de la base (liste_unites, liste_unites_vente). Seuls leurs mots affichés sont ici.
// Une unité que la table ne connaît pas reste TELLE QUELLE (jamais devinée).

/** Clé de recherche d'une unité : sans casse, sans accent, sans point ni espace, ² et ³ en 2 et 3, sans « par » devant. */
const cleUnite = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.]/g, '').replace(/^par/, '');

/**
 * Abréviations (clés déjà passées par `cleUnite`) → mot affiché. Les unités lues sur les factures sont abrégées de façons diverses (Uni, Kil, ML, U, M2…) ;
 * seules celles-ci sont traduites : un mot écrit en entier (« tonne », « palette ») reste tel quel. C2 : « boite » → « boîte ».
 */
const TABLE = Object.freeze({
  u: 'unité', un: 'unité', uni: 'unité', unit: 'unité', unite: 'unité', unites: 'unité', pce: 'unité', pces: 'unité', pc: 'unité', pcs: 'unité', ea: 'unité',
  kg: 'kg', kil: 'kg', kilo: 'kg', kilos: 'kg',
  m: 'm', ml: 'm',
  m2: 'm²', m3: 'm³',
  l: 'L', lit: 'L',
  t: 't',
  boite: 'boîte',
});

/** L'unité écrite pour l'écran des Achats : traduite si la table la connaît, sinon telle quelle (nettoyée des espaces) ; `''` si elle est absente. */
export function libelleUniteAchat(unite) {
  const brut = String(unite ?? '').trim();
  if (brut === '') return '';
  return TABLE[cleUnite(brut)] ?? brut;
}

/**
 * Le mot d'un CODE de la liste de la base dans le MENU des unités des Achats : la table ci-dessus, avec UNE exception, `ml` → « ml » (sinon deux « m » dans le menu).
 * La valeur envoyée reste toujours le code (« u », « m2 ») : ce mot ne sert qu'à l'affichage.
 */
export const libelleUniteMenu = (code) => (code === 'ml' ? 'ml' : libelleUniteAchat(code));

/**
 * Devis 0.2.0 (codes de liste_unites_vente, tels que le serveur les rend) : seuls m2, m3 et boite changent de mot ; « u », « l »… restent écrits tels quels
 * (décision de la nuit du 28/11/2026, gardée). Les mots viennent de la même table.
 */
export const LIBELLES_UNITE_DEVIS = Object.freeze({ m2: TABLE.m2, m3: TABLE.m3, boite: TABLE.boite });
