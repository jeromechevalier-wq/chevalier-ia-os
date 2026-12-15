// Feuille façon Excel (15/12/2026, étape A) : la feuille commune des tableaux qui remplacent un classeur (la Trésorerie d'abord, le Prévisionnel plus tard). Ce fichier fabrique le CADRE, la TABLE,
// le COLGROUP (largeur de chaque colonne) et la ligne de titres ; chaque module dessine ses cases (ses `th` particuliers, ses `tr` et ses `td`, avec ses classes à lui). Décision de Jérôme : la feuille
// est toujours blanche (fond blanc, quadrillage gris fin, police d'Excel, lignes serrées), quel que soit le thème ; on ne tape jamais dans ses cases. Couleurs : css/feuille-excel.css (variables
// « --feuille-* »). Les étapes suivantes (cadre qui défile et colonne figée, lettres et numéros) s'ajouteront ici, pour tous les modules à la fois.
import { h } from './ui.js';

/** Charge css/feuille-excel.css une seule fois (à appeler AVANT la feuille de style du module, pour que le module puisse préciser ses cases). */
export function ajouterFeuilleExcel() {
  if (document.querySelector('link[data-feuille-excel]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../css/feuille-excel.css', import.meta.url).href;
  l.dataset.feuilleExcel = 'feuille-excel';
  document.head.append(l);
}

/**
 * Fabrique une feuille. `colonnes` : [{ id, libelle, largeur, th }] dans l'ordre : `largeur` (ex. « 20% ») va dans le colgroup ; `th` (facultatif) est un en-tête déjà dessiné par le module
 * (ex. l'entonnoir « PAR »), sinon un `th` simple est fait avec `libelle`. `lignes` : les `tr` dessinés par le module. `classe` et `classeCadre` : classes en plus sur la table et le cadre (celles du module ; le composant ne pose que « feuille-excel » et « feuille-excel-cadre »).
 * Rend { element (le cadre à poser dans la page), table }.
 */
export function feuilleExcel({ colonnes, lignes = [], classe = '', classeCadre = '' }) {
  const colgroup = h('colgroup', {}, colonnes.map((c) => h('col', { dataset: c.id ? { colonne: c.id } : null, style: c.largeur ? { width: c.largeur } : null })));
  const titres = colonnes.map((c) => c.th ?? h('th', { scope: 'col', dataset: c.id ? { colonne: c.id } : null }, c.libelle));
  const table = h('table', { class: `feuille-excel${classe ? ` ${classe}` : ''}`, dataset: { feuille: 'excel' } }, colgroup, h('thead', {}, h('tr', {}, titres)), h('tbody', {}, lignes));
  const element = h('div', { class: `feuille-excel-cadre${classeCadre ? ` ${classeCadre}` : ''}` }, table);
  return { element, table };
}
