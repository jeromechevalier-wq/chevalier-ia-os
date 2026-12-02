// Module Achats « Tableau de bord 2 » : lectures dans la base de l'espace. AUCUNE écriture (043 : la seule écriture de l'onglet, décider d'une hausse, est dans hausses.js).
// Lecture : UNIQUEMENT par `clientBase().lire(...)` (vues nommées, colonnes nommées, tri, plafond de 20 pages DIT à l'écran). Aucun appel réseau n'est écrit ici.
// Trois lectures séparées, pour qu'une panne de l'une ne touche pas les autres onglets : les factures et les chantiers (onglets Dirigeant, Pilotage, Liste),
// les lignes d'achat (Prix et hausses, Lignes et articles, et les articles d'un fournisseur) et les fournisseurs et agences.
import { clientBase, connexionPrete, verifierAcces } from '../../os/acces-base.js';
import { nombre } from './formats.js';
import { VUE_FACTURES, VUE_CHANTIERS, VUE_PRIX_LIGNES, VUE_PRIX_ARTICLES, VUE_PRIX_PONTS, VUE_FOURN_FICHES, VUE_FOURN_AGENCES, VUE_FOURN_FACTURES, VUE_POIDS, TABLE_RAPPROCHEMENTS, COLONNES_FACTURES, COLONNES_CHANTIERS, COLONNES_PRIX_LIGNES, COLONNES_PRIX_ARTICLES, COLONNES_PRIX_PONTS, COLONNES_FOURN_FICHES, COLONNES_FOURN_AGENCES, COLONNES_FOURN_FACTURES, COLONNES_POIDS, COLONNES_RAPPROCHEMENTS, VUE_HAUSSES, COLONNES_HAUSSES, VUE_A_TRAITER, COLONNES_A_TRAITER, VUE_CARTES_HAUSSES, COLONNES_CARTES_HAUSSES, enCarteHausse, VUE_DECISIONS_HAUSSES, COLONNES_DECISIONS_HAUSSES, factureVisible, enLignePrix, enAttributs, enPont, enEtatHausse, enDecisionHausse, enFactureTableau, etatsRapprochements, enPoids, poidsAbsentDeLaBase, messages } from './colonnes.js';
import { ORDRE_PRIX_LIGNES } from './prix.js';
import { enAgence, enFacture, enFiche } from './fournisseurs.js';
import { lireCalculsSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { lireNegociations, lireTousResultatsDecisions } from '../achatscommun/negociations-donnees.js';
import { enNegociation, enLigneContestation } from './negociations-logique.js';
import { lireContestations, lireTousResultatsContestations } from '../achatscommun/contestations-donnees.js';

export * from './colonnes.js';

/** Factures (sans les refusées archivées) et chantiers. Renvoie { factures, chantiers, tronque, message }. Lève l'erreur de la couche d'accès. */
export async function lireDonnees() {
  await connexionPrete();
  const base = clientBase();
  const [f, c] = await Promise.all([
    base.lire(VUE_FACTURES, { colonnes: COLONNES_FACTURES, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] }),
    base.lire(VUE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['chantier', 'chantier_id'] }),
  ]);
  return { factures: f.lignes.filter(factureVisible).map(enFactureTableau), chantiers: c.lignes.map((x) => ({ ...x, budget_ht: nombre(x.budget_ht), accepte_ht: nombre(x.accepte_ht), en_attente_ht: nombre(x.en_attente_ht), reste_ht: nombre(x.reste_ht), pct_budget_consomme: nombre(x.pct_budget_consomme), budget_renseigne: x.budget_renseigne === true })), tronque: f.tronque || c.tronque, message: messages(f, c) };
}

/**
 * 043 (idée 13) : l'état des hausses calculé par la base (v_hausses_etat), lecture DE SECOURS (modèle lireRefus des Articles) : sans la vue (043 pas installée, base
 * Supabase) ou en cas d'échec, `null` : les cartes n'ont alors ni boutons ni pastille, le reste de l'onglet ne bouge pas.
 */
