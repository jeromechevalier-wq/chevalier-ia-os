// Module Échéances (E2) : logique pure des salariés. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lignesSalaries, texteAJour, filtrerSalaries, trierSalaries, deLaVueSalaries, lignesExportSalaries, genreDossier, resumeFamille, initiales, colonnesFiltreesSalaries } from '../js/modules/echeances/salaries-logique.js';
import { requeteDeSalaries, etatDeSalaries } from '../js/modules/echeances/adresse.js';
import { ACTIONS_REPERTOIRE } from '../js/modules/echeances/salaries-repertoire.js';

const s = (id, x = {}) => ({ personne_id: id, nom: `Salarié ${id}`, poste: '', dossier: '', nb_attendus: 12, nb_a_jour: 0, manquants: [], a_renouveler: [], ...x });
const fiche = (personne, x = {}) => ({ concerne: { sorte: 'salarie', id: personne }, document: { nom: 'Document R' }, date_fin: '2027-03-15', etat: 'bientot', a_traiter: true, ...x });
const LIGNES = lignesSalaries([s('A', { manquants: ['X'] }), s('B', { manquants: ['X', 'Y'], a_renouveler: ['Document R'], poste: 'Cariste' }), s('C')], [fiche('B'), fiche('C', { a_traiter: false })]);

test('E2-8 « 9 sur 12 » = attendus moins manquants (« pas concerné » est déjà sorti du total par le serveur)', () => {
  assert.equal(texteAJour(lignesSalaries([s('Z', { manquants: ['a', 'b', 'c'] })])[0]), '9 sur 12');
  assert.deepEqual(LIGNES[1].renouveler, [{ document: 'Document R', date_fin: '2027-03-15', etat: 'bientot' }]);
  assert.deepEqual(LIGNES[2].renouveler, []);
});
test('E2-1 vues, filtres, tri et export', () => {
  const noms = (l) => l.map((x) => x.id).join('');
  assert.equal(noms(trierSalaries(LIGNES)), 'BAC');
  assert.equal(noms(deLaVueSalaries('manque', LIGNES)), 'AB');
  assert.equal(noms(deLaVueSalaries('renouveler', LIGNES)), 'B');
  assert.equal(noms(filtrerSalaries(LIGNES, { manque: 'y' })), 'B');
  assert.equal(noms(filtrerSalaries(LIGNES, { ajour: 'oui' })), 'C');
  assert.equal(noms(filtrerSalaries(LIGNES, {}, 'cariste')), 'B');
  assert.deepEqual(colonnesFiltreesSalaries({ ajour: 'oui', poste: 'a' }), ['poste', 'ajour']);
  assert.deepEqual(lignesExportSalaries([LIGNES[2]]).lignes[0], ['Salarié C', '', '12 sur 12', 'Rien', 'Rien', 'Poste non renseigné']);
  const etat = etatDeSalaries(requeteDeSalaries({ filtres: { manque: 'x' }, tri: { critere: 'salarie', sens: 'desc' }, recherche: 'ab' }));
  assert.equal(etat.filtres.manque, 'x');
  assert.deepEqual(etat.tri, { critere: 'salarie', sens: 'desc' });
  assert.equal(etat.recherche, 'ab');
});
test('E2-6 le « Dossier » : chemin, adresse web, ou refusé', () => {
  for (const v of ['C:\\Dossiers\\A', '\\\\serveur\\partage', '/Users/x/Dossiers', '~/Dossiers']) assert.equal(genreDossier(v), 'chemin', v);
  assert.equal(genreDossier(['https', '://exemple.test/a'].join('')), 'lien');
  assert.equal(genreDossier('  '), '');
  for (const v of ['javascript:alert(1)', 'data:text/html,x', 'dossier de A', 'file:///x', ['http', '://exemple.test/a'].join('')]) assert.equal(genreDossier(v), null, v);
});
test('le résumé d’un bloc et les initiales', () => {
  assert.equal(resumeFamille({ documents: [{ attendu: true, fiche: null }, { attendu: true, non_concerne: true, fiche: null }, { fiche: { a_traiter: true } }] }), '1 manque · 1 à renouveler');
  assert.equal(resumeFamille({ documents: [{ fiche: { a_traiter: false } }] }), 'à jour');
  assert.equal(initiales('Salarié B'), 'SB');
});
test('données du personnel : répertoire limité à deux actions, rien au journal du navigateur ni dans Firebase', () => {
  assert.deepEqual(ACTIONS_REPERTOIRE, ['choix_avec_qui', 'creer_personne']);
  const dossier = new URL('../js/modules/echeances/', import.meta.url);
  for (const f of readdirSync(dossier).filter((n) => /salarie/.test(n))) {
    const code = readFileSync(new URL(f, dossier), 'utf8');
    assert.doesNotMatch(code, /console\.|localStorage|firestore|n8n|journaliser/i, f);
    if (f !== 'salaries-repertoire.js') assert.doesNotMatch(code, /crmsql/i, f);
  }
});
