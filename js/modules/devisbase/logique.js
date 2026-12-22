// Devis 0.2.0, écran Catalogue (PR 3a, 28/11/2026) : règles PURES, sans DOM ni Firebase, testées seules (tests/devisbase-logique.test.js).
// Mise en forme des lignes lues par la fonction devisBase (champs en camelCase : prixAchat, tauxTva, prixVenteForce, familleId, urlSource, creeLe, modifieLe, parentId),
// chemin de famille, recherche sans accents, filtres, tri, chargement complet par pages, classement des erreurs de l'appel, fichiers CSV de la sauvegarde.
// Import permis depuis Devis 0.1.0 : le fichier pur familles.js (cheminFamille, idsAvecSousFamilles), réutilisable tel quel (étude 1.7, comme le serveur de la PR 2).
// À déplacer dans un dossier commun quand Devis 0.1.0 sera retiré. Le prix de vente n'est PLUS calculé ici (PR 3b-1, règle « une porte par action » du 28/11/2026) :
// le service devisBase le rend avec chaque article (`prixVente`, `margeAppliquee`) ; l'écran et l'export l'affichent tels quels.
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { cheminFamille, idsAvecSousFamilles } from '../devis/familles.js';
import { libelleTypeBase, TYPE_COMPOSE, TYPE_TEXTE_BASE } from './types-base.js';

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

/** Article reçu → article de l'écran : nombres convertis, textes sûrs ; prix de vente et marge appliquée tels que le service les rend (null si absents). */
export function preparerArticle(brut) {
  const a = {
    id: texte(brut?.id), libelle: texte(brut?.libelle), code: texte(brut?.code), unite: texte(brut?.unite), type: texte(brut?.type),
    reference: texte(brut?.reference), marque: texte(brut?.marque), familleId: texte(brut?.familleId), urlSource: texte(brut?.urlSource),
    prixAchat: nombreOuNull(brut?.prixAchat), marge: nombreOuNull(brut?.marge), tauxTva: nombreOuNull(brut?.tauxTva), prixVenteForce: nombreOuNull(brut?.prixVenteForce),
    actif: brut?.actif !== false, creeLe: texte(brut?.creeLe), modifieLe: texte(brut?.modifieLe),
    prixVente: nombreOuNull(brut?.prixVente), margeAppliquee: nombreOuNull(brut?.margeAppliquee),
    prixReel: preparerPrixReel(brut?.prixReel), // PR 5-2 : liste blanche, sinon le badge de hausse ne paraîtrait jamais dans la liste
  };
  // Affichage seulement : « — » dans la colonne Prix d'achat d'une ligne de texte ou sans prix d'achat (aucun calcul de prix ici).
  a.sansPrix = (a.type === 'texte' || a.prixAchat === null) && a.prixVenteForce === null;
  // Ouvrage (PR 3c-2) : les nombres calculés par le service, gardés tels quels (convertis en nombres, jamais recalculés).
  if (a.type === TYPE_COMPOSE) a.composition = preparerOuvrage(brut?.composition);
  return a;
}

/** Résumé d'un ouvrage reçu (`composition` d'un article, ou `calcul` de lire_ouvrage) → { prixAchat, prixVente, margeBrute, tauxMarge, nombreComposants, alertes }. */
export function preparerOuvrage(brut) {
  const o = brut && typeof brut === 'object' ? brut : {};
  return {
    prixAchat: nombreOuNull(o.prixAchat), prixVente: nombreOuNull(o.prixVente), margeBrute: nombreOuNull(o.margeBrute), tauxMarge: nombreOuNull(o.tauxMarge),
    nombreComposants: nombreOuNull(o.nombreComposants) ?? 0, alertes: Array.isArray(o.alertes) ? o.alertes.filter((x) => typeof x === 'string' && x) : [],
  };
}
/** Prix d'achat montré (Catalogue, export) : celui calculé par le service pour un ouvrage (« déboursé sec »), sinon celui de l'article. */
export const prixAchatMontre = (a) => (a?.composition ? a.composition.prixAchat : a?.prixAchat ?? null);

