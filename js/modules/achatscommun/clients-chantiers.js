// Code partagé des modules Achats (A42, 29/11/2026) : les clients déjà écrits sur les chantiers, proposés dans le champ « Client » d'un chantier
// (fenêtre « Nouveau chantier » / « Modifier le chantier » de l'écran Chantiers, formulaire « + Chantier » et fiche chantier du volet de Factures).
// Logique PURE : aucun réseau (on se sert des chantiers déjà chargés par l'écran), aucun écran. Le champ lui-même est le champ intelligent commun (champIntelligent de js/os/ui.js).
// Étape 1 seulement : le client reste un texte libre ; le relier à une fiche Organisation ou Personne viendra plus tard.
import { correspondSaisie } from '../crm/recherche-texte.js';

/** Nombre de lettres à taper avant la première suggestion. */
export const LETTRES_MINI_CLIENT = 3;

/** Nombre de suggestions montrées au plus. */
export const SUGGESTIONS_MAXI_CLIENT = 8;

/** Minuscules, sans accents ni ligatures, espaces resserrés : « Société PROVENÇALE » et « societe provencale » se valent. */
const cle = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Clients déjà écrits sur les chantiers (`chantiers[].client`) qui CONTIENNENT le texte tapé, accents et majuscules ignorés.
 * Moins de 3 lettres : aucune suggestion. Chaque client n'apparaît qu'une fois (deux écritures qui ne diffèrent que par la casse ou les accents comptent pour une :
 * la première rencontrée est gardée). Le texte déjà tapé à l'identique n'est pas reproposé. Ordre alphabétique, 8 au plus.
 * @param {Array<{ client?: string | null }>} chantiers
 * @param {string} saisie
 * @returns {string[]}
 */
export function clientsSuggeres(chantiers, saisie) {
  if (cle(saisie).length < LETTRES_MINI_CLIENT) return [];
  const tape = String(saisie ?? '').trim();
  const vus = new Map();
  for (const c of chantiers ?? []) {
    const nom = String(c?.client ?? '').replace(/\s+/g, ' ').trim();
    if (!nom) continue;
    const k = cle(nom);
    if (!vus.has(k) && correspondSaisie(saisie, [nom], { phrase: true })) vus.set(k, nom);
  }
  return [...vus.values()].filter((nom) => nom !== tape).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })).slice(0, SUGGESTIONS_MAXI_CLIENT);
}

/** Ce que le champ intelligent attend (`fournir`) : une ligne par client proposé. */
export const fournirClients = (chantiers) => (saisie) => ({ resultats: clientsSuggeres(typeof chantiers === 'function' ? chantiers() : chantiers, saisie).map((nom) => ({ id: nom, libelle: nom })) });

/** La recherche d'une liste de chantiers (Rentabilité chantier) : nom, code (comparé comme il est écrit) et client. La saisie d’un seul tenant : « chantier a » ne trouve pas « Chantier B ». */
export const chantierCorrespond = (saisie, { nom, code, client }) => correspondSaisie(saisie, [nom, { exact: code }, client], { phrase: true });

/** Le filtre « Client » d'une liste de chantiers. */
export const clientCorrespond = (saisie, client) => correspondSaisie(saisie, [client], { phrase: true });

/** « Envoyer les achats » : la recherche sur une part (facture, fournisseur, chantier, désignation, bon), d’un seul tenant. */
export const achatCorrespond = (saisie, p) => correspondSaisie(saisie, [{ exact: p.numero }, p.fournisseur_nom, p.cible_nom, { exact: p.cible_code }, p.designation, { exact: p.bon }], { phrase: true });
