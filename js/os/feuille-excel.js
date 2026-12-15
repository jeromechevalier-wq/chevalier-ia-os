// Feuille façon Excel (15/12/2026, étapes A et B) : la feuille commune des tableaux qui remplacent un classeur (la Trésorerie d'abord, le Prévisionnel plus tard). Ce fichier fabrique le CADRE, la TABLE,
// le COLGROUP (largeur de chaque colonne) et la ligne de titres ; chaque module dessine ses cases (ses `th` particuliers, ses `tr` et ses `td`, avec ses classes à lui). Décision de Jérôme : la feuille
// est toujours blanche (fond blanc, quadrillage gris fin, police d'Excel, lignes serrées), quel que soit le thème ; on ne tape jamais dans ses cases. Couleurs : css/feuille-excel.css (variables
// « --feuille-* »). Étape B (15/12/2026) : le cadre défile dans les deux sens (« impression d'être dans Excel »), la ligne des titres et la colonne des noms restent figées ; chaque colonne garde une
// largeur minimale lisible (au-dessous, c'est le cadre qui défile, jamais des colonnes écrasées). Une liste ouverte depuis un titre (filtre « PAR ») se place avec `placerSousTitre` : elle flotte
// au-dessus de la feuille (position fixe), jamais coupée par le cadre ni cachée sous la zone figée. Les bulles ⓘ (js/os/ui.js) sont déjà en position fixe.
import { h } from './ui.js';

/** Largeur minimale d'une colonne sans `min` (en pixels) : de quoi lire une date ou un montant. */
export const LARGEUR_MIN_PAR_DEFAUT = 90;

/** Charge css/feuille-excel.css une seule fois (à appeler AVANT la feuille de style du module, pour que le module puisse préciser ses cases). */
export function ajouterFeuilleExcel() {
  if (document.querySelector('link[data-feuille-excel]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../css/feuille-excel.css', import.meta.url).href;
  l.dataset.feuilleExcel = 'feuille-excel';
  document.head.append(l);
}

/** Largeur minimale de la table (somme des minimums des colonnes, en pixels). */
export const largeurMinimale = (colonnes) => colonnes.reduce((s, c) => s + (Number.isFinite(c.min) && c.min > 0 ? c.min : LARGEUR_MIN_PAR_DEFAUT), 0);

/**
 * Fabrique une feuille. `colonnes` : [{ id, libelle, largeur, min, th }] dans l'ordre : `largeur` (ex. « 20% ») va dans le colgroup ; `min` (pixels, facultatif) est la largeur sous laquelle la colonne
 * ne descend jamais (au-dessous, le cadre défile en travers) ; `th` (facultatif) est un en-tête déjà dessiné par le module (ex. l'entonnoir « PAR »), sinon un `th` simple est fait avec `libelle`.
 * `lignes` : les `tr` dessinés par le module. `classe` et `classeCadre` : classes en plus sur la table et le cadre (celles du module ; le composant ne pose que les siennes, « feuille-excel… »).
 * `figer` : { titres, premiereColonne } (vrais par défaut) : la ligne des titres reste en haut, la première colonne à gauche, quand le cadre défile. Un module peut couper l'un ou l'autre.
 * Une feuille sans ligne garde ses titres sans largeur minimale (rien à faire défiler).
 * Rend { element (le cadre à poser dans la page), table }.
 */
export function feuilleExcel({ colonnes, lignes = [], classe = '', classeCadre = '', figer = {} }) {
  const { titres: figerTitres = true, premiereColonne: figerColonne = true } = figer ?? {};
  const colgroup = h('colgroup', {}, colonnes.map((c) => h('col', { dataset: c.id ? { colonne: c.id } : null, style: c.largeur ? { width: c.largeur } : null })));
  const titres = colonnes.map((c) => c.th ?? h('th', { scope: 'col', dataset: c.id ? { colonne: c.id } : null }, c.libelle));
  const vide = lignes.length === 0;
  const classes = ['feuille-excel', figerTitres ? 'feuille-excel--titres-figes' : '', figerColonne ? 'feuille-excel--colonne-figee' : '', vide ? 'feuille-excel--vide' : '', classe].filter(Boolean).join(' ');
  const table = h('table', { class: classes, dataset: { feuille: 'excel' }, style: vide ? null : { minWidth: `${largeurMinimale(colonnes)}px` } }, colgroup, h('thead', {}, h('tr', {}, titres)), h('tbody', {}, lignes));
  const element = h('div', { class: `feuille-excel-cadre${classeCadre ? ` ${classeCadre}` : ''}`, dataset: { role: 'feuille-cadre' } }, table);
  return { element, table };
}

/**
 * Place une liste ouverte depuis un titre (`liste`, déjà dans la page) juste sous ce titre (`ancre`), en position fixe : elle flotte au-dessus de la feuille, n'est jamais coupée par le cadre qui défile
 * ni cachée sous la zone figée. Alignée sur le bord droit du titre (et du cadre, s'il est défilé), toujours entière dans la fenêtre. À rappeler quand la page ou le cadre défile.
 */
export function placerSousTitre(liste, ancre) {
  if (!liste?.isConnected || !ancre?.isConnected) return;
  const marge = 8;
  const r = ancre.getBoundingClientRect();
  const cadre = ancre.closest('.feuille-excel-cadre')?.getBoundingClientRect();
  liste.style.position = 'fixed';
  liste.style.right = 'auto';
  const largeur = liste.offsetWidth;
  const hauteur = liste.offsetHeight;
  const droite = Math.min(r.right, cadre ? cadre.right : r.right, window.innerWidth - marge);
  liste.style.left = `${Math.max(marge, droite - largeur)}px`;
  let haut = r.bottom;
  if (haut + hauteur > window.innerHeight - marge && r.top - hauteur >= marge) haut = r.top - hauteur;   // pas la place dessous : au-dessus du titre
  liste.style.top = `${Math.max(marge, haut)}px`;
}
