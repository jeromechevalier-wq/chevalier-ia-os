// « Visible par : Personne / Moi seul / Tout le monde » (D11, 17/12/2026) : colonne de Réglages › Modules actifs (vue catalogue du titulaire), lue dans les champs existants
// `modules_masques` (Personne) et `modules_jerome_seul` (Moi seul) de reglages_maison/ecran (aucun nouveau champ). Logique pure de js/os/maison-modules.js ; parcours dans le navigateur : tests/e2e/modules-visible-par.spec.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { visibiliteDesModules, modulesTitulaireSeulEffectifs, lireModulesJeromeSeul, modulesReservesEffectifs, modulesDeLaMaison, sansModulesJeromeSeul, MODULES_ACHATS } from '../js/os/maison-modules.js';
import { MODULES_DECLARES, interrupteursDeLaMaison } from '../js/os/registre.js';

const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
const MAISON = ['courrier', 'tresorerie', ...MODULES_ACHATS];

describe('VP1 « Visible par » d’une ligne', () => {
  test('VP1 module seul : réservé = « moi », sinon « tous » ; ligne éteinte = « tous » (son choix ne compte pas)', () => {
    const effectifs = modulesReservesEffectifs(['tresorerie'], MAISON);
    assert.deepEqual(visibiliteDesModules(['tresorerie'], { actifs: MAISON, effectifs }), { valeur: 'moi', reserves: ['Trésorerie'], caches: [], partiel: false });
    assert.deepEqual(visibiliteDesModules(['courrier'], { actifs: MAISON, effectifs }), { valeur: 'tous', reserves: [], caches: [], partiel: false });
    assert.equal(visibiliteDesModules(['devis'], { actifs: MAISON, effectifs: ['devis'] }).valeur, 'tous', 'éteint : rien d’allumé, rien de réservé');
  });

  test('VP1 bloc Achats : tous réservés = « moi » ; une partie = « partie » avec les noms ; aucun = « tous »', () => {
    const tout = modulesReservesEffectifs(MODULES_ACHATS, MAISON);
    assert.equal(visibiliteDesModules(MODULES_ACHATS, { actifs: MAISON, effectifs: tout }).valeur, 'moi');
    const partie = visibiliteDesModules(MODULES_ACHATS, { actifs: MAISON, effectifs: ['achatsfactures'] });
    assert.equal(partie.valeur, 'partie');
    assert.equal(partie.reserves.length, 1);
    assert.equal(visibiliteDesModules(MODULES_ACHATS, { actifs: MAISON, effectifs: [] }).valeur, 'tous');
  });

  test('VP1 champ absent, champ « modules » absent ou valeur mal formée : tout est « Tout le monde »', () => {
    for (const [brut, modulesBrut] of [[undefined, MAISON], [null, MAISON], [['tresorerie'], undefined], ['tresorerie', MAISON], [{ tresorerie: true }, MAISON], [['inconnu'], MAISON]]) {
      const effectifs = modulesTitulaireSeulEffectifs(brut, { modulesBrut, actifs: MAISON });
      assert.deepEqual(effectifs, modulesReservesEffectifs(lireModulesJeromeSeul(brut, { modulesBrut }).reserves, MAISON));
      for (const l of interrupteursDeLaMaison(MAISON, { catalogue: true })) assert.equal(visibiliteDesModules(l.modules, { actifs: MAISON, effectifs }).valeur, 'tous', `${JSON.stringify(brut)} ${l.id}`);
    }
  });

  test('VP1 modulesTitulaireSeulEffectifs : un module bien formé est lu (même résultat que la lecture du réglage)', () => {
    assert.deepEqual(modulesTitulaireSeulEffectifs(['tresorerie'], { modulesBrut: MAISON, actifs: MAISON }), ['tresorerie']);
  });

  test('VP1 une ligne par bloc du catalogue, dans l’ordre des interrupteurs : une seule ligne « moi » quand un seul module est réservé', () => {
    const effectifs = modulesReservesEffectifs(['tresorerie'], MAISON);
    const valeurs = interrupteursDeLaMaison(MAISON, { catalogue: true }).map((l) => [l.id, visibiliteDesModules(l.modules, { actifs: MAISON, effectifs }).valeur]);
    assert.deepEqual(valeurs.filter(([, v]) => v === 'moi').map(([id]) => id), ['tresorerie']);
  });
});

