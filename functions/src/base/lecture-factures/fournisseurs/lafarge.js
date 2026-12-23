// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR LAFARGE BÉTON (béton prêt à l'emploi) : ne concerne AUCUNE autre facture.
// Voulu par le propriétaire le 22/12/2026 pour les factures de béton : un code spécifique, dans SON fichier, « N'essaye pas de généraliser cette facture ».
// TOUT ce qui touche à ce fournisseur vit ici : la lecture par le code, les bons de livraison (un bon = un bloc de lignes), le chantier (nom et adresse), et le repérage des cadres jaunes
// de ses lignes (`cadresDeLignes`) et de ses bons (`rangeeDeBon` ; L11 : `blocsDesBons`, numéro du bon, bon entier et chantier). La règle commune (reperes.js) ne fait que prendre ce que ce fichier lui donne ; rien de ce fichier n'y est écrit.
// Même cadre que simc.js et durance.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement ; la lecture par code n'a lieu que si ce SIREN est écrit sur la rangée
// « RCS » du vendeur (jamais une mention citée ailleurs). Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures (format « récent », vu le 22/12/2026 ; valeurs remplacées) :
//  - titre répété sur chaque page de la facture : « Page n / T », « FACTURE Nº <numéro> » ou « AVOIR Nº <numéro> », « du | jj/mm/aaaa » ; les pages SANS ce titre (conditions générales
//    de vente, texte) ne sont jamais lues, même si elles portent des nombres ou les mots des totaux ;
//  - en-tête du tableau répété sur chaque page, qui finit par la rangée « livraison | eq /m3) | … » ; chaque page finit par « SOUS-TOTAL HT: | <montant> » (jamais une ligne) ;
//  - « Chantier: <NOM> » (le nom peut continuer sur la rangée d'après), puis l'adresse (rangée qui commence par un numéro), puis « <code postal> <ville> » ; le chantier vaut jusqu'à
//    « SOUS TOTAL CHANTIER | <quantité> M3 | <montant> » ; des rangées de texte libre peuvent précéder « Chantier: » (jamais le chantier) ;
//  - un bon : « jj/mm SITE | <N° bon> <libellé> | … » ou « jj/mm | SITE | <N° bon> <libellé> | … » (site expéditeur sur un ou deux mots ; N° de 4 à 7 chiffres, parfois suivi d'une
//    lettre : un bon distinct ; N° collé au libellé ou dans sa propre cellule) ; la rangée du béton porte aussi le poids CO2 et la classe GWR ; toutes les rangées dessous (immobilisation,
//    voyage incomplet, surcharge, contribution, éco-participation, pompe…) sont du MÊME bon, jusqu'au bon suivant ou au sous-total du chantier ; un bon peut passer à la page suivante ;
//  - une ligne : « <libellé> | <quantité> <unité> | <prix> | <montant> [| <code TVA>] », ou « <libellé> | <quantité> <unité> | <code TVA> » sans prix ni montant (montant 0, prix non lu) ;
//  - après le sous-total du chantier : « frais de facturation | <montant> » (hors bon), puis « VOLUME TOTAL CLIENT + TOTAL HT | <quantité> M3 | <total HT> » ;
//  - totaux : « <code> | <taux> | <HT> | <TVA> | <TTC> » par taux, « A PAYER TTC | <TTC> EUR » (avoir : « NET A VOTRE CREDIT TTC | … ») ; parfois sur une page après celle du total HT.
// Le format « ancien » (avant avril 2026 : « Nº DE FACTURE | … », « CHANTIER : … », « NET A PAYER ») est lu par `analyserAncien` depuis le 23/12/2026, avec les mêmes preuves au centime :
//  - titre « FACTURE EN EURO », « Nº DE FACTURE | <numéro> », « BONS | DU jj/mm/aa AU jj/mm/aa », « DATE FACTURE | jj/mm/aa », « PAGE : n » répétés sur chaque page ; le tableau suit la rangée « JOUR » ;
//  - un bon : « jj | SITE | <N° bon> | <libellé> | … » (le jour seul : le mois vient de la période des bons) ; le libellé peut être seul, ses nombres sur la rangée d'après ;
//  - une ligne : « <libellé> | <quantité> | <unité> | <prix> | <montant> | <code TVA> » ; une rangée du camion « … | <quantité> | M3 » sans prix redit la quantité du béton : jamais une ligne ;
//  - le véhicule d'une prestation, sur la rangée de ses nombres (« 8X4.GOULOTTE | <plaque> | 1,00 | F | … »), n'entre pas dans son libellé (`sansVehicule`) ;
//  - une page qui n'est pas la dernière finit par « - | A REPORTER | - | x », la suivante commence par « - REPORT | - | x » : x est la somme des lignes déjà lues, au centime ;
//  - après « TOTAL | CHANTIER | <quantité> | M3 » : les contributions (« (T14) | … | <quantité> | <prix> | <montant> | <code> », sans unité, hors bon), « TOTAL | HORS | TAXE | x », puis le coût de
//    facturation « F.F. » sur la rangée du règlement. Les avoirs de ce format n'ont jamais été vus : le code s'abstient.
// Dans le doute (rangée chiffrée jamais vue, total qui ne tombe pas juste au centime, mise en page inconnue), le code s'abstient : la lecture de tout le monde prend le relais.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================
import { estEcoContribution } from '../eco-contribution.js';

