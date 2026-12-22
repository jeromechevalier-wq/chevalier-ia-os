// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR DURANCE BÉTON (béton prêt à l'emploi) : ne concerne AUCUNE autre facture.
// Voulu par le propriétaire le 22/12/2026 : « La facture de béton est particulièrement mal faite. Il lui faut un code spécifique. N'essaye pas de généraliser cette facture. »
// TOUT ce qui touche à ce fournisseur vit ici : la lecture par le code, les livraisons, la ville, les taxes et le gasoil, ET le repérage des cadres jaunes de ses lignes (`cadresDeLignes`).
// La règle commune (reperes.js) ne fait que prendre les cadres que ce fichier lui donne, sinon elle travaille comme avant ; rien de ce fichier n'y est écrit.
// Même cadre que simc.js, denier.js et sylvestre.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement, et la lecture par code n'a lieu que si ce SIREN est écrit
// sur la rangée « SIRET » du vendeur (jamais une mention citée ailleurs). Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures : un document par PDF, une page ; pas de numéro de bon : une rangée « jj/mm | - | VILLE | RÉF | quantité | prix | total » est un béton ET ouvre une livraison,
// qui prend les lignes du dessous jusqu'à la livraison suivante ; les autres lignes sont imprimées sur DEUX rangées (« TEXTE | RÉF » puis les chiffres, ou « TEXTE » puis « RÉF | chiffres »,
// suivies de rangées d'explication sans chiffres) ; un montant à espace de milliers sort en deux cellules (« 1 | 000,00 ») ; des mots sont coupés en cellules (lettre accentuée, lettre seule) ;
// les taxes et le gasoil viennent à la fin, hors de toute livraison. Dans le doute, le code s'abstient : la lecture de tout le monde prend le relais (avec la consigne ci-dessous).
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '007050149';
const LIBELLE_LIEU = 'Lieu';
const LIEU_MAX = 60;
const DECIMAL = /^\d{1,3},\d{2}$/;
const RE_REF = /^[A-Z][A-Z0-9]{2,11}$/;
// Les lignes « hors articles » de ce fournisseur, reconnues par le premier mot de LEUR désignation : taxes et indexation du gasoil.
const RE_FRAIS = /^(?:TAXES?|INDEXATION)\b/;
const RE_ENTETE_TABLEAU = /^Lieu de Livraison\b/;
const RE_FIN_TABLEAU = /^Total HT\b/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;

/**
 * Les cellules recollées en un texte, comme imprimé : le lecteur de PDF coupe les mots autour d'une lettre accentuée (« OBLIG | É | S » = « OBLIGÉS »), sort une lettre seule qui est un vrai mot
 * (« X | À | Y » = « X À Y ») et une consonne seule de fin de mot (« TAXE | S » = « TAXES »). Règle : une lettre accentuée seule (sauf « à ») se colle aux deux voisines ; une autre lettre seule
 * (sauf « a » et « y », qui sont des mots) se colle à la précédente ; sinon une espace.
 */
