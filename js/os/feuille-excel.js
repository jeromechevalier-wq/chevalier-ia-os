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
// Chantier A14 (16/12/2026, dessins « filtres et tri » validés) : le FILTRE et le TRI de chaque colonne, comme Excel, sont ici, communs à toutes les feuilles (la Trésorerie d'abord ; le
// Prévisionnel pourra s'en servir tel quel) : la définition d'une colonne filtrable (`genre` texte / montant / date, `valeur` lue sur une ligne), la logique pure (valeurs à cocher avec leur nombre,
// filtre, tri, texte de la pastille) et la fenêtre qui s'ouvre sous le bouton ▾ (`fenetreFiltreColonne` : tri, fourchette « entre … et … », recherche, cases, « Effacer ce filtre » et « OK »).
// Le filtre et le tri se font dans le navigateur, sur les lignes déjà chargées : aucune lecture de plus. Une case vide (« – ⓘ ») a sa propre case « (sans nom) » / « (sans date) » et va
// toujours en bas d'un tri, dans les deux sens (docs/consignes-ui.md, règle 9 des cases manquantes).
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
export function titreFiltrable({ id, libelle, actif = false, ouvert = false, libelleAria = '', surClic, role = 'filtre-colonne', classe = '', enPlus = null, tri = null }) {
  const nom = libelleAria || `Filtrer la colonne ${libelle}`;
  const bouton = h('button', {
    type: 'button', class: `feuille-excel-filtre${actif ? ' actif' : ''}`, 'aria-haspopup': 'true', 'aria-expanded': String(Boolean(ouvert)), 'aria-label': `${nom}${actif ? ' (filtre actif)' : ''}`,
    title: actif ? `${libelle} : filtre actif` : `Filtrer : ${libelle}`, dataset: { role, colonne: id ?? '' }, onclick: surClic,
  }, icone(actif ? 'funnel' : 'chevron-down', { taille: 12 }));
  // Colonne triée (A14) : une petite flèche ↑ (croissant) ou ↓ (décroissant) juste après le titre ; `aria-sort` le dit aux lecteurs d'écran.
  const fleche = tri ? h('span', { class: 'feuille-excel-th-tri', title: tri === 'desc' ? 'Tri décroissant' : 'Tri croissant', dataset: { role: 'tri-colonne', sens: tri } }, tri === 'desc' ? '↓' : '↑') : null;
  return h('th', {
    scope: 'col', class: `feuille-excel-th-filtre${actif ? ' feuille-excel-th-filtre--actif' : ''}${tri ? ' feuille-excel-th-filtre--trie' : ''}${classe ? ` ${classe}` : ''}`, dataset: id ? { colonne: id } : null,
    'aria-sort': tri ? (tri === 'desc' ? 'descending' : 'ascending') : null,
  }, h('span', { class: 'feuille-excel-th-contenu' }, h('span', { class: 'feuille-excel-th-libelle' }, libelle, fleche), bouton), enPlus);
}