async function lireHausses(base) {
  try {
    const r = await base.lire(VUE_HAUSSES, { colonnes: COLONNES_HAUSSES, tri: ['article_fournisseur_id'] });
    return r.tronque ? null : (r.lignes ?? []).map(enEtatHausse);
  } catch (e) {
    console.warn('Prix et hausses : décisions sur les hausses indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * 044 (plan C8) : par article, les volumes de la période, le moins cher du groupe et le surcoût (v_hausses_cartes), en Map article → ligne ; et les articles à traiter
 * (v_hausses_a_traiter, Poids € A) en Set. Lectures DE SECOURS : sans la vue (base en 043, Supabase) ou en cas d'échec, `null` (cartes calculées comme avant, pas de phrase
 * du surcoût, pas de pastille « À traiter »).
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
    console.warn('Prix et hausses : hausses à traiter indisponibles', e?.code ?? e?.message);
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
 * Lignes d'achat (les plus récentes d'abord), fiches des articles, ponts automatiques, (043) état des hausses et (044) cartes et hausses à traiter. Renvoie
 * { lignes, attributs, ponts, etats, etatsTronques, hausses, cartes, aTraiter, calculs, tronque, message }. C12 : `calculs` vaut `undefined` ici (« en lecture ») ;
 * l'écran lit ensuite la vue 047 à part (lireCalculsPrix) et pose le résultat sur ce même objet (Map article → ligne de v_hausses_calcul_surcout, ou null en échec).
 * A87 : `etats` = Map article → 'valide' | 'suggere' (règle de l'écran Articles, etatsRapprochements ; un article absent est « à rapprocher »), ou null si cette
 * lecture-là a échoué : les pastilles « À rapprocher », « Suggestions IA à valider » et « Rapprochés » sont alors grisées avec leur raison, le reste s'affiche.
 * `tronque` et `message` ne parlent que des lignes d'achat (et fiches, ponts) ; `etatsTronques` dit à part que la table des rapprochements a atteint le plafond.
 */
export async function lirePrix() {
  await connexionPrete();
  const base = clientBase();
  const [l, a, p, r, hausses, cartes, aTraiter] = await Promise.all([
    base.lire(VUE_PRIX_LIGNES, { colonnes: COLONNES_PRIX_LIGNES, tri: ORDRE_PRIX_LIGNES }),
    base.lire(VUE_PRIX_ARTICLES, { colonnes: COLONNES_PRIX_ARTICLES, tri: ['article_fournisseur_id'] }),
    base.lire(VUE_PRIX_PONTS, { colonnes: COLONNES_PRIX_PONTS, tri: ['article_source_id', 'article_cible_id'] }),
    base.lire(TABLE_RAPPROCHEMENTS, { colonnes: COLONNES_RAPPROCHEMENTS, tri: ['article_fournisseur_id'] }).catch((e) => { console.warn('Tableau de bord : états des rapprochements illisibles', e?.code ?? e?.message); return null; }),
    lireHausses(base),
    lireCartes(base),
    lireATraiter(base),
  ]);
  const etats = r ? etatsRapprochements(r.lignes) : null;
  return { lignes: l.lignes.map(enLignePrix), attributs: a.lignes.map(enAttributs), ponts: p.lignes.map(enPont), etats, etatsTronques: Boolean(r?.tronque), hausses, cartes, aTraiter, calculs: undefined,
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
    return { decisions: (r.lignes ?? []).map(enDecisionHausse), message: r.message || '' };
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
    const resultats = await lireTousResultatsDecisions(clientBase());
    return { resultats, message: '' };
  } catch (e) {
    console.warn('Export des résultats des négociations : lecture impossible', e?.code ?? e?.message);
    return { resultats: [], message: MESSAGE_RESULTATS_ABSENTS };
  }
}

/**
 * Négociation des hausses : les négociations de v_negociations (états et prix), lues APRÈS l'affichage de Prix et hausses (jamais avant : la vue empilée peut être lente). Ne lève
 * JAMAIS d'erreur : rend la liste (vide sans la vue, base sans 048), ou null en cas de panne (les cartes gardent alors leur état d'avant, sans résultat).
 */
export async function lireNegociationsPourCartes() {
  try {
    await connexionPrete();
    return (await lireNegociations({}, clientBase())).map(enNegociation).filter(Boolean);
  } catch (e) {
    console.warn('Prix et hausses : négociations indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/**
 * Écran « Négociations » : les négociations (v_negociations) ET les factures par fournisseur (v_td_fournisseurs_factures : seulement pour la dépense qui range les lettres A, B, C…).
 * Les négociations sont obligatoires (une panne lève l'erreur : l'écran dit « Impossible de lire »). Les factures sont facultatives : en cas d'échec `factures` vaut null et l'écran
 * le dit (lettres rangées par ordre alphabétique). Rend { negociations, factures }.
 */
export async function lireEcranNegociations() {
  await connexionPrete();
  const base = clientBase();
  // Partie 2 (051) : les contestations sont lues à part ; une panne ne cache pas les négociations (`contestations` null : l'écran le dit), une vue absente donne une liste vide.
  const [n, k, f] = await Promise.all([
    lireNegociations({}, base),
    lireContestations(base).then((l) => l.map(enLigneContestation).filter(Boolean)).catch((e) => { if (e?.code === 'reconnexion') throw e; console.warn('Négociations : contestations illisibles', e?.code ?? e?.message); return null; }),
    base.lire(VUE_FOURN_FACTURES, { colonnes: COLONNES_FOURN_FACTURES, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] })
      .then((r) => (r.tronque ? null : (r.lignes ?? []).map(enFacture))).catch((e) => { console.warn('Négociations : dépenses des fournisseurs illisibles', e?.code ?? e?.message); return null; }),
  ]);
  return { negociations: n.map(enNegociation).filter(Boolean), contestations: k, factures: f };
}

/** Écran « Négociations » : l'état de l'accès à la base (connecté, non réglé, à renouveler, illisible), vérifié par la couche d'accès de la coque (comme l'écran des prix). */
export const verifierAccesNegociations = (forcer = false) => verifierAcces(forcer);
