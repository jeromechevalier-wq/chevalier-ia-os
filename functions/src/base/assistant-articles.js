// C5-1 (16/12/2026) : les LECTURES des articles des Achats par l'assistant (outils lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat).
// Aucune écriture ICI (les écritures, C5-2 : assistant-articles-ecritures.js, qui reçoit lireDerniersPrix et lireUnites par `aides`, sans recopier leur règle).
// Lecture seule : aucune requête SQL écrite à la main (seulement le lecteur de l'assistant, `lire`, et la fonction liste_unites nommée par RPC_ASSISTANT).
// Aucune règle métier nouvelle : l'état d'un article, le dernier prix, le prix ramené et la comparaison des prix reprennent MOT POUR MOT les règles de l'écran Articles
// (js/modules/achatsarticles/logique.js : etatArticle, construireListe, statistiquesLignes, prixRamene, comparerPrix). Le serveur n'importe pas ce fichier (il n'est pas
// copié dans functions/) : les règles sont réécrites ici, et un test compare les deux sur le même jeu (tests/mcp-achats-articles.test.js).
// Vocabulaire : « article de fournisseur » (articles_fournisseur), « article interne » (articles_reference), « contenu » (= 1 ÷ coefficient). Le mot et le champ « coefficient »
// ne sortent JAMAIS d'ici. Donnée manquante : null + une raison à côté, jamais un champ qui disparaît. Journal : action, statut, code seulement.
import { correspondSaisie, exact } from '../../partage/recherche-texte.js';
import { RPC_ASSISTANT } from './porte-base.js';
import { sqlRpc, resultatRpc } from './porte-requetes.js';
import { normaliser } from '../../partage/achats-logique.js';
import { PARAMETRES_ARTICLES, TRIS_ECRAN_NON_TENUS, TRIS_ARTICLES_OUTIL, garderChampsArticle, CHAMPS_AVEC_PRIX, SENS_NATUREL_ARTICLES, ADRESSE_ECRAN_ARTICLES, ETAT_ADRESSE_ARTICLES } from '../mcp/outils/liste-articles.js';
import { decouperPage, resumer, ErreurParametre } from '../mcp/outils/parametres-liste.js';
import { COLONNES_CALCUL_SURCOUT, RAISONS_SURCOUT, raisonsHorsCalcul, lireCalcul, raisonsSurcout } from '../../partage/achats-calcul-surcout.js';
import { VUE_CARNETS, LECTURE_CARNETS_ANNUELS, coutHaussesParArticle } from './cout-hausses-assistant.js';

/** La fonction de la base qui rend la liste fermée des unités d'un article interne (009, 095) : nommée par la liste blanche, jamais par un argument. */
const FONCTION_UNITES = RPC_ASSISTANT.find((n) => n === 'liste_unites');

export const ETATS_ARTICLE = Object.freeze(['a_rapprocher', 'suggere', 'valide']);
export const NATURES_FILTRE = Object.freeze(['article', 'frais', 'charge', 'toutes']);
export const POIDS = Object.freeze(['A', 'B', 'C']);
/** Lecture d'une table entière : par pages de 1 000, 10 pages au plus. Lignes d'achat d'une page d'articles ou d'un article : 5 pages au plus. */
export const TAILLE_PAGE_LECTURE = 1000;
export const PAGES_MAX_TABLE = 10;
export const PAGES_MAX_LIGNES = 5;
/** Articles lus ensemble pour le dernier prix (une borne dépassée ne touche que ce morceau). */
export const ARTICLES_PAR_MORCEAU = 10;
export const LIMITE_LIGNES_DEFAUT = 50;
export const LIMITE_LIGNES_MAX = 50;
export const MOIS_LIGNES = 24;
/** Morceaux d'identifiants par lecture « in.(…) » (une lecture rend 1 000 lignes au plus). */
const MORCEAU_IDS = 200;
/** Sous ce pourcentage d'écart, deux prix sont dits égaux (SEUIL_EGALITE_POURCENT de l'écran). */
export const SEUIL_EGALITE_POURCENT = 0.05;

export const VUE_POIDS = 'v_td_articles_poids';
export const VUE_REFUS = 'v_refus_rapprochements';
export const VUE_RAISONS_IA = 'v_suggestions_ia_raisons';
export const VUE_NATURES = 'v_articles_nature';
/** 114 (spec 10, E) : les articles dont toutes les lignes sont sur des factures rejetées ; cachés de la liste par défaut, comme à l'écran (lecture de secours : vue absente = rien de caché). */
export const VUE_REJETES = 'v_articles_rejetes_seulement';
export const VUE_CARTES = 'v_hausses_cartes';
export const VUE_CALCUL = 'v_hausses_calcul_surcout';
export const VUE_PERIODE = 'v_reglages_achats';

export const MESSAGE_ARTICLE_INTROUVABLE = 'Article introuvable.';
export const MESSAGE_ARTICLE_INTERNE_INTROUVABLE = 'Article interne introuvable.';
export const RAISONS_ARTICLES = Object.freeze({
  trop_long: 'Liste trop longue pour être lue en entier : les filtres ne réduisent pas la lecture ; le total est un minimum et des articles peuvent manquer.',
  trop_long_avance: 'Liste trop longue pour être lue en entier : les filtres ne réduisent pas la lecture ; le total est un minimum et le tri ne porte que sur les 10 000 premiers articles lus.',
  pages: 'Il reste des pages : demande la page suivante.',
  poids_absent: 'Poids pas encore possible avec cette base.',
  poids_panne: 'Poids indisponible pour l’instant.',
  aucun_achat: 'Aucun achat compté pour cet article.',
  pas_rapproche: 'Pas rapproché.',
  lignes_trop_longues: 'Trop de lignes d’achat pour lire le dernier prix : précise un filtre.',
  vues_absentes: 'Refus et raisons des suggestions pas encore installés dans cette base.',
  unites_illisibles: 'Liste des unités illisible.',
  agence: 'Agence non renseignée sur la facture.',
  lignes_vides: 'Aucun achat compté de cet article sur 24 mois.',
  lignes_coupees: 'Trop de lignes d’achat pour cet article : seules les plus récentes ont pu être lues.',
  un_seul_prix: 'Un seul prix connu : rien à comparer.',
  aucun_prix: 'Aucun prix connu : rien à comparer.',
  prix_a_verifier: 'Prix nul ou négatif : à vérifier, pas comparé.',
  surcout_absent: 'Surcoût pas encore possible avec cette base.',
  surcout_suggestion: 'Suggestion pas encore validée : le surcoût ne se calcule que pour les articles validés.',
  total_surcout: 'Le total de l’article interne se lit à l’écran des Articles.',
  ventes: 'Pas encore disponible.',
  notes: 'Les notes ne sont pas disponibles sur cette base pour l’instant.',
  notes_illisibles: 'Les notes n’ont pas pu être lues : réessaie.',
});

