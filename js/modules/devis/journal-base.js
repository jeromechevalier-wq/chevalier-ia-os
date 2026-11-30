// Limite 9 du mode SQL (30/11/2026) : le journal du catalogue de la base (journal_modifications, lu par l'action lire_journal_catalogue de la porte devisBase)
// mis à la forme des lignes du Journal de Firebase, pour que l'écran Journal de la coque les montre avec les mêmes colonnes, filtres et détails.
//  - une OPÉRATION = un appel à la porte = les lignes d'un même auteur (`qui`) à la même milliseconde (`quand` = début de la transaction). Le serveur ne coupe
//    jamais ce groupe entre deux pages ; `operationId` en est dérivé (stable d'une page et d'un chargement à l'autre) ;
//  - action : insert → creer ; update → modifier, ou desactiver / reactiver quand seul `actif` change ;
//  - canal : ecran → Appli, assistant:* → MCP, migration → Migration (n8n n'écrit jamais le catalogue) ;
//  - copies avant / après traduites à la forme de Devis 0.1 (types, unités, familles) : differencesJournal montre les mêmes noms de champs qu'en Firebase.
// Fichier PUR, SANS import (aucun accès à Firebase ni au DOM) : donnees.js le charge même en mode Firebase sans rien tirer de devisbase/ ; la traduction des types
// (depuisBase de devisbase/types-base.js) arrive par le contexte. Testé sans navigateur (tests/devis-journal-base.test.js).

/** Libellés des tables du catalogue, à déclarer au Journal (declarerLibellesJournal). */
export const LIBELLES_JOURNAL_BASE = Object.freeze({
  articles_vente: ['article du catalogue', 'articles du catalogue'],
  familles_articles: ['famille d’articles', 'familles d’articles'],
  articles_vente_composants: ['composant d’ouvrage', 'composants d’ouvrage'],
  articles_vente_references: ['lien vers un article interne', 'liens vers un article interne'],
});
export const OUTIL_JOURNAL_BASE = 'Catalogue de vente (base)';
export const AVIS_JOURNAL_BASE = 'Le journal du catalogue n’a pas pu être lu : seules les autres opérations sont affichées. Clique sur « Actualiser » pour réessayer.';
/** Phrase ajoutée à l'aide du Journal en mode base (`client` : textes de ChatGPT). */
export const aideJournalBase = (client) => `Les fiches d’articles du catalogue se restaurent avec ${client ? 'ChatGPT' : 'Claude Code'} (restaurer_article_vente) ; les familles et la composition des ouvrages, pas encore.`;

/** Unités de la base → forme de 0.1 (même table que l'adaptateur : m2 → m², etc.). */
const UNITES_ECRAN = Object.freeze({ m2: 'm²', m3: 'm³', l: 'L', ens: 'ensemble' });
const uniteEcran = (u) => (typeof u === 'string' && Object.hasOwn(UNITES_ECRAN, u) ? UNITES_ECRAN[u] : u);
const nombre = (v) => {
  if (v === null || v === undefined || v === '') return v ?? null;
  const n = Number(v);
  return Number.isFinite(n) ? n : v; // une valeur inattendue est montrée brute, jamais d'erreur
};

/** Canal d'une ligne d'après son `par_ou` : { via, canal? } (via = 'ecran' | 'mcp' comme Firebase ; une autre voie garde son nom et donne son canal). */
export function viaDe(parOu) {
  const p = typeof parOu === 'string' ? parOu : '';
  if (p === 'ecran') return { via: 'ecran' };
  if (p === 'assistant' || p.startsWith('assistant:')) return { via: 'mcp' };
  if (p === 'migration') return { via: 'migration', canal: 'Migration' };
  return { via: p || 'inconnu', canal: p || 'Inconnu' };
}

