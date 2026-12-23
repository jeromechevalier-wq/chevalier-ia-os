// Logique PURE de la fiche d'un fournisseur des Achats (A53, 29/11/2026) : DÉPLACÉE telle quelle de js/modules/achatsfactures/logique-appli.js (qui la redonne à l'identique),
// pour que l'écran Fournisseurs ouvre LA MÊME fiche que le volet de l'application Factures (règle A5 : un module Achats n'importe pas un autre module ; achatscommun est permis).
// Aucun import de la coque, aucun réseau, aucun écran. Testée par tests/achatsfactures-appli.test.js (par logique-appli.js) et tests/achats-fiche-fournisseur.test.js.
import { normaliserIban, ibanPartiel, ibanMasque, masquerIban } from '../achatsfactures/controles.js';
import { LIMITE_NOM_COURT_FOURNISSEUR, RAISON_NOM_COURT_ABSENT, RAISON_NOM_COURT_SUPABASE, normaliserSaisieNomCourt } from './noms-courts.js';
import { champSousCadenas, cadenasFerme } from './cles-metier.js';

const FUSEAU = 'Europe/Paris';

/** La phrase du cadenas de la ligne « IBAN » de la fiche : l'IBAN ne se tape pas, il est lu sur les factures (simple information, 12/12/2026). */
export const PHRASE_IBAN = 'L’IBAN ne se tape pas ici : il est lu sur les factures de ce fournisseur.';

/** Initiales d'un nom (2 lettres au plus), pour la pastille ronde d'une fiche. */
export function initiales(nom) {
  const mots = String(nom ?? '').split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m));
  const longs = mots.filter((m) => m.length > 2);
  const choisis = (longs.length ? longs : mots).slice(0, 2);
  return choisis.map((m) => [...m][0].toUpperCase()).join('') || '?';
}

/** IBAN masqué (« FR76 •••• 0189 ») : défini dans achatsfactures/controles.js (copié au serveur), ré-exporté ici sans changement (A2-2 : une seule définition). */
export { masquerIban };

/** Jour (AAAA-MM-JJ) d'un horodatage, en heure de Paris ; une date sans heure est gardée telle quelle. */
export function jourParis(valeur) {
  if (!valeur) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return valeur;
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
}

// ------------------------------------------------------------------ fournisseurs du volet
const instantDe = (v) => { const t = v ? Date.parse(v) : NaN; return Number.isNaN(t) ? -Infinity : t; };
const plusRecente = (a, b) => (instantDe(a) >= instantDe(b) ? a : b);
/**
 * Les IBAN d'UN fournisseur (12/12/2026, simple information) : ceux lus sur ses factures NON refusées (une facture refusée n'établit pas ce que le fournisseur utilise),
 * du plus récemment vu au plus ancien. [{ iban, vuLe, factureId (sa facture la plus récente) }]. Aucun état, aucune vérification : les virements ne se font pas avec notre outil.
 */
export function ibansDuFournisseur(mesFactures) {
  const vus = new Map();
  for (const f of mesFactures ?? []) {
    const i = normaliserIban(f.iban_normalise);
    if (!i || f.statut === 'refusee' || ibanPartiel(i) || ibanMasque(i)) continue; // un IBAN masqué ou tronqué n'est pas un IBAN du fournisseur
    const quand = f.date_facture ?? f.created_at ?? null;
    const x = vus.get(i) ?? { iban: i, vuLe: null, factureId: null };
    if (!vus.has(i) || instantDe(quand) >= instantDe(x.vuLe)) { x.vuLe = quand; x.factureId = f.id ?? null; }
    vus.set(i, x);
  }
  return [...vus.values()].sort((a, b) => instantDe(b.vuLe) - instantDe(a.vuLe) || a.iban.localeCompare(b.iban));
}

/**
 * Une fiche par fournisseur de la table `fournisseurs`, enrichie de ce que l'écran sait déjà lire : ses agences, ses IBAN (simple information), ses factures (nombre, dernière, e-mail).
 * `factures` null = factures illisibles (nombre, dernière facture et IBAN : « – » avec sa bulle).
 * L'IBAN montré (`montre`) est le plus récemment vu sur ses factures.
 */
/** A46 : l'adresse lue sur la facture la plus récente reliée à l'agence `id` (analyse lue), ou null. */
export function adresseLueDeLAgence(id, factures) {
  if (!Array.isArray(factures) || id === undefined || id === null) return null;
  const avec = factures.filter((f) => f.etablissement_id === id && typeof f.extraction?.fournisseur?.adresse === 'string' && f.extraction.fournisseur.adresse.trim());
  avec.sort((a, b) => String(b.date_facture ?? b.created_at ?? '').localeCompare(String(a.date_facture ?? a.created_at ?? '')));
  return avec[0] ? avec[0].extraction.fournisseur.adresse.trim().replace(/\s*\n\s*/g, ', ') : null;
}

