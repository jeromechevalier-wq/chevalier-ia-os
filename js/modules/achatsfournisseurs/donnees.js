// Module Achats « Fournisseurs » : lectures dans la base de l'espace et écritures par les actions métier.
// Lecture : UNIQUEMENT par `clientBase().lire(...)` (vues ou tables nommées, colonnes nommées, tri, plafond de 20 pages DIT à l'écran).
// Écritures (PR A15-2 : « L'IBAN est exact », « L'IBAN est faux ») : UNIQUEMENT par LES gestes IBAN communs des Achats (achatscommun/gestes-iban.js), qui passent par
// `actionsBase()` (porte de la base, ou webhook chez Supabase). Aucun appel réseau n'est écrit ici.
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { avecTypeRetrait, estBaseSupabase, lireIbansFaux } from '../achatscommun/ibans-faux.js';
import { creerGestesIban } from '../achatscommun/gestes-iban.js';
import { lireIbansSaisis } from '../achatscommun/ibans-saisis.js';
import { lireHistoriqueIban } from '../achatscommun/ibans-faux.js';
import { creerGestesFournisseur } from '../achatscommun/nouveau-fournisseur.js';
import { creerDonneesFiche, lecturesFiche } from '../achatscommun/fiche-fournisseur-donnees.js';
import { lireEssais } from '../achatscommun/essai.js';
import { attendreNomsCourts } from '../achatscommun/noms-courts.js';
import { lireSurcoutFournisseurs } from '../achatscommun/surcout-fournisseurs-donnees.js';
import { VUE_FACTURES_FOURNISSEURS } from '../achatscommun/negociation-fournisseur-donnees.js';
import { lireDetailsHausse } from '../achatscommun/hausse-an.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { lireStatutsFournisseurs, lireTout, lireParLots } from '../achatscommun/statuts-fournisseurs.js';
import { VUE_NEGOCIATIONS, vueAbsente } from '../achatscommun/negociations-donnees.js';
import { VUE_HAUSSES } from '../achatscommun/hausses-etat-lecture.js';
import { lettresFournisseurs } from '../achatscommun/lettres.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { lirePeriodeAchats } from '../achatscommun/periode-base.js';
import { lettresSecours } from '../achatscommun/negociations-lignes.js';

export const VUE_A_VERIFIER = 'fournisseurs_a_verifier';
export const TABLE_CONFIRMATIONS = 'ibans_confirmes';
export const TABLE_FOURNISSEURS = 'fournisseurs';

export const COLONNES_A_VERIFIER = ['fournisseur_id', 'siren', 'nom', 'iban', 'nb_factures', 'derniere_facture_le', 'a_une_facture_acceptee', 'vu_seulement_sur_refusee', 'facture_a_confirmer', 'revoque_le', 'motif_revocation', 'confirme_pour_autre_siren', 'vu_chez_autre_siren'];
export const COLONNES_CONFIRMATION = ['id', 'fournisseur_id', 'siren', 'iban', 'facture_id', 'moyen_verification', 'confirme_par', 'confirme_le', 'revoque_le', 'motif_revocation'];
export const COLONNES_FOURNISSEUR = ['id', 'siren', 'nom']; // A35 : le SIREN sert aux fournisseurs qui n'ont encore aucun IBAN (ils sont aussi dans la liste)
// PR A15-1 (migration 019) : le type du retrait d'une vérification et les IBAN déclarés faux, lus par LE lecteur commun des modules Achats
// (js/modules/achatscommun/ibans-faux.js ; décision A20 du 28/11/2026 : grand socle commun).
export { TABLE_IBANS_FAUX } from '../achatscommun/ibans-faux.js';

/**
 * Lit la file « fournisseurs à vérifier » et les confirmations d'IBAN (avec le nom de leur fournisseur, lu à part : la couche d'accès ne lit pas de table liée).
 * Renvoie { file, confirmations, faux, fournisseurs, message } (`fournisseurs` : les fiches { id, siren, nom }, A35 : celles sans IBAN sont aussi montrées) (`faux` : IBAN déclarés faux, migration 019 ; [] si la table n'existe pas dans cette base ; sa lecture en panne fait échouer le tout) ; `message` n'est pas vide quand une lecture a atteint le plafond de pages (la liste est alors peut-être incomplète : l'écran le dit).
 * Lève l'erreur de la couche d'accès (« reconnexion », « connexion », « reseau », « refus »…) : jamais une liste coupée présentée comme complète.
 */
