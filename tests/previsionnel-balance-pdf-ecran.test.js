// Prévisionnel PR 11, côté écran (code pur) : ce que l'écran dit d'une balance PDF déposée, et la note « Données et IA ».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { etatLecture, noteEnvoi, NOTE_DONNEES_IA, texteDonneesIA } from '../js/modules/previsionnel/logique.js';

describe('PR 11 : l\'écran et la balance PDF', () => {
  test('11.1 écran : une balance PDF lue est « lu » ; un PDF non lu (bulletin, scan) reste « gardé »', () => {
    assert.equal(etatLecture({ format: 'pdf', genre: 'balance', lue: true }), 'lu');
    assert.equal(etatLecture({ format: 'pdf', genre: 'balance', lue: false }), 'gardé');
    assert.equal(etatLecture({ format: 'pdf', genre: 'bulletin', lue: false }), 'gardé');
    assert.equal(etatLecture({ format: 'xlsx', genre: 'balance', lue: true }), 'lu');
  });
  test('11.3 écran : le total imprimé qui ne tombe pas juste, les comptes non lus et la lecture non réglée sont dits en une phrase', () => {
    const ecart = noteEnvoi('b.pdf', { etat: 'actif', lecture: 'lue', total: { statut: 'ecart', texte: 'Le total des comptes lus ne correspond pas au total imprimé (…).' }, comptes_non_lus: [], avertissements: [] });
    assert.match(ecart, /ne correspond pas au total imprimé/);
    const nonLus = noteEnvoi('b.pdf', { etat: 'actif', lecture: 'lue', total: { statut: 'incomplet', texte: '' }, comptes_non_lus: ['610010', '710010'], motif_ia: 'ia_non_regle', avertissements: [] });
    assert.match(nonLus, /Comptes non lus : 610010, 710010\. Saisis ces montants à la main\./);
    assert.match(nonLus, /La lecture automatique n’est pas réglée\./);
    const beaucoup = noteEnvoi('b.pdf', { etat: 'actif', lecture: 'lue', comptes_non_lus: Array.from({ length: 12 }, (_, i) => `6100${10 + i}`), avertissements: [] });
    assert.match(beaucoup, /et 4 autres/);
    assert.equal(noteEnvoi('b.pdf', { etat: 'actif', lecture: 'lue', total: { statut: 'egal', texte: '' }, comptes_non_lus: [], avertissements: [] }), null);
  });
  test('11.1 écran : un scan est dit « Lecture impossible : demande la balance en Excel ou saisis les montants. »', () => {
    assert.equal(noteEnvoi('scan.pdf', { etat: 'actif', lecture: 'illisible', motif: 'Lecture impossible : demande la balance en Excel ou saisis les montants.', avertissements: [] }), 'scan.pdf : Lecture impossible : demande la balance en Excel ou saisis les montants.');
    assert.match(noteEnvoi('scan.pdf', { etat: 'actif', lecture: 'illisible', avertissements: [] }), /Lecture impossible : demande la balance en Excel/);
  });
  test('11.2 note « Données et IA » : elle dit que seuls les numéros de comptes de dépenses et de ventes et leurs montants partent, jamais un nom ni le document', () => {
    const texte = texteDonneesIA();
    assert.match(texte, /Balance : les numéros des comptes de dépenses et de ventes, et leurs montants\./);
    assert.match(texte, /Jamais envoyé\nNom, adresse, numéro de sécurité sociale, coordonnées bancaires, le document lui-même\./);
    assert.equal(NOTE_DONNEES_IA.length, 3);
  });
});
