// Lignes imprimées en TTC : conversion en HT, avertissement, lignes jamais jetées en silence. Tout est INVENTÉ (fournisseur, codes, quantités, montants, numéros). Aucun appel réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, convertirLignesTtc } from '../functions/src/base/lecture-factures/moteur.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleLignes } from '../js/modules/achatsfactures/controles.js';

const DENIER = REGLES_FOURNISSEURS.find((r) => r.id === 'denier');
const SIREN_ECRIT = `${DENIER.sirens[0].slice(0, 3)} | ${DENIER.sirens[0].slice(3, 6)} | ${DENIER.sirens[0].slice(6)}`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const somme = (lignes) => Math.round(lignes.reduce((t, l) => t + (l.montant_ht ?? 0), 0) * 100) / 100;

// Facture inventée : colonnes imprimées en TTC. HT 100,00 + TVA 20,00 = TTC 120,00 ; lignes TTC 36,00 + 84,00 = 120,00.
const FACTURE_TTC = (pied = ['TOTAL HT: | 100,00', 'TOTAL TVA: | 20,00', 'TOTAL TTC: | 120,00']) => [[
  'CLIENT EXEMPLE', 'ZA Les Exemples', '00000 | VILLETEST',
  'Date | N° | Client | FACTURE | Mode | de Règlement | Echéance | Monnaie',
  '31/01/2026 | 11111 | 900000001 | VIREMENT BANCAIRE | 25/02/2026 | Eur',
  'Code | Désignation | Quantité | Prix unit | Remise | Prix unit | TOTAL',
  'Article | Brut TTC | % | Net TTC | TTC | TTC',
  'B.L | N° | 0BD00001 DU | 08/01/2026',
  'ART1 | Mélange exemple | 3,000 | 12,000 | 12,000 | 36,00',
  'ART2 | Produit exemple | 2,000 | 42,000 | 42,000 | 84,00',
  ...pied,
  `Sarl | Exemple | DENIER | au | capital | de | 100 | 000€ | ${pied[1]}`,
  '100,00 | 20,00 | 20,00',
  `SIRET | : | ${SIREN_ECRIT} | 00017 | REGLEMENT: | 0,00`,
  'FACTURE | : | 900000001',
]];

describe('T1. Lignes en TTC : le moteur convertit au lieu de tout jeter', () => {
  test('T1.1 Denier : lignes TTC = total TTC → converties en HT, somme = HT, avertissement dit, aucun appel IA', async () => {
    const lu = await lire(FACTURE_TTC().map((p) => p.filter((r) => !/^TOTAL TVA|^Sarl/.test(r)).concat(['Sarl | Exemple | DENIER | au | capital | de | 100 | 000€ | TOTAL TVA: | 20,00'])));
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'denier', 'code']);
    assert.deepEqual(lu.lignes.map((l) => l.montant_ht), [30, 70]);
    assert.deepEqual(lu.lignes.map((l) => l.prix_unitaire_ht), [10, 35]);
    assert.equal(somme(lu.lignes), lu.scan.montant_ht);
    assert.ok(lu.scan.extraction.avertissements.includes('lignes_lues_en_ttc'));
    assert.ok(!lu.scan.extraction.avertissements.includes('somme_lignes_differente_ht'));
  });
  test('T1.2 le texte à l\'écran : « montants de lignes lus en TTC, convertis en HT : à vérifier »', async () => {
    const lu = await lire(FACTURE_TTC());
    const k = controleLignes({ extraction: lu.scan.extraction, lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100 }, lu.lignes);
    assert.equal(k.etat, 'alerte');
    assert.match(k.phrase, /montants de lignes lus en TTC, convertis en HT : à vérifier/);
  });
  test('T1.3 les prix imprimés (prix catalogue) restent ceux du PDF ; les lignes gardent référence et désignation', async () => {
    const lu = await lire(FACTURE_TTC());
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.designation]), [['ART1', 'Mélange exemple'], ['ART2', 'Produit exemple']]);
    assert.deepEqual(lu.scan.extraction.prix_catalogue, { 1: 12, 2: 42 });
  });
});

