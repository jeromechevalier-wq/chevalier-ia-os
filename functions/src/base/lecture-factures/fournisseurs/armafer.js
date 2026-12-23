// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR ARMAFER CONSTRUCTION (gros œuvre, factures de situation de travaux, TVA en autoliquidation) : ne concerne AUCUNE autre facture.
// Voulu par le propriétaire le 22/12/2026 : « N'essaye pas de généraliser cette facture » (un code spécifique, dans SON fichier).
// Même cadre que durance.js (un fichier par fournisseur, clairement repéré). Reconnu par son SIREN seulement (lu, ou écrit dans le texte comme un numéro isolé), jamais par son nom.
// Le SIREN ci-dessous est imprimé sur ses factures (donnée publique).
// Constats sur ses factures (22/12/2026) : la plupart sont des SCANS (aucun texte : le code ne lit rien, l'IA lit les images) ; une seule mise en page en texte, dite « maison » :
//  - un encadré « Adresse travaux : … » (un indice du chantier, jamais un chantier choisi) ; un tableau « Numéro | Date | Date d'échéance | Mode de règlement » ;
//  - le tableau des postes « Description | Avancement | Montant HT | TVA » : une bande grise est un TITRE de section, jamais une ligne ; chaque poste est un BLOC de 3 ou 4 rangées :
//    l'intitulé, « T= <quantité> / <prix> = <total du poste> », parfois « Facture <mois> N % = … », puis « Avancement N % = <quantité restante> » suivi, sur la même rangée, de « N % »,
//    du MONTANT HT du poste (le restant facturé ce mois-ci, pas le total du poste) et de la TVA « 00,00€ » ;
//  - « Sub total » = le total de ce qui est au-dessus de lui (page ou section) : jamais une ligne, jamais le total ; le total est dans la case du bas de la dernière page ;
//  - TVA 00,00 € et mention d'autoliquidation ; des montants imprimés en MORCEAUX (« 1 | 234, | 50 », « 100 | ,00€ ») que ce fichier recolle lui-même.
// Ce fichier fournit : sa consigne pour l'IA (les scans relus avec elle par le moteur, `relireLesScans`), la clé lue `adresse_travaux`, l'avertissement fermé `annulee_remplacee`,
// et les cadres jaunes des postes du PDF texte (`cadresDeLignes`, appelé par reperes.js comme pour durance.js). Pas de lecture par le code (`lire`) : un seul PDF texte vu, mise en page abandonnée
// par le fournisseur. Dans le doute, le code s'abstient : la lecture de tout le monde, ou la règle commune des cadres, travaille comme avant.
// ======================================================================================================

const SIREN = '912585759';
const cts = (v) => Math.round(Math.abs(Number(v)) * 100);
/** Le texte d'une rangée sans espaces ni séparateurs de cellules : les morceaux coupés par le PDF sont recollés (« 1 | 234, | 50 » → « 1234,50 »). */
const compact = (texte) => String(texte ?? '').replace(/[\s|]+/g, '');

// La rangée « Avancement N % = <quantité><unité> | N % | <montant HT> | <TVA> » : N est répété dans la colonne Avancement (c'est lui qui sépare l'unité « m3 » du pourcentage).
const RE_AVANCEMENT = /^Avancement(\d{1,3})%=(.+?)\1%(-?\d{1,9}[.,]\d{2})€?(-?\d{1,9}[.,]\d{2}€?)$/;
const RE_CALCUL = /^T=/;
const RE_SOUS_TOTAL = /^Subtotal/i;
const RE_TOTAL = /^TotalHT/i;
const estEnTete = (c) => /Description/.test(c) && /Avancement/.test(c) && /MontantHT/.test(c);

/** Un montant « 1234,50 » ou « 1234.50 » → nombre. */
const nombre = (s) => Number(String(s).replace(',', '.'));

