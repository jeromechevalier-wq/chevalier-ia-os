// UN SEUL tableau de comparaison des fournisseurs d'un groupe d'articles : le MÊME pour la fiche d'un article (onglet) et la fenêtre « Groupe » (décision de Jérôme du 06/12/2026, Q3 :
// « même information = même affichage et même calcul »). Aucune seconde implémentation : la fiche (fiche-article.js) et la fenêtre (ecran-association.js) appellent ces fonctions.
// Colonnes : Fournisseur (lettre A, B, C… + nom + « Le moins cher »), Désignation, Dernier prix (ramené à l'unité de l'article interne), Écart (rouge dès 5 %), Dépensé sur la période, En trop / an.
// La fenêtre ajoute SEULEMENT ses deux colonnes de saisie (la case « garder » avant, le « Coef. » après) ; les cellules, elles, sont celles de la fiche.
// Une donnée manquante : « – » suivi d'un ⓘ qui dit pourquoi (règle du 02/12/2026), la ligne ne disparaît jamais.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { varCouleur } from '../achatscommun/courbe-groupe.js';
import { formater } from '../achatscommun/formats-prix.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { avecUnite, prixAvecUnite } from '../achatscommun/prix-unite.js';
import { TEXTE_BADGE_MOINS_CHER } from './association.js';
import { BULLES_FICHE_ARTICLE as BULLES } from './fiche-article-logique.js';
export { ecartDe, enTropDe } from './comparaison-groupe-logique.js';

export const eurosPrix = (v) => formater(v, 'prix');
export const euros0 = (v) => formater(v, 'euros0');
export const pctFr = (v) => `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v)} %`;

// ------------------------------------------------------------ contenus de cellules (ligne r = { lettre, rang, fournisseur, designation, prix, ecart, moinsCher, depense, enTrop })
/** La petite pastille ronde d'une lettre (A, B, C…), de la couleur de son rang ; la couleur n'est jamais seule : la lettre est écrite. */
export const pastilleLettre = (lettre, rang) => h('span', { class: 'fa-lettre', style: { '--fa-couleur': varCouleur(rang) }, 'aria-label': `Fournisseur ${lettre}`, dataset: { role: 'lettre', lettre } }, lettre);

export const badgeMoinsCher = () => h('span', { class: 'badge badge-succes', dataset: { role: 'moins-cher' } }, TEXTE_BADGE_MOINS_CHER);

/** Le contenu de la cellule « Fournisseur » : la lettre, le nom, `entre` (les villes d'achat, fenêtre seulement), « Le moins cher », puis `apres` (« validé »…). */
export const contenuFournisseur = (r, apres = [], entre = []) => h('span', { class: 'fa-fournisseur' }, pastilleLettre(r.lettre, r.rang), h('span', { title: r.fournisseurAffiche && r.fournisseurAffiche !== r.fournisseur ? r.fournisseur : null }, r.fournisseurAffiche ?? r.fournisseur), ...entre, r.moinsCher ? badgeMoinsCher() : null, ...apres);

/** « Dernier prix » : le prix ramené à l'unité, ou « – ⓘ » (`bulle` : pourquoi). */
export const contenuPrix = (r, bulle = BULLES.prix, unite = '', options = {}) => (r.prix === null || r.prix === undefined ? valeurManquante(bulle, 'Dernier prix') : prixAvecUnite(r.prix, unite, { libelle: 'Dernier prix', ...options }));

/** « Écart » : « – » pour le moins cher, « +0,12 € · +5,0 % » (rouge dès 5 %), ou « – ⓘ ». */
export function contenuEcart(r, bulle = BULLES.ecart) {
  if (r.moinsCher) return h('span', { class: 'aide', dataset: { role: 'ecart', ecart: 'aucun' } }, '–');
  if (!r.ecart) return valeurManquante(bulle, 'Écart');
  return h('span', { class: `fa-ecart${r.ecart.fort ? ' fa-ecart-fort' : ''}`, ...(r.ecart.fort ? { title: 'Écart fort : 5 % ou plus' } : {}), dataset: { role: 'ecart', fort: r.ecart.fort ? '1' : '0', pct: String(r.ecart.pct) } }, `+${eurosPrix(r.ecart.euros)} · +${pctFr(r.ecart.pct)}`);
}

/** « Dépensé N mois » : le montant ou « – ⓘ ». */
export const contenuDepense = (r, bulle = BULLES.depense) => (r.depense === null || r.depense === undefined ? valeurManquante(bulle, 'Dépensé') : euros0(r.depense));

/** « Surcoût sur un an » : « ≈ 100 € », « 0 € » pour le moins cher, ou « – ⓘ » (`bulles` : { lecture, manque } pour dire pourquoi). */
export function contenuEnTrop(r, bulles = {}) {
  if (r.enTrop.manque) return valeurManquante(r.enTrop.lecture ? (bulles.lecture ?? BULLES.surcoutNonLu) : (bulles.manque ?? BULLES.surcout), 'Surcoût sur un an');
  return r.enTrop.valeur > 0 ? `≈ ${euros0(r.enTrop.valeur)}` : euros0(0);
}

