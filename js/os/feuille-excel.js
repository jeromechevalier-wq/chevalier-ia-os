// Feuille façon Excel (15/12/2026, étapes A et B) : la feuille commune des tableaux qui remplacent un classeur (la Trésorerie d'abord, le Prévisionnel plus tard). Ce fichier fabrique le CADRE, la TABLE,
// le COLGROUP (largeur de chaque colonne) et la ligne de titres ; chaque module dessine ses cases (ses `th` particuliers, ses `tr` et ses `td`, avec ses classes à lui). Décision de Jérôme : la feuille
// est toujours blanche (fond blanc, quadrillage gris fin, police d'Excel, lignes serrées), quel que soit le thème ; on ne tape jamais dans ses cases. Couleurs : css/feuille-excel.css (variables
// « --feuille-* »). Étape B (15/12/2026) : le cadre défile dans les deux sens (« impression d'être dans Excel »), la ligne des titres et la colonne des noms restent figées ; chaque colonne garde une
// largeur minimale lisible (au-dessous, c'est le cadre qui défile, jamais des colonnes écrasées). Une liste ouverte depuis un titre (filtre « PAR ») se place avec `placerSousTitre` : elle flotte
// au-dessus de la feuille (position fixe), jamais coupée par le cadre ni cachée sous la zone figée. Les bulles ⓘ (js/os/ui.js) sont déjà en position fixe.
// Étape « look façon Excel » (16/12/2026, dessins validés par Jérôme) : options en plus, toutes FACULTATIVES (sans elles, une feuille reste exactement comme avant : le Prévisionnel n'en prend
// aucune) : `numeros` (la petite colonne grise des numéros de ligne, figée à l'extrême gauche, comme Excel ; en bleu quand un filtre est actif), la colonne figée VISIBLE (fond teinté, trait épais,
// ombre quand on a défilé), `infoAuSurvol` (« – » seul, le ⓘ apparaît au survol de la case ou au clavier) et `titreFiltrable` (le bouton carré ▾ d'un en-tête filtrable, entonnoir quand le filtre
// est actif). Prêt pour le filtre et le tri sur toutes les colonnes (chantier A14) : il suffira de passer `titreFiltrable` pour chaque colonne.
import { h, icone } from './ui.js';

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

/** Largeur de la colonne des numéros de ligne (pixels) : de quoi écrire 999, comme Excel. */
export const LARGEUR_NUMEROS = 34;

/** Largeur minimale de la table (somme des minimums des colonnes, en pixels ; les colonnes « impression seulement » ne comptent pas ; la colonne des numéros, si elle est là, compte). */
export const largeurMinimale = (colonnes, { numeros = false } = {}) => colonnes.filter((c) => c.impression !== 'seulement')
  .reduce((s, c) => s + (Number.isFinite(c.min) && c.min > 0 ? c.min : LARGEUR_MIN_PAR_DEFAUT), numeros ? LARGEUR_NUMEROS : 0);

/**
 * Numéros de ligne comme Excel (règle de Jérôme du 16/12/2026 : « le même comportement que dans Excel »). `toutes` : les lignes de la feuille dans leur ordre d'origine ; `visibles` : celles qui
 * restent après les filtres, dans l'ordre affiché. FILTRE : chaque ligne garde son numéro d'origine (1, 4, 7… : les numéros sautent) ; TRI (`trie` vrai) : renumérotation de 1 à N dans le nouvel
 * ordre, comme Excel (un tri déplace les lignes). Rend { numeros, filtre } : `filtre` vrai quand des lignes sont cachées (les numéros passent alors en bleu). Une ligne absente de `toutes` (ne
 * devrait pas arriver) prend son rang à l'écran plutôt que de casser.
 */
export function numerosDeLignes(toutes, visibles, { trie = false } = {}) {
  const filtre = visibles.length < toutes.length;
  if (trie) return { numeros: visibles.map((_, i) => i + 1), filtre };
  const rang = new Map(toutes.map((l, i) => [l, i + 1]));
  return { numeros: visibles.map((l, i) => rang.get(l) ?? i + 1), filtre };
}

/**
 * Fabrique une feuille. `colonnes` : [{ id, libelle, largeur, min, th, impression }] dans l'ordre : `largeur` (ex. « 20% » ou « 180px ») va dans le colgroup ; `min` (pixels, facultatif) est la
 * largeur sous laquelle la colonne ne descend jamais (au-dessous, le cadre défile en travers) ; `th` (facultatif) est un en-tête déjà dessiné par le module (ex. `titreFiltrable`), sinon un `th`
 * simple est fait avec `libelle` ; `impression` (facultatif) : 'seulement' = colonne cachée à l'écran et montrée à l'impression, 'jamais' = l'inverse (le module pose les mêmes classes sur ses cases :
 * CLASSE_ECRAN_SEULEMENT, CLASSE_IMPRESSION_SEULEMENT).
 * `lignes` : les `tr` dessinés par le module. `classe` et `classeCadre` : classes en plus sur la table et le cadre (celles du module ; le composant ne pose que les siennes, « feuille-excel… »).
 * `figer` : { titres, premiereColonne } (vrais par défaut) : la ligne des titres reste en haut, la première colonne à gauche, quand le cadre défile. Un module peut couper l'un ou l'autre.
 * `numeros` (facultatif) : un numéro par ligne (voir `numerosDeLignes`) : la colonne grise des numéros est ajoutée à l'extrême gauche (figée avec la première colonne) ; `numerosFiltres` : en bleu.
 * `infoAuSurvol` : dans les cases, le ⓘ d'une donnée manquante n'apparaît qu'au survol de la case (ou au clavier) ; « – » reste toujours écrit.
 * Une feuille sans ligne garde ses titres sans largeur minimale (rien à faire défiler).
 * Rend { element (le cadre à poser dans la page), table }.
 */
