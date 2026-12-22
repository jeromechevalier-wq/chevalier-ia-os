// Cadres jaunes : RÈGLE COMMUNE du 21/12/2026 (functions/src/base/lecture-factures/reperes.js), tous fournisseurs. Données INVENTÉES (« Fournisseur Exemple », références ART-…, numéros FA-INV-…),
// aucune donnée tirée d'un vrai PDF. Numéros des tests = critères du brief : C1 numéro dans la cellule suivante, C2 jumelles par l'ordre, C3 jumelles dans la zone d'un bon, C4 ligne à 0 € avec référence
// (CHANGEMENT DE RÈGLE), C5 ligne à 0 € sans référence, C6 cadre du numéro serré, C7 numéro répété en en-tête de page, C8 éco-contributions, C9 aucun cadre existant ne bouge, C10 0 faux cadre sur le banc,
// C11 PDF de plusieurs factures (`autresNumeros`), C12 rangée déjà donnée.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { repererFacture as repererFigee } from './_reperes-ref-2026-12-21.js';
import { estEcoContribution } from '../functions/src/base/lecture-factures/eco-contribution.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { pdf } from './_pdf-essai.js';

// ── Pages faites à la main : la rangée k d'une page est à la hauteur 0,03 + 0,025 × k ; la cellule j commence à 0,05 + 0,18 × j. ──
const HAUT = (k) => 0.03 + 0.025 * k;
const page = (...rangs) => rangs.map((t, k) => t.split(' | ').map((c, j) => ({ t: c, x: 0, y: 0, w: 0, h: 8, cadre: { x: 0.05 + 0.18 * j, y: HAUT(k), l: 0.15, h: 0.012 } })));
/** [page, rangée] d'un cadre posé sur une page faite à la main. */
const ou = (c) => [c.page, Math.round((c.y - 0.03) / 0.025)];
const L = (position, ref, montant, designation = 'Article essai', extra = {}) => ({ position, reference_fournisseur: ref, designation, quantite: 1, montant_ht: montant, ...extra });
const lignesDe = (liste) => liste.filter((c) => c.nature === 'ligne');
const placeDe = (liste, position) => { const c = lignesDe(liste).find((x) => x.position === position); return c ? ou(c) : null; };

// Tous les jeux de ce fichier passent aussi par C9 (la copie figée d'avant la PR doit être retrouvée, cadre pour cadre).
const JEUX = [];
const reperer = (args, nom = '') => { JEUX.push({ nom, args }); return repererFacture(args); };

describe('C1 numéro de facture écrit dans la cellule qui suit « n° »', () => {
  const pages = [page('Fournisseur Exemple', 'FACTURE | n° : | FA-INV-0001', 'ART-001 | Article essai un | 1 | 10,00 | 10,00', 'ART-002 | Article essai deux | 1 | 20,00 | 20,00', 'ART-001 | Article essai un | 1 | 10,00 | 10,00', 'NET A PAYER | 48,00')];
  const lignes = [L(1, 'ART-001', 10), L(2, 'ART-002', 20), L(3, 'ART-001', 10)];
  test('C1 « FACTURE | n° : | FA-INV-0001 » ouvre la facture : la zone est prouvée (O place les jumelles) et le cadre du numéro est sur le numéro', () => {
    const liste = reperer({ pages, lignes, numero: 'FA-INV-0001' }, 'C1');
    assert.deepEqual(placeDe(liste, 1), [1, 2]);
    assert.deepEqual(placeDe(liste, 3), [1, 4]);
    const n = liste.find((c) => c.nature === 'facture');
    assert.ok(n, 'un cadre de numéro');
    assert.deepEqual(ou(n), [1, 1]);
    assert.ok(n.x >= 0.05 + 0.18 * 2 - 0.001, `le cadre commence sur la 3e cellule (${n.x})`);
    const avant = repererFigee({ pages, lignes, numero: 'FA-INV-0001' });
    assert.equal(placeDe(avant, 1), null, 'avant : la zone n\'était pas prouvée, aucune jumelle placée');
  });
  test('C1 « Avoir | n° : | AV-INV-0001 » : rien ne change pour un avoir (genre « autre » comme aujourd\'hui)', () => {
    const p = [page('Avoir | n° : | AV-INV-0001', 'ART-001 | Article essai un | 1 | 10,00 | 10,00', 'ART-001 | Article essai un | 1 | 10,00 | 10,00')];
    const args = { pages: p, lignes: [L(1, 'ART-001', 10), L(2, 'ART-001', 10)], numero: 'AV-INV-0001' };
    const apres = reperer(args, 'C1 avoir'), avant = repererFigee(args);
    assert.deepEqual(lignesDe(apres), lignesDe(avant), 'mêmes cadres de lignes (aucune zone ouverte par un avoir)');
    // Le cadre du numéro reste sur la même rangée ; il est seulement serré sur le numéro (C6 : il commençait au « : » de la cellule « n° : »).
    const n = apres.find((c) => c.nature === 'facture'), v = avant.find((c) => c.nature === 'facture');
    assert.ok(n && v && n.page === v.page && n.y === v.y && n.x >= v.x && n.x + n.largeur <= v.x + v.largeur + 1e-9);
    assert.ok(n.x >= 0.05 + 0.18 * 2 - 0.001, 'sur la 3e cellule');
  });
  test('C1 « Facture | N° | Date » avec le numéro sur la rangée d\'après : lu comme avant (la 3e cellule n\'est prise que si elle porte un numéro)', () => {
    const p = [page('Facture | N° | Date', 'FA-INV-0009 | 05/10/2026', 'ART-001 | Article essai un | 1 | 10,00 | 10,00', 'ART-001 | Article essai un | 1 | 10,00 | 10,00')];
    const args = { pages: p, lignes: [L(1, 'ART-001', 10), L(2, 'ART-001', 10)], numero: 'FA-INV-0009' };
    assert.deepEqual(lignesDe(reperer(args, 'C1 rangée d\'après')), lignesDe(repererFigee(args)));
  });
});

