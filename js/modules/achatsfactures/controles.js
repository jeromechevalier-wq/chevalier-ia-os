// Les vérifications automatiques d'une facture (« Nos contrôles ») : fonctions PURES, sans aucun appel externe (module Achats « Factures », 25/11/2026, PR 8a).
// La lecture du PDF (IA) et la recherche dans l'annuaire officiel sont faites par n8n et rangées dans `facture.extraction` : ici on ne fait que les lire.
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

// Phrases communes (07/12/2026 : style court, pour un comptable, sans point final). APPELER et « , réessayer » sont des conseils retirés après décision (phraseApresDecision).
const APPELER = ' ; appeler le fournisseur à un numéro déjà connu';
const LEQUEL = ' ; vérifier lequel payer';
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
/** A41 (29/11/2026) : phrase du contrôle SIRET pour un fournisseur d'essai (case de la fiche fournisseur, migration 027 ; seul le titulaire la coche). */
export const PHRASE_SIRET_ESSAI = 'Fournisseur de test : annuaire non consulté';
/** `essai` (A41) : le fournisseur de la facture est un fournisseur d'essai (fictif, scripts/facture-essai.js). Son SIRET (au bon format) n'est pas cherché dans l'annuaire :
 *  vert, avec PHRASE_SIRET_ESSAI, seulement quand l'annuaire a répondu « inconnu » (trouve === false). Garde-fou : jamais pour une entreprise que l'annuaire a TROUVÉE
 *  (une vraie entreprise cochée par erreur garde le contrôle normal), ni quand l'annuaire était en panne ou non interrogé (« non fait »). */
