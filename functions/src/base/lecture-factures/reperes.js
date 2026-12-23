// Repères des factures d'achat (PR 12c-1, 19/12/2026) : où est écrit, sur le PDF, chaque ligne lue, le numéro de chaque bon de livraison et la ligne où le chantier est identifié.
// Depuis le 20/12/2026 : aussi le NUMÉRO DE LA FACTURE (nature « facture », un seul cadre par facture, serré sur le numéro ; voir `cadreDuNumero`).
// Module PUR : il reçoit les pages avec positions (`lirePdf(..., { positions: true }).pages_positionnees`), les lignes enregistrées et les bons de l'extraction, et rend la liste des cadres à ranger
// ([{ nature, position, page, x, y, largeur, hauteur }], fractions de la page). Aucun appel, aucune base, aucun texte rendu : seulement des positions.
// RÈGLE D'OR : « un faux cadre est pire que pas de cadre ». Un repère n'est donné que si UNE SEULE rangée de tout le PDF convient ; zéro ou plusieurs : aucun repère (jamais « celle d'après la précédente »).
// Règle commune du 21/12/2026 (aucun cas propre à un fournisseur ici) : la zone d'une facture se prouve aussi par les numéros des AUTRES factures rangées dans le même fichier (`autresNumeros`) ;
// des rangées identiques se départagent par l'ordre des lignes, dans la zone prouvée de la facture ou dans la zone d'un bon prouvé ; une rangée déjà donnée avec certitude n'est plus proposée à une autre ligne.
// CHANGEMENT DE RÈGLE (21/12/2026, demandé par le propriétaire ; il remplace celle du 20/12) : la référence d'une ligne à 0 € ne doit plus être sur UNE seule rangée de tout le PDF, mais sur une seule rangée
// DANS LA ZONE PROUVÉE DE SA FACTURE, l'ordre des lignes départageant ; sans zone prouvée, aucun cadre (comme avant). Une ligne à 0 € sans référence se cherche par sa désignation (dernier décimal 0).
// Les éco-contributions ne reçoivent jamais de cadre par ces nouveaux départages.
// C2a (22/12/2026), cadre du NUMÉRO seulement (les cadres des lignes ne changent pas) ; une phrase par cause :
// - cause 5 : un « Facture … » sans numéro (ou un numéro en morceaux, ou une date seule sur sa rangée) faisait croire à un autre document sur la page ; une 4e voie relit ces ouvertures, seulement
//   quand les trois voies d'avant ne donnent rien et seulement sur la première page où le numéro est écrit (`cadreDuNumeroRelu`) : aucun cadre d'avant ne change de page ni de rangée ;
// - cause 6 : la place d'un caractère dans son morceau suivait le nombre de caractères, pas leur largeur ; elle suit désormais les largeurs de la police Helvetica (`bordsDansLeMorceau`) ;
// - cause 8 : un numéro de client ou de bon rangé à la place du numéro de facture recevait un cadre ; le mot voisin « client », « bon », « commande » le refuse (`numeroAVerifier`, raison nommée) ;
// - cause 9 : un numéro de 3 ou 4 chiffres n'est encadré que près de « facture », « avoir » ou « n° » (comme avant) ; 1 ou 2 chiffres : jamais (comme avant).
// C2b (22/12/2026), cadres des LIGNES ; une phrase par cause (aucun cadre posé avant n'est retiré ni changé de rangée) :
// - cause 7 : une ligne de frais imprimée sur la même rangée que le tableau des totaux (« TOTAL HT = … » à droite du montant) ou que le mode de règlement et le taux de TVA (à gauche du libellé)
//   recevait le cadre de TOUTE la rangée ; ces morceaux-là sont coupés (`cadreDeLigne`), le reste de la rangée est gardé tel quel ;
// - cause 3 (K3-1) : une désignation lue plus longue que la rangée du montant (sa fin est imprimée sur la rangée juste en dessous) est retrouvée par ses premiers mots, seulement si la fin est
//   bien sur la rangée suivante, dans la MÊME colonne, sans montant, et qu'UNE seule rangée du PDF convient (`candidatesParDebut`) ;
// - cause 3 (K3-2) : une référence imprimée en 3e case ou plus loin, derrière une date (« date | n° de bon | RÉFÉRENCE | libellé ») est retrouvée, seulement si elle a 5 caractères ou plus dont un
//   chiffre, n'est ni une date ni le numéro d'un bon, que le montant est APRÈS elle et qu'UNE seule rangée du PDF la porte avec le montant (`candidatesReferenceAilleurs`).
// - cause 3 (K3-6, 23/12/2026) : une désignation que la lecture a recomposée (« Abonnement <énergie> du … au … » pour la rangée « Abonnement | du … au … ») est retrouvée par sa PÉRIODE : les deux
//   mêmes dates, et elles seules, sur la rangée, un mot en commun, le montant, et UNE seule rangée du PDF (`candidatesParPeriode`) ;
// - cause 3 (K3-7, 23/12/2026) : une remarque chiffrée ajoutée entre parenthèses à la désignation (« … (assiette 10,00) ») est retirée, seulement si ses nombres sont imprimés sur la rangée, que le
//   reste est une case entière de cette rangée, et qu'UNE seule rangée du PDF convient (`candidatesSansParenthese`).
// L11 (22/12/2026), cadres des BONS d'une règle de fournisseur qui le DEMANDE (point d'entrée `blocsDesBons` de son fichier ; aucun mot propre à un fournisseur ici) ; une phrase par cadre :
// - le cadre « bl » est le NUMÉRO du bon : resserré sur la place que la règle donne dans le texte de la rangée du bon, si c'est bien le N° du bon (sinon la rangée, comme avant) ;
// - le cadre « bon_entier » (nature neuve, migration 153) : le bloc de toutes les lignes du bon, un cadre par page, chacun rattaché à la première ligne du bon sur sa page ;
// - le cadre « chantier » d'un bon dont le chantier n'est pas sur sa rangée : les rangées du nom et de l'adresse données par la règle, si elles portent le chantier lu pour ce bon (un cadre englobant).
// CAD (22/12/2026), cadres de la DATE et des TOTAUX (HT, TVA, TTC) de la facture : la valeur LUE (extraction), à côté de SON intitulé, dans la zone prouvée de la facture (`cadresDeLEntete`) ;
// rattachés à la première ligne lue, comme le numéro ; ils ne changent aucun autre cadre.
// CAD-F (23/12/2026) : quand l'intitulé n'est pas dans le TEXTE du PDF (papier à en-tête dessiné), la règle du fournisseur peut DONNER la place d'un champ (`champsDEntete` de son fichier) ; seulement pour un
// champ que la règle commune n'a pas trouvé, et seulement si le texte à cette place est exactement la valeur lue (`champFourniParLaRegle`).
// Mêmes règles de lecture que `bons-livraison.js` (référence = première cellule, ou deuxième après un numéro de ligne, montant HT sur la rangée, en-têtes de bons) : on en importe les briques, sans les modifier.
import { norm, nombresDe, enteteDeBon, RE_FIN_DE_BLOC } from './bons-livraison.js';
import { REGLES_FOURNISSEURS, reconnaitFournisseur } from './fournisseurs/index.js';
import { estEcoContribution } from './eco-contribution.js';

const arrondi = (v) => Math.round(v * 10000) / 10000;
const compact = (s) => norm(s).replace(/ /g, '');
const cts = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100));
// Une rangée de report ou de total de page n'est JAMAIS une ligne (le mot « total » seul n'exclut rien : une désignation peut le contenir).
// Une rangée « Sous-total … » ou « Total HT / TTC / général … » répète la désignation et le montant d'une ligne : écartée seulement quand une AUTRE rangée candidate existe.
const RE_SOUS_TOTAL = /^(sous total|total (ht|ttc|tva|general|net|facture|a payer))\b/;
const RE_REPORT = /^(report|total page|total a reporter|a reporter|sous total page)\b/;

/**
 * Copie, côté serveur, de `lectureQuiColle` de l'écran (js/modules/achatsfactures/lignes-facture.js) et de l'assistant (assistant-achats.js) : l'analyse n'est valable que si les lignes
 * enregistrées sont encore celles qu'elle a lues (même nombre, même montant HT LU à chaque position, lignes ajoutées à la main ignorées). Un test compare les trois sur les mêmes jeux.
 */
export function lectureQuiColle(extraction, toutes) {
  const lues = extraction?.lignes_lues;
  const lignes = Array.isArray(toutes) ? toutes.filter((l) => !l.ajoutee_a_la_main) : null;
  const montantLu = (l) => (l.valeur_lue_montant_ht !== undefined ? l.valeur_lue_montant_ht : l.montant_ht);
  return Array.isArray(lues) && lignes && lues.length === lignes.length && lignes.every((l, i) => Number(l.position) === i + 1 && cts(montantLu(l)) === cts(lues[i])) ? extraction : null;
}

/** Toutes les rangées du PDF, dans l'ordre : { page (à partir de 1), morceaux, texte (« a | b | c », comme `rangsDePage`), n (norm), premiere / deuxieme (1re et 2e cellule, norm), premiereBrute (1re cellule telle que lue), suite (texte sans la 1re cellule) }. */
function rangees(pages) {
  const sortie = [];
  (pages ?? []).forEach((rangs, p) => {
    for (const morceaux of rangs ?? []) {
      const texte = morceaux.map((m) => m.t).join(' | ');
      sortie.push({ page: p + 1, morceaux, texte, n: norm(texte), premiere: norm(texte.split(' | ')[0]), deuxieme: norm(texte.split(' | ')[1] ?? ''), premiereBrute: (texte.split(' | ')[0] ?? '').trim(), suite: texte.split(' | ').slice(1).join(' | ') });
    }
  });
  return sortie;
}

/** Le cadre d'une rangée : l'union des cadres de ses morceaux (4 décimales, dans la page). Un morceau sans cadre (texte tourné) : aucun cadre. */
function cadreDeRangee(r) {
  if (!r.morceaux.length || r.morceaux.some((m) => !m.cadre)) return null;
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  for (const { cadre: c } of r.morceaux) {
    if (![c.x, c.y, c.l, c.h].every(Number.isFinite)) return null;
    x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.l); y2 = Math.max(y2, c.y + c.h);
  }
  const x = arrondi(Math.max(0, x1)), y = arrondi(Math.max(0, y1));
  const largeur = arrondi(Math.min(x2, 1) - x), hauteur = arrondi(Math.min(y2, 1) - y);
  if (!(largeur > 0) || !(hauteur > 0) || x > 1 || y > 1) return null;
  return { page: r.page, x, y, largeur: Math.min(largeur, arrondi(1 - x)), hauteur: Math.min(hauteur, arrondi(1 - y)) };
}

// `cellulesDecimales` lit aussi le moins final (« 40,32- ») que `nombresDe` ne comprend pas.
const porteMontant = (texte, v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) !== 0
  && (nombresDe(texte).some((x) => Math.abs(x - Math.abs(Number(v))) < 0.005) || cellulesDecimales(texte).some((x) => Math.abs(Math.abs(x) - Math.abs(Number(v))) < 0.005));

// Un préfixe code devant la désignation (« ABC1 : Honoraires… », « XY ZZ : … ») est écrit dans le Factur-X mais pas sur le PDF imprimé.
const RE_PREFIXE_CODE = /^[A-Z0-9][A-Z0-9 ./-]{0,11}\s:\s+/;
const TAUX_TVA = [0.055, 0.1, 0.2];
const centimes = (v) => Math.round(Number(v) * 100);
const nombreOuNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Le taux de TVA de la facture (5,5, 10 ou 20 %, à 1 centime près), déduit de montant_tva / montant_ht de l'extraction ; seulement si UN SEUL des trois convient (sinon null : aucun repli TTC). */
export function tauxDeLaFacture(extraction) {
  const ht = nombreOuNull(extraction?.montant_ht), tva = nombreOuNull(extraction?.montant_tva);
  if (ht === null || tva === null || ht <= 0) return null;
  const ok = TAUX_TVA.filter((t) => Math.abs(centimes(ht * t) - centimes(tva)) <= 1);
  return ok.length === 1 ? ok[0] : null;
}
/** Le taux à utiliser pour le repli TTC d'UNE ligne : celui de la ligne s'il est connu ET égal à celui de la facture ; sinon seulement si HT + TVA = TTC et qu'aucune ligne n'a un autre taux. */
function tauxPourLigne(l, taux, extraction, lignes) {
  if (taux === null) return null;
  const mien = nombreOuNull(l.taux_tva);
  if (mien !== null) return Math.abs(mien - taux * 100) < 0.01 ? taux : null;
  const ht = nombreOuNull(extraction?.montant_ht), tva = nombreOuNull(extraction?.montant_tva), ttc = nombreOuNull(extraction?.montant_ttc);
  if (ttc === null || Math.abs(centimes(ht) + centimes(tva) - centimes(ttc)) > 1) return null;
  const connus = lignes.filter((x) => !x.ajoutee_a_la_main).map((x) => nombreOuNull(x.taux_tva)).filter((t) => t !== null);
  return connus.every((t) => Math.abs(t - taux * 100) < 0.01) ? taux : null;
}
/** Le TTC doit être le MONTANT de la rangée : son dernier nombre (jamais un prix unitaire ou une quantité au milieu de la rangée). */
const porteTTC = (texte, ttc) => { const n = nombresDe(texte); return n.length > 0 && Math.abs(n[n.length - 1] - ttc) < 0.005; };

/** Les rangées qui peuvent être CETTE ligne (jamais un en-tête de bon, un report ou un total de page). `repli` : { taux, autresHT (centimes des montants HT des AUTRES lignes) } pour le repli TTC, ou null. */
function candidates(rs, entetes, l, repli = null, toutes = null, zero = false, imprime = null) {
  const ref = norm(l.reference_fournisseur);
  const aMontant = l.montant_ht !== null && l.montant_ht !== undefined && l.montant_ht !== '';
  const libre = (r, i) => !entetes[i] && !RE_REPORT.test(r.n);
  if (ref.length >= 3) {
    // Montant nul (validé le 20/12, durci à la relecture) : la référence ne doit apparaître que sur UNE rangée du PDF, le DERNIER décimal de cette rangée vaut 0, et aucune autre ligne lue ne porte la même
    // référence avec un montant non nul présent sur cette rangée (sinon c'est la rangée de l'autre ligne : colonne de remise ou de quantité à 0,00).
    if (zero && aMontant && Number(l.montant_ht) === 0) {
      const memes = rs.filter((r, i) => libre(r, i) && (r.premiere === ref || r.premiere.startsWith(`${ref} `) || (/^\d{1,3}\.?$/.test(r.premiereBrute) && (r.deuxieme === ref || (/\p{L}/u.test(ref) && r.deuxieme.startsWith(`${ref} `))))));
      if (memes.length !== 1) return [];
      const dernier = dernierDecimalSigne(memes[0].texte);
      if (dernier === null || Math.abs(dernier) > 0.0049) return [];
      const payante = (toutes ?? []).some((x) => x !== l && norm(x.reference_fournisseur) === ref && nombreOuNull(x.montant_ht) !== null && nombreOuNull(x.montant_ht) !== 0 && porteMontant(memes[0].texte, x.montant_ht));
      return payante ? [] : memes;
    }
    return rs.filter((r, i) => {
      if (!libre(r, i)) return false;
      // La référence est la première cellule ; ou la deuxième quand la première est un numéro de ligne (1 à 3 chiffres, point final permis : « 1 », « 012 », « 3. »).
      // Dans ce second cas : égalité stricte si la référence est toute en chiffres (« 100 » n'est pas le prix « 100,00 »), et le montant (ou la quantité) se cherche SANS le numéro de ligne.
      const enPremier = r.premiere === ref || r.premiere.startsWith(`${ref} `);
      // Total imprimé (relevé par position, 22/12/2026) : quand le montant rangé n'est pas celui écrit (colonnes en TTC), le total TEL QU'IMPRIMÉ doit être le dernier nombre de la rangée, au centime.
      if (enPremier) return aMontant ? porteMontant(r.texte, l.montant_ht) || (imprime !== null && porteTTC(r.texte, imprime)) : porteMontant(r.texte, l.quantite);
      const avecLettre = /\p{L}/u.test(ref);
      const apresNumero = /^\d{1,3}\.?$/.test(r.premiereBrute) && (r.deuxieme === ref || (avecLettre && r.deuxieme.startsWith(`${ref} `)));
      if (!apresNumero) return false;
      return aMontant ? porteMontant(r.suite, l.montant_ht) : porteMontant(r.suite, l.quantite);
    });
  }
  // Sans référence : la désignation (jamais la quantité seule). D'abord telle que lue ; à défaut, sans son préfixe code. Montant HT d'abord ; le TTC seulement si le HT ne trouve aucune rangée.
  const brute = String(l.designation ?? '');
  const formes = [norm(brute)];
  if (RE_PREFIXE_CODE.test(brute)) formes.push(norm(brute.replace(RE_PREFIXE_CODE, '')));
  const trouver = (des, montant, porte) => (des.length >= 6 && Number.isFinite(montant) ? rs.filter((r, i) => libre(r, i) && r.n.includes(des) && porte(r.texte, montant)) : []);
  const ht = aMontant ? Number(l.montant_ht) : NaN;
  for (const des of formes) { const c = trouver(des, ht, porteMontant); if (c.length) return c; }
  // Le total tel qu'imprimé (relevé par position), avant le TTC recalculé : il ne dépend d'aucun arrondi.
  if (imprime !== null) for (const des of formes) { const c = trouver(des, imprime, porteTTC); if (c.length) return c; }
  if (repli?.taux && Number.isFinite(ht) && ht > 0) {
    const ttc = Math.round(ht * (1 + repli.taux) * 100) / 100;
    // Repli TTC : le HT ne trouve aucune rangée ; la désignation reste exigée ; jamais si ce TTC est le montant HT d'une autre ligne (la rangée serait la sienne).
    if (repli.autresHT.has(centimes(ttc))) return [];
    for (const des of formes) { const c = trouver(des, ttc, porteTTC); if (c.length) return c; }
  }
  return [];
}

