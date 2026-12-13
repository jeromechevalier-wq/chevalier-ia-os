// Module Trésorerie, PR 10 : la REPRISE DU CLASSEUR (le tableau Excel que le client tient aujourd'hui). Ce fichier est le MOTEUR, en fonctions PURES (aucune base, aucun réseau, aucune horloge,
// aucun dossier) : il lit un classeur .xlsx d'après un PLAN DE LECTURE (la mise en page du classeur : quels onglets, quelles colonnes), reconnaît les doublons, réunit les orthographes d'une même
// société, met de côté ce qui doit être relu, prouve les totaux et fabrique le LOT (un fichier JSON de lignes propres) que la base reprend ensuite par la porte (tresorerie-reprise-porte.js).
// Rien de ce qui est propre au client n'est ici : ni son classeur, ni un nom, ni une mise en page. Le plan de lecture (qui, lui, parle de ses onglets et de ses sociétés) se range HORS du dépôt
// (le dépôt est public) ; les essais se font avec des classeurs inventés. Le noyau Excel (zip, xml) est celui du Prévisionnel, laissé où il est.
// Règles (spec §13) : on reprend tout ce qui n'est pas payé, plus les mois de l'année de départ ; une même facture recopiée dans plusieurs onglets se reconnaît par société + numéro (sans numéro :
// société + montant + date) et la copie de l'onglet le plus récent gagne ; les autres vont dans la liste à relire ; sous-totaux, cellules fusionnées et texte à la place d'un montant sont ignorés et listés ;
// on ne devine jamais (un sens, une date de paiement ou un état inconnus mettent la ligne de côté, avec la raison) ; preuve : total non payé du classeur = total repris, à l'euro.
import { createHash } from 'node:crypto';
import { ouvrirClasseur } from '../excel-commun/classeur.js';
import { colVersNum } from '../excel-commun/formules.js';
import { decoderEntites } from '../excel-commun/xml.js';

export const VERSION_LOT = 1;
export const LIGNES_LOT_MAX = 5000;
export const CENTIMES_MAX_LOT = 999_999_999_999;
export const MOYENS_LOT = Object.freeze(['virement', 'prelevement', 'cb', 'cheque', 'traite']);
export const SENS_LOT = Object.freeze(['client', 'fournisseur']);
export const ETATS_LOT = Object.freeze(['a_payer', 'paye', 'delegation']);

/** Une erreur de lecture ou de plan : un code court et une phrase en français simple (jamais une valeur du classeur). */
export class ErreurReprise extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurReprise'; this.code = code; }
}
const non = (code, message) => { throw new ErreurReprise(code, message); };

// ————— Les mots de la liste à relire (une seule fois, jamais un texte venu du classeur) —————
export const GRAVITES = Object.freeze({ a_completer: 'À compléter', a_verifier: 'À vérifier', information: 'Information' });
export const MOTIFS = Object.freeze({
  sans_societe: ['a_completer', 'Pas de nom de société : à compléter. La ligne n’est pas reprise.'],
  societe_certificat: ['a_completer', 'Le nom de la société est remplacé par « certificat de paiement » : à compléter. La ligne n’est pas reprise.'],
  sens_inconnu: ['a_completer', 'On ne sait pas si c’est un client ou un fournisseur : à compléter. La ligne n’est pas reprise.'],
  etat_inconnu: ['a_completer', 'L’état lu n’est ni payé ni à payer : à compléter. La ligne n’est pas reprise.'],
  paye_sans_date: ['a_completer', 'Marquée payée sans date de paiement : à compléter. La ligne n’est pas reprise.'],
  doublon_onglet: ['information', 'Copie d’un onglet plus ancien : la ligne de l’onglet le plus récent est reprise, rien à faire.'],
  doublon_etats: ['a_verifier', 'La même facture est payée dans un onglet et pas dans l’autre : c’est l’onglet le plus récent qui est repris. À vérifier.'],
  doublon_meme_onglet: ['a_verifier', 'La même facture apparaît deux fois dans le même onglet : une seule est reprise. À vérifier.'],
  orthographes_reunies: ['a_verifier', 'Plusieurs orthographes d’une même société ont été réunies sous un seul nom. À vérifier.'],
  orthographe_proche: ['a_verifier', 'Deux noms de société très proches n’ont pas été réunis. À vérifier.'],
  moyen_inconnu: ['a_verifier', 'Moyen de paiement non reconnu : repris sans moyen. À vérifier.'],
  date_illisible: ['a_verifier', 'Une date n’a pas pu être lue : reprise sans cette date. À vérifier.'],
  sous_total: ['information', 'Ligne de total ou de sous-total : ignorée.'],
  cellule_fusionnee: ['a_verifier', 'Cellules fusionnées : ligne ignorée. À vérifier.'],
  montant_illisible: ['a_verifier', 'Le montant est du texte, pas un nombre : ligne ignorée. À vérifier.'],
  sans_montant: ['a_verifier', 'Pas de montant : ligne ignorée. À vérifier.'],
  montant_trop_precis: ['a_verifier', 'Le montant a plus de deux décimales : ligne ignorée (je n’arrondis pas). À vérifier.'],
  sens_conflit: ['a_completer', 'La même société est classée client dans une zone et fournisseur dans une autre : à compléter. La ligne n’est pas reprise.'],
  paiement_futur: ['a_completer', 'La date de paiement est dans le futur : à compléter. La ligne n’est pas reprise (jamais cochée payée à l’avance).'],
  sans_numero_ni_date: ['a_verifier', 'Ni numéro ni date de facture : impossible de reconnaître une copie, la ligne est reprise telle quelle. À vérifier.'],
});

