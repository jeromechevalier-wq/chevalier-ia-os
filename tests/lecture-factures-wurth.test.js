// Règle propre à un fournisseur de visserie et d'outillage : lecture par le code, prix imprimé « pour 100 », éco-contribution en morceaux, bons, cadres jaunes.
// Aucun appel réseau ; tout est INVENTÉ (client, numéros, références, désignations, montants, n° de TVA du client, adresse, banque), à la FORME du document. Le SIREN du vendeur n'est jamais
// écrit ici : il est pris dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'wurth');
const SIREN = REGLE.sirens[0];
const espace = (s) => s.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
// Un n° de TVA français : clé = (12 + 3 × (SIREN modulo 97)) modulo 97.
const cle = (siren) => String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');
const tva = (siren) => `FR${cle(siren)}${siren}`;
// Un SIREN de client INVENTÉ, à la clé juste (Luhn).
const luhn = (base) => {
  for (let d = 0; d <= 9; d += 1) {
    const s = `${base}${d}`;
    if ([...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0) return s;
  }
  return null;
};
const CLIENT = luhn('10000000');
const SIRET_CLIENT = `${CLIENT}00011`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const DATE_LIGNE = 'Date de la facture | 15.01.2030';
// Le bloc du contact du vendeur, à la forme de ses factures (nom, numéros et adresses inventés).
const CONTACT_PAR_DEFAUT = ['Votre conseiller commercial', 'Prenom Exemple', 'M | 00 00 00 00 01', 'Siège social', 'E | contact@exemple.test', 'Votre contact Service Relation Clients', 'Autre Exemple', 'T | 0000000002', 'E | service@exemple.test | 00000 VILLE'];
const ENTETE = (date = [DATE_LIGNE], CONTACT = CONTACT_PAR_DEFAUT) => ['FACTURE', 'CLIENT EXEMPLE', 'N° de facture | 9000000001', 'N° client | 0000000001', ...date, `Nr SIRET | ${SIRET_CLIENT}`,
  `TVA intracommunautaire : ${tva(CLIENT)}`, 'Page | 1 / 2', ...CONTACT, 'Vos données | Nos données', 'Date de commande 10.01.2030 | Commande | 0000000002'];
const TITRES = ['N° pos. | Réf. Article | Boîtage | Quantité | Prix net | UP | Montant net', 'Pos. liv. | Désignation Article | EUR | EUR', 'Votre pos. | Origine / N° tarif douanier'];
const LIVRAISON = 'Livraison/Date | Point d\'expédition | Adresse de livraison | 0000000001';
const BON1 = '1000000001/ 14.01.2030 | Entrepot exemple | CLIENT EXEMPLE';
const BON2 = '1000000002/ 16.01.2030 | Entrepot exemple';
const L1 = '1 | 0000000011 | 073 | 10 | 10 | 5,00 | 1 | 50,00';
const L2 = '2 | 0000000022 | 005 | 100 | 500 | 20,00 | 100 | 100,00';
const L3 = '3 | 0000000033 | 090 | 1 | 1 | 10,00 | 1 | 10,00';
const ORIGINE = 'XX | / 00000000000';
// Une livraison (bon 1) : un article, un article « pour 100 » avec son éco-contribution en trois morceaux, le forfait de port ; puis la fin de page technique.
const TABLEAU = [
  LIVRAISON, BON1, 'DAP VILLE | RUE EXEMPLE', '00000 VILLE',
  L1, '10 | Article exemple | Poids brut | 1,000 | KG', 'SUITE EXEMPLE', ORIGINE,
  L2, '20 | Vis exemple | Poids brut | 2,000 | KG', 'VIS-EXEMPLE-', '(A0K)-1X1 | ECO-Contribution', '1,00 | 1 | 0,05', '(REP-PMCB)***', 'GAMME EXEMPLE', ORIGINE,
  L3, 'Prestation', 'FORFAIT FRAIS DE PORT', '00000000000',
  '/ | 0000 | / | XXXX | / | 01 | Int.:000 | // | /XXX/ | 99',
];
const PIED = ({ net = '150,00', eco = '0,05', ppe = '10,00', codes = ['A8 | 160,05 | 20,00 | % | 32,01'], ttc = '192,06', echeance = 'Sans déduction jusqu\'au 28.02.2030' } = {}) => [
  'Poids total | 3,000 | KG',
  `TVA | Mont. de base | Taux TVA | Montant TVA | Montant net | ${net}`,
  ...(ppe ? [`Code | EUR | EUR | PPE | ${ppe}`] : []),
  ...(eco ? [`Code | EUR | EUR | ECO-Contribution (REP-PMCB) HT | ${eco}`] : ['Code | EUR | EUR']),
  ...codes,
  `N° de TVA client: | ${tva(CLIENT)} | Montant TTC en EUR | ${ttc}`,
  ...(echeance ? [echeance] : []),
];
const MENTIONS = (siren = SIREN) => [
  'Societe exemple au capital de 1 EUR.', 'RUE EXEMPLE 00000 VILLE CEDEX',
  `Siret ${espace(siren)} 00001 APE 0000A - R.C. Exemple 00 B 000 - N° TVA FR ${cle(siren)} ${espace(siren)}`,
  'Relations bancaires Exemple:', 'BANQUE EXEMPLE 00000', 'FR00 0000 0000 0000 0000 0000 000', 'EXEMPLEX',
];
const PAGE2 = ['N° de facture | 9000000001', 'N° client | 0000000001', 'Page | 2 / 2'];
const CGV = ['CONDITIONS GENERALES DE VENTE', 'Texte des conditions exemple'];
const FACTURE = ({ date, contact, tableau = TABLEAU, pied = PIED(), mentions = MENTIONS(), cgv = true } = {}) => [
  [...ENTETE(date, contact), ...TITRES, ...tableau], [...PAGE2, ...pied, ...mentions], ...(cgv ? [CGV] : []),
];
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];
const rien = (rangees, message) => assert.deepEqual(REGLE.lire(rangees).documents, [], message);
const remplacer = (avant, apres, tableau = TABLEAU) => tableau.map((r) => (r === avant ? apres : r));

