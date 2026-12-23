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
  // Modifié le 22/12/2026 (PR 1295, demande du propriétaire) : quand la règle du fournisseur PROUVE la conversion (un seul taux lu, totaux TTC des lignes = TOTAL TTC), elle range le HT elle-même et
  // l'avertissement disparaît. Le chemin du MOTEUR (conversion + avertissement) est gardé ici sur la même facture SANS la rangée du taux (rien ne prouve alors la conversion) ; le cas prouvé est vérifié à part.
  test('T1.1 Denier : lignes TTC = total TTC → converties en HT, somme = HT, avertissement dit, aucun appel IA', async () => {
    const sansTaux = (pages) => pages.map((p) => p.filter((r) => r !== '100,00 | 20,00 | 20,00'));
    const lu = await lire(sansTaux(FACTURE_TTC().map((p) => p.filter((r) => !/^TOTAL TVA|^Sarl/.test(r)).concat(['Sarl | Exemple | DENIER | au | capital | de | 100 | 000€ | TOTAL TVA: | 20,00']))));
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'denier', 'code']);
    assert.deepEqual(lu.lignes.map((l) => l.montant_ht), [30, 70]);
    assert.deepEqual(lu.lignes.map((l) => l.prix_unitaire_ht), [10, 35]);
    assert.equal(somme(lu.lignes), lu.scan.montant_ht);
    assert.ok(lu.scan.extraction.avertissements.includes('lignes_lues_en_ttc'));
    assert.ok(!lu.scan.extraction.avertissements.includes('somme_lignes_differente_ht'));
    const prouve = await lire(FACTURE_TTC());
    assert.deepEqual([prouve.lignes.map((l) => l.montant_ht), prouve.scan.extraction.avertissements, prouve.appels.length], [[30, 70], [], 0], 'conversion prouvée par la règle : mêmes montants, aucune alerte');
  });
  test('T1.2 le texte à l\'écran (chemin du moteur, sans la rangée du taux) : somme juste = vert avec « lignes imprimées en TTC sur le document, converties en HT » (22/12/2026) ; somme en écart = « montants de lignes lus en TTC, convertis en HT : à vérifier »', async () => {
    const lu = await lire(FACTURE_TTC().map((p) => p.filter((r) => r !== '100,00 | 20,00 | 20,00')));
    const k = controleLignes({ extraction: lu.scan.extraction, lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100 }, lu.lignes);
    assert.equal(k.etat, 'ok');
    assert.match(k.phrase, /^L’addition des lignes .* donne bien le total hors taxe.* \(règle propre au fournisseur ; lignes imprimées en TTC sur le document, converties en HT\)\.$/);
    const e = controleLignes({ extraction: lu.scan.extraction, lignes_etat: 'somme_ecart', montant_ht: 100, lignes_somme_ht: 98 }, lu.lignes);
    assert.equal(e.etat, 'alerte');
    assert.match(e.phrase, /montants de lignes lus en TTC, convertis en HT : à vérifier/);
    assert.doesNotMatch(e.phrase, /règle/i);
  });
  test('T1.3 le prix imprimé (prix catalogue) est ramené en HT comme le net : jamais un brut TTC à côté d\'un net HT ; références et désignations gardées', async () => {
    const lu = await lire(FACTURE_TTC());
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.designation]), [['ART1', 'Mélange exemple'], ['ART2', 'Produit exemple']]);
    assert.deepEqual(lu.scan.extraction.prix_catalogue, { 1: 10, 2: 35 });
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

