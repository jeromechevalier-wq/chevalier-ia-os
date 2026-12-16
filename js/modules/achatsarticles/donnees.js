// Lecture des données du module Articles : LECTURE SEULE, par la couche d'accès à la base (js/os/acces-base.js, `clientBase().lire`).
// Colonnes nommées (jamais d'étoile), tri obligatoire dès la 2e page, plafond de 20 pages DIT à l'écran (`tronque`). Aucune écriture ici : tout passe par actions.js.
//
// La couche de lecture de l'OS ne sait pas joindre deux tables (pas de relation imbriquée) : les articles et les fournisseurs, puis les lignes et leurs factures,
// sont lus séparément et reliés ici, en JavaScript. Le résultat a la même forme que celui du code d'origine (voir la tête de logique.js).
import { TEXTE_ERREUR_LECTURE } from './logique.js';
import { villesParArticle } from './association.js';
import { compterSuggestionsDe } from './compteur-menu.js';
import { lirePeriodeAchats } from '../achatscommun/periode-base.js';
import { attendreNomsCourts, dictionnaireDe, invaliderNomsCourts } from '../achatscommun/noms-courts.js';

/** Tables et colonnes lues (noms de la base). */
export const COLONNES = Object.freeze({
  articles_fournisseur: ['id', 'fournisseur_id', 'reference', 'designation', 'unite', 'created_at'],
  fournisseurs: ['id', 'nom'],
  articles_reference: ['id', 'nom', 'unite_reference', 'actif'],
  rapprochements_articles: ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'],
  lignes_facture: ['id', 'article_fournisseur_id', 'quantite', 'montant_ht', 'facture_id'],
  factures: ['id', 'statut', 'type_document', 'date_facture', 'created_at'],
  v_td_prix_lignes: ['ligne_id', 'article_fournisseur_id', 'nom_agence', 'ville'],
  // A75 : « Poids € » (Pareto des achats en euros sur la période de l'espace : 12 mois en 035, 12 ou 24 mois depuis 044 ; noms de colonnes gardés). Lecture DE SECOURS : sans la vue (base Supabase, ou 035 pas encore installée),
  // l'écran charge quand même et dit « — ».
  v_td_articles_poids: ['article_fournisseur_id', 'achete_ht_12_mois', 'nb_factures_12_mois', 'poids'],
  // 040 : les paires refusées en cours (pastille « Refusé par … », « Autoriser l’IA à le reproposer »). Lecture DE SECOURS : sans la vue (base Supabase, ou 040 pas encore
  // installée), l'écran charge quand même, sans pastille ni bouton.
  v_refus_rapprochements: ['article_fournisseur_id', 'article_reference_id', 'refuse_par', 'refuse_le', 'par_ou'],
  // 090 (SIA, 13/12/2026) : les lignes qui ne sont pas des articles (frais, charge : seulement celles-là sont lues) et la raison et la confiance des suggestions de l'IA. Lectures DE SECOURS : sans la vue
  // (base Supabase, ou 090 pas encore installée), l'écran charge comme avant (tout est une ligne d'article, la raison dit « – ⓘ »).
  v_articles_nature: ['article_fournisseur_id', 'nature', 'origine', 'raison'],
  v_articles_rejetes_seulement: ['article_fournisseur_id'],
  v_suggestions_ia_raisons: ['article_fournisseur_id', 'article_reference_id', 'raison_ia', 'confiance_ia'],
});

/** Client de la base du navigateur (chargé à la demande : ce fichier se teste sans Firebase en lui donnant un faux client). */
async function clientParDefaut() {
  const { clientBase, connexionPrete } = await import('../../os/acces-base.js');
  await connexionPrete();
  dernierClient = clientBase();
  return dernierClient;
}
let dernierClient = null;
/** PERF1 · P1 : la clé de la base visée (adresse et espace, jamais de secret) pour la mémoire des écrans du module ; null tant qu'aucune lecture n'a eu lieu (rien n'est gardé). */
export function cleBaseArticles() {
  try { return dernierClient?.cleBase?.() ?? null; } catch { return null; }
}

/** 062 : le dictionnaire des noms courts de cette base (pour dire si le champ « Nom court » est grisé et chercher un doublon). Jamais d'exception : null si illisible. */
export async function dictionnaireNomsCourts() {
  try { return await dictionnaireDe(await clientParDefaut()); } catch { return null; }
}
/** 062 : après une écriture de nom court, le dictionnaire se relit et les écrans ouverts se redessinent. */
export async function invaliderDictionnaire() {
  try { invaliderNomsCourts(await clientParDefaut()); } catch { /* sans connexion, rien à invalider */ }
}

