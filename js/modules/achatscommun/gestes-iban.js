// Code partagé des modules Achats (PR A15-2, 29/11/2026) : LES gestes IBAN de l'écran, communs à l'écran Fournisseurs et à la fiche fournisseur du volet Factures
// (décision A20 du 28/11/2026 : grand socle commun). Mots du lexique IBAN de docs/consignes-ui.md : on garde le mot IBAN, on n'invente pas de mots.
// Règles pures (aucun réseau, aucun écran) : ce qui est permis, les textes, les corps envoyés. L'envoi passe par les actions métier (js/os/actions-metier.js) :
//  - base de la porte (Cloud SQL) : « L'IBAN est exact » → iban_exact, « L'IBAN est faux » → iban_faux, « Le fournisseur a changé d'IBAN » → iban_change (route /action) ;
//  - base Supabase (la maison de Jérôme) : les webhooks d'avant, corps INCHANGÉS (son n8n refuse tout champ en plus) ; « L'IBAN est faux » retire la vérification active avec le
//    motif « IBAN faux : … » (sa base n'a pas la table des IBAN faux) ; un IBAN jamais vérifié ne peut pas y être déclaré faux (bouton grisé).
// « L'IBAN est faux » n'envoie AUCUN e-mail (décision du 28/11/2026).
import { ibanValide, normaliserIban } from '../achatsfactures/controles.js';

/** La phrase du cadenas de l'IBAN : la même que la base (migration 019, clé iban_lexique du mode d'emploi). */
export const PHRASE_IBAN = 'L\'IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J\'ai vérifié / J\'ai appelé » (L\'IBAN est exact, L\'IBAN est faux, Le fournisseur a changé d\'IBAN).';

export const LIBELLE_FENETRE = 'J’ai vérifié / J’ai appelé';
export const LIBELLE_EXACT = 'L’IBAN est exact';
export const LIBELLE_FAUX = 'L’IBAN est faux';
export const LIBELLE_CHANGE = 'Le fournisseur a changé d’IBAN';
export const QUESTION_EXACT = 'Qui as-tu appelé, et à quel numéro ?';
export const QUESTION_FAUX = 'Pourquoi cet IBAN est-il faux ?';

export const REPONSE_MIN = 3;
export const REPONSE_MAX = 500;

/** Début du motif écrit avec le retrait d'une vérification : c'est lui qui dit, chez Supabase (sans colonne de type), « ancien IBAN » ou « IBAN faux » (controles.js, typeRetrait). */
export const PREFIXE_CHANGEMENT = 'Le fournisseur a changé d’IBAN : ';
export const PREFIXE_FAUX = 'IBAN faux : ';
/** Longueur au plus de la raison recopiée devant une réponse (relecture Fable PR 808) : il reste toujours au moins 300 caractères pour répondre. */
export const RAISON_PREFIXE_MAX = 120;
const raisonCourte = (raison) => { const t = String(raison ?? '').trim() || 'raison non dite'; return t.length > RAISON_PREFIXE_MAX ? `${t.slice(0, RAISON_PREFIXE_MAX - 1).trimEnd()}…` : t; };
/** Une réponse donnée pour un IBAN suspect garde la raison de l'alerte devant (coupée à 120 caractères) : le journal dit pourquoi l'IBAN a été vérifié malgré tout. */
export const prefixeSuspect = (raison) => `IBAN suspect (${raisonCourte(raison)}) : `;

// Raisons d'un bouton grisé : les mêmes phrases que la porte (functions/src/base/achats-base.js, MESSAGES_IBAN) quand elle a la même raison.
export const RAISON_DEJA_FAUX = 'Cet IBAN a été déclaré faux : il ne peut pas être vérifié.';
export const RAISON_INVALIDE = 'Cet IBAN n\'est pas valide (il a peut-être été mal lu).';
export const RAISON_AILLEURS = 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose.';
/** Aucune facture utilisable, IBAN ni saisi ni vu sur une facture refusée connue de ce fournisseur (ou base Supabase : A78 n'y existe pas). */
export const RAISON_SANS_FACTURE = 'Une facture refusée ne sert pas à vérifier un IBAN.';
/**
 * A71 (033) : un IBAN déjà vérifié pour un autre fournisseur, sans facture de CE fournisseur qui le porte (IBAN saisi à la main, par exemple) : la base refuse
 * de le vérifier, même avec l'avertissement. La phrase dit pourquoi ; la même que la porte (achats-base.js, MESSAGE_AILLEURS_SANS_FACTURE).
 */