/**
 * Place une liste ouverte depuis un titre (`liste`, déjà dans la page) juste sous ce titre (`ancre`), en position fixe : elle flotte au-dessus de la feuille, n'est jamais coupée par le cadre qui défile
 * ni cachée sous la zone figée. Alignée sur le bord gauche du titre quand elle tient, sinon sur son bord droit (et celui du cadre, s'il est défilé), toujours entière dans la fenêtre. À rappeler quand la page ou le cadre défile.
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
  // A14 : alignée sur le bord GAUCHE du titre, comme Excel, quand elle tient (dans le cadre et dans la fenêtre) ; sinon sur son bord droit (colonnes de droite, comme « RÉGLÉ PAR »).
  const limiteDroite = Math.min(cadre ? cadre.right : window.innerWidth, window.innerWidth - marge);
  const gauche = Math.max(r.left, cadre ? cadre.left : r.left, marge);
  const droite = Math.min(r.right, limiteDroite);
  liste.style.left = `${gauche + largeur <= limiteDroite ? gauche : Math.max(marge, droite - largeur)}px`;
  let haut = r.bottom;
  if (haut + hauteur > window.innerHeight - marge && r.top - hauteur >= marge) haut = r.top - hauteur;   // pas la place dessous : au-dessus du titre
  liste.style.top = `${Math.max(marge, haut)}px`;
}

// ————— Filtre et tri par colonne, comme Excel (chantier A14, 16/12/2026) —————
//
// Une COLONNE FILTRABLE est décrite par le module : { id, libelle (titre), court (mot de la pastille : « Fourn. / client »), genre ('texte' | 'montant' | 'date'), valeur(ligne) (le texte, le
// montant en centimes ou la date « AAAA-MM-JJ » ; null quand la case est vide), affiche(valeur) (facultatif : le texte d'une valeur dans la liste), vide (« (sans nom) », « (sans date) »…),
// valeursFixes (facultatif : valeurs toujours proposées, dans cet ordre, même absentes), enPlus (facultatif : un second critère, une DATE, dans la même fenêtre, pour une colonne qui en réunit
// deux à l'écran : { genre: 'date', valeur, affiche, titre, court }) }.
// Un FILTRE de colonne : { exclus: [clés décochées] , de, a } (bornes de la fourchette, dans le genre de la colonne ; null = pas de borne). On garde les valeurs DÉCOCHÉES (et non les cochées) :
// le filtre reste quand on change d'onglet, et une valeur qui n'existait pas dans l'onglet d'avant n'est pas cachée par surprise.
// Le TRI : { colonne, sens: 'asc' | 'desc', critere: 'principal' | 'enPlus' } ; un seul tri à la fois (trier une autre colonne remplace le tri d'avant, comme Excel).

export const GENRES_COLONNE = Object.freeze(['texte', 'montant', 'date']);

export const TEXTES_FILTRE_COLONNE = Object.freeze({
  tri: Object.freeze({
    texte: Object.freeze({ asc: 'Trier de A à Z', desc: 'Trier de Z à A' }),
    montant: Object.freeze({ asc: 'Du plus petit au plus grand', desc: 'Du plus grand au plus petit' }),
    date: Object.freeze({ asc: 'Du plus ancien au plus récent', desc: 'Du plus récent au plus ancien' }),
  }),
  garder: Object.freeze({ montant: 'Garder les montants', date: 'Garder les dates' }),
  entre: Object.freeze({ montant: ['entre', 'et'], date: ['entre le', 'et le'] }),
  filtrer: 'Filtrer',
  rechercher: 'Rechercher…',
  toutSelectionner: 'Tout sélectionner',
  effacer: 'Effacer ce filtre',
  ok: 'OK',
  aucunResultat: 'Aucune valeur trouvée.',
  montantIllisible: 'Montant non reconnu (ex. : -200,00).',
  bornesInversees: Object.freeze({ montant: 'Le premier montant doit être le plus petit.', date: 'La première date doit être la plus ancienne.' }),
  aucuneValeur: 'aucune valeur',
  sauf: 'sauf',
});

/** La clé d'une valeur dans la liste à cocher : '' pour une case vide (sa case « (sans nom) »), sinon le texte de la valeur. */
export const cleValeur = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
/** La clé d'une valeur pour UNE colonne : `def.cle(valeur)` quand la colonne en donne une (facultatif : regrouper « Société A » et « société a », par exemple), sinon `cleValeur`. */
export const cleDe = (def, v) => (cleValeur(v) === '' ? '' : def?.cle ? String(def.cle(v)) : cleValeur(v));
const COLLATEUR = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const texteDe = (def, v) => (def.affiche ? def.affiche(v) : String(v));
/** Comparaison de deux valeurs NON vides d'un champ : texte à la française (sans casse ni accents, sur le texte affiché), montants et dates dans l'ordre naturel. */
const comparer = (champ) => (champ.genre === 'texte'
  ? (a, b) => COLLATEUR.compare(texteDe(champ, a), texteDe(champ, b))
  : (a, b) => (a < b ? -1 : a > b ? 1 : 0));
/** Le champ qui porte la fourchette « entre … et … » : la colonne elle-même (montant, date), ou son second critère date (colonne texte avec `enPlus`), ou rien. */
export const champFourchette = (def) => (def.genre !== 'texte' ? { genre: def.genre, valeur: def.valeur, affiche: def.affiche, enPlus: false } : def.enPlus ? { ...def.enPlus, enPlus: true } : null);

/**
 * Un filtre de colonne : `{ exclus: [clés décochées] }` (« sauf … ») OU `{ inclus: [clés gardées] }` (« Société A » : retenu quand les valeurs gardées sont les moins nombreuses, pour qu'il tienne
 * d'un onglet à l'autre : une société nouvelle dans un autre mois reste cachée), plus la fourchette `de` / `a`. Vrai quand il cache quelque chose.
 */
