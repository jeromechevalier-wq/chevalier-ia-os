// Les tâches des chantiers terminés ou archivés : lues aussi par la copie, en dernier et dans les bornes d'appels et de temps ; leur lecture ouverte à l'écran seulement. Sans réseau : faux fetch, fausse base.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { creerGestionnaireBasePorte, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS } from '../functions/src/base/porte-requetes.js';
import { APPELS_MAX } from '../functions/src/base/tiers-outils.js';
import { CONFIG, MAINTENANT, fausseBase, fauxLogiciel, chantierTiers, service } from './_faux-tiers.js';

const TACHES = 'get-taches-by-chantier-id';
const fin = (base) => base.echanges.at(-1);
const demandees = (appels) => appels.filter((a) => a.nom === TACHES).map((a) => a.corps.chantier_id);
const portees = (base) => base.objets.filter((o) => o.quoi === 'taches').map((o) => o.portee);
const finis = (n) => Array.from({ length: n }, (_, i) => chantierTiers(`f${String(i).padStart(3, '0')}`, { statut: 'Terminé', date_creation: '2026-05-01' }));
const uneTache = (chantiers) => Object.fromEntries(chantiers.map((c) => [c.chantier_id, [{ tache_id: `t-${c.chantier_id}` }]]));
const TROIS = [chantierTiers('c1'), chantierTiers('c2', { statut: 'Terminé' }), chantierTiers('c3', { statut: 'Archivé' })];

describe('les chantiers terminés et archivés', () => {
  for (const action of ['nuit', 'mise_a_jour']) {
    test(`leurs tâches sont lues et rangées (${action})`, async () => {
      const t = service({ logiciel: fauxLogiciel({ chantiers: TROIS, taches: uneTache(TROIS) }) });
      if (action === 'nuit') await t.s.passage();
      else await t.s.executer({ voie: 'navigateur', email: 'lea@exemple.fr' }, { action: 'tiers_mettre_a_jour' });
      assert.deepEqual(portees(t.base), ['c1', 'c2', 'c3']);
    });
  }
  test('ils passent après tout le reste : chantiers en cours, heures', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: TROIS }) });
    await t.s.passage();
    const noms = t.logiciel.appels.map((a) => (a.nom === TACHES ? a.corps.chantier_id : a.nom));
    assert.ok(noms.lastIndexOf('get-lignes-heures') < noms.indexOf('c2'));
    assert.ok(noms.indexOf('c1') < noms.lastIndexOf('get-lignes-heures'));
  });
  test('une lecture vide ne range rien, donc ne retire rien', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: TROIS, taches: { c1: [{ tache_id: 't1' }] } }) });
    await t.s.passage();
    assert.deepEqual(portees(t.base), ['c1']);
    assert.deepEqual(demandees(t.logiciel.appels), ['c1', 'c2', 'c3']);
  });
  for (const [nom, reponse] of [['refus du logiciel', () => new Response('{}')], ['429', () => new Response('x', { status: 429 })]]) {
    test(`${nom} sur un chantier fini : une note, l'étape s'arrête, la copie reste réussie ; la suivante repart après lui`, async () => {
      const t = service({ logiciel: fauxLogiciel({ chantiers: TROIS, taches: uneTache(TROIS), panne: (appel, corps) => (appel === TACHES && corps.chantier_id === 'c2' ? reponse() : null) }) });
      assert.equal((await t.s.passage()).motif, 'reussi');
      assert.deepEqual(demandees(t.logiciel.appels), ['c1', 'c2']);
      assert.deepEqual(portees(t.base), ['c1']);
      assert.deepEqual([fin(t.base).resultat, fin(t.base).raison], ['reussi', null]);
      assert.ok(fin(t.base).detail.notes.some((n) => n.includes('c2') && n.includes('terminé ou archivé')));
      assert.ok(t.journal.every((j) => j.severity !== 'ERROR'));
      t.logiciel.appels.length = 0;
      await t.s.passage();
      assert.deepEqual(demandees(t.logiciel.appels), ['c1', 'c3', 'c2']);
      assert.equal(fin(t.base).resultat, 'reussi');
    });
  }
  test('le même raté sur un chantier en cours reste un échec partiel', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: TROIS, panne: (appel, corps) => (appel === TACHES && corps.chantier_id === 'c1' ? new Response('{}') : null) }) });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'partiel');
  });
});