export const RAISON_AILLEURS_SANS_FACTURE = 'Cet IBAN est déjà vérifié pour un autre fournisseur, et aucune facture de ce fournisseur ne le porte : il ne peut pas être vérifié ici. Appelle le fournisseur sur un numéro que tu connais déjà ; l’IBAN se vérifiera depuis une facture de ce fournisseur qui le porte.';
export const RAISON_FACTURES_NON_LUES = 'Les factures de ce fournisseur n’ont pas pu être lues : rouvre la fiche pour réessayer.';
export const RAISON_DEJA_VERIFIE = 'Cet IBAN est déjà vérifié.';
export const RAISON_SUPABASE = 'Pas encore possible avec cette base.';
// A31 (demande de Jérôme du 29/11/2026) : un IBAN suspect garde ses DEUX boutons. « L'IBAN est exact » montre d'abord un avertissement adapté à la raison,
// avec « Annuler » (rien n'est écrit) et « Confirmer » ; la porte reçoit alors `malgre_alerte: true` (migration 024). Mots du lexique IBAN : jamais « confirmer »
// dans une phrase qui parle d'IBAN (test I8) ; « Confirmer » reste le seul mot du bouton, comme le demande A31.
export const AVERTISSEMENT_AILLEURS = 'Cet IBAN est déjà vérifié pour un autre fournisseur : as-tu appelé le fournisseur pour en être sûr ?';
/** A71 (033) : un IBAN saisi à la main, déclaré faux pour un autre fournisseur (raison « faux_ailleurs » écrite par la base). */
export const AVERTISSEMENT_FAUX_AILLEURS = 'Cet IBAN a été déclaré faux pour un autre fournisseur : as-tu appelé le fournisseur pour en être sûr ?';
export const AVERTISSEMENT_CLE = 'La clé de contrôle de cet IBAN ne correspond pas : il a peut-être été mal lu. As-tu appelé le fournisseur pour en être sûr ?';
/** A78 (037, texte de Jérôme du 30/11/2026) : un IBAN vu seulement sur une facture refusée de ce fournisseur (code « facture_refusee » ; la base trouve la facture). */
export const AVERTISSEMENT_FACTURE_REFUSEE = 'Cet IBAN vient seulement d’une facture refusée. Tu l’as vérifié par téléphone auprès du fournisseur ?';
/**
 * A78 (décision de Jérôme du 30/11/2026) : IBAN vu seulement sur une facture refusée ET déjà vérifié pour un autre fournisseur : une SECONDE confirmation, après
 * les avertissements, avec le nom des deux fournisseurs (`ailleurs` : celui pour qui l'IBAN est vérifié ; `ici` : celui de la fiche). Code « verifie_ailleurs ».
 */
export const confirmationAilleurs = (ailleurs, ici) =>
  `Cet IBAN est déjà vérifié pour ${String(ailleurs ?? '').trim() || 'un autre fournisseur'}. Tu as vérifié par téléphone que ${String(ici ?? '').trim() || 'ce fournisseur'} utilise bien ce compte ?`;
/**
 * A78 : le nom du (des) fournisseur(s) pour qui cet IBAN est vérifié (vérification ACTIVE d'un AUTRE SIREN), ou null. `nomDe(c)` : le nom de la vérification `c`
 * (par défaut sa clé `nom`, que l'écran Fournisseurs ajoute à la lecture). Plusieurs : séparés par « et ».
 */
