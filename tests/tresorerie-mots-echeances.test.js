// Les mots du découpage en échéances : rien n'est payé, on ne dit jamais « payée en N fois ».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { resumeHistorique, phraseConfirmation, TEXTES_FENETRES } from '../js/modules/tresorerie/logique-fenetres.js';
import { motsHistorique } from '../js/modules/tresorerie/logique-historique.js';
import { ACTIONS_EN_CLAIR } from '../functions/src/base/tresorerie-excel.js';

const DEUX = [{ date_echeance: '2026-12-15' }, { date_echeance: '2027-01-15' }];
const decoupage = (action, sur = {}) => ({ action, avant: null, apres: DEUX, ...sur });
const depense = { nom: 'Société A', montant: 10000, montant_signe: -10000, nb_parts: 1 };
const recette = { ...depense, montant_signe: 10000 };
const saisie = { nombre: 2, parts: [{ date: '2026-12-15', montant: 5000 }, { date: '2027-01-15', montant: 5000 }] };
const phrase = (e, s) => phraseConfirmation(e, 'plusieurs', s)[1].map((m) => m.fort ?? m.barre ?? m).join('').replace(/\s/g, ' ');

describe('MOTS les mots du découpage en échéances', () => {
  test('MOTS-1 historique, dépense découpée : « À payer en 2 fois »', () => {
    assert.equal(resumeHistorique(decoupage('decouper'), false), 'À payer en 2 fois');
    assert.equal(motsHistorique(decoupage('decouper', { signe: -1 })).phrase, 'À payer en 2 fois');
  });
  test('MOTS-2 historique, recette découpée : « À encaisser en 2 fois »', () => {
    assert.equal(resumeHistorique(decoupage('decouper'), true), 'À encaisser en 2 fois');
    assert.equal(motsHistorique(decoupage('decouper', { signe: 1 })).phrase, 'À encaisser en 2 fois');
  });
  test('MOTS-3 historique, dépense redécoupée : « Reste à payer en 2 fois »', () => {
    assert.equal(resumeHistorique(decoupage('redecouper'), false), 'Reste à payer en 2 fois');
    assert.equal(motsHistorique(decoupage('redecouper', { signe: -1 })).phrase, 'Reste à payer en 2 fois');
  });
  test('MOTS-4 historique, recette redécoupée : « Reste à encaisser en 2 fois »', () => {
    assert.equal(resumeHistorique(decoupage('redecouper'), true), 'Reste à encaisser en 2 fois');
    assert.equal(motsHistorique(decoupage('redecouper', { signe: 1 })).phrase, 'Reste à encaisser en 2 fois');
  });
  test('MOTS-5 historique, sens inconnu ou parts non notées : « réparti en plusieurs échéances »', () => {
    assert.equal(resumeHistorique(decoupage('decouper')), 'Réparti en plusieurs échéances');
    assert.equal(resumeHistorique(decoupage('redecouper')), 'Reste réparti en plusieurs échéances');
    assert.equal(resumeHistorique(decoupage('decouper', { apres: null }), false), 'Réparti en plusieurs échéances');
  });
  test('MOTS-6 avant d’enregistrer, dépense : « à payer en 2 fois », puis « reste à payer »', () => {
    assert.match(phrase(depense, saisie), /^à payer en 2 fois : /);
    assert.match(phrase({ ...depense, nb_parts: 3 }, { ...saisie, reste: 6000 }), /^reste à payer : 60,00 €, en 2 fois : /);
    assert.match(phrase({ ...depense, nb_parts: 3 }, saisie), /^reste à payer en 2 fois : /);
  });
  test('MOTS-7 avant d’enregistrer, recette : « à encaisser en 2 fois », puis « reste à encaisser »', () => {
    assert.match(phrase(recette, saisie), /^à encaisser en 2 fois : /);
    assert.match(phrase({ ...recette, nb_parts: 3 }, { ...saisie, reste: 6000 }), /^reste à encaisser : 60,00 €, en 2 fois : /);
  });
  test('MOTS-8 le texte sur les parts : « Cette facture a plusieurs échéances »', () => {
    assert.match(TEXTES_FENETRES.partsDejaFaites, /^Cette facture a plusieurs échéances : .*Redécouper le reste/);
  });
  test('MOTS-9 le fichier Excel (sens non lu) : « réparti en plusieurs échéances »', () => {
    assert.equal(ACTIONS_EN_CLAIR.decouper, 'réparti en plusieurs échéances');
    assert.equal(ACTIONS_EN_CLAIR.redecouper, 'reste réparti en plusieurs échéances');
  });
});
