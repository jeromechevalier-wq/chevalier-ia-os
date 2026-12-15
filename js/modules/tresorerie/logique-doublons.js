// Module Trésorerie, T2 : les DOUBLONS POSSIBLES (bandeau du tableau et fenêtre « Doublons possibles »). Fonctions pures, sans écran : les textes, les noms des actions et la forme
// de chaque ligne. Aucune règle métier ici : quelles lignes forment une paire, « même société », « montant proche » et ce que fait « relier » sont décidés par le serveur et la base
// (functions/src/base/tresorerie-base.js, migration 101), écrits une seule fois.
import { BULLES, bulleManquante, dateCourte } from './logique.js';
import { eurosTexte } from './logique-fenetres.js';

export const ACTIONS_DOUBLONS = Object.freeze({ lire: 'tresorerie_lire_doublons', relier: 'tresorerie_relier', pasDoublon: 'tresorerie_pas_doublon' });
/** La migration 101 n'est pas encore installée : ce n'est PAS une panne, l'écran n'affiche aucun bandeau. */
export const CODE_DOUBLONS_PAS_INSTALLES = 'doublons_pas_installes';
/** Au-delà, le serveur dit « plus » (il lit une paire de plus que cette borne). */
export const DOUBLONS_MAX = 200;

export const TEXTES_DOUBLONS = Object.freeze({
  titre: 'Doublons possibles',
  voir: 'Voir',
  libelleErreur: 'Doublons possibles',
  bulleErreur: 'La recherche des doublons a échoué. Réessaie dans un instant.',
  relier: 'C’est la même (relier)',
  deuxFactures: 'Ce sont deux factures',
  confirmerTitre: 'C’est la même facture ?',
  confirmer: 'Il restera une seule ligne : la facture des Achats, avec la date de paiement et l’état de la ligne saisie. La ligne saisie ira dans les Retirées.',
  confirmerOk: 'Relier',
  chargement: 'Chargement…',
  aucun: 'Plus aucun doublon possible.',
  plus: 'Seulement les 200 premiers doublons possibles sont montrés : traite-les, les suivants apparaîtront.',
  raison: 'Pourquoi',
  echeance: 'échéance',
  payee: 'payée',
  aPayer: 'à payer',
  sansEcheance: 'sans date de paiement',
  fermer: 'Fermer',
  relie: 'Reliées : il reste une seule ligne.',
  separees: 'Noté : ce sont deux factures.',
});

export const ORIGINES_DOUBLONS = Object.freeze({ achats: 'Reçue par les Achats', saisie: 'Saisie à la main', repetition: 'Dépense qui revient', reprise: 'Reprise du classeur' });
export const RAISONS_DOUBLONS = Object.freeze({ numero: 'même numéro', mois: 'même mois, montant proche' });

/** « 1 doublon possible », « 3 doublons possibles », « 200 et plus doublons possibles » ; rien (null) à zéro. */
export function texteBandeauDoublons(nb, plus = false) {
  if (plus) return `${DOUBLONS_MAX} et plus doublons possibles`;
  if (!Number.isInteger(nb) || nb <= 0) return null;
  return nb === 1 ? '1 doublon possible' : `${nb} doublons possibles`;
}
export const texteOrigine = (origine) => ORIGINES_DOUBLONS[origine] ?? ORIGINES_DOUBLONS.saisie;
export const texteRaison = (raison) => RAISONS_DOUBLONS[raison] ?? RAISONS_DOUBLONS.mois;

/**
 * Une ligne d'une paire, prête à écrire : chaque case est soit un texte, soit `{ manque: bulle }` (l'écran dessine alors « – ⓘ » avec la bulle EXISTANTE du module, aucun texte nouveau).
 * `cote` : { nom, numero, date_piece, montant (centimes), origine, echeance, payee }.
 */
export function casesDeCote(cote) {
  const c = cote ?? {};
  const ligne = { origine: c.origine };
  return {
    origine: texteOrigine(c.origine),
    nom: c.nom ? c.nom : { manque: bulleManquante(ligne, 'nom') },
    numero: c.numero ? c.numero : { manque: bulleManquante(ligne, 'numero') },
    date: c.date_piece ? `du ${dateCourte(c.date_piece)}` : { manque: bulleManquante(ligne, 'date') },
    montant: Number.isInteger(c.montant) ? eurosTexte(Math.abs(c.montant)) : { manque: bulleManquante(ligne, 'montant') },
    echeance: c.payee ? `${TEXTES_DOUBLONS.payee}${c.echeance ? ` le ${dateCourte(c.echeance)}` : ''}`
      : (c.echeance ? `${TEXTES_DOUBLONS.aPayer}, ${TEXTES_DOUBLONS.echeance} ${dateCourte(c.echeance)}` : { manque: BULLES.echeance }),
  };
}

/** L'état du bandeau d'après la réponse (ou l'erreur) de la lecture : 'rien' (aucun bandeau), 'paires' (N), 'erreur' (« – ⓘ »). */
export function etatBandeauDoublons({ reponse = null, erreur = null } = {}) {
  if (erreur) return erreur?.codeServeur === CODE_DOUBLONS_PAS_INSTALLES ? { etat: 'rien' } : { etat: 'erreur' };
  const paires = Array.isArray(reponse?.paires) ? reponse.paires : [];
  const texte = texteBandeauDoublons(paires.length, reponse?.plus === true);
  return texte ? { etat: 'paires', texte, nb: paires.length, plus: reponse?.plus === true } : { etat: 'rien' };
}

/** La clé d'une paire (pour la retirer de la liste après un geste). */
export const clePaire = (p) => `${p?.achats?.ligne_id ?? ''}|${p?.autre?.ligne_id ?? ''}`;