/** Famille reçue → { id, nom, parentId?, type, actif, modifieLe } (forme des règles de familles.js ; `modifieLe` sert d'« attendu » aux écritures des Réglages). */
export function preparerFamille(brut) {
  return { id: texte(brut?.id), nom: texte(brut?.nom), type: texte(brut?.type), actif: brut?.actif !== false, modifieLe: texte(brut?.modifieLe), ...(brut?.parentId ? { parentId: texte(brut.parentId) } : {}) };
}

const FORMAT_EUROS = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FORMAT_POURCENT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** « 120,00 € » ; absent : « — ». */
export const euros = (n) => (typeof n === 'number' && Number.isFinite(n) ? FORMAT_EUROS.format(n) : '—');
/** « 20 % », « 12,5 % » ; absent : « — ». */
export const pourcent = (n) => (typeof n === 'number' && Number.isFinite(n) ? `${FORMAT_POURCENT.format(n)} %` : '—');
/** Marge affichée : celle que le service a appliquée ; « (défaut) » quand l'article n'en a pas à lui ; « — » si aucune (prix forcé, article sans prix). */
export const texteMarge = (a) => (a.margeAppliquee === null ? '—' : (a.marge !== null ? pourcent(a.marge) : `${pourcent(a.margeAppliquee)} (défaut)`));

/** Chemin de la famille d'un article : « Parent › Sous-famille », ou « — ». */
export const cheminDe = (familles, a) => (a.familleId ? cheminFamille(familles, a.familleId) : '') || '—';

// ---------------------------------------------------------------- recherche, filtres, tri

/** Texte comparable : sans accents ni casse, espaces réduits. */
export const cleTexte = (v) => texte(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Vrai si la recherche se trouve dans le libellé, le code, la référence ou la marque. */
export function correspond(a, recherche) {
  return [a.libelle, exact(a.code), exact(a.reference), a.marque].some((v) => correspondSaisie(recherche, [v], { phrase: true }));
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

// PR 7a : la base parle en CODES de type (type01…, compose, texte) ; le mot affiché vient de types-base.js (sans réglage : les mots d'avant).
// Ordre de l'écran inchangé (« Texte » avant « Divers »).
const ORDRE_TYPES_ECRAN = Object.freeze(['type01', 'type02', TYPE_COMPOSE, 'type03', 'type04', TYPE_TEXTE_BASE, 'type05']);
export const libelleType = (t) => libelleTypeBase(t) || texte(t);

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

export const ENTETES_ARTICLES = Object.freeze(['Libellé', 'Code', 'Famille', 'Sous-famille', 'Unité', 'Type', 'Prix d’achat HT', 'Marge', 'Prix de vente HT', 'TVA (%)', 'Référence', 'Marque', 'Adresse de la page produit', 'Actif', 'Créé le', 'Modifié le']);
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
    return [a.libelle, a.code, famille, sous, a.unite, libelleType(a.type), prixAchatMontre(a), a.marge, a.prixVente, a.tauxTva,
      a.reference, a.marque, a.urlSource, a.actif ? 'Oui' : 'Non', jourFr(a.creeLe), jourFr(a.modifieLe)];
  }));
}

/** CSV des familles : nom, famille parente (nom), type, actif. */
export function famillesCsv(familles) {
  const liste = familles ?? [];
  return construireCsv(ENTETES_FAMILLES, liste.map((f) => [f.nom, f.parentId ? (liste.find((x) => x.id === f.parentId)?.nom ?? '') : '', libelleType(f.type), f.actif ? 'Oui' : 'Non']));
}

// ---------------------------------------------------------------- familles (Réglages > Devis 0.2.0 > « Familles d'articles », PR 3b-1)