describe('U1. Reconnaissance : par le SIREN du vendeur écrit dans ses mentions', () => {
  test('U1.1 reconnue par son SIREN ; jamais par un mot ; le SIRET du client imprimé en tête ne déclenche rien', () => {
    assert.equal(regleDuFournisseur({ texte: FACTURE().flat().join('\n') })?.id, 'wurth');
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'wurth');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: REGLE.nom }), null);
    assert.equal(regleDuFournisseur({ texte: FACTURE({ mentions: MENTIONS('000000000') }).flat().join('\n') }), null);
  });
  test('U1.2 SIREN cité ailleurs que sur la rangée « Siret … - N° TVA … » : pas de lecture par le code', () => {
    rien(FACTURE({ mentions: [`Texte libre ${SIREN}`] }));
  });
});

describe('U2. En-tête : numéro, date, totaux, échéance ; vendeur et client', () => {
  test('U2.1 numéro, date (points), HT = bases de TVA, TVA, TTC, échéance ; nom fixe, SIREN, SIRET et n° de TVA du vendeur ; SIRET et n° de TVA du client', async () => {
    const d = doc();
    assert.deepEqual([d.numero, d.lu.date, d.lu.echeance, d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc], ['9000000001', '2030-01-15', '2030-02-28', 160.05, 32.01, 192.06]);
    assert.deepEqual([d.lu.fournisseur, d.lu.siren, d.lu.siret, d.lu.fournisseur_tva], [REGLE.nom, SIREN, `${SIREN}00001`, tva(SIREN)]);
    assert.deepEqual([d.lu.destinataire.siret, d.lu.destinataire.tva], [SIRET_CLIENT, tva(CLIENT)]);
    assert.deepEqual([d.lu.adresse_fournisseur, d.lu.iban], ['RUE EXEMPLE 00000 VILLE CEDEX', 'FR00 0000 0000 0000 0000 0000 000']);
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'wurth', 'code']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['9000000001', '2030-01-15', 160.05, 32.01, 192.06]);
    assert.equal(lu.scan.extraction.fournisseur.siren, SIREN);
    assert.equal(lu.scan.extraction.destinataire.siren, CLIENT, 'le client, par son SIRET imprimé en tête');
  });
  test('U2.2 le libellé « Date de la facture » seul, la date en tête de la rangée juste au-dessus : lue ; sans date : rien', () => {
    assert.equal(doc(FACTURE({ date: ['15.01.2030 | RUE EXEMPLE', 'Date de la facture'] })).lu.date, '2030-01-15');
    rien(FACTURE({ date: ['RUE EXEMPLE', 'Date de la facture'] }));
    rien(FACTURE({ date: [] }));
  });
  test('U2.3 échéance seulement quand elle est imprimée ; « Sans esc. jusqu\'au » est lue comme « Sans déduction jusqu\'au »', () => {
    assert.equal(doc(FACTURE({ pied: PIED({ echeance: null }) })).lu.echeance, null);
    assert.equal(doc(FACTURE({ pied: PIED({ echeance: 'Sans esc. jusqu\'au 31.03.2030' }) })).lu.echeance, '2030-03-31');
  });
  test('U2.4 contact du vendeur : le conseiller commercial (nom, mobile, e-mail), jamais le contact du service ni le client ; bloc absent : clé absente', async () => {
    assert.deepEqual(doc().lu.contact_fournisseur, { nom: 'Prenom Exemple', fonction: 'Conseiller commercial', telephone: '00 00 00 00 01', email: 'contact@exemple.test' });
    const melange = ['Votre conseiller commercial', 'Prenom Exemple', 'M | 00 00 00 00 01', 'E | contact@exemple.test | Siège social', 'Votre contact Service Relation Clients', 'Autre Exemple | CLIENT EXEMPLE'];
    assert.equal(doc(FACTURE({ contact: melange })).lu.contact_fournisseur.email, 'contact@exemple.test');
    assert.ok(!Object.hasOwn(doc(FACTURE({ contact: [] })).lu, 'contact_fournisseur'));
    const sansNom = ['Votre conseiller commercial', '00000 VILLE', 'Votre contact Service Relation Clients'];
    assert.equal(doc(FACTURE({ contact: sansNom })).lu.contact_fournisseur, null);
    const lu = await lire(FACTURE());
    assert.equal(lu.scan.extraction.contact_fournisseur?.email, 'contact@exemple.test');
  });
});

