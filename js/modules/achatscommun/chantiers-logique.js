// Logique PURE du module Achats « Chantiers » (24/11/2026, PR 6) : formulaire, corps des demandes, vues, filtres, tri, regroupement par statut, compteurs, menu « … »,
// chiffres du budget, textes d'archivage. Aucun import, aucun réseau, aucun écran : tout est testé dans tests/achatschantiers-logique.test.js.
// Recopiée de la logique de l'appli d'origine (chantiers, liste-chantiers, archivage) : les règles et les messages ne changent pas.
import { pastilleMesFavoris } from './favoris.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';

// ---------------------------------------------------------------- formats

/** Minuscules, sans accents ni ligatures courantes : « Électro » et « electro » se valent. */
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

export const euros = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));

const FUSEAU = 'Europe/Paris';

/** Date sans heure (AAAA-MM-JJ) écrite telle quelle, jamais convertie en fuseau (sinon décalage d'un jour). Un horodatage complet est converti en date de Paris. */
export const dateFr = (valeur) => {
  if (!valeur) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valeur).toLocaleDateString('fr-FR', { timeZone: FUSEAU });
};

/** Date du jour au format AAAA-MM-JJ, en heure de Paris (nom des fichiers exportés). */
export const dateJourFichier = (quand = new Date()) => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(quand).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
};

// ---------------------------------------------------------------- nom affiché : « Nom · Ville »

const norm = (s) => normaliser(String(s).replace(/œ/gi, 'oe').replace(/æ/gi, 'ae'));
/** Morceaux d'adresse qui ne sont pas une ville (bâtiment, lot, zone d'activité, pays). */
const PAS_UNE_VILLE = /^(bat|batiment|lot|zone|za|zi|france)\b/;

/** Ville de l'adresse : le texte qui suit un code postal à 5 chiffres (« 83560 Vinon-sur-Verdon » → « Vinon-sur-Verdon »), sinon null. */
export function villeDeAdresse(adresse) {
  const m = /\b\d{5}\s+([^,;\n\d]+)/.exec(adresse ?? '');
  const v = m?.[1].trim();
  return v || null;
}

/**
 * Ville d'un chantier, tirée de son adresse : le texte après le code postal, sinon le dernier segment après une virgule, sinon null.
 * « Cedex 03 » est retiré ; un morceau qui commence par bât, lot, zone, ZA, ZI ou France n'est pas une ville.
 */