const SIREN = '414815043';
const RE_TITRE = /^(FACTURE|AVOIR) N[º°o] ?(\d{6,12})$/;
const RE_PAGE = /^Page \d{1,2} \/ \d{1,2}$/;
const RE_DATE_FACTURE = /^du \| (\d{2})\/(\d{2})\/(\d{4})$/;
const RE_FIN_ENTETE = /^livraison \| eq \/m3\)/;
const RE_FIN_PAGE = /^SOUS-TOTAL HT ?:/;
const RE_CHANTIER = /^Chantier ?: ?(.*)$/;
const RE_POSTAL = /^\d{5} [^\d|]/;
const RE_COMMANDE = /^Commande N[º°o] ?:/;
const RE_SOUS_TOTAL = /^SOUS TOTAL CHANTIER \| (.+)$/;
const RE_FRAIS = /^frais de facturation \| (.+)$/i;
const RE_VOLUME = /^VOLUME TOTAL CLIENT \+ TOTAL HT \| (.+)$/;
const RE_TTC = /^(?:A PAYER TTC|NET A VOTRE CREDIT TTC) \| (\d{1,3}(?: \d{3})*,\d{2}) EUR$/;
const RE_TAUX = /^(\d) \| (\d{1,2},\d{2}) \| (\d{1,3}(?: \d{3})*,\d{2}) \| (\d{1,3}(?: \d{3})*,\d{2}) \| (\d{1,3}(?: \d{3})*,\d{2})$/;
const RE_ECHEANCE = /ECH[ÉE]ANCE ?: ?\| (\d{2})\/(\d{2})\/(\d{4})/;
const RE_DATEE = /^(\d{2})\/(\d{2})(?: (.+))?$/;
const RE_SITE = /^[A-ZÀ-Ü][A-ZÀ-Ü'.-]*(?: [A-ZÀ-Ü][A-ZÀ-Ü'.-]*)?$/;
const RE_NUM_BON = /^(\d{4,7}[A-Z]?)(?: (.+))?$/;
const MONTANT = /^\d{1,3}(?: \d{3})*,\d{2}$/;
const PRIX = /^\d{1,3}(?: \d{3})*,\d{2,4}$/;
const QUANTITE = /^(\d{1,6}(?:,\d{1,3})?) ([A-Za-z][A-Za-z0-9]{0,4})$/;
// Un montant n'importe où dans la rangée (pas seulement à la fin) : « 12,00 », « 1 234,56 » ; jamais un code collé à des lettres comme « CL0,40 ».
const CHIFFREE = /(?:^|[\s|])\d{1,3}(?: \d{3})*,\d{2}(?=$|[\s|])/;

