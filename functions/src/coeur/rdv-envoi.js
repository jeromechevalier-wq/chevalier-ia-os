// Module Rendez-vous : ce que l'écran demande au serveur pour faire PARTIR des SMS (« Envoyer les propositions », « Prévenir de la pluie », « Annuler le rendez-vous » avec SMS).
// Le même code chez Jérôme et chez les clients (`donnees` est déjà cadré sur l'espace : `avecBase` chez un client).
//  - envoyerPropositions : note la demande d'envoi sur le rendez-vous (`envoiDemandeLe`) puis demande « tire maintenant » à coeur/sms-direct.js. Les SMS eux-mêmes sont
//    fabriqués et réservés par la porte (rdv.aEnvoyer) : un seul chemin d'envoi. Si l'envoi n'aboutit pas, la fonction planifiée (toutes les 15 minutes) enverra quand même ;
//  - renvoyerSms         : refait partir UN SMS « abandonné » (3 échecs) vers UN participant, à la demande de la professionnelle (nouveau SMS à la main, mêmes mots, relances inchangées) ;
//  - envoyerSms          : crée un SMS « a_envoyer » par participant avec le texte écrit à la main (normalisé et compté ici, par le serveur), puis demande « tire maintenant ».
//                          Un participant désinscrit (STOP) reçoit un message « bloque » à la place : il ne part JAMAIS, même après « Réautoriser » (une réautorisation n'envoie rien d'ancien) ;
//  - reautoriserNumero   : « Réautoriser » (Réglages > Rendez-vous > Numéros désinscrits) : retire le numéro de la liste des désinscrits et lève le repère STOP de ses fiches. Seule façon de
//                          remettre `desinscrit` à faux (aucune réponse par SMS ne le fait). Ne touche à aucun message et n'exige pas que l'envoi soit branché.
// Rien ne part si l'envoi n'est pas branché pour l'espace (secret CLICKSEND_RDV[_client] : coeur/sms-direct.js) : la demande est refusée AVANT d'écrire quoi que ce soit.
import * as R from '../../partage/rdv.js';
import { ErreurSortieSms } from './sms-direct.js';

export const MESSAGE_RDV_NON_BRANCHE = 'L’envoi des SMS n’est pas encore branché sur cet espace.';
export const TYPES_SMS_MANUEL = Object.freeze(['pluie', 'annulation']);
export const SEGMENTS_MAX_MANUEL = 3;
const T = { rdv: 'rdv_rendezvous', part: 'rdv_participants', msg: 'rdv_messages' };
const MOTIF_ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Erreur « métier » : code stable (invalid-argument, not-found, failed-precondition) et message lisible. */
export class ErreurRdvEnvoi extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ErreurRdvEnvoi';
    this.code = code;
  }
}

/** Le bouton « Envoyer » doit-il être actif ? { branche: true | false }. Ne rend jamais l'adresse ni le secret. */
export async function etatEnvoi({ sortie, espace }) {
  return { branche: (await sortie.brancheRdv(espace)) === true };
}

/**
 * Le solde ClickSend de l'espace, pour le bilan « Prêt à passer en vrai ? » : { branche, solde: <nombre> | null, devise }. Lecture seule, cache de 60 s côté serveur, jamais stocké ;
 * la clé n'en sort jamais. Non branché : { branche: false, solde: null } (jamais d'erreur). Qui a le droit de la demander est contrôlé par la fonction d'appel (compte autorisé, ou éditeur chez un client).
 */
export async function lireSoldeEnvoi({ sortie, espace }) {
  try {
    const r = await sortie.lireSolde(espace);
    return { branche: r?.branche === true, solde: typeof r?.solde === 'number' ? r.solde : null, devise: typeof r?.devise === 'string' ? r.devise : '' };
  } catch { return { branche: false, solde: null, devise: '' }; }
}

async function lireRendezVous(donnees, rendezVousId) {
  if (typeof rendezVousId !== 'string' || !MOTIF_ID.test(rendezVousId)) throw new ErreurRdvEnvoi('invalid-argument', 'Rendez-vous invalide.');
  const rdv = await donnees.document(T.rdv, rendezVousId);
  if (!rdv) throw new ErreurRdvEnvoi('not-found', 'Ce rendez-vous n’existe pas.');
  const participants = await donnees.liste(T.part, { champ: 'rendezVousId', valeur: rendezVousId });
  return { rdv, participants };
}