export function controleSiret(x, essai = false, nomFacture = null) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  // « À compléter » seulement tant que la facture n'a aucun fournisseur ; sinon le contrôle normal.
  if (a.includes('fournisseur_est_le_client') && x.fournisseur && !String(nomFacture ?? '').trim()) return { id: 'siret', titre: 'SIRET du fournisseur', etat: 'anomalie', phrase: PHRASE_FOURNISSEUR_ECARTE };
  const n = controleNumero(x, essai);
  // Un numéro relu sur l'image de la facture (second appel à l'IA) : jamais vert, la personne le compare au PDF.
  const parImage = a.includes('identite_completee_par_image') ? (x.fournisseur?.siret ? 'SIRET' : x.fournisseur?.siren ? 'SIREN' : null) : null;
  const c = parImage ? { ...n, etat: n.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${n.phrase} ; ${parImage} relu sur l’image : à vérifier` } : n;
  const doute = a.includes('fournisseur_nom_du_client') ? 'l’entreprise qui reçoit la facture' : a.includes('fournisseur_egal_destinataire') ? 'le destinataire' : null;
  return doute ? { ...c, etat: c.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${c.phrase} ; fournisseur à vérifier : même nom que ${doute}` } : c;
}
function controleNumero(x, essai) {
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
  const a = x.annuaire;
  // Relecture Fable (PR 830) : vert « essai » seulement si l'annuaire a répondu « inconnu » ; annuaire en panne ou non interrogé = « non fait », comme pour les autres.
  if (essai === true && a?.interroge && a.disponible !== false && a.trouve === false) return { ...base, etat: 'ok', essai: true, phrase: PHRASE_SIRET_ESSAI };
  if (!a && x.numero_saisi_a_la_main) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : numéro saisi à la main' };
  if (!a || !a.interroge || a.disponible === false) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : annuaire indisponible' };
  if (a.trouve === false) return { ...base, etat: 'anomalie', phrase: `SIRET ${siret} inconnu de l’annuaire` };
  if (a.actif === false) return { ...base, etat: 'anomalie', phrase: `Entreprise fermée : ${a.denomination ?? siret}` };
  if (a.actif == null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : activité inconnue de l’annuaire' };
  const nom = x.fournisseur.nom;
  const denomination = a.denomination;
  if (!nom || !denomination) return { ...base, etat: 'alerte', phrase: 'Active, dénomination non comparée' };
  if (!nomsCoherents(nom, denomination)) return { ...base, etat: 'alerte', phrase: `Dénomination différente : « ${nom} » sur la facture, « ${denomination} » à l’annuaire` };
  return { ...base, etat: 'ok', phrase: `Active : ${denomination}` };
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
/**
 * `identite` : { nom, noms: [...], siren, siret, adresseMots: [...] } de l'espace qui reçoit les factures, donnée par l'appelant (jamais écrite ici).
 * Sans identité (null) : « indisponible » (gris, jamais vert, pas « à confirmer »), avec la phrase qui explique pourquoi.
 */
export function controleDestinataire(x, identite = null) {
  const base = { id: 'destinataire', titre: 'Destinataire' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  if (identite?.illisible) return { ...base, etat: 'indisponible', phrase: PHRASE_IDENTITE_ILLISIBLE };
  if (!identite || !identite.siren) return { ...base, etat: 'indisponible', phrase: PHRASE_IDENTITE_ABSENTE };
  // Un nom reconnu reste orange (« nom concordant »), jamais vert : seul un numéro SIREN ou SIRET identique donne le vert.
  const estNomConnu = (nom) => {
    const n = nomEssentiel(nom);
    return n !== '' && (identite.noms ?? []).some((c) => nomEssentiel(c) === n);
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
 * elle parlait de l'ancien (le contrôle dit alors « Non contrôlé : numéro saisi à la main »).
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
 * IBAN masqué : un code pays, puis des chiffres et AU MOINS QUATRE X d'affilée, et une clé de contrôle fausse (un vrai IBAN valide n'est jamais « masqué »).
 * Quatre X d'affilée : un vrai IBAN n'en porte pas (les lettres d'un IBAN étranger restent rares et jamais en série de X) ; « FR76 XXXX XXXX … 189 » l'est.
 */
export function ibanMasque(brut) {
  const n = normaliserIban(brut);
  if (!n || !/^[A-Z]{2}[0-9X]{2}[A-Z0-9]*$/.test(n) || !/X{4,}/.test(n.slice(2))) return false;
  return !ibanValide(n);
}

/** Jour de mise en service des Achats d'un espace (« AAAA-MM-JJ », une vraie date), ou null (absent, mal écrit : rien ne change, toutes les alertes restent). */
export function jourMiseEnService(brut) {
  if (typeof brut !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(brut.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? brut.trim() : null;
}

/** L'instant (ISO, UTC) de minuit, heure de Paris, au jour de mise en service : une facture arrivée AVANT cet instant fait partie de l'historique. null si le jour est invalide. */
export function instantMiseEnService(jour) {
  const j = jourMiseEnService(jour);
  if (!j) return null;
  const [a, m, d] = j.split('-').map(Number);
  const utc = Date.UTC(a, m - 1, d);
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(utc)).reduce((x, q) => { x[q.type] = Number(q.value); return x; }, {});
  const ecart = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - utc; // avance de Paris sur UTC à cet instant (1 h l'hiver, 2 h l'été)
  return new Date(utc - ecart).toISOString();
}

/** Clé d'un couple (fournisseur, IBAN) de l'historique : le SIREN et l'IBAN normalisé. */
export const cleHistorique = (siren, iban) => `${siren}|${normaliserIban(iban)}`;

/** Le jour de mise en service s'il est EN VIGUEUR (minuit, heure de Paris, déjà passé), sinon null : une date dans le futur vaut « pas de date » (rien ne change). */
export function jourEnVigueur(brut, maintenant = Date.now()) {
  const j = jourMiseEnService(brut);
  const limite = instantMiseEnService(j);
  return j && limite && Date.parse(limite) <= maintenant ? j : null;
}

/**
 * L'historique d'un espace : { jour, cles: Set de cleHistorique } ou null (pas de date en vigueur, ou une lecture manque : comme avant).
 *  `factures` : lignes de la vue `factures` (id, statut, created_at, date_facture, iban_normalise, fournisseur_siren) ;
 *  `arrivees` : lignes de la vue v_factures_ibans_arrivee (facture_id, iban_normalise, premiere_arrivee_le : l'heure d'arrivée du PREMIER scan qui porte cet IBAN,
 *    écrite par l'horloge de la base, jamais par l'expéditeur, n8n ou un écran) ;
 *  `acceptees` : les factures ACCEPTÉES de l'espace (ou du fournisseur), toutes dates (statut, fournisseur_siren, iban_normalise).
 * Un couple (SIREN, IBAN) est « connu par l'historique » quand une facture au moins :
 *  - porte cet IBAN, et le scan qui le porte est ARRIVÉ chez nous avant minuit (heure de Paris) du jour de mise en service : on juge le scan qui porte l'IBAN,
 *    pas la facture (un 2e scan arrivé plus tard sur une vieille facture n'en profite jamais) ;
 *  - n'a jamais eu d'autre IBAN (une facture avec deux IBAN est écartée, quel que soit l'ordre d'arrivée) ;
 *  - est datée d'avant le jour de mise en service, n'est pas refusée, avec un IBAN à clé correcte et un SIREN à 9 chiffres ;
 * ET si aucune facture ACCEPTÉE de ce SIREN ne porte un AUTRE IBAN sans porter celui-ci (« IBAN différent des factures acceptées » passe toujours devant).
 * Une facture antidatée arrivée APRÈS la mise en service ne compte jamais : c'est l'heure d'arrivée chez nous qui décide, pas la date écrite sur le PDF.
 */
export function historiqueDepuisFactures(factures, arrivees, acceptees, jour, maintenant = Date.now()) {
  const j = jourEnVigueur(jour, maintenant);
  if (!j || !Array.isArray(arrivees) || !Array.isArray(acceptees)) return null;
  const avant = Date.parse(instantMiseEnService(j));
  const ibansDe = new Map(); // facture → Map(IBAN → heure d'arrivée du 1er scan qui le porte)
  for (const a of arrivees) {
    const i = normaliserIban(a?.iban_normalise);
    if (!a?.facture_id || !i) continue;
    if (!ibansDe.has(a.facture_id)) ibansDe.set(a.facture_id, new Map());
    const t = Date.parse(a.premiere_arrivee_le ?? '');
    const m = ibansDe.get(a.facture_id);
    m.set(i, Math.min(m.get(i) ?? Infinity, Number.isFinite(t) ? t : Infinity));
  }
  const accepteesDe = new Map(); // SIREN → IBAN des factures acceptées
  for (const a of acceptees) {
    const i = normaliserIban(a?.iban_normalise);
    if (a?.statut !== 'acceptee' || !a?.fournisseur_siren || !i) continue;
    if (!accepteesDe.has(a.fournisseur_siren)) accepteesDe.set(a.fournisseur_siren, new Set());
    accepteesDe.get(a.fournisseur_siren).add(i);
  }
  const cles = new Set();
  for (const f of factures ?? []) {
    const iban = normaliserIban(f?.iban_normalise);
    const siren = typeof f?.fournisseur_siren === 'string' && /^\d{9}$/.test(f.fournisseur_siren) ? f.fournisseur_siren : null;
    const date = typeof f?.date_facture === 'string' ? f.date_facture.slice(0, 10) : null;
    const cree = Date.parse(f?.created_at ?? '');
    if (!iban || !siren || !date || date >= j || !Number.isFinite(cree) || cree >= avant) continue;
    if (f.statut === 'refusee' || !ibanValide(iban)) continue;
    const ibans = ibansDe.get(f.id);
    if (!ibans || ibans.size !== 1 || !ibans.has(iban) || !(ibans.get(iban) < avant)) continue;
    const ok = accepteesDe.get(siren);
    if (ok && ok.size && !ok.has(iban)) continue;
    cles.add(cleHistorique(siren, iban));
  }
  return { jour: j, cles };
}
/** Le couple (SIREN, IBAN) est-il connu par l'historique ? (`historique` null : jamais.) */
export const connuParHistorique = (historique, siren, iban) => !!siren && !!historique?.cles?.has?.(cleHistorique(siren, iban));
/** La raison écrite sous « IBAN connu par l'historique ». */
export const raisonHistorique = (historique) => `Lu sur une facture reçue avant la mise en service du ${dateFr(historique?.jour ?? null)}`;

// `ibansConfirmes` : la liste des vérifications d'IBAN (table ibans_confirmes) ; `ibansFaux` : la liste des IBAN déclarés faux (table ibans_faux, migration 019 ; vide chez
// Supabase ou tant que 019 n'est pas installée). null = lecture impossible (jamais de vert sur les contrôles d'IBAN) ; undefined n'est accepté que par les contrôles d'IBAN pris seuls (= liste vide).
const confirmationsDe = (liste, iban) => (liste ?? []).filter((c) => normaliserIban(c.iban) === iban);
const indisponibleSiVerrou = (c, liste, faux) =>
  (liste === null || faux === null) && c.etat === 'ok' ? { ...c, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : liste des IBAN vérifiés illisible, réessayer' } : c;

// ---------- 5. IBAN ----------
export function controleIban(f) {
  const base = { id: 'iban', titre: 'IBAN' };
  const iban = ibanFacture(f);
  if (!iban) return { ...base, etat: 'indisponible', phrase: aucunIban };
  if (ibanMasque(iban)) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE }; // 11/12/2026 : gris, sans alerte (rien à payer sur cet IBAN)
  if (!ibanValide(iban)) return { ...base, etat: 'anomalie', phrase: 'IBAN invalide : comparer avec le PDF' };
  if (!iban.startsWith('FR')) return { ...base, etat: 'alerte', phrase: `IBAN étranger (${iban.slice(0, 2)}), format valide` };
  return { ...base, etat: 'ok', phrase: 'Format valide' };
}

// ---------- États de l'IBAN (PR A15-1, lexique IBAN de docs/consignes-ui.md) ----------
/** Les états d'un IBAN pour un fournisseur, avec le mot du lexique et la couleur des contrôles (ok = vert, alerte = orange, anomalie = rouge, neutre = gris).
 *  11/12/2026 (décision du titulaire) : « IBAN connu par l'historique » (vert : lu sur une facture reçue avant la mise en service, jamais vérifié par une personne)
 *  et « IBAN masqué (prélèvement) » (gris, sans alerte). */
export const ETATS_IBAN = Object.freeze({
  verifie: Object.freeze({ mot: 'IBAN vérifié', couleur: 'ok' }),
  a_verifier: Object.freeze({ mot: 'IBAN à vérifier', couleur: 'alerte' }),
  suspect: Object.freeze({ mot: 'IBAN suspect', couleur: 'anomalie' }),
  faux: Object.freeze({ mot: 'IBAN faux', couleur: 'anomalie' }),
  ancien: Object.freeze({ mot: 'Ancien IBAN', couleur: 'alerte' }),
  connu: Object.freeze({ mot: 'IBAN connu par l’historique', couleur: 'ok' }),
  masque: Object.freeze({ mot: PHRASE_IBAN_MASQUE, couleur: 'neutre' }),
});
/** Le plus récent d'une liste d'après une date (date absente ou illisible = la plus ancienne). */
const plusRecent = (liste, champ) => liste.reduce((m, x) => (!m || instant(x[champ]) > instant(m[champ]) ? x : m), null);
const entreParentheses = (t) => (t && String(t).trim() ? ` (${String(t).trim()})` : '');
/** Type du retrait d'une vérification. Base Cloud SQL (019) : la colonne motif_revocation_type (vide = non_precise : retiré par l'ancienne voie).
 *  Supabase (la colonne n'est pas demandée : clé absente) : le début du motif écrit par l'écran (« Le fournisseur a changé d'IBAN », « IBAN faux »). */
function typeRetrait(c) {
  if (Object.hasOwn(c, 'motif_revocation_type')) return c.motif_revocation_type || 'non_precise';
  const motif = String(c.motif_revocation ?? '').trim();
  if (/^Le fournisseur a changé d['’]IBAN/i.test(motif)) return 'iban_change';
  if (/^IBAN faux/i.test(motif)) return 'faux';
  return 'non_precise';
}
const suspect = (code, raison, extra = {}) => ({ etat: 'suspect', code, raison, ...extra });

/**
 * État d'UN IBAN pour UN fournisseur (fonction pure, commune aux écrans et au MCP). Ordre de priorité :
 *  1. faux : une déclaration (ibans_faux) de cet IBAN pour ce SIREN (ou, chez Supabase, une vérification retirée avec un motif « IBAN faux : … ») ;
 *  2. verifie : une vérification ACTIVE de cet IBAN pour ce SIREN (plusieurs IBAN actifs : tous vérifiés) ;
 *  3. suspect « vérifié pour un autre fournisseur » ;
 *  4. sa dernière vérification retirée : type iban_change → ancien ; tout autre type (vide = non_precise) → suspect ;
 *  5. masque (11/12/2026) : IBAN masqué par des X (prélèvement), sans alerte ;
 *  6. suspect : IBAN invalide ; le fournisseur a un autre IBAN vérifié ; IBAN vu sur la facture d'un autre fournisseur (`vuAilleurs`) ;
 *  7. connu (11/12/2026) : lu sur une facture reçue avant la mise en service (`historique`, voir historiqueDepuisFactures) ;
 *  8. a_verifier.
 * Une décision d'une personne (vérification, IBAN faux, retrait) passe toujours AVANT la règle de l'historique.
 * Rend { etat, code, raison (phrase courte sans point final, ou null), verification?, retrait?, declaration? }.
 */
export function etatIban({ iban, siren, verifications, faux, vuAilleurs = false, historique = null }) {
  const i = normaliserIban(iban);
  const declaration = plusRecent((faux ?? []).filter((d) => normaliserIban(d.iban) === i && d.siren === siren), 'declare_le');
  if (declaration) return { etat: 'faux', code: 'declare_faux', raison: `Déclaré faux le ${dateFr(declaration.declare_le ?? null)}${entreParentheses(declaration.reponse)}`, declaration };
  const toutes = confirmationsDe(verifications, i);
  const miennes = toutes.filter((c) => c.siren === siren);
  const active = plusRecent(miennes.filter((c) => !c.revoque_le), 'confirme_le');
  if (active) return { etat: 'verifie', code: 'verifie', raison: null, verification: active };
  if (toutes.some((c) => !c.revoque_le && c.siren !== siren)) return suspect('verifie_ailleurs', 'Cet IBAN est vérifié pour un autre fournisseur');
  const retrait = plusRecent(miennes.filter((c) => c.revoque_le), 'revoque_le');
  if (retrait) {
    const type = typeRetrait(retrait);
    if (type === 'iban_change') return { etat: 'ancien', code: 'iban_change', raison: `Le fournisseur a changé d’IBAN le ${dateFr(retrait.revoque_le ?? null)}`, retrait };
    if (type === 'faux') return { etat: 'faux', code: 'declare_faux', raison: `Déclaré faux le ${dateFr(retrait.revoque_le ?? null)}`, retrait };
    return suspect('verification_annulee', `La vérification de cet IBAN a été annulée le ${dateFr(retrait.revoque_le ?? null)}${entreParentheses(retrait.motif_revocation)}`, { retrait });
  }
  if (ibanMasque(i)) return { etat: 'masque', code: 'masque', raison: null };
  if (!ibanValide(i)) return suspect('invalide', 'Cet IBAN n’est pas valide : il a peut-être été mal lu');
  if (siren && (verifications ?? []).some((c) => c.siren === siren && !c.revoque_le)) return suspect('autre_iban_verifie', 'Ce n’est pas l’IBAN vérifié de ce fournisseur');
  if (vuAilleurs) return suspect('vu_ailleurs', 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  if (connuParHistorique(historique, siren, i)) return { etat: 'connu', code: 'connu_historique', raison: raisonHistorique(historique) };
  return { etat: 'a_verifier', code: 'a_verifier', raison: null };
}

// ---------- 6. IBAN et historique du fournisseur ----------
/** L'état de l'IBAN (etatIban) décide de la couleur ; sans vérification ni déclaration, l'IBAN est comparé à ceux des factures ACCEPTÉES du même SIREN
 *  (une facture non acceptée ne sert jamais de référence : sinon une fausse facture se validerait elle-même). */
/** `historiqueIban` (11/12/2026) : l'historique de l'espace (historiqueDepuisFactures), ou null (pas de date de mise en service, lecture impossible : comme avant). */
export function controleIbanHistorique(f, memeFournisseur, ibansConfirmes, ibansFaux = [], historiqueIban = null) {
  return indisponibleSiVerrou(historique(f, memeFournisseur, ibansConfirmes, ibansFaux, historiqueIban), ibansConfirmes, ibansFaux);
}
const minuscule = (t) => t.charAt(0).toLowerCase() + t.slice(1);
function historique(f, memeFournisseur, ibansConfirmes, ibansFaux, historiqueIban) {
  const base = { id: 'iban-historique', titre: 'IBAN et historique du fournisseur' };
  const iban = ibanFacture(f);
  if (!iban) return { ...base, etat: 'indisponible', phrase: aucunIban };
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (!siren) return { ...base, etat: 'indisponible', phrase: PHRASE_SIRET_NON_LU };
  const e = etatIban({ iban, siren, verifications: ibansConfirmes, faux: ibansFaux, historique: historiqueIban });
  if (e.etat === 'faux') return { ...base, etat: 'anomalie', phrase: `IBAN faux : ${minuscule(e.raison)}. Ne pas payer` };
  if (e.etat === 'verifie') {
    const c = e.verification;
    return { ...base, etat: 'ok', phrase: `Vérifié${c.confirme_le ? ` le ${dateFr(c.confirme_le)}` : ''}${entreParentheses(c.moyen_verification)}` };
  }
  if (e.etat === 'ancien') return { ...base, etat: 'alerte', phrase: `Ancien IBAN : ${minuscule(e.raison)}${LEQUEL}` };
  if (e.etat === 'masque') return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE };
  if (e.etat === 'connu') {
    // « IBAN différent des factures acceptées » passe toujours devant l'historique (relecture Fable PR 1078, B2).
    const acceptes = memeFournisseur === null ? null : new Set(memeFournisseur.filter((x) => x.id !== f.id && x.statut === 'acceptee').map((x) => normaliserIban(x.iban_normalise)).filter((x) => !!x));
    if (acceptes && acceptes.size && !acceptes.has(iban)) return { ...base, etat: 'anomalie', phrase: `IBAN différent des factures acceptées${APPELER}` };
    return { ...base, etat: 'ok', phrase: `IBAN connu par l’historique : ${minuscule(e.raison)}` };
  }
  // « Vérifié pour un autre fournisseur » est dit par « IBAN partagé » ; « invalide » par « IBAN » : pas deux fois le même rouge.
  if (e.etat === 'suspect' && !['verifie_ailleurs', 'invalide'].includes(e.code)) {
    return { ...base, etat: 'anomalie', phrase: `IBAN suspect : ${minuscule(e.raison)}${APPELER}` };
  }
  // IBAN à vérifier : comparaison avec les factures acceptées du fournisseur (règles d'avant, inchangées).
  if (memeFournisseur === null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: PHRASE_PRECEDENTES_ILLISIBLES };
  const connus = new Set(memeFournisseur.filter((a) => a.id !== f.id && a.statut === 'acceptee').map((a) => normaliserIban(a.iban_normalise)).filter((x) => !!x));
  if (connus.size === 0) return { ...base, etat: 'alerte', phrase: phrasePremierIban(ibansConfirmes, siren) };
  if (connus.has(iban)) return { ...base, etat: 'ok', phrase: 'Identique aux factures acceptées' };
  return { ...base, etat: 'anomalie', phrase: `IBAN différent des factures acceptées${APPELER}` };
}

/** Instant d'une date (une date absente ou illisible vaut « la plus ancienne » : jamais de comparaison de chaînes). */
const instant = (x) => { const t = x ? Date.parse(x) : NaN; return Number.isNaN(t) ? -Infinity : t; };

/** IBAN à vérifier sans facture acceptée pour comparer : « Nouvel IBAN » si le fournisseur avait déjà un IBAN vérifié (qui ne l'est plus), sinon « Premier IBAN vu ». Toujours orange. */
function phrasePremierIban(ibansConfirmes, siren) {
  const autres = (ibansConfirmes ?? []).filter((c) => c.siren === siren);
  if (autres.length) return `Nouvel IBAN, non vérifié${APPELER}`;
  return 'Premier IBAN de ce fournisseur';
}

// ---------- 7. IBAN partagé ----------
/** `ailleurs` : factures d'un AUTRE SIREN portant le même IBAN (lues par l'écran, tous statuts). `memeFournisseur` : factures du même SIREN (sert à savoir si je suis le « titulaire connu » de cet IBAN :
 *  une facture ACCEPTÉE de mon SIREN porte déjà cet IBAN).
 *  IBAN déclaré faux pour un autre SIREN (A80 : la règle de la base, ibanFauxAilleurs, même sans SIRET lu) ou vérifié pour un autre SIREN → rouge. Même IBAN chez un autre SIREN : facture acceptée → rouge (titulaire connu ou non) ; facture à valider → orange ;
 *  seulement des factures refusées → vert si je suis le titulaire connu, sinon ORANGE (un refus ne doit pas effacer la mémoire d'un IBAN frauduleux, ni accuser le vrai titulaire). */
export function controleIbanPartage(f, ailleurs, memeFournisseur = [], ibansConfirmes, ibansFaux = []) {
  const r = indisponibleSiVerrou(partage(f, ailleurs, memeFournisseur, ibansConfirmes, ibansFaux), ibansConfirmes, ibansFaux);
  // Cet IBAN a été vérifié pour un AUTRE SIREN, puis ne l'est plus : au moins orange, jamais vert.
  const iban = ibanFacture(f), siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (r.etat === 'ok' && iban && siren && confirmationsDe(ibansConfirmes, iban).some((c) => c.revoque_le && c.siren !== siren)) return { ...r, etat: 'alerte', phrase: `Ancienne vérification chez un autre fournisseur${APPELER}` };
  return r;
}
// ---------- A80 (migration 041) : IBAN déclaré faux chez un autre fournisseur ----------
/** Repère posé sur le contrôle « IBAN partagé » quand la règle de la base (041) exigera l'avertissement : l'écran ouvre alors la fenêtre « IBAN déclaré faux ailleurs ». */
export const CONFIRMATION_IBAN_FAUX_AILLEURS = 'iban_faux_ailleurs';
/** Le code de contrôle que la base (041, decider_facture) exige au niveau rouge dans les alertes d'une acceptation. */
export const CODE_IBAN_PARTAGE = 'iban-partage';
/**
 * La règle de la base, avec EXACTEMENT ses entrées (relecture Fable du plan A80, B1) : l'IBAN de la facture lu dans `iban_normalise` (jamais l'extraction),
 * le SIREN lu dans `fournisseur_siren` (jamais l'extraction ; vide = n'importe quel SIREN). Rend la déclaration la plus récente qui déclenche la règle, ou null.
 * Même condition que public.iban_faux_ailleurs (041) : x.iban = iban et (siren vide ou x.siren <> siren). `ibansFaux` null (illisible) : null (la base, elle, voit ;
 * la porte refuse alors « iban_faux_ailleurs_non_confirme » et l'écran recharge la facture).
 */
export function ibanFauxAilleurs(f, ibansFaux) {
  const iban = normaliserIban(f?.iban_normalise);
  if (!iban) return null;
  const siren = f.fournisseur_siren || null;
  return plusRecent((ibansFaux ?? []).filter((d) => normaliserIban(d.iban) === iban && (!siren || d.siren !== siren)), 'declare_le');
}
function phraseFauxAilleurs(f, declaration) {
  const le = declaration.declare_le ? ` le ${dateFr(declaration.declare_le)}` : '';
  if (f.fournisseur_siren) return `IBAN déclaré faux chez un autre fournisseur${le}${APPELER}`;
  if (sirenDe(f.extraction)) return `IBAN déclaré faux${le} ; SIRET de la facture non rattaché${APPELER}`;
  return `IBAN déclaré faux${le} ; SIRET de la facture non lu${APPELER}`;
}

function partage(f, ailleurs, memeFournisseur, ibansConfirmes, ibansFaux) {
  const base = { id: CODE_IBAN_PARTAGE, titre: 'IBAN partagé' };
  const iban = ibanFacture(f);
  if (!iban) return { ...base, etat: 'indisponible', phrase: aucunIban };
  // A80 (041) : avant tout le reste (même sans SIRET lu) ; cette phrase passe avant « vérifié pour un autre fournisseur » quand les deux s'appliquent.
  const declaration = ibanFauxAilleurs(f, ibansFaux);
  if (declaration) return { ...base, etat: 'anomalie', confirmation: CONFIRMATION_IBAN_FAUX_AILLEURS, phrase: phraseFauxAilleurs(f, declaration) };
  if (ibanMasque(iban)) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE }; // 11/12/2026 : des X ne se comparent pas d'un fournisseur à l'autre
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  if (!siren) return { ...base, etat: 'indisponible', phrase: PHRASE_SIRET_NON_LU };
  // Cet IBAN est vérifié (vérification active) pour un AUTRE SIREN : anomalie, quoi qu'il arrive aux factures.
  if (confirmationsDe(ibansConfirmes, iban).some((c) => !c.revoque_le && c.siren !== siren)) return { ...base, etat: 'anomalie', phrase: `IBAN vérifié chez un autre fournisseur${APPELER}` };
  // Filet d'avant A80 (IBAN lu seulement dans l'extraction, SIREN lu seulement dans l'extraction) : rouge aussi, sans le repère (la base ne l'exige pas).
  if ((ibansFaux ?? []).some((d) => normaliserIban(d.iban) === iban && d.siren !== siren)) return { ...base, etat: 'anomalie', phrase: `IBAN déclaré faux chez un autre fournisseur${APPELER}` };
  if (ailleurs === null) return { ...base, etat: 'indisponible', aConfirmer: true, phrase: 'Non contrôlé : recherche chez les autres fournisseurs incomplète, réessayer' };
  const autres = ailleurs.filter((a) => a.id !== f.id && a.fournisseur_siren && a.fournisseur_siren !== siren && normaliserIban(a.iban_normalise) === iban);
  if (autres.length === 0) return { ...base, etat: 'ok', phrase: 'Chez aucun autre fournisseur' };
  const acceptees = autres.filter((a) => a.statut === 'acceptee');
  if (acceptees.length > 0) {
    // Les noms cités viennent seulement des factures acceptées (jamais d'une facture à valider ou refusée).
    const noms = [...new Set(acceptees.map((a) => a.fournisseur?.trim()).filter((x) => !!x))];
    const qui = noms.length ? ` (${noms.slice(0, 2).join(', ')})` : '';
    return { ...base, etat: 'anomalie', phrase: `Sur une facture acceptée d’un autre fournisseur${qui}${APPELER}` };
  }
  if (autres.some((a) => a.statut === 'a_valider')) return { ...base, etat: 'alerte', phrase: `Sur une facture à valider d’un autre fournisseur${APPELER}` };
  const titulaireConnu = !!memeFournisseur && memeFournisseur.some((a) => a.id !== f.id && a.statut === 'acceptee' && normaliserIban(a.iban_normalise) === iban);
  if (titulaireConnu) return { ...base, etat: 'ok', phrase: 'IBAN de ce fournisseur ; l’autre facture est refusée' };
  return { ...base, etat: 'alerte', phrase: `Sur une facture refusée d’un autre fournisseur${APPELER}` };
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

/** Les huit vérifications actives (les trois dernières avant « Lignes » ont besoin des autres factures : même fournisseur, ou même IBAN chez un autre fournisseur ; « Lignes » a besoin des lignes lues, null si leur lecture a échoué).
 *  `identite` : voir `controleDestinataire` (null = destinataire non vérifié). `ibansFaux` : IBAN déclarés faux (019 ; [] si la table n'existe pas, null si sa lecture a échoué).
 *  `fournisseurEssai` (A41) : le fournisseur de la facture est coché « fournisseur d'essai » (voir controleSiret).
 *  `historique` (11/12/2026) : l'historique de l'espace (historiqueDepuisFactures) ; null = pas de date de mise en service ou lecture impossible (comme avant). */
export function controlerFacture(f, memeFournisseur, ailleursIban, lignes, ibansConfirmes, identite = null, ibansFaux = [], { fournisseurEssai = false, historique: historiqueIban = null } = {}) {
  const x = f.extraction_erreur ? null : f.extraction;
  const probleme = problemeLecture(f);
  const liste = [controleTotaux(x, f.type_document === 'avoir'), controleSiret(x, fournisseurEssai, f.fournisseur), controleDestinataire(x, identite)];
  const lues = probleme ? liste.map((c) => ({ ...c, phrase: probleme })) : liste;
  const doublon = controleDoublon({ id: f.id, numero: f.numero ?? null, montant_ttc: f.montant_ttc ?? null, date_facture: f.date_facture ?? null, fournisseur_siren: f.fournisseur_siren, numero_normalise: f.numero_normalise, extraction: x }, memeFournisseur);
  const e = { id: f.id, fournisseur_siren: f.fournisseur_siren, iban_normalise: f.iban_normalise, extraction: x };
  const ibans = [controleIban(e), controleIbanHistorique(e, memeFournisseur, ibansConfirmes, ibansFaux, historiqueIban), controleIbanPartage(e, ailleursIban, memeFournisseur, ibansConfirmes, ibansFaux)];
  return [...lues, doublon, ...ibans.map((c) => (probleme ? { ...c, phrase: probleme } : c)), controleLignes(f, lignes)];
}

/** Phrase de synthèse en haut des vérifications. Ne dit jamais « facture sûre ». `decidee` : facture déjà acceptée ou refusée. */
export function synthese(controles, decidee = false) {
  const anomalies = controles.filter((c) => c.etat === 'anomalie').length;
  const points = anomalies + controles.filter((c) => c.etat === 'alerte' || (c.aConfirmer && c.etat === 'indisponible')).length;
  const grises = controles.filter((c) => c.etat === 'indisponible' && !c.aConfirmer).length;
  const s = (n) => (n > 1 ? 's' : '');
  if (points > 0) return `${points} point${s(points)} ${decidee ? `relevé${s(points)}` : 'à vérifier'}${anomalies > 0 ? ` (dont ${anomalies} anomalie${s(anomalies)})` : ''}`;
  if (grises === controles.length) return 'Aucun contrôle possible : voir la facture';
  if (grises > 0) return `Aucun point relevé ; ${grises} contrôle${s(grises)} non fait${s(grises)}`;
  return 'Aucun point relevé';
}

/** Une fois la facture décidée (acceptée ou refusée), les conseils (« appeler le fournisseur », « réessayer ») n'ont plus de sens : ils sont retirés, le constat reste.
 *  Seul le texte change : l'état (vert, orange, rouge, gris) de chaque contrôle est gardé. */
export function phraseApresDecision(phrase) {
  return phrase.replace(APPELER, '').replace(/, réessayer$/, '');
}
export const controlesApresDecision = (controles) => controles.map((c) => ({ ...c, phrase: phraseApresDecision(c.phrase) }));

export const nombreAnomalies = (c) => c.filter((x) => x.etat === 'anomalie').length;

// ---------- Points affichés (alertes de la décision) : utilisés par la pastille des cartes ----------
export const TEXTE_MAX = 300;
export const ALERTES_MAX = 20;

/** Alertes réellement affichées : les vérifications actives en orange (« alerte ») ou rouge (« anomalie »), et les grises « à confirmer » (vérification impossible sur un point grave : orange). Les autres grises sont ignorées. */
export function alertesAffichees(controles) {
  return controles
    .filter((c) => (c.etat === 'alerte' || c.etat === 'anomalie' || c.aConfirmer))
    .map((c) => ({ code: c.id.slice(0, TEXTE_MAX), niveau: c.etat === 'anomalie' ? 'rouge' : 'orange', message: (c.phrase.startsWith(c.titre) ? c.phrase : `${c.titre} : ${c.phrase}`).slice(0, TEXTE_MAX) }))
    .slice(0, ALERTES_MAX);
}
