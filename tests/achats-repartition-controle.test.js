// Le contrôle de nuit de la répartition rangée (functions/src/base/repartition-controle.js, vue de la migration 108). Ce qui se joue SANS base : la lecture, les pannes, le
// journal, le branchement. La vraie base (rôle porte) : outils/base/tester-repartition.mjs (CR-1). Aucun réseau, données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceControleRepartition, ligneDeJournalRepartition, MESSAGE_ALERTE_REPARTITION, SQL_ECARTS, ESSAIS_MAX, MODULE_ACHATS } from '../functions/src/base/repartition-controle.js';
import { ConfigurationAbsente } from '../functions/src/base/porte-base.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const erreur = (code) => Object.assign(new Error('texte secret 1234'), { code });

/** Fausse base : `ecarts()` rend les lignes de la vue (ou lève). */
function monter({ ecarts = () => [], config = async () => ({ espace: 'espace-a' }), modules = async () => [MODULE_ACHATS] } = {}) {
  const appels = [];
  const journal = [];
  const s = creerServiceControleRepartition({
    lireConfiguration: config, lireModulesActifs: modules, maintenant: () => 0, journal: (e) => journal.push(e),
    ouvrirConnexion: async () => ({ liberer() {}, async interroger(sql) { appels.push(sql); return { rows: sql === SQL_ECARTS ? ecarts() : [] }; } }),
  });
  return { s, appels, journal, lignes: () => journal.map((e) => JSON.parse(ligneDeJournalRepartition(e))) };
}

describe('le contrôle de nuit de la répartition rangée', () => {
  test('vue vide : une seule lecture, en lecture seule, une ligne INFO', async () => {
    const m = monter();
    assert.equal((await m.s.controle()).motif, 'ok');
    assert.deepEqual([m.appels.filter((a) => a === SQL_ECARTS).length, m.appels.filter((a) => a === 'begin read only').length, m.appels.filter((a) => a === 'begin').length], [1, 1, 0]);
    assert.deepEqual(m.lignes().map((l) => [l.severity, l.motif]), [['INFO', 'ok']]);
  });
  test('un écart : UNE ligne en ERREUR avec des nombres seulement', async () => {
    const m = monter({ ecarts: () => [{ sens: 'manque', nombre: 2 }, { sens: 'en_trop', nombre: 1 }] });
    const r = await m.s.controle();
    assert.deepEqual([r.motif, r.manque, r.en_trop], ['ecart', 2, 1]);
    assert.deepEqual(m.lignes().map((l) => [l.severity, l.motif, l.manque, l.message]), [['ERROR', 'ecart', 2, MESSAGE_ALERTE_REPARTITION]]);
  });
  test('échec : ERREUR (code simple, jamais le texte) ; 108 absente, pas de base ou module éteint : rien', async () => {
    const panne = monter({ ecarts: () => { throw erreur('57014'); } });
    assert.equal((await panne.s.controle()).motif, 'panne');
    assert.equal(panne.lignes()[0].severity, 'ERROR');
    assert.ok(!/secret|1234/.test(ligneDeJournalRepartition(panne.journal[0])));
    const droits = monter({ ecarts: () => { throw erreur('42501'); } });
    assert.equal((await droits.s.controle()).motif, 'acces_refuse');
    for (const [m, motif] of [[monter({ ecarts: () => { throw erreur('42P01'); } }), 'pas_installe'], [monter({ config: async () => { throw new ConfigurationAbsente('x'); } }), 'pas_branchee'], [monter({ modules: async () => ['devis'] }), 'module_absent']]) {
      assert.equal((await m.s.controle()).motif, motif);
      assert.equal(m.journal.length, 0, motif);
    }
  });
  test('coupure : rejouée, trois essais au plus', async () => {
    let n = 0;
    const m = monter({ ecarts: () => { n += 1; throw erreur('ECONNRESET'); } });
    assert.deepEqual([(await m.s.controle()).motif, n], ['base_injoignable', ESSAIS_MAX]);
  });
  test('branché dans le passage de nuit, après les carnets ; le fichier n’écrit rien', () => {
    assert.match(lire('functions/src/index.js'), /await serviceCarnetsPassage\.passage\(\); await serviceControleRepartition\.controle\(\);/);
    const code = lire('functions/src/base/repartition-controle.js').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
    assert.ok(!/\b(insert|update|delete)\b/i.test(code));
  });
});
