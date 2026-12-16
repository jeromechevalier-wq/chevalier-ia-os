// Module Trésorerie, PR 9 : la logique PURE de la section « E-mail hebdomadaire » des Réglages (aucun DOM, aucun réseau : tests/tresorerie-courriel-logique.test.js).
// Le contenu de l'e-mail (phrases, montants) est écrit par le serveur ; ici : les actions, les mots de l'écran et l'état des réglages (jamais une adresse ni un secret).
import { MESSAGES_ERREUR } from './logique.js';

export const ACTION_LIRE_COURRIEL = 'tresorerie_lire_courriel';
export const ACTION_APERCU_COURRIEL = 'tresorerie_apercu_courriel';
const JOURS = Object.freeze(['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']);

export const TEXTES_COURRIEL = Object.freeze({
  titre: 'E-mail hebdomadaire',
  aide: 'Chaque semaine, un e-mail récapitule ce qui est en retard, ce qui est à payer et à encaisser, et le solde à venir. Le classeur Excel de la trésorerie y est joint. Il contient les salaires : il part seulement aux personnes autorisées à voir la trésorerie.',
  lecture: 'lecture…',
  aucuneAdresse: 'Aucun e-mail hebdomadaire ne part : aucune adresse n’est réglée.',
  aucuneAdresseInfo: 'Les adresses qui reçoivent l’e-mail sont réglées par la personne qui administre l’espace. Seules les personnes autorisées à voir la trésorerie peuvent en faire partie.',
  nonBranche: 'L’envoi n’est pas encore branché.',
  nonBrancheInfo: 'L’e-mail ne partira pas tant que la boîte qui l’envoie n’est pas reliée. Les adresses sont déjà réglées.',
  illisible: 'Les réglages de l’e-mail n’ont pas pu être lus. Réessaie dans un instant.',
  refusees: 'Une ou plusieurs adresses réglées ne sont pas autorisées à voir la trésorerie : elles ne reçoivent rien.',
  apercu: 'Voir l’aperçu',
  apercuTitre: 'Aperçu de l’e-mail hebdomadaire',
  apercuAide: 'Voici ce qui partirait maintenant. Rien n’est envoyé.',
  apercuErreur: 'L’aperçu n’a pas pu être préparé. Réessaie dans un instant.',
  fermer: 'Fermer',
  pasDeSolde: 'Aucun solde tapé',
});

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const heureTexte = (h) => `${h} h`;

/**
 * Ce que dit la section d'après la réponse de `tresorerie_lire_courriel`. `nonLue` : « – ⓘ » avec la raison. `branche` : prêt (la phrase « chaque lundi vers 7 h, à N personnes ») ;
 * sinon la phrase qui explique pourquoi rien ne part (aucune adresse, envoi pas branché), avec son ⓘ. Jamais une adresse.
 */
export function etatCourriel(rep) {
  if (!rep || rep.ok !== true || !Number.isInteger(rep.destinataires)) return { nonLue: true };
  const copie = Number.isInteger(rep.copie) ? rep.copie : 0;
  const refusees = Number.isInteger(rep.refusees) && rep.refusees > 0;
  const quand = `${JOURS[rep.jour] ?? JOURS[1]} vers ${heureTexte(Number.isInteger(rep.heure) ? rep.heure : 7)}`;
  if (rep.destinataires === 0) return { nonLue: false, pret: false, phrase: TEXTES_COURRIEL.aucuneAdresse, bulle: TEXTES_COURRIEL.aucuneAdresseInfo, refusees };
  const base = `Chaque ${quand}, à ${pluriel(rep.destinataires, 'personne', 'personnes')}${copie > 0 ? `, plus ${pluriel(copie, 'personne', 'personnes')} en copie` : ''}.`;
  if (rep.envoi_branche !== true) return { nonLue: false, pret: false, phrase: `${base} ${TEXTES_COURRIEL.nonBranche}`, bulle: TEXTES_COURRIEL.nonBrancheInfo, refusees };
  return { nonLue: false, pret: true, phrase: base, bulle: null, refusees };
}

export const MESSAGES_COURRIEL = Object.freeze({ ...MESSAGES_ERREUR });
export function messageApercu(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  return code === 'tresorerie_droit_refuse' && Object.hasOwn(MESSAGES_COURRIEL, code) ? MESSAGES_COURRIEL[code] : TEXTES_COURRIEL.apercuErreur;
}

/** Vrai si la réponse de l'aperçu est complète (rubriques et solde). */
export const apercuValide = (rep) => Boolean(rep && rep.ok === true && Array.isArray(rep.rubriques) && rep.solde && Array.isArray(rep.solde.phrases));