/** A57 : la base garde-t-elle encore les refus (base Supabase) ? Faux si le client ne sait pas le dire. */
export function refusGardeParLaBase(client) {
  try { return typeof client?.estSupabase === 'function' && client.estSupabase() === true; } catch { return false; }
}

const nombreOuNul = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * La lecture du « Poids € » a échoué parce que la vue N'EXISTE PAS (ou n'est pas ouverte) pour cette base, et non par une panne passagère :
 * relation inconnue (404 : base Supabase, ou migration 035 pas installée derrière la porte, code `relation_inconnue`) ou porte plus ancienne
 * qui ne l'ouvre pas encore (403 `lecture_refusee`). Tout le reste (délai dépassé de la base, base occupée, réseau, 5xx) est une panne passagère.
 */
export function poidsAbsentDeLaBase(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.statut === 404) return true;
  return e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee';
}

/**
 * A75 : lecture du « Poids € » (vue v_td_articles_poids, lente : plusieurs secondes sur une grosse base). Ne lève JAMAIS d'erreur :
 * rend { poids, tronque, etat } avec `etat` = 'ok' (poids = Map article → { achete, nbFactures, classe }), 'absent' (la vue n'existe pas
 * pour cette base : « Pas encore possible avec cette base. ») ou 'erreur' (panne passagère : « Poids € indisponible pour l'instant », on réessaie).
 * L'écran la lit À PART de la liste (la liste s'affiche sans l'attendre), et une seule fois : le poids ne change que quand des factures sont acceptées.
 */
export async function lirePoids(client) {
  try {
    if (!client) client = await clientParDefaut();
    const r = await client.lire('v_td_articles_poids', { colonnes: COLONNES.v_td_articles_poids, tri: ['article_fournisseur_id'] });
    const poids = new Map();
    for (const l of r.lignes ?? []) {
      poids.set(l.article_fournisseur_id, { achete: nombreOuNul(l.achete_ht_12_mois) ?? 0, nbFactures: nombreOuNul(l.nb_factures_12_mois) ?? 0, classe: ['A', 'B', 'C'].includes(l.poids) ? l.poids : 'C' });
    }
    return { poids, tronque: !!r.tronque, etat: 'ok' };
  } catch (e) {
    console.warn('Articles : « Poids € » indisponible', e?.code ?? e?.message, e?.statut ?? '');
    return { poids: null, tronque: false, etat: poidsAbsentDeLaBase(e) ? 'absent' : 'erreur' };
  }
}

/**
 * 040 : lecture de secours des refus en cours. Rend { refus: [...], tronque } ; une liste vide si la vue ne se lit pas (base Supabase, migration 040 pas
 * installée) : le reste de l'écran charge quand même, sans pastille « Refusé par … ».
 */
async function lireRefus(client) {
  try {
    const r = await client.lire('v_refus_rapprochements', { colonnes: COLONNES.v_refus_rapprochements, tri: ['article_fournisseur_id', 'article_reference_id'] });
    return { refus: r.lignes ?? [], tronque: !!r.tronque };
  } catch (e) {
    console.warn('Articles : refus indisponibles', e?.code ?? e?.message);
    return { refus: [], tronque: false };
  }
}

/**
 * 090 : les lignes de nature « frais » ou « charge » (T5 du brief SIA). Lecture de secours : `lues` est faux quand la vue n'existe pas (base Supabase, migration pas installée) ou ne se lit pas ;
 * l'écran montre alors tout, comme avant. Rend { lignes: [{ article_fournisseur_id, nature, origine, raison }], tronque, lues }.
 */
