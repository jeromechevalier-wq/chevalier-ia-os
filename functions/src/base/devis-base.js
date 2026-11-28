// Catalogue de vente du « Devis 0.2.0 » (identifiant interne devisbase, 28/11/2026) : le service qui LIT et ÉCRIT les articles et les familles d'articles
// dans la base Cloud SQL d'une maison (tables articles_vente et familles_articles, migration 014). Décision de Jérôme du 28/11/2026 : les écritures du Devis
// passent par une fonction de notre serveur, À PART des Achats (aucun fichier des Achats n'est modifié), jamais par n8n.
// Même transaction que la porte (creerAccesBase de porte-base.js) : begin → set local role porte → espace du SECRET, utilisateur = e-mail vérifié,
// par_ou = « ecran » (voie navigateur) ou « assistant » → travail → commit. L'espace ne vient JAMAIS de la demande.
// Garde-fous (chacun verrouillé par un test : tests/devisbase-service.test.js, et outils/base/tester-devisbase.mjs contre un vrai PostgreSQL) :
//  1. voies : navigateur et assistant seulement (n8n refusé avant d'ouvrir la base) ; mentions du jeton (role, espace_base) exigées pour la voie navigateur ;
//  2. listes fermées : tables, colonnes rendues, champs écrivables, fonctions de la base, actions ; aucune suppression n'existe ;
//  3. le SQL est fabriqué par porte-requetes.js (noms contrôlés par le catalogue, valeurs en paramètres), jamais écrit à la main ;
//  4. validation AVANT d'écrire, avec les règles de l'écran (validerArticle, erreursFamille de functions/partage/) ; la base reste le filet ;
//  5. « modifié entre-temps » : la mise à jour porte deux filtres sur modifie_le (≥ attendu et < attendu + 1 ms : `pg` rend la milliseconde, la base garde la microseconde) ;
//  6. erreurs de la base traduites par code et nom de contrainte (cartes fermées ci-dessous), jamais le texte de `pg` ;
//  7. signal (devisbase_signaux/<espace>) après chaque écriture réussie, une fois le commit fait ; un signal en échec ne fait pas échouer l'écriture ;
//  8. journal : action, statut, code, durée ; jamais d'e-mail, de valeur ni de message de `pg`.
// Ouvrages (PR 3c-2, table ouvrages_composants de 015) : lire_ouvrage, ajouter_composant, modifier_composant, retirer_composant ; le prix d'un ouvrage se calcule ICI
// (calculerPrixOuvrage, avec calculerOuvrage de Devis 0.1.0) et les refus (boucle, quantité, doublon, plafond, concurrence) sont contrôlés ICI avant d'écrire.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte, analyserRequete, sqlLecture, sqlCompte, sqlInsertion, sqlMiseAJour, sqlRpc, resultatRpc, LIMITE_MAX } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { validerArticle, TYPES_ARTICLE, TYPE_TEXTE, lireNombre } from '../../partage/devis-articles.js';
import { erreursFamille, ERREUR_DERNIERE_FAMILLE, FAMILLES_PAR_DEFAUT, typeDeFamille } from '../../partage/devis-familles.js';
import { prixVenteArticle, MARGE_PAR_DEFAUT, calculerOuvrage, erreursOuvrage, MAX_COMPOSANTS, TYPE_OUVRAGE } from '../../partage/devis-ouvrages.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLE = 'Le catalogue n\'est pas encore installé dans la base.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACCES_BASE = 'Accès refusé par la base.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';
export const MESSAGE_NON_MODIFIABLE = 'Champ non modifiable.';
export const MESSAGE_TYPE_FAMILLE = 'Le type ne va pas avec la famille : change la famille, le type s\'en déduit.';
export const MESSAGE_TYPE_DEDUIT = 'Le type se déduit de la famille : change la famille de l\'article plutôt que son type.';
export const MESSAGE_URL = 'L\'adresse doit commencer par http:// ou https://, sans espace.';
export const MESSAGE_ATTENDU = 'Recharge la fiche avant de la modifier (date de dernière modification absente ou mal formée).';
export const MESSAGE_DEUX_NIVEAUX = 'Deux niveaux de familles seulement.';
export const MESSAGE_FAMILLE_INTROUVABLE = 'Famille introuvable.';
export const MESSAGE_PARENT_INTROUVABLE = 'Famille parente introuvable.';
/** Familles de départ (PR 3b-1) : refus dans un catalogue qui a déjà une famille (active ou non), et second appel simultané (index uniques de 014). */
export const MESSAGE_DEPART_NON_VIDE = 'Les familles de départ se posent seulement quand le catalogue n’a encore aucune famille.';
export const MESSAGE_DEPART_DEJA = 'Les familles de départ sont déjà posées.';
/** Ouvrages (PR 3c-2) : mots proposés là où Devis 0.1.0 n'a pas la phrase. */
export const MESSAGE_PAS_OUVRAGE = 'Cet article n’est pas un ouvrage.';
export const MESSAGE_OUVRAGE_DESACTIVE = 'Cet ouvrage est désactivé : réactive-le d’abord.';
export const MESSAGE_COMPOSANT_ABSENT = 'Ce composant n’est plus dans l’ouvrage.';
export const MESSAGE_COMPOSANT_INCONNU = 'Cet article n’existe pas dans le catalogue.';
export const MESSAGE_QUANTITE_TROP_GRANDE = 'La quantité est trop grande : vérifie le nombre de zéros.';
export const QUANTITE_MAX = 1_000_000;
export const ORDRE_MAX = 1000;
export const MESSAGE_PLAFOND_COMPOSANTS = `Un ouvrage a ${MAX_COMPOSANTS} composants au plus : regroupe-en certains dans un autre article.`;
export const MESSAGE_OUVRAGE_RESTE = 'Un ouvrage reste dans une famille de type Ouvrage. Pour en faire un article simple, crée un nouvel article.';
export const messageComposantDevientOuvrage = (libelle) => `Cet article est un composant de l’ouvrage « ${libelle} » : un ouvrage ne peut pas en contenir un autre. Retire-le d’abord de cet ouvrage.`;
export const messageComposantDevientTexte = (libelle) => `Cet article est un composant de l’ouvrage « ${libelle} » : une ligne de texte n’a pas de prix. Retire-le d’abord de cet ouvrage.`;
export const messageDoublon = (libelle) => `« ${libelle} » est déjà dans l’ouvrage. Augmente sa quantité au lieu de l’ajouter deux fois.`;
export const MESSAGES_CONFLIT = Object.freeze({
  articles_vente: { conflit: 'Cet article a été modifié entre-temps : recharge-le.', introuvable: 'Article introuvable.' },
  familles_articles: { conflit: 'Cette famille a été modifiée entre-temps : recharge-la.', introuvable: 'Cette famille est introuvable.' },
});