describe('C2 jumelles départagées par l\'ordre des lignes', () => {
  const rangs = ['FACTURE | n° : | FA-INV-0002', 'ART-011 | Article essai a | 1 | 11,00 | 11,00', 'ART-012 | Article essai b | 1 | 12,00 | 12,00', 'TRANSPORT | 1,00 | 85,00 | 85,00',
    'ART-013 | Article essai c | 1 | 13,00 | 13,00', 'ART-014 | Article essai d | 1 | 14,00 | 14,00', 'ART-015 | Article essai e | 1 | 15,00 | 15,00', 'TRANSPORT | 1,00 | 85,00 | 85,00', 'NET A PAYER | 300,00'];
  const lignes = [L(1, 'ART-011', 11), L(2, 'ART-012', 12), L(3, null, 85, 'TRANSPORT'), L(4, 'ART-013', 13), L(5, 'ART-014', 14), L(6, 'ART-015', 15), L(7, null, 85, 'TRANSPORT')];
  test('C2 deux rangées « TRANSPORT » identiques, lignes 3 et 7 : chacune sa rangée, la plus haute pour la position 3', () => {
    const liste = reperer({ pages: [page(...rangs)], lignes, numero: 'FA-INV-0002' }, 'C2');
    assert.deepEqual(placeDe(liste, 3), [1, 3]);
    assert.deepEqual(placeDe(liste, 7), [1, 7]);
  });
  test('C2 jumelles que l\'ordre ne tranche pas (deux rangées entre les mêmes voisines) : aucun cadre', () => {
    const p = [page('FACTURE | n° : | FA-INV-0003', 'ART-011 | Article essai a | 1 | 11,00 | 11,00', 'TRANSPORT | 1,00 | 85,00 | 85,00', 'TRANSPORT | 1,00 | 85,00 | 85,00', 'ART-012 | Article essai b | 1 | 12,00 | 12,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-011', 11), L(2, null, 85, 'TRANSPORT'), L(3, 'ART-012', 12)], numero: 'FA-INV-0003' }, 'C2 sans solution');
    assert.equal(placeDe(liste, 2), null);
    assert.deepEqual(lignesDe(liste).map((c) => c.position).sort(), [1, 3]);
  });
});

describe('C3 jumelles dans la zone d\'un bon prouvé', () => {
  // Une règle de bons INVENTÉE pour le test (aucun vrai fournisseur) : « BON ESSAI <numéro> DU jj/mm ».
  const regleEssai = { id: 'essai-bons', sirens: ['123456789'], rangeeDeBon: (t) => { const m = /^BON ESSAI (\d+) DU (\d{2})\/(\d{2})$/.exec(t); return m ? { numero: m[1], type: 'BL', jour: m[2], mois: m[3], commande: null, chantier: null } : null; } };
  const ext = (montants) => ({ lignes_lues: montants, lecture: 'code', regle_fournisseur: 'essai-bons', fournisseur: { siren: '123456789' } });
  const bon = (numero, jour, premiere, derniere) => ({ type: 'BL', numero, date: `2026-10-${jour}`, commande: null, chantier: null, premiere_ligne: premiere, derniere_ligne: derniere });
  test('C3 deux lignes jumelles sous le MÊME bon : l\'ordre les départage dans la zone du bon, sans zone de facture prouvée', () => {
    const p = [page('BON ESSAI 7001 DU 05/10', 'ART-021 | Sable essai | 1 | 30,00 | 30,00', 'ART-022 | Ciment essai | 1 | 9,00 | 9,00', 'ART-021 | Sable essai | 1 | 30,00 | 30,00',
      'BON ESSAI 7002 DU 06/10', 'ART-021 | Sable essai | 1 | 30,00 | 30,00')];
    const lignes = [L(1, 'ART-021', 30), L(2, 'ART-022', 9), L(3, 'ART-021', 30), L(4, 'ART-021', 30)];
    const liste = reperer({ pages: p, lignes, bons: [bon('7001', '05', 1, 3), bon('7002', '06', 4, 4)], extraction: ext([30, 9, 30, 30]), regles: [regleEssai] }, 'C3');
    assert.deepEqual([1, 2, 3, 4].map((x) => placeDe(liste, x)), [[1, 1], [1, 2], [1, 3], [1, 5]]);
  });
  test('C3 jumelles sous deux bons différents : chacune dans la zone de son bon (déjà le cas, verrouillé)', () => {
    const p = [page('BON ESSAI 7001 DU 05/10', 'ART-021 | Sable essai | 1 | 30,00 | 30,00', 'BON ESSAI 7002 DU 06/10', 'ART-021 | Sable essai | 1 | 30,00 | 30,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-021', 30), L(2, 'ART-021', 30)], bons: [bon('7001', '05', 1, 1), bon('7002', '06', 2, 2)], extraction: ext([30, 30]), regles: [regleEssai] }, 'C3 deux bons');
    assert.deepEqual([placeDe(liste, 1), placeDe(liste, 2)], [[1, 1], [1, 3]]);
  });
  test('C3 deux jumelles et deux rangées sous le même bon, mais une seule ligne : l\'ordre ne tranche pas, aucun cadre', () => {
    const p = [page('BON ESSAI 7001 DU 05/10', 'ART-021 | Sable essai | 1 | 30,00 | 30,00', 'ART-021 | Sable essai | 1 | 30,00 | 30,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-021', 30)], bons: [bon('7001', '05', 1, 1)], extraction: ext([30]), regles: [regleEssai] }, 'C3 sans solution');
    assert.equal(placeDe(liste, 1), null);
  });
});

