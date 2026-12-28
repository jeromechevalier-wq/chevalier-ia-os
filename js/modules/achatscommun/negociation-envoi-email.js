// Code partagé des modules Achats (gabarit « fenêtre e-mail », PR E5, 27/12/2026) : ce que la fenêtre « Contacter » donne à la brique e-mail du socle (js/os/email-brique.js) pour envoyer le message
// d'une hausse. LOGIQUE PURE : aucun réseau, aucun écran. L'objet de l'e-mail, l'ordre des contacts (ceux de l'agence des factures citées d'abord), l'agence commune des factures citées,
// les pièces proposées, et ce que le fil d'un article dit d'un contact noté par un envoi. L'écran est dans negociation-fournisseur-simple-vue.js, les appels dans negociation-fournisseur-gestes.js.
import { formater } from './formats-prix.js';

/** Le mot de l'usage, celui de la liste fermée du serveur (functions/src/base/courriel-usages.js). */
export const USAGE_HAUSSE = 'hausse_fournisseur';
/** Le nombre de négociations qu'un e-mail peut porter (la limite du serveur, courriel-usage-hausse-fournisseur.js). */
export const MAX_ARTICLES_ENVOI = 50;

export const TEXTES_ENVOI = Object.freeze({
  objet: 'Hausse de prix',
  aideAdresse: 'Tape l’adresse du fournisseur.',
  cocher: 'Coche au moins un article.',
  remettre: 'Remettre à « À contacter »',
  remettreTitre: 'Remettre à « À contacter » ?',
  remettreTexte: 'L’e-mail est déjà parti, ceci ne le rattrape pas. La ligne repasse à « À contacter ».',
  remis: 'La ligne est repassée à « À contacter ». L’e-mail, lui, est parti.',
  contactRefuse: 'L’e-mail est parti, mais le contact n’a pas pu être noté : la ligne reste « À contacter ».',
  remettreOk: 'Remettre',
  indisponible: 'L’envoi depuis l’appli n’est pas disponible pour l’instant : copie le message.',
  envoyer: 'Envoyer',
  pasParti: 'L’e-mail n’est pas parti.',
  aLaMain: 'Copie le message et envoie-le depuis ta messagerie.',
  tropDArticles: '50 articles au plus dans un e-mail : décoche des articles.',
  sansAgence: 'Aucune agence',
  agence: 'Agence',
  filEmail: (adresses) => ` (e-mail envoyé${adresses ? ` à ${adresses}` : ''})`,
  historiqueEmail: (adresses) => `E-mail envoyé${adresses ? ` à ${adresses}` : ''} : fournisseur contacté.`,
  historiqueEmailRemis: (adresses) => `E-mail envoyé${adresses ? ` à ${adresses}` : ''}, puis ligne remise à « À contacter ».`,
});

const texte = (v) => (v === null || v === undefined ? '' : String(v).trim());
const pareil = (a, b) => texte(a).toLowerCase() === texte(b).toLowerCase();

/** « Hausse de prix : demande d’avoir de 116,00 € HT » quand le message demande un avoir dont le total est connu ; sinon « Hausse de prix ». */
export function objetHausse(total) {
  const n = typeof total === 'number' && Number.isFinite(total) ? total : null;
  return n !== null && n > 0 ? `${TEXTES_ENVOI.objet} : demande d’avoir de ${formater(n, 'euros2')} HT` : TEXTES_ENVOI.objet;
}

/** « Agence du Centre (Ville) », « Agence du Centre », « Ville », ou '' : le nom d'une agence tel qu'on le montre en gris à côté d'un contact. */
export function nomAgence({ nom = null, ville = null } = {}) {
  const [n, v] = [texte(nom), texte(ville)];
  return n && v && !pareil(n, v) ? `${n} (${v})` : n || v;
}

/**
 * L'agence commune des factures citées : `factures` : [{ factureId }] ; `agences` : Map identifiant de facture → { id, nom, ville } (ou null : facture sans agence).
 * Rend { id, nom, ville } quand TOUTES les factures citées sont de la même agence ; sinon null (aucune facture, une agence inconnue, deux agences).
 */
export function agenceCommune(factures, agences) {
  const ids = (factures ?? []).map((f) => f?.factureId).filter(Boolean);
  if (!ids.length || !(agences instanceof Map)) return null;
  const premiere = agences.get(String(ids[0])) ?? null;
  if (!premiere?.id) return null;
  return ids.every((id) => agences.get(String(id))?.id === premiere.id) ? { id: String(premiere.id), nom: premiere.nom ?? null, ville: premiere.ville ?? null } : null;
}

/**
 * L'ordre des contacts dans la fenêtre (critère 34b) : ceux de l'agence des factures citées, puis ceux du fournisseur sans agence, puis ceux des autres agences.
 * Dans chaque groupe, l'ordre d'avant (le principal d'abord). Agence inconnue (`agenceId` vide) : l'ordre d'avant, inchangé. Rend une NOUVELLE liste.
 */
