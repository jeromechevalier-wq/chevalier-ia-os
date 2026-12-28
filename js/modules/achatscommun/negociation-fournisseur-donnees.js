// Code partagé des modules Achats (négociation des hausses, partie 1, PR B2, 01/12/2026) : LIRE ce qu'il faut au cadre « À négocier chez ce fournisseur » (fiche commune), à la fiche d'appel
// et à la case « Économies obtenues » de l'onglet Dirigeant. Lecture seule, colonnes nommées, tri obligatoire, par le client de la base (porte) ; aucune écriture.
// Sources : v_negociations + v_negociations_totaux (048, via negociations-donnees.js), v_hausses_calcul_surcout (047, via calcul-surcout-donnees.js : le « moins cher ailleurs » et les ⓘ),
// v_td_fournisseurs_factures (la dépense qui range les lettres A, B, C…, comme l'écran Négociations).
// Règle « jamais une ligne cachée » : seules les négociations sont obligatoires (une panne remonte : le cadre dit « pas pu être lues » avec « Réessayer ») ; les totaux, les calculs et les
// dépenses sont facultatifs : sans eux, le cadre garde ses lignes et dit ce qui manque (somme des lignes, « pas disponible pour l'instant », lettres rangées par ordre alphabétique).
// La période est lue AVANT les lettres (défaut de la PR 898 relevé par Fable : des lettres calculées sur 12 mois alors que l'espace est à 24).
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
import { lireNegociations, lireTotauxNegociations } from './negociations-donnees.js';
import { lireCalculsSurcout } from './calcul-surcout-donnees.js';
import { lireDiscussionsArticles } from './a-negocier-donnees.js';
import { lirePeriodeAchats } from './periode-base.js';
import { periodeAchats, poserPeriodeAchats } from './periode.js';
import { fenetrePeriode } from './courbe-prix.js';
import { lettresFournisseurs } from './lettres.js';
import { enLigne } from './negociation-fournisseur.js';
import { lireAvoirsFournisseur } from './negociation-fournisseur-avoir.js';
import { lireDetailsHausse } from './hausse-an.js';
import { lireStatutsFournisseurs } from './statuts-fournisseurs.js';
import { attendreNomsCourts } from './noms-courts.js';
import { lireCarnetsNegociations, lireCarnetsAnnuels, lireEnjeux } from './negociation-carnets-donnees.js';
import { vueAbsente } from './negociations-donnees.js';
import { VUE_HAUSSES, COLONNES_HAUSSES, enEtatHausse, lireAvant, joindreAvant } from './hausses-etat-lecture.js';

import { VUE_FACTURES_FOURNISSEURS, COLONNES_FACTURES_LETTRES, TRI_FACTURES_LETTRES } from './negociations-donnees.js';
import { USAGE_HAUSSE, referencesDesContacts, envoisParReference } from './negociation-envoi-email.js';

const acces = () => import('../../os/acces-base.js');
// PERF1 · P5 : la lecture des lettres (table, colonnes, tri) dans negociations-donnees.js (lu aussi par le serveur), réexportée ici telle quelle.
export { VUE_FACTURES_FOURNISSEURS, COLONNES_FACTURES_LETTRES };
export const TABLE_ARTICLES = 'articles_fournisseur';
export const VUE_JOURNAL = 'v_journal_negociation';
export const COLONNES_JOURNAL = Object.freeze(['id', 'decision_id', 'article_fournisseur_id', 'type', 'ecrit_le', 'auteur', 'texte', 'prix_obtenu', 'somme_remboursee', 'date_fin']);
/** 079 (N2) : un appel regroupe ses lignes (`appel_id`), une annulation renvoie à la ligne annulée (`annule_id`, `annule`). Lues d'abord ; une base sans 079 retombe sur les colonnes d'avant. */
export const COLONNES_JOURNAL_APPEL = Object.freeze([...COLONNES_JOURNAL, 'appel_id', 'annule_id', 'annule']);
export const VUE_CONTACTS = 'v_contacts_fournisseur';
export const COLONNES_CONTACTS = Object.freeze(['id', 'fournisseur_id', 'nom', 'telephone', 'email', 'principal', 'cree_le']);
/** 234 (E5) : les contacts avec leur agence. Lue d'abord ; une base sans 234 retombe sur la vue d'avant (les contacts se lisent alors sans agence). */
export const VUE_CONTACTS_AGENCE = 'v_contacts_fournisseur_agence';
export const COLONNES_CONTACTS_AGENCE = Object.freeze([...COLONNES_CONTACTS, 'etablissement_id', 'agence_nom', 'agence_ville', 'agence_active']);

