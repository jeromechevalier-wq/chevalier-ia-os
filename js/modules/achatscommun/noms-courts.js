// Code partagé des modules Achats (migration 062, décision de Jérôme du 06/12/2026) : le NOM COURT d'un fournisseur et d'un article fournisseur.
// UNE seule règle d'affichage pour tous les écrans : nom court s'il existe, sinon vrai nom ; le vrai nom reste en infobulle, dans la fiche, les exports et la recherche.
// Aucune vue de la base n'est touchée : le nom court est lu À PART, dans un petit dictionnaire (quelques dizaines de lignes : seulement celles qui ont un nom court).
// Le nom affiché ne sert JAMAIS de clé de regroupement, de tri de départage ni d'égalité (clés = identifiants et vrai nom normalisé, voir cleFournisseur).
// Jamais d'import d'un module vers un autre : tous les écrans importent ce fichier depuis achatscommun/. La coupe « … » est faite par l'écran, jamais ici.
import { estBaseSupabase } from './base-supabase.js';

export const LIMITE_NOM_COURT_FOURNISSEUR = 14;
export const LIMITE_NOM_COURT_ARTICLE = 24;
export const TEXTE_PAS_DE_NOM_COURT = 'Pas de nom court : les listes affichent le nom complet.';
export const RAISON_NOM_COURT_ABSENT = 'Le nom court sera disponible après la mise à jour de la base.';
export const RAISON_NOM_COURT_SUPABASE = 'Pas disponible sur cette base.';
export const AIDE_NOM_COURT = 'Affiché dans les tableaux à la place du nom complet. Le nom complet n’est jamais modifié.';
export const AVERTISSEMENT_DOUBLON_FOURNISSEUR = 'Un autre fournisseur porte déjà ce nom court : le nom complet reste visible au survol.';
export const AVERTISSEMENT_DOUBLON_ARTICLE = 'Un autre article de ce fournisseur porte déjà ce nom court : le nom complet reste visible au survol.';
/** Délai maximal d'attente du dictionnaire par un écran (il se lit en parallèle de sa lecture principale) : au-delà, vrais noms. */
export const DELAI_DICTIONNAIRE_MS = 3000;

const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Le vrai nom comparé : sans casse ni accents ni espaces en trop. */
export const normaliserNom = sansAccents;

/** Un dictionnaire vide (rien à appliquer : tous les écrans montrent les vrais noms). */
export const dictionnaireVide = () => ({
  fournisseurs: new Map(), articles: new Map(), articleFournisseur: new Map(), parSiren: new Map(), parAgence: new Map(), parNom: new Map(), definitif: false, supabase: false,
  fournisseursAbsent: false, articlesAbsent: false, // la colonne n'existe pas (400, 403, 404) : le champ « Nom court » de la fiche est grisé
});

const texteOuNul = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Construit le dictionnaire depuis les lignes lues. `fournisseurs` : { id, siren, nom, nom_court } ; `articles` : { id, nom_court } ; `agences` : { id, fournisseur_id }.
 * Deux fournisseurs de même vrai nom normalisé : le nom court n'est PAS appliqué par le nom (vrai nom), jamais une fausse application.
 */
export function construireDictionnaire({ fournisseurs = [], articles = [], agences = [] } = {}) {
  const d = dictionnaireVide();
  const parNom = new Map();
  for (const f of fournisseurs) {
    const court = texteOuNul(f?.nom_court);
    if (!f?.id || !court) continue;
    d.fournisseurs.set(f.id, court);
    const siren = String(f.siren ?? '').replace(/\D/g, '');
    if (siren.length === 9) d.parSiren.set(siren, court);
    const cle = normaliserNom(f.nom);
    if (cle) parNom.set(cle, parNom.has(cle) ? null : court);
  }
  for (const [cle, court] of parNom) if (court) d.parNom.set(cle, court);
  for (const a of agences) {
    const court = d.fournisseurs.get(a?.fournisseur_id);
    if (a?.id && court) d.parAgence.set(a.id, court);
  }
  for (const a of articles) {
    const court = texteOuNul(a?.nom_court);
    if (a?.id && court) { d.articles.set(a.id, court); if (a.fournisseur_id) d.articleFournisseur.set(a.id, a.fournisseur_id) }
  }
  return d;
}