const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cellules = (t) => String(t ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
const somme = (xs) => xs.reduce((s, x) => s + cts(x), 0);
const SIREN_ECRIT = `${SIREN.slice(0, 3)}[ .]?${SIREN.slice(3, 6)}[ .]?${SIREN.slice(6)}`;
// Le SIREN du vendeur : sur la rangée (ou la cellule de fin) « RCS <SIREN> <ville> », ou sur la rangée « SIRET <SIREN> <5 chiffres> … » des mentions du vendeur ; jamais une mention citée ailleurs.
const RE_RCS = new RegExp(`(?:^|\\| |- )RCS ${SIREN_ECRIT} [A-Z][A-Z -]*$`);
const RE_SIRET = new RegExp(`^SIRET ${SIREN_ECRIT} (\\d{5})(?!\\d)`);
const sirenDuVendeur = (t) => RE_RCS.test(t) || RE_SIRET.test(t);

/**
 * La fin d'une rangée de ligne : « <quantité> <unité> | <prix> | <montant> [| <code TVA>] » ou « <quantité> <unité> | <code TVA> » (sans prix ni montant).
 * Rend { quantite, unite, prix, total, code, reste (les cellules d'avant) }, ou null.
 */
function queue(c) {
  let k = c.length;
  const code = k && /^\d$/.test(c[k - 1]) ? c[k - 1] : null;
  if (code) k -= 1;
  if (k >= 4 && MONTANT.test(c[k - 1]) && PRIX.test(c[k - 2]) && QUANTITE.test(c[k - 3])) {
    const [, q, unite] = QUANTITE.exec(c[k - 3]);
    return { quantite: nombre(q), unite, prix: nombre(c[k - 2]), total: nombre(c[k - 1]), code, reste: c.slice(0, k - 3) };
  }
  if (code && k >= 2 && QUANTITE.test(c[k - 1])) {
    const [, q, unite] = QUANTITE.exec(c[k - 1]);
    return { quantite: nombre(q), unite, prix: null, total: 0, code, reste: c.slice(0, k - 1) };
  }
  return null;
}

/** Le poids CO2 et la classe GWR imprimés sur la rangée du béton (cellules entre le libellé et la quantité) : { co2, classe } (chacun peut être null), ou null s'il n'y a rien. */
function indicateurs(cs) {
  if (!cs.length) return null;
  const co2 = /^(\d{1,4})(?: \d{1,3})?$/.exec(cs[0]);
  const classe = cs.find((c) => /^GWR\d$/.test(c)) ?? null;
  return co2 || classe ? { co2: co2 ? Number(co2[1]) : null, classe } : null;
}

/**
 * La rangée datée qui ouvre un bon (ou une livraison sans numéro) : { jour, mois, site, numero (texte, ou null), libelle, q (la queue), indicateurs }, ou null.
 * « jj/mm SITE | N° libellé | … » ou « jj/mm | SITE | N° libellé | … » ; le N° peut être dans sa propre cellule.
 */
function rangeeDatee(texte) {
  const c = cellules(texte);
  const d = RE_DATEE.exec(c[0] ?? '');
  if (!d) return null;
  if (Number(d[1]) < 1 || Number(d[1]) > 31 || Number(d[2]) < 1 || Number(d[2]) > 12) return null;   // une date impossible : jamais un bon (la rangée fait abstenir le code)
  let j = 1;
  const site = d[3] ?? c[j++];
  if (!site || !RE_SITE.test(site)) return null;
  const q = queue(c.slice(j));
  if (!q || !q.reste.length) return null;
  const b = RE_NUM_BON.exec(q.reste[0]);
  let numero = null;
  let libelle;
  let suite;
  if (b && b[2] && !/^\d{5}/.test(b[1])) return null;   // un N° collé au libellé : 5 chiffres au moins, sinon c'est peut-être le début du libellé (jamais un faux bon)
  if (b) {
    numero = b[1];
    libelle = b[2] ?? q.reste[1];
    suite = q.reste.slice(b[2] ? 1 : 2);
  } else {
    libelle = q.reste[0];
    suite = q.reste.slice(1);
  }
  if (!libelle || /^\d+$/.test(libelle)) return null;
  // `cellule` : le rang (parmi les cellules non vides) de la cellule qui COMMENCE par le N° du bon (L11, cadre resserré sur le numéro) ; null sans numéro.
  return { jour: d[1], mois: d[2], site, numero, libelle, q, indicateurs: indicateurs(suite), cellule: numero ? j : null };
}

/** L11 : la place (indice de caractère dans `texte`) où commence la `k`-ième cellule non vide (mêmes cellules que `cellules`), ou -1. */
function debutDeCellule(texte, k) {
  let n = -1;
  let pos = 0;
  for (const brut of String(texte ?? '').split('|')) {
    const t = brut.trim();
    if (t !== '') { n += 1; if (n === k) return pos + brut.indexOf(t); }
    pos += brut.length + 1;
  }
  return -1;
}

/**
 * Le document, lu sur les rangées { texte, page } de TOUTES les pages du PDF : seulement les pages qui portent le titre répété. Rend la structure lue
 * { titre, numero, avoir, date, echeance, lignes: [{ i (indice de rangée), designation, quantite, unite, prix, total, code, frais, eco, bon (indice) | null, co2, classe }],
 *   bons: [{ numero, jour, mois, site, chantier }], ht, tva, ttc, taux: Map(code → taux) }, ou null (mise en page non reconnue, ou un chiffre qui ne tombe pas juste au centime).
 */
function analyserRecent(rangees) {
  const pages = new Map();
  rangees.forEach((r, i) => { if (!pages.has(r.page)) pages.set(r.page, []); pages.get(r.page).push(i); });
  // Les pages de la facture : celles qui portent « Page n / T » ET le titre ; une page avec un AUTRE titre : un autre document, mise en page inconnue (rien n'est deviné).
  let titre = null;
  const lues = [];
  for (const idx of pages.values()) {
    const tete = idx.slice(0, 12);
    const t = tete.map((i) => RE_TITRE.exec(rangees[i].texte)).find(Boolean);
    if (!t || !tete.some((i) => RE_PAGE.test(rangees[i].texte))) continue;
    if (titre && (t[1] !== titre[1] || t[2] !== titre[2])) return null;
    titre = titre ?? t;
    lues.push(idx);
  }
  if (!titre) return null;
  const tout = lues.flat();
  if (!tout.some((i) => sirenDuVendeur(rangees[i].texte))) return null;
  const siret = tout.map((i) => RE_SIRET.exec(rangees[i].texte)).find(Boolean);
  const date = tout.map((i) => RE_DATE_FACTURE.exec(rangees[i].texte)).find(Boolean);
  if (!date) return null;
  const echeance = tout.map((i) => RE_ECHEANCE.exec(rangees[i].texte)).find(Boolean) ?? null;
  // Les rangées du tableau, page par page : de la fin de l'en-tête du tableau jusqu'au « SOUS-TOTAL HT » de bas de page.
  const tableau = [];
  for (const idx of lues) {
    const k = idx.findIndex((i) => RE_FIN_ENTETE.test(rangees[i].texte));
    if (k < 0) return null;
    for (const i of idx.slice(k + 1)) {
      if (RE_FIN_PAGE.test(rangees[i].texte)) break;
      tableau.push(i);
    }
  }
  const lignes = [];
  const bons = [];
  const taux = new Map();
  let etat = 'avant';   // avant le premier chantier → chantier → apres (sous-total) → totaux (après « VOLUME TOTAL »)
  let chantier = null;
  let bon = null;
  let debutChantier = 0;
  let enAttente = [];   // texte libre juste avant une rangée datée sans numéro de bon : le début de son libellé
  let ht = null;
  let ttc = null;
  for (let n = 0; n < tableau.length; n += 1) {
    const i = tableau[n];
    const t = rangees[i].texte.trim();
    if (etat === 'totaux') {
      const tx = RE_TAUX.exec(t);
      if (tx) { if (taux.has(tx[1])) return null; taux.set(tx[1], { taux: nombre(tx[2]), ht: nombre(tx[3]), tva: nombre(tx[4]), ttc: nombre(tx[5]) }); continue; }
      const p = RE_TTC.exec(t);
      if (p) { if (ttc !== null) return null; ttc = nombre(p[1]); }
      continue;
    }
    const ch = RE_CHANTIER.exec(t);
    if (ch && (etat === 'avant' || etat === 'apres')) {
      // Le nom (une ou plusieurs rangées), puis l'adresse (rangée qui commence par un chiffre), puis « code postal ville ».
      const suite = tableau.slice(n + 1, n + 5);
      const kPostal = suite.findIndex((x) => RE_POSTAL.test(rangees[x].texte.trim()));
      if (kPostal < 0 || suite.slice(0, kPostal).some((x) => rangees[x].texte.includes('|'))) return null;
      const entre = suite.slice(0, kPostal).map((x) => rangees[x].texte.trim());
      const adresse = entre.length && /^\d/.test(entre.at(-1)) ? entre.pop() : null;
      const nom = [ch[1], ...entre].join(' ').replace(/\s+/g, ' ').trim();
      if (!nom) return null;
      // Des rangées entre le nom et le code postal, mais aucune ne commence par un chiffre : on ne sait pas où finit le nom et où commence l'adresse.
      // Le chantier n'est pas donné (null) ; la lecture des lignes continue.
      const douteux = !adresse && entre.length > 0;
      // `rangees` (L11) : les rangées du nom, de l'adresse et du code postal, de « Chantier: » au code postal compris (pour le cadre du chantier ; jamais rendu par la lecture).
      chantier = douteux ? null : { nom: nom.slice(0, 200), adresse: [adresse, rangees[suite[kPostal]].texte.trim()].filter(Boolean).join(' ').slice(0, 300), rangees: [i, ...suite.slice(0, kPostal + 1)] };
      n += kPostal + 1;
      etat = 'chantier';
      bon = null;
      enAttente = [];
      debutChantier = lignes.length;
      continue;
    }
    if (etat === 'avant') {
      if (CHIFFREE.test(t) || RE_DATEE.test(cellules(t)[0] ?? '')) return null;   // une ligne avant tout chantier : mise en page inconnue
      continue;
    }
    if (etat === 'apres') {
      const f = RE_FRAIS.exec(t);
      if (f) {
        if (!MONTANT.test(f[1])) return null;
        lignes.push({ i, designation: 'frais de facturation', quantite: null, unite: null, prix: null, total: nombre(f[1]), code: null, frais: true, eco: false, bon: null });
        continue;
      }
      const v = RE_VOLUME.exec(t);
      if (v) {
        const c = cellules(v[1]);
        if (!MONTANT.test(c.at(-1) ?? '')) return null;
        ht = nombre(c.at(-1));
        etat = 'totaux';
        continue;
      }
      if (CHIFFREE.test(t)) return null;
      continue;
    }
    // etat === 'chantier'
    if (ch) return null;   // un second « Chantier: » sans « SOUS TOTAL CHANTIER » avant lui : mise en page inconnue, le code s'abstient
    const st = RE_SOUS_TOTAL.exec(t);
    if (st) {
      const c = cellules(st[1]);
      // Le sous-total imprimé doit être la somme des lignes du chantier, au centime : sinon une ligne est mal lue.
      if (!MONTANT.test(c.at(-1) ?? '') || somme(lignes.slice(debutChantier).map((l) => l.total)) !== cts(nombre(c.at(-1)))) return null;
      etat = 'apres';
      chantier = null;
      bon = null;
      enAttente = [];
      continue;
    }
    if (RE_COMMANDE.test(t)) continue;
    const d = rangeeDatee(t);
    if (d) {
      if (d.numero) {
        bons.push({ numero: d.numero, jour: d.jour, mois: d.mois, site: d.site, chantier });
        bon = bons.length - 1;
      } else bon = null;   // une livraison sans numéro de bon : sa ligne et celles d'après restent hors de tout bon (jamais un bon inventé)
      const designation = [...(d.numero ? [] : enAttente), d.libelle].join(' ').replace(/\s+/g, ' ').trim();
      lignes.push({ i, designation, quantite: d.q.quantite, unite: d.q.unite, prix: d.q.prix, total: d.q.total, code: d.q.code, frais: false, eco: estEcoContribution(designation), bon,
        co2: d.indicateurs?.co2 ?? null, classe: d.indicateurs?.classe ?? null });
      enAttente = [];
      continue;
    }
    const q = queue(cellules(t));
    if (q && q.reste.length) {
      const designation = q.reste.join(' ').replace(/\s+/g, ' ').trim();
      if (/^\d{2}\/\d{2}\b/.test(designation)) return null;   // une rangée datée non comprise : jamais lue comme une ligne ordinaire
      lignes.push({ i, designation, quantite: q.quantite, unite: q.unite, prix: q.prix, total: q.total, code: q.code, frais: false, eco: estEcoContribution(designation), bon });
      enAttente = [];
      continue;
    }
    if (CHIFFREE.test(t) || /\d (?:M3|MIN)\b/.test(t)) return null;   // une rangée chiffrée jamais vue : le code s'abstient
    enAttente.push(t);   // texte libre (début de libellé d'une livraison sans numéro) : rien d'autre
  }
  if (etat !== 'totaux' || ht === null || ttc === null || !taux.size || !lignes.length) return null;
  const tva = [...taux.values()].reduce((s, x) => s + cts(x.tva), 0) / 100;
  // Justesse au centime : somme des lignes = HT ; somme des bases du tableau des taux = HT ; HT + TVA = TTC.
  if (somme(lignes.map((l) => l.total)) !== cts(ht) || somme([...taux.values()].map((x) => x.ht)) !== cts(ht) || cts(ht) + cts(tva) !== cts(ttc)) return null;
  return { titre: titre[1], numero: titre[2], avoir: titre[1] === 'AVOIR', date, echeance, siret: siret ? `${SIREN}${siret[1]}` : null, lignes, bons, ht, tva, ttc, taux };
}

// ------------------------------------------------------------------ l'ancienne mise en page (avant avril 2026)
const ANC_NUMERO = /^N[º°o] DE FACTURE \| (\d{6,12})$/;
const ANC_DATE = /^DATE FACTURE \| (\d{2})\/(\d{2})\/(\d{2})$/;
const ANC_PAGE = /^PAGE ?: ?(\d{1,2})$/;
const ANC_PERIODE = /^BONS \| DU (\d{2})\/(\d{2})\/(\d{2}) AU (\d{2})\/(\d{2})\/(\d{2})$/;
const ANC_RCS = new RegExp(`^${SIREN_ECRIT} RCS [A-Z][A-Za-z -]* - Siret ${SIREN_ECRIT} (\\d{5})(?!\\d)`);
const ANC_NOMBRE = '(\\d{1,3}(?: \\d{3})+,\\d{2}|\\d{1,7},\\d{2})';
const ANC_MONTANT = new RegExp(`^${ANC_NOMBRE}$`);
const ANC_UNITE = /^[A-Z][A-Z0-9]{0,4}$/;
const ANC_A_REPORTER = new RegExp(`^- \\| A REPORTER \\| - \\| ${ANC_NOMBRE}$`);
const ANC_REPORT = new RegExp(`^- REPORT \\| - \\| ${ANC_NOMBRE}$`);
const ANC_TOTAL_CHANTIER = new RegExp(`^TOTAL \\| CHANTIER \\| ${ANC_NOMBRE} \\| M3$`);
const ANC_TOTAL_HT = new RegExp(`^TOTAL \\| HORS \\| TAXE \\| ${ANC_NOMBRE}$`);
const ANC_REGLEMENT = new RegExp(`^REGLEMENT .*\\| DATE DE PAIEMENT ?: ?(\\d{2})\\/(\\d{2})\\/(\\d{2})(?: \\| F\\.F\\. \\| ${ANC_NOMBRE})?$`);
const ANC_TAUX = new RegExp(`^(\\d) \\| (\\d{1,2},\\d{2}) \\| ${ANC_NOMBRE} \\| ${ANC_NOMBRE} \\| ${ANC_NOMBRE}$`);
const ANC_TTC = new RegExp(`^${ANC_NOMBRE} \\| EUR$`);
// Un montant quelque part dans une rangée (sans l'espace des milliers aussi) ; jamais « 42,5N » ni « CL0,40 ».
const ANC_CHIFFREE = /(?:^|[\s|-])\d+,\d{2,4}(?=$|[\s|])/;

/** La fin d'une rangée de ligne de l'ancienne mise en page : « <quantité> | <unité> | <prix> | <montant> | <code> » (`sansUnite` : les contributions). Le produit doit tomber juste à un centime près. */
function queueAncienne(c, sansUnite = false) {
  const k = c.length - (sansUnite ? 4 : 5);
  if (k < 1) return null;
  const [q, unite, prix, total, code] = sansUnite ? [c[k], null, ...c.slice(k + 1)] : c.slice(k);
  if (![q, prix, total].every((x) => ANC_MONTANT.test(x)) || !/^\d$/.test(code) || (!sansUnite && !ANC_UNITE.test(unite))) return null;
  if (Math.abs(cts(nombre(q) * nombre(prix)) - cts(nombre(total))) > 1) return null;
  return { quantite: nombre(q), unite, prix: nombre(prix), total: nombre(total), code, reste: c.slice(0, k) };
}

// Le véhicule d'une prestation : « 8X4.GOULOTTE | AA001AA » (type, plaque) ou la plaque seule, juste avant les nombres.
const ANC_PLAQUE = /^[A-Z]{2}-?\d{3}-?[A-Z]{2}$/;
const ANC_TYPE_CAMION = /^\dX\d(?:[. ][A-Z][A-Z. ]*)?$/;
/**
 * Le libellé d'une prestation sans son véhicule (décision du propriétaire, 23/12/2026) : la plaque change à chaque livraison, la même prestation aurait un nom différent à chaque facture.
 * Le type de camion n'est retiré que de la rangée du véhicule, sous un libellé déjà imprimé (`avant`) : dans le libellé lui-même (« LOCATION CAMION 4X4 »), il dit ce qui est loué et il reste.
 */
function sansVehicule(reste, avant) {
  if (!ANC_PLAQUE.test(reste.at(-1) ?? '')) return reste;
  const r = reste.slice(0, -1);
  return avant.length && r.length === 1 && ANC_TYPE_CAMION.test(r[0]) ? [] : r;
}

/** Le jour imprimé d'un bon (« 09 ») → sa date dans la période des bons, s'il n'y en a qu'UNE ; sinon null (rien n'est deviné). */
function dateDansLaPeriode(jour, periode) {
  const t = (a, m, j) => Date.UTC(2000 + Number(a), Number(m) - 1, Number(j));
  const [du, au] = [t(periode[3], periode[2], periode[1]), t(periode[6], periode[5], periode[4])];
  if (!(au >= du) || au - du > 62 * 86400000) return null;
  const vues = [];
  for (let d = du; d <= au; d += 86400000) if (new Date(d).getUTCDate() === Number(jour)) vues.push(new Date(d));
  return vues.length === 1 ? { jour, mois: String(vues[0].getUTCMonth() + 1).padStart(2, '0'), annee: vues[0].getUTCFullYear() } : null;
}

/** L'ancienne mise en page (avant avril 2026) : même entrée et même sortie que `analyserRecent`, ou null au moindre doute (rangée chiffrée jamais vue, report ou total faux d'un centime, page qui manque). */
function analyserAncien(rangees) {
  const pages = new Map();
  rangees.forEach((r, i) => { if (!pages.has(r.page)) pages.set(r.page, []); pages.get(r.page).push(i); });
  const texte = (i) => String(rangees[i].texte ?? '').trim();
  const trouve = (idx, re) => idx.map((i) => re.exec(texte(i))).find(Boolean) ?? null;
  // Les pages de la facture : même titre, même numéro, mêmes dates, pages 1, 2, 3… dans l'ordre. Une page sans numéro (conditions de vente) n'est jamais lue.
  const lues = [];
  let tete = null;
  for (const idx of pages.values()) {
    const numero = trouve(idx, ANC_NUMERO);
    if (!numero) continue;
    const t = { numero: numero[1], date: trouve(idx, ANC_DATE), periode: trouve(idx, ANC_PERIODE), rcs: trouve(idx, ANC_RCS) };
    if (!idx.some((i) => texte(i) === 'FACTURE EN EURO') || !t.date || !t.periode || !t.rcs || Number(trouve(idx, ANC_PAGE)?.[1]) !== lues.length + 1) return null;
    if (tete && ['numero', 'date', 'periode', 'rcs'].some((k) => String(t[k]) !== String(tete[k]))) return null;
    tete = tete ?? t;
    lues.push(idx);
  }
  if (!tete) return null;
  const lignes = [];
  const bons = [];
  const taux = new Map();
  const cumul = () => somme(lignes.map((l) => l.total));
  let etat = 'avant';   // avant le chantier → chantier → apres (TOTAL CHANTIER) → totaux (TOTAL HORS TAXE)
  let chantier = null;
  let bon = null;
  let attente = null;   // le libellé d'un bon imprimé seul sur sa rangée : ses nombres sont sur la rangée d'après
  let echeance = null;
  let ttc = null;
  const ajouter = (i, q, avant = []) => {
    const designation = [...avant, ...sansVehicule(q.reste, avant)].join(' ').replace(/\s+/g, ' ').trim();
    if (!designation) return false;
    lignes.push({ i, designation, quantite: q.quantite, unite: q.unite, prix: q.prix, total: q.total, code: q.code, frais: false, eco: estEcoContribution(designation), bon });
    return true;
  };
  for (const [n, idx] of lues.entries()) {
    const derniere = n === lues.length - 1;
    const k = idx.findIndex((i) => texte(i) === 'JOUR');
    if (k < 0) return null;
    const suite = idx.slice(k + 1);
    let j = 0;
    if (n > 0) {
      const report = suite.length ? ANC_REPORT.exec(texte(suite[0])) : null;
      if (!report || cts(nombre(report[1])) !== cumul()) return null;
      j = 1;
    }
    let reporte = false;
    for (; j < suite.length; j += 1) {
      const i = suite[j];
      const t = texte(i);
      const c = cellules(t);
      if (etat === 'totaux') {
        const reglement = ANC_REGLEMENT.exec(t);
        if (reglement) {
          if (echeance) return null;
          echeance = [reglement[0], reglement[1], reglement[2], `20${reglement[3]}`];
          if (reglement[4]) lignes.push({ i, designation: 'F.F.', quantite: null, unite: null, prix: null, total: nombre(reglement[4]), code: null, frais: true, eco: false, bon: null, sansCadre: true });
          continue;
        }
        const tx = ANC_TAUX.exec(t);
        if (tx) { if (taux.has(tx[1])) return null; taux.set(tx[1], { taux: nombre(tx[2]), ht: nombre(tx[3]), tva: nombre(tx[4]), ttc: nombre(tx[5]) }); continue; }
        const p = ANC_TTC.exec(t);
        if (p) { if (ttc !== null) return null; ttc = nombre(p[1]); }
        continue;
      }
      const aReporter = ANC_A_REPORTER.exec(t);
      if (aReporter) {
        if (derniere || attente || cts(nombre(aReporter[1])) !== cumul()) return null;
        reporte = true;
        break;
      }
      const ch = /^CHANTIER ?: ?(.+)$/.exec(t);
      if (ch) {
        if (etat === 'chantier') return null;
        // Le nom, puis au plus une rangée (ville et adresse), puis « R: » : sans ce repère, on ne sait pas où finit le chantier.
        const kR = suite.slice(j + 1, j + 3).findIndex((x) => /^R ?:/.test(texte(x)));
        const adresse = kR === 1 ? texte(suite[j + 1]) : '';
        if (kR < 0 || ANC_CHIFFREE.test(adresse)) return null;
        const plat = (x) => cellules(x).join(' ').replace(/\s+/g, ' ').trim();
        chantier = { nom: plat(ch[1]).slice(0, 200), adresse: plat(adresse).slice(0, 300) };
        j += kR + 1;
        etat = 'chantier';
        bon = null;
        continue;
      }
      if (etat === 'apres') {
        const total = ANC_TOTAL_HT.exec(t);
        if (total) { if (cts(nombre(total[1])) !== cumul()) return null; etat = 'totaux'; continue; }
        const q = /^\(T\d{1,3}\)$/.test(c[0] ?? '') ? queueAncienne(c, true) : null;
        if (q) { if (!ajouter(i, q)) return null; continue; }
        if (ANC_CHIFFREE.test(t)) return null;
        continue;
      }
      if (etat === 'avant') { if (ANC_CHIFFREE.test(t)) return null; continue; }
      // etat === 'chantier'
      if (ANC_TOTAL_CHANTIER.test(t)) {
        if (attente) return null;
        etat = 'apres';
        chantier = null;
        bon = null;
        continue;
      }
      if (/^\d{2}$/.test(c[0] ?? '') && RE_SITE.test(c[1] ?? '') && /^\d{4,7}$/.test(c[2] ?? '') && c.length >= 4) {
        const date = dateDansLaPeriode(c[0], tete.periode);
        if (attente || !date) return null;
        bons.push({ numero: c[2], ...date, site: c[1], chantier });
        bon = bons.length - 1;
        const q = queueAncienne(c.slice(3));
        if (q) { if (!ajouter(i, q)) return null; } else if (ANC_CHIFFREE.test(t)) return null;
        else attente = c.slice(3);
        continue;
      }
      if (/^\d{2}$/.test(c[0] ?? '')) return null;   // une rangée datée non comprise
      const q = queueAncienne(c);
      if (q) {
        if (bon === null || !ajouter(i, q, attente ?? [])) return null;
        attente = null;
        continue;
      }
      if (attente) return null;   // entre un libellé seul et ses nombres, rien d'autre n'a jamais été vu
      // Le camion : « … | <quantité> | M3 » sans prix, la quantité déjà portée par une ligne du même bon.
      if (c.length >= 3 && c.at(-1) === 'M3' && ANC_MONTANT.test(c.at(-2)) && !ANC_CHIFFREE.test(c.slice(0, -2).join(' | '))
        && bon !== null && lignes.some((l) => l.bon === bon && l.unite === 'M3' && l.quantite === nombre(c.at(-2)))) continue;
      if (ANC_CHIFFREE.test(t)) return null;
    }
    if (reporte === derniere) return null;
  }
  if (etat !== 'totaux' || ttc === null || !taux.size || !bons.length) return null;
  const bases = [...taux.values()];
  const ht = somme(bases.map((x) => x.ht)) / 100;
  const tva = somme(bases.map((x) => x.tva)) / 100;
  if (cumul() !== cts(ht) || cts(ht) + cts(tva) !== cts(ttc) || lignes.some((l) => l.code && !taux.has(l.code))) return null;
  const [, jj, mm, aa] = tete.date;
  return { titre: 'FACTURE', numero: tete.numero, avoir: false, date: [tete.date[0], jj, mm, `20${aa}`], echeance, siret: `${SIREN}${tete.rcs[1]}`, lignes, bons, ht, tva, ttc, taux, ancien: true };
}

/** Le document, dans l'une des deux mises en page connues ; null si aucune n'est prouvée. */
const analyser = (rangees) => analyserRecent(rangees) ?? analyserAncien(rangees);

/** Les rangées { texte, page } à partir des pages de `lire` (listes de textes). */
const rangeesDesPages = (pages) => pages.flatMap((p, k) => (Array.isArray(p) ? p : []).map((texte) => ({ texte: String(texte ?? ''), page: k + 1 })));

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const a = analyser(rangeesDesPages(pages));
  if (!a) return null;
  const [, jourF, moisF, anneeF] = a.date;
  // Un seul taux : il vaut aussi pour les lignes imprimées sans code de TVA (surcharge, contribution, éco-participation, frais) ; plusieurs taux : ces lignes restent sans taux.
  const tauxUnique = a.taux.size === 1 ? [...a.taux.values()][0].taux : null;
  const lignes = [];
  const bons = [];
  const fraisImprimes = {};
  const beton = {};
  a.lignes.forEach((l, k) => {
    const position = k + 1;
    // Une éco-participation n'est jamais un article (décision du propriétaire) : « hors articles », sa quantité et son prix imprimés gardés à part, pour l'écran (comme abram.js).
    const frais = l.frais || l.eco;
    lignes.push({ reference: null, designation: l.designation, quantite: l.quantite, unite: l.unite, prix_unitaire_ht: l.prix, total_ht: l.total, taux_tva: l.code ? (a.taux.get(l.code)?.taux ?? null) : tauxUnique, ...(frais ? { frais: true } : {}) });
    if (l.eco) fraisImprimes[position] = { quantite: l.quantite, prix_unitaire_ht: l.prix };
    if (l.co2 !== undefined && (l.co2 !== null || l.classe !== null)) beton[position] = { co2: l.co2, classe: l.classe };
    if (l.bon === null) return;
    if (!bons[l.bon]) {
      const b = a.bons[l.bon];
      // L'année du bon quand elle est prouvée (ancienne mise en page) ; sinon l'année de la facture ; l'année d'avant si le mois du bon est après celui de la facture (comme simc.js).
      const annee = b.annee ?? Number(anneeF) - (Number(b.mois) > Number(moisF) ? 1 : 0);
      bons[l.bon] = { type: 'BL', numero: b.numero, date: iso(annee, b.mois, b.jour), commande: null, chantier: b.chantier?.nom ?? null, adresse_chantier: b.chantier?.adresse || null, site: b.site,
        premiere_ligne: position, derniere_ligne: position };
    }
    bons[l.bon].derniere_ligne = position;
  });
  const imprimes = { ...(Object.keys(fraisImprimes).length ? { frais_imprimes: fraisImprimes } : {}), ...(Object.keys(beton).length ? { beton_imprime: beton } : {}) };
  return {
    numero: a.numero, avoir: a.avoir, bons: bons.filter(Boolean), nonComprises: 0, avertissements: [], imprimes,
    lu: {
      // Le SIRET quand la rangée « SIRET » est imprimée ; sinon le SIREN écrit seul (rangée « RCS »), gardé tel quel (le moteur le contrôle, comme pour glc.js).
      fournisseur: 'Lafarge Béton', adresse_fournisseur: null, siret: a.siret, siren: SIREN, numero: a.numero, date: iso(anneeF, moisF, jourF),
      echeance: a.echeance ? iso(a.echeance[3], a.echeance[2], a.echeance[1]) : null, iban: null,
      total_ht: a.ht, total_tva: a.tva, total_ttc: a.ttc,
      // Le client est imprimé en morceaux, mêlés aux coordonnées du vendeur et de son agence : rien n'est deviné.
      destinataire: { nom: null, adresse: null, siret: null, siren: null },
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
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadres des bons) : la rangée datée qui porte un N° de bon. Le chantier n'est jamais sur cette rangée (il est imprimé
 * au-dessus du bloc) : `commandeEtChantierAilleurs`, la règle commune ne pose pas de cadre de chantier sur elle. Rend { type: 'BL', numero, jour, mois, commande, chantier, … }, ou null.
 */
function rangeeDeBon(texte) {
  const d = rangeeDatee(texte);
  return d && d.numero ? { type: 'BL', numero: d.numero, jour: d.jour, mois: d.mois, commande: null, chantier: null, commandeEtChantierAilleurs: true } : null;
}

const normTexte = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier relit LUI-MÊME son tableau sur les rangées du PDF et ne rend des cadres que si TOUT est prouvé :
 * la mise en page est reconnue (titre répété, totaux justes au centime : un format ancien ou inconnu ne rend rien), autant de lignes dans le tableau que de lignes lues (`lignes`, sans les lignes
 * ajoutées à la main), et pour chaque rang, dans l'ordre, même montant HT au centime et même désignation (sans les accents, la casse ni la ponctuation) ; une rangée par ligne, jamais deux fois.
 * Chaque ligne reçoit UN cadre : la rangée entière. Une éco-participation n'a jamais de cadre (décision du propriétaire du 21/12/2026).
 * Libellés qui reviennent sur chaque bon (immobilisation, surcharge, contribution, éco-participation) : comme pour SIMC, on suit la facture DANS L'ORDRE DE LECTURE. La k-ième ligne lue
 * prend la k-ième rangée du tableau, donc celle qui vient sous la rangée de SON bon (date, site, N° de bon) et au-dessus de la ligne qui la suit ; jamais une rangée jumelle d'un autre bon.
 * Si l'ordre ne se prouve pas (une ligne de plus ou de moins, un montant ou un libellé différent), rien n'est rendu : jamais « celle d'après la précédente ».
 * Rend Map(position → cadre), ou null (un seul contrôle qui échoue : la règle commune travaille seule, comme avant).
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (typeof cadreDeRangee !== 'function') return null;
  const p = apparier(rangees, lignes);
  if (!p) return null;
  const { a, lues } = p;
  const sortie = new Map();
  for (const [k, x] of a.lignes.entries()) {
    const l = lues[k];
    if (x.eco || x.sansCadre || estEcoContribution(l.designation)) continue;   // sansCadre : « F.F. », imprimé au bout de la rangée du règlement
    const cadre = cadreDeRangee(rangees[x.i]);
    if (!cadre) return null;
    const r4 = (v) => Math.round(v * 10000) / 10000;
    sortie.set(Number(l.position), { page: cadre.page, x: r4(cadre.x), y: r4(cadre.y), largeur: r4(cadre.largeur), hauteur: r4(cadre.hauteur) });
  }
  return sortie;
}