export function nomVerifieAilleurs(iban, siren, verifications, nomDe = (c) => c?.nom) {
  const i = normaliserIban(iban);
  const noms = [...new Set((verifications ?? []).filter((c) => c && !c.revoque_le && c.siren !== siren && normaliserIban(c.iban) === i)
    .map((c) => String(nomDe(c) ?? '').trim()).filter(Boolean))];
  return noms.length ? noms.join(' et ') : null;
}
export const LIBELLE_ANNULER_AVERTISSEMENT = 'Annuler';
export const LIBELLE_CONFIRMER_AVERTISSEMENT = 'Confirmer';
/** Format qu'un IBAN doit avoir pour être gardé par la base, même avec une clé fausse (contraintes ibans_confirmes_iban_format et ibans_faux_iban_format de 024). */
export const formatIbanPossible = (iban) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(normaliserIban(iban) ?? '');
// Messages courts après un geste (mots du lexique IBAN), les mêmes sur l'écran Fournisseurs et dans la fiche du volet.
export const MESSAGE_VERIFIE = 'IBAN vérifié';
export const MESSAGE_DEJA_VERIFIE = 'Cet IBAN était déjà vérifié';
export const MESSAGE_FAUX = 'IBAN faux : c’est noté';
/**
 * A52 : combien d'AUTRES IBAN de ce fournisseur deviendront suspects si cet IBAN devient vérifié. Règle `autre_iban_verifie` de etatIban (controles.js) :
 * dès qu'un IBAN du SIREN est vérifié, ses IBAN encore « à vérifier » passent « suspect » (les autres états ne bougent pas : faux, ancien, vérifié, déjà suspect).
 * `lignes` : les IBAN déjà chargés du fournisseur (même SIREN ; une ligne sans `siren` est celle du fournisseur). Sans SIREN, la règle ne joue pas : 0.
 */
export function nombreNouveauxSuspects(siren, iban, lignes) {
  if (!siren) return 0;
  const moi = normaliserIban(iban);
  return new Set((lignes ?? []).filter((x) => x && x.etat === 'a_verifier' && (x.siren ?? siren) === siren && normaliserIban(x.iban) !== moi).map((x) => normaliserIban(x.iban))).size;
}
/** La phrase dite avant « L'IBAN est exact » (null quand aucun autre IBAN ne change). */
export const phraseNouveauxSuspects = (n) => (n > 1 ? `Ses ${n} autres IBAN deviendront suspects` : n === 1 ? 'Son autre IBAN deviendra suspect' : null);
/**
 * La cible de la fenêtre et des gestes : le fournisseur (`fournisseurId` ou `id`, nom, SIREN, ses `ibans` déjà chargés) et UNE ligne d'IBAN (iban, etat, code, raison, factureId,
 * verificationId). A78 : `surRefusee` (vu seulement sur une facture refusée de ce fournisseur), `fauxAilleurs` (déclaré faux pour un autre SIREN), `nomAilleurs`
 * (le nom du fournisseur pour qui il est déjà vérifié, ou null).
 */
export const cibleIban = (fo, l) => ({
  fournisseurId: fo.fournisseurId ?? fo.id, nom: fo.nom, siren: fo.siren ?? null, iban: l.iban, etat: { etat: l.etat, code: l.code, raison: l.raison },
  factureId: l.factureId ?? null, verificationId: l.verificationId ?? null, facturesLues: l.facturesLues !== false, saisi: l.saisi === true,
  surRefusee: l.surRefusee === true, fauxAilleurs: l.fauxAilleurs === true, nomAilleurs: l.nomAilleurs ?? null,
  nouveauxSuspects: nombreNouveauxSuspects(fo.siren ?? null, l.iban, fo.ibans),
});
/** Le message court après la fenêtre « J'ai vérifié / J'ai appelé » (`r` : ce qu'elle rend après un succès). */
export const messageApres = (r) => (r?.geste === 'exact' ? (r.resultat?.existait ? MESSAGE_DEJA_VERIFIE : MESSAGE_VERIFIE) : MESSAGE_FAUX);

/** États « à vérifier » : ceux qui demandent un appel (compteur, bouton de la fiche). */
export const ETATS_A_VERIFIER = Object.freeze(['suspect', 'a_verifier']);
export const aVerifier = (etat) => ETATS_A_VERIFIER.includes(etat);
/** États pour lesquels le bouton « J'ai vérifié / J'ai appelé » est montré : un IBAN vérifié aussi, pour pouvoir le déclarer faux (relecture Fable PR 808).
 *  11/12/2026 : un IBAN connu par l'historique aussi (une personne peut le vérifier ou le déclarer faux : sa décision l'emporte toujours sur la règle). */
export const ETATS_AVEC_BOUTON = Object.freeze(['suspect', 'a_verifier', 'connu', 'verifie']);
export const avecBouton = (etat) => ETATS_AVEC_BOUTON.includes(etat);

/** Réponse obligatoire : de 3 à `max` caractères après les espaces du bord. */
export const reponseValide = (brut, max = REPONSE_MAX) => { const t = String(brut ?? '').trim(); return t.length >= REPONSE_MIN && t.length <= max; };

