// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// Repères d'un PDF SCANNÉ (PR 12d-1, 19/12/2026) : le rattrapage des anciennes factures demande à l'IA OÙ est écrite chaque ligne déjà lue, puis le CODE décide de ce qu'il garde (l'IA propose, le code valide).
// Module sans base : il reçoit le client d'IA (injecté : les essais donnent un faux, jamais le vrai service), les octets du PDF et les lignes lues, et rend les cadres gardés + le coût de l'appel.
// CE QUI PART À L'IA : le PDF scanné et une liste numérotée de RÉFÉRENCE et DÉSIGNATION seulement. Le montant HT et la quantité ne partent JAMAIS (ils servent à vérifier la réponse, voir `validerCadres`).
// Jamais un PDF texte (le service re-trie le fichier avant l'envoi), jamais une image (les photos ne sont pas lues). Aucune réponse brute n'est gardée : seuls les cadres qui passent la validation.
// RÈGLE D'OR (héritée de la 12c) : un faux cadre est pire que pas de cadre. Un cadre n'est gardé que si huit conditions tiennent ; sinon il est jeté sans bruit.
// C2b (22/12/2026), une phrase par cause, mesurées sur les 10 scans de l'essai du 22/12 et jugées à l'écran (hors dépôt) :
// - cause 10 (calage vertical) : la position verticale donnée par l'IA glisse (souvent d'une demi-ligne vers le bas), d'une façon qui change selon la facture et d'un appel à l'autre : aucune
//   correction sûre par une constante ni par la consigne (mesuré : une consigne « haut et bas des lettres » répare une facture et en décale d'autres) ; seul garde-fou codé : un cadre plus haut
//   que 0,03 de la page (plusieurs lignes) est refusé (`HAUTEUR_MAX`). Le reste est une décision à prendre (voir la PR C2b) ;
// - cause 2 (lignes répétées, K2-5) : le même montant écrit sur plusieurs rangées (ligne, sous-total, total, ligne jumelle) laissait l'IA choisir une voisine ; elle dit combien de rangées portent
//   ce montant (`memes`), et le cadre n'est gardé que si elle en compte UNE (« notre logiciel ne fait pas de suppositions ») ;
// - K2-6 : un texte recopié qui commence par « total », « sous-total » ou « report » est une rangée de total : jamais le cadre d'une ligne de détail.
import { contenuAvecPdf, jsonDeReponse } from './client-ia.js';
import { MODELE_SECOURS_FACTURES, MOTEUR_PDF_NATIF, EXTRA_SECOURS } from './moteur.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './conversion.js';
import { norm, nombresDe } from './bons-livraison.js';

/** Délai de l'appel (comme la lecture d'un scan « seul » à l'écran, DELAIS_IA_ECRAN.seul). */
export const DELAI_IA_REPERES_MS = 90_000;
/** Au-delà, la facture n'est pas envoyée à l'IA (la liste serait trop longue) : aucun cadre, rien de payé. */
export const LIGNES_IA_MAX = 200;
const DESIGNATION_MAX = 100;

/** La consigne (texte exact, en français). Les nombres de l'exemple sont des exemples de forme. */
export const CONSIGNE_REPERES = 'Tu reçois une facture (images des pages) et la liste numérotée des lignes déjà lues (référence, désignation). '
  + 'Pour chaque numéro, indique la page et le cadre de la rangée du tableau où cette ligne est écrite, en fractions de la page de 0 à 1 '
  + '(x et y = coin haut gauche, largeur, hauteur ; origine en haut à gauche), et recopie le texte de la rangée **avec son montant**. '
  + 'Dans "memes", écris le nombre de rangées de toute la facture où ce même montant est écrit (ligne de détail, sous-total, total, récapitulatif compris). '
  + 'Si tu n\'es pas SÛR de la rangée, mets null. N\'invente rien. '
  + 'Réponds par UN SEUL objet JSON : {"cadres":[{"n":1,"page":1,"x":0.1,"y":0.4,"largeur":0.8,"hauteur":0.02,"memes":1,"texte":"…"}]}';
/** C2b, cause 10 : la hauteur d'UNE ligne imprimée ; au-delà, le cadre couvre plusieurs rangées et sa position n'est pas prouvée. */
export const HAUTEUR_MAX = 0.03;
/** C2b, K2-6 : les débuts de rangée de total (mêmes mots que `RE_SOUS_TOTAL`, `RE_REPORT` et `RE_TOTAL` de reperes.js, texte normalisé). */
const RE_RANGEE_DE_TOTAL = /^(?:sous total|total|report|a reporter)\b/;

const arrondi = (v) => Math.round(v * 10000) / 10000;
const compact = (s) => norm(s).replace(/ /g, '');
const propre = (v, max) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** La liste envoyée : [{ n (à partir de 1), position, reference_fournisseur, designation, montant_ht }] ; seules les lignes lues, jamais celles ajoutées à la main. Le montant est GARDÉ ICI pour la vérification, jamais écrit dans la consigne. */
export function lignesPourIA(lignes) {
  return (Array.isArray(lignes) ? lignes : []).filter((l) => l && !l.ajoutee_a_la_main).map((l, i) => ({
    n: i + 1, position: Number(l.position), reference_fournisseur: l.reference_fournisseur ?? null, designation: l.designation ?? null, montant_ht: l.montant_ht ?? null,
  }));
}