// Correctif S (signe) : les valeurs décimales d'une rangée, avec leur signe. Le moins peut être « - », le moins typographique « − » (U+2212), devant ou derrière (« 40,32- »).
const cellulesDecimales = (texte) => {
  const sortie = [];
  for (const c of texte.split(' | ')) {
    const m = c.trim().replace(/\s/g, '').replace(/[\u2212\u2013\u2012]/g, '-').match(/^(-?)(\d+[.,]\d+)(-?)(?:€|eur)?$/i);
    if (m) sortie.push((m[1] || m[3] ? -1 : 1) * Number(m[2].replace(',', '.')));
  }
  return sortie;
};
/** Le dernier décimal de la rangée, avec son signe ; null s'il n'y en a pas. */
function dernierDecimalSigne(texte) {
  const d = cellulesDecimales(texte);
  return d.length ? d[d.length - 1] : null;
}
const egal = (a, b) => Math.abs(a - b) < 0.005;
/**
 * S : quand plusieurs rangées conviennent, écarter celles dont le dernier décimal vaut exactement -HT (la rangée de la ligne de signe contraire). Jamais de liste vide.
 * (Pas de « colonne montant prouvée » : elle ne pourrait que réduire à une seule candidate, ou effacer le choix de la règle par référence, ce que ce module ne fait jamais.)
 */
function departagerParSigne(c, l) {
  const ht = nombreOuNull(l.montant_ht);
  if (c.length < 2 || ht === null || ht === 0) return c;
  const gardees = c.filter((r) => { const d = dernierDecimalSigne(r.texte); return !(d !== null && egal(d, -ht)); });
  return gardees.length ? gardees : c;
}
/** Un « Sous-total … » n'est écarté que s'il reste une AUTRE rangée candidate. */
function sansSousTotal(c) {
  const gardees = c.filter((r) => !RE_SOUS_TOTAL.test(r.n));
  return c.length >= 2 && gardees.length >= 1 ? gardees : c;
}
/** B4 : une rangée qui porte une cellule égale à -HT et aucune égale à +HT est celle de la ligne de signe contraire. */
function ecarterSigneContraire(c, l) {
  const ht = nombreOuNull(l.montant_ht);
  if (c.length < 2 || ht === null || ht === 0) return c;
  const gardees = c.filter((r) => { const v = cellulesDecimales(r.texte); return !(v.some((x) => egal(x, -ht)) && !v.some((x) => egal(x, ht))); });
  return gardees.length ? gardees : c;
}

// Le début d'une rangée porte-t-il cette référence (même règle que `candidates`) ?
const commenceParReference = (r, ref) => r.premiere === ref || r.premiere.startsWith(`${ref} `)
  || (/^\d{1,3}\.?$/.test(r.premiereBrute) && (r.deuxieme === ref || (/\p{L}/u.test(ref) && r.deuxieme.startsWith(`${ref} `))));
/**
 * Ligne à 0 € dont la référence est imprimée sur PLUSIEURS rangées (règle du 21/12) : les rangées qui commencent par la référence et dont TOUS les décimaux valent 0 ; jamais une rangée qui porte le montant
 * non nul d'une autre ligne de même référence. Ces candidates ne sont posées que dans la zone PROUVÉE de la facture (garde `zeroZone` de `repererFacture`).
 */
function candidatesZeroMulti(rs, entetes, l, toutes) {
  const ref = norm(l.reference_fournisseur);
  if (ref.length < 3) return [];
  return rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_SOUS_TOTAL.test(r.n) || !commenceParReference(r, ref)) return false;
    const d = cellulesDecimales(r.texte);
    if (!d.length || d.some((x) => Math.abs(x) > 0.0049)) return false;
    return !toutes.some((x) => x !== l && norm(x.reference_fournisseur) === ref && nombreOuNull(x.montant_ht) && porteMontant(r.texte, x.montant_ht));
  });
}
/**
 * Ligne à 0 € SANS référence (cadeau, offre) : les rangées qui portent la désignation lue (au moins 6 caractères, comme `candidates`) et dont le DERNIER décimal vaut 0.
 * Jamais une rangée de total, de report, de sous-total ou d'en-tête de bon. Posée comme les autres : une seule rangée, ou l'ordre dans une zone prouvée.
 */
function candidatesZeroSansReference(rs, entetes, l) {
  const brute = String(l.designation ?? '');
  const formes = [norm(brute)];
  if (RE_PREFIXE_CODE.test(brute)) formes.push(norm(brute.replace(RE_PREFIXE_CODE, '')));
  for (const des of formes) {
    if (des.length < 6) continue;
    const c = rs.filter((r, i) => {
      if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n) || !r.n.includes(des)) return false;
      const d = dernierDecimalSigne(r.texte);
      return d !== null && Math.abs(d) <= 0.0049;
    });
    if (c.length) return c;
  }
  return [];
}
// Correctif F (désignation par mots) : seulement si la référence ne donne aucune rangée.
const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'un', 'une', 'a', 'au', 'aux', 'en', 'pour', 'sur', 'par', 'avec']);
const motsSignificatifs = (texte) => [...new Set(norm(texte).split(' ').filter((m) => m.length >= 3 && !MOTS_VIDES.has(m)))];
const RE_TOTAL = /^(sous total|total)\b/;
/** Cette cellule ressemble à une référence : un seul mot, au moins 3 caractères, au moins un chiffre (« ZZZ-9 », « 4512A »). */
const ressembleAReference = (cellule) => /^\S{3,}$/.test(String(cellule).trim()) && /\d/.test(cellule);
/**
 * Les rangées qui portent TOUS les mots significatifs de la désignation (3 lettres ou plus, sans mots vides), avec le HT pour DERNIER décimal ; à rendre seulement si UNE seule rangée convient.
 * Au moins 3 mots, ou 2 mots qui font toute la désignation d'une cellule de la rangée. Jamais un total ou sous-total ; si la ligne a une référence, jamais une rangée qui commence par une autre référence.
 */
function candidatesParMots(rs, entetes, l) {
  const ht = nombreOuNull(l.montant_ht);
  const mots = motsSignificatifs(l.designation);
  if (mots.length < 2 || ht === null || ht === 0) return [];
  const aRef = norm(l.reference_fournisseur).length > 0;
  const trouvees = rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n)) return false;
    if (!mots.every((m) => ` ${r.n} `.includes(` ${m} `))) return false;
    const d = dernierDecimalSigne(r.texte);
    if (d === null || !egal(d, ht)) return false;
    const cellules = r.texte.split(' | ');
    if (aRef && (ressembleAReference(cellules[0]) || (/^\d{1,3}\.?$/.test(cellules[0].trim()) && ressembleAReference(cellules[1] ?? '')))) return false;
    if (mots.length >= 3) return true;
    return cellules.some((c) => { const w = motsSignificatifs(c); return w.length === mots.length && mots.every((m) => w.includes(m)); });
  });
  return trouvees.length === 1 ? trouvees : [];
}
// ── C2b, cause 3 : la désignation coupée sur deux rangées (K3-1), la référence dans une autre case (K3-2). Seulement pour une ligne sans cadre ; une seule rangée de tout le PDF, sinon rien. ──
/**
 * K3-1 : les rangées qui portent les PREMIERS mots de la désignation (2 mots au moins, 6 lettres au moins, du plus long au plus court) et le montant HT comme DERNIER décimal, dont la rangée SUIVANTE (même page) porte
 * tous les mots qui manquent, commence dans la MÊME colonne que le morceau du début de la désignation (à 0,02 de la page près) et ne porte AUCUN nombre décimal (une suite de libellé n'a pas de prix ;
 * sinon c'est une autre rangée du tableau : relu sur une vraie facture : une rangée d'intitulés de colonnes au-dessus de la vraie ligne). Une seule rangée de tout le PDF ;
 * deux ou plus : aucune (on ne raccourcit pas davantage). Jamais un total, un report ou un en-tête de bon.
 */
function candidatesParDebut(rs, entetes, l) {
  const ht = nombreOuNull(l.montant_ht);
  const mots = norm(l.designation ?? '').split(' ').filter(Boolean);
  if (ht === null || ht === 0 || mots.length < 3) return [];
  for (let k = mots.length - 1; k >= 2; k -= 1) {
    const debut = mots.slice(0, k).join(' ');
    if (debut.replace(/ /g, '').length < 6) break;
    const reste = mots.slice(k);
    const trouvees = rs.filter((r, i) => {
      if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n) || !` ${r.n} `.includes(` ${debut} `)) return false;
      const d = dernierDecimalSigne(r.texte);
      if (d === null || !egal(d, ht)) return false;   // le HT est le DERNIER décimal de la rangée (une quantité égale au HT ne suffit pas)
      const suivante = rs[i + 1];
      if (!suivante || suivante.page !== r.page || !reste.every((m) => ` ${suivante.n} `.includes(` ${m} `)) || cellulesDecimales(suivante.texte).length) return false;
      const ici = r.morceaux.find((m) => ` ${norm(m.t)} `.includes(` ${mots[0]} `));
      const la = suivante.morceaux.find((m) => ` ${norm(m.t)} `.includes(` ${reste[0]} `));
      return Boolean(ici?.cadre && la?.cadre) && Math.abs(ici.cadre.x - la.cadre.x) <= 0.02;
    });
    if (trouvees.length === 1) return trouvees;
    if (trouvees.length > 1) return [];
  }
  return [];
}
/** Les dates complètes (jour, mois, année) d'un texte, sans doublon, triées : « 1/2/26 » et « 01.02.2026 » donnent la même. */
const datesCompletes = (texte) => [...new Set([...String(texte ?? '').matchAll(/(?<![\d./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?![\d./-]*\d)/g)]
  .map((m) => `${m[4].length === 2 ? `20${m[4]}` : m[4]}-${m[3].padStart(2, '0')}-${m[1].padStart(2, '0')}`))].sort();
// Un mot qui parle de la période ou du tableau ne prouve pas que c'est la même ligne.
const MOTS_DE_PERIODE = new Set(['periode', 'mois', 'jour', 'jours', 'unique', 'prix', 'taux', 'tva', 'montant']);
/**
 * K3-6 : la ligne porte une période (exactement deux dates complètes dans sa désignation) : les rangées qui portent ces deux dates et AUCUNE autre, le montant HT comme DERNIER décimal et au moins un mot
 * (3 lettres ou plus, sans chiffre) de la désignation. Le titre de rubrique qui répète le montant n'a pas la période : il n'est jamais pris. Une seule rangée de tout le PDF ; sinon aucune.
 */
function candidatesParPeriode(rs, entetes, l) {
  const ht = nombreOuNull(l.montant_ht);
  const periode = datesCompletes(l.designation);
  if (ht === null || ht === 0 || periode.length !== 2) return [];
  const mots = motsSignificatifs(l.designation).filter((m) => !/\d/.test(m) && !MOTS_DE_PERIODE.has(m));
  const trouvees = rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n)) return false;
    const d = dernierDecimalSigne(r.texte);
    if (d === null || !egal(d, ht)) return false;
    const dates = datesCompletes(r.texte);
    return dates.length === 2 && dates.every((x, k) => x === periode[k]) && mots.some((m) => ` ${r.n} `.includes(` ${m} `));
  });
  return trouvees.length === 1 ? trouvees : [];
}
/**
 * K3-7 : la désignation finit ou contient une parenthèse avec au moins un nombre décimal (une assiette, un taux) : les rangées dont UNE case est exactement la désignation sans ses parenthèses (12 caractères
 * ou plus), qui portent TOUS les décimaux des parenthèses ailleurs que dans leur dernier montant, et le montant HT comme DERNIER décimal. Une seule rangée de tout le PDF ; sinon aucune.
 */
function candidatesSansParenthese(rs, entetes, l) {
  const ht = nombreOuNull(l.montant_ht);
  const brute = String(l.designation ?? '');
  const dites = [...brute.matchAll(/\(([^()]*)\)/g)].flatMap((m) => [...m[1].matchAll(/\d+[.,]\d+/g)].map((x) => Number(x[0].replace(',', '.'))));
  const des = norm(brute.replace(/\([^()]*\)/g, ' '));
  if (ht === null || ht === 0 || !dites.length || des.length < 12) return [];
  const trouvees = rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n)) return false;
    const cases = r.texte.split(' | ');
    if (!cases.some((c) => norm(c) === des)) return false;
    const d = dernierDecimalSigne(r.texte);
    if (d === null || !egal(d, ht)) return false;
    // Les nombres imprimés, sans la case du montant (la dernière qui le porte).
    const k = cases.findLastIndex((c) => cellulesDecimales(c).some((x) => egal(x, ht)));
    const imprimes = cases.filter((_, j) => j !== k).flatMap((c) => [...c.matchAll(/\d+[.,]\d+/g)].map((x) => Number(x[0].replace(',', '.'))));
    return dites.every((v) => imprimes.some((x) => egal(x, v)));
  });
  return trouvees.length === 1 ? trouvees : [];
}
const RE_DATE_CELLULE = /^\d{1,2}[ ./-]\d{1,2}(?:[ ./-]\d{2,4})?$/;
/**
 * K3-2 : la référence (5 caractères normalisés ou plus, dont un chiffre ; jamais une date ni le numéro d'un bon lu) écrite seule dans une case de rang 3 ou plus, quand la 1re case de la rangée est
 * une date ; le montant HT doit être le DERNIER décimal des cases APRÈS la référence (jamais un numéro de bon ou de ligne pris pour le montant). Une seule rangée de tout le PDF ; sinon aucune.
 * Une référence en 2e case derrière autre chose qu'un numéro de ligne (« AB12 | réf », « 1234 | réf ») reste refusée, comme avant (tests 12c.19).
 */
function candidatesReferenceAilleurs(rs, entetes, l, bons) {
  const ht = nombreOuNull(l.montant_ht);
  const ref = norm(l.reference_fournisseur ?? '');
  if (ht === null || ht === 0 || ref.replace(/ /g, '').length < 5 || !/\d/.test(ref) || RE_DATE_CELLULE.test(ref)) return [];
  if ((Array.isArray(bons) ? bons : []).some((b) => b && compact(String(b.numero ?? '')) === compact(ref))) return [];
  const trouvees = rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n)) return false;
    const cellules = r.texte.split(' | ');
    if (!RE_DATE_CELLULE.test(cellules[0].trim())) return false;
    const k = cellules.findIndex((c, j) => j >= 2 && norm(c) === ref);
    if (k < 2) return false;
    const d = dernierDecimalSigne(cellules.slice(k + 1).join(' | '));
    return d !== null && egal(d, ht);   // le HT est le DERNIER décimal, après la référence
  });
  return trouvees.length === 1 ? trouvees : [];
}
// ── C2b, cause 7 : le cadre d'une ligne s'arrête au tableau des totaux et au mode de règlement écrits sur la même rangée. ──
const RE_MORCEAU_DE_TOTAUX = /^(?:total|net a payer|montant tva)\b/;
// Un morceau qui n'est QUE un mode de règlement (« Virement », « Traite », « LCR », « Virement/Traite »…) ; jamais « BOIS TRAITÉ », jamais « Taux 20 ».
const MOTS_DE_REGLEMENT = new Set(['virement', 'traite', 'lcr', 'cheque', 'prelevement', 'reglement', 'echeance']);
const MOTS_AUTOUR_DU_REGLEMENT = new Set(['mode', 'de', 'par', 'bancaire']);
const estUnModeDeReglement = (t) => { const w = norm(t).split(' ').filter(Boolean); return w.some((x) => MOTS_DE_REGLEMENT.has(x)) && w.every((x) => MOTS_DE_REGLEMENT.has(x) || MOTS_AUTOUR_DU_REGLEMENT.has(x)); };
/**
 * Le cadre d'une ligne posée sur la rangée `r` : celui de la rangée (`cadreDeRangee`), sauf deux coupes, chacune prouvée sur la rangée elle-même :
 * à droite, à partir du premier morceau APRÈS le dernier morceau qui porte le montant, s'il commence par « total », « net à payer » ou « montant TVA » (jamais une simple colonne « TVA 20 % ») ;
 * à gauche, tout ce qui précède le morceau qui porte la référence (ou le premier mot de la désignation), si l'un de ces morceaux n'est QU'un mode de règlement (« Virement », « Traite », « LCR »…). Montant ou début introuvable,
 * aucune coupe à faire, ou un morceau sans cadre : le cadre de la rangée, comme avant.
 */
function cadreDeLigne(r, l, imprime = null) {
  const entier = cadreDeRangee(r);
  if (!entier) return entier;
  const ms = r.morceaux;
  const montants = [nombreOuNull(l.montant_ht), imprime].filter((v) => v !== null && v !== 0);
  let fin = -1;
  ms.forEach((m, i) => { if (montants.some((v) => porteMontant(String(m.t ?? ''), v))) fin = i; });
  let a = 0, b = ms.length - 1;
  if (fin >= 0 && fin < ms.length - 1 && RE_MORCEAU_DE_TOTAUX.test(norm(ms[fin + 1].t))) b = fin;
  const ref = norm(l.reference_fournisseur ?? '');
  const mot = norm(l.designation ?? '').split(' ').find((w) => w.length >= 3);
  const debut = ms.findIndex((m) => (ref.length >= 3 && norm(m.t).includes(ref)) || (mot && ` ${norm(m.t)} `.includes(` ${mot} `)));
  if (debut > 0 && ms.slice(0, debut).some((m) => estUnModeDeReglement(String(m.t ?? '')))) a = debut;
  if ((a === 0 && b === ms.length - 1) || a > b || (fin >= 0 && fin < a)) return entier;
  const coupe = cadreDeRangee({ ...r, morceaux: ms.slice(a, b + 1) });
  return coupe ?? entier;
}

