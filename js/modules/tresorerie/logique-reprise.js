// Module Trésorerie, PR 10 : la logique PURE de la section « Reprise du classeur » des Réglages (aucun DOM, aucun réseau : tests/tresorerie-reprise-ecran.test.js).
// Le fichier de reprise est fabriqué hors de l'application par le programme de lecture du classeur ; l'écran le CHOISIT, le fait vérifier par le serveur (aperçu, rien n'est écrit), puis
// demande de recopier une phrase de confirmation que le SERVEUR a calculée (il la revérifie). Aucune règle métier ici, aucun nom ni montant gardé en dehors de l'écran.
import { eurosTotal } from './logique.js';
import { dateFr as dateFrCommune } from '../../os/formats-communs.js';

export const ACTION_REPRISE_APERCU = 'tresorerie_reprise_apercu';
export const ACTION_REPRISE_LIRE = 'tresorerie_reprise_lire';
export const ACTION_REPRISE_APPLIQUER = 'tresorerie_reprise_appliquer';
export const ACTION_REPRISE_ANNULER = 'tresorerie_reprise_annuler';
export const LIGNES_FICHIER_MAX = 5000;
export const OCTETS_FICHIER_MAX = 6 * 1024 * 1024;

export const TEXTES_REPRISE = Object.freeze({
  titre: 'Reprise du classeur',
  aide: 'Reprendre ici le tableau Excel que tu tiens aujourd’hui. Un programme lit ton classeur sur ton ordinateur et fabrique un fichier de reprise ; tu le choisis ici, l’application le vérifie et te dit ce qu’elle ferait. Rien n’est écrit avant que tu aies recopié la phrase de confirmation, et rien de ce qui existe déjà n’est jamais écrasé.',
  choisir: 'Choisir le fichier de reprise',
  verifier: 'Vérifier',
  aucunFichier: 'Aucun fichier choisi.',
  lecture: 'lecture…',
  reprises: 'Reprises déjà faites',
  aucuneReprise: 'Aucune reprise pour l’instant.',
  reservee: 'Cette section est réservée à la personne qui administre l’espace.',
  illisible: 'Les reprises déjà faites n’ont pas pu être lues. Réessaie dans un instant.',
  titreApercu: 'Vérification avant la reprise',
  rienEcrit: 'Rien n’est encore écrit. Voici ce qui serait fait.',
  phrase: 'Pour reprendre, recopie exactement cette phrase :',
  reprendre: 'Reprendre',
  fermer: 'Fermer',
  annuler: 'Annuler cette reprise',
  titreAnnulation: 'Annuler cette reprise',
  aideAnnulation: 'Les lignes de cette reprise que personne n’a touchées depuis sont retirées (jamais supprimées : « Retirées » les rend). Celles qu’une personne a modifiées restent.',
  raison: 'Pourquoi tu l’annules ?',
  phraseAnnulation: 'Pour annuler, recopie exactement cette phrase :',
  faite: 'Reprise faite.',
  annulee: 'Reprise annulée.',
  fichierIllisible: 'Ce fichier n’est pas un fichier de reprise : refais-le avec le programme de lecture du classeur.',
  nonConnectee: 'La base n’est pas connectée : les reprises déjà faites ne peuvent pas être lues.',
  dateInconnue: 'Date inconnue : cette reprise n’a pas de date dans l’historique.',
  fichierTropGros: 'Ce fichier est trop gros pour une reprise : 5 000 lignes au plus.',
});

