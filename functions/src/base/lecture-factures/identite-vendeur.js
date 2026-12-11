// Le SIREN du VENDEUR lu dans le texte d'un PDF, SANS IA (action « Relire le nom et le SIRET », 11/12/2026). Réécriture du filet de la PR 1059, retiré par la PR 1063 (il posait de faux SIREN).
// Fonction pure : aucune base, aucun réseau. Un SIREN faux est pire qu'un SIREN absent : on part de ce qui est PERMIS, et au moindre doute on ne rend rien, en disant pourquoi.
//
// Un SIREN n'est rendu que si TOUT ceci est vrai :
//   1. le SIREN du client (notre espace) est connu : sans lui, impossible d'être sûr de ne pas le prendre ;
//   2. hors celui du client, le PDF ne porte qu'UNE entreprise (aucun autre SIREN, SIRET, RCS ou numéro de TVA français : ni affactureur, ni assureur, ni transporteur) ;
//   3. ce SIREN est écrit sous DEUX formes différentes au moins, dont un SIRET (14 chiffres) ou un numéro de TVA français à la clé juste (la contre-preuve) ;
//   4. il n'apparaît jamais dans le bloc du client ou d'un tiers (« Facturé à », « Livré à », « Client : », « Cédé à »…, avec ou sans accents) ;
//   5. une de ces deux preuves est rangée à côté du NOM du fournisseur, et entre les deux (lignes du nom et du numéro comprises) il n'y a que du permis :
//      forme juridique, capital, adresse, contact, mentions légales. Un autre nom, un mot inconnu : rien.

/** Combien de rangées au plus entre le nom du fournisseur et la preuve. */
export const RANGEES_MAX_NOM_PREUVE = 6;
const ZONE_CLIENT = 7;   // la rangée du repère et les six suivantes
const ZONE_TIERS = 4;

export const MOTIFS_IDENTITE = Object.freeze({
  sans_siren_client: 'Le SIREN de votre entreprise n’est pas renseigné (Réglages de la maison) : sans lui, on risquerait de prendre le vôtre pour celui du fournisseur.',
  sans_texte: 'Ce PDF est une image : il n’y a pas de texte à relire.',
  aucun_numero: 'Aucun SIREN, SIRET ou numéro de TVA du fournisseur n’est écrit dans ce PDF.',
  plusieurs_entreprises: 'Le PDF porte les numéros de plusieurs entreprises : impossible de savoir lequel est celui du fournisseur.',
  numero_faux: 'Le numéro écrit dans le PDF ne passe pas le contrôle (clé fausse).',
  bloc_client: 'Le numéro est écrit près de la partie du client ou d’un autre organisme : il n’est peut-être pas celui du fournisseur.',
  sans_contre_preuve: 'Un seul numéro, sans contre-preuve : il faut le retrouver sous une deuxième forme (SIRET ou numéro de TVA du fournisseur).',
  sans_nom: 'Le nom du fournisseur n’est pas connu : impossible de vérifier que le numéro est le sien.',
  nom_du_client: 'Le nom lu comme fournisseur est celui de votre entreprise.',
  nom_pas_a_cote: 'Le numéro n’est pas écrit à côté du nom du fournisseur (ou d’autres mots les séparent) : on ne peut pas être sûr qu’il est le sien.',
});
const rien = (motif, plus = {}) => ({ ok: false, motif, message: MOTIFS_IDENTITE[motif], ...plus });