/** Le texte nettoyé, ou le message français (rien n'est envoyé). `quoi` : la question posée. */
export function texteReponse(brut, quoi, max = REPONSE_MAX) {
  const t = String(brut ?? '').trim();
  if (t.length < REPONSE_MIN) throw new Error(`${quoi} : écris au moins ${REPONSE_MIN} caractères.`);
  if (t.length > max) throw new Error(`${quoi} : ${max} caractères au plus.`);
  return t;
}

/**
 * Une « cible » : l'IBAN d'un fournisseur sur lequel porte la fenêtre.
 * { fournisseurId, nom, siren, iban, etat: { etat, code, raison } (etatIban), factureId (facture non refusée qui le porte, ou null), verificationId (vérification ACTIVE, ou null) }.
 * Rend { exact: { ok, raison, avertissements?, alertes?, confirmationForte? }, faux: { ok, raison } } (avertissements : seulement s'il y en a) : jamais un bouton voué au refus de la base.
 * A31 : un IBAN suspect parce que sa clé est fausse, ou parce qu'il est déjà vérifié pour un autre fournisseur, garde ses deux boutons ; « L'IBAN est exact »
 * porte alors ses avertissements (la fenêtre les montre et attend « Confirmer » avant la question). Chez Supabase (corps du webhook inchangé, sans drapeau),
 * ces deux cas restent grisés. Un IBAN au format impossible (que la base ne peut pas garder) reste grisé.
 * A78 (037) : un IBAN vu seulement sur une facture refusée de ce fournisseur (`surRefusee`, ni facture utilisable, ni saisi, factures lues, pas Supabase) devient
 * vérifiable : avertissement « facture refusée » EN DERNIER (code facture_refusee) ; déclaré faux pour un autre SIREN (`fauxAilleurs`) : en plus l'avertissement
 * « faux_ailleurs » (la base l'exige sur ce chemin) ; déjà vérifié pour un autre fournisseur (décision de Jérôme du 30/11/2026) : PAS bloqué, une seconde
 * confirmation `confirmationForte` (nom des deux fournisseurs) après les avertissements, code verifie_ailleurs. `alertes` : TOUS les codes acceptés (raisons_alerte).
 */
export function possibilites(cible, { supabase = false } = {}) {
  const etat = cible?.etat?.etat;
  const valide = ibanValide(cible?.iban);
  const possible = valide || formatIbanPossible(cible?.iban);
  const refusee = !supabase && !cible?.factureId && !cible?.saisi && cible?.surRefusee === true && cible?.facturesLues !== false; // A78
  const avertissements = [];
  const alertes = []; // les codes acceptés, dans l'ordre verifie_ailleurs, faux_ailleurs, cle_fausse, facture_refusee (envoyés à la porte : raisons_alerte)
  let confirmationForte = null; // A78 : la seconde confirmation (vérifié ailleurs, depuis une facture refusée)
  if (cible?.etat?.code === 'verifie_ailleurs') {
    if (refusee) confirmationForte = confirmationAilleurs(cible?.nomAilleurs, cible?.nom); else avertissements.push(AVERTISSEMENT_AILLEURS);
    alertes.push('verifie_ailleurs');
  }
  if (cible?.etat?.code === 'faux_ailleurs' || (refusee && cible?.fauxAilleurs === true)) { avertissements.push(AVERTISSEMENT_FAUX_AILLEURS); alertes.push('faux_ailleurs'); } // A71 (033), A78
  if (!valide && possible) { avertissements.push(AVERTISSEMENT_CLE); alertes.push('cle_fausse'); }
  if (refusee) { avertissements.push(AVERTISSEMENT_FACTURE_REFUSEE); alertes.push('facture_refusee'); } // A78 : toujours en dernier
  let exact = avertissements.length ? { ok: true, raison: null, avertissements, alertes, ...(confirmationForte ? { confirmationForte } : {}) } : { ok: true, raison: null };
  if (etat === 'faux') exact = { ok: false, raison: RAISON_DEJA_FAUX };
  else if (etat === 'verifie') exact = { ok: false, raison: RAISON_DEJA_VERIFIE };
  else if (!possible) exact = { ok: false, raison: RAISON_INVALIDE };
  else if (supabase && avertissements.length) exact = { ok: false, raison: RAISON_SUPABASE };
  // A48 (028) : un IBAN saisi à la main (RIB reçu à part) se vérifie sans facture ; un IBAN lu, seulement depuis une facture qui le porte.
  // A71 (033) : sans facture, le seul avertissement qui peut être accepté est « déclaré faux pour un autre fournisseur » ; un IBAN déjà vérifié pour un autre
  // fournisseur ne se vérifie jamais sans facture (la base refuse) : le bouton est grisé et la phrase dit pourquoi.
  else if (!cible?.factureId && cible?.saisi && cible?.facturesLues !== false && alertes.includes('verifie_ailleurs')) exact = { ok: false, raison: RAISON_AILLEURS_SANS_FACTURE };
  // A78 : vu seulement sur une facture refusée : la base trouve cette facture (aucune facture envoyée).
  else if (!cible?.factureId && !refusee && !(cible?.saisi && alertes.every((a) => a === 'faux_ailleurs'))) exact = { ok: false, raison: cible?.facturesLues === false ? RAISON_FACTURES_NON_LUES : RAISON_SANS_FACTURE };
  let faux = { ok: true, raison: null };
  if (etat === 'faux') faux = { ok: false, raison: RAISON_DEJA_FAUX };
  else if (!possible) faux = { ok: false, raison: RAISON_INVALIDE };
  else if (supabase && !cible?.verificationId) faux = { ok: false, raison: RAISON_SUPABASE };
  return { exact, faux };
}

