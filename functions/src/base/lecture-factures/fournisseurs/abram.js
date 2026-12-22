// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR ABRAM (quincaillerie, outillage, acier) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js, denier.js et sylvestre.js (décision du propriétaire du 07/12/2026 : un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement, et la lecture par code
// n'a lieu que si ce SIREN est écrit dans la rangée « SIRET : » du vendeur, en tête de la première page. Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures (22/12/2026) : une rangée cachée tout en haut (« @@; … @@ ») qui n'est JAMAIS une preuve à elle seule (elle ne sert qu'à vérifier le numéro) ; le titre « … | FACTURE » ;
// sous « Date | N° Facture | N° Client », la date, le numéro et le code client ; le SIRET et le n° de TVA du VENDEUR à gauche, ceux du CLIENT plus bas à droite (jamais pris pour ceux du vendeur) ;
// une ligne = « article | nombre | [unité] | désignation (parfois en plusieurs cellules) | quantité | [unité] | PU HT | montant HT et code TVA collés » ; POINT décimal, espace des milliers ;
// des rangées de suite sans montant sous une ligne (suite de la désignation) ; « *** BL N° <n°> du <date> 02 *** » ouvre un bon, « *** V/Ref. : <texte> » (rangée d'après) est la référence
// du client pour ce bon ; les autres rangées « *** … » (marchandises livrées, N/Ref., devis) ne sont ni des lignes ni des bons ; pied « Total HT », « Total TVA », « Total TTC », « Eco-Taxe »
// (rappel : la taxe est DÉJÀ une ligne) ; dernière page de conditions générales de vente. Certains PDF sortent les accents mal codés (police « Mac Roman » : « È » pour « é », « ∞ » pour « ° »).
// Deux quantités sont imprimées (« Nombre » et « Quantité ») : on range celle qui, multipliée par le PU HT, donne le montant au centime (colonne « Quantité ») ; sinon le code s'abstient.
// Dans le doute, le code s'abstient : la lecture de tout le monde prend le relais (avec la consigne ci-dessous).
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

import { estEcoContribution } from '../eco-contribution.js';

const SIREN = '501455042';
const NOM = 'ETS ABRAM DISTRIBUTION';
const RE_MONTANT = /^-?\d{1,3}(?: \d{3})*\.\d{2}$/;
const RE_DECIMAL = /^-?\d{1,3}(?: \d{3})*\.\d+$/;
const RE_MONTANT_CODE = /^(-?\d{1,3}(?: \d{3})*\.\d{2}) (\d)$/;
const RE_UNITE = /^[^\d\s|.,]{1,4}$/;
const RE_REFERENCE = /^\d{6,10}$/;
const RE_ENTETE_TABLEAU = /^Article \| Nombre \| D\S*signation \| Quantit/;
const RE_PIED = /^TVA \| Taux \|/;
const RE_BON = /^\*\*\* BL N\S*[ |]+(\d{4,14})[ |]+du[ |]+(\d{2})\/(\d{2})\/(\d{4})(?:[ |]+\d{1,3})?[ |]*\*\*\*$/;
const RE_VREF = /^\*\*\* V\/Ref\. ?: ?(.*)$/;
const RE_CGV = /CONDITIONS G\S*N\S*RALES DE VENTE/i;
const LIBELLE_REF = 'Réf';
const SUITE_MAX = 45;   // une rangée de suite tient dans la colonne « Désignation » ; une rangée plus longue (avis imprimé sous le tableau) n'est pas une suite

const nombre = (s) => Number(String(s).replace(/\s/g, ''));
const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim());
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const iso = (a, m, j) => `${a}-${m}-${j}`;
// Caractères « Mac Roman » vus à la place des vrais (même liste que denier.js, plus « ÿ » = Ø, « ≤ » = ², « ≥ » = ³). Réparés seulement dans un PDF qui montre ce défaut (« N∞ »).
const ACCENTS = { È: 'é', Ë: 'è', Ù: 'ô', Í: 'ê', '‡': 'à', Á: 'ç', Ó: 'î', Î: 'ë', '˚': 'û', '˘': 'ù', '‚': 'â', Ô: 'ï', '…': 'É', '∞': '°', Ä: '€', ÿ: 'Ø', '≤': '²', '≥': '³' };
const RE_ACCENTS = new RegExp(`[${Object.keys(ACCENTS).join('')}]`, 'g');
const accents = (s, casse) => (casse ? String(s ?? '').replace(RE_ACCENTS, (c) => ACCENTS[c]) : String(s ?? ''));
const accentsCasses = (rangs) => rangs.some((r) => /N∞/.test(r));

