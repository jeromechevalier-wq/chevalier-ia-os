// Les règles propres à un fournisseur : un fichier par fournisseur dans ce dossier, branché ici. Chaque fichier commence par « CODE SPÉCIFIQUE AU FOURNISSEUR X ».
// Une règle ne s'applique que si le fournisseur est reconnu : son SIREN (champ lu, ou écrit dans le texte comme un numéro isolé), un en-tête propre à ses factures (pour un vendeur d'un autre
// pays de l'Union européenne, sans SIREN : son numéro de TVA imprimé, liste `tvasUe`), ou son nom quand c'est
// le champ « fournisseur » d'un XML Factur-X. Jamais un mot n'importe où dans le texte. Sinon la lecture est exactement celle de tout le monde (test dédié).
// Une règle peut fournir `lire(pages)` (lecture par code, sans IA) et une consigne pour les appels à l'IA. Un PDF scanné (sans texte) n'a pas de règle avant sa lecture ; une règle qui déclare
// `relireLesScans` est reconnue APRÈS la première lecture d'un scan, par le SIREN lu seulement, et le moteur relit alors le scan une fois avec sa consigne (moteur.js, `regleDuScanLu`).
// Une telle règle peut aussi déclarer `prouveAvoir(json)` : vrai si la réponse brute de la relecture recopie la preuve IMPRIMÉE que le document est un avoir. Elle seule permet à la relecture de faire
// passer un scan de facture à avoir (même en-tête exigé, avertissement `relecture_scan_avoir`) ; sans ce crochet, rien ne change (moteur.js, `relireUnScan`).
import simc from './simc.js';
import denier from './denier.js';
import sylvestre from './sylvestre.js';
import durance from './durance.js';
import lafarge from './lafarge.js';
import abram from './abram.js';
import dmbp from './dmbp.js';
import wurth from './wurth.js';
import glc from './glc.js';
import dako from './dako.js';
import mycoop from './mycoop.js';
import interim from './interim.js';
import armafer from './armafer.js';
import fournisseurFacturX from './fournisseur-facturx.js';

export const REGLES_FOURNISSEURS = Object.freeze([simc, denier, sylvestre, durance, lafarge, dmbp, abram, wurth, glc, dako, mycoop, interim, armafer, fournisseurFacturX]);

const normaliser = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const chiffres = (s) => String(s ?? '').replace(/\D/g, '');
/**
 * Le SIREN écrit dans un texte, seul ou suivi des 5 chiffres du SIRET, jamais au milieu d'une suite de chiffres. Les 5 chiffres du SIRET peuvent être coupés par une espace
 * (« 1234567890001 0 », vu le 22/12/2026) : c'est toujours le même numéro de 14 chiffres.
 */
const sirenEcrit = (siren, texte) => new RegExp(`(?<!\\d)${siren.slice(0, 3)}[ .|]{0,3}${siren.slice(3, 6)}[ .|]{0,3}${siren.slice(6)}(?:[ .|]{0,3}\\d(?:[ .|]?\\d){4})?(?!\\d)`).test(texte);

/** Vrai si ce SIREN (9 chiffres, espaces et tirets tolérés ; un SIRET de 14 chiffres donne son SIREN) est celui de la règle. Faux pour un numéro absent ou de 8 ou 10 chiffres. */
export function reconnaitSiren(regle, numero) {
  const c = chiffres(numero);
  const s = c.length === 14 ? c.slice(0, 9) : c;
  return s.length === 9 && Boolean(regle) && (regle.sirens ?? []).includes(s);
}

/**
 * La règle reconnaît-elle le fournisseur LU d'une facture (`extraction.fournisseur`) ? Par son SIREN (`reconnaitSiren`) ; ou, seulement si la règle déclare `tvasUe` (un vendeur d'un autre pays
 * de l'Union européenne n'a pas de SIREN), par le numéro de TVA lu (`tva_ue`, sinon `tva`), comparé en entier. Un numéro de TVA français n'est jamais comparé à `tvasUe`.
 * Une règle sans `tvasUe` : exactement `reconnaitSiren`, rien ne change.
 */
