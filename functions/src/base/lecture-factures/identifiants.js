// Identifiants du FOURNISSEUR (et SIREN du client) trouvés par le CODE dans le texte d'une facture, sans appel à l'IA (PR « identifiant fournisseur / TVA », 13/12/2026).
// Trois cas constatés sur de vraies factures :
//   L1 : facture française dont le SIREN est écrit sans le mot SIREN/SIRET, dans le pied de page (« … au capital de … - 823171707 - NAF : 749A … ») ;
//   L2 : fournisseur d'un autre pays de l'UE : pas de SIREN, seulement un n° de TVA intracommunautaire (« PL… », « DE… ») qui devient son identifiant ;
//   L7 : SIREN du client écrit seulement dans son n° de TVA (« FR » + clé + SIREN).
// Fonctions PURES : rien n'est lu en base, rien n'est appelé. Un numéro de TVA FRANÇAIS n'est transformé en SIREN que si le SIREN passe la clé de Luhn ET, quand la clé est numérique,
// si la clé de TVA colle : clé = (12 + 3 × (SIREN mod 97)) mod 97. Sinon rien n'est déduit (un avertissement le dit).
// Jamais le numéro d'un tiers (client, affactureur, transporteur) : les lignes qui parlent d'un client ou d'un tiers sont écartées, et deux numéros possibles sans moyen de choisir = aucun.

const chiffres = (v) => String(v ?? '').replace(/\D/g, '');

