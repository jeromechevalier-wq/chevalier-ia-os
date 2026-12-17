// Modules réservés au titulaire (16/12/2026, PR A) : champ facultatif `modules_jerome_seul` de reglages_maison/ecran, logique pure de js/os/maison-modules.js.
// PR B (écran) : MJ7, MJ8, MJ15 ; parcours dans le navigateur : tests/e2e/modules-jerome-seul.spec.js. Sans réseau ni émulateur, aucune adresse réelle. Le serveur (assistant, compteurs du menu) : tests/modules-jerome-seul-serveur.test.js ; le script : tests/modules-jerome-seul-script.test.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  lireModulesJeromeSeul, modulesReservesEffectifs, sansModulesJeromeSeul, achatsReserves, MODULES_ACHATS, modulesDeLaMaison, moduleDeLaRoute,
} from '../js/os/maison-modules.js';
import { MODULES_DECLARES, GROUPES_MENU } from '../js/os/registre.js';
import { remplirComptesMaison, viderComptesMaison, modulesReservesEcranBrut, modulesEcranBrut, definirModulesRetires, oublierModulesRetires, moduleRetireAuCompte } from '../js/os/comptes-maison.js';

const TOUS = MODULES_DECLARES.map((d) => ({ id: d.id, ...(d.seulJerome ? { seulJerome: true } : {}), ...(d.surReglage ? { surReglage: true } : {}) }));
const ids = (r) => r.modules.map((m) => m.id);
const MAISON = ['affaires', 'projets', 'devis', ...MODULES_ACHATS];
const choix = (accueil) => ({ ...modulesDeLaMaison(TOUS, { titulaire: false, brut: MAISON }), ...(accueil ? { accueil } : {}) });

describe('MJ6 logique pure du réglage « modules_jerome_seul »', () => {
  test('MJ6 lecture : absent, null ou [] = rien ; pas une liste, inconnu, « console » = ignoré + avertissement ; champ « modules » absent = réglage ignoré + avertissement', () => {
    for (const brut of [undefined, null]) assert.deepEqual(lireModulesJeromeSeul(brut, { modulesBrut: MAISON }), { reglage: false, reserves: [], avertissements: [] });
    assert.deepEqual(lireModulesJeromeSeul([], { modulesBrut: MAISON }).reserves, []);
    assert.deepEqual(lireModulesJeromeSeul([], { modulesBrut: MAISON }).avertissements, []);
    for (const brut of ['achatsfactures', { achatsfactures: true }, 42]) {
      const r = lireModulesJeromeSeul(brut, { modulesBrut: MAISON });
      assert.deepEqual(r.reserves, [], JSON.stringify(brut));
      assert.equal(r.avertissements.length, 1);
    }
    const m = lireModulesJeromeSeul([' achatsfactures ', 'console', 'inconnu', 42, 'achatsfactures', 'devis'], { modulesBrut: MAISON });
    assert.deepEqual(m.reserves, ['achatsfactures', 'devis'], 'espaces retirés, doublon ignoré');
    assert.equal(m.avertissements.length, 3, 'console, inconnu, 42');
    for (const modulesBrut of [undefined, null]) {
      const sans = lireModulesJeromeSeul(['achatsfactures'], { modulesBrut });
      assert.equal(sans.reglage, false);
      assert.deepEqual(sans.reserves, []);
      assert.equal(sans.avertissements.length, 1, 'avertissement : champ « modules » absent');
    }
  });

  test('MJ6 titulaire = le MÊME objet ; rien de réservé = le MÊME objet', () => {
    const c = choix();
    assert.equal(sansModulesJeromeSeul(c, { titulaire: true, reserves: ['affaires'] }), c);
    assert.equal(sansModulesJeromeSeul(c, { titulaire: false, reserves: [] }), c);
  });

  test('MJ6 non titulaire : réservés ET dépendants retirés (Affaires réservé → Projets aussi), accueil recalculé', () => {
    const c = choix();
    assert.equal(moduleDeLaRoute(c.accueil), 'affaires', 'accueil de départ : le premier module de la liste');
    const r = sansModulesJeromeSeul(c, { titulaire: false, reserves: ['affaires'] });
    assert.ok(!ids(r).includes('affaires') && !ids(r).includes('projets'));
    assert.ok(ids(r).includes('devis') && ids(r).includes('achatsfactures'));
    assert.equal(r.accueil, MODULES_DECLARES.find((d) => d.id === ids(r).find((id) => MODULES_DECLARES.find((x) => x.id === id).ecrans.length)).ecrans[0].route);
    assert.notEqual(moduleDeLaRoute(r.accueil), 'affaires');
    assert.deepEqual(modulesReservesEffectifs(['affaires'], MAISON), ['affaires', 'projets']);
    assert.deepEqual(modulesReservesEffectifs(['affaires'], ['affaires']), ['affaires'], 'un module éteint n\'est pas entraîné');
  });

  test('MJ6 accueil : jamais un module retiré, caché (A51) ou la Console ; sinon « reglages » ; accueil non touché s\'il reste visible', () => {
    const c = { accueil: 'achatsfactures/liste/a-examiner', modules: [{ id: 'achatsfactures' }, { id: 'console' }, { id: 'devis' }] };
    assert.equal(moduleDeLaRoute(c.accueil), 'achatsfactures');
    const r = sansModulesJeromeSeul(c, { titulaire: false, reserves: ['achatsfactures'] });
    assert.deepEqual(ids(r), ['console', 'devis']);
    assert.equal(moduleDeLaRoute(r.accueil), 'devis');
    const cache = sansModulesJeromeSeul(c, { titulaire: false, reserves: ['achatsfactures'], masques: ['devis'] });
    assert.equal(cache.accueil, 'reglages', 'ni la Console ni un module caché');
    const autre = sansModulesJeromeSeul({ ...c, accueil: 'devis/liste' }, { titulaire: false, reserves: ['achatsfactures'] });
    assert.equal(autre.accueil, 'devis/liste');
  });

  test('MJ6 règle Achats : un seul des cinq modules Achats suffit (achatsReserves) ; les outils eux-mêmes : tests/modules-jerome-seul-serveur.test.js', () => {
    for (const id of MODULES_ACHATS) assert.equal(achatsReserves([id]), true, id);
    assert.equal(achatsReserves(['devis', 'affaires']), false);
    assert.equal(achatsReserves([]), false);
  });

  test('MJ6 les cinq modules Achats sont ceux du groupe de menu « achats » du registre', () => {
    assert.deepEqual([...MODULES_ACHATS].sort(), [...GROUPES_MENU.find((g) => g.id === 'achats').modules].sort());
  });
});

