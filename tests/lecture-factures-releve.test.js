// Relevé de factures, tous les fournisseurs (23/12/2026) : reconnu seulement sur preuves imprimées ; une vraie facture n'est jamais classée relevé. Tout est INVENTÉ (noms, numéros, montants).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { lireFacture, ERREUR_RELEVE } from '../functions/src/base/lecture-factures/moteur.js';
import { CONSIGNE_RELEVE, estReleveDeFactures, estTitreDeReleve, releveProuveParLaReponse } from '../functions/src/base/lecture-factures/releve-factures.js';

const TETE = ['Page 1 / 1', 'FOURNISSEUR EXEMPLE', 'CLIENT EXEMPLE', '1 RUE EXEMPLE'];
// Trois mises en page inventées : colonne « N° de facture », lignes « Facture … du … » avec un solde, débit et crédit avec une date à espaces.
const A = [...TETE, 'Relevé 900X1000000001 du 31/01/2026 N° Client AB12C / 1000000000', 'Agence | N° de facture et références | Montant | Devise',
  '1001 | N° 900X1000000002 | - | du | 31/01/2026 | 1100,5 | EUR', '1002 | N° 900X1000000003 | - | du | 31/01/2026 | -100,5 | EUR', '1003 | N° 900X1000000004 | - | du | 31/01/2026 | 200,00 | EUR',
  'Conditions de règlement | T.V.A acquittée sur les débits', 'TOTAL TTC | EUR | 1 200,00', 'N° Intracom. FR00000000000'];
const B = [...TETE, 'RELEVE DE FIN DE MOIS', 'juillet 2026', 'Relevé N° 800000000000001', 'Montant Facture | Solde', 'Facture | 50000001 du 28-07-2026 | livré par Ville-A | 2 100,00 | 0,00', 'Facture | 50000002 du 28-07-2026 | livré par Ville-A | 300,00 | 0,00', 'Montant total à payer | 0,00 €'];
const C = [...TETE, 'RELEVE', 'Numéro de Client | Date de relevé', '* 01.234 | 31 03 26', 'N° COMPTE | N° FACTURE | LIBELLE | MONTANT DEBIT | MONTANT CREDIT', '01.234-A | 60000001 | FACTURE DU | 31 03 26 | 4.100,15', '01.234-B | 60000002 | FACTURE DU | 31 03 26 | 2.400,10', '6.500,25EUR', 'VALEUR EN NOTRE LETTRE DE CHANGE AU | 30.04.26 | 6.500,25'];
const change = (p, de, a) => { const n = p.map((r) => r.replace(de, a)); assert.notDeepEqual(n, p, `le cas change : ${de}`); return n; };