export const filtreColonneActif = (f) => Boolean(f && (Array.isArray(f.inclus) || (f.exclus?.length ?? 0) > 0 || (f.de ?? null) !== null || (f.a ?? null) !== null));

/**
 * Les valeurs à cocher d'une colonne, avec le nombre de lignes de chacune : [{ cle, texte, nb, vide }] dans l'ordre du genre (A→Z, petit→grand, ancien→récent ; `valeursFixes` dans leur ordre),
 * et TOUJOURS, en dernier, la case des lignes vides (« (sans nom) », même à 0 ligne : la case est là quand même).
 */
export function valeursDeColonne(lignes, def) {
  const compte = new Map();
  let vides = 0;
  for (const l of lignes) {
    const v = def.valeur(l);
    const c = cleDe(def, v);
    if (c === '') { vides += 1; continue; }
    const e = compte.get(c);
    if (e) e.nb += 1; else compte.set(c, { cle: c, v, nb: 1 });
  }
  let liste;
  if (Array.isArray(def.valeursFixes)) {
    const fixes = def.valeursFixes.map((v) => ({ cle: cleDe(def, v), v, nb: compte.get(cleDe(def, v))?.nb ?? 0 }));
    const connues = new Set(fixes.map((e) => e.cle));
    liste = [...fixes, ...[...compte.values()].filter((e) => !connues.has(e.cle)).sort((a, b) => comparer(def)(a.v, b.v))];
  } else liste = [...compte.values()].sort((a, b) => comparer(def)(a.v, b.v));
  return [...liste.map((e) => ({ cle: e.cle, texte: texteDe(def, e.v), nb: e.nb, vide: false })), { cle: '', texte: def.vide ?? '(vide)', nb: vides, vide: true }];
}

/** Vrai quand la ligne passe le filtre de sa colonne. Une case vide ne dépend que de sa case « (sans …) » ; pour le second critère (`enPlus`), une date vide est hors de la fourchette. */
export function ligneGardee(ligne, def, f) {
  if (!filtreColonneActif(f)) return true;
  const cle = cleDe(def, def.valeur(ligne));
  if (Array.isArray(f.inclus) && !f.inclus.includes(cle)) return false;
  if (f.exclus?.length && f.exclus.includes(cle)) return false;
  const fo = champFourchette(def);
  const de = f.de ?? null;
  const a = f.a ?? null;
  if (!fo || (de === null && a === null)) return true;
  const v = fo.valeur(ligne);
  if (cleValeur(v) === '') return !fo.enPlus;
  if (de !== null && v < de) return false;
  if (a !== null && v > a) return false;
  return true;
}

/** Trie (copie) : `sens` 'asc' ou 'desc' sur la colonne (ou son second critère) ; les cases vides TOUJOURS en bas, dans les deux sens ; à valeur égale, l'ordre d'origine reste. */
export function trierLignes(lignes, def, { sens = 'asc', critere = 'principal' } = {}) {
  const champ = critere === 'enPlus' && def.enPlus ? def.enPlus : def;
  const cmp = comparer(champ);
  const s = sens === 'desc' ? -1 : 1;
  return lignes.map((l, i) => ({ l, i, v: champ.valeur(l) }))
    .sort((x, y) => {
      const vx = cleValeur(x.v) === '';
      const vy = cleValeur(y.v) === '';
      if (vx !== vy) return vx ? 1 : -1;
      if (vx) return x.i - y.i;
      return s * cmp(x.v, y.v) || x.i - y.i;
    })
    .map((x) => x.l);
}

/** Les lignes qui restent après les filtres de toutes les colonnes (`filtres` : { [id]: filtre }), triées si un tri est posé. Rend une nouvelle liste. */
export function filtrerEtTrier(lignes, defs, { filtres = {}, tri = null } = {}) {
  const actifs = defs.filter((d) => filtreColonneActif(filtres[d.id]));
  let r = actifs.length ? lignes.filter((l) => actifs.every((d) => ligneGardee(l, d, filtres[d.id]))) : [...lignes];
  const d = tri ? defs.find((x) => x.id === tri.colonne) : null;
  if (d) r = trierLignes(r, d, tri);
  return r;
}

/** Les colonnes filtrées, dans l'ordre des colonnes. */
export const colonnesFiltrees = (defs, filtres = {}) => defs.filter((d) => filtreColonneActif(filtres[d.id]));

