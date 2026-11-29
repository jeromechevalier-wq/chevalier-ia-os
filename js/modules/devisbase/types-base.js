// Types d'articles du Devis 0.2.0 : la correspondance entre les CODES écrits dans la base (migration 018, 28/11/2026 : « dans la base, des noms
// génériques ; le mot du métier se personnalise à l'affichage », règle de Jérôme) et les types du Devis 0.1.0 (Firestore, inchangés).
// C'est le SEUL endroit qui connaît les deux vocabulaires : l'écran et le serveur du 0.2.0 parlent en codes, et traduisent ici avant d'appeler
// une fonction du 0.1.0 (depuisBase) ou après (versBase). Logique PURE. Copié dans functions/partage/types-base.js par scripts/preparer-fonctions.js
// (import réécrit vers ./devis-ouvrages.js), pas vers la plateforme clients (functions/src/base/ n'y existe pas).
// `compose` (article composé) et `texte` gardent un nom parlant : ils changent le calcul. Les autres sont des numéros (type01…) : leur mot à
// l'écran viendra d'un réglage (reglages.libellesTypes) ; sans réglage, ce sont les mots d'aujourd'hui.
import { motOuvrage, majuscule } from '../devis/ouvrages.js';

export const TYPE_COMPOSE = 'compose';
export const TYPE_TEXTE_BASE = 'texte';
/** Dans l'ordre de l'écran. `ancien` : le type du Devis 0.1.0 ; `libelle` : le mot par défaut (null pour le composé : le mot du métier). */
export const TYPES_BASE = Object.freeze([
  Object.freeze({ code: 'type01', ancien: 'fourniture', libelle: 'Fourniture' }),
  Object.freeze({ code: 'type02', ancien: 'main_oeuvre', libelle: 'Main d’œuvre' }),
  Object.freeze({ code: TYPE_COMPOSE, ancien: 'ouvrage', libelle: null }),
  Object.freeze({ code: 'type03', ancien: 'sous_traitance', libelle: 'Sous-traitance' }),
  Object.freeze({ code: 'type04', ancien: 'materiel', libelle: 'Matériel' }),
  Object.freeze({ code: 'type05', ancien: 'divers', libelle: 'Divers' }),
  Object.freeze({ code: TYPE_TEXTE_BASE, ancien: 'texte', libelle: 'Texte' }),
]);
export const CODES_TYPES = Object.freeze(TYPES_BASE.map((t) => t.code));

/** Type du 0.1.0 -> code de la base ; inconnu (ou déjà un code qui n'est pas aussi un ancien type) -> null. */
export const versBase = (ancien) => TYPES_BASE.find((t) => t.ancien === ancien)?.code ?? null;
/** Code de la base -> type du 0.1.0 ; inconnu -> null. */
export const depuisBase = (code) => TYPES_BASE.find((t) => t.code === code)?.ancien ?? null;
/** Le mot affiché pour un code : le libellé réglé s'il existe et n'est pas vide, sinon le mot par défaut ; le composé suit le mot du métier. */
export function libelleTypeBase(code, reglages) {
  const t = TYPES_BASE.find((x) => x.code === code);
  if (!t) return '';
  const regle = reglages?.libellesTypes?.[code];
  if (typeof regle === 'string' && regle.trim()) return regle.trim();
  return t.code === TYPE_COMPOSE ? majuscule(motOuvrage(reglages).singulier) : t.libelle;
}