// ── Où O a le droit de travailler : le découpage du PDF doit être PROUVÉ, des deux côtés (début de la facture traitée, fin de son segment), sinon O est coupé. ──
const MOTS_QUI_COUPENT_UN_NUMERO = new Set(['du', 'le', 'date', 'page', 'client', 'montant', 'total', 'ttc', 'ht', 'n', 'no']);
const PREFIXE_FACTURE = /^(?:facture(?: d acompte| de situation| rectificative| proforma)?(?: n| no| numero)?|(?:n|no|numero) de facture)\b ?/;
/** Le numéro ENTIER écrit après le mot « facture » : tous les morceaux jusqu'à « du », « le », une date, un autre libellé ou la fin de la cellule. Rend le numéro collé (« fa2026001 »), ou null. */
function numeroApresLeMot(mots) {
  const gardes = [];
  for (let k = 0; k < mots.length; k += 1) {
    const m = mots[k];
    if (MOTS_QUI_COUPENT_UN_NUMERO.has(m)) break;
    if (/^\d{2}$/.test(m) && /^\d{2}$/.test(mots[k + 1] ?? '') && /^\d{4}$/.test(mots[k + 2] ?? '')) break;   // une date écrite « 05 11 2032 »
    gardes.push(m);
  }
  const numero = gardes.join('');
  return /\d/.test(numero) ? numero : null;
}
/**
 * Les rangées qui ouvrent un document : « Facture … », « N° de facture … », « Avoir … », « Relevé … », « Note de crédit … ».
 * [{ i, genre: 'facture' | 'autre', numero }] ; numero = le numéro entier lu (null s'il n'est pas reconnu). Une rangée « Facture » qui porte aussi un montant décimal est une ligne de récapitulatif : 'autre'.
 * « Facture N° | Date » avec la valeur sur la rangée suivante est lu.
 */
function ouverturesDeDocument(rs, voulu = '', { celluleSuivante = true, separateur = false, connus = new Set() } = {}) {
  const sortie = [];
  const etrangers = [];   // les rangées des numéros étrangers (pour borner le segment du cadre du numéro, voir `cadreDuNumero`)
  let etranger = false;
  const forme = (t) => t.replace(/\d/g, '9').replace(/[a-z]/g, 'a');
  rs.forEach((r, i) => {
    const cellules = r.texte.split(' | ').map((c) => c.trim());
    const c0 = norm(cellules[0]);
    // Un numéro écrit SEUL sur sa rangée, de la forme du numéro de la facture traitée (en-tête de page de certains fournisseurs) : s'il est celui de la facture, il l'ouvre ; s'il est DIFFÉRENT, on ne sait pas
    // ce que c'est (autre facture, numéro client, de bon, de téléphone) et O est coupé. Une date ou un numéro d'une autre forme n'ouvre rien et ne coupe rien.
    // `connus` : les numéros des autres factures du même fichier ; seul sur sa rangée, l'un d'eux est un numéro étranger quelle que soit sa forme (un avoir « AV-… » voisin d'une facture « 9000… »).
    if (cellules.length === 1 && voulu && compact(r.texte).length >= 6 && (forme(compact(r.texte)) === forme(voulu) || connus.has(compact(r.texte)))) {
      if (compact(r.texte) === voulu) sortie.push({ i, genre: 'facture', numero: voulu }); else { etranger = true; etrangers.push(i); }
      return;
    }
    // « Avoir de prix sur le transport » est une désignation, pas un avoir : seul « Avoir » seul, ou suivi de « n° », d'une date ou d'un mot portant un chiffre, ouvre un document.
    if (/^avoir\b/.test(c0) && c0 !== 'avoir' && !/^avoir(?: (?:n|no|numero)\b| du \d| \S*\d)/.test(c0)) return;
    if (/^(?:avoir|releve|note de credit|total releve)\b/.test(c0)) { sortie.push({ i, genre: 'autre', numero: null }); return; }
    if (!PREFIXE_FACTURE.test(c0)) return;
    if (cellulesDecimales(cellules.slice(1).join(' | ')).length) { sortie.push({ i, genre: 'autre', numero: null }); return; }
    let mots = c0.replace(PREFIXE_FACTURE, '').split(' ').filter(Boolean);
    if (!mots.length) mots = norm(cellules[1] ?? '').replace(/^(?:n|no|numero) ?/, '').split(' ').filter(Boolean);
    // « FACTURE | n° : | FA-001 » : la 2e cellule n'est que le mot « n° » ; le numéro est dans la 3e, seulement si c'est le numéro de la facture traitée (sinon, comme avant, la rangée d'après).
    // `separateur` (seulement pour reconnaître un en-tête répété, voir `enTeteRepete`) : « FACTURE | : | 900001 », la 2e cellule n'est qu'une ponctuation.
    if (!mots.length && ((celluleSuivante && /^(?:n|no|numero)$/.test(norm(cellules[1] ?? ''))) || (separateur && cellules[1] !== undefined && !norm(cellules[1])))) {
      const m3 = norm(cellules[2] ?? '').split(' ').filter(Boolean);
      if (m3.length && !MOTS_QUI_COUPENT_UN_NUMERO.has(m3[0]) && voulu && numeroApresLeMot(m3) === voulu) mots = m3;   // seulement LE numéro de cette facture : sinon, comme avant
    }
    if (!mots.length || MOTS_QUI_COUPENT_UN_NUMERO.has(mots[0])) mots = norm((rs[i + 1]?.texte ?? '').split(' | ')[0]).split(' ').filter(Boolean);
    sortie.push({ i, genre: 'facture', numero: numeroApresLeMot(mots) });
  });
  return { ouvertures: sortie, etranger, etrangers };
}
const RE_FIN_DE_FACTURE = /^(?:net a payer|total (?:ttc|t t c))\b/;
/**
 * { debut, fin } (indices de rangées, fin exclue) où O peut travailler, ou null (O coupé). Jamais « tout le PDF » : la zone commence à la PREMIÈRE ouverture de la facture traitée et finit à la première rangée
 * « net à payer » / « total TTC » (un bon de livraison valorisé joint, un devis ou un avoir avant la facture ne fournissent jamais de cadre à O).
 * - Des ouvertures, toutes de la facture traitée (numéro identique, comparé en entier) : UN seul document ; la zone va de la première ouverture à la fin de facture.
 * - Des ouvertures d'autres documents : le segment de la facture traitée, de son en-tête jusqu'à la prochaine ouverture d'un autre document, ou la fin de facture. Il faut UN seul segment.
 * Numéro de la facture absent, en-tête non reconnu, numéro trouvé plusieurs fois, numéro seul différent de même forme : null.
 * `etrangersBornent` (cadre du NUMÉRO seulement, jamais O) : un numéro étranger seul sur sa rangée (l'en-tête de page d'une AUTRE facture du même PDF) ne coupe plus tout, il BORNE le segment comme l'ouverture
 * d'un autre document. Les mêmes preuves restent exigées : un en-tête reconnu de CETTE facture, et un seul bloc (jamais deux endroits séparés par un autre document ou par un numéro étranger).
 */
function perimetreDeO(rs, numero, { etrangersBornent = false, autres = [], ancien = false, relire = false } = {}) {
  const voulu = compact(String(numero ?? ''));
  if (!voulu) return null;
  const connus = new Set((Array.isArray(autres) && !ancien ? autres : []).map((x) => compact(String(x ?? ''))).filter((x) => x && x !== voulu));
  const brut = ouverturesDeDocument(rs, voulu, { celluleSuivante: !ancien, connus });
  // `relire` (C2a, cadre du NUMÉRO seulement, voie `cadreDuNumeroRelu`) : les ouvertures relues par `ouverturesPourLeNumero` ; la zone des lignes (O) ne passe jamais par ici.
  const lu = etrangersBornent && relire ? relirePourLeNumero(rs, voulu, brut) : brut;
  const { etranger } = lu;
  // `autres` (21/12) : les numéros des AUTRES factures rangées dans le même fichier. Un numéro étranger seul sur sa rangée qui est l'un d'eux BORNE le segment (l'en-tête de page de la facture voisine) ;
  // un seul numéro étranger inconnu coupe tout, comme avant.
  const inconnu = lu.etrangers.some((i) => !connus.has(compact(rs[i].texte)));
  if ((etranger && inconnu && !etrangersBornent) || !lu.ouvertures.length) return null;
  const ouvertures = etranger ? [...lu.ouvertures, ...lu.etrangers.map((i) => ({ i, genre: 'autre', numero: null }))].sort((a, b) => a.i - b.i) : lu.ouvertures;
  const estMienne = (o) => o.genre === 'facture' && o.numero === voulu;
  // Cadre du numéro : une page qui porte aussi un numéro étranger ou l'ouverture d'un autre document est un relevé ou une liste, jamais « la page de cette facture ». Ce qui y est écrit ne compte pas comme
  // un en-tête de cette facture (sinon, numéro cité en DERNIER sur le relevé : un seul bloc avec la vraie page, et le cadre irait sur le relevé). Rien d'autre que ces pages : aucun cadre.
  const pagesMelees = etrangersBornent ? new Set(ouvertures.filter((o) => !estMienne(o)).map((o) => rs[o.i].page)) : new Set();
  const miennes = ouvertures.filter((o) => estMienne(o) && !pagesMelees.has(rs[o.i].page));
  if (!miennes.length) return null;
  const debut = miennes[0].i;
  const total = rs.findIndex((r, i) => i > debut && RE_FIN_DE_FACTURE.test(r.n));
  let fin = total === -1 ? rs.length : total;
  let finDocument = rs.length;   // CAD : la fin du DOCUMENT (ses totaux compris), pour la date et les totaux seulement
  if (miennes.length !== ouvertures.length) {
    let blocs = 0;
    ouvertures.forEach((o, k) => { if (miennes.includes(o) && !(k > 0 && miennes.includes(ouvertures[k - 1]))) blocs += 1; });
    if (blocs !== 1) return null;
    const derniere = miennes[miennes.length - 1].i;
    const suivante = ouvertures.find((o) => o.i > derniere && !miennes.includes(o))?.i ?? rs.length;
    fin = Math.min(fin, suivante);
    finDocument = suivante;
  }
  return { debut, fin, finDocument };
}

// ── Le cadre du NUMÉRO DE LA FACTURE (nature « facture », 20/12/2026) : un seul par facture, serré sur le numéro lui-même, jamais deviné. ──
// Une rangée est « proche d'un mot » si elle (ou celle du dessus : « Facture N° | Date » puis la valeur dessous) porte « facture », « avoir » ou « n° ».
const RE_PRES_DU_NUMERO = /(?:^| )(?:facture|avoir|n|no|numero)(?: |$)/;
const RE_TITRE_AU_DESSUS = /(?:^| )(?:facture|avoir)(?: |$)/;
const RE_N_COLLE = /^n(?:[°º˚]|o(?=\d))\.?:?/i;   // « N°FA123 », « No123 » : le « n° » collé au numéro ne fait pas partie du numéro
const RE_NUMERO_COURT = /^\d{1,4}$/;                // un numéro de 1 à 4 chiffres seulement : jamais entouré sans un mot « facture / avoir / n° » à côté
const SUITE_MAX = 6;                               // un numéro écrit en morceaux (« FA 2032 001 ») : six mots au plus
const OU_EST_ECRIT = Symbol('ou_est_ecrit');
/** Raison nommée (C2a, cause 8) : le numéro rangé est écrit à côté de « client », « bon » ou « commande ». Rendue par `repererFacture` dans `diagnostic.numero`, jamais un texte libre. */
export const NUMERO_A_VERIFIER = 'numero_a_verifier';
// Le mot qui précède un numéro et qui dit que ce N'EST PAS le numéro de la facture ; et les petits mots qu'on saute pour le trouver (« N° de client : », « Référence client »).
const MOTS_AUTRE_NUMERO = new Set(['client', 'bon', 'commande', 'cde', 'livraison', 'bl']);
const MOTS_DE_LIAISON = new Set(['n', 'no', 'numero', 'de', 'du', 'd', 'la', 'le', 'votre', 'vos', 'ref', 'reference', 'references']);
/**
 * C2a, cause 8 (22/12/2026) : un numéro de client ou de bon rangé en base À LA PLACE du numéro de la facture se retrouve dans le PDF, et le cadre s'y posait sans regarder le mot écrit à côté.
 * Vrai si le mot voisin immédiat du numéro (le dernier mot avec des lettres écrit avant lui sur sa rangée, en sautant « n° », « de », « référence »…, sans passer un mot qui porte un chiffre)
 * est « client », « bon », « commande », « cde », « livraison » ou « bl », et que le libellé du numéro (même morceau) ne dit ni « facture » ni « avoir » ; sinon : une case d'en-tête juste
 * au-dessus (`casesAuDessus`) porte l'un de ces mots, et ni elle, ni sa voisine de gauche ne disent « facture », « avoir » ou « numéro » seul.
 * Le code ne devine jamais le bon numéro : il refuse le cadre (aucun cadre), et la facture est comptée « numéro à vérifier ».
 */
function numeroAVerifier(rs, cadre) {
  const ou = cadre?.[OU_EST_ECRIT];
  if (!ou) return false;
  const mots = motsDeRangee(ou.r);
  // Le libellé du numéro : les mots écrits avant lui dans le même morceau (« Facture client n° … »). « facture » ou « avoir » dans ce libellé : jamais de refus.
  const libelle = mots.filter((m, k) => k < ou.mot && m.k === mots[ou.mot]?.k).map((m) => norm(m.brut)).join(' ');
  if (/(?:^| )(?:facture|avoir)(?: |$)/.test(libelle)) return false;
  for (let k = ou.mot - 1; k >= 0; k -= 1) {
    // Un mot qui porte un chiffre arrête la remontée : c'est une autre valeur (« Commande : 4500123 | FA-INV-0001 »), le libellé trouvé plus à gauche n'est pas celui du numéro ;
    // on regarde alors seulement la case d'en-tête au-dessus (tableau « Date | Client | Facture »).
    if (/\d/.test(mots[k].brut)) break;
    const avant = norm(mots[k].brut).split(' ').filter((w) => /[a-z]/.test(w)).reverse();
    for (const w of avant) {
      if (MOTS_DE_LIAISON.has(w)) continue;
      return MOTS_AUTRE_NUMERO.has(w);
    }
  }
  const i = rs.indexOf(ou.r);
  if (i < 1) return false;
  // Refusé seulement si c'est clair : une case au-dessus du numéro dit « client », « bon » ou « commande » ; aucune case au-dessus ne dit « facture » ou « avoir » ; et la rangée d'en-tête n'a
  // pas de colonne « Numéro » (ou « N° ») tout court : une valeur longue déborde souvent sous la case voisine (« Date | Numéro | Client » au-dessus d'un numéro de facture ne le refuse pas).
  const { dessus, voisine } = casesAuDessus(rs, i, cadre);
  const autre = dessus.some((c) => c.split(' ').some((w) => MOTS_AUTRE_NUMERO.has(w)));
  const numeroSeul = (c) => /^(?:n|no|numero)$/.test(c);
  const facture = dessus.some((c) => /(?:^| )(?:facture|avoir)(?: |$)/.test(c) || numeroSeul(c)) || numeroSeul(voisine);
  return autre && !facture;
}
/**
 * Les cases d'en-tête d'un numéro écrit sur la rangée `i`, lues sur la rangée du dessus ; si cette rangée n'a aucun morceau au-dessus du numéro, sur celle d'encore au-dessus (un en-tête écrit
 * sur deux rangées : « N° bon » puis « Livraison »). Rend { dessus, voisine } : le texte des morceaux qui recouvrent, en largeur, le cadre `cadre`, et celui du morceau juste à gauche du
 * premier d'entre eux (une valeur longue déborde sous la case voisine de droite : « Numéro | Client » au-dessus d'un numéro de facture). Même page ; vides s'il n'y en a pas.
 */
function casesAuDessus(rs, i, cadre) {
  for (const k of [i - 1, i - 2]) {
    const r = rs[k];
    if (!r || r.page !== rs[i].page) break;
    const avecCadre = r.morceaux.filter((m) => m.cadre).sort((a, b) => a.cadre.x - b.cadre.x);
    const premier = avecCadre.findIndex((m) => m.cadre.x < cadre.x + cadre.largeur && m.cadre.x + m.cadre.l > cadre.x);
    if (premier < 0) continue;
    const dessus = avecCadre.filter((m) => m.cadre.x < cadre.x + cadre.largeur && m.cadre.x + m.cadre.l > cadre.x).map((m) => norm(m.t));
    return { dessus, voisine: premier > 0 ? norm(avecCadre[premier - 1].t) : '' };
  }
  return { dessus: [], voisine: '' };
}
/** Les mots d'une rangée, chacun avec son morceau et sa place dans le morceau (pour un cadre serré). */
function motsDeRangee(r) {
  const sortie = [];
  r.morceaux.forEach((m, k) => {
    const t = String(m.t ?? '');
    for (const x of t.matchAll(/\S+/g)) sortie.push({ k, debut: x.index, fin: x.index + x[0].length, brut: x[0], longueur: t.length });
  });
  return sortie;
}
// C2a, cause 6 (22/12/2026) : le cadre du numéro était placé au prorata du NOMBRE de caractères du morceau, alors qu'un « 1 » est bien plus étroit qu'un « M » : quand le numéro est au milieu d'un
// morceau plus long, le cadre glissait d'un ou deux caractères. Le PDF ne donne que la largeur du morceau entier (`w`) ; la part de chaque caractère se lit dans une table de largeurs, celle de la
// police Helvetica (mêmes largeurs que Arial, polices très courantes sur les factures ; une autre police reste mieux placée qu'avec l'ancien calcul, sans garantie), en millièmes de la taille du texte. Un caractère hors de la table : la largeur d'un chiffre.
const LARGEURS = (() => {
  const t = new Map();
  const groupes = [[' !,./:;I[\\]ft', 278], ['"', 355], ['#$0123456789?L_abdeghnopqu€', 556], ['%', 889], ['&ABEKPSVXY', 667], ['\'', 191], ['()-`r', 333], ['*', 389], ['+<=>~', 584],
    ['@', 1015], ['CDHNRUw', 722], ['FTZ', 611], ['GOQ', 778], ['J', 500], ['Mm', 833], ['W', 944], ['^', 469], ['cksvxyz', 500], ['ijl', 222], ['{}', 334], ['|', 260], ['°', 400]];
  for (const [lettres, l] of groupes) for (const ch of lettres) t.set(ch, l);
  return t;
})();
const largeurCaractere = (ch) => LARGEURS.get(ch) ?? LARGEURS.get(ch.normalize('NFD')[0]) ?? 556;
/** La part (0 à 1) de la largeur du texte `t` qui précède le caractère d'indice `i`, d'après la table des largeurs. */
function partAvant(t, i) {
  let avant = 0, total = 0;
  [...t].forEach((ch, k) => { const l = largeurCaractere(ch); total += l; if (k < i) avant += l; });
  return total > 0 ? avant / total : i / Math.max(1, t.length);
}
/**
 * Le bord gauche et le bord droit de quelques caractères d'un morceau, en fractions de la page. Le cadre d'un morceau a une marge de 0,12 fois la hauteur du texte de chaque côté
 * (`cadreDuMorceau`, pdf-positions.js) : le texte occupe donc [x + marge, x + l - marge] ; le numéro y est placé selon la largeur de ses caractères, puis reçoit la même marge.
 * Sans largeur ni hauteur lues (`w`, `h`), ou sur une page tournée : la règle d'avant (prorata du nombre de caractères).
 */