/**
 * Ce que dit la pastille d'une colonne filtrée, sans son mot (« Société A, Société B », « sauf Société C », « entre -200,00 et 0,00 », « réglé entre le 01/12/26 et le 15/12/26 ») : les valeurs
 * GARDÉES quand elles sont les moins nombreuses, sinon « sauf » les valeurs décochées ; puis la fourchette. `lignes` : celles de l'onglet (pour savoir quelles valeurs existent).
 */
export function texteFiltreColonne(def, f, lignes) {
  if (!filtreColonneActif(f)) return '';
  const parts = [];
  if (Array.isArray(f.inclus)) {
    const inclus = new Set(f.inclus);
    const liste = valeursDeColonne(lignes, def);
    const connues = new Set(liste.map((e) => e.cle));
    const gardees = [...liste.filter((e) => inclus.has(e.cle)).map((e) => e.texte), ...f.inclus.filter((c) => !connues.has(c))];   // une valeur gardée absente de cet onglet : sa clé
    parts.push(gardees.length ? gardees.join(', ') : TEXTES_FILTRE_COLONNE.aucuneValeur);
  } else if (f.exclus?.length) {
    const exclus = new Set(f.exclus);
    const liste = valeursDeColonne(lignes, def).filter((e) => !e.vide || e.nb > 0 || exclus.has(''));
    const gardees = liste.filter((e) => !exclus.has(e.cle)).map((e) => e.texte);
    const otees = liste.filter((e) => exclus.has(e.cle)).map((e) => e.texte);
    if (!gardees.length) parts.push(TEXTES_FILTRE_COLONNE.aucuneValeur);
    else if (otees.length) parts.push(gardees.length <= otees.length ? gardees.join(', ') : `${TEXTES_FILTRE_COLONNE.sauf} ${otees.join(', ')}`);
  }
  const fo = champFourchette(def);
  const de = f.de ?? null;
  const a = f.a ?? null;
  if (fo && (de !== null || a !== null)) {
    const t = (v) => texteDe(fo, v);
    const le = fo.genre === 'date' ? 'le ' : '';
    const texte = de !== null && a !== null ? `entre ${le}${t(de)} et ${le}${t(a)}` : de !== null ? `à partir ${fo.genre === 'date' ? 'du' : 'de'} ${t(de)}` : `jusqu'${fo.genre === 'date' ? 'au' : 'à'} ${t(a)}`;
    parts.push(fo.enPlus && fo.court ? `${fo.court} ${texte}` : texte);
  }
  return parts.join(' · ') || TEXTES_FILTRE_COLONNE.filtrer;
}

/** Montant en centimes → texte d'un champ (« -200,00 »). */
const montantChamp = (c) => (Number.isInteger(c) ? (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }) : '');
/** Texte tapé dans un champ de montant (« -200 », « -200,50 », « 1 000 », « −200 ») → centimes ; null si vide ; NaN si illisible. */
export function centimesSaisis(texte) {
  const t = String(texte ?? '').replace(/[\s  €]/g, '').replace('−', '-').replace(',', '.');
  if (t === '') return null;
  if (!/^[-+]?\d+(\.\d{0,2})?$/.test(t)) return Number.NaN;
  return Math.round(Number(t) * 100);
}
const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * La fenêtre d'une colonne, ouverte sous son bouton ▾ (dessins 2 et 3 du 16/12/2026) : le tri (deux boutons, plus deux pour le second critère), la fourchette « entre … et … » (montants et dates ;
 * les dates s'ouvrent sur le calendrier du navigateur, comme les autres champs de date de l'appli), la recherche, la liste des valeurs à cocher avec leur nombre de lignes, « Tout sélectionner »,
 * puis « Effacer ce filtre » et « OK ». Rien n'est appliqué avant « OK » (ou un tri) : cocher, chercher ou taper ne change pas la feuille.
 * `lignes` : les lignes de l'onglet (après le gros bouton choisi) ; `filtre`, `tri` : l'état actuel ; `surAppliquer(filtre | null)`, `surTrier({ sens, critere })`, `surEffacer()`.
 * Rend l'élément (à poser dans le titre, puis à placer avec `placerSousTitre`).
 */