export function villeChantier(adresse) {
  const nette = (v) => {
    const t = (v ?? '').replace(/\s+cedex\b.*$/i, '').trim();
    return t && !PAS_UNE_VILLE.test(norm(t)) ? t : null;
  };
  const apresCodePostal = nette(villeDeAdresse(adresse));
  if (apresCodePostal) return apresCodePostal;
  const segments = (adresse ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (segments.length < 2) return null;
  const dernier = segments[segments.length - 1];
  return /\d/.test(dernier) ? null : nette(dernier);
}

/** Première ligne d'un chantier : « Nom · Ville » (la ville seulement si l'adresse en donne une et si le nom ne la contient pas déjà). */
export function libelleChantier(c) {
  const ville = villeChantier(c.adresse);
  return ville && !norm(c.nom).includes(norm(ville)) ? `${c.nom} · ${ville}` : c.nom;
}

// ---------------------------------------------------------------- statuts et formulaire

export const STATUTS_CHANTIER = [
  { id: 'en_preparation', libelle: 'En préparation' },
  { id: 'en_cours', libelle: 'En cours' },
  { id: 'termine', libelle: 'Terminé' },
  { id: 'suspendu', libelle: 'Suspendu' },
];
export const libelleStatutChantier = (s) => STATUTS_CHANTIER.find((x) => x.id === s)?.libelle ?? s;

export const MESSAGE_DATES_INVERSEES = 'La date de fin prévue est avant la date de début.';

/** Mêmes limites que le serveur. */
export const LIMITES_CHANTIER = { nom: 200, code: 40, client: 200, adresse: 300 };

/** Ce que saisit l'utilisateur (tout en texte, comme dans les champs de la fenêtre). */
export const CHAMPS_VIDES = { nom: '', code: '', client: '', adresse: '', budget_ht: '', statut: 'en_preparation', date_debut: '', date_fin_prevue: '' };

/** Champs d'un chantier existant, pour pré-remplir la fenêtre de modification. */
export const champsDepuis = (c) => ({
  nom: c.nom, code: c.code ?? '', client: c.client ?? '', adresse: c.adresse ?? '',
  budget_ht: c.budget_ht === null || c.budget_ht === undefined ? '' : String(c.budget_ht).replace('.', ','),
  statut: c.statut, date_debut: c.date_debut ?? '', date_fin_prevue: c.date_fin_prevue ?? '',
});

/** Budget saisi (« 12 500,50 » ou « 12500.5 ») : null si vide, NaN si ce n'est pas un nombre positif ou nul. */
export function lireBudget(texte) {
  const t = texte.replace(/[\s  ]/g, '').replace(',', '.');
  if (t === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  const n = Number(t);
  return Number.isFinite(n) && n < 1e10 ? n : NaN;
}

/** AAAA-MM-JJ existant (jours du mois et années bissextiles vérifiés, sans passer par un formatage de date du navigateur). */
const dateExiste = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const an = Number(m[1]); const mois = Number(m[2]); const jour = Number(m[3]);
  const bissextile = (an % 4 === 0 && an % 100 !== 0) || an % 400 === 0;
  const jours = [31, bissextile ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mois - 1];
  return mois >= 1 && mois <= 12 && jour >= 1 && jour <= jours;
};

/**
 * Contrôle de forme avant l'envoi (le serveur refait les mêmes). Phrase française, ou null si tout va bien.
 * `creation` : à la création, le code est facultatif (vide = la base l'attribue) et seule sa longueur est contrôlée ; en modification il n'est jamais contrôlé
 * ni envoyé (A40 : il ne change jamais après la création).
 */
export function verifierChantier(c, creation) {
  const nom = c.nom.trim();
  if (!nom) return 'Le nom du chantier est obligatoire.';
  if (nom.length > LIMITES_CHANTIER.nom) return `Le nom est trop long (${LIMITES_CHANTIER.nom} caractères au maximum).`;
  if (creation && c.code.trim().length > LIMITES_CHANTIER.code) return `Le code est trop long (${LIMITES_CHANTIER.code} caractères au maximum).`;
  if (c.client.trim().length > LIMITES_CHANTIER.client) return `Le client est trop long (${LIMITES_CHANTIER.client} caractères au maximum).`;
  if (c.adresse.trim().length > LIMITES_CHANTIER.adresse) return `L’adresse est trop longue (${LIMITES_CHANTIER.adresse} caractères au maximum).`;
  if (Number.isNaN(lireBudget(c.budget_ht))) return 'Le budget doit être un nombre positif ou nul, avec au plus 2 décimales (par exemple 12 500,50).';
  if (!STATUTS_CHANTIER.some((s) => s.id === c.statut)) return 'Choisis le statut du chantier.';
  if (c.date_debut && !dateExiste(c.date_debut)) return 'La date de début n’est pas une date valide.';
  if (c.date_fin_prevue && !dateExiste(c.date_fin_prevue)) return 'La date de fin prévue n’est pas une date valide.';
  if (c.date_debut && c.date_fin_prevue && c.date_fin_prevue < c.date_debut) return MESSAGE_DATES_INVERSEES;
  return null;
}

/**
 * Un stylo par information (CL-A, 26/12/2026) : `saisie` = le ou les champs saisis (mêmes clés que la fenêtre). Rend le chantier complet à comparer (`champs`) et la phrase de refus, ou null.
 * Une date saisie est contrôlée avec l'autre : la fin prévue ne passe jamais avant le début.
 */
export function saisieChamp(chantier, saisie) {
  const champs = { ...champsDepuis(chantier), ...saisie };
  // Des dates déjà inversées en base ne bloquent pas la correction d'une autre information.
  const touche = 'date_debut' in saisie || 'date_fin_prevue' in saisie;
  const probleme = verifierChantier(touche ? champs : { ...champs, date_debut: '', date_fin_prevue: '' }, false);
  return { champs, probleme };
}

/** Corps de `creer_chantier` : clés à plat (liste blanche du serveur), seulement les champs remplis. Jamais d'identité, jamais `date_fin_reelle`. Le code est facultatif : vide = la base l'attribue (CH-0001…) ; ensuite il ne change jamais (A40). */
export function corpsCreationChantier(c) {
  const corps = { nom: c.nom.trim(), statut: c.statut };
  if (c.code.trim()) corps.code = c.code.trim();
  if (c.client.trim()) corps.client = c.client.trim();
  if (c.adresse.trim()) corps.adresse = c.adresse.trim();
  const b = lireBudget(c.budget_ht);
  if (b !== null && !Number.isNaN(b)) corps.budget_ht = b;
  if (c.date_debut) corps.date_debut = c.date_debut;
  if (c.date_fin_prevue) corps.date_fin_prevue = c.date_fin_prevue;
  return corps;
}

/** `champs` de `modifier_chantier` : SEULEMENT ce qui a changé par rapport au chantier d'origine. Budget vidé = 0 (le serveur refuse null) ; texte et dates vidés = null ; jamais `date_fin_reelle`, jamais le code (A40). Objet vide = rien à envoyer. */
export function champsModifies(origine, c) {
  const avant = champsDepuis(origine);
  const r = {};
  if (c.nom.trim() !== avant.nom.trim()) r.nom = c.nom.trim();
  if (c.client.trim() !== avant.client.trim()) r.client = c.client.trim() || null;
  if (c.adresse.trim() !== avant.adresse.trim()) r.adresse = c.adresse.trim() || null;
  const b = lireBudget(c.budget_ht) ?? 0;
  const bAvant = lireBudget(avant.budget_ht) ?? 0;
  if (b !== bAvant) r.budget_ht = b;
  if (c.statut !== avant.statut) r.statut = c.statut;
  if (c.date_debut !== avant.date_debut) r.date_debut = c.date_debut || null;
  if (c.date_fin_prevue !== avant.date_fin_prevue) r.date_fin_prevue = c.date_fin_prevue || null;
  return r;
}

export const estArchive = (c) => c.archive === true;

/** Liste affichée : chantiers non archivés (vue « Liste ») ou archivés (vue « Archives »), puis recherche sur le nom, le code, le client et l'adresse (sans casse ni accents), triés par nom. */
export function chantiersAffiches(chantiers, archives, recherche) {
  return chantiers
    .filter((c) => estArchive(c) === archives)
    .filter((c) => correspondSaisie(recherche, [c.nom, exact(c.code), c.client, c.adresse]))
    .sort((a, b) => normaliser(a.nom).localeCompare(normaliser(b.nom), 'fr'));
}

/** Bouton d'archivage d'un chantier : « Archiver » ou « Désarchiver ». */
export const actionArchivageChantier = (c) => (estArchive(c) ? { libelle: 'Désarchiver', archive: false } : { libelle: 'Archiver', archive: true });

// ---------------------------------------------------------------- vues (Kanban, Liste, Archives)

/** Sans préférence mémorisée, l'écran s'ouvre sur le Kanban. */
export const VUE_CHANTIERS_DEFAUT = 'kanban';

/** Relit la vue mémorisée : seuls Kanban et Liste se retiennent (Archives n'est jamais la vue par défaut) ; tout le reste redonne le Kanban. */
export const lireVueChantiers = (texte) => (texte === 'liste' ? 'liste' : VUE_CHANTIERS_DEFAUT);

/** Chantiers de la vue : Kanban et Liste = non archivés, Archives = archivés. */
export const chantiersDeVue = (chantiers, vue) => chantiers.filter((c) => estArchive(c) === (vue === 'archives'));

/** Colonnes du Kanban, dans l'ordre de `STATUTS_CHANTIER`, toujours toutes présentes (même vides). Les chantiers archivés n'y entrent jamais. L'ordre reçu est gardé dans chaque colonne. */
export function regrouperParStatut(chantiers) {
  const g = { en_preparation: [], en_cours: [], termine: [], suspendu: [] };
  for (const c of chantiers) if (!estArchive(c) && g[c.statut]) g[c.statut].push(c);
  return g;
}

/** Un budget à 0 ou vide veut dire « pas de budget » : il ne compte pas. */
export const aUnBudget = (c) => typeof c.budget_ht === 'number' && c.budget_ht > 0;

/** Total de budget HT, arrondi à 2 décimales ; null s'il n'y a aucun budget (affiché « — »). */
export function totalBudget(chantiers) {
  const avec = chantiers.filter(aUnBudget);
  if (avec.length === 0) return null;
  return Math.round(avec.reduce((s, c) => s + Math.round(c.budget_ht * 100), 0)) / 100;
}

/**
 * Règle de Jérôme du 01/12/2026 « une donnée manquante ne cache jamais une ligne, elle dit pourquoi » (suite de la PR 892) : les textes qui remplacent un « — »
 * muet, dans le Kanban, la vue Liste et la fenêtre d'un chantier. Règle de Jérôme « le même mot partout » (relecture Fable de la PR 894) : un seul texte par cas.
 */
export const TEXTE_SANS_BUDGET = 'Budget non renseigné';
/** La part du budget et le reste quand le chantier n'a pas de budget. */
export const TEXTE_SANS_BUDGET_CALCUL = 'non calculable sans budget';
/** Chiffres de la base illisibles, absents ou contradictoires (même texte que les autres écrans : « pas disponible pour l'instant »). */
export const TEXTE_PAS_DISPONIBLE = 'Pas disponible pour l’instant';
export const TEXTE_DATES_VIDES = 'Dates non renseignées';
export const TEXTE_DATE_VIDE = 'Date non renseignée';
export const TEXTE_CODE_VIDE = 'Code non renseigné';

/**
 * Règle de Jérôme du 02/12/2026 (docs/consignes-ui.md, « – » suivi d'un ⓘ) : dans une case, une ligne de fenêtre ou une carte, la donnée manquante s'écrit « – » et le ⓘ
 * commun dit pourquoi et quoi faire. Les textes ci-dessus restent les mots du métier (tête de colonne du Kanban, fichier d'export) ; voici le texte de chaque bulle.
 */
export const BULLES_CHANTIER = Object.freeze({
  budget: 'Budget non renseigné : saisis-le dans la fiche du chantier.',
  sansBudgetCalcul: 'Non calculable sans budget : saisis le budget dans la fiche du chantier.',
  // Dans la FENÊTRE du chantier, on est déjà dans la fiche : la bulle montre le champ, juste sous le bloc des chiffres.
  budgetFenetre: 'Budget non renseigné : saisis-le dans le champ ci-dessous.',
  sansBudgetCalculFenetre: 'Non calculable sans budget : saisis le budget dans le champ ci-dessous.',
  pasDisponible: 'Pas disponible pour l’instant : les chiffres de ce chantier n’ont pas pu être lus. Réessaie plus tard.',
  date: 'Date non renseignée : saisis-la dans la fiche du chantier.',
  dates: 'Dates non renseignées : saisis-les dans la fiche du chantier.',
  code: 'Code non renseigné : saisis-le dans la fiche du chantier.',
});

/**
 * Sous le titre d'une colonne : « 2 chantiers · 12 500,00 € HT », « 1 chantier · budget non renseigné » quand aucun de ses chantiers n'a de budget (règle du
 * 01/12/2026 : plus de « — » muet), « 0 chantier » pour une colonne vide (comme les autres Kanban). Jamais un chiffre écrit à la main.
 */
export const texteTeteColonne = (nombre, total) => `${nombre} chantier${nombre > 1 ? 's' : ''}${nombre === 0 ? '' : ` · ${total === null ? TEXTE_SANS_BUDGET.toLowerCase() : `${euros(total)} HT`}`}`;

/** Couleur du trait de chaque colonne : une variable CSS existante des jetons, jamais une couleur écrite en dur. */
export const COULEUR_STATUT_CHANTIER = {
  en_preparation: 'var(--texte2)', en_cours: 'var(--succes)', termine: 'var(--texte2)', suspendu: 'var(--attention)',
};

// ---------------------------------------------------------------- filtres, recherche

// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne du tableau se filtre selon son type, dans la fenêtre « Filtres », un groupe par colonne,
// dans l'ordre des colonnes : Code (contient), Chantier (contient, puis Client : contient, le filtre d'avant gardé), Statut (valeurs), Budget HT (de … à …),
// Part du budget (de … à …, en %), Début et Fin prévue (du … au …). Les mêmes critères servent au Kanban, à la Liste et aux Archives.
export const CRITERES_CHANTIERS_VIDES = {
  recherche: '', statuts: [], client: '', favoris: '',
  code: '', nom: '', budgetDe: '', budgetA: '', partDe: '', partA: '', debutDu: '', debutAu: '', finDu: '', finAu: '',
};

const plein = (v) => typeof v === 'string' && v.trim() !== '';

/** Nombre saisi dans un filtre « de … à … » (« 100 », « 100,50 », « 1 000 ») ou null s'il ne se lit pas. */
export function nombreSaisi(texte) {
  if (!plein(texte)) return null;
  const n = Number(String(texte).replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const BORNES_NOMBRE = ['budgetDe', 'budgetA', 'partDe', 'partA'];
const BORNES_DATE = ['debutDu', 'debutAu', 'finDu', 'finAu'];

/** Nombre de filtres actifs de la fenêtre « Filtres » (la recherche a son propre champ). Un critère absent (ancienne forme) compte pour rien. */
export const nombreFiltresChantiers = (c) => (c.statuts?.length ?? 0) + [c.client, c.code, c.nom].filter((v) => normaliser(v) !== '').length
  + (c.favoris === 'oui' ? 1 : 0) + BORNES_NOMBRE.filter((k) => nombreSaisi(c[k]) !== null).length + BORNES_DATE.filter((k) => plein(c[k])).length;
export const criteresChantiersActifs = (c) => nombreFiltresChantiers(c) > 0 || normaliser(c.recherche) !== '';

/** Vrai quand `v` (nombre, ou date AAAA-MM-JJ en texte) est dans les bornes saisies (comprises) ; une valeur absente ne passe pas une borne posée. */
function dansBornes(v, de, a, nombre) {
  const bas = nombre ? nombreSaisi(de) : (plein(de) ? de : null);
  const haut = nombre ? nombreSaisi(a) : (plein(a) ? a : null);
  if (bas === null && haut === null) return true;
  if (v === null || v === undefined || v === '') return false;
  return (bas === null || v >= bas) && (haut === null || v <= haut);
}

/**
 * Recherche (nom, code, client, adresse ; sans casse ni accents, tous les mots), puis un filtre par colonne. Client : texte libre (un chantier sans client ne passe plus
 * dès qu'il est rempli). `contexte.part(chantier)` : la part du budget consommée (nombre, lue dans la vue des chiffres) ou null ; sans elle, aucun chantier ne passe
 * un filtre « Part du budget ».
 */
export function filtrerChantiers(chantiers, c, contexte = {}) {
  const code = normaliser(c.code);
  return chantiers.filter((x) => {
    if (code && !normaliser(x.code ?? '').includes(code)) return false;
    if (!correspondSaisie(c.nom, [libelleChantier(x)], { phrase: true })) return false;
    if (!correspondSaisie(c.client, [x.client], { phrase: true })) return false;
    if ((c.statuts?.length ?? 0) > 0 && !c.statuts.includes(x.statut)) return false;
    if (!dansBornes(aUnBudget(x) ? x.budget_ht : null, c.budgetDe, c.budgetA, true)) return false;
    if (!dansBornes(contexte.part?.(x) ?? null, c.partDe, c.partA, true)) return false;
    if (!dansBornes(x.date_debut || null, c.debutDu, c.debutAu, false)) return false;
    if (!dansBornes(x.date_fin_prevue || null, c.finDu, c.finAu, false)) return false;
    return correspondSaisie(c.recherche, [x.nom, exact(x.code), x.client, x.adresse]);
  });
}

/** Colonne du tableau → vrai quand un filtre est posé sur elle (l'entonnoir de l'en-tête est alors en couleur). */
export function colonneFiltreeChantier(c, colonne) {
  switch (colonne) {
    case 'code': return normaliser(c.code) !== '';
    case 'nom': return normaliser(c.nom) !== '' || normaliser(c.client) !== '';
    case 'statut': return (c.statuts?.length ?? 0) > 0;
    case 'budget': return nombreSaisi(c.budgetDe) !== null || nombreSaisi(c.budgetA) !== null;
    case 'part': return nombreSaisi(c.partDe) !== null || nombreSaisi(c.partA) !== null;
    case 'debut': return plein(c.debutDu) || plein(c.debutAu);
    case 'fin': return plein(c.finDu) || plein(c.finAu);
    default: return false;
  }
}

const nombreFr = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

/** Pastilles des filtres actifs, sous la barre, dans l'ordre des colonnes. */
export function pastillesChantiers(c) {
  const p = pastilleMesFavoris(c);
  if (plein(c.code)) p.push({ cle: 'code', valeur: c.code, libelle: `Code contient « ${c.code.trim()} »` });
  if (plein(c.nom)) p.push({ cle: 'nom', valeur: c.nom, libelle: `Chantier contient « ${c.nom.trim()} »` });
  if (plein(c.client)) p.push({ cle: 'client', valeur: c.client, libelle: `Client : ${c.client.trim()}` });
  for (const s of c.statuts ?? []) p.push({ cle: 'statut', valeur: s, libelle: `Statut : ${libelleStatutChantier(s)}` });
  if (nombreSaisi(c.budgetDe) !== null) p.push({ cle: 'budgetDe', valeur: c.budgetDe, libelle: `Budget à partir de ${euros(nombreSaisi(c.budgetDe))}` });
  if (nombreSaisi(c.budgetA) !== null) p.push({ cle: 'budgetA', valeur: c.budgetA, libelle: `Budget jusqu’à ${euros(nombreSaisi(c.budgetA))}` });
  if (nombreSaisi(c.partDe) !== null) p.push({ cle: 'partDe', valeur: c.partDe, libelle: `Part du budget à partir de ${nombreFr(nombreSaisi(c.partDe))} %` });
  if (nombreSaisi(c.partA) !== null) p.push({ cle: 'partA', valeur: c.partA, libelle: `Part du budget jusqu’à ${nombreFr(nombreSaisi(c.partA))} %` });
  if (plein(c.debutDu)) p.push({ cle: 'debutDu', valeur: c.debutDu, libelle: `Début depuis le ${dateFr(c.debutDu)}` });
  if (plein(c.debutAu)) p.push({ cle: 'debutAu', valeur: c.debutAu, libelle: `Début jusqu’au ${dateFr(c.debutAu)}` });
  if (plein(c.finDu)) p.push({ cle: 'finDu', valeur: c.finDu, libelle: `Fin prévue depuis le ${dateFr(c.finDu)}` });
  if (plein(c.finAu)) p.push({ cle: 'finAu', valeur: c.finAu, libelle: `Fin prévue jusqu’au ${dateFr(c.finAu)}` });
  return p;
}
export function retirerCritereChantier(c, p) {
  if (p.cle === 'statut') return { ...c, statuts: (c.statuts ?? []).filter((s) => s !== p.valeur) };
  return { ...c, [p.cle]: '' };
}

// ---------------------------------------------------------------- tri

export const CRITERES_TRI_CHANTIERS = [
  { id: 'nom', libelle: 'Nom', sens: 'asc' },
  { id: 'code', libelle: 'Code', sens: 'asc' },
  { id: 'statut', libelle: 'Statut', sens: 'asc' },
  { id: 'budget', libelle: 'Budget', sens: 'desc' },
  { id: 'debut', libelle: 'Début', sens: 'asc' },
  { id: 'fin', libelle: 'Fin prévue', sens: 'asc' },
  // A39 : critère de colonne seulement (absent du menu « Trier par », sauf quand il est le critère courant).
  { id: 'part', libelle: 'Part du budget', sens: 'desc', menu: false },
];
/** Ordre par défaut de l'écran : nom croissant. */
export const TRI_CHANTIERS_DEFAUT = { critere: 'nom', sens: 'asc' };

/** Relit le tri mémorisé « critere:sens » ; tout ce qui est inconnu redonne le tri par défaut. */
export function lireTriChantiers(texte) {
  const [critere, sens] = String(texte ?? '').split(':');
  return CRITERES_TRI_CHANTIERS.some((c) => c.id === critere) && (sens === 'asc' || sens === 'desc') ? { critere, sens } : { ...TRI_CHANTIERS_DEFAUT };
}

/** Clic sur l'en-tête d'une colonne : le même critère inverse le sens ; un autre critère prend son sens de départ. */
export function triApresClicColonneChantier(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere, sens: CRITERES_TRI_CHANTIERS.find((c) => c.id === critere)?.sens ?? 'asc' };
}

/**
 * Tri stable. « Statut » suit l'ordre de `STATUTS_CHANTIER` (pas l'alphabet) ; le code se compare avec ses nombres (CH-2 avant CH-10). Une valeur vide (code, budget à 0,
 * date, part du budget inconnue) est rangée en dernier dans les deux sens. `contexte.part(chantier)` : pour trier la colonne « Part du budget ».
 */
export function trierChantiers(chantiers, tri, contexte = {}) {
  const signe = tri.sens === 'asc' ? 1 : -1;
  const cle = (c) => {
    switch (tri.critere) {
      case 'code': return c.code?.trim() ? normaliser(c.code) : null;
      case 'statut': return STATUTS_CHANTIER.findIndex((s) => s.id === c.statut);
      case 'budget': return aUnBudget(c) ? c.budget_ht : null;
      case 'debut': return c.date_debut || null;
      case 'fin': return c.date_fin_prevue || null;
      case 'part': { const p = contexte.part?.(c); return typeof p === 'number' && Number.isFinite(p) ? p : null; }
      default: return normaliser(c.nom);
    }
  };
  return chantiers
    .map((c, i) => ({ c, i, k: cle(c) }))
    .sort((a, b) => {
      if (a.k === null && b.k === null) return a.i - b.i;
      if (a.k === null) return 1;
      if (b.k === null) return -1;
      const r = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k).localeCompare(String(b.k), 'fr', { numeric: true });
      return r !== 0 ? r * signe : a.i - b.i;
    })
    .map((x) => x.c);
}

// ---------------------------------------------------------------- compteur et actions

/** « 13 chantiers », « 2 chantiers archivés » ; avec un filtre qui en cache : « 2 sur 13 chantiers ». `total` = chantiers de la vue, `visibles` = après filtres. */
export function texteCompteurChantiers(total, visibles, archives) {
  const partiel = visibles !== total ? `${visibles} sur ` : '';
  return `${partiel}${total} chantier${total > 1 ? 's' : ''}${archives ? ` archivé${total > 1 ? 's' : ''}` : ''}`;
}

/** Entrées du menu « … » : Modifier + Archiver, ou Désarchiver seul pour un chantier archivé (un archivé ne se modifie pas). */
export const actionsChantier = (c) => (estArchive(c) ? ['desarchiver'] : ['modifier', 'archiver']);
export const LIBELLE_ACTION_CHANTIER = { modifier: 'Modifier', archiver: 'Archiver', desarchiver: 'Désarchiver' };

// ---------------------------------------------------------------- archivage : confirmation, puis « Annuler » 8 s

export const DUREE_ANNULATION = 8000;
export const DUREE_MESSAGE = 4000;
export const MESSAGE_ERREUR_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';
export const MESSAGE_REMIS = 'Remis en place';

export const textesArchivage = (nom) => ({
  titre: 'Archiver ce chantier ?',
  message: `${nom ? `« ${nom} » ira` : 'Il ira'} dans les archives. Tu pourras le désarchiver quand tu veux.`,
  libelleOk: 'Archiver',
  fait: 'Chantier archivé',
  desarchive: 'Chantier désarchivé',
});

const messageDe = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT);