/** Le montant écrit après un libellé de pied (« Total HT : | 1 234.56 € »), ou null (absent, illisible, ou deux valeurs différentes). */
function montantApres(rangs, re) {
  const valeurs = [...new Set(rangs.map((r) => re.exec(r)?.[1]).filter(Boolean))];
  return valeurs.length === 1 && RE_MONTANT.test(valeurs[0]) ? nombre(valeurs[0]) : null;
}

// Une rangée courte qui ressemble à un bon, une référence ou une date n'est jamais une suite de désignation : le code s'abstient (pas de supposition).
const RE_PAS_UNE_SUITE = /\b\d{2}\/\d{2}\/\d{4}\b|^(?:BL|B\.L|Devis|N\/Ref|V\/Ref|Bon)\b/i;

/** La référence du client écrite sous le bon (« *** V/Ref. : <texte> »), gardée telle quelle (100 caractères au plus), ou null. */
const vref = (rang, casse) => {
  const m = RE_VREF.exec(String(rang ?? '').trim());
  const t = m ? accents(sansBarres(m[1]), casse).slice(0, 100) : '';
  return /[\p{L}\p{N}]/u.test(t) ? t : null;   // « V/Ref. : . » (un point seul) n'est pas une référence
};

/**
 * Une rangée du tableau → une ligne, ou null. Lue DEPUIS LA FIN : montant HT et son code TVA (collés), PU HT, [unité], quantité ; au début : article (référence), nombre, [unité], désignation.
 * La quantité rangée est celle de la colonne « Quantité » ; elle doit, multipliée par le PU HT, donner le montant au centime. Sinon la rangée n'est pas une ligne (abstention).
 */
function ligneDuTableau(c, casse) {
  const fin = RE_MONTANT_CODE.exec(c.at(-1) ?? '');
  if (!fin || c.length < 5 || !RE_DECIMAL.test(c.at(-2))) return null;
  let k = c.length - 3;
  const unite = RE_UNITE.test(c[k]) ? c[k] : null;
  if (unite) k -= 1;
  if (!RE_DECIMAL.test(c[k] ?? '')) return null;
  const quantite = nombre(c[k]);
  const prix = nombre(c.at(-2));
  const total = nombre(fin[1]);
  if (Math.abs(quantite * prix - total) > 0.005 + 1e-9) return null;
  const tete = c.slice(0, k);
  if (tete.length < 3 || !RE_REFERENCE.test(tete[0]) || !RE_DECIMAL.test(tete[1])) return null;
  let desig = tete.slice(2);
  // Un nombre décimal dans la désignation (colonne « Prix public » remplie, ou découpe inconnue) : la rangée n'est pas comprise, le code s'abstient.
  if (desig.some((x) => RE_DECIMAL.test(x))) return null;
  // L'unité de la colonne « Nombre » : une cellule courte à part avant la désignation, ou collée au début de la désignation quand c'est la même que celle de la quantité.
  if (unite && desig.length >= 2 && RE_UNITE.test(desig[0])) desig = desig.slice(1);
  else if (unite && desig[0].startsWith(`${unite} `)) desig = [desig[0].slice(unite.length + 1), ...desig.slice(1)];
  const designation = accents(sansBarres(desig.join(' | ')), casse);
  if (!designation) return null;
  return { reference: tete[0], designation, quantite, unite: unite ? accents(unite, casse) : null, prix_unitaire_ht: prix, total_ht: total, code_tva: fin[2] };
}