describe('T4. Sondes de la relecture (B1, I1, I2, I3) : une facture HT normale n\'est jamais convertie', () => {
  const forme = (lignes, ht, ttc) => ({ scan: { montant_ht: ht, montant_ttc: ttc }, lignes });
  const l = (montant_ht, taux_tva = 20, designation = 'Article', prix = null) => ({ designation, quantite: 1, prix_unitaire_ht: prix, montant_ht, taux_tva });
  test('T4.1 S1 : la TVA rendue comme une ligne : aucune conversion, prix inchangés, somme différente dite (lecture IA de bout en bout)', async () => {
    const texte = 'Facture Exemple numero A1 total 120 EUR pour des tubes';
    const ia = { fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube', quantite: 10, prix_unitaire_ht: 10, total_ht: 100, taux_tva: 20 }, { designation: 'TVA 20 %', total_ht: 20, taux_tva: 20 }] };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte }) }, client: faux(ia, ia) });
    assert.deepEqual(lu.lignes.map((x) => [x.montant_ht, x.prix_unitaire_ht]), [[100, 10], [20, null]]);
    assert.deepEqual(lu.avertissements, ['somme_lignes_differente_ht']);
  });
  test('T4.2 S1e : même chose sur un avoir', () => {
    const f = forme([l(-100, 20, 'Tube'), l(-20, 20, 'TVA')], 100, 120);
    assert.equal(convertirLignesTtc(f), false);
    assert.deepEqual(f.lignes.map((x) => x.montant_ht), [-100, -20]);
  });
  test('T4.3 S1d : un frais hors du HT lu et un TTC qui contredit : rien n\'est converti', () => {
    const f = forme([l(100, 20, 'Tube'), l(20, 20, 'Port')], 100, 144);
    assert.equal(convertirLignesTtc(f), false);
  });
  test('T4.4 une désignation « TVA », « TTC » ou « total » interdit la conversion', () => {
    for (const mot of ['TVA 20 %', 'Total TTC', 'Sous-total']) assert.equal(convertirLignesTtc(forme([l(60, 20, 'Tube'), l(60, 20, mot)], 100, 120)), false, mot);
  });
  test('T4.5 S2b : taux 0 : jamais « converti »', () => {
    const f = forme(Array.from({ length: 10 }, () => l(10, 0)), 100.06, 120.07);
    assert.equal(convertirLignesTtc(f), false);
  });
  test('T4.6 S2 : l\'arrondi est absorbé par la plus grosse ligne, jamais par une petite', () => {
    const f = forme([...Array.from({ length: 16 }, () => l(12, 20, 'A')), l(0.5, 20, 'B')], 160.33, 192.4);
    assert.equal(convertirLignesTtc(f), true);
    assert.equal(f.lignes[16].montant_ht, 0.42);
  });
  test('T4.7 S1c, LIMITE CONNUE : lignes HT + remise de pied non lue égale à 16,67 % : convertie à tort (seul le texte « à vérifier » prévient)', () => {
    const f = forme([l(120, 20, 'Article')], 100, 120);
    assert.equal(convertirLignesTtc(f), true);
  });
  test('T4.8 I2 : le prix brut caché (remise lue par l\'IA) est ramené en HT avec la ligne', () => {
    const f = forme([l(60, 20, 'A', 12), l(60, 20, 'B', 12)], 100, 120);
    Object.defineProperty(f, 'releves', { value: { nbTableau: 2, extras: [{ brut: 24, bl: null }, { brut: null, bl: null }] }, enumerable: false });
    assert.equal(convertirLignesTtc(f), true);
    assert.deepEqual([f.releves.extras[0].brut, f.lignes[0].prix_unitaire_ht], [20, 10]);
  });
  test('T4.9 S3b : lecture par code sans ligne, IA fausse : seules les lignes viennent de l\'IA, totaux et date du code gardés', async () => {
    const sansLigneLue = FACTURE_TTC().map((p) => p.map((r) => r.replace('3,000 | 12,000 | 12,000 | 36,00', '3,000 | 99,000 | 12,000 | 36,00').replace('2,000 | 42,000 | 42,000 | 84,00', '2,000 | 99,000 | 42,000 | 84,00')));
    const ia = { numero: '900000001', date: '2026-03-03', total_ht: 90, total_tva: 18, total_ttc: 111, lignes: [{ designation: 'Mélange', quantite: 3, prix_unitaire_ht: 10, total_ht: 30, taux_tva: 20 }, { designation: 'Produit', quantite: 2, prix_unitaire_ht: 25, total_ht: 50, taux_tva: 20 }] };
    const lu = await lire(sansLigneLue, faux(ia, ia));
    assert.deepEqual([lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.date_facture, lu.lignes.length], [100, 20, 120, '2026-01-31', 2]);
    assert.ok(lu.scan.extraction.avertissements.includes('lecture_par_code_incomplete'));
    assert.ok(lu.scan.extraction.avertissements.includes('somme_lignes_differente_ht'));
  });
});
