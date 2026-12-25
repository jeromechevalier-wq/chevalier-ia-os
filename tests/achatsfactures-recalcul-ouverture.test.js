// A2a : la liste des Factures demande le recalcul des contrôles à son ouverture (js/modules/achatsfactures/recalcul-ouverture.js). L'écran est vu dans le navigateur :
// tests/e2e/achatsfactures-recalcul-ouverture.spec.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe, beforeEach, afterEach } from 'node:test';
import { demanderRecalculControles, ACTION_RECALCUL, DUREE_MEMOIRE_RECALCUL_MS } from '../js/modules/achatsfactures/recalcul-ouverture.js';
import { creerClient, estEcriture, surEcritureFaite } from '../js/os/supabase.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
let numero = 0;
function faux({ reponse = async () => ({ ok: true }), ...autres } = {}) {
  const appels = [];
  const cle = `base-${numero += 1}`;
  return { appels, cleBase: () => cle, action: (nom, corps) => { appels.push([nom, corps]); return reponse(); }, ...autres };
}
const erreur = (e) => () => Promise.reject(Object.assign(new Error('donnée à ne pas montrer'), e));

let avertissements;
const avant = console.warn;
beforeEach(() => { avertissements = []; console.warn = (...a) => { avertissements.push(a); }; });
afterEach(() => { console.warn = avant; });

/** Un vrai client (supabase.js) devant une fausse porte : ce que l'écran envoie et ce qu'il comprend. */
const vraiClient = (rendre) => {
  const vus = [];
  const client = creerClient({
    lireConnexion: () => ({ adresseBase: `${['https', ''].join(':')}//base${numero += 1}.exemple.test`, clePublique: 'cle-fictive', espace: 'espace-essai', webhooks: {} }),
    obtenirBadge: async () => ({ jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }),
    fetchImpl: async (url, init) => { vus.push({ chemin: new URL(url).pathname, corps: JSON.parse(init.body) }); return rendre(); },
  });
  return { client, vus };
};
const json = (corps, statut = 200) => () => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });

describe('A2a', () => {
  test('A2a-1 un seul POST, corps vide (la porte n’accepte rien d’autre que l’action)', async () => {
    const { client, vus } = vraiClient(json({ ok: true, traitees: 0, restantes: 0 }));
    await demanderRecalculControles(client);
    assert.deepEqual(vus, [{ chemin: '/action/recalculer_controles', corps: {} }]);
    assert.deepEqual(avertissements, []);
    assert.equal(ACTION_RECALCUL, 'recalculer_controles');
    assert.match(lire('functions/src/base/controles-recalcul.js'), /ACTION_RECALCULER = 'recalculer_controles'/);
  });

  test('A2a-2 la liste n’attend jamais la demande (appel sans await dans ecran.js)', () => {
    const ecran = lire('js/modules/achatsfactures/ecran.js');
    assert.match(ecran, /void demanderRecalculControles\(clientBase\(\)\)/);
    assert.doesNotMatch(ecran, /await demanderRecalculControles/);
    assert.equal(ecran.match(/demanderRecalculControles\(/g).length, 1);
  });

  test('A2a-3 une mémoire de 30 s par base : rien avant, un appel après ; une autre base a la sienne', async () => {
    const c = faux();
    let t = 1000;
    const maintenant = () => t;
    await demanderRecalculControles(c, maintenant);
    t += DUREE_MEMOIRE_RECALCUL_MS - 1;
    await demanderRecalculControles(c, maintenant);
    assert.equal(c.appels.length, 1);
    const autre = faux();
    await demanderRecalculControles(autre, maintenant);
    assert.equal(autre.appels.length, 1);
    t += 1;
    await demanderRecalculControles(c, maintenant);
    assert.equal(c.appels.length, 2);
  });

  test('A2a-4 aucun appel : base Supabase, client sans action, garde fermé', async () => {
    const supa = faux({ estSupabase: () => true });
    const ferme = faux({ recalculControles: false });
    for (const c of [supa, ferme, { cleBase: () => 'x' }, null]) await demanderRecalculControles(c);
    assert.equal(supa.appels.length + ferme.appels.length, 0);
    assert.deepEqual(avertissements, []);
    assert.match(lire('js/os/acces-base.js'), /recalculControlesPermis\(\) \? \{\} : \{ recalculControles: false \}/);
  });

  test('A2a-5 action absente : silence', async () => {
    for (const e of [{ statut: 404 }, { codeServeur: 'action_inconnue' }, { codeServeur: 'relation_inconnue' }, { codeServeur: 'fonction_inconnue' }, { codeServeur: 'action_refusee', statut: 403 }]) {
      await demanderRecalculControles(faux({ reponse: erreur(e) }));
    }
    await demanderRecalculControles(vraiClient(json({ code: 'action_inconnue', message: 'Action inconnue.' }, 404)).client);
    assert.deepEqual(avertissements, []);
  });

  test('A2a-5 autre panne (403, 503, réseau, réponse inattendue) : un avertissement avec le code seul, aucune erreur levée', async () => {
    const cas = [
      [vraiClient(json({ code: 'voie_refusee', message: 'Refusé.' }, 403)).client, 'voie_refusee'],
      [vraiClient(json({ code: 'base_injoignable', message: 'Souci.' }, 503)).client, 'base_injoignable'],
      [vraiClient(() => { throw new TypeError('coupé'); }).client, 'reseau'],
      [vraiClient(json({ traitees: 0 })).client, 'reponse'],
      [faux({ reponse: () => { throw new Error('secret'); } }), 'inconnu'],
    ];
    for (const [client, code] of cas) {
      avertissements = [];
      assert.equal(await demanderRecalculControles(client), undefined);
      assert.deepEqual(avertissements, [['Factures : recalcul des contrôles non demandé', code]]);
    }
  });

  test('A2a-6 l’action compte comme une lecture : les instantanés restent ; un nom voisin reste une écriture', async () => {
    assert.equal(estEcriture('/action/recalculer_controles', {}), false);
    assert.equal(estEcriture('/action/recalculer_controles_bis', {}), true);
    let ecritures = 0;
    const arreter = surEcritureFaite(() => { ecritures += 1; });
    await demanderRecalculControles(vraiClient(json({ ok: true, traitees: 1, restantes: 0 })).client);
    arreter?.();
    assert.equal(ecritures, 0);
  });
});
