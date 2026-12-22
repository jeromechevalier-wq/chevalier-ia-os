// Logique pure de la décision (PR 8b, portée de l'appli BTP : lib/decision.ts, liaison-chantier.ts, rouverture.ts), sans appel réseau : corps envoyés au serveur, motif, comparaison des noms.
// Le serveur (la base, par la porte depuis la PR A1 ; n8n pour une base Supabase) refait les mêmes contrôles de forme ; il enregistre ce que l'écran déclare, il ne recalcule pas les vérifications. Les alertes affichées viennent de controles.js (`alertesAffichees`).
import { nomsCoherents, ALERTES_MAX, TEXTE_MAX } from './controles.js';

export const MOTIF_MIN = 3;
export const MOTIF_MAX = 500;

export const motifValide = (m) => m.trim().length >= MOTIF_MIN && m.trim().length <= MOTIF_MAX;

/**
 * Corps envoyé au webhook de validation. « accepter » : `etablissement_id` obligatoire, `chantier_id` toujours envoyé (null s'il n'y en a pas) ; avec alertes : alertes + motif obligatoire ;
 * « refuser » : motif obligatoire (3 à 500 caractères), aucun chantier ni agence. Aucune identité de personne dans le corps (elle vient du ticket). Lève une erreur claire si un choix ou le motif manque.
 */
export function construireCorps(factureId, decision, motif, alertes, choix) {
  const m = (motif ?? '').trim();
  if (decision === 'refuser') {
    if (!motifValide(m)) throw new Error(`Explique pourquoi tu refuses la facture (de ${MOTIF_MIN} à ${MOTIF_MAX} caractères).`);
    return { facture_id: factureId, decision, motif: m };
  }
  if (!choix?.etablissement_id) throw new Error('Choisis l’agence du fournisseur pour l’enregistrer.');
  const cible = { chantier_id: choix.chantier_id ?? null, etablissement_id: choix.etablissement_id };
  if (alertes && alertes.length > 0) {
    if (!motifValide(m)) throw new Error(`La note du journal sur les points d’attention manque (au moins ${MOTIF_MIN} caractères).`);
    return { facture_id: factureId, decision, ...cible, alertes: alertes.slice(0, ALERTES_MAX), motif: m };
  }
  return { facture_id: factureId, decision, ...cible };
}

/** Comparaison du nom lu sur la facture et du nom de l'entreprise enregistrée de l'agence choisie : 'incoherent' / 'coherent', ou null si un des deux noms manque. */
export function comparerNomFournisseur(nomFacture, nomEnregistre) {
  const a = (nomFacture ?? '').trim(), b = (nomEnregistre ?? '').trim();
  if (!a || !b) return null;
  return nomsCoherents(a, b) ? 'coherent' : 'incoherent';
}

export const phraseNomDifferent = (nomFacture, nomEnregistre) =>
  `Nom différent : « ${nomFacture.trim()} » sur la facture, « ${nomEnregistre.trim()} » choisi`;

/** Alerte orange ajoutée à l'acceptation quand les noms diffèrent (pas un contrôle de la liste « Nos contrôles »). */
export function alerteNomFournisseur(nomFacture, nomEnregistre) {
  if (comparerNomFournisseur(nomFacture, nomEnregistre) !== 'incoherent') return null;
  return { code: 'nom-fournisseur', niveau: 'orange', message: phraseNomDifferent(nomFacture, nomEnregistre).slice(0, TEXTE_MAX) };
}

// ------------------------------------------------------------------ relier plus tard une facture acceptée à un chantier
export const AUCUN_CHANTIER = '__aucun_chantier__';
export const AIDE_SANS_CHANTIER = 'Tu peux enregistrer l’agence sans chantier et relier la facture plus tard, depuis cet écran.';
// 05/12/2026 : cadres de la décision (dessin validé le 05/12/2026) : textes des bulles « – ⓘ » (donnée manquante) et phrase d'aide du bouton « Accepter » éteint.
export const BULLE_AUCUN_CHANTIER = 'Aucun chantier relié : choisis-en un dans la liste, ou crée-le tout en bas de la liste.';
export const BULLE_AGENCE_MANQUANTE = 'Agence non reconnue sur la facture : choisis-la dans la liste, ou crée-la tout en bas de la liste.';
export const MENTION_REPRISE = 'Repris de la décision précédente : vérifie que c’est bon';
export const AIDE_ACCEPTER_GRISE = '« Enregistrer l’agence » est grisé tant que l’agence n’est pas choisie.';
// Finitions de la liste des factures (22/12/2026) : la notion de « facture acceptée » n'existe plus (décision du 12/12/2026, redite le 21/12). Le geste qui reste est de
// choisir l'AGENCE du fournisseur (toujours assignée, décision du 16/12) : même porte qu'avant (accepter_facture, statut « acceptee » en base, inchangé côté serveur).
export const LIBELLE_ENREGISTRER_AGENCE = 'Enregistrer l’agence';
export const MESSAGE_AGENCE_ENREGISTREE = 'Agence enregistrée';
/** Les points d'attention avertissent sans bloquer et sans motif à écrire (décision du 13/12/2026). La base exige encore une note dès qu'une alerte part avec la décision :
 *  l'écran écrit ce constat, vrai, dans le journal (jamais une raison inventée à la place de la personne). */
