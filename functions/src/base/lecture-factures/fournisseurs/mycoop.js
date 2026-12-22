// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR MYCOOP (coopérative d'achats) : ne concerne AUCUNE autre facture.
// Même cadre que glc.js (un fichier par fournisseur, clairement repéré ; même logiciel de facturation, autres colonnes). Son nom, son adresse et ses numéros d'entreprise sont une IMAGE :
// le texte de ses factures n'imprime ni SIREN, ni n° de TVA, ni identifiant officiel. Décision du propriétaire (22/12/2026, « A et B ensemble ») : il n'est reconnu que par DEUX preuves à la fois,
//   1. son IBAN imprimé, comparé à l'IBAN de ses factures qui comptent (statut interne acceptee) rangées dans la base de l'espace (jamais écrit dans ce dépôt : il vient de la base à l'exécution, voir ibans-regles-lecture.js) ;
//   2. une phrase toujours imprimée en pied de ses factures, seule sur sa rangée (`PHRASE` ; choisie par la mesure du 22/12/2026 : présente sur 100 % de ses factures, absente de tous les
//      autres fournisseurs de l'espace).
// Si l'une des deux manque, la règle n'est pas reconnue (fournisseurs/index.js, `reconnuParIbanEtPhrase`) : la lecture de tout le monde, comme avant. Le SIREN n'est écrit dans la lecture
// qu'après cette double preuve (il n'est jamais lu dans le texte).
// Constats sur ses factures (5 vues le 22/12/2026, dont un avoir) : un document par PDF, une à trois pages. En tête de CHAQUE page :
//   « FACTURE » ou « AVOIR » (seul sur sa rangée), « Date | Numéro | Client », « jj/mm/aaaa | <14 chiffres> | <code client> » (le code client est la cellule voisine : jamais collé au numéro),
//   le nom et l'adresse du client, « Page | n », « Prix en EUR (HT) », « Article | Conditionnement | Quantité (Uv) | Prix base | % | Prix net | Montant ».
// Le tableau :
//  - « LIVRAISON N° <14 chiffres> DU jj/mm/aaaa -REF. <texte> » ouvre un bon ; « COMMANDE N° … » juste dessous (même après un saut de page) est sa commande ;
//  - une ligne = « désignation | 4,000 PAN | 18,972 | M2 | 5,1400 | 97,52 | 1 » (conditionnement, quantité Uv, unité, prix, montant, code TVA) : la quantité rangée est celle de « Uv », qui,
//    multipliée par le prix, donne le montant. Sa RÉFÉRENCE est seule sur la rangée du dessus ; une ou deux rangées de texte dessous sont la suite de la désignation (même après un saut de page) ;
//  - forme « achat groupé » : une rangée « <code> - | LOT N° <n°> » (une information), puis la ligne, dont le premier mot est la référence, puis « QUANTITE : <n> » (une mention, gardée à côté
//    de la ligne mot pour mot, jamais la quantité de la ligne) ; un cadeau a cette forme avec un prix de 0,0001 et AUCUN montant imprimé ;
//  - « TRANSPORT | 1,000 | 60,0000 | 60,00 | 1 » et « FONDS DE GARANTIE | 1,000 | 0,9900 | 0,99 | 4 » (code TVA 4 : hors base de TVA) : des lignes, pas des articles ;
//    « TRANSPORT (FRANCO) » sans aucun nombre n'est pas une ligne ;
//  - « Eco-contribution <libellé> (<montant unitaire> € / <unité>) | <montant> | <code TVA> » : une éco-contribution, sous son article ; la même rangée SANS montant, au montant unitaire
//    0,000000, n'est pas une ligne (rien à payer) ; le récapitulatif du pied les cite toutes.
// Le pied (dernière page) : des phrases (« *… », « Pour paiement par virement bancaire », « IBAN : … »…), « ECO-CONTRIBUTION (H.T.) » puis une rangée par libellé (un récapitulatif, jamais des
// lignes de plus), « TAXES | TVA <code> <taux>% », « Base | … » (le total HT moins les lignes hors TVA), « Montant | … », « TOTAL H.T. | … », « T.V.A. | … », « TOTAL TTC | … », « NET A PAYER | … »,
// les conditions de règlement (« … (le jj/mm/aaaa) » : l'échéance), la phrase de reconnaissance. Un avoir imprime ses montants en négatif.
// « Notre logiciel ne fait pas de suppositions » : au moindre doute (rangée non comprise, colonne de plus ou de moins, remise imprimée, quantité × prix qui ne donne pas le montant, code de TVA
// inconnu, total ou récapitulatif qui ne tombe pas juste au centime, titre et signe des montants qui ne vont pas ensemble), le code s'abstient : la lecture de tout le monde prend le relais.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '929324150';
const NOM = 'MYCOOP';
const LIBELLE_REF = 'Réf';
const MAX_TEXTE = 100;
const SUITES_MAX = 2;      // une désignation tient sur trois rangées au plus (vu : une ou deux rangées de suite)
const SUITE_LONGUEUR_MAX = 60;

