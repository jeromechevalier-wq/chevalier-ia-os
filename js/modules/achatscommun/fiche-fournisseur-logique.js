// Logique PURE de la fiche d'un fournisseur des Achats (A53, 29/11/2026) : DÉPLACÉE telle quelle de js/modules/achatsfactures/logique-appli.js (qui la redonne à l'identique),
// pour que l'écran Fournisseurs ouvre LA MÊME fiche que le volet de l'application Factures (règle A5 : un module Achats n'importe pas un autre module ; achatscommun est permis).
// Aucun import de la coque, aucun réseau, aucun écran. Testée par tests/achatsfactures-appli.test.js (par logique-appli.js) et tests/achats-fiche-fournisseur.test.js.
import { etatIban, normaliserIban } from '../achatsfactures/controles.js';
import { LIMITE_NOM_COURT_FOURNISSEUR, RAISON_NOM_COURT_ABSENT, RAISON_NOM_COURT_SUPABASE, normaliserSaisieNomCourt } from './noms-courts.js';
import { dateFr } from './dates.js';
import { champSousCadenas, cadenasFerme } from './cles-metier.js';
import { etatAvecBase, etatBaseConnu } from './ibans-saisis.js';
import { aVerifier, nomVerifieAilleurs, possibilites, cibleIban } from './gestes-iban.js';

const FUSEAU = 'Europe/Paris';
const JOUR_MS = 24 * 3600 * 1000;

/** L'alerte « IBAN changé » reste sur les factures du fournisseur pendant ce nombre de jours. */
export const JOURS_ALERTE_IBAN = 60;

/** Initiales d'un nom (2 lettres au plus), pour la pastille ronde d'une fiche. */
export function initiales(nom) {
  const mots = String(nom ?? '').split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m));
  const longs = mots.filter((m) => m.length > 2);
  const choisis = (longs.length ? longs : mots).slice(0, 2);
  return choisis.map((m) => [...m][0].toUpperCase()).join('') || '?';
}

/** IBAN masqué (« FR76 •••• 0189 ») : on ne montre jamais l'IBAN entier dans une liste ou une alerte. */
export function masquerIban(iban) {
  const n = normaliserIban(iban);
  if (!n) return '—';
  return n.length < 9 ? n : `${n.slice(0, 4)} •••• ${n.slice(-4)}`;
}

/** Jour (AAAA-MM-JJ) d'un horodatage, en heure de Paris ; une date sans heure est gardée telle quelle. */
export function jourParis(valeur) {
  if (!valeur) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return valeur;
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
}

// ------------------------------------------------------------------ IBAN changé récemment
/**
 * Changement récent d'IBAN dans les confirmations d'UN fournisseur (`miennes` : déjà les siennes, aucun autre tri n'est refait ici).
 * Deux événements comptent, dans les 60 derniers jours : une confirmation RÉVOQUÉE (l'IBAN a été remplacé ou retiré), ou la confirmation d'un IBAN DIFFÉRENT d'un IBAN déjà confirmé avant.
 * Une révocation ne compte pas si le MÊME IBAN a une confirmation active plus récente (il a été reconfirmé : rien n'a changé pour qui paie).
 * Renvoie { date, motif } (le plus récent) ou null. `miennes` null (lecture impossible) = null : jamais d'alerte inventée ; les contrôles de la facture disent déjà « non vérifié ».
 */
/** Cette vérification a-t-elle été retirée parce que l'IBAN est faux ? (LA fonction commune `etatIban`, sur cette seule vérification.) */
const retraitFaux = (c) => Boolean(c?.revoque_le) && etatIban({ iban: c.iban, siren: c.siren ?? null, verifications: [{ ...c, siren: c.siren ?? null }], faux: [] }).etat === 'faux';