describe('les bornes', () => {
  test(`jamais plus de ${APPELS_MAX} appels : la suite est remise, sans échec, et reprise à la copie suivante`, async () => {
    const chantiers = finis(400);
    const t = service({ logiciel: fauxLogiciel({ chantiers }) });
    await t.s.passage();
    const premiere = demandees(t.logiciel.appels);
    assert.ok(t.logiciel.appels.length <= APPELS_MAX);
    assert.ok(premiere.length > 200 && premiere.length < 400);
    assert.deepEqual([fin(t.base).resultat, fin(t.base).raison], ['reussi', null]);
    assert.ok(fin(t.base).detail.notes.some((n) => n.includes(`${400 - premiere.length} chantiers terminés ou archivés`)));
    t.logiciel.appels.length = 0;
    await t.s.passage();
    const seconde = demandees(t.logiciel.appels);
    assert.equal(seconde[0], chantiers[premiere.length].chantier_id);
    assert.equal(new Set([...premiere, ...seconde]).size, 400);
  });
  test('les nouveaux essais comptent aussi : une panne répétée ne fait pas dépasser la borne', async () => {
    // Chaque chantier ne répond qu'au troisième essai.
    let essais = 0;
    const t = service({ logiciel: fauxLogiciel({ chantiers: finis(200), panne: (nom) => (nom === TACHES && (essais += 1) % 3 ? new Response('x', { status: 503 }) : null) }) });
    await t.s.passage();
    assert.ok(t.logiciel.appels.length > APPELS_MAX - 3 && t.logiciel.appels.length <= APPELS_MAX);
    assert.notEqual(fin(t.base).raison, 'trop_d_appels');
  });
  for (const [action, budget] of [['nuit', 510_000], ['mise_a_jour', 90_000]]) {
    test(`le temps (${action}) : on s'arrête avant la fin du budget, sans « trop long »`, async () => {
      let horloge = MAINTENANT;
      const t = service({ maintenant: () => horloge, logiciel: fauxLogiciel({ chantiers: finis(300), panne: (nom) => { if (nom === TACHES) horloge += 5000; return null; } }) });
      if (action === 'nuit') await t.s.passage();
      else await t.s.executer({ voie: 'navigateur', email: 'lea@exemple.fr' }, { action: 'tiers_mettre_a_jour' });
      assert.ok(demandees(t.logiciel.appels).length > 0);
      assert.ok(horloge - MAINTENANT <= budget - 55_000);
      assert.deepEqual([fin(t.base).resultat, fin(t.base).raison], ['reussi', null]);
    });
  }
});

describe('lire les tâches : l’écran seulement', () => {
  async function demander(entetes, autorise = true) {
    const lu = [];
    const ouvrir = async () => ({
      async interroger(sql) {
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [{ relation: 'v_taches_tiers', colonne: 'chantier_id', type: 'uuid' }] };
        if (sql.includes('v_taches_tiers')) lu.push(sql);
        return { rows: [] };
      },
      liberer() {},
    });
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64),
      verifierJeton: async () => ({ email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: CONFIG.espace }),
      estCompteAutorise: async () => autorise, ouvrirConnexion: ouvrir, originesParDefaut: () => [CONFIG.origines[0]], stockage: {}, servicesEcran: [],
    });
    const url = '/rest/v1/v_taches_tiers?chantier_id=eq.00000000-0000-0000-0000-000000000001';
    const res = { statut: null, status(s) { this.statut = s; return this; }, set() { return this; }, send() { return this; }, end() { return this; } };
    await g({ method: 'GET', originalUrl: url, url, headers: entetes, get: (n) => entetes[n.toLowerCase()] }, res);
    return { statut: res.statut, lu: lu.length };
  }
  const NAV = { authorization: 'Bearer bon', origin: CONFIG.origines[0] };
  test('compte autorisé à l’écran : lu ; compte non autorisé et n8n : 403 avant la base', async () => {
    assert.deepEqual(await demander(NAV), { statut: 200, lu: 1 });
    assert.deepEqual(await demander(NAV, false), { statut: 403, lu: 0 });
    assert.deepEqual(await demander({ 'x-porte-cle': 'n'.repeat(64) }), { statut: 403, lu: 0 });
  });
  test('et l’assistant d’une personne (L5-B : il choisit la tâche d’une facture)', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_taches_tiers'));
    assert.ok(LECTURES_ASSISTANT.includes('v_taches_tiers'));
  });
});