async function lireNatures(client) {
  try {
    const r = await client.lire('v_articles_nature', { colonnes: COLONNES.v_articles_nature, filtres: [['nature', 'in', ['frais', 'charge']]], tri: ['article_fournisseur_id'] });
    return { lignes: r.lignes ?? [], tronque: !!r.tronque, lues: true };
  } catch (e) {
    console.warn('Articles : nature des lignes indisponible', e?.code ?? e?.message);
    return { lignes: [], tronque: false, lues: false };
  }
}
/** 090 : la raison et la confiance de chaque suggestion de l'IA en cours (lecture de secours : liste vide quand la vue ne se lit pas). Map article → { raison, confiance, referenceId }. */
async function lireRaisons(client) {
  try {
    const r = await client.lire('v_suggestions_ia_raisons', { colonnes: COLONNES.v_suggestions_ia_raisons, tri: ['article_fournisseur_id', 'article_reference_id'] });
    return { raisons: new Map((r.lignes ?? []).map((l) => [l.article_fournisseur_id, { raison: l.raison_ia ?? null, confiance: l.confiance_ia ?? null, referenceId: l.article_reference_id ?? null }])), tronque: !!r.tronque, lues: true };
  } catch (e) {
    console.warn('Articles : raisons des suggestions indisponibles', e?.code ?? e?.message);
    return { raisons: new Map(), tronque: false, lues: false };
  }
}

/**
 * 114 (spec 10, E, décision de Jérôme du 16/12/2026) : les articles dont TOUTES les lignes sont sur des factures rejetées (créés à l'arrivée d'un document ensuite rejeté). Ils ne sont pas
 * listés ; ils reviennent si le rejet est annulé ; rien n'est effacé. Lecture de secours : ensemble vide quand la vue ne se lit pas (base sans 114) : l'écran montre tout, comme avant.
 */
async function lireRejetesSeulement(client) {
  try {
    const r = await client.lire('v_articles_rejetes_seulement', { colonnes: COLONNES.v_articles_rejetes_seulement, tri: ['article_fournisseur_id'] });
    return new Set((r.lignes ?? []).map((l) => l.article_fournisseur_id));
  } catch (e) {
    console.warn('Articles : articles des factures rejetées indisponibles', e?.code ?? e?.message);
    return new Set();
  }
}

/** Message de l'écran pour une lecture qui a échoué : « Reconnecte-toi » tel quel, sinon la phrase habituelle (le détail reste dans la console). */
export function messageLecture(e) {
  if (e && e.code === 'reconnexion' && e.message) return e.message;
  return TEXTE_ERREUR_LECTURE;
}

async function lireTable(client, table, tri, filtres = []) {
  try {
    return await client.lire(table, { colonnes: COLONNES[table], tri, filtres });
  } catch (e) {
    console.warn('Articles : lecture impossible', table, e?.code ?? e?.message);
    throw e;
  }
}

/**
 * Tout ce que l'écran affiche. Les lignes : seulement celles des factures acceptées, de type « facture », de quantité > 0
 * (le reste du tri est fait par la logique, comme dans les tableaux de bord). `client` se remplace dans les tests.
 * `avecPoids: false` : la vue lente du « Poids € » n'est PAS lue (l'écran la lit à part, une fois, avec lirePoids) : poids null, poidsEtat 'non-lu'.
 * @returns {Promise<{ articles: object[], references: object[], rapprochements: object[], lignes: object[], tronque: boolean }>}
 */