function bordsDansLeMorceau(morceau, debut, fin, longueur) {
  const c = morceau.cadre;
  const t = String(morceau.t ?? '');
  const w = Number(morceau.w), h = Number(morceau.h);
  if (t.length !== longueur || !(w > 0) || !(h > 0) || (morceau.dir && morceau.dir !== 'gd')) return [c.x + (c.l * debut) / longueur, c.x + (c.l * fin) / longueur];
  const marge = (c.l * 0.12 * h) / (w + 0.24 * h);   // la marge de `cadreDuMorceau`, en fraction de la page
  const x0 = c.x + marge, texte = c.l - 2 * marge;
  if (!(texte > 0)) return [c.x + (c.l * debut) / longueur, c.x + (c.l * fin) / longueur];
  return [x0 + texte * partAvant(t, debut) - marge, x0 + texte * partAvant(t, fin) + marge];
}
/** Le cadre de quelques mots d'une rangée : dans chaque morceau, la place de leurs caractères selon leur largeur (`bordsDansLeMorceau`). Un morceau sans cadre : aucun cadre. */
function cadreDeMots(r, mots) {
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  for (const m of mots) {
    const c = r.morceaux[m.k]?.cadre;
    if (!c || ![c.x, c.y, c.l, c.h].every(Number.isFinite) || !(m.longueur > 0)) return null;
    const [g, d] = bordsDansLeMorceau(r.morceaux[m.k], m.debut, m.fin, m.longueur);
    x1 = Math.min(x1, g); x2 = Math.max(x2, d);
    y1 = Math.min(y1, c.y); y2 = Math.max(y2, c.y + c.h);
  }
  const x = arrondi(Math.max(0, x1)), y = arrondi(Math.max(0, y1));
  const largeur = arrondi(Math.min(x2, 1) - x), hauteur = arrondi(Math.min(y2, 1) - y);
  if (!(largeur > 0) || !(hauteur > 0) || x > 1 || y > 1) return null;
  return { page: r.page, x, y, largeur: Math.min(largeur, arrondi(1 - x)), hauteur: Math.min(hauteur, arrondi(1 - y)) };
}
/**
 * Les endroits d'une rangée où le numéro est écrit EN ENTIER (comparé sans espaces, sans ponctuation ni casse) : un mot entier, ou des mots qui se suivent (« FA 2032 001 »).
 * Jamais un morceau d'un nombre plus long : « FA123 » n'est pas dans « FA1234 » ni dans « FA123-45 » ; des mots qui se suivent ne sont pris que si le mot d'avant et le mot d'après,
 * dans la même cellule, ne portent aucun chiffre (un numéro de téléphone ou une date ne donne jamais de cadre).
 */
function occurrencesDuNumero(r, voulu) {
  const mots = motsDeRangee(r);
  const sortie = [];
  const chiffre = (m) => Boolean(m) && /\d/.test(m.brut);
  for (let i = 0; i < mots.length; i += 1) {
    const colle = RE_N_COLLE.exec(mots[i].brut)?.[0].length ?? 0;
    const departs = [mots[i], ...(colle ? [{ ...mots[i], debut: mots[i].debut + colle, brut: mots[i].brut.slice(colle) }] : [])];
    let trouve = false;
    for (const premier of departs) {
      if (trouve) break;   // le mot tel qu'écrit a suffi : la forme sans « n° » n'est pas essayée
      if (!compact(premier.brut)) continue;   // un départ sans lettre ni chiffre (« : », « n° » ôté) : le cadre ne commence jamais avant le numéro
      let lu = '';
      for (let j = i; j < mots.length && j < i + SUITE_MAX; j += 1) {
        lu += compact(j === i ? premier.brut : mots[j].brut);
        if (!voulu.startsWith(lu)) break;
        if (lu !== voulu) continue;
        const avant = mots[i - 1]?.k === mots[i].k ? mots[i - 1] : null, apres = mots[j + 1]?.k === mots[j].k ? mots[j + 1] : null;
        if (j > i && (chiffre(avant) || chiffre(apres))) break;
        const cadre = cadreDeMots(r, [premier, ...mots.slice(i + 1, j + 1)]);
        // La rangée et le premier mot du numéro, gardés HORS du cadre (propriétés non énumérables : jamais recopiées dans un repère) pour la garde du mot voisin (`numeroAVerifier`).
        if (cadre) { Object.defineProperties(cadre, { [OU_EST_ECRIT]: { value: { r, mot: i } } }); sortie.push(cadre); trouve = true; }
        break;
      }
    }
  }
  return sortie;
}
/**
 * C2a, cause 5 (22/12/2026), pour le cadre du NUMÉRO seulement (jamais la zone des lignes) : le code croyait voir plusieurs documents là où il n'y en a qu'un. Trois relectures des ouvertures,
 * chacune réparant une cause dite en une phrase :
 * 1. Une rangée qui ouvre une facture et qui porte ELLE-MÊME le numéro entier de cette facture (ou dont le numéro est lu sur la rangée d'après, qui le porte en entier) est une ouverture de
 *    CETTE facture, quand le numéro lu n'est qu'un morceau du sien (« FA-INV | | 0503 » coupé en cellules), qu'aucun numéro n'est lu (« Facture N° | : | … »), ou que le mot qui le précède y
 *    est resté collé (« numéro de facture 2030… ») ; un AUTRE numéro complet lu sur cette rangée reste un autre document.
 * 2. Une rangée « Facture … » qui ne porte AUCUN numéro (« Facture d'honoraires », « FACTURE » seul, « Facture payable … ») ne compte pas comme un autre document quand cette facture est
 *    ouverte, avec son numéro, sur la MÊME page : seul un autre numéro prouve un autre document. Sur une autre page, elle compte toujours (le titre d'un duplicata, d'une autre facture sans numéro lisible).
 */
// 3. Une date écrite SEULE sur sa rangée (« 12 - 03 - 2031 », « 05/11/2032 », jour 1 à 31, mois 1 à 12) n'est pas un numéro étranger, même quand ses chiffres ont la forme du numéro de la facture.
const RE_DATE_SEULE = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(?:\d{2}|\d{4})$/;
const estDateSeule = (t) => { const m = RE_DATE_SEULE.exec(String(t ?? '').trim()); return Boolean(m) && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12; };
/** Les trois relectures ci-dessus appliquées à la lecture des ouvertures (`ouverturesDeDocument`) : { ouvertures, etranger, etrangers }. */
function relirePourLeNumero(rs, voulu, lu) {
  const etrangers = lu.etrangers.filter((i) => !estDateSeule(rs[i].texte));
  return { ...lu, ouvertures: ouverturesPourLeNumero(rs, voulu, lu.ouvertures), etrangers, etranger: etrangers.length > 0 };
}
function ouverturesPourLeNumero(rs, voulu, ouvertures) {
  const porte = (i) => Boolean(rs[i]) && occurrencesDuNumero(rs[i], voulu).length > 0;
  // Le morceau d'où vient le numéro lu (un début du nôtre) doit faire partie de l'occurrence trouvée : il la recouvre en largeur (jamais un autre morceau de la rangée).
  const morceauDansOccurrence = (i, lu) => {
    const occ = occurrencesDuNumero(rs[i], voulu);
    return rs[i].morceaux.some((m) => m.cadre && compact(m.t).includes(lu)
      && occ.some((c) => m.cadre.x < c.x + c.largeur && m.cadre.x + m.cadre.l > c.x));
  };
  const relues = ouvertures.map((o) => {
    if (o.genre !== 'facture' || o.numero === voulu) return o;
    if (o.numero === null && porte(o.i)) return { ...o, numero: voulu };
    if (o.numero !== null && voulu.startsWith(o.numero) && morceauDansOccurrence(o.i, o.numero)) return { ...o, numero: voulu };
    if (o.numero !== null && o.numero.endsWith(voulu) && rs[o.i + 1]?.page === rs[o.i].page && porte(o.i + 1)) return { ...o, numero: voulu };
    return o;
  });
  const ouvertes = new Set(relues.filter((o) => o.genre === 'facture' && o.numero === voulu).map((o) => rs[o.i].page));
  return relues.filter((o) => !(o.genre === 'facture' && o.numero === null && ouvertes.has(rs[o.i].page)));
}
/**
 * Le cadre du numéro de la facture, ou null. Cherché dans le segment PROUVÉ de cette facture (`perimetreDeO` : de son en-tête à son « net à payer », ou à l'ouverture du document suivant).
 * Écrit plusieurs fois : la première page de CETTE facture, de préférence près d'un mot « facture », « avoir » ou « n° », puis l'occurrence la plus haute.
 * Un PDF de plusieurs factures (un relevé en première page, puis chaque facture avec son numéro seul en tête de page) : le segment de cette facture va de SON en-tête jusqu'au numéro de la facture suivante ;
 * le numéro écrit sur le relevé (hors du segment) n'est jamais entouré.
 * Segment non prouvé : aucun cadre dès que le PDF montre plusieurs documents (numéro étranger, relevé, plusieurs en-têtes, en-tête de cette facture à plusieurs endroits) ; sinon le PDF est tenu pour
 * une seule facture, et le numéro ne doit être écrit que sur UNE page (sur deux pages sans découpage prouvé, rien ne dit laquelle est la sienne).
 */
function cadreDuNumero(rs, numero, diagnostic = null) {
  const voulu = compact(String(numero ?? ''));
  if (voulu.length < 3 || !/\d/.test(voulu)) return null;
  const cadre = cadreDuNumeroDansSaZone(rs, voulu, numero) ?? enTeteRepete(rs, voulu) ?? titreSurTroisRangees(rs, voulu) ?? cadreDuNumeroRelu(rs, voulu, numero);
  // Garde du mot voisin (C2a, cause 8), sur le cadre de TOUTES les voies : refusé, la raison est nommée pour le rapport de l'essai.
  let refuse = false;
  try { refuse = Boolean(cadre) && numeroAVerifier(rs, cadre); } catch { refuse = false; /* la garde a planté : le cadre est GARDÉ (comme avant la garde) */ }
  if (refuse) { try { if (diagnostic && typeof diagnostic === 'object') diagnostic.numero = NUMERO_A_VERIFIER; } catch { /* objet figé : la raison n'est pas notée, le cadre reste refusé */ } return null; }
  return cadre;
}
/**
 * QUATRIÈME voie (C2a, cause 5, 22/12/2026), essayée seulement quand les trois autres ne rendent rien : elle ne peut donc ni retirer ni déplacer un cadre. Les deux mêmes recherches (zone
 * prouvée, puis en-tête répété), avec les ouvertures relues par `ouverturesPourLeNumero`. Garde en plus : le cadre doit être sur la PREMIÈRE page du PDF où le numéro est écrit (un numéro
 * écrit aussi sur une page d'avant, un relevé ou un récapitulatif, laisse un doute sur la page de la facture : aucun cadre), et aucun autre numéro de même forme seul dans le PDF.
 */
function cadreDuNumeroRelu(rs, voulu, numero) {
  const cadre = cadreDuNumeroDansSaZone(rs, voulu, numero, true) ?? enTeteRepete(rs, voulu, true);
  if (!cadre) return null;
  // Un autre numéro de même forme écrit seul dans le PDF (après relecture : une date seule n'en est pas un) : la voie relue s'abstient, quelle que soit la page (prudence ; mesuré : 2 cadres de moins sur les vraies factures).
  if (relirePourLeNumero(rs, voulu, ouverturesDeDocument(rs, voulu)).etranger) return null;
  const premiere = rs.find((r) => occurrencesDuNumero(r, voulu).length > 0)?.page;
  return cadre.page === premiere ? cadre : null;
}
/**
 * TROISIÈME voie (22/12/2026), essayée seulement quand les deux autres ne rendent rien ; elle ne peut donc ni retirer ni déplacer un cadre : le titre imprimé sur TROIS rangées en tête de chaque page.
 * Une rangée faite d'UNE seule cellule « FACTURE » ou « AVOIR » ; juste dessous, une rangée d'intitulés dont une cellule est exactement « Numéro » ; juste dessous, une rangée de valeurs dont la cellule
 * de même rang est le numéro de la facture, en entier. Elle fait sa propre preuve, sans lire le garde-fou des numéros étrangers : CHAQUE page du PDF porte ce titre, une seule fois, avec CE numéro,
 * à la même hauteur (à 1 % de la page près). Une page sans ce titre, avec deux titres, ou avec un autre numéro sous « Numéro » : aucun cadre. Le cadre rendu : celui de la première page.
 */
function titreSurTroisRangees(rs, voulu) {
  const parPage = new Map();
  for (let i = 0; i < rs.length; i += 1) {
    if (!parPage.has(rs[i].page)) parPage.set(rs[i].page, []);
    if (rs[i].texte.includes(' | ') || !/^(?:facture|avoir)$/.test(rs[i].n)) continue;
    const intitules = rs[i + 1], valeurs = rs[i + 2];
    if (!intitules || !valeurs || intitules.page !== rs[i].page || valeurs.page !== rs[i].page) continue;
    const rang = intitules.texte.split(' | ').map((c) => norm(c)).indexOf('numero');
    if (rang < 0 || intitules.texte.split(' | ').filter((c) => norm(c) === 'numero').length !== 1) continue;
    // Ce titre est celui d'un document : son numéro (la cellule sous « Numéro ») est gardé même s'il n'est pas celui de la facture, pour que la page compte comme « un autre numéro ».
    const cellule = valeurs.texte.split(' | ')[rang] ?? '';
    const occurrences = compact(cellule) === voulu ? occurrencesDuNumero(valeurs, voulu) : [];
    parPage.get(rs[i].page).push(occurrences.length === 1 ? occurrences[0] : null);
  }
  const pages = [...parPage.keys()];
  // Toutes les pages, de la première à la dernière sans trou, chacune avec UN titre qui porte CE numéro.
  if (!pages.length || pages.some((p, k) => p !== k + 1)) return null;
  const cadres = [];
  for (const titres of parPage.values()) {
    if (titres.length !== 1 || !titres[0]) return null;
    cadres.push(titres[0]);
  }
  if (cadres.some((c) => Math.abs(c.y - cadres[0].y) > 0.01)) return null;
  return cadres[0];
}
/**
 * Numéro écrit dans l'en-tête de CHAQUE page (21/12/2026) : « Date | N° client | FACTURE » puis, dessous, la valeur. Sans mot « facture » devant le numéro, rien ne prouve le segment, et le numéro est sur
 * plusieurs pages : la règle d'avant ne pose aucun cadre. C'est un en-tête répété (et non plusieurs documents) seulement si : aucun numéro étranger ni autre document reconnu dans le PDF, au moins deux
 * occurrences, UNE par page, toutes à la même hauteur (à 1 % de la page près), chacune sous une rangée qui porte le mot « facture » ou « avoir » (une rangée qui ouvre cette facture, comme un coupon
 * « FACTURE : numéro », peut aussi le porter : elle n'en fait pas partie). Alors : la première page. Sinon : aucun cadre.
 */
function enTeteRepete(rs, voulu, relire = false) {
  const brut = ouverturesDeDocument(rs, voulu, { separateur: true });
  const { etranger, ouvertures } = relire ? relirePourLeNumero(rs, voulu, brut) : brut;
  if (etranger || ouvertures.some((o) => !(o.genre === 'facture' && o.numero === voulu))) return null;
  // Une rangée qui ouvre CETTE facture (« FACTURE : 900001 », un coupon en bas de page) peut aussi porter le numéro : elle confirme le numéro, elle ne compte pas dans l'en-tête.
  const ouvreLaFacture = new Set(ouvertures.map((o) => o.i));
  const entetes = [];
  for (let i = 0; i < rs.length; i += 1) {
    const sous = i > 0 && rs[i - 1].page === rs[i].page && RE_TITRE_AU_DESSUS.test(rs[i - 1].n);
    for (const cadre of occurrencesDuNumero(rs[i], voulu)) {
      if (ouvreLaFacture.has(i)) continue;
      if (!sous) return null;
      entetes.push(cadre);
    }
  }
  if (entetes.length < 2 || new Set(entetes.map((c) => c.page)).size !== entetes.length) return null;
  if (entetes.some((c) => Math.abs(c.y - entetes[0].y) > 0.01)) return null;
  return entetes.reduce((a, c) => (c.page < a.page ? c : a));
}
/** La recherche d'avant (segment prouvé, ou PDF tenu pour une seule facture et numéro sur une seule page). */
function cadreDuNumeroDansSaZone(rs, voulu, numero, relire = false) {
  const zone = perimetreDeO(rs, numero, { etrangersBornent: true, relire });
  let debut = 0, fin = rs.length;
  if (zone) ({ debut, fin } = zone);
  else {
    const brut = ouverturesDeDocument(rs, voulu);
    const { etranger, ouvertures } = relire ? relirePourLeNumero(rs, voulu, brut) : brut;
    if (etranger || ouvertures.length > 1 || ouvertures.some((o) => (o.genre === 'facture' && o.numero === voulu) || /^(?:releve|total releve)\b/.test(rs[o.i].n))) return null;
  }
  const trouves = [];
  for (let i = debut; i < fin; i += 1) {
    const pres = RE_PRES_DU_NUMERO.test(rs[i].n) || (i > 0 && rs[i - 1].page === rs[i].page && RE_TITRE_AU_DESSUS.test(rs[i - 1].n));
    for (const cadre of occurrencesDuNumero(rs[i], voulu)) trouves.push({ cadre, pres });
  }
  // Un numéro court, tout en chiffres (1 à 4 chiffres : « 1234 ») est aussi une quantité, un code postal tronqué, une année : seule une occurrence écrite près de « facture », « avoir » ou « n° » compte.
  const gardes = RE_NUMERO_COURT.test(voulu) ? trouves.filter((t) => t.pres) : trouves;
  if (!gardes.length) return null;
  if (!zone && new Set(gardes.map((t) => t.cadre.page)).size !== 1) return null;
  const page = Math.min(...gardes.map((t) => t.cadre.page));
  const ici = gardes.filter((t) => t.cadre.page === page);
  const choix = ici.some((t) => t.pres) ? ici.filter((t) => t.pres) : ici;
  choix.sort((a, b) => a.cadre.y - b.cadre.y || a.cadre.x - b.cadre.x);
  return choix[0].cadre;
}

