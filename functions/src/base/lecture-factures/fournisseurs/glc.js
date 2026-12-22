// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR GLC (négoce de matériaux) : ne concerne AUCUNE autre facture.
// Même cadre que simc.js, denier.js, sylvestre.js, durance.js et dmbp.js (un fichier par fournisseur, clairement repéré). Ses factures n'impriment ni SIREN ni n° de TVA dans leur texte (son nom est
// une image) : il est reconnu par son SIREN quand il est connu, ou par son identifiant imprimé en pied, « IDU : <identifiant> » (identifiant unique officiel de l'entreprise, donnée publique). La lecture
// par le code n'a lieu que si cette rangée « IDU : … » est imprimée, seule sur sa rangée, dans le pied de la dernière page ; c'est alors seulement que la règle écrit son SIREN dans la lecture.
// Constats sur ses factures (9 vues le 22/12/2026) : un document par PDF, une à cinq pages. En tête de CHAQUE page :
//   « FACTURE » (seul sur sa rangée), « Date | Numéro | Client », « jj/mm/aaaa | <8 chiffres> | <code client> » (le code client est la cellule voisine du numéro : jamais collé à lui),
//   le nom et l'adresse du client, « [PAYS | ]Page | n », « Prix en EUR (HT) », « Article | Quantité (Us) | Quantité (Uv) | Prix base | % | Prix net | Montant ».
// Le tableau :
//  - « LIVRAISON N° <8 chiffres> DU jj/mm/aaaa -REF. <texte libre> » ouvre un bon ; le texte libre continue parfois sur la rangée d'après ; une rangée « COMMANDE N° <8 chiffres> DU … -REF. … »
//    qui la suit donne la commande de ce bon ;
//  - une ligne = « désignation | 6,000 SAC | 6,000 | SAC | 20,00 | 120,00 | 1 » (quantité Us avec son unité, quantité Uv, unité, prix, montant, code TVA), ou, sans unité imprimée,
//    « désignation | 2,000 | 2,000 | 5,00 | 10,00 | 1 » ; pas de référence ; une ou deux rangées de texte dessous sont la suite de la désignation (même après un saut de page) ;
//  - un retour est une ligne à quantité et montant négatifs, parfois suivie de « AVOIR SUR LIVRAISON N° … DU … » : une remarque de la ligne, ni un bon ni un morceau de désignation ;
//  - « ECO CONTRIBUTION <libellé> (<montant unitaire> € / <unité>) | <montant> | <code TVA> » : une éco-contribution, sous son article ;
//  - la consigne de palette et le transport (camion) sont des lignes du tableau, avec quantité et prix : pas des articles.
// Le pied (dernière page) : « ECO-CONTRIBUTION (H.T.) » puis une rangée par libellé (un récapitulatif, jamais des lignes de plus), « TAXES | TVA <code> <taux>% », « Base | … », « Montant | … »,
// « TOTAL H.T. | … », « T.V.A. | … », « TOTAL TTC | … », « NET A PAYER | … », les conditions de règlement (« … (le jj/mm/aaaa) » : l'échéance), « IDU : … », « IBAN … BIC … ».
// « Notre logiciel ne fait pas de suppositions » : au moindre doute (titre autre que « FACTURE », rangée du tableau non comprise, remise imprimée, code de TVA absent du pied, quantité × prix qui ne
// donne pas le montant, total ou récapitulatif des éco-contributions qui ne tombe pas juste au centime, net à payer différent du TTC), le code s'abstient : la lecture de tout le monde prend le relais.
// Aucun avoir de ce fournisseur n'a été vu : un document dont le titre n'est pas « FACTURE » n'est pas lu par le code.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const SIREN = '331139444';
const NOM = 'GLC MATERIAUX';
const IDU = 'FR334853_04YICR';
const LIBELLE_REF = 'Réf';
const MAX_TEXTE = 100;
const SUITES_MAX = 2;      // une désignation tient sur trois rangées au plus (vu : une ou deux rangées de suite)
const SUITE_LONGUEUR_MAX = 60;