export async function lireDonnees(client, { avecPoids = true, garderHorsArticles = false } = {}) {
  if (!client) client = await clientParDefaut();
  const [articles, fournisseurs, references, rapprochements, lignes, factures, lecturePoids, lectureRefus, , nomsCourts, lectureNatures, lectureRaisons, rejetesSeulement] = await Promise.all([
    lireTable(client, 'articles_fournisseur', ['id']),
    lireTable(client, 'fournisseurs', ['id']),
    // Toutes les références, actives ou non : une inactive ne se propose pas, mais son nom ne peut pas être recréé.
    lireTable(client, 'articles_reference', ['id']),
    lireTable(client, 'rapprochements_articles', ['article_fournisseur_id']),
    lireTable(client, 'lignes_facture', ['id'], [['quantite', 'gt', 0]]),
    lireTable(client, 'factures', ['id'], [['statut', 'eq', 'acceptee'], ['type_document', 'eq', 'facture']]),
    avecPoids ? lirePoids(client) : { poids: null, tronque: false, etat: 'non-lu' },
    lireRefus(client),
    // Plan C8 (044) : la période de l'espace (« Acheté (24 mois) », fenêtre « Groupe »), retenue pour la session (achatscommun/periode.js) ; 12 sans la vue, jamais d'erreur.
    lirePeriodeAchats(client),
    // 062 : le dictionnaire des noms courts, lu EN PARALLÈLE (jamais d'exception, vide après un délai court : vrais noms).
    attendreNomsCourts(client),
    lireNatures(client),    // 090 : frais et charges (lecture de secours, jamais d'exception)
    lireRaisons(client),    // 090 : raison et confiance des suggestions de l'IA (lecture de secours)
    lireRejetesSeulement(client),   // 114 : articles dont toutes les lignes sont sur des factures rejetées (lecture de secours)
  ]);
  // 090 (SIA) : un article de nature « frais » ou « charge » n'est plus listé ni compté (il reste sur sa facture et dans ses totaux). Dans le doute c'est un article : un article déjà rapproché ou en
  // suggestion (une personne l'a traité) reste toujours listé. Rien n'est supprimé : « C'est un article » (sur sa facture) le remet dans la liste.
  const dejaTraites = new Set(rapprochements.lignes.map((r) => r.article_fournisseur_id));
  const cache = new Set(lectureNatures.lignes.filter((x) => !dejaTraites.has(x.article_fournisseur_id)).map((x) => x.article_fournisseur_id));
  // `garderHorsArticles` : les fiches (article seul, article interne) et les exports gardent TOUS les articles (un frais reste ouvrable depuis Prix et hausses, une sauvegarde est complète).
  if (cache.size > 0 && !garderHorsArticles) {
    articles.lignes = articles.lignes.filter((a) => !cache.has(a.id));
    lignes.lignes = lignes.lignes.filter((l) => !cache.has(l.article_fournisseur_id));
  }
  // 114 : un article né d'un document ensuite rejeté (toutes ses lignes sur des factures rejetées) n'est pas listé ; fiches et exports le gardent (comme les frais). Même exception que 090 :
  // un article déjà rapproché ou en suggestion (une personne l'a traité) reste listé.
  if (rejetesSeulement.size > 0 && !garderHorsArticles) articles.lignes = articles.lignes.filter((a) => !rejetesSeulement.has(a.id) || dejaTraites.has(a.id));
  const nomFournisseur = new Map(fournisseurs.lignes.map((f) => [f.id, f.nom]));
  const courtFournisseur = (id) => nomsCourts.fournisseurs.get(id) ?? null;
  const factureParId = new Map(factures.lignes.map((f) => [f.id, f]));
  return {
    // 062 : `nom_court` posé à côté du vrai nom (jamais à sa place) sur l'article et sur son fournisseur.
    articles: articles.lignes.map((a) => ({ ...a, nom_court: nomsCourts.articles.get(a.id) ?? null, fournisseurs: nomFournisseur.has(a.fournisseur_id) ? { nom: nomFournisseur.get(a.fournisseur_id), nom_court: courtFournisseur(a.fournisseur_id) } : null })),
    references: references.lignes,
    rapprochements: rapprochements.lignes,
    // Une ligne sans article, ou dont la facture n'est pas une facture acceptée, ne compte pas (même règle que la jointure interne d'origine).
    lignes: lignes.lignes
      .filter((l) => l.article_fournisseur_id && factureParId.has(l.facture_id))
      .map((l) => ({ id: l.id, article_fournisseur_id: l.article_fournisseur_id, quantite: nombreOuNul(l.quantite), montant_ht: nombreOuNul(l.montant_ht), factures: factureParId.get(l.facture_id) })),
    tronque: [articles, fournisseurs, references, rapprochements, lignes, factures, lecturePoids, lectureRefus, lectureNatures, lectureRaisons].some((r) => r.tronque),
    // 090 : combien de lignes de frais ou de charges ne sont pas listées (le texte « Aucun article ne correspond. Un frais ou une charge ? » ne se dit que s'il y en a) ; la raison et la confiance des suggestions de l'IA.
    horsArticles: cache.size, naturesLues: lectureNatures.lues, raisons: lectureRaisons.raisons,
    // LF-c : les articles encore listés qui n'ont pas l'étiquette « Article » (déjà rapprochés : une personne les a traités), avec la raison gardée par la base
    // (case décochée de la fenêtre du crayon). Map article → { origine, raison }.
    pasArticles: new Map(lectureNatures.lignes.filter((x) => dejaTraites.has(x.article_fournisseur_id)).map((x) => [x.article_fournisseur_id, { origine: x.origine ?? null, raison: x.raison ?? null }])),
    // 040 : les refus en cours (une ligne par paire refusée), ou [] quand la vue ne se lit pas.
    refus: lectureRefus.refus,
    // A75 : Map article → { achete, nbFactures, classe }, ou null quand la vue ne se lit pas (« Poids € » grisé avec sa raison).
    poids: lecturePoids.poids,
    poidsIndisponible: lecturePoids.poids === null,
    // 'ok' | 'absent' (la vue n'existe pas pour cette base) | 'erreur' (panne passagère) | 'non-lu' (avecPoids: false).
    poidsEtat: lecturePoids.etat,
    // A75 : base Supabase (« Sans équivalent » et « Poids € » grisés avec leur raison).
    baseSupabase: refusGardeParLaBase(client),
    // A57 (décision de Jérôme du 30/11) : vrai sur la base Supabase de la maison de Jérôme, où n8n garde encore le refus d'une suggestion en base
    // (l'IA ne repropose pas l'article) : l'écran ne dit alors pas « l'article est libre ». Faux partout ailleurs.
    refusGarde: refusGardeParLaBase(client),
  };
}