describe('U3 à U6. Lignes : référence, quantité, prix pour UP, mention, unité', () => {
  test('U3.1 référence = 2e cellule seule ; quantité = 4e depuis la fin ; montant = dernière ; désignation = rangées du dessous sans position, poids, origine', () => {
    const [l1, l2] = doc().lu.lignes;
    assert.deepEqual(l1, { reference: '0000000011', designation: 'Article exemple SUITE EXEMPLE', quantite: 10, unite: null, prix_unitaire_ht: 5, total_ht: 50, taux_tva: 20 });
    assert.deepEqual([l2.reference, l2.designation, l2.quantite], ['0000000022', 'Vis exemple VIS-EXEMPLE- (A0K)-1X1 GAMME EXEMPLE', 500]);
  });
  test('U3.2 boîtage et quantité différents : la quantité est la colonne « Quantité » (4e depuis la fin), le boîtage n\'est pas rangé', () => {
    const t = remplacer(L1, '1 | 0000000011 | 961 | 1 | 10 | 5,00 | 1 | 50,00');
    assert.equal(doc(FACTURE({ tableau: t })).lu.lignes[0].quantite, 10);
  });
  test('U3.3 une rangée de chiffres qui n\'a pas exactement 8 cellules : { documents: [] } (jamais de recollage supposé)', () => {
    rien(FACTURE({ tableau: remplacer(L1, '1 | 0000000011 | 073 | 10 | 10 | 5,00 | 1 | 1 | 50,00') }));
    rien(FACTURE({ tableau: remplacer(L1, '1 | 0000000011 | 10 | 10 | 5,00 | 1 | 50,00') }));
  });
  test('U4.1 UP = 100 : prix rangé = prix imprimé ÷ 100, la quantité imprimée ne change pas ; quantité × prix = montant', () => {
    const l2 = doc().lu.lignes[1];
    assert.deepEqual([l2.quantite, l2.prix_unitaire_ht, l2.total_ht], [500, 0.2, 100]);
  });
  test('U4.3 une UP autre que 1 ou 100, ou un montant 0,00 avec un prix imprimé : { documents: [] } (pas de supposition)', () => {
    rien(FACTURE({ tableau: remplacer(L2, '2 | 0000000022 | 005 | 100 | 5 000 | 20,00 | 1000 | 100,00') }));
    rien(FACTURE({ tableau: remplacer(L2, '2 | 0000000022 | 005 | 100 | 50 | 20,00 | 10 | 100,00') }));
    const zero = [...TABLEAU.slice(0, -1), LIVRAISON, BON2, '4 | 0000000044 | 990 | 1 | 1 | 0,00 | 1 | 0,00', '10 | Cadeau exemple | Poids brut | 1,000 | KG', '00000000000', TABLEAU.at(-1)];
    rien(FACTURE({ tableau: zero }));
  });
  test('U4.2 le montant arrondi au centime est accepté (250 × 10,05 ÷ 100 = 25,125 → 25,13) ; un montant qui ne tombe pas juste : { documents: [] }', () => {
    const l = '2 | 0000000022 | 005 | 100 | 250 | 10,05 | 100 | 25,13';
    const pied = PIED({ net: '75,13', codes: ['A8 | 85,18 | 20,00 | % | 17,04'], ttc: '102,22' });
    const d = doc(FACTURE({ tableau: remplacer(L2, l), pied }));
    assert.deepEqual([d.lu.lignes[1].quantite, d.lu.lignes[1].prix_unitaire_ht, d.lu.lignes[1].total_ht], [250, 0.1005, 25.13]);
    rien(FACTURE({ tableau: remplacer(L2, '2 | 0000000022 | 005 | 100 | 500 | 20,00 | 100 | 100,01') }));
  });
  test('U5.1 une ligne à UP ≠ 1 porte sa mention imprimée par position ; rien pour UP = 1', () => {
    assert.deepEqual(doc().imprimes.mentions_imprimees, { 2: '20,00 € les 100' });
  });
  test('U5.2 la mention arrive dans la lecture rangée (relevé par position)', async () => {
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.scan.extraction.mentions_imprimees, { 2: '20,00 € les 100' });
  });
  test('U6.1 aucune unité imprimée : unité vide (le boîtage n\'est pas une unité)', () => {
    assert.ok(doc().lu.lignes.every((l) => l.unite === null || l.unite === undefined));
  });
});

