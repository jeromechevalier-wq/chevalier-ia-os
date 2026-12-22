// B7 (22/12/2026) : QUAND et COMMENT chaque « autre nom » du client a été retenu, relu dans le journal (crm_audit) que la porte des alias écrit déjà dans le même lot
// que la liste (alias-client.js). Lecture seule : ce fichier n'écrit rien. Une ligne de journal des alias porte `nom` et `origine` ('main' : saisi dans la carte ;
// 'facture' : accepté depuis une facture), et `ancien` pour une modification. Les lignes d'avant le 22/12/2026 n'ont pas ces champs :
// le nom n'a alors pas de date (l'écran montre « – ⓘ Date non enregistrée. »).
// A1 « Accepter ce nom » (22/12/2026) :
//  - l'outil `alias_client_accepter` (le serveur a relu la facture) porte aussi `facture_id`, `avertissement` (celui que la personne a passé, ou null) et `risques` ;
//    les lignes d'avant (`alias_client_ajouter` avec `origine: 'facture'`, sans `facture_id`) sont toujours relues : « Facture d'origine non enregistrée » à l'écran ;
//  - DURCI : une ligne ne compte que si elle parle de la fiche des réglages d'écran (donnée par l'appelant) ET si son `acteur` est un compte qui a le droit d'accepter (titulaire de l'espace ou compte du
//    propriétaire). Tout compte autorisé peut ajouter une ligne de journal à son propre nom depuis le navigateur (firestore.rules) : la ligne d'un compte non titulaire est ignorée ;
//  - une modification ne transmet plus la trace de l'ancien nom : le nouveau nom est « saisi à la main », à la date de la modification.
import { nomRange } from '../../partage/achats-alias-saisie.js';

export const ORIGINES_ALIAS = Object.freeze(['main', 'facture']);
const CHAMP_DES_ALIAS = 'identite_destinataire.alias';
const OUTILS = Object.freeze({ ajouter: 'alias_client_ajouter', accepter: 'alias_client_accepter', modifier: 'alias_client_modifier', retirer: 'alias_client_retirer' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RISQUES = new Set(['marque', 'rouge', 'forme', 'adresse']);

/**
 * A1 : les champs d'une acceptation depuis une facture, ajoutés à la ligne de journal du lot (calculés par le SERVEUR, jamais repris de la demande de l'écran).
 * `type` et `origine` en un mot, pour qu'une future table de règles (et un futur « auto ») s'y ajoute sans renommer. Rangé ici : le fichier qui écrit la fiche
 * (alias-client.js) garde un lot fermé de 4 écritures (verrou SM14).
 */
export function traceAcceptation({ valeur, factureId, avertissement, risques }) {
  return {
    type: 'destinataire_nom', valeur, nom: valeur, origine: 'facture', facture_id: factureId, avertissement: RISQUES.has(avertissement) ? avertissement : null,
    risques: Array.isArray(risques) ? risques.filter((r) => RISQUES.has(r)) : [],
  };
}

/** Millisecondes d'une date du journal (Date, Timestamp Firestore ou texte ISO) ; null sinon. */
function enMs(v) {
  if (v instanceof Date) return v.getTime();
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  return null;
}
const emailDe = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/**
 * Rejoue, dans l'ordre des dates, les lignes de journal des alias (fonction pure, testée seule) et rend
 * [{ nom, retenu_le (ISO), origine, facture_id, par, avertissement }] pour les noms de `noms` (la liste actuelle) qui ont une trace.
 * `acteursPermis` : les e-mails (minuscules) qui ont le droit d'accepter ; une ligne d'un autre acteur est ignorée. Absent : aucune ligne ne compte (jamais une trace non vérifiée).
 */
export function retenusDuJournal(lignes, noms, { acteursPermis = null, collection = null, document = null } = {}) {
  const permis = acteursPermis instanceof Set ? acteursPermis : new Set();
  // La collection et le document des réglages d'écran sont donnés par l'appelant (alias-client.js, seul fichier autorisé à nommer cette fiche : verrou SM14).
  const traces = new Map();
  const utiles = (Array.isArray(lignes) ? lignes : [])
    .filter((l) => l && l.statut === 'succes' && typeof collection === 'string' && l.collection === collection && typeof document === 'string' && l.docId === document && permis.has(emailDe(l.acteur))
      && Array.isArray(l.champsModifies) && l.champsModifies.includes(CHAMP_DES_ALIAS) && typeof l.nom === 'string' && enMs(l.date) !== null)
    .sort((a, b) => enMs(a.date) - enMs(b.date));
  const trace = (l, origine, extra = {}) => ({ retenu_le: new Date(enMs(l.date)).toISOString(), origine, facture_id: null, par: emailDe(l.acteur), avertissement: null, ...extra });
  for (const l of utiles) {
    const nom = nomRange(l.nom);
    if (!nom) continue;
    if (l.outil === OUTILS.ajouter && ORIGINES_ALIAS.includes(l.origine)) traces.set(nom, trace(l, l.origine));
    else if (l.outil === OUTILS.accepter && l.origine === 'facture') {
      traces.set(nom, trace(l, 'facture', {
        facture_id: typeof l.facture_id === 'string' && UUID.test(l.facture_id) ? l.facture_id.toLowerCase() : null,
        avertissement: RISQUES.has(l.avertissement) ? l.avertissement : null,
      }));
    } else if (l.outil === OUTILS.modifier && typeof l.ancien === 'string') {
      traces.delete(nomRange(l.ancien));
      traces.set(nom, trace(l, 'main'));   // A1 : le nouveau nom n'a jamais été lu sur la facture de l'ancien
    } else if (l.outil === OUTILS.retirer) traces.delete(nom);
  }
  const voulus = new Set((Array.isArray(noms) ? noms : []).filter((n) => typeof n === 'string').map(nomRange));
  return [...traces].filter(([nom]) => voulus.has(nom)).map(([nom, t]) => ({ nom, ...t }));
}

/**
 * Lit le journal (lignes du document des réglages d'écran) puis rejoue ; journal illisible, ou droits des acteurs illisibles : null (l'écran montre « – ⓘ Pas disponible pour
 * l'instant », jamais une date ou une origine fausse). `peutAccepter(email)` : async → booléen, LÈVE si la liste des titulaires est illisible.
 */
export async function lireRetenus(donnees, noms, peutAccepter = null, { collection = null, document = null } = {}) {
  try {
    if (typeof collection !== 'string' || typeof document !== 'string') return null;
    const lignes = await donnees.liste('crm_audit', { champ: 'docId', valeur: document });
    const acteurs = [...new Set((Array.isArray(lignes) ? lignes : []).map((l) => emailDe(l?.acteur)).filter((e) => e.includes('@')))];
    const permis = new Set();
    if (typeof peutAccepter === 'function') for (const e of acteurs) if (await peutAccepter(e)) permis.add(e);
    return retenusDuJournal(lignes, noms, { acteursPermis: permis, collection, document });
  } catch {
    return null;
  }
}