// ---------------------------------------------------------------- l'API pure
/** Nom du fournisseur à afficher : le nom court (par identifiant), sinon le vrai nom. */
export const nomFournisseurAffiche = ({ id, nom } = {}, dico) => (id && dico?.fournisseurs?.get(id)) || nom || '';
/** Pour une facture (vue sans identifiant) : le SIREN (9 premiers chiffres du SIRET de l'agence) donne le fournisseur ; sinon le vrai nom. */
export function nomFournisseurParSiren(siretOuSiren, dico, vrai = '') {
  const s = String(siretOuSiren ?? '').replace(/\D/g, '').slice(0, 9);
  return (s.length === 9 && dico?.parSiren?.get(s)) || vrai || '';
}
/** Pour une ligne de prix : l'agence (`etablissement_id`) donne son fournisseur ; sinon le vrai nom. */
export const nomFournisseurParAgence = (etablissementId, dico, vrai = '') => (etablissementId && dico?.parAgence?.get(etablissementId)) || vrai || '';
/** DERNIER RECOURS (ni identifiant, ni SIREN, ni agence) : le vrai nom normalisé est exactement celui d'un seul fournisseur qui a un nom court ; sinon le vrai nom. */
export function nomFournisseurParNom(nom, dico) {
  const cle = normaliserNom(nom);
  return (cle && dico?.parNom?.get(cle)) || nom || '';
}
/** Désignation à afficher : le nom court de l'article fournisseur (par identifiant), sinon la vraie désignation. */
export const designationAffichee = ({ id, designation } = {}, dico) => (id && dico?.articles?.get(id)) || designation || '';
/** `{ texte, titre }` : `texte` = nom court ou vrai nom ; `titre` (infobulle) = le vrai nom SEULEMENT quand un nom court est affiché, jamais un texte qui se répète. */
export function libelleAvecSurvol(court, vrai) {
  const c = texteOuNul(court);
  const v = typeof vrai === 'string' ? vrai : '';
  if (c && c !== v) return { texte: c, titre: v };
  return { texte: v, titre: '' };
}
/** Texte cherché par les moteurs de recherche : le vrai nom ET le nom court (on trouve par l'un ou par l'autre). */
export const texteRecherche = (vrai, court) => [vrai, court].filter((t) => typeof t === 'string' && t.trim()).join(' ');
/** Le nom court (ou rien) d'un fournisseur / d'un article, pour les exports et les fiches. */
export const nomCourtFournisseur = (id, dico) => (id && dico?.fournisseurs?.get(id)) || '';
export const nomCourtArticle = (id, dico) => (id && dico?.articles?.get(id)) || '';

/** Un autre fournisseur porte-t-il déjà ce nom court ? (avertissement, jamais un blocage). Comparaison sans casse ni accents. */
export function nomCourtFournisseurPris(court, idCourant, dico) {
  const c = normaliserNom(court);
  if (!c) return false;
  for (const [id, n] of dico?.fournisseurs ?? []) if (id !== idCourant && normaliserNom(n) === c) return true;
  return false;
}
/** Un autre article DU MÊME fournisseur porte-t-il déjà ce nom court ? `fournisseurDe` : id d'article → id de fournisseur. */
export function nomCourtArticlePris(court, idCourant, fournisseurId, dico, fournisseurDe) {
  const c = normaliserNom(court);
  if (!c || !fournisseurId || typeof fournisseurDe !== 'function') return false;
  for (const [id, n] of dico?.articles ?? []) if (id !== idCourant && normaliserNom(n) === c && fournisseurDe(id) === fournisseurId) return true;
  return false;
}

/** Saisie → valeur envoyée : espaces rangés ; vide = null (retour au vrai nom). */
export const normaliserSaisieNomCourt = (saisie) => texteOuNul(String(saisie ?? '').replace(/[\u00a0\s]+/g, ' '));
/** Compteur visible dans le champ : « 9 / 14 ». */
export const compteurNomCourt = (saisie, limite) => `${[...String(saisie ?? '')].length} / ${limite}`;

// ---------------------------------------------------------------- la lecture (à part, tolérante, jamais d'exception)
const STATUTS_DEFINITIFS = [400, 403, 404];
/** PERF1 · P5 : les deux lectures du dictionnaire (table, colonnes, filtre, tri), à un seul endroit : lues aussi par le plan de la page d'une facture (lectures-page.js). */
export const LECTURES_NOMS_COURTS = Object.freeze([
  Object.freeze({ table: 'fournisseurs', colonnes: Object.freeze(['id', 'siren', 'nom', 'nom_court']) }),
  Object.freeze({ table: 'articles_fournisseur', colonnes: Object.freeze(['id', 'fournisseur_id', 'nom_court']) }),
]);
export const FILTRES_NOMS_COURTS = Object.freeze([Object.freeze(['nom_court', 'neq', ''])]);
const statutDe = (e) => e?.statut ?? e?.status ?? null;

