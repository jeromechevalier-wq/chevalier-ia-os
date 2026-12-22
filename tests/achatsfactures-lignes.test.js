// Tableau « Les lignes » d'une facture (07/12/2026) : colonnes utiles et bons de livraison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colonnesUtiles, lectureQuiColle, bonsDe, intertitres, titreBon, fraisImprime, FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

test('Remise seulement si une ligne en a une ; TVA seulement avec deux taux', () => {
  assert.deepEqual(colonnesUtiles([{ remise_pct: 0, taux_tva: 20 }, { remise_pct: null, taux_tva: '20' }]), { remise: false, tva: false, tauxUnique: 20 });
  assert.deepEqual(colonnesUtiles([{ remise_pct: 5, taux_tva: 20 }, { taux_tva: 10 }]), { remise: true, tva: true, tauxUnique: null });
  assert.deepEqual(colonnesUtiles([{ taux_tva: 20 }, { taux_tva: null }]), { remise: false, tva: false, tauxUnique: null });
});

test('bons : intertitres par position, le frais fixe final sous « Autres lignes », rien si les positions ne collent pas', () => {
  const bons = [{ type: 'BL', numero: '1', date: '2026-01-08', chantier: 'Essai', premiere_ligne: 1, derniere_ligne: 2 }, { type: 'AV', numero: '2', date: null, premiere_ligne: 3, derniere_ligne: 3 }];
  assert.equal(titreBon(bons[0]), 'BL n° 1 · 08/01 · Chantier : Essai');
  assert.deepEqual([...intertitres(bonsDe({ bons }, 4), 4)], [[1, ['BL n° 1 · 08/01 · Chantier : Essai']], [3, ['Retour n° 2']], [4, ['Autres lignes']]]);
  assert.deepEqual(bonsDe({ bons }, 2), []);
  assert.deepEqual(bonsDe({ bons: [...bons, { numero: '3', premiere_ligne: 5, derniere_ligne: 4 }] }, 4), bons);
});

test('S8 titre d’un bon : « Réf : » quand le bon le dit (texte lu qui n’est pas toujours un chantier), « Chantier : » sinon', () => {
  const b = { type: 'BL', numero: 'BLX1', date: '2026-02-27', chantier: 'TEXTE ESSAI', premiere_ligne: 1, derniere_ligne: 1 };
  assert.equal(titreBon({ ...b, libelle_chantier: 'Réf' }), 'BL n° BLX1 · 27/02 · Réf : TEXTE ESSAI');
  assert.equal(titreBon(b), 'BL n° BLX1 · 27/02 · Chantier : TEXTE ESSAI');
  assert.equal(titreBon({ ...b, chantier: null, libelle_chantier: 'Réf' }), 'BL n° BLX1 · 27/02');
  assert.equal(titreBon({ ...b, libelle_chantier: '<b>x</b>' }), 'BL n° BLX1 · 27/02 · Chantier : TEXTE ESSAI', 'un libellé étrange n’est jamais affiché');
});

test('bons et prix imprimés seulement si les lignes enregistrées sont celles de la lecture', () => {
  const lu = { lignes_lues: [10, -2.5] };
  const lignes = [{ position: 1, montant_ht: '10.00' }, { position: 2, montant_ht: -2.5 }];
  assert.equal(lectureQuiColle(lu, lignes), lu);
  assert.equal(lectureQuiColle(lu, [lignes[0]]), null);
  assert.equal(lectureQuiColle(lu, [lignes[0], { position: 2, montant_ht: 3 }]), null);
  assert.equal(lectureQuiColle({}, lignes), null);
});

test('la liste de l’écran dit les mêmes fournisseurs que les règles de lecture par code', () => {
  const regles = REGLES_FOURNISSEURS.filter((r) => r.lire || r.lireBonsFacturX);
  assert.deepEqual([...FOURNISSEURS_AVEC_BONS.regles], regles.map((r) => r.id));
  assert.deepEqual([...FOURNISSEURS_AVEC_BONS.mots], regles.flatMap((r) => [...r.motsNom]));
});

test('U12 livraison sans numéro imprimé (type LIV) : « Livraison du jj/mm · Lieu : … », jamais le numéro fabriqué ; BL et retours inchangés', () => {
  const liv = { type: 'LIV', numero: '05/08 - LIEU EXEMPLE', date: '2026-08-05', commande: null, chantier: 'LIEU EXEMPLE', libelle_chantier: 'Lieu', premiere_ligne: 1, derniere_ligne: 2 };
  assert.equal(titreBon(liv), 'Livraison du 05/08 · Lieu : LIEU EXEMPLE');
  assert.equal(titreBon({ ...liv, chantier: null }), 'Livraison du 05/08');
  assert.equal(titreBon({ ...liv, date: null }), 'Livraison · Lieu : LIEU EXEMPLE');
  assert.equal(titreBon({ ...liv, type: 'BL' }), 'BL n° 05/08 - LIEU EXEMPLE · 05/08 · Lieu : LIEU EXEMPLE');
  assert.equal(titreBon({ ...liv, type: 'AV', chantier: null }), 'Retour n° 05/08 - LIEU EXEMPLE · 05/08');
  assert.deepEqual([...intertitres(bonsDe({ bons: [liv] }, 3), 3)], [[1, ['Livraison du 05/08 · Lieu : LIEU EXEMPLE']], [3, ['Autres lignes']]]);
});

test('U8 quantité et prix imprimés d’une ligne hors articles (`frais_imprimes`) ; absents ou illisibles : null', () => {
  assert.deepEqual(fraisImprime({ frais_imprimes: { 3: { quantite: 4, prix_unitaire_ht: 2 } } }, 3), { quantite: 4, prix_unitaire_ht: 2 });
  assert.equal(fraisImprime({ frais_imprimes: { 3: { quantite: 4, prix_unitaire_ht: 2 } } }, 2), null);
  assert.equal(fraisImprime({}, 1), null);
  assert.equal(fraisImprime(null, 1), null);
  assert.equal(fraisImprime({ frais_imprimes: { 1: { quantite: '4', prix_unitaire_ht: 'x' } } }, 1), null);
});
