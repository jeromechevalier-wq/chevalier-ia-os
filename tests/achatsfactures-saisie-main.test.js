// « Je la saisis à la main » (facture sans PDF) : la logique pure de la fenêtre. Données inventées. Chaque titre commence par son critère (C7, C9, C10, C12, C14, C15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../js/modules/achatsfactures/saisie-main-logique.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const BASE = { fournisseurId: 'fo1', date: '2027-01-15', ttc: '12 000,00 €', ht: '', chantierId: null, agenceId: null, agenceObligatoire: false };

test('SM-C7 sans chantier : complet sans HT, et aucune clé montant_ht, chantier_id ni agence_id', () => {
  assert.equal(L.examinerSaisie(BASE).complet, true);
  assert.deepEqual(L.corpsSaisie(BASE), { fournisseur_id: 'fo1', date_facture: '2027-01-15', montant_ttc: 12000 });
});

test('SM-C10 le corps : les montants en nombres, la date en AAAA-MM-JJ, les clés facultatives remplies', () => {
  assert.deepEqual(L.corpsSaisie({ ...BASE, ht: '10000.5', chantierId: 'c1', agenceId: 'ag1' }), { fournisseur_id: 'fo1', date_facture: '2027-01-15', montant_ttc: 12000, montant_ht: 10000.5, chantier_id: 'c1', agence_id: 'ag1' });
});

test('SM-C8 chantier choisi et HT vide : pas complet', () => {
  const e = L.examinerSaisie({ ...BASE, chantierId: 'c1' });
  assert.equal(e.htManquant, true);
  assert.equal(e.complet, false);
});

test('SM-C9 chaque refus des montants, et les cases obligatoires', () => {
  for (const ttc of ['0', '-100', '100,005', 'abc', '1e9', '10000000000']) {
    const e = L.examinerSaisie({ ...BASE, ttc });
    assert.equal(e.erreurs.ttc, L.PHRASES_SERVEUR.montant_invalide, ttc);
    assert.equal(e.complet, false);
  }
  assert.equal(L.examinerSaisie({ ...BASE, ttc: '' }).complet, false);
  for (const ht of ['-1', '100,001', 'x']) assert.equal(L.examinerSaisie({ ...BASE, ht }).erreurs.ht, L.PHRASES_SERVEUR.montant_ht_invalide, ht);
  assert.equal(L.examinerSaisie({ ...BASE, ht: '12000,01' }).erreurs.ht, L.PHRASES_SERVEUR.montant_ht_superieur_ttc);
  assert.equal(L.examinerSaisie({ ...BASE, ht: '0' }).complet, true);
  for (const v of [{ fournisseurId: null }, { date: '' }, { agenceObligatoire: true }]) assert.equal(L.examinerSaisie({ ...BASE, ...v }).complet, false);
});

test('SM-C9 un point de milliers (« 1.500 ») n’est jamais lu 1,50 € : plus de deux chiffres après la virgule, refusé', () => {
  for (const texte of ['1.500', '1.000', '12.000', '1,500', '12 000.000 €']) {
    assert.deepEqual(L.lireMontant(texte), { illisible: true }, texte);
    assert.equal(L.montantAffiche(texte), texte, `${texte} reste tel que tapé`);
    assert.equal(L.examinerSaisie({ ...BASE, ttc: texte }).erreurs.ttc, L.PHRASES_SERVEUR.montant_invalide, texte);
    assert.equal(L.examinerSaisie({ ...BASE, ht: texte }).erreurs.ht, L.PHRASES_SERVEUR.montant_ht_invalide, texte);
    assert.equal(L.montantCalcule('ttc', texte), '', texte);
  }
  for (const [texte, nombre] of [['1500', 1500], ['1500.5', 1500.5], ['1 500,00 €', 1500], ['0,05', 0.05]]) assert.deepEqual(L.lireMontant(texte), { nombre }, texte);
});

test('SM-C9 montant affiché à la française en quittant la case', () => {
  assert.equal(L.montantAffiche('12000').replace(/\s/g, ' '), '12 000,00 €');
  assert.equal(L.montantAffiche('abc'), 'abc');
});