/**
 * La vraie limite de la réponse dans la fenêtre (le champ et son aide) : 500 caractères moins le début ajouté devant
 * (« IBAN suspect (raison) : » pour « L'IBAN est exact » d'un IBAN suspect ; « IBAN faux : » chez Supabase).
 */
export function reponseMax(cible, geste, { supabase = false } = {}) {
  if (geste === 'exact') return REPONSE_MAX - (cible?.etat?.etat === 'suspect' ? prefixeSuspect(cible.etat.raison).length : 0);
  return REPONSE_MAX - (supabase ? PREFIXE_FAUX.length : 0);
}

/** Message si « L'IBAN est exact » part sans que l'avertissement ait été accepté (jamais montré par la fenêtre, qui exige « Confirmer » d'abord). */
export const MESSAGE_AVERTISSEMENT_NON_ACCEPTE = 'Lis l’avertissement puis choisis « Confirmer » avant de continuer.';

/**
 * Corps de « L'IBAN est exact » : celui du webhook `confirmer_iban` d'avant, inchangé (la porte le reçoit sous le nom iban_exact, `reponse` à la place de `moyen_verification`).
 * A31 : un IBAN avec avertissement exige `malgreAlerte` (l'avertissement accepté) ; le corps porte alors `malgre_alerte: true` et `raisons_alerte`, la liste des
 * avertissements montrés ('verifie_ailleurs', 'cle_fausse', depuis A71 'faux_ailleurs', depuis A78 'facture_refusee') : la base refuse une alerte que la personne n'a pas vue
 * (la porte seulement : jamais chez Supabase). A78 : pas de `facture_id` (la base trouve elle-même la facture refusée).
 */
export function corpsExact(cible, reponse, { malgreAlerte = false } = {}) {
  const p = possibilites(cible).exact;
  if (!p.ok) throw new Error(p.raison);
  const avecAvertissement = (p.avertissements ?? []).length > 0;
  if (avecAvertissement && malgreAlerte !== true) throw new Error(MESSAGE_AVERTISSEMENT_NON_ACCEPTE);
  const prefixe = cible.etat?.etat === 'suspect' ? prefixeSuspect(cible.etat.raison) : '';
  const texte = texteReponse(reponse, QUESTION_EXACT, REPONSE_MAX - prefixe.length);
  const corps = { fournisseur_id: cible.fournisseurId, iban: normaliserIban(cible.iban), facture_id: cible.factureId, moyen_verification: prefixe + texte };
  if (!cible.factureId) delete corps.facture_id; // A48 : IBAN saisi à la main, pas encore vu sur une facture
  if (avecAvertissement) { corps.malgre_alerte = true; corps.raisons_alerte = [...p.alertes]; }
  return corps;
}

