// C3-2a (15/12/2026) : les crayons de la fiche d'un article interne (nom, unité de référence, notes) et les notes du bloc « Ranger dans ». LOGIQUE PURE : les textes exacts,
// les contrôles avant l'envoi, la fenêtre de confirmation du changement d'unité, la ligne d'une note, le classement d'une lecture en échec. Aucun réseau, aucun écran.
// La base reste le juge (migration 097 : ajouter_note_article_reference, changer_unite_reference, unite_reference_impact) ; ici, on évite seulement un aller-retour pour rien.
import { jjmm, parQui } from '../achatscommun/qui-quand.js';

export const TEXTE_NOM_VIDE = 'Indique un nom.';
export const TEXTE_PAS_ENREGISTRE = 'Pas enregistré. Réessaie dans un instant.';
/** L'aide sous le menu de l'unité de référence (spec du 15/12/2026, texte exact). */
export const AIDE_UNITE_REFERENCE = 'L’unité dans laquelle on compare les prix. Elle ne change pas l’unité écrite sur les factures.';
/** Le refus d'un article relié au catalogue de vente (décision Q2 de Jérôme, 15/12/2026) : le MÊME texte que la porte (functions/src/base/achats-base.js, MESSAGE_UNITE_LIEE_VENTE). */
export const MESSAGE_UNITE_LIEE_VENTE = 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.';
/** Base sans 097 (ou base Supabase) : notes et unité grisées, avec cette raison. */
export const RAISON_PAS_DISPONIBLE = 'Pas disponible sur cette base pour l’instant.';
export const BULLE_AUCUNE_NOTE = 'Aucune note : clique sur ✎ pour écrire ce qui a été fait sur ce regroupement (une hypothèse, une dimension à confirmer).';
export const BULLE_NOTES_NON_LUES = 'Les notes n’ont pas pu être lues. Réessaie plus tard.';
export const BULLE_IMPACT_NON_LU = 'Ce que touche le changement n’a pas pu être lu. Réessaie dans un instant.';
export const TITRE_NOTES = 'Notes';
export const NOTE_MAX = 2000;
export const TEXTE_NOTE_VIDE = 'La note est vide.';
export const TEXTE_NOTE_TROP_LONGUE = 'La note est trop longue (2 000 caractères au plus).';
export const TITRE_CONFIRMATION_UNITE = 'Changer l’unité de référence';
export const BOUTON_CONFIRMATION_UNITE = 'Oui, changer l’unité';
/** Un lien validé AVANT le dernier changement d'unité : son coefficient a été choisi pour l'ancienne unité (C3-1, `unite_changee_le`). */
export const TEXTE_COEF_AVANT_CHANGEMENT = 'Coefficient d’avant le changement d’unité';
export const bulleCoefAvantChangement = (le) => `L’unité de référence a changé le ${jjmm(le)}, après la validation de ce lien : vérifie son coefficient avec « Gérer les articles du groupe ».`;
/** Fenêtre « Groupe » (point 6 de la relecture de C3-1) : l'unité a changé ailleurs depuis l'ouverture ; rien n'est écrit. */
export const MESSAGE_UNITE_CHANGEE_FENETRE = 'L’unité de référence de cet article interne a changé depuis que tu as ouvert cette fenêtre. Rien n’a été enregistré : ferme la fenêtre, rouvre-la, puis vérifie les coefficients.';

// Les blancs du bord d'une note : la MÊME liste que la base et la porte (097 : btrim(texte, E' \t\r\n  ') ; achats-base.js, BLANCS_BORD_NOTE).
const BORDS_NOTE = /^[ \t\r\n  ]+|[ \t\r\n  ]+$/g;
export const rognerNote = (texte) => String(texte ?? '').replace(BORDS_NOTE, '');
/** Contrôle d'une note avant l'envoi : la phrase d'erreur, ou null (la note peut partir). Les retours à la ligne sont gardés. */
export function controleNote(texte) {
  const t = rognerNote(texte);
  if (t.length === 0) return TEXTE_NOTE_VIDE;
  if ([...t].length > NOTE_MAX) return TEXTE_NOTE_TROP_LONGUE;
  return null;
}
/** Le compteur sous la zone de texte : « 12 / 2 000 ». */
export const compteurNote = (texte) => `${[...String(texte ?? '')].length.toLocaleString('fr-FR').replace(/ /g, ' ')} / 2 000`;

/** Nom saisi → nom envoyé (espaces rangés, comme renommer_reference) ; contrôle : vide refusé. */
export const nomSaisi = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const controleNom = (s) => (nomSaisi(s) ? null : TEXTE_NOM_VIDE);

const pluriel = (n, un, plusieurs) => (n > 1 ? plusieurs : un);
/** Une unité dans une phrase : entre guillemets (« unité », « m² ») : le français reste juste quelle que soit l'unité (relecture Fable, point 5). */
const entre = (mot) => `« ${mot || '–'} »`;
/**
 * Les phrases de la confirmation du changement d'unité (spec du 15/12/2026). `ancienne`, `nouvelle` : les mots du menu (« unité », « m² ») ; `impact` : la réponse de
 * unite_reference_impact ({ articles, suggestions_ia, decisions }). `articles` compte les liens en cours (validés ET suggérés) : la première phrase parle des articles validés
 * (articles - suggestions_ia), les suggestions ont leur phrase (jamais comptées deux fois). Vocabulaire de l'écran actuel : « coefficient » (C3-2b le renommera « contenu »).
 */