export const CLASSE_ECRAN_SEULEMENT = 'feuille-excel-ecran-seulement';
export const CLASSE_IMPRESSION_SEULEMENT = 'feuille-excel-impression-seulement';
const classeImpression = (c) => (c.impression === 'seulement' ? CLASSE_IMPRESSION_SEULEMENT : c.impression === 'jamais' ? CLASSE_ECRAN_SEULEMENT : null);

export function feuilleExcel({ colonnes, lignes = [], classe = '', classeCadre = '', figer = {}, numeros = null, numerosFiltres = false, infoAuSurvol = false }) {
  const { titres: figerTitres = true, premiereColonne: figerColonne = true } = figer ?? {};
  const avecNumeros = Array.isArray(numeros);
  const cols = colonnes.map((c) => h('col', { class: classeImpression(c), dataset: c.id ? { colonne: c.id } : null, style: c.largeur ? { width: c.largeur } : null }));
  const titres = colonnes.map((c) => {
    const th = c.th ?? h('th', { scope: 'col', dataset: c.id ? { colonne: c.id } : null }, c.libelle);
    const cl = classeImpression(c);
    if (cl) th.classList.add(cl);
    return th;
  });
  if (figerColonne && titres[0]) titres[0].classList.add('feuille-excel-figee');
  if (figerColonne) lignes.forEach((tr) => tr.cells?.[0]?.classList.add('feuille-excel-figee'));
  if (avecNumeros) {
    cols.unshift(h('col', { class: 'feuille-excel-col-num', style: { width: `${LARGEUR_NUMEROS}px` } }));
    titres.unshift(h('th', { scope: 'col', class: 'feuille-excel-num', 'aria-label': 'N° de ligne', dataset: { role: 'coin' } }));
    lignes.forEach((tr, i) => tr.prepend(h('td', { class: 'feuille-excel-num', dataset: { role: 'numero-ligne' } }, String(numeros[i] ?? i + 1))));
  }
  const vide = lignes.length === 0;
  const classes = ['feuille-excel', figerTitres ? 'feuille-excel--titres-figes' : '', figerColonne ? 'feuille-excel--colonne-figee' : '', avecNumeros ? 'feuille-excel--numeros' : '',
    avecNumeros && numerosFiltres ? 'feuille-excel--numeros-filtres' : '', infoAuSurvol ? 'feuille-excel--info-au-survol' : '', vide ? 'feuille-excel--vide' : '', classe].filter(Boolean).join(' ');
  const table = h('table', { class: classes, dataset: { feuille: 'excel', ...(avecNumeros && numerosFiltres ? { filtre: 'oui' } : {}) }, style: vide ? null : { minWidth: `${largeurMinimale(colonnes, { numeros: avecNumeros })}px` } },
    h('colgroup', {}, cols), h('thead', {}, h('tr', {}, titres)), h('tbody', {}, lignes));
  const element = h('div', { class: `feuille-excel-cadre${classeCadre ? ` ${classeCadre}` : ''}`, dataset: { role: 'feuille-cadre' } }, table);
  // L'ombre douce à droite de la zone figée n'apparaît que quand le cadre a défilé vers la droite (les colonnes semblent glisser dessous).
  const ombre = () => element.classList.toggle('feuille-excel-cadre--defile', element.scrollLeft > 0);
  element.addEventListener('scroll', ombre, { passive: true });
  return { element, table, ombre };
}

/**
 * Un en-tête de colonne filtrable, comme Excel : le titre et un bouton CARRÉ ▾ bien visible ; quand un filtre est actif sur la colonne, le ▾ devient un entonnoir et l'en-tête est teinté (le sens ne
 * repose pas sur la couleur seule : l'icône change et l'étiquette dit « filtre actif »). `surClic` ouvre la liste du module ; `enPlus` : ce que le module pose dans le titre (sa liste ouverte).
 * `role` : le data-role du bouton (« entonnoir » pour la colonne « RÉGLÉ PAR » de la Trésorerie, gardé pour les tests).
 */
export function titreFiltrable({ id, libelle, actif = false, ouvert = false, libelleAria = '', surClic, role = 'filtre-colonne', classe = '', enPlus = null }) {
  const nom = libelleAria || `Filtrer la colonne ${libelle}`;
  const bouton = h('button', {
    type: 'button', class: `feuille-excel-filtre${actif ? ' actif' : ''}`, 'aria-haspopup': 'true', 'aria-expanded': String(Boolean(ouvert)), 'aria-label': `${nom}${actif ? ' (filtre actif)' : ''}`,
    title: actif ? `${libelle} : filtre actif` : `Filtrer : ${libelle}`, dataset: { role }, onclick: surClic,
  }, icone(actif ? 'funnel' : 'chevron-down', { taille: 12 }));
  return h('th', { scope: 'col', class: `feuille-excel-th-filtre${actif ? ' feuille-excel-th-filtre--actif' : ''}${classe ? ` ${classe}` : ''}`, dataset: id ? { colonne: id } : null },
    h('span', { class: 'feuille-excel-th-contenu' }, h('span', { class: 'feuille-excel-th-libelle' }, libelle), bouton), enPlus);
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