/** Voies acceptées par le service (rôle `porte` pour les deux : ROLES de porte-base.js). n8n n'écrit jamais le catalogue. */
export const VOIES_DEVISBASE = Object.freeze(['navigateur', 'assistant']);
/** Tables lues et écrites (insertion et modification seulement). */
export const LECTURES_DEVISBASE = Object.freeze(['articles_vente', 'familles_articles', 'ouvrages_composants']);
export const ECRITURES_DEVISBASE = Object.freeze(['articles_vente', 'familles_articles', 'ouvrages_composants']);
/** Les seules fonctions de la base appelées (014). */
export const RPC_DEVISBASE = Object.freeze(['liste_unites_vente', 'normaliser_unite_vente']);
/** Une action par appel. Aucune suppression : un article ou une famille se désactive. */
export const ACTIONS_DEVISBASE = Object.freeze([
  'lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article',
  'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart',
  'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant',
]);
export const ACTIONS_LECTURE = Object.freeze(['lister_articles', 'lire_article', 'lister_familles', 'lister_unites', 'lire_ouvrage']);
/** Gestes de composition d'un ouvrage (PR 3c-2) : une transaction chacun, garde « modifié entre-temps » portée par l'ouvrage. */
export const ACTIONS_COMPOSITION = Object.freeze(['ajouter_composant', 'modifier_composant', 'retirer_composant']);
/** Clés permises dans la demande, par action (en plus de `action`). Toute autre clé : « Champ non modifiable. », rien n'est écrit. */
export const CLES_DEMANDE = Object.freeze({
  lister_articles: ['actif', 'familleId', 'recherche', 'limite', 'decalage'],
  lire_article: ['id'],
  creer_article: ['article'],
  modifier_article: ['id', 'patch', 'attendu'],
  activer_article: ['id', 'actif', 'attendu'],
  lister_familles: [],
  creer_famille: ['nom', 'parentId', 'type'],
  renommer_famille: ['id', 'nom', 'attendu'],
  activer_famille: ['id', 'actif', 'attendu'],
  lister_unites: [],
  poser_familles_depart: [],
  lire_ouvrage: ['id'],
  ajouter_composant: ['ouvrageId', 'composantId', 'quantite', 'attendu'],
  modifier_composant: ['ouvrageId', 'composantId', 'quantite', 'attendu'],
  retirer_composant: ['ouvrageId', 'composantId', 'attendu'],
});

/** Colonnes rendues (noms de 014). */
export const COLONNES_ARTICLE = Object.freeze(['id', 'libelle', 'unite', 'prix_achat', 'code', 'taux_tva', 'type', 'prix_vente_force', 'marge', 'reference', 'marque', 'famille_id', 'url_source', 'actif', 'cree_le', 'modifie_le']);
export const COLONNES_FAMILLE = Object.freeze(['id', 'nom', 'parent_id', 'type', 'cle_depart', 'actif', 'modifie_le']);
/** Lignes de composition d'un ouvrage (015). `composant_id` = l'id de l'ARTICLE composant (celui que la demande appelle `composantId`). */
export const COLONNES_COMPOSANT = Object.freeze(['id', 'ouvrage_id', 'composant_id', 'quantite', 'ordre', 'actif', 'cree_le', 'modifie_le']);
/** Jamais rendues (colonnes internes du socle et colonnes calculées). */
export const COLONNES_JAMAIS_RENDUES = Object.freeze(['espace_id', 'cree_par', 'modifie_par', 'par_ou', 'archive_le', 'archive_par', 'libelle_normalise', 'code_normalise', 'nom_normalise']);
/** Champs écrivables : clé de la demande → colonne. Pas prixVenteForce, pas composants (leurs trois actions, PR 3c-2), pas actif (son action), pas cle_depart. */
export const CHAMPS_ARTICLE_ECRIVABLES = Object.freeze({
  libelle: 'libelle', unite: 'unite', prixAchat: 'prix_achat', code: 'code', tauxTva: 'taux_tva', type: 'type', marge: 'marge',
  reference: 'reference', marque: 'marque', familleId: 'famille_id', urlSource: 'url_source',
});
/** parentId à la création seulement ; type à la création, au premier niveau seulement. renommer_famille n'écrit que `nom`. */
export const CHAMPS_FAMILLE_ECRIVABLES = Object.freeze({ nom: 'nom', parentId: 'parent_id', type: 'type' });

export const LIMITE_ARTICLES = 500;
export const LIMITE_ARTICLES_DEFAUT = 100;
export const LIMITE_RECHERCHE = 200;
export const DELAI_SIGNAL_MS = 3_000;
const URL_MAX = 2000;

/** Traduction des erreurs de la base (cartes fermées, par le nom de la contrainte : `e.constraint`). */
export const CONTRAINTES_UNIQUES = Object.freeze({
  articles_vente_code_unique: 'code',
  familles_articles_nom_unique: 'nom',
  familles_articles_cle_depart_unique: 'general',
  ouvrages_composants_unique: 'composantId',
});
export const CONTRAINTES_ETRANGERES = Object.freeze({
  articles_vente_famille_fk: ['familleId', MESSAGE_FAMILLE_INTROUVABLE],
  familles_articles_parent_fk: ['parentId', MESSAGE_PARENT_INTROUVABLE],
  ouvrages_composants_composant_fk: ['composantId', MESSAGE_COMPOSANT_INCONNU],
  ouvrages_composants_ouvrage_fk: ['general', MESSAGES_CONFLIT.articles_vente.introuvable],
});
export const CONTRAINTES_CHECK = Object.freeze({
  articles_vente_libelle_check: 'libelle', articles_vente_prix_achat_check: 'prixAchat', articles_vente_code_check: 'code', articles_vente_taux_tva_check: 'tauxTva',
  articles_vente_prix_vente_force_check: 'prixVenteForce', articles_vente_marge_check: 'marge', articles_vente_reference_check: 'reference', articles_vente_marque_check: 'marque',
  articles_vente_url_source_check: 'urlSource', articles_vente_unite_liste: 'unite', articles_vente_unite_obligatoire: 'unite', articles_vente_type_liste: 'type',
  articles_vente_ouvrage_sans_prix_achat: 'prixAchat', familles_articles_nom_check: 'nom', familles_articles_type_liste: 'type', familles_articles_type_premier_niveau: 'type',
  familles_articles_pas_son_parent: 'parentId',
  ouvrages_composants_quantite_check: 'quantite', ouvrages_composants_ordre_check: 'general', ouvrages_composants_pas_lui_meme: 'composantId',
});
/** Refus métier levés par la base (P0001, par le `detail`) rendus avec un message propre ; tout autre détail : MESSAGE_REFUS_BASE. */
export const DETAILS_P0001 = Object.freeze({
  famille_deux_niveaux: ['parentId', MESSAGE_DEUX_NIVEAUX],
  // Ouvrages (015). Dans modifier_article, les détails de DETAILS_FAMILLE_MODIFICATION vont sous familleId (un article qui change de type).
  ouvrage_pas_ouvrage: ['general', MESSAGE_PAS_OUVRAGE],
  composant_ouvrage: ['composantId', 'Un ouvrage ne peut pas en contenir un autre.'],
  composant_texte: ['composantId', 'Une ligne de texte n’a pas de prix : elle ne peut pas composer un ouvrage.'],
  composant_inactif: ['composantId', 'Cet article est désactivé : réactive-le d’abord.'],
  ouvrage_trente_composants: ['composantId', MESSAGE_PLAFOND_COMPOSANTS],
  article_est_composant: ['familleId', 'Cet article est un composant d’un ouvrage : retire-le d’abord de cet ouvrage.'],
  ouvrage_garde_composants: ['familleId', MESSAGE_OUVRAGE_RESTE],
});
export const DETAILS_FAMILLE_MODIFICATION = Object.freeze(['composant_texte', 'article_est_composant', 'ouvrage_garde_composants']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ATTENDU = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TYPES = TYPES_ARTICLE.map((t) => t.id);

/** Erreur du service (le code choisit l'erreur de l'appel ; le message est écrit ici, pour l'utilisateur). */
export class ErreurDevisBase extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurDevisBase'; this.code = code; }
}
/**
 * Refus levé APRÈS la première écriture d'une transaction (PR 3c-2) : la transaction est annulée (dansTransaction ne fait `commit` que si le travail RENVOIE),
 * puis `traduire` rend la réponse qu'il porte. Un refus rendu par `return` garderait ce qui est déjà écrit (le verrou daté de l'ouvrage, par exemple).
 */
export class RefusAnnule extends Error {
  constructor(reponse) { super('refus'); this.name = 'RefusAnnule'; this.reponse = reponse; }
}