export async function lireFournisseurs() {
  await connexionPrete();
  const base = clientBase();
  // Le type du retrait d'une vérification (019) n'existe pas chez Supabase : jamais demandé à cette base.
  const colonnes = avecTypeRetrait(base, COLONNES_CONFIRMATION);
  const [file, confirmations, noms, faux, saisis, essais, nomsCourts, historique] = await Promise.all([
    base.lire(VUE_A_VERIFIER, { colonnes: COLONNES_A_VERIFIER, tri: ['fournisseur_id', 'iban'] }),
    base.lire(TABLE_CONFIRMATIONS, { colonnes, tri: [{ col: 'confirme_le', asc: false }, 'id'] }),
    base.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEUR, tri: ['id'] }),
    lireIbansFaux(base),
    lireIbansSaisis(base), // A48 (028) : [] chez Supabase et sans 028 ; null (illisible) = aucun montré (jamais vérifiés d'office)
    lireEssais(base), // A41 : jamais en échec (null = aucun fournisseur d'essai connu)
    attendreNomsCourts(base), // 062 : le dictionnaire des noms courts (lu en parallèle ; jamais d'exception ; vrais noms après un délai court)
    lireHistoriqueIban(base), // 11/12/2026 : IBAN connus par l'historique (null : pas de mise en service réglée, ou illisible ; jamais d'exception)
  ]);
  // Une liste des IBAN faux illisible (panne) : la lecture échoue (« Réessayer ») ; jamais un IBAN montré « vérifié » alors qu'il a peut-être été déclaré faux.
  if (faux === null) throw new Error('Lecture des IBAN faux impossible.');
  const nomDe = new Map(noms.lignes.map((f) => [f.id, f.nom ?? null]));
  return {
    file: file.lignes,
    confirmations: confirmations.lignes.map((c) => ({ ...c, nom: nomDe.get(c.fournisseur_id) ?? null })),
    faux: faux.map((d) => ({ ...d, nom: nomDe.get(d.fournisseur_id) ?? null })),
    fournisseurs: noms.lignes,
    saisis: (saisis ?? []).map((x) => ({ ...x, nom: nomDe.get(x.fournisseur_id) ?? null })),
    essais,
    nomsCourts,
    historique,
    message: [...new Set([file, confirmations, noms].map((r) => r.message).filter(Boolean))].join(' '),
  };
}

/** Les gestes IBAN, branchés sur les actions métier de cette connexion (porte, ou webhook chez Supabase). */
export async function gestesIban() {
  await connexionPrete();
  return creerGestesIban({ actions: actionsBase(), supabase: estBaseSupabase(clientBase()) });
}

/** A49 : les gestes de « + Fournisseur » (créer, annuaire officiel), branchés sur les actions métier de cette connexion (porte seulement). */
export async function gestesFournisseur() {
  await connexionPrete();
  return creerGestesFournisseur({ actions: actionsBase(), supabase: estBaseSupabase(clientBase()) });
}

/**
 * A53 (29/11/2026) : les données de LA fiche fournisseur commune des Achats (achatscommun/fiche-fournisseur-donnees.js), la même que dans le volet de l'application Factures.
 * Ses lectures (fournisseurs, agences, vérifications d'IBAN, factures, IBAN faux, e-mails, mode d'emploi) ne partent qu'à l'ouverture d'une fiche ; ses écritures (Modifier,
 * agences, gestes IBAN) passent par les actions métier existantes. Aucune porte nouvelle.
 */
export async function donneesFiche() {
  await connexionPrete();
  return creerDonneesFiche({ client: () => clientBase(), actions: () => actionsBase(), ...lecturesFiche(() => clientBase()) });
}

/**
 * Idée 33 : le surcoût sur un an de TOUS les fournisseurs (vue v_hausses_surcout_fournisseurs, migration 049) : Map identifiant du fournisseur → ligne brute ; null si la lecture échoue
 * (vue absente, panne, délai dépassé : la colonne dit « pas disponible pour l'instant »). Lue À PART de lireFournisseurs, APRÈS l'affichage de la liste : la vue est lente
 * (elle relit les cartes deux fois) et aucun écran ne l'attend (décision Q65, comme Prix et hausses). Ne lève JAMAIS d'erreur.
 */
export async function lireSurcouts() {
  try {
    await connexionPrete();
    return await lireSurcoutFournisseurs(clientBase());
  } catch (e) {
    console.warn('Fournisseurs : surcoût sur un an indisponible', e?.code ?? e?.message);
    return null;
  }
}

// Colonne « Total dépensé » : les factures ACCEPTÉES de tous les fournisseurs (avoirs en négatif), la MÊME vue que « Dépensé » des autres écrans Achats (Négociations, lettres A, B, C).
export const COLONNES_FACTURES_DEPENSE = ['facture_id', 'fournisseur_id', 'date_ref', 'montant_ht'];