/** Archive (après la confirmation, faite par l'écran). Le message du serveur est renvoyé tel quel en cas de refus. L'écran est relu dans tous les cas. */
export async function archiverPuisRelire(faire, relire) {
  let res = { ok: true, annulable: true };
  try { await faire(); } catch (e) { res = { ok: false, message: messageDe(e) }; }
  await relire();
  return res;
}

/** « Annuler » pendant les 8 secondes : remet le chantier tel qu'il était (désarchivage existant). */
export async function annulerArchivage(defaire, relire) {
  try { await defaire(); } catch (e) { return { ok: false, message: `Impossible d’annuler : ${messageDe(e)}` }; }
  await relire();
  return { ok: true };
}

// ---------------------------------------------------------------- chiffres du budget (vue de la base : budget, accepté, en attente, reste, % consommé)

/** Colonnes lues dans la vue des chiffres par chantier. */
export const COLONNES_CHIFFRES = ['chantier_id', 'budget_ht', 'budget_renseigne', 'accepte_ht', 'en_attente_ht', 'reste_ht', 'pct_budget_consomme', 'niveau'];

const NIVEAUX = { budget_non_renseigne: 'Budget non renseigné', ok: 'Dans le budget', a_surveiller: 'À surveiller (90 % ou plus)', depasse: 'Budget dépassé' };
export const libelleNiveau = (n) => NIVEAUX[n] ?? '';