export const MESSAGE_SANS_FAMILLE = 'Ton catalogue n\'a encore aucune famille.';
export const MESSAGE_FAMILLES_POSEES = '7 familles et leurs sous-familles créées';
export const MESSAGE_LECTURE_FAMILLES = 'Les familles ne se chargent pas.';
export const MESSAGE_REFUS_INCONNU = 'La base a refusé la demande.';
export const ROUTE_SECTION_FAMILLES = 'reglages/devisbase/reglages-familles-devisbase';
/** « Type d'article » d'une nouvelle famille de premier niveau : les 7 types, puis « Aucun (non classé) » (valeur vide). */
export const OPTIONS_TYPE_FAMILLE = Object.freeze([...ORDRE_TYPES_ECRAN.map((valeur) => ({ valeur, libelle: libelleTypeBase(valeur) })), { valeur: '', libelle: 'Aucun (non classé)' }]);
/** Petit texte sous le nom d'une famille de premier niveau : « type Fourniture », ou « non classé ». */
export const texteTypeFamille = (type) => (type ? `type ${libelleType(type)}` : 'non classé');
/** Nom nettoyé (espaces réduits), comme le serveur le range. */
export const nomNettoye = (v) => texte(v).replace(/[\s\u00a0\u202f]+/g, ' ').trim();
/** Nom à envoyer pour un renommage, ou null s'il n'y a rien à envoyer (vide, ou identique au nom actuel après nettoyage des espaces). */
export function nomARenommer(saisi, actuel) {
  const n = nomNettoye(saisi);
  return n && n !== nomNettoye(actuel) ? n : null;
}
/** Familles préparées → groupes { famille, enfants } (premier niveau dans l'ordre reçu, ses sous-familles dessous). Une sous-famille sans parent connu devient un groupe. */
export function groupesFamilles(familles) {
  const liste = familles ?? [];
  const ids = new Set(liste.map((f) => f.id));
  const premiers = liste.filter((f) => !f.parentId || !ids.has(f.parentId));
  return premiers.map((famille) => ({ famille, enfants: famille.parentId ? [] : liste.filter((e) => e.parentId === famille.id) }));
}
/** Messages d'un refus du serveur, dans l'ordre nom, parent, type, général, puis les autres clés : affichés tels quels (jamais recopiés ici). */
export function messagesRefus(erreurs) {
  const e = erreurs && typeof erreurs === 'object' ? erreurs : {};
  const ordre = ['nom', 'parentId', 'type', 'general'];
  const cles = [...ordre.filter((k) => k in e), ...Object.keys(e).filter((k) => !ordre.includes(k))];
  const messages = cles.map((k) => e[k]).filter((m) => typeof m === 'string' && m.trim());
  return messages.length ? messages.join(' ') : MESSAGE_REFUS_INCONNU;
}

// ---------------------------------------------------------------- prix d'achat réels (PR 5-2)
// Le service devisBase calcule TOUT (dernier prix par unité de vente, écart avec la fiche, hausse sur 6 mois, alerte) : ici, seulement la mise en forme.
// Aucune comparaison à un seuil : le badge paraît quand le service rend `alerte: true`, jamais autrement.

export const MESSAGE_LECTURE_PRIX_REELS = 'Les prix réels ne se chargent pas.';

/** `prixReel` reçu (avec chaque article, ou `resume` de lire_prix_reel) → objet de l'écran, ou null. `alerte` n'est vraie que si le service a rendu `true`. */
export function preparerPrixReel(brut) {
  if (!brut || typeof brut !== 'object') return null;
  return {
    dernierPrix: nombreOuNull(brut.dernierPrix), derniereDate: texte(brut.derniereDate), dernierFournisseur: texte(brut.dernierFournisseur),
    ecartFichePct: nombreOuNull(brut.ecartFichePct), variation6MoisPct: nombreOuNull(brut.variation6MoisPct),
    premierPrix6Mois: nombreOuNull(brut.premierPrix6Mois), premiereDate6Mois: texte(brut.premiereDate6Mois),
    nbReferences: nombreOuNull(brut.nbReferences) ?? 0, nbLignes: nombreOuNull(brut.nbLignes) ?? 0, alerte: brut.alerte === true,
  };
}