/**
 * Une rangée de texte du PDF qui ouvre un bon : « *** BL N° <numéro> du jj/mm/aaaa 02 *** ». Rend { type, numero, jour, mois, commande, chantier, chantierSurRangeeSuivante }, ou null.
 * `suivante` = le texte de la rangée d'après : « *** V/Ref. : <texte> » y donne la référence du client, gardée dans `chantier` (texte lu, jamais une affectation). Point d'entrée « règles de repères
 * du fournisseur » : reperes.js s'en sert pour poser le cadre du bon, et celui de sa référence sur la rangée d'après. Même expression que `lire`.
 */
function rangeeDeBon(texte, suivante = '') {
  const t = String(texte ?? '').trim();
  const m = RE_BON.exec(t);
  if (!m) return null;
  return { type: 'BL', numero: m[1], jour: m[2], mois: m[3], commande: null, chantier: vref(suivante, /N∞/.test(t)), chantierSurRangeeSuivante: true };
}

/** Le client : le nom sous les coordonnées du vendeur, puis la colonne de droite des rangées du vendeur ; son SIRET et son n° de TVA (plus bas, à droite). Rien n'est deviné : null si la forme diffère. */
function destinataire(premiere, casse) {
  const iMail = premiere.findIndex((r) => /^Email :/.test(r));
  const iIban = premiere.findIndex((r) => /\bIBAN :/.test(r));
  const iCapital = premiere.findIndex((r) => /au Capital de/.test(r));
  const tva = premiere.map((r) => /TVA Intracomunautaire : (FR[0-9A-Z]{2}\d{9})(?!\d)/.exec(r)?.[1]).find(Boolean) ?? null;
  const siret = premiere.filter((r) => !/\bSIRET :/.test(r)).map((r) => /\bSiret: ?(\d{14})(?!\d)/.exec(r)?.[1]).find(Boolean) ?? null;
  let nom = null;
  let adresse = null;
  if (iMail >= 0 && iIban > iMail + 1 && iCapital > iIban && iCapital - iIban <= 6) {
    const haut = premiere.slice(iMail + 1, iIban);
    const droite = premiere.slice(iIban, iCapital + 1).map((r) => cellules(r).slice(1).join(' ')).filter(Boolean);
    if (haut.every((r) => cellules(r).length === 1) && droite.length >= 2) {
      nom = accents(sansBarres([...haut, droite[0]].join(' ')), casse) || null;
      adresse = accents(sansBarres(droite.slice(1).join(' ')), casse) || null;
    }
  }
  return { nom, adresse, siret, siren: null, ...(tva ? { tva } : {}) };
}