/**
 * Les contacts d'un fournisseur (N1, 078) : { lecture: 'ok' | 'panne' | 'absente', lignes, avecAgence }. Facultatif : une base sans 078 (`absente`) ou une panne ne cache jamais le cadre,
 * l'écran dit « Aucun contact » ou « Contacts : – ⓘ ». `avecAgence` (E5) : lus par la vue de 234, chaque contact porte son agence ; base sans 234 : la vue d'avant, sans agence. Ne lève jamais.
 */
export async function lireContactsFournisseur(fournisseurId, client) {
  try {
    const c = client ?? (await clientParDefaut());
    const options = (colonnes) => ({ colonnes: [...colonnes], filtres: [['fournisseur_id', 'eq', String(fournisseurId)]], tri: [{ col: 'principal', asc: false }, 'cree_le', 'id'] });
    let r = null, avecAgence = true;
    try { r = await c.lire(VUE_CONTACTS_AGENCE, options(COLONNES_CONTACTS_AGENCE)); } catch { r = null; } // absente ou illisible : la vue d'avant décide (elle dira « panne » si c'est une panne)
    if (!r) { avecAgence = false; r = await c.lire('v_contacts_fournisseur', options(COLONNES_CONTACTS)); }
    if (r.tronque) return { lecture: 'panne', lignes: [] };
    return { lecture: 'ok', lignes: r.lignes ?? [], avecAgence };
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', lignes: [] };
    console.warn('Négociations : contacts illisibles', e?.code ?? e?.message);
    return { lecture: 'panne', lignes: [] };
  }
}