export function reconnaitFournisseur(regle, fournisseur) {
  if (reconnaitSiren(regle, fournisseur?.siren)) return true;
  const connues = Array.isArray(regle?.tvasUe) ? regle.tvasUe : [];
  if (!connues.length) return false;
  const compacte = (v) => (typeof v === 'string' ? v.toUpperCase().replace(/[^0-9A-Z]/g, '') : '');
  return [fournisseur?.tva_ue, fournisseur?.tva].map(compacte).some((t) => t.length >= 4 && !t.startsWith('FR') && connues.includes(t));
}

/**
 * La règle de lecture des BONS d'une facture électronique (Factur-X) du fournisseur, ou null : seulement par le SIREN lu dans le XML, jamais par le nom.
 * Un fournisseur sans règle de ce genre : null, et la lecture est exactement celle d'avant. `indices` : { siren, siret } (le SIRET de 14 chiffres donne son SIREN).
 */
export function regleFacturXDuFournisseur({ siren = null, siret = null } = {}, regles = REGLES_FOURNISSEURS) {
  const s9 = chiffres(siren).length === 9 ? chiffres(siren) : chiffres(siret).length === 14 ? chiffres(siret).slice(0, 9) : null;
  return (s9 && regles.find((r) => typeof r.lireBonsFacturX === 'function' && reconnaitSiren(r, s9))) || null;
}

/** Un IBAN sans espaces, en majuscules, s'il est complet et que sa clé (modulo 97) est juste ; sinon null. */
export function ibanCompact(v) {
  const i = String(v ?? '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(i)) return null;
  const n = [...`${i.slice(4)}${i.slice(0, 4)}`].map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55))).join('');
  let r = 0; for (const c of n) r = (r * 10 + Number(c)) % 97;
  return r === 1 ? i : null;
}

/**
 * Règle qui déclare `reconnuParIbanEtPhrase` (fournisseur dont le texte n'imprime aucun numéro d'entreprise ; décision du propriétaire du 22/12/2026) : reconnue SEULEMENT si les DEUX preuves sont là :
 *  1. sa phrase, seule sur sa rangée ;
 *  2. chaque rangée du texte qui parle d'IBAN a la forme « IBAN : <IBAN> » (au moins une), et cet IBAN, à la clé juste, est l'un de ceux que la BASE de l'espace connaît pour SON SIREN
 *     (`ibans` : { <siren>: [IBAN…] }, chargé par l'appelant, voir base/ibans-regles-lecture.js ; jamais écrit dans le dépôt).
 * Une seule preuve, `ibans` absent, ou un IBAN inconnu : faux (la lecture de tout le monde, comme avant). Jamais par son SIREN, son nom ou un en-tête seul.
 */
export function reconnuParIbanEtPhrase(regle, texte, ibans) {
  const p = regle?.reconnuParIbanEtPhrase?.phrase;
  if (!(p instanceof RegExp) || !p.test(String(texte ?? ''))) return false;
  const connus = new Set((regle.sirens ?? []).flatMap((s) => (Array.isArray(ibans?.[s]) ? ibans[s] : [])).map(ibanCompact).filter(Boolean));
  if (!connus.size) return false;
  const rangees = String(texte ?? '').split('\n').map((r) => r.trim()).filter((r) => /IBAN/i.test(r));
  if (!rangees.length) return false;
  return rangees.every((r) => { const m = /^IBAN : ([A-Z]{2}\d{2}(?: ?[0-9A-Z]{1,4}){3,8})$/.exec(r); return Boolean(m) && connus.has(ibanCompact(m[1])); });
}

/** Les règles qui demandent l'IBAN connu dans la base (`reconnuParIbanEtPhrase`) et dont la phrase est dans ce texte : leurs SIREN, pour ne charger les IBAN que lorsqu'ils peuvent servir. */
export function sirensAVerifierParIban(texte, regles = REGLES_FOURNISSEURS) {
  const t = String(texte ?? '');
  return [...new Set(regles.filter((r) => r.reconnuParIbanEtPhrase?.phrase instanceof RegExp && r.reconnuParIbanEtPhrase.phrase.test(t)).flatMap((r) => r.sirens ?? []))];
}