export function changementDansConfirmations(miennes, maintenant = new Date()) {
  if (!Array.isArray(miennes)) return null;
  const limite = maintenant.getTime() - JOURS_ALERTE_IBAN * JOUR_MS;
  const quand = (v) => (v ? Date.parse(v) : NaN);
  const evenements = [];
  for (const c of miennes) {
    const rev = quand(c.revoque_le);
    const conf = quand(c.confirme_le);
    const reconfirme = miennes.some((x) => x !== c && !x.revoque_le && normaliserIban(x.iban) === normaliserIban(c.iban) && quand(x.confirme_le) > (Number.isFinite(conf) ? conf : -Infinity));
    // Un IBAN déclaré faux n'est pas un « IBAN changé » (relecture Fable PR 808) : ce retrait-là ne donne pas l'alerte.
    if (Number.isFinite(rev) && rev >= limite && !reconfirme && !retraitFaux(c)) evenements.push({ quand: rev, date: c.revoque_le, motif: c.motif_revocation ?? '' });
    const autreAvant = miennes.some((x) => x !== c && normaliserIban(x.iban) !== normaliserIban(c.iban) && x.confirme_le && Date.parse(x.confirme_le) < conf);
    if (Number.isFinite(conf) && conf >= limite && autreAvant) evenements.push({ quand: conf, date: c.confirme_le, motif: '' });
  }
  evenements.sort((a, b) => b.quand - a.quand);
  return evenements[0] ? { date: evenements[0].date, motif: evenements[0].motif } : null;
}

// ------------------------------------------------------------------ fournisseurs du volet
const instantDe = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isNaN(t) ? -Infinity : t; };
const plusRecente = (a, b) => (instantDe(a) >= instantDe(b) ? a : b);
/** Ordre des états, du plus risqué au moins risqué (lexique IBAN). */
export const ORDRE_ETATS_IBAN = Object.freeze(['faux', 'suspect', 'a_verifier', 'ancien', 'masque', 'connu', 'verifie']); // 11/12/2026 : masqué, connu par l'historique
const rangIban = (e) => { const i = ORDRE_ETATS_IBAN.indexOf(e); return i < 0 ? ORDRE_ETATS_IBAN.length : i; };

/**
 * Les IBAN d'UN fournisseur (PR A15-2) : ceux de ses factures, de ses vérifications et de ses déclarations « IBAN faux », chacun avec son état (LA fonction commune
 * `etatIban`, mots du lexique IBAN). [{ iban, etat, code, raison, vuLe, verifieLe, declareLe, factureId (sa facture non refusée la plus récente), verificationId }],
 * du plus à risque au moins risqué, puis du plus récent. `toutesVerifs` / `tousFaux` : TOUTES les lignes lues (« vérifié pour un autre fournisseur ») ; `toutesFactures` : idem.
 * A78 (037) : `surRefusee` vrai quand aucune facture non refusée ne porte l'IBAN mais qu'au moins une facture REFUSÉE de ce fournisseur le porte (il devient
 * vérifiable avec l'avertissement « facture refusée ») ; `fauxAilleurs` : en plus, il est déclaré faux pour un AUTRE SIREN (la base exige alors cet avertissement) ;
 * `nomAilleurs` : le nom du fournisseur pour qui il est déjà vérifié (seconde confirmation), d'après `nomsFournisseurs` ({ id, siren, nom } de la table), ou null.
 */