describe('T2. convertirLignesTtc : détection et arrondi', () => {
  const forme = (lignes, ht, ttc) => ({ scan: { montant_ht: ht, montant_ttc: ttc }, lignes });
  const l = (montant_ht, taux_tva = null, prix = null) => ({ designation: 'x', quantite: 1, prix_unitaire_ht: prix, montant_ht, taux_tva });
  test('T2.1 taux de TVA mixtes : chaque ligne à son taux, la somme retombe sur le HT', () => {
    // HT : 50 (à 20 %) + 100 (à 10 %) = 150 ; TTC : 60 + 110 = 170
    const f = forme([l(60, 20, 60), l(110, 10, 110)], 150, 170);
    assert.equal(convertirLignesTtc(f), true);
    assert.deepEqual(f.lignes.map((x) => [x.montant_ht, x.prix_unitaire_ht]), [[50, 50], [100, 100]]);
  });
  test('T2.2 taux de TVA mixtes sans taux par ligne : rapport TTC / HT, la dernière ligne absorbe l\'arrondi (10 centimes au plus)', () => {
    const f = forme([l(33.33), l(33.33), l(33.34)], 83.33, 100);
    assert.equal(convertirLignesTtc(f), true);
    assert.equal(somme(f.lignes), 83.33);
  });
  test('T2.3 rapport constant 1 + taux (somme des lignes ≈ HT × 1,2 sans faire exactement le TTC)', () => {
    const f = forme([l(11.99, 20), l(24.01, 20)], 30, 36.02);
    assert.equal(convertirLignesTtc(f), true);
    assert.equal(somme(f.lignes), 30);
  });
  test('T2.4 HT normal : rien ne change', () => {
    const f = forme([l(40, 20), l(60, 20)], 100, 120);
    const avant = JSON.stringify(f.lignes);
    assert.equal(convertirLignesTtc(f), false);
    assert.equal(JSON.stringify(f.lignes), avant);
  });
  test('T2.5 la somme ne fait ni le HT ni le TTC : rien n\'est converti, les lignes sont gardées', () => {
    const f = forme([l(40, 20), l(55, 20)], 100, 120);
    assert.equal(convertirLignesTtc(f), false);
    assert.equal(f.lignes.length, 2);
  });
  test('T2.6 sans TVA (HT = TTC) ou total absent : jamais converti', () => {
    assert.equal(convertirLignesTtc(forme([l(90)], 100, 100)), false);
    assert.equal(convertirLignesTtc(forme([l(90)], 100, null)), false);
    assert.equal(convertirLignesTtc(forme([l(90)], null, 120)), false);
  });
  test('T2.7 avoir : lignes négatives en TTC, converties avec leur signe', () => {
    const f = forme([l(-60, 20), l(-60, 20)], 100, 120);
    assert.equal(convertirLignesTtc(f), true);
    assert.deepEqual(f.lignes.map((x) => x.montant_ht), [-50, -50]);
  });
  test('T2.8 écart d\'arrondi de plus de 10 centimes : rien n\'est ajusté en silence (l\'écart reste visible)', () => {
    const f = forme([l(60, 20), l(60.5, 20)], 100, 120.5);
    assert.equal(convertirLignesTtc(f), true);
    assert.notEqual(somme(f.lignes), 100);
  });
});