// ————— Aides —————
const MOIS_NOMS = { jan: 1, janvier: 1, janv: 1, fev: 2, fevrier: 2, fevr: 2, mar: 3, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6, juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, dec: 12 };
const sansAccents = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
/** « Société » → « societe » : minuscules, sans accents, lettres et chiffres seulement (pour reconnaître deux orthographes). */
export const nomSimple = (s) => sansAccents(String(s ?? '')).toLowerCase().replace(/[^a-z0-9]/g, '');
const texteNormalise = (s) => sansAccents(String(s ?? '')).toLowerCase().replace(/\s+/g, ' ').trim();
const sha256 = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function dateReelle(a, m, j) {
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}` : null;
}
/** Une date lue dans une case : numéro de série Excel (36526 = 2000-01-01 à 73050 = 2099-12-31) ou texte JJ/MM/AAAA. Autre chose = null (illisible). */
export function lireDate(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 36526 || v > 73050) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return dateReelle(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (typeof v !== 'string') return null;
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(v);
  if (!m) return null;
  const annee = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return dateReelle(annee, Number(m[2]), Number(m[1]));
}
/** 12.34 → 1234 (centimes entiers) ; 1234.5 → 123450. */
export const versCentimes = (x) => Math.round(x * 100);
/** Comme versCentimes, mais EXACT : rend null si le nombre a plus de deux décimales (un bruit de calcul de l'ordre du millionième est toléré). Jamais d'arrondi caché. */
export function centimesExacts(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  const c = Math.round(x * 100);
  return Math.abs(x * 100 - c) <= 1e-6 * Math.max(1, Math.abs(c)) ? c : null;
}
/** 12345 → « 123,45 » (euros, virgule française). */
export const enEuros = (c) => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, '0')}`;
/** « 1 234,56 » ou « 1234.56 » (le total attendu, lu sur le classeur par la personne) → centimes entiers, ou null si ce n'est pas un montant. */
export function euroSaisiEnCentimes(texte) {
  const m = /^\s*(-?)(\d[\d\s]*)(?:[.,](\d{1,2}))?\s*(?:€)?\s*$/.exec(String(texte ?? ''));
  if (!m) return null;
  const n = Number(m[2].replace(/\s/g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(n)) return null;
  return m[1] === '-' && n !== 0 ? -n : n;
}

// ————— Le plan de lecture —————
const CLES_PLAN = ['version', 'annee_debut', 'onglets', 'zones', 'signes', 'etats', 'moyens', 'sens_societes', 'alias_societes', 'mots_sous_total', 'mots_certificat'];
const CLES_ZONE = ['nom', 'premiere_ligne', 'derniere_ligne', 'sens_par_defaut', 'colonnes'];
const COLONNES_PLAN = ['societe', 'numero', 'date_piece', 'montant', 'echeance', 'etat', 'regle_le', 'moyen'];
const listeTextes = (v, nom, { min = 0 } = {}) => {
  if (!Array.isArray(v) || v.length < min || v.some((x) => typeof x !== 'string' || x.trim() === '' || x.length > 100)) non('plan_invalide', `Le plan de lecture est mal formé : « ${nom} » doit être une liste de textes.`);
  return v.map((x) => x.trim());
};

/** Vérifie et complète le plan de lecture. Rien n'est deviné : un plan incomplet est refusé avec la phrase qui dit quoi ajouter. */
export function validerPlan(plan) {
  if (!objet(plan)) non('plan_invalide', 'Le plan de lecture doit être un objet JSON.');
  for (const k of Object.keys(plan)) if (!CLES_PLAN.includes(k)) non('plan_invalide', `Le plan de lecture contient une clé inconnue : « ${k} ».`);
  if (plan.version !== 1) non('plan_invalide', 'Le plan de lecture doit porter « version »: 1.');
  if (!Number.isInteger(plan.annee_debut) || plan.annee_debut < 2000 || plan.annee_debut > 2100) non('plan_invalide', 'Le plan de lecture doit dire à partir de quelle année on reprend les lignes payées (« annee_debut »).');
  if (!Array.isArray(plan.onglets) || plan.onglets.length < 1 || plan.onglets.length > 20) non('plan_invalide', 'Le plan de lecture doit décrire au moins un type d’onglet (« onglets »).');
  const onglets = plan.onglets.map((o) => {
    if (!objet(o) || Object.keys(o).some((k) => !['motif', 'groupe_mois', 'groupe_annee'].includes(k)) || typeof o.motif !== 'string' || o.motif.length > 200) non('plan_invalide', 'Un type d’onglet du plan est mal formé (« motif », « groupe_mois », « groupe_annee »).');
    let re;
    try { re = new RegExp(o.motif, 'i'); } catch { non('plan_invalide', 'Un motif d’onglet du plan n’est pas une expression valide.'); }
    if (!Number.isInteger(o.groupe_mois) || !Number.isInteger(o.groupe_annee) || o.groupe_mois < 1 || o.groupe_annee < 1 || o.groupe_mois > 9 || o.groupe_annee > 9) non('plan_invalide', 'Un type d’onglet du plan doit dire dans quels groupes du motif se lisent le mois et l’année.');
    return { re, groupe_mois: o.groupe_mois, groupe_annee: o.groupe_annee };
  });
  if (!Array.isArray(plan.zones) || plan.zones.length < 1 || plan.zones.length > 10) non('plan_invalide', 'Le plan de lecture doit décrire au moins une zone de lecture (« zones »).');
  const zones = plan.zones.map((z, i) => {
    if (!objet(z) || Object.keys(z).some((k) => !CLES_ZONE.includes(k))) non('plan_invalide', `La zone ${i + 1} du plan est mal formée.`);
    if (!Number.isInteger(z.premiere_ligne) || z.premiere_ligne < 1) non('plan_invalide', `La zone ${i + 1} du plan doit dire sa première ligne (« premiere_ligne »).`);
    if (z.derniere_ligne !== undefined && z.derniere_ligne !== null && (!Number.isInteger(z.derniere_ligne) || z.derniere_ligne < z.premiere_ligne || z.derniere_ligne > 100_000)) non('plan_invalide', `La dernière ligne de la zone ${i + 1} du plan est incorrecte.`);
    if (z.sens_par_defaut !== undefined && z.sens_par_defaut !== null && !SENS_LOT.includes(z.sens_par_defaut)) non('plan_invalide', `Le sens par défaut de la zone ${i + 1} doit être « client » ou « fournisseur ».`);
    if (!objet(z.colonnes) || Object.keys(z.colonnes).some((k) => !COLONNES_PLAN.includes(k))) non('plan_invalide', `Les colonnes de la zone ${i + 1} du plan sont mal formées.`);
    const colonnes = {};
    for (const [k, l] of Object.entries(z.colonnes)) {
      if (typeof l !== 'string' || !/^[A-Za-z]{1,3}$/.test(l)) non('plan_invalide', `La colonne « ${k} » de la zone ${i + 1} doit être une lettre de colonne (A, B, … AA).`);
      colonnes[k] = colVersNum(l);
    }
    if (!colonnes.societe || !colonnes.montant) non('plan_invalide', `La zone ${i + 1} du plan doit dire les colonnes « societe » et « montant ».`);
    return { nom: typeof z.nom === 'string' && z.nom.trim() ? z.nom.trim().slice(0, 60) : `zone ${i + 1}`, premiere_ligne: z.premiere_ligne, derniere_ligne: z.derniere_ligne ?? null, sens_par_defaut: z.sens_par_defaut ?? null, colonnes };
  });
  if (!objet(plan.signes) || Object.keys(plan.signes).some((k) => !SENS_LOT.includes(k)) || !SENS_LOT.every((k) => ['positif', 'negatif'].includes(plan.signes[k]))) {
    non('plan_invalide', 'Le plan de lecture doit dire, pour « client » et « fournisseur », si une facture normale est écrite en « positif » ou en « negatif » (« signes »). Je ne le devine pas.');
  }
  if (!objet(plan.etats) || Object.keys(plan.etats).some((k) => !['payes', 'delegation', 'a_payer'].includes(k))) non('plan_invalide', 'Le plan de lecture doit lister les mots de l’état (« etats » : « payes », « delegation », « a_payer »).');
  const etats = { payes: listeTextes(plan.etats.payes, 'etats.payes', { min: 1 }).map(texteNormalise), delegation: listeTextes(plan.etats.delegation ?? [], 'etats.delegation').map(texteNormalise), a_payer: listeTextes(plan.etats.a_payer ?? [], 'etats.a_payer').map(texteNormalise) };
  const moyens = {};
  for (const m of MOYENS_LOT) moyens[m] = listeTextes(plan.moyens?.[m] ?? [], `moyens.${m}`).map(texteNormalise);
  if (plan.moyens !== undefined && (!objet(plan.moyens) || Object.keys(plan.moyens).some((k) => !MOYENS_LOT.includes(k)))) non('plan_invalide', 'Le plan de lecture : « moyens » contient un moyen inconnu.');
  const sens_societes = new Map();
  if (plan.sens_societes !== undefined) {
    if (!objet(plan.sens_societes)) non('plan_invalide', 'Le plan de lecture : « sens_societes » doit être un objet.');
    for (const [nom, s] of Object.entries(plan.sens_societes)) { if (!SENS_LOT.includes(s)) non('plan_invalide', 'Le plan de lecture : un sens de société doit être « client » ou « fournisseur ».'); sens_societes.set(nomSimple(nom), s); }
  }
  const alias = new Map();
  if (plan.alias_societes !== undefined) {
    if (!objet(plan.alias_societes)) non('plan_invalide', 'Le plan de lecture : « alias_societes » doit être un objet.');
    for (const [brut, canon] of Object.entries(plan.alias_societes)) { if (typeof canon !== 'string' || canon.trim() === '' || canon.length > 200) non('plan_invalide', 'Le plan de lecture : un alias de société est mal formé.'); alias.set(nomSimple(brut), canon.trim()); }
  }
  return {
    annee_debut: plan.annee_debut, onglets, zones, signes: { client: plan.signes.client, fournisseur: plan.signes.fournisseur }, etats, moyens, sens_societes, alias,
    mots_sous_total: listeTextes(plan.mots_sous_total ?? ['total', 'sous-total', 'sous total'], 'mots_sous_total').map(texteNormalise),
    mots_certificat: listeTextes(plan.mots_certificat ?? ['certificat de paiement'], 'mots_certificat').map(texteNormalise),
  };
}

// ————— La lecture du classeur —————
const MOIS_CLE = (annee, mois) => `${String(annee).padStart(4, '0')}-${String(mois).padStart(2, '0')}`;
function moisDeOnglet(nom, plan) {
  for (const o of plan.onglets) {
    const m = o.re.exec(nom);
    if (!m) continue;
    const brutMois = m[o.groupe_mois];
    const brutAnnee = m[o.groupe_annee];
    if (brutMois === undefined || brutAnnee === undefined) continue;
    const mois = /^\d{1,2}$/.test(brutMois) ? Number(brutMois) : MOIS_NOMS[sansAccents(brutMois).toLowerCase().replace(/\.$/, '')];
    const annee = brutAnnee.length === 2 ? 2000 + Number(brutAnnee) : Number(brutAnnee);
    if (Number.isInteger(mois) && mois >= 1 && mois <= 12 && annee >= 2000 && annee <= 2100) return MOIS_CLE(annee, mois);
  }
  return null;
}
/** Ce que contient une case : texte, nombre ou rien (null). Une formule garde la valeur gardée dans le fichier. */
function valeurCellule(c, chaines) {
  if (!c) return null;
  const t = c.t;
  if (t === 's') { const i = Number(c.v); return Number.isInteger(i) && chaines[i] !== undefined ? String(chaines[i]) : null; }
  if (t === 'inlineStr') { const mots = [...String(c.is ?? '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decoderEntites(x[1])); return mots.length ? mots.join('') : null; }
  if (t === 'str') return c.v === null || c.v === undefined || c.v === '' ? null : String(c.v);
  if (t === 'b') return c.v === '1';
  if (t === 'e') return { erreur: true };
  if (c.v === null || c.v === undefined || c.v === '') return null;
  const n = Number(c.v);
  return Number.isFinite(n) ? n : null;
}
const vide = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const texteDe = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

function fusionsDe(modele) {
  const sortie = [];
  for (const m of String(modele.pied ?? '').matchAll(/<mergeCell\s[^>]*?ref="([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)"/g)) sortie.push({ c1: colVersNum(m[1]), l1: Number(m[2]), c2: colVersNum(m[3]), l2: Number(m[4]) });
  return sortie;
}

/**
 * Lit le classeur d'après le plan. Rend { lignes, ignorees, onglets, onglets_ignores } : `lignes` = les lignes reconnues (valeurs lues, pas encore jugées) ; `ignorees` = ce qui a été laissé de côté,
 * avec la raison (sous-total, cellule fusionnée, montant en texte…). Jamais une exception pour une ligne : seulement pour un fichier qui n'est pas un classeur.
 */
export function lireClasseurReprise(octets, planBrut) {
  const plan = planBrut?.zones && planBrut?.alias instanceof Map ? planBrut : validerPlan(planBrut);
  let cl;
  try { cl = ouvrirClasseur(octets); } catch (e) { non('classeur_illisible', typeof e?.message === 'string' && e.name === 'ErreurPrevisionnel' ? e.message : 'Ce fichier n’est pas un classeur Excel (.xlsx) lisible.'); }
  if (/<workbookPr\b[^>]*\bdate1904\s*=\s*"(?:1|true)"/i.test(cl.texte('xl/workbook.xml') ?? '')) non('date1904', 'Ce classeur compte les dates à partir de 1904 (réglage Excel pour Mac ancien) : je ne le lis pas pour ne pas décaler les dates de quatre ans. Enregistre-le avec le calcul des dates « 1900 » (Fichier > Options > Options avancées) puis recommence.');
  const chaines = cl.lesChaines();
  const lignes = [];
  const ignorees = [];
  const onglets = [];
  const onglets_ignores = [];
  for (const f of cl.feuilles) {
    const mois = moisDeOnglet(f.nom, plan);
    if (!mois) { onglets_ignores.push(f.nom); continue; }
    onglets.push({ nom: f.nom, mois });
    const modele = cl.modeleDe(f);
    const fusions = fusionsDe(modele);
    for (const zone of plan.zones) {
      for (const l of modele.lignes) {
        if (l.num < zone.premiere_ligne || (zone.derniere_ligne !== null && l.num > zone.derniere_ligne)) continue;
        const parCol = new Map(l.cellules.map((c) => [c.col, c]));
        const lu = {};
        for (const [champ, col] of Object.entries(zone.colonnes)) lu[champ] = valeurCellule(parCol.get(col), chaines);
        if (Object.values(lu).every(vide)) continue;
        const base = { onglet: mois, nom_onglet: f.nom, zone: zone.nom, ligne_excel: l.num };
        const colsLues = Object.values(zone.colonnes);
        if (fusions.some((m) => l.num >= m.l1 && l.num <= m.l2 && (m.c2 > m.c1 || m.l2 > m.l1) && colsLues.some((c) => c >= m.c1 && c <= m.c2))) { ignorees.push({ ...base, motif: 'cellule_fusionnee' }); continue; }
        if (Object.values(lu).some((v) => v && typeof v === 'object' && v.erreur)) { ignorees.push({ ...base, motif: 'montant_illisible' }); continue; }
        lignes.push({ ...base, sens_defaut: zone.sens_par_defaut, valeurs: lu });
      }
    }
  }
  return { lignes, ignorees, onglets, onglets_ignores };
}

// ————— Du brut au lot —————
const distance = (a, b) => {   // Levenshtein, bornée à 2 (assez pour « une lettre de différence »)
  if (Math.abs(a.length - b.length) > 1) return 2;
  const m = a.length; const n = b.length;
  let prec = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cur;
  }
  return prec[n];
};
const numeroNormalise = (n) => texteNormalise(n).replace(/\s/g, '');

/** Le signe d'une ligne : +1 = on reçoit (à recevoir), -1 = on paie (à payer). Client + facture = +1 ; avoir inverse (spec §5). */
export const signeDe = (sens, avoir) => (sens === 'client' ? 1 : -1) * (avoir ? -1 : 1);

function ligneCanonique(l) {
  return { cle: l.cle, societe: l.societe, sens: l.sens, numero: l.numero, date_piece: l.date_piece, montant: l.montant, avoir: l.avoir, echeance: l.echeance, moyen: l.moyen, etat: l.etat, regle_le: l.regle_le, source: l.source };
}
/** L'empreinte du lot : un résumé des lignes (triées par clé, champs dans un ordre fixe) : le serveur la recalcule, un lot modifié à la main est refusé. */
export function empreinteDesLignes(lignes) {
  return sha256(JSON.stringify([...lignes].sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0)).map(ligneCanonique)));
}
/** Les totaux d'un lot, recalculés des lignes (centimes) : non payé à payer, non payé à recevoir, délégation, et les nombres. */
export function totauxDesLignes(lignes) {
  const t = { nb: lignes.length, nb_payees: 0, nb_non_payees: 0, a_payer: 0, a_recevoir: 0, delegation: 0 };
  for (const l of lignes) {
    if (l.etat === 'paye') { t.nb_payees += 1; continue; }
    t.nb_non_payees += 1;
    if (l.etat === 'delegation') t.delegation += l.montant;
    else if (signeDe(l.sens, l.avoir) > 0) t.a_recevoir += l.montant;
    else t.a_payer += l.montant;
  }
  return t;
}

/**
 * Juge les lignes lues et fabrique { lot, aRelire, rapport }.
 *  - `lot` : { version, cree_le, empreinte, totaux, lignes } (ce que la base reprend) ;
 *  - `aRelire` : la liste à relire (une entrée par ligne laissée de côté ou à vérifier) ;
 *  - `rapport` : les nombres et la PREUVE des totaux (jamais un nom ni un montant par ligne).
 * `attendu` : { a_payer, a_recevoir } en centimes (le total non payé lu sur le classeur lui-même par la personne), ou rien : la preuve dit alors « non comparée ».
 */
export function preparerReprise(lu, planBrut, { aujourdhui, attendu = null } = {}) {
  const plan = planBrut?.zones && planBrut?.alias instanceof Map ? planBrut : validerPlan(planBrut);
  if (typeof aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(aujourdhui)) non('date_obligatoire', 'La date du jour est obligatoire.');
  const aRelire = [];
  const note = (e, motif, plus = {}) => aRelire.push({ motif, gravite: MOTIFS[motif][0], onglet: e.onglet ?? null, ligne_excel: e.ligne_excel ?? null, societe: e.societe_brut ?? null, numero: e.numero ?? null, date_piece: e.date_piece ?? null,
    montant: e.montant_lu ?? null, echeance: e.echeance ?? null, etat: e.etat_brut ?? null, moyen: e.moyen_brut ?? null, non_paye: e.non_paye === true, ...plus });

  // 1. Les lignes ignorées à la lecture.
  for (const i of lu.ignorees) note({ onglet: i.onglet, ligne_excel: i.ligne_excel }, i.motif);

  // 2. Chaque ligne lue : société, montant, dates, état, moyen, sens, avoir.
  const candidates = [];
  for (const e of lu.lignes) {
    const v = e.valeurs;
    const societeBrut = texteDe(v.societe);
    const etatBrut = texteDe(v.etat);
    const etatNorm = texteNormalise(etatBrut);
    const ctx = { onglet: e.onglet, ligne_excel: e.ligne_excel, societe_brut: societeBrut || null, etat_brut: etatBrut || null, non_paye: !plan.etats.payes.includes(etatNorm) };
    const norm = texteNormalise(societeBrut);
    if (norm !== '' && plan.mots_sous_total.some((m) => norm === m || norm.startsWith(`${m} `))) { note(ctx, 'sous_total'); continue; }
    if (vide(v.montant)) {
      if (norm === '') { note(ctx, 'sous_total'); continue; }   // ni nom ni montant mais autre chose (une date seule) : une ligne de mise en page
      note(ctx, 'sans_montant'); continue;
    }
    if (typeof v.montant !== 'number') { note({ ...ctx, montant_lu: null }, 'montant_illisible'); continue; }
    const centimes = centimesExacts(v.montant);
    if (centimes === null) { note({ ...ctx, montant_lu: null }, Number.isFinite(v.montant) ? 'montant_trop_precis' : 'montant_illisible'); continue; }
    if (!Number.isSafeInteger(centimes) || Math.abs(centimes) > CENTIMES_MAX_LOT) { note(ctx, 'montant_illisible'); continue; }
    if (norm === '') {
      // Une ligne avec un montant mais sans société : un sous-total (rien d'autre dans la ligne) ou une ligne à compléter.
      const autre = [v.numero, v.date_piece, v.echeance, v.etat].some((x) => !vide(x));
      if (!autre) { note({ ...ctx, montant_lu: centimes }, 'sous_total'); continue; }
      note({ ...ctx, numero: texteDe(v.numero) || null, montant_lu: centimes }, 'sans_societe'); continue;
    }
    if (plan.mots_certificat.some((m) => norm === m || norm.startsWith(`${m} `))) { note({ ...ctx, numero: texteDe(v.numero) || null, montant_lu: centimes }, 'societe_certificat'); continue; }

    const alias = plan.alias.get(nomSimple(societeBrut));
    const societe = (alias ?? societeBrut).slice(0, 200);
    const numero = texteDe(v.numero) || null;
    const avert = [];
    let datePiece = null; let echeance = null; let regleLe = null;
    const dateOuVide = (x) => { if (vide(x)) return null; const d = lireDate(x); if (!d) avert.push('date_illisible'); return d; };
    datePiece = dateOuVide(v.date_piece);
    echeance = dateOuVide(v.echeance);
    const regleBrut = v.regle_le;
    if (!vide(regleBrut)) regleLe = lireDate(regleBrut);

    // L'état : payé, délégation, à payer (vide ou listé) ; autre chose = à compléter.
    let etat;
    if (etatNorm === '' || plan.etats.a_payer.includes(etatNorm)) etat = 'a_payer';
    else if (plan.etats.payes.includes(etatNorm)) etat = 'paye';
    else if (plan.etats.delegation.includes(etatNorm)) etat = 'delegation';
    else { note({ ...ctx, numero, montant_lu: centimes }, 'etat_inconnu'); continue; }
    if (etat === 'paye' && !regleLe) {
      // Un classeur écrit parfois la date de paiement dans la même case que l'état : on ne devine pas.
      note({ ...ctx, numero, montant_lu: centimes }, 'paye_sans_date'); continue;
    }
    if (etat === 'paye' && regleLe > aujourdhui) { note({ ...ctx, numero, montant_lu: centimes, non_paye: true }, 'paiement_futur'); continue; }   // jamais cochée payée dans le futur
    if (etat !== 'paye') regleLe = null;

    // Le moyen.
    let moyen = null;
    const moyenBrut = texteDe(v.moyen);
    if (moyenBrut !== '') {
      const n = texteNormalise(moyenBrut);
      moyen = MOYENS_LOT.find((m) => plan.moyens[m].includes(n)) ?? null;
      if (!moyen) avert.push('moyen_inconnu');
    }

    // Le sens : le plan (par nom de société), sinon la zone ; autre chose = à compléter.
    const sens = plan.sens_societes.get(nomSimple(societe)) ?? plan.sens_societes.get(nomSimple(societeBrut)) ?? e.sens_defaut ?? null;
    if (!sens) { note({ ...ctx, numero, montant_lu: centimes }, 'sens_inconnu'); continue; }
    const avoir = centimes !== 0 && (centimes > 0) !== (plan.signes[sens] === 'positif');

    if (!numero && !datePiece) avert.push('sans_numero_ni_date');
    candidates.push({
      non_paye: etat !== 'paye', onglet: e.onglet, ligne_excel: e.ligne_excel, zone: e.zone, societe_brut: societeBrut, societe, simple: nomSimple(societe), sens, numero, date_piece: datePiece, echeance, montant: Math.abs(centimes), montant_lu: centimes, avoir,
      etat, regle_le: regleLe, moyen, moyen_brut: moyenBrut || null, etat_brut: etatBrut || null, avert,
    });
  }

  // 3. Les orthographes : même nom simplifié = réunies (le nom le plus écrit l'emporte) ; très proches = signalées, jamais réunies.
  const parSimple = new Map();
  for (const c of candidates) { if (!parSimple.has(c.simple)) parSimple.set(c.simple, new Map()); const m = parSimple.get(c.simple); m.set(c.societe, (m.get(c.societe) ?? 0) + 1); }
  const canonique = new Map();
  for (const [simple, noms] of parSimple) {
    const tries = [...noms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'));
    canonique.set(simple, tries[0][0]);
    if (noms.size > 1) note({ societe_brut: tries.map((x) => x[0]).join(' / ') }, 'orthographes_reunies');
  }
  for (const c of candidates) c.societe = canonique.get(c.simple);
  // Une même société classée dans les DEUX sens (deux zones de sens différents) : jamais reprise à l'envers, ni au hasard : toutes ses lignes vont à compléter.
  const sensParSimple = new Map();
  for (const c of candidates) { if (!sensParSimple.has(c.simple)) sensParSimple.set(c.simple, new Set()); sensParSimple.get(c.simple).add(c.sens); }
  const conflits = new Set([...sensParSimple].filter(([, set]) => set.size > 1).map(([k]) => k));
  if (conflits.size > 0) {
    for (const c of candidates.filter((x) => conflits.has(x.simple))) note({ ...c, societe_brut: c.societe_brut, montant_lu: c.montant_lu }, 'sens_conflit');
    candidates.splice(0, candidates.length, ...candidates.filter((x) => !conflits.has(x.simple)));
  }
  const simples = [...parSimple.keys()].sort();
  for (let i = 0; i < simples.length; i++) for (let j = i + 1; j < simples.length; j++) {
    // Deux noms qui ne diffèrent que par leur DERNIER signe (« Société A » / « Société B », « Lot 1 » / « Lot 2 ») sont presque toujours deux sociétés : on ne les signale pas.
    const memeDebut = simples[i].length === simples[j].length && simples[i].slice(0, -1) === simples[j].slice(0, -1);
    if (!memeDebut && simples[i].length >= 8 && simples[j].length >= 8 && distance(simples[i], simples[j]) <= 1) note({ societe_brut: `${canonique.get(simples[i])} / ${canonique.get(simples[j])}` }, 'orthographe_proche');
  }

  // 4. Les doublons : même société + numéro (sans numéro : société + montant + date) ; l'onglet le plus récent gagne.
  const groupes = new Map();
  for (const c of candidates) {
    // Le signe (facture ou avoir) fait partie de la clé : une facture et son avoir ne se confondent jamais. Sans numéro NI date : rien ne permet de reconnaître une copie, on ne fusionne JAMAIS.
    const signe = c.avoir ? 'a' : 'f';
    const cle = c.numero ? `${c.simple}|n|${numeroNormalise(c.numero)}|${signe}`
      : (c.date_piece ? `${c.simple}|m|${c.montant}|${c.date_piece}|${signe}` : `${c.simple}|u|${c.montant}|${signe}|${c.onglet}|${c.ligne_excel}`);
    c.cle_source = cle;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(c);
  }
  const gagnantes = [];
  for (const [, g] of groupes) {
    g.sort((a, b) => (a.onglet < b.onglet ? 1 : a.onglet > b.onglet ? -1 : 0) || (a.ligne_excel - b.ligne_excel));
    const [gagne, ...autres] = g;
    gagnantes.push(gagne);
    for (const p of autres) {
      const motif = p.onglet === gagne.onglet ? 'doublon_meme_onglet' : ((p.etat === 'paye') !== (gagne.etat === 'paye') ? 'doublon_etats' : 'doublon_onglet');
      note(p, motif);
    }
  }

  // 5. Ce qu'on reprend : tout ce qui n'est pas payé, plus les lignes payées des onglets de l'année de départ ; la date de la ligne payée plus ancienne est comptée, pas reprise.
  const reprises = [];
  let payeesAvant = 0;
  for (const c of gagnantes.sort((a, b) => (a.onglet < b.onglet ? -1 : a.onglet > b.onglet ? 1 : a.ligne_excel - b.ligne_excel))) {
    if (c.etat === 'paye' && Number(c.onglet.slice(0, 4)) < plan.annee_debut) { payeesAvant += 1; continue; }
    for (const a of c.avert) note(c, a);
    reprises.push(c);
  }

  const lignes = reprises.map((c) => ({
    cle: sha256(c.cle_source).slice(0, 32), societe: c.societe, sens: c.sens, numero: c.numero, date_piece: c.date_piece, montant: c.montant, avoir: c.avoir, echeance: c.echeance,
    moyen: c.moyen, etat: c.etat, regle_le: c.regle_le, source: c.onglet,
  }));
  const totaux = totauxDesLignes(lignes);

  // 6. La preuve : le total non payé repris doit être égal, à l'euro, à celui du classeur ; et aucune ligne non payée ne doit rester de côté.
  // Ce qui reste de côté et pouvait être une facture non payée : les lignes « à compléter » non payées, et celles dont le montant n'a pas pu être lu (leur montant n'est pas connu).
  const decote = aRelire.filter((r) => (r.gravite === 'a_completer' && r.non_paye) || ['cellule_fusionnee', 'montant_illisible', 'sans_montant', 'montant_trop_precis'].includes(r.motif));
  const reste = { nb: decote.length, total_absolu: decote.reduce((somme, r) => somme + (r.montant === null ? 0 : Math.abs(r.montant)), 0) };
  const repris = { a_payer: totaux.a_payer, a_recevoir: totaux.a_recevoir, delegation: totaux.delegation };
  let statut = 'non_comparee';
  const ecarts = {};
  if (attendu) {
    let compares = 0;
    statut = 'ok';
    for (const k of ['a_payer', 'a_recevoir']) {
      if (attendu[k] === undefined || attendu[k] === null) continue;
      compares += 1;
      ecarts[k] = repris[k] - attendu[k];
      if (ecarts[k] !== 0) statut = 'ecart';
    }
    if (compares === 0) statut = 'non_comparee';   // un « attendu » vide n'est pas une preuve
    else if (statut === 'ok' && reste.nb > 0) statut = 'incomplete';
  }
  const lot = { version: VERSION_LOT, cree_le: aujourdhui, empreinte: empreinteDesLignes(lignes), totaux, lignes };
  const comptes = {};
  for (const r of aRelire) comptes[r.motif] = (comptes[r.motif] ?? 0) + 1;
  const rapport = {
    onglets_lus: lu.onglets.length, onglets_ignores: lu.onglets_ignores.length, lignes_lues: lu.lignes.length, lignes_reprises: lignes.length, payees_avant_annee_debut: payeesAvant,
    a_relire: aRelire.length, par_motif: comptes, totaux, preuve: { statut, repris, attendu: attendu ?? null, ecarts, laisse_de_cote: reste },
  };
  return { lot, aRelire, rapport };
}

// ————— Le lot, vu par le serveur —————
/** La demande est mal formée. */
export class LotInvalide extends Error { constructor(code = 'reprise_fichier_invalide', raison = 'Le lot n’est pas valide.') { super('lot invalide'); this.name = 'LotInvalide'; this.code = code; this.raison = raison; } }
const lotNon = (code, raison) => { throw new LotInvalide(code, raison); };
const DATE_LOT = /^(\d{4})-(\d{2})-(\d{2})$/;
const dateLot = (v, quoi = 'une date') => { if (typeof v !== 'string') return lotNon(undefined, `Le lot contient ${quoi} illisible.`); const m = DATE_LOT.exec(v); if (!m || !dateReelle(Number(m[1]), Number(m[2]), Number(m[3]))) return lotNon(undefined, `Le lot contient ${quoi} qui n’existe pas.`); return v; };
const dateLotOuNull = (v, quoi) => (v === null || v === undefined ? null : dateLot(v, quoi));
const texteLot = (v, max, quoi = 'un texte') => { if (typeof v !== 'string') return lotNon(undefined, `Le lot contient ${quoi} illisible.`); const t = v.trim(); return t.length >= 1 && t.length <= max && t === v ? t : lotNon(undefined, `Le lot contient ${quoi} vide, avec des espaces en trop ou de plus de ${max} signes.`); };
const texteLotOuNull = (v, max, quoi) => (v === null || v === undefined ? null : texteLot(v, max, quoi));

/**
 * Vérifie un lot reçu (jamais cru sur parole) : forme, valeurs, doublons de clés, empreinte et totaux RECALCULÉS. Rend le lot propre. Lève LotInvalide (`reprise_fichier_invalide`,
 * ou `reprise_totaux` si les totaux écrits ne sont pas ceux des lignes).
 */
export function validerLot(lot) {
  if (!objet(lot) || Object.keys(lot).some((k) => !['version', 'cree_le', 'empreinte', 'totaux', 'lignes'].includes(k))) lotNon();
  if (lot.version !== VERSION_LOT) lotNon();
  const creeLe = dateLot(lot.cree_le);
  if (!Array.isArray(lot.lignes) || lot.lignes.length < 1) lotNon(undefined, 'Le lot est vide : aucune ligne à reprendre.');
  if (lot.lignes.length > LIGNES_LOT_MAX) lotNon(undefined, `Le lot a plus de ${LIGNES_LOT_MAX} lignes : une reprise en accepte ${LIGNES_LOT_MAX} au plus.`);
  const vus = new Set();
  const lignes = lot.lignes.map((l) => {
    if (!objet(l) || Object.keys(l).length !== 12 || Object.keys(ligneCanonique(l)).some((k) => !(k in l))) lotNon();
    const cle = texteLot(l.cle, 64, 'une clé de ligne');
    if (!/^[0-9a-f]{16,64}$/.test(cle) || vus.has(cle)) lotNon(undefined, 'Le lot contient une clé de ligne en double ou mal formée.');
    vus.add(cle);
    if (!SENS_LOT.includes(l.sens) || !ETATS_LOT.includes(l.etat) || typeof l.avoir !== 'boolean') lotNon();
    if (!Number.isSafeInteger(l.montant) || l.montant < 0 || l.montant > CENTIMES_MAX_LOT) lotNon();
    if (l.moyen !== null && !MOYENS_LOT.includes(l.moyen)) lotNon();
    const regleLe = dateLotOuNull(l.regle_le, 'une date de paiement');
    if ((l.etat === 'paye') !== (regleLe !== null)) lotNon();
    if (l.source !== null && !(typeof l.source === 'string' && /^\d{4}-\d{2}$/.test(l.source))) lotNon();
    return { cle, societe: texteLot(l.societe, 200, 'un nom de société'), sens: l.sens, numero: texteLotOuNull(l.numero, 100, 'un numéro de facture'), date_piece: dateLotOuNull(l.date_piece, 'une date de facture'), montant: l.montant, avoir: l.avoir, echeance: dateLotOuNull(l.echeance, 'une échéance'),
      moyen: l.moyen, etat: l.etat, regle_le: regleLe, source: l.source };
  });
  if (typeof lot.empreinte !== 'string' || lot.empreinte !== empreinteDesLignes(lignes)) lotNon();
  const t = totauxDesLignes(lignes);
  if (!objet(lot.totaux) || ['nb', 'nb_payees', 'nb_non_payees', 'a_payer', 'a_recevoir', 'delegation'].some((k) => lot.totaux[k] !== t[k]) || Object.keys(lot.totaux).length !== 6) lotNon('reprise_totaux');
  return { version: VERSION_LOT, cree_le: creeLe, empreinte: lot.empreinte, totaux: t, lignes };
}

/** La phrase que la personne recopie pour confirmer : le nombre est celui des lignes RÉELLEMENT nouvelles (la base le compte, et la base compare). */
export const phraseDeConfirmation = (nouvelles) => `REPRENDRE ${nouvelles} LIGNES`;
/** Le nom court d'une reprise (pour la retrouver et l'annuler) : les 12 premiers signes de l'empreinte. */
export const identifiantReprise = (empreinte) => String(empreinte).slice(0, 12);

// ————— La liste à relire (un fichier tableur : CSV, séparateur « ; », UTF-8 avec marque, s'ouvre dans Excel) —————
const COLONNES_RELIRE = ['Gravité', 'Pourquoi', 'Onglet', 'Ligne du classeur', 'Société', 'N° facture', 'Date de la facture', 'Montant', 'Échéance', 'État lu', 'Moyen lu'];
const proteger = (v) => {
  let t = v === null || v === undefined ? '' : String(v);
  // Une case qui commencerait par = + @ (ou - suivi d'une lettre, d'une parenthèse ou d'un signe) serait lue comme une formule par Excel. Un montant négatif (-12,50) est légitime : on le laisse.
  if (/^[=+@\t\r]/.test(t) || /^-(?![\d\s]*(?:[.,]\d+)?\s*€?\s*$)/.test(t)) t = `'${t}`;
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const jourFr = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const ordreGravite = { a_completer: 0, a_verifier: 1, information: 2 };
/** La liste à relire en CSV : les lignes à compléter d'abord, puis à vérifier, puis les informations. */
export function listeARelireEnCsv(aRelire) {
  const tri = [...aRelire].sort((a, b) => ordreGravite[a.gravite] - ordreGravite[b.gravite] || String(a.onglet ?? '').localeCompare(String(b.onglet ?? '')) || (a.ligne_excel ?? 0) - (b.ligne_excel ?? 0));
  const lignes = tri.map((r) => [GRAVITES[r.gravite], MOTIFS[r.motif][1], r.onglet ?? '', r.ligne_excel ?? '', r.societe ?? '', r.numero ?? '', jourFr(r.date_piece), r.montant === null || r.montant === undefined ? '' : enEuros(r.montant),
    jourFr(r.echeance), r.etat ?? '', r.moyen ?? ''].map(proteger).join(';'));
  return `﻿${[COLONNES_RELIRE.join(';'), ...lignes].join('\r\n')}\r\n`;
}