/**
 * La preuve commune de `cadresDeLignes` et de `blocsDesBons` : le tableau relu sur les rangées du PDF (mise en page reconnue, totaux justes) a autant de lignes que les lignes lues
 * (sans celles ajoutées à la main), et pour chaque rang, dans l'ordre, même montant HT au centime et même désignation ; une rangée par ligne, jamais deux fois.
 * Rend { a (le tableau relu), lues (les lignes lues, dans l'ordre des positions) }, ou null (un seul contrôle qui échoue).
 */
function apparier(rangees, lignes) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length) return null;
  const a = analyser(rangees.map((r) => ({ texte: r.texte, page: r.page })));
  if (!a) return null;
  const lues = [...lignes].sort((x, y) => Number(x.position) - Number(y.position));
  if (a.lignes.length !== lues.length || new Set(lues.map((l) => Number(l.position))).size !== lues.length) return null;
  const prises = new Set();
  for (const [k, x] of a.lignes.entries()) {
    const l = lues[k];
    if (!Number.isInteger(Number(l.position)) || l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '') return null;
    if (cts(Math.abs(Number(l.montant_ht))) !== cts(x.total) || normTexte(l.designation) !== normTexte(x.designation)) return null;
    if (prises.has(x.i) || !rangees[x.i]) return null;
    prises.add(x.i);
  }
  return { a, lues };
}