const MESSAGES = Object.freeze({
  tresorerie_droit_refuse: TEXTES_REPRISE.reservee,
  non_installe: 'La reprise du classeur n’est pas encore installée dans la base de cette maison.',
  confirmation_obligatoire: 'La phrase n’est pas la bonne : recopie-la exactement.',
  demande_invalide: TEXTES_REPRISE.fichierIllisible,
  reprise_invalide: 'Le fichier de reprise n’est pas valide : refais-le avec le programme de lecture du classeur.',
  reprise_totaux: 'Les totaux du fichier ne sont pas ceux de ses lignes : refais-le.',
  reprise_introuvable: 'Cette reprise est introuvable : recharge la page.',
  raison_obligatoire: 'Dis pourquoi tu annules cette reprise.',
  reprise_acces_base: 'Tu administres l’espace mais tu n’es pas dans la liste des personnes autorisées de la trésorerie : demande à la personne qui gère la base de t’y ajouter.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
});
export const messageReprise = (erreur) => {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : 'La reprise n’a pas pu aboutir. Réessaie dans un instant.';
};
export const reserveeAuTitulaire = (erreur) => erreur?.codeServeur === 'tresorerie_droit_refuse';

/** Le texte d'un fichier choisi → le lot (objet), ou une erreur à phrase française. Le serveur relit TOUT : ici seulement la forme, pour ne pas envoyer n'importe quoi. */
export function lireFichierReprise(texte) {
  let lot;
  try { lot = JSON.parse(texte); } catch { return { erreur: TEXTES_REPRISE.fichierIllisible }; }
  if (lot === null || typeof lot !== 'object' || Array.isArray(lot) || !Array.isArray(lot.lignes) || typeof lot.empreinte !== 'string' || lot.totaux === null || typeof lot.totaux !== 'object') return { erreur: TEXTES_REPRISE.fichierIllisible };
  if (lot.lignes.length < 1) return { erreur: TEXTES_REPRISE.fichierIllisible };
  if (lot.lignes.length > LIGNES_FICHIER_MAX) return { erreur: TEXTES_REPRISE.fichierTropGros };
  return { lot };
}

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
/** L'aperçu rendu par le serveur → des phrases de synthèse (des nombres). Le détail ligne par ligne (société, numéro) est dans `detailsApercu`. */
export function phrasesApercu(rep) {
  const a = rep?.apercu;
  if (!rep || rep.ok !== true || !a) return null;
  const t = a.totaux_nouvelles ?? {};
  const phrases = [
    `${pluriel(a.nouvelles, 'ligne serait reprise', 'lignes seraient reprises')} sur ${pluriel(a.nb, 'ligne', 'lignes')} du fichier.`,
    `À payer : ${eurosTotal(t.a_payer)} · À encaisser : ${eurosTotal(t.a_recevoir)}${t.delegation > 0 ? ` · Délégation : ${eurosTotal(t.delegation)}` : ''}.`,
  ];
  if (t.nb_payees > 0) phrases.push(`${pluriel(t.nb_payees, 'ligne déjà payée', 'lignes déjà payées')} (reprises comme payées, à la date du classeur).`);
  if (a.societes_creees > 0) phrases.push(`${pluriel(a.societes_creees, 'société serait créée', 'sociétés seraient créées')}.`);
  if (a.deja > 0) phrases.push(`${pluriel(a.deja, 'ligne déjà reprise', 'lignes déjà reprises')} : pas touchées (une reprise rejouée ne met rien à jour).`);
  if (a.retirees_annulation > 0) phrases.push(`${pluriel(a.retirees_annulation, 'ligne retirée', 'lignes retirées')} par une annulation : pas recréées.`);
  if (a.retirees_a_la_main > 0) phrases.push(`${pluriel(a.retirees_a_la_main, 'ligne retirée', 'lignes retirées')} par une personne : pas recréées.`);
  if (a.presentes > 0) phrases.push(`${pluriel(a.presentes, 'ligne existe déjà dans le tableau', 'lignes existent déjà dans le tableau')} (même société, même numéro) : pas touchées.`);
  if (a.conflits_sens > 0) phrases.push(`${pluriel(a.conflits_sens, 'ligne n’est pas reprise', 'lignes ne sont pas reprises')} : la fiche de la société dit client ou fournisseur à l’inverse du fichier (${pluriel(a.societes_sens_different, 'société', 'sociétés')}). La fiche n’est pas changée.`);
  return phrases;
}

