// Bon de livraison saisi à la main (migration 233, spec « bon saisi à la main ») : ce qui fait de la fenêtre de saisie commune (saisie-main.js) celle d'UN BON. Aucun réseau.
// Les montants, l'agence et la fenêtre sont ceux de la facture saisie à la main (saisie-main-logique.js) : rien n'est recopié. Les règles sont celles du serveur
// (functions/src/base/achats-base.js, `saisir_bon_main`) : la base revérifie tout, ici on évite seulement un appel perdu d'avance.
import { PHRASES_SERVEUR, lireMontant } from './saisie-main-logique.js';

/** Phrases recopiées de REFUS_SAISIE_BON (serveur) ; verrou : tests/achatsfactures-saisie-bon.test.js les compare au fichier du serveur. */
export const PHRASES_BON = Object.freeze({
  numero_invalide: 'Écris le numéro du bon de livraison : au moins un chiffre, 80 caractères au plus.',
  date_obligatoire: 'La date du bon est obligatoire.',
});

/** Le numéro tel qu'envoyé : espaces du bord retirés, espaces répétés réduits (comme la base). */
export const numeroPropre = (texte) => String(texte ?? '').replace(/\s+/g, ' ').trim();
/** Un numéro de bon acceptable : au moins un chiffre, 80 caractères au plus, aucun caractère de commande (la base refait le contrôle avec sa clé). */
// eslint-disable-next-line no-control-regex
export const numeroValable = (texte) => { const n = numeroPropre(texte); return n.length >= 1 && n.length <= 80 && /\d/.test(n) && !/[\x00-\x1f\x7f]/.test(String(texte ?? '').replace(/\s/g, ' ')); };

/**
 * Ce que dit la saisie d'un bon. `v` : { fournisseurId, numero, date, ttc, ht, chantierId, agenceId, agenceObligatoire }.
 * Rend { erreurs: { numero, ttc, ht }, htManquant: false, complet }. Les deux montants sont facultatifs ; le HT n'est jamais exigé (un bon ne compte dans aucun chiffre).
 */
export function examinerBon(v) {
  const ttc = lireMontant(v.ttc);
  const ht = lireMontant(v.ht);
  const numero = numeroPropre(v.numero);
  const erreurNumero = numero && !numeroValable(v.numero) ? PHRASES_BON.numero_invalide : null;
  const erreurTtc = !ttc.vide && !(ttc.nombre > 0) ? PHRASES_SERVEUR.montant_invalide : null;
  let erreurHt = null;
  if (!ht.vide && !(ht.nombre >= 0)) erreurHt = PHRASES_SERVEUR.montant_ht_invalide;
  else if (ttc.nombre > 0 && ht.nombre > ttc.nombre) erreurHt = PHRASES_SERVEUR.montant_ht_superieur_ttc;
  const complet = !!v.fournisseurId && numeroValable(v.numero) && !!v.date && !erreurTtc && !erreurHt && !(v.agenceObligatoire && !v.agenceId);
  return { erreurs: { numero: erreurNumero, ttc: erreurTtc, ht: erreurHt }, htManquant: false, complet };
}

/** Le corps de `saisir_bon_main` : les montants en nombres, les facultatives ABSENTES quand elles sont vides (le serveur refuse toute clé en plus). */
export function corpsBon(v) {
  const ht = lireMontant(v.ht);
  const ttc = lireMontant(v.ttc);
  return {
    fournisseur_id: v.fournisseurId,
    numero: numeroPropre(v.numero),
    date_bon: v.date,
    ...(v.agenceId ? { agence_id: v.agenceId } : {}),
    ...(v.chantierId ? { chantier_id: v.chantierId } : {}),
    ...(ht.nombre === undefined ? {} : { montant_ht: ht.nombre }),
    ...(ttc.nombre === undefined ? {} : { montant_ttc: ttc.nombre }),
  };
}

/** Le gabarit du bon pour la fenêtre commune (voir GABARIT_FACTURE). */
export const GABARIT_BON = Object.freeze({
  piece: 'bon', titre: 'Ajouter un bon de livraison', libelleDate: 'Date du bon', phraseDate: PHRASES_BON.date_obligatoire,
  numero: true, libelleNumero: 'Numéro du bon', ttcObligatoire: false, htAvecChantier: false,
  ordre: Object.freeze(['fournisseur', 'numero', 'agence', 'date', 'chantier', 'ttc', 'ht']),
  examiner: examinerBon, corps: corpsBon, enregistrer: (donnees, corps) => donnees.saisirBonMain(corps),
});

export const MESSAGE_BON_ENREGISTRE = 'Bon de livraison enregistré : il sera proposé sur la facture qui cite ce numéro.';
export const MESSAGE_BON_DOUBLON = 'Un bon du même fournisseur porte déjà ce numéro : vérifie que ce n’est pas un doublon.';
export const MESSAGE_BON_ANNULE = 'Bon de livraison supprimé.';
export const MESSAGE_BON_PAS_ICI = 'La saisie d’un bon de livraison à la main n’est pas disponible sur cette base.';

/** Le message de fin d'une saisie de bon. */
export const messageBon = (reponse) => [MESSAGE_BON_ENREGISTRE, reponse?.avertissements?.includes('doublon_probable') ? MESSAGE_BON_DOUBLON : null].filter(Boolean).join(' ');
