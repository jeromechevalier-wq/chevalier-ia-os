// Modules allumés dans une maison (27/11/2026) : champ facultatif `modules` de reglages_maison/ecran (js/os/maison-modules.js). Sans réseau ni émulateur, adresses inventées.
// Parcours dans le navigateur : tests/e2e/maison-modules.spec.js (captures dans tests/e2e/captures/maison-modules/).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireModulesMaison, modulesDeLaMaison, moduleDeLaRoute, devisSurSql, SOURCE_DEVIS_SQL, SOURCE_DEVIS_FIREBASE } from '../js/os/maison-modules.js';
import { remplirComptesMaison, viderComptesMaison, modulesEcranBrut, sansTresorerieSiNonAutorise, sansPrevisionnelSiNonAutorise, voitPrevisionnel } from '../js/os/comptes-maison.js';
import { MODULES_DECLARES, verifierActivation, modulesActifsDuClient } from '../js/os/registre.js';

// Les modules montables, sans leur montage (js/os/modules.js importe le code des modules) : mêmes id et mêmes champs seulJerome et surReglage (Devis 0.2.0, 28/11/2026).
const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
const ids = (r) => r.modules.map((m) => m.id);
const ACHATS_MAISON = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ACHATS = ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];

beforeEach(() => viderComptesMaison());

test('1 sans réglage (champ absent ou null) : comportement d’avant — tout pour le titulaire, ni Console ni Achats pour un autre compte, accueil d’avant', () => {
  for (const brut of [undefined, null]) {
    const t = modulesDeLaMaison(TOUS, { titulaire: true, brut });
    assert.deepEqual(ids(t), TOUS.filter((m) => !m.surReglage).map((m) => m.id)); // jamais un module `surReglage` sans le champ (Devis 0.2.0)
    assert.ok(!ids(t).includes('devisbase'));
    assert.equal(t.accueil, null);
    const a = modulesDeLaMaison(TOUS, { titulaire: false, brut });
    assert.deepEqual(ids(a), TOUS.filter((m) => !m.seulJerome && !m.surReglage).map((m) => m.id));
    assert.ok(!ids(a).includes('console') && !ACHATS.some((id) => ids(a).includes(id)));
    assert.deepEqual(a.avertissements, []);
  }
  remplirComptesMaison({ personnes: [], comptes_jerome_seul: [] });
  assert.equal(modulesEcranBrut(), undefined);
});

test('2 réglage = 5 modules Achats, compte NON titulaire : exactement ces 5 modules, arrivée sur Factures, jamais la Console', () => {
  const r = modulesDeLaMaison(TOUS, { titulaire: false, brut: ACHATS_MAISON });
  assert.deepEqual(ids(r), ACHATS); // ordre de démarrage (celui du menu)
  assert.equal(r.accueil, 'achatsfactures/liste'); // premier module de la liste du réglage
  assert.ok(!ids(r).includes('console') && !ids(r).includes('affaires'));
  assert.deepEqual(r.avertissements, []);
  // La Console listée dans le réglage ne s'ouvre pas pour autant à un autre compte.
  const c = modulesDeLaMaison(TOUS, { titulaire: false, brut: [...ACHATS_MAISON, 'console'] });
  assert.ok(!ids(c).includes('console'));
  assert.match(c.avertissements.join(' '), /console/);
});

test('3 même réglage, compte titulaire : les 5 modules Achats ET la Console, arrivée sur Factures', () => {
  const r = modulesDeLaMaison(TOUS, { titulaire: true, brut: ACHATS_MAISON });
  assert.deepEqual(ids(r), [...ACHATS, 'console']);
  assert.equal(r.accueil, 'achatsfactures/liste');
});

test('4 un identifiant inconnu est ignoré avec un avertissement ; les autres modules restent allumés', () => {
  const r = modulesDeLaMaison(TOUS, { titulaire: false, brut: ['achatsfactures', 'inconnu', 42, ''] });
  assert.deepEqual(ids(r), ['achatsfactures']);
  assert.equal(r.avertissements.length, 3);
  assert.match(r.avertissements[0], /module inconnu ignoré : « inconnu »/);
  assert.deepEqual(lireModulesMaison(['achatsfactures', ' achatsfactures ']).demandes, ['achatsfactures']); // doublon et espaces
});

