// 23/12/2026 : les mots de « Nos contrôles » (total de la facture, lignes lues). Données INVENTÉES. Ordinateur : voir aussi MC-1 et MC-2 (tests/e2e/achatsfactures-points-acquittes.spec.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { controleTotaux, controleLignes, constatDe, appliquerAcquittements, pointsAffiches, alertesAffichees, phraseHorsEcran } from '../js/modules/achatsfactures/controles.js';
import { constatLisible } from '../js/modules/achatsfactures/logique-historique.js';

const eu = (s) => s.replace(/\u202f|\u00a0/g, ' ');
const lignes = [{ position: 1, montant_ht: 90 }];
const fausse = (somme, ht = 100, extraction = null) => controleLignes({ lignes_etat: 'somme_ecart', lignes_somme_ht: somme, montant_ht: ht, extraction }, lignes);
const total = (ttc) => controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: ttc });

test('MC-3 mots validés le 23/12/2026 : total juste, lignes en écart, lignes justes', () => {
  assert.deepEqual([total(120).titre, eu(total(120).phrase)], ['Les montants écrits en bas de la facture sont cohérents', 'Total hors taxe 100,00 € + TVA 20,00 € = total à payer 120,00 €.']);
  assert.deepEqual([fausse(90).titre, eu(fausse(90).phrase)], ['L’IA n’a sans doute pas lu toute la facture', 'L’IA a recopié les lignes de la facture. Quand on les additionne, on trouve 90,00 €. En bas de la facture, le total hors taxe écrit est 100,00 €. Il y a 10,00 € de différence : l’IA a oublié ou mal lu des lignes, ou la facture contient une erreur. Compare avec le PDF à gauche.']);
  const j = controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100 }, lignes);
  assert.deepEqual([j.titre, eu(j.phrase)], ['L’IA a lu toute la facture', 'L’addition des lignes qu’elle a recopiées donne bien le total hors taxe écrit en bas : 100,00 €.']);
});

test('MC-3b les autres cas restent vrais : trop de lignes, total faux, avoir, tolérance, signe contraire', () => {
  assert.equal(fausse(110).titre, 'L’IA a sans doute mal lu la facture');
  assert.match(eu(fausse(110).phrase), /on trouve 110,00 €.*10,00 € de différence : l’IA a mal lu des lignes ou en a compté en trop, ou la facture/);
  assert.doesNotMatch(fausse(110).phrase, /oublié/);
  assert.equal(total(130).titre, 'Les montants écrits en bas de la facture ne sont pas cohérents');
  assert.equal(eu(total(130).phrase), 'Total hors taxe 100,00 € + TVA 20,00 € = 120,00 €, mais le total à payer écrit est 130,00 €. Il y a 10,00 € de différence : l’IA a mal lu un montant, ou la facture contient une erreur. Compare avec le PDF à gauche.');
  assert.match(eu(total(120.02).phrase), /= total à payer 120,02 €, à 2 centimes près\.$/);
  const avoir = controleTotaux({ montant_ht: -100, montant_tva: -20, montant_ttc: -120 }, true);
  assert.deepEqual([avoir.titre, eu(avoir.phrase)], ['Les montants écrits en bas de l’avoir sont cohérents', 'Total hors taxe 100,00 € + TVA 20,00 € = total de l’avoir 120,00 €.']);
  assert.equal(controleLignes({ type_document: 'avoir', lignes_etat: 'lues', lignes_somme_ht: -100, montant_ht: 100 }, lignes).titre, 'L’IA a lu tout l’avoir');
  assert.doesNotMatch(eu(fausse(-100).phrase), /0,00 € de différence|oublié/);
});

test('MC-3c montant hors du total hors taxe : les deux phrases le disent', () => {
  const x = { montant_ht: 100, montant_tva: 20, montant_ttc: 125, hors_total_ht: { montant: 5 } };
  assert.equal(eu(controleTotaux(x).phrase), 'Total hors taxe 100,00 € + TVA 20,00 € + 5,00 € comptés à part (hors du total hors taxe) = total à payer 125,00 €.');
});

test('MC-3d corrigée à la main : jamais « l’IA a recopié » ni « écrit en bas »', () => {
  for (const [f, l] of [[{ montant_ht: 100 }, [{ position: 1, champs_corriges: ['ligne_montant_ht'] }]], [{ montant_ht: 100 }, [{ position: 1, ajoutee_a_la_main: true }]], [{ montant_ht: 100, extraction: { montant_ht: 95 } }, lignes]]) {
    for (const [etat, somme] of [['lues', 100], ['somme_ecart', 90], ['somme_ecart', 110]]) {
      const c = controleLignes({ ...f, lignes_etat: etat, lignes_somme_ht: somme }, l);
      assert.doesNotMatch(`${c.titre} ${c.phrase}`, /IA|écrit en bas/);
      assert.match(c.phrase, /corrections à la main comprises/);
    }
  }
  const t = controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: 130 }, false, null, true);
  assert.equal(t.titre, 'Les montants lus par l’IA, avant la correction à la main, ne sont pas cohérents');
});

