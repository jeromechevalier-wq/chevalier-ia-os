// Bon de livraison saisi à la main (233) : la logique pure de la fenêtre (saisie-bon-logique.js), et le gabarit commun avec la facture. Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/modules/achatsfactures/saisie-bon-logique.js';
import { GABARIT_FACTURE, PHRASES_SERVEUR } from '../js/modules/achatsfactures/saisie-main-logique.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const BASE = { fournisseurId: 'fo1', numero: 'BL 4521', date: '2027-01-15', ttc: '', ht: '', chantierId: null, agenceId: null, agenceObligatoire: false };

test('A2 complet avec fournisseur, numéro et date ; chacun manquant le rend incomplet ; l’agence seulement si plusieurs', () => {
  assert.equal(B.examinerBon(BASE).complet, true);
  for (const manque of [{ fournisseurId: null }, { numero: '' }, { numero: '   ' }, { date: '' }, { agenceObligatoire: true }]) assert.equal(B.examinerBon({ ...BASE, ...manque }).complet, false, JSON.stringify(manque));
  assert.equal(B.examinerBon({ ...BASE, agenceObligatoire: true, agenceId: 'ag1' }).complet, true);
});

test('A2 le numéro : au moins un chiffre, 80 caractères au plus ; vide : rien n’est reproché', () => {
  assert.equal(B.examinerBon({ ...BASE, numero: '' }).erreurs.numero, null);
  for (const numero of ['abc', 'BL', `1${'x'.repeat(80)}`]) {
    const e = B.examinerBon({ ...BASE, numero });
    assert.deepEqual([e.erreurs.numero, e.complet], [B.PHRASES_BON.numero_invalide, false], numero);
  }
  for (const numero of ['7', ' BL  4521 ', 'A-10/2', '9'.repeat(80)]) assert.equal(B.examinerBon({ ...BASE, numero }).erreurs.numero, null, numero);
  assert.equal(B.numeroPropre('  BL   4521  '), 'BL 4521');
});

test('A3 les montants sont facultatifs, ensemble ou séparément ; un chantier n’exige jamais le HT', () => {
  for (const m of [{}, { ht: '100' }, { ttc: '120' }, { ht: '100', ttc: '120' }, { chantierId: 'c1' }, { chantierId: 'c1', ttc: '120' }]) {
    const e = B.examinerBon({ ...BASE, ...m });
    assert.deepEqual([e.complet, e.htManquant], [true, false], JSON.stringify(m));
  }
});

test('A7 montants refusés : les phrases de la facture (les mêmes que le serveur)', () => {
  for (const ttc of ['0', '-5', 'x', '10,001']) assert.equal(B.examinerBon({ ...BASE, ttc }).erreurs.ttc, PHRASES_SERVEUR.montant_invalide, ttc);
  for (const ht of ['-1', 'x', '10,001']) assert.equal(B.examinerBon({ ...BASE, ht }).erreurs.ht, PHRASES_SERVEUR.montant_ht_invalide, ht);
  const e = B.examinerBon({ ...BASE, ht: '130', ttc: '120' });
  assert.deepEqual([e.erreurs.ht, e.complet], [PHRASES_SERVEUR.montant_ht_superieur_ttc, false]);
});

test('A4 le corps de l’appel : clés exactes, montants en nombres, facultatives absentes quand elles sont vides', () => {
  assert.deepEqual(B.corpsBon({ ...BASE, numero: '  BL   4521 ' }), { fournisseur_id: 'fo1', numero: 'BL 4521', date_bon: '2027-01-15' });
  assert.deepEqual(B.corpsBon({ ...BASE, agenceId: 'ag1', chantierId: 'c1', ht: '1 000,00 €', ttc: '1200' }),
    { fournisseur_id: 'fo1', numero: 'BL 4521', date_bon: '2027-01-15', agence_id: 'ag1', chantier_id: 'c1', montant_ht: 1000, montant_ttc: 1200 });
});

test('A6 le message de fin : enregistré ; doublon averti', () => {
  assert.equal(B.messageBon({ ok: true, avertissements: [] }), B.MESSAGE_BON_ENREGISTRE);
  assert.equal(B.messageBon({ avertissements: ['doublon_probable'] }), `${B.MESSAGE_BON_ENREGISTRE} ${B.MESSAGE_BON_DOUBLON}`);
  assert.equal(B.messageBon(null), B.MESSAGE_BON_ENREGISTRE);
});

test('A2 les deux gabarits ont la même forme ; le bon a sa case « numéro », ses montants facultatifs', () => {
  assert.deepEqual(Object.keys(B.GABARIT_BON).sort(), Object.keys(GABARIT_FACTURE).sort());
  assert.deepEqual(B.GABARIT_BON.ordre, ['fournisseur', 'numero', 'agence', 'date', 'chantier', 'ttc', 'ht']);
  assert.deepEqual([B.GABARIT_BON.numero, B.GABARIT_BON.ttcObligatoire, B.GABARIT_BON.htAvecChantier], [true, false, false]);
  assert.deepEqual(GABARIT_FACTURE.ordre, ['fournisseur', 'date', 'agence', 'ttc', 'ht', 'chantier']);
  assert.deepEqual([GABARIT_FACTURE.numero, GABARIT_FACTURE.ttcObligatoire, GABARIT_FACTURE.htAvecChantier], [false, true, true]);
});

test('A2 une seule fenêtre : le bon ne recopie ni la fenêtre ni le calcul des montants de la facture', () => {
  const bon = lire('js/modules/achatsfactures/saisie-bon-logique.js') + lire('js/modules/achatsfactures/ajout-bon.js');
  assert.doesNotMatch(bon, /champIntelligent|suivreMontant\s*=|function montantCalcule|function lireMontant/);
  assert.match(lire('js/modules/achatsfactures/ajout-bon.js'), /fenetreSaisieMain\(\{[^}]*gabarit: GABARIT_BON/);
});

test('A7 les phrases recopiées sont celles de REFUS_SAISIE_BON du serveur', () => {
  const source = lire('functions/src/base/achats-base.js');
  const bloc = source.slice(source.indexOf('export const REFUS_SAISIE_BON'), source.indexOf('const REPERE_SAISIE_BON'));
  for (const [code, phrase] of Object.entries(B.PHRASES_BON)) {
    const m = new RegExp(`\\n  ${code}: \\[\\d+, '([^']+)'\\]`).exec(bloc);
    assert.equal(m?.[1], phrase, code);
  }
});

test('A1 « + Nouveau › Bon de livraison » est actif, caché pour un compte lecteur ; l’action passe par la porte seulement', async () => {
  const index = lire('js/modules/achatsfactures/index.js');
  assert.doesNotMatch(index, /bientôt disponible/);
  assert.match(index, /id: 'bon-de-livraison', libelle: 'Bon de livraison', icone: 'inbox', action: E\.action\(\(m\) => m\.ouvrirAjoutBon\(\)\), visible: \(\) => !lecteur/);
  assert.match(lire('js/modules/achatsfactures/ecrans.js'), /export \{ ouvrirAjoutBon \} from '\.\/ajout-bon\.js'/);
  assert.equal(ACTIONS_PAR_LA_PORTE.saisir_bon_main, 'saisir_bon_main');
  assert.ok(ACTIONS_PORTE_SEULEMENT.includes('saisir_bon_main'));
});
