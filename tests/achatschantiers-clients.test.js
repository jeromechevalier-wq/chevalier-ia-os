// A42 (29/11/2026) : le champ « Client » d'un chantier propose les clients déjà écrits sur les autres chantiers (js/modules/achatscommun/clients-chantiers.js).
// Un test par critère, le nom commence par son numéro. Les noms de clients sont inventés.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientsSuggeres, fournirClients, LETTRES_MINI_CLIENT } from '../js/modules/achatscommun/clients-chantiers.js';

const CHANTIERS = [
  { id: 'c1', client: 'Provence Habitat' },
  { id: 'c2', client: 'Société PROVENÇALE' },
  { id: 'c3', client: 'provence habitat' }, // même client écrit autrement : une seule suggestion
  { id: 'c4', client: 'Durand' },
  { id: 'c5', client: null },
  { id: 'c6', client: '   ' },
  { id: 'c7', client: 'Provence Habitat' }, // doublon exact
];

test('A42-1 : sous 3 lettres, aucune suggestion', () => {
  assert.equal(LETTRES_MINI_CLIENT, 3);
  assert.deepEqual(clientsSuggeres(CHANTIERS, ''), []);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'p'), []);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'pr'), []);
  assert.deepEqual(clientsSuggeres(CHANTIERS, '  pr  '), []); // les espaces ne comptent pas comme des lettres
  assert.deepEqual(fournirClients(CHANTIERS)('pr'), { resultats: [] });
});

test('A42-2 : « pro » propose « Provence Habitat » et « Société PROVENÇALE » (accents et majuscules ignorés), sans doublons', () => {
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'pro'), ['Provence Habitat', 'Société PROVENÇALE']);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'PRO'), ['Provence Habitat', 'Société PROVENÇALE']);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'provenç'), ['Provence Habitat', 'Société PROVENÇALE']);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'societe'), ['Société PROVENÇALE']); // CONTIENT, pas seulement « commence par »
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'habit'), ['Provence Habitat']);
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'xyz'), []);
  assert.deepEqual(fournirClients(() => CHANTIERS)('pro').resultats.map((r) => r.libelle), ['Provence Habitat', 'Société PROVENÇALE']);
});

test('A42-2 : le texte déjà tapé à l\'identique n\'est pas reproposé ; 8 suggestions au plus ; aucune donnée = aucune suggestion', () => {
  assert.deepEqual(clientsSuggeres(CHANTIERS, 'Provence Habitat'), []);
  const beaucoup = Array.from({ length: 12 }, (_, i) => ({ client: `Client fictif ${String(i).padStart(2, '0')}` }));
  assert.equal(clientsSuggeres(beaucoup, 'fictif').length, 8);
  assert.deepEqual(clientsSuggeres([], 'pro'), []);
  assert.deepEqual(clientsSuggeres(undefined, 'pro'), []);
});

test('A42-3 : un nouveau nom se tape librement (champ intelligent en texte libre), sans nouvelle lecture du serveur', () => {
  const fenetre = readFileSync(new URL('../js/modules/achatscommun/fenetre-chantier.js', import.meta.url), 'utf8');
  const fiche = readFileSync(new URL('../js/modules/achatscommun/fiche.js', import.meta.url), 'utf8'); // A53 : la fiche commune est déplacée dans achatscommun
  assert.match(fenetre, /champIntelligent\(\{ etiquette: 'Client', libre: true/);
  assert.match(fiche, /champIntelligent\(\{[^}]*libre: true/);
  // La logique des suggestions ne lit rien : elle travaille sur les chantiers déjà chargés par l'écran.
  const logique = readFileSync(new URL('../js/modules/achatscommun/clients-chantiers.js', import.meta.url), 'utf8');
  assert.deepEqual(logique.match(/^import\b.*$/gm), ["import { correspondSaisie } from '../crm/recherche-texte.js';"], 'seulement la comparaison commune des recherches (pure)');
  assert.doesNotMatch(logique, /fetch\(/);
});
