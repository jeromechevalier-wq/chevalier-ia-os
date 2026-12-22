// B7 (22/12/2026) : QUAND et COMMENT chaque « autre nom » du client a été retenu, relu dans le journal (crm_audit) que la porte des alias écrit déjà dans le même lot
// que la liste (alias-client.js). Lecture seule : ce fichier n'écrit rien. Une ligne de journal des alias porte `nom` et `origine` ('main' : saisi dans la carte ;
// 'facture' : bouton « Ajouter aux noms de l'entreprise » d'une facture), et `ancien` pour une modification. Les lignes d'avant le 22/12/2026 n'ont pas ces champs :
// le nom n'a alors pas de date (l'écran montre « – ⓘ Date non enregistrée. »).
import { nomRange } from '../../partage/achats-alias-saisie.js';

export const ORIGINES_ALIAS = Object.freeze(['main', 'facture']);
const CHAMP_DES_ALIAS = 'identite_destinataire.alias';
const OUTILS = Object.freeze({ ajouter: 'alias_client_ajouter', modifier: 'alias_client_modifier', retirer: 'alias_client_retirer' });

/** Millisecondes d'une date du journal (Date, Timestamp Firestore ou texte ISO) ; null sinon. */
function enMs(v) {
  if (v instanceof Date) return v.getTime();
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  return null;
}

/**
 * Rejoue, dans l'ordre des dates, les lignes de journal des alias (fonction pure, testée seule) et rend [{ nom, retenu_le (ISO), origine }] pour les noms de `noms`
 * (la liste actuelle) qui ont une trace. Ajout : date et origine ; modification : le nouveau nom garde la trace de l'ancien ; suppression : la trace s'efface.
 */
export function retenusDuJournal(lignes, noms) {
  const traces = new Map();
  const utiles = (Array.isArray(lignes) ? lignes : [])
    .filter((l) => l && l.statut === 'succes' && Array.isArray(l.champsModifies) && l.champsModifies.includes(CHAMP_DES_ALIAS) && typeof l.nom === 'string' && enMs(l.date) !== null)
    .sort((a, b) => enMs(a.date) - enMs(b.date));
  for (const l of utiles) {
    const nom = nomRange(l.nom);
    if (!nom) continue;
    if (l.outil === OUTILS.ajouter && ORIGINES_ALIAS.includes(l.origine)) traces.set(nom, { retenu_le: new Date(enMs(l.date)).toISOString(), origine: l.origine });
    else if (l.outil === OUTILS.modifier && typeof l.ancien === 'string') {
      const avant = traces.get(nomRange(l.ancien));
      traces.delete(nomRange(l.ancien));
      if (avant) traces.set(nom, avant);
    } else if (l.outil === OUTILS.retirer) traces.delete(nom);
  }
  const voulus = new Set((Array.isArray(noms) ? noms : []).filter((n) => typeof n === 'string').map(nomRange));
  return [...traces].filter(([nom]) => voulus.has(nom)).map(([nom, t]) => ({ nom, ...t }));
}

/** Lit le journal (lignes du document des réglages d'écran) puis rejoue ; journal illisible : null (l'écran montre « – ⓘ Pas disponible pour l'instant », jamais une date ou une origine fausse). */
export async function lireRetenus(donnees, noms) {
  try {
    const lignes = await donnees.liste('crm_audit', { champ: 'docId', valeur: 'ecran' });
    return retenusDuJournal(lignes, noms);
  } catch {
    return null;
  }
}