/** Clé de Luhn (SIREN, SIRET). */
export const cleLuhn = (s) => /^\d+$/.test(s) && [...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0;
export const sirenJuste = (s) => /^\d{9}$/.test(s) && cleLuhn(s);

/** La clé d'un n° de TVA français (deux chiffres) d'après le SIREN. */
export const cleTvaFrancaise = (siren) => String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');

/** Un n° de TVA mis à plat : majuscules, sans espace, point, tiret ni barre. */
export const tvaCompacte = (v) => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/**
 * Lit un n° de TVA français « FR » + 2 caractères de clé + 9 chiffres. Rend null si ce n'est pas la forme d'un n° français.
 * Sinon { tva, siren, raison } : `siren` est rempli seulement si le SIREN est juste (Luhn) et la clé numérique correcte ;
 * `raison` dit pourquoi il ne l'est pas : 'siren_invalide', 'cle_incorrecte' (la clé ne colle pas : rien n'est déduit).
 * Une clé à lettres (ancienne numérotation) ne se vérifie pas : le SIREN est gardé s'il est juste.
 */
export function lireTvaFrancaise(brut) {
  const m = /^FR([0-9A-Z]{2})(\d{9})$/.exec(tvaCompacte(brut));
  if (!m) return null;
  const [tva, cle, siren] = [m[0], m[1], m[2]];
  if (!sirenJuste(siren)) return { tva, siren: null, raison: 'siren_invalide' };
  if (/^\d{2}$/.test(cle) && cle !== cleTvaFrancaise(siren)) return { tva, siren: null, raison: 'cle_incorrecte' };
  return { tva, siren, raison: null };
}

/** Forme du n° de TVA de chaque pays de l'UE (hors France), après le code pays. EL = Grèce. */
const TVA_UE = Object.freeze({
  AT: /^U\d{8}$/, BE: /^[01]\d{9}$/, BG: /^\d{9,10}$/, CY: /^\d{8}[A-Z]$/, CZ: /^\d{8,10}$/, DE: /^\d{9}$/, DK: /^\d{8}$/, EE: /^\d{9}$/, EL: /^\d{9}$/,
  ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/, FI: /^\d{8}$/, HR: /^\d{11}$/, HU: /^\d{8}$/, IE: /^(\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/, IT: /^\d{11}$/, LT: /^(\d{9}|\d{12})$/,
  LU: /^\d{8}$/, LV: /^\d{11}$/, MT: /^\d{8}$/, NL: /^\d{9}B\d{2}$/, PL: /^\d{10}$/, PT: /^\d{9}$/, RO: /^\d{2,10}$/, SE: /^\d{12}$/, SI: /^\d{8}$/, SK: /^\d{10}$/,
});

/** Un n° de TVA d'un AUTRE pays de l'UE (code pays + numéro à la forme du pays) : le n° mis à plat, ou null. La France n'en fait pas partie (voir lireTvaFrancaise). */
export function tvaUeValide(brut) {
  const t = String(brut ?? '').toUpperCase().replace(/[^0-9A-Z+*]/g, '');
  const forme = TVA_UE[t.slice(0, 2)];
  return forme && forme.test(t.slice(2)) ? t : null;
}

const PAYS = ['FR', ...Object.keys(TVA_UE)].join('|');
/** « Étiquette » d'un n° de TVA sur la ligne : exigée pour un n° étranger (deux lettres et des chiffres se croisent trop souvent sans elle). */
const ETIQUETTE_TVA = /\b(tva|vat|ust|mwst|btw|nip|nif|iva|moms|uid|steuer|tax)\b/i;
/** Ligne ou texte voisin qui parle d'un CLIENT ou d'un lieu de livraison : le numéro n'est pas celui du vendeur. */
const MARQUE_CLIENT = /\b(client|destinataire|factur[ée]e? [àa]|adress[ée]e? [àa]|livr[ée]e? [àa]|livraison|acheteur|bill to|ship to|customer)\b/i;
/** Texte d'affacturage, de cession de créance, de transport ou d'assurance : le numéro est celui d'un TIERS. */
const MARQUE_TIERS = /(affactur|factor|cession|cédée?|cedee?|subrog|cessionnaire|transporteur|assureur|mandataire|repr[ée]sentant fiscal|courtier|certificat)/i;
/** Mentions légales du vendeur : capital, RCS, NAF/APE, SIREN/SIRET, TVA intracommunautaire. */
const MARQUE_LEGALE = /(capital|\bRCS\b|\bNAF\b|\bAPE\b|\bSIREN\b|\bSIRET\b|intracom|identifiant)/i;

/** Ligne qui donne le n° de TVA du CLIENT : « N° TVA client », « Client : TVA… », « Facturé à », « Destinataire ». Plus étroit que MARQUE_CLIENT : « Service client » n'en est pas une. */
const MARQUE_TVA_CLIENT = /\b(tva|vat)\b[^|\n]{0,25}\bclient\b|(?<!\bservice )\bclient\b[^|\n]{0,25}\b(tva|vat)\b|\b(factur[ée]e? [àa]|adress[ée]e? [àa]|destinataire|bill to)\b/i;

const lignesDe = (texte) => String(texte ?? '').split(/\r?\n/);
/** Le texte de la ligne `i` avec ses voisines (la mention d'un tiers tient souvent sur plusieurs lignes). */
const voisinage = (lignes, i) => `${lignes[i - 1] ?? ''}\n${lignes[i] ?? ''}\n${lignes[i + 1] ?? ''}`;

/** Tous les n° de TVA écrits dans une ligne, chacun avec sa nature : { tva, pays, francaise? }. Un n° n'est reconnu que s'il a la bonne forme (jamais un mot et des chiffres au hasard). */
function tvaDansLigne(ligne) {
  const sortie = [];
  const re = new RegExp(`(?<![A-Za-z0-9])(${PAYS})[ .\\-|]{0,3}([0-9A-Z+*][0-9A-Z+* .\\-|]{6,20})`, 'g');
  for (const m of ligne.matchAll(re)) {
    const pays = m[1];
    const brut = m[2].toUpperCase().replace(/[^0-9A-Z+*]/g, '');
    // Le plus long préfixe qui a la forme d'un n° du pays (le texte qui suit le numéro est retiré).
    for (let n = Math.min(brut.length, 14); n >= 7; n--) {
      const essai = brut.slice(0, n);
      if (pays === 'FR' ? lireTvaFrancaise(`FR${essai}`) : tvaUeValide(`${pays}${essai}`)) {
        sortie.push(pays === 'FR' ? { pays, ...lireTvaFrancaise(`FR${essai}`), francaise: true } : { pays, tva: `${pays}${essai}`, francaise: false });
        break;
      }
    }
  }
  return sortie;
}

/** Les SIREN (9 chiffres, clé de Luhn juste) d'une ligne, avec le SIRET quand 5 chiffres suivent : { siren, siret? }. Jamais un nombre suivi de « € » ni du mot « capital ». */
function sirenDansLigne(brute) {
  const sortie = [];
  // Les n° de TVA français sont retirés d'abord : le SIREN qui termine « FR 40 552100018 » n'est pas écrit « comme un SIREN » (il compte par sa clé de TVA, voir lireTvaFrancaise).
  const ligne = brute.replace(/(?<![A-Za-z0-9])FR[ .\-|]{0,3}[0-9A-Z]{2}[ .\-|]{0,3}\d{3}[ .\-|]?\d{3}[ .\-|]?\d{3}(?!\d)/g, (m) => ' '.repeat(m.length));
  for (const m of ligne.matchAll(/(?<!\d)(\d{3})[ .|]?(\d{3})[ .|]?(\d{3})(?:[ .|]?(\d{5}))?(?!\d)/g)) {
    const siren = `${m[1]}${m[2]}${m[3]}`;
    const avant = ligne.slice(0, m.index);
    const apres = ligne.slice(m.index + m[0].length);
    if (/capital[^0-9]{0,20}$/i.test(avant) || /^\s*(€|eur\b|euros?\b)/i.test(apres) || /(tel|t[ée]l|fax|iban|bic)[^0-9]{0,6}$/i.test(avant)) continue;
    if (!sirenJuste(siren)) continue;
    const siret = m[4] && cleLuhn(`${siren}${m[4]}`) ? `${siren}${m[4]}` : null;
    sortie.push({ siren, ...(siret ? { siret } : {}) });
  }
  return sortie;
}

const uniques = (liste, cle) => [...new Map(liste.map((x) => [cle(x), x])).values()];

/**
 * Cherche dans le texte les identifiants du VENDEUR. `exclure` : { sirens: [SIREN du client et de l'espace], tvas: [n° de TVA du client] } (jamais pris pour le vendeur).
 * Rend { siret, siren_pied, tva_fr, tva_ue, avertissements } :
 *  - siret : SIRET de 14 chiffres écrit sur une ligne de mentions légales (clé juste), sinon null ;
 *  - siren_pied : SIREN écrit comme un nombre isolé sur une ligne de mentions légales (capital, RCS, NAF, APE, SIREN…), sinon null ;
 *  - tva_fr : { tva, siren, raison } du n° de TVA français du vendeur (siren null si la clé ne colle pas) ;
 *  - tva_ue : n° de TVA d'un autre pays de l'UE (mis à plat) ;
 *  - avertissements : codes (identifiant_ambigu, tva_cle_incorrecte, tva_siren_invalide).
 * Règle d'ancrage : une ligne (ou sa voisine) qui parle d'un client, d'une livraison, d'un affacturage ou d'un transport est écartée ; entre plusieurs numéros possibles,
 * celui des mentions légales gagne ; deux numéros différents qu'on ne sait pas départager = aucun (avertissement).
 */
export function chercherIdentifiantsVendeur(texte, exclure = {}) {
  const lignes = lignesDe(texte);
  const sirensExclus = new Set((exclure.sirens ?? []).map(chiffres).filter(Boolean));
  const tvasExclues = new Set((exclure.tvas ?? []).map(tvaCompacte).filter(Boolean));
  const avertissements = [];
  const tvas = [];
  const sirens = [];
  lignes.forEach((ligne, i) => {
    if (!ligne.trim()) return;
    const ecartee = MARQUE_CLIENT.test(voisinage(lignes, i)) || MARQUE_TIERS.test(voisinage(lignes, i));
    const legale = MARQUE_LEGALE.test(ligne);
    for (const t of tvaDansLigne(ligne)) {
      if (ecartee || tvasExclues.has(t.tva) || (t.siren && sirensExclus.has(t.siren))) continue;
      if (!t.francaise && !ETIQUETTE_TVA.test(`${lignes[i - 1] ?? ''}\n${ligne}`)) continue;
      tvas.push({ ...t, legale: legale || ETIQUETTE_TVA.test(ligne) });
    }
    if (!ecartee && legale) {
      for (const s of sirenDansLigne(ligne)) if (!sirensExclus.has(s.siren)) sirens.push(s);
    }
  });
  const choisir = (candidats, cle, nom) => {
    const distincts = uniques(candidats, cle);
    if (distincts.length > 1) { avertissements.push(`identifiant_ambigu:${nom}`); return null; }
    return distincts[0] ?? null;
  };
  const siretPied = choisir(sirens.filter((s) => s.siret), (s) => s.siret, 'siret');
  const sirenPied = choisir(sirens, (s) => s.siren, 'siren');
  const francaises = choisir(tvas.filter((t) => t.francaise), (t) => t.tva, 'tva');
  const etrangeres = choisir(tvas.filter((t) => !t.francaise), (t) => t.tva, 'tva_ue');
  if (francaises?.raison === 'cle_incorrecte') avertissements.push('tva_cle_incorrecte');
  if (francaises?.raison === 'siren_invalide') avertissements.push('tva_siren_invalide');
  return {
    siret: siretPied?.siret ?? null,
    siren_pied: sirenPied?.siren ?? null,
    tva_fr: francaises ? { tva: francaises.tva, siren: francaises.siren, raison: francaises.raison } : null,
    tva_ue: etrangeres?.tva ?? null,
    avertissements,
  };
}

/**
 * Le SIREN du CLIENT écrit seulement dans son n° de TVA : cherche, sur les lignes qui parlent du client (« N° TVA client », « Adressée à »…), un n° de TVA français
 * dont le SIREN est juste et la clé correcte. Un seul numéro possible, sinon rien (jamais deviné).
 */
export function chercherTvaClient(texte, { exclureSirens = [] } = {}) {
  const lignes = lignesDe(texte);
  const trouves = [];
  lignes.forEach((ligne, i) => {
    if (!MARQUE_TVA_CLIENT.test(ligne)) return;
    if (MARQUE_TIERS.test(voisinage(lignes, i))) return;
    for (const t of tvaDansLigne(ligne)) if (t.francaise && t.siren && !exclureSirens.includes(t.siren)) trouves.push(t);
  });
  const distincts = uniques(trouves, (t) => t.tva);
  return distincts.length === 1 ? distincts[0] : null;
}