/** Pourcentage du budget consommé : « 42,5 % » ; « Pas disponible pour l'instant » quand la base ne le donne pas (jamais un « — » muet, jamais « 0 % »). */
export const textePourcentage = (p) => (typeof p === 'number' && Number.isFinite(p) ? `${p.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %` : TEXTE_PAS_DISPONIBLE);

/** Index des chiffres par identifiant de chantier. Une ligne sans identifiant est ignorée. */
export function indexerChiffres(lignes) {
  const m = new Map();
  for (const l of lignes ?? []) if (l && typeof l.chantier_id === 'string') m.set(l.chantier_id, l);
  return m;
}

/**
 * Ligne de la fenêtre d'un chantier : les quatre nombres, tels que la base les donne (jamais recalculés ici), ou null s'il n'y en a pas.
 * Règle du 01/12/2026 : sans budget, chaque ligne reste et dit pourquoi (« Budget non renseigné », « non calculable sans budget ») ; un nombre que la base ne
 * donne pas : « Pas disponible pour l'instant ». Jamais un « — » muet, jamais « 0 % » non plus.
 */
export function lignesChiffres(ch) {
  if (!ch) return null;
  // `manque` : le texte de la bulle quand la valeur manque (la vue montre alors « – » et le ⓘ), sinon null ; `valeur` garde les mots d'avant (lecture à voix haute, tests).
  const nombre = (n) => typeof n === 'number' && Number.isFinite(n);
  const montant = (n) => (nombre(n) ? { valeur: euros(n), manque: null } : { valeur: TEXTE_PAS_DISPONIBLE, manque: BULLES_CHANTIER.pasDisponible });
  const sansBudget = (texte, bulle) => ({ valeur: texte, manque: bulle });
  const avecBudget = Boolean(ch.budget_renseigne);
  return [
    { id: 'budget', libelle: 'Budget HT', ...(avecBudget ? montant(ch.budget_ht) : sansBudget(TEXTE_SANS_BUDGET, BULLES_CHANTIER.budgetFenetre)) },
    { id: 'accepte', libelle: 'Compté HT', ...montant(ch.accepte_ht) },
    { id: 'attente', libelle: 'En attente HT', ...montant(ch.en_attente_ht) },
    { id: 'reste', libelle: 'Reste HT', ...(avecBudget ? montant(ch.reste_ht) : sansBudget(TEXTE_SANS_BUDGET_CALCUL, BULLES_CHANTIER.sansBudgetCalculFenetre)) },
    { id: 'pct', libelle: 'Part du budget', ...(avecBudget ? { valeur: textePourcentage(ch.pct_budget_consomme), manque: nombre(ch.pct_budget_consomme) ? null : BULLES_CHANTIER.pasDisponible } : sansBudget(TEXTE_SANS_BUDGET_CALCUL, BULLES_CHANTIER.sansBudgetCalculFenetre)) },
  ];
}