test('5 dépendances vérifiées par la logique de la plateforme ; une valeur qui n’est pas une liste n’allume rien ; liste vide = Réglages seul', () => {
  const sansAffaires = modulesDeLaMaison(TOUS, { titulaire: false, brut: ['projets'] });
  assert.deepEqual(ids(sansAffaires), []); // Projets exige Affaires
  assert.match(sansAffaires.avertissements.join(' '), /ne peut pas être activé sans : Affaires/);
  assert.equal(sansAffaires.accueil, 'reglages');
  const crm = modulesDeLaMaison(TOUS, { titulaire: false, brut: ['affaires', 'projets'] });
  assert.deepEqual(ids(crm), ['affaires', 'projets']);
  assert.equal(crm.accueil, 'crm/accueil');
  for (const brut of [{ achatsfactures: true }, 'achatsfactures', true]) {
    const r = modulesDeLaMaison(TOUS, { titulaire: false, brut });
    assert.deepEqual(ids(r), [], JSON.stringify(brut));
    assert.equal(r.avertissements.length, 1);
  }
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: [] }).accueil, 'console/vue');
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: false, brut: [] }).accueil, 'reglages');
});

test('6 plateforme des clients inchangée : sans l’option `maison`, tout module réservé reste refusé ; la Console n’est jamais activable, même en maison', () => {
  assert.deepEqual(verifierActivation(['achatsfactures']).actifs, []);
  assert.deepEqual(modulesActifsDuClient({ modules: { achatsfactures: true, affaires: true } }).actifs, ['affaires']);
  assert.deepEqual(verifierActivation(['console'], { maison: true }).actifs, []);
  assert.deepEqual(verifierActivation(['achatsfactures'], { maison: true }).actifs, ['achatsfactures']);
});

test('7 lecture du document `ecran` : le champ est copié, oublié à la déconnexion ; js/main.js passe par ce filtre et sert « Page introuvable » pour un module éteint', () => {
  const doc = { personnes: [], modules: ['achatsfactures'] };
  remplirComptesMaison(doc);
  const lu = modulesEcranBrut();
  lu.push('affaires');
  assert.deepEqual(modulesEcranBrut(), ['achatsfactures']);
  viderComptesMaison();
  assert.equal(modulesEcranBrut(), undefined);
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /modulesDeLaMaison\(MODULES_TOUS, \{ titulaire: peutVoirConsole\(compte\), brut: modulesEcranBrut\(\), masques: caches\.masques, \.\.\.OPTION_ESSAI \}\)/); // modules cachés (A51, 29/11/2026) ; 27/12/2026 : + l'option du mode d'essai (module témoin), vide hors des émulateurs
  assert.match(main, /if \(!m && accueilMaison\)/);
  assert.match(main, /'Page introuvable'/);
});

// Source des données du Devis (30/11/2026) : champ facultatif `source_devis` de reglages_maison/ecran, fermé par défaut (devisSurSql).
test('SD1 devisSurSql : vrai seulement pour la valeur exacte « sql » avec devis actif ; toute autre source, ou aucun argument : faux', () => {
  assert.equal(SOURCE_DEVIS_SQL, 'sql');
  assert.equal(SOURCE_DEVIS_FIREBASE, 'firebase');
  assert.equal(devisSurSql({ modules: ['devis'], source: 'sql' }), true);
  for (const source of [undefined, null, 'firebase', 'SQL', ' sql', 'sql ', true, 1, {}, []]) {
    assert.equal(devisSurSql({ modules: ['devis'], source }), false, `source ${JSON.stringify(source)}`);
  }
  assert.equal(devisSurSql({ modules: ['devis'] }), false);
  assert.equal(devisSurSql({}), false);
  assert.equal(devisSurSql(), false);
});

test('SD2 devisSurSql : faux même avec « sql » sans champ modules (CRM de Jérôme), pas une liste, liste vide, sans devis ou avec devisbase seul', () => {
  for (const modules of [undefined, null, 'devis', { devis: true }, 42, [], ['achatsfactures'], ['devisbase'], ['inconnu']]) {
    assert.equal(devisSurSql({ modules, source: 'sql' }), false, `modules ${JSON.stringify(modules)}`);
  }
});