describe('T3. Lignes jamais jetées en silence', () => {
  test('T3.1 lecture par code sans aucune ligne : la relecture de l\'IA est gardée même si sa somme ne tombe pas juste, avec l\'écart signalé', async () => {
    // Prix d'une ligne illisible pour le code (quantité × prix ≠ total) : la lecture par code ne rend aucune ligne.
    const sansLigneLue = FACTURE_TTC().map((p) => p.map((r) => r.replace('3,000 | 12,000 | 12,000 | 36,00', '3,000 | 99,000 | 12,000 | 36,00').replace('2,000 | 42,000 | 42,000 | 84,00', '2,000 | 99,000 | 42,000 | 84,00')));
    const ia = { fournisseur: 'Autre', numero: '900000001', date: '2026-01-31', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Mélange', quantite: 3, prix_unitaire_ht: 12, total_ht: 36, taux_tva: 20 }, { designation: 'Produit', quantite: 2, prix_unitaire_ht: 50, total_ht: 90, taux_tva: 20 }] };
    const lu = await lire(sansLigneLue, faux(ia, ia));
    assert.equal(lu.ok, true);
    assert.equal(lu.lignes.length, 2, 'les lignes de l\'IA ne sont plus jetées');
    assert.equal(lu.scan.extraction.lecture, 'ia');
    assert.ok(lu.scan.extraction.avertissements.includes('lecture_par_code_incomplete'));
    assert.ok(lu.scan.extraction.avertissements.includes('somme_lignes_differente_ht'));
    assert.equal(lu.scan.fournisseur, 'Sarl Exemple DENIER', 'le fournisseur reconnu par le code n\'est pas rejugé');
  });
  test('T3.2 relecture de l\'IA en TTC : convertie, juste, gardée, avertissement dit', async () => {
    const sansLigneLue = FACTURE_TTC().map((p) => p.map((r) => r.replace('3,000 | 12,000 | 12,000 | 36,00', '3,000 | 99,000 | 12,000 | 36,00').replace('2,000 | 42,000 | 42,000 | 84,00', '2,000 | 99,000 | 42,000 | 84,00')));
    const ia = { numero: '900000001', date: '2026-01-31', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Mélange', quantite: 3, prix_unitaire_ht: 12, total_ht: 36, taux_tva: 20 }, { designation: 'Produit', quantite: 2, prix_unitaire_ht: 42, total_ht: 84, taux_tva: 20 }] };
    const lu = await lire(sansLigneLue, faux(ia));
    assert.deepEqual(lu.lignes.map((x) => x.montant_ht), [30, 70]);
    assert.ok(lu.scan.extraction.avertissements.includes('lignes_lues_en_ttc'));
    assert.ok(!lu.scan.extraction.avertissements.includes('somme_lignes_differente_ht'));
  });
  test('T3.3 lecture de tout le monde (IA) : lignes en TTC converties ; somme qui ne colle à rien : lignes gardées + « somme_lignes_differente_ht »', async () => {
    const texte = 'Facture Exemple numero A1 total 120 EUR pour des tubes';
    const ttc = { fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube', total_ht: 120, taux_tva: 20 }] };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte }) }, client: faux(ttc) });
    assert.deepEqual([lu.lignes.map((x) => x.montant_ht), lu.avertissements], [[100], ['lignes_lues_en_ttc']]);
    const rien = { ...ttc, lignes: [{ designation: 'Tube', total_ht: 77, taux_tva: 20 }] };
    const lu2 = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte }) }, client: faux(rien, rien) });
    assert.deepEqual([lu2.lignes.length, lu2.avertissements], [1, ['somme_lignes_differente_ht']]);
  });
  test('T3.4 HT normal (lecture par code Denier du cas courant) : aucune conversion, aucun avertissement TTC', async () => {
    const normale = [[
      'CLIENT EXEMPLE', 'ZA Les Exemples', '00000 | VILLETEST',
      'Date | N° | Client | FACTURE | Mode | de Règlement | Echéance | Monnaie',
      '31/01/2026 | 11111 | 900000001 | VIREMENT BANCAIRE | 25/02/2026 | Eur',
      'Code | Désignation | Quantité | Prix unit | Remise | Prix unit | TOTAL', 'Article | Brut HT | % | Net | HT | HT',
      'ART1 | Mélange exemple | 3,000 | 10,000 | 10,000 | 30,00', 'ART2 | Produit exemple | 2,000 | 35,000 | 35,000 | 70,00',
      'TOTAL HT: | 100,00', 'Sarl | Exemple | DENIER | au | capital | de | 100 | 000€ | TOTAL TVA: | 20,00', 'Montant | HT | TOTAL TTC: | 120,00', '100,00 | 20,00 | 20,00',
      `SIRET | : | ${SIREN_ECRIT} | 00017 | REGLEMENT: | 0,00`, 'FACTURE | : | 900000001',
    ]];
    const lu = await lire(normale);
    assert.deepEqual([lu.lignes.map((x) => x.montant_ht), lu.scan.extraction.avertissements], [[30, 70], []]);
  });
  test('T3.5 mettreEnForme seul ne convertit jamais (la conversion est une étape du moteur, visible)', () => {
    const f = mettreEnForme({ total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube', total_ht: 120 }] });
    assert.equal(f.lignes[0].montant_ht, 120);
  });
});