describe('C4 ligne à 0 € avec référence : CHANGEMENT DE RÈGLE du 21/12 (une seule rangée DANS LA ZONE de sa facture, l\'ordre départage)', () => {
  test('C4 la référence est aussi sur une rangée payante : la rangée à 0,00 de sa facture reçoit le cadre ; sans zone prouvée : aucun cadre (comme avant)', () => {
    const p = [page('Facture n° FA-INV-0401', 'ART-999 | Transport essai | 1 | 60,00 | 60,00', 'ART-001 | Article essai | 1 | 10,00 | 10,00', 'ART-999 | Transport essai | 1 | 0,00 | 0,00')];
    const lignes = [L(1, 'ART-999', 60), L(2, 'ART-001', 10), L(3, 'ART-999', 0)];
    assert.deepEqual(placeDe(reperer({ pages: p, lignes, numero: 'FA-INV-0401' }, 'C4'), 3), [1, 3]);
    assert.equal(placeDe(reperer({ pages: p, lignes }, 'C4 sans zone'), 3), null, 'sans numéro de facture : pas de zone, pas de cadre');
    assert.equal(placeDe(repererFigee({ pages: p, lignes, numero: 'FA-INV-0401' }), 3), null, 'avant : la référence sur deux rangées suffisait à refuser');
  });
  test('C4 deux lignes à 0 € et deux rangées à 0,00 de même référence : l\'ordre les place', () => {
    const p = [page('Facture n° FA-INV-0402', 'ART-999 | Transport essai | 1 | 0,00 | 0,00', 'ART-001 | Article essai | 1 | 10,00 | 10,00', 'ART-999 | Transport essai | 1 | 0,00 | 0,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-999', 0), L(2, 'ART-001', 10), L(3, 'ART-999', 0)], numero: 'FA-INV-0402' }, 'C4 deux');
    assert.deepEqual([placeDe(liste, 1), placeDe(liste, 3)], [[1, 1], [1, 3]]);
  });
  test('C4 deux rangées possibles que l\'ordre ne départage pas : PAS de cadre', () => {
    const p = [page('Facture n° FA-INV-0403', 'ART-001 | Article essai | 1 | 10,00 | 10,00', 'ART-999 | Transport essai | 1 | 0,00 | 0,00', 'ART-999 | Transport essai | 1 | 0,00 | 0,00', 'ART-002 | Article essai | 1 | 20,00 | 20,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-001', 10), L(2, 'ART-999', 0), L(3, 'ART-002', 20)], numero: 'FA-INV-0403' }, 'C4 sans solution');
    assert.equal(placeDe(liste, 2), null);
  });
  test('C4 jamais une rangée qui porte le montant non nul d\'une autre ligne de même référence (colonne de remise à 0,00)', () => {
    const p = [page('Facture n° FA-INV-0404', 'ART-999 | Transport essai | 1 | 60,00 | 0,00 | 60,00', 'ART-999 | Transport essai | 1 | 0,00 | 0,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-999', 60), L(2, 'ART-999', 0)], numero: 'FA-INV-0404' }, 'C4 remise');
    assert.deepEqual(placeDe(liste, 2), [1, 2]);
    assert.deepEqual(placeDe(liste, 1), [1, 1]);
  });
});

describe('C5 ligne à 0 € sans référence (cadeau, offre)', () => {
  test('C5 « OUTIL OFFERT | 1,00 | 0,00 » : la désignation sur une seule rangée finie par 0 ; jamais un sous-total ni un total', () => {
    const p = [page('ART-001 | Article essai | 1 | 10,00 | 10,00', 'OUTIL OFFERT | 1,00 | 0,00', 'Sous-total OUTIL OFFERT | 0,00', 'Total OUTIL OFFERT | 0,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-001', 10), L(2, null, 0, 'OUTIL OFFERT')] }, 'C5');
    assert.deepEqual(placeDe(liste, 2), [1, 1]);
  });
  test('C5 deux rangées « OUTIL OFFERT » sans zone pour l\'ordre : aucun cadre ; désignation trop courte : aucun cadre', () => {
    const p = [page('OUTIL OFFERT | 1,00 | 0,00', 'OUTIL OFFERT | 1,00 | 0,00')];
    assert.equal(placeDe(reperer({ pages: p, lignes: [L(1, null, 0, 'OUTIL OFFERT')] }, 'C5 deux'), 1), null);
    assert.equal(placeDe(reperer({ pages: [page('OFFRE | 1,00 | 0,00')], lignes: [L(1, null, 0, 'OFFRE')] }, 'C5 court'), 1), null);
  });
});

describe('C6 cadre du numéro serré sur le numéro', () => {
  test('C6 « Facture N° FA-INV-0002 » (un seul morceau) : le cadre commence au « F » du numéro, jamais au « N° » ; même rangée et même page qu\'avant, seulement plus étroit', () => {
    const t = 'Facture N° FA-INV-0002';
    const p = [[[{ t, x: 0, y: 0, w: 0, h: 8, cadre: { x: 0.05, y: 0.03, l: 0.22, h: 0.012 } }], ...page('ART-001 | Article essai | 1 | 10,00 | 10,00').map((r) => r.map((m) => ({ ...m, cadre: { ...m.cadre, y: 0.06 } })))]];
    const args = { pages: p, lignes: [L(1, 'ART-001', 10)], numero: 'FA-INV-0002' };
    const n = reperer(args, 'C6').find((c) => c.nature === 'facture');
    const debutNumero = 0.05 + (0.22 * t.indexOf('FA-INV')) / t.length;
    assert.ok(n && n.x >= debutNumero - 0.22 / t.length, `le cadre commence au numéro (${n?.x} ≥ ${debutNumero})`);
    const avant = repererFigee(args).find((c) => c.nature === 'facture');
    assert.ok(avant && avant.page === n.page && avant.y === n.y && n.x >= avant.x && n.x + n.largeur <= avant.x + avant.largeur + 1e-9, 'même rangée, même page, jamais plus large');
  });
  test('C6 « N°FA-INV-0003 » collé : déjà serré, inchangé', () => {
    const p = [page('Facture N°FA-INV-0003', 'ART-001 | Article essai | 1 | 10,00 | 10,00')];
    const args = { pages: p, lignes: [L(1, 'ART-001', 10)], numero: 'FA-INV-0003' };
    assert.deepEqual(reperer(args, 'C6 collé'), repererFigee(args));
  });
});