export const noteJournalPointsVus = (n) => `Agence enregistrée avec ${n} point${n > 1 ? 's' : ''} d’attention affiché${n > 1 ? 's' : ''} à l’écran.`;
export const phrasePointsAttention = (n) => `${n} point${n > 1 ? 's' : ''} d’attention`;
export const suitePointsAttention = (n) => (n > 1 ? ' : vérifie-les avant d’enregistrer l’agence. Ils n’empêchent rien.' : ' : vérifie-le avant d’enregistrer l’agence. Il n’empêche rien.');
export const TITRE_NOTE_POINTS = 'Points d’attention notés : ';
export const MESSAGE_RELIEE = 'Facture reliée au chantier';

/** Ce que l'écran propose pour une facture décidée : 'aucune' ou 'bouton' (« Relier à un chantier »). Seule une facture ACCEPTÉE et SANS chantier se relie.
 *  Spec 10 (PR 10d, C12) : les factures ne s'archivent plus ; l'offre n'a plus que deux valeurs. */
export function offreLiaison(f) {
  return f.statut !== 'acceptee' || f.chantier_id ? 'aucune' : 'bouton';
}

/** Valeur du champ « Chantier » : l'option « Aucun chantier » quand rien n'est choisi. */
export const valeurChampChantier = (chantierId) => chantierId ?? AUCUN_CHANTIER;
/** Chantier à retenir pour ce que le champ renvoie (« Aucun chantier » = null). */
export const chantierDepuisChamp = (valeur) => (valeur === AUCUN_CHANTIER ? null : valeur);

/** Corps de l'action `relier_chantier` (sans l'action). Aucune identité. */
export function corpsLiaison(factureId, chantierId) {
  if (!chantierId) throw new Error('Choisis un chantier pour relier la facture.');
  return { facture_id: factureId, chantier_id: chantierId };
}

/** Refus du serveur qui disent que la FACTURE a changé depuis l'ouverture de l'écran : la fenêtre se ferme, le message s'affiche hors de la fenêtre et la facture est relue. */
export const CODES_LIAISON_PERIMEE = new Set(['facture_deja_reliee', 'liaison_facture_non_acceptee', 'facture_introuvable']);

// ------------------------------------------------------------------ A32 (29/11/2026) : changer le chantier d'une facture déjà reliée, sans la rouvrir
export const MESSAGE_CHANTIER_CHANGE = 'Chantier de la facture changé';
/** Base Supabase (chemin n8n) : le geste n'y existe pas ; le bouton est grisé avec cette raison (le comportement de n8n ne change pas). */
export const RAISON_CHANGEMENT_SUPABASE = 'Pas encore possible avec cette base : pour changer de chantier, rouvre la facture puis enregistre de nouveau l’agence avec le bon chantier.';
export const PHRASE_MEME_CHANTIER = 'C’est déjà le chantier de cette facture : choisis-en un autre.';
/** Refus qui disent que la facture a changé depuis l'ouverture de l'écran (la fenêtre se ferme, le message s'affiche hors de la fenêtre, la facture est relue).
 *  A66 (034) : `chantier_a_change` = quelqu'un a déplacé la facture entre-temps ; relue, la page montre le vrai chantier (le nouvel « Ancien »). */
export const CODES_CHANGEMENT_PERIME = new Set(['facture_sans_chantier', 'liaison_facture_non_acceptee', 'facture_introuvable', 'chantier_a_change']);

/** Ce que l'écran propose pour changer de chantier : 'aucune' (pas acceptée ou sans chantier), 'bouton', ou 'grise' (base Supabase : bouton grisé avec sa raison). */
export function offreChangementChantier(f, { supabase = false } = {}) {
  if (f.statut !== 'acceptee' || !f.chantier_id) return 'aucune';
  return supabase ? 'grise' : 'bouton';
}

/** Corps de l'action `changer_chantier` (sans l'action). Aucune identité. Le nouveau chantier doit être choisi et différent de l'ancien.
 *  A66 (034) : l'ancien chantier est celui que l'écran a affiché (« Ancien ») ; la base refuse (chantier_a_change) si la facture n'y est plus. */
export function corpsChangementChantier(factureId, ancienId, nouveauId) {
  if (!ancienId) throw new Error('Relis la facture : son chantier actuel est inconnu.');
  if (!nouveauId) throw new Error('Choisis le nouveau chantier de la facture.');
  if (nouveauId === ancienId) throw new Error(PHRASE_MEME_CHANTIER);
  return { facture_id: factureId, ancien_chantier_id: ancienId, chantier_id: nouveauId };
}

// ------------------------------------------------------------------ rouvrir une facture décidée
export const TEXTE_CONFIRMATION = 'L’agence et le chantier choisis sont retirés : tu pourras les choisir de nouveau. L’ancienne décision reste dans le journal.';
export const MESSAGE_MOTIF = `Explique pourquoi tu rouvres la facture (de ${MOTIF_MIN} à ${MOTIF_MAX} caractères).`;
export const MESSAGE_ROUVERTE = 'Facture rouverte : l’agence est de nouveau à choisir';

/** Ce que l'écran propose pour une facture : 'aucune' (à valider) ou 'bouton' (spec 10, PR 10d : plus d'état « archivée » ; sur une facture rejetée, le bouton est « Annuler le rejet »). */
export function offreRouverture(f) {
  return f.statut === 'a_valider' ? 'aucune' : 'bouton';
}

/** Motif rogné ; lève un message français s'il n'a pas de 3 à 500 caractères. */
export function motifRouverture(motif) {
  const m = motif.trim();
  if (m.length < MOTIF_MIN || m.length > MOTIF_MAX) throw new Error(MESSAGE_MOTIF);
  return m;
}

/** Corps de l'action `rouvrir` (sans l'action). Aucune identité. */
export const corpsRouverture = (factureId, motif) => ({ facture_id: factureId, motif: motifRouverture(motif) });