/**
 * L11 (22/12/2026) : point d'entrée « blocs des bons fournis par la règle du fournisseur » (reperes.js). Même preuve que `cadresDeLignes` (`apparier`) ; sinon null.
 * Pour chaque bon NUMÉROTÉ : { numero, rangee (indice de la rangée du bon : date, site, N°), numeroDans { debut, fin } (la place du N° dans le texte de cette rangée : le cadre
 * du numéro est resserré sur lui), lignes [{ position (ligne lue), rangee }] (toutes les lignes du bon, dans l'ordre, éco-participation comprise), chantier (les rangées du nom et de
 * l'adresse du chantier, de « Chantier: » au code postal, ou null si le chantier n'est pas donné) }. Une livraison sans numéro n'est jamais un bon : rien pour elle.
 * Ce fichier ne pose AUCUN cadre lui-même : reperes.js refait ses propres contrôles (même numéro, mêmes positions que le bon lu, rangées dans l'ordre) avant de s'en servir.
 */
function blocsDesBons({ rangees, lignes }) {
  const p = apparier(rangees, lignes);
  if (!p) return null;
  const { a, lues } = p;
  if (a.ancien) return null;   // l'ancienne mise en page n'imprime que le jour du bon : reperes.js demande le jour et le mois, aucun cadre de bon
  const sortie = [];
  a.bons.forEach((b, n) => {
    const siennes = [...a.lignes.entries()].filter(([, x]) => x.bon === n);
    if (!siennes.length) return;
    const premiere = siennes[0][1];
    const d = rangeeDatee(rangees[premiere.i].texte);
    if (!d || d.numero !== b.numero || d.cellule === null) return;
    const debut = debutDeCellule(rangees[premiere.i].texte, d.cellule);
    const numeroDans = debut >= 0 && rangees[premiere.i].texte.slice(debut, debut + b.numero.length) === b.numero ? { debut, fin: debut + b.numero.length } : null;
    sortie.push({ numero: b.numero, rangee: premiere.i, numeroDans, lignes: siennes.map(([k, x]) => ({ position: Number(lues[k].position), rangee: x.i })),
      chantier: Array.isArray(b.chantier?.rangees) ? [...b.chantier.rangees] : null });
  });
  return sortie;
}