const NOMS_CHAMPS = { montant: 'montant', echeance: 'échéance', paiement: 'paiement' };
const SENS = { client: 'client', fournisseur: 'fournisseur' };
const quoi = (d) => `${d.societe ?? '–'} · ${d.numero ?? 'sans numéro'}`;
const valeurLisible = (champ, v) => (champ === 'montant' && typeof v === 'string' ? `${v.replace('.', ',')} €` : (champ === 'echeance' && /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? dateFrCommune(v) : (v || 'sans date')));
const AFFICHES_MAX = 20;
/** Ce qui demande un coup d'œil, ligne par ligne : société, numéro et CE QUI DIFFÈRE (jamais un simple nombre). Au plus 20 lignes, puis « … et N autres ». */
export function detailsApercu(rep) {
  const a = rep?.apercu;
  if (!rep || rep.ok !== true || !a) return [];
  const lignes = [];
  for (const d of a.differences ?? []) {
    for (const c of d.champs ?? []) lignes.push(`${quoi(d)} : ${NOMS_CHAMPS[c.champ] ?? c.champ} ${valeurLisible(c.champ, c.base)} dans l’application, ${valeurLisible(c.champ, c.fichier)} dans le fichier (pas changé).`);
  }
  for (const d of a.details ?? []) {
    if (d.genre === 'conflit_sens') lignes.push(`${quoi(d)} : la fiche dit « ${SENS[d.sens_fiche] ?? d.sens_fiche} », le fichier dit « ${SENS[d.sens_fichier] ?? d.sens_fichier} » : ligne non reprise.`);
    else if (d.genre === 'presente') lignes.push(`${quoi(d)} : déjà dans le tableau, pas touchée.`);
    else if (d.genre === 'retiree_annulation') lignes.push(`${quoi(d)} : retirée par une annulation de reprise. Pour la retrouver : « Remettre la ligne » dans les lignes retirées ; la reprise ne la recrée pas.`);
    else if (d.genre === 'retiree_a_la_main') lignes.push(`${quoi(d)} : retirée par une personne, pas recréée. « Remettre la ligne » la rend.`);
  }
  if (lignes.length <= AFFICHES_MAX) return lignes;
  return [...lignes.slice(0, AFFICHES_MAX), `… et ${lignes.length - AFFICHES_MAX} autres.`];
}

/** Vrai si la réponse de l'aperçu est complète. */
export const apercuValide = (rep) => Boolean(rep && rep.ok === true && rep.apercu && typeof rep.phrase_confirmation === 'string' && rep.phrase_confirmation.length > 0
  && Number.isInteger(rep.apercu.nouvelles) && Array.isArray(rep.apercu.differences) && Array.isArray(rep.apercu.details) && rep.apercu.totaux_nouvelles);
/** Vrai si la liste des reprises est complète. */
export const reprisesValides = (rep) => Boolean(rep && rep.ok === true && Array.isArray(rep.reprises));
/** La phrase tapée vaut la phrase du serveur (espaces autour ignorés ; le reste exactement). */
export const phraseTapee = (saisie, phrase) => typeof saisie === 'string' && typeof phrase === 'string' && phrase.length > 0 && saisie.trim() === phrase;

/** Une reprise de la liste → son texte (date, nombre de lignes, état). */
export function libelleReprise(r) {
  const quand = typeof r.quand === 'string' && r.quand ? r.quand.replace(/^(\d{4})-(\d{2})-(\d{2}) /, '$3/$2/$1 à ') : null;
  const tout = r.retirees >= r.nb && r.nb > 0;
  return { quand, nb: pluriel(r.nb, 'ligne', 'lignes'), etat: tout ? 'annulée' : (r.retirees > 0 ? `${pluriel(r.retirees, 'ligne retirée', 'lignes retirées')}` : 'en place'), annulable: !tout };
}