/**
 * Villes (ou agences) d'achat de quelques articles, lues dans la vue `v_td_prix_lignes` : pour la fenêtre « Association ».
 * Lève une erreur si la lecture échoue : la fenêtre s'ouvre quand même et dit « Villes indisponibles ».
 */
export async function lireVilles(ids, client) {
  if (!ids || ids.length === 0) return {};
  if (!client) client = await clientParDefaut();
  const r = await client.lire('v_td_prix_lignes', { colonnes: COLONNES.v_td_prix_lignes, filtres: [['article_fournisseur_id', 'in', ids]], tri: ['ligne_id'] });
  return villesParArticle(r.lignes);
}

/**
 * D16 (30/11/2026) : lignes d'achat de quelques articles, lues dans la vue `v_td_prix_lignes` (la même que Statistiques > Prix et hausses),
 * pour la courbe des prix de la fenêtre « Groupe ». Lecture seule, les plus récentes d'abord. Lève une erreur si la lecture échoue : la fenêtre dit « Prix indisponibles pour l'instant ».
 */
/** Colonnes lues pour la courbe (D16) : celles de « Prix et hausses » utiles à la courbe et aux chiffres, plus l'agence et la ville (villes d'achat). */
export const COLONNES_PRIX_ARTICLES = Object.freeze(['ligne_id', 'article_fournisseur_id', 'date_prix', 'fournisseur', 'nom_agence', 'ville', 'unite', 'quantite', 'montant_ht', 'unite_reference', 'prix_unite_reference']);
export async function lirePrixArticles(ids, client) {
  if (!ids || ids.length === 0) return [];
  if (!client) client = await clientParDefaut();
  const r = await client.lire('v_td_prix_lignes', { colonnes: COLONNES_PRIX_ARTICLES, filtres: [['article_fournisseur_id', 'in', ids]], tri: [{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }] });
  const n = (v) => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
  const t = (v) => (v === null || v === undefined ? null : String(v));
  return r.lignes.map((x) => ({
    ligne_id: String(x.ligne_id), article_fournisseur_id: t(x.article_fournisseur_id), date_prix: String(x.date_prix ?? ''), fournisseur: t(x.fournisseur), nom_agence: t(x.nom_agence), ville: t(x.ville),
    unite: t(x.unite), quantite: n(x.quantite) ?? 0, montant_ht: n(x.montant_ht) ?? 0, unite_reference: t(x.unite_reference), prix_unite_reference: n(x.prix_unite_reference),
  }));
}

/**
 * Fiche d'un article interne (onglets à deux niveaux, rang 3, 05/12/2026) : les mêmes lignes d'achat que la courbe du groupe (v_td_prix_lignes, rien de nouveau dans la base), avec en plus la facture,
 * son numéro et le chantier de chaque ligne (colonnes déjà lues par Statistiques > Prix et hausses : COLONNES_PRIX_LIGNES de tableauachats/colonnes.js). Lève une erreur si la lecture échoue ou est coupée par le plafond.
 */