export function ibansDuFournisseur(fo, { mesVerifs, mesFaux, mesFactures, toutesVerifs, tousFaux, toutesFactures, mesSaisis = [], nomsFournisseurs = [], historique = null }) {
  const vus = new Map();
  const vu = (iban) => {
    const i = normaliserIban(iban);
    if (!i) return null;
    if (!vus.has(i)) vus.set(i, { iban: i, vuLe: null, factureId: null, factureLe: null, saisi: false, saisies: [], surRefusee: false });
    return vus.get(i);
  };
  for (const f of mesFactures ?? []) {
    const x = vu(f.iban_normalise);
    if (!x) continue;
    const quand = f.date_facture ?? f.created_at ?? null;
    x.vuLe = plusRecente(x.vuLe, quand);
    if (f.statut === 'refusee') x.surRefusee = true; // A78 : retenu seulement si aucune facture non refusée ne le porte (ci-dessous)
    if (f.statut !== 'refusee' && f.id && instantDe(quand) >= instantDe(x.factureLe)) { x.factureId = f.id; x.factureLe = quand; }
  }
  const parId = new Map((nomsFournisseurs ?? []).map((n) => [n.id, n.nom]));
  const parSiren = new Map((nomsFournisseurs ?? []).filter((n) => n.siren).map((n) => [n.siren, n.nom]));
  const nomDe = (c) => c?.nom ?? parId.get(c?.fournisseur_id) ?? parSiren.get(c?.siren) ?? null;
  for (const c of mesVerifs ?? []) { const x = vu(c.iban); if (x) x.vuLe = plusRecente(x.vuLe, c.confirme_le); }
  for (const d of mesFaux ?? []) { const x = vu(d.iban); if (x) x.vuLe = plusRecente(x.vuLe, d.declare_le); }
  // A48 (028) : un IBAN saisi à la main (RIB reçu à part) ; son état se calcule comme celui d'un IBAN lu (jamais vérifié d'office). `saisi` : la fiche le dit.
  for (const s of mesSaisis ?? []) { const x = vu(s.iban); if (x) { x.vuLe = plusRecente(x.vuLe, s.saisi_le); x.saisi = true; x.saisies.push(s); } }
  return [...vus.values()].map((x) => {
    // A71 (033) : pour un IBAN saisi dont la base a écrit l'état (vue v_ibans_saisis_etat), « vu sur la facture d'un autre fournisseur » n'est pas recalculé :
    // l'état de la base est pris (etatAvecBase). Sans lui (033 pas installée, Supabase, panne), le calcul d'avant.
    const parLaBase = x.saisi && etatBaseConnu(x.saisies);
    const vuAilleurs = !parLaBase && (toutesFactures ?? []).some((f) => f.fournisseur_siren && fo.siren && f.fournisseur_siren !== fo.siren && normaliserIban(f.iban_normalise) === x.iban);
    const calcule = etatIban({ iban: x.iban, siren: fo.siren, verifications: toutesVerifs, faux: tousFaux, vuAilleurs, historique }); // 11/12/2026 : historique de l'espace
    const e = parLaBase ? etatAvecBase(calcule, x.saisies) : calcule;
    const surRefusee = x.surRefusee && x.factureId === null; // A78
    return { iban: x.iban, etat: e.etat, code: e.code, raison: e.raison, vuLe: x.vuLe, verifieLe: e.verification?.confirme_le ?? null, declareLe: e.declaration?.declare_le ?? null,
      factureId: x.factureId, verificationId: e.verification?.id ?? null, facturesLues: mesFactures != null, saisi: x.saisi,
      surRefusee,
      fauxAilleurs: surRefusee && (tousFaux ?? []).some((d) => normaliserIban(d.iban) === x.iban && d.siren !== fo.siren),
      nomAilleurs: e.code === 'verifie_ailleurs' ? nomVerifieAilleurs(x.iban, fo.siren, toutesVerifs, nomDe) : null };
  }).sort((a, b) => rangIban(a.etat) - rangIban(b.etat) || instantDe(b.vuLe) - instantDe(a.vuLe) || a.iban.localeCompare(b.iban));
}

/**
 * Une fiche par fournisseur de la table `fournisseurs`, enrichie de ce que l'écran sait déjà lire : ses agences, ses IBAN et leur état, ses factures (nombre, dernière, e-mail).
 * `ibans` null = vérifications illisibles, `faux` null = IBAN faux illisibles : la fiche dit « Non lu » (jamais un IBAN montré « vérifié » sur une lecture incomplète) ;
 * `factures` null = factures illisibles (nombre et dernière facture : « — »).
 * L'IBAN montré (`montre`) est le dernier vérifié ; à défaut, le plus récent vu. `confirmation` : la vérification ACTIVE la plus récente (bandeau des factures, « Le fournisseur a changé d'IBAN »).
 */
/** A46 : l'adresse lue sur la facture la plus récente reliée à l'agence `id` (analyse lue), ou null. */
export function adresseLueDeLAgence(id, factures) {
  if (!Array.isArray(factures) || id === undefined || id === null) return null;
  const avec = factures.filter((f) => f.etablissement_id === id && typeof f.extraction?.fournisseur?.adresse === 'string' && f.extraction.fournisseur.adresse.trim());
  avec.sort((a, b) => String(b.date_facture ?? b.created_at ?? '').localeCompare(String(a.date_facture ?? a.created_at ?? '')));
  return avec[0] ? avec[0].extraction.fournisseur.adresse.trim().replace(/\s*\n\s*/g, ', ') : null;
}

