// Modules cachés (A51, 29/11/2026) : champ facultatif `modules_masques` de reglages_maison/ecran (js/os/maison-modules.js, js/os/comptes-maison.js, js/os/registre.js).
// Un module caché reste allumé (monté, démarré, routes servies) mais sort du menu et des Réglages des modules ; il n'est jamais l'accueil. Sans réseau ni émulateur.
// Parcours dans le navigateur : tests/e2e/modules-caches.spec.js.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireModulesMasques, modulesDeLaMaison, modulesDeLaCoquille, moduleDeLaRoute, ROUTE_DEFAUT_MAISON } from '../js/os/maison-modules.js';
import { ROUTE_DEFAUT } from '../js/os/router.js';
import { remplirComptesMaison, viderComptesMaison, modulesMasquesEcranBrut } from '../js/os/comptes-maison.js';
import { MODULES_DECLARES, reglagesDesModules } from '../js/os/registre.js';

const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ids = (r) => r.modules.map((m) => m.id);

beforeEach(() => viderComptesMaison());

test('A51-1 masqué : le module reste allumé (monté), sort des Réglages des modules, et le champ est lu à la connexion', () => {
  remplirComptesMaison({ personnes: [], comptes_jerome_seul: [], modules: [...ACHATS, 'devisbase'], modules_masques: ['devisbase'] });
  assert.deepEqual(modulesMasquesEcranBrut(), ['devisbase']);
  const lu = lireModulesMasques(modulesMasquesEcranBrut());
  assert.deepEqual(lu, { reglage: true, masques: ['devisbase'], avertissements: [] });
  const r = modulesDeLaMaison(TOUS, { brut: [...ACHATS, 'devisbase'], masques: lu.masques });
  assert.ok(ids(r).includes('devisbase')); // toujours monté et démarré
  const actifs = ids(r);
  assert.ok(reglagesDesModules(actifs).some((b) => b.id === 'devisbase'));
  assert.ok(!reglagesDesModules(actifs, { masques: lu.masques }).some((b) => b.id === 'devisbase'));
  assert.ok(reglagesDesModules(actifs, { masques: lu.masques }).some((b) => b.id === 'achats')); // les autres blocs restent
});

test('A51-2 inconnu : ignoré, avec un avertissement, sans erreur ; une valeur qui n’est pas une liste ne cache rien', () => {
  const lu = lireModulesMasques(['module-inconnu', 'devisbase', 'devisbase', 42]);
  assert.deepEqual(lu.masques, ['devisbase']);
  assert.equal(lu.avertissements.length, 2);
  assert.ok(lu.avertissements[0].includes('« module-inconnu »'));
  assert.deepEqual(lireModulesMasques('devisbase').masques, []);
});

test('A51-3 absent : rien ne change (aucun module caché, accueil et Réglages identiques)', () => {
  for (const brut of [undefined, null]) assert.deepEqual(lireModulesMasques(brut), { reglage: false, masques: [], avertissements: [] });
  remplirComptesMaison({ personnes: [], comptes_jerome_seul: [] });
  assert.equal(modulesMasquesEcranBrut(), undefined);
  const avant = modulesDeLaMaison(TOUS, { brut: ACHATS });
  const apres = modulesDeLaMaison(TOUS, { brut: ACHATS, masques: [] });
  assert.deepEqual(apres, avant);
  const actifs = ids(avant);
  assert.deepEqual(reglagesDesModules(actifs, { masques: [] }), reglagesDesModules(actifs));
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: undefined, masques: ['devis'] }).accueil, null); // sans réglage `modules`, accueil non caché : accueil d'avant
});

test('A51-4 accueil masqué : on prend le premier module non caché ; tous cachés : Réglages', () => {
  assert.equal(modulesDeLaMaison(TOUS, { brut: ['devisbase', ...ACHATS] }).accueil, 'devisbase/catalogue');
  assert.equal(modulesDeLaMaison(TOUS, { brut: ['devisbase', ...ACHATS], masques: ['devisbase'] }).accueil, 'achatsfactures/liste');
  assert.equal(modulesDeLaMaison(TOUS, { brut: ['devisbase'], masques: ['devisbase'] }).accueil, 'reglages');
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: ['devisbase'], masques: ['devisbase', 'console'] }).accueil, 'reglages');
});

test('A51-5 sans champ `modules` (maison de Jérôme) : si le module de l’accueil par défaut (crm/accueil) est caché, accueil = premier module non caché ; tous cachés : Réglages', () => {
  assert.equal(ROUTE_DEFAUT_MAISON, ROUTE_DEFAUT); // copie de la route par défaut du routeur
  assert.equal(moduleDeLaRoute('crm/accueil'), 'affaires');
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: undefined, masques: ['devis'] }).accueil, null); // accueil d'avant si son module n'est pas caché
  const r = modulesDeLaMaison(TOUS, { titulaire: true, brut: undefined, masques: ['affaires'] });
  assert.ok(r.accueil && !r.accueil.startsWith('crm/'));
  assert.notEqual(moduleDeLaRoute(r.accueil), 'affaires');
  assert.ok(ids(r).includes('affaires')); // toujours monté
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: undefined, masques: TOUS.map((m) => m.id) }).accueil, 'reglages');
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /adresseVide\(\) && accueilMaison && modulesCachesSession\.includes\(moduleDeLaRoute\(ROUTE_DEFAUT\)\)/);
});

test('A51-6 coque : aucun module caché, ni hors portail ni dans un portail qui le liste (ni « + » ni recherche)', () => {
  const modules = [{ id: 'affaires' }, { id: 'devis' }, { id: 'veille' }];
  const apis = new Map(modules.map((m) => [m.id, { id: m.id }]));
  const hors = modulesDeLaCoquille(modules, apis, { masques: ['devis'] });
  assert.deepEqual(hors.modules.map((m) => m.id), ['affaires', 'veille']);
  assert.deepEqual([...hors.apis.keys()], ['affaires', 'veille']);
  const portail = modulesDeLaCoquille(modules, apis, { masques: ['devis'], idsPortail: ['devis', 'affaires'] });
  assert.deepEqual(portail.modules.map((m) => m.id), ['affaires']);
  assert.deepEqual([...portail.apis.keys()], ['affaires']);
  assert.deepEqual(modulesDeLaCoquille(modules, apis, { idsPortail: ['devis'] }).modules.map((m) => m.id), ['devis']); // sans masques : portail inchangé
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /modulesDeLaCoquille\(MODULES, apis, \{ masques: caches\.masques, idsPortail: ids \}\)/);
});