export const COLONNES_LIGNES_FICHE = Object.freeze([...COLONNES_PRIX_ARTICLES, 'facture_id', 'numero', 'chantier_id', 'chantier']);
export async function lireLignesFiche(ids, client) {
  if (!ids || ids.length === 0) return [];
  if (!client) client = await clientParDefaut();
  const r = await client.lire('v_td_prix_lignes', { colonnes: COLONNES_LIGNES_FICHE, filtres: [['article_fournisseur_id', 'in', ids]], tri: [{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }] });
  if (r.tronque) throw new Error('Lecture des achats de la fiche incomplète');
  const n = (v) => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
  const t = (v) => (v === null || v === undefined || v === '' ? null : String(v));
  return r.lignes.map((x) => ({
    ligne_id: String(x.ligne_id), article_fournisseur_id: t(x.article_fournisseur_id), date_prix: String(x.date_prix ?? ''), fournisseur: t(x.fournisseur), nom_agence: t(x.nom_agence), ville: t(x.ville),
    unite: t(x.unite), quantite: n(x.quantite) ?? 0, montant_ht: n(x.montant_ht) ?? 0, unite_reference: t(x.unite_reference), prix_unite_reference: n(x.prix_unite_reference),
    facture_id: t(x.facture_id), numero: t(x.numero), chantier_id: t(x.chantier_id), chantier: t(x.chantier),
  }));
}

/**
 * C9 (30/11/2026) : le surcoût sur un an calculé par la base (vue `v_hausses_cartes`, migration 044) pour les articles de la fenêtre « Groupe », en Map id → ligne.
 * Lecture seule, filtrée sur ces articles. Lève une erreur si la lecture échoue (vue absente : base en 043 ; panne) : la fenêtre ne montre alors pas la ligne du surcoût.
 */
export const COLONNES_SURCOUTS = Object.freeze(['article_fournisseur_id', 'periode_mois', 'article_reference_id', 'article_moins_cher_id', 'surcout_an', 'prix_dernier']);
const versCarte = (x) => {
  const t = (v) => (v === null || v === undefined || v === '' ? null : String(v));
  const n = (v) => { if (v === null || v === undefined || v === '') return null; const k = Number(v); return Number.isFinite(k) ? k : null; };
  return { article_fournisseur_id: String(x.article_fournisseur_id), periode_mois: n(x.periode_mois), article_reference_id: t(x.article_reference_id), article_moins_cher_id: t(x.article_moins_cher_id), surcout_an: n(x.surcout_an), prix_dernier: n(x.prix_dernier) };
};
export async function lireSurcoutsArticles(ids, client) {
  if (!ids || ids.length === 0) return new Map();
  if (!client) client = await clientParDefaut();
  const r = await client.lire('v_hausses_cartes', { colonnes: COLONNES_SURCOUTS, filtres: [['article_fournisseur_id', 'in', ids]], tri: ['article_fournisseur_id'] });
  if (r.tronque) return new Map();
  return new Map((r.lignes ?? []).map((x) => [String(x.article_fournisseur_id), versCarte(x)]));
}

/**
 * Colonne « Surcoût sur un an » de la liste : UNE lecture de toutes les cartes (même vue, mêmes colonnes), faite après l'affichage de la liste.
 * Rend la Map (id → carte), 'trop' si la lecture est coupée par le plafond de pages (jamais un total partiel), 'panne' si elle échoue. Ne lève JAMAIS d'erreur.
 */
export async function lireTousSurcoutsArticles(client) {
  try {
    if (!client) client = await clientParDefaut();
    const r = await client.lire('v_hausses_cartes', { colonnes: COLONNES_SURCOUTS, tri: ['article_fournisseur_id'] });
    if (r.tronque) return 'trop';
    return new Map((r.lignes ?? []).map((x) => [String(x.article_fournisseur_id), versCarte(x)]));
  } catch (e) {
    console.warn('Articles : surcoût sur un an indisponible', e?.code ?? e?.message);
    return 'panne';
  }
}

/**
 * Compteur du menu par métiers (A21, 30/11/2026) : nombre de suggestions de l'IA à valider, lu sur les seules tables qui décident de l'état (articles, rapprochements),
 * colonnes réduites. Renvoie null si une lecture est incomplète (rien n'est montré) ; une erreur de lecture est levée.
 */
export async function compterSuggestions(client) {
  if (!client) client = await clientParDefaut();
  return compterSuggestionsDe(client); // PERF1 · P2 : la lecture commune à l'écran et au serveur (compteur-menu.js)
}

/**
 * « Prix en hausse » (08/12/2026) : les achats des articles reliés AUTOMATIQUEMENT à cet article interne (même vue, aucune écriture). La liste les compte : la fiche doit les montrer.
 */