const camel = (cle) => cle.replace(/_([a-z])/g, (_, l) => l.toUpperCase());
/** Ligne de la base → objet rendu (camelCase), sans aucune colonne interne. */
export const versCamel = (ligne) => Object.fromEntries(Object.entries(ligne ?? {}).filter(([k]) => !COLONNES_JAMAIS_RENDUES.includes(k)).map(([k, v]) => [camel(k), v]));
const nombreOuNull = (v) => {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
/**
 * Prix de vente d'un article, calculé ICI (règle « une porte par action » du 28/11/2026 : l'écran, l'export et les futurs outils MCP l'affichent sans le recalculer).
 * Prix forcé s'il existe ; sinon prix d'achat et marge (marge vide = la marge par défaut de Devis, 20 % en majoration : prixVenteArticle de Devis 0.1.0, même calcul) ;
 * article sans prix (type texte, prix d'achat absent) : null. `margeAppliquee` = la marge qui a servi au calcul (null si aucune).
 */
export function prixDeVente(ligne) {
  const force = nombreOuNull(ligne?.prix_vente_force);
  if (force !== null) return { prixVente: force, margeAppliquee: null };
  const achat = nombreOuNull(ligne?.prix_achat);
  if (ligne?.type === TYPE_TEXTE || achat === null) return { prixVente: null, margeAppliquee: null };
  const marge = nombreOuNull(ligne?.marge);
  const prixVente = prixVenteArticle({ prixAchat: achat, marge }, null);
  return { prixVente, margeAppliquee: prixVente === null ? null : (marge ?? MARGE_PAR_DEFAUT.marge) };
}
/** Ligne d'article de la base → article de la forme de Devis 0.1.0 (celle de calculerOuvrage). Le prix forcé d'un composant n'entre pas (comme 0.1.0). */
const pourCalcul = (l) => ({ id: l.id, libelle: l.libelle ?? '', unite: l.unite ?? '', type: l.type ?? null, actif: l.actif !== false, prixAchat: nombreOuNull(l.prix_achat), marge: nombreOuNull(l.marge) });
const ordreComposants = (x, y) => (Number(x.ordre) - Number(y.ordre)) || String(x.cree_le).localeCompare(String(y.cree_le)) || String(x.id).localeCompare(String(y.id));

/**
 * Prix d'un ouvrage, calculé ICI (règle « une porte par action » du 28/11/2026) par calculerOuvrage de Devis 0.1.0 (copie partagée, jamais recopiée),
 * réglages null : marge de chaque composant, sinon 20 % en majoration, et le mot « ouvrage ». `composants` = lignes d'ouvrages_composants de cet ouvrage
 * (les lignes retirées sont ignorées) ; `articles` = lignes d'articles (tableau ou Map id → ligne). Un composant absent compte comme « article introuvable » (0 €, alerte).
 * Rend { prixAchat, prixVente, margeBrute, tauxMarge, nombreComposants, alertes, composants: [détail] } ; sans composant : montants null et l'alerte de 0.1.0
 * « … a besoin d'au moins un composant… ».
 */
export function calculerPrixOuvrage(ouvrage, composants, articles) {
  const lignesArticles = articles instanceof Map ? articles : new Map((articles ?? []).filter((a) => a?.id).map((a) => [a.id, a]));
  const liste = (composants ?? []).filter((c) => c && c.actif !== false && (c.ouvrage_id === undefined || c.ouvrage_id === ouvrage?.id)).sort(ordreComposants);
  const parId = {};
  for (const c of liste) { const a = lignesArticles.get(c.composant_id); if (a) parId[c.composant_id] = pourCalcul(a); }
  const calcul = calculerOuvrage({ composants: liste.map((c) => ({ articleId: c.composant_id, quantite: nombreOuNull(c.quantite) ?? 0 })) }, parId, null);
  const vide = liste.length === 0;
  return {
    prixAchat: vide ? null : calcul.deboursSecHT,
    prixVente: vide ? null : calcul.prixVenteHT,
    margeBrute: vide ? null : calcul.margeBruteHT,
    tauxMarge: vide ? null : calcul.tauxMarge,
    nombreComposants: liste.length,
    alertes: vide ? erreursOuvrage({ composants: [] }, {}) : calcul.erreurs,
    composants: calcul.composants.map((d, i) => {
      const a = parId[liste[i].composant_id];
      return {
        composantId: liste[i].composant_id, libelle: a?.libelle ?? '', unite: a?.unite ?? '', type: a?.type ?? null, actif: a ? a.actif : null,
        quantite: nombreOuNull(liste[i].quantite), ordre: Number(liste[i].ordre), prixAchat: d.prixAchat, prixVenteUnitaire: d.prixVenteUnitaire,
        totalAchat: d.totalAchat, totalVente: d.totalVenteHT, manquant: d.manquant === true,
      };
    }),
  };
}
/** Le résumé d'un calcul rangé dans l'article rendu (`ouvrage`), sans le détail des composants. */
const resumeOuvrage = (c) => ({ prixAchat: c.prixAchat, prixVente: c.prixVente, margeBrute: c.margeBrute, tauxMarge: c.tauxMarge, nombreComposants: c.nombreComposants, alertes: c.alertes });

/**
 * Ligne d'article → objet rendu : camelCase, sans colonne interne, avec prixVente et margeAppliquee. Un ouvrage (PR 3c-2) : `calcul` = calculerPrixOuvrage ;
 * prixVente = son prix de vente (null sans composant), margeAppliquee null, et `ouvrage` = { prixAchat, prixVente, margeBrute, tauxMarge, nombreComposants, alertes }.
 */
export function articleRendu(ligne, calcul = null) {
  const rendu = { ...versCamel(ligne), ...prixDeVente(ligne) };
  if (ligne?.type !== TYPE_OUVRAGE) return rendu;
  const c = calcul ?? calculerPrixOuvrage(ligne, [], []);
  return { ...rendu, prixVente: c.prixVente, margeAppliquee: null, ouvrage: resumeOuvrage(c) };
}
/** Texte cherché dans un filtre « ilike » : les jokers et la barre oblique inverse tapés restent littéraux (même règle que assistant-achats.js). */
const motifContient = (texte) => `ilike.*${String(texte).replace(/[\\*%_]/g, (c) => `\\${c}`)}*`;
const espaces = (v) => String(v ?? '').replace(/[\s  ]+/g, ' ').trim();
const vide = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const refus = (erreurs, code) => ({ ok: false, ...(code ? { code } : {}), erreurs });
const estUuid = (v) => typeof v === 'string' && UUID.test(v);

/** Adresse de la page produit : http:// ou https://, sans espace, 2000 caractères au plus (la contrainte de 014, plus une lecture par URL). Message ou null. */
export function erreurUrlSource(v) {
  if (vide(v)) return null;
  if (typeof v !== 'string' || v.length > URL_MAX || !/^https?:\/\/[^\s]+$/i.test(v)) return MESSAGE_URL;
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return MESSAGE_URL;
  } catch { return MESSAGE_URL; }
  return null;
}

/** `attendu` (le modifieLe rendu par le service, à la milliseconde) → borne haute (attendu + 1 ms), ou null s'il est mal formé. */
export function borneAttendu(attendu) {
  if (typeof attendu !== 'string' || !ATTENDU.test(attendu)) return null;
  const t = Date.parse(attendu);
  if (!Number.isFinite(t) || new Date(t).toISOString() !== attendu) return null;
  return new Date(t + 1).toISOString();
}

/** Clés de `objet` qui ne sont pas dans `permises` → { cle: 'Champ non modifiable.' }. */
function clesRefusees(objet, permises) {
  const erreurs = {};
  for (const k of Object.keys(objet)) if (!permises.includes(k)) erreurs[k] = MESSAGE_NON_MODIFIABLE;
  return erreurs;
}