/** Pourcentage signé : « +15 % », « −10 % » (vrai signe moins), « 0 % » ; absent : « — ». Seule comparaison permise de l'écran (à 0). */
export function pourcentSigne(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n > 0) return `+${pourcent(n)}`;
  if (n < 0) return `−${pourcent(-n)}`;
  return pourcent(0);
}

/** Texte du badge : « Hausse +15 % » (la hausse sur 6 mois rendue par le service). */
export const texteBadgeHausse = (p) => `Hausse ${pourcentSigne(p?.variation6MoisPct)}`;
/** Infobulle du badge : « +15 % en 6 mois : 100,00 € le 12/06/2026, 115,00 € le 12/11/2026. » */
export const infobulleHausse = (p) => `${pourcentSigne(p?.variation6MoisPct)} en 6 mois : ${euros(p?.premierPrix6Mois)} le ${jourFr(p?.premiereDate6Mois) || '—'}, ${euros(p?.dernierPrix)} le ${jourFr(p?.derniereDate) || '—'}.`;

/** Quantité saisie (« 25 », « 25,000 », « 1 000,5 ») → nombre, sans arrondi ; illisible ou vide : null. Sert seulement à savoir si la valeur a changé. */
export function quantiteLue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = texte(v).replace(/[\s  ]/g, '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
/** Vrai si la saisie vaut la quantité enregistrée (« 25 » et « 25,000 » sont pareils) : aucun appel à faire. Une saisie illisible n'est jamais « pareille » (le service la refuse). */
export function memeQuantite(saisie, enregistree) {
  const a = quantiteLue(saisie);
  return a !== null && a === quantiteLue(enregistree);
}
/** Quantité affichée dans le champ : « 25 », « 1,44 » (sans zéros inutiles). */
export const texteQuantite = (n) => (typeof n === 'number' && Number.isFinite(n) ? String(n).replace('.', ',') : '');

// Export des liens (Réglages > Devis 0.2.0 > « Sauvegarde du catalogue », 3e bouton). Lecture par pages de 500, 10 appels au plus (même plafond que le catalogue).
export const TAILLE_PAGE_LIENS = 500;
export const nomFichierLiens = (maintenant) => `catalogue-liens-${jourFichier(maintenant)}.csv`;
export const ENTETES_LIENS = Object.freeze(['Article', 'Code de l’article', 'Article interne', 'Unité de l’article interne', 'Quantité', 'Dernier prix HT', 'Date du dernier prix']);

/** Tous les liens actifs par `lirePage(limite, decalage)` (injecté : donnees.js, ou une fausse dans les tests). Rend { liens, incomplet }. */
export async function chargerLiens(lirePage) {
  const liens = [];
  let decalage = 0;
  let total = 0;
  let appels = 0;
  while (appels < MAX_APPELS) {
    const r = await lirePage(TAILLE_PAGE_LIENS, decalage);
    appels += 1;
    if (r?.ok !== true || !Array.isArray(r.liens)) throw new ErreurReponse();
    total = Number.isInteger(r.total) ? r.total : 0;
    if (!r.liens.length) break;
    liens.push(...r.liens.filter((l) => l && typeof l === 'object'));
    decalage += r.liens.length;
    if (decalage >= total) break;
  }
  return { liens, incomplet: appels >= MAX_APPELS && decalage < total };
}

/** CSV des liens : une ligne par lien actif, jamais d'identifiant. La quantité garde ses décimales (« 1,44 », « 0,333333 »). */
export function liensCsv(liens) {
  return construireCsv(ENTETES_LIENS, (liens ?? []).map((l) => [texte(l.article), texte(l.codeArticle), texte(l.articleInterne), texte(l.uniteReference),
    texteQuantite(nombreOuNull(l.quantite)), nombreOuNull(l.dernierPrix), jourFr(l.derniereDate)]));
}