// ---------------------------------------------------------------- PR B (écran) : lecture du champ par l'écran et liens vers un module retiré

describe('MJ7 écran : le champ « modules_jerome_seul » lu et copié comme modules_masques, vidé à la déconnexion', () => {
  test('MJ7 copie (rien ne remonte vers le document lu), absent = undefined, vidé par viderComptesMaison', () => {
    const fiche = { personnes: [], comptes_jerome_seul: ['titulaire@exemple.test'], modules: ['courrier', ...MODULES_ACHATS], modules_jerome_seul: [...MODULES_ACHATS] };
    remplirComptesMaison(fiche);
    const lu = modulesReservesEcranBrut();
    assert.deepEqual(lu, MODULES_ACHATS);
    lu.push('devis');
    assert.deepEqual(modulesReservesEcranBrut(), MODULES_ACHATS, 'copie : la mémoire ne change pas');
    assert.deepEqual(fiche.modules_jerome_seul, MODULES_ACHATS, 'le document lu ne change pas');
    assert.deepEqual(modulesEcranBrut(), ['courrier', ...MODULES_ACHATS], 'le champ `modules` (lu par le Courrier) ne change pas');
    viderComptesMaison();
    assert.equal(modulesReservesEcranBrut(), undefined);
    remplirComptesMaison({ personnes: [], modules_jerome_seul: null });
    assert.equal(modulesReservesEcranBrut(), undefined, 'null = absent');
    remplirComptesMaison({ personnes: [], modules_jerome_seul: 'achatsfactures' });
    assert.equal(modulesReservesEcranBrut(), 'achatsfactures', 'mal formé : rendu tel quel, rangé par lireModulesJeromeSeul (rien de réservé)');
    viderComptesMaison();
  });

  test('MJ15 champ `modules` absent : rien n’est retiré à l’écran, un avertissement', () => {
    remplirComptesMaison({ personnes: [], modules_jerome_seul: [...MODULES_ACHATS] });
    const r = lireModulesJeromeSeul(modulesReservesEcranBrut(), { modulesBrut: modulesEcranBrut() });
    assert.deepEqual(r.reserves, []);
    assert.equal(r.avertissements.length, 1);
    const c = choix();
    assert.equal(sansModulesJeromeSeul(c, { titulaire: false, reserves: r.reserves }), c);
    viderComptesMaison();
  });
});

describe('MJ8 liens d’un autre module vers un module retiré (js/os/comptes-maison.js)', () => {
  test('MJ8 aucune session : rien n’est retiré ; liste posée : seuls ces modules ; oubli = rien', () => {
    oublierModulesRetires();
    assert.equal(moduleRetireAuCompte('achatsfactures'), false);
    definirModulesRetires(modulesReservesEffectifs([...MODULES_ACHATS], ['tresorerie']));
    assert.equal(moduleRetireAuCompte('achatsfactures'), true, 'réservé même s’il n’est pas allumé : jamais de lien vers lui');
    assert.equal(moduleRetireAuCompte('tresorerie'), false);
    assert.equal(moduleRetireAuCompte(null), false, 'route inconnue : le lien reste');
    definirModulesRetires('achatsfactures');
    assert.equal(moduleRetireAuCompte('achatsfactures'), false, 'pas une liste : rien');
    definirModulesRetires(['achatsfactures']);
    oublierModulesRetires();
    assert.equal(moduleRetireAuCompte('achatsfactures'), false);
  });
});
