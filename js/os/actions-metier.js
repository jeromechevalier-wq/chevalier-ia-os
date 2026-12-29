// Actions métier : LE SEUL fichier de js/ qui appelle n8n (verrou : tests/supabase-acces.test.js).
// Chaque appel utilise un TICKET NEUF à usage unique (60 s) demandé à la base, envoyé en « Authorization: Bearer <ticket> » : jamais le badge Firebase, jamais un ticket réutilisé.
// Tout vient de l'extérieur : lireConnexion() (adresses des webhooks), demanderTicket(usage), fetchImpl (faux réseau des tests), action(nom, corps) (porte de la base).
// PR A6 (28/11/2026, « une porte par action ») : derrière une base Cloud SQL (pas Supabase), les actions passent par la PORTE (client.action :
// route /action, sans ticket ni webhook ; la personne et le « par où » sont posés par le serveur). Base Supabase (la maison de Jérôme) : webhook, comme avant.
// PR A1 (29/11/2026, règle de Jérôme du 28/11 « n8n = seulement le pont ») : derrière une base Cloud SQL, accepter, refuser, rouvrir, relier à un chantier,
// créer une agence, créer et modifier un chantier et les 4 gestes des articles passent aussi par la porte ; restent à n8n : les suggestions de l'IA.
// 26/12/2026 : l'ajout d'une facture passe par la porte seule.
import { adresseHttps, ErreurBase } from './supabase.js';
import { estConnexionSupabase } from './base-reglages.js';
import { estServeurTest } from './serveur.js';

