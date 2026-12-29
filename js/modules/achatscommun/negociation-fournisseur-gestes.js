// Code partagé des modules Achats (Négociations, PR 2a, 07/12/2026) : les GESTES du cadre « À négocier chez ce fournisseur » (fiche commune), un seul objet pour les trois hôtes
// (écran Fournisseurs, volet de Factures, onglet Fournisseurs du Tableau de bord). Aucune règle ni porte nouvelle : les helpers communs de a-negocier-donnees.js (`geste`, `noterSuivi`,
// lecture de l'agence et de la hausse). `client` et `actions` sont facultatifs (valeur ou fonction) ; sans eux, ils sont chargés à la demande par os/acces-base.
import { geste, noterSuivi, lireAgenceFacture, lireHausseArticle } from './a-negocier-donnees.js';
import { lireFacturesHausse } from './negociation-message-donnees.js';

/** Le dossier des PDF des factures et la durée du lien signé : les mêmes que la page d'une facture (achatsfactures/donnees-examiner.js ; égalité vérifiée par un test, ce dossier n'importe pas un module). */
export const DOSSIER_FACTURES = 'factures';
export const SECONDES_LIEN_FACTURE = 600;
/** Nombre d'identifiants par lecture : l'adresse de la requête reste courte (une seule lecture en dessous). */
export const PAQUET_FICHIERS = 80;
async function clientDe(client) {
  if (client) return client;
  const m = await import('../../os/acces-base.js'); await m.connexionPrete();
  return m.clientBase();
}
/**
 * Où est le fichier de chaque facture : Map identifiant → chemin (null : facture sans fichier) ; une facture absente de la réponse n'est pas dans la Map. Lecture seule ; LÈVE une erreur si la lecture
 * échoue (l'écran dit « pas disponible », jamais « pas de fichier »).
 */
export async function lireFichiersFactures(ids, client) {
  const uniques = [...new Set((ids ?? []).filter((x) => x !== null && x !== undefined && x !== '').map(String))];
  if (!uniques.length) return new Map();
  const c = await clientDe(client);
  const paquets = Array.from({ length: Math.ceil(uniques.length / PAQUET_FICHIERS) }, (_, i) => uniques.slice(i * PAQUET_FICHIERS, (i + 1) * PAQUET_FICHIERS));
  const lus = await Promise.all(paquets.map((p) => c.lire('factures', { colonnes: ['id', 'fichier_path'], filtres: [['id', 'in', p]], tri: ['id'] })));
  if (lus.some((r) => !r || r.tronque)) throw new Error('Lecture des fichiers incomplète');
  return new Map(lus.flatMap((r) => r.lignes ?? []).map((l) => [String(l.id), l.fichier_path || null]));
}

/**
 * E5 : l'agence de chaque facture citée, pour ranger les contacts (ceux de l'agence des factures d'abord) et proposer « Garder … (agence de …) ». UNE lecture des factures, une des agences.
 * Rend Map identifiant de facture → { id, nom, ville } (null : facture sans agence). Lecture seule ; LÈVE si une lecture échoue (l'écran garde alors l'ordre d'avant).
 */
export async function lireAgencesFactures(ids, client) {
  const uniques = [...new Set((ids ?? []).filter((x) => x !== null && x !== undefined && x !== '').map(String))];
  if (!uniques.length) return new Map();
  const c = await clientDe(client);
  const paquets = Array.from({ length: Math.ceil(uniques.length / PAQUET_FICHIERS) }, (_, i) => uniques.slice(i * PAQUET_FICHIERS, (i + 1) * PAQUET_FICHIERS));
  const lus = await Promise.all(paquets.map((p) => c.lire('factures', { colonnes: ['id', 'etablissement_id'], filtres: [['id', 'in', p]], tri: ['id'] })));
  if (lus.some((r) => !r || r.tronque)) throw new Error('Lecture des agences incomplète');
  const factures = lus.flatMap((r) => r.lignes ?? []);
  const agences = [...new Set(factures.map((f) => f.etablissement_id).filter(Boolean).map(String))];
  const e = agences.length ? await c.lire('etablissements_fournisseur', { colonnes: ['id', 'nom_agence', 'ville'], filtres: [['id', 'in', agences]], tri: ['id'] }) : { lignes: [] };
  if (!e || e.tronque) throw new Error('Lecture des agences incomplète');
  const parId = new Map((e.lignes ?? []).map((a) => [String(a.id), { id: String(a.id), nom: a.nom_agence ?? null, ville: a.ville ?? null }]));
  return new Map(factures.map((f) => [String(f.id), f.etablissement_id ? parId.get(String(f.etablissement_id)) ?? null : null]));
}
/** E5 : les agences actives d'un fournisseur, pour lier un contact à l'une d'elles : [{ id, nom, ville }], par nom. Lecture seule ; LÈVE si la lecture échoue. */
export async function lireAgencesFournisseur(fournisseurId, client) {
  const c = await clientDe(client);
  const r = await c.lire('etablissements_fournisseur', { colonnes: ['id', 'nom_agence', 'ville', 'actif'], filtres: [['fournisseur_id', 'eq', String(fournisseurId)]], tri: ['nom_agence', 'id'] });
  if (!r || r.tronque) throw new Error('Lecture des agences incomplète');
  return (r.lignes ?? []).filter((a) => a.actif !== false).map((a) => ({ id: String(a.id), nom: a.nom_agence ?? null, ville: a.ville ?? null }));
}