test('SM-C12 les cinq messages de fin, et le mode test', () => {
  assert.equal(L.messageSaisie({ compte: true }), L.MESSAGE_COMPTE);
  assert.equal(L.messageSaisie({ compte: true }, { chantier: true }), L.MESSAGE_COMPTE_CHANTIER);
  assert.equal(L.messageSaisie({ compte: false, message: 'Choisis son agence.' }), `${L.MESSAGE_PAS_ENCORE} Choisis son agence.`);
  assert.equal(L.messageSaisie({ ok: true }), L.MESSAGE_ENREGISTREE);
  assert.equal(L.messageSaisie({ compte: true, avertissements: ['doublon_probable'] }), `${L.MESSAGE_COMPTE} ${L.MESSAGE_DOUBLON}`);
  assert.equal(L.messageSaisie({ compte: true, meme_possible: ['x'] }), `${L.MESSAGE_COMPTE} ${L.MESSAGE_MEME_POSSIBLE}`);
  assert.equal(L.messageSaisie({ compte: true }, { test: true }), L.MESSAGE_TEST);
  assert.equal(L.messageSaisie({ compte: true }, { test: false }), `${L.MESSAGE_COMPTE} ${L.MESSAGE_TEST_IMPOSSIBLE}`);
});

test('SM-C6 agences : actives et non fusionnées du seul fournisseur', () => {
  const agences = [{ id: 'a', fournisseur_id: 'f', actif: true }, { id: 'b', fournisseur_id: 'f', actif: false }, { id: 'c', fournisseur_id: 'f', actif: true, fusionne_dans: 'a' }, { id: 'd', fournisseur_id: 'g', actif: true }];
  assert.deepEqual(L.agencesDuFournisseur(agences, 'f').map((a) => a.id), ['a']);
  assert.equal(L.nomAgence({ nom_agence: 'Valmoran', ville: 'valmoran' }), 'Valmoran');
});

test('SM-C14 les phrases recopiées sont celles de REFUS_SAISIE_MAIN du serveur', () => {
  const source = readFileSync(new URL('../functions/src/base/achats-base.js', import.meta.url), 'utf8');
  const bloc = source.slice(source.indexOf('export const REFUS_SAISIE_MAIN'), source.indexOf('REFUS_MEME_OUI : un code'));
  for (const [code, phrase] of Object.entries(L.PHRASES_SERVEUR)) {
    const m = new RegExp(`\\n  ${code}: \\[\\d+, '([^']+)'\\]`).exec(bloc);
    assert.equal(m?.[1], phrase, code);
  }
});

test('SM-C15 les deux tables d’actions contiennent saisir_facture_main', () => {
  assert.equal(ACTIONS_PAR_LA_PORTE.saisir_facture_main, 'saisir_facture_main');
  assert.ok(ACTIONS_PORTE_SEULEMENT.includes('saisir_facture_main'));
});

const taper = (v, etat, cle, texte) => { v[cle] = texte; L.suivreMontant(v, etat, cle); };
const depart = () => [{ ttc: '', ht: '' }, { calculee: null, corrigees: new Set() }];
const lu = (v) => [L.lireMontant(v.ttc).nombre, L.lireMontant(v.ht).nombre];

test('SM-TVA1 un seul montant suffit : TTC → HT, HT → TTC, arrondi au centime ; rien sur un montant illisible ou nul', () => {
  const [v, e] = depart();
  taper(v, e, 'ttc', '1 200');
  assert.deepEqual([...lu(v), e.calculee], [1200, 1000, 'ht']);
  taper(v, e, 'ttc', '100');
  assert.deepEqual(lu(v), [100, 83.33]);
  for (const texte of ['abc', '0', '-100', '100,005']) { taper(v, e, 'ttc', texte); assert.deepEqual([v.ht, e.calculee], ['', null], texte); }
  const [w, f] = depart();
  taper(w, f, 'ht', '1000,01');
  assert.deepEqual([...lu(w), f.calculee], [1200.01, 1000.01, 'ttc']);
});

test('SM-TVA2 une case corrigée à la main n’est plus écrasée, même vidée ; les deux vides, on repart', () => {
  const [v, e] = depart();
  taper(v, e, 'ttc', '1200');
  taper(v, e, 'ht', '950');
  taper(v, e, 'ttc', '2400');
  assert.deepEqual([...lu(v), e.calculee], [2400, 950, null]);
  taper(v, e, 'ht', '');
  taper(v, e, 'ttc', '600');
  assert.equal(v.ht, '');
  taper(v, e, 'ttc', '');
  taper(v, e, 'ttc', '600');
  assert.deepEqual(lu(v), [600, 500]);
});

test('SM-TVA3 vider la case source vide la case calculée', () => {
  for (const cle of ['ttc', 'ht']) {
    const [v, e] = depart();
    taper(v, e, cle, '1200');
    taper(v, e, cle, '');
    assert.deepEqual([v.ttc, v.ht, e.calculee], ['', '', null], cle);
  }
});