/**
 * La ligne de chiffres d'un chantier est absente alors que la lecture a réussi (cas anormal : la vue de la base a toujours une ligne par chantier) : les cinq lignes
 * restent, chacune en « – » avec la bulle « Pas disponible pour l'instant… » (règle du 02/12/2026 ; plus de phrase « Aucune facture n'est encore rattachée… », qui était fausse).
 */
export const lignesChiffresAbsentes = () => lignesChiffres({}).map((l) => ({ ...l, valeur: TEXTE_PAS_DISPONIBLE, manque: BULLES_CHANTIER.pasDisponible }));

/** Largeur de la barre de budget (0 à 100) : jamais au-delà, jamais de barre sans budget. */
export const largeurBarre = (ch) => (ch && ch.budget_renseigne && typeof ch.pct_budget_consomme === 'number' ? Math.max(0, Math.min(100, ch.pct_budget_consomme)) : null);

// ---------------------------------------------------------------- village de l'accueil (petites maisons « vue filtrée », 27/11/2026)

const ID_ELEMENT = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Les chantiers vus par le village de l'accueil : { id, nom, sousTitre, cible, automatique, archive } ; la cible ouvre l'écran sur ce seul chantier.
 * `automatique` : un chantier en cours et non archivé reçoit une petite maison sans rien faire. Un identifiant mal formé est ignoré.
 */
