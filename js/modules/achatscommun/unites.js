// L'unité d'un article interne se CHOISIT dans une liste (chantier C2, 15/12/2026, consigne de Jérôme : « l'unité se choisit dans une liste déroulante partout où on la saisit »).
// Règles PURES (aucun navigateur, aucun réseau), partagées par les deux écrans qui saisissent une unité de référence : la fenêtre d'un groupe (Articles) et la fenêtre
// « + Article » d'une facture ; plus tard, le crayon « Unité de référence » (C3). La LISTE vient toujours de la base (liste_unites) : aucune unité n'est écrite ici.
// La valeur envoyée est toujours le CODE de la base (« u », « m2 »), jamais le mot affiché ni le mot lu sur la facture.
import { libelleUniteMenu } from '../../os/unites-libelles.js';

export const TEXTE_CHOISIS_UNE_UNITE = 'Choisis une unité';
/** Rien de choisi (ou une valeur hors liste) au moment d'enregistrer. */
export const MESSAGE_CHOISIS_UNITE = 'Choisis l’unité dans la liste.';
/** La base a refusé l'unité (code `unite_inconnue` de la porte) : la même phrase que le serveur (functions/src/base/porte-requetes.js ; un test vérifie l'égalité). */
export const MESSAGE_UNITE_INCONNUE = 'Unité inconnue : choisis-la dans la liste.';
/** Repli (la liste n'a pas pu être lue) : ligne d'info sous le champ texte d'avant. */
export const MESSAGE_LISTE_UNITES_ILLISIBLE = 'La liste des unités n’a pas pu être lue : écris l’unité (par exemple sac, kg, m2 ou u).';
/** Repli : champ vide au moment d'enregistrer (texte d'avant C2). */
export const MESSAGE_UNITE_A_ECRIRE = 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).';
export const LONGUEUR_MAX_UNITE = 30;

/** Même normalisation que normaliser_unite de la base (002) : « Sacs » = « sac », « m² » = « m2 », « PCE » = « u »… (une seule copie dans le code de l'écran). */
export function normaliserUnite(t) {
  const x = String(t ?? '').replace(/²/g, '2').replace(/³/g, '3').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim().replace(/ /g, '');
  if (['u', 'un', 'unite', 'unites', 'pce', 'pces', 'piece', 'pieces', 'pc', 'pcs', 'ea'].includes(x)) return 'u';
  if (['m', 'metre', 'metres'].includes(x)) return 'm';
  if (['ml', 'metrelineaire', 'metreslineaires'].includes(x)) return 'ml';
  if (['m2', 'metrecarre', 'metrescarres'].includes(x)) return 'm2';
  if (['m3', 'metrecube', 'metrescubes'].includes(x)) return 'm3';
  if (['kg', 'kilo', 'kilos', 'kilogramme', 'kilogrammes'].includes(x)) return 'kg';
  if (['t', 'tonne', 'tonnes'].includes(x)) return 't';
  if (['l', 'litre', 'litres'].includes(x)) return 'l';
  if (['sac', 'sacs'].includes(x)) return 'sac';
  return x;
}

/** La liste rendue par la base : seulement des textes non vides, sans doublon, dans l'ordre reçu. Rien d'utilisable : `null` (le repli prend le relais). */
export function unitesLues(liste) {
  const u = [...new Set((Array.isArray(liste) ? liste : []).filter((x) => typeof x === 'string' && x.trim()))];
  return u.length ? u : null;
}

/** Le code de la liste qui correspond à une unité (lue ou enregistrée), après normalisation ; `''` si elle n'y est pas. */
export function codeDansListe(unite, unites) {
  if (!Array.isArray(unites) || String(unite ?? '').trim() === '') return '';
  const n = normaliserUnite(unite);
  return unites.includes(n) ? n : '';
}

/**
 * Les options du menu et le choix de départ.
 *   `valeur` : l'unité DÉJÀ ENREGISTRÉE (C3, crayon) : choisie si elle tombe dans la liste après normalisation ; sinon ajoutée en option finale et choisie (jamais perdue).
 *   `depart` : l'unité LUE proposée à la création (premier article) : choisie seulement si elle tombe dans la liste ; sinon aucun choix.
 * Rien de choisi : une première option grisée « Choisis une unité » (valeur vide).
 * Exemples : depart « PCE » → u ; « Sacs » → sac ; « MTR » → rien ; valeur « MTR » → option « MTR » ajoutée et choisie.
 * @returns {{ options: { valeur: string, libelle: string, grisee?: boolean }[], choisie: string }}
 */
export function optionsMenuUnite({ valeur = '', depart = '', unites = [] } = {}) {
  const liste = Array.isArray(unites) ? unites : [];
  const options = liste.map((u) => ({ valeur: u, libelle: libelleUniteMenu(u) }));
  const brute = String(valeur ?? '').trim();
  let choisie = '';
  if (brute) {
    choisie = codeDansListe(brute, liste);
    if (!choisie) { options.push({ valeur: brute, libelle: brute }); choisie = brute; }
  } else {
    choisie = codeDansListe(depart, liste);
  }
  if (!choisie) options.unshift({ valeur: '', libelle: TEXTE_CHOISIS_UNE_UNITE, grisee: true });
  return { options, choisie };
}

/**
 * Contrôle de l'unité au moment d'enregistrer. `unites` = la liste lue (menu) ou `null` (repli : champ texte) ; `max` = longueur permise de l'écran.
 * Menu : vide ou hors liste → « Choisis l’unité dans la liste. ». Repli : vide → le texte d'avant ; trop long → refus ; le reste, la base en juge.
 * @returns {string|null} la phrase d'erreur, ou null si l'unité peut partir.
 */
export function erreurUnite(unite, unites, max = LONGUEUR_MAX_UNITE) {
  const u = String(unite ?? '').trim();
  if (Array.isArray(unites)) return u && unites.includes(u) ? null : MESSAGE_CHOISIS_UNITE;
  if (!u) return MESSAGE_UNITE_A_ECRIRE;
  if (u.length > max) return `L’unité est trop longue (${max} caractères au maximum).`;
  return null;
}