export function phrasesConfirmationUnite({ ancienne, nouvelle, impact = {} }) {
  const s = Math.max(0, Number(impact.suggestions_ia) || 0);
  const n = Math.max(0, (Number(impact.articles) || 0) - s);
  const d = Number(impact.decisions) || 0;
  const verif = n > 1 ? ` : vérifie le coefficient de chacun des ${n} articles validés.` : n === 1 ? ' : vérifie le coefficient de l’article validé.' : '.';
  const phrases = [`Changer l’unité de référence de l’unité ${entre(ancienne)} à ${entre(nouvelle)} ? Les prix ramenés de cet article s’afficheront par ${nouvelle}${verif}`];
  if (s > 0) phrases.push(`${s} ${pluriel(s, 'suggestion de l’IA en attente garde son coefficient : vérifie-le avant de l’accepter.', 'suggestions de l’IA en attente gardent leur coefficient : vérifie-les avant de les accepter.')}`);
  if (d > 0) phrases.push(`${d} ${pluriel(d, 'décision de prix en cours garde son prix décidé', 'décisions de prix en cours gardent leur prix décidé')} dans l’unité d’avant (${entre(ancienne)}).`);
  return phrases;
}
/** Fenêtre « Groupe » : les liens validés avant le dernier changement d'unité, renvoyés par « Enregistrer » (relecture Fable, point 1). */
export const texteRevalider = (n) => (n > 1 ? `${n} coefficients datent d’avant le changement d’unité : « Enregistrer » les confirme.`
  : n === 1 ? '1 coefficient date d’avant le changement d’unité : « Enregistrer » le confirme.' : '');

/** L'impact lu est-il utilisable ? (un objet avec des nombres ; sinon la lecture est comptée comme ratée). */
export const impactLisible = (r) => !!r && typeof r === 'object' && !Array.isArray(r) && ['articles', 'suggestions_ia', 'ventes'].every((k) => Number.isFinite(Number(r[k])));

/**
 * Une lecture (notes, impact) ou une écriture en échec est-elle DÉFINITIVE (la base n'a pas 097, ou c'est une base Supabase) ? Alors le crayon est grisé.
 * Définitif : statut 400, 403, 404 (table ou fonction absente : 42P01, 42883 rendent 400 à la porte ; modèle noms-courts.js), code « pas_installe » (porte : fonction absente)
 * ou « non_disponible » (action seulement par la porte, base Supabase). Tout le reste (réseau, 5xx, reconnexion) est PASSAGER.
 */
export function echecDefinitif(e) {
  if (!e) return false;
  if (e.code === 'reconnexion') return false;
  if (['pas_installe', 'non_disponible'].includes(e.code)) return true;
  const statut = e.statut ?? e.status ?? null;
  return [400, 403, 404].includes(statut);
}

/** Vrai si ce lien VALIDÉ l'a été avant le dernier changement d'unité de l'article interne. */
export function lienAvantChangementUnite(valideLe, uniteChangeeLe) {
  if (!valideLe || !uniteChangeeLe) return false;
  const v = new Date(valideLe).getTime();
  const c = new Date(uniteChangeeLe).getTime();
  return Number.isFinite(v) && Number.isFinite(c) && v < c;
}

/** Les notes lues, rangées (non archivées, plus récente d'abord) : { id, texte, quand, qui }. `moi` : l'adresse connectée (« par toi »). */
export function notesAffichees(lignes, moi) {
  return (Array.isArray(lignes) ? lignes : [])
    .filter((n) => n && !n.archive_le && typeof n.texte === 'string')
    .sort((a, b) => String(b.cree_le ?? '').localeCompare(String(a.cree_le ?? '')) || String(b.id).localeCompare(String(a.id)))
    .map((n) => ({ id: n.id, texte: n.texte, quand: jjmm(n.cree_le), qui: parQui(n.cree_par, moi) }));
}
/** « <texte> · <jj/mm> · par toi » (une ligne de la liste, sans le texte multi-ligne). */
export const suiteNote = (n) => [n.quand, n.qui].filter(Boolean).join(' · ');

/** Fenêtre « Groupe » : l'unité de l'article interne relue est-elle différente de celle de l'ouverture ? `fraiches` : les articles relus (x.reference). */
export function uniteReferenceChangee(fraiches, reference) {
  if (!reference?.id) return false;
  const relue = (fraiches ?? []).find((x) => x?.reference?.id === reference.id)?.reference;
  if (!relue || relue.unite_reference === undefined) return false;
  return String(relue.unite_reference ?? '').trim().toLowerCase() !== String(reference.unite_reference ?? '').trim().toLowerCase();
}

/** Codes d'une panne passagère (réseau, base qui a un souci, réponse inattendue) : « Pas enregistré. Réessaie dans un instant. » ; un refus de la porte (4xx) garde sa phrase. */
const CODES_PANNE = new Set(['reseau', 'connexion', 'erreur_base', 'base_injoignable', 'reponse_inattendue', 'reponse', 'ticket']);
export function messageEcriture(e) {
  const m = e instanceof Error && typeof e.message === 'string' ? e.message.trim() : '';
  if (!m || CODES_PANNE.has(e?.code) || /^La base a un souci/.test(m)) return TEXTE_PAS_ENREGISTRE;
  return m;
}