async function lireUne(c, table, colonnes) {
  try {
    const r = await c.lire(table, { colonnes: [...colonnes], filtres: FILTRES_NOMS_COURTS.map((f) => [...f]), tri: ['id'] });
    if (r.tronque) return { lignes: [], ok: false, definitif: false }; // jamais un dictionnaire partiel
    return { lignes: r.lignes ?? [], ok: true, definitif: false };
  } catch (e) {
    return { lignes: [], ok: false, definitif: STATUTS_DEFINITIFS.includes(statutDe(e)) };
  }
}

/** Lit le dictionnaire : deux lectures traitées séparément (l'échec des articles ne retire pas les noms courts des fournisseurs). `definitif` : la colonne n'existe pas (migration pas installée) ou la base est Supabase. */
export async function lireNomsCourts(client) {
  if (!client) return dictionnaireVide();
  if (estBaseSupabase(client)) return { ...dictionnaireVide(), definitif: true, supabase: true, fournisseursAbsent: true, articlesAbsent: true };
  const [f, a] = await Promise.all([
    lireUne(client, LECTURES_NOMS_COURTS[0].table, LECTURES_NOMS_COURTS[0].colonnes),
    lireUne(client, LECTURES_NOMS_COURTS[1].table, LECTURES_NOMS_COURTS[1].colonnes),
  ]);
  // Pas de lecture des agences ici (une lecture de plus dans chaque écran) : les écrans qui ont déjà leurs agences passent par le SIREN ou par `construireDictionnaire({ agences })`.
  const agences = [];
  const d = construireDictionnaire({ fournisseurs: f.lignes, articles: a.lignes, agences });
  d.fournisseursAbsent = !f.ok && f.definitif;
  d.articlesAbsent = !a.ok && a.definitif;
  d.definitif = d.fournisseursAbsent || d.articlesAbsent;
  return d;
}

// Un dictionnaire par base, partagé par tous les écrans de la session (chaque écran fabrique son propre client : la clé est celle de la BASE, `client.cleBase()`).
// Péremption : 60 s au plus ; si une autre personne change un nom court, un écran déjà ouvert garde l'ancien jusqu'à son prochain chargement (limite connue).
const DUREE_CACHE_MS = 60_000;
const cachesParObjet = new WeakMap(); // clients sans clé de base (tests)
const cachesParCle = new Map();
const abonnes = new Set();
const cleDe = (client) => { try { return typeof client.cleBase === 'function' ? client.cleBase() : null; } catch { return null; } };

/** Le dictionnaire de cette base, lu une fois au premier besoin. */
export function dictionnaireDe(client) {
  if (!client || typeof client !== 'object') return Promise.resolve(dictionnaireVide());
  const cle = cleDe(client);
  const maintenant = Date.now();
  const entree = cle ? cachesParCle.get(cle) : cachesParObjet.get(client);
  if (entree && maintenant - entree.instant < DUREE_CACHE_MS) return entree.promesse;
  const neuf = { instant: maintenant, promesse: lireNomsCourts(client).catch(() => dictionnaireVide()) };
  if (cle) cachesParCle.set(cle, neuf); else cachesParObjet.set(client, neuf);
  return neuf.promesse;
}
/** Attente PLAFONNÉE (EN PARALLÈLE de la lecture principale de l'écran : Promise.all) : après le délai, dictionnaire vide, l'écran s'affiche avec les vrais noms. */
export async function attendreNomsCourts(client, delai = DELAI_DICTIONNAIRE_MS) {
  let minuterie;
  const limite = new Promise((resolve) => { minuterie = setTimeout(() => resolve(dictionnaireVide()), delai); });
  try { return await Promise.race([dictionnaireDe(client), limite]); } finally { clearTimeout(minuterie); }
}
/** Après toute écriture d'un nom court faite ICI : le dictionnaire se relit et les écrans ouverts se redessinent (`surNomsCourtsChanges`). */
export function invaliderNomsCourts(client) {
  if (client && typeof client === 'object') { const cle = cleDe(client); if (cle) cachesParCle.delete(cle); else cachesParObjet.delete(client); }
  for (const f of [...abonnes]) { try { f(); } catch { /* un écran fermé ne bloque pas les autres */ } }
}
/** Un écran s'abonne pour se redessiner ; rend la fonction qui se désabonne. */
export function surNomsCourtsChanges(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}