// ── CAD (22/12/2026) : les cadres de la DATE et des TOTAUX de la facture (natures « date », « total_ht », « total_tva », « total_ttc », migration 154). ──
// Même règle d'or que le numéro : UN cadre, serré sur la valeur LUE (celle de l'extraction, jamais une correction), ou RIEN, avec une raison nommée. Code commun : aucun cas propre à un fournisseur.
/** Les natures de ces cadres, dans l'ordre où ils sont rendus (le numéro, « facture », vient après). LA liste du code : les autres fichiers la reprennent. */
export const NATURES_CHAMPS = Object.freeze(['date', 'total_ht', 'total_tva', 'total_ttc']);
/** Les raisons nommées d'un champ d'en-tête sans cadre (liste fermée), rendues dans `diagnostic.entete`. Jamais un texte lu sur la facture. */
export const RAISONS_ENTETE = Object.freeze(['non_trouve', 'ambigu', 'voisin_a_verifier', 'valeur_absente']);
const MOIS = ['janv(?:ier)?', 'f[ée]\u0301?v(?:r(?:ier)?)?', 'mars?', 'avr(?:il)?', 'mai', 'juin', 'juil(?:let)?', 'ao[uû]\u0302?t', 'sept?(?:embre)?', 'oct(?:obre)?', 'nov(?:embre)?', 'd[ée]\u0301?c(?:embre)?'];
const RE_DATE_CHIFFRES = /(?<![\d/.-])(\d{1,2})\s?([/.-])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})(?!\d|[/.-]\d)/g;
const RE_DATE_ISO = /(?<![\d/.-])(\d{4})-(\d{2})-(\d{2})(?!\d|-\d)/g;
const RE_DATE_LETTRES = new RegExp(`(?<![\\d.,/-])(\\d{1,2})(?:er)?[\\s.-]*(?:${MOIS.map((m) => `(${m})`).join('|')})[\\s.-]*(\\d{4}|\\d{2})(?!\\d)`, 'gi');
/** Toutes les dates écrites dans un texte : [{ debut, fin, j, m, a }] (a : année sur 4 chiffres), dans l'ordre du texte. */
function datesDuTexte(t) {
  const sortie = [];
  const garder = (x, j, m, a) => { if (m >= 1 && m <= 12 && j >= 1 && j <= 31) sortie.push({ debut: x.index, fin: x.index + x[0].length, j, m, a: a < 100 ? 2000 + a : a }); };
  for (const x of t.matchAll(RE_DATE_CHIFFRES)) garder(x, +x[1], +x[3], +x[4]);
  for (const x of t.matchAll(RE_DATE_ISO)) garder(x, +x[3], +x[2], +x[1]);
  for (const x of t.matchAll(RE_DATE_LETTRES)) garder(x, +x[1], x.slice(2, 14).findIndex((v) => v !== undefined) + 1, +x[14]);
  return sortie.sort((a, b) => a.debut - b.debut);
}
/** Les dates d'une rangée : dans un morceau, ou écrites en lettres sur plusieurs morceaux qui se suivent (« 12 | décembre | 2026 »). [{ mots (pour `cadreDeMots`), k, debut, j, m, a }] */
function datesDeRangee(r) {
  const textes = r.morceaux.map((x) => String(x.t ?? ''));
  const sortie = textes.flatMap((t, k) => datesDuTexte(t).map((d) => ({ ...d, k, mots: [{ k, debut: d.debut, fin: d.fin, longueur: t.length }] })));
  textes.forEach((t, k) => {
    if (!/^\s*\d{1,2}(?:er)?\s*$/i.test(t) || k + 2 >= textes.length || !/^[\s\p{L}\p{M}.]+$/u.test(textes[k + 1]) || !/^\s*\d{4}\s*$/.test(textes[k + 2])) return;
    const [d] = datesDuTexte(`${t.trim()} ${textes[k + 1].trim()} ${textes[k + 2].trim()}`);
    if (d) sortie.push({ ...d, k, debut: 0, mots: [k, k + 1, k + 2].map((i) => ({ k: i, debut: 0, fin: textes[i].length, longueur: textes[i].length })) });
  });
  return sortie;
}
// Une date qui n'est PAS celle de la facture : le mot écrit à côté le dit.
const RE_AUTRE_DATE = /\b(?:echeances?|livraisons?|livree?s?|commandes?|cde|reglements?|regler|paiements?|payer|payable|virement|prelevement|expedition|bons?|bl|depart|debut|fin|periode)\b/;
const RE_EST_FACTURE = /\b(?:facture|avoir|facturation)\b/;
const RE_TETE_DE_TABLEAU = /\b(?:designation|libelle|quantite|qte|prix|article|unite)\b/;
/**
 * Le voisin d'une date : 'bon' (l'intitulé dit que c'est la date de la facture : « Date », « Date de facture », « Facture … du »), 'autre' (échéance, livraison, commande, règlement, bon…), ou
 * 'aucun' (rien ne le dit). L'intitulé : le texte écrit juste avant la date (même morceau, sinon le morceau de gauche), à partir de la date d'avant s'il y en a une ; à défaut, la case juste au-dessus.
 */
function voisinDeLaDate(rs, i, d, toutes, cadre) {
  const r = rs[i];
  const avantElle = toutes.filter((x) => x.k < d.k || (x.k === d.k && x.debut < d.debut)).at(-1) ?? null;
  // Les morceaux de gauche, du plus proche au plus lointain, jusqu'à la date d'avant (exclue).
  const gauche = [];
  for (let k = d.k; k >= 0; k -= 1) {
    const borne = avantElle && avantElle.mots.at(-1).k === k ? avantElle.mots.at(-1).fin : 0;
    const t = String(r.morceaux[k].t ?? '');
    gauche.push(norm(t.slice(borne, k === d.k ? d.debut : t.length)));
    if (avantElle && avantElle.mots.at(-1).k === k) break;
  }
  const lettres = (t) => /[a-z]/.test(t);
  const rang = lettres(gauche[0]) ? 0 : gauche.length > 1 && lettres(gauche[1]) ? 1 : -1;
  if (rang >= 0) {
    const mien = gauche[rang];
    // Ce qui est écrit plus à gauche, dans l'ordre de lecture, après le dernier « facture ».
    const loin = gauche.slice(rang + 1).reverse().join(' ');
    const apresFacture = (t) => { const x = [...t.matchAll(new RegExp(RE_EST_FACTURE, 'g'))].at(-1); return x ? t.slice(x.index) : t; };
    if (RE_AUTRE_DATE.test(apresFacture(mien))) return 'autre';
    const reste = apresFacture(loin);
    const autreDocument = RE_EST_FACTURE.test(mien) ? null : RE_AUTRE_DATE.exec(reste);
    const du = /(?:^| )(?:du|le|en date du)$/.test(mien);
    const dit = /\bdate\b/.test(mien) || (du && (RE_EST_FACTURE.test(mien) || (RE_EST_FACTURE.test(loin) && !autreDocument)));
    // « BL n° 100201 | Date : … » : la date de ce bon ; « Adresse de livraison | Date : … » (aucun numéro entre les deux) : une autre case.
    if (autreDocument && (du || /\d/.test(`${reste.slice(autreDocument.index)} ${mien}`))) return 'autre';
    if (dit) return 'bon';
  }
  const dessus = casesAuDessus(rs, i, cadre).dessus;
  if (!dessus.length) return 'aucun';
  if (dessus.some((c) => RE_AUTRE_DATE.test(c))) return 'autre';
  // Une colonne « Date » du tableau des lignes est la date d'une livraison ou d'une prestation.
  if ([rs[i - 1], rs[i - 2]].some((x) => x && x.page === r.page && RE_TETE_DE_TABLEAU.test(x.n))) return 'aucun';
  return dessus.some((c) => /\bdate\b/.test(c)) ? 'bon' : 'aucun';
}
const ecart = (valeurs) => Math.max(...valeurs) - Math.min(...valeurs);
/**
 * Le titre « Facture <numéro> du <date> » répété sur chaque page, mais plus haut ou plus bas sur les pages suivantes que sur la première (AG-A, 22/12/2026). `bons` : [{ cadre, i }], dans l'ordre des pages.
 * Toutes ces preuves, sinon non : une seule date par page, au même endroit de gauche à droite (à 1 % près), le numéro ENTIER de cette facture (6 caractères au moins) sur chaque rangée, et les pages
 * suivantes à la même hauteur entre elles (à 1 % près).
 */
function titreRepeteAilleurs(rs, bons, voulu) {
  return voulu.length >= 6 && new Set(bons.map((b) => b.cadre.page)).size === bons.length && bons.every((b) => Math.abs(b.cadre.x - bons[0].cadre.x) <= 0.01)
    && bons.every((b) => occurrencesDuNumero(rs[b.i], voulu).length > 0) && ecart(bons.slice(1).map((b) => b.cadre.y)) <= 0.01;
}
/** { cadre } ou { raison } pour la date de la facture (`iso` : AAAA-MM-JJ, la valeur lue ; `numero` : celui de la facture). `exclue(i)` : une rangée de ligne ou de bon. */
function cadreDeLaDate(rs, iso, { debut, fin }, exclue, numero = null) {
  const v = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!v) return { raison: 'valeur_absente' };
  const bons = [];
  let refusees = 0;
  for (let i = debut; i < fin; i += 1) {
    if (exclue(i)) continue;
    const toutes = datesDeRangee(rs[i]);
    for (const d of toutes) {
      if (d.a !== +v[1] || d.m !== +v[2] || d.j !== +v[3]) continue;
      const cadre = cadreDeMots(rs[i], d.mots);
      if (!cadre) continue;
      const mot = voisinDeLaDate(rs, i, d, toutes, cadre);
      if (mot === 'bon') bons.push({ cadre, i }); else if (mot === 'autre') refusees += 1;
    }
  }
  if (!bons.length) return { raison: refusees ? 'voisin_a_verifier' : 'non_trouve' };
  // L'en-tête répété en haut de chaque page (une fois par page, à la même place à 1 % près) n'est pas une ambiguïté : la première page.
  const [{ cadre: premier }] = bons;
  const memeEnTete = new Set(bons.map((b) => b.cadre.page)).size === bons.length && bons.every(({ cadre: c }) => Math.abs(c.y - premier.y) <= 0.01 && Math.abs(c.x - premier.x) <= 0.01);
  return memeEnTete || titreRepeteAilleurs(rs, bons, compact(String(numero ?? ''))) ? { cadre: premier } : { raison: 'ambigu' };
}
// Un montant avec ses DEUX décimales (« 1 050,00 », « 1.050,00 », « 1050.00 », « 40,32- ») ; jamais un taux (« 20,00 % ») ni un morceau d'un nombre plus long.
const RE_MONTANT = /(?<![\d.,])([-\u2212\u2013]\s?)?(\d{1,3}(?:[\s.]\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+[.,]\d{2})(?!\d|[.,]\d|\s*%)(-(?!\d))?/g;
const INTITULES = Object.freeze({
  total_ht: /\b(?:total|montant|net)(?: net| general)? (?:ht|hors taxes?)\b/g,
  total_tva: /\btva\b/g,
  total_ttc: /\b(?:(?:total|montant|net)(?: net| general)? ttc|(?:net|total) a payer(?: ttc)?(?! ht\b))\b/g,
});
/** L'intitulé le plus proche à gauche d'un montant : 'total_ht' | 'total_tva' | 'total_ttc' | null. « Sous-total … » n'est jamais un total de la facture. */
function intituleDe(avant) {
  const t = norm(avant).replace(/\bh t\b/g, 'ht').replace(/\bt v a\b/g, 'tva').replace(/\bt t c\b/g, 'ttc');
  let mieux = null;
  for (const [nature, re] of Object.entries(INTITULES)) for (const x of t.matchAll(re)) {
    const fin = x.index + x[0].length;
    if (!mieux || fin > mieux.fin) mieux = { nature, fin, sous: /\bsous $/.test(t.slice(0, x.index)) };
  }
  return mieux && !mieux.sous ? mieux.nature : null;
}
/** Deux morceaux qui se touchent presque : moins de deux chiffres (de celui de droite) entre la fin de l'un et le début de l'autre. Sans largeur sûre, ou sur une page tournée : non. */
function seTouchent(a, b) {
  const w = Number(a?.w), l = Number(b?.w), t = String(b?.t ?? '');
  if (!(w > 0) || !(l > 0) || !t || !Number.isFinite(a.x) || !Number.isFinite(b.x) || [a, b].some((m) => m.dir && m.dir !== 'gd')) return false;
  const chiffre = (l * largeurCaractere('0')) / [...t].reduce((s, ch) => s + largeurCaractere(ch), 0);
  const vide = b.x - (a.x + w);
  return vide > -chiffre && vide < 2 * chiffre;
}
/**
 * Un montant dont les milliers sont des morceaux à part (AG-A, 22/12/2026) : « 1 | 250,00 », « -4 | 500,00 », « 1 | 234 | 567,00 ». `k` : le morceau qui COMMENCE par « ddd,dd ». Rend { k: le premier
 * morceau du montant, entier: les chiffres des milliers, negatif } ou null : morceaux trop loin, avec une lettre, de plus de trois chiffres, ou dernier bout d'un nombre plus long.
 */
function milliersAPart(morceaux, k) {
  const texteDe = (i) => String(morceaux[i]?.t ?? '').trim();
  const touche = (i) => i > 0 && seTouchent(morceaux[i - 1], morceaux[i]);
  let entier = '';
  for (let i = k; touche(i) && k - i < 2; i -= 1) {
    const m = /^([-\u2212\u2013]\s?)?(\d{1,3})$/.exec(texteDe(i - 1));
    if (!m) return null;
    entier = m[2] + entier;
    const suite = !m[1] && touche(i - 1) && /[\d.,]$/.test(texteDe(i - 2));   // un autre bout de nombre, collé à gauche
    if (!suite) return /^0/.test(entier) ? null : { k: i - 1, entier, negatif: Boolean(m[1]) };
    if (m[2].length !== 3) return null;
  }
  return null;
}
/** { cadre } ou { raison } pour UN total (`nature`, `valeur` lue ; signe ignoré : un avoir). La rangée la plus basse de la zone, si tous les montants trouvés sont écrits avec le même signe.
 * Le montant écrit en un seul morceau d'abord ; s'il n'est nulle part, et seulement alors, celui dont les milliers sont écrits à part (`milliersAPart`) : ce qui était trouvé ne change jamais. */
function cadreDuTotal(rs, nature, valeur, zone, exclue) {
  const r = chercherLeTotal(rs, nature, valeur, zone, exclue, false);
  return r.raison === 'non_trouve' ? chercherLeTotal(rs, nature, valeur, zone, exclue, true) : r;
}
function chercherLeTotal(rs, nature, valeur, { debut, fin }, exclue, enMorceaux) {
  const v = nombreOuNull(valeur);
  if (v === null || v === 0) return { raison: 'valeur_absente' };
  const trouves = [];
  for (let i = debut; i < fin; i += 1) {
    if (exclue(i) || RE_REPORT.test(rs[i].n)) continue;
    let gauche = '';
    const ici = [];
    rs[i].morceaux.forEach((x, k) => {
      const t = String(x.t ?? '');
      for (const m of t.matchAll(RE_MONTANT)) {
        const decimale = m[2].at(-3);
        if (enMorceaux) {
          const p = m.index === 0 && /^\d{3},\d{2}$/.test(m[2]) && !m[1] ? milliersAPart(rs[i].morceaux, k) : null;
          if (!p || Number(p.entier + m[2].replace(',', '')) !== Math.abs(centimes(v)) || intituleDe(rs[i].morceaux.slice(0, p.k).map((y) => y.t).join(' ')) !== nature) continue;
          const mots = rs[i].morceaux.slice(p.k, k).map((y, j) => ({ k: p.k + j, debut: 0, fin: String(y.t).length, longueur: String(y.t).length }));
          const cadre = cadreDeMots(rs[i], [...mots, { k, debut: 0, fin: m[0].length, longueur: t.length }]);
          if (cadre) ici.push({ cadre, negatif: p.negatif || Boolean(m[3]) });
          continue;
        }
        const n = Number(m[2].slice(0, -3).replace(/[^\d]/g, '') + m[2].slice(-2));
        if (!/[.,]/.test(decimale) || n !== Math.abs(centimes(v)) || intituleDe(`${gauche} ${t.slice(0, m.index)}`) !== nature) continue;
        const cadre = cadreDeMots(rs[i], [{ k, debut: m.index, fin: m.index + m[0].length, longueur: t.length }]);
        if (cadre) ici.push({ cadre, negatif: Boolean(m[1] || m[3]) });
      }
      gauche += ` ${t}`;
    });
    if (ici.length > 1) return { raison: 'ambigu' };   // deux fois le même montant sous le même intitulé, sur la même rangée
    trouves.push(...ici);
  }
  if (!trouves.length) return { raison: 'non_trouve' };
  return trouves.every((t) => t.negatif === trouves[0].negatif) ? { cadre: trouves.at(-1).cadre } : { raison: 'ambigu' };
}
/**
 * La zone de CETTE facture dans le PDF, pour son en-tête et ses totaux : { debut, fin, haut } (fin exclue ; `haut` : le début de la page, la date est souvent imprimée au-dessus du titre), ou null (le PDF
 * montre plusieurs documents et rien ne prouve lequel est le sien). Prouvée comme pour le cadre du numéro (`perimetreDeO`), mais jusqu'au document suivant : les totaux sont APRÈS le « net à payer ».
 */
function zoneDeLEntete(rs, numero, autres, cadreNumero) {
  const z = perimetreDeO(rs, numero, { etrangersBornent: true, autres }) ?? perimetreDeO(rs, numero, { etrangersBornent: true, autres, relire: true });
  if (z) {
    let haut = z.debut;
    while (haut > 0 && rs[haut - 1].page === rs[z.debut].page) haut -= 1;
    // Le haut de la page peut porter la fin de la facture d'avant : ses totaux le disent.
    if (rs.slice(haut, z.debut).some((r) => RE_FIN_DE_BLOC.test(r.n) || RE_FIN_DE_FACTURE.test(r.n))) haut = z.debut;
    return { debut: z.debut, fin: z.finDocument, haut };
  }
  if (autres.length) return null;   // le fichier porte d'autres factures : jamais sans zone prouvée
  const tout = { debut: 0, fin: rs.length, haut: 0 };
  if (cadreNumero) return tout;     // les voies du cadre du numéro qui se passent de zone prouvent qu'il n'y a qu'un document
  const voulu = compact(String(numero ?? ''));
  const { etranger, ouvertures } = relirePourLeNumero(rs, voulu, ouverturesDeDocument(rs, voulu));
  if (etranger || ouvertures.some((o) => /^(?:releve|total releve)\b/.test(rs[o.i].n))) return null;
  // Un seul titre, ou plusieurs qui portent tous le numéro de cette facture (« Avoir n° … » répété à chaque page).
  return ouvertures.length <= 1 || (voulu.length >= 3 && ouvertures.every((o) => occurrencesDuNumero(rs[o.i], voulu).length > 0)) ? tout : null;
}
/**
 * Les endroits d'une page où l'OCR lit la valeur d'un champ d'en-tête (`nature` : date, total ou « facture »), sans regarder l'intitulé : [cadre]. Sert à CONFIRMER une place calculée ailleurs
 * (`confirmerEnTete`, ocr.js), jamais à en choisir une seule. Une rangée dont un morceau de trois signes ou plus est plus haut que large (page tournée) n'est pas lue : la place d'un mot dedans ne se calcule pas.
 */
export function placesDeLaValeur(rangs, page, nature, valeur) {
  const rs = rangees([(Array.isArray(rangs) ? rangs : []).filter((r) => Array.isArray(r) && r.length && r.every((m) => m?.cadre && (m.cadre.h <= m.cadre.l || String(m.t ?? '').trim().length < 3)))]);
  const voulu = nature === 'facture' ? compact(String(valeur ?? '')) : '';
  const v = nature === 'date' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valeur ?? '')) : null;
  const montant = nature.startsWith('total_') ? nombreOuNull(valeur) : null;
  return rs.flatMap((r) => {
    if (nature === 'facture') return voulu ? occurrencesDuNumero(r, voulu) : [];
    if (nature === 'date') return v ? datesDeRangee(r).filter((d) => d.a === +v[1] && d.m === +v[2] && d.j === +v[3]).map((d) => cadreDeMots(r, d.mots)) : [];
    if (!montant) return [];
    const cents = Math.abs(centimes(montant));
    return r.morceaux.flatMap((x, k) => {
      const t = String(x.t ?? ''), gauche = r.morceaux[k - 1];
      // Les milliers dans le morceau d'à côté (« 4 | 512,00 », en gros caractères) : un à trois chiffres seuls, à moins d'une hauteur de texte.
      const milliers = gauche && x.cadre.x - (gauche.cadre.x + gauche.cadre.l) < x.cadre.h ? /^[^\p{L}\p{N}]*(\d{1,3})$/u.exec(String(gauche.t ?? '').trim()) : null;
      return [...t.matchAll(RE_MONTANT)].map((m) => {
        const chiffres = m[2].slice(0, -3).replace(/[^\d]/g, '') + m[2].slice(-2);
        const mot = { k, debut: m.index, fin: m.index + m[0].length, longueur: t.length };
        const suite = milliers && m.index === 0 && /^\d{3},\d{2}$/.test(m[2]);   // « 4 | 512,00 » n'est jamais 512,00
        if (!suite) return Number(chiffres) === cents ? cadreDeMots(r, [mot]) : null;
        if (Number(milliers[1] + chiffres) !== cents) return null;
        const n = String(gauche.t).length;
        return cadreDeMots(r, [{ k: k - 1, debut: 0, fin: n, longueur: n }, mot]);
      });
    });
  }).filter(Boolean).map((c) => ({ ...c, page }));
}
/** Cette rangée est-elle, à coup sûr, celle d'une ligne de la facture ? (sa référence en tête, ou sa désignation avec son montant). Sert même quand les lignes ne collent plus à la lecture. */
const rangeeDUneLigne = (r, lignes) => lignes.some((l) => {
  const ref = norm(l.reference_fournisseur), des = norm(l.designation);
  return (ref.length >= 3 && (r.premiere === ref || r.premiere.startsWith(`${ref} `))) || (des.length >= 4 && r.n.includes(des) && porteMontant(r.texte, l.montant_ht));
});
/**
 * CAD-F : le cadre d'un champ à la place DONNÉE par la règle du fournisseur (`place` : { rangee, debut, fin }, caractères de `r.texte`), ou null. Le code commun refait la preuve : le texte à cette place, et
 * lui seul, est la valeur LUE (la même date, ou le même montant au centime, signe ignoré comme dans `cadreDuTotal`). La valeur peut être écrite sur plusieurs morceaux (« 12 MARS | 2032 »).
 */
