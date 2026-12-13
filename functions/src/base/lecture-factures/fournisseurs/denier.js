// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR DENIER ÉNERGIES : ne concerne AUCUNE autre facture.
// Même cadre que simc.js (décision du propriétaire du 07/12/2026 : un fichier par fournisseur, clairement repéré). Reconnu par son SIREN, et la lecture par code n'a lieu que si ce SIREN est
// écrit dans la ligne « SIRET » du pied de page du vendeur (jamais une mention citée ailleurs). JAMAIS par son nom : le nom du vendeur est un LOGO (image), le texte en gras du haut est le nom du CLIENT ;
// le nom du fournisseur est lu dans sa mention légale de pied de page (« <forme> <nom> au capital de … »), jamais écrit en dur ici.
// Mise en page constatée : « B.L N° <numéro> DU <jj/mm/aaaa> » ouvre un groupe de lignes ; une rangée « CHANTIER <nom> » peut suivre ; une ligne =
// « code | désignation | quantité | prix brut | [remise %] | prix net | total HT » (la remise est absente quand il n'y en a pas) ; un seul taux de TVA dans le pied.
// Le PDF mal encodé (police « Mac Roman ») donne « È » pour « é », « ∞ » pour « ° » : `accents` le répare dans les textes gardés.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '329633028';
const NUM = /^-?\d[\d ]*,\d+$/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => rang.split('|').map((c) => c.trim());
const iso = (a, m, j) => `${a}-${m}-${j}`;
// Caractères Mac Roman vus à la place des vrais (le code de l'octet Latin-1 relu en Mac Roman) : « È » = é (0xE9), « Ó » = î (0xEE), « Î » = ë (0xEB), « … » = É (0xC9), etc.
const ACCENTS = { È: 'é', Ë: 'è', Ù: 'ô', Í: 'ê', '‡': 'à', Á: 'ç', Ó: 'î', Î: 'ë', '˚': 'û', '˘': 'ù', '‚': 'â', Ô: 'ï', '…': 'É', '∞': '°', Ä: '€' };
const accents = (s) => String(s ?? '').replace(new RegExp(`[${Object.keys(ACCENTS).join('')}]`, 'g'), (c) => ACCENTS[c]).replace(/\s+/g, ' ').trim();
const RE_CODE = /^[A-Z0-9][A-Z0-9./-]{0,14}$/;

/** Une rangée du tableau, ou null. 5 nombres en fin : quantité, prix brut, remise %, prix net, total ; 4 nombres : sans remise (prix brut = prix net). Chaque découpe est vérifiée par le calcul. */
function ligneDuTableau(c, ttc = false) {
  let k = 0;
  while (k < c.length && NUM.test(c.at(-1 - k))) k += 1;
  for (const n of [5, 4]) {
    if (k < n || c.length - n < 2) continue;
    const v = c.slice(-n).map(nombre);
    const [quantite, brut, ...reste] = v;
    const remise = n === 5 ? reste[0] : null;
    const net = reste.at(-2);
    const total = reste.at(-1);
    // Colonnes imprimées en TTC (en-tête « TTC ») : le prix unitaire est arrondi à quelques décimales, l'écart avec le total grandit avec la quantité (gazole : des centaines de litres).
    const marge = ttc ? Math.abs(quantite) * 0.0005 : 0;
    if (Math.abs(quantite * net - total) > 0.02 + marge) continue;
    if (n === 5 && Math.abs(brut * (1 - remise / 100) - net) > 0.01 + (ttc ? 0.0005 : 0)) continue;
    if (n === 4 && Math.abs(brut - net) > 0.0005) continue;
    const code = RE_CODE.test(c[0]);   // une ligne sans code (« Frais livraison ») : pas de référence, tout le texte est la désignation
    return { reference: code ? c[0] : null, designation: accents(c.slice(code ? 1 : 0, c.length - n).join(' ')), quantite, prix_unitaire_ht: net, remise_pct: remise, total_ht: total, prix_catalogue: brut };
  }
  return null;
}

/** Le client : les rangées du haut jusqu'à l'adresse (première rangée qui commence par un chiffre ou un mot de voie). */
function destinataire(haut) {
  const i = haut.findIndex((r) => /^(\d{1,4}[ ,]|\d{5}\b|(ZA|ZI|Z\.A|RUE|AVENUE|ROUTE|CHEMIN|QUARTIER|BP|LIEU[- ]DIT)\b)/i.test(r));
  const nom = accents((i < 0 ? haut.slice(0, 1) : haut.slice(0, i)).join(' ').replace(/\s*\|\s*/g, ' '));
  const adresse = i < 0 ? null : accents(haut.slice(i).join(' ').replace(/\s*\|\s*/g, ' '));
  return { nom: nom || null, adresse: adresse || null, siret: null, siren: null };
}