// ------------------------------------------------------------ tableau
/** Le texte du ⓘ du bloc (le même pour la fiche et la fenêtre). `ouvrable` : un clic sur une ligne ouvre l'article lu (fiche seulement). */
/** PR « pastilles par fournisseur » (06/12/2026) : `avecEtats` (fiche de l'article seulement, jamais la fenêtre « Groupe ») ajoute la phrase sur la pastille d'état ; `etatsNonLus` (les négociations n'ont pas pu être lues) ajoute la mise en garde. */
export const PHRASE_ETATS = 'Sous chaque fournisseur, l’état de la hausse de ce fournisseur dans Prix et hausses (À décider, À négocier, En négociation, Terminé), ou la mention « Prix accepté ». Rien d’écrit : rien à décider.';
export const PHRASE_ETATS_NON_LUS = 'Les négociations n’ont pas pu être lues : les états « En négociation » et « Terminé » peuvent manquer.';
export const texteInfoComparaison = (unite, ouvrable = false, { avecEtats = false, etatsNonLus = false } = {}) => `Les fournisseurs de cet article, du plus gros au plus petit achat. Les prix sont ramenés à l’unité de l’article interne (${unite || 'unité'}). L’écart passe en rouge dès 5 %.${ouvrable ? ' Un clic sur une ligne ouvre l’article lu.' : ''}${avecEtats ? ` ${PHRASE_ETATS}` : ''}${avecEtats && etatsNonLus ? ` ${PHRASE_ETATS_NON_LUS}` : ''}`;
export const texteInfoCourbe = (unite) => `Le prix de chaque fournisseur en euros par ${unite || 'unité'}, sur la période de l’espace. Chaque courbe porte la lettre de son fournisseur.`;
export const iconeInfoComparaison = (unite, ouvrable = false, options = {}) => iconeInfo(texteInfoComparaison(unite, ouvrable, options), 'Comparaison des fournisseurs', options.avecEtats ? { roleTexte: 'info-comparaison' } : {});

/** Les en-têtes de colonnes : ceux de la fiche ; `avant` / `apres` : les colonnes de saisie de la fenêtre (en-têtes déjà construits). */
export function enTeteComparaison({ avant = [], apres = [] } = {}) {
  return h('thead', {}, h('tr', {}, ...avant, h('th', { scope: 'col' }, 'Fournisseur'), h('th', { scope: 'col' }, 'Désignation'), h('th', { scope: 'col', class: 'montant' }, 'Dernier prix'), h('th', { scope: 'col', class: 'montant' }, 'Écart'),
    h('th', { scope: 'col', class: 'montant' }, `Dépensé ${periodeAchats()} mois`), h('th', { scope: 'col', class: 'montant' }, 'Surcoût sur un an'), ...apres));
}

/** Les lignes d'une liste dans l'ordre de la fiche : le moins cher en premier, puis par prix croissant ; sans prix, à la fin (l'ordre des lettres reste celui de la dépense). */
export const ordreComparaison = (membres) => [...membres].sort((a, b) => (b.moinsCher ? 1 : 0) - (a.moinsCher ? 1 : 0) || (a.prix ?? Infinity) - (b.prix ?? Infinity) || a.rang - b.rang);

/** Le tableau : `corps` (les lignes) dans un tableau « fa-table » ; `donnees` : attributs data en plus. */
export function tableauComparaison({ corps, entete, role = 'tableau-comparaison', classe = '', etiquette = null }) {
  return h('div', { class: 'zone-tableau' }, h('table', { class: `tableau fa-table ${classe}`.trim(), ...(etiquette ? { 'aria-label': etiquette } : {}), dataset: { role } }, entete, corps));
}

const pctSigne = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pctFr(Math.abs(v))}`;
/**
 * La ligne « Premier → dernier prix » (toujours visible, HORS du bloc repliable de la courbe) : une puce par lettre, « A 10,00 € → 11,00 € (+10,0 %) » ; la variation absente : « – ⓘ » (une seule date d'achat).
 * `items` : premierDernier() ; vide : « – ⓘ » (aucun achat sur la période). `nonLu` : les prix n'ont pas pu être lus. Mêmes bulles que les anciennes cartes (BULLES_CHIFFRES).
 */
export function lignePremierDernier(items, { nonLu = false, lecture = false } = {}) {
  const BULLE_NON_LU = 'Pas disponible pour l’instant : les prix n’ont pas pu être lus.';
  const base = { class: 'aide fa-premier-dernier', dataset: { role: 'premier-dernier' } };
  const titre = h('b', {}, 'Premier → dernier prix : ');
  if (lecture) return h('p', base, titre, '…');
  if (nonLu) return h('p', base, titre, valeurManquante(BULLE_NON_LU, 'Premier et dernier prix'));
  if (!items || items.length === 0) return h('p', base, titre, valeurManquante('Aucun achat de cet article sur la période.', 'Premier et dernier prix'));
  return h('p', base, titre, ...items.flatMap((i, n) => [n > 0 ? ' · ' : '', h('span', { dataset: { role: 'premier-dernier-lettre', lettre: i.lettre } }, pastilleLettre(i.lettre, i.rang), ' ', avecUnite(`${eurosPrix(i.premier)} → ${eurosPrix(i.dernier)}`, i.unite, { libelle: 'Premier et dernier prix' }), ' ',
    ...(i.pct === null ? ['(variation : ', valeurManquante('Variation non calculable : une seule date d’achat.', 'Variation'), ')'] : [`(${pctSigne(i.pct)})`]))]));
}