function champFourniParLaRegle(rs, nature, valeur, place) {
  const r = Number.isInteger(place?.rangee) ? rs[place.rangee] : null;
  if (!r || valeur === null || valeur === undefined || valeur === '') return null;
  const t = r.texte.slice(place.debut, place.fin).split(' | ').join(' ');
  if (nature === 'date') {
    const v = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(valeur));
    const [d, autre] = datesDuTexte(t);
    if (!v || !d || autre || d.debut !== 0 || d.fin !== t.length || d.a !== +v[1] || d.m !== +v[2] || d.j !== +v[3]) return null;
  } else {
    const v = nombreOuNull(valeur);
    const [m, autre] = [...t.matchAll(RE_MONTANT)];
    if (!v || !m || autre || m[0] !== t || Number(m[2].slice(0, -3).replace(/[^\d]/g, '') + m[2].slice(-2)) !== Math.abs(centimes(v))) return null;
  }
  return cadreDUnePartie(r, place.debut, place.fin, { plusieursMorceaux: true });
}
/** CAD-F : la règle du fournisseur de cette facture qui donne la place des champs d'en-tête, ou null (mêmes conditions que `cadresFournisParLaRegle`). */
const regleDesChamps = (extraction, regles) => regles.find((x) => typeof x.champsDEntete === 'function' && reconnaitFournisseur(x, extraction?.fournisseur) && (!x.reconnuParIbanEtPhrase || extraction?.regle_fournisseur === x.id)) ?? null;
/**
 * Les cadres de la date et des totaux : [{ nature, page, x, y, largeur, hauteur }], dans l'ordre date, total_ht, total_tva, total_ttc. Valeurs LUES : `extraction.date_facture`, `montant_ht`,
 * `montant_tva`, `montant_ttc` (jamais les colonnes de la facture, qui portent une correction à la main). `cadreNumero` : le cadre du numéro déjà trouvé, ou null ; `prises(i)` : une rangée déjà
 * donnée à une ligne ou à un bon. `regle` : la règle du fournisseur qui donne la place de ces champs (CAD-F), ou null. `diagnostic.entete` reçoit la raison nommée de chaque champ SANS cadre.
 */
export function cadresDeLEntete(rs, { extraction, numero, autres = [], lignes = [], cadreNumero = null, prises = () => false, diagnostic = null, regle = null }) {
  const zone = essayer(() => zoneDeLEntete(rs, numero, autres, cadreNumero), null);
  const exclue = (i) => prises(i) || Boolean(enteteDeBon(rs[i].texte)) || rangeeDUneLigne(rs[i], lignes);
  const absente = (v) => v === null || v === undefined || v === '';
  const chercher = {
    date: [extraction?.date_facture, (v) => cadreDeLaDate(rs, v, { debut: zone.haut, fin: zone.fin }, exclue, numero)],
    total_ht: [extraction?.montant_ht, (v) => cadreDuTotal(rs, 'total_ht', v, zone, exclue)],
    total_tva: [extraction?.montant_tva, (v) => cadreDuTotal(rs, 'total_tva', v, zone, exclue)],
    total_ttc: [extraction?.montant_ttc, (v) => cadreDuTotal(rs, 'total_ttc', v, zone, exclue)],
  };
  const sortie = [];
  const raisons = {};
  const fournis = regle ? essayer(() => regle.champsDEntete({ rangees: rs, numero }), null) : null;
  for (const [nature, [valeur, f]] of Object.entries(chercher)) {
    const r = absente(valeur) ? { raison: 'valeur_absente' } : !zone ? { raison: 'ambigu' } : essayer(() => f(valeur), { raison: 'non_trouve' });
    const cadre = r.cadre ?? essayer(() => champFourniParLaRegle(rs, nature, valeur, fournis?.[nature]), null);
    if (cadre) sortie.push({ nature, ...cadre }); else raisons[nature] = r.raison;
  }
  try { if (diagnostic && typeof diagnostic === 'object' && Object.keys(raisons).length) diagnostic.entete = raisons; } catch { /* objet figé : les raisons ne sont pas notées */ }
  return sortie;
}

/**
 * Correctif O (ordre) : les lignes de la facture sont dans l'ordre du PDF. `choix` : [{ l, rangees: [indices dans rs, croissants] }] pour les lignes qui ont au moins une rangée candidate, dans l'ordre des positions.
 * Une ligne n'est posée que si TOUTES les solutions complètes strictement croissantes (une rangée par ligne, de plus en plus bas) lui donnent la même rangée ; aucune solution : rien. Rend Map(ligne -> indice de rangée).
 */
function appariementParOrdre(choix) {
  const n = choix.length, avant = [], apres = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const plancher = i === 0 ? -1 : Math.min(...avant[i - 1]);
    avant[i] = new Set(choix[i].rangees.filter((r) => r > plancher));
    if (!avant[i].size) return new Map();
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const plafond = i === n - 1 ? Infinity : Math.max(...apres[i + 1]);
    apres[i] = new Set(choix[i].rangees.filter((r) => r < plafond));
  }
  const sortie = new Map();
  for (let i = 0; i < n; i += 1) {
    const possibles = [...avant[i]].filter((r) => apres[i].has(r));
    if (possibles.length === 1) sortie.set(choix[i].l, possibles[0]);
  }
  return sortie;
}

/**
 * Règle PROPRE À UN FOURNISSEUR (visible dans Réglages › Lecture IA › « Règles de lecture ») : point d'entrée `rangeeDeBon` de son fichier de fournisseurs/. Un fournisseur sans cette règle : rien ne change.
 * Utilisée seulement si la lecture de la facture a reconnu ce fournisseur (`regle_fournisseur`) ET que son SIREN est celui de la règle (ou, pour une règle qui déclare `tvasUe`, son numéro de TVA
 * d'un autre pays de l'Union européenne : `reconnaitFournisseur`, fournisseurs/index.js).
 */
const regleDeBons = (extraction, regles = REGLES_FOURNISSEURS) => {
  const r = regles.find((x) => typeof x.rangeeDeBon === 'function' && x.id === extraction?.regle_fournisseur);
  // Les bons doivent avoir été lus PAR LE CODE (même format que la règle), jamais par l'IA : lecture par code du texte, ou lecture du fichier électronique (XML) par la règle d'un fournisseur de factures électroniques.
  // Une facture lue par l'IA puis RELUE par le code garde `lecture: 'ia'` (la base interdit d'y toucher) : c'est la trace de la relecture qui dit que les bons rangés viennent du code, soit parce que toutes
  // les lignes et leurs bons ont été remplacés (`lignes_remplacees`), soit parce qu'elle l'écrit (`bons_par_code`, voir relecture-facture.js).
  const relus = Boolean(extraction?.relecture?.lignes_remplacees) || extraction?.relecture?.bons_par_code === true;
  const parCode = relus || extraction?.lecture === 'code' || (extraction?.lecture === 'xml' && typeof r?.lireBonsFacturX === 'function');
  return r && parCode && reconnaitFournisseur(r, extraction?.fournisseur) ? r : null;
};

/**
 * Pour le cadre du NUMÉRO seulement (22/12/2026) : une rangée faite SEULEMENT du numéro de commande d'un bon de CETTE facture n'est pas un « numéro étranger », même si elle a la forme du numéro de la
 * facture. Seulement si les bons ont été lus PAR LE CODE d'une règle reconnue (`regle` : le résultat de `regleDeBons`, la même condition que pour les cadres des bons) : jamais des bons lus par l'IA
 * (une IA qui lirait le numéro d'une AUTRE facture comme « commande » ferait taire le garde-fou). La rangée est rendue vide, à sa place (les rangées voisines ne bougent pas) ; tout autre numéro seul
 * de même forme reste un numéro étranger. La zone des cadres de LIGNES ne passe jamais par ici. Rien à retirer : les rangées telles quelles (le même tableau).
 */
function sansCommandesDeSesBons(rs, numero, bons, regle) {
  if (!regle || !Array.isArray(bons)) return rs;
  const voulu = compact(String(numero ?? ''));
  const forme = (t) => t.replace(/\d/g, '9').replace(/[a-z]/g, 'a');
  const commandes = new Set(bons.map((b) => compact(String(b?.commande ?? ''))).filter((c) => c.length >= 6 && c !== voulu && forme(c) === forme(voulu)));
  if (!voulu || !commandes.size || !rs.some((r) => !r.texte.includes(' | ') && commandes.has(compact(r.texte)))) return rs;
  return rs.map((r) => (!r.texte.includes(' | ') && commandes.has(compact(r.texte)) ? { ...r, morceaux: [], texte: '', n: '', premiere: '', deuxieme: '', premiereBrute: '', suite: '' } : r));
}

/**
 * Règle PROPRE À UN FOURNISSEUR (22/12/2026) : point d'entrée `cadresDeLignes` de son fichier de fournisseurs/, qui repère LUI-MÊME les rangées de ses lignes et fait sa propre preuve.
 * Pris seulement si le SIREN de la facture est celui de la règle (ou son numéro de TVA d'un autre pays de l'Union européenne, pour une règle qui déclare `tvasUe`), et si la règle rend un cadre valable pour des positions lues, chacune une seule fois. Sinon null : la règle commune seule, comme avant.
 */
function cadresFournisParLaRegle(rs, aLire, extraction, regles) {
  // Une règle reconnue seulement par « IBAN et phrase » (fournisseurs/index.js) : ses cadres seulement si la LECTURE de cette facture l'a reconnue (les deux preuves y ont été faites) ; le SIREN seul ne suffit pas.
  const r = regles.find((x) => typeof x.cadresDeLignes === 'function' && reconnaitFournisseur(x, extraction?.fournisseur) && (!x.reconnuParIbanEtPhrase || extraction?.regle_fournisseur === x.id));
  if (!r) return null;
  const sortie = r.cadresDeLignes({ rangees: rs, lignes: aLire, cadreDeRangee });
  if (!(sortie instanceof Map) || !sortie.size) return null;
  const positions = new Set(aLire.map((l) => Number(l.position)));
  // Un cadre doit tenir dans sa page (comme la base l'exige) ; sinon tout est rendu à la règle commune. 1e-9 : le bruit du calcul en virgule flottante, effacé par l'arrondi de la base.
  const dedans = (v) => v <= 1 + 1e-9;
  const valable = (c) => c && Number.isInteger(c.page) && c.page >= 1 && [c.x, c.y, c.largeur, c.hauteur].every(Number.isFinite)
    && c.x >= 0 && c.y >= 0 && c.largeur > 0 && c.hauteur > 0 && dedans(c.x + c.largeur) && dedans(c.y + c.hauteur);
  return [...sortie].every(([p, c]) => positions.has(p) && valable(c)) ? sortie : null;
}

/** L11 : le cadre qui englobe plusieurs cadres d'une MÊME page (4 décimales, dans la page), ou null (liste vide, pages différentes, cadre manquant). */
function englobant(cadres) {
  if (!cadres.length || cadres.some((c) => !c) || cadres.some((c) => c.page !== cadres[0].page)) return null;
  const x1 = Math.min(...cadres.map((c) => c.x)), y1 = Math.min(...cadres.map((c) => c.y));
  const x2 = Math.max(...cadres.map((c) => c.x + c.largeur)), y2 = Math.max(...cadres.map((c) => c.y + c.hauteur));
  const x = arrondi(x1), y = arrondi(y1);
  const largeur = arrondi(Math.min(x2, 1) - x), hauteur = arrondi(Math.min(y2, 1) - y);
  if (!(largeur > 0) || !(hauteur > 0)) return null;
  return { page: cadres[0].page, x, y, largeur: Math.min(largeur, arrondi(1 - x)), hauteur: Math.min(hauteur, arrondi(1 - y)) };
}