export function fournisseursDuVolet({ fournisseurs = [], agences = [], agencesLues = true, codesPostauxLus = false, factures = null, emailsLus = false, essais = null, nomsCourts = null, vends = null }) {
  return fournisseurs.map((fo) => {
    // A46 (29/11/2026) : une adresse appartient à une agence. `adresseLue` : l'adresse du fournisseur lue sur la facture la plus récente reliée à CETTE agence
    // (seules les factures dont l'analyse est lue la portent, c'est-à-dire celles à valider) ; null s'il n'y en a pas (la fiche n'écrit alors rien).
    const mesAgences = agences.filter((a) => a.fournisseur_id === fo.id && !a.fusionne_dans).map((a) => ({ ...a, adresseLue: adresseLueDeLAgence(a.id, factures) }));
    const mesFactures = Array.isArray(factures) && fo.siren ? factures.filter((f) => f.fournisseur_siren === fo.siren) : (Array.isArray(factures) ? [] : null);
    const parDate = mesFactures ? [...mesFactures].sort((a, b) => String(b.date_facture ?? b.created_at ?? '').localeCompare(String(a.date_facture ?? a.created_at ?? ''))) : [];
    const liste = mesFactures ? ibansDuFournisseur(mesFactures) : [];
    const montre = liste[0] ?? null;
    return {
      id: fo.id, nom: fo.nom?.trim() || 'Fournisseur sans nom', siren: fo.siren ?? null, statut: fo.statut ?? null,
      agences: mesAgences,
      codesPostauxLus: codesPostauxLus === true, // 149 : faux = colonne absente ou illisible (la fenêtre d'agence dit « – ⓘ » au lieu d'une case vide)
      agencesLues: agencesLues !== false, // faux seulement quand la lecture des agences a échoué (un appelant qui ne dit rien garde le comportement d'avant)
      ibans: liste,
      montre,
      iban: montre?.iban ?? null,
      ibansLus: mesFactures !== null, // faux = factures illisibles : « – » et sa bulle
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
      // 110 (spec 13, PR LF-b) : « Ce fournisseur vend » (`materiaux`, `services`, `les_deux` ou null) ; `vendLu` faux = colonne illisible (« – ⓘ », sans boutons).
      vend: vends?.get(fo.id) ?? null,
      vendLu: !!vends,
    };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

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
/** Le code postal d'une agence tel qu'il est rangé (149) : sans espace (« 04 000 » = « 04000 »). */
const codePostalRange = (v) => String(v ?? '').replace(/\s/g, '');
/** Contrôle de forme d'une agence (fenêtre « Modifier l'agence » ou « + Agence ») : SIRET de 14 chiffres s'il est donné ; sans SIRET, le nom de l'agence est obligatoire ; code postal facultatif, 5 chiffres. */
export function verifierAgence({ nom_agence: nom, ville, siret, code_postal: cp }, { sirenFournisseur = null, siretSaisissable = true } = {}) {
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
  if (codePostalRange(cp) && !/^\d{5}$/.test(codePostalRange(cp))) return 'Le code postal doit avoir 5 chiffres.';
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
  // 149 : absent de la saisie (code postal non lu) = jamais envoyé ; vidé = null.
  if (saisie.code_postal !== undefined && codePostalRange(saisie.code_postal) !== codePostalRange(origine.code_postal)) r.code_postal = codePostalRange(saisie.code_postal) || null;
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

/** Les IBAN du détail déplié : tous SAUF l'IBAN montré (il est déjà sur la ligne de résumé, avec sa date) ; N lignes pour « + N autres ». */
export const autresIbans = (fo) => (fo?.ibans ?? []).filter((x) => x !== fo.montre && x.iban !== fo.montre?.iban);

// ———————————— 110 (spec 13, PR LF-b, 16/12/2026) : « Ce fournisseur vend : [Des articles] [Autre chose] » de la fiche (dessins sujet 7b validés ; phrases exactes de Jérôme du 16/12).
// En base : `materiaux` (« Des articles »), `services` (« Autre chose »), `les_deux` (jamais écrit par l'écran) ou null. Les mots de stockage ne s'affichent jamais.
export const CHOIX_VEND = Object.freeze([
  { valeur: 'materiaux', libelle: 'Des articles', action: 'vend-materiaux',
    phrase: 'Par défaut, toutes les lignes de facture de ce fournisseur comptent comme des articles.' },
  { valeur: 'services', libelle: 'Autre chose', action: 'vend-services',
    phrase: 'Par défaut, aucune ligne de facture de ce fournisseur n’apparaît dans la table des articles.' },
]);
export const TEXTES_VEND = Object.freeze({
  libelle: 'Ce fournisseur vend :',
  exception: 'Une exception se règle ligne par ligne, au crayon.',
  bulleInconnu: 'Pas encore renseigné : l’IA trie ses lignes une par une.',
  bulleLesDeux: 'Réglé sur « les deux » : l’IA trie ses lignes une par une.',
  bulleIllisible: 'Pas disponible pour l’instant : ce réglage n’a pas pu être lu.',
  comptesIllisibles: 'Nombre de lignes concernées :',
  bulleComptes: 'Pas disponible pour l’instant : le nombre n’a pas pu être compté.',
  noteRevenir: 'Les lignes dont l’étiquette « Article » a été retirée au crayon restent hors de la liste.',
  noteRester: 'Les lignes dont l’étiquette « Article » a été posée au crayon restent dans la liste.',
  aucuneQuitte: 'Aucune ligne ne quitte la liste des Articles.',
  refus: 'Le réglage n’a pas pu être enregistré. Réessaie.',
  pasInstalle: 'Pas encore installé dans la base de cette maison.',
  annuler: 'Annuler',
});
const nombre = (x) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Math.max(0, Math.trunc(Number(x))) : null);
/** Le libellé à l'écran d'une valeur de base (`materiaux` → « Des articles »), ou null. */
export const libelleVend = (v) => CHOIX_VEND.find((c) => c.valeur === v)?.libelle ?? null;

/**
 * La fenêtre de confirmation d'un passage vers `vers` (`materiaux` | `services`), d'après la ligne de v_fournisseurs_effet_vend (`effet`, null = comptes illisibles).
 * Rend null quand il n'y a rien à confirmer (comptes lus et à zéro dans ce sens : le clic enregistre tout de suite), sinon
 * { titre, phrase (null si comptes illisibles), notes (textes gris, dans l'ordre), illisible, n }.
 */
export function fenetreVend(vers, effet) {
  const titre = `Passer ce fournisseur sur « ${libelleVend(vers)} » ?`;
  if (vers === 'services') {
    if (!effet) return { titre, phrase: null, notes: [TEXTES_VEND.noteRester], illisible: true, n: null };
    const n = nombre(effet.articles_listes) ?? 0;
    const m = nombre(effet.articles_ranges) ?? 0;
    if (n + m === 0) return null;
    const phrase = n === 0 ? TEXTES_VEND.aucuneQuitte : n === 1 ? '1 ligne déjà reçue de ce fournisseur va quitter la liste des Articles.' : `${n} lignes déjà reçues de ce fournisseur vont quitter la liste des Articles.`;
    const noteM = m === 0 ? null : m === 1
      ? '1 reste dans la liste : déjà rangée dans un article interne (défais d’abord le rapprochement).'
      : `${m} restent dans la liste : déjà rangées dans un article interne (défais d’abord le rapprochement).`;
    return { titre, phrase, notes: [noteM, TEXTES_VEND.noteRester].filter(Boolean), illisible: false, n };
  }
  if (!effet) return { titre, phrase: null, notes: [TEXTES_VEND.noteRevenir], illisible: true, n: null };
  const n = nombre(effet.articles_retires_par_reglage) ?? 0;
  if (n === 0) return null;
  const phrase = n === 1 ? '1 ligne déjà reçue de ce fournisseur va revenir dans la liste des Articles.' : `${n} lignes déjà reçues de ce fournisseur vont revenir dans la liste des Articles.`;
  return { titre, phrase, notes: [TEXTES_VEND.noteRevenir], illisible: false, n };
}

/** La ligne laissée sous les cadres après « Confirmer » (suivie de « · Annuler ») : N connu et > 0, sinon « Réglage enregistré ». */
export function texteEffetVend(vers, n) {
  if (!Number.isFinite(n) || n <= 0) return 'Réglage enregistré';
  if (vers === 'services') return n === 1 ? '1 ligne retirée de la liste des Articles' : `${n} lignes retirées de la liste des Articles`;
  return n === 1 ? '1 ligne revenue dans la liste des Articles' : `${n} lignes revenues dans la liste des Articles`;
}

/** La phrase rouge d'un refus d'écriture : base sans 110 (`champ_non_modifiable`), sinon le message de la porte (seulement s'il porte un code), sinon le repli. */
export const messageRefusVend = (e) => {
  if (!e?.code) return TEXTES_VEND.refus; // une erreur sans code (exception du code, réponse inattendue) : jamais son texte technique
  if (e.code === 'champ_non_modifiable') return TEXTES_VEND.pasInstalle;
  return String(e.message ?? '').trim() || TEXTES_VEND.refus;
};