const PAS_DISPONIBLE = 'Pas disponible pour l’instant.';
/** Un appel de porte de N1/N2 : une base qui n'a pas encore la migration répond `pas_installe` : un message vrai, la saisie reste. */
async function porte(nom, corps, actions) {
  let a = actions;
  if (!a) { const m = await import('../../os/acces-base.js'); await m.connexionPrete(); a = m.actionsBase(); }
  try { return await a.appelerActionMetier(nom, corps); } catch (e) {
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(PAS_DISPONIBLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}
const valeur = (x) => (typeof x === 'function' ? x() : x);

/** Le nom officiel de l'entreprise de l'espace, pour signer le texte de contact ; illisible ou non renseigné : ''. Ne lève jamais. */
export async function lireNomEntreprise(lireIdentite) {
  try {
    const lire = lireIdentite ?? (await import('../../os/identite-legale-donnees.js')).lireIdentiteLegale;
    return String((await lire()).raison_sociale ?? '').trim();
  } catch { return ''; }
}

export function creerGestesNegociation({ client, actions } = {}) {
  return {
    contacter: (corps) => geste('noter_contact_decision', corps, valeur(actions)),
    noterResultat: (corps) => geste('noter_resultat_decision', corps, valeur(actions)),
    noterSuivi: (corps) => noterSuivi(corps, valeur(actions)),
    lireAgence: (factureId) => lireAgenceFacture(factureId, valeur(client)),
    lireHausse: (articleId) => lireHausseArticle(articleId, valeur(client)),
    lireFactures: (items) => lireFacturesHausse(items, valeur(client)),
    // 22/12/2026 : « Factures citées dans ce message » : où sont les fichiers (une lecture groupée), puis le contenu d'UN fichier, au clic seulement.
    lireFichiersFactures: (ids) => lireFichiersFactures(ids, valeur(client)),
    lireFichierFacture: async (chemin) => (await clientDe(valeur(client))).lireFichier(DOSSIER_FACTURES, chemin, SECONDES_LIEN_FACTURE),
    // « voir » : l'adresse signée, ouverte dans un nouvel onglet (la base sert les PDF et les images « en ligne », le reste en pièce jointe)
    lienFichierFacture: async (chemin) => (await clientDe(valeur(client))).lienPdf(DOSSIER_FACTURES, chemin, SECONDES_LIEN_FACTURE),
    lireNomEntreprise: () => lireNomEntreprise(),
    // N1 : les contacts du fournisseur
    ajouterContact: (corps) => porte('ajouter_contact_fournisseur', corps, valeur(actions)),
    modifierContact: (corps) => porte('modifier_contact_fournisseur', corps, valeur(actions)),
    retirerContact: (corps) => porte('retirer_contact_fournisseur', corps, valeur(actions)),
    remettreContact: (corps) => porte('remettre_contact_fournisseur', corps, valeur(actions)),
    // N2 : un appel, le message copié, l'annulation, la décision d'une hausse (« Négocier », « Accepter »)
    noterAppel: (corps) => porte('noter_appel_fournisseur', corps, valeur(actions)),
    noterContactsGroupes: (corps) => porte('noter_contacts_groupes', corps, valeur(actions)),
    annulerContactsGroupes: (corps) => porte('annuler_contacts_groupes', corps, valeur(actions)),
    // E5 (27/12/2026) : l'e-mail d'une hausse envoyé depuis la fenêtre « Contacter ». Les deux appels de la brique e-mail du socle (js/os/email-donnees.js, chargé à la demande) ;
    // l'agence des factures citées et les agences du fournisseur (contacts par agence).
    courrielEtat: async () => (await import('../../os/email-donnees.js')).etat(),
    courrielEnvoyer: async (demande) => (await import('../../os/email-donnees.js')).envoyer(demande),
    lireAgencesFactures: (ids) => lireAgencesFactures(ids, valeur(client)),
    lireAgencesFournisseur: (fournisseurId) => lireAgencesFournisseur(fournisseurId, valeur(client)),
    // Étape 3 (22/12/2026) : proposer la facture, la date et le prix de référence (lecture seule), ouvrir la négociation avec eux ; régler celle qui est ouverte (branché par l'écran de l'étape 4)
    suggerer: (corps) => porte('suggerer_negociation', corps, valeur(actions)),
    ouvrir: (corps) => porte('ouvrir_negociation', corps, valeur(actions)),
    reglerReference: (corps) => porte('regler_reference_negociation', corps, valeur(actions)),
    deciderHausse: (corps) => porte('decider_hausse', corps, valeur(actions)),
    // 118 (NG1) : 1 à 25 hausses acceptées d'un coup, tout ou rien (la porte accepter_hausses, gardée pour l'assistant) ; plus aucun bouton à l'écran depuis le 22/12/2026
    accepterHausses: (corps) => porte('accepter_hausses', corps, valeur(actions)),
  };
}