export function fenetreFiltreColonne({ def, lignes, filtre = null, tri = null, surAppliquer, surTrier, surEffacer }) {
  const T = TEXTES_FILTRE_COLONNE;
  const valeurs = valeursDeColonne(lignes, def);
  const inclusDepart = Array.isArray(filtre?.inclus) ? new Set(filtre.inclus) : null;
  const exclusDepart = new Set(filtre?.exclus ?? []);
  const coches = new Map(valeurs.map((e) => [e.cle, inclusDepart ? inclusDepart.has(e.cle) : !exclusDepart.has(e.cle)]));
  const autresExclus = [...exclusDepart].filter((c) => !coches.has(c));   // décochées dans un autre onglet : elles restent décochées
  const autresInclus = inclusDepart ? [...inclusDepart].filter((c) => !coches.has(c)) : [];   // gardées dans un autre onglet : elles restent gardées
  const fo = champFourchette(def);

  // Le tri.
  const boutonTri = (champ, critere, sens) => {
    const actif = tri && tri.colonne === def.id && (tri.critere ?? 'principal') === critere && tri.sens === sens;
    const mots = T.tri[champ.genre][sens];
    return h('button', {
      type: 'button', class: `feuille-excel-fc-tri${actif ? ' actif' : ''}`, 'aria-pressed': String(Boolean(actif)), dataset: { role: `trier-${critere === 'enPlus' ? 'enplus-' : ''}${sens}` },
      onclick: (ev) => { ev.stopPropagation(); surTrier({ sens, critere }); },
    }, h('span', { class: 'feuille-excel-fc-fleche', 'aria-hidden': 'true' }, sens === 'asc' ? '↑' : '↓'), critere === 'enPlus' ? `${champ.titre} : ${mots.charAt(0).toLowerCase()}${mots.slice(1)}` : mots);
  };
  const tris = h('div', { class: 'feuille-excel-fc-tris', role: 'group', 'aria-label': 'Trier' }, boutonTri(def, 'principal', 'asc'), boutonTri(def, 'principal', 'desc'),
    def.enPlus ? boutonTri(def.enPlus, 'enPlus', 'asc') : null, def.enPlus ? boutonTri(def.enPlus, 'enPlus', 'desc') : null);

  // La fourchette « entre … et … ».
  let champDe = null;
  let champA = null;
  const erreur = h('p', { class: 'feuille-excel-fc-erreur', role: 'alert', hidden: true, dataset: { role: 'erreur-fourchette' } });
  let fourchette = null;
  if (fo) {
    const enDate = fo.genre === 'date';
    const champ = (valeur, nom, role) => h('input', enDate
      ? { type: 'date', class: 'champ feuille-excel-fc-champ', value: valeur ?? '', 'aria-label': nom, dataset: { role } }
      : { type: 'text', inputmode: 'decimal', class: 'champ feuille-excel-fc-champ', value: montantChamp(valeur), placeholder: '0,00', autocomplete: 'off', 'aria-label': nom, dataset: { role } });
    const [mot1, mot2] = T.entre[fo.genre];
    const titre = fo.enPlus ? `${T.garder.date} (${fo.titre.toLowerCase()})` : T.garder[fo.genre];
    champDe = champ(filtre?.de ?? null, `${titre} : ${mot1}`, 'fourchette-de');
    champA = champ(filtre?.a ?? null, `${titre} : ${mot2}`, 'fourchette-a');
    fourchette = h('div', { class: 'feuille-excel-fc-fourchette', dataset: { role: 'fourchette' } },
      h('p', { class: 'feuille-excel-fc-titre' }, titre),
      h('div', { class: 'feuille-excel-fc-bornes' }, h('span', {}, mot1), champDe, h('span', {}, mot2), champA), erreur);
  }

  // La recherche et la liste à cocher.
  const tout = h('input', { type: 'checkbox', dataset: { role: 'tout-selectionner' } });
  const ligneTout = h('label', { class: 'feuille-excel-fc-valeur feuille-excel-fc-tout' }, tout, h('span', {}, T.toutSelectionner));
  const casesValeurs = valeurs.map((e) => {
    const c = h('input', { type: 'checkbox', checked: coches.get(e.cle), dataset: { role: 'valeur-colonne', cle: e.cle } });
    c.addEventListener('change', () => { coches.set(e.cle, c.checked); majTout(); });
    return { e, c, label: h('label', { class: `feuille-excel-fc-valeur${e.vide ? ' feuille-excel-fc-vide' : ''}`, dataset: { cle: e.cle } }, c, h('span', { class: 'feuille-excel-fc-texte' }, e.texte), h('span', { class: 'feuille-excel-fc-nb' }, ` (${e.nb})`)) };
  });
  const rien = h('p', { class: 'feuille-excel-fc-rien', hidden: true }, T.aucunResultat);
  const liste = h('div', { class: 'feuille-excel-fc-liste', role: 'group', 'aria-label': `Valeurs : ${def.libelle}` }, ligneTout, ...casesValeurs.map((x) => x.label), rien);
  const visibles = () => casesValeurs.filter((x) => !x.label.hidden);
  function majTout() {
    const v = visibles();
    const n = v.filter((x) => x.c.checked).length;
    tout.checked = v.length > 0 && n === v.length;
    tout.indeterminate = n > 0 && n < v.length;
  }
  tout.addEventListener('change', () => { for (const x of visibles()) { x.c.checked = tout.checked; coches.set(x.e.cle, tout.checked); } majTout(); });
  const recherche = h('input', {
    type: 'search', class: 'champ feuille-excel-fc-recherche', placeholder: T.rechercher, autocomplete: 'off', 'aria-label': `Rechercher : ${def.libelle}`, dataset: { role: 'recherche-colonne' },
    oninput: () => {
      const q = sansAccents(recherche.value);
      for (const x of casesValeurs) x.label.hidden = q !== '' && !sansAccents(x.e.texte).includes(q);
      rien.hidden = visibles().length > 0;
      majTout();
    },
  });
  majTout();

  // « OK » : la fourchette est relue (un montant illisible ou des bornes à l'envers gardent la fenêtre ouverte, avec une phrase) ; « Effacer ce filtre » remet toute la colonne.
  function lireBorne(champ) {
    if (!champ) return null;
    if (fo.genre === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(champ.value) ? champ.value : null;
    return centimesSaisis(champ.value);
  }
  function appliquer() {
    const de = lireBorne(champDe);
    const a = lireBorne(champA);
    erreur.hidden = true;
    for (const c of [champDe, champA]) c?.removeAttribute('aria-invalid');
    const illisible = [[champDe, de], [champA, a]].filter(([, v]) => Number.isNaN(v));
    if (illisible.length) { for (const [c] of illisible) c.setAttribute('aria-invalid', 'true'); erreur.textContent = T.montantIllisible; erreur.hidden = false; illisible[0][0].focus(); return; }
    if (de !== null && a !== null && de > a) { champDe.setAttribute('aria-invalid', 'true'); erreur.textContent = T.bornesInversees[fo.genre]; erreur.hidden = false; champDe.focus(); return; }
    // Les valeurs GARDÉES quand elles sont les moins nombreuses (« garder seulement Société A » tient alors d'un onglet à l'autre), sinon les valeurs décochées (« sauf … »).
    const cochees = casesValeurs.filter((x) => x.c.checked).map((x) => x.e.cle);
    const decochees = casesValeurs.filter((x) => !x.c.checked).map((x) => x.e.cle);
    const parInclus = decochees.length > 0 && (inclusDepart ? cochees.length <= decochees.length : cochees.length < decochees.length);
    const f = parInclus ? { inclus: [...autresInclus, ...cochees], de, a } : { exclus: [...autresExclus, ...decochees], de, a };
    surAppliquer(filtreColonneActif(f) ? f : null);
  }
  const element = h('div', {
    class: 'feuille-excel-fenetre-colonne', role: 'dialog', 'aria-label': `${T.filtrer} : ${def.libelle}`, dataset: { role: 'fenetre-colonne', colonne: def.id },
    onclick: (ev) => ev.stopPropagation(),
    onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target instanceof HTMLInputElement && ev.target.type !== 'checkbox') { ev.preventDefault(); appliquer(); } },
  },
  tris, h('hr', { class: 'feuille-excel-fc-trait' }), h('p', { class: 'feuille-excel-fc-titre' }, T.filtrer), fourchette, recherche, liste,
  h('div', { class: 'feuille-excel-fc-boutons' },
    h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: !filtreColonneActif(filtre), dataset: { role: 'effacer-filtre-colonne' }, onclick: (ev) => { ev.stopPropagation(); surEffacer(); } }, T.effacer),
    h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'ok-filtre-colonne' }, onclick: (ev) => { ev.stopPropagation(); appliquer(); } }, T.ok)));
  return element;
}