/** Lecteur d'UNE transaction : seulement LECTURES_DEVISBASE, colonnes nommées, tri obligatoire (SQL fabriqué par porte-requetes.js). */
export function lecteurDevisBase(cx, catalogue) {
  return async function lire(table, { colonnes, filtres = [], tri, limite = LIMITE_MAX, decalage = 0, compter = false }) {
    if (!LECTURES_DEVISBASE.includes(table)) throw new ErreurDevisBase('demande_invalide', 'Lecture refusée pour cette table.');
    if (!Array.isArray(colonnes) || !colonnes.length) throw new ErreurDevisBase('demande_invalide', 'Colonnes obligatoires.');
    if (!Array.isArray(tri) || !tri.length) throw new ErreurDevisBase('demande_invalide', 'Tri obligatoire.');
    const paires = [['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(limite)], ['offset', String(decalage)], ...filtres];
    const a = analyserRequete(paires, catalogue, table);
    const l = sqlLecture(table, a);
    const lignes = (await cx.interroger(l.sql, l.valeurs)).rows;
    let total = null;
    if (compter) {
      const c = sqlCompte(table, a);
      total = Number((await cx.interroger(c.sql, c.valeurs)).rows[0]?.total ?? 0);
    }
    return { lignes, total };
  };
}

/** Écrivain d'UNE transaction : insertion d'une ligne, ou modification d'UNE ligne par son id ET sa date de dernière modification. Jamais de suppression. */
export function ecrivainDevisBase(cx, catalogue) {
  const controler = (table) => { if (!ECRITURES_DEVISBASE.includes(table)) throw new ErreurDevisBase('demande_invalide', 'Écriture refusée pour cette table.'); };
  return {
    async inserer(table, ligne, retour) {
      controler(table);
      const s = sqlInsertion(table, ligne, catalogue, retour);
      return (await cx.interroger(s.sql, s.valeurs)).rows[0] ?? null;
    },
    /** 0 ligne rendue : la ligne n'existe pas, ou elle a été modifiée depuis `attendu`. */
    async modifier(table, id, attendu, corps, retour) {
      controler(table);
      const borne = borneAttendu(attendu);
      if (!estUuid(id) || !borne) throw new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
      const a = analyserRequete([['id', `eq.${id}`], ['modifie_le', `gte.${attendu}`], ['modifie_le', `lt.${borne}`]], catalogue, table);
      const s = sqlMiseAJour(table, corps, a, catalogue, retour);
      return (await cx.interroger(s.sql, s.valeurs)).rows[0] ?? null;
    },
    async rpc(nom, args) {
      if (!RPC_DEVISBASE.includes(nom)) throw new ErreurDevisBase('demande_invalide', 'Fonction refusée.');
      const s = sqlRpc(nom, args, catalogue);
      return resultatRpc(s.forme, (await cx.interroger(s.sql, s.valeurs)).rows);
    },
  };
}

/** Familles lues dans la base → forme des règles de l'écran ({ id, nom, actif, parentId? }). */
const pourRegles = (familles) => familles.map((f) => ({ id: f.id, nom: f.nom, actif: f.actif !== false, ...(f.parent_id ? { parentId: f.parent_id } : {}) }));
/** Type d'article d'une famille : la colonne `type` de sa famille de premier niveau (elle-même, ou son parent), ou null. */
export function typeDeFamilleBase(familles, familleId) {
  if (vide(familleId)) return null;
  const f = familles.find((x) => x.id === familleId);
  if (!f) return null;
  const haut = f.parent_id ? familles.find((x) => x.id === f.parent_id) ?? f : f;
  return haut.type ?? null;
}
/** Ligne d'article de la base → « courant » des règles de l'écran. */
const courantArticle = (l) => ({
  id: l.id, libelle: l.libelle, unite: l.unite ?? '', prixAchat: l.prix_achat, code: l.code ?? '', tauxTva: l.taux_tva, type: l.type, marge: l.marge,
  reference: l.reference ?? '', marque: l.marque ?? '', familleId: l.famille_id ?? '', actif: l.actif,
});
const nullSiVide = (v) => (vide(v) ? null : v);

/**
 * Fabrique le service. Tout est injecté (testable avec un faux `pg`) :
 *  - lireConfiguration : async → configuration de la porte (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } (base/cloudsql.js) ;
 *  - signaler(espace, objet) : async, après chaque écriture réussie ('articles' | 'familles') ;
 *  - maintenant : horloge (ms) ; journal(evenement) : { action, statut, code, dureeMs } seulement.
 * Rend `{ executer(appelant, demande), droitsDe }` ; `appelant` = { voie, email, mentions } (mentions : celles du jeton Firebase, voie navigateur).
 */
export function creerDevisBase({ lireConfiguration, ouvrirConnexion, signaler = async () => {}, maintenant = Date.now, journal = () => {}, delaiSignalMs = DELAI_SIGNAL_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  /** Droits d'un compte qui a passé les contrôles : aujourd'hui tout (lire et écrire) ; un rôle par compte se branchera ICI. */
  const droitsDe = () => ({ lire: true, ecrire: true });

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw new ErreurDevisBase(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'pas_branchee_secret', MESSAGE_PAS_BRANCHEE);
    }
  }

  /** Signal borné à `delaiSignalMs` ; vrai s'il est passé. */
  async function envoyerSignal(espace, objet) {
    let minuteur;
    try {
      await Promise.race([
        Promise.resolve().then(() => signaler(espace, objet)),
        new Promise((_, rejeter) => { minuteur = setTimeout(() => rejeter(new Error('delai')), delaiSignalMs); }),
      ]);
      return true;
    } catch { return false; } finally { clearTimeout(minuteur); }
  }

  // ———————————————————— lectures

  const lireFamilles = (lire) => lire('familles_articles', { colonnes: [...COLONNES_FAMILLE], tri: ['nom_normalise', 'id'], limite: LIMITE_MAX }).then((r) => r.lignes);
  const lireArticle = async (lire, id) => (await lire('articles_vente', { colonnes: [...COLONNES_ARTICLE], filtres: [['id', `eq.${id}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null;
  const lireFamille = async (lire, id) => (await lire('familles_articles', { colonnes: [...COLONNES_FAMILLE], filtres: [['id', `eq.${id}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null;

  /** Lecture par lots (PR 3c-2) : `colonne` dans une liste de 1 000 ids au plus, LIMITE_MAX lignes par lecture, boucle par décalage. Jamais une lecture par id. */
  async function lireParLots(lire, table, colonne, ids, { colonnes, filtres = [], tri }) {
    const uniques = [...new Set(ids)].filter(estUuid);
    const lignes = [];
    for (let i = 0; i < uniques.length; i += LIMITE_MAX) {
      const lot = uniques.slice(i, i + LIMITE_MAX);
      for (let decalage = 0; ; decalage += LIMITE_MAX) {
        const r = await lire(table, { colonnes, filtres: [[colonne, `in.(${lot.join(',')})`], ...filtres], tri, limite: LIMITE_MAX, decalage });
        lignes.push(...r.lignes);
        if (r.lignes.length < LIMITE_MAX) break;
      }
    }
    return lignes;
  }
  /** Lignes ACTIVES de composition de ces ouvrages, triées par ouvrage, ordre, création. */
  const lireComposants = (lire, ouvrageIds) => lireParLots(lire, 'ouvrages_composants', 'ouvrage_id', ouvrageIds,
    { colonnes: [...COLONNES_COMPOSANT], filtres: [['actif', 'is.true']], tri: ['ouvrage_id', 'ordre', 'cree_le', 'id'] });
  const lireArticlesParIds = (lire, ids) => lireParLots(lire, 'articles_vente', 'id', ids, { colonnes: [...COLONNES_ARTICLE], tri: ['id'] });

  /**
   * Lignes d'articles → articles rendus. Pour les ouvrages de la liste : UNE lecture (par lots) de leurs composants, puis UNE des articles composants qui manquent
   * à la liste ; aucune requête de plus quand la liste n'a pas d'ouvrage. Rend aussi les calculs par id d'ouvrage.
   */
  async function rendreArticles(lire, lignes) {
    const ouvrages = lignes.filter((l) => l.type === TYPE_OUVRAGE);
    if (!ouvrages.length) return { articles: lignes.map((l) => articleRendu(l)), calculs: new Map() };
    const composants = await lireComposants(lire, ouvrages.map((o) => o.id));
    const connus = new Map(lignes.map((l) => [l.id, l]));
    for (const a of await lireArticlesParIds(lire, composants.map((c) => c.composant_id).filter((id) => !connus.has(id)))) connus.set(a.id, a);
    const parOuvrage = new Map();
    for (const c of composants) { if (!parOuvrage.has(c.ouvrage_id)) parOuvrage.set(c.ouvrage_id, []); parOuvrage.get(c.ouvrage_id).push(c); }
    const calculs = new Map(ouvrages.map((o) => [o.id, calculerPrixOuvrage(o, parOuvrage.get(o.id) ?? [], connus)]));
    return { articles: lignes.map((l) => articleRendu(l, calculs.get(l.id) ?? null)), calculs };
  }
  const rendreArticle = async (lire, ligne) => (ligne.type === TYPE_OUVRAGE ? (await rendreArticles(lire, [ligne])).articles[0] : articleRendu(ligne));

  /** Réponse de lire_ouvrage (et des trois gestes) : l'article, ses composants (détail du calcul) et le calcul. `ouvrage` = la ligne lue (ou rendue par l'écriture). */
  async function reponseOuvrage(lire, ouvrage) {
    const { articles, calculs } = await rendreArticles(lire, [ouvrage]);
    const c = calculs.get(ouvrage.id);
    return { ok: true, article: articles[0], composants: c.composants, calcul: { prixAchat: c.prixAchat, prixVente: c.prixVente, margeBrute: c.margeBrute, tauxMarge: c.tauxMarge, alertes: c.alertes } };
  }

  async function listerArticles(lire, d) {
    const filtres = [];
    const actif = d.actif === undefined ? true : d.actif;
    if (actif === true) filtres.push(['actif', 'is.true']);
    else if (actif === false) filtres.push(['actif', 'is.false']);
    else if (actif !== 'tous') return refus({ actif: 'Choisis actifs (true), désactivés (false) ou tous (« tous »).' });
    if (!vide(d.familleId)) {
      if (!estUuid(d.familleId)) return refus({ familleId: MESSAGE_FAMILLE_INTROUVABLE });
      const enfants = (await lire('familles_articles', { colonnes: ['id'], filtres: [['parent_id', `eq.${d.familleId}`]], tri: ['id'] })).lignes.map((f) => f.id);
      filtres.push(['famille_id', `in.(${[d.familleId, ...enfants].join(',')})`]);
    }
    if (!vide(d.recherche)) {
      if (typeof d.recherche !== 'string' || d.recherche.length > LIMITE_RECHERCHE) return refus({ recherche: `La recherche fait ${LIMITE_RECHERCHE} caractères au plus.` });
      filtres.push(['libelle', motifContient(espaces(d.recherche))]);
    }
    const limite = d.limite === undefined ? LIMITE_ARTICLES_DEFAUT : d.limite;
    if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_ARTICLES) return refus({ limite: `La limite est un entier entre 1 et ${LIMITE_ARTICLES}.` });
    const decalage = d.decalage === undefined ? 0 : d.decalage;
    if (!Number.isInteger(decalage) || decalage < 0 || decalage > 1_000_000) return refus({ decalage: 'Le décalage est un entier positif.' });
    const r = await lire('articles_vente', { colonnes: [...COLONNES_ARTICLE], filtres, tri: ['libelle_normalise', 'id'], limite, decalage, compter: true });
    return { ok: true, articles: (await rendreArticles(lire, r.lignes)).articles, total: r.total };
  }

  // ———————————————————— articles

  /** Unité saisie → forme rangée de la base, contrôlée par sa liste ; `{ unite }` ou `{ erreur }`. */
  async function uniteDeLaBase(ecr, saisie) {
    const normalisee = await ecr.rpc('normaliser_unite_vente', { t: saisie });
    const unites = await ecr.rpc('liste_unites_vente', {});
    const liste = Array.isArray(unites) ? unites : [];
    if (!normalisee || !liste.includes(normalisee)) return { erreur: `L'unité « ${String(saisie).slice(0, 20)} » n'est pas dans la liste. Unités permises : ${liste.join(', ')}.` };
    return { unite: normalisee };
  }

  /** Contrôles sans la base (structure de la saisie d'un article). */
  function controlerSaisieArticle(saisie) {
    if (!objetSimple(saisie)) return { general: 'Les champs de l\'article manquent.' };
    const erreurs = clesRefusees(saisie, Object.keys(CHAMPS_ARTICLE_ECRIVABLES));
    if (Object.keys(erreurs).length) return erreurs;
    const url = 'urlSource' in saisie ? erreurUrlSource(saisie.urlSource) : null;
    if (url) erreurs.urlSource = url;
    if ('familleId' in saisie && !vide(saisie.familleId) && !estUuid(saisie.familleId)) erreurs.familleId = MESSAGE_FAMILLE_INTROUVABLE;
    return erreurs;
  }

  /** Premier ouvrage (libellé) qui a cet article comme composant actif, ou null. */
  async function ouvrageQuiContient(lire, articleId) {
    const l = (await lire('ouvrages_composants', { colonnes: ['ouvrage_id'], filtres: [['composant_id', `eq.${articleId}`], ['actif', 'is.true']], tri: ['cree_le', 'id'], limite: 1 })).lignes[0];
    if (!l) return null;
    return (await lireArticle(lire, l.ouvrage_id))?.libelle ?? '';
  }

  /**
   * Validation complète d'une saisie (création : courant null ; modification : courant = la ligne lue) : type déduit de la famille par la colonne `type` de la base,
   * puis validerArticle (règles de l'écran), puis l'unité par la base. Rend `{ erreurs }` ou `{ ligne }` (colonnes de 014, textes vides → null).
   * Ouvrages (PR 3c-2), contrôlés ICI avant la moindre écriture : un ouvrage se crée sans prix d'achat et sans composant ; un ouvrage ne change pas de type ;
   * un article qui devient ouvrage perd son prix d'achat ; un composant actif d'un ouvrage ne devient ni ouvrage ni texte.
   */
  async function preparerArticle(ecr, familles, saisie, courant, lire) {
    const erreurs = {};
    const familleVisee = 'familleId' in saisie ? saisie.familleId : courant?.famille_id;
    const typeFamille = typeDeFamilleBase(familles, familleVisee);
    const s = { ...saisie };
    if (!courant && 'type' in s && vide(s.type)) delete s.type; // création : un type vide = pas de type (il se déduit de la famille)
    let typeTouche = 'type' in s;
    if ('type' in s && !vide(s.type)) {
      if (typeFamille && s.type !== typeFamille) erreurs.type = MESSAGE_TYPE_FAMILLE;
    } else if ('type' in s) {
      if (typeFamille) erreurs.type = MESSAGE_TYPE_DEDUIT; // modification : on ne vide pas le type tant que la famille en porte un
      s.type = null;
    } else if ('familleId' in s && typeFamille) { s.type = typeFamille; typeTouche = true; }
    const typeFinal = typeTouche ? s.type : courant?.type ?? null;
    if (Object.keys(erreurs).length) return { erreurs };
    const changeDeType = Boolean(courant) && typeTouche && (typeFinal ?? null) !== (courant.type ?? null);
    // Un ouvrage reste un ouvrage (comme l'écran de Devis 0.1.0) : aucun composant n'est retiré en silence.
    if (changeDeType && courant.type === TYPE_OUVRAGE) return { erreurs: { familleId: MESSAGE_OUVRAGE_RESTE } };
    const regles = pourRegles(familles);
    const { valeurs, erreurs: e } = validerArticle(s, { articles: [], courant: courant ? courantArticle(courant) : null, familles: regles });
    // Création : tout compte, sauf `composants` d'un ouvrage (il se crée vide : ses composants s'ajoutent ensuite, un par un) ;
    // modification : seuls les champs touchés bloquent (comme planMajArticle).
    if (!courant && valeurs.type === TYPE_OUVRAGE) delete e.composants;
    const bloquantes = courant ? Object.fromEntries(Object.entries(e).filter(([k]) => k in s)) : e;
    if (Object.keys(bloquantes).length) return { erreurs: bloquantes };
    // Un composant actif d'un ouvrage ne devient ni ouvrage ni texte (refus avant d'écrire ; la base reste le filet).
    if (changeDeType && (typeFinal === TYPE_OUVRAGE || typeFinal === TYPE_TEXTE)) {
      const libelle = await ouvrageQuiContient(lire, courant.id);
      if (libelle !== null) return { erreurs: { familleId: typeFinal === TYPE_OUVRAGE ? messageComposantDevientOuvrage(libelle) : messageComposantDevientTexte(libelle) } };
    }
    // Unité : normalisée et contrôlée par la base (message qui liste les unités permises). Une ligne de texte sans unité : pas d'appel.
    let unite = null;
    const uniteTouchee = !courant || 'unite' in s;
    if (uniteTouchee && !vide(valeurs.unite)) {
      const u = await uniteDeLaBase(ecr, valeurs.unite);
      if (u.erreur) return { erreurs: { unite: u.erreur } };
      unite = u.unite;
    } else if (uniteTouchee && valeurs.type !== TYPE_TEXTE) {
      return { erreurs: { unite: 'Choisis une unité (exemple : m², h, forfait).' } };
    }
    const tout = {
      libelle: valeurs.libelle, unite, prix_achat: valeurs.prixAchat, code: nullSiVide(valeurs.code), taux_tva: valeurs.tauxTva, type: valeurs.type, marge: valeurs.marge,
      reference: nullSiVide(valeurs.reference), marque: nullSiVide(valeurs.marque), famille_id: nullSiVide(valeurs.familleId), url_source: nullSiVide(s.urlSource),
    };
    if (!courant) return { ligne: tout, code: tout.code };
    // Modification : seulement les colonnes des champs touchés (et le type quand il suit la famille).
    const ligne = {};
    for (const k of Object.keys(s)) ligne[CHAMPS_ARTICLE_ECRIVABLES[k]] = tout[CHAMPS_ARTICLE_ECRIVABLES[k]];
    if (typeTouche) ligne.type = tout.type;
    if (changeDeType && typeFinal === TYPE_OUVRAGE) ligne.prix_achat = null; // un ouvrage n'a pas de prix d'achat (contrainte articles_vente_ouvrage_sans_prix_achat)
    return { ligne, code: 'code' in s ? tout.code : courant.code };
  }

  /** Mise à jour d'une ligne avec la garde « modifié entre-temps » ; 0 ligne : relue → conflit ou introuvable. */
  async function modifierAvecGarde(lire, ecr, table, id, attendu, corps, colonnes, cle) {
    const ligne = await ecr.modifier(table, id, attendu, corps, [...colonnes]);
    if (ligne) return { ok: true, [cle]: table === 'articles_vente' ? await rendreArticle(lire, ligne) : versCamel(ligne), ecrit: table === 'articles_vente' ? 'articles' : 'familles' };
    const relue = table === 'articles_vente' ? await lireArticle(lire, id) : await lireFamille(lire, id);
    return relue ? refus({ general: MESSAGES_CONFLIT[table].conflit }, 'conflit') : refus({ general: MESSAGES_CONFLIT[table].introuvable }, 'introuvable');
  }

  // ———————————————————— familles

  function controlerTypeFamille(type, parentId) {
    if (vide(type)) return null;
    if (!vide(parentId)) return 'Le type se pose seulement au premier niveau : une sous-famille prend celui de sa famille.';
    if (!TYPES.includes(type)) return `Le type « ${String(type).slice(0, 30)} » n'existe pas. Choisis parmi : ${TYPES.join(', ')}.`;
    return null;
  }

  // ———————————————————— actions

  /** Contrôles de la demande sans la base. Rend un refus ({ ok: false, … }) ou null. */
  function controlerDemande(action, d) {
    const erreurs = clesRefusees(Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'action')), CLES_DEMANDE[action]);
    if (Object.keys(erreurs).length) return refus(erreurs);
    const avecId = ['lire_article', 'modifier_article', 'activer_article', 'renommer_famille', 'activer_famille', 'lire_ouvrage'].includes(action);
    const deFamille = action.endsWith('_famille');
    if (avecId && !estUuid(d.id)) return refus({ general: deFamille ? MESSAGES_CONFLIT.familles_articles.introuvable : MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    if (ACTIONS_COMPOSITION.includes(action)) {
      if (!estUuid(d.ouvrageId)) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      if (!estUuid(d.composantId)) return refus({ composantId: MESSAGE_COMPOSANT_INCONNU });
    }
    if (['modifier_article', 'activer_article', 'renommer_famille', 'activer_famille', ...ACTIONS_COMPOSITION].includes(action) && !borneAttendu(d.attendu)) return refus({ attendu: MESSAGE_ATTENDU });
    if (['activer_article', 'activer_famille'].includes(action) && typeof d.actif !== 'boolean') return refus({ actif: 'Dis s\'il faut activer (true) ou désactiver (false).' });
    if (action === 'creer_article') { const e = controlerSaisieArticle(d.article); if (Object.keys(e).length) return refus(e); }
    if (action === 'modifier_article') {
      if (!objetSimple(d.patch) || !Object.keys(d.patch).length) return refus({ general: 'Rien à modifier.' });
      const e = controlerSaisieArticle(d.patch);
      if (Object.keys(e).length) return refus(e);
    }
    if (action === 'creer_famille') {
      if (!vide(d.parentId) && !estUuid(d.parentId)) return refus({ parentId: MESSAGE_PARENT_INTROUVABLE });
      const t = controlerTypeFamille(d.type, d.parentId);
      if (t) return refus({ type: t });
    }
    return null;
  }

  const ACTIONS = {
    lister_articles: (lire, ecr, d) => listerArticles(lire, d),
    async lire_article(lire, ecr, d) {
      const a = await lireArticle(lire, d.id);
      return a ? { ok: true, article: await rendreArticle(lire, a) } : refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    },
    async creer_article(lire, ecr, d, ctx) {
      const familles = await lireFamilles(lire);
      const p = await preparerArticle(ecr, familles, d.article, null, lire);
      if (p.erreurs) return refus(p.erreurs);
      ctx.code = p.code;
      const ligne = await ecr.inserer('articles_vente', p.ligne, [...COLONNES_ARTICLE]);
      return { ok: true, article: articleRendu(ligne), ecrit: 'articles' }; // un ouvrage neuf n'a encore aucun composant : pas de lecture
    },
    async modifier_article(lire, ecr, d, ctx) {
      const courant = await lireArticle(lire, d.id);
      if (!courant) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      const familles = await lireFamilles(lire);
      const p = await preparerArticle(ecr, familles, d.patch, courant, lire);
      if (p.erreurs) return refus(p.erreurs);
      ctx.code = p.code;
      return modifierAvecGarde(lire, ecr, 'articles_vente', d.id, d.attendu, p.ligne, COLONNES_ARTICLE, 'article');
    },
    async activer_article(lire, ecr, d, ctx) {
      const courant = await lireArticle(lire, d.id);
      if (!courant) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      ctx.code = courant.code; // réactiver un article dont le code a été repris : le message cite SON code
      return modifierAvecGarde(lire, ecr, 'articles_vente', d.id, d.attendu, { actif: d.actif }, COLONNES_ARTICLE, 'article');
    },
    async lister_familles(lire) {
      return { ok: true, familles: (await lireFamilles(lire)).map(versCamel) };
    },
    async creer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const parentId = vide(d.parentId) ? null : d.parentId;
      if (parentId) {
        const parent = familles.find((f) => f.id === parentId);
        if (!parent) return refus({ parentId: MESSAGE_PARENT_INTROUVABLE });
        if (parent.parent_id) return refus({ parentId: MESSAGE_DEUX_NIVEAUX });
        if (parent.actif === false) return refus({ parentId: `Réactive d'abord « ${parent.nom} ».` });
      }
      const erreur = erreursFamille(d.nom, pourRegles(familles), { parentId: parentId ?? '' });
      if (erreur) return refus({ nom: erreur });
      const ligne = await ecr.inserer('familles_articles', { nom: espaces(d.nom), parent_id: parentId, type: vide(d.type) ? null : d.type }, [...COLONNES_FAMILLE]);
      return { ok: true, famille: versCamel(ligne), ecrit: 'familles' };
    },
    async renommer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const f = familles.find((x) => x.id === d.id);
      if (!f) return refus({ general: MESSAGES_CONFLIT.familles_articles.introuvable }, 'introuvable');
      const erreur = erreursFamille(d.nom, pourRegles(familles), { sauf: d.id, parentId: f.parent_id ?? '' });
      if (erreur) return refus({ nom: erreur });
      return modifierAvecGarde(lire, ecr, 'familles_articles', d.id, d.attendu, { nom: espaces(d.nom) }, COLONNES_FAMILLE, 'famille');
    },
    async activer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const f = familles.find((x) => x.id === d.id);
      if (!f) return refus({ general: MESSAGES_CONFLIT.familles_articles.introuvable }, 'introuvable');
      // Il reste toujours au moins une famille de premier niveau active (même règle que l'écran : planDesactiverFamille).
      if (d.actif === false && !f.parent_id && f.actif !== false && !familles.some((x) => x.id !== f.id && !x.parent_id && x.actif !== false)) return refus({ general: ERREUR_DERNIERE_FAMILLE });
      return modifierAvecGarde(lire, ecr, 'familles_articles', d.id, d.attendu, { actif: d.actif }, COLONNES_FAMILLE, 'famille');
    },
    async lister_unites(lire, ecr) {
      const u = await ecr.rpc('liste_unites_vente', {});
      return { ok: true, unites: Array.isArray(u) ? u : [] };
    },
    /**
     * Les familles de départ (celles de Devis 0.1.0, FAMILLES_PAR_DEFAUT, jamais recopiées à la main) : 7 familles de premier niveau avec leur type, puis leurs 35 sous-familles,
     * `cle_depart` = l'identifiant de départ (« famille-1 », « famille-1-2 »), dans UNE transaction. Seulement dans un catalogue SANS aucune famille (active ou non) ;
     * deux appels simultanés : le second tombe sur un index unique de 014 (le nom, contrôlé en premier, ou cle_depart) → « déjà posées » (traduire, ctx.depart).
     * `cle_depart` n'est écrivable QUE par cette action (pas dans CHAMPS_FAMILLE_ECRIVABLES).
     */
    async poser_familles_depart(lire, ecr, d, ctx) {
      if ((await lireFamilles(lire)).length) return refus({ general: MESSAGE_DEPART_NON_VIDE });
      ctx.depart = true;
      const uuids = new Map();
      for (const f of FAMILLES_PAR_DEFAUT.filter((x) => !x.parentId)) {
        const l = await ecr.inserer('familles_articles', { nom: f.nom, parent_id: null, type: typeDeFamille(FAMILLES_PAR_DEFAUT, f.id), cle_depart: f.id }, [...COLONNES_FAMILLE]);
        uuids.set(f.id, l.id);
      }
      for (const f of FAMILLES_PAR_DEFAUT.filter((x) => x.parentId)) {
        await ecr.inserer('familles_articles', { nom: f.nom, parent_id: uuids.get(f.parentId), type: null, cle_depart: f.id }, [...COLONNES_FAMILLE]);
      }
      return { ok: true, familles: (await lireFamilles(lire)).map(versCamel), ecrit: 'familles' };
    },
    /** Un ouvrage, ses composants actifs (détail du calcul) et son calcul. `article.modifieLe` = l'« attendu » du geste suivant. */
    async lire_ouvrage(lire, ecr, d) {
      const a = await lireArticle(lire, d.id);
      if (!a) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      if (a.type !== TYPE_OUVRAGE) return refus({ general: MESSAGE_PAS_OUVRAGE }, 'introuvable');
      return reponseOuvrage(lire, a);
    },
    ajouter_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'ajouter'),
    modifier_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'modifier'),
    retirer_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'retirer'),
  };

  /** Quantité saisie (nombre, ou texte français « 2,5 ») : `{ quantite }` ou `{ erreur }` (phrases d'erreursOuvrage de 0.1.0 ; trop grande : mot proposé). */
  function lireQuantite(brute, composantId, libelle) {
    const n = lireNombre(brute);
    if (n !== null && n > QUANTITE_MAX) return { erreur: MESSAGE_QUANTITE_TROP_GRANDE };
    const e = erreursOuvrage({ composants: [{ articleId: composantId, quantite: n }] }, { [composantId]: { libelle, actif: true } });
    return e.length ? { erreur: e[0] } : { quantite: n };
  }

  /**
   * Les trois gestes de composition, dans un ordre FIXE (une transaction chacun) :
   *  1. lire l'ouvrage (introuvable, pas un ouvrage, désactivé : refus) ;
   *  2. lire ses lignes actives et l'article composant, puis CONTRÔLER. Aucune écriture jusque-là : un refus ne laisse rien dans la base ;
   *  3. verrouiller et dater l'ouvrage : une mise à jour SANS changement (`type` = 'ouvrage', relu à l'étape 1) avec la garde « modifié entre-temps ».
   *     Elle prend le verrou de la ligne et avance `modifie_le` (déclencheur du socle), sans ligne de journal. C'est la garde de concurrence et la PREMIÈRE écriture
   *     (porte-requetes.js n'offre pas `for update` : décision prise seul, PR 3c-2). 0 ligne : conflit ou introuvable, rien n'est écrit ;
   *  4. écrire la ligne du composant (insertion, ou modification par son id et sa date ; jamais de suppression). Après l'étape 3, tout refus est LEVÉ (RefusAnnule) ;
   *  5. relire et rendre la forme de lire_ouvrage, avec le NOUVEL `article.modifieLe`, et un signal « articles ».
   */
  async function composer(lire, ecr, d, ctx, geste) {
    const ouvrage = await lireArticle(lire, d.ouvrageId);
    if (!ouvrage) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    if (ouvrage.type !== TYPE_OUVRAGE) return refus({ general: MESSAGE_PAS_OUVRAGE });
    if (ouvrage.actif === false) return refus({ general: MESSAGE_OUVRAGE_DESACTIVE });
    const lignes = await lireComposants(lire, [ouvrage.id]);
    const ligne = lignes.find((l) => l.composant_id === d.composantId) ?? null;
    const composant = await lireArticle(lire, d.composantId);
    ctx.libelleComposant = composant?.libelle ?? '';
    const erreurs = {};
    let quantite = null;
    if (geste === 'ajouter') {
      const articles = composant ? { [composant.id]: pourCalcul(composant) } : {};
      const seul = erreursOuvrage({ id: ouvrage.id, composants: [{ articleId: d.composantId, quantite: 1 }] }, articles);
      if (seul.length) erreurs.composantId = seul[0];
      else if (ligne) erreurs.composantId = erreursOuvrage({ id: ouvrage.id, composants: [{ articleId: d.composantId, quantite: 1 }, { articleId: d.composantId, quantite: 1 }] }, articles).find((m) => !seul.includes(m));
      else if (lignes.length >= MAX_COMPOSANTS) erreurs.composantId = MESSAGE_PLAFOND_COMPOSANTS;
    } else if (!ligne) erreurs.composantId = MESSAGE_COMPOSANT_ABSENT;
    if (geste !== 'retirer' && !erreurs.composantId) {
      const q = lireQuantite(d.quantite, d.composantId, composant?.libelle ?? '');
      if (q.erreur) erreurs.quantite = q.erreur;
      else quantite = q.quantite;
    }
    if (Object.keys(erreurs).length) return refus(erreurs);
    // 3. verrou daté de l'ouvrage (première écriture).
    const verrou = await ecr.modifier('articles_vente', ouvrage.id, d.attendu, { type: TYPE_OUVRAGE }, [...COLONNES_ARTICLE]);
    if (!verrou) {
      const relue = await lireArticle(lire, ouvrage.id);
      return relue ? refus({ general: MESSAGES_CONFLIT.articles_vente.conflit }, 'conflit') : refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    }
    // 4. la ligne du composant ; plus aucun `return refus` à partir d'ici.
    if (geste === 'ajouter') {
      const ordre = Math.min(lignes.reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1, ORDRE_MAX);
      await ecr.inserer('ouvrages_composants', { ouvrage_id: ouvrage.id, composant_id: d.composantId, quantite, ordre }, [...COLONNES_COMPOSANT]);
    } else {
      const corps = geste === 'modifier' ? { quantite } : { actif: false };
      const date = ligne.modifie_le instanceof Date ? ligne.modifie_le.toISOString() : ligne.modifie_le;
      const ecrite = await ecr.modifier('ouvrages_composants', ligne.id, date, corps, [...COLONNES_COMPOSANT]);
      if (!ecrite) throw new RefusAnnule(refus({ general: MESSAGES_CONFLIT.articles_vente.conflit }, 'conflit'));
    }
    // 5. relecture (le verrou rend la ligne de l'ouvrage avec son nouveau modifie_le).
    return { ...(await reponseOuvrage(lire, verrou)), ecrit: 'articles' };
  }

  /** Erreur levée dans la transaction (déjà annulée) → réponse { ok: false } ou ErreurDevisBase. Jamais le texte de `pg`. `ctx.code` : le code de l'article de la demande. */
  function traduire(e, ctx) {
    if (e instanceof RefusAnnule) return { reponse: e.reponse, code: e.reponse?.code ?? 'saisie' };
    if (e instanceof ErreurDevisBase) return { erreur: e, code: e.code };
    if (e instanceof ErreurPorte) {
      if (e.code === 'relation_inconnue' || e.code === 'fonction_inconnue') return { erreur: new ErreurDevisBase('pas_installe', MESSAGE_PAS_INSTALLE), code: 'pas_installe' };
      return { erreur: new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE), code: String(e.code).slice(0, 40) };
    }
    if (e instanceof ErreurConnexionBase) return { erreur: new ErreurDevisBase('base', MESSAGE_SOUCI), code: 'base_injoignable' };
    const code = typeof e?.code === 'string' ? e.code : '';
    const contrainte = typeof e?.constraint === 'string' ? e.constraint : '';
    if (code === '23505') {
      const champ = Object.hasOwn(CONTRAINTES_UNIQUES, contrainte) ? CONTRAINTES_UNIQUES[contrainte] : 'general';
      // Familles de départ : un second appel simultané tombe sur l'index du nom (créé avant celui de cle_depart, donc contrôlé en premier) ou sur cle_depart.
      if (contrainte === 'familles_articles_cle_depart_unique' || (contrainte === 'familles_articles_nom_unique' && ctx.depart)) return { reponse: refus({ general: MESSAGE_DEPART_DEJA }), code };
      let message = 'Doublon refusé par la base.';
      if (contrainte === 'articles_vente_code_unique') message = `Le code « ${String(ctx.code ?? '').slice(0, 40)} » est déjà utilisé par un article actif.`;
      else if (contrainte === 'familles_articles_nom_unique') message = 'Une famille porte déjà ce nom à cet endroit.';
      else if (contrainte === 'ouvrages_composants_unique') message = messageDoublon(String(ctx.libelleComposant ?? '').slice(0, 200));
      return { reponse: refus({ [champ]: message }), code };
    }
    if (code === '23503') {
      const [champ, message] = Object.hasOwn(CONTRAINTES_ETRANGERES, contrainte) ? CONTRAINTES_ETRANGERES[contrainte] : ['general', 'Élément lié introuvable.'];
      return { reponse: refus({ [champ]: message }), code };
    }
    if (code === '23514') {
      const champ = Object.hasOwn(CONTRAINTES_CHECK, contrainte) ? CONTRAINTES_CHECK[contrainte] : null;
      return { reponse: refus(champ ? { [champ]: `Valeur refusée : ${champ}.` } : { general: 'Valeur refusée par la base.' }), code };
    }
    if (code === 'P0001') {
      const detail = typeof e.detail === 'string' ? e.detail : '';
      const [champCarte, message] = Object.hasOwn(DETAILS_P0001, detail) ? DETAILS_P0001[detail] : ['general', MESSAGE_REFUS_BASE];
      const champ = ctx.action === 'modifier_article' && DETAILS_FAMILLE_MODIFICATION.includes(detail) ? 'familleId' : champCarte;
      const texte = detail === 'composant_texte' && champ === 'familleId' ? 'Cet article est un composant d’un ouvrage : une ligne de texte n’a pas de prix. Retire-le d’abord de cet ouvrage.' : message;
      return { reponse: refus({ [champ]: texte }), code: detail.slice(0, 40) || 'P0001' };
    }
    if (code === '42501') return { erreur: new ErreurDevisBase('acces_base', MESSAGE_ACCES_BASE), code };
    return { erreur: new ErreurDevisBase('base', MESSAGE_SOUCI), code: /^[0-9A-Z]{5}$/.test(code) ? code : 'erreur' };
  }

  /** Un appel : contrôles (voie, action, compte, configuration, mentions, droits) AVANT d'ouvrir la base, puis UNE transaction, puis le signal. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && ACTIONS_DEVISBASE.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const echouer = (erreur) => { noter(erreur.code === 'base' ? 'erreur' : 'refus', erreur.code); throw erreur; };
    if (!VOIES_DEVISBASE.includes(appelant?.voie)) echouer(new ErreurDevisBase('voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) echouer(new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const email = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!email) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    let config;
    try { config = await configuration(); } catch (e) { echouer(e); }
    // Mentions posées par baseAccorderAcces (comme la porte navigateur) : sans elles, ce compte n'a pas la base de CET espace.
    if (appelant.voie === 'navigateur' && (appelant.mentions?.role !== 'authenticated' || appelant.mentions?.espace_base !== config.espace)) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    const lecture = ACTIONS_LECTURE.includes(action);
    if (droitsDe(email)[lecture ? 'lire' : 'ecrire'] !== true) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    const avant = controlerDemande(action, d);
    if (avant) { noter('refus', avant.code ?? 'saisie'); return avant; }

    const ctx = { code: null, depart: false, action, libelleComposant: '' };
    let resultat;
    try {
      resultat = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: email }, lecture, (cx, cat) => ACTIONS[action](lecteurDevisBase(cx, cat), ecrivainDevisBase(cx, cat), d, ctx));
    } catch (e) {
      const t = traduire(e, ctx);
      if (t.reponse) { noter('refus', t.code); return t.reponse; }
      noter(t.erreur.code === 'base' ? 'erreur' : 'refus', t.code);
      throw t.erreur;
    }
    if (!resultat.ok) { noter('refus', resultat.code ?? 'saisie'); return resultat; }
    const { ecrit, ...reponse } = resultat;
    if (ecrit && !(await envoyerSignal(config.espace, ecrit))) noter('signal_echec');
    noter('ok');
    return reponse;
  }

  return { executer, droitsDe };
}