describe('C7 numéro répété en en-tête de chaque page, sans mot « facture » devant', () => {
  const entete = (y = 0) => ['Date | N° Client | FACTURE', `30/09/2026 | 11111 | 900000001`].map((t) => t);
  const pagesAvec = ({ decale = false, sansTitre = false, coupon = true } = {}) => [
    page(...entete(), 'G | Article essai G | 1 | 12,00 | 14,40'),
    page(...(decale ? ['Fournisseur Exemple'] : []), ...(sansTitre ? ['Date | N° Client | Montant'] : ['Date | N° Client | FACTURE']), '30/09/2026 | 11111 | 900000001', 'ZC | Article essai ZC | 2 | 5,00 | 12,00'),
    page('Date | N° Client | FACTURE', '30/09/2026 | 11111 | 900000001', 'NET A PAYER | 26,40', ...(coupon ? ['FACTURE : 9 0 0 0 0 0 0 0 1'] : [])),
  ];
  const lignes = [L(1, null, 12, 'Article essai G'), L(2, null, 10, 'Article essai ZC')];
  test('C7 cause prouvée : aujourd\'hui aucun cadre de numéro (le numéro est sur trois pages, et le coupon ouvre la zone APRÈS lui) ; désormais la première page', () => {
    const args = { pages: pagesAvec(), lignes, numero: '900000001' };
    assert.equal(repererFigee(args).filter((c) => c.nature === 'facture').length, 0, 'avant : aucun cadre');
    const n = reperer(args, 'C7').find((c) => c.nature === 'facture');
    assert.ok(n);
    assert.deepEqual(ou(n), [1, 1]);
    assert.ok(n.x >= 0.05 + 0.18 * 2 - 0.001, 'sur la cellule du numéro');
    assert.ok(reperer({ ...args, pages: pagesAvec({ coupon: false }) }, 'C7 sans coupon').some((c) => c.nature === 'facture'), 'sans coupon aussi');
  });
  test('C7 hauteurs différentes ou une page sans titre « facture » au-dessus : aucun cadre (comme aujourd\'hui)', () => {
    assert.equal(reperer({ pages: pagesAvec({ decale: true }), lignes, numero: '900000001' }, 'C7 décalé').filter((c) => c.nature === 'facture').length, 0);
    assert.equal(reperer({ pages: pagesAvec({ sansTitre: true }), lignes, numero: '900000001' }, 'C7 sans titre').filter((c) => c.nature === 'facture').length, 0);
  });
  test('C7 coupon en clair « FACTURE | : | 900000001 » en bas de la dernière page : il confirme le numéro, le cadre va sur l\'en-tête de la première page ; coupon d\'un AUTRE numéro : aucun cadre', () => {
    const avec = (numeroCoupon) => { const p = pagesAvec({ coupon: false }); p[2].push(...page(`FACTURE | : | ${numeroCoupon}`).map((r) => r.map((m) => ({ ...m, cadre: { ...m.cadre, y: 0.9 } })))); return p; };
    const n = reperer({ pages: avec('900000001'), lignes, numero: '900000001' }, 'C7 coupon en clair').find((c) => c.nature === 'facture');
    assert.ok(n);
    assert.deepEqual(ou(n), [1, 1]);
    assert.equal(reperer({ pages: avec('900000009'), lignes, numero: '900000001' }, 'C7 coupon autre').filter((c) => c.nature === 'facture').length, 0);
  });
  test('C7 un autre numéro de même forme seul sur sa rangée (autre facture) : aucun cadre', () => {
    const p = pagesAvec();
    p[1].push(...page('900000002').map((r) => r.map((m) => ({ ...m, cadre: { ...m.cadre, y: 0.5 } }))));
    assert.equal(reperer({ pages: p, lignes, numero: '900000001' }, 'C7 étranger').filter((c) => c.nature === 'facture').length, 0);
  });
});

