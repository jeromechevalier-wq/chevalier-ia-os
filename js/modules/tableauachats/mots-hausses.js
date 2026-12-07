// « Prix et hausses » garde les mots d'avant (décision du propriétaire du 07/12/2026 : cet écran ne change pas, il sera simplifié plus tard) alors que le reste des Achats dit
// « En négociation » et « Terminé » (achatscommun/negociations.js). TOUS les anciens mots que cet écran emprunte au code commun sont écrits ici, et seulement ici : la règle d'état
// reste celle du code commun.
import { MOTS_ETATS as MOTS_COMMUNS, CLASSES_ETATS as CLASSES_COMMUNES, etatLigne as etatLigneCommune, detailEtats as detailEtatsCommun } from '../achatscommun/etat-articles.js';
import { pastilleEtat } from '../achatscommun/a-negocier.js';

const TERMINEE = 'Négociation terminée';
const PLURIEL = 'négociations terminées';
export const MOTS_ETATS = Object.freeze({ ...MOTS_COMMUNS, en_discussion: 'En discussion', accord: TERMINEE, refusee: TERMINEE });
export const CLASSES_ETATS = Object.freeze({ ...CLASSES_COMMUNES, refusee: 'ta-hausse-negocier' });
export const etatLigne = (ids, hausses, negociations) => etatLigneCommune(ids, hausses, negociations, { mots: MOTS_ETATS, classes: CLASSES_ETATS, motPluriel: PLURIEL });
export const detailEtats = (comptes) => detailEtatsCommun(comptes, MOTS_ETATS, PLURIEL);

/** La pastille d'une carte : l'état suivi de son détail, comme avant (« En discussion · contacté par toi le 05/12 », « Négociation terminée · Négocié à … »). */
export function libelleCarte(d, moi, factureId, options) {
  const p = pastilleEtat(d, moi, factureId, options);
  const mot = d.etat === 'en_discussion' ? MOTS_ETATS.en_discussion : d.etat === 'accord' || d.etat === 'refusee' || d.etat === 'terminee' ? TERMINEE : p.libelle;
  return p.detail ? `${mot} · ${p.detail}` : mot;
}