describe('VP2 un module « Moi seul » et les comptes', () => {
  const maison = (titulaire, reserves) => {
    const choix = modulesDeLaMaison(TOUS, { titulaire, brut: ['tresorerie', 'courrier'] });
    return sansModulesJeromeSeul(choix, { titulaire, reserves });
  };
  test('VP2 non titulaire : le module « Moi seul » sort, l’accueil saute au premier module visible', () => {
    const r = maison(false, ['tresorerie']);
    assert.ok(!r.modules.some((m) => m.id === 'tresorerie'));
    assert.ok(r.modules.some((m) => m.id === 'courrier'));
    assert.ok(!r.accueil.startsWith('tresorerie'), r.accueil);
    assert.ok(r.accueil.startsWith('courrier'), r.accueil);
  });
  test('VP2 titulaire : rien ne change (le même objet)', () => {
    const choix = modulesDeLaMaison(TOUS, { titulaire: true, brut: ['tresorerie', 'courrier'] });
    assert.equal(sansModulesJeromeSeul(choix, { titulaire: true, reserves: ['tresorerie'] }), choix);
  });
  test('VP2 tous les modules « Moi seul » : accueil = Réglages, jamais un écran blanc', () => {
    assert.equal(maison(false, ['tresorerie', 'courrier']).accueil, 'reglages');
  });
});

describe('VP6 trois cases : « Personne » (modules_masques) l’emporte sur « Moi seul »', () => {
  test('VP6 module seul caché = « personne » ; caché ET réservé = « personne » (pas « moi ») ; réservé seul = « moi » ; ni l’un ni l’autre = « tous »', () => {
    const effectifs = modulesReservesEffectifs(['tresorerie'], MAISON);
    assert.deepEqual(visibiliteDesModules(['courrier'], { actifs: MAISON, effectifs, masques: ['courrier'] }), { valeur: 'personne', reserves: [], caches: ['Courrier'], partiel: false });
    assert.deepEqual(visibiliteDesModules(['tresorerie'], { actifs: MAISON, effectifs, masques: ['tresorerie'] }), { valeur: 'personne', reserves: [], caches: ['Trésorerie'], partiel: false });
    assert.equal(visibiliteDesModules(['tresorerie'], { actifs: MAISON, effectifs, masques: ['courrier'] }).valeur, 'moi');
    assert.equal(visibiliteDesModules(['courrier'], { actifs: MAISON, effectifs, masques: [] }).valeur, 'tous');
  });

  test('VP6 bloc Achats : un seul sous-module caché = « personne », en partie, avec son nom ; les réservés non cachés restent listés', () => {
    const r = visibiliteDesModules(MODULES_ACHATS, { actifs: MAISON, effectifs: ['achatsfactures', 'tableauachats'], masques: ['tableauachats'] });
    assert.equal(r.valeur, 'personne');
    assert.equal(r.partiel, true);
    assert.equal(r.caches.length, 1);
    assert.equal(r.reserves.length, 1, 'le module réservé ET caché n’est compté qu’une fois, dans « Personne »');
    const tout = visibiliteDesModules(MODULES_ACHATS, { actifs: MAISON, effectifs: [], masques: MODULES_ACHATS });
    assert.equal(tout.valeur, 'personne');
    assert.equal(tout.partiel, false);
  });

  test('VP6 ligne éteinte : un module caché mais éteint ne compte pas (« tous », sans effet)', () => {
    assert.equal(visibiliteDesModules(['devis'], { actifs: MAISON, effectifs: [], masques: ['devis'] }).valeur, 'tous');
  });

  test('VP6 un module caché reste une ligne du catalogue du titulaire (allumé), avec « personne »', () => {
    const lignes = interrupteursDeLaMaison(MAISON, { catalogue: true });
    const courrier = lignes.find((l) => l.id === 'courrier');
    assert.ok(courrier && courrier.actif);
    assert.equal(visibiliteDesModules(courrier.modules, { actifs: MAISON, effectifs: [], masques: ['courrier'] }).valeur, 'personne');
  });
});