/** « Tire maintenant » : vrai si le tir a abouti. Une panne n'annule rien (la fonction planifiée enverra) ; « pas branché » est refusé avant. */
async function declencher(sortie, espace, rendezVousId) {
  try {
    const bilan = await sortie.tirerRdv(espace, { rendezVousId });
    // Vrai seulement si le tir est allé au bout sans arrêt, doute ni refus : sinon la demande reste notée et l'écran dit que l'envoi partira dans quelques minutes (jamais « envoyé » à tort).
    return !bilan || (!bilan.arret && !bilan.incertains && !bilan.restants && !bilan.echecs);
  } catch (e) {
    if (e instanceof ErreurSortieSms && e.genre !== 'non_branche') return false;
    throw e;
  }
}

async function exigerBranche(sortie, espace) {
  if ((await sortie.brancheRdv(espace)) !== true) throw new ErreurRdvEnvoi('failed-precondition', MESSAGE_RDV_NON_BRANCHE);
}

/** Envoie les propositions d'un rendez-vous : { ok, declenche }. `ctx.maintenant` : Date. */
export async function envoyerPropositions({ donnees, ctx, espace, sortie, rendezVousId }) {
  await exigerBranche(sortie, espace);
  const { rdv, participants } = await lireRendezVous(donnees, rendezVousId);
  if (!R.estOuvert(rdv)) throw new ErreurRdvEnvoi('failed-precondition', 'Ce rendez-vous n’est plus à envoyer.');
  const verdict = R.validerNouveauRdv({ participants, creneaux: rdv.creneaux, maintenant: ctx.maintenant });
  if (!verdict.ok) throw new ErreurRdvEnvoi('failed-precondition', verdict.erreurs[0]);
  // La demande est notée une minute en arrière : les SMS « créneaux » (dus une minute après la présentation) partent dans le MÊME tir que le premier SMS, sans attendre 15 minutes.
  if (!rdv.envoiDemandeLe) await donnees.appliquer([{ type: 'update', collection: T.rdv, id: rendezVousId, donnees: { envoiDemandeLe: new Date(ctx.maintenant.getTime() - 60_000) } }]);
  return { ok: true, declenche: await declencher(sortie, espace, rendezVousId) };
}

/** Ce participant a-t-il répondu STOP ? Repère de sa fiche OU numéro dans la liste `rdv_parametres/desinscrits` (même contrôle pour la création d'un SMS à la main et pour le renvoi). */
const estBloque = (p, liste) => p.desinscrit === true || (Array.isArray(liste?.numeros) && liste.numeros.includes(p.telephone));

const ESSAIS_RESERVATION = 3;

/**
 * Crée un SMS à la main (pluie ou annulation) pour chaque participant : { ok, nombre, nombreBloques, declenche, caracteres, segments }. `nombre` ne compte pas les désinscrits (STOP), comptés à part dans `nombreBloques`.
 * Deux appels au même instant ne créent qu'une série : les SMS ne sont écrits que si le rendez-vous n'a pas changé depuis sa lecture (`attendus`), et la même écriture le change (`smsManuelLe.<type>`).
 * Le perdant relit tout : il trouve les SMS du gagnant et est refusé par l'anti-doublon. Si le rendez-vous a changé pour une autre raison (réponse reçue, autre type de SMS), la demande aboutit à la relecture.
 */
export async function envoyerSms({ donnees, ctx, espace, sortie, rendezVousId, type, texte }) {
  if (!TYPES_SMS_MANUEL.includes(type)) throw new ErreurRdvEnvoi('invalid-argument', 'Type de SMS inconnu.');
  if (typeof texte !== 'string' || !texte.trim() || texte.length > 1000) throw new ErreurRdvEnvoi('invalid-argument', 'Écris le texte du SMS (1 000 caractères au plus).');
  await exigerBranche(sortie, espace);
  // Le nom de l'entreprise et « STOP » sont toujours présents (ajoutés ici si la professionnelle les a effacés du texte).
  const reglages = await donnees.document('rdv_parametres', 'reglages');
  const sms = R.preparerSms(R.avecMentionStop(texte, reglages ?? {}));
  if (sms.encodage !== 'gsm7') throw new ErreurRdvEnvoi('invalid-argument', 'Ce texte contient un caractère spécial qui ne peut pas être envoyé tel quel : retire-le.');
  if (sms.segments > SEGMENTS_MAX_MANUEL) throw new ErreurRdvEnvoi('invalid-argument', `Ce SMS est trop long (${SEGMENTS_MAX_MANUEL} SMS au plus).`);
  let reserve;
  for (let essai = 1; !reserve; essai += 1) {
    try {
      reserve = await reserverSmsManuel({ donnees, ctx, rendezVousId, type, sms });
    } catch (e) {
      if (e?.name !== 'ErreurConflit') throw e;
      if (essai >= ESSAIS_RESERVATION) throw new ErreurRdvEnvoi('failed-precondition', 'Le rendez-vous vient de changer : réessaie.');
    }
  }
  const { nombre, nombreBloques } = reserve;
  // Tous bloqués : rien à faire partir (le rendez-vous annulé est quand même annulé et archivé ci-dessus).
  return { ok: true, nombre, nombreBloques, declenche: nombre > 0 ? await declencher(sortie, espace, rendezVousId) : false, caracteres: sms.caracteres, segments: sms.segments };
}