export function ordonnerContacts(contacts, agenceId) {
  const liste = Array.isArray(contacts) ? contacts : [];
  const a = texte(agenceId);
  if (!a) return [...liste];
  const rang = (c) => (texte(c?.etablissement_id) === a ? 0 : !texte(c?.etablissement_id) ? 1 : 2);
  return liste.map((c, i) => ({ c, i })).sort((x, y) => rang(x.c) - rang(y.c) || x.i - y.i).map((x) => x.c);
}

/** « À » de départ : l'adresse du premier contact (dans l'ordre donné) qui en a une ; aucune : liste vide (la personne tape l'adresse). */
export function destinataireDeDepart(contactsOrdonnes) {
  const c = (contactsOrdonnes ?? []).find((x) => texte(x?.email));
  return c ? [texte(c.email)] : [];
}

/** Les adresses proposées pendant la saisie de « À » et « Cc » : celles des contacts, sans doublon, dans l'ordre donné. */
export function suggestionsAdresses(contactsOrdonnes) {
  const vues = new Set();
  return (contactsOrdonnes ?? []).map((c) => texte(c?.email)).filter((e) => e && !vues.has(e.toLowerCase()) && vues.add(e.toLowerCase()));
}

/** Vrai si cette adresse est déjà celle d'un contact du fournisseur (sans tenir compte des majuscules). */
export const adresseConnue = (adresse, contacts) => (contacts ?? []).some((c) => texte(c?.email) && pareil(c.email, adresse));

/** Le corps de `ajouter_contact_fournisseur` pour « Garder » : l'adresse seule, et l'agence quand toutes les factures citées sont de la même. */
export function corpsGarderContact(fournisseurId, adresse, agence = null) {
  return { fournisseur_id: fournisseurId, email: texte(adresse), principal: false, ...(agence?.id ? { etablissement_id: String(agence.id) } : {}) };
}

/** La cible de l'envoi : le fournisseur et les négociations cochées, identifiants triés (deux demandes du même sujet sont le même sujet pour le serveur). */
export function cibleEnvoi(fournisseurId, decisionIds) {
  return { fournisseur_id: String(fournisseurId), decision_ids: [...new Set((decisionIds ?? []).map(String))].sort() };
}

/**
 * Les pièces proposées à la brique : une par facture citée. `chemins(id)` rend le chemin du fichier, null (pas de fichier) ou undefined (pas encore lu : la pièce n'est pas encore proposée).
 * `nom(f, chemin)` : le nom montré ; `voir(f, chemin)` : ouvre le PDF ; `telecharger(f, chemin)` : « ↓ télécharger » (fenêtre sans envoi). La taille n'est pas connue de l'écran (null) : le serveur recompte le poids.
 */
export function piecesDesFactures(factures, { chemins, nom, voir, telecharger }) {
  const pieces = [];
  for (const f of factures ?? []) {
    const chemin = f?.factureId ? chemins(f.factureId) : null;
    if (chemin === undefined) continue;
    const base = { id: f.factureId ?? `sans-${pieces.length}`, nom: nom(f, chemin), taille: null };
    if (!chemin) pieces.push({ ...base, sansFichier: true });
    else pieces.push({ ...base, sansFichier: false, voir: () => voir(f, chemin), telecharger: () => telecharger(f, chemin) });
  }
  return pieces;
}

/** Les références (`appel_id`) des contacts du journal, sans doublon, 200 au plus (la limite de la lecture `courriel_suivi`) : les plus récentes d'abord. */
export function referencesDesContacts(evenements, max = 200) {
  const vues = new Set();
  const tries = [...(Array.isArray(evenements) ? evenements : [])].filter((e) => e?.type === 'contact' && texte(e.appel_id)).sort((a, b) => String(b.ecrit_le ?? '').localeCompare(String(a.ecrit_le ?? '')));
  for (const e of tries) { if (vues.size >= max) break; vues.add(String(e.appel_id).toLowerCase()); }
  return [...vues];
}

/** La réponse de `courriel_suivi` rangée par référence : Map `appel_id` (minuscules) → { partiLe, destinataires (texte : « a@x.test, b@x.test ») }. Réponse absente ou mal formée : Map vide. */
export function envoisParReference(reponse) {
  const sortie = new Map();
  for (const e of Array.isArray(reponse?.envois) ? reponse.envois : []) {
    const ref = texte(e?.reference).toLowerCase();
    if (!ref || sortie.has(ref)) continue;
    sortie.set(ref, { partiLe: e.parti_le ?? null, destinataires: (Array.isArray(e.destinataires) ? e.destinataires : []).map(texte).filter(Boolean).join(', ') });
  }
  return sortie;
}

/** L'envoi d'un événement du journal (par son `appel_id`), ou null. */
export const envoiDe = (envois, evenement) => (envois instanceof Map && texte(evenement?.appel_id) ? envois.get(String(evenement.appel_id).toLowerCase()) ?? null : null);