/**
 * L11 : le cadre d'une PARTIE du texte d'une rangée (caractères `debut` à `fin` de `r.texte`, les morceaux étant joints par « | »), placé dans chaque morceau selon la largeur
 * des caractères (`cadreDeMots`). La partie ne doit couvrir aucun séparateur « | », sauf avec `plusieursMorceaux` ; sinon (ou bornes illisibles) : null.
 */
function cadreDUnePartie(r, debut, fin, { plusieursMorceaux = false } = {}) {
  if (!Number.isInteger(debut) || !Number.isInteger(fin) || debut < 0 || fin <= debut || fin > r.texte.length) return null;
  const mots = [];
  let pos = 0;
  let couverts = 0;
  r.morceaux.forEach((m, k) => {
    const t = String(m.t ?? '');
    const a = Math.max(debut, pos), b = Math.min(fin, pos + t.length);
    if (a < b) { mots.push({ k, debut: a - pos, fin: b - pos, longueur: t.length }); couverts += b - a; }
    pos += t.length + 3;
  });
  return mots.length && (couverts === fin - debut || (plusieursMorceaux && couverts + 3 * (mots.length - 1) === fin - debut)) ? cadreDeMots(r, mots) : null;
}

/**
 * L11 (22/12/2026) : ce que la règle d'un fournisseur DEMANDE pour ses bons prouvés (point d'entrée `blocsDesBons` de son fichier) ; le code commun exécute, après SES propres contrôles.
 * Pour chaque bon prouvé par `bonsParRangee` (`parRangee` : bon -> rangée) : { numero (le cadre resserré sur le N° du bon, ou null), blocs ([{ position, cadre }] : le bon entier, UN cadre par
 * page, rattaché à la première ligne du bon située sur cette page ; [] si un contrôle échoue) }. Contrôles : même numéro et même rangée que le bon prouvé ; les lignes données sont EXACTEMENT
 * celles du bon lu (de `premiere_ligne` à `derniere_ligne`, chacune une fois, lues), la première sur la rangée du bon, les rangées dans l'ordre. Le numéro : la partie du texte donnée par la
 * règle doit être le numéro du bon, à l'identique. Le chantier : seulement pour un bon dont le chantier n'est PAS sur sa rangée (`chantiers` vaut -1, `commandeEtChantierAilleurs`) : les
 * rangées données (une même page, dans l'ordre) doivent porter le nom du chantier lu pour CE bon ; `chantiers` reçoit alors la liste de ces rangées (un cadre englobant). Sans preuve : rien.
 */
function blocsFournisParLaRegle(rs, aLire, parRangee, positions, regle, chantiers) {
  const sortie = new Map();
  const blocs = regle.blocsDesBons({ rangees: rs, lignes: aLire });
  if (!Array.isArray(blocs)) return sortie;
  const ordonnees = (ix) => ix.every((i, k) => Number.isInteger(i) && i >= 0 && i < rs.length && (k === 0 || i > ix[k - 1]));
  for (const [b, rangee] of parRangee) {
    const x = blocs.find((y) => y && y.rangee === rangee);
    if (!x || String(x.numero ?? '').trim() !== b.numero.trim()) continue;
    const r = { numero: null, blocs: [] };
    const n = x.numeroDans;
    if (n && rs[rangee].texte.slice(n.debut, n.fin) === b.numero.trim()) r.numero = essayer(() => cadreDUnePartie(rs[rangee], n.debut, n.fin), null);
    const ls = Array.isArray(x.lignes) ? x.lignes : [];
    const attendues = Number.isInteger(b.premiere_ligne) && Number.isInteger(b.derniere_ligne) ? b.derniere_ligne - b.premiere_ligne + 1 : 0;
    const prouve = attendues > 0 && ls.length === attendues && ls.every((l, k) => Number(l?.position) === b.premiere_ligne + k && positions.has(b.premiere_ligne + k))
      && ls[0].rangee === rangee && ordonnees(ls.map((l) => l.rangee));
    if (prouve) {
      const parPage = new Map();
      for (const l of ls) {
        const p = rs[l.rangee].page;
        if (!parPage.has(p)) parPage.set(p, { position: Number(l.position), cadres: [] });
        parPage.get(p).cadres.push(cadreDeRangee(rs[l.rangee]));
      }
      const morceaux = [...parPage.values()].map((m) => ({ position: m.position, cadre: englobant(m.cadres) }));
      if (morceaux.every((m) => m.cadre)) r.blocs = morceaux;
    }
    const ch = Array.isArray(x.chantier) ? x.chantier : [];
    if (chantiers.get(b) === -1 && norm(b.chantier) && ch.length && ordonnees(ch) && ch.every((i) => rs[i].page === rs[ch[0]].page)
      && ` ${norm(ch.map((i) => rs[i].texte).join(' '))} `.includes(` ${norm(b.chantier)} `)) chantiers.set(b, [...ch]);
    sortie.set(b, r);
  }
  return sortie;
}
const essayer = (f, defaut) => { try { return f(); } catch { return defaut; } };

/**
 * Les cadres des bons d'un fournisseur dont le PDF écrit le bon sur une rangée « date, type, numéro » : Map(bon -> indice de rangée). Preuve exigée, numéro par numéro :
 * autant de rangées portant ce numéro dans TOUT le PDF que de bons lus avec ce numéro ; appariement dans l'ordre ; pour chaque couple, même jour et mois, même type, même commande, même chantier.
 * Un seul contrôle qui échoue : aucun cadre pour ce numéro.
 */
function bonsParRangee(rs, entetes, bons, positions, regle, chantiers = new Map(), ouvertures = new Set()) {
  const sortie = new Map();
  const prises = new Set();
  const valable = (b) => b && typeof b.numero === 'string' && b.numero.trim();
  const cle = (b) => b.numero.trim();   // le numéro tel qu'écrit (« 5001-1 » n'est pas « 50011 »)
  // Le texte de la rangée d'après est donné aussi : chez certains fournisseurs la référence de commande (le chantier) est écrite sur la rangée qui suit celle du bon.
  // La règle du fournisseur passe AVANT la règle commune (22/12/2026) : une rangée que la règle commune prend pour un en-tête (« BL N° … », même sans numéro lisible) est aussi proposée à la règle
  // du fournisseur, qui ne la reconnaît que si elle a SON format ; sinon rien ne change (null comme avant).
  const lues = rs.map((r, i) => regle.rangeeDeBon(r.texte, rs[i + 1]?.texte ?? '', rs[i + 2]?.texte ?? '') ?? null);
  const meme = (a, b) => norm(a ?? '') === norm(b ?? '');
  // Toutes les rangées qui ouvrent un bon selon la règle, prouvé ou non : elles bornent la zone d'un bon (une rangée de bon non prouvé ne doit jamais être avalée par le bon d'avant).
  lues.forEach((x, i) => { if (x) ouvertures.add(i); });
  for (const num of new Set(bons.filter(valable).map(cle))) {
    const tous = bons.filter((b) => valable(b) && cle(b) === num);
    const rangees = rs.map((_, i) => i).filter((i) => lues[i] && String(lues[i].numero).trim() === num);
    if (rangees.length !== tous.length) continue;   // le numéro est ailleurs dans le PDF (autre facture, relevé), ou une rangée n'est pas lue : le compte n'est pas prouvé
    const verifie = tous.every((b, k) => {
      const x = lues[rangees[k]];
      const date = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(b.date ?? ''));
      // `commandeEtChantierAilleurs` (22/12/2026, dit par la règle du fournisseur) : la commande et le chantier de ce bon ne sont PAS imprimés sur sa rangée (ils le sont dans les lignes) : ils ne servent pas
      // à prouver la rangée du bon (numéro, type, jour et mois restent exigés), et aucun cadre de chantier n'est posé sur elle. Une règle qui ne le dit pas : rien ne change.
      return Boolean(b.type) && x.type === b.type && Boolean(date) && date[2] === x.jour && date[1] === x.mois
        && (x.commandeEtChantierAilleurs === true || (meme(b.commande, x.commande) && (x.chantierSurRangeeSuivante || meme(b.chantier, x.chantier))));   // chantier écrit sur la rangée d'après : il ne sert qu'au cadre du chantier, pas à prouver la rangée du bon
    });
    if (!verifie) continue;
    // Un bon vide (aucune ligne : derniere_ligne < premiere_ligne) reste dans le compte mais ne reçoit pas de cadre ; une position n'est jamais donnée deux fois.
    tous.forEach((b, k) => {
      if (!(Number.isInteger(b.premiere_ligne) && positions.has(b.premiere_ligne) && Number.isInteger(b.derniere_ligne) && b.derniere_ligne >= b.premiere_ligne && !prises.has(b.premiere_ligne))) return;
      prises.add(b.premiere_ligne);
      sortie.set(b, rangees[k]);
      // La référence de commande écrite sur la rangée suivante : son cadre à elle, seulement si cette rangée est bien celle d'après dans le PDF et n'ouvre pas un autre bon (le texte a été vérifié ci-dessus).
      if (lues[rangees[k]].chantierSurRangeeSuivante) {
        // -1 : le chantier de cette règle n'est jamais sur la rangée du bon ; pas de cadre de chantier sans preuve.
        // `chantierDecalage` (22/12/2026, dit par la règle du fournisseur) : 2 quand le chantier est écrit une rangée plus bas, sous la référence de commande ; 1 sinon, comme avant.
        const decalage = lues[rangees[k]].chantierDecalage === 2 ? 2 : 1;
        const dessous = Array.from({ length: decalage }, (_, n) => rangees[k] + 1 + n);
        const preuve = norm(b.chantier) && meme(b.chantier, lues[rangees[k]].chantier) && dessous.every((i) => rs[i] && !lues[i] && !entetes[i]);
        chantiers.set(b, preuve ? dessous.at(-1) : -1);
      } else if (lues[rangees[k]].commandeEtChantierAilleurs === true) chantiers.set(b, -1);   // le chantier est imprimé ailleurs : jamais de cadre de chantier sur la rangée du bon
    });
  }
  return sortie;
}

/**
 * Les repères d'une facture. `lignes` : [{ position, reference_fournisseur, designation, quantite, montant_ht (valeur LUE), ajoutee_a_la_main }] ; `bons` : `extraction.bons` ;
 * `extraction` : si elle porte `lignes_lues` et que les lignes ne collent plus, rien (même règle que l'écran). Les lignes ajoutées à la main n'ont jamais de repère.
 * Rend [{ nature: 'ligne' | 'bl' | 'bon_entier' | 'chantier' | 'date' | 'total_ht' | 'total_tva' | 'total_ttc' | 'facture', position, page, x, y, largeur, hauteur }] ; [] si rien de sûr. Le cadre « facture » (au plus un, toujours le dernier de la liste) entoure le numéro
 * de la facture et porte la position de la première ligne lue.
 * `autresNumeros` (21/12/2026) : les numéros des AUTRES factures rangées dans le même fichier (lus en base par l'appelant). Absent, vide ou illisible : rien ne change. Le numéro de la facture elle-même y est ignoré.
 * `diagnostic` (C2a, 22/12/2026, facultatif) : un objet que la fonction remplit, sans rien changer d'autre : `diagnostic.numero = NUMERO_A_VERIFIER` quand le cadre du numéro est refusé par la garde
 * du mot voisin (`numeroAVerifier`). Seulement une raison nommée, jamais un texte de la facture. CAD : `diagnostic.entete = { date?, total_ht?, total_tva?, total_ttc? }`, la raison
 * (`RAISONS_ENTETE`) de chaque champ d'en-tête sans cadre.
 */