export const COLONNES_LIGNES_AUTOMATIQUES = Object.freeze([...COLONNES_LIGNES_FICHE, 'designation', 'coefficient', 'article_reference_id', 'origine_rapprochement']);
export async function lireLignesAutomatiques(refId, client) {
  if (!client) client = await clientParDefaut();
  const r = await client.lire('v_td_prix_lignes', { colonnes: COLONNES_LIGNES_AUTOMATIQUES, filtres: [['article_reference_id', 'eq', String(refId)], ['origine_rapprochement', 'eq', 'automatique']], tri: [{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }] });
  if (r.tronque) throw new Error('Lecture des achats rapprochés automatiquement incomplète');
  const n = (v) => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
  const t = (v) => (v === null || v === undefined || v === '' ? null : String(v));
  return r.lignes.filter((x) => String(x.article_reference_id) === String(refId) && x.origine_rapprochement === 'automatique').map((x) => ({
    ligne_id: String(x.ligne_id), article_fournisseur_id: t(x.article_fournisseur_id), date_prix: String(x.date_prix ?? ''), fournisseur: t(x.fournisseur), designation: t(x.designation), coefficient: n(x.coefficient),
    unite: t(x.unite), quantite: n(x.quantite) ?? 0, montant_ht: n(x.montant_ht) ?? 0, unite_reference: t(x.unite_reference), prix_unite_reference: n(x.prix_unite_reference),
    facture_id: t(x.facture_id), numero: t(x.numero), chantier_id: t(x.chantier_id), chantier: t(x.chantier),
  }));
}

// ------------------------------------------------------------------ C3-2a (15/12/2026) : notes d'un article interne et impact d'un changement d'unité (migration 097)
// Lectures à part de la fiche : jamais d'exception. Rendent { etat: 'ok' | 'definitif' | 'passager', … } : « definitif » = la base n'a pas 097 (table ou fonction absente) ou
// c'est une base Supabase (les crayons Notes et Unité sont grisés) ; « passager » = une panne (on dira « réessaie plus tard »).

// C3-2a : chargés à la demande (jamais au démarrage : plafond des fichiers chargés au démarrage, chargement-ecrans.test.js).
const echecDefinitifCharge = async () => (await import('./fiche-crayons-logique.js')).echecDefinitif;
const baseSupabase = async (client) => (await import('../achatscommun/base-supabase.js')).estBaseSupabase(client);
export const COLONNES_NOTES = Object.freeze(['id', 'article_reference_id', 'texte', 'cree_le', 'cree_par', 'archive_le']);
/** Les notes d'un article interne (non archivées), la plus récente d'abord. */
export async function lireNotesArticle(refId, client) {
  try {
    if (!client) client = await clientParDefaut();
    if (await baseSupabase(client)) return { etat: 'definitif', notes: [] };
    const r = await client.lire('notes_articles_reference', { colonnes: COLONNES_NOTES, filtres: [['article_reference_id', 'eq', String(refId)], ['archive_le', 'is', null]], tri: [{ col: 'cree_le', asc: false }, { col: 'id', asc: true }] });
    return { etat: 'ok', notes: (r.lignes ?? []).filter((n) => String(n.article_reference_id) === String(refId)) };
  } catch (e) {
    console.warn('Articles : notes illisibles', e?.code ?? e?.message, e?.statut ?? '');
    return { etat: (await echecDefinitifCharge())(e) ? 'definitif' : 'passager', notes: [] };
  }
}
/** Ce que touche un changement d'unité (097, unite_reference_impact, lecture par /rpc) : { etat, impact: { articles, suggestions_ia, ventes, decisions, unite_changee_le } }. */
export async function lireImpactUnite(refId, client) {
  try {
    if (!client) client = await clientParDefaut();
    if (await baseSupabase(client)) return { etat: 'definitif', impact: null };
    const r = await client.appeler('unite_reference_impact', { p_id: String(refId) });
    return { etat: 'ok', impact: r };
  } catch (e) {
    console.warn('Articles : impact du changement d’unité illisible', e?.code ?? e?.message, e?.statut ?? '');
    return { etat: (await echecDefinitifCharge())(e) ? 'definitif' : 'passager', impact: null };
  }
}
/** L'adresse de la personne connectée (« par toi » sous une note) ; '' si inconnue. */
export async function lireMoi() {
  try {
    const { obtenirBadge } = await import('../../os/acces-base.js');
    return String((await obtenirBadge())?.claims?.email ?? '');
  } catch { return ''; }
}