/** Le document du PDF (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page, SIREN du vendeur, titre ou totaux non reconnus : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const premiere = (pages[0] ?? []).filter((r) => !/^@@;/.test(r));
  const cachee = (pages[0] ?? []).find((r) => /^@@;/.test(r)) ?? null;
  const rangs = pages.flat().filter((r) => !/^@@;/.test(r));
  const casse = accentsCasses(premiere);
  const iTitre = premiere.findIndex((r) => /\| (?:FACTURE|AVOIR)$/.test(r));
  if (iTitre < 0 || !/\| FACTURE$/.test(premiere[iTitre])) return null;   // un avoir : sa mise en page n'a pas été vue, pas de supposition
  // Le SIREN doit être celui du SIRET du vendeur (rangée « … SIRET : <14 chiffres> … », en majuscules ; le « Siret: » du client est en minuscules).
  const iEntete = premiere.findIndex((r) => RE_ENTETE_TABLEAU.test(r));
  if (iEntete < 0) return null;
  const siret = premiere.slice(0, iEntete).map((r) => /(?:^|\s)SIRET : (\d{14})(?!\d)/.exec(r)?.[1]).find(Boolean) ?? null;
  if (!siret || !siret.startsWith(SIREN)) return null;
  // Le n° de TVA du vendeur : gardé seulement si ses 9 derniers chiffres sont le SIREN de la règle.
  const tvaVendeur = premiere.map((r) => /identification TVA : (FR[0-9A-Z]{2}(\d{9}))(?!\d)/.exec(r)).find(Boolean);
  const tva = tvaVendeur && tvaVendeur[2] === SIREN ? tvaVendeur[1] : null;
  const iDate = premiere.findIndex((r) => /\| Date \| N\S* Facture \| N\S* Client$/.test(r));
  const ent = iDate < 0 ? null : /\| (\d{2})\/(\d{2})\/(\d{4}) \| (\d{6,14}) \| \S+$/.exec(premiere[iDate + 1] ?? '');
  if (!ent) return null;
  const [, jour, mois, annee, numero] = ent;
  // Le numéro du pied (« Facture : | <n°> ») et celui de la rangée cachée, s'ils sont imprimés, ne doivent pas le contredire.
  const pied = [...new Set(rangs.map((r) => /^Facture : \| (\S+)$/.exec(r)?.[1]).filter(Boolean))];
  if (pied.some((n) => n !== numero) || (cachee && !cachee.includes(`; ${numero};`))) return null;
  const lignes = [];
  const bons = [];
  let nonComprises = 0;
  let inconnues = 0;   // rangées du tableau qui ne sont ni une ligne, ni une suite, ni une rangée « *** », ni l'avis long sous le tableau : le code s'abstient
  let bonIllisible = false;
  const pagesInconnues = [];
  for (const [p, page] of pages.entries()) {
    const k0 = page.findIndex((r) => RE_ENTETE_TABLEAU.test(r));
    if (k0 < 0) {
      // Une page de conditions générales de vente n'est ni un document ni une page inconnue ; une autre page qui porte des montants est signalée.
      if (!page.slice(0, 3).some((r) => RE_CGV.test(r)) && page.some((r) => /\d\.\d\d(?: \S{1,2})?$|Total HT/.test(r))) pagesInconnues.push(p + 1);
      continue;
    }
    let derniere = null;   // la ligne qui peut recevoir une rangée de suite
    for (const rang of page.slice(k0 + 1)) {
      if (RE_PIED.test(rang)) break;
      if (/^\*\*\*/.test(rang)) {
        derniere = null;
        const b = RE_BON.exec(rang);
        if (b) { bons.push({ type: 'BL', numero: b[1], date: iso(b[4], b[3], b[2]), commande: null, chantier: null, libelle_chantier: LIBELLE_REF, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length, casse: /N∞/.test(rang) }); continue; }
        if (/^\*\*\* ?BL\b/.test(rang)) { bonIllisible = true; continue; }
        const v = RE_VREF.test(rang) ? vref(rang, bons.at(-1)?.casse) : null;
        if (v && bons.length && bons.at(-1).chantier === null && bons.at(-1).derniere_ligne < bons.at(-1).premiere_ligne) bons.at(-1).chantier = v;
        continue;
      }
      const c = cellules(rang);
      const l = ligneDuTableau(c, casse);
      if (l) {
        lignes.push(l);
        derniere = l;
        if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
        continue;
      }
      // Une rangée de suite : une seule cellule, courte, sous une ligne, qui ne ressemble ni à un bon ni à une date. Un avis d'une seule cellule plus longue (sous le tableau) clôt la ligne.
      // Toute autre rangée (plusieurs cellules sans montant, rangée courte orpheline ou douteuse, montant non compris) : le code s'abstient, rien n'est perdu ni collé en silence.
      if (c.length === 1 && rang.length > SUITE_MAX && !/\d\.\d\d(?: \d)?$/.test(rang)) { derniere = null; continue; }
      if (derniere && c.length === 1 && !RE_PAS_UNE_SUITE.test(rang)) { derniere.designation = `${derniere.designation} ${accents(sansBarres(rang), casse)}`.trim(); continue; }
      derniere = null;
      if (/\d\.\d\d(?: \d)?$/.test(rang)) nonComprises += 1; else inconnues += 1;
    }
  }
  // Pied : les taux par code (« TVA 20.0 % | 1 | 20.0 % | … ») ; les totaux. « Eco-Taxe : » n'est qu'un rappel : la taxe est déjà une ligne, rien n'est ajouté.
  const taux = new Map();
  for (const r of rangs) { const t = /^TVA (\d{1,2}(?:\.\d+)?) % \| (\d) \|/.exec(r); if (t) taux.set(t[2], Number(t[1])); }
  const ht = montantApres(rangs, /Total HT : \| (-?[\d ]+\.\d\d)(?: \S)?$/);
  const tvaTotal = montantApres(rangs, /^Total TVA : \| (-?[\d ]+\.\d\d)(?: \S)?$/);
  const ttc = montantApres(rangs, /^Total TTC : \| (-?[\d ]+\.\d\d)(?: \S)?$/);
  const c100 = (n) => Math.round(n * 100);
  // Somme des lignes = total HT, HT + TVA = TTC, au centime ; sinon le code s'abstient (la lecture de tout le monde prend le relais).
  // L'« Eco-Taxe » du pied doit être la somme des éco-contributions lues (preuve gratuite) ; absente, elle vaut 0.
  const ecoPied = montantApres(rangs, /Eco-Taxe : \| (-?[\d ]+\.\d\d)(?: \S)?$/);
  const estEco = (l) => estEcoContribution(l.designation);
  const ecoLues = lignes.filter(estEco).reduce((s, l) => s + l.total_ht, 0);
  if (nonComprises || inconnues || c100(ecoPied ?? 0) !== c100(ecoLues)) return { vide: true, pagesInconnues };
  if (!lignes.length || ht === null || tvaTotal === null || ttc === null || c100(ht) + c100(tvaTotal) !== c100(ttc) || c100(lignes.reduce((s, l) => s + l.total_ht, 0)) !== c100(ht)) return { vide: true, pagesInconnues };
  const ech = /^Ech\S*ance au \| (\d{2})\/(\d{2})\/(\d{4})/.exec(rangs.find((r) => /^Ech\S*ance au \|/.test(r)) ?? '');
  // Une éco-contribution n'est jamais un article (décision du propriétaire : les articles sont des matériaux seulement) : ligne « frais », quantité et prix imprimés gardés à part (comme le béton).
  const fraisImprimes = {};
  lignes.forEach((l, i) => { if (estEco(l)) fraisImprimes[i + 1] = { quantite: l.quantite, prix_unitaire_ht: l.prix_unitaire_ht }; });
  const ib = /IBAN : (FR\d{2}(?: ?[0-9A-Z]){23})(?![0-9A-Z])/.exec(premiere.join('\n'))?.[1].replace(/ /g, '') ?? null;
  const adresse = iTitre >= 0 && cellules(premiere[iTitre + 1]).length === 1 && iDate === iTitre + 2 ? accents(sansBarres(`${premiere[iTitre + 1]} ${cellules(premiere[iDate])[0]}`), casse) : null;
  return {
    numero, avoir: false, bons: bonIllisible ? [] : bons.map(({ casse: _c, ...b }) => b), nonComprises, pagesInconnues,
    imprimes: Object.keys(fraisImprimes).length ? { frais_imprimes: fraisImprimes } : {},
    avertissements: bonIllisible ? ['lecture_par_code_incomplete'] : [],
    lu: {
      fournisseur: NOM, adresse_fournisseur: adresse || null, siret, siren: SIREN, ...(tva ? { tva } : {}), numero,
      date: iso(annee, mois, jour), echeance: ech ? iso(ech[3], ech[2], ech[1]) : null, iban: ib,
      total_ht: ht, total_tva: tvaTotal, total_ttc: ttc, destinataire: destinataire(premiere, casse),
      lignes: lignes.map(({ code_tva: code, ...l }) => ({ ...l, taux_tva: taux.get(code) ?? null, ...(estEco(l) ? { frais: true } : {}) })),
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue ou ne tombe pas juste (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  if (!doc || doc.vide) return { documents: [], releve: false, pagesInconnues: [] };
  const { pagesInconnues, ...d } = doc;
  return { documents: [d], releve: false, pagesInconnues };
}

const REF = 'PR F3';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'abram',
  nom: 'Abram',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  lire,
  rangeeDeBon,   // règles de repères (cadres jaunes des bons et de leur référence), voir reperes.js
  consigne: [
    'Consigne propre à ce fournisseur (Abram) :',
    '- Deux quantités sont imprimées sur une ligne (« Nombre » et « Quantité ») : la quantité est celle de la colonne « Quantité », celle qui multipliée par le PU HT donne le montant HT.',
    '- Le chiffre seul collé après le montant HT est le code du taux de TVA, jamais une partie du montant.',
    '- Les rangées qui commencent par « *** » ne sont jamais des lignes ; « *** BL N° … du … *** » ouvre un bon de livraison.',
    '- Le SIRET et le n° de TVA du vendeur sont en haut à gauche ; ceux plus bas à droite sont ceux du client.',
    '- La « TAXE ACTIVITE POLLUANTE ECO CONTRIB » est une éco-contribution : une ligne de frais ("frais": true), jamais un article.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA, si son SIREN est sur la rangée « SIRET : » du vendeur ; mise en page inconnue ou lignes hors du total HT : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'vendeur_et_client', nom: 'Vendeur et client', quoi: 'Le SIRET et le n° de TVA du vendeur sont lus en haut à gauche ; ceux du client, plus bas à droite, ne sont jamais pris pour ceux du vendeur.', depuis: DEPUIS, ref: REF },
    { code: 'rangee_cachee', nom: 'Rangée cachée', quoi: 'La rangée cachée en haut de page ne sert jamais seule : elle doit seulement ne pas contredire le numéro de la facture.', depuis: DEPUIS, ref: REF },
    { code: 'deux_quantites', nom: 'Deux quantités', quoi: 'Deux quantités imprimées (« Nombre », « Quantité ») : on range celle qui, multipliée par le PU HT, donne le montant au centime ; sinon le code s\'abstient.', depuis: DEPUIS, ref: REF },
    { code: 'code_tva', nom: 'Code TVA collé', quoi: 'Le chiffre collé après le montant HT est le code du taux de TVA (lu dans le pied), jamais une partie du montant.', depuis: DEPUIS, ref: REF },
    { code: 'point_decimal', nom: 'Point décimal', quoi: 'Les nombres sont écrits avec un point décimal et une espace des milliers (« 1 234.56 »).', depuis: DEPUIS, ref: REF },
    { code: 'suite_designation', nom: 'Suite de la désignation', quoi: 'Une rangée courte d\'une cellule sous une ligne est la suite de sa désignation ; une rangée douteuse (date, bon, plusieurs cellules) : le code s\'abstient.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque « *** BL N° … du … *** » ouvre un bon ; la « V/Ref. » d\'après est gardée comme texte, montrée « Réf : … », jamais une affectation à un chantier.', depuis: DEPUIS, ref: REF },
    { code: 'rangees_etoiles', nom: 'Rangées entre étoiles', quoi: 'Les autres rangées « *** … » (marchandises livrées, N/Ref., devis) ne sont ni des lignes ni des bons.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon est surligné sur sa rangée « *** BL … », et sa référence sur la rangée d\'après ; sans preuve sûre, aucun cadre.', depuis: DEPUIS, ref: REF },
    { code: 'taxe_eco', nom: 'Taxe d\'activité polluante', quoi: 'La taxe d\'activité polluante éco-contribution est une éco-contribution, jamais un article : rangée sans quantité ni prix (gardés à part), sans cadre.', depuis: DEPUIS, ref: REF },
    { code: 'eco_taxe_pied', nom: 'Eco-Taxe du pied', quoi: 'L\'« Eco-Taxe » du pied n\'ajoute aucune ligne : elle doit valoir la somme des éco-contributions lues, au centime, sinon le code s\'abstient.', depuis: DEPUIS, ref: REF },
    { code: 'conditions_generales', nom: 'Conditions générales', quoi: 'La page de conditions générales de vente n\'est ni une facture ni une page inconnue.', depuis: DEPUIS, ref: REF },
    { code: 'accents', nom: 'Accents mal codés', quoi: 'Sur les PDF dont les accents sortent mal codés (« N∞ »), ils sont réparés dans les textes gardés.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : la bonne des deux quantités, le code TVA collé, les rangées entre étoiles, vendeur et client.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