/** Les lignes de v_hausses_etat des articles « à décider » (pour « Négocier » et « Accepter » : le corps de la décision) et leurs noms : { etats (Map article → ligne), articles }, ou null. Ne lève jamais. */
export async function lireHaussesADecider(ids, client) {
  const liste = [...new Set((ids ?? []).filter(Boolean).map(String))];
  if (!liste.length) return { etats: new Map(), articles: [] };
  try {
    const c = client ?? (await clientParDefaut());
    // 132 : le prix d'AVANT (v_hausses_passage) est lu avec l'état : « ancien → nouveau » part de lui, comme sur l'écran Négociations (mêmes chiffres partout).
    const [r, avant] = await Promise.all([c.lire(VUE_HAUSSES, { colonnes: [...COLONNES_HAUSSES], filtres: [['article_fournisseur_id', 'in', liste]], tri: ['article_fournisseur_id'] }), lireAvant(c.lire.bind(c), liste)]);
    const etats = new Map(joindreAvant((r.lignes ?? []).map(enEtatHausse), avant).map((x) => [x.article_fournisseur_id, x]));
    // Le nom et l'unité de chaque article (facultatifs : sans eux, « Article fournisseur sans nom » et un prix sans unité).
    let articles = [];
    try { articles = (await c.lire(TABLE_ARTICLES, { colonnes: ['id', 'designation', 'reference', 'unite'], filtres: [['id', 'in', liste]], tri: ['id'] })).lignes ?? []; } catch { articles = []; }
    return { etats, articles };
  } catch (e) {
    console.warn('Négociations : hausses à décider illisibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * L'historique des négociations de ces articles (journal en ajout seul, migration 063) : { evenements, tronque, lu }. `lu` faux : pas lu (« Sans nouvelles depuis » ne se calcule pas). TOUJOURS facultatif : une base sans la migration ou une panne rend un
 * historique vide, sans erreur (le cadre se dessine comme avant).
 */
export async function lireJournalNegociation(articles, client) {
  const ids = [...new Set((articles ?? []).filter(Boolean).map(String))];
  if (!ids.length) return { evenements: [], tronque: false, lu: true, appelDisponible: true };
  const c = client ?? (await clientParDefaut().catch(() => null));
  if (!c) return { evenements: [], tronque: false, lu: false, appelDisponible: false };
  const lire = (colonnes) => c.lire(VUE_JOURNAL, { colonnes: [...colonnes], filtres: [['article_fournisseur_id', 'in', ids]], tri: [{ col: 'ecrit_le', asc: false }, { col: 'id', asc: false }] });
  try {
    let appelDisponible = true;
    let r;
    try { r = await lire(COLONNES_JOURNAL_APPEL); } catch (e) {
      // Sans 079 les trois colonnes n'existent pas : on relit comme avant, et l'écran ne propose ni « Enregistrer » ni « Annuler » (la porte de l'appel n'existe pas non plus).
      if (e?.statut === 400 || e?.statut === 404 || vueAbsente(e)) { appelDisponible = false; r = await lire(COLONNES_JOURNAL); } else throw e;
    }
    return { evenements: r.lignes ?? [], tronque: r.tronque === true, lu: true, appelDisponible };
  } catch (e) {
    console.warn('Négociations : historique illisible, le cadre reste sans lui', e?.code ?? e?.message);
    return { evenements: [], tronque: false, lu: false, appelDisponible: false };
  }
}

/**
 * Le fournisseur de chaque article « moins cher » (Map identifiant d'article → identifiant du fournisseur), pour écrire la lettre par l'IDENTIFIANT et non par le nom (relecture Fable de la PR 899,
 * mineur 7). Facultatif : une lecture qui échoue ou tronquée rend null (la lettre se retrouve alors par le nom, comme avant).
 */
export async function lireFournisseursDesMoinsChers(calculs, client) {
  if (!(calculs instanceof Map)) return null;
  const ids = [...new Set([...calculs.values()].flatMap((c) => [c?.article_moins_cher_id, c?.article_moins_cher_moyen_id]).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];
  if (!ids.length) return new Map();
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire(TABLE_ARTICLES, { colonnes: ['id', 'fournisseur_id'], filtres: [['id', 'in', ids]], tri: ['id'] });
    if (r.tronque) return null;
    return new Map((r.lignes ?? []).filter((x) => x?.id && x.fournisseur_id).map((x) => [String(x.id), String(x.fournisseur_id)]));
  } catch (e) {
    console.warn('Négociations : fournisseurs des articles moins chers illisibles, lettres par le nom', e?.code ?? e?.message);
    return null;
  }
}

async function clientParDefaut() {
  const a = await acces();
  await a.connexionPrete();
  return a.clientBase();
}

/** Lit la période de l'espace sans jamais la dégrader : une lecture qui échoue garde la valeur déjà connue de la session (lirePeriodeAchats pose 12 en cas d'échec). */
async function periodePrete(client) {
  const avant = periodeAchats();
  const p = await lirePeriodeAchats(client);
  if (!p.lue) poserPeriodeAchats(avant);
  return periodeAchats();
}

/**
 * Les lettres des fournisseurs (Map identifiant → { lettre, rang, depense, nom }) et si elles sont rangées par dépense (`fiables`). Les factures acceptées de la période (v_td_fournisseurs_factures) rangent
 * les lettres ; une lecture qui échoue, est tronquée ou vide de factures donne un rangement par ordre alphabétique (`fiables` faux : l'écran le dit). `presents` : les fournisseurs à lettrer quoi qu'il arrive.
 */
export async function lireLettresFournisseurs(presents, client) {
  const propres = (presents ?? []).filter((p) => p && p.fournisseur_id);
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire(VUE_FACTURES_FOURNISSEURS, { colonnes: [...COLONNES_FACTURES_LETTRES], tri: [...TRI_FACTURES_LETTRES] });
    if (r.tronque) throw new Error('Lecture des dépenses incomplète');
    return { lettres: lettresFournisseurs(r.lignes ?? [], fenetrePeriode(), propres), fiables: true };
  } catch (e) {
    console.warn('Négociations : dépenses illisibles, lettres par ordre alphabétique', e?.code ?? e?.message);
    return { lettres: lettresFournisseurs([], null, propres), fiables: false };
  }
}

/**
 * Tout pour le cadre d'UN fournisseur (fiche commune, fiche d'appel) : { lignes (enLigne), totaux (la ligne du fournisseur de v_negociations_totaux, ou null), calculs (Map article → ligne brute de
 * v_hausses_calcul_surcout, ou null si illisible), lettres, lettresFiables, mois (période de l'espace), carnets et annuels (étape 4 des hausses : negociation-carnets-donnees.js) }.
 * `carnets: 'enjeux'` (la carte de la fiche) : seulement de quoi dire l'enjeu par an, le même que l'écran Négociations, sans les achats ni les coûts de l'année ; `false` : rien n'est lu. Lève une erreur seulement si les négociations ne peuvent pas être lues.
 * `progressif: true` (l'écran Négociations du fournisseur, première lecture) : rend dès que les lignes et tout ce que les boutons utilisent sont lus ; `attente` ({ annuels, lettres, totaux }) dit ce qui est
 * encore EN LECTURE (ni panne ni vide) et `suites` les promesses [clé, champs à ajouter] qui le complètent. Sans lui (la carte, une relecture après un geste) : tout d'un coup, comme avant.
 */
export async function lireNegociationFournisseur(fournisseurId, client, { carnets = true, progressif = false } = {}) {
  const id = String(fournisseurId);
  const c = client ?? (await clientParDefaut());
  const brutes = await lireNegociations({ fournisseurs: [id] }, c);
  const lignes = brutes.map(enLigne).filter(Boolean);
  const nom = lignes.find((l) => l.fournisseur)?.fournisseur ?? '';
  const articles = lignes.filter((l) => l.etat === 'a_negocier').map((l) => l.article_fournisseur_id).filter(Boolean);
  const presents = [{ fournisseur_id: id, fournisseur: nom }];
  // La période en même temps que tout ce qui ne s'en sert pas ; « Hausse sur un an » et les lettres l'attendent (elles la lisent dans la session).
  const periode = periodePrete(c);
  const lireTotaux = () => lireTotauxNegociations(c).then((t) => t.parFournisseur.get(id) ?? null, () => null);
  const lireLettres = () => periode.then(() => lireLettresFournisseurs(presents, c)).catch(() => ({ lettres: lettresFournisseurs([], null, presents), fiables: false }));
  const lireNoms = () => attendreNomsCourts(c).catch(() => null); // le nom court des autres fournisseurs (062) ; facultatif : sans lui, les vrais noms
  const [, t, k, f, j, d, a, u, n, ct, ca] = await Promise.allSettled([
    periode,
    progressif ? null : lireTotaux(),
    articles.length ? lireCalculsSurcout(articles, c) : Promise.resolve(new Map()),
    progressif ? null : lireLettres(),
    lireJournalNegociation(lignes.map((l) => l.article_fournisseur_id), c),
    lireDiscussionsArticles(lignes.map((l) => l.article_fournisseur_id).filter(Boolean), c), // état, contact, note, origine et somme remboursée (052, 053), terminées comprises ; facultatif
    articles.length ? lireAvoirsFournisseur(id, c) : Promise.resolve({ lecture: 'ok', lignes: [] }), // « Avoir envisageable » (066) ; facultatif
    periode.then(() => lireHausseFournisseur(id, c, brutes)), // « Hausse sur un an » ; facultatif
    progressif ? null : lireNoms(),
    lireContactsFournisseur(id, c), // N1 (078) ; facultatif
    carnets ? lireCarnetsNegociations(id, c, { sansAchats: carnets === 'enjeux' }) : null, // 137 et 162 ; facultatif, ne lève jamais
  ]);
  const lettres = !progressif && f.status === 'fulfilled' ? f.value : { lettres: lettresFournisseurs([], null, presents), fiables: false };
  const calculs = k.status === 'fulfilled' ? k.value : null;
  const fournisseurDe = await lireFournisseursDesMoinsChers(calculs, c);
  const hausse = u.status === 'fulfilled' ? u.value : null;
  const aDecider = (hausse?.ligne?.statuts?.a_decider ?? []).map((x) => x.id);
  const journal = j.status === 'fulfilled' ? j.value : { evenements: [], tronque: false, lu: false, appelDisponible: false };
  const lireAnnuels = () => (carnets === 'enjeux' ? lireEnjeux(aDecider, c).then((enjeux) => ({ enjeux })) : carnets ? lireCarnetsAnnuels(aDecider, c) : Promise.resolve(null));
  const [haussesEtat, annuels, envois] = await Promise.all([lireHaussesADecider(aDecider, c), progressif ? null : lireAnnuels(), lireEnvoisDesContacts(journal.evenements, c)]);
  const r = {
    envois, // E5 : quels contacts du journal viennent d'un e-mail parti (Map `appel_id` → { partiLe, destinataires }) ; vide si rien, ou si la lecture n'est pas possible
    contacts: ct.status === 'fulfilled' ? ct.value : { lecture: 'panne', lignes: [] }, haussesEtat: haussesEtat?.etats ?? null, articlesADecider: haussesEtat?.articles ?? [],
    lignes, nom, fournisseurDe, carnets: ca.status === 'fulfilled' ? ca.value : null, annuels,
    hausse,
    totaux: !progressif && t.status === 'fulfilled' ? t.value : null,
    calculs,
    lettres: lettres.lettres, lettresFiables: lettres.fiables, mois: periodeAchats(),
    nomsCourts: !progressif && n.status === 'fulfilled' ? n.value : null,
    avoirs: a.status === 'fulfilled' ? a.value : { lecture: 'panne', lignes: [] },
    journal,
    discussions: d.status === 'fulfilled' ? { lecture: d.value.absente ? 'absente' : 'ok', lignes: d.value.lignes } : { lecture: 'panne', lignes: [] },
  };
  if (progressif) {
    // Lancées APRÈS l'essentiel (la file ne sert que 3 lectures à la fois) ; les coûts de l'année d'abord : des boutons les attendent.
    r.attente = { annuels: true, lettres: true, totaux: true };
    r.suites = [
      lireAnnuels().then((x) => ['annuels', { annuels: x }], () => ['annuels', { annuels: { lecture: 'panne', parArticle: new Map(), enjeux: { lecture: 'panne', parArticle: new Map() } } }]),
      Promise.all([lireLettres(), lireNoms()]).then(([l, noms]) => ['lettres', { lettres: l.lettres, lettresFiables: l.fiables, nomsCourts: noms }]),
      lireTotaux().then((totaux) => ['totaux', { totaux }]),
    ];
  }
  return r;
}

/**
 * E5 : parmi les contacts du journal qui portent une référence (`appel_id`), lesquels viennent d'un e-mail parti. UNE lecture par la porte (`courriel_suivi`), seulement s'il y a des références.
 * Pas de droit, base ou serveur pas à jour, panne : Map vide (le fil dit alors « message copié », comme avant). Ne lève jamais.
 */
export async function lireEnvoisDesContacts(evenements, client) {
  const references = referencesDesContacts(evenements);
  if (!references.length || typeof client?.action !== 'function') return new Map();
  try { return envoisParReference(await client.action('courriel_suivi', { usage: USAGE_HAUSSE, references })); } catch { return new Map(); }
}

/** « Hausse sur un an » de la fiche : les mêmes statuts et les mêmes détails que la liste et le Kanban. { ligne, details } ou null si les négociations ne se lisent pas. Ne lève jamais. */
async function lireHausseFournisseur(id, c, negociationsLues) {
  const statuts = await lireStatutsFournisseurs(c, new Date(), { sansJournal: true, negociationsLues });
  if (!statuts) return null;
  const ligne = statuts.get(id) ?? null;
  const ids = Object.values(ligne?.statuts ?? {}).flatMap((articles) => articles.map((a) => a.id));
  return { ligne, details: ids.length ? await lireDetailsHausse(ids, c, negociationsLues) : null };
}

/** Tout pour la case « Économies obtenues » (espace entier) : { lignes (enLigne), totaux (ligne « espace » ou null), lettres, lettresFiables }. Lève une erreur seulement si les négociations ne peuvent pas être lues. */
export async function lireNegociationsEspace(client) {
  const c = client ?? (await clientParDefaut());
  const brutes = await lireNegociations({}, c);
  const lignes = brutes.map(enLigne).filter(Boolean);
  await periodePrete(c);
  const [t, f] = await Promise.allSettled([
    lireTotauxNegociations(c),
    lireLettresFournisseurs([...new Map(lignes.filter((l) => l.fournisseur_id).map((l) => [l.fournisseur_id, { fournisseur_id: l.fournisseur_id, fournisseur: l.fournisseur }])).values()], c),
  ]);
  const lettres = f.status === 'fulfilled' ? f.value : { lettres: lettresFournisseurs([], null, []), fiables: false };
  return { lignes, totaux: t.status === 'fulfilled' ? t.value.espace : null, lettres: lettres.lettres, lettresFiables: lettres.fiables };
}