export function repererFacture({ pages, lignes, bons = [], extraction = null, numero = null, regles = REGLES_FOURNISSEURS, autresNumeros = [], diagnostic = null }) {
  if (!Array.isArray(pages) || !pages.length || !Array.isArray(lignes) || !lignes.length) return [];
  const rs = rangees(pages);
  if (!rs.length) return [];
  const aLire = lignes.filter((l) => !l.ajoutee_a_la_main);
  // 0. Le numéro de la facture (nature « facture ») : cherché MÊME si aucune ligne n'est repérée ou si la lecture ne colle plus, dès qu'il existe une ligne lue pour le rattacher (la première lue, jamais une
  //    ligne ajoutée à la main). Il ne change RIEN aux cadres des lignes, des bons et des chantiers ; une recherche qui plante ne perd aucun de ces cadres.
  //    CAD (22/12/2026) : la date et les totaux, au même endroit et sous la même ligne, JUSTE AVANT le numéro (toujours le dernier de la liste). `prises(i)` : une rangée déjà donnée à une ligne ou à un bon.
  const enTete = (prises = () => false) => {
    const positionsLues = aLire.map((l) => Number(l.position)).filter(Number.isInteger);
    if (!positionsLues.length) return [];
    const position = Math.min(...positionsLues);
    const { rsNumero, liste } = leNumero(position);
    const champs = essayer(() => cadresDeLEntete(rsNumero, { extraction, numero: numero ?? extraction?.numero, lignes: aLire, cadreNumero: liste[0] ?? null, prises, diagnostic, regle: essayer(() => regleDesChamps(extraction, regles), null),
      autres: [...new Set((Array.isArray(autresNumeros) ? autresNumeros : []).map((x) => compact(String(x ?? ''))).filter((x) => x && x !== compact(String(numero ?? extraction?.numero ?? ''))))] }), []);
    return [...champs.map(({ nature, ...cadre }) => ({ nature, position, ...cadre })), ...liste];
  };
  const leNumero = (position) => {
    let rsNumero = rs;
    try {
      // La commande d'un bon lu par le code n'est pas un numéro étranger (`sansCommandesDeSesBons`) ; si cette préparation plante, les rangées telles quelles, comme avant.
      try { rsNumero = sansCommandesDeSesBons(rs, numero ?? extraction?.numero, bons, colle && Array.isArray(bons) ? regleDeBons(extraction, regles) : null); } catch { rsNumero = rs; }
      const cadre = cadreDuNumero(rsNumero, numero ?? extraction?.numero, diagnostic);
      return { rsNumero, liste: cadre ? [{ nature: 'facture', position, ...cadre }] : [] };
    } catch { return { rsNumero, liste: [] }; }
  };
  const colle = lectureQuiColle(extraction, lignes);
  if (Array.isArray(extraction?.lignes_lues) && !colle) return enTete();
  const entetes = rs.map((r) => enteteDeBon(r.texte));
  const taux = tauxDeLaFacture(extraction);
  // `totaux_imprimes` (relevé par position d'une lecture par code, 22/12/2026) : le total de la ligne tel qu'imprimé, quand il diffère du montant rangé (colonnes en TTC). Seulement si l'analyse colle aux lignes.
  const totaux = colle && extraction?.totaux_imprimes && typeof extraction.totaux_imprimes === 'object' ? extraction.totaux_imprimes : null;
  const totalImprime = (l) => { const v = nombreOuNull(totaux?.[Number(l.position)]); return v !== null && v !== 0 && v !== Number(l.montant_ht) ? Math.abs(v) : null; };
  const sortie = [];
  const poser = (nature, position, cadre) => { if (cadre) sortie.push({ nature, position, ...cadre }); };
  // 1. Les lignes : une seule rangée du PDF entier doit convenir, ET cette rangée ne doit convenir qu'à UNE seule ligne (sinon aucune des deux n'a de repère : un faux cadre est pire que pas de cadre).
  //    Après la recherche normale : S (signe) sur les cas ambigus, F (mots de la désignation) si la référence ne donne rien, puis O (ordre des lignes) pour départager ce qui reste.
  // Étape 1 : EXACTEMENT la règle d'avant (référence, désignation, repli TTC ; une rangée n'est donnée qu'à une seule ligne). Aucun cadre posé ici n'est jamais effacé ni déplacé par la suite,
  // sauf s'il est dans la zone prouvée d'une AUTRE facture du même fichier (voir plus bas, seulement avec `autresNumeros`).
  const base = new Map();
  for (const l of aLire) {
    const tl = tauxPourLigne(l, taux, extraction, lignes);
    const autresHT = new Set(aLire.filter((x) => x !== l && nombreOuNull(x.montant_ht) !== null).map((x) => centimes(x.montant_ht)));
    base.set(l, candidates(rs, entetes, l, tl ? { taux: tl, autresHT } : null, aLire, false, totalImprime(l)));
  }
  const estEco = (l) => estEcoContribution(l.designation);
  const numeroFacture = numero ?? extraction?.numero;
  const voulu = compact(String(numeroFacture ?? ''));
  const autres = essayer(() => [...new Set((Array.isArray(autresNumeros) ? autresNumeros : []).filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => compact(String(x))).filter((x) => x && x !== voulu))], []);
  // O n'agit que sur UNE facture dont les positions de lignes sont toutes différentes.
  const positionsUniques = new Set(aLire.map((l) => Number(l.position))).size === aLire.length && aLire.every((l) => Number.isFinite(Number(l.position)));
  // O : le découpage du PDF doit être prouvé (voir `perimetreDeO`), et seules comptent les lignes dont toutes les rangées candidates DE LA ZONE sont écrites à l'identique (le même article dans deux blocs) :
  // une rangée qui diffère d'un mot n'est jamais « la jumelle » d'une ligne dont la vraie rangée serait illisible. Une ligne dont l'unique rangée est hors de la zone contredit le découpage : O est coupé.
  const zoneAncienne = positionsUniques ? perimetreDeO(rs, numeroFacture, { ancien: true }) : null;
  const zone = positionsUniques ? essayer(() => perimetreDeO(rs, numeroFacture, { autres }), zoneAncienne) : null;
  const dansLaZone = (r) => { const i = rs.indexOf(r); return i >= zone.debut && i < zone.fin; };
  // Les zones PROUVÉES des autres factures du même fichier (seulement quand la nôtre l'est aussi) : une rangée qui y est n'est jamais proposée à une ligne de cette facture.
  const zonesAutres = zone && autres.length ? essayer(() => autres.map((a) => perimetreDeO(rs, a, { autres: [voulu, ...autres.filter((b) => b !== a)] })).filter(Boolean), []) : [];
  const chezUneAutre = (r) => { const i = rs.indexOf(r); return !(i >= zone.debut && i < zone.fin) && zonesAutres.some((z) => i >= z.debut && i < z.fin); };
  const posees = new Map();
  const comptes = new Map();
  for (const c of base.values()) if (c.length === 1) comptes.set(c[0], (comptes.get(c[0]) ?? 0) + 1);
  for (const [l, c] of base) if (c.length === 1 && comptes.get(c[0]) === 1) posees.set(l, c[0]);
  // Seule exception à « aucun cadre de l'étape 1 n'est effacé » (21/12) : une rangée située dans la zone PROUVÉE d'une AUTRE facture du même fichier n'est jamais celle d'une ligne de cette facture.
  // Possible seulement avec `autresNumeros` et les deux zones prouvées ; sans eux, rien ne change.
  if (zonesAutres.length) essayer(() => { for (const [l, r] of [...posees]) if (chezUneAutre(r)) posees.delete(l); }, null);
  // Étape 2 : seulement pour les lignes sans cadre, et jamais sur une rangée déjà donnée. Candidates : celles de l'étape 1 (ou le montant nul, ou les mots de la désignation), sans « sous-total » s'il y a mieux,
  // sans la rangée de signe contraire (S). Chaque nouveau départage (21/12) est protégé : s'il plante, il ne donne rien, et les cadres de l'étape 1 restent.
  // Un PDF où l'on reconnaît un autre document (autre facture, avoir, relevé, numéro étranger) : un écart de signe n'y prouve rien hors de la zone de la facture.
  const { ouvertures: ouv, etranger: etr } = ouverturesDeDocument(rs, voulu);
  const autresDocuments = etr || ouv.some((o) => !(o.genre === 'facture' && o.numero === voulu));
  const prisesEtape1 = new Set(posees.values());
  const cands = new Map();
  const reduites = new Set();   // lignes dont la rangée unique vient d'un écart (signe, sous-total, zone d'une autre facture) : prouvée seulement dans la zone d'une facture reconnue
  const zeroZone = new Set();   // lignes à 0 € dont la référence est sur plusieurs rangées : posées seulement dans la zone prouvée de leur facture
  const sansCandidate = new Set();   // C2b : lignes sans aucune candidate par les règles d'avant
  for (const l of aLire) {
    if (posees.has(l)) { cands.set(l, [posees.get(l)]); continue; }
    let c = base.get(l);
    if (!c.length) c = candidates(rs, entetes, l, null, aLire, true);
    let zeroMulti = false;
    let zeroSansReference = false;
    if (!c.length && nombreOuNull(l.montant_ht) === 0 && !estEco(l)) {
      const avecReference = norm(l.reference_fournisseur).length >= 3;
      const z = essayer(() => (avecReference ? candidatesZeroMulti(rs, entetes, l, aLire) : candidatesZeroSansReference(rs, entetes, l)), []);
      if (z.length) { c = z; zeroMulti = avecReference; zeroSansReference = !avecReference; }
    }
    if (!c.length) c = candidatesParMots(rs, entetes, l);
    if (!c.length && !estEco(l)) sansCandidate.add(l);   // C2b, cause 3 : essayée tout à la fin (voir plus bas)
    const n0 = ecarterSigneContraire(departagerParSigne(sansSousTotal(c), l), l);
    let n = n0;
    // Ligne à 0 € sans référence dans un PDF qui montre un autre document : comme un écart, posée seulement dans la zone prouvée de sa facture.
    let ecart = n0.length < c.length || (zeroSansReference && autresDocuments);
    if (!estEco(l)) {
      // Une rangée déjà donnée avec certitude à l'étape 1 n'est plus candidate ; dans un PDF qui montre un autre document, ce retrait compte comme un écart (zone prouvée exigée).
      const libres = n.filter((r) => !prisesEtape1.has(r));
      if (libres.length) { if (libres.length < n.length && autresDocuments) ecart = true; n = libres; }
      // Une rangée de la zone prouvée d'une AUTRE facture du même fichier n'est jamais candidate (retrait compté comme un écart).
      if (zonesAutres.length) {
        const ici = essayer(() => n.filter((r) => !chezUneAutre(r)), n);
        if (ici.length < n.length) { n = ici; ecart = true; }
      }
    }
    cands.set(l, n);
    if (ecart) reduites.add(l);
    if (zeroMulti) zeroZone.add(l);
  }
  // Une éco-contribution ne profite jamais d'une zone prouvée par les nouveaux départages : pour elle, la zone d'avant (sinon, aucun écart n'est prouvé dans un PDF à plusieurs documents).
  const dansZ = (z, r) => { const i = rs.indexOf(r); return i >= z.debut && i < z.fin; };
  const permise = (l, r) => {
    const z = estEco(l) ? zoneAncienne : zone;
    return (!reduites.has(l) || (z ? dansZ(z, r) : !autresDocuments)) && (!zeroZone.has(l) || (zone && dansLaZone(r)));
  };
  const dejaDonnees = new Set(posees.values());
  const comptes2 = new Map();
  for (const [l, c] of cands) if (!posees.has(l) && c.length === 1) comptes2.set(c[0], (comptes2.get(c[0]) ?? 0) + 1);
  for (const [l, c] of cands) if (!posees.has(l) && c.length === 1 && comptes2.get(c[0]) === 1 && !dejaDonnees.has(c[0]) && permise(l, c[0])) { posees.set(l, c[0]); dejaDonnees.add(c[0]); }
  let choix = [];
  if (zone && !aLire.some((l) => cands.get(l).length === 1 && !dansLaZone(cands.get(l)[0]))) {
    const dedans = (l) => cands.get(l).filter(dansLaZone);
    choix = aLire.filter((l) => { const c = dedans(l); return c.length > 0 && c.every((r) => r.texte === c[0].texte); })
      .sort((x, y) => Number(x.position) - Number(y.position))
      .map((l) => ({ l, rangees: dedans(l).map((r) => rs.indexOf(r)).sort((x, y) => x - y) }));
  }
  // Une éco-contribution n'est posée par O que si la zone était déjà prouvée par la règle d'avant (jamais grâce aux nouveaux départages).
  const zoneDAvant = zone && zoneAncienne && zone.debut === zoneAncienne.debut && zone.fin === zoneAncienne.fin;
  for (const [l, i] of appariementParOrdre(choix)) if (!posees.has(l) && !dejaDonnees.has(rs[i]) && (!estEco(l) || zoneDAvant)) { posees.set(l, rs[i]); dejaDonnees.add(rs[i]); }
  // Les bons d'un fournisseur qui a sa règle de repères (rangée « BON n du date » prouvée, voir `bonsParRangee`) : calculés AVANT la pose des lignes, car ils servent aussi à départager des lignes.
  const positions = new Set(lignes.filter((l) => !l.ajoutee_a_la_main).map((l) => Number(l.position)));
  // Les bons ne servent que si l'analyse permet de dire que les lignes sont encore celles lues (comme l'écran).
  const regleBons = colle && Array.isArray(bons) ? regleDeBons(extraction, regles) : null;
  const chantiersParRangee = new Map();
  const ouverturesDeBons = new Set();
  const parRangee = regleBons ? bonsParRangee(rs, entetes, bons, positions, regleBons, chantiersParRangee, ouverturesDeBons) : new Map();
  // L11 : le numéro resserré, le bon entier et le chantier, seulement si la règle du fournisseur les DEMANDE (`blocsDesBons`) ; une erreur : rien de plus, comme avant.
  const blocsDeBons = parRangee.size && typeof regleBons?.blocsDesBons === 'function'
    ? essayer(() => blocsFournisParLaRegle(rs, aLire, parRangee, positions, regleBons, chantiersParRangee), new Map()) : new Map();
  // Départage par le bon (règle propre au fournisseur) : une ligne SANS cadre dont le bon est prouvé (sa rangée « BON n du date » est trouvée) ne cherche sa rangée que dans la zone de SON bon, de cette rangée
  // jusqu'à celle du bon suivant (ou la fin du PDF). Elle n'est posée que si UNE seule rangée candidate y est, jamais déjà donnée, et jamais voulue par une autre ligne du même bon. Jamais de cadre effacé ni déplacé.
  if (parRangee.size) {
    // La zone d'un bon : de sa rangée à la prochaine rangée qui ouvre N'IMPORTE QUEL bon (prouvé ou non), ou aux totaux / au pied de la facture (jamais jusqu'à la fin du PDF).
    const debuts = [...ouverturesDeBons].sort((a, b) => a - b);
    const finDe = (debut) => {
      let fin = debuts.find((d) => d > debut) ?? rs.length;
      for (let i = debut + 1; i < fin; i += 1) if (RE_FIN_DE_BLOC.test(rs[i].n) || RE_FIN_DE_FACTURE.test(rs[i].n)) { fin = i; break; }
      return fin;
    };
    const parBon = new Map();   // bon -> les lignes sans cadre qui y sont rangées
    for (const l of aLire) {
      if (posees.has(l)) continue;
      const b = [...parRangee.keys()].find((x) => Number.isInteger(x.premiere_ligne) && Number.isInteger(x.derniere_ligne) && Number(l.position) >= x.premiere_ligne && Number(l.position) <= x.derniere_ligne);
      if (b) parBon.set(b, [...(parBon.get(b) ?? []), l]);
    }
    for (const [b, ls] of parBon) {
      const debut = parRangee.get(b);
      const fin = finDe(debut);
      // Même garde que l'étape 2 pour une rangée trouvée par écart (signe, sous-total) : seulement dans la zone d'une facture reconnue.
      const choix = new Map(ls.map((l) => [l, (cands.get(l) ?? []).filter((r) => { const i = rs.indexOf(r); return i > debut && i < fin && permise(l, r); })]));
      const voulues = new Map();
      for (const c of choix.values()) if (c.length === 1) voulues.set(c[0], (voulues.get(c[0]) ?? 0) + 1);
      for (const [l, c] of choix) if (c.length === 1 && voulues.get(c[0]) === 1 && !dejaDonnees.has(c[0])) { posees.set(l, c[0]); dejaDonnees.add(c[0]); }
    }
    // L'ordre À L'INTÉRIEUR de la zone d'un bon prouvé (21/12) : des rangées identiques (jumelles) sous le même bon se départagent par l'ordre des lignes de ce bon, comme O (`appariementParOrdre`),
    // sans exiger la zone de la facture (la zone du bon est déjà une preuve). Une ligne déjà posée HORS de la zone de son bon : le découpage est contredit, ce bon n'est pas départagé.
    for (const b of parRangee.keys()) {
      essayer(() => {
        if (!Number.isInteger(b.premiere_ligne) || !Number.isInteger(b.derniere_ligne)) return;
        const debut = parRangee.get(b);
        const fin = finDe(debut);
        const dedans = (r) => { const i = rs.indexOf(r); return i > debut && i < fin; };
        const siennes = aLire.filter((l) => Number(l.position) >= b.premiere_ligne && Number(l.position) <= b.derniere_ligne).sort((x, y) => Number(x.position) - Number(y.position));
        if (siennes.some((l) => posees.has(l) && !dedans(posees.get(l)))) return;
        const ordre = [];
        for (const l of siennes) {
          if (posees.has(l)) { ordre.push({ l, rangees: [rs.indexOf(posees.get(l))] }); continue; }
          if (estEco(l)) continue;
          const c = (cands.get(l) ?? []).filter((r) => dedans(r) && !dejaDonnees.has(r) && permise(l, r));
          if (c.length && c.every((r) => r.texte === c[0].texte)) ordre.push({ l, rangees: c.map((r) => rs.indexOf(r)).sort((x, y) => x - y) });
        }
        const trouvees = appariementParOrdre(ordre);
        for (const [l, i] of trouvees) if (!posees.has(l) && !dejaDonnees.has(rs[i])) { posees.set(l, rs[i]); dejaDonnees.add(rs[i]); }
      }, null);
    }
  }
  // C2b, cause 3 (K3-2, K3-1, puis K3-6 et K3-7) : APRÈS toutes les autres poses (étape 2, O, bons), pour une ligne qui n'avait AUCUNE candidate, jamais une éco-contribution. La rangée trouvée n'est prise que si
  // elle n'est ni déjà donnée, ni candidate d'une autre ligne, ni dans la zone prouvée d'une autre facture, et qu'une seule ligne la veut. Elle n'entre jamais dans `cands` : elle ne peut donc ni
  // retirer une rangée à une autre ligne, ni couper O. Protégé : une erreur ne pose rien.
  essayer(() => {
    const voulues = new Set();
    for (const [l, c] of cands) if (!posees.has(l)) for (const r of c) voulues.add(r);
    const k3 = new Map();
    for (const l of aLire) {
      if (posees.has(l) || !sansCandidate.has(l)) continue;
      let c = essayer(() => candidatesReferenceAilleurs(rs, entetes, l, bons), []);
      if (!c.length) c = essayer(() => candidatesParDebut(rs, entetes, l), []);
      if (!c.length) c = essayer(() => candidatesParPeriode(rs, entetes, l), []);
      if (!c.length) c = essayer(() => candidatesSansParenthese(rs, entetes, l), []);
      if (c.length === 1 && !dejaDonnees.has(c[0]) && !voulues.has(c[0]) && !(zonesAutres.length && chezUneAutre(c[0]))) k3.set(l, c[0]);
    }
    const comptes3 = new Map();
    for (const r of k3.values()) comptes3.set(r, (comptes3.get(r) ?? 0) + 1);
    for (const [l, r] of k3) if (comptes3.get(r) === 1) { posees.set(l, r); dejaDonnees.add(r); }
  }, null);
  // Passage pour une règle de fournisseur qui FOURNIT elle-même les cadres de ses lignes (22/12/2026) : si elle en rend, on les prend ; sinon, ou en cas d'erreur, rien ne change.
  const fournis = essayer(() => cadresFournisParLaRegle(rs, aLire, extraction, regles), null);
  if (fournis) for (const [position, cadre] of fournis) poser('ligne', position, cadre);
  // C2b, cause 7 : le cadre de la ligne s'arrête au tableau des totaux et au mode de règlement de la même rangée ; une erreur : le cadre de la rangée, comme avant.
  else for (const [l, r] of posees) poser('ligne', Number(l.position), essayer(() => cadreDeLigne(r, l, totalImprime(l)), null) ?? cadreDeRangee(r));
  // 2. Les bons : l'en-tête dont le numéro est celui du bon (un seul dans tout le PDF), puis la rangée du chantier dans le bloc de ce bon.
  const parNumero = (b) => rs.map((_, i) => i).filter((i) => entetes[i]?.numero && compact(entetes[i].numero) === compact(b.numero));
  const rangeesDeBons = new Set();
  for (const b of colle && Array.isArray(bons) ? bons : []) {
    if (parRangee.has(b)) {
      const cadre = cadreDeRangee(rs[parRangee.get(b)]);
      if (cadre && !rangeesDeBons.has(parRangee.get(b))) {
        rangeesDeBons.add(parRangee.get(b));
        const demande = blocsDeBons.get(b);
        // L11 : le cadre « bl » est le NUMÉRO du bon ; resserré sur lui quand la règle en donne la place (sinon la rangée, comme avant).
        poser('bl', b.premiere_ligne, demande?.numero ?? cadre);
        // L11 : le bon ENTIER (nature « bon_entier »), un cadre par page, chacun rattaché à la première ligne du bon sur sa page (l'index de la base : un seul cadre par ligne et par nature).
        for (const m of demande?.blocs ?? []) poser('bon_entier', m.position, m.cadre);
        const ch = chantiersParRangee.get(b);
        if (Array.isArray(ch)) poser('chantier', b.premiere_ligne, englobant(ch.map((i) => cadreDeRangee(rs[i]))));   // L11 : nom et adresse du chantier, imprimés au-dessus des bons : un cadre englobant, répété sous chaque bon
        else if (chantiersParRangee.has(b)) { if (ch >= 0) poser('chantier', b.premiere_ligne, cadreDeRangee(rs[ch])); }   // le chantier est écrit sur la rangée d'après (règle du fournisseur) : son propre cadre
        else if (norm(b.chantier)) poser('chantier', b.premiere_ligne, cadre);   // le chantier est écrit sur la même rangée : le même cadre sert aux deux natures
      }
      continue;
    }
    if (!b || typeof b.numero !== 'string' || !compact(b.numero) || !Number.isInteger(b.premiere_ligne) || !positions.has(b.premiere_ligne)) continue;
    const hits = parNumero(b);
    if (hits.length !== 1) continue;
    const debut = hits[0];
    poser('bl', b.premiere_ligne, cadreDeRangee(rs[debut]));
    const chantier = norm(b.chantier);
    if (!chantier) continue;
    let fin = rs.length;
    for (let i = debut + 1; i < rs.length; i += 1) if (entetes[i] || RE_FIN_DE_BLOC.test(rs[i].n)) { fin = i; break; }
    const dans = rs.slice(debut, fin).filter((r) => ` ${r.n} `.includes(` ${chantier} `));
    if (dans.length === 1) poser('chantier', b.premiere_ligne, cadreDeRangee(dans[0]));
  }
  // Une rangée déjà donnée à une ligne ou à un bon n'est jamais la date ni un total de la facture. Les cadres fournis par la règle d'un fournisseur n'ont pas de rangée : comparés à la hauteur.
  const lignesPosees = new Set([...(fournis ? [] : posees.values()), ...[...parRangee.values()].map((i) => rs[i])].map((r) => rs.indexOf(r)));
  const cadresFournis = fournis ? [...fournis.values()] : [];
  const prises = (i) => lignesPosees.has(i) || (cadresFournis.length > 0 && cadresFournis.some((c) => { const m = c.page === rs[i].page ? cadreDeRangee(rs[i]) : null; return m && m.y + m.hauteur / 2 > c.y && m.y + m.hauteur / 2 < c.y + c.hauteur; }));
  return [...sortie, ...enTete(prises)];
}
