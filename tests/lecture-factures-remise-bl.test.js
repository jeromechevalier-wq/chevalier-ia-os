// L4 (prix net et remise) et L8 (bons de livraison en tête de bloc), lecture de tout le monde. Aucun appel réseau ; tout est inventé (« Exemple SA », faux numéros, faux montants).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { enteteDeBon, bonsDesLignes, blDeLIa } from '../functions/src/base/lecture-factures/bons-livraison.js';
import { controleLignes } from '../js/modules/achatsfactures/controles.js';
import { lectureQuiColle, bonsDe } from '../js/modules/achatsfactures/lignes-facture.js';

const BASE = Object.freeze({ fournisseur: 'Exemple SA', numero: 'F1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120 });
const ligne = (o) => mettreEnForme({ ...BASE, lignes: [{ designation: 'Tube (inventé)', taux_tva: 20, ...o }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const lire = (rangees, client) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });

describe('L4. Prix net et remise', () => {
  test('L4.1 brut + remise 10 % : le net est recalculé et rangé, le brut imprimé gardé, aucune alerte', () => {
    const f = ligne({ quantite: 10, prix_unitaire_ht: 20, remise_pct: 10, total_ht: 180 });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct, f.remiseAVerifier], [18, 10, undefined]);
    assert.deepEqual(f.releves.extras[0].brut, 20);
  });
  test('L4.2 brut donné à part (prix_brut_ht) + remise 38 % : net = brut × (1 − remise) au centime', () => {
    const f = ligne({ quantite: 3, prix_brut_ht: 50, remise_pct: 38, prix_unitaire_ht: 50, total_ht: 93 });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct, f.remiseAVerifier], [31, 38, undefined]);
  });
  test('L4.3 le net est déjà rangé : la remise n\'est pas appliquée deux fois', () => {
    const f = ligne({ quantite: 10, prix_brut_ht: 20, remise_pct: 10, prix_unitaire_ht: 18, total_ht: 180 });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct, f.remiseAVerifier, f.releves.extras[0].brut], [18, 10, undefined, 20]);
  });
  test('L4.4 incohérence persistante : remise écartée, prix gardé tel que lu, avertissement « remise_a_verifier »', async () => {
    const f = ligne({ quantite: 1, prix_unitaire_ht: 100, remise_pct: 30, total_ht: 80 });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct, f.remiseAVerifier], [100, null, true]);
    const c = faux({ ...BASE, total_ht: 80, total_tva: 16, total_ttc: 96, lignes: [{ designation: 'Tube', quantite: 1, prix_unitaire_ht: 100, remise_pct: 30, total_ht: 80, taux_tva: 20 }] });
    const lu = await lire([['Facture Exemple F1 total 96 EUR pour des tubes']], c);
    assert.ok(lu.avertissements.includes('remise_a_verifier'));
  });
  test('L4.5 remise non lue mais total plus bas que quantité × prix : signalée à vérifier, jamais corrigée en silence', () => {
    const f = ligne({ quantite: 2, prix_unitaire_ht: 50, total_ht: 62 });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct, f.remiseAVerifier], [50, null, true]);
    assert.equal(ligne({ quantite: 2, prix_unitaire_ht: 50, total_ht: 100 }).remiseAVerifier, undefined);
  });
  test('L4.6 de bout en bout : le prix brut est rangé par position (« Prix un. ») avec lignes_lues, l\'écran le retrouve', async () => {
    const c = faux({ ...BASE, total_ht: 180, total_tva: 36, total_ttc: 216, lignes: [{ designation: 'Tube', quantite: 10, prix_brut_ht: 20, remise_pct: 10, prix_unitaire_ht: 20, total_ht: 180, taux_tva: 20 }] });
    const lu = await lire([['Facture Exemple F1 total 216 EUR pour des tubes']], c);
    assert.deepEqual([lu.lignes[0].prix_unitaire_ht, lu.scan.extraction.prix_catalogue, lu.scan.extraction.lignes_lues], [18, { 1: 20 }, [180]]);
    assert.ok(!lu.avertissements.includes('remise_a_verifier'));
  });
  test('L4.7 tolérance de l\'écran : prix net imprimé arrondi (1,99 € − 33 % = 1,33 €, 100 pièces, total 133,00 €) : aucune fausse alerte', () => {
    const f = ligne({ quantite: 100, prix_unitaire_ht: 1.99, remise_pct: 33, total_ht: 133 });
    assert.deepEqual([f.lignes[0].remise_pct, f.remiseAVerifier], [33, undefined]);
    assert.ok(f.lignes[0].prix_unitaire_ht < 1.99, 'le net est rangé, pas le brut');
    assert.equal(ligne({ quantite: 1250, prix_unitaire_ht: 0.37, total_ht: 458 }).remiseAVerifier, undefined, 'prix imprimé arrondi, pas de remise');
    assert.equal(ligne({ quantite: -2, prix_unitaire_ht: 10, remise_pct: 10, total_ht: 18 }).remiseAVerifier, undefined, 'signes ignorés (retour)');
  });
  // La protection d'une remise corrigée à la main n'est pas dans ce fichier : elle est dans la base (migration 075 : la vue montre la valeur corrigée, remplacer_lignes_facture refuse de remplacer une ligne corrigée).
  test('L4.8 règle propre à un fournisseur (parCode) : rien n\'est touché', () => {
    const f = mettreEnForme({ ...BASE, lignes: [{ designation: 'Tube', quantite: 1, prix_unitaire_ht: 100, remise_pct: 30, total_ht: 70, taux_tva: 20 }] }, { parCode: true });
    assert.deepEqual([f.lignes[0].prix_unitaire_ht, f.lignes[0].remise_pct], [100, 30]);
  });
  test('L4.9 le contrôle « Lignes » dit « remise à vérifier » quand l\'extraction le signale', () => {
    const c = controleLignes({ lignes_etat: 'lues', montant_ht: 80, lignes_somme_ht: 80, extraction: { avertissements: ['remise_a_verifier'] } }, [{}]);
    assert.ok(c.phrase.includes('remise à vérifier') && c.etat === 'alerte');
  });
});

