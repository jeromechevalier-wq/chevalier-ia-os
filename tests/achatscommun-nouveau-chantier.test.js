// La création d'un chantier partagée (achatscommun/nouveau-chantier.js, RC3) : mêmes contrôles et même corps qu'avant le déplacement ; aucun import entre modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as N from '../js/modules/achatscommun/nouveau-chantier.js';
import * as F from '../js/modules/achatsfactures/logique-appli.js';
import { verifierChantier, corpsCreationChantier as corpsOrigine } from '../js/modules/achatschantiers/logique.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const complet = (c) => ({ statut: 'en_preparation', budget_ht: '', date_debut: '', date_fin_prevue: '', date_fin_reelle: '', ...c });
const VIDE = { nom: '', code: '', client: '', adresse: '' };
const SAISIES = [{ ...VIDE, nom: ' Villa ' }, { ...VIDE, nom: 'Villa', code: ' CH-9 ', client: ' Client 1 ', adresse: ' 1 rue A ' }, VIDE, { ...VIDE, nom: 'n'.repeat(201) }, { ...VIDE, nom: 'Villa', code: 'c'.repeat(41) },
  { ...VIDE, nom: 'Villa', client: 'c'.repeat(201) }, { ...VIDE, nom: 'Villa', adresse: 'a'.repeat(301) }];

test('RC3-N1 contrôles et corps de creer_chantier : égaux à ceux du module Chantiers, et redonnés tels quels par les Factures', () => {
  for (const c of SAISIES) assert.equal(N.verifierChantierCreation(c), verifierChantier(complet(c), true), JSON.stringify(c).slice(0, 60));
  for (const c of SAISIES.slice(0, 2)) assert.deepEqual(N.corpsCreationChantier(c), corpsOrigine(complet(c)));
  assert.deepEqual(N.corpsCreationChantier(SAISIES[0]), { nom: 'Villa', statut: 'en_preparation' });
  assert.deepEqual(N.corpsCreationChantier(SAISIES[1]), { nom: 'Villa', statut: 'en_preparation', code: 'CH-9', client: 'Client 1', adresse: '1 rue A' });
  assert.equal(F.verifierChantierCreation, N.verifierChantierCreation);
  assert.equal(F.corpsCreationChantier, N.corpsCreationChantier);
});

test('RC3-N2 Factures et Rentabilité prennent la fenêtre dans achatscommun ; aucun import entre les deux modules ; la phrase d’aide des Factures est gardée', () => {
  // L6 (K9) : la liste « Rentabilité » ouvre la grande fenêtre commune ; la petite fenêtre reste celle du « + Créer » d'une facture.
  assert.match(lire('js/modules/rentabilite/liste.js'), /import \{ ouvrirFenetreChantier \} from '\.\.\/achatscommun\/chantier-gestes\.js'/);
  for (const f of ['js/modules/achatsfactures/fenetres.js']) assert.match(lire(f), /import \{[^}]*fenetreNouveauChantier[^}]*\} from '\.\.\/achatscommun\/nouveau-chantier\.js'/, f);
  assert.doesNotMatch(lire('js/modules/achatsfactures/fenetres.js'), /function fenetreNouveauChantier/);
  for (const f of readdirSync(new URL('../js/modules/rentabilite/', import.meta.url))) assert.doesNotMatch(lire(`js/modules/rentabilite/${f}`), /from '\.\.\/achats(factures|chantiers)\//, f);
  assert.doesNotMatch(lire('js/modules/achatscommun/nouveau-chantier.js'), /from '\.\.\/achats(factures|chantiers)\/|from '\.\.\/rentabilite\//);
  assert.equal(N.AIDE_CHANTIER_FACTURE, 'Le chantier sera créé « En préparation », puis choisi pour cette facture. Le budget et les dates se règlent dans l’écran Chantiers.');
});
