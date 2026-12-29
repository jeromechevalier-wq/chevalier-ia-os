// Les vérifications automatiques d'une facture (« Nos contrôles ») : fonctions PURES, sans aucun appel externe (module Achats « Factures », 25/11/2026, PR 8a).
// La lecture du PDF (IA) est faite en amont et rangée dans `facture.extraction` : ici on ne fait que la lire (l'annuaire officiel n'est plus consulté ici depuis le 12/12/2026).
// Recopié de l'appli d'origine : les règles et les messages ne changent pas. UNE différence voulue : l'identité du destinataire attendu (nom, SIREN, SIRET, mots de l'adresse)
// n'est PAS écrite dans ce fichier (dépôt public, aucune donnée d'un client) : elle est donnée par l'appelant (`identite`). Sans elle, le contrôle « Destinataire »
// est « indisponible » (gris, jamais vert) avec une phrase qui le dit.
import { dateFr, lecturePasFinie, documentNonFacture, TEXTES_NON_FACTURE, bulleNonFacture, horsTotalHt, produitDifferent, libelleAgence, lectureEnEchec } from './logique.js';

const euros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

// ---------- Outils ----------

/** Minuscules, sans accents, sans ponctuation. */
/**
 * 138 (statut des contrôles, A1a, 21/12/2026) : la version des règles de contrôle. Le statut rangé dans la base garde la version qui l'a calculé ; un statut d'une autre version est
 * « périmé » et se recalcule (statut-controles.js). À AUGMENTER de 1 à chaque changement d'une règle de ce fichier ou de pastilles.js qui peut changer une pastille.
 */
// 2 : Contrôles 0, le « Doublon » des fournisseurs de 500 factures ou plus est fait (option `memesDoublon`).
// 3 : « Accepter ce nom » (A1, 22/12/2026) : tous les noms acceptés sont lus (plus de coupe à 10), phrase verte « (nom accepté) ».
// 4 : Contrôles 1, obligatoire ou non (marques manque / nonFait / suit).
// 5 : FOU1, le fournisseur lu est l'entreprise elle-même ; doublon possible d'une facture sans SIREN (même numéro et même total).
// 6 : B1a, l'agence du fournisseur est obligatoire (contrôle « agence »).
// 7 : AG1a, un SIRET lu à la clé fausse ne bloque plus le choix de l'agence (agences.js).
// 8 : Acquitter 2, un point acquitté est passé (`appliquerAcquittements`) ; l'autre facture d'un doublon est choisie de façon stable.
// 9 : DBL1, une facture rejetée n'est plus comparée par « Doublon probable ».
// 10 : AG-C, aucune agence proposée si le dépôt lu est dans une autre ville (agences.js).
// 11 : taxe ou débours hors du total HT acceptés, titre « pas une facture », ligne en cause nommée, montants recalculés (23/12/2026).
// 12 : mots du total de la facture et des lignes lues (23/12/2026) ; aucun état ne change, les textes rangés se recalculent.
// 13 : « Bons de livraison », un bon déjà sur une autre facture (179).
// 15 : « Destinataire », le nom écrit autrement (suite d'une liste fermée) à l'adresse de Mon espace (28/12/2026).
// 16 : « SIRET du fournisseur », SIREN déjà connu repris quand le SIRET lu est faux à la fin ou relu sur l'image (28/12/2026).
export const VERSION_REGLE = 18;
// « libellé valeur » pour l'empreinte d'un acquittement (detailConstat, voir constatDe) ; valeur vide : rien.
const detailDe = (libelle, valeur) => { const v = String(valeur ?? '').replace(/\s+/g, ' ').trim(); return v ? `${libelle} ${v}` : ''; };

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
/** 14/12/2026 : la lecture avait pris le client pour le fournisseur et le fournisseur pour le client ; les deux ont été échangés (la lecture d'origine est gardée dans `extraction.inversion`). */
export const PHRASE_INVERSION = 'fournisseur et destinataire inversés à la lecture, ou facture émise par l’entreprise elle-même : à vérifier';
export const PHRASE_FOURNISSEUR_ECARTE = 'Fournisseur à compléter : la lecture avait pris le destinataire pour le fournisseur';
/** FOU1 (22/12/2026) : le numéro du fournisseur est celui de l'entreprise qui reçoit les factures (orange). Texte à montrer au propriétaire. */
export const PHRASE_PROPRE_ENTREPRISE = 'Le fournisseur lu est ta propre entreprise : facture émise par toi ?';
const PHRASE_SIRET_NON_LU = 'Non contrôlé : SIRET du fournisseur non lu';
const PHRASE_PRECEDENTES_ILLISIBLES = 'Non contrôlé : factures précédentes illisibles, réessayer';
/**
 * Contrôles 1 (brief « Acquitter », PR 1, 22/12/2026) : OBLIGATOIRE ou non. Trois marques remplacent l'ancien gris « à confirmer » :
 *  - `manque: true` (état `alerte`) : une information obligatoire n'est pas lue sur la facture : orange, un point, la facture n'est pas verte ;
 *  - `nonFait: 'panne' | 'pas_lue' | 'reglage'` (état `indisponible`) : le contrôle n'a pas tourné : gris, pas un point, la facture n'est pas verte ;
 *  - `suit: '<id>'` (état `indisponible`) : même cause qu'un autre point, déjà compté sur la ligne `<id>` (posée seulement si cette ligne est allumée, `fusionnerMemeCause`).
 * Un gris sans marque : information pas obligatoire (IBAN, « Doublon probable », fournisseur de l'UE) : n'empêche pas le vert.
 */
export const PHRASE_PANNE = 'Contrôle non fait : recharge la page';
export const PHRASE_PAS_ENCORE_LUE = 'Facture pas encore lue';
const OBLIGATOIRE = ' : obligatoire';
export const PHRASE_IDENTITE_ABSENTE = 'SIREN à renseigner : Réglages > Mon espace > Identité légale';
export const PHRASE_IDENTITE_ILLISIBLE = 'Non contrôlé : identité de l’espace illisible';
// Contrôle « Destinataire » (B7, 22/12/2026) : plus d'alerte pour un SIREN absent (la loi ne l'exige pas). Textes marqués « à confirmer » : proposés, à faire valider par le propriétaire.
/** Vert : le SIREN du client tiré de son n° de TVA français (`siren_origine: 'tva'`) est celui de l'espace. Texte à confirmer. */
export const PHRASE_SIREN_PAR_TVA = 'SIREN conforme (tiré du n° de TVA)';
/** Vert : nom identique à un nom de l'espace ET adresse de la fiche (rue en mots entiers ET code postal). */
export const PHRASE_NOM_ET_ADRESSE = 'Nom et adresse concordants';
/** Vert : nom identique à un nom de l'espace, sans l'adresse de la fiche (adresse d'un chantier, ville seule, ou rien de lu). */
export const PHRASE_NOM_CONCORDANT = 'Nom concordant';
/** A1 « Accepter ce nom » (22/12/2026) : le vert d'un nom accepté (bouton « Accepter ce nom » ou carte des Réglages). Texte à remontrer au propriétaire (page 1). */
export const PHRASE_NOM_DECLARE = 'Adressée à l’entreprise (nom accepté)';
/**
 * A1 « Accepter ce nom » (22/12/2026, décision du propriétaire de 3 h 01) : les risques d'un nom lu à accepter, dans l'ordre de gravité. Le PREMIER est l'avertissement montré
 * (une seule phrase, dans la ligne, avant « Accepter quand même ») ; la liste entière va dans l'historique. `marque` : lecture marquée (inversion déjà échangée, fournisseur
 * écarté ou douteux) ; `rouge` : ni le nom ni l'adresse ne sont ceux de l'entreprise ; `forme` : même nom, autre forme juridique ; `adresse` : l'adresse lue n'est pas
 * exactement celle de Mon espace (rue ET code postal).
 */
export const RISQUES_NOM = Object.freeze(['marque', 'rouge', 'forme', 'adresse']);
/** Orange : même nom essentiel, mais forme juridique contradictoire (« SCI Nom » face à « SAS Nom » : deux entités). Texte à confirmer. */
export const PHRASE_AUTRE_FORME = 'Destinataire à vérifier : même nom, mais autre forme juridique';
/** Orange : l'adresse concorde, aucun nom lu (texte VALIDÉ par le propriétaire le 21/12/2026). */
export const PHRASE_ADRESSE_SANS_NOM = 'Destinataire à vérifier : l’adresse correspond, mais pas de nom lu';
/** Orange : l'adresse concorde, un AUTRE nom est lu. Texte ET couleur à confirmer (orange comme avant, ou rouge ?). */
export const PHRASE_ADRESSE_AUTRE_NOM = 'Destinataire à vérifier : l’adresse correspond, mais le nom lu est différent';

// ---------- 1. Total de la facture ----------
/* Mots VALIDÉS par le propriétaire le 23/12/2026 (« Totaux · Tout va bien » puis « Lignes · Somme ≠ total » se lisaient comme une contradiction). Pour « totaux » et « lignes » :
 *  `titre` dit le résultat en une phrase ; `nom` est le nom court du contrôle (liste, alertes, historique) ; `phrase` explique ; `resume` la remplace dans la liste et les alertes (place
 *  limitée : TEXTE_MAX). « L'IA » vaut aussi pour une lecture faite par notre code (son choix).
 *  `phraseConstat` : l'ANCIENNE phrase, jamais montrée. La base range la phrase d'un point acquitté et la compare (constatDe) : la garder évite de rallumer les points déjà acquittés. */
export const NOM_TOTAUX = 'Total de la facture';
export const NOM_LIGNES = 'Lignes de la facture';
export const CONSEIL_PDF = 'Compare avec le PDF à gauche.';
/** La même phrase hors de l'écran (assistant) : il n'y a pas de PDF « à gauche ». */
export const phraseHorsEcran = (p) => (typeof p === 'string' ? p.replace(CONSEIL_PDF, 'Compare avec le PDF.') : p);
/** « , à 1 centime près » quand la tolérance a joué ; '' si le compte tombe juste. */
const aCentimesPres = (n) => (n > 0 ? `, à ${n} centime${n > 1 ? 's' : ''} près` : '');
/** `lignes` (facultatif) : une taxe ou des débours imprimés hors du total HT (`horsTotalHt`) rendent les comptes justes.
 *  `avoir` : les montants sont comparés en valeur absolue (un avoir peut être lu avec des montants négatifs ; la base les garde positifs).
 *  `corrige` : un montant du bas a été corrigé à la main. Ce contrôle juge les montants LUS (l'analyse), pas les corrigés : la phrase le dit. */
export function controleTotaux(x, avoir = false, lignes = null, corrige = false) {
  const base = { id: 'totaux', titre: NOM_TOTAUX, nom: NOM_TOTAUX };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  // Le format est « montant_* » ; les analyses rangées par notre moteur avant le 07/12/2026 disent « total_* » : acceptées sans relecture.
  const ht0 = x.montant_ht ?? x.total_ht, tva0 = x.montant_tva ?? x.total_tva, ttc0 = x.montant_ttc ?? x.total_ttc;
  const ht = avoir && ht0 != null ? Math.abs(ht0) : ht0, tva = avoir && tva0 != null ? Math.abs(tva0) : tva0, ttc = avoir && ttc0 != null ? Math.abs(ttc0) : ttc0;
  if (ht == null || tva == null || ttc == null) return { ...base, etat: 'alerte', manque: true, phrase: `HT, TVA ou TTC non lu${OBLIGATOIRE}` };
  const ecartCentimes = Math.abs(Math.round(ht * 100) + Math.round(tva * 100) - Math.round(ttc * 100));
  const montants = corrige ? 'Les montants lus par l’IA, avant la correction à la main,' : `Les montants écrits en bas de ${avoir ? 'l’avoir' : 'la facture'}`;
  const dernier = avoir ? 'total de l’avoir' : 'total à payer';
  const juste = { ...base, titre: `${montants} sont cohérents`, etat: 'ok' };
  if (ecartCentimes <= 2) return { ...juste, phrase: `Total hors taxe ${euros(ht)} + TVA ${euros(tva)} = ${dernier} ${euros(ttc)}${aCentimesPres(ecartCentimes)}.` };
  const note = x.hors_total_ht;   // imprimé à côté du tableau, donc absent des lignes : noté par la lecture
  const hors = avoir ? null : horsTotalHt({ ht, tva, ttc }, lignes) ?? (note && centimes(ht) + centimes(tva) + centimes(note.montant) === centimes(ttc) ? note : null);
  if (hors) return { ...juste, phrase: `Total hors taxe ${euros(ht)} + TVA ${euros(tva)} + ${euros(hors.montant)} comptés à part (hors du total hors taxe) = ${dernier} ${euros(ttc)}.` };
  const [somme, ecart] = [euros((Math.round(ht * 100) + Math.round(tva * 100)) / 100), euros(ecartCentimes / 100)];
  return { ...base, titre: `${montants} ne sont pas cohérents`, etat: 'anomalie',
    phrase: `Total hors taxe ${euros(ht)} + TVA ${euros(tva)} = ${somme}, mais le ${dernier} ${corrige ? 'lu' : 'écrit'} est ${euros(ttc)}. Il y a ${ecart} de différence : l’IA a mal lu un montant, ou ${avoir ? 'l’avoir' : 'la facture'} contient une erreur. ${CONSEIL_PDF}`,
    resume: `hors taxe + TVA donnent ${somme}, mais le ${dernier} ${corrige ? 'lu' : 'écrit'} est ${euros(ttc)} (${ecart} de différence)`,
    phraseConstat: `${euros(ht)} + ${euros(tva)} ≠ ${euros(ttc)} (écart ${ecart})` };
}

// ---------- 2. SIRET du fournisseur ----------
/** 12/12/2026 : plus de contrôle dans l'annuaire officiel à l'acceptation (il était souvent en panne et bloquait la validation : « Non contrôlé : annuaire indisponible » exigeait un motif).
 *  Ce contrôle ne relit plus que le NUMÉRO lu sur la facture (présent, bonne longueur, clé de Luhn) et les doutes sur l'identité du fournisseur : aucun appel, aucune réponse d'annuaire.
 *  `_essai` (A41) est gardé dans la signature (les appelants le passent) mais ne change plus rien : sans annuaire, un fournisseur d'essai n'a plus de cas à part.
 *  `propre` (FOU1, facultatif) : { identite, siren } = l'identité de l'espace et le SIREN rangé de la facture ; absent : aucun signal « ta propre entreprise ». */
export function controleSiret(x, _essai = false, nomFacture = null, propre = null, connu = null) {
  const lu = controleSiretLu(x, nomFacture);
  return avecPropreEntreprise(connu ? avecNomSeul(avecSirenConnu(lu, x, connu), x, connu) : lu, propre ? sirenPropreEntreprise(propre.siren ?? sirenDe(x), propre.identite) : null);
}
/** FOU1 : le SIREN du fournisseur s'il est celui de l'entreprise elle-même (son SIREN, ou les 9 premiers chiffres de son SIRET), sinon null. Jamais comparé au destinataire LU ;
 *  identité absente ou illisible : null (aucune alerte inventée). */