test('SD3 devisSurSql : devis et devisbase listés ensemble (dans les deux ordres) + « sql » : vrai, c’est devis qui reste actif (règle incompatibles)', () => {
  assert.ok(verifierActivation(['devis', 'devisbase'], { maison: true }).actifs.includes('devis'));
  assert.equal(devisSurSql({ modules: ['devis', 'devisbase'], source: 'sql' }), true);
  assert.equal(devisSurSql({ modules: ['devisbase', 'devis'], source: 'sql' }), true);
});

// T-PR3.24 : le masquage de la Trésorerie par compte (fonction pure de js/os/comptes-maison.js, la même que celle de js/main.js).
const choixTresorerie = (accueil = null) => ({
  accueil,
  modules: [
    { id: 'tresorerie', entreeMenu: 'tresorerie/tableau', ecrans: [{ route: 'tresorerie/tableau' }] },
    { id: 'console', entreeMenu: 'console/espaces' },
    { id: 'achatsfactures', entreeMenu: 'achatsfactures/liste' },
  ],
});

test('T-PR3.24 masquage : un compte non listé ne voit ni l’entrée ni la route de la Trésorerie ; un compte listé la voit', () => {
  const sans = sansTresorerieSiNonAutorise(choixTresorerie(), { voit: false, moduleDeLaRoute });
  assert.deepEqual(sans.modules.map((m) => m.id), ['console', 'achatsfactures']);
  const avec = sansTresorerieSiNonAutorise(choixTresorerie(), { voit: true, moduleDeLaRoute });
  assert.deepEqual(avec.modules.map((m) => m.id), ['tresorerie', 'console', 'achatsfactures']);
});

test('T-PR3.24 masquage : si l’accueil était la Trésorerie, il passe au premier module visible (ni la Console, ni un module caché), sinon aux réglages', () => {
  const r = sansTresorerieSiNonAutorise(choixTresorerie('tresorerie/tableau'), { voit: false, moduleDeLaRoute });
  assert.equal(r.accueil, 'achatsfactures/liste');
  const cache = sansTresorerieSiNonAutorise(choixTresorerie('tresorerie/tableau'), { voit: false, masques: ['achatsfactures'], moduleDeLaRoute });
  assert.equal(cache.accueil, 'reglages');
  const autre = sansTresorerieSiNonAutorise(choixTresorerie('achatsfactures/liste'), { voit: false, moduleDeLaRoute });
  assert.equal(autre.accueil, 'achatsfactures/liste');
});

// P6.1 : le masquage du Prévisionnel par compte (même fonction pure que la Trésorerie, avec sa propre liste de comptes).
const choixPrevisionnel = (accueil = null) => ({
  accueil,
  modules: [
    { id: 'previsionnel', entreeMenu: 'previsionnel/tableau', ecrans: [{ route: 'previsionnel/tableau' }] },
    { id: 'achatsfactures', entreeMenu: 'achatsfactures/liste' },
  ],
});

test('P6.1 masquage : un compte non listé ne voit ni l’entrée ni la route du Prévisionnel ; l’accueil passe au premier module visible', () => {
  assert.deepEqual(sansPrevisionnelSiNonAutorise(choixPrevisionnel(), { voit: false, moduleDeLaRoute }).modules.map((m) => m.id), ['achatsfactures']);
  assert.deepEqual(sansPrevisionnelSiNonAutorise(choixPrevisionnel(), { voit: true, moduleDeLaRoute }).modules.map((m) => m.id), ['previsionnel', 'achatsfactures']);
  assert.equal(sansPrevisionnelSiNonAutorise(choixPrevisionnel('previsionnel/tableau'), { voit: false, moduleDeLaRoute }).accueil, 'achatsfactures/liste');
  assert.equal(sansPrevisionnelSiNonAutorise(choixPrevisionnel('previsionnel/tableau'), { voit: false, masques: ['achatsfactures'], moduleDeLaRoute }).accueil, 'reglages');
});

test('P6.1 droits (affichage) : le titulaire et les e-mails du champ comptes_previsionnel voient le module ; sans champ, le titulaire seul', () => {
  viderComptesMaison();
  remplirComptesMaison({ comptes_jerome_seul: ['t@x.test'], comptes_previsionnel: ['A@X.test'] });
  assert.equal(voitPrevisionnel('t@x.test'), true);
  assert.equal(voitPrevisionnel('a@x.test'), true);
  assert.equal(voitPrevisionnel('b@x.test'), false);
  assert.equal(voitPrevisionnel(''), false);
  viderComptesMaison();
});
