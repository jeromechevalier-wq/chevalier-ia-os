// Devis 0.2.0, écran Catalogue (PR 3a, 28/11/2026) : règles PURES, sans DOM ni Firebase, testées seules (tests/devisbase-logique.test.js).
// Mise en forme des lignes lues par la fonction devisBase (champs en camelCase : prixAchat, tauxTva, prixVenteForce, familleId, urlSource, creeLe, modifieLe, parentId),
// chemin de famille, recherche sans accents, filtres, tri, chargement complet par pages, classement des erreurs de l'appel, fichiers CSV de la sauvegarde.
// Imports permis depuis Devis 0.1.0 : les deux fichiers purs ouvrages.js (prixVenteArticle) et familles.js (cheminFamille, idsAvecSousFamilles), réutilisables tels quels
// (étude 1.7, comme le serveur de la PR 2). À déplacer dans un dossier commun quand Devis 0.1.0 sera retiré.
import { prixVenteArticle } from '../devis/ouvrages.js';
import { cheminFamille, idsAvecSousFamilles } from '../devis/familles.js';

// ---------------------------------------------------------------- messages connus du serveur (recopiés : le navigateur n'importe pas functions/ ; un test vérifie l'égalité)

export const MESSAGE_ETEINT = 'Devis 0.2.0 n\'est pas allumé dans cet espace.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLE = 'Le catalogue n\'est pas encore installé dans la base.';

// Messages de l'écran (table du point 5 du brief, corrigée par la relecture).
export const MESSAGE_SESSION = 'Ta session a expiré : reconnecte-toi.';
export const MESSAGE_ACCES = 'Ton accès à la base n\'est pas à jour.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_NON_BRANCHE = 'Le catalogue n\'est pas encore branché sur cet espace.';
export const MESSAGE_LECTURE = 'Le catalogue ne se charge pas.';
export const MESSAGE_INCOMPLET = 'Le catalogue a plus de 5 000 articles : la liste est incomplète.';

export const MESSAGE_VIDE = 'Ton catalogue est vide pour l\'instant.';
export const MESSAGE_AUCUN = 'Aucun article ne correspond à ta recherche.';
export const MESSAGE_ARCHIVES_VIDES = 'Aucun article désactivé.';

// ---------------------------------------------------------------- chargement

export const ACTIONS_LUES = Object.freeze(['lister_articles', 'lister_familles']);
export const TAILLE_PAGE = 500; // LIMITE_ARTICLES du service
export const PLAFOND_ARTICLES = 5000; // Décision prise seul (nuit) : 10 appels au plus
export const MAX_APPELS = PLAFOND_ARTICLES / TAILLE_PAGE;

/** Réponse inattendue du serveur (`ok` absent ou faux, forme fausse) : jamais son contenu à l'écran. */
export class ErreurReponse extends Error {
  constructor() { super(MESSAGE_LECTURE); this.name = 'ErreurReponse'; this.code = 'reponse'; }
}

/**
 * Charge tout le catalogue par l'appel `lire(demande)` (injecté : la fonction devisBase, ou une fausse dans les tests) :
 * `lister_familles` une fois, puis `lister_articles` (actifs ET désactivés) par pages de 500 jusqu'au total, 10 appels au plus.
 * S'arrête aussi sur une page vide (le total peut changer entre deux appels) ; dédoublonne par identifiant.
 * Rend { familles, articles, incomplet }.
 */
export async function chargerCatalogue(lire) {
  const rf = await lire({ action: 'lister_familles' });
  if (rf?.ok !== true || !Array.isArray(rf.familles)) throw new ErreurReponse();
  const articles = [];
  const vus = new Set();
  let decalage = 0;
  let total = 0;
  let appels = 0;
  while (appels < MAX_APPELS) {
    const r = await lire({ action: 'lister_articles', actif: 'tous', limite: TAILLE_PAGE, decalage });
    appels += 1;
    if (r?.ok !== true || !Array.isArray(r.articles)) throw new ErreurReponse();
    total = Number.isInteger(r.total) ? r.total : 0;
    if (!r.articles.length) break;
    for (const a of r.articles) {
      if (!a || typeof a !== 'object' || vus.has(a.id)) continue;
      vus.add(a.id);
      articles.push(a);
    }
    decalage += r.articles.length;
    if (decalage >= total) break;
  }
  const incomplet = appels >= MAX_APPELS && decalage < total;
  return { familles: rf.familles.filter((f) => f && typeof f === 'object'), articles, incomplet };
}