export function sirenPropreEntreprise(siren, identite) {
  if (!siren || !identite || identite.illisible) return null;
  const chiffres = (v) => String(v ?? '').replace(/\D/g, '');
  const siret = chiffres(identite.siret);
  const siens = [chiffres(identite.siren), siret.length === 14 ? siret.slice(0, 9) : ''].filter((v) => v.length === 9);
  const lu = chiffres(siren);
  return siens.includes(lu) ? lu : null;
}
/** Vert : orange, la phrase seule ; déjà orange : la phrase s'ajoute ; rouge ou gris : rien ne change. `detailConstat` : le SIREN en cause (un acquittement ne masque jamais un autre numéro). */
function avecPropreEntreprise(c, siren) {
  if (!siren || (c.etat !== 'ok' && c.etat !== 'alerte')) return c;
  return { ...c, etat: 'alerte', phrase: c.etat === 'ok' ? PHRASE_PROPRE_ENTREPRISE : `${c.phrase} ; ${PHRASE_PROPRE_ENTREPRISE}`, detailConstat: detailDe('SIREN', siren) };
}
function controleSiretLu(x, nomFacture) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  // « À compléter » seulement tant que la facture n'a aucun fournisseur ; sinon le contrôle normal.
  if (a.includes('fournisseur_est_le_client') && x.fournisseur && !String(nomFacture ?? '').trim()) return { id: 'siret', titre: 'SIRET du fournisseur', etat: 'anomalie', phrase: PHRASE_FOURNISSEUR_ECARTE, detailConstat: detailDe('fournisseur lu', typeof x.fournisseur === 'object' ? x.fournisseur?.nom : x.fournisseur) };
  // Un numéro relu sur l'image de la facture (second appel à l'IA) : jamais vert, la personne le compare au PDF.
  const parImage = a.includes('identite_completee_par_image') ? (x.fournisseur?.siret ? 'SIRET' : x.fournisseur?.siren ? 'SIREN' : null) : null;
  const n = controleNumero(x, Boolean(parImage));
  const c = parImage ? { ...n, etat: n.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${n.phrase} ; ${parImage} relu sur l’image : à vérifier` } : n;
  const doute = a.includes('fournisseur_nom_du_client') ? 'l’entreprise qui reçoit la facture' : a.includes('fournisseur_egal_destinataire') ? 'le destinataire' : null;
  // Rien dans la lecture ne distingue une inversion d'une facture de vente émise par le client : rouge, tant que personne n'a corrigé le fournisseur.
  if (a.includes('fournisseur_destinataire_inverses')) return { ...c, etat: 'anomalie', phrase: `${c.phrase} ; ${PHRASE_INVERSION}` };
  return doute ? { ...c, etat: c.etat === 'anomalie' ? 'anomalie' : 'alerte', phrase: `${c.phrase} ; fournisseur à vérifier : même nom que ${doute}` } : c;
}
/** Ce que le contrôle ajoute quand le SIREN n'est pas écrit comme tel sur la facture (origine notée par la lecture : `origine_identifiant`, absente = SIRET écrit). */
const PRECISION_ORIGINE = {
  siren_pied: () => ' (lu dans les mentions légales)',
  tva_deduit: (x) => ` (déduit du n° de TVA${x.fournisseur?.tva ? ` ${x.fournisseur.tva}` : ''})`,
};
export const BULLE_FOURNISSEUR_UE = 'Ce fournisseur est établi dans un autre pays de l’UE : il n’a ni SIREN ni SIRET. Son n° de TVA intracommunautaire, lu sur la facture, sert à le reconnaître (doublon, IBAN).';
/** Avertissements de la lecture sur les numéros du fournisseur (clé de TVA qui ne colle pas, deux numéros qui se contredisent) : une phrase à ajouter, vide s'il n'y en a pas. */
const AVERTISSEMENTS_IDENTIFIANTS = {
  tva_cle_incorrecte: 'clé du n° de TVA incorrecte, SIREN non déduit',
  tva_siren_invalide: 'SIREN du n° de TVA invalide',
  tva_differente_du_siret: 'n° de TVA différent du SIRET',
  identifiants_differents: 'Deux SIREN différents sur la facture',
  identifiant_ambigu: 'deux numéros possibles sur la facture',
  identite_client_inconnue: 'SIREN du client inconnu : numéro non déduit du texte',
};
function phraseDouteIdentifiants(x) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  const phrases = Object.keys(AVERTISSEMENTS_IDENTIFIANTS).filter((k) => a.some((v) => v === k || v.startsWith(`${k}:`))).map((k) => AVERTISSEMENTS_IDENTIFIANTS[k]);
  return phrases.length ? ` ; ${phrases.join(' ; ')} : à vérifier` : '';
}
// ---- SIREN déjà connu (règle 1, cas B et C, 28/12/2026). Seule la couleur change : la valeur lue n'est jamais modifiée et la clé de la base est déjà la bonne (`sirenDe`).
/** Un de ces avertissements de lecture : jamais de reprise. */
const AVERTISSEMENTS_SANS_REPRISE = Object.freeze([...Object.keys(AVERTISSEMENTS_IDENTIFIANTS), 'fournisseur_est_le_client', 'fournisseur_nom_du_client', 'fournisseur_egal_destinataire', 'fournisseur_destinataire_inverses', 'tva_ue']);
export const PHRASE_SIREN_NON_REPRIS_IBAN = 'SIREN connu non repris : IBAN différent';
export const PHRASE_SIREN_NON_REPRIS_ILLISIBLE = 'SIREN connu non repris : IBAN illisible';
/**
 * Le SIREN lu sur `f` est-il déjà connu, sans rien qui fasse douter ? `{ preuveId }` : oui (une facture qui compte, du même SIREN, au nom cohérent) ; sinon
 * `{ refus: 'panne' | 'aucune_preuve' | 'nom' | 'iban' }` (`illisible: true` : IBAN présent mais pas lisible en entier). Une facture de test ou un avoir ne prouve rien, une facture
 * « à valider » ou rejetée non plus. IBAN : absent, masqué « prélèvement », ou valide et déjà porté par une preuve ou reconnu pour ce fournisseur.
 * Une preuve dont le point « IBAN » est acquitté (ou illisible) prouve encore le SIREN, jamais l'IBAN (`marquerIbanAcquittes`).
 */
export function sirenDejaConnu(f, x, memeFournisseur, ibansReconnus = []) {
  if (!Array.isArray(memeFournisseur)) return { refus: 'panne' };
  const siren = sirenDe(x);
  const avertissements = Array.isArray(x?.avertissements) ? x.avertissements : [];
  const douteux = avertissements.some((v) => AVERTISSEMENTS_SANS_REPRISE.some((k) => v === k || v.startsWith(`${k}:`)));
  if (!siren || douteux || tvaUeDe(x) || f?.test === true || (f?.fournisseur_siren && f.fournisseur_siren !== siren)) return { refus: 'aucune_preuve' };
  const preuves = memeFournisseur.filter((a) => a.id !== f.id && a.fournisseur_siren === siren && a.statut === 'acceptee' && a.test !== true && a.type_document !== 'avoir');
  if (!preuves.length) return { refus: 'aucune_preuve' };
  const nom = x.fournisseur?.nom;
  const preuve = typeof nom === 'string' && nom.trim() ? preuves.find((a) => nomsCoherents(nom, a.fournisseur)) : null;
  if (!preuve) return { refus: 'nom' };
  const brut = String(x.iban ?? '').trim();
  const iban = ibanFacture({ iban_normalise: f.iban_normalise, extraction: x });
  if ((!brut && !iban) || (iban && ibanMasque(iban))) return { preuveId: preuve.id };
  if (!iban || ibanEtoile(brut) || !ibanValide(iban)) return { refus: 'iban', illisible: true };
  const porte = preuves.some((a) => !a.iban_acquitte && a.iban_acquitte !== null && normaliserIban(a.iban_normalise) === iban) || (Array.isArray(ibansReconnus) ? ibansReconnus : []).some((r) => r && normaliserIban(r.iban) === iban);
  return porte ? { preuveId: preuve.id } : { refus: 'iban' };
}
// ---- Fournisseur reconnu au seul nom (décision du 28/12/2026) : ni SIREN ni RIB lu : orange, jamais vert. Aucun numéro n'est repris ni rangé.
export const PHRASE_NOM_SEUL = 'fournisseur reconnu au seul nom : vérifie le RIB';
/** La facture est-elle dans ce cas, AVANT de chercher le nom : un nom, aucun numéro (SIRET, SIREN même faux, n° de TVA de l'UE), aucun RIB lu (même masqué), aucun doute de lecture ?
 *  Sert aussi à ne lire les factures de même nom que quand c'est utile. */
export function sansNumeroNiRib(f, x) {
  if (!x?.fournisseur || !cleNomFournisseur(f?.fournisseur) || f.fournisseur_siren || tvaUeDe(x)) return false;
  if (String(x.fournisseur.siret ?? '').trim() || String(x.fournisseur.siren ?? '').trim()) return false;
  if (String(x.iban ?? '').trim() || f.iban_normalise) return false;
  const avertissements = Array.isArray(x.avertissements) ? x.avertissements : [];
  return !avertissements.some((v) => AVERTISSEMENTS_SANS_REPRISE.some((k) => v === k || v.startsWith(`${k}:`)));
}
/** Reconnu : parmi les factures de même nom (majuscules mises à part), un SEUL SIREN, et au moins une facture qui compte le porte (ni test, ni avoir). `memesNom` null : lecture en échec. */
export function reconnuAuSeulNom(f, x, memesNom) {
  if (!Array.isArray(memesNom) || f?.test === true || !sansNumeroNiRib(f, x)) return false;
  const nom = cleNomFournisseur(f.fournisseur);
  const memes = memesNom.filter((a) => a.id !== f.id && a.fournisseur_siren && a.test !== true && cleNomFournisseur(a.fournisseur) === nom);
  return new Set(memes.map((a) => a.fournisseur_siren)).size === 1 && memes.some((a) => a.statut === 'acceptee' && a.type_document !== 'avoir');
}
/** 500 factures ou plus à ce nom : la première facture qui compte (ni test, ni avoir) parmi les preuves lues, ou undefined. */
export const preuveNomSeul = (lignes, nom, tests) => lignes.find((a) => a.fournisseur_siren && a.type_document !== 'avoir' && !tests.has(a.id) && cleNomFournisseur(a.fournisseur) === cleNomFournisseur(nom));
/** Le rouge « Ni SIREN ni SIRET » passe à l'orange. `phraseConstat` et `etatAccepte` : un point acquitté quand il était rouge le reste. */
function avecNomSeul(c, x, { f, memesNom }) {
  if (c.etat !== 'anomalie' || !reconnuAuSeulNom(f, x, memesNom)) return c;
  return { ...c, etat: 'alerte', etatAccepte: 'anomalie', phrase: `${c.phrase} ; ${PHRASE_NOM_SEUL}`, phraseConstat: c.phrase };
}
/** Cas B : SIRET de 14 chiffres faux à la fin, les 9 premiers justes. Cas C : numéro relu sur l'image. Ailleurs, ou sans preuve : le contrôle d'avant. */
function avecSirenConnu(c, x, { f, memeFournisseur, ibansReconnus }) {
  if (!x?.fournisseur) return c;
  const siret = String(x.fournisseur.siret ?? '').replace(/\s/g, '');
  const fauxALaFin = c.etat === 'anomalie' && /^\d{14}$/.test(siret) && !siretValide(siret) && luhnValide(siret.slice(0, 9));
  const relu = c.etat === 'alerte' && (Array.isArray(x.avertissements) ? x.avertissements : []).includes('identite_completee_par_image');
  if (!fauxALaFin && !relu) return c;
  // Cas B : un SIREN de 9 chiffres lu à part et différent du début du SIRET faux interdit la reprise (deux lectures qui se contredisent).
  const sirenLu = String(x.fournisseur.siren ?? '').replace(/\s/g, '');
  if (fauxALaFin && /^\d{9}$/.test(sirenLu) && sirenLu !== siret.slice(0, 9)) return c;
  const r = sirenDejaConnu(f, x, memeFournisseur, ibansReconnus);
  // Le refus s'ajoute à la phrase ; `phraseConstat` garde les mots d'avant, pour qu'un point déjà acquitté le reste.
  if (r.refus === 'iban') return { ...c, phrase: `${c.phrase} ; ${r.illisible ? PHRASE_SIREN_NON_REPRIS_ILLISIBLE : PHRASE_SIREN_NON_REPRIS_IBAN}`, phraseConstat: c.phrase };
  if (!r.preuveId) return c;
  const siren = sirenDe(x);
  const phrase = fauxALaFin ? `SIREN ${siren} (connu) ; SIRET lu ${siret} : faux à la fin, non retenu` : `SIREN ${siren} relu sur l’image, égal à celui déjà connu`;
  return { id: c.id, titre: c.titre, etat: 'ok', phrase, preuveId: r.preuveId, detailConstat: detailDe('SIREN', siren) };
}
/** N° de TVA d'un fournisseur d'un autre pays de l'UE, lu sur la facture (« tva_ue », mis à plat, majuscules) ; null s'il n'y en a pas ou s'il n'a pas la forme d'un n° (2 lettres de pays + caractères). Sert d'identifiant de repli quand il n'y a pas de SIREN. */
/**
 * Ce que la fiche montre dans le champ « SIRET lu » (même lecture que le contrôle) : le SIRET, sinon le SIREN lu ailleurs, sinon le n° de TVA d'un fournisseur de l'UE ; undefined = « – ⓘ ».
 * `fiche` : l'état des corrections (SIREN / SIRET corrigé à la main ou lu), ou null (base sans corrections).
 */
export function numeroFournisseurAffiche(f, fiche = null) {
  const x = f?.extraction;
  const lu = fiche ? fiche.fournisseur_siret_affiche ?? fiche.fournisseur_siren_affiche : x?.fournisseur?.siret;
  if (lu) return lu;
  const siren = sirenDe(x);
  if (siren) return `SIREN ${siren}`;
  const ue = tvaUeDe(x);
  return ue ? `n° de TVA ${ue} (UE)` : undefined;
}
export function tvaUeDe(x) {
  const v = String(x?.fournisseur?.tva_ue ?? '').toUpperCase().replace(/[^0-9A-Z+*]/g, '');
  return /^[A-Z]{2}[0-9A-Z+*]{4,14}$/.test(v) && !v.startsWith('FR') ? v : null;
}
function controleNumero(x, parImage = false) {
  const base = { id: 'siret', titre: 'SIRET du fournisseur' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  if (!x.fournisseur) return { ...base, etat: 'alerte', manque: true, phrase: `Fournisseur non lu${OBLIGATOIRE}` };
  const siret = String(x.fournisseur.siret ?? '').replace(/\s/g, '');
  const doute = phraseDouteIdentifiants(x);
  if (!siret) {
    // La loi exige le SIREN, pas le SIRET : Contrôles 1 (22/12/2026), un SIREN valide seul est VERT (seul le SIREN est obligatoire) ; avec un doute sur les numéros, ou relu sur
    // l'image, il reste orange avec les mots d'avant (décision prise seul n° 1). Aucun numéro lisible est une anomalie.
    const sirenBrut = String(x.fournisseur.siren ?? '').replace(/\D/g, '');
    const sirenLu = sirenDe(x);
    const precision = PRECISION_ORIGINE[x.origine_identifiant]?.(x) ?? '';
    if (sirenLu && (doute || parImage)) return { ...base, etat: 'alerte', phrase: `SIREN seul : agence à vérifier${precision}${doute}`, detailConstat: detailDe('SIREN', sirenLu) };
    if (sirenLu) return { ...base, etat: 'ok', phrase: `SIREN lu : ${sirenLu}${precision}`, detailConstat: detailDe('SIREN', sirenLu) };
    if (sirenBrut) return { ...base, etat: 'anomalie', phrase: `SIREN ${sirenBrut} invalide` };
    // Fournisseur d'un autre pays de l'UE : il n'a pas de SIREN ; son n° de TVA intracommunautaire est son identifiant. Gris, ni vert ni rouge : le SIRET n'existe pas pour lui.
    const ue = tvaUeDe(x);
    if (ue) return { ...base, etat: 'indisponible', phrase: `Fournisseur de l’UE : n° de TVA ${ue}${doute}`, bulle: BULLE_FOURNISSEUR_UE };
    return { ...base, etat: 'anomalie', phrase: `Ni SIREN ni SIRET sur la facture${doute}` };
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
export function formesDe(nom) {
  const mots = normaliser(String(nom ?? '').replace(/\./g, '')).split(' ').filter(Boolean);
  let [debut, fin] = [0, mots.length];
  while (debut < fin && FORMES_JURIDIQUES.has(mots[debut])) debut++;
  while (fin > debut && FORMES_JURIDIQUES.has(mots[fin - 1])) fin--;
  return [...mots.slice(0, debut), ...mots.slice(fin)].sort().join(' ');
}
// ---- Règle 2 (28/12/2026) : le nom de l'entreprise écrit autrement, à l'adresse de Mon espace. Liste FERMÉE de ce qui peut précéder et suivre le nom : tout mot inconnu = pas de vert.
const TETES_LIBRES = new Set(['societe', 'ste', 'la']);
const SEPARATEURS_ADMIS = /^[\s\-–—,()/:'’]*$/; // « & », « + » et les autres signes : jamais de vert
const SEPARATEUR_FORT = /[\-–—,(]/;        // tiret, virgule ou parenthèse : exigé devant un service, une agence, un chantier…
const SERVICES_SEULS = new Set(['comptabilite', 'compta', 'direction', 'siege']);
const SERVICES_SUIVIS = new Set(['service', 'agence', 'depot', 'chantier']);
const CIVILITES = new Set(['m', 'mme', 'monsieur', 'madame']);
const ATTENTIONS = [['a', 'l', 'attention', 'de'], ['a', 'a'], ['att']];
const MOTS_DE_SUITE_MAX = 4;
/** Les mots du texte BRUT (points retirés : « S.A.S. » → « SAS »), chacun avec le séparateur qui le précède ; `queue` : ce qui suit le dernier mot. */
function decouper(brut) {
  const texte = String(brut ?? '').replace(/\./g, '');
  const mots = [];
  let fin = 0;
  for (const m of texte.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    mots.push({ mot: normaliser(m[0]).replace(/ /g, ''), avant: texte.slice(fin, m.index) });
    fin = m.index + m[0].length;
  }
  return { mots, queue: texte.slice(fin) };
}
/** Ce qui suit le nom : vide, la ville ou le code postal de la fiche, une personne (« à l'attention de … », « M. … »), ou un service après un tiret, une virgule ou une parenthèse. */
function suiteAdmise(mots, i, identite, vus = new Map()) {
  if (i >= mots.length) return true;
  if (vus.has(i)) return vus.get(i);   // chaque position n'est jugée qu'une fois : un texte piégé (« M. M. M. … ») ne fait pas tourner le calcul
  vus.set(i, false);
  const oui = suiteDepuis(mots, i, identite, (n) => suiteAdmise(mots, n, identite, vus));
  vus.set(i, oui);
  return oui;
}
function suiteDepuis(mots, i, identite, suite) {
  const suivent = (attendus, a = i) => attendus.length > 0 && attendus.every((v, k) => mots[a + k]?.mot === v);
  const ville = String(identite.ville ?? '').split(' ').filter(Boolean);
  if (suivent(ville) && suite(i + ville.length)) return true;
  const cps = [identite.cp, ...(identite.adresses ?? []).map((a) => a.cp)].filter(Boolean);
  if (cps.includes(mots[i].mot) && suite(i + 1)) return true;
  // Les mots libres d'un nom de personne ou de service : jusqu'au prochain tiret, virgule ou parenthèse, 4 au plus.
  const apresLibres = (a, min, chiffres) => {
    let k = a;
    while (k < mots.length && k - a < MOTS_DE_SUITE_MAX && (k === a || !SEPARATEUR_FORT.test(mots[k].avant))) {
      if (!mots[k].mot || (!chiffres && /\d/.test(mots[k].mot))) break;
      k++;
    }
    for (let n = k; n >= a + min; n--) if (suite(n)) return true;
    return false;
  };
  for (const a of ATTENTIONS) if (suivent(a) && apresLibres(i + a.length, 1, false)) return true;
  if (CIVILITES.has(mots[i].mot) && apresLibres(i + 1, 1, false)) return true;
  if (!SEPARATEUR_FORT.test(mots[i].avant)) return false;
  if (SERVICES_SEULS.has(mots[i].mot) && suite(i + 1)) return true;
  return SERVICES_SUIVIS.has(mots[i].mot) && apresLibres(i + 1, 0, true);
}
/**
 * Le nom lu commence-t-il par un nom de l'espace ou un nom accepté (au plus un « Société », « Sté », « La » ou une forme juridique devant), suivi seulement de ce que la liste
 * fermée admet, sans aucune forme juridique dans la suite ni forme qui contredise celle du nom (une société sœur à la même adresse reste orange) ?
 */
export function nomSuiviAdmis(nomLu, identite) {
  const { mots, queue } = decouper(nomLu);
  if (!mots.length || !SEPARATEURS_ADMIS.test(queue) || mots.some((m) => !m.mot || !SEPARATEURS_ADMIS.test(m.avant))) return false;
  const connus = [...(identite.noms ?? []).map((nom) => ({ nom, alias: false })), ...(identite.alias ?? []).map((nom) => ({ nom, alias: true }))];
  const tete = mots[0].mot;
  for (const debut of TETES_LIBRES.has(tete) || FORMES_JURIDIQUES.has(tete) ? [0, 1] : [0]) {
    const formeDevant = debut && FORMES_JURIDIQUES.has(tete) ? tete : '';
    for (const c of connus) {
      const n = nomEssentiel(c.nom);
      if (!n) continue;
      let colle = '';
      let k = debut;
      while (k < mots.length && colle.length < n.length) colle += mots[k++].mot;
      if (colle !== n || mots.slice(k).some((m) => FORMES_JURIDIQUES.has(m.mot))) continue;
      // Un nom accepté se reconnaît avec SA forme (comme `estAlias`) ; un nom de l'espace : aucune forme écrite devant ne contredit celles des noms de même essentiel.
      if (c.alias) { if (formeDevant !== formesDe(c.nom)) continue; }
      else if (formeDevant) {
        const formes = (identite.noms ?? []).filter((v) => nomEssentiel(v) === n).map(formesDe).filter(Boolean);
        if (formes.length && !formes.includes(formeDevant)) continue;
      }
      if (suiteAdmise(mots, k, identite)) return true;
    }
  }
  return false;
}
/** La phrase verte de la règle 2 : le nom lu est montré. */
export const phraseNomEcritAutrement = (nomLu) => `${PHRASE_NOM_ET_ADRESSE} (nom lu : « ${String(nomLu).trim().replace(/\s+/g, ' ')} »)`;
/**
 * `identite` : { nom, noms: [...], alias: [...], siren, siret, adresseMots: [...] } de l'espace qui reçoit les factures, donnée par l'appelant (jamais écrite ici).
 * Sans identité (null) : « indisponible » (gris, jamais vert, pas « à confirmer »), avec la phrase qui explique pourquoi.
 */
export function controleDestinataire(x, identite = null) {
  const base = { id: 'destinataire', titre: 'Destinataire' };
  if (!x) return { ...base, etat: 'indisponible', phrase: 'Facture non analysée' };
  if (identite?.illisible) return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: PHRASE_IDENTITE_ILLISIBLE };
  if (!identite || !identite.siren) return { ...base, etat: 'indisponible', nonFait: 'reglage', phrase: PHRASE_IDENTITE_ABSENTE };
  // B7 (22/12/2026) : un nom IDENTIQUE à un nom de l'espace suffit pour le vert, sans numéro (la loi n'exige pas le SIREN du destinataire). Un numéro lu passe toujours AVANT le nom.
  const estNomConnu = (nom) => {
    const n = nomEssentiel(nom);
    return n !== '' && (identite.noms ?? []).some((c) => nomEssentiel(c) === n);
  };
  // Nom IDENTIQUE à un nom accepté de l'espace (aucun ajout deviné ; un établissement se déclare dans les noms acceptés), formes juridiques non contradictoires.
  const nomIdentique = (nom) => {
    const n = nomEssentiel(nom);
    const f = formesDe(nom);
    return n !== '' && (identite.noms ?? []).some((c) => nomEssentiel(c) === n && (f === '' || formesDe(c) === '' || f === formesDe(c)));
  };
  // Un ALIAS déclaré dans les réglages (jamais deviné) : nom IDENTIQUE (espaces, tirets, casse et accents ignorés) ET même forme juridique que lui (aucune d'un côté seulement :
  // « SCI Nom » n'est pas l'alias « Nom »). Il se déclare tel qu'il est écrit sur les factures : « Société Exemple » et « Exemple » sont deux alias distincts.
  const estAlias = (nom) => {
    const n = nomEssentiel(nom);
    const f = formesDe(nom);
    return n !== '' && (identite.alias ?? []).some((a) => nomEssentiel(a) === n && formesDe(a) === f);
  };
  const d = x.destinataire && typeof x.destinataire === 'object' ? x.destinataire : {}; // une extraction sans destinataire (ou abîmée) ne casse jamais la page
  const txt = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  const nomLu = txt(d.nom).trim() ? txt(d.nom) : null;
  const siren = txt(d.siren).replace(/\D/g, '') || (d.siret ? txt(d.siret).replace(/\D/g, '').slice(0, 9) : '');
  const siret = txt(d.siret).replace(/\D/g, '');
  if (siret && siret === identite.siret) return { ...base, etat: 'ok', phrase: `SIRET conforme : ${siret}` };
  if (siren === identite.siren) return { ...base, etat: 'ok', phrase: d.siren_origine === 'tva' && !siret ? `${PHRASE_SIREN_PAR_TVA} : ${siren}` : `SIREN conforme : ${siren}` };
  if (siren) return { ...base, etat: 'anomalie', phrase: `Autre numéro : ${siret || siren} (${nomLu ?? 'nom non lu'})` };
  // Un alias identique suffit, sans l'adresse (c'est une déclaration explicite). Un SIREN lu différent a déjà été refusé plus haut.
  if (nomLu && estAlias(nomLu)) return { ...base, etat: 'ok', phrase: PHRASE_NOM_DECLARE };
  const nomOk = !!nomLu && estNomConnu(nomLu);
  const adresse = txt(d.adresse) ? normaliser(txt(d.adresse)) : '';
  const entier = (m) => ` ${adresse} `.includes(` ${m} `); // adresse de la fiche : mots entiers (« 2 rue » n'est pas « 12 rue »)
  const adresseOk = !!adresse && ((identite.adresseMots ?? []).some((m) => adresse.includes(m)) || (identite.adresses ?? []).some((a) => entier(a.rue) && (!a.cp || entier(a.cp))));
  // « Nom et adresse concordants » seulement avec l'adresse de la fiche (rue en mots entiers ET code postal ; jamais la ville seule, jamais les mots d'adresse).
  const adresseFiche = !!adresse && (identite.adresses ?? []).some((a) => a.rue && a.cp && entier(a.rue) && entier(a.cp));
  // Cas 5 : nom identique, sans numéro : VERT, quelle que soit l'adresse (souvent celle d'un chantier).
  if (nomOk && nomIdentique(nomLu)) return { ...base, etat: 'ok', phrase: adresseFiche ? PHRASE_NOM_ET_ADRESSE : PHRASE_NOM_CONCORDANT };
  // A1 « Accepter ce nom » : le nom lu, et ce qu'il faut pour l'accepter. Jamais de bouton pour le nom du fournisseur LU de la facture (`sansBouton: 'vendeur'`, décision de
  // 3 h 01) ; le fournisseur de la FICHE et l'inversion calculée sont vus par controleDestinataireFacture. Sinon : `nomAAccepter`, les `risques` et l'`avertissement` (le premier).
  const marque = !!(x.inversion || x.fournisseur_ecarte || x.fournisseur_doute);
  const nomVendeur = txt(x.fournisseur && typeof x.fournisseur === 'object' ? x.fournisseur.nom : x.fournisseur);
  const aAccepter = (nom, risques) => {
    const propre = nom.trim().replace(/\s+/g, ' ');
    if (nomVendeur !== '' && nomEssentiel(nomVendeur) === nomEssentiel(propre)) return { nomLuDestinataire: propre, sansBouton: 'vendeur' };
    const liste = RISQUES_NOM.filter((r) => risques.includes(r));
    return { nomLuDestinataire: propre, nomAAccepter: propre, risques: liste, avertissement: liste[0] ?? null };
  };
  // Cas 6 : même nom essentiel, formes juridiques contradictoires (deux entités) : orange, avec ou sans adresse concordante.
  const lue = { nom: detailDe('nom lu', nomLu), adresse: detailDe('adresse lue', txt(d.adresse)) }; // détail de l'empreinte d'un acquittement (constatDe), jamais affiché
  if (nomOk) return { ...base, etat: 'alerte', phrase: PHRASE_AUTRE_FORME, detailConstat: [lue.nom, lue.adresse].filter(Boolean).join(' ; '), ...aAccepter(nomLu, [marque && 'marque', 'forme', !adresseFiche && 'adresse']) };
  // Règle 2 (28/12/2026) : le nom écrit autrement à l'adresse EXACTE de la fiche (rue et code postal), sans aucun numéro lu, sans marque d'inversion ni de doute, et jamais le nom du fournisseur lu.
  if (nomLu && !nomOk && !siret && adresseFiche && !marque && !(nomVendeur !== '' && nomEssentiel(nomVendeur) === nomEssentiel(nomLu)) && nomSuiviAdmis(nomLu, identite)) {
    return { ...base, etat: 'ok', phrase: phraseNomEcritAutrement(nomLu) };
  }
  // Cas 7 et 8 : l'adresse seule. `adresseSeule` est un champ TECHNIQUE (blocEstLeClient), jamais affiché.
  if (adresseOk && !nomLu) return { ...base, etat: 'alerte', phrase: PHRASE_ADRESSE_SANS_NOM, adresseSeule: true, detailConstat: lue.adresse };
  // Le nom lu est TOUJOURS montré (`nomLuDestinataire`). A1 (décision de 3 h 01) : le bouton reste quand le nom est risqué, avec un avertissement ; sans risque (adresse de la
  // FICHE, rue ET code postal, aucune marque) : un clic, comme avant.
  if (adresseOk) return { ...base, etat: 'alerte', phrase: PHRASE_ADRESSE_AUTRE_NOM, adresseSeule: true, detailConstat: [lue.nom, lue.adresse].filter(Boolean).join(' ; '), ...aAccepter(nomLu, [marque && 'marque', !adresseFiche && 'adresse']) };
  if (!nomLu && !adresse) return { ...base, etat: 'alerte', manque: true, phrase: `Destinataire non lu${OBLIGATOIRE}` };
  if (!nomLu) return { ...base, etat: 'anomalie', phrase: 'Adressée à « inconnu »' };
  return { ...base, etat: 'anomalie', phrase: `Adressée à « ${nomLu} »`, ...aAccepter(nomLu, [marque && 'marque', 'rouge']) };
}

/** Ce bloc (nom, SIREN, SIRET, adresse) est-il l'entreprise qui reçoit les factures ? (vert ou orange du contrôle « Destinataire » : numéro, alias, nom ; jamais « Adressée à un autre »). */
function blocEstLeClient(bloc, identite) {
  if (!bloc || (!bloc.nom && !bloc.siren && !bloc.siret)) return false;
  const texte = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null); // une valeur d'un autre type (ancienne lecture abîmée) ne fait jamais planter le contrôle
  const c = controleDestinataire({ destinataire: { nom: texte(bloc.nom), adresse: texte(bloc.adresse), siren: texte(bloc.siren), siret: texte(bloc.siret) } }, identite);
  // Jamais l'adresse seule (un fournisseur de la même ville n'est pas le client) : le champ technique `adresseSeule`, jamais la phrase (B7, D10).
  return c.etat === 'ok' || (c.etat === 'alerte' && c.adresseSeule !== true && c.manque !== true);
}
/**
 * 14/12/2026 : INVERSION lue. Le « fournisseur » lu est le client lui-même ET le « destinataire » lu est quelqu'un d'autre (la lecture a échangé les deux).
 * Rend { fournisseur, destinataire } (les blocs lus, tels qu'ils sont dans l'analyse) ou null. Sans identité de l'espace, ou quand la lecture a déjà tout échangé (`extraction.inversion`) : null.
 */
export function detecterInversion(x, identite = null) {
  if (!x || !identite?.siren || identite.illisible || x.inversion) return null;
  let four = x.fournisseur; const dest = x.destinataire;
  if (four && typeof four === 'object') {
    // Le bloc est jugé TEL QU'IL A ÉTÉ LU : un numéro saisi à la main (avecSirenAffiche) a remplacé celui de la lecture, il ne dit plus qui avait été lu.
    if (x.numero_saisi_a_la_main) four = { ...four, siren: null, siret: null };
    // Ancienne lecture « fournisseur écarté » : le nom du client est rangé à part, le bloc fournisseur est vide.
    if (!four.nom && x.fournisseur_ecarte && typeof x.fournisseur_ecarte === 'object') four = { ...four, nom: x.fournisseur_ecarte.nom ?? null, adresse: four.adresse ?? x.fournisseur_ecarte.adresse ?? null, siret: four.siret ?? (x.numero_saisi_a_la_main ? null : x.fournisseur_ecarte.siret ?? null) };
  }
  if (!four || typeof four !== 'object' || !dest || typeof dest !== 'object' || typeof dest.nom !== 'string' || !dest.nom || !blocEstLeClient(four, identite) || blocEstLeClient(dest, identite)) return null;
  return { fournisseur: four, destinataire: dest };
}
/**
 * Le contrôle « Destinataire » d'une FACTURE (le contrôle d'un bloc est `controleDestinataire`). Quand la lecture a inversé fournisseur et destinataire et que la personne a
 * corrigé le fournisseur (nom ou SIREN : `f.fournisseur`, `f.fournisseur_siren` après `avecSirenAffiche`) pour y mettre celui que la lecture avait pris pour le destinataire,
 * le contrôle est refait sur ce que la lecture avait pris pour le fournisseur (le client). Sinon : le contrôle d'avant, avec un conseil si une inversion est probable.
 */
/** Les champs « Accepter ce nom » d'un contrôle (retirés quand le contrôle est refait ou qu'il n'y a pas de bouton). */
const sansAcceptation = ({ nomAAccepter: _n, risques: _r, avertissement: _a, sansBouton: _s, ...reste }) => reste;
/**
 * A1 « Accepter ce nom » (22/12/2026) : pas de bouton pour le nom du fournisseur de la FICHE (corrigé à la main, `f.fournisseur`), ni quand la lecture a très probablement échangé
 * fournisseur et destinataire (`inverse` : le nom lu est alors celui du vendeur). Le vendeur passe avant l'inversion (sa bulle est la plus claire).
 */
function sansBoutonVendeur(c, f, inverse) {
  if (!c.nomAAccepter) return c;
  const fiche = nomEssentiel(typeof f?.fournisseur === 'string' ? f.fournisseur : '');
  if (fiche !== '' && fiche === nomEssentiel(c.nomAAccepter)) return { ...sansAcceptation(c), sansBouton: 'vendeur' };
  return inverse ? { ...sansAcceptation(c), sansBouton: 'inverse' } : c;
}
/** Le fournisseur de la FICHE a-t-il été corrigé pour y mettre ce que la lecture avait pris pour le destinataire (nom ou SIREN) ? */
function inversionCorrigee(f, inv) {
  const d = inv.destinataire;
  const sirenDest = String(d.siret ?? d.siren ?? '').replace(/\D/g, '').slice(0, 9);
  const nom = nomEssentiel(f?.fournisseur ?? '');
  return (nom !== '' && nom === nomEssentiel(d.nom)) || (sirenDest !== '' && String(f?.fournisseur_siren ?? '') === sirenDest);
}
export function controleDestinataireFacture(f, x, identite = null) {
  const c = controleDestinataire(x, identite);
  // Relecture Fable de la PR 1309 (B1) : hors rouge, une inversion probable ne change ni l'état ni la phrase, mais retire le bouton « Accepter ce nom » (le nom lu serait
  // celui du vendeur) tant que le fournisseur de la fiche n'est pas corrigé ; corrigé, le nom lu est celui de la fiche : `sansBoutonVendeur` le refuse comme « vendeur ».
  if (c.etat !== 'anomalie') {
    const invHorsRouge = c.nomAAccepter ? detecterInversion(x, identite) : null;
    return sansBoutonVendeur(c, f, !!invHorsRouge && !inversionCorrigee(f, invHorsRouge));
  }
  const inv = detecterInversion(x, identite);
  if (!inv) return sansBoutonVendeur(c, f, false);
  const corrige = inversionCorrigee(f, inv);
  if (!corrige) return sansBoutonVendeur({ ...c, phrase: `${c.phrase} ; fournisseur et destinataire peut-être inversés : corrige le fournisseur` }, f, true);
  const { nomLuDestinataire: _lu, ...refait } = sansAcceptation(controleDestinataire({ ...x, destinataire: inv.fournisseur }, identite));
  // Le bloc a été reconnu comme le client (numéro, alias ou nom) et la personne a corrigé le fournisseur : plus d'alerte, sauf un numéro lu qui contredit.
  if (refait.etat === 'anomalie') return sansBoutonVendeur(c, f, true);
  return { ...refait, etat: 'ok', phrase: refait.etat === 'ok' ? `${refait.phrase} (lecture inversée, fournisseur corrigé)` : 'Adressée à l’entreprise (lecture inversée, fournisseur corrigé)' };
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

/**
 * Contrôles 0 (22/12/2026) : ce que le contrôle « Doublon » compare, pour LIRE seulement ces factures-là (fournisseur de 500 factures ou plus).
 * La MÊME lecture du numéro que `controleDoublon` : `{ numero }` (numéro normalisé), sinon `{ ttc, date }` (même TTC et même date), sinon null (rien à comparer : le contrôle ne lit aucune voisine).
 * `f` : la facture telle que `controlerFacture` la donne (une analyse en erreur n'est pas lue).
 */
export function cleDoublon(f) {
  const x = f?.extraction_erreur ? null : f?.extraction;
  const numero = f?.numero_normalise ?? numeroNormalise(f?.numero ?? x?.numero);
  if (numero) return { numero };
  if (f?.montant_ttc != null && f?.date_facture) return { ttc: f.montant_ttc, date: f.date_facture };
  return null;
}
/** La clé d'une voisine pour l'index de la liste : son numéro normalisé, et « TTC en centimes | date » (les deux comparaisons de `controleDoublon`). */
export const numeroDeVoisine = (a) => a?.numero_normalise ?? numeroNormalise(a?.numero);
/**
 * Contrôles 1 (CO-21, 22/12/2026) : les numéros d'une facture pour le « Doublon » : sa clé (`numero_normalise`) et son numéro AFFICHÉ normalisé (correction en vigueur).
 * La correction d'un numéro (migration 143) garde l'ancienne clé quand la nouvelle est déjà prise par une autre facture : le numéro affiché, lui, a changé.
 */
export const numerosDe = (a, x = null) => [...new Set([a?.numero_normalise, numeroNormalise(a?.numero ?? x?.numero)].filter(Boolean))];
export const ttcDateDeVoisine = (a) => (a?.montant_ttc != null && a?.date_facture ? `${Math.round(a.montant_ttc * 100)}|${a.date_facture}` : null);

/**
 * FOU1 (22/12/2026) : les numéros à chercher dans TOUT l'espace pour une facture dont le fournisseur n'a aucun identifiant (ni SIREN, ni n° de TVA de l'UE). Liste vide : rien à
 * chercher (fournisseur identifié, numéro ou total absent). La MÊME question pour la liste, la fiche et l'assistant ; une analyse en erreur n'est pas lue, comme dans `controlerFacture`.
 */
export function numerosSansSiren(f) {
  const x = f?.extraction_erreur ? null : f?.extraction ?? null;
  if (!f || (f.fournisseur_siren ?? sirenDe(x)) || tvaUeDe(x)) return [];
  return centimes(f.montant_ht) === null && centimes(f.montant_ttc) === null ? [] : numerosDe(f, x);
}
/** Même total : les HT au centime ; si le HT manque d'un côté, les deux TTC. Jamais un HT comparé à un TTC. */
function memeTotal(a, b) {
  const [htA, htB] = [centimes(a.montant_ht), centimes(b.montant_ht)];
  if (htA !== null && htB !== null) return htA === htB;
  const [ttcA, ttcB] = [centimes(a.montant_ttc), centimes(b.montant_ttc)];
  return ttcA !== null && ttcA === ttcB;
}
/** FOU1 : la facture de même numéro (sa clé `numero_normalise`) et de même total, non rejetée ; plusieurs : celle qui compte, puis la plus ancienne, puis l'identifiant (jamais l'ordre reçu). */
function jumelleSansSiren(f, numeros, autres) {
  const texte = (v) => String(v ?? '');
  const ordre = (a, b) => (b.statut === 'acceptee') - (a.statut === 'acceptee')
    || (texte(a.date_facture) || '9999').localeCompare(texte(b.date_facture) || '9999') || texte(a.id).localeCompare(texte(b.id));
  return autres.filter((a) => a.id !== f.id && a.statut !== 'refusee' && a.numero_normalise && numeros.includes(a.numero_normalise) && memeTotal(f, a)).sort(ordre)[0] ?? null;
}

/** L'autre facture d'un doublon, choisie de façon STABLE quel que soit l'ordre de lecture : celle qui compte d'abord, puis le plus petit identifiant (sinon la fiche et la liste
 *  pourraient en désigner deux différentes, et un acquittement, qui vaut pour UNE autre facture, ne tiendrait pas). */
const ordreAutreFacture = (a, b) => Number(b.statut === 'acceptee') - Number(a.statut === 'acceptee') || String(a.id).localeCompare(String(b.id));

/** Rouge : même fournisseur (SIREN) et même numéro qu'une facture qui compte (la base refuserait d'ailleurs l'acceptation).
 *  Orange : même numéro qu'une facture qui ne compte pas encore, ou, sans numéro lu, même montant TTC et même date qu'une facture non rejetée.
 *  Gris : SIREN non lu (`suit: 'siret'`), ou ni numéro ni repli possible (`suit: 'numero_date'`) : même cause qu'un autre point (Contrôles 1) ; historique illisible : `nonFait: 'panne'`.
 *  `phraseSeule` : la phrase du point quand l'autre ligne n'est pas allumée (voir `fusionnerMemeCause`). Les factures rejetées ne comptent pas.
 *  `memesNumeroSansSiren` (FOU1) : voir `controlerFacture` ; ne sert que sans SIREN ni n° de TVA de l'UE. Orange : même numéro et même total qu'une autre facture de l'espace.
 *  Acquitter 2 : `memeNumero` marque les deux sorties « même fournisseur et même numéro » (jamais acquittables : la base interdit que les deux comptent). */
export function controleDoublon(f, autres, memesNumeroSansSiren = undefined) {
  // A4 (24/12/2026) : une saisie sans PDF se compare aussi sans identifiant du fournisseur, et « rien trouvé » est alors un vrai « Aucun » (elle n'a pas de numéro à lire).
  const sansPdf = f.sans_pdf === true;
  const base = { id: 'doublon', titre: 'Doublon' };
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  const ue = siren ? null : tvaUeDe(f.extraction);
  // FOU1 : sans SIREN, les factures de tout l'espace qui portent le même numéro, si l'appelant les a lues.
  const numerosEspace = !siren && !ue && memesNumeroSansSiren !== undefined ? numerosSansSiren(f) : [];
  if (numerosEspace.length) {
    if (!Array.isArray(memesNumeroSansSiren)) return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: PHRASE_PRECEDENTES_ILLISIBLES };
    const m = jumelleSansSiren(f, numerosEspace, memesNumeroSansSiren);
    const nom = String(m?.fournisseur ?? '').trim();
    if (m) return { ...base, etat: 'alerte', phrase: `Doublon possible : même numéro et même total ${nom ? `que la facture de ${nom}` : 'qu’une autre facture'}`, autreId: m.id };
  }
  // Sans SIREN : le point est sur la ligne « SIRET du fournisseur » (un seul point pour une seule cause).
  if (!siren && !ue && !sansPdf) return { ...base, etat: 'indisponible', suit: 'siret', phrase: 'Non contrôlé : voir la ligne « SIRET du fournisseur »', phraseSeule: 'Non contrôlé : SIRET du fournisseur non lu ou invalide' };
  if (autres === null) return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: PHRASE_PRECEDENTES_ILLISIBLES };
  const numeros = numerosDe(f, f.extraction);
  const numero = numeros[0] ?? null;
  // Sans SIREN, le fournisseur est reconnu par son n° de TVA de l'UE : l'appelant donne les factures de même n° ; une facture qui dit autre chose (`tva_ue` connu et différent) n'est jamais comparée.
  const candidates = autres.filter((a) => a.id !== f.id && a.statut !== 'refusee' && (!ue || a.tva_ue === undefined || a.tva_ue === ue));
  if (numero) {
    // CO-21 (Contrôles 1) : la clé ET le numéro affiché, des deux côtés. Une correction de numéro (143) vers un numéro déjà pris garde l'ANCIENNE clé : sans le numéro affiché, rien ne se voyait.
    const memes = candidates.filter((a) => numerosDe(a).some((n) => numeros.includes(n))).sort(ordreAutreFacture);
    const acceptee = memes.find((a) => a.statut === 'acceptee');
    // Spec 10, PR 10c (C6) : `autreId` = la facture trouvée (l'écran l'envoie comme original d'un rejet « Doublon ») ; `etat` et `phrase` ne changent pas.
    // Relecture Fable : la phrase dit le numéro COMMUN (celui qui a fait la correspondance), jamais le numéro affiché de l'autre facture quand c'est son ancienne clé qui correspond
    // (A corrigée de F-100 en F-129, clé restée F-100 ; une vraie nouvelle F-100 doit lire « N° F-100 », pas « N° F-129 »). Écrit tel qu'imprimé quand l'une des deux le porte.
    const commun = (a) => {
      const n = numerosDe(a).find((v) => numeros.includes(v)) ?? numero;
      const ici = f.numero ?? f.extraction?.numero;
      return [a.numero, ici].find((v) => v != null && numeroNormalise(v) === n) ?? n;
    };
    if (acceptee) return { ...base, etat: 'anomalie', phrase: `N° ${commun(acceptee)} déjà porté par une facture qui compte`, autreId: acceptee.id, memeNumero: true };
    if (memes.length) return { ...base, etat: 'alerte', phrase: `Doublon possible : n° ${commun(memes[0])} aussi sur une autre facture`, autreId: memes[0].id, memeNumero: true };
    return { ...base, etat: 'ok', phrase: 'Aucun' };
  }
  if (f.montant_ttc != null && f.date_facture) {
    // Décision du 24/12/2026 : « Non, ce sont deux factures » suffit : le couple refusé n'allume plus ce point (rien à acquitter).
    const m = candidates.filter((a) => !f.refus_meme?.includes(a.id) && a.montant_ttc != null && Math.round(a.montant_ttc * 100) === Math.round(f.montant_ttc * 100) && a.date_facture === f.date_facture).sort(ordreAutreFacture)[0];
    if (m) return { ...base, etat: 'alerte', phrase: `Doublon possible : même TTC et même date que le n° ${m.numero ?? 'sans numéro'}`, autreId: m.id };
  }
  if (sansPdf) return { ...base, etat: 'ok', phrase: 'Aucun' };
  return { ...base, etat: 'indisponible', suit: 'numero_date', phrase: 'Non contrôlé : voir la ligne « Numéro et date »', phraseSeule: 'Non contrôlé : n° de facture non lu' };
}

// ---------- 3 bis. Numéro et date (Contrôles 1, 22/12/2026 : ligne neuve, obligatoire) ----------
/** Seule la PRÉSENCE est contrôlée (pas de date « dans le futur », pas de format). Numéro : la MÊME lecture que le « Doublon » ; date : `f.date_facture`. */
export function controleNumeroDate(f) {
  const base = { id: 'numero_date', titre: 'Numéro et date' };
  const x = f?.extraction_erreur ? null : f?.extraction;
  const numero = f?.numero_normalise ?? numeroNormalise(f?.numero ?? x?.numero);
  const date = f?.date_facture ?? null;
  if (numero && date) return { ...base, etat: 'ok', phrase: `N° ${String(f?.numero ?? x?.numero ?? numero).trim() || numero} du ${dateFr(date)}` };
  const phrase = !numero && !date ? 'N° et date de facture non lus : obligatoires' : !numero ? `N° de facture non lu${OBLIGATOIRE}` : `Date de facture non lue${OBLIGATOIRE}`;
  return { ...base, etat: 'alerte', manque: true, phrase };
}

// ---------- 3 ter. Agence du fournisseur (B1a, 22/12/2026 : obligatoire) ----------
export const PHRASE_AGENCE_MANQUANTE = `Agence du fournisseur non choisie${OBLIGATOIRE}`;
export const BULLE_AGENCE_OBLIGATOIRE = 'Cette facture ne compte pas dans les prix et les budgets tant que l’agence du fournisseur n’est pas choisie. Choisis-la dans la case « Agence » de « La facture ».';
/**
 * `agences` : toutes les agences lues, avec leur entreprise ; null = illisibles (contrôle non fait, jamais vert). `agenceChoisie` : l'agence retenue par l'appelant (le choix de la
 * personne sur la fiche, sinon `agenceRetenue` d'agences.js) ; null = aucune ; absente = celle de la base.
 * `sansMotif` : le point compte dans « N à vérifier » mais ne demande aucun motif : sans agence, « Accepter » reste grisé quoi qu'on écrive ; seul le choix de l'agence débloque.
 * Seule une facture à traiter peut recevoir un point ; une facture qui compte montre seulement la ligne verte. Rend null quand il n'y a rien à montrer.
 */
export function controleAgence(f, agences, agenceChoisie = undefined) {
  const base = { id: 'agence', titre: 'Agence du fournisseur' };
  const id = agenceChoisie === undefined ? f?.etablissement_id ?? null : agenceChoisie;
  const agence = id && Array.isArray(agences) ? agences.find((a) => String(a.id) === String(id)) ?? null : null;
  const vert = () => ({ ...base, etat: 'ok', phrase: `Agence : ${libelleAgence(agence)}` });
  if (f?.statut !== 'a_valider') return f?.statut === 'acceptee' && agence ? vert() : null;
  if (!Array.isArray(agences)) return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: 'Non contrôlé : agences illisibles, réessayer' };
  if (agence) return vert();
  const x = f.extraction_erreur ? null : f.extraction;
  // Fournisseur non lu : même cause que la ligne « SIRET du fournisseur » (un seul point) ; si elle n'est pas allumée, `fusionnerMemeCause` en fait un point à lui.
  if (!(f.fournisseur_siren ?? sirenDe(x)) && !tvaUeDe(x)) return { ...base, etat: 'indisponible', suit: 'siret', phrase: 'Non contrôlé : voir la ligne « SIRET du fournisseur »', phraseSeule: PHRASE_AGENCE_MANQUANTE, sansMotif: true, bulle: BULLE_AGENCE_OBLIGATOIRE };
  return { ...base, etat: 'alerte', manque: true, sansMotif: true, phrase: PHRASE_AGENCE_MANQUANTE, bulle: BULLE_AGENCE_OBLIGATOIRE };
}

// ---------- 4 bis. Doublon probable : même contenu (13/12/2026) ----------
// Deux factures du MÊME fournisseur, de numéros et de dates différents, qui portent le même total et les mêmes lignes de produits : c'est la même commande comptée deux fois.
// Le contrôle « Doublon » ci-dessus ne voit que le numéro ; celui-ci compare le CONTENU, avec les factures non rejetées (« à valider » comprises) : une copie rejetée ne compte plus, quel que soit le motif (DBL1, 22/12/2026).
// L'outil avertit, il ne bloque pas : `sansBlocage` = compté comme un point à vérifier (pastille, synthèse) mais jamais dans `alertesAffichees` (aucun motif exigé pour accepter).
// Calcul fait ici, en code (aucun calcul de base) : le seul coût est de lire les lignes des voisines de MÊME TOTAL (`candidatsContenu`), jamais celles de tout l'historique.
export const TITRE_DOUBLON_CONTENU = 'Doublon probable (même contenu)';
export const SEUIL_LIGNES_IDENTIQUES = 0.6; // part des lignes identiques à partir de laquelle on prévient (orange)
export const SEUIL_LIGNES_ROUGE = 0.9; // part des lignes identiques à partir de laquelle, avec le MÊME total HT exact (et les autres conditions), le signe est rouge
export const MIN_LIGNES_IDENTIQUES = 2; // une seule ligne en commun ne prouve rien (abonnement, forfait, commande d'un seul article)
export const JOURS_ROUGE_MAX = 90; // au-delà de cet écart de dates, la même commande peut être légitimement repassée : orange au plus
export const PHRASE_CONTENU_ILLISIBLE = 'Non comparée : historique du fournisseur illisible';
export const PHRASE_CONTENU_TROP = 'Non comparée : ce fournisseur a trop de factures pour les comparer toutes (500 ou plus)';

/** Clé du nom d'un fournisseur sans SIREN : le nom en minuscules, tel quel (un nom vide ne regroupe personne). Le MÊME calcul dans la liste, la fiche et l'assistant : la base compare par « ilike » exact, sans rien retirer. */
export const cleNomFournisseur = (n) => (String(n ?? '').trim() ? String(n).toLowerCase() : '');

const centimes = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 100));
/** Nombre lu en texte avec virgule (« 2,5 ») ou point ; null si ce n'est pas un nombre. */
const nombreLu = (x) => { if (x === null || x === undefined || x === '') return null; const n = Number(String(x).replace(',', '.')); return Number.isFinite(n) ? n : null; };

/** Référence « à plat » : majuscules, sans accent, sans espace ni ponctuation (« K417 5120-047 731 » → « K4175120047731 »). */
export const referenceCompacte = (r) => String(r ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Deux références désignent le même produit : identiques une fois mises à plat, ou l'une porte devant l'autre un petit code de lot ou interne
 * (« K417 5120047731 » et « 5120047731 »). Le code de tête doit contenir une lettre (ou n'être que des zéros) et faire 5 caractères au plus ; le reste, 6 au moins avec un chiffre.
 */
export function memeReference(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const [court, long] = a.length <= b.length ? [a, b] : [b, a];
  const ecart = long.length - court.length;
  if (court.length < 6 || !/\d/.test(court) || ecart > 5 || !long.endsWith(court)) return false;
  const tete = long.slice(0, ecart);
  return /[A-Z]/.test(tete) || /^0+$/.test(tete);
}

/** Une ligne de période ou de contrat (abonnement, loyer, entretien, « du 01/11 au 30/11 », un mois) : elle se répète sans être un doublon, elle ne compte ni pour ni contre. */
const MOTS_PERIODE = /\b(abonnement|abt|loc|loyer|redevance|mensualite|mensuel|mensuelle|trimestre|trimestriel|trimestrielle|annuel|annuelle|forfait|periode|assurance|leasing|location|cotisation|contrat|entretien|maintenance|telesurveillance|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b|\bdu \d{1,2} \d{1,2}\b.*\bau \d{1,2} \d{1,2}\b/;
export const lignePeriodique = (designation) => MOTS_PERIODE.test(normaliser(designation));

/** Lignes qui comptent pour la comparaison : ni vides, ni à 0 € (une ligne gratuite ne change rien à la commande), ni de période. Chaque ligne : référence à plat (peut être vide), désignation à plat, quantité. */
export function lignesComparables(lignes) {
  const gratuite = (l) => (centimes(l.montant_ht) !== null ? centimes(l.montant_ht) === 0 : centimes(l.prix_unitaire_ht) === 0);
  return (lignes ?? [])
    .filter((l) => l && !l.ligne_vide && (String(l.reference_fournisseur ?? '').trim() || String(l.designation ?? '').trim()) && !gratuite(l) && !lignePeriodique(l.designation))
    .map((l) => ({ ref: referenceCompacte(l.reference_fournisseur), des: normaliser(l.designation), qte: nombreLu(l.quantite) }));
}

const memeQuantite = (a, b) => (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 1e-6);
const DESIGNATION_MIN = 4; // une désignation plus courte (« Port », « RAS ») ne prouve rien

/**
 * Combien de lignes sont identiques et sur combien (le plus grand des deux nombres de lignes).
 * `fortes` : même référence (et même quantité) ; `faibles` : une des deux lignes n'a pas de référence, on compare alors la désignation mise à plat (et la quantité).
 * Les prix peuvent différer un peu.
 */
export function compterLignesIdentiques(lignesA, lignesB) {
  const a = lignesComparables(lignesA);
  const libres = lignesComparables(lignesB);
  const sur = Math.max(a.length, libres.length);
  const utilisable = (l) => Boolean(l.ref) || l.des.length >= DESIGNATION_MIN;
  const utilisables = Math.min(a.filter(utilisable).length, libres.filter(utilisable).length);
  const periodiques = (lignesA ?? []).some((x) => x && lignePeriodique(x.designation)) || (lignesB ?? []).some((x) => x && lignePeriodique(x.designation));
  let fortes = 0;
  let faibles = 0;
  for (const l of a) {
    let i = l.ref ? libres.findIndex((m) => m.ref && memeReference(l.ref, m.ref) && memeQuantite(l.qte, m.qte)) : -1;
    if (i >= 0) { fortes++; libres.splice(i, 1); continue; }

    i = l.des.length >= DESIGNATION_MIN ? libres.findIndex((m) => (!m.ref || !l.ref) && m.des === l.des && memeQuantite(l.qte, m.qte)) : -1;
    if (i >= 0) { faibles++; libres.splice(i, 1); }
  }
  return { identiques: fortes + faibles, fortes, faibles, sur, utilisables, periodiques };
}

const estAvoirDoc = (x) => x?.type_document === 'avoir';

/**
 * Voisines de même fournisseur qui peuvent ressembler à `f` : même total HT ou même total TTC (non nul), l'une et l'autre des factures (pas des avoirs), aucune de test, voisine non rejetée.
 * Premier tri, sans les lignes : c'est lui qui dit quelles lignes aller lire (jamais celles de tout l'historique).
 */
export function candidatsContenu(f, voisines) {
  if (!Array.isArray(voisines) || estAvoirDoc(f) || f.test === true) return [];
  const ht = centimes(f.montant_ht);
  const ttc = centimes(f.montant_ttc);
  return voisines.filter((a) => a.id !== f.id && a.statut !== 'refusee' && !estAvoirDoc(a) && a.test !== true
    && ((ht !== null && ht !== 0 && centimes(a.montant_ht) === ht) || (ttc !== null && ttc !== 0 && centimes(a.montant_ttc) === ttc)));
}

const jourDe = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d ?? '')); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 : null; };

/**
 * `contenu` : { lignes (celles de f ; sinon `lignesDeF`), lignesVoisines : Map(id → lignes) ou null (lecture impossible), voisines (facultatif : les voisines de même fournisseur, SIREN ou à défaut même nom ; sinon `voisines`), raison ('trop' : plus de 500 factures chez ce fournisseur ; sinon illisible) }.
 * Vert : aucune voisine de même total, ou aucune ne lui ressemble. Orange : même total (HT ou TTC) ET au moins 60 % de lignes identiques (2 au moins).
 * Rouge : 90 % au moins de lignes identiques toutes reconnues par leur référence, même total HT exact, autre facture acceptée ou à valider, dates à 90 jours au plus l'une de l'autre.
 * Gris (jamais vert) : historique ou lignes illisibles, ou rien de comparable, alors qu'une voisine a le même total. Avoir, facture de test : non comparés.
 */
export function controleDoublonContenu(f, voisines, contenu, lignesDeF = []) {
  const base = { id: 'doublon_contenu', titre: TITRE_DOUBLON_CONTENU, sansBlocage: true };
  if (estAvoirDoc(f)) return { ...base, etat: 'ok', phrase: 'Avoir : pas de comparaison de contenu' };
  if (f.test === true) return { ...base, etat: 'indisponible', phrase: 'Facture de test : non comparée' };
  if (voisines === null) return { ...base, etat: 'indisponible', aSavoir: true, phrase: contenu?.raison === 'trop' ? PHRASE_CONTENU_TROP : PHRASE_CONTENU_ILLISIBLE };
  const candidats = [...candidatsContenu(f, voisines)].sort(ordreAutreFacture);
  if (candidats.length === 0) return { ...base, etat: 'ok', phrase: 'Aucune autre facture de ce fournisseur ne lui ressemble' };
  const miennes = contenu?.lignes ?? lignesDeF;
  const lues = contenu?.lignesVoisines ?? null;
  const ht = centimes(f.montant_ht);
  const trouvees = [];
  let nonLues = 0;
  let rienDeComparable = 0;
  for (const a of candidats) {
    const siennes = lues?.get(a.id);
    if (!lues || !Array.isArray(miennes) || miennes.length === 0 || !Array.isArray(siennes) || siennes.length === 0) { nonLues++; continue; }
    const r = compterLignesIdentiques(miennes, siennes);
    if (r.utilisables === 0) { if (!r.periodiques) rienDeComparable++; continue; } // lignes de période seulement : facture récurrente, rien à signaler ; sinon rien d'exploitable : gris
    if (r.identiques >= MIN_LIGNES_IDENTIQUES && r.identiques / r.sur >= SEUIL_LIGNES_IDENTIQUES) {
      const memeHt = ht !== null && ht !== 0 && centimes(a.montant_ht) === ht;
      const ecart = jourDe(f.date_facture) !== null && jourDe(a.date_facture) !== null ? Math.abs(jourDe(f.date_facture) - jourDe(a.date_facture)) : null;
      const rouge = r.identiques / r.sur >= SEUIL_LIGNES_ROUGE && r.faibles === 0 && memeHt && ecart !== null && ecart <= JOURS_ROUGE_MAX;
      trouvees.push({ a, ...r, part: r.identiques / r.sur, memeHt, rouge });
    }
  }
  if (trouvees.length === 0) {
    const a = candidats[0];
    const n = a.numero ?? 'sans numéro';
    if (nonLues > 0) return { ...base, etat: 'indisponible', aSavoir: true, phrase: `Même total que la facture ${n} : lignes non lues, comparer à la main` };
    if (rienDeComparable > 0) return { ...base, etat: 'indisponible', aSavoir: true, phrase: `Même total que la facture ${n} : lignes sans référence ni désignation exploitable, comparer à la main` };
    return { ...base, etat: 'ok', phrase: 'Aucune autre facture de ce fournisseur ne lui ressemble' };
  }
  trouvees.sort((x, y) => Number(y.rouge) - Number(x.rouge) || y.part - x.part || Number(y.memeHt) - Number(x.memeHt) || ordreAutreFacture(x.a, y.a));
  const m = trouvees[0];
  const statut = m.a.statut === 'acceptee' ? ', qui compte déjà' : '';
  const s = (n) => (n > 1 ? 's' : '');
  const reste = trouvees.length > 1 ? ` (et ${trouvees.length - 1} autre${s(trouvees.length - 1)})` : '';
  const memeTotal = m.memeHt ? 'même total' : 'même total TTC';
  const phrase = `Ressemble à la facture ${m.a.numero ?? 'sans numéro'}${m.a.date_facture ? ` du ${dateFr(m.a.date_facture)}` : ''} : ${m.identiques} ligne${s(m.identiques)} sur ${m.sur} identique${s(m.identiques)}${m.faibles ? ' (certaines reconnues à leur désignation)' : ''}, ${memeTotal}${statut}${reste}`;
  return { ...base, etat: m.rouge ? 'anomalie' : 'alerte', phrase, autreFactureId: m.a.id };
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

/**
 * IBAN masqué (« FR76 •••• 0189 ») : on ne montre jamais l'IBAN entier dans une liste ou une alerte. A2-2 (15/12/2026) : DÉPLACÉ ici (une seule définition) depuis
 * achatscommun/fiche-fournisseur-logique.js, qui le ré-exporte : ce fichier est copié au serveur et n'a le droit d'importer que logique.js (scripts/preparer-fonctions.js).
 */
export function masquerIban(iban) {
  const n = normaliserIban(iban);
  if (!n) return '—';
  return n.length < 9 ? n : `${n.slice(0, 4)} •••• ${n.slice(-4)}`;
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
/** La facture a-t-elle un fournisseur identifié et un IBAN ? Sinon les acquittements d'IBAN des autres ne servent pas (pas de lecture). */
export const aUnIbanAComparer = (f) => !!ibanFacture(f) && !!(f.fournisseur_siren ?? sirenDe(f.extraction) ?? tvaUeDe(f.extraction));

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
/** « IBAN connu = 2 factures acceptées » (décision du 13/12/2026) : un IBAN porté par au moins 2 AUTRES factures acceptées DISTINCTES du même fournisseur est connu (vert, pas d'alerte). */
export const IBAN_CONNU_A_PARTIR_DE = 2;
/** `soi` : la facture examinée est elle-même acceptée (elle n'est jamais comptée comme « autre », mais le texte dit le total avec elle). */
export const phraseIbanConnu = (n, soi = false) => (soi ? `IBAN déjà utilisé sur ${n} autres factures de ce fournisseur qui comptent (avec celle-ci, ${n + 1})` : `IBAN déjà utilisé sur ${n} factures de ce fournisseur qui comptent`);
/** Une seule facture acceptée porte cet IBAN : information grise, jamais une alerte. */
export const PHRASE_IBAN_VU_UNE_FOIS = 'IBAN vu sur 1 facture qui compte : connu à partir de la 2e';
export const PHRASE_IBAN_VU_UNE_FOIS_SOI = 'IBAN vu sur 1 autre facture qui compte (avec celle-ci, 2) : connu à partir de la 2e';
export const BULLE_IBAN_VU_UNE_FOIS = 'Cet IBAN figure sur une seule facture de ce fournisseur qui compte. Dès la 2e, il sera considéré comme connu. Rien n’est bloqué.';
/** Un AUTRE IBAN est déjà connu (2 factures acceptées ou plus) et celui-ci n'a été vu que sur 1 facture acceptée : le moment où l'avertissement sert le plus (orange, sans motif, sans blocage). */
export const PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS = 'IBAN différent de celui habituellement utilisé par ce fournisseur (vu sur 1 seule facture)';
/** IBAN COMPLET dont la clé de contrôle est fausse (souvent un IBAN mal lu par l'IA) : décision du 12/12/2026, GARDÉ en simple information (même famille que « IBAN différent » : sans motif, sans blocage), orange. */
export const PHRASE_IBAN_INVALIDE = 'Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF';
/** IBAN masqué sur le document (étoiles) ou lu en partie : état neutre, aucune alerte (décision du 13/12/2026 : l'alerte ne sonne que si l'IBAN CHANGE). */
export const PHRASE_IBAN_PARTIEL = 'IBAN non lisible en entier (masqué sur le document)';
export const BULLE_IBAN_PARTIEL = 'Le document imprime cet IBAN en partie masqué (ou la lecture n’en a pris qu’une partie) : il n’y a rien à comparer. L’IBAN lu est gardé tel quel ; l’alerte ne sonne que si un IBAN complet change.';
export const PHRASE_IBAN_RIEN_A_COMPARER = 'Aucun IBAN sur ses factures qui comptent : rien à comparer';
const estAvoirDocIban = (x) => x?.type_document === 'avoir';
/** Deux lignes de la base qui sont le même document : même n° normalisé, ou (sans n° commun) même date de facture et même TTC. */
const memeDocument = (x, y) => (!!x.numero_normalise && x.numero_normalise === y.numero_normalise)
  || (x.date_facture != null && x.montant_ttc != null && x.date_facture === y.date_facture && Number(x.montant_ttc) === Number(y.montant_ttc));
// ---------- IBAN acquitté, jamais appris (décision du 29/12/2026) ----------
/**
 * Les factures dont le point « IBAN » est acquitté ne prouvent jamais leur IBAN, même quand elles comptent, et quel que soit le constat recalculé : seul « Je reconnais ce nouvel
 * IBAN » déclare un IBAN bon. `lignes` : les acquittements EN VIGUEUR (v_factures_points_acquittes) ; chaque facture concernée est marquée `iban_acquitte: true`.
 * `lignes` null (lecture en échec) : on ne sait pas, toutes sont marquées `iban_acquitte: null` (jamais un faux vert) ; undefined (base sans la vue) : aucun acquittement possible.
 */
export function marquerIbanAcquittes(factures, lignes) {
  if (!Array.isArray(factures) || lignes === undefined) return factures;
  if (!Array.isArray(lignes)) return factures.map((a) => ({ ...a, iban_acquitte: null }));
  const ids = new Set(lignes.filter((l) => l?.controle === 'iban').map((l) => l.facture_id));
  return ids.size ? factures.map((a) => (ids.has(a.id) ? { ...a, iban_acquitte: true } : a)) : factures;
}

// ---------- IBAN reconnu par une personne (A2-2, 15/12/2026) : option interne du contrôle, rien d'autre ne change ----------
/** Phrase du vert « reconnu » : SANS personne (fonction pure copiée au serveur) ; l'écran ajoute « par … » avec les mêmes mots que les autres écrans (A2-3). */
export const phraseIbanReconnu = (quand) => `IBAN reconnu le ${dateFr(quand)}`;
/** Une ligne de la vue v_ibans_reconnus → la forme que le contrôle reçoit : { id, iban, reconnu_le, reconnu_par, par_ou } (+ facture_id, gardé pour juger la facture d'origine). */
export const ibanReconnuDeLigne = (l) => ({ id: l.id, iban: normaliserIban(l.iban_normalise), reconnu_le: l.cree_le ?? null, reconnu_par: l.cree_par ?? null, par_ou: l.par_ou ?? null, facture_id: l.facture_id ?? null });
/** Clé d'un fournisseur pour les reconnaissances : son SIREN (AFFICHÉ : après la correction à la main), sinon `tva:` + son n° de TVA de l'UE ; null si aucune. Un IBAN reconnu pour X ne l'est jamais pour Y. */
export function cleReconnaissance(f) {
  const siren = f?.fournisseur_siren ?? sirenDe(f?.extraction);
  if (siren) return siren;
  const ue = tvaUeDe(f?.extraction);
  return ue ? `tva:${ue}` : null;
}
/** Clé d'une ligne de la vue : le SIREN, sinon `tva:` + le n° de TVA de l'UE. */
export const cleDeLigneReconnue = (l) => (l?.fournisseur_siren ? String(l.fournisseur_siren) : l?.fournisseur_tva_ue ? `tva:${l.fournisseur_tva_ue}` : null);
/**
 * Les reconnaissances encore valables : une reconnaissance dont la facture d'origine est REFUSÉE ou de TEST est ignorée (I1 de la relecture de la PR 1142 : refuser la facture défait la
 * confiance qu'elle avait donnée). `origines` : Map(identifiant de la facture d'origine → { statut, test }) ; une origine inconnue (autre espace, illisible) est ignorée aussi (côté sûr :
 * l'alerte reste) ; `origines` null (lecture impossible) : aucune reconnaissance, comportement d'avant.
 */
export function reconnusValables(lignes, origines) {
  if (!Array.isArray(lignes) || !origines || typeof origines.get !== 'function') return [];
  return lignes.filter((l) => { const o = origines.get(l.facture_id); return !!o && o.statut !== 'refusee' && o.test !== true; });
}
/** Index des reconnaissances par clé de fournisseur : Map(clé → [forme du contrôle]). Une seule lecture pour toute une liste, jamais de boucle n × n. */
export function indexerIbansReconnus(lignes) {
  const index = new Map();
  for (const l of Array.isArray(lignes) ? lignes : []) {
    const cle = cleDeLigneReconnue(l);
    if (!cle || !normaliserIban(l.iban_normalise)) continue;
    if (!index.has(cle)) index.set(cle, []);
    index.get(cle).push(ibanReconnuDeLigne(l));
  }
  return index;
}
/** Les reconnaissances du fournisseur de cette facture (liste vide : aucune, ou facture sans clé). */
export const ibansReconnusDe = (index, f) => { const cle = cleReconnaissance(f); return cle && index?.get ? (index.get(cle) ?? []) : []; };

/**
 * `memeFournisseur` : les autres factures du même SIREN, ou, pour un fournisseur de l'UE sans SIREN, du même n° de TVA (null = lecture impossible). Sans lecture, sans SIRET, sans IBAN ou avec un IBAN masqué : gris, sans alerte.
 * A2-2 : `options.ibansReconnus` ([{ id, iban, reconnu_le, reconnu_par, par_ou }], les reconnaissances de CE fournisseur, vide par défaut : mêmes résultats qu'avant) ; ordre : gris et clé fausse inchangés ;
 * ≥ 2 factures acceptées avec cet IBAN : vert « déjà utilisé » inchangé ; sinon IBAN reconnu : vert « IBAN reconnu le JJ/MM/AAAA » (même sans historique lisible) ; sinon la suite d'avant.
 * `phrase` reste la constante d'avant ; le détail est dans des champs à part, que l'écran met en forme (ibanHabituelMasque, ibanFactureMasque, nbFacturesMemeIban, reconnaissable, reconnuLe…).
 */
export function controleIban(f, memeFournisseur = [], options = {}) {
  let c = controleIbanSansMarque(f, memeFournisseur, options ?? {});
  // Acquittements illisibles : une alerte et un IBAN reconnu restent ; tout le reste (vert ou gris « vu une fois ») n'est pas prouvé : contrôle non fait.
  if (c.etat !== 'alerte' && !c.reconnaissanceId && !c.reconnuLe && ibanValide(ibanFacture(f)) && memeFournisseur?.some((a) => a.id !== f.id && a.iban_acquitte === null && a.statut === 'acceptee' && a.iban_normalise)) {
    c = { id: c.id, titre: c.titre, etat: 'indisponible', nonFait: 'panne', phrase: PHRASE_PANNE };
  }
  return c.reconnaissable === true ? c : { ...c, reconnaissable: false };
}
function controleIbanSansMarque(f, memeFournisseur, { ibansReconnus = [] }) {
  const base = { id: 'iban', titre: 'IBAN' };
  const iban = ibanFacture(f);
  if (!iban) return { ...base, etat: 'indisponible', phrase: aucunIban };
  if (ibanMasque(iban)) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_MASQUE }; // gris, sans alerte (rien à payer sur cet IBAN)
  if (!ibanValide(iban) && (ibanEtoile(f.extraction?.iban) || ibanPartiel(iban))) return { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_PARTIEL, bulle: BULLE_IBAN_PARTIEL }; // gris « – ⓘ », compté « aucun point relevé »
  if (!ibanValide(iban)) return { ...base, etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_INVALIDE, detailConstat: detailDe('IBAN lu', iban) }; // information seule : n'entre ni dans les alertes ni dans les points à vérifier
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  const ue = siren ? null : tvaUeDe(f.extraction);
  if (!siren && !ue) return { ...base, etat: 'indisponible', phrase: PHRASE_SIRET_NON_LU };
  // Reconnu par une personne pour CE fournisseur (le plus récent si plusieurs) : un vert, jamais un avertissement, jamais un blocage.
  const reconnu = (Array.isArray(ibansReconnus) ? ibansReconnus : []).filter((r) => r && normaliserIban(r.iban) === iban)
    .sort((a, b) => (Date.parse(b.reconnu_le) || 0) - (Date.parse(a.reconnu_le) || 0))[0] ?? null; // plus récent d'abord (texte ou objet Date)
  const vertReconnu = () => ({ ...base, etat: 'ok', phrase: phraseIbanReconnu(reconnu.reconnu_le), reconnuLe: reconnu.reconnu_le ?? null, reconnuPar: reconnu.reconnu_par ?? null, parOu: reconnu.par_ou ?? null, reconnaissanceId: reconnu.id ?? null });
  if (memeFournisseur === null) return reconnu ? vertReconnu() : { ...base, etat: 'indisponible', phrase: PHRASE_PRECEDENTES_ILLISIBLES };
  // Seules les factures ACCEPTÉES comptent (une facture refusée ou à valider n'apprend rien) ;
  // comparaison sur l'IBAN normalisé (espaces, casse). Le « 2 » compte des factures DISTINCTES : ni avoir, ni facture de test, et une copie (même n° normalisé, ou même date et même TTC) ne compte qu'une fois.
  const compte = (a) => a.statut === 'acceptee' && !estAvoirDocIban(a) && a.test !== true;
  const acceptees = memeFournisseur.filter((a) => a.id !== f.id && compte(a) && (!ue || a.tva_ue === undefined || a.tva_ue === ue));
  // Point « IBAN » acquitté : jamais une preuve (29/12/2026).
  const utiles = acceptees.filter((a) => a.iban_acquitte !== true).map((a) => ({ a, iban: normaliserIban(a.iban_normalise) })).filter((x) => !!x.iban && !ibanMasque(x.iban) && !ibanPartiel(x.iban));
  if (utiles.length === 0) return reconnu ? vertReconnu() : { ...base, etat: 'indisponible', phrase: PHRASE_IBAN_RIEN_A_COMPARER };
  const distinctes = (liste) => {
    const gardees = [];
    for (const { a } of liste) if (!gardees.some((g) => memeDocument(g, a))) gardees.push(a);
    return gardees.length;
  };
  const nombre = distinctes(utiles.filter((x) => x.iban === iban));
  const soi = f.statut === 'acceptee' && compte(f);
  // Acquittements illisibles : l'historique ne prouve rien, mais un IBAN reconnu par une personne le reste.
  if (reconnu && utiles.some((x) => x.a.iban_acquitte === null)) return vertReconnu();
  if (nombre >= IBAN_CONNU_A_PARTIR_DE) return { ...base, etat: 'ok', phrase: phraseIbanConnu(nombre, soi) };
  if (reconnu) return vertReconnu();
  // Les deux états orange « différent » : le détail est rangé à part (la phrase ne change pas) et le geste « Je reconnais ce nouvel IBAN » est possible.
  const detail = () => {
    // « Habituel » = le plus fréquent parmi les factures acceptées (documents distincts), à égalité le plus récent par date de facture.
    const parIban = new Map();
    for (const x of utiles) { if (!parIban.has(x.iban)) parIban.set(x.iban, []); parIban.get(x.iban).push(x); }
    const habituel = [...parIban.entries()].map(([i, l]) => ({ i, n: distinctes(l), d: l.map((x) => String(x.a.date_facture ?? '')).sort().pop() ?? '' }))
      .sort((p, q) => q.n - p.n || q.d.localeCompare(p.d))[0];
    // Nombre de factures acceptées avec un IBAN : documents distincts, hors avoir, SANS le critère « test » (non calculable à l'écran : le même nombre des deux côtés).
    const sansTest = (i) => distinctes(memeFournisseur.filter((a) => a.id !== f.id && a.statut === 'acceptee' && a.iban_acquitte !== true && !estAvoirDocIban(a) && normaliserIban(a.iban_normalise) === i && (!ue || a.tva_ue === undefined || a.tva_ue === ue)).map((a) => ({ a })));
    // Le geste n'est jamais ouvert sur une facture refusée, de test ou un avoir (la base le refuserait : facture_refusee, facture_de_test, facture_avoir).
    const geste = f.statut !== 'refusee' && f.test !== true && !estAvoirDocIban(f);
    return { reconnaissable: geste, ibanHabituelMasque: masquerIban(habituel?.i), ibanFactureMasque: masquerIban(iban), nbFacturesMemeIban: sansTest(iban), nbFacturesIbanHabituel: habituel ? sansTest(habituel.i) : 0,
      detailConstat: [detailDe('IBAN lu', iban), detailDe('IBAN habituel', habituel?.i)].filter(Boolean).join(' ; ') }; // empreinte d'un acquittement (constatDe), jamais affichée
  };
  if (nombre === 1) {
    const autreConnu = [...new Set(utiles.map((x) => x.iban))].some((i) => i !== iban && distinctes(utiles.filter((x) => x.iban === i)) >= IBAN_CONNU_A_PARTIR_DE);
    if (autreConnu) return { ...base, etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT_VU_UNE_FOIS, ...detail() };
    return { ...base, etat: 'indisponible', phrase: soi ? PHRASE_IBAN_VU_UNE_FOIS_SOI : PHRASE_IBAN_VU_UNE_FOIS, bulle: BULLE_IBAN_VU_UNE_FOIS };
  }
  return { ...base, etat: 'alerte', sansMotif: true, phrase: PHRASE_IBAN_DIFFERENT, ...detail() };
}

// ---------- 9. Lignes ----------
/** Compare la somme des lignes lues au total HT.
 *  Contrôles 1 (22/12/2026) : les lignes sont OBLIGATOIRES. Lignes non lues, ou annoncées mais absentes : orange `manque`. Lecture des lignes en échec (`lignes` null)
 *  ou état des lignes absent de la base : gris `nonFait: 'panne'` (jamais vert). Total HT non lu : même cause que la ligne « Total de la facture » (`suit: 'totaux'`).
 *  Vert : lignes lues et somme égale au total HT. Orange (jamais rouge) : somme différente. Pour un avoir, la valeur absolue de la somme est comparée au total HT. */
export function controleLignes(f, lignes, corrige = false) {
  return avecLecture(f.extraction_erreur ? null : f.extraction, controleSomme(f, lignes, corrige));
}
/** Ce que la lecture a signalé (rangé dans l'extraction) : jamais vert quand une alerte existe ; la lecture propre à un fournisseur est dite. La somme est déjà jugée par `controleSomme`.
 *  22/12/2026 (décision du propriétaire) : quand l'addition des lignes tombe juste (somme verte), deux avertissements ne font plus orange, ils restent écrits en petit :
 *  lignes imprimées en TTC converties en HT, et lecture propre au fournisseur en échec relue par l'IA (`lecture === 'ia'` seulement ; code, XML ou champ absent : prudence, alerte comme avant).
 *  Un seul autre avertissement suffit à garder l'alerte : ces deux mentions reprennent alors leurs mots d'alerte. */
function avecLecture(x, c) {
  const a = Array.isArray(x?.avertissements) ? x.avertissements : [];
  const sommeVerte = c.etat === 'ok';
  // Chaque point : sa phrase d'alerte (mots d'avant), et sa mention en petit quand il n'allume plus le contrôle (null = toujours une alerte).
  const points = [];
  if (a.includes('documents_non_saisis')) points.push({ phrase: `PDF à plusieurs documents : n° ${(x.documents_non_saisis ?? []).map((d) => (d.raison === 'supprimee' ? `${d.numero} (facture supprimée : « Historique » pour la remettre)` : d.numero)).join(', ')} à saisir` });
  if (a.includes('meme_numero_supprime')) points.push({ phrase: 'une facture supprimée porte ce numéro : regarde « Historique »' });
  // Lue par l'IA, puis ses lignes REMPLACÉES par une relecture de notre code : l'échec de la première lecture n'est plus vrai (la base garde l'analyse d'origine, `lecture: 'ia'` et ses avertissements).
  const relueParCode = x?.lecture === 'ia' && (Boolean(x.relecture?.lignes_remplacees) || x.relecture?.lignes_par_code === true);
  if (!relueParCode && (a.includes('lecture_par_code_incomplete') || a.includes('lecture_par_code_impossible'))) points.push({ phrase: PHRASE_ECHEC_CODE, mention: sommeVerte && x?.lecture === 'ia' ? MENTION_ECHEC_CODE : null });
  if (a.includes('remise_a_verifier')) points.push({ phrase: 'remise à vérifier : comparer avec le PDF' });
  if (a.includes('lignes_lues_en_ttc')) points.push({ phrase: PHRASE_TTC, mention: sommeVerte ? MENTION_TTC : null });
  if (a.includes('bl_ambigu')) points.push({ phrase: 'numéro de BL ambigu sur certaines lignes : comparer avec le PDF' });
  if (a.includes('bl_pdf_sans_ligne')) points.push({ phrase: 'un bon écrit sur le PDF n\'a aucune ligne rangée dessous : comparer avec le PDF' });
  if (a.includes('bl_a_verifier')) points.push({ phrase: 'numéros de BL à vérifier : comparer avec le PDF' });
  if (a.includes('taux_tva_multiples')) points.push({ phrase: 'plusieurs taux de TVA : taux des lignes non relevés' });
  if (a.includes('pages_non_lues') || a.includes('pages_non_reconnues')) points.push({ phrase: 'des pages du PDF ne sont pas lues' });
  // Codes donnés par la lecture d'une règle de fournisseur (liste fermée, voir moteur.js `lectureDeclaree` et `relireUnScan`) : l'outil avertit, il ne bloque rien.
  if (a.includes('annulee_remplacee')) points.push({ phrase: PHRASE_ANNULEE_REMPLACEE });
  if (a.includes('relecture_scan_non_retenue')) points.push({ phrase: PHRASE_RELECTURE_NON_RETENUE });
  if (a.includes('relecture_scan_autre_numero')) points.push({ phrase: PHRASE_RELECTURE_AUTRE_NUMERO });
  // Blocs d'une facture d'intérim (règle d'un fournisseur, `bonsDeLaLecture` dans moteur.js) : toujours une alerte, jamais un blocage.
  for (const [code, phrase] of Object.entries(PHRASES_BLOCS)) if (a.includes(code)) points.push({ phrase });
  // Échec TECHNIQUE de la relecture (réseau, refus, réponse coupée) : la première lecture reste, rien ne se contredit ; simple mention quand l'addition tombe juste.
  if (a.includes('relecture_scan_impossible')) points.push({ phrase: PHRASE_RELECTURE_IMPOSSIBLE, mention: sommeVerte ? MENTION_RELECTURE_IMPOSSIBLE : null });
  // Un scan passé de facture à avoir sur la preuve de son titre imprimé : dit à l'humain, en petit quand l'addition tombe juste.
  if (a.includes('relecture_scan_avoir')) points.push({ phrase: PHRASE_RELECTURE_AVOIR, mention: sommeVerte ? MENTION_RELECTURE_AVOIR : null });
  // Un seul point sans mention garde l'alerte : tous les points reprennent alors leurs mots d'alerte, dans l'ordre d'avant.
  // Un point allumé par la lecture : la ligne devient un point à elle (les marques « même cause » et « non fait » ne tiennent plus ; la phrase seule du point reprend).
  if (points.some((p) => !p.mention)) {
    const { suit: _s, nonFait: _n, phraseSeule, ...reste } = c;
    const suite = points.map((p) => p.phrase).join(' ; ');
    if (!c.phraseConstat) return { ...reste, etat: 'alerte', phrase: `${phraseSeule ?? c.phrase} ; ${suite}` };
    // Addition juste mais un avertissement : « L'IA a lu toute la facture · À vérifier » se contredirait, le titre change ; la liste ne cite alors que l'avertissement.
    return { ...reste, etat: 'alerte', ...(sommeVerte ? { titre: 'Des lignes sont à vérifier' } : {}), phrase: `${c.phrase} À vérifier aussi : ${suite}.`, resume: sommeVerte ? suite : `${c.resume} ; ${suite}`, phraseConstat: `${c.phraseConstat} ; ${suite}` };
  }
  if (!sommeVerte) return c;
  const recalcules = a.includes('montants_recalcules') && Array.isArray(x.montants_recalcules) ? x.montants_recalcules.length : 0;
  const echecCode = points.some((p) => p.mention === MENTION_ECHEC_CODE);
  // La règle du fournisseur n'est dite que si c'est elle qui a lu les lignes (si elle a échoué, la mention de l'IA le dit).
  const mentions = [...(x?.regle_fournisseur && !echecCode ? ['règle propre au fournisseur'] : []), ...(points.some((p) => p.mention === MENTION_TTC) ? [MENTION_TTC] : []), ...(echecCode ? [MENTION_ECHEC_CODE] : []),
    ...(points.some((p) => p.mention === MENTION_RELECTURE_IMPOSSIBLE) ? [MENTION_RELECTURE_IMPOSSIBLE] : []),
    ...(points.some((p) => p.mention === MENTION_RELECTURE_AVOIR) ? [MENTION_RELECTURE_AVOIR] : []),
    ...(recalcules ? [`${recalcules} montant${recalcules > 1 ? 's' : ''} refait${recalcules > 1 ? 's' : ''} par quantité × prix`] : [])];
  return mentions.length ? { ...c, phrase: `${c.phrase.replace(/\.$/, '')} (${mentions.join(' ; ')}).` } : c;
}
const PHRASE_ECHEC_CODE = 'lecture propre au fournisseur en échec : comparer avec le PDF';
export const PHRASE_ANNULEE_REMPLACEE = 'la facture porte la mention « annulé et remplacé » : vérifier la version à garder';
export const PHRASE_RELECTURE_AUTRE_NUMERO = 'relecture avec la règle du fournisseur : numéro de facture différent de la première lecture, vérifier le document';
const PHRASE_RELECTURE_IMPOSSIBLE = 'relecture avec la règle du fournisseur impossible : la première lecture est gardée';
export const MENTION_RELECTURE_IMPOSSIBLE = 'relecture avec la règle du fournisseur impossible, première lecture gardée';
export const PHRASE_RELECTURE_AVOIR = 'relecture avec la règle du fournisseur : rangée en avoir d\'après son titre imprimé, vérifier le document';
export const MENTION_RELECTURE_AVOIR = 'rangée en avoir d\'après son titre imprimé, à vérifier sur le document';
export const PHRASE_RELECTURE_NON_RETENUE = 'relecture avec la règle du fournisseur non retenue : la première lecture est gardée';
/** Une phrase par code que la règle des sociétés d'intérim peut donner (liste fermée `avertissementsBons` de fournisseurs/interim.js ; un test vérifie qu'aucun code n'est oublié). */
export const PHRASES_BLOCS = Object.freeze({
  bloc_total_different: 'le total d\'un bloc ne correspond pas à la somme de ses lignes : vérifier ce bloc',
  blocs_somme_differente: 'la somme des blocs ne correspond pas au total de la facture : vérifier la facture',
  bloc_non_verifie: 'nom ou semaine d\'un bloc introuvables dans le texte de la facture : blocs non rangés, vérifier',
  blocs_incoherents: 'blocs de la facture non rangés : la lecture ne les a pas rendus dans l\'ordre, vérifier la facture',
  ligne_total_de_bloc: 'une ligne semble être le total d\'un bloc ou porte encore la semaine : blocs non rangés, comparer avec le PDF',
});
const PHRASE_TTC = 'montants de lignes lus en TTC, convertis en HT : à vérifier';
export const MENTION_TTC = 'lignes imprimées en TTC sur le document, converties en HT';
export const MENTION_ECHEC_CODE = 'lue par l\'IA : la lecture propre au fournisseur n\'a pas abouti';
/** Les lignes dont quantité × prix ne fait pas le total, nommées quand la somme est fausse (là où chercher) ; vide s'il n'y en a pas. Même comparaison que « Corriger la facture ». */
function phraseProduits(lignes) {
  const n = lignes.filter((l) => Number(l.montant_ht) && produitDifferent(l)).map((l) => l.position).filter((p) => p !== null && p !== undefined);
  return n.length ? ` Regarde d’abord ${n.length > 1 ? 'les lignes' : 'la ligne'} ${n.slice(0, 6).join(', ')}${n.length > 6 ? '…' : ''} : quantité × prix n’y donne pas le montant.` : '';
}
/** Une ligne ajoutée ou corrigée à la main, ou un total hors taxe différent de celui qui a été lu : « l'IA a recopié » et « écrit en bas » ne seraient plus vrais. */
function lignesCorrigees(f, lignes) {
  if (lignes.some((l) => l?.ajoutee_a_la_main === true || (Array.isArray(l?.champs_corriges) && l.champs_corriges.length > 0))) return true;
  const lu = f.extraction?.montant_ht ?? f.extraction?.total_ht;
  return lu != null && f.montant_ht != null && centimes(Math.abs(lu)) !== centimes(Math.abs(f.montant_ht));
}
function controleSomme(f, lignes, corrigeAilleurs = false) {
  const base = { id: 'lignes', titre: NOM_LIGNES, nom: NOM_LIGNES };
  if (lignes === null) return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: 'Non contrôlé : lignes illisibles, réessayer' };
  const etat = f.lignes_etat;
  if (etat !== 'non_lues' && etat !== 'lues' && etat !== 'somme_ecart') return { ...base, etat: 'indisponible', nonFait: 'panne', phrase: 'Non contrôlé : état des lignes inconnu' };
  if (etat === 'non_lues') return { ...base, etat: 'alerte', manque: true, phrase: `Lignes non lues${OBLIGATOIRE}` };
  // État « lues » ou « somme_ecart » mais aucune ligne en base : incohérent, jamais vert. Donnée obligatoire qui manque (acquittable), pas une panne : recharger n'y change rien.
  if (lignes.length === 0) return { ...base, etat: 'alerte', manque: true, phrase: `Lignes annoncées mais absentes${OBLIGATOIRE}` };
  if (f.montant_ht == null || f.lignes_somme_ht == null) return { ...base, etat: 'indisponible', suit: 'totaux', phrase: `Non contrôlé : voir la ligne « ${NOM_TOTAUX} »`, phraseSeule: 'Non contrôlé : total HT non lu' };
  const avoir = f.type_document === 'avoir';
  const corrigees = corrigeAilleurs || lignesCorrigees(f, lignes);
  const [somme, ht] = [Math.abs(f.lignes_somme_ht), Math.abs(f.montant_ht)];
  const ecartCentimes = Math.abs(Math.round(somme * 100) - Math.round(ht * 100));
  const nombre = `${lignes.length} ligne${lignes.length > 1 ? 's' : ''}`;
  const addition = corrigees ? 'L’addition des lignes, corrections à la main comprises,' : 'L’addition des lignes qu’elle a recopiées';
  const juste = { ...base, titre: corrigees ? 'Les lignes donnent bien le total hors taxe' : `L’IA a lu ${avoir ? 'tout l’avoir' : 'toute la facture'}`, etat: 'ok' };
  if (etat === 'lues') return { ...juste, phrase: `${addition} donne bien le total hors taxe${corrigees ? '' : ' écrit en bas'} : ${euros(ht)}${aCentimesPres(ecartCentimes)}.`, phraseConstat: `${nombre} = total HT` };
  const hors = avoir ? null : horsTotalHt({ ht: f.montant_ht, tva: f.montant_tva, ttc: f.montant_ttc }, lignes);
  if (hors) return { ...juste, phrase: `${addition} donne bien le total hors taxe${corrigees ? '' : ' écrit en bas'}, ${euros(ht)}, plus ${euros(hors.montant)} comptés à part (hors du total hors taxe).`, phraseConstat: `${nombre} = total HT + ${euros(hors.montant)} hors total HT` };
  const ecart = euros(ecartCentimes / 100);
  const document = avoir ? 'l’avoir' : 'la facture';
  // Même valeur mais signe contraire (la base juge « différent ») : pas de « 0,00 € de différence ».
  const difference = ecartCentimes === 0 ? 'Les montants sont les mêmes, mais l’un est positif et l’autre négatif' : `Il y a ${ecart} de différence`;
  // Trop de lignes : « oublié » serait faux.
  const cause = ecartCentimes === 0 ? 'l’IA a mal lu un signe' : somme < ht ? 'l’IA a oublié ou mal lu des lignes' : 'l’IA a mal lu des lignes ou en a compté en trop';
  const causeCorrigee = ecartCentimes === 0 ? 'un signe est faux' : somme < ht ? 'il manque des lignes, ou un montant est faux' : 'il y a des lignes en trop, ou un montant est faux';
  // Le même écart peut venir d'autres montants (lignes corrigées) : la somme et le total vont dans l'empreinte d'un acquittement (constatDe).
  return { ...base, etat: 'alerte',
    titre: corrigees ? 'Les lignes ne donnent pas le total hors taxe' : somme < ht ? `L’IA n’a sans doute pas lu ${avoir ? 'tout l’avoir' : 'toute la facture'}` : `L’IA a sans doute mal lu ${document}`,
    phrase: corrigees
      ? `Quand on additionne les lignes, corrections à la main comprises, on trouve ${euros(somme)}. Le total hors taxe est ${euros(ht)}. ${difference} : ${causeCorrigee}.${phraseProduits(lignes)} ${CONSEIL_PDF}`
      : `L’IA a recopié les lignes de ${document}. Quand on les additionne, on trouve ${euros(somme)}. En bas de ${document}, le total hors taxe écrit est ${euros(ht)}. ${difference} : ${cause}, ou ${document} contient une erreur.${phraseProduits(lignes)} ${CONSEIL_PDF}`,
    resume: `leur addition donne ${euros(somme)}, mais le total hors taxe est ${euros(ht)} (${ecartCentimes === 0 ? 'signe contraire' : `${ecart} de différence`})`,
    phraseConstat: `Somme des lignes ≠ total HT (écart ${ecart})`, detailConstat: `somme des lignes ${euros(f.lignes_somme_ht)} ; total HT ${euros(f.montant_ht)}` };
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

/** Les six vérifications actives (plus le « Doublon probable (même contenu) » quand l'appelant donne `contenu`, voir `controleDoublonContenu` : { lignes, lignesVoisines } ; sans `contenu`, rien de plus) (« Doublon » et « IBAN » ont besoin des autres factures du même fournisseur, null si leur lecture a échoué ; « Lignes » a besoin des lignes lues, null si leur lecture a échoué).
 *  `identite` : voir `controleDestinataire` (null = destinataire non vérifié).
 *  `fournisseurEssai` (A41) : le fournisseur de la facture est coché « fournisseur d'essai » (voir controleSiret).
 *  `memesDoublon` (Contrôles 0, 22/12/2026) : les factures du même fournisseur qui portent la même clé que celle-ci (`cleDoublon` : même numéro, sinon même TTC et même date), lues À PART
 *  quand le fournisseur a 500 factures ou plus (`memeFournisseur` est alors null) ; elles seules vont au contrôle « Doublon ». Absente : `memeFournisseur`, comme avant ; null : lecture en échec.
 *  `agences`, `agenceChoisie` (B1a) : voir `controleAgence` ; `agences` absente : pas de contrôle de l'agence, comme avant.
 *  `memesNumeroSansSiren` (FOU1) : pour une facture sans SIREN ni n° de TVA de l'UE, les factures de tout l'espace qui portent un de ses numéros (`numerosSansSiren`). Absente : comme avant ; null : lecture en échec ou coupée.
 *  `corrigee` : des lignes ont été corrigées ou ajoutées à la main, quand `lignes` ne le porte pas (assistant) : seuls les mots changent.
 *  `pointsAcquittes` (Acquitter 2) : les acquittements EN VIGUEUR de cette facture (lignes de v_factures_points_acquittes) ; absente, null ou vide : aucun point acquitté. Voir `appliquerAcquittements`.
 *  `bonsAilleurs` (179) : voir `controleBonsAilleurs`. */
// ---------- Saisie sans PDF (A4, 24/12/2026) ----------
// « Saisie sans PDF » = `a_reclamer` vrai dans v_factures_a_reclamer (121) et rien d'autre : l'appelant pose `sans_pdf: true` sur la facture. Sans ce champ : comportement d'avant
// (gris « pas encore lue », jamais vert).
export const PHRASE_SANS_PDF = 'Pas de PDF';
export const BULLE_SANS_PDF = 'Ce contrôle a besoin du PDF. Il se fera quand le PDF sera joint.';
/** Gris SANS marque (ni `manque`, ni `nonFait`, ni `suit`) : n'empêche pas le vert et ne s'acquitte pas. */
const pasDePdf = (id, titre) => ({ id, titre, etat: 'indisponible', phrase: PHRASE_SANS_PDF, bulle: BULLE_SANS_PDF });

/** La saisie sans PDF qui n'a pas de numéro : son « Doublon » compare le TTC et la date (`memesSaisie`). Avec un numéro (tapé à la main) : la comparaison de toute facture. */
export const saisieSansNumero = (f) => f?.sans_pdf === true && !(f.numero_normalise ?? numeroNormalise(f.numero));
/**
 * Les voisines d'une saisie sans PDF : parmi des factures de même TTC et de même date, celles du même fournisseur (même nom, ou même SIREN quand la fiche en a un).
 * LA règle, pour la liste, la fiche et l'assistant : une saisie n'a souvent pas de SIREN, et sa jumelle peut en avoir un.
 */
export function memesSaisie(f, autres) {
  const nom = cleNomFournisseur(f.fournisseur);
  return (autres ?? []).filter((a) => a.id !== f.id && ((nom && cleNomFournisseur(a.fournisseur) === nom) || (f.fournisseur_siren && a.fournisseur_siren === f.fournisseur_siren)));
}

/** Le « Non, ce sont deux factures » ne joue que sur la comparaison TTC et date : une facture sans aucun numéro. */
export const peutAvoirRefusMeme = (f) => f.montant_ttc != null && numerosDe(f, f.extraction_erreur ? null : f.extraction).length === 0;
/** Les factures que `id` a été dite différente d'elle (couples `factures_meme_refus`, dans les deux sens). */
export const refusDe = (couples, id) => (couples ?? []).flatMap((c) => (c.manuelle_id === id ? [c.autre_id] : c.autre_id === id ? [c.manuelle_id] : []));

/** Les contrôles « à lire sur le PDF » d'une saisie, à partir de ce qui a été tapé. */
function controlesSansPdf(f, x, identite) {
  const { montant_ht: ht, montant_tva: tva, montant_ttc: ttc } = f;
  const totaux = ht != null && tva != null && ttc != null ? { ...controleTotaux({ montant_ht: ht, montant_tva: tva, montant_ttc: ttc }, f.type_document === 'avoir'), titre: NOM_TOTAUX } : pasDePdf('totaux', NOM_TOTAUX);
  const propre = sirenPropreEntreprise(f.fournisseur_siren ?? sirenDe(x), identite);
  const siret = propre ? { id: 'siret', titre: 'SIRET du fournisseur', etat: 'alerte', phrase: PHRASE_PROPRE_ENTREPRISE, detailConstat: detailDe('SIREN', propre) } : pasDePdf('siret', 'SIRET du fournisseur');
  const saisi = controleNumeroDate(f);
  const numeroDate = saisi.etat === 'ok' || !f.date_facture ? saisi : pasDePdf('numero_date', saisi.titre);
  return [totaux, siret, pasDePdf('destinataire', 'Destinataire'), numeroDate];
}

export function controlerFacture(f, memeFournisseur, lignes, identite = null, { fournisseurEssai = false, contenu = undefined, corrigee = false, ibansReconnus = [], memesDoublon = undefined, memesNumeroSansSiren = undefined, agences = undefined, agenceChoisie = undefined, pointsAcquittes = undefined, bonsAilleurs = undefined, testsIllisibles = false, memesNom = contenu?.memesNom } = {}) {
  // 14/12/2026 (A13) : un document que la lecture reconnaît clairement comme NON facture n'a qu'UNE ligne grise (ni SIRET, ni totaux, ni destinataire en alerte) ; dans le doute (voir `documentNonFacture`), c'est une facture.
  // Acquitter 2 : « C'est bien une facture » (point « document » acquitté) : les contrôles d'une facture se font, précédés de la ligne verte ; la facture n'est pas verte pour autant.
  const document = documentNonFacture(f, lignes) ? appliquerAcquittements([controleNonFacture(f)], pointsAcquittes) : [];
  if (document.length && !document[0].acquitte) return document;
  const x = f.extraction_erreur ? null : f.extraction;
  const sansPdf = f.sans_pdf === true;
  const probleme = sansPdf ? null : problemeLecture(f);
  const lues = sansPdf ? controlesSansPdf(f, x, identite) : [controleTotaux(x, f.type_document === 'avoir', lignes, totauxCorriges(f, x)), controleSiret(x, fournisseurEssai, f.fournisseur, { identite, siren: f.fournisseur_siren }, {
    f: { id: f.id, fournisseur: f.fournisseur, fournisseur_siren: f.fournisseur_siren, iban_normalise: f.iban_normalise, test: fournisseurEssai || (contenu?.test ?? f.test) === true }, memeFournisseur: testsIllisibles ? null : memeFournisseur, ibansReconnus, memesNom: testsIllisibles ? null : memesNom,
  }), controleDestinataireFacture(f, x, identite), controleNumeroDate(f)];
  const doublon = controleDoublon({ id: f.id, numero: f.numero ?? null, montant_ht: f.montant_ht ?? null, montant_ttc: f.montant_ttc ?? null, date_facture: f.date_facture ?? null, fournisseur_siren: f.fournisseur_siren, numero_normalise: f.numero_normalise, extraction: x, sans_pdf: sansPdf, fournisseur: f.fournisseur, refus_meme: f.refus_meme }, memesDoublon === undefined ? memeFournisseur : memesDoublon, memesNumeroSansSiren);
  const e = { id: f.id, statut: f.statut, type_document: f.type_document, test: f.test, fournisseur_siren: f.fournisseur_siren, iban_normalise: f.iban_normalise, extraction: x };
  const iban = sansPdf ? pasDePdf('iban', 'IBAN') : controleIban(e, memeFournisseur, { ibansReconnus });
  const contenuCtl = contenu === undefined ? [] : [controleDoublonContenu({ id: f.id, type_document: f.type_document ?? null, montant_ht: f.montant_ht ?? null, montant_ttc: f.montant_ttc ?? null, date_facture: f.date_facture ?? null, statut: f.statut ?? null, test: (contenu?.test ?? f.test) === true }, contenu?.voisines !== undefined ? contenu.voisines : memeFournisseur, contenu, lignes)];
  const agence = agences === undefined ? null : controleAgence(f, agences, agenceChoisie);
  const tous = [...lues, ...(agence ? [agence] : []), doublon, ...contenuCtl, ...controleBonsAilleurs(bonsAilleurs), iban, sansPdf ? pasDePdf('lignes', NOM_LIGNES) : controleLignes(f, lignes, corrigee)];
  // Facture pas encore lue (ou lecture en échec) : les contrôles sont gris « non fait », avec la phrase du problème ; aucun point (Contrôles 1, ligne 14).
  // SAUF un « Doublon » (ou « même contenu ») orange ou rouge, qui garde son résultat comme avant Contrôles 1 : il ne dépend pas de la lecture du PDF
  // (une facture saisie à la main sans PDF n'a aucune analyse et garde ainsi son « Doublon possible : même TTC et même date »).
  const finals = probleme ? tous.map((c) => (gardeSansLecture(c) ? c : sansMarques({ ...c, etat: 'indisponible', nonFait: 'pas_lue', phrase: probleme }))) : fusionnerMemeCause(tous).map(avecPhrasePanne);
  // R13 (194) : saisie à la main dont le PDF joint est illisible : contrôlée sur ce qui a été tapé, et les lignes grises disent l'échec (pas « Pas de PDF »).
  const rendus = sansPdf && lectureEnEchec(f) ? finals.map((c) => (c.phrase === PHRASE_SANS_PDF ? { ...c, phrase: problemeLecture(f), bulle: undefined } : c)) : finals;
  return [...document, ...appliquerAcquittements(rendus, pointsAcquittes)];
}

/** Un des trois montants du bas affichés n'est plus celui qui a été lu (corrigé à la main) : valeurs absolues, un avoir peut être lu en négatif. */
function totauxCorriges(f, x) {
  const pareil = (a, b) => a == null || b == null || centimes(Math.abs(a)) === centimes(Math.abs(b));
  return Boolean(x) && !(pareil(f.montant_ht, x.montant_ht ?? x.total_ht) && pareil(f.montant_tva, x.montant_tva ?? x.total_tva) && pareil(f.montant_ttc, x.montant_ttc ?? x.total_ttc));
}
/** Contrôles qui gardent leur résultat même facture pas lue : un Doublon (numéro, ou TTC et date), un « même contenu » ou un bon déjà facturé allumé. */
const gardeSansLecture = (c) => ['doublon', 'doublon_contenu', 'bons_deja_factures'].includes(c.id) && (c.etat === 'alerte' || c.etat === 'anomalie');

/** Retire les champs d'un résultat qui ne valent plus (constat, détail, autre facture) quand une facture n'est pas lue : seule la phrase du problème reste. */
function sansMarques(c) {
  if (c.nom) c = { ...c, titre: c.nom }; // « L'IA a lu toute la facture » ne vaut plus
  const { manque: _m, suit: _s, phraseSeule: _p, resume: _r, autreId: _a, autreFactureId: _f, detailConstat: _d, phraseConstat: _pc, aSavoir: _k, bulle: _b, memeNumero: _n, ...reste } = c;
  return reste;
}
/** Panne de notre côté (« … illisible, réessayer ») : la ligne dit « Contrôle non fait : recharge la page » ; l'ancienne raison passe dans la bulle ⓘ. */
const avecPhrasePanne = (c) => (c.nonFait === 'panne' ? { ...c, phrase: PHRASE_PANNE, bulle: c.phrase } : c);
/**
 * Garde de la marque `suit` (Contrôles 1) : « même cause » seulement si la ligne désignée EST elle-même un point allumé (orange ou rouge). Sinon le contrôle reste un point à lui
 * (orange, sa phrase seule) : les deux contrôles ne lisent pas toujours la même source, et une facture ne doit jamais être verte sans qu'un point dise ce qui manque.
 */
export function fusionnerMemeCause(controles) {
  const allume = (id) => controles.some((c) => c.id === id && (c.etat === 'alerte' || c.etat === 'anomalie'));
  return controles.map((c) => {
    if (!c.suit) return c;
    const { phraseSeule, ...reste } = c;
    if (allume(c.suit)) return reste;
    const { suit: _s, ...point } = reste;
    return { ...point, etat: 'alerte', manque: true, phrase: phraseSeule ?? c.phrase };
  });
}

/**
 * « Facturé deux fois ? » (179) : les bons liés de cette facture dont le BL est aussi lié à une autre facture (lignes de v_bons_deja_factures ; la règle est dans la base).
 * Vue absente (undefined) ou aucun bon : pas de ligne. Lecture en échec (null) : contrôle non fait. Au-delà de 5 bons, `detailConstat` porte l'empreinte de tous : un bon de plus rallume le point.
 */
function controleBonsAilleurs(lignes) {
  if (lignes === undefined || lignes?.length === 0) return [];
  const c = { id: 'bons_deja_factures', titre: 'Bons de livraison' };
  if (!lignes) return [{ ...c, etat: 'indisponible', nonFait: 'panne', phrase: 'Bons de livraison illisibles, réessayer' }];
  const bons = lignes.map((l) => ({ autre: l.autre_facture_id, texte: `BL ${l.bon_numero}, aussi sur ${l.autre_facture_numero ? `la facture ${l.autre_facture_numero}` : 'une autre facture'}` })).sort((a, b) => (a.texte < b.texte ? -1 : 1));
  const n = bons.length;
  const reste = n > 5 ? ` ; et ${n - 5} autre${n > 6 ? 's' : ''}` : '';
  return [{ ...c, etat: 'alerte', autreFactureId: bons[0].autre, phrase: `${n} bon${n > 1 ? 's' : ''} déjà sur une autre facture, facturé${n > 1 ? 's' : ''} deux fois ? ${bons.slice(0, 5).map((b) => b.texte).join(' ; ')}${reste}`,
    ...(reste ? { detailConstat: `n° ${[...bons.map((b) => b.texte).join('|')].reduce((t, x) => (t * 31 + x.codePointAt(0)) % 4294967291, 7)}` } : {}) }];
}

/** L'unique contrôle d'un document qui n'est pas une facture : gris (jamais une alerte), avec son ⓘ. */
export const controleNonFacture = (f = null) => ({ id: 'document', titre: TEXTES_NON_FACTURE.libelle, etat: 'indisponible', phrase: TEXTES_NON_FACTURE.phrase, bulle: bulleNonFacture(f), nonFacture: true });

/** Phrase de synthèse en haut des vérifications. Ne dit jamais « facture sûre ». `decidee` : facture déjà acceptée ou refusée.
 *  Contrôles 1 (22/12/2026) : les points sont comptés comme dans la liste (orange ou rouge, IBAN compris : plus d'« avertissement » à part) ; « contrôle non fait » ne compte que les `nonFait`. */
export function synthese(controles, decidee = false) {
  if (controles.length === 1 && controles[0].nonFacture) return TEXTES_NON_FACTURE.phrase;
  const anomalies = controles.filter((c) => c.etat === 'anomalie').length;
  const points = anomalies + controles.filter((c) => c.etat === 'alerte').length;
  const nonFaits = controles.filter((c) => c.etat === 'indisponible' && c.nonFait).length;
  const s = (n) => (n > 1 ? 's' : '');
  const fin = suiteAcquittes(nombreAcquittes(controles));
  if (points > 0) return `${points} point${s(points)} ${decidee ? `relevé${s(points)}` : 'à vérifier'}${anomalies > 0 ? ` (dont ${anomalies} anomalie${s(anomalies)})` : ''}${fin}`;
  if (controles.length > 0 && nonFaits === controles.length) return 'Aucun contrôle possible : voir la facture';
  if (nonFaits > 0) return `Aucun point relevé ; ${nonFaits} contrôle${s(nonFaits)} non fait${s(nonFaits)}${fin}`;
  return `Aucun point relevé${fin}`;
}

/** Une fois la facture décidée (acceptée ou refusée), les conseils (« appeler le fournisseur », « réessayer ») n'ont plus de sens : ils sont retirés, le constat reste.
 *  Seul le texte change : l'état (vert, orange, rouge, gris) de chaque contrôle est gardé. */
export function phraseApresDecision(phrase) {
  return phrase.replace(/, réessayer$/, '');
}
export const controlesApresDecision = (controles) => controles.map((c) => ({ ...c, phrase: phraseApresDecision(c.phrase), ...(typeof c.bulle === 'string' ? { bulle: phraseApresDecision(c.bulle) } : {}) }));

export const nombreAnomalies = (c) => c.filter((x) => x.etat === 'anomalie').length;

// ---------- Points affichés (alertes de la décision) : utilisés par la pastille des cartes ----------
export const TEXTE_MAX = 300;
export const ALERTES_MAX = 20;
/** « Nom du contrôle : phrase », en court (`nom`, `resume`) pour les totaux et les lignes. */
const messageDe = (c) => { const [nom, phrase] = [c.nom ?? c.titre, c.resume ?? c.phrase]; return phrase.startsWith(nom) ? phrase : `${nom} : ${phrase}`; };

/** Alertes réellement affichées (celles qui demandent un motif pour accepter) : les vérifications en orange (« alerte », dont une information obligatoire qui manque) ou rouge (« anomalie »).
 *  Les grises sont ignorées (un contrôle non fait ne demande plus de motif, Contrôles 1), et les points `sansMotif` (IBAN ; agence non choisie, B1a) et `sansBlocage` (même contenu) aussi. */
export function alertesAffichees(controles) {
  return controles
    .filter((c) => !c.sansMotif && !c.sansBlocage && (c.etat === 'alerte' || c.etat === 'anomalie'))
    .map((c) => ({ code: c.id.slice(0, TEXTE_MAX), niveau: c.etat === 'anomalie' ? 'rouge' : 'orange', message: messageDe(c).slice(0, TEXTE_MAX) }))
    .slice(0, ALERTES_MAX);
}

/** Points à vérifier montrés dans la liste et la pastille : TOUT contrôle orange ou rouge (Contrôles 1 : l'IBAN et l'agence `sansMotif`, et le « même contenu » `sansBlocage` compris ; ils ne demandent toujours aucun motif).
 *  Chaque point porte `autre` (identifiant de l'autre facture) quand il en désigne une. Jamais envoyé à la décision : seul `alertesAffichees` l'est. */
export function pointsAffiches(controles) {
  return controles
    .filter((c) => c.etat === 'alerte' || c.etat === 'anomalie')
    .map((c) => ({ code: c.id.slice(0, TEXTE_MAX), niveau: c.etat === 'anomalie' ? 'rouge' : 'orange', message: messageDe(c).slice(0, TEXTE_MAX), ...(c.autreFactureId ? { autre: c.autreFactureId } : {}) }))
    .slice(0, ALERTES_MAX);
}

/* ------------------------------------------------------------------ Acquitter un point (brief « Acquitter », PR « Acquitter 1 : base et porte », migration 142)
 * Un acquittement vaut pour UN point dans UN état précis : son CONSTAT (état d'origine, phrase mise au propre, autre facture d'un doublon). Si le constat recalculé diffère,
 * le point se rallume (« l'alerte revient », décision du 22/12). La mise au propre est faite ICI, une seule fois, pour l'écran et pour la porte (la base vérifie seulement la forme).
 * Acquitter 2 : un point acquitté est PASSÉ (`appliquerAcquittements`, plus bas). Un changement des mots d'un contrôle rallume les points acquittés concernés, sauf si l'ancienne phrase reste dans `phraseConstat`. */
export const CONTROLES_ACQUITTABLES = Object.freeze(['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'doublon_contenu', 'iban', 'lignes', 'document', 'bons_deja_factures']);
/** Ces points ne s'acquittent qu'avec une explication (l'écran, la porte et la base la demandent). */
export const EXPLICATION_OBLIGATOIRE = Object.freeze(['bons_deja_factures']);
export const ETATS_CONSTATES = Object.freeze(['alerte', 'anomalie', 'indisponible']);
export const CONSTAT_MAX = 700;
export const RAISON_ACQUITTEMENT_MAX = 100;
// Espaces (y compris retours à la ligne, tabulations) ramenés à un seul, sans bord ; les autres caractères de contrôle retirés (la base les refuse).
// U+0080 à U+009F aussi (relecture Fable du 22/12 : la base peut les compter dans [[:cntrl:]]).
const auPropre = (t) => String(t ?? '').normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '').replace(/\s+/g, ' ').trim();
/** La phrase d'un point mise au propre (NFC, espaces ramenés à un seul, sans bord). Plus longue que CONSTAT_MAX : coupée (sans couper une lettre en deux) et terminée par « … »,
 *  pour que l'historique dise qu'elle a été coupée. Cas très rare (« Lignes » avec beaucoup d'avertissements) : deux phrases qui ne diffèrent qu'au-delà seraient « le même point ». Vide : ''. */
export function normaliserConstat(phrase) {
  const t = Array.from(auPropre(phrase));
  return t.length <= CONSTAT_MAX ? t.join('') : `${t.slice(0, CONSTAT_MAX - 1).join('').trim()}…`;
}
/** La raison donnée par la personne, mise au propre ; vide : null. Jamais coupée : trop longue, elle est refusée (raison_trop_longue). */
export function normaliserRaison(texte) {
  const r = auPropre(texte);
  return r ? r : null;
}
/** Le constat d'un contrôle (objet de controlerFacture : etat, phrase, detailConstat, autreFactureId) : ce que la base range et ce qu'on compare.
 *  Relecture Fable du 22/12 : certaines phrases sont FIXES (« IBAN différent… », destinataire à vérifier, « SIREN seul », fournisseur écarté, même écart des lignes) ; seules,
 *  elles feraient d'un autre IBAN ou d'un autre nom « le même point » et un acquittement masquerait l'alerte nouvelle. Ces contrôles portent `detailConstat` (la valeur en
 *  cause), jamais affiché : le constat rangé est « phrase · détail ». Le détail est toujours gardé entier : c'est la phrase qui est coupée si le tout dépasse CONSTAT_MAX. */
export function constatDe(c) {
  const detail = auPropre(c?.detailConstat);
  // `phraseConstat` (totaux, lignes) : les mots d'avant le 23/12/2026, sans les lignes nommées par « quantité × prix » (une aide, pas le constat) : un point déjà acquitté le reste.
  const phrase = normaliserConstat(c?.phraseConstat ?? c?.phrase);
  let constat = phrase;
  if (detail && phrase) {
    const place = CONSTAT_MAX - Array.from(detail).length - 3;
    const courte = Array.from(phrase).length <= place ? phrase : `${Array.from(phrase).slice(0, Math.max(1, place - 1)).join('').trim()}…`;
    constat = place >= 2 ? `${courte} · ${detail}` : normaliserConstat(`${phrase} · ${detail}`);
  }
  return { etat_constate: c?.etat ?? null, constat, autre_facture_id: c?.autreId ?? c?.autreFactureId ?? null };
}

/** Ce point s'acquitte-t-il ? Un point allumé (orange ou rouge) d'un contrôle de la liste fermée, ou « ce document ne semble pas être une facture » (gris). JAMAIS un doublon de même
 *  fournisseur et même numéro (`memeNumero`), ni l'agence (hors liste). Une seule définition : l'écran, la liste, le comptage et l'assistant. */
export function acquittable(c) {
  if (!c || !CONTROLES_ACQUITTABLES.includes(c.id)) return false;
  if (c.id === 'document') return c.nonFacture === true && c.etat === 'indisponible';
  return (c.etat === 'alerte' || c.etat === 'anomalie') && c.memeNumero !== true;
}

/**
 * Dernière étape de `controlerFacture`. `pointsAcquittes` : les acquittements en vigueur de CETTE facture (un au plus par contrôle), ou rien (vue absente, lecture en échec : les points
 * restent allumés, jamais un faux vert). Même constat (état, phrase, autre facture) : le point passe au vert, `etatConstate` garde son état d'origine et `acquitte` dit qui et quand.
 * Autre constat : le point reste allumé, `acquitteAutreConstat` garde la date (« Déjà acquittée le …, mais la valeur a changé »). Un point non acquittable n'est jamais touché.
 */
export function appliquerAcquittements(controles, pointsAcquittes) {
  if (!Array.isArray(pointsAcquittes) || pointsAcquittes.length === 0) return controles;
  return controles.map((c) => {
    if (!acquittable(c)) return c;
    const a = pointsAcquittes.find((x) => x?.controle === c.id);
    if (!a) return c;
    const actuel = constatDe(c);
    if (![actuel.etat_constate, c.etatAccepte].includes(a.etat_constate) || normaliserConstat(a.constat) !== actuel.constat || (a.autre_facture_id ?? null) !== actuel.autre_facture_id) return { ...c, acquitteAutreConstat: { le: a.cree_le ?? null } };
    const { manque: _m, ...reste } = c;
    return { ...reste, etat: 'ok', etatConstate: c.etat, acquitte: { id: a.id ?? null, le: a.cree_le ?? null, par: a.cree_par ?? null, parOu: a.par_ou ?? null, raison: normaliserRaison(a.raison) } };
  });
}

/** Les acquittements de tout l'espace (une lecture par chargement) rangés par facture : Map(identifiant → lignes). Lecture absente ou en échec : null. */
export function indexerPointsAcquittes(lignes) {
  if (lignes === undefined) return undefined; // base sans la vue : aucun acquittement possible (null : lecture en échec)
  if (!Array.isArray(lignes)) return null;
  const index = new Map();
  for (const l of lignes) if (l?.facture_id) (index.get(l.facture_id) ?? index.set(l.facture_id, []).get(l.facture_id)).push(l);
  return index;
}

/** Même index pour les bons déjà facturés (179) ; undefined (vue absente) le reste. */
export const indexerBonsAilleurs = (lignes) => (lignes === undefined ? undefined : indexerPointsAcquittes(lignes));

export const nombreAcquittes = (controles) => (Array.isArray(controles) ? controles.filter((c) => c.acquitte).length : 0);
/** « 1 point acquitté », « 2 points acquittés » ; et la même chose en fin de phrase (« ; … »), '' quand il n'y en a pas. */
export const texteAcquittes = (n) => `${n} point${n > 1 ? 's' : ''} acquitté${n > 1 ? 's' : ''}`;
export const suiteAcquittes = (n) => (n > 0 ? ` ; ${texteAcquittes(n)}` : '');