// La phrase de reconnaissance, seule sur sa rangée (mesure du 22/12/2026 : 5 factures sur 5, aucun autre PDF de l'espace).
const PHRASE = 'Un prélèvement de 1% est appliqué au titre du fonds de garantie';
const RE_PHRASE = new RegExp(`^${PHRASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const RE_TITRE = /^(FACTURE|AVOIR)$/;
const RE_INTITULES = /^Date \| Numéro \| Client$/;
const RE_VALEURS = /^(\d{2})\/(\d{2})\/(\d{4}) \| (\d{14}) \| ([0-9A-Z]{1,12})$/;
const RE_PAGE = /^Page \| (\d{1,2})$/;
const RE_PRIX_HT = /^Prix en EUR \(HT\)$/;
const RE_ENTETE_TABLEAU = /^Article \| Conditionnement \| Quantité \(Uv\) \| Prix base \| % \| Prix net \| Montant$/;
const RE_BON = /^LIVRAISON N° (\d{14}) DU (\d{2})\/(\d{2})\/(\d{4}) -REF\.(?: (.*))?$/;
const RE_COMMANDE = /^COMMANDE N° (\d{14}) DU \d{2}\/\d{2}\/\d{4} -REF\.(?: .*)?$/;
const RE_LOT = /^[0-9A-Z]{2,12} - \| LOT N° \d{6,10}$/;
const RE_MENTION_QUANTITE = /^QUANTITE : \d{1,7}$/;
const RE_FRANCO = /^TRANSPORT \(FRANCO\)$/;
// La référence seule sur sa rangée : lettres puis chiffres et lettres, au moins cinq chiffres, sans espace (vu : 11 à 18 caractères).
const RE_REFERENCE = /^(?=(?:[^\d]*\d){5})[A-Z]{2,4}[0-9A-Z]{6,16}$/;
// Forme « achat groupé » : la référence collée en tête de la désignation (vu : 9 ou 10 caractères, un chiffre d'abord).
const RE_REFERENCE_COLLEE = /^(\d[0-9A-Z]{8,9}) (\S.*)$/;
const RE_ECO = /^(Eco-contribution \S.*?) \((\d{1,4},\d{2,6}) € \/ [A-Za-z0-9²³]{1,6}\)$/;
// L'éco-contribution sans montant (montant unitaire nul) : « <libellé> (0,000000 € / <unité>) | <code TVA> ».
const RE_ECO_NULLE = /^(\S.*?) \((0,0{2,6}) € \/ [A-Za-z0-9²³]{1,6}\)$/;
const RE_RECAP_ECO = /^ECO-CONTRIBUTION \(H\.T\.\)$/;
const RE_RECAP_LIGNE = /^(Eco-contribution \S.*?) \| (-?\d{1,7},\d{2})$/;
const RE_TAXES = /^TAXES \| TVA (\d) (\d{1,2},\d{2})%$/;
const RE_IBAN = /^IBAN : (FR\d{2}(?: [0-9A-Z]{4}){5} [0-9A-Z]{3})$/;
// Ce qui ouvre le pied, sur la dernière page : une phrase qui commence par « * », l'invitation au virement, le récapitulatif des éco-contributions ou la TVA.
const RE_DEBUT_PIED = /^(?:\*|Pour paiement par virement bancaire$|ECO-CONTRIBUTION \(H\.T\.\)$|TAXES\b)/;
// Les rangées à plusieurs cellules permises dans le pied (le reste du pied est fait de phrases d'une seule cellule).
const RE_PIED_CHIFFRE = /^(?:Eco-contribution \S.*?|TAXES|Base|Montant|TOTAL H\.T\.|T\.V\.A\.|TOTAL TTC|NET A PAYER) \| /;
// Un mot qui ouvre une autre sorte de rangée : jamais lu comme une suite de désignation.
const RE_AUTRE_RANGEE = /^(?:LIVRAISON|COMMANDE|AVOIR|FACTURE|ECO|TAXES|TOTAL|QUANTITE|TRANSPORT|FONDS|IBAN)(?![\p{L}\d])/iu;
const RE_DATE = /\d{2}\/\d{2}\/\d{4}/;
const RE_DECIMAL = /^-?\d+,\d+/;
const RE_QUANTITE = /^-?\d{1,6},\d{3}$/;
const RE_CONDITIONNEMENT = /^(-?\d{1,6},\d{3}) ([A-Z][A-Z0-9²³]{0,5})$/;
const RE_UNITE = /^[A-Za-z][A-Za-z0-9²³]{0,5}$/;
const RE_PRIX = /^\d{1,6},\d{2,4}$/;
const RE_MONTANT = /^-?\d{1,7},\d{2}$/;
// Les lignes « pas un article » de son tableau, reconnues par leur désignation ENTIÈRE (seulement les formes vues) ; le cadeau est reconnu à sa forme (aucun montant imprimé).
const RE_HORS_ARTICLE = /^(?:TRANSPORT|FONDS DE GARANTIE|FORFAIT FRAIS DE PORT)$/;
// La seule ligne vue hors de la base de TVA (code TVA différent de celui du pied).
const RE_HORS_TVA = /^FONDS DE GARANTIE$/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
const unique = (valeurs) => { const s = [...new Set(valeurs)]; return s.length === 1 ? s[0] : null; };

/** Une rangée de texte seul (une cellule, aucun nombre décimal en tête, aucune date, 60 caractères au plus, qui n'ouvre pas une autre sorte de rangée) : la suite d'une désignation. */
function texteSeul(rang) {
  const t = String(rang ?? '').trim();
  return t !== '' && !t.includes('|') && t.length <= SUITE_LONGUEUR_MAX && !t.startsWith('*') && !RE_DECIMAL.test(t) && !RE_DATE.test(t) && !RE_AUTRE_RANGEE.test(t) && !RE_RECAP_ECO.test(t);
}

/** Le texte du bon (après « -REF. »), mot pour mot ; null s'il est vide ou fait seulement de points et de tirets. */
function texteDuBon(apresRef) {
  const t = String(apresRef ?? '').replace(/\s+/g, ' ').trim();
  return /^[.\-–\s]*$/.test(t) ? null : t.slice(0, MAX_TEXTE);
}

/**
 * Une rangée chiffrée du tableau → { designation, quantite, unite, prix, total, codeTva, cadeau }, ou null (forme inconnue : remise imprimée, colonne de plus ou de moins, quantité × prix ≠ montant).
 * Trois formes vues : 7 cellules (avec conditionnement et unité), 6 cellules (la même SANS montant : seulement si quantité × prix arrondi au centime vaut 0, un cadeau), 5 cellules (quantité, prix,
 * montant, sans unité : transport, fonds de garantie ; SEULEMENT pour une désignation « pas un article » connue, `RE_HORS_ARTICLE` : sinon on ne lit pas).
 */
function ligneDuTableau(c) {
  let designation; let quantite; let unite = null; let prix; let montant = null; let codeTva; let cond = null;
  if (c.length === 7) [designation, cond, quantite, unite, prix, montant, codeTva] = c;
  else if (c.length === 6) [designation, cond, quantite, unite, prix, codeTva] = c;
  else if (c.length === 5) [designation, quantite, prix, montant, codeTva] = c;
  else return null;
  if (c.length === 5 && !RE_HORS_ARTICLE.test(designation)) return null;
  if (cond !== null) {
    const m = RE_CONDITIONNEMENT.exec(cond);
    // Le conditionnement porte le même signe que la quantité (un retour est négatif des deux côtés).
    if (!m || !RE_UNITE.test(unite) || (nombre(m[1]) < 0) !== (nombre(quantite) < 0)) return null;
  }
  if (!RE_QUANTITE.test(quantite) || !RE_PRIX.test(prix) || (montant !== null && !RE_MONTANT.test(montant)) || !/^\d$/.test(codeTva)) return null;
  if (!designation || RE_DECIMAL.test(designation) || (RE_AUTRE_RANGEE.test(designation) && !RE_HORS_ARTICLE.test(designation))) return null;
  const q = nombre(quantite); const p = nombre(prix);
  if (montant === null) {
    // Aucun montant imprimé : seulement un produit qui vaut 0,00 au centime (le cadeau à 0,0001), jamais une ligne dont le montant manquerait.
    if (Math.round(q * p * 100) !== 0 || q <= 0) return null;
    return { designation, quantite: q, unite, prix: p, total: 0, codeTva, cadeau: true };
  }
  const total = nombre(montant);
  // Quantité × prix = montant, au centime (le montant imprimé est un arrondi du produit) ; un montant à 0,00 imprimé : on ne lit pas.
  if (Math.abs(q * p * 100 - cts(total)) > 0.5 + 1e-6 || cts(total) === 0) return null;
  return { designation, quantite: q, unite, prix: p, total, codeTva, cadeau: false };
}

/**
 * Tout le document, rangée par rangée : `rangs` = [{ texte, page }] dans l'ordre du PDF (page à partir de 1). Rend
 * { titre, numero, date, client, lignes: [{ sorte: 'article' | 'eco', rang, suites, refRang, reference, designation, quantite, unite, prix, total, codeTva, cadeau, libelleEco, ecoUnitaire }],
 *   ecosNulles: [libellés], bons, mentions: { position: texte }, pied: [indices] }, ou null dès qu'une rangée n'est pas comprise (jamais une rangée du tableau perdue en silence).
 */
function analyser(rangs) {
  const pages = [];
  rangs.forEach((r, i) => { const p = Number(r.page); (pages[p - 1] ??= []).push(i); });
  if (!pages.length || [...pages.keys()].some((k) => !pages[k]?.length)) return null;
  const t = (i) => String(rangs[i]?.texte ?? '').trim();
  const entetes = [];
  const corps = [];   // les indices des rangées du tableau, toutes pages mises bout à bout (une référence ou une suite peut passer à la page d'après)
  let pied = null;
  for (const [k, idx] of pages.entries()) {
    // L'en-tête de la page : le titre sur trois rangées, le client, « Page | n », « Prix en EUR (HT) », l'en-tête du tableau.
    const titre = RE_TITRE.exec(t(idx[0]));
    const v = RE_VALEURS.exec(t(idx[2]));
    if (!titre || !RE_INTITULES.test(t(idx[1])) || !v) return null;
    const iPage = idx.findIndex((i, n) => n > 2 && n <= 9 && RE_PAGE.test(t(i)));
    const pg = iPage < 0 ? null : RE_PAGE.exec(t(idx[iPage]));
    if (!pg || Number(pg[1]) !== k + 1 || !RE_PRIX_HT.test(t(idx[iPage + 1])) || !RE_ENTETE_TABLEAU.test(t(idx[iPage + 2]))) return null;
    const client = idx.slice(3, iPage).map((i) => sansBarres(t(i))).filter(Boolean);
    entetes.push({ titre: titre[1], date: iso(v[3], v[2], v[1]), numero: v[4], client: client.join('\n') });
    const reste = idx.slice(iPage + 3);
    const fin = reste.findIndex((i) => RE_DEBUT_PIED.test(t(i)));
    if (fin >= 0 && k !== pages.length - 1) return null;   // un pied avant la dernière page : on ne lit pas
    if (k === pages.length - 1) { if (fin < 0) return null; pied = reste.slice(fin); }
    corps.push(...(fin >= 0 ? reste.slice(0, fin) : reste));
  }
  // Le pied : des phrases d'une seule cellule, sauf les rangées chiffrées connues ; une rangée qui ressemble à une ligne du tableau : on ne lit pas.
  if (pied.some((i) => t(i).includes('|') && !RE_PIED_CHIFFRE.test(t(i)))) return null;
  const lignes = [];
  const bons = [];
  const mentions = {};
  const ecosNulles = [];
  // Ce que la rangée d'avant était : 'bon', 'commande', 'lot', 'ref', 'ligne', 'suite', 'mention', 'eco', 'franco', ou null (début du tableau).
  let etat = null;
  let suites = 0;
  let refEnAttente = null;
  let groupee = false;   // la ligne en cours vient de la forme « achat groupé » (rangée « LOT N° » au-dessus)
  const lignePossible = (j) => {
    const i = corps[j];
    if (i === undefined) return false;
    const c = cellules(t(i));
    return c.length >= 5 && !RE_ECO.test(c[0]) && ligneDuTableau(c) !== null;
  };
  for (const [j, i] of corps.entries()) {
    const rang = t(i);
    const c = cellules(rang);
    const avant = etat;
    // Après une référence seule ou une rangée « LOT N° », la rangée suivante est forcément la ligne.
    if ((avant === 'ref' || avant === 'lot') && !(c.length >= 5 && !RE_ECO.test(c[0]))) return null;
    const b = RE_BON.exec(rang);
    if (b) {
      bons.push({ type: 'BL', numero: b[1], date: iso(b[4], b[3], b[2]), commande: null, chantier: texteDuBon(b[5]), libelle_chantier: LIBELLE_REF, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length });
      etat = 'bon';
      continue;
    }
    const commande = RE_COMMANDE.exec(rang);
    if (commande) {
      // La commande du bon du dessus, une seule : ailleurs, la rangée n'est pas comprise.
      if (avant !== 'bon') return null;
      bons.at(-1).commande = commande[1];
      etat = 'commande';
      continue;
    }
    if (RE_LOT.test(rang)) {
      etat = 'lot';
      continue;
    }
    if (RE_MENTION_QUANTITE.test(rang)) {
      // La mention d'une ligne « achat groupé », juste sous elle, une seule fois.
      if (avant !== 'ligne' || !groupee || mentions[lignes.length] !== undefined) return null;
      mentions[lignes.length] = rang.slice(0, MAX_TEXTE);
      etat = 'mention';
      continue;
    }
    if (RE_FRANCO.test(rang)) {
      // « TRANSPORT (FRANCO) », sans aucun nombre : pas une ligne (réponse 7 du propriétaire, 22/12/2026).
      if (!['ligne', 'suite', 'mention', 'eco'].includes(avant)) return null;
      etat = 'franco';
      continue;
    }
    const eco = c.length === 3 ? RE_ECO.exec(c[0]) : null;
    if (eco) {
      if (!['ligne', 'suite', 'mention'].includes(avant) || !RE_MONTANT.test(c[1]) || !/^\d$/.test(c[2]) || cts(nombre(c[1])) === 0) return null;
      lignes.push({ sorte: 'eco', rang: i, suites: [], refRang: null, reference: null, designation: c[0], quantite: null, unite: null, prix: null, total: nombre(c[1]), codeTva: c[2], cadeau: false, libelleEco: eco[1], ecoUnitaire: nombre(eco[2]) });
      if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
      etat = 'eco';
      continue;
    }
    const nulle = c.length === 2 ? RE_ECO_NULLE.exec(c[0]) : null;
    if (nulle) {
      // L'éco-contribution sans montant (montant unitaire nul) : rien à payer, pas une ligne ; son libellé doit être cité par le récapitulatif du pied.
      if (!['ligne', 'suite', 'mention'].includes(avant) || !/^\d$/.test(c[1])) return null;
      ecosNulles.push(nulle[1]);
      etat = 'eco';
      continue;
    }
    if (c.length === 1 && RE_REFERENCE.test(rang) && lignePossible(j + 1)) {
      // La référence seule sur sa rangée : elle appartient à la ligne du dessous (vérifié : la rangée suivante est une ligne du tableau).
      refEnAttente = { texte: rang, rang: i };
      etat = 'ref';
      continue;
    }
    if (c.length > 1 || RE_DECIMAL.test(rang)) {
      // Une rangée de plusieurs cellules : une ligne du tableau, dans l'une des formes vues ; toute autre : on ne lit pas.
      const l = ligneDuTableau(c);
      if (!l) return null;
      let reference = null; let refRang = null; let { designation } = l;
      if (avant === 'lot') {
        // Achat groupé : le premier mot est la référence, détachée de la désignation (seulement sous une rangée « LOT N° » : sinon rien n'est deviné).
        const m = RE_REFERENCE_COLLEE.exec(designation);
        if (!m) return null;
        [, reference, designation] = m;
      } else if (avant === 'ref') {
        ({ texte: reference, rang: refRang } = refEnAttente);
      }
      // Un cadeau n'est vu que dans la forme « achat groupé ».
      if (l.cadeau && avant !== 'lot') return null;
      refEnAttente = null;
      groupee = avant === 'lot';
      lignes.push({ sorte: 'article', rang: i, suites: [], refRang, reference, ...l, designation, libelleEco: null, ecoUnitaire: null });
      // Le fonds de garantie est imprimé après tous les bons : il ne fait partie d'aucun bon.
      if (bons.length && !RE_HORS_TVA.test(designation)) bons.at(-1).derniere_ligne = lignes.length;
      etat = 'ligne';
      suites = 0;
      continue;
    }
    if (!texteSeul(rang)) return null;
    // La suite de la désignation : sous une ligne d'article (ou sous sa première suite), jamais ailleurs.
    if ((avant !== 'ligne' && avant !== 'suite') || suites >= SUITES_MAX || groupee) return null;
    const l = lignes.at(-1);
    l.designation = `${l.designation} ${rang}`.slice(0, 500);
    l.suites.push(i);
    suites += 1;
    etat = 'suite';
  }
  if (refEnAttente || etat === 'lot' || etat === 'bon' || !lignes.length) return null;
  // Le fonds de garantie, s'il est imprimé, est la dernière ligne du tableau.
  if (lignes.some((l, k) => RE_HORS_TVA.test(l.designation) && k !== lignes.length - 1)) return null;
  const numero = unique(entetes.map((e) => e.numero));
  const date = unique(entetes.map((e) => e.date));
  const titre = unique(entetes.map((e) => e.titre));
  if (!numero || !date || !titre) return null;
  return { titre, numero, date, client: unique(entetes.map((e) => e.client)), lignes, ecosNulles, bons, mentions, pied };
}

/** La valeur écrite après un libellé du pied, sur UNE seule rangée du pied ; null si elle est absente, écrite deux fois ou d'une autre forme. */
function montantDuPied(textes, libelle) {
  const trouves = textes.map((r) => cellules(r)).filter((c) => c.length === 2 && c[0] === libelle);
  return trouves.length === 1 && RE_MONTANT.test(trouves[0][1]) ? nombre(trouves[0][1]) : null;
}

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page non reconnue, ou lecture qui ne tombe pas juste : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const rangs = pages.flatMap((p, k) => (Array.isArray(p) ? p : []).map((r) => ({ texte: String(r ?? ''), page: k + 1 })));
  const a = analyser(rangs);
  if (!a) return null;
  const pied = a.pied.map((i) => rangs[i].texte.trim());
  // La phrase de reconnaissance et l'IBAN, chacun une seule fois, seuls sur leur rangée, dans le pied.
  if (pied.filter((r) => RE_PHRASE.test(r)).length !== 1) return null;
  const ibans = pied.filter((r) => /IBAN/i.test(r));
  if (ibans.length !== 1 || !RE_IBAN.test(ibans[0])) return null;
  const iban = RE_IBAN.exec(ibans[0])[1];
  // La TVA : un seul code et un seul taux imprimés (« TAXES | TVA 1 20,00% »). Toutes les lignes portent ce code, sauf le fonds de garantie (hors base de TVA, prouvé par la base imprimée).
  const taxes = pied.map((r) => RE_TAXES.exec(r)).filter(Boolean);
  if (taxes.length !== 1 || pied.filter((r) => /^TAXES\b/.test(r)).length !== 1) return null;
  const [, codeTva, tauxLu] = taxes[0];
  const taux = nombre(tauxLu);
  if (a.lignes.some((l) => l.codeTva !== codeTva && !(l.sorte === 'article' && RE_HORS_TVA.test(l.designation)))) return null;
  const base = montantDuPied(pied, 'Base');
  const montantTva = montantDuPied(pied, 'Montant');
  const ht = montantDuPied(pied, 'TOTAL H.T.');
  const tva = montantDuPied(pied, 'T.V.A.');
  const ttc = montantDuPied(pied, 'TOTAL TTC');
  const net = montantDuPied(pied, 'NET A PAYER');
  if ([base, montantTva, ht, tva, ttc, net].some((x) => x === null)) return null;
  // Le titre et le signe des montants vont ensemble : une facture est positive, un avoir est négatif (imprimé ainsi).
  const avoir = a.titre === 'AVOIR';
  if (avoir ? !(ht < 0 && ttc < 0) : !(ht > 0 && ttc > 0)) return null;
  // Juste au centime, sinon abstention : base = lignes soumises à la TVA, HT + TVA = TTC = net à payer, montant de TVA = TVA, TVA = base × taux (au centime près), somme des lignes = HT.
  const sousTva = a.lignes.filter((l) => l.codeTva === codeTva).reduce((s, l) => s + cts(l.total), 0);
  if (sousTva !== cts(base) || cts(montantTva) !== cts(tva) || cts(ht) + cts(tva) !== cts(ttc) || cts(net) !== cts(ttc)) return null;
  if (Math.abs(base * taux - cts(tva)) > 1 + 1e-6) return null;
  if (a.lignes.reduce((s, l) => s + cts(l.total), 0) !== cts(ht)) return null;
  // Le récapitulatif des éco-contributions du pied : la preuve des lignes d'éco-contribution, libellé par libellé, au centime, et des éco-contributions sans montant (il n'ajoute aucune ligne).
  const recap = new Map();
  const recapNulles = new Set();
  const iRecap = pied.findIndex((r) => RE_RECAP_ECO.test(r));
  if (iRecap >= 0) {
    for (const r of pied.slice(iRecap + 1)) {
      if (/^TAXES\b/.test(r)) break;
      const m = RE_RECAP_LIGNE.exec(r);
      if (m) { if (recap.has(m[1])) return null; recap.set(m[1], cts(nombre(m[2]))); continue; }
      if (a.ecosNulles.includes(r) && !recapNulles.has(r)) { recapNulles.add(r); continue; }
      return null;
    }
  }
  const parLibelle = new Map();
  for (const l of a.lignes.filter((x) => x.sorte === 'eco')) parLibelle.set(l.libelleEco, (parLibelle.get(l.libelleEco) ?? 0) + cts(l.total));
  if (recap.size !== parLibelle.size || [...parLibelle].some(([libelle, somme]) => recap.get(libelle) !== somme)) return null;
  if (recapNulles.size !== new Set(a.ecosNulles).size) return null;
  const lignes = [];
  const imprimes = {};
  for (const l of a.lignes) {
    const horsArticle = l.sorte === 'eco' || l.cadeau || RE_HORS_ARTICLE.test(l.designation);
    lignes.push({
      ...(l.reference ? { reference: l.reference } : {}),
      designation: l.designation,
      ...(l.sorte === 'article' ? { quantite: l.quantite, unite: l.unite, prix_unitaire_ht: l.prix } : {}),
      total_ht: l.total, taux_tva: l.codeTva === codeTva ? taux : 0, ...(horsArticle ? { frais: true } : {}),
    });
    // Transport, fonds de garantie, frais de port, cadeau : « pas un article » (le moteur leur retire quantité et prix), mais la quantité et le prix imprimés sont gardés à part, par position.
    if (l.sorte === 'article' && horsArticle) (imprimes.frais_imprimes ??= {})[lignes.length] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
    if (l.sorte === 'eco') (imprimes.eco_unitaires ??= {})[lignes.length] = l.ecoUnitaire;
  }
  if (Object.keys(a.mentions).length) imprimes.mentions_imprimees = a.mentions;
  // L'échéance : la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) »), une seule ; sinon rien.
  const echeances = pied.map((r) => /^[^|]{1,80} \(le (\d{2})\/(\d{2})\/(\d{4})\)$/.exec(r)).filter(Boolean);
  const echeance = echeances.length === 1 ? iso(echeances[0][3], echeances[0][2], echeances[0][1]) : null;
  // Le client : la première rangée du cadre d'adresse est son nom, les suivantes son adresse (les mêmes sur toutes les pages, sinon rien).
  const [nomClient, ...adresseClient] = (a.client ?? '').split('\n').filter(Boolean);
  return {
    numero: a.numero, avoir, bons: a.bons, nonComprises: 0, avertissements: [], imprimes,
    lu: {
      fournisseur: NOM, adresse_fournisseur: null, siret: null, siren: SIREN, numero: a.numero,
      date: a.date, echeance, iban,
      total_ht: ht, total_tva: tva, total_ttc: ttc,
      destinataire: { nom: nomClient ?? null, adresse: adresseClient.length ? adresseClient.join(', ') : null, siret: null, siren: null },
      lignes,
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

/**
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadres jaunes des bons) : la rangée « LIVRAISON N° <n°> DU jj/mm/aaaa -REF. <texte> » ouvre un bon.
 * Rend { type, numero, jour, mois, commande, chantier }, ou null pour toute autre rangée. `suivante` = la rangée d'après : « COMMANDE N° … » (la commande du bon).
 * Quand le bon est la dernière rangée d'une page, sa commande est imprimée en haut de la page d'après (la rangée suivante est alors le titre de la page) : la commande et le texte du bon ne
 * servent pas à prouver la rangée (numéro, type, jour et mois restent exigés) et aucun cadre de chantier n'est posé (`commandeEtChantierAilleurs`, reperes.js).
 */
function rangeeDeBon(texteRangee, suivante = '') {
  const b = RE_BON.exec(String(texteRangee ?? '').trim());
  if (!b) return null;
  const s = String(suivante ?? '').trim();
  const commande = RE_COMMANDE.exec(s);
  const bon = { type: 'BL', numero: b[1], jour: b[2], mois: b[3], commande: commande ? commande[1] : null, chantier: texteDuBon(b[5]) };
  return RE_TITRE.test(s) ? { ...bon, commandeEtChantierAilleurs: true } : bon;
}

/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier repère LUI-MÊME les rangées de chaque ligne de son tableau, et ne rend des cadres que si TOUT est prouvé :
 * le tableau est compris en entier, il porte autant de lignes que de lignes lues (`lignes`, sans les lignes ajoutées à la main), et à chaque rang, dans l'ordre, le même montant HT, au centime.
 * Chaque ligne qui n'est pas une éco-contribution reçoit UN cadre : la rangée du montant, sa référence au-dessus et ses rangées de suite, de la même page (une ligne coupée par un saut de page :
 * le morceau qui porte le montant). Les rangées « LOT N° » et « QUANTITE : » n'y entrent pas. Rend Map(position → cadre), ou null (la règle commune travaille seule, comme avant).
 * `rangees` : les rangées du PDF ({ texte, page, … }) ; `cadreDeRangee` : la fonction commune qui donne le cadre d'une rangée.
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length || typeof cadreDeRangee !== 'function') return null;
  const a = analyser(rangees.map((r) => ({ texte: r.texte, page: r.page })));
  if (!a) return null;
  const lues = [...lignes].sort((x, y) => Number(x.position) - Number(y.position));
  if (a.lignes.length !== lues.length || new Set(lues.map((l) => Number(l.position))).size !== lues.length) return null;
  const prises = new Set();
  const sortie = new Map();
  for (const [k, x] of a.lignes.entries()) {
    const l = lues[k];
    if (!Number.isInteger(Number(l.position))) return null;
    if (l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '' || cts(x.total) !== cts(l.montant_ht)) return null;
    const page = rangees[x.rang].page;
    const idx = [...(x.refRang !== null && rangees[x.refRang].page === page ? [x.refRang] : []), x.rang, ...x.suites.filter((i) => rangees[i].page === page)];
    if (idx.some((i) => prises.has(i))) return null;
    idx.forEach((i) => prises.add(i));
    if (x.sorte === 'eco') continue;
    const cadres = idx.map((i) => cadreDeRangee(rangees[i]));
    if (cadres.some((c) => !c)) return null;
    const x1 = Math.min(...cadres.map((c) => c.x));
    const y1 = Math.min(...cadres.map((c) => c.y));
    const x2 = Math.max(...cadres.map((c) => c.x + c.largeur));
    const y2 = Math.max(...cadres.map((c) => c.y + c.hauteur));
    const r4 = (v) => Math.round(v * 10000) / 10000;
    sortie.set(Number(l.position), { page: cadres[0].page, x: r4(x1), y: r4(y1), largeur: r4(x2 - x1), hauteur: r4(y2 - y1) });
  }
  return sortie.size ? sortie : null;
}

const REF = 'PR MyCoop';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'mycoop',
  nom: NOM,
  sirens: Object.freeze([SIREN]),   // jamais pour le reconnaître : seulement pour chercher dans la base l'IBAN de ses factures qui comptent (statut interne acceptee), et pour les cadres après la lecture par le code
  motsNom: Object.freeze([]),       // jamais par le nom
  // Reconnu SEULEMENT par son IBAN (connu dans la base de l'espace) ET cette phrase, seule sur sa rangée (fournisseurs/index.js) : jamais par son SIREN, un mot ou un en-tête seul.
  reconnuParIbanEtPhrase: Object.freeze({ phrase: new RegExp(`(?:^|\\n)${RE_PHRASE.source.slice(1, -1)}(?=\\n|$)`) }),
  lire,
  rangeeDeBon,      // cadres jaunes des bons et de leur texte (reperes.js)
  cadresDeLignes,   // cadres jaunes des lignes, repérés par ce fichier (reperes.js les prend tels quels, seulement si la lecture a reconnu ce fournisseur)
  consigne: [
    'Consigne propre à ce fournisseur (MyCoop) :',
    '- Le numéro de la facture est la cellule sous « Numéro » ; le code du client est la cellule voisine : il n\'en fait jamais partie. Un document titré « AVOIR » est un avoir.',
    '- Chaque rangée « LIVRAISON N° … DU … -REF. <texte> » ouvre un bon ; « COMMANDE N° … » dessous est sa commande.',
    '- La référence d\'une ligne est imprimée seule sur la rangée du dessus ; la quantité est celle de la colonne « Quantité (Uv) » ; « QUANTITE : <n> » sous une ligne n\'est jamais sa quantité.',
    '- « TRANSPORT (FRANCO) » sans montant n\'est pas une ligne ; « FONDS DE GARANTIE » est une ligne, hors TVA ; chaque rangée « Eco-contribution … » du tableau est une ligne à part.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que glc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu par deux preuves ensemble : son IBAN imprimé, égal à celui de ses factures déjà vérifiées, et une phrase de son pied. Sinon : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA, une fois reconnu ; une rangée non comprise ou un total qui ne tombe pas juste : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'nom_fixe', nom: 'Nom du fournisseur', quoi: 'Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le numéro de la facture ne prend jamais le code du client, imprimé à côté.', depuis: DEPUIS, ref: REF },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Référence (seule au-dessus), désignation, quantité « Uv », unité, prix, montant, code TVA ; la quantité est celle qui, multipliée par le prix, donne le montant.', depuis: DEPUIS, ref: REF },
    { code: 'designation_suite', nom: 'Désignation sur plusieurs rangées', quoi: 'Une ou deux rangées de texte sous une ligne sont la suite de sa désignation, même après un saut de page ; une troisième : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'achat_groupe', nom: 'Achat groupé', quoi: 'Sous une rangée « LOT N° … », la référence est le premier mot de la ligne ; « QUANTITE : … » dessous est gardée mot pour mot, jamais comme quantité.', depuis: DEPUIS, ref: REF },
    { code: 'eco_contribution', nom: 'Éco-contribution', quoi: 'Chaque rangée « Eco-contribution … » est une ligne à part, pas un article ; à 0 € ce n\'est pas une ligne ; le récapitulatif du pied sert de preuve.', depuis: DEPUIS, ref: REF },
    { code: 'pas_un_article', nom: 'Transport, fonds de garantie, cadeaux', quoi: 'Transport, port, fonds de garantie et cadeaux (prix 0,0001, sans montant) ne sont pas des articles ; leur quantité et leur prix imprimés restent visibles.', depuis: DEPUIS, ref: REF },
    { code: 'franco', nom: 'Transport franco', quoi: '« TRANSPORT (FRANCO) », sans aucun montant, n\'est pas une ligne.', depuis: DEPUIS, ref: REF },
    { code: 'tva', nom: 'TVA', quoi: 'Le fonds de garantie est hors TVA (taux 0) : la base de TVA imprimée doit être le total des autres lignes, au centime.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque rangée « LIVRAISON N° … DU … -REF. … » ouvre un bon ; le texte après « -REF. » est gardé tel quel (« Réf »), jamais une affectation ; commande dessous.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Ce fichier repère lui-même les rangées de chaque ligne ; un cadre prend la référence, le montant et la suite de la désignation ; sans preuve, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon et son texte sont surlignés sur la rangée « LIVRAISON N° … » ; « COMMANDE … » n\'est jamais un bon.', depuis: DEPUIS, ref: REF },
    { code: 'avoir', nom: 'Avoir', quoi: 'Un document titré « AVOIR » est un avoir, ses montants imprimés en négatif ; un titre et des montants de signes contraires : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'echeance', nom: 'Échéance', quoi: 'L\'échéance est la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) ») ; absente ou écrite deux fois : rien.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures (mise en page inconnue), elle reçoit une consigne propre : numéro, bons, référence, quantité, franco, fonds de garantie.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