/** Un essai de `envoyerSms` : lit, contrôle, puis écrit les SMS et la réservation en un seul lot. Lève ErreurConflit (rien d'écrit) si le rendez-vous a changé entre-temps. */
async function reserverSmsManuel({ donnees, ctx, rendezVousId, type, sms }) {
  const { rdv, participants } = await lireRendezVous(donnees, rendezVousId);
  if (rdv.archive && !rdv.annule) throw new ErreurRdvEnvoi('failed-precondition', 'Ce rendez-vous est archivé.');
  if (!participants.length) throw new ErreurRdvEnvoi('failed-precondition', 'Ce rendez-vous n’a aucun participant.');
  const desinscrits = await donnees.document('rdv_parametres', 'desinscrits');
  // Anti-doublon : un SMS du même type demandé il y a moins de 2 minutes pour ce rendez-vous (deuxième onglet, clic refait après une réponse perdue) n'est pas recréé.
  const recents = (await donnees.liste(T.msg, { champ: 'rendezVousId', valeur: rendezVousId })).filter((m) => m.manuel === true && m.typeMessage === type && ctx.maintenant.getTime() - (m.creeLe?.toMillis?.() ?? new Date(m.creeLe).getTime()) < 120_000);
  if (recents.length) throw new ErreurRdvEnvoi('failed-precondition', 'Ce SMS vient déjà d’être demandé : patiente deux minutes avant de le renvoyer.');
  const suffixe = ctx.maintenant.getTime().toString(36);
  // Le type entre dans l'identifiant et l'échéance : « pluie » et « annulation » demandés à la même milliseconde ne s'écrasent pas.
  // Un désinscrit (STOP) : le message est créé « bloque » (trace visible dans l'historique), il ne part jamais et ne repart pas après « Réautoriser ».
  const ecritures = participants.map((p, i) => ({
    type: 'set', collection: T.msg, id: `man_${rendezVousId}_${type}_${suffixe}_${i + 1}`,
    donnees: {
      rendezVousId, participantId: p.id, tour: rdv.tour ?? 1, sens: 'sortant', manuel: true, typeMessage: type, numero: p.telephone, texte: sms.texte,
      caracteres: sms.caracteres, segments: sms.segments, etatEnvoi: estBloque(p, desinscrits) ? 'bloque' : 'a_envoyer', essais: 0, echeance: `${rendezVousId}:man:${type}:${suffixe}:${p.id}`, creeLe: ctx.maintenant,
      ...(rdv.test === true ? { test: true } : {}),
    },
  }));
  const nombreBloques = participants.filter((p) => estBloque(p, desinscrits)).length;
  const nombre = participants.length - nombreBloques;
  const patch = { smsManuelLe: { ...rdv.smsManuelLe, [type]: ctx.maintenant }, ...(type === 'annulation' ? { annule: true, archive: true } : {}) };
  ecritures.push({ type: 'update', collection: T.rdv, id: rendezVousId, donnees: patch });
  await donnees.appliquer(ecritures, { attendus: [{ collection: T.rdv, id: rendezVousId, avant: rdv }] });
  return { nombre, nombreBloques };
}

const DOUBLE_CLIC_MS = 120_000;
const msDe = (v) => v?.toMillis?.() ?? new Date(v).getTime();
// SMS qui n'ont plus de sens quand le rendez-vous n'est plus ouvert ou que tous les créneaux sont passés (le texte propose des créneaux) : jamais renvoyés alors.
const TYPES_AVEC_CRENEAUX = ['confiance', 'creneaux', 'relance'];