function lireDocument(pages) {
  const rangs = pages.flat();
  const tout = rangs.join('\n');
  const entete = rangs.map((r) => /^(\d{2})\/(\d{2})\/(\d{4}) \| (\d+) \| (\d+) \|.*\| (\d{2})\/(\d{2})\/(\d{4}) \|/.exec(r)).find(Boolean);
  // Le SIREN du fournisseur doit être écrit sur la ligne « SIRET » de son pied de page : une mention citée ailleurs (chantier, texte libre) ne suffit pas.
  const rangSiret = rangs.find((r) => /^SIRET\b/.test(r) && new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}(?!\\d)`).test(r));
  const mention = rangs.map((r) => /^(SARL|SAS|SASU|EURL|SA)[ |]+(.+?)[ |]+au[ |]+capital\b/i.exec(r)).find(Boolean);
  const fournisseur = mention ? `${mention[1]} ${mention[2].replace(/\s*\|\s*/g, ' ')}`.replace(/\s+/g, ' ').trim() : null;
  // Un avoir (mot « AVOIR », montants négatifs) : le format réel est inconnu, la lecture de tout le monde décide.
  if (!rangSiret || !fournisseur || /\bAVOIR\b/.test(tout)) return null;
  const numero = entete?.[5] ?? /FACTURE[ |]+:[ |]+(\d+)/.exec(tout)?.[1] ?? null;
  if (!numero) return null;
  const i0 = rangs.findIndex((r) => /^Date \|/.test(r));
  const lignes = [];
  const bons = [];
  let dedans = false;
  let colonnesTtc = false;   // en-tête du tableau écrit « TTC » : prix et totaux de ligne en TTC (le moteur les ramène en HT et le dit)
  for (const [i, rang] of rangs.entries()) {
    if (/^Code \| D\S*signation/.test(rang)) { dedans = true; colonnesTtc = /TTC/.test(`${rang} ${/^Article\b/.test(rangs[i + 1] ?? '') ? rangs[i + 1] : ''}`); continue; }
    if (/^TOTAL HT/.test(rang)) { dedans = false; continue; }
    if (!dedans) continue;
    const b = /^B\.L[ |]+N\S*[ |]+(\S+)[ |]+DU[ |]+(\d{2})\/(\d{2})\/(\d{4})/.exec(rang);
    if (b) { bons.push({ type: 'BL', numero: b[1], date: iso(b[4], b[3], b[2]), commande: null, chantier: null, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length }); continue; }
    const ch = /^CHANTIER[ |]+(.+)$/.exec(rang);
    if (ch && bons.length) { bons.at(-1).chantier = accents(ch[1].replace(/\s*\|\s*/g, ' ')).slice(0, 100) || null; continue; }
    const l = ligneDuTableau(cellules(rang), colonnesTtc);
    if (!l) continue;
    lignes.push(l);
    if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
  }
  const montant = (re) => { const m = re.exec(tout)?.[1]; return m === undefined ? null : nombre(m); };
  const ht = montant(/TOTAL HT:[ |]+(-?[\d ]*,\d\d)/);
  if (ht !== null && ht < 0) return null;
  const tva = montant(/TOTAL TVA:[ |]+(-?[\d ]*,\d\d)/);
  const ttc = montant(/TOTAL TTC:[ |]+(-?[\d ]*,\d\d)/);
  const taux = [...new Set([...tout.matchAll(/^-?[\d ]*,\d\d \| (\d{1,2},\d\d) \| -?[\d ]*,\d\d$/gm)].map((m) => nombre(m[1])))];
  const siret = new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}[ .|]{0,3}(\\d{5})(?!\\d)`).exec(rangSiret);
  const iban = /IBAN[ |:-]*(FR\d{2}(?: ?[0-9A-Z]{4}){5} ?[0-9A-Z]{3})/.exec(tout)?.[1] ?? null;
  const prix = Object.fromEntries(lignes.map((l, i) => [i + 1, l.prix_catalogue]));   // le prix brut imprimé, ligne par ligne (le tableau reflète le PDF)
  return {
    numero, avoir: false, bons, avertissements: taux.length > 1 ? ['taux_tva_multiples'] : [], imprimes: Object.keys(prix).length ? { prix_catalogue: prix } : {},
    lu: {
      fournisseur, adresse_fournisseur: null, siret: siret ? `${SIREN}${siret[1]}` : null, numero,
      date: entete ? iso(entete[3], entete[2], entete[1]) : null, echeance: entete ? iso(entete[8], entete[7], entete[6]) : null, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc, destinataire: destinataire(i0 > 0 ? rangs.slice(0, i0) : []),
      lignes: lignes.map(({ prix_catalogue, ...l }) => ({ ...l, taux_tva: taux.length === 1 ? taux[0] : null })),
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si le numéro de facture n'est pas reconnu (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = lireDocument(pages);   // null : mise en page, SIREN du pied de page ou avoir non reconnus
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

export default Object.freeze({
  id: 'denier',
  nom: 'Denier Énergies',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom : il est dans un logo, et le texte en gras du haut est celui du client
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu ou écrit comme numéro isolé)
  lire,
  consigne: [
    'Consigne propre à ce fournisseur (Denier Énergies) :',
    `- Le nom du vendeur est un logo : lis-le dans les mentions légales du pied de page (SIREN ${SIREN}). Le nom en gras en haut de la page est celui du CLIENT.`,
    '- Chaque « B.L N° … DU … » ouvre un groupe de lignes ; une rangée « CHANTIER … » qui la suit concerne ces lignes.',
    '- Colonnes d\'une ligne : quantité, prix unitaire brut, remise %, prix unitaire net, total HT ; prix_unitaire_ht = le prix NET.',
  ].join('\n'),
});