test('MC-3e addition juste mais un avertissement : le titre ne dit pas « L’IA a lu toute la facture » ; la liste cite le nom court et tient dans 300 caractères', () => {
  const c = controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100, extraction: { avertissements: ['remise_a_verifier'] } }, lignes);
  assert.deepEqual([c.titre, c.etat], ['Des lignes sont à vérifier', 'alerte']);
  assert.deepEqual(pointsAffiches([c]).map((p) => p.message), ['Lignes de la facture : remise à vérifier : comparer avec le PDF']);
  assert.equal(eu(constatDe(c).constat), '1 ligne = total HT ; remise à vérifier : comparer avec le PDF', 'le constat d’avant');
  assert.equal(eu(alertesAffichees([fausse(90)])[0].message), 'Lignes de la facture : leur addition donne 90,00 €, mais le total hors taxe est 100,00 € (10,00 € de différence)');
  assert.equal(eu(alertesAffichees([total(130)])[0].message), 'Total de la facture : hors taxe + TVA donnent 120,00 €, mais le total à payer écrit est 130,00 € (10,00 € de différence)');
  assert.match(phraseHorsEcran(fausse(90).phrase), /Compare avec le PDF\.$/);
});

test('MC-4 un point acquitté AVANT ces mots le reste : le constat comparé à la base garde l’ancienne phrase, avertissements compris', () => {
  const cas = [
    [total(130), '100,00 € + 20,00 € ≠ 130,00 € (écart 10,00 €)'],
    [fausse(90), 'Somme des lignes ≠ total HT (écart 10,00 €) · somme des lignes 90,00 € ; total HT 100,00 €'],
    [fausse(90, 100, { avertissements: ['remise_a_verifier'] }), 'Somme des lignes ≠ total HT (écart 10,00 €) ; remise à vérifier : comparer avec le PDF · somme des lignes 90,00 € ; total HT 100,00 €'],
  ];
  for (const [c, ancien] of cas) {
    assert.equal(eu(constatDe(c).constat), ancien);
    const [apres] = appliquerAcquittements([c], [{ controle: c.id, ...constatDe(c), constat: ancien, cree_le: '2026-12-20T09:00:00Z' }]);
    assert.equal(apres.etat, 'ok', ancien);
    assert.doesNotMatch(apres.phrase, /≠|écart/);
  }
});

test('MC-5 l’historique montre un constat rangé sans « ≠ » ni « écart » ; les autres constats ne changent pas', () => {
  assert.equal(constatLisible('Somme des lignes ≠ total HT (écart 10,00 €) · somme des lignes 90,00 € ; total HT 100,00 €'), 'L’addition des lignes ne donne pas le total hors taxe (10,00 € de différence) · somme des lignes 90,00 € ; total HT 100,00 €');
  assert.equal(constatLisible('100,00 € + 20,00 € ≠ 130,00 € (écart 10,00 €)'), '100,00 € + 20,00 € ne donnent pas 130,00 € (10,00 € de différence)');
  assert.equal(constatLisible('Nom concordant'), 'Nom concordant');
});

test('MC-6 dans controles.js, « ≠ » ne reste que dans `phraseConstat` (jamais montré) et les commentaires', () => {
  const code = readFileSync(new URL('../js/modules/achatsfactures/controles.js', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('≠') && !/^\s*(\/\/|\*|\/\*)/.test(l));
  assert.equal(code.length, 2);
  for (const l of code) assert.match(l, /phraseConstat: `[^`]*≠/);
});

test('B4 (essais du 25/12) : facture lue sans IA (code, Factur-X, relue par le code) : « Nos contrôles » ne parle pas de l’IA', () => {
  const sans = [{ lecture: 'code' }, { lecture: 'xml' }, { lecture: 'ia', relecture: { lignes_remplacees: { avant: 1, apres: 1 } } }];
  for (const extraction of sans) {
    const j = controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100, extraction }, lignes);
    assert.deepEqual([j.titre, eu(j.phrase)], ['Toute la facture est lue', 'L’addition des lignes lues donne bien le total hors taxe écrit en bas : 100,00 €.']);
    for (const c of [fausse(90, 100, extraction), fausse(110, 100, extraction), controleTotaux({ ...extraction, montant_ht: 100, montant_tva: 20, montant_ttc: 130 })]) assert.doesNotMatch(`${c.titre} ${c.phrase}`, /l’IA/i);
  }
  assert.equal(controleLignes({ lignes_etat: 'lues', lignes_somme_ht: 100, montant_ht: 100, extraction: { lecture: 'ia' } }, lignes).titre, 'L’IA a lu toute la facture');
});