describe('relevé de factures : le texte', () => {
  test('RF-1 trois mises en page inventées sont reconnues, une seule facture ou plusieurs pages comprises', () => {
    for (const p of [A, B, C]) assert.equal(estReleveDeFactures([p]), true, p[4]);
    assert.equal(estReleveDeFactures([[...TETE, 'RELEVE DE FACTURES', 'Facture | 50000001 du 28-07-2026 | 100,00', 'Total | 100,00']]), true);
    const suite = [...TETE, 'Relevé 900X1000000001 du 31/01/2026', 'Agence | N° de facture | Montant', '1004 | N° 900X1000000005 du 31/01/2026 | 300,00', 'TOTAL TTC | 1 500,00'];
    assert.equal(estReleveDeFactures([A.filter((r) => !r.startsWith('TOTAL')), suite]), true, 'le total est en dernière page');
    assert.equal(estReleveDeFactures([[...TETE, 'R E L E V E | D E | F A C T U R E S', 'Facture | 50000001 du 28-07-2026 | 500,00', 'Avoir | 50000002 du 28-07-2026 | 100,00', 'Total | 400,00']]), true, 'un avoir sans signe moins se déduit');
  });

  test('RF-2 le titre : « Relevé » seul, de factures, numéroté ; jamais un relevé de compteur, d\'identité bancaire, un prélèvement', () => {
    for (const t of ['Relevé', 'RELEVE DE FACTURES', 'R E L E V E | D E | F A C T U R E S', 'Relevé N° 800000000000001', 'Relevé mensuel', 'Relevé 900X1000000001 du 31/01/2026 N° Client X']) assert.equal(estTitreDeReleve(t), true, t);
    for (const t of ['Relevé d\'identité bancaire', 'Relevé de compteur', 'Prochain relevé vers le 01/02/2026', 'Relevé facturé', 'Prélèvement', 'Relevé compteur au 01/02/2026 : 1000', '', null]) assert.equal(estTitreDeReleve(t), false, String(t));
  });

  test('RF-3 une preuve manque : jamais un relevé', () => {
    assert.equal(estReleveDeFactures([A.filter((r) => !r.startsWith('Relevé'))]), false, 'pas de titre');
    assert.equal(estReleveDeFactures([change(A, '1 200,00', '1 200,01')]), false, 'la somme n\'est pas imprimée');
    assert.equal(estReleveDeFactures([change(A, '900X1000000003', '900X1000000002')]), false, 'deux fois le même numéro');
    assert.equal(estReleveDeFactures([A.map((r) => r.replace(' | - | du | 31/01/2026', ''))]), false, 'pas de date');
    assert.equal(estReleveDeFactures([A.filter((r) => !/^100/.test(r))]), false, 'aucune ligne');
    assert.equal(estReleveDeFactures([change(B, 'Montant total à payer', 'Divers')]), false, 'un zéro ne prouve rien s\'il n\'est pas le total à payer');
    for (const v of [null, [], [[]], [null]]) assert.equal(estReleveDeFactures(v), false);
  });

  test('RF-4 une vraie facture n\'est jamais un relevé, même avec le mot « Relevé » et des lignes datées', () => {
    for (const plus of ['Total HT | 1 000,00', 'Taux TVA | 20,00', 'TVA 20,00 % | 200,00', 'Montant TVA | 200,00', 'Désignation | Quantité | Prix unitaire', 'FACTURE', 'Facture n° 900X1000000001', 'FACTURE RECAPITULATIVE', 'Relevé valant facture', 'Base H.T. | 1 000,00']) {
      for (const p of [A, B, C]) assert.equal(estReleveDeFactures([[...p, plus]]), false, plus);
      assert.equal(estReleveDeFactures([[plus, ...A]]), false, `${plus} (en tête)`);
    }
    // Facture du mois : ses lignes sont des bons de livraison, pas des factures.
    assert.equal(estReleveDeFactures([[...TETE, 'RELEVE', 'BL 50000001 du 28-07-2026 | 100,00', 'Bon 50000002 du 28-07-2026 | 100,00', 'Total | 200,00']]), false);
    // Facture d'énergie : « Relevé » est le titre d'une colonne.
    assert.equal(estReleveDeFactures([[...TETE, 'Relevé', 'Compteur 50000001 du 28-07-2026 | 100,00', 'Total | 100,00']]), false);
  });

  test('RF-5 un relevé suivi d\'autre chose (facture, page scannée sans texte) garde la lecture d\'avant', () => {
    assert.equal(estReleveDeFactures([A, [...TETE, 'Facture n° 900X1000000002', 'Total TTC | 1 100,50']]), false);
    assert.equal(estReleveDeFactures([A, []]), false);
  });
});

const REPONSE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: '800000000000001', date: '2026-07-31', total_ht: null, total_tva: null, total_ttc: 2400, lignes: [],
  releve_factures: { titre: 'RELEVE DE FIN DE MOIS', toutes_les_pages: true, factures: [{ numero: '50000001', date: '2026-07-28', montant: 2100, solde: 0 }, { numero: '50000002', date: '2026-07-28', montant: 300, solde: 0 }], total: 0 } });
const avec = (plus, releve = {}) => ({ ...REPONSE, ...plus, releve_factures: { ...REPONSE.releve_factures, ...releve } });

