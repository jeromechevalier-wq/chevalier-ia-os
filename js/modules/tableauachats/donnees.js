// Module Achats « Tableau de bord 2 » : lectures dans la base de l'espace. AUCUNE écriture (043 : la seule écriture de l'onglet, décider d'une hausse, est dans hausses.js).
// Lecture : UNIQUEMENT par `clientBase().lire(...)` (vues nommées, colonnes nommées, tri, plafond de 20 pages DIT à l'écran). Aucun appel réseau n'est écrit ici.
// Trois lectures séparées, pour qu'une panne de l'une ne touche pas les autres onglets : les factures et les chantiers (onglets Dirigeant, Pilotage, Liste),
// les lignes d'achat (Prix et hausses, Lignes et articles, et les articles d'un fournisseur) et les fournisseurs et agences.
import { clientBase, connexionPrete, verifierAcces } from '../../os/acces-base.js';
import { nombre } from './formats.js';
import { lireDestinations, VUE_FACTURES, VUE_CHANTIERS, VUE_PRIX_LIGNES, VUE_PRIX_ARTICLES, VUE_PRIX_PONTS, VUE_FOURN_FICHES, VUE_FOURN_AGENCES, VUE_FOURN_FACTURES, VUE_POIDS, TABLE_RAPPROCHEMENTS, COLONNES_FACTURES, COLONNES_CHANTIERS, COLONNES_PRIX_LIGNES, COLONNES_PRIX_ARTICLES, COLONNES_PRIX_PONTS, COLONNES_FOURN_FICHES, COLONNES_FOURN_AGENCES, COLONNES_FOURN_FACTURES, COLONNES_POIDS, COLONNES_RAPPROCHEMENTS, VUE_HAUSSES, COLONNES_HAUSSES, VUE_A_TRAITER, COLONNES_A_TRAITER, VUE_CARTES_HAUSSES, COLONNES_CARTES_HAUSSES, enCarteHausse, VUE_DECISIONS_HAUSSES, COLONNES_DECISIONS_HAUSSES, enLignePrix, enAttributs, enPont, enEtatHausse, lireAvant, joindreAvant, enDecisionHausse, enFactureTableau, motCompte, etatsRapprochements, enPoids, poidsAbsentDeLaBase, messages } from './colonnes.js';
import { ORDRE_PRIX_LIGNES } from './prix.js';
import { attendreNomsCourts, surNomsCourtsChanges } from '../achatscommun/noms-courts.js';
import { enAgence, enFacture, enFiche } from './fournisseurs.js';
import { lireCalculsSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { lireNegociations, lireTousResultatsDecisions } from '../achatscommun/negociations-donnees.js';
import { lignesEcran } from './negociations-logique.js';
import { enDiscussion } from '../achatscommun/a-negocier.js';
import { lireToutesDiscussions, lireSommesRemboursees } from '../achatscommun/a-negocier-donnees.js';
import { lireContestations, lireTousResultatsContestations } from '../achatscommun/contestations-donnees.js';

import { lireAVerifier, marquerHausses } from '../achatscommun/a-verifier.js';

export * from './colonnes.js';

/** Factures (sans les refusées archivées) et chantiers. Renvoie { factures, chantiers, tronque, message }. Lève l'erreur de la couche d'accès. */
/** PERF1 · P1 : la clé de la base visée (adresse et espace, jamais de secret) pour la mémoire de l'écran ; null si la base n'est pas réglée (rien n'est gardé). */
export function cleBaseTableau() {
  try { const c = clientBase(); return c.cleBase(); } catch { return null; }
}

/**
 * « Plus de validation » allumé SEULEMENT : depuis quand et par qui chaque facture compte (v_factures_comptage, 145) et les factures avec un point acquitté en vigueur (142).
 * Pose `comptage`, `avec_point_acquitte` et le mot d'état. Une lecture en échec ou coupée : la clé n'est pas posée (la case dit « – ⓘ », jamais 0).
 */
async function avecControles(base, factures) {
  const { MOTS_SANS_VALIDATION } = await import('./mots-factures.js');
  const lire = async (vue, colonnes) => {
    try { const r = await base.lire(vue, { colonnes, tri: ['facture_id'] }); return r.tronque ? null : r.lignes; } catch (e) {
      console.warn(`Tableau de bord : ${vue} illisible`, e?.codeServeur ?? e?.code ?? e?.message);
      return null;
    }
  };
  const [comptages, points] = await Promise.all([lire('v_factures_comptage', ['facture_id', 'comptee', 'comptee_le', 'comptee_par']), lire('v_factures_points_acquittes', ['facture_id'])]);
  const parFacture = comptages && new Map(comptages.map((x) => [String(x.facture_id), x.comptee === true ? { le: x.comptee_le ?? null, par: x.comptee_par ?? null } : null]));
  const acquittees = points && new Set(points.map((x) => String(x.facture_id)));
  return factures.map((f) => ({ ...f, statut_fr: MOTS_SANS_VALIDATION.statuts[f.statut] ?? f.statut_fr,
    ...(parFacture ? { comptage: parFacture.get(String(f.facture_id)) ?? null } : {}), ...(acquittees ? { avec_point_acquitte: acquittees.has(String(f.facture_id)) } : {}) }));
}

/** L'interrupteur de l'espace. Chargé à la demande : ce fichier-ci est lu dès le démarrage de l'appli (chiffre du menu). Ne lève jamais : tout échec = éteint, le tableau d'avant. */
const interrupteurDe = async (base) => { try { return await (await import('../achatscommun/sans-validation.js')).lireInterrupteur(base); } catch (e) { console.warn('Tableau de bord : interrupteur illisible', e?.message); return { allume: false }; } };

export async function lireDonnees() {
  await connexionPrete();
  const base = clientBase();
  const [f, c, d, interrupteur] = await Promise.all([
    base.lire(VUE_FACTURES, { colonnes: COLONNES_FACTURES, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] }),
    base.lire(VUE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['chantier', 'chantier_id'] }),
    lireDestinations(base),
    interrupteurDe(base), // ne lève jamais ; éteint : rien d'autre n'est lu
  ]);
  const factures = f.lignes.map(enFactureTableau);
  return { factures: interrupteur.allume ? await avecControles(base, factures) : factures.map(motCompte), allume: interrupteur.allume, chantiers: c.lignes.map((x) => ({ ...x, budget_ht: nombre(x.budget_ht), accepte_ht: nombre(x.accepte_ht), en_attente_ht: nombre(x.en_attente_ht), reste_ht: nombre(x.reste_ht), pct_budget_consomme: nombre(x.pct_budget_consomme), budget_renseigne: x.budget_renseigne === true })),
    destinations: d.lignes, tronque: f.tronque || c.tronque || d.tronque, message: messages(f, c, d) };
}