/** Petite empreinte stable (FNV-1a 32 bits, hexadécimal) : l'e-mail de l'auteur n'apparaît pas en clair dans l'identifiant d'opération. */
function empreinte(texte) {
  let h = 0x811c9dc5;
  for (const c of String(texte ?? '')) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/** Identifiant d'opération : « base-<milliseconde>-<empreinte de qui> » (même auteur, même milliseconde = même appel à la porte). */
export const operationIdBase = (quand, qui) => `base-${Date.parse(quand) || 0}-${empreinte(qui)}`;

/**
 * Copie de la porte (clés en camelCase, liste blanche du serveur) → forme de 0.1. `ctx.idFamille(uuid)` : id de la famille à l'écran (famille-3…) ou l'uuid.
 * modifieLe / creeLe sont retirés (ils changent à chaque écriture et noieraient le tableau « Champ / Avant / Après »).
 */
export function copieEcran(table, copie, ctx = {}) {
  if (!copie || typeof copie !== 'object') return null;
  const idFamille = (id) => (id ? (ctx.idFamille?.(id) ?? id) : id);
  const typeEcran = (code) => ctx.typeEcran?.(code) ?? code ?? null; // un type inconnu (ancien nom, migration) est montré brut
  const { modifieLe, creeLe, ...c } = copie;
  if (table === 'articles_vente') {
    const sortie = { ...c };
    if ('unite' in c) sortie.unite = uniteEcran(c.unite);
    if ('type' in c) sortie.type = typeEcran(c.type);
    for (const k of ['prixAchat', 'tauxTva', 'marge', 'prixVenteForce']) if (k in c) sortie[k] = nombre(c[k]);
    if ('familleId' in c) sortie.familleId = idFamille(c.familleId);
    return sortie;
  }
  if (table === 'familles_articles') {
    const { cleDepart, ...f } = c;
    return { ...f, id: cleDepart || c.id, ...(c.parentId ? { parentId: idFamille(c.parentId) } : {}), ...('type' in c ? { type: typeEcran(c.type) } : {}) };
  }
  if (table === 'articles_vente_composants') {
    const { composantId, ...r } = c;
    return { ...r, ...(composantId !== undefined ? { articleId: composantId } : {}), ...('quantite' in c ? { quantite: nombre(c.quantite) } : {}) };
  }
  if (table === 'articles_vente_references') return { ...c, ...('quantiteVenteParReference' in c ? { quantiteVenteParReference: nombre(c.quantiteVenteParReference) } : {}) };
  return { ...c };
}

const egales = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Clés qui diffèrent entre deux copies (triées). */
export function clesChangees(avant, apres) {
  const a = avant ?? {};
  const b = apres ?? {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !egales(a[k], b[k])).sort();
}

/** Action à la forme de Firebase : creer, modifier, desactiver, reactiver. */
export function actionDe(ligne, avant, apres) {
  if (ligne?.action === 'insert') return 'creer';
  const cles = clesChangees(avant, apres);
  if (cles.length === 1 && cles[0] === 'actif') return apres?.actif === false ? 'desactiver' : 'reactiver';
  return 'modifier';
}

/** Ce que l'on montre comme document : le libellé d'un article, le nom d'une famille, le libellé de l'ouvrage d'un composant (connu), sinon l'identifiant. */
function docIdDe(ligne, avant, apres, ctx) {
  const copie = apres ?? avant ?? {};
  if (ligne.table === 'articles_vente') return copie.libelle || ligne.enregistrementId || '';
  if (ligne.table === 'familles_articles') return copie.nom || ligne.enregistrementId || '';
  if (ligne.table === 'articles_vente_composants') return ctx.libelleArticle?.(copie.articleComposeId) || ligne.enregistrementId || '';
  if (ligne.table === 'articles_vente_references') return ctx.libelleArticle?.(copie.articleVenteId) || ligne.enregistrementId || '';
  return ligne.enregistrementId || '';
}

/**
 * Lignes rendues par lire_journal_catalogue → lignes au format du Journal de Firebase :
 * { id, operationId, ordre, acteur, via, canal?, outil, collection, docId, action, champsModifies, date, statut, copie: { avant, apres }, source: 'base' }.
 * `ordre` : rang dans l'opération (identifiant croissant = ordre d'écriture). Une ligne mal formée (sans date) est ignorée.
 */
export function lignesJournalDepuisBase(lignes, ctx = {}) {
  const valides = (Array.isArray(lignes) ? lignes : []).filter((l) => l && /^\d+$/.test(String(l.id)) && typeof l.quand === 'string'
    && Number.isFinite(Date.parse(l.quand)) && Object.hasOwn(LIBELLES_JOURNAL_BASE, l.table));
  const compteurs = new Map();
  const rangs = new Map();
  for (const l of [...valides].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0))) {
    const op = operationIdBase(l.quand, l.qui);
    const n = (compteurs.get(op) ?? 0) + 1;
    compteurs.set(op, n);
    rangs.set(l, n);
  }
  return valides.map((l) => {
    const avant = copieEcran(l.table, l.avant, ctx);
    const apres = copieEcran(l.table, l.apres, ctx);
    return {
      id: `base-${l.id}`, operationId: operationIdBase(l.quand, l.qui), ordre: rangs.get(l), acteur: l.qui || '', ...viaDe(l.parOu), outil: OUTIL_JOURNAL_BASE,
      collection: l.table, docId: docIdDe(l, avant, apres, ctx), action: actionDe(l, avant, apres), champsModifies: l.action === 'insert' ? [] : clesChangees(avant, apres),
      date: new Date(Date.parse(l.quand)), statut: 'succes', copie: { avant: l.action === 'insert' ? null : avant, apres }, source: 'base',
    };
  });
}

/**
 * Source du Journal pour le catalogue de la base (à passer à declarerSourceJournal) : `appeler(demande)` = l'appel à la porte devisBase ;
 * `contexte()` = { idFamille, libelleArticle } du moment (lu à chaque page). Le curseur est la date rendue par la page précédente.
 */
export function sourceJournalCatalogueBase({ appeler, contexte = () => ({}) }) {
  return {
    avisErreur: AVIS_JOURNAL_BASE,
    aide: aideJournalBase,
    libelles: LIBELLES_JOURNAL_BASE,
    async lire({ curseur = null, taille = 100 } = {}) {
      const r = await appeler({ action: 'lire_journal_catalogue', limite: Math.min(Math.max(1, taille), 200), ...(curseur ? { avant: curseur } : {}) });
      if (!r || r.ok !== true || !Array.isArray(r.lignes)) throw new Error(AVIS_JOURNAL_BASE);
      return { lignes: lignesJournalDepuisBase(r.lignes, await contexte()), curseur: r.avant ?? null, fini: r.fini === true || !r.avant };
    },
  };
}
