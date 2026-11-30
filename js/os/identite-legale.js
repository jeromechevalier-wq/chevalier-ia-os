// Identité légale de l'espace (30/11/2026, A7 ; décisions de Jérôme du 30/11) : nom officiel de l'entreprise, SIREN et adresse postale, dans Réglages > Mon espace.
// Rangée dans le document PRIVÉ reglages_maison/identite (jamais dans `public`, lu avant la connexion) : lu et écrit par les comptes de la maison seulement,
// chez Jérôme comme dans la maison d'un client (même code partout). Chaque changement est noté dans le journal (même mécanisme que le nom et le logo de l'espace).
// Ce fichier n'importe ni Firebase ni le DOM : il se teste seul. Les bornes sont les mêmes que celles des règles (identiteLegaleValide) : un test les compare au texte des règles.
// La clé de contrôle du SIREN (Luhn) est vérifiée ICI seulement (l'écran) ; les règles vérifient « 9 chiffres ». À factoriser un jour avec le module Achats (controles.js).
import { OUTIL_JOURNAL_IDENTITE, JOURS_COPIE_JOURNAL } from './identite-maison.js';

/** Les six champs du document, toujours tous présents, tous des textes ('' = pas renseigné). */
export const CHAMPS_IDENTITE_LEGALE = Object.freeze(['raison_sociale', 'siren', 'adresse_ligne1', 'adresse_ligne2', 'code_postal', 'ville']);

/** Longueur maximale des champs de texte libre (caractères). SIREN et code postal ont une forme fixe (9 et 5 chiffres). */
export const BORNES_IDENTITE_LEGALE = Object.freeze({ raison_sociale: 120, adresse_ligne1: 120, adresse_ligne2: 120, ville: 80 });
export const CHIFFRES_SIREN = 9;
export const CHIFFRES_CODE_POSTAL = 5;

export const MESSAGES_IDENTITE_LEGALE = Object.freeze({
  sirenLongueur: 'Le SIREN fait 9 chiffres.',
  sirenCle: 'Ce SIREN n’existe pas : vérifie les chiffres.',
  codePostal: 'Le code postal fait 5 chiffres.',
  tropLong: (max) => `Ce texte est trop long : ${max} caractères au plus.`,
  refus: 'Enregistrement refusé : ce compte ne peut pas changer l’identité de cet espace pour le moment. Préviens l’administrateur.',
  panne: 'Ça n’a pas abouti. Vérifie ta connexion internet, puis réessaie : ce que tu as écrit est conservé.',
  indisponible: 'L’identité légale n’est pas encore disponible dans cet espace.',
});

/**
 * La carte « Identité légale » s'affiche-t-elle ? Dans toute maison (celle de Jérôme comprise, décision de Jérôme du 30/11/2026), jamais sur la plateforme des clients
 * (`chezClient`), jamais dans le portail devis (`accueil` null). C'est LA ligne à changer si la carte devait disparaître chez Jérôme.
 */
export function identiteLegaleVisible({ chezClient, accueil } = {}) {
  return !chezClient && !!accueil;
}

/** Clé de Luhn (SIREN) : 9 chiffres exactement ET la somme de contrôle juste. */
export function sirenValide(texte) {
  if (typeof texte !== 'string' || !/^[0-9]{9}$/.test(texte)) return false;
  let somme = 0;
  [...texte].reverse().forEach((c, i) => { let n = Number(c); if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; } somme += n; });
  return somme % 10 === 0;
}

/** Texte rangé : espaces simplifiés (retours à la ligne compris), bords coupés. */
const texteRange = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** Numéro rangé (SIREN, code postal) : sans espaces, points ni tirets. */
const numeroRange = (v) => (typeof v === 'string' ? v.replace(/[\s.-]+/g, '') : '');

/** Le document lu, ramené aux six champs en texte (valeur absente ou qui n'est pas un texte : '' ; document absent : six ''). */
export function rangerIdentiteLegale(brut) {
  return Object.fromEntries(CHAMPS_IDENTITE_LEGALE.map((c) => [c, typeof brut?.[c] === 'string' ? brut[c] : '']));
}

/** Rien n'est renseigné ? (six champs vides) */
export const identiteLegaleVide = (valeurs) => CHAMPS_IDENTITE_LEGALE.every((c) => !valeurs?.[c]);

/**
 * Vérifie et range ce que l'écran a reçu. `saisie` : { raison_sociale, siren, … } (textes bruts).
 * Rend { ok: true, valeurs } (six textes rangés) ou { ok: false, erreurs: { champ: message } } (rien ne doit être écrit).
 */
export function verifierIdentiteLegale(saisie) {
  const valeurs = {};
  const erreurs = {};
  for (const c of CHAMPS_IDENTITE_LEGALE) {
    if (c === 'siren' || c === 'code_postal') { valeurs[c] = numeroRange(saisie?.[c]); continue; }
    valeurs[c] = texteRange(saisie?.[c]);
    if ([...valeurs[c]].length > BORNES_IDENTITE_LEGALE[c]) erreurs[c] = MESSAGES_IDENTITE_LEGALE.tropLong(BORNES_IDENTITE_LEGALE[c]);
  }
  if (valeurs.siren) {
    if (!/^[0-9]{9}$/.test(valeurs.siren)) erreurs.siren = MESSAGES_IDENTITE_LEGALE.sirenLongueur;
    else if (!sirenValide(valeurs.siren)) erreurs.siren = MESSAGES_IDENTITE_LEGALE.sirenCle;
  }
  if (valeurs.code_postal && !/^[0-9]{5}$/.test(valeurs.code_postal)) erreurs.code_postal = MESSAGES_IDENTITE_LEGALE.codePostal;
  return Object.keys(erreurs).length ? { ok: false, erreurs } : { ok: true, valeurs };
}

/**
 * Ce qu'écrit « Enregistrer » dans le MÊME lot (les règles refusent l'écriture sans sa ligne de journal et sa copie) :
 *  - `donnees` : le document ENTIER (six champs + ligne_journal = identifiant de la ligne) ;
 *  - `ligne` : la ligne du journal (qui, quel outil, quels champs) ; `copie` : les six champs d'avant et d'après (jamais ligne_journal).
 * Rend null si rien ne change (aucune écriture, aucune ligne). `avant` : le document lu juste avant (null s'il n'existe pas) ; `valeurs` : six textes rangés ;
 * `acteur` : e-mail du compte ; `idLigne` : identifiant de la nouvelle ligne ; `maintenant` : Date.
 */
export function planIdentiteLegale({ avant, valeurs, acteur, idLigne, maintenant }) {
  const ancien = rangerIdentiteLegale(avant);
  const nouveau = rangerIdentiteLegale(valeurs);
  const champsModifies = CHAMPS_IDENTITE_LEGALE.filter((c) => ancien[c] !== nouveau[c]);
  if (!champsModifies.length) return null;
  return {
    donnees: { ...nouveau, ligne_journal: idLigne },
    ligne: {
      operationId: idLigne, ordre: 1, acteur, jeton: 'ecran', via: 'ecran', outil: OUTIL_JOURNAL_IDENTITE, collection: 'reglages_maison', docId: 'identite',
      action: 'modifier', statut: 'succes', champsModifies, parametresRecus: [],
    },
    copie: {
      operationId: idLigne, collection: 'reglages_maison', docId: 'identite', avant: ancien, apres: nouveau,
      expireAt: new Date(maintenant.getTime() + JOURS_COPIE_JOURNAL * 86_400_000),
    },
  };
}