/** Erreur renvoyée par le serveur ; `code` vaut par exemple « doublon_deja_acceptee » ou « chantier_termine ». */
export class ErreurAction extends Error {
  constructor(message, code = null) { super(message); this.name = 'ErreurAction'; this.code = code; }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Facture déjà connue d'un refus « doublon » (409) : son identifiant et sa date d'ajout, seulement s'ils ont la bonne forme, et `dejaConnue` (doublon reconnu par fournisseur et numéro, pas par empreinte). Jamais un autre champ du corps. */
export function factureDejaConnue(corps) {
  const c = corps && typeof corps === 'object' ? corps : {};
  const factureId = typeof c.facture_id === 'string' && UUID.test(c.facture_id) ? c.facture_id : null;
  const creeLe = typeof c.cree_le === 'string' && !Number.isNaN(Date.parse(c.cree_le)) ? c.cree_le : null;
  return { factureId, creeLe, dejaConnue: c.deja_connue === true };
}

export const USAGES = ['validation', 'actions', 'suggestions'];

export const MESSAGE_REFUS_SERVEUR = 'Le serveur a refusé l’opération. Réessaie, ou préviens le support.';
export const MESSAGE_REPONSE_INATTENDUE = 'Réponse inattendue du serveur : l’opération n’est peut-être pas faite. Réessaie, ou préviens le support.';

/** Message en français simple pour une réponse d'erreur du serveur : le champ `erreur` est affiché tel quel pour une erreur 4xx (409 compris). */
export function messageServeur(statut, corps) {
  const c = corps && typeof corps === 'object' ? corps : {};
  if (c.code === 'deja_traitee') return 'Cette facture a déjà été traitée.';
  if (typeof c.erreur === 'string' && c.erreur && statut < 500) return c.erreur;
  return 'Une erreur est survenue, réessaie dans un instant.';
}

/** Refus métier après lequel on relit les listes de chantiers et d'agences (un autre utilisateur a pu fermer un chantier ou désactiver une agence). */
export const CODES_A_RECHARGER = new Set([
  'chantier_obligatoire', 'chantier_introuvable', 'chantier_termine', 'chantier_suspendu', 'chantier_archive',
  'agence_obligatoire', 'agence_introuvable', 'agence_inactive',
]);

/** Actions métier qui passent par la porte (route /action) quand la base n'est pas Supabase : nom de l'écran → nom de l'action de la porte. Table FERMÉE.
 *  12/12/2026 : les gestes IBAN (exact, faux, a changé, saisi à la main) sont retirés de l'écran. */
export const ACTIONS_PAR_LA_PORTE = Object.freeze({
  // PR A18 : fiches fournisseur et agence, articles de référence (même nom à l'écran et à la porte).
  modifier_fournisseur: 'modifier_fournisseur', modifier_article_fournisseur: 'modifier_article_fournisseur', modifier_agence: 'modifier_agence', ajouter_agence: 'ajouter_agence',
  creer_article_reference: 'creer_article_reference', renommer_reference: 'renommer_reference',
  // PR A1 : les derniers gestes des Achats qui passaient par n8n (même corps qu'avant, sauf `rouvrir` qui s'appelle rouvrir_facture à la porte).
  rouvrir: 'rouvrir_facture', relier_chantier: 'relier_chantier', creer_agence: 'creer_agence', creer_chantier: 'creer_chantier', modifier_chantier: 'modifier_chantier',
  valider_rapprochement: 'valider_rapprochement', refuser_suggestion: 'refuser_suggestion', reprendre_suggestion: 'reprendre_suggestion',
  dissocier_rapprochement: 'dissocier_rapprochement',
  // A32 (29/11/2026) : changer le chantier d'une facture déjà reliée (porte seulement, voir ACTIONS_PORTE_SEULEMENT).
  changer_chantier: 'changer_chantier',
  // PR A43 b : défaire tout un groupe d'articles en un seul appel (n'existe que par la porte).
  defaire_groupe: 'defaire_groupe',
  // A49 (028) : créer un fournisseur avant sa première facture, le nom et la ville dans l'annuaire officiel.
  creer_fournisseur: 'creer_fournisseur', chercher_entreprise: 'chercher_entreprise',
  // PR A57 : revenir en arrière juste après le refus d'une suggestion (l'écran renvoie la suggestion qu'il a lue ; 040 : la base archive aussi le refus).
  annuler_refus_suggestion: 'annuler_refus_suggestion',
  // A64 (036) : marquer ou démarquer une facture de test (porte seulement : la base Supabase ne le sait pas).
  marquer_test_facture: 'marquer_test_facture', demarquer_test_facture: 'demarquer_test_facture',
  // 206 : « Supprimer » avec une trace, et « Remettre » (porte seulement).
  supprimer_facture: 'supprimer_facture', remettre_facture: 'remettre_facture', supprimer_bl: 'supprimer_bl', remettre_bl: 'remettre_bl',
  // PR A75 : « Sans équivalent » (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  marquer_sans_equivalent: 'marquer_sans_equivalent',
  // 040 : « Autoriser l’IA à le reproposer » (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  oublier_refus_suggestion: 'oublier_refus_suggestion',
  // 043 (idée 13) : décider d'une hausse de prix (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  decider_hausse: 'decider_hausse',
  // 118 (NG1) : accepter plusieurs hausses d'un coup, tout ou rien (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  accepter_hausses: 'accepter_hausses',
  // 044 (plan C8) : la période de comparaison des prix de l'espace (12 ou 24 mois), réglée depuis l'écran Réglages (n'existe que par la porte).
  regler_periode_achats: 'regler_periode_achats',
  // 058 : quelle lecture des factures (Réglages > Achats, titulaire seul : le serveur refuse les autres ; n'existe que par la porte).
  // 048 (négociation des hausses) : noter le résultat d'une négociation (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  noter_resultat_decision: 'noter_resultat_decision',
  // 051 (négociation des hausses, partie 2) : contester le prix d'une ligne de facture, noter le résultat de la contestation, accepter le nouveau prix
  // (n'existent que par la porte, voir ACTIONS_PORTE_SEULEMENT). Les écrans arrivent dans la PR suivante.
  contester_prix_ligne: 'contester_prix_ligne', noter_resultat_contestation: 'noter_resultat_contestation', accepter_prix_ligne: 'accepter_prix_ligne',
  // 052 (« À négocier ») : mettre une ligne de facture à négocier, noter le contact avec le fournisseur (n'existent que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  mettre_a_negocier_ligne: 'mettre_a_negocier_ligne', noter_contact_decision: 'noter_contact_decision',
  // 053 (note de suivi, PR A) : la note seule d'une ligne « à négocier » ou « en discussion », sans résultat (n'existe que par la porte). L'écran arrive dans la PR suivante.
  noter_suivi_decision: 'noter_suivi_decision',
  // M16 (074, 075) : corriger à la main ce qui a été lu sur une facture (n'existe que par la porte). `lignes_semblables` ne fait que compter.
  corriger_champ: 'corriger_champ', corriger_ligne: 'corriger_ligne', ajouter_ligne: 'ajouter_ligne', revenir_valeur_lue: 'revenir_valeur_lue', lignes_semblables: 'lignes_semblables',
  // 078 (fiche fournisseur, N1) : les contacts d'un fournisseur (n'existent que par la porte, voir ACTIONS_PORTE_SEULEMENT). L'écran arrive avec N3.
  ajouter_contact_fournisseur: 'ajouter_contact_fournisseur', modifier_contact_fournisseur: 'modifier_contact_fournisseur',
  retirer_contact_fournisseur: 'retirer_contact_fournisseur', remettre_contact_fournisseur: 'remettre_contact_fournisseur',
  // 079 (N2) : noter un appel pour tout un fournisseur, « message copié » pour plusieurs articles, « Annuler » un contact (n'existent que par la porte).
  noter_appel_fournisseur: 'noter_appel_fournisseur', noter_contacts_groupes: 'noter_contacts_groupes', annuler_contacts_groupes: 'annuler_contacts_groupes',
  // 093 (A2-2) : reconnaître un IBAN, ou retirer cette reconnaissance (n'existent que par la porte, écran seulement : aucun bouton dans cette PR, il arrive avec A2-3).
  reconnaitre_iban: 'reconnaitre_iban', retirer_iban_reconnu: 'retirer_iban_reconnu',
  // 097 (C3-2a) : les notes d'un article interne et le changement de son unité de référence (n'existent que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  ajouter_note_article_reference: 'ajouter_note_article_reference', changer_unite_reference: 'changer_unite_reference',
  // 100 (AF1), écran AF3b (16/12/2026) : l'étape « Chantiers » de la fiche d'une facture (n'existe que par la porte, voir ACTIONS_PORTE_SEULEMENT).
  affecter_facture: 'affecter_facture',
  // 245 : la tâche d'une facture (fiche d'une facture, porte seulement).
  affecter_tache: 'affecter_tache',
  // 136 (AF5a) : supprimer une écriture de chantier retenue (Réglages › Achats › « Noms de chantiers lus » ; porte seulement).
  retirer_nom_chantier_lu: 'retirer_nom_chantier_lu',
  // 177 : l'étoile d'un lien « texte lu → choix » (fiche d'une facture et Réglages ; porte seulement, titulaire seul).
  regler_mode_choix_ia: 'regler_mode_choix_ia',
  affecter_compte: 'affecter_compte', // 181
  regler_mode_compte: 'regler_mode_compte', // 181
  supprimer_lien_compte: 'supprimer_lien_compte', // 181
  regler_mode_categorie: 'regler_mode_categorie', supprimer_lien_categorie: 'supprimer_lien_categorie', // 190 : la mémoire des catégories (l'étoile d'un article, « Supprimer » dans les Réglages)
  // 113 (spec 10, écran PR 10c) : rejeter une facture (4 motifs) et annuler le rejet (porte seulement, voir ACTIONS_PORTE_SEULEMENT ; une base Supabase garde l'ancien refus, donnees-examiner.js).
  rejeter: 'rejeter_facture', annuler_rejet: 'annuler_rejet_facture',
  // 198 (R9d) : « Ce sont deux factures différentes » : annuler un « Oui, c'est la même facture » (porte seulement).
  defaire_meme: 'defaire_meme_facture',
  // 142 (Acquitter 1) : acquitter un point des contrôles d'une facture, et la fenêtre « Annuler » (porte seulement, voir ACTIONS_PORTE_SEULEMENT ; l'écran arrive avec « Acquitter 2 »).
  acquitter_point: 'acquitter_point_facture', annuler_acquittement: 'annuler_acquittement_point',
  // 157 : le rapprochement des BL scannés et des factures (porte seulement, voir ACTIONS_PORTE_SEULEMENT ; rien ne les appelle encore : l'écran arrive avec sa PR).
  valider_lien_bl: 'valider_lien_bl', refuser_lien_bl: 'refuser_lien_bl', reprendre_lien_bl: 'reprendre_lien_bl', defaire_lien_bl: 'defaire_lien_bl', corriger_numero_bl: 'corriger_numero_bl',
  // 242 : les bons en double (porte seulement, écran seulement).
  rejeter_bl: 'rejeter_bl', annuler_rejet_bl: 'annuler_rejet_bl', corriger_bon: 'corriger_bon',
  // 222 : le choix « BL » d'une ligne ou d'un bon entier (porte seulement ; l'écran arrive avec sa PR).
  // 225 : la mémoire de « Aucun BL » (l'étoile d'un article, « Supprimer » dans les Réglages).
  regler_mode_pas_de_bl: 'regler_mode_pas_de_bl', supprimer_lien_pas_de_bl: 'supprimer_lien_pas_de_bl',
  choisir_bl: 'choisir_bl', choisir_bl_bon: 'choisir_bl_bon',
  // 145 (« plus de validation », éteint) : choisir l'agence d'une facture (elle compte si ses contrôles sont passés) et l'essai chiffré (porte seulement, voir
  // ACTIONS_PORTE_SEULEMENT ; rien ne les appelle encore à l'écran : la fiche arrive avec la PR « Fiche, liste et Historique sans validation »).
  choisir_agence: 'choisir_agence_facture', compter_essai: 'compter_essai',
  // 143 (corriger sans rouvrir) : changer l'agence d'une facture validée (porte seulement ; le bouton de l'écran vient avec la PR suivante).
  changer_agence: 'changer_agence',
  // 175 (liste de choix unique) : l'agence d'une facture qui ne compte pas encore, enregistrée tout de suite (porte seulement).
  poser_agence: 'poser_agence', retirer_agence: 'retirer_agence',
  // 156 (machine à calculer les hausses, PR 2a) : proposer la date et le prix de référence d'une négociation, l'ouvrir, la régler (porte seulement ; les deux premières servent à la fenêtre « Ouvrir la négociation », la troisième attend l'écran de l'étape 4).
  suggerer_negociation: 'suggerer_negociation', ouvrir_negociation: 'ouvrir_negociation', regler_reference_negociation: 'regler_reference_negociation',
  // A10 (moteur de règles « étoile IA » à l'écran) : lire et changer le réglage de l'IA d'un fournisseur, sa fiabilité, et l'export des trois tables du moteur (porte seulement).
  regles_lire: 'regles_lire', regles_regler: 'regles_regler', regles_cases_fiabilite: 'regles_cases_fiabilite', regles_exporter: 'regles_exporter',
  // 187 (rentabilité d'un chantier) : changer le vendu, régler le mode (porte seulement ; sans bouton avant l'écran).
  changer_vendu_chantier: 'changer_vendu_chantier', regler_mode_rentabilite: 'regler_mode_rentabilite',
  // 209 : « Envoyer les achats » (porte seulement, écran seulement).
  envois_lire: 'envois_lire', envois_recapitulatif: 'envois_recapitulatif', envois_lancer: 'envois_lancer', envois_etat: 'envois_etat', envois_verifier: 'envois_verifier', envois_historique: 'envois_historique', envois_noter: 'envois_noter', envois_regler_depart: 'envois_regler_depart', envois_connexion: 'envois_connexion', envois_connecter: 'envois_connecter',
  // 208 (L2) : le taux horaire d'un salarié et les heures de la semaine (porte seulement, à l'écran, par une personne).
  poser_taux_personne: 'poser_taux_personne', enregistrer_heures_semaine: 'enregistrer_heures_semaine',
  // 121 et 189 : la facture saisie à la main sans PDF (« Je la saisis à la main » ; porte seulement).
  saisir_facture_main: 'saisir_facture_main',
  saisir_bon_main: 'saisir_bon_main', // 233 : un bon de livraison saisi à la main (porte seulement)
  // 220 : « Qui est-ce ? » (la personne écrite sur un bon). Les deux lectures passent par `lirePersonnesLues` (ci-dessous).
  dire_personne_lue: 'dire_personne_lue',
});
/** Champs renommés pour la porte (le corps du webhook de Supabase, lui, ne change pas). */
const CHAMPS_POUR_LA_PORTE = Object.freeze({
  // PR A18 : la référence à renommer s'appelle `id` à la porte (le webhook de Supabase garde `article_reference_id`).
  renommer_reference: ({ article_reference_id: id, ...reste }) => ({ ...reste, id }),
});
/** Actions qui n'existent QUE par la porte : jamais envoyées au webhook d'une base Supabase (son n8n ne les connaît pas). */
export const ACTIONS_PORTE_SEULEMENT = Object.freeze(['modifier_fournisseur', 'modifier_article_fournisseur', 'modifier_agence', 'ajouter_agence', 'changer_chantier', 'defaire_groupe', 'creer_fournisseur', 'chercher_entreprise',
  'marquer_test_facture', 'demarquer_test_facture', 'supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl', 'marquer_sans_equivalent', 'oublier_refus_suggestion', 'decider_hausse', 'accepter_hausses', 'regler_periode_achats', 'noter_resultat_decision',
  'contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne', 'mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision',
  'corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables',
  'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur',
  'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes', 'reconnaitre_iban', 'retirer_iban_reconnu',
  'ajouter_note_article_reference', 'changer_unite_reference', 'affecter_facture', 'affecter_tache', 'retirer_nom_chantier_lu', 'regler_mode_choix_ia', 'affecter_compte', 'regler_mode_compte', 'supprimer_lien_compte', 'regler_mode_categorie', 'supprimer_lien_categorie', 'rejeter', 'annuler_rejet', 'defaire_meme',
  'acquitter_point', 'annuler_acquittement', 'choisir_agence', 'compter_essai', 'changer_agence', 'poser_agence', 'retirer_agence',
  'suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation', 'regles_lire', 'regles_regler', 'regles_cases_fiabilite', 'regles_exporter',
  'valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl',
  'rejeter_bl', 'annuler_rejet_bl', // 242
  'corriger_bon', // 246
  'choisir_bl', 'choisir_bl_bon',
  'regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl', // 225
  'changer_vendu_chantier', 'regler_mode_rentabilite',
  'envois_lire', 'envois_recapitulatif', 'envois_lancer', 'envois_etat', 'envois_verifier', 'envois_historique', 'envois_noter', 'envois_regler_depart', 'envois_connexion', 'envois_connecter',
  'poser_taux_personne', 'enregistrer_heures_semaine', 'saisir_facture_main', 'saisir_bon_main', 'dire_personne_lue']);
/**
 * PR A57 : action de la porte qui a, pour une base Supabase (la maison de Jérôme), une action d'avant qui fait le même geste. Son n8n ne connaît pas
 * annuler_refus_suggestion, mais sa base garde encore le refus : « reprendre_suggestion » remet la même suggestion (même référence, même coefficient).
 */
const REPLIS_SUPABASE = Object.freeze({
  annuler_refus_suggestion: (c) => ['reprendre_suggestion', { article_fournisseur_id: c.article_fournisseur_id }],
});
export const MESSAGE_PAS_CETTE_BASE = 'Pas encore possible avec cette base.';

/** @param {{ lireConnexion: () => object, demanderTicket: (usage: string) => Promise<string>, fetchImpl?: Function, modeEmulateurs?: boolean, action?: (nom: string, corps: object) => Promise<object> }} dep */
export function creerActions({ lireConnexion, demanderTicket, fetchImpl, modeEmulateurs = false, action = null }) {
  if (typeof lireConnexion !== 'function' || typeof demanderTicket !== 'function') throw new Error('creerActions : lireConnexion et demanderTicket sont obligatoires.');
  const reseau = fetchImpl || (modeEmulateurs ? null : (...a) => globalThis.fetch(...a));

  function adresse(usage) {
    if (!USAGES.includes(usage)) throw new ErreurAction('Usage de webhook inconnu.', 'usage');
    const c = lireConnexion(); // lève « Connexion à la base non réglée »
    const brute = c && c.webhooks && c.webhooks[usage];
    if (!brute) throw new ErreurAction(`L’adresse du service « ${usage} » n’est pas réglée (Réglages > Connexion à la base).`, 'config');
    try { return adresseHttps(brute, `L’adresse du service « ${usage} »`).toString(); } catch (e) { throw new ErreurAction(e.message, 'config'); }
  }

  /** Ticket neuf ; toute erreur de la demande (plafond par minute, reconnexion…) sort en ErreurAction, avec son code et son détail. */
  async function ticketNeuf(usage) {
    try { return await demanderTicket(usage); } catch (e) {
      if (e instanceof ErreurAction) throw e;
      const a = new ErreurAction(e && e.message ? e.message : 'Ticket impossible à obtenir, réessaie.', (e && e.code) || 'ticket');
      a.detail = (e && e.detail) || null;
      throw a;
    }
  }

  async function envoyer(url, ticket, corps) {
    try {
      // Un FormData (envoi d'un fichier) part tel quel et SANS Content-Type : le navigateur pose lui-même le type avec sa frontière. Tout autre corps part en JSON.
      const multipart = typeof FormData !== 'undefined' && corps instanceof FormData;
      const entetes = multipart ? { Authorization: `Bearer ${ticket}` } : { 'Content-Type': 'application/json', Authorization: `Bearer ${ticket}` };
      return await reseau(url, { method: 'POST', redirect: 'error', headers: entetes, body: multipart ? corps : JSON.stringify(corps) });
    } catch { throw new ErreurAction('Connexion impossible, réessaie.', 'reseau'); }
  }

  /** Envoie un corps JSON au webhook de cet usage. Lève ErreurAction (message français) si le serveur refuse. */
  async function appelerWebhook(usage, corpsEnvoye) {
    const url = adresse(usage);
    if (!reseau) throw new ErreurAction('Mode test : aucun appel réseau réel.', 'mode_test');
    let rep = await envoyer(url, await ticketNeuf(usage), corpsEnvoye);
    // Un 401 : le ticket a pu expirer ou être déjà pris. UN seul nouvel essai avec un ticket NEUF, puis l'erreur.
    if (rep.status === 401) rep = await envoyer(url, await ticketNeuf(usage), corpsEnvoye);
    const corps = await rep.json().catch(() => ({}));
    if (rep.status === 401) throw new ErreurAction(MESSAGE_REFUS_SERVEUR, 'refus_serveur');
    if (!rep.ok) {
      const err = new ErreurAction(messageServeur(rep.status, corps), (corps && corps.code) ?? null);
      // Doublon (409) : l'erreur porte la facture déjà connue (identifiant et date d'ajout), pour que l'écran propose de l'ouvrir.
      if (err.code === 'doublon') Object.assign(err, factureDejaConnue(corps));
      throw err;
    }
    // Un 200 sans « ok: true » n'est pas un succès (mauvaise adresse de webhook, workflow arrêté ou ancien) : on ne le prend jamais pour tel.
    if (!corps || corps.ok !== true) throw new ErreurAction(MESSAGE_REPONSE_INATTENDUE, 'reponse_inattendue');
    return corps;
  }

  /** Action par la porte : un refus de la base devient ErreurAction (message de la porte, son code) ; un succès exige `{ ok: true }`. */
  async function parLaPorte(nom, champs) {
    let corps;
    try { corps = await action(nom, champs); } catch (e) {
      if (e instanceof ErreurAction) throw e;
      if (e instanceof ErreurBase && e.code === 'reponse') throw new ErreurAction(MESSAGE_REPONSE_INATTENDUE, 'reponse_inattendue');
      // Le code de la porte seulement pour un refus : un « Reconnecte-toi » garde le code `reconnexion` (son code de porte, lu depuis A15-1, reste à part).
      if (e instanceof ErreurBase) {
        const a = new ErreurAction(e.message, (e.code === 'refus' && e.codeServeur) || e.code);
        // A49 : le « details » du refus (ex. l'identifiant de la fiche existante pour un SIREN en double).
        a.detail = e.detail ?? null;
        throw a;
      }
      throw new ErreurAction(e && e.message ? e.message : 'Connexion impossible, réessaie.', (e && e.code) || 'reseau');
    }
    if (!corps || corps.ok !== true) throw new ErreurAction(MESSAGE_REPONSE_INATTENDUE, 'reponse_inattendue');
    return corps;
  }

  /**
   * Action métier : `nom` + ses champs (créer un chantier, rapprocher un article…). Les actions de ACTIONS_PAR_LA_PORTE passent par la porte quand la base n'est
   * pas Supabase (et que l'action de la porte est fournie) ; tout le reste, et tout chez Jérôme (Supabase), part vers le webhook « actions » exactement comme avant
   * (sauf une action qui n'existe que par la porte : refusée, rien n'est envoyé).
   */
  async function appelerActionMetier(nom, champs = {}) {
    if (typeof action === 'function' && Object.hasOwn(ACTIONS_PAR_LA_PORTE, nom) && !estConnexionSupabase(lireConnexion())) {
      const renommer = Object.hasOwn(CHAMPS_POUR_LA_PORTE, nom) ? CHAMPS_POUR_LA_PORTE[nom] : (c) => c;
      return parLaPorte(ACTIONS_PAR_LA_PORTE[nom], renommer({ ...champs }));
    }
    if (ACTIONS_PORTE_SEULEMENT.includes(nom)) throw new ErreurAction(MESSAGE_PAS_CETTE_BASE, 'non_disponible');
    if (Object.hasOwn(REPLIS_SUPABASE, nom)) {
      const [ancien, corps] = REPLIS_SUPABASE[nom](champs ?? {});
      return appelerWebhook('actions', { ...corps, action: ancien });
    }
    return appelerWebhook('actions', { ...champs, action: nom });
  }
  /**
   * Décision sur une facture : le corps est fabriqué par le module (jamais l'identité de la personne : elle vient du ticket ou du jeton vérifié par la porte).
   * PR A1 : derrière une base Cloud SQL, action refuser_facture de la porte (le corps sans `decision`) ; Supabase : webhook, comme avant.
   * 23/12/2026 : « accepter » n'existe plus : la seule décision est « refuser », pour toutes les bases (rien d'autre ne part).
   */
  async function validerFacture(corps) {
    const { decision, ...reste } = corps && typeof corps === 'object' ? corps : {};
    if (decision !== 'refuser') throw new ErreurAction('Décision inconnue : seul le refus existe.', 'decision_inconnue');
    if (typeof action === 'function' && !estConnexionSupabase(lireConnexion())) return parLaPorte('refuser_facture', reste);
    return appelerWebhook('validation', corps);
  }
  const demanderSuggestions = () => appelerWebhook('suggestions', {});
  /**
   * 090 (SIA, 13/12/2026) : les suggestions de l'IA par la porte du serveur (base Cloud SQL) : `suggestions_articles`, étapes etat / lancer / continuer / arreter. Un appel direct, comme
   * deposerFacture et etatLecture (la table ACTIONS_PAR_LA_PORTE reste celle des gestes d'écriture). Une base Supabase garde le webhook `suggestions` (demanderSuggestions). Un refus garde son code
   * (ia_non_reglee, passe_en_cours, trop_de_passes, non_installe, action_inconnue…) : l'écran dit la phrase qui lui correspond.
   */
  const suggestionsParLaPorteDisponible = () => typeof action === 'function' && !estConnexionSupabase(lireConnexion());
  const suggestionsParLaPorte = (etape, passeId) => parLaPorte('suggestions_articles', { etape, ...(passeId ? { passe_id: passeId } : {}) });
  /** 090 : « C'est un article » (frais, charge) : une étape de la même porte (la porte refuse n8n et garde la personne). Base Supabase : non disponible. */
  const choisirNature = (articleId, nature = 'article') => {
    if (!suggestionsParLaPorteDisponible()) throw new ErreurAction(MESSAGE_PAS_CETTE_BASE, 'non_disponible');
    return parLaPorte('suggestions_articles', { etape: 'choisir_nature', article_id: articleId, nature });
  };
  /**
   * « + Facture » par la porte, seul chemin (26/12/2026) : `{ taille, empreinte }` puis `{ nom, contenu (base64) }`. Rend la réponse de la porte, ou null quand elle ne connaît pas ce geste
   * (base Supabase, porte plus ancienne ou de test) : l'écran dit que l'ajout n'est pas disponible.
   */
  async function deposerFacture(champs) {
    if (typeof action !== 'function' || estConnexionSupabase(lireConnexion())) return null;
    try { return await parLaPorte('achats_ajouter_facture', champs); } catch (e) {
      if (e?.code === 'action_inconnue') return null;
      throw e;
    }
  }

  /**
   * 194 : « Joindre le PDF » à une facture saisie à la main : `{ facture_id, taille, empreinte }` puis `{ facture_id, nom, contenu }`. null quand la porte ne connaît pas ce geste
   * (base Supabase, porte plus ancienne) : l'écran n'affiche alors pas le bouton.
   */
  async function joindrePdfFacture(champs) {
    if (typeof action !== 'function' || estConnexionSupabase(lireConnexion())) return null;
    try { return await parLaPorte('achats_ajouter_pdf_a_facture', champs); } catch (e) {
      if (e?.code === 'action_inconnue') return null;
      throw e;
    }
  }

  /** Pourquoi des factures attendent leur lecture : { limite, limite_atteinte, en_attente }, ou null (base Supabase, porte plus ancienne ou de test, panne : l'écran ne change pas). */
  async function etatLecture() {
    if (estServeurTest()) return { site_de_test: true };
    if (typeof action !== 'function' || estConnexionSupabase(lireConnexion())) return null;
    try { return await parLaPorte('achats_lancer_lecture_courrier', { etat: true }); } catch { return null; }
  }

  /**
   * 220 : les personnes écrites sur les bons (`personnes_lues_facture`, `personnes_lues_retenues`). Une LECTURE : la porte seule, jamais un webhook. null quand il n'y a rien à montrer
   * (base Supabase, porte plus ancienne, module des heures fermé pour ce compte) ; une vraie panne lève.
   */
  async function lirePersonnesLues(nom, champs = {}) {
    if (typeof action !== 'function' || estConnexionSupabase(lireConnexion())) return null;
    try { return await parLaPorte(nom, champs); } catch (e) {
      if (e?.code === 'action_inconnue' || e?.code === 'personnes_reservees') return null;
      throw e;
    }
  }

  return { appelerWebhook, appelerActionMetier, validerFacture, demanderSuggestions, suggestionsParLaPorte, suggestionsParLaPorteDisponible, choisirNature, deposerFacture, joindrePdfFacture, lirePersonnesLues, etatLecture };
}