describe('U7. Éco-contributions', () => {
  test('U7.1 l\'éco-contribution en trois morceaux : une ligne à part, sous son article, avec son montant ; jamais dans la désignation', () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes[2], { reference: null, designation: 'ECO-Contribution (REP-PMCB)', total_ht: 0.05, taux_tva: 20, frais: true });
    assert.ok(!d.lu.lignes.some((l) => l !== d.lu.lignes[2] && /ECO|REP-PMCB/.test(l.designation)));
  });
  test('U7.2 somme des éco-contributions ≠ total d\'éco du pied, ou morceau d\'une forme jamais vue : { documents: [] }', () => {
    rien(FACTURE({ pied: PIED({ eco: '0,06' }) }));
    rien(FACTURE({ tableau: remplacer('1,00 | 1 | 0,05', '1,00 | 0,05') }));
    rien(FACTURE({ tableau: TABLEAU.filter((r) => r !== '(REP-PMCB)***') }));
    rien(FACTURE({ tableau: remplacer('GAMME EXEMPLE', 'ECO-Contribution exemple | GAMME') }));
  });
  test('U7.3 le morceau des chiffres peut porter l\'origine devant : lue comme l\'origine', () => {
    // Le mot seul sur sa rangée, puis l'origine et les chiffres sur la même rangée (forme vue), puis la fin : le bloc est fermé par l'origine.
    const sansSuite = [...TABLEAU.slice(0, 8), L2, '20 | Vis exemple | Poids brut | 2,000 | KG', 'VIS-EXEMPLE-', '(A0K)-1X1', 'ECO-Contribution', 'XX | / 00000000000 | 1,00 | 1 | 0,05', '(REP-PMCB)***', ...TABLEAU.slice(16)];
    const d = doc(FACTURE({ tableau: sansSuite }));
    assert.equal(d.lu.lignes[1].designation, 'Vis exemple VIS-EXEMPLE- (A0K)-1X1');
    assert.equal(d.lu.lignes[2].total_ht, 0.05);
  });
});

