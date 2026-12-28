// L2-B : la logique pure de la grille « Heures de la semaine ». Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/rentabilite/heures-logique.js';
import { SEMAINE, ouvrier, idPersonne, idDe, saisie } from './e2e/_faux-rentabilite-donnees.js';

const LUNDI = '2026-12-14';
const JOURS = L.joursDe(LUNDI);
const TAUX = { [idPersonne(1)]: 38, [idPersonne(2)]: 38, [idPersonne(3)]: 46 };
const tauxDe = (p) => TAUX[p] ?? null;
const grille = () => L.lignesDeLaSemaine(SEMAINE(LUNDI), JOURS);
const une = (n = 1) => grille().find((l) => l.personne_id === idPersonne(n));

test('L2-B8 la semaine va du lundi au dimanche ; le titre suit, mois et années à cheval compris', () => {
  assert.equal(L.lundiDe('2026-12-20'), LUNDI);
  assert.equal(L.lundiDe(LUNDI), LUNDI);
  assert.deepEqual([JOURS[0], JOURS[6]], [LUNDI, '2026-12-20']);
  assert.equal(L.titreSemaine(LUNDI), 'Semaine du 14 au 20 décembre 2026');
  assert.equal(L.titreSemaine('2026-11-30'), 'Semaine du 30 novembre au 6 décembre 2026');
  assert.equal(L.titreSemaine('2026-12-28'), 'Semaine du 28 décembre 2026 au 3 janvier 2027');
  assert.deepEqual([L.nomJour(JOURS[0]), L.nomJour(JOURS[6]), L.estFinDeSemaine(JOURS[5]), L.estFinDeSemaine(JOURS[4])], ['Lun 14', 'Dim 20', true, false]);
});

test('L2-B13 « 7,5 » et « 7.25 » acceptés ; « 25 », « 7,1 », « abc » et un négatif refusés ; vide = 0', () => {
  assert.deepEqual(['8', '7,5', '7.25', '', ' 24 ', '0'].map(L.lireSaisie), [8, 7.5, 7.25, 0, 24, 0]);
  for (const v of ['25', '24,25', '7,1', 'abc', '-1', '1e1', '7,5h']) assert.equal(L.lireSaisie(v), null, v);
});

test('L2-B10 totaux par ligne, par jour et de la semaine : 98 h et 3 884,00 € sur le jeu du dessin', () => {
  const t = L.totaux(grille(), JOURS, tauxDe);
  assert.deepEqual([t.heures, t.cout], [98, 3884]);
  assert.deepEqual(JOURS.map((j) => t.parJour[j]), [20, 20, 20, 20, 18, 0, 0]);
  assert.deepEqual(t.parLigne.map((x) => x.heures).sort((a, b) => a - b), [11, 16, 20, 23, 28]);
});

test('L2-B9 une case enregistrée garde son coût après un changement de taux ; une case neuve ou changée prend le taux en cours', () => {
  const l = une();
  const jeu = [saisie(1, 1, LUNDI, 8, 38)];
  const [a] = L.lignesDeLaSemaine(jeu, JOURS);
  assert.equal(L.etatCase(a, LUNDI, 40).cout, 304);
  a.saisie[JOURS[1]] = '8';
  assert.equal(L.etatCase(a, JOURS[1], 40).cout, 320);
  a.saisie[LUNDI] = '7,5';
  assert.deepEqual(L.etatCase(a, LUNDI, 40), { valeur: 7.5, changee: true, cout: 300 });
  assert.equal(L.etatCase(l, JOURS[6], null).cout, 0);
});

test('L2-B14 seules les cases changées partent ; une case vidée part avec 0 ; retaper la même valeur ne change rien', () => {
  const lignes = grille();
  assert.deepEqual(L.casesChangees(lignes, JOURS), []);
  const l = lignes.find((x) => x.personne_id === idPersonne(3));
  l.saisie[LUNDI] = '4,0';
  assert.equal(L.aDesChangements(lignes, JOURS), false);
  l.saisie[LUNDI] = '';
  l.saisie[JOURS[5]] = '2.5';
  assert.deepEqual(L.casesChangees(lignes, JOURS), [
    { personne_id: idPersonne(3), chantier_id: idDe(3), jour: LUNDI, heures: 0 },
    { personne_id: idPersonne(3), chantier_id: idDe(3), jour: JOURS[5], heures: 2.5 },
  ]);
  l.saisie[JOURS[5]] = 'abc';
  assert.equal(L.aUneErreur(lignes, JOURS), true);
});

test('L2-B17 recopier la semaine d’avant : jour pour jour, les lignes non recopiables sont comptées', () => {
  const avant = L.lignesDeLaSemaine(SEMAINE('2026-12-07'), L.joursDe('2026-12-07'));
  const r = L.recopier([], avant, JOURS, (l) => l.chantier_id !== idDe(3));
  assert.equal(r.laissees, 2);
  assert.equal(r.lignes.length, 3);
  assert.equal(L.totaux(r.lignes, JOURS, tauxDe).heures, 55);
  assert.equal(L.casesChangees(r.lignes, JOURS).length, 8);
  assert.equal(L.phraseNonRecopiees(2), '2 lignes non recopiées : chantier terminé ou personne sans taux.');
  assert.equal(L.phraseNonRecopiees(1), '1 ligne non recopiée : chantier terminé ou personne sans taux.');
});

test('L2-B24 export : une ligne par case enregistrée, montants avec virgule, nom de fichier daté', () => {
  const lignes = grille();
  lignes[0].saisie[JOURS[6]] = '3'; // tapé, pas enregistré : absent de l'export
  const csv = L.heuresCsv(lignes, JOURS, (l) => l.personne, () => 'Chantier A').trim().split('\r\n');
  assert.equal(csv.length, 1 + SEMAINE(LUNDI).length);
  assert.equal(csv[0].replace('﻿', ''), 'Personne;Chantier;Jour;Heures;Coût HT');
  assert.equal(csv[1], 'Chef d\'équipe C;Chantier A;14/12/2026;4,00;184,00');
  assert.equal(L.nomFichierHeures(LUNDI), 'heures-semaine-du-2026-12-14.csv');
  assert.equal(L.lireOuvrier(ouvrier(4, 'Ouvrier D', null)).taux, null);
});