// ---------------------------------------------------------------- erreurs de l'appel

const MESSAGES_PRECONDITION = [MESSAGE_PAS_BRANCHEE, MESSAGE_PAS_INSTALLE];

/**
 * Erreur de l'appel → { message, bouton } ; `bouton` = 'reessayer', 'reverifier' ou null. Seuls des messages connus sont montrés, jamais un texte technique.
 * Classement par le CODE d'abord (le SDK préfixe « functions/ »).
 */
export function classerErreurAppel(e) {
  const code = String(e?.code ?? '').replace(/^functions\//, '');
  const message = typeof e?.message === 'string' ? e.message.replace(/\s*\[\d{3}\]$/, '') : ''; // le SDK ajoute « [403] » (statut HTTP) à la fin du message du serveur
  if (code === 'unauthenticated') return { message: MESSAGE_SESSION, bouton: 'reessayer' };
  if (code === 'permission-denied') return message === MESSAGE_ETEINT ? { message: MESSAGE_ETEINT, bouton: null } : { message: MESSAGE_ACCES, bouton: 'reverifier' };
  if (code === 'failed-precondition') return { message: MESSAGES_PRECONDITION.includes(message) ? message : MESSAGE_LECTURE, bouton: 'reessayer' };
  if (code === 'unavailable') return { message: MESSAGE_SOUCI, bouton: 'reessayer' };
  // Décision prise seul (nuit) : `internal` est rangé avec la fonction absente, comme le fait le Pilotage quand la fonction n'est pas déployée.
  if (code === 'not-found' || code === 'unimplemented' || code === 'internal') return { message: MESSAGE_NON_BRANCHE, bouton: 'reessayer' };
  return { message: MESSAGE_LECTURE, bouton: 'reessayer' };
}

// ---------------------------------------------------------------- nombres et mise en forme

/** Nombre reçu (nombre ou chaîne « 20.00 » de PostgreSQL) → nombre, sinon null (vide, null, non numérique). */
export function nombreOuNull(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}

const texte = (v) => (typeof v === 'string' ? v : (v === null || v === undefined ? '' : String(v)));

/** Article reçu → article de l'écran : nombres convertis, textes sûrs, prix de vente calculé (null si impossible). */
export function preparerArticle(brut) {
  const a = {
    id: texte(brut?.id), libelle: texte(brut?.libelle), code: texte(brut?.code), unite: texte(brut?.unite), type: texte(brut?.type),
    reference: texte(brut?.reference), marque: texte(brut?.marque), familleId: texte(brut?.familleId), urlSource: texte(brut?.urlSource),
    prixAchat: nombreOuNull(brut?.prixAchat), marge: nombreOuNull(brut?.marge), tauxTva: nombreOuNull(brut?.tauxTva), prixVenteForce: nombreOuNull(brut?.prixVenteForce),
    actif: brut?.actif !== false, creeLe: texte(brut?.creeLe), modifieLe: texte(brut?.modifieLe),
  };
  // Décision prise seul (nuit) : prix de vente = prixVenteForce s'il est un nombre, sinon le prix d'achat et la marge (marge vide = 20 % en majoration, le défaut de Devis).
  const sansPrix = a.type === 'texte' || a.prixAchat === null;
  a.prixVente = a.prixVenteForce !== null ? a.prixVenteForce : (sansPrix ? null : prixVenteArticle({ prixAchat: a.prixAchat, marge: a.marge }, null));
  a.sansPrix = sansPrix && a.prixVenteForce === null;
  return a;
}

/** Famille reçue → { id, nom, parentId?, type, actif } (forme des règles de familles.js). */
export function preparerFamille(brut) {
  return { id: texte(brut?.id), nom: texte(brut?.nom), type: texte(brut?.type), actif: brut?.actif !== false, ...(brut?.parentId ? { parentId: texte(brut.parentId) } : {}) };
}

const FORMAT_EUROS = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FORMAT_POURCENT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** « 120,00 € » ; absent : « — ». */
export const euros = (n) => (typeof n === 'number' && Number.isFinite(n) ? FORMAT_EUROS.format(n) : '—');
/** « 20 % », « 12,5 % » ; absent : « — ». */
export const pourcent = (n) => (typeof n === 'number' && Number.isFinite(n) ? `${FORMAT_POURCENT.format(n)} %` : '—');
/** Marge affichée : la sienne, sinon « 20 % (défaut) » ; « — » pour un article sans prix. */
export const texteMarge = (a) => (a.sansPrix || a.prixVenteForce !== null ? '—' : (a.marge !== null ? pourcent(a.marge) : '20 % (défaut)'));

/** Chemin de la famille d'un article : « Parent › Sous-famille », ou « — ». */
export const cheminDe = (familles, a) => (a.familleId ? cheminFamille(familles, a.familleId) : '') || '—';

// ---------------------------------------------------------------- recherche, filtres, tri

/** Texte comparable : sans accents ni casse, espaces réduits. */
export const cleTexte = (v) => texte(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Vrai si la recherche se trouve dans le libellé, le code, la référence ou la marque. */
export function correspond(a, recherche) {
  const r = cleTexte(recherche);
  if (!r) return true;
  return [a.libelle, a.code, a.reference, a.marque].some((v) => cleTexte(v).includes(r));
}

export const VUES = Object.freeze([['liste', 'Liste', 'list'], ['archives', 'Archives', 'archive']]);
export const CRITERES_TRI = Object.freeze([
  { id: 'libelle', libelle: 'Libellé', sens: 'asc' },
  { id: 'prixVente', libelle: 'Prix de vente', sens: 'desc' },
  { id: 'modifieLe', libelle: 'Dernière modification', sens: 'desc' },
]);
export const TRI_PAR_DEFAUT = Object.freeze({ critere: 'libelle', sens: 'asc' });
export const SANS_FAMILLE = 'sans_famille';

/** Identifiants de familles retenus par le filtre (une famille de premier niveau compte ses sous-familles ; « sans famille » = ''). */
export const famillesRetenues = (familles, cochees) => new Set((cochees ?? []).flatMap((id) => (id === SANS_FAMILLE ? [''] : idsAvecSousFamilles(familles, id))));

/** Lignes de la vue : `vue` (liste = actifs, archives = désactivés), recherche, familles cochées (« ou » entre elles). */
export function filtrerArticles(articles, familles, { vue = 'liste', recherche = '', cochees = [] } = {}) {
  const retenues = cochees.length ? famillesRetenues(familles, cochees) : null;
  return (articles ?? []).filter((a) => (vue === 'archives' ? a.actif === false : a.actif !== false)
    && correspond(a, recherche) && (!retenues || retenues.has(a.familleId || '')));
}

const comparerTexte = (x, y) => x.localeCompare(y, 'fr', { sensitivity: 'base', numeric: true });

/** Tri : libellé (ordre alphabétique), prix de vente, dernière modification ; les valeurs absentes vont toujours à la fin ; à égalité, le libellé. */
export function trierArticles(articles, { critere, sens } = TRI_PAR_DEFAUT) {
  const signe = sens === 'desc' ? -1 : 1;
  const valeur = (a) => (critere === 'prixVente' ? a.prixVente : (critere === 'modifieLe' ? (Date.parse(a.modifieLe) || null) : null));
  return [...(articles ?? [])].sort((a, b) => {
    if (critere === 'prixVente' || critere === 'modifieLe') {
      const va = valeur(a);
      const vb = valeur(b);
      if (va === null && vb !== null) return 1;
      if (vb === null && va !== null) return -1;
      if (va !== null && vb !== null && va !== vb) return (va - vb) * signe;
      return comparerTexte(a.libelle, b.libelle);
    }
    return comparerTexte(a.libelle, b.libelle) * signe || comparerTexte(a.id, b.id);
  });
}

/** Options du groupe « Famille » (fenêtre commune « Filtres », en arbre) ; liste vide = pas de groupe. « Sans famille » à la fin si un article n'en a pas. */
export function optionsFamilles(familles, articles) {
  const liste = familles ?? [];
  if (!liste.length) return [];
  const premiers = liste.filter((f) => !f.parentId);
  const options = premiers.flatMap((f) => {
    const enfants = liste.filter((e) => e.parentId === f.id);
    const notes = [...(enfants.length ? ['inclut ses sous-familles'] : []), ...(f.actif === false ? ['désactivée'] : [])];
    return [
      { valeur: f.id, libelle: f.nom || '—', niveau: 0, ...(notes.length ? { note: notes.join(' · ') } : {}) },
      ...enfants.map((e) => ({ valeur: e.id, libelle: e.actif === false ? `${e.nom} (désactivée)` : (e.nom || '—'), niveau: 1, parent: f.id })),
    ];
  });
  return (articles ?? []).some((a) => !a.familleId) ? [...options, { valeur: SANS_FAMILLE, libelle: 'Sans famille', niveau: 0 }] : options;
}

/** Compteur de la ligne du haut : « 3 articles », « 1 article désactivé ». */
export function texteCompteur(n, vue) {
  const pluriel = n > 1;
  return vue === 'archives' ? `${n} ${pluriel ? 'articles désactivés' : 'article désactivé'}` : `${n} ${pluriel ? 'articles' : 'article'}`;
}

// ---------------------------------------------------------------- export CSV (tableur français)

export const BOM = '﻿';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';
/** Une cellule qui commence par =, +, -, @, une tabulation ou un retour chariot serait lue comme une formule : on la fait précéder d'une apostrophe. */
export const protegerFormule = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
/** Guillemets (doublés à l'intérieur) si la valeur contient « ; », un guillemet ou un saut de ligne. */
export const echapper = (t) => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
export function celluleCsv(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? c.toFixed(2).replace('.', ',') : ''; // deux décimales, virgule, pas d'espace de milliers
  return echapper(protegerFormule(String(c)));
}
export const construireCsv = (entetes, lignes) => BOM + [entetes, ...lignes].map((l) => l.map(celluleCsv).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;

const LIBELLES_TYPE = Object.freeze({ fourniture: 'Fourniture', main_oeuvre: 'Main d’œuvre', ouvrage: 'Ouvrage', sous_traitance: 'Sous-traitance', materiel: 'Matériel', texte: 'Texte', divers: 'Divers' });
export const libelleType = (t) => LIBELLES_TYPE[t] ?? texte(t);

const FORMAT_JOUR = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
/** Date ISO → « JJ/MM/AAAA » (heure de Paris) ; vide si illisible. */
export function jourFr(v) {
  const t = Date.parse(texte(v));
  return Number.isFinite(t) ? FORMAT_JOUR.format(new Date(t)) : '';
}
/** Jour du nom de fichier « AAAA-MM-JJ » (heure de Paris). */
export const jourFichier = (maintenant = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
export const nomFichierArticles = (maintenant) => `catalogue-articles-${jourFichier(maintenant)}.csv`;
export const nomFichierFamilles = (maintenant) => `catalogue-familles-${jourFichier(maintenant)}.csv`;

export const ENTETES_ARTICLES = Object.freeze(['Libellé', 'Code', 'Famille', 'Sous-famille', 'Unité', 'Type', 'Prix d’achat HT', 'Marge (%)', 'Prix de vente HT', 'TVA (%)', 'Référence', 'Marque', 'Adresse de la page produit', 'Actif', 'Créé le', 'Modifié le']);
export const ENTETES_FAMILLES = Object.freeze(['Nom', 'Famille parente', 'Type', 'Actif']);

/** Famille et sous-famille d'un article (noms), pour deux colonnes. */
function famillesDe(familles, id) {
  const f = (familles ?? []).find((x) => x.id === id);
  if (!f) return ['', ''];
  const parent = f.parentId ? familles.find((x) => x.id === f.parentId) : null;
  return parent ? [parent.nom, f.nom] : [f.nom, ''];
}

/** CSV des articles (actifs et désactivés) : jamais d'identifiant interne. `articles` = articles préparés (preparerArticle). */
export function articlesCsv(articles, familles) {
  return construireCsv(ENTETES_ARTICLES, (articles ?? []).map((a) => {
    const [famille, sous] = famillesDe(familles, a.familleId);
    return [a.libelle, a.code, famille, sous, a.unite, libelleType(a.type), a.prixAchat, a.marge, a.prixVente, a.tauxTva,
      a.reference, a.marque, a.urlSource, a.actif ? 'Oui' : 'Non', jourFr(a.creeLe), jourFr(a.modifieLe)];
  }));
}

/** CSV des familles : nom, famille parente (nom), type, actif. */
export function famillesCsv(familles) {
  const liste = familles ?? [];
  return construireCsv(ENTETES_FAMILLES, liste.map((f) => [f.nom, f.parentId ? (liste.find((x) => x.id === f.parentId)?.nom ?? '') : '', libelleType(f.type), f.actif ? 'Oui' : 'Non']));
}
