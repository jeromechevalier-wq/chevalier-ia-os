// Code partagé des Achats (décision de Jérôme du 07/12/2026) : un prix d'article dit toujours son unité, écrit pareil partout :
// « 10,00 € / unité », « 1,18 € / kg ». UNE seule fonction (`prixParUnite` pour un texte, `prixAvecUnite` pour un écran), pas de variante par écran.
// Les unités lues sur les factures sont abrégées de façons diverses (Uni, Kil, ML, U, M2…) : la table du socle les traduit ; une unité que la table ne connaît
// pas reste TELLE QUELLE (jamais devinée). La table est dans js/os/unites-libelles.js (C2). Unité absente : le prix est écrit seul, suivi d'un ⓘ « Unité non lue sur la facture. ».
// Ce fichier est PUR (aucun navigateur) ; la version « écran » (avec le ⓘ) est dans prix-unite.js. Les exports (CSV, fichiers) gardent l'unité brute et ne changent pas.
import { formater } from './formats-prix.js';
import { libelleUniteAchat } from '../../os/unites-libelles.js';

// C2 (15/12/2026) : la table des mots des unités vit dans le socle (js/os/unites-libelles.js), une seule table pour les Achats et Devis 0.2.
export { libelleUniteAchat };

export const BULLE_UNITE_NON_LUE = 'Unité non lue sur la facture.';

/** « 10,00 € / unité » (texte seul : phrases, infobulles, courbes). Prix absent : `''`. Unité absente : le prix seul. */
export function prixParUnite(prix, unite) {
  const p = formater(prix, 'prix');
  if (p === '') return '';
  const u = libelleUniteAchat(unite);
  return u ? `${p} / ${u}` : p;
}

