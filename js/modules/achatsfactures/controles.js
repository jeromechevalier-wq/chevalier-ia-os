// Les vérifications automatiques d'une facture (« Nos contrôles ») : fonctions PURES, sans aucun appel externe (module Achats « Factures », 25/11/2026, PR 8a).
// La lecture du PDF (IA) est faite en amont et rangée dans `facture.extraction` : ici on ne fait que la lire (l'annuaire officiel n'est plus consulté ici depuis le 12/12/2026).
// Recopié de l'appli d'origine : les règles et les messages ne changent pas. UNE différence voulue : l'identité du destinataire attendu (nom, SIREN, SIRET, mots de l'adresse)
// n'est PAS écrite dans ce fichier (dépôt public, aucune donnée d'un client) : elle est donnée par l'appelant (`identite`). Sans elle, le contrôle « Destinataire »
// est « indisponible » (gris, jamais vert) avec une phrase qui le dit.
import { dateFr, lecturePasFinie } from './logique.js';

const euros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

// ---------- Outils ----------

/** Minuscules, sans accents, sans ponctuation. */
export const normaliser = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Clé de Luhn (utilisée par les SIRET). */
export function luhnValide(chiffres) {
  if (!/^\d+$/.test(chiffres)) return false;
  let somme = 0;
  for (let i = 0; i < chiffres.length; i++) {
    let n = Number(chiffres[chiffres.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    somme += n;
  }
  return somme % 10 === 0;
}

/** Début des SIRET de La Poste : règle publique, ils ne répondent pas à la clé de Luhn. */
export const PREFIXE_SIRET_EXCEPTION = '356000000';

/** SIRET valide : 14 chiffres et clé de Luhn (exception : les SIRET de La Poste n'y répondent pas). */
export function siretValide(siret) {
  const s = siret.replace(/\s/g, '');
  if (!/^\d{14}$/.test(s)) return false;
  if (s.startsWith(PREFIXE_SIRET_EXCEPTION)) return true;
  return luhnValide(s);
}

const FORMES = new Set(['sas', 'sasu', 'sarl', 'eurl', 'sa', 'sci', 'snc', 'scop', 'ets', 'etablissements', 'ste', 'societe', 'entreprise', 'et', 'de', 'du', 'des']);
const jetons = (s) => normaliser(s).split(' ').filter((m) => m && !FORMES.has(m));

function dice(a, b) {
  const paires = (s) => { const r = []; for (let i = 0; i < s.length - 1; i++) r.push(s.slice(i, i + 2)); return r; };
  const pa = paires(a), pb = paires(b);
  if (!pa.length || !pb.length) return a === b ? 1 : 0;
  let commun = 0;
  const reste = [...pb];
  for (const p of pa) { const i = reste.indexOf(p); if (i >= 0) { commun++; reste.splice(i, 1); } }
  return (2 * commun) / (pa.length + pb.length);
}

/** Comparaison souple de deux noms d'entreprise : majuscules, accents et forme juridique ignorés ; un nom contenu dans l'autre ou très proche compte comme identique. */
export function nomsCoherents(a, b) {
  const ja = jetons(a), jb = jetons(b);
  if (!ja.length || !jb.length) return false;
  const [court, long] = ja.length <= jb.length ? [ja, jb] : [jb, ja];
  if (court.every((m) => long.includes(m))) return true;
  return dice(ja.join(''), jb.join('')) >= 0.85;
}

// Phrases communes (07/12/2026 : style court, pour un comptable, sans point final). « , réessayer » est un conseil retiré après décision (phraseApresDecision).
export const PHRASE_FOURNISSEUR_ECARTE = 'Fournisseur à compléter : la lecture avait pris le destinataire pour le fournisseur';
const PHRASE_SIRET_NON_LU = 'Non contrôlé : SIRET du fournisseur non lu';
const PHRASE_PRECEDENTES_ILLISIBLES = 'Non contrôlé : factures précédentes illisibles, réessayer';
export const PHRASE_IDENTITE_ABSENTE = 'SIREN à renseigner : Réglages > Mon espace > Identité légale';
export const PHRASE_IDENTITE_ILLISIBLE = 'Non contrôlé : identité de l’espace illisible';

// ---------- 1. Totaux ----------
/** `avoir` : les montants sont comparés en valeur absolue (un avoir peut être lu avec des montants négatifs ; la base les garde positifs). */
export function controleTotaux(x, avoir = false) {
  const base = { id: 'totaux', titre: 'Totaux' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  // Le format est « montant_* » ; les analyses rangées par notre moteur avant le 07/12/2026 disent « total_* » : acceptées sans relecture.
  const ht0 = x.montant_ht ?? x.total_ht, tva0 = x.montant_tva ?? x.total_tva, ttc0 = x.montant_ttc ?? x.total_ttc;
  const ht = avoir && ht0 != null ? Math.abs(ht0) : ht0, tva = avoir && tva0 != null ? Math.abs(tva0) : tva0, ttc = avoir && ttc0 != null ? Math.abs(ttc0) : ttc0;
  if (ht == null || tva == null || ttc == null) return { ...base, etat: 'indisponible', phrase: 'HT, TVA ou TTC non lu' };
  const ecartCentimes = Math.abs(Math.round(ht * 100) + Math.round(tva * 100) - Math.round(ttc * 100));
  if (ecartCentimes <= 2) return { ...base, etat: 'ok', phrase: `${euros(ht)} + ${euros(tva)} = ${euros(ttc)}` };
  return { ...base, etat: 'anomalie', phrase: `${euros(ht)} + ${euros(tva)} ≠ ${euros(ttc)} (écart ${euros(ecartCentimes / 100)})` };
}

// ---------- 2. SIRET du fournisseur ----------
/** 12/12/2026 : plus de contrôle dans l'annuaire officiel à l'acceptation (il était souvent en panne et bloquait la validation : « Non contrôlé : annuaire indisponible » exigeait un motif).
 *  Ce contrôle ne relit plus que le NUMÉRO lu sur la facture (présent, bonne longueur, clé de Luhn) et les doutes sur l'identité du fournisseur : aucun appel, aucune réponse d'annuaire.
 *  `_essai` (A41) est gardé dans la signature (les appelants le passent) mais ne change plus rien : sans annuaire, un fournisseur d'essai n'a plus de cas à part. */
export function controleSiret(x, _essai = false, nomFacture = null) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  // « À compléter » seulement tant que la facture n'a aucun fournisseur ; sinon le contrôle normal.
  if (a.includes('fournisseur_est_le_client') && x.fournisseur && !String(nomFacture ?? '').trim()) return { id: 'siret', titre: 'SIRET du fournisseur', etat: 'anomalie', phrase: PHRASE_FOURNISSEUR_ECARTE };
  const n = controleNumero(x);
  // Un numéro relu sur l'image de la facture (second appel à l'IA) : jamais vert, la personne le compare au PDF.
  const parImage = a.includes('identite_completee_par_image') ? (x.fournisseur?.siret ? 'SIRET' : x.fournisseur?.siren ? 'SIREN' : null) : null;
  const c = parImage ? { ...n, etat: n.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${n.phrase} ; ${parImage} relu sur l’image : à vérifier` } : n;
  const doute = a.includes('fournisseur_nom_du_client') ? 'l’entreprise qui reçoit la facture' : a.includes('fournisseur_egal_destinataire') ? 'le destinataire' : null;
  return doute ? { ...c, etat: c.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${c.phrase} ; fournisseur à vérifier : même nom que ${doute}` } : c;
}
function controleNumero(x) {
  const base = { id: 'siret', titre: 'SIRET du fournisseur' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  if (!x.fournisseur) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Fournisseur non lu' };
  const siret = String(x.fournisseur.siret ?? '').replace(/\s/g, '');
  if (!siret) {
    // La loi exige le SIREN, pas le SIRET : un SIREN valide seul est une alerte (agence pas identifiée), aucun numéro lisible est une anomalie.
    const sirenBrut = String(x.fournisseur.siren ?? '').replace(/\D/g, '');
    if (sirenDe(x)) return { ...base, etat: 'alerte', phrase: 'SIREN seul : agence à vérifier' };
    if (sirenBrut) return { ...base, etat: 'anomalie', phrase: `SIREN ${sirenBrut} invalide` };
    return { ...base, etat: 'anomalie', phrase: 'Ni SIREN ni SIRET sur la facture' };
  }
  if (!siretValide(siret)) return { ...base, etat: 'anomalie', phrase: `SIRET ${siret} invalide` };
  return { ...base, etat: 'ok', phrase: x.numero_saisi_a_la_main ? `SIRET saisi à la main : ${siret}` : `SIRET lu : ${siret}` };
}

// ---------- 3. Destinataire ----------
// Même liste et même règle que `memeNom` de functions/src/base/lecture-factures/moteur.js (à garder alignés).
export const FORMES_JURIDIQUES = new Set(['sas', 'sasu', 'sarl', 'eurl', 'sa', 'sci', 'snc', 'scop', 'selarl', 'earl', 'gaec', 'ei', 'eirl', 'scea', 'sca', 'scm', 'sccv', 'sel', 'selas', 'association']);
/**
 * Le nom d'une entreprise réduit à l'essentiel, pour le comparer : accents, majuscules, ponctuation et ESPACES ignorés, forme juridique retirée en tête
 * et en fin seulement (« Scop/Nom04 », « NOM 04 », « SCOP Nom04 » et « S.C.O.P. Nom04 » donnent tous « nom04 »). Jamais par morceau : « Nom04 Services »
 * donne « nom04services ». Un nom fait seulement d'une forme juridique donne '' (jamais reconnu).
 */
export function nomEssentiel(s) {
  const mots = normaliser(String(s ?? '').replace(/\./g, '')).split(' ').filter(Boolean);
  let [debut, fin] = [0, mots.length];
  while (debut < fin && FORMES_JURIDIQUES.has(mots[debut])) debut++;
  while (fin > debut && FORMES_JURIDIQUES.has(mots[fin - 1])) fin--;
  return mots.slice(debut, fin).join('');
}
/** Les formes juridiques écrites autour d'un nom (en tête et en fin), triées : « SCI Nom » → "sci". Sert à refuser le vert quand deux noms identiques n'ont pas la même forme (la SCI et la société d'exploitation sont deux entités). */
function formesDe(nom) {
  const mots = normaliser(String(nom ?? '').replace(/\./g, '')).split(' ').filter(Boolean);
  let [debut, fin] = [0, mots.length];
  while (debut < fin && FORMES_JURIDIQUES.has(mots[debut])) debut++;
  while (fin > debut && FORMES_JURIDIQUES.has(mots[fin - 1])) fin--;
  return [...mots.slice(0, debut), ...mots.slice(fin)].sort().join(' ');
}
/**
 * `identite` : { nom, noms: [...], siren, siret, adresseMots: [...] } de l'espace qui reçoit les factures, donnée par l'appelant (jamais écrite ici).
 * Sans identité (null) : « indisponible » (gris, jamais vert, pas « à confirmer »), avec la phrase qui explique pourquoi.
 */
export function controleDestinataire(x, identite = null) {
  const base = { id: 'destinataire', titre: 'Destinataire' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  if (identite?.illisible) return { ...base, etat: 'indisponible', phrase: PHRASE_IDENTITE_ILLISIBLE };
  if (!identite || !identite.siren) return { ...base, etat: 'indisponible', phrase: PHRASE_IDENTITE_ABSENTE };
  // Un nom reconnu reste orange (« nom concordant ») : seul un numéro SIREN ou SIRET identique, ou un nom identique avec l'adresse de la fiche (rue + code postal), donne le vert.
  const estNomConnu = (nom) => {
    const n = nomEssentiel(nom);
    return n !== '' && (identite.noms ?? []).some((c) => nomEssentiel(c) === n);
  };
  // Le vert « nom + adresse » : nom IDENTIQUE à un nom accepté de l'espace (aucun ajout deviné ; un établissement se déclare dans les noms acceptés), formes juridiques non contradictoires.
  const nomIdentique = (nom) => {
    const n = nomEssentiel(nom);
    const f = formesDe(nom);
    return n !== '' && (identite.noms ?? []).some((c) => nomEssentiel(c) === n && (f === '' || formesDe(c) === '' || f === formesDe(c)));
  };
  const d = x.destinataire ?? {}; // une extraction sans destinataire ne casse jamais la page
  const siren = d.siren?.replace(/\D/g, '') || (d.siret ? d.siret.replace(/\D/g, '').slice(0, 9) : '');
  const siret = d.siret?.replace(/\D/g, '') ?? '';
  if (siret && siret === identite.siret) return { ...base, etat: 'ok', phrase: `SIRET conforme : ${siret}` };
  if (siren === identite.siren) return { ...base, etat: 'ok', phrase: `SIREN conforme : ${siren}` };
  if (siren) return { ...base, etat: 'anomalie', phrase: `Autre numéro : ${siret || siren} (${d.nom ?? 'nom non lu'})` };
  const nomOk = !!d.nom && estNomConnu(d.nom);
  const adresse = d.adresse ? normaliser(d.adresse) : '';
  const entier = (m) => ` ${adresse} `.includes(` ${m} `); // adresse de la fiche : mots entiers (« 2 rue » n'est pas « 12 rue »)
  const adresseOk = !!adresse && ((identite.adresseMots ?? []).some((m) => adresse.includes(m)) || (identite.adresses ?? []).some((a) => entier(a.rue) && (!a.cp || entier(a.cp))));
  // Vert : nom identique à un nom accepté ET adresse de la fiche (rue en mots entiers ET code postal ; jamais la ville seule, jamais les mots d'adresse). Sinon, comme avant : orange.
  const adresseFiche = !!adresse && (identite.adresses ?? []).some((a) => a.rue && a.cp && entier(a.rue) && entier(a.cp));
  if (nomOk && adresseFiche && nomIdentique(d.nom)) return { ...base, etat: 'ok', phrase: 'Nom et adresse concordants' };
  if (nomOk || adresseOk) {
    const quoi = nomOk && adresseOk ? 'nom et adresse concordants' : nomOk ? 'nom concordant' : 'adresse concordante';
    return { ...base, etat: 'alerte', phrase: `Sans SIREN ni SIRET : ${quoi}` };
  }
  if (!d.nom && !d.adresse) return { ...base, etat: 'indisponible', phrase: 'Destinataire non lu' };
  return { ...base, etat: 'anomalie', phrase: `Adressée à « ${d.nom ?? 'inconnu'} »` };
}

/** A41 : le fournisseur de la facture est-il un fournisseur d'essai ? `essais` : { sirens: Set } lu à part (achatscommun/essai.js), ou null (colonne absente, illisible : non). */
export function factureDeFournisseurEssai(f, essais) {
  if (!essais?.sirens?.size) return false;
  const siren = f?.fournisseur_siren ?? sirenDe(f?.extraction ?? null);
  return !!siren && essais.sirens.has(siren);
}

// ---------- 4. Doublon ----------
/** SIREN du fournisseur : les 9 premiers chiffres d'un SIRET de 14 chiffres, sinon le SIREN de 9 chiffres ; la clé de Luhn doit être bonne ; null sinon (un SIRET à 13 chiffres ne donne rien). Même règle que la base (migration 008). */
export function sirenDe(x) {
  const siret = String(x?.fournisseur?.siret ?? '').replace(/\D/g, '');
  const siren = String(x?.fournisseur?.siren ?? '').replace(/\D/g, '');
  const candidat = siret.length === 14 ? siret.slice(0, 9) : siren.length === 9 ? siren : null;
  return candidat && luhnValide(candidat) ? candidat : null;
}

/**
 * M16 : LA seule aide « SIREN / SIRET affiché » (corrigé à la main, sinon lu). `etat` : la ligne de la vue v_factures_corrections_etat de cette facture
 * (absente : base sans la correction à la main, ou rien de corrigé : la facture est rendue telle quelle). Corrigé : la lecture brute ne compte plus, ni pour
 * le SIREN ni pour le SIRET (une correction de 9 chiffres laisse le SIRET vide). Un numéro différent du numéro lu retire aussi la réponse de l'annuaire :
 * elle parlait de l'ancien (depuis le 12/12/2026 le contrôle ne dit plus rien de spécial : l'annuaire n'est plus consulté).
 */
export function avecSirenAffiche(f, etat) {
  if (!f || !etat?.siren_saisi_a_la_main) return f;
  const siren = etat.fournisseur_siren_affiche ?? null;
  const siret = etat.fournisseur_siret_affiche ?? null;
  const chiffres = (v) => String(v ?? '').replace(/\D/g, '');
  const lu = f.extraction?.fournisseur;
  const siretLu = chiffres(lu?.siret).length === 14 ? chiffres(lu.siret) : '';
  const sirenLu = siretLu ? siretLu.slice(0, 9) : chiffres(lu?.siren);
  const extraction = { ...(f.extraction ?? {}), fournisseur: { ...(lu ?? {}), siren, siret } };
  if (chiffres(siret) !== siretLu || chiffres(siren) !== sirenLu) { delete extraction.annuaire; extraction.numero_saisi_a_la_main = true; }
  return { ...f, fournisseur_siren: siren, extraction };
}

/** Numéro normalisé : chaque groupe de caractères qui n'est ni lettre ni chiffre devient UN tiret, tirets de début et de fin retirés, majuscules ;
 *  zéros de tête retirés seulement si le numéro est entièrement numérique. « A-1 » ≠ « A1 », « 2026-1-12 » ≠ « 2026-11-2 », « 0012 » = « 12 ». null si vide.
 *  Même règle que la base (migration 008). */
export function numeroNormalise(n) {
  let v = String(n ?? '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase();
  if (/^[0-9]+$/.test(v)) v = v.replace(/^0+/, '') || '0';
  return v || null;
}

/** Rouge : même fournisseur (SIREN) et même numéro qu'une facture déjà acceptée (la base refuserait d'ailleurs l'acceptation).
 *  Orange : même numéro qu'une facture encore à valider, ou, sans numéro lu, même montant TTC et même date qu'une facture non refusée.
 *  Gris : SIREN non lu, ou ni numéro ni repli possible. Les factures refusées ne comptent pas. */
export function controleDoublon(f, autres) {
  const base = { id: 'doublon', titre: 'Doublon' };
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  // Gris, mais jamais vert : si on ne peut pas chercher un doublon, accepter demande un motif.
  if (!siren) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : SIRET du fournisseur non lu ou invalide' };
  if (autres === null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: PHRASE_PRECEDENTES_ILLISIBLES };
  const numero = f.numero_normalise ?? numeroNormalise(f.numero ?? f.extraction?.numero);
  const candidates = autres.filter((a) => a.id !== f.id && a.statut !== 'refusee');
  if (numero) {
    const memes = candidates.filter((a) => (a.numero_normalise ?? numeroNormalise(a.numero)) === numero);
    const acceptee = memes.find((a) => a.statut === 'acceptee');
    if (acceptee) return { ...base, etat: 'anomalie', phrase: `N° ${acceptee.numero ?? numero} déjà accepté` };
    if (memes.length) return { ...base, etat: 'alerte', phrase: `Doublon possible : n° ${memes[0].numero ?? numero} aussi à valider` };
    return { ...base, etat: 'ok', phrase: 'Aucun' };
  }
  if (f.montant_ttc != null && f.date_facture) {
    const m = candidates.find((a) => a.montant_ttc != null && Math.round(a.montant_ttc * 100) === Math.round(f.montant_ttc * 100) && a.date_facture === f.date_facture);
    if (m) return { ...base, etat: 'alerte', phrase: `Doublon possible : même TTC et même date que le n° ${m.numero ?? 'sans numéro'}` };
  }
  return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : n° de facture non lu' };
}

// ---------- Outils IBAN ----------
/** Longueur d'un IBAN selon le pays (liste du registre IBAN, recopiée de mémoire : un pays absent de la liste est traité comme « format invalide »). */
const LONGUEUR_IBAN = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28,
  EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26,
  IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18,
  NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23, TN: 24,
  TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/** IBAN normalisé : majuscules, sans espaces ni ponctuation ; null si vide. Même règle que la base (migration 007). */
export function normaliserIban(v) {
  const n = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return n || null;
}

/** Reste de la division par 97 du nombre formé en déplaçant les 4 premiers caractères à la fin (lettres = 10 à 35). */
function mod97(iban) {
  const r = iban.slice(4) + iban.slice(0, 4);
  let reste = 0;
  for (const c of r) {
    const v = c >= 'A' ? String(c.charCodeAt(0) - 55) : c;
    for (const d of v) reste = (reste * 10 + Number(d)) % 97;
  }
  return reste;
}

/** IBAN au bon format : pays connu, longueur du pays, clé de contrôle (modulo 97). Ne prouve rien sur le titulaire du compte. */
export function ibanValide(brut) {
  const iban = normaliserIban(brut);
  if (!iban || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  const longueur = LONGUEUR_IBAN[iban.slice(0, 2)];
  return longueur !== undefined && iban.length === longueur && mod97(iban) === 1;
}

const ibanFacture = (f) => f.iban_normalise ?? normaliserIban(f.extraction?.iban);
const aucunIban = 'Aucun IBAN lu';

// ---------- IBAN masqué et IBAN connu par l'historique (décision du 11/12/2026) ----------
/** Le mot d'un IBAN masqué par le fournisseur (des X à la place de chiffres : facture payée par prélèvement). */
export const PHRASE_IBAN_MASQUE = 'IBAN masqué (prélèvement)';
/**
 * IBAN masqué : un code pays, puis des chiffres et AU MOINS TROIS X d'affilée, et une clé de contrôle fausse (un vrai IBAN valide n'est jamais « masqué »).
 * Trois X d'affilée : un vrai IBAN valide n'en porte pas (la clé de contrôle serait fausse) (les lettres d'un IBAN étranger restent rares et jamais en série de X) ; « FR76 XXXX XXXX … 189 » l'est.
 */
export function ibanMasque(brut) {
  const n = normaliserIban(brut);
  if (!n || !/^[A-Z]{2}[0-9X]{2}[A-Z0-9]*$/.test(n) || !/X{3,}/.test(n.slice(2))) return false;
  return !ibanValide(n);
}

/** IBAN imprimé avec des signes de masque (étoiles, ronds, astérisques typographiques, dièses, points de suite « .. » ou « … ») : la normalisation retire ces signes, il ne reste qu'un IBAN TRONQUÉ ou sans pays. */
export const ibanEtoile = (brut) => /[*•●∗✱＊#…]|[.·]{2,}/.test(String(brut ?? ''));
/** IBAN PARTIEL : pays connu, clé fausse et plus court qu'un IBAN complet du pays (lecture tronquée ou IBAN masqué sur le document). */
export function ibanPartiel(brut) {
  const n = normaliserIban(brut);
  if (!n || ibanValide(n) || !/^[A-Z]{2}\d{2}/.test(n)) return false; // un mot (« NON », « France ») n'est pas un IBAN partiel
  const longueur = LONGUEUR_IBAN[n.slice(0, 2)];
  return longueur !== undefined && n.length < longueur;
}

// ---------- 5. IBAN : un seul contrôle, des avertissements simples (décision du 12/12/2026 : « IBAN différent » et « clé de contrôle incorrecte ») ----------
// Les virements ne se font pas avec notre outil : plus de vérification, de saisie à la main ni d'IBAN « faux » ; l'IBAN d'une facture est comparé à celui que les factures
// ACCEPTÉES du même fournisseur portaient (une facture non acceptée ne sert jamais de référence : sinon une fausse facture se validerait elle-même).
// L'alerte ne bloque rien et ne demande aucun motif (`sansMotif` : elle n'entre ni dans `alertesAffichees` ni dans les points d'attention de la décision).
/** La phrase de l'unique alerte IBAN. */
export const PHRASE_IBAN_DIFFERENT = 'IBAN différent de celui que ce fournisseur utilisait';
export const PHRASE_IBAN_IDENTIQUE = 'Identique à celui des factures acceptées de ce fournisseur';
/** IBAN COMPLET dont la clé de contrôle est fausse (souvent un IBAN mal lu par l'IA) : décision du 12/12/2026, GARDÉ en simple information (même famille que « IBAN différent » : sans motif, sans blocage), orange. */
export const PHRASE_IBAN_INVALIDE = 'Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF';
/** IBAN masqué sur le document (étoiles) ou lu en partie : état neutre, aucune alerte (décision du 13/12/2026 : l'alerte ne sonne que si l'IBAN CHANGE). */
export const PHRASE_IBAN_PARTIEL = 'IBAN non lisible en entier (masqué sur le document)';
export const BULLE_IBAN_PARTIEL = 'Le document imprime cet IBAN en partie masqué (ou la lecture n’en a pris qu’une partie) : il n’y a rien à comparer. L’IBAN lu est gardé tel quel ; l’alerte ne sonne que si un IBAN complet change.';
export const PHRASE_IBAN_RIEN_A_COMPARER = 'Aucun IBAN sur ses factures acceptées : rien à comparer';
/** `memeFournisseur` : les autres factures du même SIREN (null = lecture impossible). Sans lecture, sans SIRET, sans IBAN ou avec un IBAN masqué : gris, sans alerte. */
export function controleIban(f, memeFournisseur = []) {
  const base = { id: 'iban', titre: 'IBAN' };
  const iban = ibanFacture(f);
  if (!iban) return { ...base, etat: 'indisponible', phrase: aucunIban };
  if (ibanMasque(iban)) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE }; // gris, sans alerte (rien à payer sur cet IBAN)
  if (!ibanValide(iban) && (ibanEtoile(f.extraction?.iban) || ibanPartiel(iban))) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_PARTIEL, bulle: BULLE_IBAN_PARTIEL }; // gris « – ⓘ », compté « aucun point relevé »
  if (!ibanValide(iban)) return { ...base, etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_INVALIDE }; // information seule : n'entre ni dans les alertes ni dans les points à vérifier
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (!siren) return { ...base, etat: 'indisponible', phrase: PHRASE_SIRET_NON_LU };
  if (memeFournisseur === null) return { ...base, etat: 'indisponible', phrase: PHRASE_PRECEDENTES_ILLISIBLES };
  const connus = new Set(memeFournisseur.filter((a) => a.id !== f.id && a.statut === 'acceptee').map((a) => normaliserIban(a.iban_normalise)).filter((x) => !!x && !ibanMasque(x) && !ibanPartiel(x)));
  if (connus.size === 0) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER };
  if (connus.has(iban)) return { ...base, etat: 'ok', phrase: PHRASE_IBAN_IDENTIQUE };
  return { ...base, etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT };
}

// ---------- 9. Lignes ----------
/** Compare la somme des lignes lues au total HT.
 *  Gris simple : lignes non lues ou aucune ligne (cas normal d'une facture lue avant les lignes, d'un scan…), sans motif exigé.
 *  Gris « à confirmer » (traité comme une alerte, jamais vert) : lecture des lignes en échec (`lignes` null) ou état des lignes absent de la base.
 *  Vert : lignes lues et somme égale au total HT. Orange (jamais rouge) : somme différente. Pour un avoir, la valeur absolue de la somme est comparée au total HT. */
export function controleLignes(f, lignes) {
  return avecLecture(f.extraction_erreur ? null : f.extraction, controleSomme(f, lignes));
}
/** Ce que la lecture a signalé (rangé dans l'extraction) : jamais vert quand une alerte existe ; la lecture propre à un fournisseur est dite. La somme est déjà jugée par `controleSomme`. */
function avecLecture(x, c) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  const points = [];
  if (a.includes('documents_non_saisis')) points.push(`PDF à plusieurs documents : n° ${(x.documents_non_saisis ?? []).map((d) => d.numero).join(', ')} à saisir`);
  if (a.includes('lecture_par_code_incomplete') || a.includes('lecture_par_code_impossible')) points.push('lecture propre au fournisseur en échec : comparer avec le PDF');
  if (a.includes('remise_a_verifier')) points.push('remise à vérifier : comparer avec le PDF');
  if (a.includes('taux_tva_multiples')) points.push('plusieurs taux de TVA : taux des lignes non relevés');
  if (a.includes('pages_non_lues') || a.includes('pages_non_reconnues')) points.push('des pages du PDF ne sont pas lues');
  if (points.length) return { ...c, etat: c.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${c.phrase} ; ${points.join(' ; ')}` };
  return x?.regle_fournisseur && c.etat === 'ok' ? { ...c, phrase: `${c.phrase} (règle propre au fournisseur)` } : c;
}
function controleSomme(f, lignes) {
  const base = { id: 'lignes', titre: 'Lignes' };
  if (lignes === null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : lignes illisibles, réessayer' };
  const etat = f.lignes_etat;
  if (etat !== 'non_lues' && etat !== 'lues' && etat !== 'somme_ecart') return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : état des lignes inconnu' };
  if (etat === 'non_lues') return { ...base, etat: 'indisponible', phrase: 'Lignes non lues' };
  // État « lues » ou « somme_ecart » mais aucune ligne en base : incohérent, jamais vert.
  if (lignes.length === 0) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : lignes annoncées mais absentes' };
  if (f.montant_ht == null || f.lignes_somme_ht == null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : total HT non lu' };
  if (etat === 'lues') return { ...base, etat: 'ok', phrase: `${lignes.length} ligne${lignes.length > 1 ? 's' : ''} = total HT` };
  if (f.lignes_somme_ht == null || f.montant_ht == null) return { ...base, etat: 'alerte', phrase: 'Somme des lignes ≠ total HT' };
  const ecart = Math.abs(Math.round(Math.abs(f.lignes_somme_ht) * 100) - Math.round(Math.abs(f.montant_ht) * 100)) / 100;
  return { ...base, etat: 'alerte', phrase: `Somme des lignes ≠ total HT (écart ${euros(ecart)})` };
}

/** Message qui explique pourquoi la lecture automatique n'a rien donné (null si tout va bien). */
export function problemeLecture(f) {
  const pasFinie = lecturePasFinie(f);
  if (pasFinie) return pasFinie.phrase;
  if (f.extraction_erreur === 'pdf_trop_gros') return 'PDF trop gros : non lu';
  if (f.extraction_erreur?.startsWith('Relevé de factures')) return 'Relevé de factures, pas une facture';
  if (f.extraction_erreur) return 'Lecture automatique en échec';
  if (!f.extraction) return 'Facture non analysée';
  return null;
}

/** Les six vérifications actives (« Doublon » et « IBAN » ont besoin des autres factures du même fournisseur, null si leur lecture a échoué ; « Lignes » a besoin des lignes lues, null si leur lecture a échoué).
 *  `identite` : voir `controleDestinataire` (null = destinataire non vérifié).
 *  `fournisseurEssai` (A41) : le fournisseur de la facture est coché « fournisseur d'essai » (voir controleSiret). */
export function controlerFacture(f, memeFournisseur, lignes, identite = null, { fournisseurEssai = false } = {}) {
  const x = f.extraction_erreur ? null : f.extraction;
  const probleme = problemeLecture(f);
  const liste = [controleTotaux(x, f.type_document === 'avoir'), controleSiret(x, fournisseurEssai, f.fournisseur), controleDestinataire(x, identite)];
  const lues = probleme ? liste.map((c) => ({ ...c, phrase: probleme })) : liste;
  const doublon = controleDoublon({ id: f.id, numero: f.numero ?? null, montant_ttc: f.montant_ttc ?? null, date_facture: f.date_facture ?? null, fournisseur_siren: f.fournisseur_siren, numero_normalise: f.numero_normalise, extraction: x }, memeFournisseur);
  const e = { id: f.id, fournisseur_siren: f.fournisseur_siren, iban_normalise: f.iban_normalise, extraction: x };
  const iban = controleIban(e, memeFournisseur);
  return [...lues, doublon, probleme ? { ...iban, phrase: probleme } : iban, controleLignes(f, lignes)];
}

/** Phrase de synthèse en haut des vérifications. Ne dit jamais « facture sûre ». `decidee` : facture déjà acceptée ou refusée. */
export function synthese(controles, decidee = false) {
  // 12/12/2026 : l'avertissement d'IBAN (sansMotif) n'est PAS un point à vérifier : il est dit à part.
  const aPart = controles.filter((c) => c.sansMotif && c.etat === 'alerte');
  const comptes = controles.filter((c) => !(c.sansMotif && c.etat === 'alerte'));
  const anomalies = comptes.filter((c) => c.etat === 'anomalie').length;
  const points = anomalies + comptes.filter((c) => c.etat === 'alerte' || (c.aConfirmer && c.etat === 'indisponible')).length;
  const grises = comptes.filter((c) => c.etat === 'indisponible' && !c.aConfirmer).length;
  const s = (n) => (n > 1 ? 's' : '');
  const avert = aPart.length ? ` ; ${aPart.length} avertissement${s(aPart.length)} : ${aPart.map((c) => c.phrase).join(' ; ')}` : '';
  if (points > 0) return `${points} point${s(points)} ${decidee ? `relevé${s(points)}` : 'à vérifier'}${anomalies > 0 ? ` (dont ${anomalies} anomalie${s(anomalies)})` : ''}${avert}`;
  if (grises === comptes.length && !aPart.length) return 'Aucun contrôle possible : voir la facture';
  if (grises > 0) return `Aucun point relevé ; ${grises} contrôle${s(grises)} non fait${s(grises)}${avert}`;
  return `Aucun point relevé${avert}`;
}

/** Une fois la facture décidée (acceptée ou refusée), les conseils (« appeler le fournisseur », « réessayer ») n'ont plus de sens : ils sont retirés, le constat reste.
 *  Seul le texte change : l'état (vert, orange, rouge, gris) de chaque contrôle est gardé. */
export function phraseApresDecision(phrase) {
  return phrase.replace(/, réessayer$/, '');
}
export const controlesApresDecision = (controles) => controles.map((c) => ({ ...c, phrase: phraseApresDecision(c.phrase) }));

export const nombreAnomalies = (c) => c.filter((x) => x.etat === 'anomalie').length;

// ---------- Points affichés (alertes de la décision) : utilisés par la pastille des cartes ----------
export const TEXTE_MAX = 300;
export const ALERTES_MAX = 20;

/** Alertes réellement affichées (celles qui demandent un motif pour accepter) : les vérifications actives en orange (« alerte ») ou rouge (« anomalie »), et les grises « à confirmer » (vérification impossible sur un point grave : orange). Les autres grises sont ignorées, et le simple avertissement `sansMotif` (IBAN différent) aussi. */
export function alertesAffichees(controles) {
  return controles
    .filter((c) => !c.sansMotif && (c.etat === 'alerte' || c.etat === 'anomalie' || c.aConfirmer))
    .map((c) => ({ code: c.id.slice(0, TEXTE_MAX), niveau: c.etat === 'anomalie' ? 'rouge' : 'orange', message: (c.phrase.startsWith(c.titre) ? c.phrase : `${c.titre} : ${c.phrase}`).slice(0, TEXTE_MAX) }))
    .slice(0, ALERTES_MAX);
}