export function recoller(cs) {
  let s = '';
  let collerSuivante = false;
  for (const [k, c] of cs.entries()) {
    const lettre = /^\p{L}$/u.test(c);
    const accent = lettre && /[^a-z]/i.test(c) && !/^[àÀ]$/.test(c);
    if (k === 0) s = c;
    else if (accent) s += c;
    else if (collerSuivante || (lettre && !/^[aAyYàÀ]$/.test(c))) s += c;
    else s += ` ${c}`;
    collerSuivante = accent;
  }
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Les trois nombres de fin d'une rangée (quantité, prix, total), un millier coupé en deux cellules recollé, la découpe choisie par le calcul (quantité × prix = total au centime).
 * Rend { quantite, prix, total, reste (les cellules d'avant) }, ou null (aucune découpe, ou deux découpes possibles : on ne choisit pas).
 */
function queue(c) {
  const lire = (k) => {
    if (k < 0 || !DECIMAL.test(c[k])) return [];
    const s = [[nombre(c[k]), k]];
    if (k >= 1 && /^\d{3},\d{2}$/.test(c[k]) && /^\d{1,3}$/.test(c[k - 1])) s.push([nombre(c[k - 1] + c[k]), k - 1]);
    return s;
  };
  const solutions = [];
  for (const [total, it] of lire(c.length - 1)) {
    for (const [prix, ip] of lire(it - 1)) {
      for (const [quantite, iq] of lire(ip - 1)) if (cts(quantite * prix) === cts(total)) solutions.push({ quantite, prix, total, reste: c.slice(0, iq) });
    }
  }
  return solutions.length === 1 ? solutions[0] : null;
}

/** La rangée datée « jj/mm | - | VILLE | RÉF | chiffres » : { jour, mois, lieu, reference, quantite, prix, total }, ou null. La ville peut tenir en plusieurs cellules et contenir un tiret. */
function rangeeDatee(c) {
  const q = queue(c);
  const d = q && /^(\d{2})\/(\d{2})$/.exec(q.reste[0] ?? '');
  if (!d || q.reste[1] !== '-' || q.reste.length < 4) return null;
  const reference = q.reste.at(-1);
  if (!RE_REF.test(reference) || !/\d/.test(reference)) return null;
  const lieu = recoller(q.reste.slice(2, -1)).slice(0, LIEU_MAX).trim();
  if (!lieu) return null;
  return { jour: d[1], mois: d[2], lieu, reference, quantite: q.quantite, prix: q.prix, total: q.total };
}

/**
 * Les lignes du tableau, dans l'ordre imprimé : [{ rangees: [indices dans `textes`], date: { jour, mois, lieu } | null, reference, designation, quantite, prix, total }], plus `nonComprises`
 * (rangées chiffrées que le code ne comprend pas : la lecture ne tombera pas juste, rien n'est perdu en silence). `textes` : le texte de toutes les rangées, dans l'ordre. Un seul tableau attendu.
 */
function tableau(textes) {
  const debuts = textes.map((t, i) => (RE_ENTETE_TABLEAU.test(t) ? i : -1)).filter((i) => i >= 0);
  if (debuts.length !== 1) return null;
  const debut = debuts[0];
  const fin = textes.findIndex((t, i) => i > debut && RE_FIN_TABLEAU.test(t));
  if (fin < 0) return null;
  const lignes = [];
  let nonComprises = 0;
  const chiffree = (c) => c.some((x) => DECIMAL.test(x));
  for (let i = debut + 1; i < fin; i += 1) {
    const c = cellules(textes[i]);
    // Forme a : tout sur une rangée, la rangée datée (un béton, qui ouvre une livraison).
    if (chiffree(c)) {
      const d = rangeeDatee(c);
      if (d) lignes.push({ rangees: [i], date: { jour: d.jour, mois: d.mois, lieu: d.lieu }, reference: d.reference, designation: `${d.reference} ${d.jour}/${d.mois} - ${d.lieu}`, quantite: d.quantite, prix: d.prix, total: d.total });
      else nonComprises += 1;
      continue;
    }
    const suivante = i + 1 < fin ? cellules(textes[i + 1]) : [];
    // Une rangée « jj/mm - LIEU » sans ses chiffres : une rangée datée sortie en deux morceaux. Jamais lue comme une ligne ordinaire (elle perdrait sa livraison) : non comprise.
    if (/^\d{2}\/\d{2}\s*-/.test(c.join(' '))) {
      nonComprises += 1;
      if (chiffree(suivante)) i += 1;
      continue;
    }
    const q = chiffree(suivante) ? queue(suivante) : null;
    // Forme b : « TEXTE | RÉF » puis une rangée faite SEULEMENT des trois nombres.
    if (q && q.reste.length === 0 && c.length >= 2 && RE_REF.test(c.at(-1))) {
      lignes.push({ rangees: [i, i + 1], date: null, reference: c.at(-1), designation: recoller(c.slice(0, -1)), quantite: q.quantite, prix: q.prix, total: q.total });
      i += 1;
      continue;
    }
    // Forme c : « TEXTE » puis « RÉF | nombres ».
    if (q && q.reste.length === 1 && RE_REF.test(q.reste[0])) {
      lignes.push({ rangees: [i, i + 1], date: null, reference: q.reste[0], designation: recoller(c), quantite: q.quantite, prix: q.prix, total: q.total });
      i += 1;
    }
    // Sinon : une rangée d'explication sans chiffres, jamais une ligne.
  }
  return { lignes, nonComprises, fin };
}

/** Les totaux de la rangée sous « Total HT | Total TVA … » : [HT, TVA, TTC, …], milliers recollés ; null si HT + TVA ≠ TTC au centime. */
function totaux(rang) {
  const c = cellules(rang);
  const v = [];
  for (let k = 0; k < c.length; k += 1) {
    if (/^\d{1,3}$/.test(c[k]) && /^\d{3},\d{2}$/.test(c[k + 1] ?? '')) { v.push(nombre(c[k] + c[k + 1])); k += 1; } else if (DECIMAL.test(c[k])) v.push(nombre(c[k])); else return null;
  }
  return v.length >= 3 && cts(v[0]) + cts(v[1]) === cts(v[2]) ? v : null;
}

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page, SIREN du vendeur, numéro non reconnus, ou avoir : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const rangs = pages.flat();
  const tout = rangs.join('\n');
  const rangSiret = rangs.find((r) => /^SIRET\b/.test(r) && new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}(?!\\d)`).test(r));
  // Un avoir : aucun n'a été vu chez ce fournisseur, sa mise en page est inconnue : pas de supposition (décision du propriétaire du 22/12/2026).
  if (!rangSiret || /\bAVOIR\b/.test(tout)) return null;
  const fournisseur = /^[A-Z][A-Z' -]{2,60}$/.test(rangs[0] ?? '') ? rangs[0].trim() : null;
  const iEntete = rangs.findIndex((r) => /facture \| Date \| Code client$/.test(r));
  const entete = iEntete < 0 ? null : rangs.slice(iEntete + 1, iEntete + 4).map((r) => /^(\d{2} \d{2} \d{3,4}) \| (\d{2})\/(\d{2})\/(\d{4}) \|/.exec(r)).find(Boolean);
  if (!fournisseur || !entete) return null;
  const [, numero, jourF, moisF, anneeF] = entete;
  const t = tableau(rangs);
  if (!t || !t.lignes.length) return null;
  // Un total imprimé négatif : un avoir qui ne dit pas son nom, la lecture de tout le monde décide.
  if (/(?:^|\| )-\d/.test(rangs[t.fin + 1] ?? '')) return null;
  const tot = totaux(rangs[t.fin + 1]);
  const tauxLu = /\bTotal TVA (\d{1,2}(?:,\d+)?) %/.exec(rangs[t.fin] ?? '');
  const taux = tauxLu ? nombre(tauxLu[1]) : null;
  const echeance = /^DATE \|.*ANCE : \| (\d{2})\/(\d{2})\/(\d{4})$/.exec(rangs.find((r) => /^DATE \|.*ANCE : \|/.test(r)) ?? '');
  const siret = new RegExp(`(?<!\\d)${SIREN.slice(0, 3)}[ .|]{0,3}${SIREN.slice(3, 6)}[ .|]{0,3}${SIREN.slice(6)}[ .|]{0,3}(\\d{5})(?!\\d)`).exec(rangSiret);
  const lignes = [];
  const bons = [];
  const frais = {};
  const vus = new Map();
  for (const l of t.lignes) {
    if (l.date) {
      // Une livraison sans numéro imprimé : son numéro est fabriqué « jj/mm - VILLE », STABLE d'une lecture à l'autre ; même date et même ville deux fois : « (2) », « (3) ».
      const cle = numeroDeLivraison(l.date);
      const n = (vus.get(cle) ?? 0) + 1;
      vus.set(cle, n);
      // L'année de la facture ; l'année d'avant si le mois de la livraison est après celui de la facture (comme simc.js).
      const annee = Number(anneeF) - (Number(l.date.mois) > Number(moisF) ? 1 : 0);
      bons.push({ type: 'LIV', numero: n > 1 ? `${cle} (${n})` : cle, date: iso(annee, l.date.mois, l.date.jour), commande: null, chantier: l.date.lieu, libelle_chantier: LIBELLE_LIEU,
        premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length });
    }
    const estFrais = !l.date && RE_FRAIS.test(l.designation);
    lignes.push({ reference: l.reference, designation: l.designation, quantite: l.quantite, prix_unitaire_ht: l.prix, total_ht: l.total, ...(estFrais ? { frais: true } : {}) });
    // Taxes et gasoil : « hors articles » (le moteur leur retire quantité et prix), mais la quantité et le prix imprimés sont gardés à part, par position, pour l'écran.
    if (estFrais) frais[lignes.length] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
    else if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
  }
  return {
    numero, avoir: false, bons, nonComprises: t.nonComprises, avertissements: t.nonComprises ? ['lecture_par_code_incomplete'] : [],
    imprimes: Object.keys(frais).length ? { frais_imprimes: frais } : {},
    lu: {
      fournisseur, adresse_fournisseur: null, siret: siret ? `${SIREN}${siret[1]}` : null, numero,
      date: iso(anneeF, moisF, jourF), echeance: echeance ? iso(echeance[3], echeance[2], echeance[1]) : null, iban: null,
      total_ht: tot?.[0] ?? null, total_tva: tot?.[1] ?? null, total_ttc: tot?.[2] ?? null,
      // Le client est imprimé en morceaux, mêlés aux coordonnées du vendeur : rien n'est deviné (la lecture de tout le monde ne s'en sert pas pour décider).
      destinataire: { nom: null, adresse: null, siret: null, siren: null },
      lignes: lignes.map((l) => ({ ...l, taux_tva: taux })),
    },
  };
}

/** Le numéro fabriqué d'une livraison (sans le suffixe des doublons) : « jj/mm - VILLE ». */
const numeroDeLivraison = (d) => `${d.jour}/${d.mois} - ${d.lieu}`;

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

/**
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadres des livraisons) : la rangée datée ouvre une livraison. Rend { type: 'LIV', numero (sans suffixe), jour, mois, commande, chantier }, ou null.
 */
function rangeeDeBon(texte) {
  const d = rangeeDatee(cellules(texte));
  return d ? { type: 'LIV', numero: numeroDeLivraison(d), jour: d.jour, mois: d.mois, commande: null, chantier: d.lieu } : null;
}

const normRef = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');
/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier repère LUI-MÊME les rangées de chaque ligne de son tableau, et ne rend des cadres que si TOUT est prouvé :
 * autant de lignes dans le tableau que de lignes lues (`lignes`, sans les lignes ajoutées à la main), et pour chaque rang, dans l'ordre, même référence et même montant HT lu, au centime ;
 * une ou deux rangées qui se suivent sur la même page, jamais données deux fois. Chaque ligne reçoit UN cadre : la rangée entière, texte ET chiffres (les deux rangées quand le nom est imprimé plus haut).
 * Rend Map(position → cadre), ou null (un seul contrôle qui échoue : la règle commune travaille seule, comme avant).
 * `rangees` : les rangées du PDF ({ texte, page, … }) ; `cadreDeRangee` : la fonction commune qui donne le cadre d'une rangée.
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length || typeof cadreDeRangee !== 'function') return null;
  const t = tableau(rangees.map((r) => r.texte));
  if (!t) return null;
  const lues = [...lignes].sort((a, b) => Number(a.position) - Number(b.position));
  if (t.lignes.length !== lues.length || new Set(lues.map((l) => Number(l.position))).size !== lues.length) return null;
  const prises = new Set();
  const sortie = new Map();
  for (const [k, x] of t.lignes.entries()) {
    const l = lues[k];
    if (!Number.isInteger(Number(l.position)) || normRef(x.reference) !== normRef(l.reference_fournisseur)) return null;
    if (l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '' || cts(x.total) !== cts(l.montant_ht)) return null;
    const idx = x.rangees;
    if (idx.some((i) => prises.has(i) || !rangees[i]) || (idx.length === 2 && (idx[1] !== idx[0] + 1 || rangees[idx[0]].page !== rangees[idx[1]].page))) return null;
    const cadres = idx.map((i) => cadreDeRangee(rangees[i]));
    if (cadres.some((c) => !c)) return null;
    idx.forEach((i) => prises.add(i));
    const x1 = Math.min(...cadres.map((c) => c.x));
    const y1 = Math.min(...cadres.map((c) => c.y));
    const x2 = Math.max(...cadres.map((c) => c.x + c.largeur));
    const y2 = Math.max(...cadres.map((c) => c.y + c.hauteur));
    const r4 = (v) => Math.round(v * 10000) / 10000;
    sortie.set(Number(l.position), { page: cadres[0].page, x: r4(x1), y: r4(y1), largeur: r4(x2 - x1), hauteur: r4(y2 - y1) });
  }
  return sortie;
}

const REF = 'PR B5';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'durance',
  nom: 'Durance Béton',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,      // cadres jaunes des livraisons et de leur ville (reperes.js)
  cadresDeLignes,   // cadres jaunes des lignes, repérés par ce fichier (reperes.js les prend tels quels)
  consigne: [
    'Consigne propre à ce fournisseur (Durance Béton) :',
    '- Chaque rangée « jj/mm - LIEU » est un béton ET ouvre une livraison : les lignes du dessous en font partie, jusqu\'à la livraison suivante.',
    '- Le lieu n\'est jamais la désignation des autres lignes (pompage, tuyaux, adjuvant, transport).',
    '- Les taxes et l\'indexation du gasoil, à la fin, gardent leur quantité et leur prix imprimés ; les rangées d\'explication sans chiffres ne sont pas des lignes.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA, si son SIREN est sur la rangée « SIRET » du vendeur ; mise en page inconnue ou lignes qui ne font pas le total HT : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'livraisons_datees', nom: 'Livraisons datées', quoi: 'Chaque rangée « jj/mm - LIEU » est un béton et ouvre une livraison, jusqu\'à la suivante ; montrée « Livraison du jj/mm · Lieu : … ».', depuis: DEPUIS, ref: REF },
    { code: 'lieu', nom: 'Lieu de livraison', quoi: 'Le lieu est une ville, gardée comme texte de la livraison : un indice pour proposer un chantier, jamais une affectation d\'office.', depuis: DEPUIS, ref: REF },
    { code: 'formes_de_ligne', nom: 'Lignes sur deux rangées', quoi: 'Une ligne peut être imprimée sur deux rangées (le nom un peu plus haut que les chiffres) : elle est recollée seulement si quantité × prix = total au centime.', depuis: DEPUIS, ref: REF },
    { code: 'milliers', nom: 'Montant coupé en deux', quoi: 'Un montant sorti en deux morceaux (« 1 | 000,00 ») est recollé ; la découpe est choisie par le calcul ; deux découpes possibles : ligne non lue.', depuis: DEPUIS, ref: REF },
    { code: 'mots_recolles', nom: 'Mots recollés', quoi: 'Les mots coupés par le PDF autour d\'une lettre accentuée ou d\'une lettre seule sont recollés, dans les désignations et les lieux.', depuis: DEPUIS, ref: REF },
    { code: 'taxes_gasoil', nom: 'Taxes et gasoil', quoi: 'Taxes et indexation du gasoil : hors articles, à part des livraisons, mais leur quantité et leur prix imprimés sont montrés dans Qté et Prix.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Ce fichier repère lui-même la rangée de chaque ligne (référence après le lieu ou le nom) ; un cadre prend la ligne entière ; sans preuve, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_livraisons', nom: 'Cadres jaunes des livraisons', quoi: 'La livraison et sa ville sont surlignées sur la rangée datée ; deux livraisons de même date et même ville n\'ont pas de cadre (jamais un cadre deviné).', depuis: DEPUIS, ref: REF },
    { code: 'avoir', nom: 'Avoir', quoi: 'Aucun avoir de ce fournisseur n\'a été vu : un document avec le mot « AVOIR » ou un total négatif n\'est pas lu par le code, la lecture commune décide.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'L\'IA reçoit une consigne propre : livraisons datées, lieu jamais recopié dans une autre ligne, taxes et gasoil avec quantité et prix.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