/** C5-3 : la table des notes d'un article interne (097) et le nombre de notes redites. */
const TABLE_NOTES = 'notes_articles_reference';
const NOTES_LUES = 5;
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const texte = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const morceaux = (ids) => { const m = []; for (let i = 0; i < ids.length; i += MORCEAU_IDS) m.push(ids.slice(i, i + MORCEAU_IDS)); return m; };
const aVue = (lire, vue, colonne) => typeof lire.aColonne === 'function' && lire.aColonne(vue, colonne);

/** Jour AAAA-MM-JJ à Paris d'un horodatage (date de réception), ou la date telle quelle si elle n'a pas d'heure (dateParis de l'écran). */
export function jourParis(valeur) {
  if (!valeur) return null;
  const s = String(valeur);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
/** Le même jour, `mois` mois plus tôt (un 29 février devient le dernier jour du mois). */
export function moisAvant(jour, mois) {
  const [a, m, j] = jour.split('-').map(Number);
  const total = a * 12 + (m - 1) - mois;
  const an = Math.floor(total / 12), mo = total % 12;
  const dernier = new Date(Date.UTC(an, mo + 1, 0)).getUTCDate();
  return `${String(an).padStart(4, '0')}-${String(mo + 1).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
}

/** Une table lue en entier, par pages de 1 000 (tri obligatoire, stable) ; `coupe` vrai si la borne est atteinte. */
export async function lireTout(lire, table, { colonnes, filtres = [], tri }, pagesMax = PAGES_MAX_TABLE) {
  const lignes = [];
  for (let p = 0; p < pagesMax; p += 1) {
    const r = await lire(table, { colonnes, filtres, tri, limite: TAILLE_PAGE_LECTURE, decalage: p * TAILLE_PAGE_LECTURE });
    lignes.push(...r.lignes);
    if (r.lignes.length < TAILLE_PAGE_LECTURE) return { lignes, coupe: false };
  }
  return { lignes, coupe: true };
}
/** Des lignes lues par identifiants, morceau par morceau (chaque morceau lu en entier). */
export async function lireParIds(lire, table, colonne, ids, { colonnes, filtres = [], tri }, pagesMax = PAGES_MAX_TABLE) {
  const propres = [...new Set(ids.filter((x) => UUID.test(String(x ?? ''))))];
  const lignes = [];
  let coupe = false;
  for (const m of morceaux(propres)) {
    const r = await lireTout(lire, table, { colonnes, filtres: [[colonne, `in.(${m.join(',')})`], ...filtres], tri }, pagesMax);
    lignes.push(...r.lignes);
    coupe = coupe || r.coupe;
  }
  return { lignes, coupe };
}

/**
 * Règle de l'écran (construireListe + etatArticle) : un lien validé (valide_le) → valide ; un lien non validé dont l'article interne a AU MOINS 2 liens → suggere ;
 * sinon (pas de lien, ou suggestion seule sur son article interne) → a_rapprocher, sans article interne. Rend Map article → { etat, lien } (lien = le rapprochement gardé ou null).
 */
export function etatsDesArticles(idsArticles, rapprochements) {
  const parArticle = new Map(rapprochements.map((r) => [r.article_fournisseur_id, r]));
  const nbParReference = new Map();
  for (const r of rapprochements) nbParReference.set(r.article_reference_id, (nbParReference.get(r.article_reference_id) ?? 0) + 1);
  return new Map(idsArticles.map((id) => {
    const brut = parArticle.get(id) ?? null;
    const lien = brut && !brut.valide_le && (nbParReference.get(brut.article_reference_id) ?? 0) < 2 ? null : brut;
    return [id, { etat: lien ? (lien.valide_le ? 'valide' : 'suggere') : 'a_rapprocher', lien }];
  }));
}

/**
 * Règle de l'écran (ligneComptee + statistiquesLignes) : facture ACCEPTÉE, type « facture », quantité > 0, montant connu ; prix = montant HT ÷ quantité ; « dernier » = date de
 * la facture (sinon date de réception, heure de Paris), puis identifiant de la ligne. `facturesParId` : les factures déjà lues (les factures de test en sont retirées avant).
 * Rend Map article → { nbLignes, dernierPrix, derniereDate }.
 */
export function derniersPrix(lignes, facturesParId) {
  const res = new Map();
  for (const l of lignes) {
    const f = facturesParId.get(l.facture_id);
    const q = nombre(l.quantite), m = nombre(l.montant_ht);
    if (!f || f.statut !== 'acceptee' || f.type_document !== 'facture' || q === null || q <= 0 || m === null || !l.article_fournisseur_id) continue;
    const date = f.date_facture ?? jourParis(f.created_at) ?? '';
    const cle = `${date}|${l.id}`;
    const prix = m / q;
    const s = res.get(l.article_fournisseur_id);
    if (!s) res.set(l.article_fournisseur_id, { nbLignes: 1, dernierPrix: prix, derniereDate: date || null, cle });
    else {
      s.nbLignes += 1;
      if (cle > s.cle) { s.cle = cle; s.dernierPrix = prix; s.derniereDate = date || null; }
    }
  }
  return new Map([...res].map(([k, v]) => [k, { nbLignes: v.nbLignes, dernierPrix: v.dernierPrix, derniereDate: v.derniereDate }]));
}

/** prixRamene de l'écran : dernier prix × coefficient, sans arrondi. */
export const prixRamene = (dernierPrix, coefficient) =>
  (dernierPrix === null || coefficient === null || !Number.isFinite(dernierPrix) || !Number.isFinite(coefficient) ? null : dernierPrix * coefficient);
/** L'inverse exact de coefficientDepuisContenu (6 chiffres significatifs) ; null si le coefficient n'est pas un nombre > 0. */
export const contenuDepuisCoefficient = (coefficient) => (coefficient === null || !Number.isFinite(coefficient) || coefficient <= 0 ? null : Number((1 / coefficient).toPrecision(6)));

/** comparerPrix de l'écran : au moins 2 prix > 0 ; écart = (prix − min) ÷ min × 100 ; sous 0,05 % les prix sont égaux. Rend une entrée par prix : { moinsCher, ecartPct, aVerifier }. */
export function comparerPrixRamenes(prixRamenes) {
  const prix = prixRamenes.map((p) => (p === null || p === undefined || !Number.isFinite(p) ? null : p));
  const comparable = (p) => p !== null && p > 0;
  const connus = prix.filter(comparable);
  const hors = (p) => ({ moinsCher: false, ecartPct: null, aVerifier: p !== null && p <= 0 });
  if (connus.length < 2) return { nbCompares: connus.length, lignes: prix.map(hors) };
  const min = Math.min(...connus);
  const pourcent = (p) => ((p - min) / min) * 100;
  return {
    nbCompares: connus.length,
    lignes: prix.map((p) => {
      if (!comparable(p)) return hors(p);
      const egal = pourcent(p) < SEUIL_EGALITE_POURCENT;
      return { moinsCher: egal, ecartPct: egal ? 0 : pourcent(p), aVerifier: false };
    }),
  };
}

/** Rang d'un état pour le tri « etat » de l'écran (RANG_ETAT de logique.js) : rapprochés d'abord, suggestions en dernier. */
const RANG_ETAT = Object.freeze({ valide: 0, a_rapprocher: 1, suggere: 2 });
/** Le texte de l'écran pour un article sans fournisseur connu (SANS_FOURNISSEUR de logique.js). */
export const SANS_FOURNISSEUR_ECRAN = 'Fournisseur inconnu';
const RANG_POIDS = Object.freeze({ A: 0, B: 1, C: 2 });
const POIDS_VIDE = Object.freeze({ achete: 0, nbFactures: 0, classe: 'C' });
/**
 * MCP1-C : le tri choisi par `tri` et `sens`, avec les MÊMES règles que l'écran (trierArticles de js/modules/achatsarticles/logique.js, comparé dans le test C4) :
 * fournisseur = le nom COURT s'il existe, sinon le nom ; désignation = le nom court de l'article s'il existe ; à égalité : fournisseur, désignation puis identifiant ;
 * « achete » = la dépense de la période (une dépense absente compte pour 0) ; « poids » = Fort (A) d'abord, un poids pas lu toujours en dernier. Pure ; tri stable.
 * `liste` : les lignes { a, fo, etat } du service ; `poidsDe(id)` : { achete, classe } ou null.
 */
export function trierListeArticles(liste, critere, sens, poidsDe = () => null) {
  const s = sens === 'asc' ? 1 : -1;
  const texteDe = (a, b) => normaliser(a ?? '').localeCompare(normaliser(b ?? ''), 'fr');
  const four = (x) => texte(x.fo?.nom_court) ?? texte(x.fo?.nom) ?? SANS_FOURNISSEUR_ECRAN;
  const desi = (x) => texte(x.a.nom_court) ?? x.a.designation ?? '';
  const departage = (a, b) => texteDe(four(a), four(b)) || texteDe(desi(a), desi(b)) || String(a.a.id).localeCompare(String(b.a.id));
  const achete = (x) => { const v = poidsDe(x.a.id)?.achete; return Number.isFinite(v) ? v : 0; };
  return [...liste].sort((a, b) => {
    switch (critere) {
      case 'etat': return s * (RANG_ETAT[a.etat] - RANG_ETAT[b.etat]) || departage(a, b);
      case 'fournisseur': return s * texteDe(four(a), four(b)) || texteDe(desi(a), desi(b)) || String(a.a.id).localeCompare(String(b.a.id));
      case 'designation': return s * texteDe(desi(a), desi(b)) || texteDe(four(a), four(b)) || String(a.a.id).localeCompare(String(b.a.id));
      case 'achete': return s * (achete(a) - achete(b)) || texteDe(desi(a), desi(b)) || texteDe(four(a), four(b)) || String(a.a.id).localeCompare(String(b.a.id));
      case 'poids': {
        const ra = RANG_POIDS[(poidsDe(a.a.id) ?? POIDS_VIDE).classe] ?? null, rb = RANG_POIDS[(poidsDe(b.a.id) ?? POIDS_VIDE).classe] ?? null;
        if (ra === null || rb === null) return ra === rb ? departage(a, b) : ra === null ? 1 : -1;
        return s * (ra - rb) || achete(b) - achete(a) || departage(a, b);
      }
      default: return 0;
    }
  });
}

/**
 * Fabrique les trois lectures. Injections : controler(email, 'lire') et transaction(email, lectureSeule, action, travail) du service de l'assistant (compte autorisé AVANT la base,
 * rôle porte, espace du secret, erreurs de `pg` jamais rendues) ; lireTests(lire, idsFactures) (v_factures_test) ; journal ; maintenant (ms, pour la fenêtre de 24 mois) ;
 * ErreurAchats, AVERTISSEMENT et les plafonds de liste du service.
 */
export function creerLecturesArticles({ controler, transaction, lireTests, journal = () => {}, maintenant = Date.now, ErreurAchats, AVERTISSEMENT, LIMITE_LISTE_DEFAUT = 50, LIMITE_LISTE_MAX = 100 }) {
  /** Articles de fournisseurs, avec le nom court s'il existe (062). */
  const colonnesArticles = (lire) => ['id', 'fournisseur_id', 'reference', 'designation', 'unite', ...(aVue(lire, 'articles_fournisseur', 'nom_court') ? ['nom_court'] : [])];
  const colonnesFournisseurs = (lire) => ['id', 'nom', ...(aVue(lire, 'fournisseurs', 'nom_court') ? ['nom_court'] : [])];
  const COLONNES_LIENS = ['article_fournisseur_id', 'article_reference_id', 'coefficient', 'valide_le', 'valide_par', 'suggere_par_ia'];

  /**
   * Lignes et factures des articles `ids`, sans les factures de test → { stats, coupes }. Même fonction pour la liste (L1) et pour un article interne (L3). Lu par morceaux de
   * ARTICLES_PAR_MORCEAU articles : si un morceau dépasse la borne (5 pages de 1 000 lignes), seuls SES articles sont dans `coupes` (dernier prix null + raison), les autres gardent le leur.
   */
  async function lireDerniersPrix(lire, ids) {
    const stats = new Map();
    const coupes = new Set();
    for (let i = 0; i < ids.length; i += ARTICLES_PAR_MORCEAU) {
      const morceau = ids.slice(i, i + ARTICLES_PAR_MORCEAU);
      const lignes = await lireParIds(lire, 'lignes_facture', 'article_fournisseur_id', morceau, { colonnes: ['id', 'article_fournisseur_id', 'quantite', 'montant_ht', 'facture_id'], filtres: [['quantite', 'gt.0']], tri: ['id'] }, PAGES_MAX_LIGNES);
      if (lignes.coupe) { for (const id of morceau) coupes.add(id); continue; }
      const idsFactures = [...new Set(lignes.lignes.map((l) => l.facture_id).filter(Boolean))];
      const factures = await lireParIds(lire, 'factures', 'id', idsFactures, { colonnes: ['id', 'statut', 'type_document', 'date_facture', 'created_at'], filtres: [['statut', 'eq.acceptee'], ['type_document', 'eq.facture']], tri: ['id'] });
      if (factures.coupe) { for (const id of morceau) coupes.add(id); continue; }
      const tests = new Set();
      for (const m of morceaux(factures.lignes.map((f) => f.id))) for (const t of await lireTests(lire, m)) tests.add(t);
      const parId = new Map(factures.lignes.filter((f) => !tests.has(f.id)).map((f) => [f.id, f]));
      for (const [k, v] of derniersPrix(lignes.lignes, parId)) stats.set(k, v);
    }
    return { stats, coupes };
  }

  /** La période des Achats de l'espace (12 sans la vue). */
  async function lirePeriode(lire) {
    if (!aVue(lire, VUE_PERIODE, 'periode_mois')) return 12;
    const p = Number((await lire(VUE_PERIODE, { colonnes: ['periode_mois'], tri: ['periode_mois'], limite: 1 })).lignes[0]?.periode_mois);
    return Number.isInteger(p) && p > 0 ? p : 12;
  }

  /** La raison et la confiance des suggestions de l'IA (090) : Map article → ligne ; null sans la vue. */
  async function lireRaisonsIa(lire, ids = null) {
    if (!aVue(lire, VUE_RAISONS_IA, 'raison_ia')) return null;
    const opts = { colonnes: ['article_fournisseur_id', 'article_reference_id', 'raison_ia', 'confiance_ia'], tri: ['article_fournisseur_id', 'article_reference_id'] };
    const r = ids ? await lireParIds(lire, VUE_RAISONS_IA, 'article_fournisseur_id', ids, opts) : await lireTout(lire, VUE_RAISONS_IA, opts);
    return { raisons: new Map(r.lignes.map((l) => [l.article_fournisseur_id, l])), coupe: r.coupe };
  }
  /** La suggestion de l'IA d'un article, seulement pour SON lien en cours (même article interne) : { raison, confiance, aConfirmer } ou null. */
  function suggestionDe(raisons, lien) {
    if (!raisons || !lien || lien.suggere_par_ia !== true) return null;
    const r = raisons.get(lien.article_fournisseur_id);
    if (!r || r.article_reference_id !== lien.article_reference_id) return null;
    const raison = texte(r.raison_ia);
    return { raison, confiance: nombre(r.confiance_ia), aConfirmer: raison !== null && raison.startsWith('À confirmer') };
  }

  /** liste_unites() (009, 095) : la liste fermée des unités, ou null si la fonction n'est pas dans le catalogue de cette base. */
  async function lireUnites(cx, cat) {
    if (!FONCTION_UNITES || !cat?.fonctions?.has(FONCTION_UNITES)) return null;
    const r = sqlRpc(FONCTION_UNITES, {}, cat);
    const v = resultatRpc(r.forme, (await cx.interroger(r.sql, r.valeurs)).rows);
    return Array.isArray(v) ? v.map(String) : null;
  }

  /** Une lecture lente, dans un point de sauvegarde : une panne ou un délai dépassé ne casse pas la transaction (la suite se lit quand même). */
  async function lectureProtegee(cx, nom, action, code, lecture) {
    await cx.interroger(`savepoint ${nom}`);
    try {
      const v = await lecture();
      await cx.interroger(`release savepoint ${nom}`);
      return { ok: true, v };
    } catch (err) {
      if (err instanceof ErreurAchats) throw err;
      await cx.interroger(`rollback to savepoint ${nom}`);
      await cx.interroger(`release savepoint ${nom}`);
      journal({ action, statut: 'erreur', code });
      return { ok: false, v: null };
    }
  }

  // ———————————————————— L1 : lister_articles_achat

  async function listerArticlesAchat({ email, ...reglages }) {
    const { etat, nature = 'article', poids, texte: recherche, fournisseur, articleInterneId, avecRefus, limite = LIMITE_LISTE_DEFAUT, page = 1 } = reglages;
    // MCP1-C (I4) : les réglages du socle (tri, sens, compter, champs) sont contrôlés AVANT toute lecture, avec un refus qui dit quoi corriger. `limite` et `page` gardent la tolérance
    // d'avant (une limite trop grande est ramenée au plafond), sauf avec `compter`, qui refuse « page », « limite » et « champs ».
    const { limite: _l, page: _p, ...sansPages } = reglages;
    const e = await controler(email, 'lire'); // le compte d'abord : un compte refusé ne reçoit jamais le détail des réglages
    if (TRIS_ECRAN_NON_TENUS.includes(reglages.tri)) {
      throw new ErreurParametre(`Réglage « tri » refusé : « ${reglages.tri} » est un tri de l'écran que l'assistant ne tient pas (il faudrait lire les lignes d'achat de chaque article). Tris possibles : ${TRIS_ARTICLES_OUTIL.join(', ')}. Exemple : { "tri": "designation", "sens": "asc" }.`, 'tri');
    }
    const reg = PARAMETRES_ARTICLES.valider(reglages.compter === true ? reglages : sansPages);
    const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), LIMITE_LISTE_MAX) : LIMITE_LISTE_DEFAUT;
    const p = Number.isInteger(page) && page >= 1 ? page : 1;
    if (etat !== undefined && !ETATS_ARTICLE.includes(etat)) throw new ErreurAchats('État inconnu : a_rapprocher, suggere ou valide.', 'filtre_inconnu');
    if (!NATURES_FILTRE.includes(nature)) throw new ErreurAchats('Nature inconnue : article, frais, charge ou toutes.', 'filtre_inconnu');
    if (poids !== undefined && !POIDS.includes(poids)) throw new ErreurAchats('Poids inconnu : A, B ou C.', 'filtre_inconnu');
    if (articleInterneId !== undefined && !UUID.test(String(articleInterneId))) throw new ErreurAchats('Identifiant d’article interne attendu (uuid).', 'identifiant');
    return transaction(e, true, 'lister_articles', async (lire, cx, cat) => {
      let coupe = false;
      const tout = async (table, opts) => { const r = await lireTout(lire, table, opts); coupe = coupe || r.coupe; return r.lignes; };
      const articles = await tout('articles_fournisseur', { colonnes: colonnesArticles(lire), tri: ['id'] });
      const fournisseurs = await tout('fournisseurs', { colonnes: colonnesFournisseurs(lire), tri: ['id'] });
      const references = await tout('articles_reference', { colonnes: ['id', 'nom', 'unite_reference', 'actif'], tri: ['id'] });
      const liens = await tout('rapprochements_articles', { colonnes: COLONNES_LIENS, tri: ['article_fournisseur_id'] });
      const avecRefusVue = aVue(lire, VUE_REFUS, 'refuse_par');
      const refus = avecRefusVue ? await tout(VUE_REFUS, { colonnes: ['article_fournisseur_id', 'article_reference_id', 'refuse_par', 'refuse_le', 'par_ou'], tri: ['article_fournisseur_id', 'article_reference_id'] }) : [];
      const avecNatures = aVue(lire, VUE_NATURES, 'nature');
      const natures = avecNatures ? await tout(VUE_NATURES, { colonnes: ['article_fournisseur_id', 'nature', 'raison'], filtres: [['nature', 'in.(frais,charge)']], tri: ['article_fournisseur_id'] }) : [];
      const rejetes = aVue(lire, VUE_REJETES, 'article_fournisseur_id')
        ? new Set((await tout(VUE_REJETES, { colonnes: ['article_fournisseur_id'], tri: ['article_fournisseur_id'] })).map((x) => x.article_fournisseur_id)) : new Set();
      // Un simple compte n'a besoin ni des raisons de l'IA, ni de la période, ni des unités, ni du poids (sauf pour filtrer par poids) : ces lectures sont sautées.
      const lectureRaisons = reg.compter ? null : await lireRaisonsIa(lire);
      if (lectureRaisons?.coupe) coupe = true;
      const periodeMois = reg.compter ? 12 : await lirePeriode(lire);
      // liste_unites dans un point de sauvegarde : un échec rend null + « Liste des unités illisible. », la suite se lit quand même.
      const lectureUnites = reg.compter ? { ok: true, v: null } : await lectureProtegee(cx, 'c5_unites', 'lister_articles', 'unites_illisibles', () => lireUnites(cx, cat));
      const unitesPermises = lectureUnites.ok ? lectureUnites.v : null;
      // Le poids (vue LENTE, 035 / 044) en dernier des lectures entières, dans un point de sauvegarde : une panne laisse la liste sortir, poids null + raison.
      let etatPoids = 'absent';
      let poidsParArticle = null;
      if (aVue(lire, VUE_POIDS, 'poids') && !(reg.compter && poids === undefined)) {
        const r = await lectureProtegee(cx, 'c5_poids', 'lister_articles', 'poids_indisponible',
          () => lireTout(lire, VUE_POIDS, { colonnes: ['article_fournisseur_id', 'achete_ht_12_mois', 'nb_factures_12_mois', 'poids'], tri: ['article_fournisseur_id'] }));
        if (r.ok) {
          etatPoids = 'ok';
          coupe = coupe || r.v.coupe;
          poidsParArticle = new Map(r.v.lignes.map((l) => [l.article_fournisseur_id, { achete: nombre(l.achete_ht_12_mois) ?? 0, nbFactures: nombre(l.nb_factures_12_mois) ?? 0, classe: POIDS.includes(l.poids) ? l.poids : 'C' }]));
        } else etatPoids = 'panne';
      }
      if (poids !== undefined && etatPoids !== 'ok') {
        throw new ErreurAchats(`Le filtre « poids » est impossible : ${etatPoids === 'absent' ? RAISONS_ARTICLES.poids_absent : RAISONS_ARTICLES.poids_panne} Relance sans ce filtre.`, 'poids_indisponible');
      }

      if (!reg.compter && (reg.tri === 'achete' || reg.tri === 'poids') && etatPoids !== 'ok') {
        throw new ErreurAchats(`Le tri « ${reg.tri} » est impossible : ${etatPoids === 'absent' ? RAISONS_ARTICLES.poids_absent : RAISONS_ARTICLES.poids_panne} Choisis un autre tri (designation, fournisseur, etat).`, 'poids_indisponible');
      }

      const parFournisseur = new Map(fournisseurs.map((f) => [f.id, f]));
      const parReference = new Map(references.map((r) => [r.id, r]));
      const etats = etatsDesArticles(articles.map((a) => a.id), liens);
      const nbParInterne = new Map();
      for (const { lien } of etats.values()) if (lien) nbParInterne.set(lien.article_reference_id, (nbParInterne.get(lien.article_reference_id) ?? 0) + 1);
      const natureDe = new Map(natures.map((x) => [x.article_fournisseur_id, x]));
      const refusDe = new Map();
      for (const r of refus) { if (!refusDe.has(r.article_fournisseur_id)) refusDe.set(r.article_fournisseur_id, []); refusDe.get(r.article_fournisseur_id).push(r); }
      const dejaTraites = new Set(liens.map((r) => r.article_fournisseur_id)); // règle de l'écran : un frais déjà rapproché ou suggéré reste listé

      let liste = articles.map((a) => {
        const { etat: etatA, lien } = etats.get(a.id);
        const ref = lien ? parReference.get(lien.article_reference_id) ?? null : null;
        const fo = parFournisseur.get(a.fournisseur_id) ?? null;
        const nat = natureDe.get(a.id);
        return { a, fo, etat: etatA, lien, ref, nature: nat?.nature ?? 'article', natureRaison: texte(nat?.raison) };
      });
      // Filtres (mêmes mots que l'écran ; `nature` par défaut : les frais et charges pas encore traités sont masqués, comme l'écran).
      if (nature === 'article') liste = liste.filter((x) => x.nature === 'article' || dejaTraites.has(x.a.id));
      else if (nature !== 'toutes') liste = liste.filter((x) => x.nature === nature);
      // 114 : un article des seules factures rejetées n'est pas listé (sauf « toutes », et sauf s'il est déjà rapproché ou suggéré : même règle que l'écran).
      if (nature !== 'toutes') liste = liste.filter((x) => !rejetes.has(x.a.id) || dejaTraites.has(x.a.id));
      if (etat) liste = liste.filter((x) => x.etat === etat);
      if (poids) liste = liste.filter((x) => (poidsParArticle.get(x.a.id)?.classe ?? 'C') === poids);
      if (recherche) {
        liste = liste.filter((x) => [x.a.designation, x.a.nom_court, exact(x.a.reference), x.ref?.nom].some((v) => correspondSaisie(recherche, [v], { phrase: true })));
      }
      if (fournisseur) {
        liste = liste.filter((x) => [x.fo?.nom, x.fo?.nom_court].some((v) => correspondSaisie(fournisseur, [v], { phrase: true })));
      }
      if (articleInterneId) liste = liste.filter((x) => x.lien?.article_reference_id === articleInterneId);
      if (avecRefus === true) liste = liste.filter((x) => (refusDe.get(x.a.id) ?? []).length > 0);
      if (reg.tri) liste = trierListeArticles(liste, reg.tri, reg.sens ?? SENS_NATUREL_ARTICLES[reg.tri], (id) => poidsParArticle?.get(id) ?? null); // MCP1-C : le tri demandé (règles de l'écran)
      else {
        // Tri stable : dépense de la période décroissante (si le poids est lu), puis désignation, puis identifiant.
        const depense = (x) => poidsParArticle?.get(x.a.id)?.achete ?? 0;
        liste.sort((x, y) => (etatPoids === 'ok' ? depense(y) - depense(x) : 0)
          || String(x.a.designation ?? '').localeCompare(String(y.a.designation ?? ''), 'fr') || String(x.a.id).localeCompare(String(y.a.id)));
      }
      const total = resumer(liste).nombre;
      const adresse = { adresse_ecran: ADRESSE_ECRAN_ARTICLES, adresse_ecran_etat: ETAT_ADRESSE_ARTICLES };
      if (reg.compter) {
        // I1 : le nombre, calculé ici sur l'ensemble filtré ; jamais la liste. La lecture coupée est dite : le total est alors un minimum.
        const masque = nature === 'article' ? ' Ce qui n\'est pas un article et pas encore traité est masqué (nature: toutes pour tout compter).' : '';
        // « le total est un minimum » : vrai tant que chaque table liée a au plus une ligne par article (cas d'aujourd'hui) ; à revoir si une table liée dépasse 10 000 lignes avant les articles.
        const minimum = coupe ? ` ${RAISONS_ARTICLES.trop_long_avance}` : '';
        return { total, incomplet: coupe, ...(coupe ? { raisonIncomplet: RAISONS_ARTICLES.trop_long_avance } : {}), message: `${total} article${total > 1 ? 's' : ''} de fournisseurs pour ces filtres.${masque}${minimum}`, ...adresse, avertissement: AVERTISSEMENT };
      }
      const morceau = decouperPage(liste, n, p);
      const pageListe = morceau.lignes;

      // Dernier prix : seulement pour les articles de la page rendue (et pas du tout quand `champs` ne le demande pas).
      const prix = reg.champs && !reg.champs.some((c) => CHAMPS_AVEC_PRIX.includes(c)) ? { stats: new Map(), coupes: new Set() } : await lireDerniersPrix(lire, pageListe.map((x) => x.a.id));
      const rendus = pageListe.map((x) => {
        const coef = x.lien ? nombre(x.lien.coefficient) : null;
        const coupeIci = prix.coupes.has(x.a.id);
        const s = coupeIci ? null : prix.stats.get(x.a.id) ?? null;
        const dernierPrix = s?.dernierPrix ?? null;
        const raisonPrix = coupeIci ? RAISONS_ARTICLES.lignes_trop_longues : RAISONS_ARTICLES.aucun_achat;
        const pd = poidsParArticle ? (poidsParArticle.get(x.a.id) ?? { achete: 0, nbFactures: 0, classe: 'C' }) : null;
        const raisonPoids = etatPoids === 'absent' ? RAISONS_ARTICLES.poids_absent : RAISONS_ARTICLES.poids_panne;
        const ramene = prixRamene(dernierPrix, coef);
        return {
          articleFournisseurId: x.a.id, designation: x.a.designation ?? null, nomCourt: texte(x.a.nom_court), reference: x.a.reference ?? null, unite: x.a.unite ?? null,
          fournisseurId: x.a.fournisseur_id ?? null, fournisseur: x.fo?.nom ?? null, fournisseurNomCourt: texte(x.fo?.nom_court),
          etat: x.etat, nature: x.nature, natureRaison: x.natureRaison,
          poids: pd?.classe ?? null, depensePeriode: pd ? pd.achete : null, nbFacturesPeriode: pd ? pd.nbFactures : null,
          ...(pd ? {} : { raisonPoids, raisonDepensePeriode: raisonPoids }),
          dernierPrix, dernierPrixLe: s?.derniereDate ?? null, ...(dernierPrix === null ? { raisonDernierPrix: raisonPrix } : {}),
          articleInterne: x.ref ? { id: x.ref.id, nom: x.ref.nom ?? null, unite: x.ref.unite_reference ?? null, nbArticles: nbParInterne.get(x.ref.id) ?? 0 } : null,
          contenu: contenuDepuisCoefficient(coef), ...(x.lien ? {} : { raisonContenu: RAISONS_ARTICLES.pas_rapproche }),
          prixRamene: ramene, ...(ramene === null ? { raisonPrixRamene: x.lien ? raisonPrix : RAISONS_ARTICLES.pas_rapproche } : {}),
          suggestion: suggestionDe(lectureRaisons?.raisons ?? null, x.lien),
          refus: (refusDe.get(x.a.id) ?? []).map((r) => ({ articleInterneId: r.article_reference_id, articleInterneNom: parReference.get(r.article_reference_id)?.nom ?? null, refusePar: r.refuse_par ?? null, refuseLe: r.refuse_le ?? null, parOu: r.par_ou ?? null })),
        };
      }).map((a) => garderChampsArticle(a, reg.champs)); // MCP1-C (I2) : seulement les champs demandés (la raison d'une valeur absente les suit)
      const incomplet = coupe || morceau.incomplet;
      const phrases = [`${total} article(s) de fournisseurs pour ces filtres ; page ${p} : ${rendus.length} article(s).`];
      if (rendus.length === 0 && total > 0) phrases.push(`Page hors limites : il y a ${Math.ceil(total / n)} page${Math.ceil(total / n) > 1 ? 's' : ''} (${n} par page).`);
      if (coupe && reg.demandeAvancee) phrases.push(RAISONS_ARTICLES.trop_long_avance);
      if (!avecRefusVue || !avecNatures || !lectureRaisons) phrases.push(RAISONS_ARTICLES.vues_absentes);
      if (etatPoids !== 'ok') phrases.push(etatPoids === 'absent' ? RAISONS_ARTICLES.poids_absent : RAISONS_ARTICLES.poids_panne);
      return {
        articles: rendus, total, page: p, limite: n, incomplet, ...(incomplet ? { raisonIncomplet: coupe ? (reg.demandeAvancee ? RAISONS_ARTICLES.trop_long_avance : RAISONS_ARTICLES.trop_long) : RAISONS_ARTICLES.pages } : {}),
        periodeMois, unitesPermises, ...(unitesPermises === null ? { raisonUnitesPermises: RAISONS_ARTICLES.unites_illisibles } : {}),
        message: phrases.join(' '), ...adresse, avertissement: AVERTISSEMENT,
      };
    }, reg.demandeAvancee ? { repeatableRead: true } : undefined); // plusieurs lectures qui doivent voir le MÊME état de la base (un tri ou un total ne se contredisent pas)
  }

  // ———————————————————— L2 : lire_lignes_article_achat

  async function lireLignesArticleAchat({ email, articleFournisseurId, limite = LIMITE_LIGNES_DEFAUT }) {
    const e = await controler(email, 'lire');
    if (!UUID.test(String(articleFournisseurId ?? ''))) throw new ErreurAchats(MESSAGE_ARTICLE_INTROUVABLE, 'introuvable');
    const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), LIMITE_LIGNES_MAX) : LIMITE_LIGNES_DEFAUT;
    return transaction(e, true, 'lire_lignes_article', async (lire) => {
      const a = (await lire('articles_fournisseur', { colonnes: colonnesArticles(lire), filtres: [['id', `eq.${articleFournisseurId}`]], tri: ['id'], limite: 1 })).lignes[0];
      if (!a) throw new ErreurAchats(MESSAGE_ARTICLE_INTROUVABLE, 'introuvable');
      const fo = a.fournisseur_id ? (await lire('fournisseurs', { colonnes: ['id', 'nom'], filtres: [['id', `eq.${a.fournisseur_id}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null : null;
      const lu = await lireTout(lire, 'lignes_facture', {
        colonnes: ['id', 'facture_id', 'article_fournisseur_id', 'designation', 'reference_fournisseur', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'created_at'],
        filtres: [['article_fournisseur_id', `eq.${a.id}`], ['quantite', 'gt.0']], tri: ['created_at.desc', 'id'],
      }, PAGES_MAX_LIGNES);
      const lignesArticle = lu.lignes.filter((l) => l.article_fournisseur_id === a.id && (nombre(l.quantite) ?? 0) > 0);
      const factures = await lireParIds(lire, 'factures', 'id', lignesArticle.map((l) => l.facture_id), {
        colonnes: ['id', 'numero', 'statut', 'type_document', 'date_facture', 'created_at', 'etablissement_id'], filtres: [['statut', 'eq.acceptee'], ['type_document', 'eq.facture']], tri: ['id'],
      });
      const tests = new Set();
      for (const m of morceaux(factures.lignes.map((f) => f.id))) for (const t of await lireTests(lire, m)) tests.add(t);
      const parFacture = new Map(factures.lignes.filter((f) => f.statut === 'acceptee' && f.type_document === 'facture' && !tests.has(f.id)).map((f) => [f.id, f]));
      const idsAgences = [...new Set([...parFacture.values()].map((f) => f.etablissement_id).filter(Boolean))];
      const agences = new Map((await lireParIds(lire, 'etablissements_fournisseur', 'id', idsAgences, { colonnes: ['id', 'nom_agence', 'ville'], tri: ['id'] })).lignes.map((x) => [x.id, x]));
      const aujourdhui = jourParis(new Date(maintenant()).toISOString());
      const depuis = moisAvant(aujourdhui, MOIS_LIGNES);
      const fenetre = lignesArticle
        .map((l) => { const f = parFacture.get(l.facture_id); return f ? { l, f, date: f.date_facture ?? jourParis(f.created_at) } : null; })
        .filter((x) => x && x.date && x.date >= depuis)
        .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0) || String(x.l.id).localeCompare(String(y.l.id)));
      const lignes = fenetre.slice(0, n).map(({ l, f, date }) => {
        const ag = f.etablissement_id ? agences.get(f.etablissement_id) ?? null : null;
        const q = nombre(l.quantite), m = nombre(l.montant_ht);
        return {
          ligneId: l.id, factureId: f.id, numeroFacture: f.numero ?? null, date,
          agence: texte(ag?.nom_agence), ville: texte(ag?.ville), ...(texte(ag?.nom_agence) ? {} : { raisonAgence: RAISONS_ARTICLES.agence }),
          designation: l.designation ?? null, reference: l.reference_fournisseur ?? null, quantite: q, unite: l.unite ?? null,
          prixUnitaireHt: nombre(l.prix_unitaire_ht), remisePct: nombre(l.remise_pct), montantHt: m, prixNet: q !== null && q > 0 && m !== null ? m / q : null,
        };
      });
      const total = fenetre.length;
      const coupe = lu.coupe || factures.coupe;
      const incomplet = coupe || total > lignes.length;
      return {
        article: { articleFournisseurId: a.id, designation: a.designation ?? null, nomCourt: texte(a.nom_court), reference: a.reference ?? null, unite: a.unite ?? null, fournisseur: fo?.nom ?? null },
        lignes, total, incomplet, ...(incomplet ? { raisonIncomplet: coupe ? RAISONS_ARTICLES.lignes_coupees : `${total} lignes sur ${MOIS_LIGNES} mois : seules les ${lignes.length} plus récentes sont rendues.` } : {}),
        periodeMois: MOIS_LIGNES, depuis,
        message: total ? `${total} achat(s) compté(s) de cet article sur ${MOIS_LIGNES} mois ; ${lignes.length} rendu(s), du plus récent au plus ancien.` : RAISONS_ARTICLES.lignes_vides,
        avertissement: AVERTISSEMENT,
      };
    });
  }

  // ———————————————————— L3 : lire_article_interne_achat

  // `sansNotes` : « /assistant » (sa liste de tables n'a pas les notes).
  async function lireArticleInterneAchat({ email, articleInterneId, sansNotes = false }) {
    const e = await controler(email, 'lire');
    if (!UUID.test(String(articleInterneId ?? ''))) throw new ErreurAchats(MESSAGE_ARTICLE_INTERNE_INTROUVABLE, 'introuvable');
    return transaction(e, true, 'lire_article_interne', async (lire, cx) => {
      const ref = (await lire('articles_reference', { colonnes: ['id', 'nom', 'unite_reference', 'actif'], filtres: [['id', `eq.${articleInterneId}`]], tri: ['id'], limite: 1 })).lignes[0];
      if (!ref) throw new ErreurAchats(MESSAGE_ARTICLE_INTERNE_INTROUVABLE, 'introuvable');
      const liens = (await lireTout(lire, 'rapprochements_articles', { colonnes: COLONNES_LIENS, filtres: [['article_reference_id', `eq.${ref.id}`]], tri: ['article_fournisseur_id'] })).lignes;
      // Règle de l'écran : la suggestion seule sur son article interne n'en est pas un membre (« à rapprocher »).
      const etats = etatsDesArticles(liens.map((l) => l.article_fournisseur_id), liens);
      const membresLiens = liens.filter((l) => etats.get(l.article_fournisseur_id)?.lien);
      const ids = membresLiens.map((l) => l.article_fournisseur_id);
      const articles = new Map((await lireParIds(lire, 'articles_fournisseur', 'id', ids, { colonnes: colonnesArticles(lire), tri: ['id'] })).lignes.map((a) => [a.id, a]));
      const idsFo = [...new Set([...articles.values()].map((a) => a.fournisseur_id).filter(Boolean))];
      const fournisseurs = new Map((await lireParIds(lire, 'fournisseurs', 'id', idsFo, { colonnes: ['id', 'nom'], tri: ['id'] })).lignes.map((f) => [f.id, f]));
      const prix = await lireDerniersPrix(lire, ids);
      const lectureRaisons = await lireRaisonsIa(lire, ids);
      // Surcoût (vues 044 et 047) : les MÊMES chiffres et raisons que lister_hausses_achat, lus en dernier, chaque vue dans SON point de sauvegarde (comme listerHausses :
      // surcoutAn vient des cartes, le prix moyen et les raisons du calcul ; un calcul absent ou en panne laisse surcoutAn des cartes).
      const lireVue = async (vue, colonnes, colonneTest, nom) => {
        if (!ids.length || !aVue(lire, vue, colonneTest)) return { etat: 'absent', parId: new Map() };
        const r = await lectureProtegee(cx, nom, 'lire_article_interne', `${nom}_indisponible`,
          async () => new Map((await lireParIds(lire, vue, 'article_fournisseur_id', ids, { colonnes, tri: ['article_fournisseur_id'] })).lignes.map((c) => [c.article_fournisseur_id, c])));
        return r.ok ? { etat: 'ok', parId: r.v } : { etat: 'panne', parId: new Map() };
      };
      const cartes = await lireVue(VUE_CARTES, ['article_fournisseur_id', 'fournisseur_moins_cher', 'surcout_an'], 'surcout_an', 'c5_cartes');
      const calculs = await lireVue(VUE_CALCUL, [...COLONNES_CALCUL_SURCOUT], 'surcout_an_moyen', 'c5_calcul');
      const raisonVue = (etat) => (etat === 'panne' ? RAISONS_SURCOUT.C5.texte : RAISONS_ARTICLES.surcout_absent);
      const chiffresSurcout = (id, etatMembre) => {
        if (etatMembre !== 'valide') return { surcoutAn: null, surcoutAnMoyen: null, raisonSurcoutAn: RAISONS_ARTICLES.surcout_suggestion, raisonSurcoutAnMoyen: RAISONS_ARTICLES.surcout_suggestion };
        const carte = cartes.parId.get(id);
        const surcoutAn = carte ? nombre(carte.surcout_an) : null;
        if (calculs.etat !== 'ok') {
          const raisonAn = surcoutAn !== null ? null : raisonVue(cartes.etat !== 'ok' ? cartes.etat : calculs.etat);
          return { surcoutAn, surcoutAnMoyen: null, raisonSurcoutAn: raisonAn, raisonSurcoutAnMoyen: raisonVue(calculs.etat) };
        }
        const c = lireCalcul(calculs.parId.get(id));
        if (!c) {
          const r = raisonsHorsCalcul({ aUnMoinsCher: Boolean(carte?.fournisseur_moins_cher) });
          return { surcoutAn, surcoutAnMoyen: null, raisonSurcoutAn: r.dernier.texte, raisonSurcoutAnMoyen: r.moyen.texte };
        }
        const raisons = raisonsSurcout(c);
        return {
          surcoutAn, surcoutAnMoyen: c.ecartMoyen !== null ? c.surcoutAnMoyen : null,
          raisonSurcoutAn: raisons.dernier?.texte ?? (surcoutAn === null && cartes.etat !== 'ok' ? raisonVue(cartes.etat) : null), raisonSurcoutAnMoyen: raisons.moyen?.texte ?? null,
        };
      };
      // 137 : le coût des hausses par membre (même forme que lister_hausses_achat), dans SON point de sauvegarde : une panne ne casse pas la réponse.
      let carnets = { etat: 'absent' };
      if (aVue(lire, VUE_CARNETS, 'carnet_id')) {
        const r = await lectureProtegee(cx, 'c5_carnets', 'lire_article_interne', 'cout_hausses_indisponible', () => lireParIds(lire, VUE_CARNETS, 'article_fournisseur_id', ids, LECTURE_CARNETS_ANNUELS));
        carnets = r.ok ? { etat: 'ok', lignes: r.v.lignes } : { etat: 'panne' };
      }
      const coutHausses = coutHaussesParArticle(carnets);
      const lignes = membresLiens.map((l) => {
        const a = articles.get(l.article_fournisseur_id) ?? {};
        const coef = nombre(l.coefficient);
        const s = prix.coupes.has(l.article_fournisseur_id) ? null : prix.stats.get(l.article_fournisseur_id) ?? null;
        const dernierPrix = s?.dernierPrix ?? null;
        return { l, a, coef, s, dernierPrix, ramene: prixRamene(dernierPrix, coef), etat: etats.get(l.article_fournisseur_id).etat };
      });
      const comparaison = comparerPrixRamenes(lignes.map((x) => x.ramene));
      const raisonComparaison = comparaison.nbCompares === 1 ? RAISONS_ARTICLES.un_seul_prix : RAISONS_ARTICLES.aucun_prix;
      const membres = lignes.map((x, i) => {
        const cmp = comparaison.lignes[i];
        const raisonPrix = prix.coupes.has(x.l.article_fournisseur_id) ? RAISONS_ARTICLES.lignes_trop_longues : RAISONS_ARTICLES.aucun_achat;
        return {
          articleFournisseurId: x.l.article_fournisseur_id, designation: x.a.designation ?? null, nomCourt: texte(x.a.nom_court), reference: x.a.reference ?? null, unite: x.a.unite ?? null,
          fournisseur: fournisseurs.get(x.a.fournisseur_id)?.nom ?? null, etat: x.etat, contenu: contenuDepuisCoefficient(x.coef),
          dernierPrix: x.dernierPrix, dernierPrixLe: x.s?.derniereDate ?? null, ...(x.dernierPrix === null ? { raisonDernierPrix: raisonPrix } : {}),
          prixRamene: x.ramene, ...(x.ramene === null ? { raisonPrixRamene: raisonPrix } : {}),
          moinsCher: cmp.moinsCher, ecartPct: cmp.ecartPct,
          ...(cmp.ecartPct === null ? { raisonEcartPct: cmp.aVerifier ? RAISONS_ARTICLES.prix_a_verifier : (x.ramene === null ? raisonPrix : raisonComparaison) } : {}),
          suggestion: suggestionDe(lectureRaisons?.raisons ?? null, x.l),
          ...chiffresSurcout(x.l.article_fournisseur_id, x.etat),
          ...coutHausses(x.l.article_fournisseur_id),
        };
      });
      const nbValides = membres.filter((m) => m.etat === 'valide').length;
      // C5-3 (18/12/2026) : les 5 dernières notes (colonnes nommées, point de sauvegarde : une lecture facultative ne casse jamais la réponse).
      let champsNotes = { notes: null, raisonNotes: RAISONS_ARTICLES.notes };
      if (!sansNotes && aVue(lire, TABLE_NOTES, 'texte')) {
        const r = await lectureProtegee(cx, 'c5_notes', 'lire_article_interne', 'notes_indisponibles', async () => lire(TABLE_NOTES, {
          colonnes: ['texte', 'cree_le', 'cree_par'], filtres: [['article_reference_id', `eq.${ref.id}`]], tri: ['cree_le.desc', 'id'], limite: NOTES_LUES + 1, compter: true }));
        champsNotes = r.ok
          ? { notes: r.v.lignes.slice(0, NOTES_LUES).map((n) => ({ texte: n.texte ?? null, le: n.cree_le ?? null, par: n.cree_par ?? null })),
            nbNotes: Number.isFinite(Number(r.v.total)) ? Number(r.v.total) : r.v.lignes.length, notesIncomplet: r.v.lignes.length > NOTES_LUES }
          : { notes: null, raisonNotes: RAISONS_ARTICLES.notes_illisibles };
      }
      return {
        articleInterne: { id: ref.id, nom: ref.nom ?? null, unite: ref.unite_reference ?? null, actif: ref.actif !== false },
        membres, incomplet: prix.coupes.size > 0, ...(prix.coupes.size > 0 ? { raisonIncomplet: RAISONS_ARTICLES.lignes_trop_longues } : {}),
        surcoutAnTotal: null, raisonSurcoutAnTotal: RAISONS_ARTICLES.total_surcout,
        nbArticlesVenteRelies: null, raisonNbArticlesVenteRelies: RAISONS_ARTICLES.ventes,
        ...champsNotes,
        message: `${membres.length} article(s) de fournisseurs dans cet article interne : ${nbValides} validé(s), ${membres.length - nbValides} suggéré(s) par l'IA.${comparaison.nbCompares < 2 ? ` ${raisonComparaison}` : ''}`,
        avertissement: AVERTISSEMENT,
      };
    });
  }

  // C5-2 : `aides` (le dernier prix et la liste des unités) sert aux écritures des articles ; assistant-achats.js ne le répand pas dans le service.
  return { listerArticlesAchat, lireLignesArticleAchat, lireArticleInterneAchat, aides: Object.freeze({ lireDerniersPrix, lireUnites }) };
}