describe('C8 éco-contributions : jamais de cadre par les nouveaux départages', () => {
  test('C8 « ECO CONTRIBUTION » répétée à 0,30 € dans une zone prouvée par la cellule suivante : aucune ligne éco encadrée ; les articles le sont', () => {
    const p = [page('FACTURE | n° : | FA-INV-0801', 'ART-081 | Article essai a | 1 | 10,00 | 10,00', 'ECO CONTRIBUTION | 1,00 | 0,30 | 0,30', 'ART-082 | Article essai b | 1 | 20,00 | 20,00', 'ECO CONTRIBUTION | 1,00 | 0,30 | 0,30', 'NET A PAYER | 36,72')];
    const lignes = [L(1, 'ART-081', 10), L(2, null, 0.3, 'ECO CONTRIBUTION'), L(3, 'ART-082', 20), L(4, null, 0.3, 'ECO CONTRIBUTION')];
    assert.ok(estEcoContribution('ECO CONTRIBUTION'));
    const liste = reperer({ pages: p, lignes, numero: 'FA-INV-0801' }, 'C8');
    assert.deepEqual(lignesDe(liste).map((c) => c.position).sort(), [1, 3]);
  });
  test('C8 une éco-contribution à 0 € : jamais de cadre par la règle des lignes à 0 €', () => {
    const p = [page('Facture n° FA-INV-0802', 'ECO-PART | Eco-participation essai | 1 | 0,00 | 0,00', 'ECO-PART | Eco-participation essai | 1 | 0,40 | 0,40')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ECO-PART', 0, 'Eco-participation essai'), L(2, 'ECO-PART', 0.4, 'Eco-participation essai')], numero: 'FA-INV-0802' }, 'C8 zéro');
    assert.equal(placeDe(liste, 1), null);
  });
});

// ── C11 : un relevé de trois factures dans un même PDF (page 1 : le relevé ; puis chaque facture, son numéro SEUL en tête de page). ──
const RELEVE = [
  page('RELEVE DE FACTURES | Fournisseur Exemple', 'Facture | FA-INV-0101 | 01/10/2026 | 156,00', 'Facture | FA-INV-0102 | 05/10/2026 | 99,00', 'Facture | FA-INV-0103 | 09/10/2026 | 14,00'),
  page('FA-INV-0101', 'ART-001 | Article essai un | 2 U | 50,00 | 100,00', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'ART-002 | Article essai deux | 1 U | 30,00 | 30,00', 'ART-005 | Couteau essai | -1 U | 7,00 | -7,00', 'Total TTC | 156,00'),
  page('FA-INV-0102', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'ART-009 | Palette essai | -1 U | 20,00 | -20,00', 'ART-009 | Palette essai | -1 U | 20,00 | -20,00', 'ART-009 | Palette essai | -1 U | 20,00 | -20,00',
    'ART-009 | Palette essai | -1 U | 20,00 | -20,00', 'ART-003 | Article essai trois | 1 U | 40,00 | 40,00', 'Total TTC | 99,00'),
  page('FA-INV-0103', 'ART-009 | Palette essai | -1 U | 20,00 | -20,00', 'ART-009 | Palette essai | -1 U | 20,00 | -20,00', 'ART-004 | Article essai quatre | 1 U | 60,00 | 60,00', 'Total TTC | 14,00'),
];
const F101 = [L(1, 'ART-001', 100), L(2, 'ART-005', 7), L(3, 'ART-002', 30), L(4, 'ART-005', -7)];
const F102 = [L(1, 'ART-005', 7), L(2, 'ART-009', -20), L(3, 'ART-009', -20), L(4, 'ART-009', -20), L(5, 'ART-009', -20), L(6, 'ART-003', 40)];
const TOUS = ['FA-INV-0101', 'FA-INV-0102', 'FA-INV-0103'];
describe('C11 PDF de plusieurs factures : les numéros des AUTRES factures du fichier bornent la zone', () => {
  test('C11 achat puis retour du même article dans la même facture : chaque ligne reçoit SA rangée (signe respecté), dans la zone de SA facture', () => {
    const liste = reperer({ pages: RELEVE, lignes: F101, numero: 'FA-INV-0101', autresNumeros: TOUS }, 'C11 achat retour');
    assert.deepEqual([1, 2, 3, 4].map((x) => placeDe(liste, x)), [[2, 1], [2, 2], [2, 3], [2, 4]]);
  });
  test('C11 sans `autresNumeros` (absent, vide, ou seulement le numéro de la facture elle-même) : comportement d\'aujourd\'hui, aucun cadre deviné', () => {
    const avant = repererFigee({ pages: RELEVE, lignes: F101, numero: 'FA-INV-0101' });
    for (const autresNumeros of [undefined, [], ['FA-INV-0101'], null, 'FA-INV-0102', [null, 42, {}]]) {
      const liste = reperer({ pages: RELEVE, lignes: F101, numero: 'FA-INV-0101', ...(autresNumeros === undefined ? {} : { autresNumeros }) }, 'C11 sans autres');
      assert.deepEqual(liste, avant, `autresNumeros = ${JSON.stringify(autresNumeros)}`);
    }
    assert.equal(placeDe(avant, 2), null);
    assert.equal(placeDe(avant, 4), null);
  });
  test('C11 quatre lignes identiques : quatre cadres, dans l\'ordre, dans la zone de leur facture (jamais les rangées identiques de la facture voisine)', () => {
    const liste = reperer({ pages: RELEVE, lignes: F102, numero: 'FA-INV-0102', autresNumeros: TOUS }, 'C11 quatre');
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((x) => placeDe(liste, x)), [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [3, 6]]);
  });
  test('C11 un numéro inconnu en tête de page (une facture du fichier non lue) : aucun cadre en plus', () => {
    const args = { pages: RELEVE, lignes: F102, numero: 'FA-INV-0102', autresNumeros: ['FA-INV-0101'] };
    assert.deepEqual(reperer(args, 'C11 inconnu'), repererFigee(args));
  });
  test('C11 une ligne ne reçoit jamais une rangée située dans la zone d\'une autre facture du même PDF', () => {
    // La ligne « ART-003 » lue pour FA-INV-0101 n'est imprimée que dans la zone de FA-INV-0102 : avant, l'étape 1 lui donnait cette rangée ; avec `autresNumeros`, jamais.
    const lignes = [...F101, L(5, 'ART-003', 40)];
    const avant = repererFigee({ pages: RELEVE, lignes, numero: 'FA-INV-0101' });
    assert.deepEqual(placeDe(avant, 5), [3, 6], 'avant : posée dans la facture voisine (faux cadre)');
    const liste = repererFacture({ pages: RELEVE, lignes, numero: 'FA-INV-0101', autresNumeros: TOUS });
    assert.equal(placeDe(liste, 5), null);
    for (const c of lignesDe(liste)) assert.equal(c.page, 2, `ligne ${c.position} dans la zone de sa facture`);
  });
});

describe('C12 rangée déjà donnée avec certitude : plus proposée à une autre ligne', () => {
  test('C12 « 4 × 2,50 = 10,00 » posée d\'abord ; la ligne « 1 × 2,50 » de même référence reçoit l\'autre rangée', () => {
    const p = [page('ART-401 | Coude essai | 1 U | 2,50 | 2,50 | 2,50', 'ART-401 | Coude essai | 4 U | 2,50 | 2,50 | 10,00')];
    const lignes = [L(1, 'ART-401', 10), L(2, 'ART-401', 2.5)];
    const liste = reperer({ pages: p, lignes }, 'C12');
    assert.deepEqual([placeDe(liste, 1), placeDe(liste, 2)], [[1, 1], [1, 0]]);
    assert.equal(placeDe(repererFigee({ pages: p, lignes }), 2), null, 'avant : deux rangées possibles, aucun cadre');
  });
  test('C12 une rangée n\'est jamais donnée deux fois', () => {
    for (const { args } of JEUX) {
      const rangees = lignesDe(repererFacture(args)).map((c) => `${c.page}:${c.y}:${c.x}`);
      assert.equal(new Set(rangees).size, rangees.length);
    }
  });
});