export function fournisseursDuVolet({ fournisseurs = [], agences = [], agencesLues = true, ibans = null, faux = [], factures = null, emailsLus = false, saisis = [], essais = null, nomsCourts = null, historique = null }, maintenant = new Date()) {
  return fournisseurs.map((fo) => {
    // A46 (29/11/2026) : une adresse appartient à une agence. `adresseLue` : l'adresse du fournisseur lue sur la facture la plus récente reliée à CETTE agence
    // (seules les factures dont l'analyse est lue la portent, c'est-à-dire celles à valider) ; null s'il n'y en a pas (la fiche n'écrit alors rien).
    const mesAgences = agences.filter((a) => a.fournisseur_id === fo.id && !a.fusionne_dans).map((a) => ({ ...a, adresseLue: adresseLueDeLAgence(a.id, factures) }));
    const mesIbans = Array.isArray(ibans) ? ibans.filter((c) => c.fournisseur_id === fo.id || (fo.siren && c.siren === fo.siren)) : null;
    const mesFaux = Array.isArray(faux) ? faux.filter((d) => d.fournisseur_id === fo.id || (fo.siren && d.siren === fo.siren)) : null;
    const confirmation = mesIbans ? mesIbans.filter((c) => !c.revoque_le).sort((a, b) => String(b.confirme_le ?? '').localeCompare(String(a.confirme_le ?? '')))[0] ?? null : null;
    const mesFactures = Array.isArray(factures) && fo.siren ? factures.filter((f) => f.fournisseur_siren === fo.siren) : (Array.isArray(factures) ? [] : null);
    const parDate = mesFactures ? [...mesFactures].sort((a, b) => String(b.date_facture ?? b.created_at ?? '').localeCompare(String(a.date_facture ?? a.created_at ?? ''))) : [];
    const ibansLus = mesIbans !== null && mesFaux !== null;
    const mesSaisis = (saisis ?? []).filter((x) => x.fournisseur_id === fo.id); // A48 : null (illisibles) = aucun
    const liste = ibansLus ? ibansDuFournisseur({ siren: fo.siren ?? null }, { mesVerifs: mesIbans, mesFaux, mesFactures, toutesVerifs: ibans, tousFaux: faux, toutesFactures: factures, mesSaisis, nomsFournisseurs: fournisseurs, historique }) : [];
    const verifies = liste.filter((x) => x.etat === 'verifie').sort((a, b) => instantDe(b.verifieLe) - instantDe(a.verifieLe));
    const montre = verifies[0] ?? [...liste].sort((a, b) => instantDe(b.vuLe) - instantDe(a.vuLe))[0] ?? null;
    return {
      id: fo.id, nom: fo.nom?.trim() || 'Fournisseur sans nom', siren: fo.siren ?? null, statut: fo.statut ?? null,
      agences: mesAgences,
      agencesLues: agencesLues !== false, // faux seulement quand la lecture des agences a échoué (un appelant qui ne dit rien garde le comportement d'avant)
      confirmation,
      ibans: liste,
      montre,
      iban: montre?.iban ?? null,
      ibansLus,
      historique: mesIbans ?? [],
      nbFactures: mesFactures ? mesFactures.length : null,
      derniere: parDate[0] ? (parDate[0].date_facture ?? jourParis(parDate[0].created_at)) : null,
      // PR A18 : l'e-mail SAISI (colonne de 021) ; `emailsLus` faux = colonne absente ou illisible (la fiche ne se modifie pas).
      // PR A d'Achats (03/12/2026, D36) : l'e-mail d'origine des factures n'est JAMAIS pris comme e-mail du fournisseur : sans saisie à la main, rien (la fiche montre « – ⓘ »).
      emailSaisi: typeof fo.email === 'string' && fo.email.trim() ? fo.email.trim() : null,
      email: (typeof fo.email === 'string' && fo.email.trim()) || null,
      emailsLus: emailsLus === true,
      // A41 : la case « fournisseur d'essai » ; `essaiLu` faux = colonne absente (027 pas installée) ou illisible : la case ne se montre pas.
      essai: !!essais && essais.ids.has(fo.id),
      essaiLu: !!essais,
      // 062 (nom court) : le nom court réglé (ou null), pourquoi le champ est grisé (colonne absente ou base Supabase : définitif ; une panne passagère ne grise rien), et le dictionnaire pour l'avertissement de doublon.
      nomCourt: nomsCourts?.fournisseurs?.get(fo.id) ?? null,
      nomCourtRaison: nomsCourts?.supabase ? RAISON_NOM_COURT_SUPABASE : nomsCourts?.fournisseursAbsent ? RAISON_NOM_COURT_ABSENT : null,
      nomsCourts,
      changement: changementDansConfirmations(mesIbans, maintenant), // `mesIbans` sont déjà les siennes (par sa fiche ou par son SIREN) : un fournisseur sans SIREN garde son alerte
    };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

/** Ce qui suit « Le fournisseur a changé d’IBAN : » dans le motif (achatscommun/gestes-iban.js) : le nouvel IBAN annoncé n'y figure JAMAIS en entier (forme masquée seulement). */
export function motifChangementIban(nouvelIban) {
  const n = normaliserIban(nouvelIban);
  return `signalé depuis la fiche du fournisseur.${n ? ` Nouvel IBAN annoncé : ${masquerIban(n)}.` : ''}`;
}
/**
 * Le texte d'une ligne de l'historique des IBAN de la fiche (relecture Fable PR 808) : choisi d'après l'état que donne LA fonction commune `etatIban`
 * pour CETTE vérification seule. Retirée : « ancien IBAN depuis le … » (le fournisseur a changé d'IBAN), « IBAN faux depuis le … », sinon « vérification annulée le … ».
 */
export function texteHistoriqueIban(c) {
  if (!c?.revoque_le) return `vérifié le ${dateFr(c?.confirme_le ?? null)}`;
  const { etat } = etatIban({ iban: c.iban, siren: c.siren ?? null, verifications: [{ ...c, siren: c.siren ?? null }], faux: [] });
  if (etat === 'ancien') return `ancien IBAN depuis le ${dateFr(c.revoque_le)}`;
  if (etat === 'faux') return `IBAN faux depuis le ${dateFr(c.revoque_le)}`;
  return `vérification annulée le ${dateFr(c.revoque_le)}`;
}

export const MESSAGE_IBAN_RETIRE = 'Ancien IBAN noté : le nouveau sera à vérifier à sa prochaine facture';

export const LIMITES_FICHES = Object.freeze({ nom: 200, email: 254, agence: 200, reference: 200, unite: 40, nomCourt: LIMITE_NOM_COURT_FOURNISSEUR });
/** Espaces du bord retirés, espaces multiples réduits à un. */
export const nomRange = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Contrôle de forme de la fiche fournisseur (la base refait les mêmes, avec public.est_email). Phrase française, ou null. */
export function verifierFournisseurFiche({ nom, email, nom_court: court }) {
  const n = nomRange(nom);
  if (!n) return 'Le nom est obligatoire.';
  if (n.length > LIMITES_FICHES.nom) return `Le nom est trop long (${LIMITES_FICHES.nom} caractères au maximum).`;
  const e = String(email ?? '').trim();
  if (e && (e.length > LIMITES_FICHES.email || !EMAIL.test(e))) return 'Cette adresse e-mail n’est pas valide.';
  if (nomRange(court).length > LIMITES_FICHES.nomCourt) return `Le nom court est trop long (${LIMITES_FICHES.nomCourt} caractères au maximum).`;
  return null;
}
/** `champs` de `modifier_fournisseur` : SEULEMENT ce qui a changé ; l'e-mail compare la valeur SAISIE (pas celle de la facture) ; e-mail vidé = null. */
export function champsFournisseurModifies(origine, saisie) {
  const r = {};
  if (saisie.nom !== undefined && nomRange(saisie.nom) !== nomRange(origine.nom)) r.nom = nomRange(saisie.nom);
  if (saisie.email !== undefined) {
    const e = String(saisie.email ?? '').trim();
    if (e !== String(origine.emailSaisi ?? '').trim()) r.email = e || null;
  }
  // 062 : le nom court ; vide ou espaces = null (retour au vrai nom).
  if (saisie.nom_court !== undefined) {
    const c = normaliserSaisieNomCourt(saisie.nom_court);
    if (c !== (origine.nomCourt ?? null)) r.nom_court = c;
  }
  return r;
}
/** Contrôle de forme d'une agence (fenêtre « Modifier l'agence » ou « + Agence ») : SIRET de 14 chiffres s'il est donné ; sans SIRET, le nom de l'agence est obligatoire. */
export function verifierAgence({ nom_agence: nom, ville, siret }, { sirenFournisseur = null, siretSaisissable = true } = {}) {
  const n = nomRange(nom);
  const v = nomRange(ville);
  const s = siretSaisissable ? String(siret ?? '').replace(/\s/g, '') : '';
  if (n.length > LIMITES_FICHES.agence || v.length > LIMITES_FICHES.agence) return `Un texte est trop long (${LIMITES_FICHES.agence} caractères au maximum).`;
  if (s) {
    if (!/^\d{14}$/.test(s)) return 'Le SIRET doit avoir 14 chiffres.';
    if (!sirenFournisseur) return 'Ce fournisseur n’a pas de SIREN connu : ajoute l’agence sans SIRET.';
    if (s.slice(0, 9) !== sirenFournisseur) return 'Le SIRET doit commencer par le SIREN du fournisseur.';
  }
  if (!n && !s && siretSaisissable) return 'Sans SIRET, indique le nom de l’agence.';
  return null;
}
/** `champs` de `modifier_agence` : seulement ce qui a changé ; un texte vidé = null ; le SIRET n'est envoyé que s'il était vide et qu'il est rempli. */
export function champsAgenceModifies(origine, saisie) {
  const r = {};
  for (const k of ['nom_agence', 'ville']) {
    if (saisie[k] === undefined) continue;
    const v = nomRange(saisie[k]);
    if (v !== nomRange(origine[k])) r[k] = v || null;
  }
  const siret = String(saisie.siret ?? '').replace(/\s/g, '');
  if (!String(origine.siret ?? '').trim() && siret) r.siret = siret;
  return r;
}
/** Corps de `ajouter_agence` : le fournisseur et les champs remplis seulement. */
export function corpsAjoutAgence(fournisseurId, { nom_agence: nom, ville, siret }) {
  const r = { fournisseur_id: fournisseurId };
  const s = String(siret ?? '').replace(/\s/g, '');
  if (s) r.siret = s;
  if (nomRange(nom)) r.nom_agence = nomRange(nom);
  if (nomRange(ville)) r.ville = nomRange(ville);
  return r;
}

// ------------------------------------------------------------------ Mode d'emploi de la base (PR 2b ; règles complètes en tête de cette partie dans logique-appli.js)
/**
 * Prépare le mode d'emploi lu dans la base : `objets` (lignes de mode_emploi_objets) et `champs` (lignes de mode_emploi_champs). Les lignes archivées sont ignorées.
 * Renvoie null si rien d'utilisable n'est lu (aucun objet) : l'écran reste alors comme avant.
 */
export function preparerModeEmploi(objets, champs) {
  if (!Array.isArray(objets) || !Array.isArray(champs)) return null;
  const parObjet = new Map();
  for (const o of objets) if (o && typeof o.objet === 'string' && typeof o.creer === 'boolean') parObjet.set(o.objet, { creer: o.creer, phrase: texteOuNull(o.phrase_sans_creer), champs: new Map() });
  if (!parObjet.size) return null;
  for (const c of champs) {
    if (!c || c.archive_le || typeof c.objet !== 'string' || typeof c.champ !== 'string' || typeof c.modifiable !== 'string') continue;
    parObjet.get(c.objet)?.champs.set(c.champ, { etat: c.modifiable, modifiable: c.modifiable === 'oui', phrase: c.modifiable === 'oui' ? null : texteOuNull(c.phrase_cadenas) });
  }
  return parObjet;
}
const texteOuNull = (t) => (typeof t === 'string' && t.trim() ? t.trim() : null);

/**
 * Lignes d'une fiche (format de fiche.js) corrigées par le mode d'emploi. `lignes[i].champBase` : le nom de la colonne dans la base (absent : la ligne est un résumé de l'écran, non touché).
 * Un champ que la base dit non modifiable est fermé et reçoit sa phrase (`cadenas`) ; un champ modifiable selon la base mais que l'écran ne sait pas écrire reste fermé, sans phrase.
 * « tant_que_vide » : ouvert (sans cadenas) tant que la valeur est vide, fermé ensuite. « avant_decision » / « apres_decision » : fermés (aucune table du volet n'a de décision).
 * Champs sous cadenas (A17, CHAMPS_SOUS_CADENAS) : l'écran est FIGÉ ; leur règle et leur phrase viennent de la constante, avec ou sans mode d'emploi (jamais un cadenas qui apparaît
 * ou disparaît selon ce que la base répond ce jour-là). Le reste du mode d'emploi est lu en direct, comme avant.
 * Sans mode d'emploi, ou sans ligne pour cette table, et sans champ sous cadenas fermé : les lignes reviennent inchangées (même objet).
 */
export function lignesSelonModeEmploi(mode, objet, lignes) {
  const o = mode?.get(objet);
  let change = false;
  const r = lignes.map((l) => {
    const fige = l.champBase ? champSousCadenas(objet, l.champBase) : null;
    if (fige) {
      if (!cadenasFerme(fige, l.valeur)) return l;
      change = true;
      return { ...l, modifiable: false, cadenas: fige.phrase };
    }
    const regle = o && l.champBase ? o.champs.get(l.champBase) : null;
    if (!regle || regle.modifiable) return l;
    if (regle.etat === 'tant_que_vide' && (l.valeur === '—' || !String(l.valeur ?? '').trim())) return l;
    change = true;
    return { ...l, modifiable: false, cadenas: regle.phrase };
  });
  return change ? r : lignes;
}

/** Les clés d'une saisie que la base laisse modifier (une fiche ouverte avant l'arrivée du mode d'emploi ne doit jamais envoyer un champ cadenassé). */
export function saisieSelonModeEmploi(mode, objet, lignes, saisie) {
  const ouvertes = new Set(lignesSelonModeEmploi(mode, objet, lignes).filter((l) => l.modifiable).map((l) => l.cle));
  return Object.fromEntries(Object.entries(saisie).filter(([k]) => ouvertes.has(k)));
}

// ------------------------------------------------------------------ A78 (30/11/2026) : les boutons IBAN de la fiche, une seule fois chacun
/**
 * (a) L'IBAN que vise LE bouton « J'ai vérifié / J'ai appelé » de la fiche (rangée du bas) : le premier IBAN « à vérifier » ou « suspect » de `fo.ibans`
 * (déjà rangés du plus à risque au moins risqué), ou null : tous « vérifié », « faux » ou « ancien », aucun IBAN, ou IBAN non lus → pas de bouton.
 * Relecture Fable PR 865 (B1) : le premier IBAN « à risque » sur lequel AU MOINS UN geste est possible (`possibles(cible)`, les règles de la fenêtre, avec le drapeau
 * Supabase : passer `gestes.possibilites`) ; un IBAN illisible, ou vu seulement sur une facture refusée chez Supabase, ne cache plus un IBAN vérifiable.
 * À défaut (aucun geste possible nulle part), le premier IBAN « à risque » : la fenêtre dit pourquoi.
 */
export function ibanDuBouton(fo, possibles = (cible) => possibilites(cible)) {
  if (!fo?.ibansLus) return null;
  const risques = (fo.ibans ?? []).filter((x) => aVerifier(x.etat));
  const utile = risques.find((x) => { const p = possibles(cibleIban(fo, x)); return p?.exact?.ok === true || p?.faux?.ok === true; });
  // 11/12/2026 : sans IBAN à risque, un IBAN connu par l'historique garde le bouton (une personne peut le vérifier ou le déclarer faux).
  return utile ?? risques[0] ?? (fo.ibans ?? []).find((x) => x.etat === 'connu') ?? null;
}
/**
 * Réponse 1 de Jérôme (30/11/2026) : « L'IBAN est faux » sur un IBAN DÉJÀ VÉRIFIÉ reste possible depuis la fiche, une seule fois, dans le détail de la ligne IBAN :
 * l'IBAN montré quand il est vérifié, sinon null.
 */
export function ibanFauxDeLaFiche(fo) { // l'IBAN montré ; les autres IBAN vérifiés ont le leur sur leur ligne du détail (relecture Fable PR 865, N1)
  if (!fo?.ibansLus || fo.montre?.etat !== 'verifie') return null;
  return fo.montre;
}
/** (b) Les IBAN du détail déplié : tous SAUF l'IBAN montré (il est déjà sur la ligne de résumé, avec sa date) ; N lignes pour « + N autres ». */
export const autresIbans = (fo) => (fo?.ibans ?? []).filter((x) => x !== fo.montre && x.iban !== fo.montre?.iban);