export const cleLuhn = (s) => [...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0;
/** La clé d'un numéro de TVA français se calcule à partir du SIREN. */
export const cleTva = (siren) => String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');

/** Sans accents, en minuscules, apostrophes et espaces normalisés. Les « | » (colonnes) sont gardés. */
export const normaliser = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[‘’`´]/g, "'").replace(/\s+/g, ' ').trim();
const chiffres = (s) => String(s).replace(/\D/g, '');

// ------------------------------------------------------------------ les formes permises d'un numéro
const NEUF = '\\d{3}[ .]?\\d{3}[ .]?\\d{3}';
const FIN = '(?![ .]?\\d)';
const SEP = "[ :.|n°\\-]{0,10}(?:numero[ :.|]{0,3})?";
const FORMES = [
  { genre: 'siret', re: () => new RegExp(`\\bsiret\\b${SEP}(?<!\\d)(${NEUF}[ .]?\\d{5})${FIN}`, 'g') },
  { genre: 'siren', re: () => new RegExp(`\\b(?:siren|siret)\\b${SEP}(?<!\\d)(${NEUF})${FIN}`, 'g') },
  { genre: 'rcs', re: () => new RegExp(`\\br\\.? ?c\\.? ?s\\b\\.?[a-z' .:|\\-]{0,40}?(?<!\\d)(${NEUF})${FIN}`, 'g') },
  { genre: 'rcs', re: () => new RegExp(`(?<![\\d.])(${NEUF}) r\\.? ?c\\.? ?s\\b\\.?(?: [a-z'\\-]+)?`, 'g') },
];
const RE_TVA = () => /(?<![a-z0-9])fr[ .]?([0-9a-hj-np-z]{2})[ .]?(\d{3}[ .]?\d{3}[ .]?\d{3})(?![ .]?\d)(?![a-z])/g;
const RE_APE = /\b(?:code )?(?:ape|naf)(?: ?\/ ?naf)?[ :.|]{0,4}\d{2}\.?\d{2} ?[a-z]\b/g;

/** Les numéros d'une rangée : { genre, siren, siret, juste, texte }. */
function numerosDe(rangee, precedente) {
  const trouves = [];
  for (const { genre, re } of FORMES) {
    for (const m of rangee.matchAll(re())) {
      const n = chiffres(m[1]);
      const siren = n.slice(0, 9);
      trouves.push({ genre, siren, siret: genre === 'siret' ? n : null, juste: cleLuhn(siren) && (genre !== 'siret' || cleLuhn(n)), texte: m[0] });
    }
  }
  // Un numéro de TVA ne compte que si le mot TVA (ou VAT) est sur la rangée ou la précédente : un IBAN commence aussi par « FR ».
  if (/\b(?:tva|vat|intracom\w*)\b/.test(`${precedente} ${rangee}`)) {
    for (const m of rangee.matchAll(RE_TVA())) {
      const siren = chiffres(m[2]);
      // Clé à lettres (rare) : elle ne se vérifie pas ici, le numéro ne prouve rien mais compte comme « une entreprise nommée ».
      const verifiable = /^\d{2}$/.test(m[1]);
      trouves.push({ genre: verifiable ? 'tva' : 'tva_non_verifiee', siren, siret: null, juste: cleLuhn(siren) && (!verifiable || m[1] === cleTva(siren)), texte: m[0] });
    }
  }
  return trouves;
}

// ------------------------------------------------------------------ les blocs où un numéro n'est PAS celui du vendeur (texte déjà sans accents)
const REPERES_CLIENT = [
  /\bfactur(?:e|ee|er) a\b(?! (?:regler|payer|echeance|ce jour|reception))/,
  /\badresse(?: de)? (?:facturation|livraison|facture)\b/,
  /\b(?:livre|livree|livrer|livraison|expedie|expediee) a\b/,
  /\b(?:lieu|bon) de livraison ?[:|]/,
  /\b(?:bill(?:ed)?|ship(?:ped)?|sold|invoice) to\b/,
  /\b(?:destinataire|acheteur|donneur d'ordre|a l'attention de|adresse(?:e)? a)\b/,
  /\b(?:votre|vos) (?:n[o° .]* ?)?(?:de )?(?:tva|siret|siren|identifiant|references?|coordonnees)\b/,
  /\b(?:tva|siret|siren)(?: intracom\w*)?(?: du)? client\b/,
  // « Client : », « Client » seul dans sa colonne ou en tête de rangée ; « N° client », « Code client », « Réf. client » n'en sont pas.
  /(?:^|\|) ?(?:le )?client\b/,
  /(?<!(?:\bn|\bno|n°|\bnum|\bnumero|\bcode|\bref|\bref\.|\breference|\bcompte|\bservice|\brelation|\bespace) ?)\bclient ?:/,
  /\bdoit ?[:|]/,
];
const REPERES_TIERS = [/\baffactur/, /\bsubrog/, /\bcede(?:e|es)? a\b/, /\bfactor\b/, /\ba l'ordre de\b/, /\bpour le compte d[e']/, /\b(?:assureur|assurance|assure aupres|garantie decennale|decennale)\b/,
  /\b(?:transporteur|mandataire|eco-?organisme|societe mere|maison mere|filiale|imprime par|logiciel)\b/];

// ------------------------------------------------------------------ ce qui est PERMIS à côté du nom
const MOTS_PERMIS = new Set(('sas sasu sarl eurl sa snc sci scop selarl earl ei eirl s a r l societe ste ets etablissements entreprise au capital social de du d variable euros euro eur € k '
  + 'siege rcs siren siret tva intracommunautaire intracom intra communautaire n n° no numero num code ape naf id identifiant identification vat fr france et b').split(' '));
const VOIE = "(?:rue|avenue|av\\.?|bd\\.?|boulevard|allees?|chemin|route|impasse|place|cours|quai|lotissement|zone|za|zi|zac|parc|quartier|hameau|lieu[- ]dit|faubourg|square|voie|rn ?\\d+|rd ?\\d+)";
const SEGMENTS_PERMIS = [
  new RegExp(`^(?:\\d{1,5}(?: ?(?:bis|ter))?,? )?${VOIE}(?![a-z])[a-z0-9' .\\-]{0,60}$`),
  /^(?:za|zi|zac|bp|cs|tsa) ?\d+[a-z' \-]{0,40}$/,
  /^(?:f-? ?)?\d{5} [a-z' .\-]{2,40}?(?: cedex(?: ?\d{1,3})?)?$/,
  /^cedex(?: ?\d{1,3})?$/,
  /^\d{1,5}(?: ?(?:bis|ter))?$/,
  /^(?:tel|telephone|fax|mobile|portable|port)\.? ?:? ?\+?[\d .()\-]{6,24}$/,
  /^\+?[\d .()]{10,20}$/,
  /^(?:(?:e-?mail|mail|courriel|web|site(?: web| internet)?) ?:? ?)?(?:[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+|(?:https?:\/\/)?(?:www\.)?[\w\-]+(?:\.[\w\-]+)*\.(?:fr|com|net|eu|org|pro)\/?)$/,
  /^(?:au )?capital(?: social)?(?: variable)?(?: de)? ?:? ?[\d .,]+ ?(?:€|euros?|eur|k€)?$/,
];

/** Une rangée est « propre » si, une fois retirés le nom du fournisseur et les numéros reconnus, chaque morceau restant est permis. Un nom du client la salit toujours. */
function rangeePropre(rangee, numeros, motifNom, nomsClient) {
  if (nomsClient.some((n) => n.test(rangee))) return false;
  let reste = rangee.replace(new RegExp(motifNom, 'g'), ' | ');
  for (const n of numeros) reste = reste.replace(n.texte, ' | ');
  reste = reste.replace(RE_APE, ' | ').replace(/\bsiege(?: social)? ?:/g, ' | ');
  return reste.split(/\||;|•|·|,(?!\d)| [-–—\/] |[()]/).every((brut) => {
    const s = brut.replace(/^[\s:.\-–—\/*]+|[\s:.\-–—\/*]+$/g, '');
    if (!s) return true;
    // Une « adresse » qui porte une forme juridique est le nom d'une autre société (« Route Service SARL »).
    if (!/\b(?:sarl|sas|sasu|eurl|sci|snc|ets|societe|etablissements)\b/.test(s) && SEGMENTS_PERMIS.some((re) => re.test(s))) return true;
    return s.split(/[ :.'\/\-]+/).filter(Boolean).every((mot) => MOTS_PERMIS.has(mot) || /^[\d,]+(?:€|k€)?$/.test(mot));
  });
}

const FORMES_JURIDIQUES = new Set(['sas', 'sasu', 'sarl', 'eurl', 'sa', 'sci', 'snc', 'scop', 'selarl', 'earl', 'gaec', 'ei', 'eirl', 'ets', 'etablissements', 'societe', 'ste']);
const motsDuNom = (nom) => normaliser(String(nom ?? '').replace(/\([^)]*\)/g, ' ').replace(/(?<=\b\p{L})\./gu, '')).split(/[^a-z0-9]+/).filter((m) => m && !FORMES_JURIDIQUES.has(m));
/** Le nom en mots entiers ; entre deux mots : espaces, tiret, point, apostrophe, &. `null` si le nom est trop court pour prouver quelque chose. */
function motifDuNom(nom) {
  const mots = motsDuNom(nom);
  if (mots.join('').length < 3) return null;
  return `(?<![a-z0-9])${mots.join("[ .'&\\-]{1,3}")}(?![a-z0-9])`;
}

/**
 * Cherche le SIREN du vendeur. `pages` : les rangées de chaque page (lirePdf().rangs). `nom` : le nom du fournisseur lu sur la facture.
 * `client` : { sirens: [], noms: [] } (notre entreprise, et le destinataire lu).
 * Rend { ok: true, siren, siret (ou null), preuves: ['siret', 'tva', …] } ou { ok: false, motif, message } ; avec `sans_nom`, `siren` dit quel numéro attend un nom.
 */
export function chercherSirenVendeur({ pages, nom, client = {} }) {
  const sirensClient = new Set((client.sirens ?? []).map((s) => chiffres(s ?? '').slice(0, 9)).filter((s) => s.length === 9));
  if (!sirensClient.size) return rien('sans_siren_client');
  const rangees = (Array.isArray(pages) ? pages : []).map((p) => (Array.isArray(p) ? p : []).map(normaliser));
  if (rangees.flat().join('').replace(/[ |]/g, '').length < 30) return rien('sans_texte');

  const numeros = rangees.map((p) => p.map((r, i) => numerosDe(r, p[i - 1] ?? '')));
  const tous = numeros.flatMap((p, page) => p.flatMap((l, rang) => l.map((n) => ({ ...n, page, rang }))));
  const autres = tous.filter((n) => !sirensClient.has(n.siren));
  const sirens = [...new Set(autres.map((n) => n.siren))];
  if (!sirens.length) return rien('aucun_numero');
  if (sirens.length > 1) return rien('plusieurs_entreprises');
  const [siren] = sirens;
  if (autres.some((n) => !n.juste)) return rien('numero_faux');

  // Les blocs du client et des tiers : le numéro n'y apparaît NULLE PART, sinon rien.
  const dansUnBloc = ({ page, rang }) => {
    const p = rangees[page];
    for (let i = rang; i >= 0 && i > rang - ZONE_CLIENT; i -= 1) {
      if (REPERES_CLIENT.some((re) => re.test(p[i]))) return true;
      if (i > rang - ZONE_TIERS && REPERES_TIERS.some((re) => re.test(p[i]))) return true;
    }
    return false;
  };
  if (autres.some(dansUnBloc)) return rien('bloc_client');

  const genres = new Set(autres.map((n) => n.genre).filter((g) => g !== 'tva_non_verifiee'));
  const contrePreuves = autres.filter((n) => n.genre === 'siret' || n.genre === 'tva');
  if (genres.size < 2 || !contrePreuves.length) return rien('sans_contre_preuve');

  const motif = motifDuNom(nom);
  if (!motif) return rien('sans_nom', { siren });
  const nomsClient = (client.noms ?? []).map(motifDuNom).filter(Boolean);
  const nomNu = motsDuNom(nom).join(' ');
  if ((client.noms ?? []).some((n) => motsDuNom(n).join(' ') === nomNu)) return rien('nom_du_client');
  const reClient = nomsClient.map((m) => new RegExp(m));
  const propre = (page, rang) => rangeePropre(rangees[page][rang], numeros[page][rang], motif, reClient);
  const aCoteDuNom = contrePreuves.some(({ page, rang }) => rangees[page].some((r, i) => {
    if (Math.abs(i - rang) > RANGEES_MAX_NOM_PREUVE || !new RegExp(motif).test(r)) return false;
    for (let k = Math.min(i, rang); k <= Math.max(i, rang); k += 1) if (!propre(page, k)) return false;
    return true;
  }));
  if (!aCoteDuNom) return rien('nom_pas_a_cote');

  const sirets = [...new Set(autres.map((n) => n.siret).filter(Boolean))];
  return { ok: true, siren, siret: sirets.length === 1 ? sirets[0] : null, preuves: ['siret', 'tva', 'siren', 'rcs'].filter((g) => genres.has(g)) };
}
