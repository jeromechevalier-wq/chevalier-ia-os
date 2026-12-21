// Réglages › Mes tests : les fournisseurs de test (décision du 20/12/2026). Verrous de source : le titulaire seul, la porte existante, un seul mot (« test »), le branchement générique des Réglages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const section = lire('js/modules/achatscommun/fournisseurs-test-reglage.js');

test('40-6c la section ne se montre qu’au compte titulaire et n’écrit que par la porte existante (enregistrerEssai) ; aucun réseau direct', () => {
  assert.match(section, /if \(!estCompteTitulaire\(compte\?\.email\) \|\| typeof donnees !== 'function'\) return null;/);
  assert.match(section, /d\.enregistrerEssai\(\{ id: fo\.id, essai: !voulu \}, voulu\)/);
  assert.doesNotMatch(section, /\bfetch\s*\(|appelerActionMetier|https?:\/\//);
});

test('40-6c les textes : « Ne plus le marquer comme test », un choix à marquer, cas vide, base qui ne sait pas, lecture en échec ; jamais le mot « essai » affiché', () => {
  for (const t of ['Fournisseurs de test', 'Aucun fournisseur de test.', 'Ne plus le marquer comme test', 'Marquer comme test', 'Pas encore possible avec cette base.', 'Lecture impossible, réessaie dans un instant.']) assert.ok(section.includes(`'${t}'`), t);
  const textes = section.slice(section.indexOf('TEXTES_FOURNISSEURS_TEST = '), section.indexOf('const T = '));
  assert.doesNotMatch(textes, /\bessais?\b/i);
});

test('40-6c « Mes tests » accueille la section des modules allumés (branchement générique, sans nom de module dans js/os) ; le module Fournisseurs la fournit ; la fiche ne porte plus la case', () => {
  const reglages = lire('js/os/reglages.js');
  assert.match(reglages, /tests: \(ctx, etat\) => \[sectionMesTests\(ctx, etat\), \.\.\.sectionsTestsDesModules\(ctx, etat\)\]/);
  const bloc = reglages.slice(reglages.indexOf('function sectionsTestsDesModules'), reglages.indexOf('function sectionsTestsDesModules') + 700);
  assert.doesNotMatch(bloc, /fournisseur|achats/i);
  assert.match(lire('js/modules/achatsfournisseurs/index.js'), /export function reglagesTests\(zone, ctx\)/);
  assert.match(lire('js/modules/achatsfournisseurs/ecrans.js'), /sectionFournisseursTest\(zone, \{ compte: ctx\.compte, vivant: ctx\.vivant, donnees: donneesFiche \}\)/);
  assert.doesNotMatch(lire('js/modules/achatscommun/fiche-fournisseur.js'), /enregistrerEssai|cocherEssai/);
  assert.match(lire('js/modules/achatsfactures/ecran.js'), /PHRASE_TEST_PAR_FOURNISSEUR = 'Facture d’un fournisseur de test : ce fournisseur se règle dans Réglages › Mes tests \(administrateur seulement\)\.'/);
});