/**
 * Renvoie le SMS « abandonné » d'UN participant (série courante) : { ok, declenche }.
 * Crée un SMS manuel (`manuel: true`, `renvoi: true`) avec le texte exact du SMS abandonné et une échéance neuve `<rdv>:renvoi:<horodatage>:<participant>` : le calendrier des relances ne bouge pas
 * (il lit `:relance<k>:` dans l'échéance). Le SMS repris est le plus récent ; TOUS les SMS abandonnés de ce participant reçoivent `renvoyeLe` (le bouton disparaît, pas de deuxième renvoi ;
 * si le renvoi est abandonné à son tour, il peut l'être à nouveau). Le nouveau SMS a un identifiant fixe (`ren_<ancien>`) et l'écriture exige que l'ancien n'ait pas changé : deux appels
 * simultanés ne créent qu'un SMS.
 * Refus : envoi pas branché, participant d'un autre rendez-vous, participant désinscrit (STOP : aussi la liste `desinscrits`), aucun SMS abandonné, double clic (2 minutes), rendez-vous archivé ou annulé
 * (sauf le SMS d'ANNULATION lui-même), rappel ou confirmation dont le moment est passé (`R.momentPasse`), rendez-vous plus ouvert ou sans créneau à venir pour les SMS de présentation, de créneaux et de relance.
 * Jamais le numéro ni le texte dans la réponse d'erreur. Les SMS « envoyés », « en échec » ou « réservés » ne se renvoient pas ici (la fonction planifiée les reprend seule).
 */
export async function renvoyerSms({ donnees, ctx, espace, sortie, rendezVousId, participantId }) {
  if (typeof participantId !== 'string' || !MOTIF_ID.test(participantId)) throw new ErreurRdvEnvoi('invalid-argument', 'Participant invalide.');
  await exigerBranche(sortie, espace);
  const { rdv, participants } = await lireRendezVous(donnees, rendezVousId);
  const p = participants.find((x) => x.id === participantId);
  if (!p) throw new ErreurRdvEnvoi('not-found', 'Ce participant n’est pas dans ce rendez-vous.');
  const liste = await donnees.document('rdv_parametres', 'desinscrits');
  if (estBloque(p, liste)) throw new ErreurRdvEnvoi('failed-precondition', 'Cette personne a répondu STOP : aucun SMS ne lui est envoyé.');
  const messages = (await donnees.liste(T.msg, { champ: 'rendezVousId', valeur: rendezVousId })).filter((m) => m.participantId === participantId && m.sens !== 'entrant');
  const maintenantMs = ctx.maintenant.getTime();
  if (messages.some((m) => m.renvoi === true && maintenantMs - msDe(m.creeLe) < DOUBLE_CLIC_MS)) throw new ErreurRdvEnvoi('failed-precondition', 'Ce SMS vient déjà d’être renvoyé : patiente deux minutes.');
  const abandonnes = messages.filter((m) => m.etatEnvoi === 'abandonne' && m.typeMessage !== 'alerte' && (m.tour ?? 1) === (rdv.tour ?? 1) && !m.renvoyeLe);
  if (!abandonnes.length) throw new ErreurRdvEnvoi('failed-precondition', 'Aucun SMS abandonné à renvoyer pour cette personne.');
  // Les types qui n'ont plus de sens sont écartés AVANT de prendre le plus récent : l'annulation abandonnée reste renvoyable même si un SMS « créneaux » abandonné est plus récent.
  const aVenir = (rdv.creneaux || []).some((c) => R.enMs(c) > maintenantMs);
  const sens = (m) => {
    if (m.typeMessage !== 'annulation' && (rdv.annule || rdv.archive)) return 'Ce rendez-vous est annulé ou archivé : rien n’est renvoyé.';
    if (TYPES_AVEC_CRENEAUX.includes(m.typeMessage ?? 'creneaux')) {
      if (!R.estOuvert(rdv)) return 'Ce rendez-vous n’est plus ouvert : ce SMS n’a plus de sens.';
      if (!aVenir) return 'Tous les créneaux sont passés : ce SMS n’a plus de sens.';
    }
    if (R.momentPasse(m, rdv, maintenantMs)) return 'Le moment de ce SMS est passé : il n’a plus de sens.';
    return null;
  };
  const renvoyables = abandonnes.filter((m) => !sens(m));
  if (!renvoyables.length) throw new ErreurRdvEnvoi('failed-precondition', sens(abandonnes[0]));
  const source = [...renvoyables].sort((a, b) => (msDe(b.envoyeLe ?? b.creeLe) || 0) - (msDe(a.envoyeLe ?? a.creeLe) || 0))[0];
  if (typeof source.texte !== 'string' || !source.texte.trim() || !p.telephone || `ren_${source.id}`.length > 100) throw new ErreurRdvEnvoi('failed-precondition', 'Ce SMS ne peut pas être renvoyé tel quel.');
  const suffixe = maintenantMs.toString(36);
  try {
    await donnees.appliquer([
      {
        type: 'set', collection: T.msg, id: `ren_${source.id}`,
        donnees: {
          rendezVousId, participantId, tour: rdv.tour ?? 1, sens: 'sortant', manuel: true, renvoi: true, renvoiDe: source.id, typeMessage: source.typeMessage ?? 'creneaux', numero: p.telephone, texte: source.texte,
          caracteres: source.caracteres, segments: source.segments, etatEnvoi: 'a_envoyer', essais: 0, echeance: `${rendezVousId}:renvoi:${suffixe}:${participantId}`, creeLe: ctx.maintenant,
          ...(rdv.test === true ? { test: true } : {}),
        },
      },
      ...abandonnes.map((m) => ({ type: 'update', collection: T.msg, id: m.id, donnees: { renvoyeLe: ctx.maintenant } })),
    ], { attendus: [{ collection: T.msg, id: source.id, avant: source }] });
  } catch (e) {
    if (e?.name === 'ErreurConflit') throw new ErreurRdvEnvoi('failed-precondition', 'Ce SMS vient déjà d’être renvoyé.');
    throw e;
  }
  return { ok: true, declenche: await declencher(sortie, espace, rendezVousId) };
}