export function elementsVillage(chantiers) {
  return (Array.isArray(chantiers) ? chantiers : []).filter((c) => c && ID_ELEMENT.test(String(c.id ?? ''))).map((c) => ({
    id: String(c.id),
    nom: String(c.nom ?? '').trim() || String(c.id),
    sousTitre: [c.code, libelleStatutChantier(c.statut)].filter(Boolean).join(' · '),
    cible: `#/achatschantiers/liste/${c.id}`,
    automatique: c.statut === 'en_cours' && !estArchive(c),
    archive: estArchive(c),
  }));
}

/** Un seul chantier (adresse « achatschantiers/liste/<id> »), archivé ou non ; liste vide s'il n'est plus là. */
export const chantierSeul = (chantiers, id) => chantiers.filter((c) => String(c.id) === String(id));

// ---------------------------------------------------------------- ce qui vient du logiciel de chantier (221, 223)

export const BULLE_INFO_LOGICIEL = 'Cette information vient du logiciel de chantier : elle se change là-bas.';
const CHAMPS_RECUS = Object.freeze(['client', 'adresse', 'date_debut', 'date_fin_prevue']);

/** Le champ (`client`, `adresse`, `date_debut`, `date_fin_prevue`) de ce chantier vient-il de là-bas ? */
export const vientDeLaBas = (chantier, champ) => CHAMPS_RECUS.includes(champ)
  && (champ === 'client' ? typeof chantier?.recu?.client === 'string' : Boolean(chantier?.recu?.[champ])); // client reçu : '' = vide là-bas