/**
 * Les postes du tableau, dans l'ordre imprimé : [{ titre, calcul, avancement (indices dans `rangees`), montant, tva (texte de la TVA, pour couper le cadre avant elle) }], ou null.
 * Un poste se lit à rebours depuis sa rangée « Avancement » : la rangée « T= » unique de son bloc, et la rangée JUSTE au-dessus d'elle est l'intitulé (consigne du propriétaire du 22/12/2026 :
 * « on regarde ce qui est écrit à la ligne au-dessus et à la ligne au-dessous »). Les rangées plus haut dans le bloc sont des titres de section : jamais un poste, jamais dans un cadre.
 * Un seul contrôle qui échoue (pas d'en-tête, bloc sans « T= » ou avec deux, intitulé absent, bloc sur deux pages) : null.
 */
function postes(rangees) {
  const c = rangees.map((r) => compact(r.texte));
  const debut = c.findIndex(estEnTete);
  if (debut < 0) return null;
  const sortie = [];
  let borne = debut;   // la dernière rangée qui ferme un bloc : en-tête, « Avancement », « Sub total »
  for (let i = debut + 1; i < c.length; i += 1) {
    if (RE_TOTAL.test(c[i])) break;
    if (estEnTete(c[i]) || RE_SOUS_TOTAL.test(c[i])) { borne = i; continue; }
    const m = RE_AVANCEMENT.exec(c[i]);
    if (!m) continue;
    const calculs = [];
    for (let k = borne + 1; k < i; k += 1) if (RE_CALCUL.test(c[k])) calculs.push(k);
    if (calculs.length !== 1) return null;
    const t = calculs[0];
    const titre = t - 1;
    if (titre <= borne || !c[titre] || RE_AVANCEMENT.test(c[titre]) || RE_SOUS_TOTAL.test(c[titre])) return null;
    if (rangees.slice(titre, i + 1).some((r) => r.page !== rangees[i].page)) return null;
    sortie.push({ titre, calcul: t, avancement: i, montant: nombre(m[3]), tva: m[4] });
    borne = i;
  }
  return sortie.length ? sortie : null;
}

/** La rangée « Avancement » sans sa cellule de TVA (le cadre s'arrête à la colonne Montant HT) ; si les derniers morceaux ne font pas exactement la TVA lue, la rangée entière. */
function sansTva(rangee, tva) {
  const morceaux = Array.isArray(rangee.morceaux) ? rangee.morceaux : [];
  let fin = '';
  for (let k = morceaux.length - 1; k > 0; k -= 1) {
    fin = compact(morceaux[k].t) + fin;
    if (fin === tva) return { ...rangee, morceaux: morceaux.slice(0, k) };
    if (fin.length >= tva.length) break;
  }
  return rangee;
}

/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier repère LUI-MÊME chaque poste et ne rend des cadres que si TOUT est prouvé :
 * autant de postes que de lignes lues (lignes ajoutées à la main exclues par l'appelant), et, dans l'ordre, le même montant HT au centime (signe ignoré : un avoir range ses lignes en négatif).
 * Chaque poste reçoit UN cadre : de la rangée de l'intitulé à la rangée « Avancement » (colonne Montant HT comprise, TVA exclue), sur une seule page, jamais deux fois la même rangée.
 * Rend Map(position → cadre), ou null (la règle commune travaille seule, comme avant).
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length || typeof cadreDeRangee !== 'function') return null;
  const p = postes(rangees);
  if (!p) return null;
  const lues = [...lignes].sort((a, b) => Number(a.position) - Number(b.position));
  if (p.length !== lues.length || new Set(lues.map((l) => Number(l.position))).size !== lues.length) return null;
  const prises = new Set();
  const sortie = new Map();
  const r4 = (v) => Math.round(v * 10000) / 10000;
  for (const [k, x] of p.entries()) {
    const l = lues[k];
    if (!Number.isInteger(Number(l.position)) || l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '' || cts(x.montant) !== cts(l.montant_ht)) return null;
    const idx = [];
    for (let i = x.titre; i <= x.avancement; i += 1) idx.push(i);
    if (idx.some((i) => prises.has(i) || !rangees[i])) return null;
    const cadres = idx.map((i) => cadreDeRangee(i === x.avancement ? sansTva(rangees[i], x.tva) : rangees[i]));
    if (cadres.some((c) => !c)) return null;
    idx.forEach((i) => prises.add(i));
    const x1 = Math.min(...cadres.map((c) => c.x));
    const y1 = Math.min(...cadres.map((c) => c.y));
    const x2 = Math.max(...cadres.map((c) => c.x + c.largeur));
    const y2 = Math.max(...cadres.map((c) => c.y + c.hauteur));
    sortie.set(Number(l.position), { page: cadres[0].page, x: r4(x1), y: r4(y1), largeur: r4(x2 - x1), hauteur: r4(y2 - y1) });
  }
  return sortie;
}