/**
 * « Réautoriser » : { ok, reautorise } pour UN numéro (entrée : le numéro seul, aucun rendez-vous). Le numéro est normalisé (R.normaliserTelephone).
 *  (a) il est retiré de `rdv_parametres/desinscrits` (le document lu est dans `attendus` : si un STOP arrive en même temps, la demande échoue proprement « réessaie ») ;
 *  (b) chaque fiche `rdv_participants` de ce numéro portant le repère STOP : `desinscrit` à faux ; si sa réponse était « incomprise » (le STOP lui-même), elle revient à « en attente » (jamais une réponse
 *      saisie à la main) ;
 *  (c) l'état de chaque rendez-vous OUVERT touché est recalculé dans le même lot ;
 *  (d) AUCUN message n'est touché : un SMS « bloque » ne repart jamais, les prochains SMS dus partent normalement au prochain tir.
 * Deux demandes simultanées sont sans danger : la seconde ne trouve plus rien à faire (ou refuse « réessaie »). Ne lit ni n'exige l'envoi branché. Jamais le numéro dans une erreur.
 */
export async function reautoriserNumero({ donnees, numero }) {
  const tel = R.normaliserTelephone(numero);
  if (typeof numero !== 'string' || !tel.ok) throw new ErreurRdvEnvoi('invalid-argument', 'Numéro invalide.');
  const liste = await donnees.document('rdv_parametres', 'desinscrits');
  const numeros = Array.isArray(liste?.numeros) ? liste.numeros : [];
  const dansLaListe = numeros.includes(tel.telephone);
  const fiches = (await donnees.liste(T.part, { champ: 'telephone', valeur: tel.telephone })).filter((p) => p.desinscrit === true);
  const ecritures = [];
  if (dansLaListe) ecritures.push({ type: 'update', collection: 'rdv_parametres', id: 'desinscrits', donnees: { numeros: numeros.filter((n) => n !== tel.telephone) } });
  const patchs = new Map();
  for (const p of fiches) {
    const patch = { desinscrit: false, ...(p.etatReponse === 'incomprise' ? { etatReponse: 'attente', reponse: '', creneauxOk: [] } : {}) };
    patchs.set(p.id, patch);
    ecritures.push({ type: 'update', collection: T.part, id: p.id, donnees: patch });
  }
  for (const rendezVousId of new Set(fiches.map((p) => p.rendezVousId))) {
    const rdv = await donnees.document(T.rdv, rendezVousId);
    if (!rdv || !R.estOuvert(rdv)) continue;
    const apres = (await donnees.liste(T.part, { champ: 'rendezVousId', valeur: rendezVousId })).map((p) => (patchs.has(p.id) ? { ...p, ...patchs.get(p.id) } : p));
    const etat = R.etatCalcule(rdv, apres);
    if (etat !== (rdv.etat || 'en_attente')) ecritures.push({ type: 'update', collection: T.rdv, id: rendezVousId, donnees: { etat } });
  }
  if (!ecritures.length) return { ok: true, reautorise: false };
  try {
    await donnees.appliquer(ecritures, { attendus: [{ collection: 'rdv_parametres', id: 'desinscrits', avant: liste }] });
  } catch (e) {
    if (e?.name === 'ErreurConflit') throw new ErreurRdvEnvoi('failed-precondition', 'La liste vient de changer : réessaie.');
    throw e;
  }
  return { ok: true, reautorise: true };
}
