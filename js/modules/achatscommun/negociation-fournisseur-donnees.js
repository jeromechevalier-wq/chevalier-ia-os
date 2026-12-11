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

const acces = () => import('../../os/acces-base.js');
export const VUE_FACTURES_FOURNISSEURS = 'v_td_fournisseurs_factures';
export const COLONNES_FACTURES_LETTRES = Object.freeze(['facture_id', 'fournisseur_id', 'fournisseur', 'date_ref', 'montant_ht']);
export const TABLE_ARTICLES = 'articles_fournisseur';
export const VUE_JOURNAL = 'v_journal_negociation';
export const COLONNES_JOURNAL = Object.freeze(['id', 'decision_id', 'article_fournisseur_id', 'type', 'ecrit_le', 'auteur', 'texte', 'prix_obtenu', 'somme_remboursee', 'date_fin']);

/**
 * L'historique des négociations de ces articles (journal en ajout seul, migration 063) : { evenements, tronque, lu }. `lu` faux : pas lu (« Sans nouvelles depuis » ne se calcule pas). TOUJOURS facultatif : une base sans la migration ou une panne rend un
 * historique vide, sans erreur (le cadre se dessine comme avant).
 */
export async function lireJournalNegociation(articles, client) {
  const ids = [...new Set((articles ?? []).filter(Boolean).map(String))];
  if (!ids.length) return { evenements: [], tronque: false, lu: true };
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire(VUE_JOURNAL, { colonnes: [...COLONNES_JOURNAL], filtres: [['article_fournisseur_id', 'in', ids]], tri: [{ col: 'ecrit_le', asc: false }, { col: 'id', asc: false }] });
    return { evenements: r.lignes ?? [], tronque: r.tronque === true, lu: true };
  } catch (e) {
    console.warn('Négociations : historique illisible, le cadre reste sans lui', e?.code ?? e?.message);
    return { evenements: [], tronque: false, lu: false };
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
    const r = await c.lire(VUE_FACTURES_FOURNISSEURS, { colonnes: [...COLONNES_FACTURES_LETTRES], tri: [{ col: 'date_ref', asc: false }, 'facture_id'] });
    if (r.tronque) throw new Error('Lecture des dépenses incomplète');
    return { lettres: lettresFournisseurs(r.lignes ?? [], fenetrePeriode(), propres), fiables: true };
  } catch (e) {
    console.warn('Négociations : dépenses illisibles, lettres par ordre alphabétique', e?.code ?? e?.message);
    return { lettres: lettresFournisseurs([], null, propres), fiables: false };
  }
}

/**
 * Tout pour le cadre d'UN fournisseur (fiche commune, fiche d'appel) : { lignes (enLigne), totaux (la ligne du fournisseur de v_negociations_totaux, ou null), calculs (Map article → ligne brute de
 * v_hausses_calcul_surcout, ou null si illisible), lettres, lettresFiables, mois (période de l'espace) }. Lève une erreur seulement si les négociations ne peuvent pas être lues.
 */
export async function lireNegociationFournisseur(fournisseurId, client) {
  const id = String(fournisseurId);
  const c = client ?? (await clientParDefaut());
  const brutes = await lireNegociations({ fournisseurs: [id] }, c);
  const lignes = brutes.map(enLigne).filter(Boolean);
  const nom = lignes.find((l) => l.fournisseur)?.fournisseur ?? '';
  const articles = lignes.filter((l) => l.etat === 'a_negocier').map((l) => l.article_fournisseur_id).filter(Boolean);
  await periodePrete(c);
  const [t, k, f, j, d, a, u, n] = await Promise.allSettled([
    lireTotauxNegociations(c),
    articles.length ? lireCalculsSurcout(articles, c) : Promise.resolve(new Map()),
    lireLettresFournisseurs([{ fournisseur_id: id, fournisseur: nom }], c),
    lireJournalNegociation(lignes.map((l) => l.article_fournisseur_id), c),
    lireDiscussionsArticles(lignes.map((l) => l.article_fournisseur_id).filter(Boolean), c), // état, contact, note, origine et somme remboursée (052, 053), terminées comprises ; facultatif
    articles.length ? lireAvoirsFournisseur(id, c) : Promise.resolve({ lecture: 'ok', lignes: [] }), // « Avoir envisageable » (066) ; facultatif
    lireHausseFournisseur(id, c, brutes), // « Hausse sur un an » ; facultatif
    attendreNomsCourts(c), // le nom court des autres fournisseurs (062) ; facultatif : sans lui, les vrais noms
  ]);
  const lettres = f.status === 'fulfilled' ? f.value : { lettres: lettresFournisseurs([], null, [{ fournisseur_id: id, fournisseur: nom }]), fiables: false };
  const calculs = k.status === 'fulfilled' ? k.value : null;
  const fournisseurDe = await lireFournisseursDesMoinsChers(calculs, c);
  return {
    lignes, nom, fournisseurDe,
    hausse: u.status === 'fulfilled' ? u.value : null,
    totaux: t.status === 'fulfilled' ? t.value.parFournisseur.get(id) ?? null : null,
    calculs,
    lettres: lettres.lettres, lettresFiables: lettres.fiables, mois: periodeAchats(),
    nomsCourts: n.status === 'fulfilled' ? n.value : null,
    avoirs: a.status === 'fulfilled' ? a.value : { lecture: 'panne', lignes: [] },
    journal: j.status === 'fulfilled' ? j.value : { evenements: [], tronque: false, lu: false },
    discussions: d.status === 'fulfilled' ? { lecture: d.value.absente ? 'absente' : 'ok', lignes: d.value.lignes } : { lecture: 'panne', lignes: [] },
  };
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