/**
 * Rend la règle du fournisseur reconnu, ou null. `indices` : { nom, siret, siren, texte, ibans } (tout est facultatif). `ibans` : les IBAN connus dans la base, par SIREN (seulement pour les règles
 * qui déclarent `reconnuParIbanEtPhrase` : celles-là ne sont reconnues QUE par `reconnuParIbanEtPhrase`, jamais par les autres chemins).
 */
export function regleDuFournisseur({ nom = null, siret = null, siren = null, texte = null, ibans = null } = {}, regles = REGLES_FOURNISSEURS) {
  const s9 = chiffres(siren).length === 9 ? chiffres(siren) : chiffres(siret).length === 14 ? chiffres(siret).slice(0, 9) : null;
  const mots = new Set(normaliser(nom).split(/[^a-z0-9]+/).filter(Boolean));
  const t = String(texte ?? '');
  for (const r of regles) {
    if (r.reconnuParIbanEtPhrase) { if (reconnuParIbanEtPhrase(r, t, ibans)) return r; continue; }
    if (s9 && r.sirens.includes(s9)) return r;
    if (r.sirens.some((x) => x && sirenEcrit(x, t))) return r;
    if ((r.entetes ?? []).some((e) => e.test(t))) return r;
    if ((r.motsNom ?? []).some((m) => mots.has(normaliser(m)))) return r;
  }
  return null;
}

// ---------------------------------------------------------------- description pour l'écran (PR R-D, 16/12/2026)
// Réglages › Lecture IA › « Règles de lecture » montre, en LECTURE SEULE, ce que chaque fichier de ce dossier déclare (champ `regles`). Version simple voulue par le propriétaire :
// `node scripts/fabriquer-regles-lecture.js` écrit le résultat de `decrireReglesFournisseurs()` dans js/os/regles-lecture-donnees.js, que l'onglet charge ; tests/lecture-ia-regles.test.js
// échoue si ce fichier n'est pas à jour, ou si un fichier de ce dossier n'est pas branché ici ou n'a pas de `regles`. Rien de ceci ne change la lecture des factures.

/** « 123456789 » → « 123 456 789 ». */
const sirenLisible = (s) => String(s).replace(/\D/g, '').replace(/(\d{3})(?=\d)/g, '$1 ');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Les règles écrites dans le code, pour les montrer : [{ id, nom, reconnu_par, lecture_par_code, consigne_ia, regles: [{ code, nom, quoi, depuis, ref }], depuis }], triées par nom.
 * Jamais une expression régulière brute (un en-tête est décrit par une phrase). Une règle de fournisseur sans `regles` est une erreur (message clair) : rien d'invisible.
 */
export function decrireReglesFournisseurs(regles = REGLES_FOURNISSEURS) {
  return regles.map((r) => {
    if (!Array.isArray(r.regles) || !r.regles.length) {
      throw new Error(`Règle du fournisseur « ${r.id ?? r.nom ?? '?'} » sans description : ajoute son champ \`regles\` (ce que fait chaque règle, depuis quand) dans son fichier de fournisseurs/.`);
    }
    const reconnu = r.reconnuParIbanEtPhrase ? ['son IBAN, égal à celui de ses factures déjà vérifiées, ET une phrase imprimée sur ses factures (les deux ensemble), jamais son SIREN seul'] : [
      ...(r.sirens ?? []).filter(Boolean).map((s) => `SIREN ${sirenLisible(s)}`),
      ...(r.tvasUe ?? []).filter(Boolean).map((t) => `n° de TVA ${t}`),
      ...((r.entetes ?? []).length ? ['un en-tête propre à ses factures'] : []),
      ...((r.motsNom ?? []).length ? ['son nom dans une facture électronique (Factur-X)'] : []),
    ];
    const consigne = String(r.consigne ?? '').split('\n').slice(1).map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);
    const liste = r.regles.map((x) => ({ code: x.code, nom: x.nom ?? null, quoi: x.quoi, depuis: DATE.test(x.depuis ?? '') ? x.depuis : null, ref: x.ref ?? null }));
    const dates = liste.map((x) => x.depuis).filter(Boolean).sort();
    return { id: r.id, nom: r.nom, reconnu_par: reconnu, lecture_par_code: typeof r.lire === 'function', consigne_ia: consigne, regles: liste, depuis: dates[0] ?? null };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
}