/** Le texte envoyé : la consigne, puis « n. référence : … ; désignation : … » (rien d'autre : ni montant, ni quantité, ni nom de client). */
export function consigneAvecLignes(envoyees) {
  const liste = envoyees.map((l) => `${l.n}. référence : ${propre(l.reference_fournisseur, 60) || '(aucune)'} ; désignation : ${propre(l.designation, DESIGNATION_MAX) || '(aucune)'}`);
  return `${CONSIGNE_REPERES}\n\nLignes déjà lues :\n${liste.join('\n')}`;
}

const nombreFini = (v) => typeof v === 'number' && Number.isFinite(v);
const surface = (c) => c.largeur * c.hauteur;
function recouvrement(a, b) {
  const w = Math.min(a.x + a.largeur, b.x + b.largeur) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.hauteur, b.y + b.hauteur) - Math.max(a.y, b.y);
  if (!(w > 0) || !(h > 0)) return 0;
  return (w * h) / Math.min(surface(a), surface(b));
}

/** Le texte recopié porte-t-il le montant HT de la ligne (au centime) ET sa référence quand elle en a une ? Le modèle n'a pas reçu le montant : c'est la preuve qu'il a regardé CETTE rangée. */
function textePreuve(texte, ligne) {
  if (typeof texte !== 'string' || !texte.trim()) return false;
  const m = ligne.montant_ht;
  if (m === null || m === undefined || m === '' || !Number.isFinite(Number(m)) || Number(m) === 0) return false;   // ligne sans montant : pas de cadre
  if (!nombresDe(texte).some((x) => Math.abs(x - Math.abs(Number(m))) < 0.005)) return false;
  const ref = compact(ligne.reference_fournisseur);
  if (ref.length >= 3 && !compact(texte).includes(ref)) return false;
  return true;
}

/**
 * C2b, K10-1 : l'outil de mesure du calage (hors dépôt, sur de vraies factures) compare le centre vertical d'un cadre au centre de la rangée qui porte la ligne, en fraction de l'interligne :
 * 0 = centré, +0,5 = une demi-ligne trop bas, -0,5 = une demi-ligne trop haut. Un cadre est « juste » à plus ou moins une demi-ligne. `rangee` : { y, hauteur } du texte de la rangée ; `interligne` : la
 * distance entre deux rangées voisines (fractions de la page). Rend null si une donnée manque. Rien en production ne s'en sert : aucun cadre n'est déplacé par le code.
 */
export function decalageEnLignes(cadre, rangee, interligne) {
  const ok = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!cadre || !rangee || ![cadre.y, cadre.hauteur, rangee.y, rangee.hauteur, interligne].every(ok) || !(interligne > 0)) return null;
  return Math.round((((cadre.y + cadre.hauteur / 2) - (rangee.y + rangee.hauteur / 2)) / interligne) * 100) / 100;
}

/**
 * L'IA propose, le CODE décide. `json` : la réponse de l'IA lue ({ cadres: [...] }) ; `envoyees` : `lignesPourIA` ; `nbPages` : le nombre de pages du fichier.
 * Rend [{ nature: 'ligne', position, page, x, y, largeur, hauteur }] (fractions de la page, 4 décimales, dans la page), dans l'ordre des positions. Le texte recopié est jeté.
 * Un cadre n'est GARDÉ que si : (1) `n` est le numéro d'une ligne envoyée et UNE seule réponse porte ce numéro (deux : aucune) ; (2) `page` est un entier de 1 au nombre de pages ;
 * (3) x, y, largeur, hauteur sont finis, dans la page (0 <= x, 0 <= y, x + largeur <= 1, y + hauteur <= 1), largeur >= 0,2 et 0,004 <= hauteur <= 0,03 (C2b : une seule ligne imprimée) ; (4) le texte recopié contient le montant HT de la ligne
 * ET sa référence (3 caractères normalisés ou plus) ; (5) il ne recouvre pas un autre cadre retenu de plus de 20 % de la plus petite surface (les deux sont jetés : on ne sait pas lequel est faux) ;
 * (6) sur une même page, l'ordre vertical suit l'ordre des positions (un cadre hors d'ordre est jeté, ainsi que le suivant, jusqu'à retrouver l'ordre : décidé seul) ;
 * (7, C2b K2-5) l'IA compte UNE seule rangée de la facture portant ce montant (`memes` === 1 ; absent, autre nombre ou autre type : aucun cadre) ; (8, C2b K2-6) le texte recopié ne commence pas
 * par « total », « sous-total », « report » ou « à reporter ».
 */