describe('U8. Port et lignes offertes : lignes encadrées, pas des articles', () => {
  test('U8.1 le forfait de port est hors articles (égal au « PPE » du pied), sa quantité et son prix imprimés gardés par position', async () => {
    rien(FACTURE({ pied: PIED({ ppe: '11,00' }) }), 'port différent du PPE');
    const d = doc();
    assert.deepEqual([d.lu.lignes[3].designation, d.lu.lignes[3].frais, d.lu.lignes[3].total_ht], ['Prestation FORFAIT FRAIS DE PORT', true, 10]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 4: { quantite: 1, prix_unitaire_ht: 10 } });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[3].quantite, lu.lignes[3].prix_unitaire_ht, lu.lignes[3].montant_ht], [null, null, 10]);
  });
  test('U8.2 une ligne offerte (7 cellules, sans prix, montant 0,00) : hors articles, quantité imprimée gardée ; un montant non nul sur 7 cellules : rien', () => {
    const t = [...TABLEAU.slice(0, -1), LIVRAISON, BON2, '4 | 0000000044 | 990 | 1 | 1 | 1 | 0,00', '10 | Cadeau exemple | Poids brut | 1,000 | KG', '00000000000', 'Offert', TABLEAU.at(-1)];
    const d = doc(FACTURE({ tableau: t }));
    assert.deepEqual([d.lu.lignes[4].designation, d.lu.lignes[4].frais, d.lu.lignes[4].total_ht], ['Cadeau exemple', true, 0]);
    assert.deepEqual(d.imprimes.frais_imprimes[5], { quantite: 1, prix_unitaire_ht: null });
    rien(FACTURE({ tableau: t.map((r) => (r.startsWith('4 | ') ? '4 | 0000000044 | 990 | 1 | 1 | 1 | 5,00' : r)) }));
  });
});

describe('U9 et U10. Bons et leurs cadres', () => {
  test('U9.1 la rangée « <n°>/ jj.mm.aaaa » sous « Livraison/Date » ouvre un bon ; les lignes du dessous lui appartiennent ; pas de chantier', () => {
    const t = [...TABLEAU.slice(0, 8), LIVRAISON, BON2, 'DAP VILLE', ...TABLEAU.slice(8)];
    assert.deepEqual(doc(FACTURE({ tableau: t })).bons, [
      { type: 'BL', numero: '1000000001', date: '2030-01-14', commande: null, chantier: null, premiere_ligne: 1, derniere_ligne: 1 },
      { type: 'BL', numero: '1000000002', date: '2030-01-16', commande: null, chantier: null, premiere_ligne: 2, derniere_ligne: 4 },
    ]);
  });
  test('U9.2 une rangée de bon sans « Livraison/Date » au-dessus, une ligne avant tout bon : { documents: [] }', () => {
    rien(FACTURE({ tableau: TABLEAU.filter((r) => r !== LIVRAISON) }));
    rien(FACTURE({ tableau: TABLEAU.slice(4) }));
  });
  test('U10.1 rangeeDeBon : le bon pour sa rangée, null pour une ligne, un titre, le pied', () => {
    assert.deepEqual(REGLE.rangeeDeBon(BON1), { type: 'BL', numero: '1000000001', jour: '14', mois: '01', commande: null, chantier: null });
    for (const autre of [L1, L2, LIVRAISON, 'N° de facture | 9000000001', DATE_LIGNE, 'Date de commande 10.01.2030 | Commande | 0000000002', PIED()[4]]) assert.equal(REGLE.rangeeDeBon(autre), null, autre);
  });
  test('U10.2 cadres : chaque ligne hors éco sur SA rangée de chiffres, le bon sur SA rangée', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const forme = mettreEnForme(d.lu, { parCode: true });
    const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
    const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'wurth', fournisseur: { siren: SIREN } };
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    const yDe = (texte) => p.pages_positionnees[0].find((r) => r.map((m) => m.t).join(' | ') === texte)?.[0].cadre.y;
    const pres = (a, b) => Math.abs(a - b) < 0.004;
    const ligne = (pos) => cadres.find((c) => c.nature === 'ligne' && c.position === pos);
    assert.ok(pres(ligne(1).y, yDe(L1)) && pres(ligne(2).y, yDe(L2)) && pres(ligne(4).y, yDe(L3)), 'chaque ligne sur SA rangée de chiffres');
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.equal(bl.length, 1);
    assert.ok(pres(bl[0].y, yDe(BON1)), 'le bon sur SA rangée');
  });
});