// A48 (028) : « Saisir l'IBAN (RIB reçu à part) ». L'IBAN saisi n'est jamais vérifié d'office : il arrive « IBAN à vérifier » (ou « IBAN suspect »).
// Réponse 3 de Jérôme (05/12/2026) : le bouton de la fiche est court ; « RIB reçu à part » se dit dans la fenêtre qui s'ouvre (titre `TITRE_SAISIR`).
export const LIBELLE_SAISIR = 'Saisir l’IBAN';
export const TITRE_SAISIR = 'Saisir l’IBAN (RIB reçu à part)';
export const MESSAGE_IBAN_SAISI_INVALIDE = 'Cet IBAN n\'est pas valide : vérifie-le chiffre par chiffre.';
export const MENTION_SAISI = 'saisi à la main';
/** Corps de `saisir_iban` (porte seulement) ; lève le message français si l'IBAN est vide ou sa clé fausse (rien n'est envoyé). */
export function corpsSaisie(fournisseurId, brut) {
  const iban = normaliserIban(brut);
  if (!iban) throw new Error('Indique l’IBAN lu sur le RIB.');
  if (!ibanValide(iban)) throw new Error(MESSAGE_IBAN_SAISI_INVALIDE);
  return { fournisseur_id: fournisseurId, iban };
}
/** Le message court après une saisie, selon l'état rendu par la base. */
export const messageSaisie = (etat) => (etat === 'suspect' ? 'IBAN saisi : IBAN suspect, appelle avant de payer' : etat === 'verifie' ? 'Cet IBAN était déjà vérifié' : 'IBAN saisi : IBAN à vérifier');

/** Corps de « L'IBAN est faux » pour la porte (action iban_faux) : la facture est facultative. */
export function corpsFaux(cible, reponse) {
  const p = possibilites(cible).faux;
  if (!p.ok) throw new Error(p.raison);
  const corps = { fournisseur_id: cible.fournisseurId, iban: normaliserIban(cible.iban), reponse: texteReponse(reponse, QUESTION_FAUX) };
  if (cible.factureId) corps.facture_id = cible.factureId;
  return corps;
}

/** Motif d'un retrait : le début qui dit pourquoi, puis le texte (500 caractères au total au plus). */
export function motifAvec(prefixe, texte, quoi) {
  return prefixe + texteReponse(texte, quoi, REPONSE_MAX - prefixe.length);
}

/**
 * Les trois gestes, branchés sur les actions métier. `actions` : { appelerActionMetier } (js/os/actions-metier.js) ; `supabase` : la base est-elle Supabase ?
 * Chaque geste lève le message français d'un refus (la fenêtre le montre et garde la saisie).
 */
export function creerGestesIban({ actions, supabase = false }) {
  const appeler = (nom, corps) => (typeof actions === 'function' ? actions() : actions).appelerActionMetier(nom, corps);
  return {
    supabase,
    possibilites: (cible) => possibilites(cible, { supabase }),
    reponseMax: (cible, geste) => reponseMax(cible, geste, { supabase }),
    /** « L'IBAN est exact » : réponse à « Qui as-tu appelé, et à quel numéro ? ». `options.malgreAlerte` : l'avertissement d'un IBAN suspect a été accepté (A31). */
    async exact(cible, reponse, options = {}) {
      const p = possibilites(cible, { supabase }).exact;
      if (!p.ok) return Promise.reject(new Error(p.raison));
      return appeler('confirmer_iban', corpsExact(cible, reponse, options));
    },
    /** « L'IBAN est faux » : réponse à « Pourquoi cet IBAN est-il faux ? ». Aucun e-mail. */
    async faux(cible, reponse) {
      if (!supabase) return appeler('iban_faux', corpsFaux(cible, reponse));
      const p = possibilites(cible, { supabase }).faux;
      if (!p.ok) return Promise.reject(new Error(p.raison));
      return appeler('revoquer_iban', { id: cible.verificationId, motif: motifAvec(PREFIXE_FAUX, reponse, QUESTION_FAUX) });
    },
    /** A48 : « Saisir l'IBAN (RIB reçu à part) » (porte seulement : refusé chez Supabase, rien n'est envoyé). Rend { saisie_id, existait, etat }. */
    async saisir(fournisseurId, iban) {
      if (supabase) return Promise.reject(new Error(RAISON_SUPABASE));
      return appeler('saisir_iban', corpsSaisie(fournisseurId, iban));
    },
    /** « Le fournisseur a changé d'IBAN » : retire la vérification active `verificationId` ; `motif` dit ce que le fournisseur a annoncé. */
    async change(verificationId, motif) {
      if (!verificationId) return Promise.reject(new Error('Cet IBAN vérifié est introuvable.'));
      return appeler('revoquer_iban', { id: verificationId, motif: motifAvec(PREFIXE_CHANGEMENT, motif, LIBELLE_CHANGE) });
    },
  };
}