const BLOCS = [[
  'Exemple SA', 'Facture F1 du 15/11/2026',
  'BL n° 100201 du 03/11/2026',
  'T1 | Tube cuivre exemple | 2,00 | 10,00 | 20,00',
  'T2 | Raccord exemple | 1,00 | 5,00 | 5,00',
  'Bon de livraison 100202 du 07/11/2026',
  'T3 | Collier exemple | 4,00 | 2,00 | 8,00',
  'TOTAL HT | 33,00',
]];
const LIGNES = [
  { reference: 'T1', designation: 'Tube cuivre exemple', quantite: 2, prix_unitaire_ht: 10, total_ht: 20, taux_tva: 20 },
  { reference: 'T2', designation: 'Raccord exemple', quantite: 1, prix_unitaire_ht: 5, total_ht: 5, taux_tva: 20 },
  { reference: 'T3', designation: 'Collier exemple', quantite: 4, prix_unitaire_ht: 2, total_ht: 8, taux_tva: 20 },
];
const REP = { ...BASE, total_ht: 33, total_tva: 6.6, total_ttc: 39.6, lignes: LIGNES };

describe('L8. Bons de livraison en tête de bloc', () => {
  test('L8.1 les en-têtes : « BL n° », « Bon de livraison », « Votre livraison n° » ; pas « Conditions de livraison »', () => {
    assert.deepEqual(enteteDeBon('BL n° 100201 du 03/11/2026'), { numero: '100201', date: '2026-11-03', ambigu: false });
    assert.equal(enteteDeBon('B.L | N° | 0BD00001 | DU | 08/01/26').numero, '0BD00001');
    assert.equal(enteteDeBon('Bon de livraison 100202').numero, '100202');
    assert.equal(enteteDeBon('Votre livraison n° 77/2026 du 01/02/2026').numero, '77/2026');
    assert.equal(enteteDeBon('Conditions de livraison : 30 jours'), null);
    assert.equal(enteteDeBon('Livraison franco'), null);
  });
  test('L8.2 deux blocs : chaque ligne reçoit le BL de son bloc (bons par position, date incluse)', async () => {
    const c = faux(REP);
    const lu = await lire(BLOCS, c);
    assert.equal(c.vus.length, 1, 'aucun appel de plus');
    assert.deepEqual(lu.scan.extraction.bons, [
      { type: 'BL', numero: '100201', date: '2026-11-03', commande: null, chantier: null, premiere_ligne: 1, derniere_ligne: 2 },
      { type: 'BL', numero: '100202', date: '2026-11-07', commande: null, chantier: null, premiere_ligne: 3, derniere_ligne: 3 }]);
    assert.deepEqual(lu.scan.extraction.lignes_lues, [20, 5, 8]);
    assert.equal(bonsDe(lectureQuiColle(lu.scan.extraction, lu.lignes.map((l, i) => ({ ...l, position: i + 1 }))), 3).length, 2);
  });
  test('L8.3 aucun BL cité : pas de bons, pas d\'avertissement', async () => {
    const lu = await lire([BLOCS[0].filter((r) => !/BL n°|Bon de livraison/.test(r))], faux(REP));
    assert.deepEqual([lu.scan.extraction.bons, lu.avertissements.filter((a) => a.startsWith('bl_'))], [undefined, []]);
  });
  test('L8.4 numéro ambigu : pas de BL pour ces lignes, avertissement « bl_ambigu »', async () => {
    const rangs = [BLOCS[0].map((r) => (/^Bon de livraison/.test(r) ? 'Bon de livraison 100202 et 100203' : r))];
    const lu = await lire(rangs, faux(REP));
    assert.ok(lu.avertissements.includes('bl_ambigu'));
    assert.equal(lu.scan.extraction.bons.at(-1).derniere_ligne, 2, 'la 3e ligne n\'a pas de BL');
    assert.equal(enteteDeBon('BL n° 100201 100202').ambigu, true);
  });
  test('L8.5 le BL donné par l\'IA prime quand le texte est ambigu ; un BL absent du texte, le numéro de facture ou « null » sont refusés', async () => {
    const rangs = [BLOCS[0].map((r) => (/^Bon de livraison/.test(r) ? 'Bon de livraison 100202 et 100203' : r))];
    const rep = { ...REP, lignes: LIGNES.map((l, i) => (i === 2 ? { ...l, bon_livraison: 'BL n° 100202' } : l)) };
    const lu = await lire(rangs, faux(rep));
    assert.deepEqual(lu.scan.extraction.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['100201', 1, 2], ['100202', 3, 3]]);
    for (const faux_bl of ['IA-9', 'F1', 'null', '-', '']) {
      const r = bonsDesLignes({ lignes: LIGNES, blIa: [null, null, faux_bl], rangs: BLOCS[0], nb: 3, numeroFacture: 'F1' });
      assert.deepEqual(r.bons.map((b) => b.numero), ['100201', '100202'], `« ${faux_bl} » refusé`);
    }
  });
  test('L8.5b l\'IA contredit le texte : aucun BL rangé, « bl_a_verifier »', () => {
    const r = bonsDesLignes({ lignes: LIGNES, blIa: [null, null, '100201'], rangs: BLOCS[0], nb: 3 });
    assert.deepEqual([r.bons, r.avertissements], [[], ['bl_a_verifier']]);
  });
  test('L8.6 sans texte à lire (scan) : seuls les BL donnés par l\'IA servent', () => {
    const r = bonsDesLignes({ lignes: LIGNES, blIa: ['A100', 'A100', null], rangs: [], nb: 3 });
    assert.deepEqual(r.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['A100', 1, 2]]);
  });
  test('L8.7 ligne introuvable dans le texte : au milieu, aucun BL (pas de décalage) ; à la fin, les BL des lignes trouvées', () => {
    const milieu = bonsDesLignes({ lignes: LIGNES, rangs: BLOCS[0].filter((r) => !/^T2/.test(r)), nb: 3 });
    assert.deepEqual([milieu.bons, milieu.avertissements], [[], ['bl_a_verifier']]);
    const fin = bonsDesLignes({ lignes: LIGNES, rangs: BLOCS[0].filter((r) => !/^T3/.test(r)), nb: 3 });
    assert.deepEqual([fin.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), fin.avertissements], [[['100201', 1, 2]], ['bl_a_verifier']]);
  });
  test('L8.8 les frais de pied de facture ne comptent pas dans les blocs', async () => {
    const lu = await lire(BLOCS, faux({ ...REP, total_ht: 38, total_tva: 7.6, total_ttc: 45.6, frais_pied: [{ designation: 'Frais de transport', total_ht: 5, taux_tva: 20 }] }));
    assert.equal(lu.lignes.length, 4);
    assert.equal(lu.scan.extraction.bons.at(-1).derniere_ligne, 3);
    assert.ok(!lu.avertissements.includes('bl_a_verifier'));
  });
  test('L8.9 le contrôle « Lignes » parle des BL à vérifier', () => {
    const c = controleLignes({ lignes_etat: 'lues', montant_ht: 33, lignes_somme_ht: 33, extraction: { avertissements: ['bl_ambigu', 'bl_a_verifier'] } }, [{}]);
    assert.ok(c.phrase.includes('BL ambigu') && c.phrase.includes('BL à vérifier'));
  });
  test('L8.10 B1 : BL cité en PIED de bloc : aucun BL rangé, « bl_a_verifier » (pas de décalage d\'un BL)', () => {
    const rangs = ['T1 | Tube cuivre exemple | 2,00 | 10,00 | 20,00', 'Bon de livraison 1001', 'T2 | Raccord exemple | 1,00 | 5,00 | 5,00', 'T3 | Collier exemple | 4,00 | 2,00 | 8,00', 'Bon de livraison 1002', 'TOTAL HT | 33,00'];
    const r = bonsDesLignes({ lignes: LIGNES, rangs, nb: 3 });
    assert.deepEqual([r.bons, r.avertissements], [[], ['bl_a_verifier']]);
  });
  test('L8.11 B2 : une ligne n\'est retrouvée que par sa référence en première cellule ET son montant (ou sa quantité) ; ni début de désignation, ni référence égale à un prix', () => {
    const rangs = ['BL n° 1001', 'T1 | Tube 14 | 1,00 | 5,00 | 5,00', 'BL n° 1002', '0250 | Autre | 250,00 | 250,00 | 62500,00'];
    const l = [{ reference_fournisseur: '250', designation: 'Autre', quantite: 250, montant_ht: 62500 }];
    assert.deepEqual(bonsDesLignes({ lignes: l, rangs, nb: 1 }).bons, [], '« 250 » n\'est pas « 0250 » : introuvable');
    const l2 = [{ reference_fournisseur: null, designation: 'Tube cu. 14', quantite: 1, montant_ht: 5 }];
    assert.deepEqual(bonsDesLignes({ lignes: l2, rangs: ['BL n° 1001', 'Tube cuivre 14x1 barre | 1,00 | 5,00 | 5,00'], nb: 1 }).bons, [], 'début de désignation ambigu : refusé');
    const l3 = [{ reference_fournisseur: 'T1', designation: 'x', quantite: 7, montant_ht: 99 }];
    assert.deepEqual(bonsDesLignes({ lignes: l3, rangs: ['BL n° 1001', 'T1 | Tube | 1,00 | 5,00 | 5,00'], nb: 1 }).bons, [], 'montant absent de la rangée : refusé');
  });
  test('L8.12 I1 : « BL 200 parpaing creux | 10 | … » est une ligne, pas un en-tête ; « BL | Réf | Désignation » et « Bon de livraison signé » n\'ont pas de numéro', () => {
    assert.equal(enteteDeBon('BL 200 parpaing creux | 10 | 5,00 | 50,00'), null);
    assert.equal(enteteDeBon('BL 200 parpaing').numero, null);
    assert.equal(enteteDeBon('BL 100201').numero, '100201');
    assert.equal(enteteDeBon('BL | Réf | Désignation').numero, null);
    assert.equal(enteteDeBon('Bon de livraison signé faisant foi').numero, null);
  });
  test('L8.13 I4 : sans aucun en-tête AVEC numéro, une ligne introuvable ne lève pas d\'avertissement', () => {
    const r = bonsDesLignes({ lignes: LIGNES, rangs: ['BL | Réf | Désignation', 'Bon de livraison signé faisant foi'], nb: 3 });
    assert.deepEqual([r.bons, r.avertissements], [[], []]);
  });
  test('L8.14 I2 : nettoyage du BL de l\'IA', () => {
    assert.deepEqual(['BL n° 100201', 'Bon de livraison : 77/2026', 'null', '-', '', null, 'ab'].map(blDeLIa), ['100201', '77/2026', null, null, null, null, null]);
  });
  test('L8.15 I6 : « Total page » / « Total à reporter » ne ferment pas le bloc ; le total HT le ferme', () => {
    const rangs = ['BL n° 1001', 'T1 | Tube cuivre exemple | 2,00 | 10,00 | 20,00', 'Total à reporter | 20,00', 'Total page | 20,00', 'T2 | Raccord exemple | 1,00 | 5,00 | 5,00', 'T3 | Collier exemple | 4,00 | 2,00 | 8,00', 'TOTAL HT | 33,00'];
    const r = bonsDesLignes({ lignes: LIGNES, rangs, nb: 3 });
    assert.deepEqual(r.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['1001', 1, 3]]);
  });
  test('L8.16 D8 : « 100201/100202 » est ambigu, « 77/2026 » ne l\'est pas', () => {
    assert.equal(enteteDeBon('BL n° 100201/100202').ambigu, true);
    assert.equal(enteteDeBon('Votre livraison n° 77/2026').ambigu, false);
  });
  test('L4.10 I5 : une ligne sans remise porte son prix dans « Prix un. HT » dès qu\'une autre ligne a un brut', async () => {
    const c = faux({ ...BASE, total_ht: 195, total_tva: 39, total_ttc: 234, lignes: [{ designation: 'Tube', quantite: 10, prix_brut_ht: 20, remise_pct: 10, prix_unitaire_ht: 20, total_ht: 180, taux_tva: 20 }, { designation: 'Collier', quantite: 3, prix_unitaire_ht: 5, total_ht: 15, taux_tva: 20 }] });
    const lu = await lire([['Facture Exemple F1 total 234 EUR pour des tubes']], c);
    assert.deepEqual(lu.scan.extraction.prix_catalogue, { 1: 20, 2: 5 });
  });
});