const RE_IDU = new RegExp(`^IDU : ${IDU}$`);
const RE_TITRE = /^FACTURE$/;
const RE_INTITULES = /^Date \| Numéro \| Client$/;
const RE_VALEURS = /^(\d{2})\/(\d{2})\/(\d{4}) \| (\d{8}) \| ([0-9A-Z]{1,12})$/;
const RE_PAGE = /^(?:(.+) \| )?Page \| (\d{1,2})$/;
const RE_PRIX_HT = /^Prix en EUR \(HT\)$/;
const RE_ENTETE_TABLEAU = /^Article \| Quantité \(Us\) \| Quantité \(Uv\) \| Prix base \| % \| Prix net \| Montant$/;
const RE_BON = /^LIVRAISON N° (\d{8}) DU (\d{2})\/(\d{2})\/(\d{4}) -REF\.(?: (.*))?$/;
const RE_COMMANDE = /^COMMANDE N° (\d{8}) DU \d{2}\/\d{2}\/\d{4} -REF\.(?: .*)?$/;
const RE_REMARQUE_RETOUR = /^AVOIR SUR LIVRAISON N° \d{8} DU \d{2}\/\d{2}\/\d{4}$/;
const RE_ECO = /^(ECO CONTRIBUTION \S.*?) \((\d{1,4},\d{2,6}) € \/ [A-Za-z0-9²³]{1,6}\)$/;
const RE_RECAP_ECO = /^ECO-CONTRIBUTION \(H\.T\.\)$/;
const RE_RECAP_LIGNE = /^(ECO CONTRIBUTION \S.*?) \| (-?\d{1,7},\d{2})$/;
const RE_TAXES = /^TAXES \| TVA (\d) (\d{1,2},\d{2})%$/;
// Un mot qui ouvre une autre sorte de rangée : jamais lu comme une suite de désignation, ni comme la suite du texte d'un bon (la forme exacte de chacune est testée avant).
const RE_AUTRE_RANGEE = /^(?:LIVRAISON|COMMANDE|AVOIR|FACTURE|ECO|TAXES|TOTAL)(?![\p{L}\d])/iu;
// Sous un article, une rangée qui commence par « BON » ou « BL » ressemble à un bon d'une autre forme : jamais recollée à la désignation (dans le texte libre d'un bon, « BON 0000 » est du texte).
const RE_BON_SUPPOSE = /^(?:BON|BL)(?![\p{L}\d])/iu;
const RE_DATE = /\d{2}\/\d{2}\/\d{4}/;
const RE_DECIMAL = /^-?\d+,\d+/;
const RE_QUANTITE = /^-?\d{1,6},\d{3}$/;
const RE_QUANTITE_UNITE = /^(-?\d{1,6},\d{3}) ([A-Za-z][A-Za-z0-9²³]{0,5})$/;
const RE_UNITE = /^[A-Za-z][A-Za-z0-9²³]{0,5}$/;
const RE_PRIX = /^\d{1,6},\d{2,4}$/;
const RE_MONTANT = /^-?\d{1,7},\d{2}$/;
// Les lignes « pas un article » de son tableau, reconnues par les premiers mots de leur désignation : consigne de palette, transport, forfait de camion (seulement les formes vues).
const RE_HORS_ARTICLE = /^(?:CONSIGNE PALETTE|TRANSPORT|FORFAIT CAMION)(?![\p{L}\d])/u;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const sansBarres = (s) => String(s ?? '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
const unique = (valeurs) => { const s = [...new Set(valeurs)]; return s.length === 1 ? s[0] : null; };

/** Une rangée de texte seul (une cellule, aucun nombre décimal, aucune date, 60 caractères au plus, qui n'ouvre pas une autre sorte de rangée) : la suite d'une désignation, ou du texte d'un bon. */
function texteSeul(rang) {
  const t = String(rang ?? '').trim();
  return t !== '' && !t.includes('|') && t.length <= SUITE_LONGUEUR_MAX && !RE_DECIMAL.test(t) && !RE_DATE.test(t) && !RE_AUTRE_RANGEE.test(t) && !RE_RECAP_ECO.test(t);
}

/** Le texte libre d'un bon (après « -REF. », et sa suite sur la rangée d'après), mot pour mot ; null s'il est vide ou fait seulement de points et de tirets (« . »). */
function texteDuBon(apresRef, suite = null) {
  const t = [apresRef, suite].map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
  return /^[.\-–\s]*$/.test(t) ? null : t.slice(0, MAX_TEXTE);
}

/**
 * Une rangée chiffrée du tableau → { designation, quantite, unite, prix, total, codeTva }, ou null (forme inconnue : remise imprimée, colonne de plus ou de moins, quantité × prix ≠ montant).
 * La quantité rangée est celle de la colonne « Quantité (Uv) », avec son unité : c'est elle qui, multipliée par le prix, donne le montant.
 */
function ligneDuTableau(c) {
  let designation; let quantite; let unite; let prix; let montant; let codeTva; let us;
  if (c.length === 7) {
    [designation, us, quantite, unite, prix, montant, codeTva] = c;
    if (!RE_QUANTITE_UNITE.test(us) || !RE_UNITE.test(unite)) return null;
    us = RE_QUANTITE_UNITE.exec(us)[1];
  } else if (c.length === 6) {
    [designation, us, quantite, prix, montant, codeTva] = c;
    unite = null;
    if (!RE_QUANTITE.test(us)) return null;
  } else return null;
  if (!RE_QUANTITE.test(quantite) || !RE_PRIX.test(prix) || !RE_MONTANT.test(montant) || !/^\d$/.test(codeTva)) return null;
  // Les deux colonnes de quantité portent le même nombre sur toutes les lignes vues (seule l'unité diffère parfois) : deux nombres différents, on ne choisit pas.
  if (nombre(us) !== nombre(quantite)) return null;
  if (!designation || RE_DECIMAL.test(designation) || RE_AUTRE_RANGEE.test(designation)) return null;
  const l = { designation, quantite: nombre(quantite), unite, prix: nombre(prix), total: nombre(montant), codeTva };
  // Quantité × prix = montant, au centime (le montant imprimé est un arrondi du produit) ; un montant à 0,00 avec un prix : on ne lit pas.
  if (Math.abs(l.quantite * l.prix * 100 - cts(l.total)) > 0.5 + 1e-6 || cts(l.total) === 0) return null;
  return l;
}

/**
 * Tout le document, rangée par rangée : `rangs` = [{ texte, page }] dans l'ordre du PDF (page à partir de 1). Rend
 * { numero, date, client, lignes: [{ sorte: 'article' | 'eco', rang (indice de la rangée du montant), suites: [indices], designation, quantite, unite, prix, total, codeTva, libelleEco, ecoUnitaire }],
 *   bons, mentions: { position: texte }, pied: [indices] }, ou null dès qu'une rangée n'est pas comprise (jamais une rangée du tableau perdue en silence).
 */
function analyser(rangs) {
  const pages = [];
  rangs.forEach((r, i) => { const p = Number(r.page); (pages[p - 1] ??= []).push(i); });
  if (!pages.length || [...pages.keys()].some((k) => !pages[k]?.length)) return null;
  const t = (i) => String(rangs[i]?.texte ?? '');
  const entetes = [];
  const lignes = [];
  const bons = [];
  const mentions = {};
  let pied = null;
  // Ce que la rangée d'avant était : 'bon', 'suite_bon', 'commande', 'ligne', 'suite', 'remarque', 'eco', ou null (début du tableau).
  let etat = null;
  let suites = 0;
  for (const [k, idx] of pages.entries()) {
    if (pied) return null;   // des rangées après le pied : une page de plus, on ne lit pas
    // L'en-tête de la page : le titre sur trois rangées, le client, « Page | n », « Prix en EUR (HT) », l'en-tête du tableau.
    const v = RE_VALEURS.exec(t(idx[2]));
    if (!RE_TITRE.test(t(idx[0])) || !RE_INTITULES.test(t(idx[1])) || !v) return null;
    const iPage = idx.findIndex((i, n) => n > 2 && n <= 9 && RE_PAGE.test(t(i)));
    const pg = iPage < 0 ? null : RE_PAGE.exec(t(idx[iPage]));
    if (!pg || Number(pg[2]) !== k + 1 || !RE_PRIX_HT.test(t(idx[iPage + 1])) || !RE_ENTETE_TABLEAU.test(t(idx[iPage + 2]))) return null;
    const client = [...idx.slice(3, iPage).map((i) => sansBarres(t(i))), ...(pg[1] ? [sansBarres(pg[1])] : [])].filter(Boolean);
    entetes.push({ date: iso(v[3], v[2], v[1]), numero: v[4], client: client.join('\n') });
    const corps = idx.slice(iPage + 3);
    const fin = corps.findIndex((i) => RE_RECAP_ECO.test(t(i)) || /^TAXES\b/.test(t(i)));
    if (fin >= 0) pied = corps.slice(fin);
    for (const i of fin >= 0 ? corps.slice(0, fin) : corps) {
      const rang = t(i).trim();
      const c = cellules(rang);
      const avant = etat;
      const b = RE_BON.exec(rang);
      if (b) {
        bons.push({ type: 'BL', numero: b[1], date: iso(b[4], b[3], b[2]), commande: null, chantier: texteDuBon(b[5]), libelle_chantier: LIBELLE_REF, premiere_ligne: lignes.length + 1, derniere_ligne: lignes.length, _ref: b[5] ?? '' });
        etat = 'bon';
        continue;
      }
      const commande = RE_COMMANDE.exec(rang);
      if (commande) {
        // La commande du bon du dessus, une seule : ailleurs, la rangée n'est pas comprise.
        if (avant !== 'bon' && avant !== 'suite_bon') return null;
        bons.at(-1).commande = commande[1];
        etat = 'commande';
        continue;
      }
      if (RE_REMARQUE_RETOUR.test(rang)) {
        // La remarque d'un retour : juste sous une ligne d'article à montant négatif (ou sa suite), une seule fois.
        const l = lignes.at(-1);
        if ((avant !== 'ligne' && avant !== 'suite') || !l || l.sorte !== 'article' || !(l.total < 0)) return null;
        mentions[lignes.length] = rang.slice(0, MAX_TEXTE);
        etat = 'remarque';
        continue;
      }
      const eco = c.length === 3 ? RE_ECO.exec(c[0]) : null;
      if (eco) {
        if (!RE_MONTANT.test(c[1]) || !/^\d$/.test(c[2]) || cts(nombre(c[1])) === 0) return null;
        lignes.push({ sorte: 'eco', rang: i, suites: [], designation: c[0], quantite: null, unite: null, prix: null, total: nombre(c[1]), codeTva: c[2], libelleEco: eco[1], ecoUnitaire: nombre(eco[2]) });
        if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
        etat = 'eco';
        continue;
      }
      if (c.length > 1 || RE_DECIMAL.test(rang)) {
        // Une rangée de plusieurs cellules : une ligne du tableau, dans l'une des deux formes vues ; toute autre (une suite coupée en cellules, une éco-contribution d'une autre forme) : on ne lit pas.
        const l = RE_AUTRE_RANGEE.test(rang) ? null : ligneDuTableau(c);
        if (!l) return null;
        lignes.push({ sorte: 'article', rang: i, suites: [], ...l, libelleEco: null, ecoUnitaire: null });
        if (bons.length) bons.at(-1).derniere_ligne = lignes.length;
        etat = 'ligne';
        suites = 0;
        continue;
      }
      if (!texteSeul(rang)) return null;
      if (avant === 'bon') {
        // Le texte libre du bon continue sur la rangée d'après (une seule rangée de suite).
        const bon = bons.at(-1);
        bon.chantier = texteDuBon(bon._ref, rang);
        etat = 'suite_bon';
        continue;
      }
      // La suite de la désignation : sous une ligne d'article (ou sous sa première suite), jamais ailleurs (sous une éco-contribution, une remarque, une commande : rangée inconnue).
      if ((avant !== 'ligne' && avant !== 'suite') || suites >= SUITES_MAX || RE_BON_SUPPOSE.test(rang)) return null;
      const l = lignes.at(-1);
      l.designation = `${l.designation} ${rang}`.slice(0, 500);
      l.suites.push(i);
      suites += 1;
      etat = 'suite';
    }
  }
  if (!pied || !lignes.length) return null;
  const numero = unique(entetes.map((e) => e.numero));
  const date = unique(entetes.map((e) => e.date));
  if (!numero || !date) return null;
  return { numero, date, client: unique(entetes.map((e) => e.client)), lignes, bons: bons.map(({ _ref, ...b }) => b), mentions, pied };
}

/** La valeur écrite après un libellé du pied, sur UNE seule rangée du pied ; null si elle est absente, écrite deux fois ou d'une autre forme (un total négatif n'a pas cette forme). */
function montantDuPied(textes, libelle) {
  const trouves = textes.map((r) => cellules(r)).filter((c) => c.length === 2 && c[0] === libelle);
  return trouves.length === 1 && /^\d{1,7},\d{2}$/.test(trouves[0][1]) ? nombre(trouves[0][1]) : null;
}

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page ou identifiant non reconnus, ou lecture qui ne tombe pas juste : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const rangs = pages.flatMap((p, k) => (Array.isArray(p) ? p : []).map((r) => ({ texte: String(r ?? ''), page: k + 1 })));
  const a = analyser(rangs);
  if (!a) return null;
  const pied = a.pied.map((i) => rangs[i].texte.trim());
  // Son identifiant, seul sur sa rangée, dans le pied : sans lui, la règle n'écrit pas son SIREN et ne lit rien.
  if (pied.filter((r) => RE_IDU.test(r)).length !== 1) return null;
  // La TVA : un seul code et un seul taux imprimés (« TAXES | TVA 1 20,00% ») ; toutes les lignes portent ce code. Deux taux, ou un code absent du pied : on ne lit pas.
  const taxes = pied.map((r) => RE_TAXES.exec(r)).filter(Boolean);
  if (taxes.length !== 1 || pied.filter((r) => /^TAXES\b/.test(r)).length !== 1) return null;
  const [, codeTva, tauxLu] = taxes[0];
  const taux = nombre(tauxLu);
  if (a.lignes.some((l) => l.codeTva !== codeTva)) return null;
  const base = montantDuPied(pied, 'Base');
  const montantTva = montantDuPied(pied, 'Montant');
  const ht = montantDuPied(pied, 'TOTAL H.T.');
  const tva = montantDuPied(pied, 'T.V.A.');
  const ttc = montantDuPied(pied, 'TOTAL TTC');
  const net = montantDuPied(pied, 'NET A PAYER');
  if ([base, montantTva, ht, tva, ttc, net].some((x) => x === null)) return null;
  // Juste au centime, sinon abstention : base = HT, HT + TVA = TTC = net à payer, TVA = base × taux (au centime près), somme des lignes = HT.
  if (cts(base) !== cts(ht) || cts(montantTva) !== cts(tva) || cts(ht) + cts(tva) !== cts(ttc) || cts(net) !== cts(ttc)) return null;
  if (Math.abs(ht * taux - cts(tva)) > 1 + 1e-6) return null;
  if (a.lignes.reduce((s, l) => s + cts(l.total), 0) !== cts(ht)) return null;
  // Le récapitulatif des éco-contributions du pied : la preuve des lignes d'éco-contribution, libellé par libellé, au centime (il n'ajoute aucune ligne).
  const recap = new Map();
  const iRecap = pied.findIndex((r) => RE_RECAP_ECO.test(r));
  if (iRecap >= 0) {
    for (const r of pied.slice(iRecap + 1)) {
      const m = RE_RECAP_LIGNE.exec(r);
      if (!m) break;
      if (recap.has(m[1])) return null;
      recap.set(m[1], cts(nombre(m[2])));
    }
  }
  const parLibelle = new Map();
  for (const l of a.lignes.filter((x) => x.sorte === 'eco')) parLibelle.set(l.libelleEco, (parLibelle.get(l.libelleEco) ?? 0) + cts(l.total));
  if (recap.size !== parLibelle.size || [...parLibelle].some(([libelle, somme]) => recap.get(libelle) !== somme)) return null;
  const lignes = [];
  const imprimes = {};
  for (const l of a.lignes) {
    const horsArticle = l.sorte === 'eco' || RE_HORS_ARTICLE.test(l.designation);
    lignes.push({ designation: l.designation, ...(l.sorte === 'article' ? { quantite: l.quantite, unite: l.unite, prix_unitaire_ht: l.prix } : {}), total_ht: l.total, taux_tva: taux, ...(horsArticle ? { frais: true } : {}) });
    // Consigne et transport : « pas un article » (le moteur leur retire quantité et prix), mais la quantité et le prix imprimés sont gardés à part, par position, pour l'écran.
    if (l.sorte === 'article' && horsArticle) (imprimes.frais_imprimes ??= {})[lignes.length] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
    if (l.sorte === 'eco') (imprimes.eco_unitaires ??= {})[lignes.length] = l.ecoUnitaire;
  }
  if (Object.keys(a.mentions).length) imprimes.mentions_imprimees = a.mentions;
  // L'échéance : la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) »), une seule ; sinon rien.
  const echeances = pied.map((r) => /^[^|]{1,80} \(le (\d{2})\/(\d{2})\/(\d{4})\)$/.exec(r)).filter(Boolean);
  const echeance = echeances.length === 1 ? iso(echeances[0][3], echeances[0][2], echeances[0][1]) : null;
  const iban = unique(pied.map((r) => /^IBAN (FR\d{2}(?: [0-9A-Z]{4}){5} [0-9A-Z]{3}) BIC\b/.exec(r)?.[1]).filter(Boolean));
  // Le client : la première rangée du cadre d'adresse est son nom, les suivantes son adresse (les mêmes sur toutes les pages, sinon rien).
  const [nomClient, ...adresseClient] = (a.client ?? '').split('\n').filter(Boolean);
  return {
    numero: a.numero, avoir: false, bons: a.bons, nonComprises: 0, avertissements: [], imprimes,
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
 * Rend { type, numero, jour, mois, commande, chantier }, ou null pour toute autre rangée (« AVOIR SUR LIVRAISON … », « COMMANDE … », une ligne, le pied).
 * `suivante` = la rangée d'après : « COMMANDE N° … » (la commande du bon), ou la suite du texte libre du bon.
 */
function rangeeDeBon(texteRangee, suivante = '') {
  const b = RE_BON.exec(String(texteRangee ?? '').trim());
  if (!b) return null;
  const s = String(suivante ?? '').trim();
  const commande = RE_COMMANDE.exec(s);
  return { type: 'BL', numero: b[1], jour: b[2], mois: b[3], commande: commande ? commande[1] : null, chantier: texteDuBon(b[5], !commande && texteSeul(s) ? s : null) };
}

/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier repère LUI-MÊME les rangées de chaque ligne de son tableau, et ne rend des cadres que si TOUT est prouvé :
 * le tableau est compris en entier, il porte autant de lignes que de lignes lues (`lignes`, sans les lignes ajoutées à la main), et à chaque rang, dans l'ordre, le même montant HT, au centime
 * (deux lignes jumelles reçoivent ainsi chacune SA rangée). Chaque article reçoit UN cadre : la rangée du montant et ses rangées de suite de la même page (une ligne coupée par un saut de page :
 * le morceau qui porte le montant). Une éco-contribution n'a jamais de cadre. Rend Map(position → cadre), ou null (un seul contrôle qui échoue : la règle commune travaille seule, comme avant).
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
    const idx = [x.rang, ...x.suites.filter((i) => rangees[i].page === rangees[x.rang].page)];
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

const REF = 'PR F2';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'glc',
  nom: NOM,
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  // Son identifiant officiel imprimé en pied, seul sur sa rangée (ses factures n'impriment pas son SIREN) : jamais une phrase, jamais un mot.
  entetes: Object.freeze([new RegExp(`(?:^|\\n)IDU : ${IDU}(?=\\n|$)`)]),
  lire,
  rangeeDeBon,      // cadres jaunes des bons et de leur texte (reperes.js)
  cadresDeLignes,   // cadres jaunes des lignes, repérés par ce fichier (reperes.js les prend tels quels)
  consigne: [
    'Consigne propre à ce fournisseur (GLC) :',
    '- Le numéro de la facture est la cellule sous « Numéro » ; le code du client est la cellule voisine : il n\'en fait jamais partie.',
    '- Chaque rangée « LIVRAISON N° <numéro> DU jj/mm/aaaa -REF. <texte> » ouvre un bon ; « COMMANDE N° … » dessous est sa commande ; « AVOIR SUR LIVRAISON N° … » n\'est ni un bon ni une ligne.',
    '- Dans chaque ligne, la quantité est celle de la colonne « Quantité (Uv) » ; les rangées de texte sous une ligne sont la suite de sa désignation ; il n\'y a pas de référence.',
    '- Chaque rangée « ECO CONTRIBUTION … » du tableau est une ligne à part ; le récapitulatif « ECO-CONTRIBUTION (H.T.) » du pied n\'ajoute aucune ligne.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu par son SIREN, ou par son identifiant officiel imprimé en pied de facture (« IDU : … »), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA, si son identifiant est imprimé en pied ; une rangée non comprise ou un total qui ne tombe pas juste : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'nom_fixe', nom: 'Nom du fournisseur', quoi: 'Le fournisseur est toujours écrit de la même façon, avec son SIREN ; le numéro de la facture ne prend jamais le code du client, imprimé à côté.', depuis: DEPUIS, ref: REF },
    { code: 'colonnes', nom: 'Colonnes d\'une ligne', quoi: 'Désignation, quantité, unité, prix, montant, code TVA ; pas de référence ; la quantité est celle qui, multipliée par le prix, donne le montant.', depuis: DEPUIS, ref: REF },
    { code: 'designation_suite', nom: 'Désignation sur plusieurs rangées', quoi: 'Une ou deux rangées de texte sous un article sont la suite de sa désignation, même après un saut de page ; une troisième, ou une date : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'retour', nom: 'Retour de marchandise', quoi: 'Un retour garde le nom de l\'article, en négatif ; la phrase « AVOIR SUR LIVRAISON N° … » imprimée dessous est gardée à côté de la ligne, mot pour mot.', depuis: DEPUIS, ref: REF },
    { code: 'eco_contribution', nom: 'Éco-contribution', quoi: 'Chaque rangée « ECO CONTRIBUTION … » du tableau est une ligne à part, pas un article ; le récapitulatif du pied sert de preuve, sans rien ajouter.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_transport', nom: 'Consigne et transport', quoi: 'Consigne de palette, transport et forfait de camion ne sont pas des articles ; leur quantité et leur prix imprimés sont montrés dans Qté et Prix.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Chaque rangée « LIVRAISON N° … DU … -REF. … » ouvre un bon ; le texte après « -REF. » est gardé tel quel (« Réf »), jamais une affectation ; commande dessous.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Ce fichier repère lui-même les rangées de chaque ligne ; un cadre prend le montant et la suite de la désignation ; sans preuve, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le bon et son texte sont surlignés sur la rangée « LIVRAISON N° … » ; « AVOIR SUR LIVRAISON … » et « COMMANDE … » ne sont jamais des bons.', depuis: DEPUIS, ref: REF },
    { code: 'echeance', nom: 'Échéance', quoi: 'L\'échéance est la date entre parenthèses à la fin des conditions de règlement (« … (le jj/mm/aaaa) ») ; absente ou écrite deux fois : rien.', depuis: DEPUIS, ref: REF },
    { code: 'avoir', nom: 'Avoir', quoi: 'Aucun avoir de ce fournisseur n\'a été vu : un document dont le titre n\'est pas « FACTURE » n\'est pas lu par le code, la lecture commune décide.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : numéro sans le code du client, bons, quantité, éco-contributions du tableau.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