const REF = 'PR Armafer';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'armafer',
  nom: 'Armafer Construction',
  sirens: Object.freeze([SIREN]),
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([]),   // jamais par une mention de texte : le SIREN seul (champ lu, ou écrit comme numéro isolé)
  // La plupart de ses factures sont des scans : la règle n'y est reconnue qu'après une première lecture (SIREN lu), le moteur relit alors UNE fois avec la consigne ci-dessous.
  relireLesScans: true,
  // Les seules clés que l'IA peut ajouter à l'analyse pour ce fournisseur (moteur.js les copie, rien d'autre) : l'adresse des travaux, un INDICE du chantier, jamais un chantier choisi.
  clesLues: Object.freeze([Object.freeze({ cle: 'adresse_travaux', max: 200 })]),
  // Les seuls codes d'avertissement que l'IA peut donner (liste fermée, aucun texte libre).
  avertissementsIa: Object.freeze(['annulee_remplacee']),
  cadresDeLignes,   // cadres jaunes des postes du PDF texte (reperes.js les prend tels quels)
  consigne: [
    'Consigne propre à ce fournisseur (Armafer Construction, factures de situation de travaux) :',
    '- Ne lis que les pages de la facture de ce fournisseur (celles qui portent son en-tête) : les pages d\'un autre émetteur (situation de travaux du client, délégation de paiement, certificat de paiement) et une annexe « Avancement » qui suit la facture ne sont pas lues.',
    '- "numero" est la valeur de la case « Numéro » du tableau « Numéro | Date | Date d\'échéance | Mode de règlement » (ou le numéro de la facture en en-tête quand ce tableau n\'existe pas).',
    '- Une bande grise ou une rangée sans montant (par exemple « Infrastructures ») est un titre de section : jamais une ligne, et jamais ajouté à la désignation des postes.',
    '- Chaque poste est un bloc de plusieurs rangées et donne UNE seule ligne : "designation" = l\'intitulé du poste seul, tel qu\'imprimé, sans « T= … », sans « Avancement … », sans « Facture <mois> … » ; "quantite" = la quantité de la rangée « Avancement N % = <quantité> » ; "prix_unitaire_ht" = le prix de la rangée « T= <quantité> / <prix> = <total> » ; "total_ht" = le montant de la colonne Montant HT : le montant restant facturé ce mois-ci, jamais le total du poste écrit après « T= ».',
    '- Recopie chaque montant tel qu\'imprimé, même si quantité × prix ne retombe pas sur lui : ne corrige rien.',
    '- « Sub total » est le total de ce qui est au-dessus de lui (une page ou une section) : jamais une ligne, jamais le total de la facture. Le total est dans la case du bas de la dernière page : "total_ht" = « Total HT », "total_tva" = « Total TVA », "total_ttc" = « Net à payer » ou « Total TTC ». Si cette case manque : un seul « Sub total » sur toute la facture est le total HT ; s\'il y en a plusieurs, mets "total_ht" à null (n\'additionne rien).',
    '- Autoliquidation : quand la facture porte une mention d\'autoliquidation de la TVA et une TVA à 0, mets "taux_tva": 0 sur chaque ligne et "total_tva": 0, même si une colonne imprime « Autoliquidé 20 % » ; sans cette mention, ne mets pas de taux que la facture n\'imprime pas.',
    '- Un avoir (titre « AVOIR » ou « Avoir », numéro qui commence par « AV ») : totaux et montants des lignes NÉGATIFS ; ne dis jamais à quelle facture il se rapporte.',
    '- Ajoute la clé "adresse_travaux" : le texte de l\'encadré « Adresse travaux : … », ou de la mention « Chantier <nom>, <ville> », tel qu\'imprimé, sur une seule ligne ; null s\'il n\'y en a pas. C\'est un indice : ne choisis jamais un chantier.',
    '- Ajoute la clé "avertissements" : une liste de codes ; mets "annulee_remplacee" si la facture porte la mention « annulé et remplacé » (même écrite à la main) ; sinon une liste vide ; aucun autre texte.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que durance.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Reconnu seulement par son SIREN (lu, ou écrit comme un numéro isolé), jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'scans_relus', nom: 'Scans relus avec sa consigne', quoi: 'Un scan dont la lecture donne son SIREN est relu une fois avec sa consigne ; gardé seulement si juste, avec même numéro, même date, mêmes totaux.', depuis: DEPUIS, ref: REF },
    { code: 'postes', nom: 'Un poste, une ligne', quoi: 'Un poste (bloc de rangées) = une ligne : intitulé seul, quantité restante, prix du « T= », montant de la colonne Montant HT (le restant, pas le total).', depuis: DEPUIS, ref: REF },
    { code: 'titres_sections', nom: 'Titres de section', quoi: 'Une bande grise (« Infrastructures ») est un titre : jamais une ligne, jamais ajouté à la désignation.', depuis: DEPUIS, ref: REF },
    { code: 'totaux', nom: 'Totaux', quoi: 'Le total se lit dans la case du bas (« Total HT », « Net à payer ») ; « Sub total » n\'est ni une ligne ni le total.', depuis: DEPUIS, ref: REF },
    { code: 'autoliquidation', nom: 'Autoliquidation', quoi: 'Avec la mention d\'autoliquidation et une TVA à 0 : taux 0 sur chaque ligne ; sans la mention, aucun taux inventé.', depuis: DEPUIS, ref: REF },
    { code: 'avoir', nom: 'Avoir', quoi: 'Un avoir (« AVOIR », numéro « AV… ») est lu en négatif ; jamais rattaché à une facture par supposition.', depuis: DEPUIS, ref: REF },
    { code: 'adresse_travaux', nom: 'Adresse des travaux', quoi: 'L\'adresse des travaux (ou « Chantier <nom>, <ville> ») est gardée telle qu\'imprimée comme indice ; jamais un chantier choisi d\'office ; proposé s\'il est connu.', depuis: DEPUIS, ref: REF },
    { code: 'autres_documents', nom: 'Pages d\'autres documents', quoi: 'Les pages d\'un autre émetteur et l\'annexe « Avancement » sont ignorées.', depuis: DEPUIS, ref: REF },
    { code: 'annulee_remplacee', nom: 'Annulée et remplacée', quoi: 'Une mention « annulé et remplacé » (même manuscrite) donne un avertissement ; rien n\'est bloqué, la personne décide.', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des postes', quoi: 'Sur le PDF texte, un cadre par poste, de l\'intitulé à la colonne Montant HT, montants coupés recollés ; sans preuve complète, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'L\'IA reçoit une consigne propre : postes, titres de section, totaux, autoliquidation, avoir, adresse des travaux, mention « annulé et remplacé ».', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