describe('relevé de factures : un scan, jugé par le code sur la réponse de l\'IA', () => {
  test('RF-6 toutes les preuves : relevé ; une seule manque : non', () => {
    for (const ok of [REPONSE, avec({}, { total: 2400 }), avec({ lignes: [{ designation: 'Facture 50000001 du 28/07/2026', total_ht: 2100 }] })]) assert.equal(releveProuveParLaReponse(ok), true);
    const [f1, f2] = REPONSE.releve_factures.factures;
    for (const [nom, j] of Object.entries({
      'pas de clé': { ...REPONSE, releve_factures: undefined }, 'clé null': { ...REPONSE, releve_factures: null }, 'autre titre': avec({}, { titre: 'FACTURE' }), 'autres pages': avec({}, { toutes_les_pages: false }),
      'total faux': avec({}, { total: 2401 }), 'total absent': avec({}, { total: null }), 'aucune facture': avec({}, { factures: [] }), 'pas de date': avec({}, { factures: [f1, { ...f2, date: null }] }),
      'même numéro': avec({}, { factures: [f1, { ...f2, numero: '50000001' }] }), 'numéro absent': avec({}, { factures: [f1, { ...f2, numero: null }] }),
      'HT et TVA': avec({ total_ht: 2000, total_tva: 400 }), 'HT sans TVA (autoliquidation)': avec({ total_ht: 2400, total_tva: 0 }), 'TVA seule': avec({ total_tva: 400 }), 'une ligne d\'article': avec({ lignes: [{ designation: 'Tube inventé', total_ht: 100 }] }), 'des frais': avec({ frais_pied: [{ designation: 'Port', montant_ht: 10 }] }), vide: null,
    })) assert.equal(releveProuveParLaReponse(j), false, nom);
  });
});

const faux = (...reponses) => { const vus = []; return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, id: `g${vus.length}`, modele: d.modele }; } }; };
const lire = (contenu, client, plus = { releves: true }) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf(contenu) }, client, ...plus });
const consigne = (c) => c.vus[0].messages[0].content[0].text;
const FACTURE = { fournisseur: 'Fournisseur A', siret: '12345678200010', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] };

describe('relevé de factures : le moteur', () => {
  test('RF-7 PDF texte : « pas une facture », sans aucun appel à l\'IA', async () => {
    for (const p of [A, B, C]) {
      const c = faux();
      const lu = await lire({ rangees: [p] }, c);
      assert.deepEqual([lu.ok, lu.erreur, lu.appels.length, c.vus.length], [false, ERREUR_RELEVE, 0, 0]);
    }
  });

  test('RF-8 sans l\'option (relectures du stock) : la lecture d\'avant, la consigne d\'avant', async () => {
    const c = faux(FACTURE);
    assert.equal((await lire({ rangees: [A] }, c, {})).ok, true);
    const s = faux(REPONSE);
    assert.equal((await lire({ texte: '' }, s, {})).ok, true);
    for (const x of [c, s]) assert.equal(consigne(x).includes(CONSIGNE_RELEVE), false);
  });

  test('RF-9 scan : la consigne demande les preuves ; prouvé = pas une facture, un seul appel ; sinon lu comme avant', async () => {
    const c = faux(REPONSE);
    const lu = await lire({ texte: '' }, c);
    assert.deepEqual([lu.ok, lu.erreur, lu.appels.length, consigne(c).endsWith(CONSIGNE_RELEVE)], [false, ERREUR_RELEVE, 1, true]);
    const f = await lire({ texte: '' }, faux({ ...FACTURE, releve_factures: null }));
    assert.deepEqual([f.ok, f.scan.numero, f.lignes.length, 'releve_factures' in f.scan.extraction], [true, 'A1', 1, false]);
    assert.equal((await lire({ texte: '' }, faux(avec({}, { total: 1 })))).ok, true, 'preuve incomplète : la lecture d\'avant');
  });

  test('RF-10 PDF texte d\'une facture et facture électronique : rien ne change', async () => {
    const c = faux(FACTURE);
    assert.equal((await lire({ rangees: [[...TETE, 'Facture n° A1', 'Tube | 100,00', 'Total HT | 100,00']] }, c)).ok, true);
    assert.equal(consigne(c).includes(CONSIGNE_RELEVE), false, 'la phrase ne part que pour un scan');
    const xml = await lire({ rangees: [A], joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('en16931') }] }, faux());
    assert.equal(xml.ok, true, 'une facture électronique n\'est jamais un relevé');
  });

  test('RF-11 branché à l\'arrivée seulement : les deux lectures de lecture-courrier.js, aucune relecture du stock', () => {
    const dossier = new URL('../functions/src/base/', import.meta.url);
    const compte = readdirSync(dossier).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(new URL(f, dossier), 'utf8').split('releves: true').length - 1]).filter(([, n]) => n);
    assert.deepEqual(compte, [['lecture-courrier.js', 2]]);
  });
});