export const BULLE_VIDE_LOGICIEL = 'Vide dans le logiciel de chantier : cela se remplit là-bas.';

/** « … à jour au 26/12 à 02:10 » (heure de Paris) sous le titre d'un chantier dont des informations viennent de là-bas ; '' sinon, ou sans date de lecture. */
export function mentionAJour(chantier) {
  if (!chantier?.a_jour_au) return '';
  const quoi = [chantier.nom_de_la_bas ? 'nom' : null, vientDeLaBas(chantier, 'client') ? 'client' : null, vientDeLaBas(chantier, 'date_debut') || vientDeLaBas(chantier, 'date_fin_prevue') ? 'dates' : null, vientDeLaBas(chantier, 'adresse') ? 'adresse' : null].filter(Boolean);
  const d = new Date(chantier.a_jour_au);
  if (!quoi.length || Number.isNaN(d.getTime())) return '';
  const fr = (options) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...options }).format(d);
  const liste = quoi.length > 1 ? `${quoi.slice(0, -1).join(', ')} et ${quoi.at(-1)}` : quoi[0];
  return `Du logiciel de chantier (${liste}) : à jour au ${fr({ day: '2-digit', month: '2-digit' })} à ${fr({ hour: '2-digit', minute: '2-digit' })}`;
}