/**
 * 043 (idée 13) : l'état des hausses calculé par la base (v_hausses_etat), lecture DE SECOURS (modèle lireRefus des Articles) : sans la vue (043 pas installée, base
 * Supabase) ou en cas d'échec, `null` : les cartes n'ont alors ni boutons ni pastille, le reste de l'onglet ne bouge pas.
 */
async function lireHausses(base) {
  try {
    // 132 : le prix d'AVANT le dernier changement de prix (v_hausses_passage) est lu en même temps ; sans lui (vue absente), les états restent sans prix d'avant.
    const [r, avant] = await Promise.all([base.lire(VUE_HAUSSES, { colonnes: COLONNES_HAUSSES, tri: ['article_fournisseur_id'] }), lireAvant(base.lire.bind(base))]);
    return r.tronque ? null : joindreAvant((r.lignes ?? []).map(enEtatHausse), avant);
  } catch (e) {
    console.warn('Prix et hausses : décisions sur les hausses indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * 044 (plan C8) : par article, les volumes de la période, le moins cher du groupe et le surcoût (v_hausses_cartes), en Map article → ligne ; et les articles à décider
 * (v_hausses_a_traiter, Poids € A) en Set. Lectures DE SECOURS : sans la vue (base en 043, Supabase) ou en cas d'échec, `null` (cartes calculées comme avant, pas de phrase
 * du surcoût, pas de pastille « À décider »).
 */
async function lireCartes(base) {
  try {
    const r = await base.lire(VUE_CARTES_HAUSSES, { colonnes: COLONNES_CARTES_HAUSSES, tri: ['article_fournisseur_id'] });
    return r.tronque ? null : new Map((r.lignes ?? []).map(enCarteHausse).map((x) => [x.article_fournisseur_id, x]));
  } catch (e) {
    console.warn('Prix et hausses : chiffres des cartes de la base indisponibles', e?.code ?? e?.message);
    return null;
  }
}
/**
 * C12 (047) : les chiffres du surcoût en deux montants (v_hausses_calcul_surcout), lus UNE fois, toutes les lignes, sans filtre, en Map article → ligne brute
 * (à passer à achatscommun/calcul-surcout.js). Lecture DE SECOURS, à part de lireCartes : sans la vue (047 pas installée) ou en cas d'échec, `null` : la carte garde
 * la phrase et le montant au dernier prix d'aujourd'hui, la puce du prix moyen dit « pas disponible pour l'instant », sans ⓘ (cas C5 du brief C12).
 * Suite de la relecture Fable de la PR 892 (Q65, validée par Jérôme) : lue APRÈS l'affichage de l'onglet (ecran.js, chargerLesCalculs), plus dans le Promise.all
 * de lirePrix : une vue lente ne retarde plus « Prix et hausses ». Ne lève JAMAIS d'erreur.
 */
export async function lireCalculsPrix() {
  try {
    await connexionPrete();
    return await lireCalculsSurcout(undefined, clientBase());
  } catch (e) {
    console.warn('Prix et hausses : calcul du surcoût en deux montants indisponible', e?.code ?? e?.message);
    return null;
  }
}
async function lireATraiter(base) {
  try {
    const r = await base.lire(VUE_A_TRAITER, { colonnes: COLONNES_A_TRAITER, tri: ['article_fournisseur_id'] });
    return r.tronque ? null : new Set((r.lignes ?? []).map((x) => String(x.article_fournisseur_id)));
  } catch (e) {
    console.warn('Prix et hausses : hausses à décider indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * 044 (plan C8, dessin validé point 1) : compteur « Hausses de prix » du menu = NOMBRE de lignes de v_hausses_a_traiter, compté par la base (aucune ligne d'achat lue).
 * Lève l'erreur de lecture (vue absente, panne) : la coque n'affiche alors rien, jamais un faux 0.
 */
export async function compterHaussesATraiter() {
  await connexionPrete();
  return clientBase().compter(VUE_A_TRAITER, COLONNES_A_TRAITER[0]);
}

/**
 * Lignes d'achat (les plus récentes d'abord), fiches des articles, ponts automatiques, (043) état des hausses et (044) cartes et hausses à décider. Renvoie
 * { lignes, attributs, ponts, etats, etatsTronques, hausses, cartes, aTraiter, calculs, tronque, message }. C12 : `calculs` vaut `undefined` ici (« en lecture ») ;
 * l'écran lit ensuite la vue 047 à part (lireCalculsPrix) et pose le résultat sur ce même objet (Map article → ligne de v_hausses_calcul_surcout, ou null en échec).
 * A87 : `etats` = Map article → 'valide' | 'suggere' (règle de l'écran Articles, etatsRapprochements ; un article absent est « à rapprocher »), ou null si cette
 * lecture-là a échoué : les pastilles « À rapprocher », « Suggestions IA à valider » et « Rapprochés » sont alors grisées avec leur raison, le reste s'affiche.
 * `tronque` et `message` ne parlent que des lignes d'achat (et fiches, ponts) ; `etatsTronques` dit à part que la table des rapprochements a atteint le plafond.
 */
export async function lirePrix() {
  await connexionPrete();
  const base = clientBase();
  const [l, a, p, r, etatsHausses, cartes, aTraiter, aVerifier] = await Promise.all([
    base.lire(VUE_PRIX_LIGNES, { colonnes: COLONNES_PRIX_LIGNES, tri: ORDRE_PRIX_LIGNES }),
    base.lire(VUE_PRIX_ARTICLES, { colonnes: COLONNES_PRIX_ARTICLES, tri: ['article_fournisseur_id'] }),
    base.lire(VUE_PRIX_PONTS, { colonnes: COLONNES_PRIX_PONTS, tri: ['article_source_id', 'article_cible_id'] }),
    base.lire(TABLE_RAPPROCHEMENTS, { colonnes: COLONNES_RAPPROCHEMENTS, tri: ['article_fournisseur_id'] }).catch((e) => { console.warn('Tableau de bord : états des rapprochements illisibles', e?.code ?? e?.message); return null; }),
    lireHausses(base),
    lireCartes(base),
    lireATraiter(base),
    lireAVerifier(base.lire.bind(base)), // 229 : ne lève pas (vue absente : rien)
  ]);
  const hausses = marquerHausses(etatsHausses, aVerifier);
  const etats = r ? etatsRapprochements(r.lignes) : null;
  return { lignes: l.lignes.map(enLignePrix), attributs: a.lignes.map(enAttributs), ponts: p.lignes.map(enPont), etats, etatsTronques: Boolean(r?.tronque), hausses, aVerifier, cartes, aTraiter, calculs: undefined,
    tronque: l.tronque || a.tronque || p.tronque, message: messages(l, a, p) };
}

/**
 * A87 : « Poids € » de chaque article (vue lente : plusieurs secondes sur une grosse base), lu À PART de lirePrix pour ne pas retarder l'onglet. Ne lève JAMAIS d'erreur :
 * rend { classes, etat } avec `etat` = 'ok' (classes = Map article → 'A' | 'B' | 'C'), 'absent' (la vue n'existe pas pour cette base) ou 'erreur' (panne passagère : « Réessayer »).
 */
export async function lirePoids() {
  try {
    await connexionPrete();
    const base = clientBase();
    const r = await base.lire(VUE_POIDS, { colonnes: COLONNES_POIDS, tri: ['article_fournisseur_id'] });
    return { classes: new Map(r.lignes.map(enPoids).map((x) => [x.article_fournisseur_id, x.classe])), etat: 'ok', tronque: !!r.tronque };
  } catch (e) {
    console.warn('Tableau de bord : « Poids € » indisponible', e?.code ?? e?.message, e?.statut ?? '');
    return { classes: null, etat: poidsAbsentDeLaBase(e) ? 'absent' : 'erreur', tronque: false };
  }
}

/** Fournisseurs, agences et factures acceptées par fournisseur. Renvoie { fiches, agences, factures, tronque, message }. */
export async function lireFournisseurs() {
  await connexionPrete();
  const base = clientBase();
  const [f, a, x] = await Promise.all([
    base.lire(VUE_FOURN_FICHES, { colonnes: COLONNES_FOURN_FICHES, tri: ['fournisseur_id'] }),
    base.lire(VUE_FOURN_AGENCES, { colonnes: COLONNES_FOURN_AGENCES, tri: ['etablissement_id'] }),
    base.lire(VUE_FOURN_FACTURES, { colonnes: COLONNES_FOURN_FACTURES, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] }),
  ]);
  return { fiches: f.lignes.map(enFiche), agences: a.lignes.map(enAgence), factures: x.lignes.map(enFacture), tronque: f.tronque || a.tronque || x.tronque, message: messages(f, a, x) };
}

/**
 * 043 (idée 13) : l'historique des décisions sur les hausses (archives comprises), pour l'export. Sans la vue (043 pas installée) ou en cas d'échec : aucune
 * ligne et un message (jamais d'erreur : la sauvegarde complète des achats ne casse pas pour cette table). Renvoie { decisions, message }.
 */
export const MESSAGE_DECISIONS_ABSENTES = 'Les décisions sur les hausses ne sont pas lisibles dans cette base (pas encore installées ?) : leur fichier ne contient que les en-têtes.';
export async function lireDecisionsHausses() {
  try {
    await connexionPrete();
    const base = clientBase();
    const r = await base.lire(VUE_DECISIONS_HAUSSES, { colonnes: COLONNES_DECISIONS_HAUSSES, tri: [{ col: 'decide_le', asc: true }, 'id'] });
    // « À négocier » (PR 3a) : les colonnes nouvelles (facture d'origine, prix de référence gardé, écart, contact) viennent de v_discussions ; vue absente ou panne : elles restent vides, le fichier sort quand même.
    const d = await lireDiscussionsSecours(base);
    const parDecision = new Map(d.lignes.map(enDiscussion).filter(Boolean).filter((x) => x.decision_id).map((x) => [x.decision_id, x]));
    return { decisions: (r.lignes ?? []).map(enDecisionHausse).map((x) => ({ ...x, discussion: parDecision.get(x.id) ?? null })), message: r.message || '' };
  } catch (e) {
    console.warn('Export des décisions sur les hausses : lecture impossible', e?.code ?? e?.message);
    return { decisions: [], message: MESSAGE_DECISIONS_ABSENTES };
  }
}

/**
 * Négociation des hausses (048) : l'historique des résultats notés (archives comprises), pour la sauvegarde. Sans la vue (base sans 048) ou en cas d'échec : aucune ligne et un
 * message (jamais d'erreur : la sauvegarde complète des achats ne casse pas pour cette table). Renvoie { resultats, message }.
 */
export const MESSAGE_CONTESTATIONS_ABSENTES = 'Les contestations ne sont pas lisibles dans cette base (pas encore installées ?) : leur fichier ne contient que les en-têtes.';
/** Sauvegarde (051) : toutes les contestations ('v_contestations'). Ne lève jamais : { contestations, message }. */
export async function lireContestationsSauvegarde() {
  try {
    await connexionPrete();
    return { contestations: await lireContestations(clientBase()), message: '' };
  } catch (e) {
    console.warn('Export des contestations : lecture impossible', e?.code ?? e?.message);
    return { contestations: [], message: MESSAGE_CONTESTATIONS_ABSENTES };
  }
}
/** Sauvegarde (051) : tout l'historique des résultats des contestations ('v_resultats_contestations'). Ne lève jamais : { resultats, message }. */
export async function lireResultatsContestationsSauvegarde() {
  try {
    await connexionPrete();
    return { resultats: await lireTousResultatsContestations(clientBase()), message: '' };
  } catch (e) {
    console.warn('Export des résultats des contestations : lecture impossible', e?.code ?? e?.message);
    return { resultats: [], message: MESSAGE_CONTESTATIONS_ABSENTES };
  }
}
export const MESSAGE_RESULTATS_ABSENTS = 'Les résultats des négociations ne sont pas lisibles dans cette base (pas encore installés ?) : leur fichier ne contient que les en-têtes.';
export async function lireResultatsNegociations() {
  try {
    await connexionPrete();
    const base = clientBase();
    const resultats = await lireTousResultatsDecisions(base);
    // « À négocier » (PR 3a) : la somme remboursée de chaque résultat (v_discussions_resultats, même id) ; vue absente ou panne : colonne vide, le fichier sort quand même.
    let sommes = new Map();
    try { sommes = new Map((await lireSommesRemboursees(base)).lignes.map((x) => [String(x.id), nombre(x.somme_remboursee)])); } catch (e) { console.warn('Export des résultats : sommes remboursées illisibles', e?.code ?? e?.message); }
    return { resultats: resultats.map((x) => ({ ...x, somme_remboursee: sommes.get(String(x.id)) ?? null })), message: '' };
  } catch (e) {
    console.warn('Export des résultats des négociations : lecture impossible', e?.code ?? e?.message);
    return { resultats: [], message: MESSAGE_RESULTATS_ABSENTS };
  }
}

/**
 * « À négocier » (PR 3a) : TOUTES les lignes de v_discussions, lecture DE SECOURS : vue absente (base sans 052) ou panne ne lèvent rien. Rend { lignes, lecture } avec `lecture` 'ok' | 'absente' | 'panne'
 * (la table et les cartes retombent alors sur l'état déduit de v_negociations et disent pourquoi les cases nouvelles manquent). Une reconnexion à faire remonte.
 */
async function lireDiscussionsSecours(base) {
  try {
    const r = await lireToutesDiscussions(base);
    return { lignes: r.lignes, lecture: r.absente ? 'absente' : 'ok' };
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    console.warn('Négociations : états illisibles (v_discussions)', e?.code ?? e?.message);
    return { lignes: [], lecture: 'panne' };
  }
}

/**
 * Négociation des hausses : les négociations de v_negociations (états et prix), lues APRÈS l'affichage de Prix et hausses (jamais avant : la vue empilée peut être lente). Ne lève
 * JAMAIS d'erreur : rend la liste (vide sans la vue, base sans 048), ou null en cas de panne (les cartes gardent alors leur état d'avant, sans résultat).
 */
export async function lireNegociationsPourCartes() {
  try {
    await connexionPrete();
    const base = clientBase();
    const [n, d] = await Promise.all([lireNegociations({}, base), lireDiscussionsSecours(base)]);
    return lignesEcran(n, d.lignes, d.lecture);
  } catch (e) {
    console.warn('Prix et hausses : négociations indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * Écran « Négociations » : les négociations (v_negociations) JOINTES à leurs états (v_discussions, par decision_id) ET les factures par fournisseur (v_td_fournisseurs_factures : seulement
 * pour la dépense qui range les lettres A, B, C…). Les négociations sont obligatoires (une panne lève l'erreur : l'écran dit « Impossible de lire »). Les états (v_discussions) et les factures
 * sont facultatifs : sans eux la table reste utilisable (état déduit de v_negociations, cases nouvelles « – ⓘ » ; lettres par ordre alphabétique). Les contestations ne sont plus lues ici.
 * Rend { negociations (lignes de l'écran), lectureDiscussions: 'ok' | 'absente' | 'panne', factures }.
 */
export async function lireEcranNegociations() {
  await connexionPrete();
  const base = clientBase();
  const [n, d, f] = await Promise.all([
    lireNegociations({}, base),
    lireDiscussionsSecours(base),
    base.lire(VUE_FOURN_FACTURES, { colonnes: COLONNES_FOURN_FACTURES, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] })
      .then((r) => (r.tronque ? null : (r.lignes ?? []).map(enFacture))).catch((e) => { console.warn('Négociations : dépenses des fournisseurs illisibles', e?.code ?? e?.message); return null; }),
  ]);
  return { negociations: lignesEcran(n, d.lignes, d.lecture), lectureDiscussions: d.lecture, factures: f };
}

/** Écran « Négociations » : l'état de l'accès à la base (connecté, non réglé, à renouveler, illisible), vérifié par la couche d'accès de la coque (comme l'écran des prix). */
export const verifierAccesNegociations = (forcer = false) => verifierAcces(forcer);

/** 062 : le dictionnaire des noms courts (lecture à part, tolérante, 3 s au plus) ; seul ce fichier parle à la base (verrou). */
export const lireDictionnaireNomsCourts = () => attendreNomsCourts(clientBase());
export { surNomsCourtsChanges };