export function validerCadres({ json, envoyees, nbPages }) {
  const reponses = Array.isArray(json?.cadres) ? json.cadres : [];
  const parN = new Map();
  const doubles = new Set();
  for (const c of reponses) {
    if (c === null || typeof c !== 'object' || Array.isArray(c) || !Number.isInteger(c.n)) continue;
    if (parN.has(c.n)) doubles.add(c.n); else parN.set(c.n, c);
  }
  for (const n of doubles) parN.delete(n);
  const retenus = [];
  for (const l of Array.isArray(envoyees) ? envoyees : []) {
    const c = parN.get(l.n);
    if (!c || !Number.isInteger(l.position)) continue;
    if (!Number.isInteger(c.page) || c.page < 1 || c.page > nbPages) continue;
    if (![c.x, c.y, c.largeur, c.hauteur].every(nombreFini)) continue;
    if (c.x < 0 || c.y < 0 || c.x + c.largeur > 1 || c.y + c.hauteur > 1) continue;
    if (c.largeur < 0.2 || c.hauteur < 0.004 || c.hauteur > HAUTEUR_MAX) continue;
    if (!textePreuve(c.texte, l)) continue;
    if (c.memes !== 1) continue;                             // K2-5 : plusieurs rangées portent ce montant, ou l'IA ne le dit pas : on ne choisit pas
    if (RE_RANGEE_DE_TOTAL.test(norm(c.texte))) continue;    // K2-6 : une rangée de total n'est jamais celle d'une ligne
    const x = arrondi(c.x), y = arrondi(c.y);
    retenus.push({ nature: 'ligne', position: l.position, page: c.page, x, y, largeur: Math.min(arrondi(c.largeur), arrondi(1 - x)), hauteur: Math.min(arrondi(c.hauteur), arrondi(1 - y)) });
  }
  // (5) recouvrement : les deux sont jetés.
  const jetes = new Set();
  for (let i = 0; i < retenus.length; i += 1) {
    for (let j = i + 1; j < retenus.length; j += 1) {
      if (retenus[i].page === retenus[j].page && recouvrement(retenus[i], retenus[j]) > 0.2) { jetes.add(i); jetes.add(j); }
    }
  }
  const gardes = retenus.filter((_, i) => !jetes.has(i));
  // (6) ordre vertical sur une même page.
  const parPage = new Map();
  for (const c of gardes) { if (!parPage.has(c.page)) parPage.set(c.page, []); parPage.get(c.page).push(c); }
  const sortie = [];
  for (const liste of parPage.values()) {
    liste.sort((a, b) => a.position - b.position);
    let dernier = null;
    let sauter = false;
    for (const c of liste) {
      if (dernier && c.y < dernier.y) { sauter = true; continue; }
      if (sauter) { sauter = false; continue; }
      sortie.push(c);
      dernier = c;
    }
  }
  return sortie.sort((a, b) => a.position - b.position);
}

/** Le coût d'un appel, en euros (jamais en dollars) : `cout_dollars` du champ d'usage de la RÉPONSE, converti au taux fixe ; absent : `cout_eur` nul (« inconnu »). */
export function coutDeLAppel(rep) {
  const brut = typeof rep?.cout_dollars === 'number' ? dollarsEnEuros(rep.cout_dollars) : null;
  const cout = brut === null ? null : Math.round(brut * 1e8) / 1e8;   // la colonne garde 8 décimales : pas de bruit de virgule flottante
  return {
    modele: rep?.modele ?? MODELE_SECOURS_FACTURES, jetons_entree: rep?.jetons_entree ?? null, jetons_sortie: rep?.jetons_sortie ?? null, id: rep?.id ?? null,
    cout_eur: cout, taux_usd_eur: cout === null ? null : TAUX_DOLLAR_EN_EURO, date_taux: cout === null ? null : TAUX_DOLLAR_EN_EURO_DATE,
  };
}

/**
 * UN appel à l'IA pour UN PDF scanné (jamais de reprise automatique payante). `client` : { completer } (le client commun, injecté). Rend { cadres, appel } ;
 * réponse coupée (`tronquee`) ou illisible : aucun cadre, le coût est noté quand même. Une erreur du client (réseau, délai, refus) remonte telle quelle (statut conservé).
 */
export async function lireCadresParIA({ client, octets, lignes, nbPages, nomFichier = 'facture.pdf', delaiMs = DELAI_IA_REPERES_MS }) {
  const envoyees = lignesPourIA(lignes);
  const rep = await client.completer({
    modele: MODELE_SECOURS_FACTURES, moteurPdf: MOTEUR_PDF_NATIF, extra: EXTRA_SECOURS, delaiMs,
    messages: [{ role: 'user', content: contenuAvecPdf({ consigne: consigneAvecLignes(envoyees), nomFichier, octets }) }],
  });
  const appel = coutDeLAppel(rep);
  if (rep?.tronquee === true) return { cadres: [], appel, tronquee: true };
  // Le coût est déjà connu : une réponse illisible ou une validation qui échoue ne le fait jamais perdre (aucun cadre, le coût est noté).
  let cadres = [];
  try { const json = jsonDeReponse(rep?.texte); cadres = json ? validerCadres({ json, envoyees, nbPages }) : []; } catch { cadres = []; }
  return { cadres, appel, tronquee: false };
}