/** Un texte lu par l'IA, à plat : majuscules, sans accents, espaces réduits ; '' si ce n'est pas un texte. */
const aPlat = (v) => (typeof v === 'string' ? v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim() : '');
/**
 * La relecture d'un scan recopie-t-elle les DEUX mentions imprimées d'un avoir ? Le titre commence par le mot AVOIR et ne dit pas FACTURE (sauf « Facture Ref. », la facture que l'avoir corrige) ;
 * le libellé du montant final dit CREDIT et jamais PAYER. Tout autre cas (absent, pas un texte, « FACTURE D'AVOIR ») : faux, le moteur garde alors la première lecture.
 */
function prouveAvoir(json) {
  const titre = aPlat(json?.titre_document).replace(/\bFACTURE REF\b/g, ' ');
  const net = aPlat(json?.mention_net);
  return /^AVOIR\b/.test(titre) && !titre.includes('FACTURE') && /\bCREDIT\b/.test(net) && !net.includes('PAYER');
}

const REF = 'PR Lafarge';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'lafarge',
  nom: 'Lafarge Béton',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  // Beaucoup de ses factures sont des scans : la règle n'y est reconnue qu'après une première lecture (SIREN lu), le moteur relit alors UNE fois avec la consigne ci-dessous.
  relireLesScans: true,
  // Ses avoirs sont imprimés SANS signe moins : la première lecture d'un scan les croit factures. La relecture recopie deux mentions imprimées (gardées dans l'analyse), qui seules permettent l'avoir.
  clesLues: Object.freeze([Object.freeze({ cle: 'titre_document', max: 80 }), Object.freeze({ cle: 'mention_net', max: 60 })]),
  prouveAvoir,
  lire,
  rangeeDeBon,      // cadres jaunes des bons (reperes.js)
  cadresDeLignes,   // cadres jaunes des lignes, repérés par ce fichier (reperes.js les prend tels quels)
  blocsDesBons,     // L11 : le bloc de chaque bon, la place de son N° et les rangées de son chantier (reperes.js refait ses contrôles avant de poser les cadres)
  // Valable pour TOUS les formats de ce fournisseur (elle sert quand le code s'abstient) : aucun mot propre à une seule mise en page.
  consigne: [
    'Consigne propre à ce fournisseur (Lafarge Béton) :',
    '- Un bon de livraison est un bloc de plusieurs lignes : il commence à la ligne qui porte la date, le site expéditeur et le numéro de bon, et toutes les lignes dessous sont du même bon, jusqu\'au bon suivant.',
    '- Le numéro de bon n\'est jamais recopié dans la désignation ni dans la référence des autres lignes ; le site expéditeur n\'est pas le chantier.',
    '- Copie dans "titre_document" le titre imprimé du document, mot pour mot (par exemple « FACTURE Nº … » ou « AVOIR Nº … »), et dans "mention_net" le libellé imprimé devant le montant final, mot pour mot ; null si tu ne le lis pas, sans jamais le deviner. Un avoir (titre « AVOIR Nº », « NET A VOTRE CREDIT ») : "total_ht", "total_tva" et "total_ttc" NÉGATIFS, même si la page les imprime sans signe ; quantités, prix et montants des lignes positifs, tels qu\'imprimés. Une facture : totaux positifs, toujours.',
    '- Le poids CO2 et la classe du béton ne sont jamais la quantité ni le prix d\'une ligne.',
    '- Toutes les lignes d\'un bon (surcharge énergie, contribution environnementale, voyage incomplet, temps d\'immobilisation, pompe) sont des lignes ordinaires, jamais des frais : "frais": false, avec leur "quantite", leur "unite" et leur "prix_unitaire_ht" tels qu\'imprimés sur leur rangée. Seules l\'éco-participation et les frais de facturation restent des frais.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code si son SIREN est sur la rangée « RCS » ; IBAN et adresse du fournisseur complétés par un appel d\'IA (coût noté). Sinon : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'scans_relus', nom: 'Scans relus avec sa consigne', quoi: 'Un scan dont la lecture donne son SIREN est relu une fois avec sa consigne ; gardé seulement si juste, avec même numéro, même date, mêmes totaux.', depuis: DEPUIS, ref: REF },
    { code: 'type', nom: 'Facture ou avoir', quoi: 'Le type vient du titre imprimé (« FACTURE Nº » ou « AVOIR Nº ») : un avoir est lu comme un avoir.', depuis: DEPUIS, ref: REF },
    { code: 'avoir_scanne', nom: 'Avoir scanné', quoi: 'Rangé en avoir si la relecture recopie le titre « AVOIR » et la mention de crédit, avec même numéro, date et totaux ; sinon la première lecture reste.', depuis: DEPUIS, ref: REF },
    { code: 'pages_ignorees', nom: 'Pages de texte ignorées', quoi: 'Seules les pages qui portent le titre répété de la facture sont lues ; les conditions de vente et les pages de texte ne le sont jamais.', depuis: DEPUIS, ref: REF },
    { code: 'totaux', nom: 'Totaux', quoi: 'Total HT sur la rangée « VOLUME TOTAL CLIENT », TVA et TTC sur le tableau des taux et « à payer », même sur une autre page ; tout doit tomber juste au centime.', depuis: DEPUIS, ref: REF },
    { code: 'bons', nom: 'Bons de livraison', quoi: 'Un bon est un bloc de lignes : de la rangée « date, site, N° de bon » jusqu\'au bon suivant, même sur la page d\'après.', depuis: DEPUIS, ref: REF },
    { code: 'chantier', nom: 'Chantier et adresse', quoi: 'Le chantier (nom et adresse) imprimé au-dessus des bons vaut jusqu\'au sous-total du chantier ; il propose un chantier, jamais une affectation d\'office.', depuis: DEPUIS, ref: REF },
    { code: 'lignes_du_bon', nom: 'Lignes d\'un bon', quoi: 'Immobilisation, voyage incomplet, surcharge, contribution, pompe : des lignes du bon, gardées avec leur prix ; une ligne sans prix ni montant compte pour 0.', depuis: DEPUIS, ref: REF },
    { code: 'eco_participation', nom: 'Éco-participation', quoi: 'Chaque éco-participation est gardée, hors articles, avec sa quantité et son prix imprimés.', depuis: DEPUIS, ref: REF },
    { code: 'indicateurs_beton', nom: 'Poids CO2 et classe', quoi: 'Le poids CO2 et la classe imprimés sur la rangée du béton sont gardés à part ; jamais dans la quantité, le prix ni la désignation.', depuis: DEPUIS, ref: REF },
    { code: 'cout_facturation', nom: 'Coût de facturation', quoi: 'La ligne du coût de facturation est hors articles, hors de tout bon et de tout chantier.', depuis: DEPUIS, ref: REF },
    { code: 'format_ancien', nom: 'Ancienne mise en page', quoi: 'L\'ancienne mise en page (avant avril 2026) est lue par le code, totaux justes au centime ; ni véhicule ni plaque dans le libellé ; pas de cadre de bon.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Ce fichier repère lui-même la rangée de chaque ligne ; un cadre prend la ligne entière ; sans preuve, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_bons', nom: 'Cadres jaunes des bons', quoi: 'Le numéro du bon seul, le bon entier (un cadre par page) et son chantier (nom et adresse) sont surlignés. Sans preuve sûre, aucun cadre.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'L\'IA reçoit une consigne propre : un bon est un bloc de lignes, le numéro de bon n\'est pas recopié, un avoir est un avoir.', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