describe('U11 et U12. Totaux justes au centime, pages', () => {
  test('U11.1 articles ≠ montant net, lignes ≠ base de TVA, HT + TVA ≠ TTC : { documents: [] }', () => {
    rien(FACTURE({ pied: PIED({ net: '151,00' }) }));
    rien(FACTURE({ pied: PIED({ codes: ['A8 | 161,05 | 20,00 | % | 32,01'], ttc: '193,06' }) }));
    rien(FACTURE({ pied: PIED({ ttc: '192,07' }) }));
  });
  test('U11.2 plusieurs codes de TVA : chaque ligne imprime le sien ; un code absent du pied ou une ligne sans code : { documents: [] }', () => {
    const t = TABLEAU.slice(0, 8).map((r) => (r.startsWith('10 | Article') ? '10 | Article exemple | A5 | Poids brut | 1,000 | KG' : r));
    const pied = PIED({ net: '50,00', eco: null, ppe: null, codes: ['A5 | 50,00 | 5,50 | % | 2,75'], ttc: '52,75' });
    assert.equal(doc(FACTURE({ tableau: [...t, TABLEAU.at(-1)], pied })).lu.lignes[0].taux_tva, 5.5);
    const deux = PIED({ codes: ['A5 | 50,00 | 5,50 | % | 2,75', 'A8 | 110,05 | 20,00 | % | 22,01'], ttc: '184,81' });
    rien(FACTURE({ pied: deux }), 'deux codes, lignes sans code');
    // Un seul code au pied, la ligne en imprime un autre : pas de taux supposé.
    rien(FACTURE({ tableau: [...t.map((r) => r.replace('| A5 |', '| B9 |')), TABLEAU.at(-1)], pied: PIED({ net: '50,00', eco: null, ppe: null, codes: ['A8 | 50,00 | 20,00 | % | 10,00'], ttc: '60,00' }) }), 'code inconnu');
    assert.equal(doc(FACTURE({ tableau: [...TABLEAU.slice(0, 8), TABLEAU.at(-1)], pied: PIED({ net: '50,00', eco: null, ppe: null, codes: ['A8 | 50,00 | 20,00 | % | 10,00'], ttc: '60,00' }) })).lu.lignes[0].taux_tva, 20, 'même facture sans code sur la ligne : le code unique du pied');
  });
  test('U11.3 une rangée inconnue après l\'origine d\'une ligne : { documents: [] } (jamais recollée) ; les mentions vues (« Offert », « REMPLACE ART N° … ») sont passées', () => {
    const apresOrigine = (texte) => TABLEAU.flatMap((r, i) => (i === 7 ? [r, texte] : [r]));
    rien(FACTURE({ tableau: apresOrigine('TEXTE INCONNU') }));
    // Avant l'origine : une cellule de chiffres en tête plus bas que la 2e rangée, ou plus de 4 rangées de désignation : rien n'est recollé.
    const avantOrigine = (...rangees) => TABLEAU.flatMap((r, i) => (i === 7 ? [...rangees, r] : [r]));
    rien(FACTURE({ tableau: avantOrigine('300 | ML EXEMPLE') }));
    rien(FACTURE({ tableau: avantOrigine('TEXTE A', 'TEXTE B', 'TEXTE C') }));
    assert.equal(doc(FACTURE({ tableau: avantOrigine('TEXTE A', 'TEXTE B') })).lu.lignes[0].designation, 'Article exemple SUITE EXEMPLE TEXTE A TEXTE B');
    const vu = apresOrigine('REMPLACE ART N° 0000 000 000');
    assert.equal(doc(FACTURE({ tableau: vu })).lu.lignes[0].designation, 'Article exemple SUITE EXEMPLE');
  });
  test('U12.1 une page de conditions générales n\'est ni un document ni une page inconnue ; une autre page inconnue : { documents: [] }', async () => {
    const r = REGLE.lire(FACTURE());
    assert.deepEqual([r.documents.length, r.pagesInconnues], [1, []]);
    rien([...FACTURE(), ['PAGE INCONNUE', 'texte']]);
  });
});

describe('U13. Branchement et Réglages', () => {
  test('U13.1 règle branchée avant la règle Factur-X, décrite, lecture par le code, consigne ; bons connus de l\'écran', () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.ok(ids.indexOf('wurth') >= 0 && ids.indexOf('wurth') < ids.indexOf('fournisseur-facturx'), 'avant la règle Factur-X');
    const x = decrireReglesFournisseurs().find((r) => r.id === 'wurth');
    assert.equal(x.lecture_par_code, true);
    assert.ok(['reconnaissance', 'lecture_par_code', 'colonnes', 'prix_pour_100', 'eco_contribution', 'port_offert', 'contact_vendeur', 'echeance', 'bons', 'cadres_bons', 'conditions'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /UP/);
    assert.ok(FOURNISSEURS_AVEC_BONS.regles.includes('wurth'));
  });
});