/**
 * Les factures acceptées { facture_id, fournisseur_id, date_ref, montant_ht } de tous les fournisseurs ; 'panne' si la lecture échoue, 'trop' si elle est coupée par le plafond de pages
 * (20 pages de 1 000 lignes : jamais un total faux présenté comme complet). Lue À PART, après l'affichage de la liste ; la période se choisit ensuite à l'écran (aucune relecture).
 * Ne lève JAMAIS d'erreur.
 */
export async function lireFacturesDepense() {
  try {
    await connexionPrete();
    const r = await clientBase().lire(VUE_FACTURES_FOURNISSEURS, { colonnes: COLONNES_FACTURES_DEPENSE, tri: [{ col: 'date_ref', asc: false }, 'facture_id'] });
    return r.tronque ? 'trop' : (r.lignes ?? []);
  } catch (e) {
    console.warn('Fournisseurs : total dépensé indisponible', e?.code ?? e?.message);
    return 'panne';
  }
}

/**
 * Colonnes « Négociations » et « Sans nouvelles depuis » : les statuts par fournisseur (achatscommun/statuts-fournisseurs.js, le MÊME calcul que le chiffre du menu).
 * Map identifiant du fournisseur → { statuts, nombre, inactivite } ; null si une source ne se lit pas. Lue À PART, après l'affichage de la liste. Lecture seule.
 */
export async function lireNegociationsFournisseurs(client, { frais = false, aDeciderIds = null } = {}) {
  return lireStatutsFournisseurs(client ?? null, new Date(), aDeciderIds ? { aDeciderIds } : client || frais ? {} : { consommateur: 'liste' });
}

/**
 * « Poids € » de la vue « Négociations » : les hausses sans décision à jour de TOUS les poids (v_hausses_etat.a_traiter) et la classe de chacune (v_td_articles_poids, comme
 * Hausses de prix : absente de la vue = C). Rend { etat: 'ok' | 'absent' | 'erreur', classes: Map article → 'A' | 'B' | 'C' }. Ne lève jamais. Vue lente : lue à part.
 */
export async function lirePoidsADecider() {
  try {
    await connexionPrete();
    const base = clientBase();
    const [candidats, poids] = await Promise.all([
      lireTout(base, VUE_HAUSSES, { colonnes: ['article_fournisseur_id'], filtres: [['a_traiter', 'eq', true]], tri: ['article_fournisseur_id'] }),
      lireTout(base, 'v_td_articles_poids', { colonnes: ['article_fournisseur_id', 'poids'], tri: ['article_fournisseur_id'] }),
    ]);
    const de = new Map(poids.map((x) => [String(x.article_fournisseur_id), ['A', 'B', 'C'].includes(x.poids) ? x.poids : 'C']));
    return { etat: 'ok', classes: new Map(candidats.map((x) => [String(x.article_fournisseur_id), de.get(String(x.article_fournisseur_id)) ?? 'C'])) };
  } catch (e) {
    console.warn('Fournisseurs : « Poids € » indisponible', e?.code ?? e?.message);
    return { etat: e?.statut === 404 || e?.codeServeur === 'relation_inconnue' || e?.codeServeur === 'lecture_refusee' ? 'absent' : 'erreur', classes: new Map() };
  }
}

/** Kanban : les détails de « Hausse sur un an » (achatscommun/hausse-an.js) pour les articles des cartes. `statuts` : la Map de lireStatutsFournisseurs. */
export const lireDetailsKanban = (statuts) => lireDetailsHausse([...statuts.values()].flatMap((f) => Object.values(f.statuts).flatMap((articles) => articles.map((a) => a.id))));

/**
 * N4 (D2) : de quoi fabriquer « Exporter le détail par article » du menu « Négociations » : les lignes de l'ancien écran (v_negociations jointe à v_discussions) et les lettres des fournisseurs
 * (la dépense range A, B, C… ; sans les factures : l'ordre alphabétique). Lève l'erreur de lecture (le bouton dit « Export impossible »). N5 : quand l'ancien écran part, `lireEcranNegociations`
 * (tableauachats/donnees.js) reste, ou se déplace ici avec ce fichier.
 */
export async function lireDetailNegociations() {
  const { lireEcranNegociations } = await import('../tableauachats/donnees.js');
  const r = await lireEcranNegociations();
  try { await lirePeriodeAchats(); } catch (e) { console.warn('Export du détail : période illisible (12 mois)', e?.code ?? e?.message); }
  const lettres = r.factures === null ? lettresSecours(r.negociations)
    : lettresFournisseurs(r.factures, fenetrePeriode(), r.negociations.map((l) => ({ fournisseur_id: l.fournisseur_id, fournisseur: l.fournisseur })).filter((p) => p.fournisseur_id));
  return { negociations: r.negociations, lettres };
}