describe('Relecture Fable du 22/12 : quatre cas inventés où la règle ne doit jamais faire moins bien qu\'avant', () => {
  test('R1 rangée déjà donnée retirée, PDF de deux factures, zone non prouvée : la rangée restante (page de la facture voisine) n\'est pas prise', () => {
    const p = [page('ART-001 | Vis essai | 4 | 2,50 | 10,00'), page('Facture FA-INV-0002', 'ART-001 | Vis essai | 1 | 2,50 | 2,50')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-001', 2.5), L(2, 'ART-001', 10)], numero: 'FA-INV-0001' }, 'R1');
    assert.equal(placeDe(liste, 1), null);
    assert.deepEqual(placeDe(liste, 2), [1, 0]);
  });
  test('R2 ligne à 0 € SANS référence imprimée seulement chez la facture voisine : aucun cadre (sans, avec ou avec un mauvais `autresNumeros`)', () => {
    const p = [page('900000001', 'ART-051 | Sac essai | 1 | 9,00 | 9,00'), page('900000002', 'OUTIL OFFERT | 1,00 | 0,00')];
    const lignes = [L(1, null, 0, 'OUTIL OFFERT'), L(2, 'ART-051', 9)];
    for (const autresNumeros of [undefined, ['900000003'], ['900000002']]) {
      const liste = reperer({ pages: p, lignes, numero: '900000001', ...(autresNumeros ? { autresNumeros } : {}) }, 'R2');
      assert.equal(placeDe(liste, 1), null, JSON.stringify(autresNumeros));
    }
  });
  test('R3 une voisine connue dont le numéro n\'a pas la forme du nôtre borne quand même la zone : jamais de cadre sur sa page', () => {
    const p = [page('900000001', 'ART-009 | Palette essai | 1 U | 20,00 | 20,00'), page('AV-INV-77', 'ART-009 | Palette essai | 1 U | 20,00 | 20,00'), page('900000002', 'ART-100 | Autre essai | 1 U | 5,00 | 5,00')];
    const liste = reperer({ pages: p, lignes: [L(1, 'ART-009', 20), L(2, 'ART-009', 20)], numero: '900000001', autresNumeros: ['AV-INV-77', '900000002'] }, 'R3');
    assert.ok(lignesDe(liste).every((c) => c.page === 1), JSON.stringify(lignesDe(liste).map(ou)));
  });
  test('R4 « FACTURE | N° | Agence 04 » avec le numéro sur la rangée d\'après : la 3e cellule n\'est pas prise, les deux cadres d\'avant restent', () => {
    const p = [page('FACTURE | N° | Agence 04', 'FA-INV-0005 | 12/12/2026', 'ART-009 | Palette essai | 1 U | 20,00 | 20,00', 'ART-009 | Palette essai | 1 U | 20,00 | 20,00', 'Net à payer | 48,00')];
    const args = { pages: p, lignes: [L(1, 'ART-009', 20), L(2, 'ART-009', 20)], numero: 'FA-INV-0005' };
    const avant = lignesDe(repererFigee(args));
    assert.equal(avant.length, 2);
    assert.deepEqual(lignesDe(reperer(args, 'R4')), avant);
  });
});

// ── BANC (C10) : des PDF INVENTÉS qui imitent cinq mises en page connues, lus par la vraie lecture avec positions. Pour chaque ligne : la rangée attendue [page, rang dans la page] ou null. ──
const BANC = [
  { nom: 'J1 relevé de factures, référence en tête, BL, éco à part, lignes à 0 € et payantes répétées, retour', numero: 'FA-INV-0201', autresNumeros: ['FA-INV-0201', 'FA-INV-0202'],
    pages: [
      ['RELEVE DE FACTURES | Fournisseur Exemple', 'Facture | FA-INV-0201 | 01/10/2026 | 125,10', 'Facture | FA-INV-0202 | 05/10/2026 | -46,00'],
      ['FA-INV-0201', '01/10 BL No 5001 Chantier : CHANTIER ESSAI', 'ART-101 | Bloc essai 20 | 10 U | 5,00 | 50,00', 'ECO CONTRIBUTION | 1 U | 0,30 | 0,30', 'ART-999 | Transport essai | 1 U | 0,00 | 0,00',
        'ART-102 | Couteau essai | 1 U | 7,50 | 7,50', 'ECO CONTRIBUTION | 1 U | 0,30 | 0,30', 'ART-102 | Couteau essai | -1 U | 7,50 | -7,50', 'ART-999 | Transport essai | 1 U | 60,00 | 60,00', 'Total TTC | 125,10'],
      ['FA-INV-0202', 'ART-103 | Palette essai | -1 U | 20,00 | -20,00', 'ART-103 | Palette essai | -1 U | 20,00 | -20,00', 'ART-999 | Transport essai | 1 U | 0,00 | 0,00', 'Total TTC | -46,00'],
    ],
    lignes: [[L(1, 'ART-101', 50), [2, 2]], [L(2, null, 0.3, 'ECO CONTRIBUTION'), null], [L(3, 'ART-999', 0), [2, 4]], [L(4, 'ART-102', 7.5), [2, 5]], [L(5, null, 0.3, 'ECO CONTRIBUTION'), null],
      [L(6, 'ART-102', -7.5), [2, 7]], [L(7, 'ART-999', 60), [2, 8]]] },
  { nom: 'J1 bis la facture voisine du même relevé', numero: 'FA-INV-0202', autresNumeros: ['FA-INV-0201'],
    pages: null, depuis: 0,
    lignes: [[L(1, 'ART-103', -20), [3, 1]], [L(2, 'ART-103', -20), [3, 2]], [L(3, 'ART-999', 0), [3, 3]]] },
  { nom: 'J2 numéro en cellule suivante, bon « Livraison », transport écrit deux fois, frais sur la rangée de TVA', numero: 'FA-INV-0301',
    pages: [['Fournisseur Exemple', 'FACTURE | n° : | FA-INV-0301', 'Livraison : BLC0001 | Livrée le : 05/10/2026 | Réf : ESSAI', 'Chantier : CHANTIER ESSAI',
      'TRANSPORT CAMION ESSAI | 1,00 | 85,00 | 85,00', 'ART-201 | Sable essai | 2,00 | 40,00 | 80,00', 'TRANSPORT CAMION ESSAI | 1,00 | 85,00 | 85,00', 'TVA 20,00 % | 250,00 | 50,00 | Frais essai | 5,00', 'NET A PAYER | 306,00']],
    lignes: [[L(1, null, 85, 'TRANSPORT CAMION ESSAI'), [1, 4]], [L(2, 'ART-201', 80), [1, 5]], [L(3, null, 85, 'TRANSPORT CAMION ESSAI'), [1, 6]], [L(4, null, 5, 'Frais essai'), [1, 7]]] },
  { nom: 'J3 lieu de livraison, nombres sur la rangée du dessous, milliers coupés', numero: 'FA-INV-0401',
    pages: [['Lieu de livraison | Référence | Quantité | Prix | Total', '05/10 - LIEU ESSAI', 'ART-301 | Gravier essai', '2 | 1 | 431,00 | 2 862,00', '06/10 - LIEU ESSAI', 'ART-301 | Gravier essai', '1 | 1 | 431,00 | 1 431,00']],
    lignes: [[L(1, 'ART-301', 2862), null], [L(2, 'ART-301', 1431), null]] },
  { nom: 'J4 en-tête « Date | N° Client | FACTURE » sur trois pages, BL, codes courts, colonnes TTC', numero: '900000001',
    pages: [
      ['Date | N° Client | FACTURE', '30/09/2026 | 11111 | 900000001', 'B.L | N° | 0BD00001 DU | 08/01/2026', 'G | Article essai G | 1 | 12,00 | 14,40'],
      ['Date | N° Client | FACTURE', '30/09/2026 | 11111 | 900000001', 'ZC | Article essai ZC | 2 | 5,00 | 12,00'],
      ['Date | N° Client | FACTURE', '30/09/2026 | 11111 | 900000001', 'NET A PAYER | 26,40', 'FACTURE : 9 0 0 0 0 0 0 0 1'],
    ],
    numeroAttendu: [1, 1],
    lignes: [[L(1, null, 12, 'Article essai G'), [1, 3]], [L(2, null, 10, 'Article essai ZC'), null]] },
  { nom: 'J5 numéro « FACTURE TVA XQZ no », produit sur quatre rangées, éco à part sous chaque produit', numero: '000001/11/2026/XQZ',
    pages: [['FACTURE TVA XQZ no | 000001/11/2026/XQZ', 'PRD-501 | Produit essai | 1 | 100,00 | 100,00', 'Couleur essai', 'Dimension essai', 'Lot essai', 'ECO CONTRIBUTION | 1 | 0,50 | 0,50',
      'PRD-502 | Produit essai deux | 1 | 200,00 | 200,00', 'Couleur essai', 'Dimension essai', 'Lot essai', 'ECO CONTRIBUTION | 1 | 0,50 | 0,50', 'NET A PAYER | 361,20']],
    lignes: [[L(1, 'PRD-501', 100), [1, 1]], [L(2, null, 0.5, 'ECO CONTRIBUTION'), null], [L(3, 'PRD-502', 200), [1, 6]], [L(4, null, 0.5, 'ECO CONTRIBUTION'), null]] },
];
for (const j of BANC) if (!j.pages) j.pages = BANC[j.depuis].pages;

/** Le PDF du jeu, lu avec positions ; rend aussi, pour chaque rangée lue, [page, rang] et son haut (pour retrouver la rangée d'un cadre). */
async function lireJeu(j) {
  const lu = await lirePdf(pdf({ rangees: j.pages }), { positions: true });
  const index = [];
  lu.pages_positionnees.forEach((rangs, p) => rangs.forEach((r, k) => index.push({ page: p + 1, k, y: Math.min(...r.map((m) => m.cadre.y)), texte: r.map((m) => m.t).join(' | ') })));
  return { pages: lu.pages_positionnees, index };
}
const rangeeDuCadre = (index, c) => { const r = index.find((x) => x.page === c.page && Math.abs(x.y - c.y) < 0.002); return r ? [r.page, r.k] : null; };

describe('C10 banc de non-régression : 0 faux cadre', () => {
  for (const j of BANC) {
    test(`C10 ${j.nom}`, async () => {
      const { pages, index } = await lireJeu(j);
      // Chaque rangée écrite est lue telle quelle (même texte, même ordre) : sinon le banc ne prouverait rien.
      assert.deepEqual(index.map((r) => r.texte), j.pages.flat());
      const lignes = j.lignes.map(([l]) => l);
      const args = { pages, lignes, numero: j.numero, ...(j.autresNumeros ? { autresNumeros: j.autresNumeros } : {}) };
      const liste = reperer(args, j.nom);
      for (const c of lignesDe(liste)) {
        const attendu = j.lignes.find(([l]) => l.position === c.position)[1];
        assert.deepEqual(rangeeDuCadre(index, c), attendu, `ligne ${c.position} : cadre posé ailleurs que sur sa rangée`);
      }
      for (const [l, attendu] of j.lignes) if (attendu && !estEcoContribution(l.designation)) assert.ok(lignesDe(liste).some((c) => c.position === l.position), `ligne ${l.position} : cadre attendu`);
      if (j.numeroAttendu) assert.deepEqual(rangeeDuCadre(index, liste.find((c) => c.nature === 'facture') ?? { page: 0, y: -1 }), j.numeroAttendu);
      for (const c of liste.filter((x) => x.nature === 'facture')) {
        const r = rangeeDuCadre(index, c);
        assert.ok(r && index.find((x) => x.page === r[0] && x.k === r[1]).texte.replace(/[^0-9A-Za-z]/g, '').toLowerCase().includes(j.numero.replace(/[^0-9A-Za-z]/g, '').toLowerCase()), 'le cadre du numéro est sur une rangée qui porte le numéro');
      }
    });
  }
});

describe('C13 titre sur trois rangées en tête de chaque page : « FACTURE » seul, puis « Date | Numéro | Client », puis les valeurs', () => {
  const TITRE = (numero = '90000001') => ['FACTURE', 'Date | Numéro | Client', `30/09/2030 | ${numero} | 0CLIENT`];
  const pagesAvec = ({ p2 = TITRE(), avant2 = [] } = {}) => [
    page(...TITRE(), 'Article essai G | 1 | 12,00 | 12,00'),
    page(...avant2, ...p2, 'Article essai ZC | 2 | 5,00 | 10,00'),
    page(...TITRE(), 'NET A PAYER | 26,40'),
  ];
  const lignes = [L(1, null, 12, 'Article essai G'), L(2, null, 10, 'Article essai ZC')];
  const numeroDe = (pages, nom, numero = '90000001') => reperer({ pages, lignes, numero }, nom).filter((c) => c.nature === 'facture');
  test('C13 cause prouvée : avant, aucun cadre (le mot « facture » n\'est pas sur la rangée du dessus, le numéro est sur trois pages) ; désormais la cellule du numéro, sur la première page', () => {
    assert.equal(repererFigee({ pages: pagesAvec(), lignes, numero: '90000001' }).filter((c) => c.nature === 'facture').length, 0, 'avant : aucun cadre');
    const [n, ...autres] = numeroDe(pagesAvec(), 'C13');
    assert.ok(n && autres.length === 0);
    assert.deepEqual(ou(n), [1, 2]);
    assert.ok(n.x >= 0.05 + 0.18 - 0.001 && n.x + n.largeur <= 0.05 + 0.18 + 0.15 + 0.001, 'sur la cellule du numéro, jamais sur la date ni sur le code du client');
  });
  test('C13 une page sans ce titre, avec un AUTRE numéro sous « Numéro », à une autre hauteur, ou avec deux titres : aucun cadre (comme avant)', () => {
    assert.equal(numeroDe(pagesAvec({ p2: ['Suite du document'] }), 'C13 page sans titre').length, 0);
    assert.equal(numeroDe(pagesAvec({ p2: TITRE('90000002') }), 'C13 autre numéro').length, 0);
    assert.equal(numeroDe(pagesAvec({ avant2: ['Fournisseur Exemple'] }), 'C13 décalé').length, 0);
    assert.equal(numeroDe(pagesAvec({ p2: [...TITRE(), ...TITRE()] }), 'C13 deux titres').length, 0);
  });
  test('C13 le numéro ailleurs que sous la cellule « Numéro », un intitulé absent, un titre qui n\'est pas seul sur sa rangée : aucun cadre', () => {
    const autre = (rangs) => pagesAvec().map((p, k) => page(...rangs, ['Article essai G | 1 | 12,00 | 12,00', 'Article essai ZC | 2 | 5,00 | 10,00', 'NET A PAYER | 26,40'][k]));
    assert.equal(numeroDe(autre(['FACTURE', 'Date | Numéro | Client', '30/09/2030 | 0CLIENT | 90000001']), 'C13 autre cellule').length, 0);
    assert.equal(numeroDe(autre(['FACTURE', 'Date | Référence | Client', '30/09/2030 | 90000001 | 0CLIENT']), 'C13 sans intitulé').length, 0);
    assert.equal(numeroDe(autre(['FACTURE | Page', 'Date | Numéro | Client', '30/09/2030 | 90000001 | 0CLIENT']), 'C13 titre pas seul').length, 0);
    assert.equal(numeroDe(autre(['DEVIS', 'Date | Numéro | Client', '30/09/2030 | 90000001 | 0CLIENT']), 'C13 autre titre').length, 0);
    assert.equal(numeroDe(autre(['FACTURE', 'Date | Numéro | Client', '30/09/2030 | 190000001 | 0CLIENT']), 'C13 numéro contenu dans un plus long').length, 0);
  });
});

describe('C9 aucun cadre existant ne bouge', () => {
  test('C9 sur tous les jeux de ce fichier et du banc : chaque cadre de la copie figée d\'avant la PR est rendu à l\'identique ; seuls des cadres EN PLUS', () => {
    assert.ok(JEUX.length >= 30, `${JEUX.length} jeux`);
    for (const { nom, args } of JEUX) {
      const avant = repererFigee(args);
      const apres = repererFacture(args);
      for (const c of avant) {
        if (c.nature === 'facture') {
          // Seule exception (C6) : le cadre du numéro peut devenir plus étroit, jamais changer de rangée ni de page.
          const n = apres.find((x) => x.nature === 'facture');
          assert.ok(n && n.page === c.page && n.y === c.y && n.hauteur === c.hauteur && n.x >= c.x - 1e-9 && n.x + n.largeur <= c.x + c.largeur + 1e-9, `${nom} : cadre du numéro`);
        } else {
          assert.ok(apres.some((x) => ['nature', 'position', 'page', 'x', 'y', 'largeur', 'hauteur'].every((k) => x[k] === c[k])), `${nom} : cadre ${c.nature} ${c.position} perdu ou déplacé`);
        }
      }
    }
  });
  test('C9 une exception dans un nouveau départage ne fait perdre aucun cadre de l\'étape 1', () => {
    // `autresNumeros` piégé : sa lecture plante ; la facture garde exactement les cadres d'avant.
    const piege = new Proxy([], { get(cible, cle) { if (cle === 'filter' || cle === 'map') throw new Error('piège'); return Reflect.get(cible, cle); } });
    const args = { pages: RELEVE, lignes: F101, numero: 'FA-INV-0101' };
    assert.deepEqual(repererFacture({ ...args, autresNumeros: piege }), repererFigee(args));
  });
});
