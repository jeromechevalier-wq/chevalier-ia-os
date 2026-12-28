// Machine à calculer les hausses, PR 2a (22/12/2026) : le passage du jour des carnets (functions/src/base/carnets-passage.js, migration 137). Ce qui se joue SANS base : les lots, les
// arrêts, les reprises, le contrôle et le journal. La vraie base (le rôle porte, la voie robot:routine, NP-26) : outils/base/tests/156_negociation_porte.sql. Aucun réseau, données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceCarnetsPassage, ligneDeJournalCarnets, MESSAGE_ALERTE_CARNETS, SQL_LOT, SQL_ECARTS, TAILLE_LOT, ESSAIS_MAX, BUDGET_PASSAGE_MS, DELAI_REQUETE_PASSAGE_MS, MODULE_ACHATS } from '../functions/src/base/carnets-passage.js';
import { ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { DELAI_REQUETE_CONTROLE_MS, ESSAIS_MAX as ESSAIS_CONTROLE } from '../functions/src/base/repartition-controle.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const erreur = (code, message = 'texte secret de facture 1234', extra = {}) => Object.assign(new Error(message), { code, ...extra });

/** Fausse base : `lots` = la file des réponses de carnets_passage_du_jour (une erreur est levée) ; `ecarts` = les lignes de la vue de contrôle (ou une erreur). */
function monter({ lots = [], ecarts = [], config = async () => ({ espace: 'espace-a' }), modules = async () => [MODULE_ACHATS], horloge = () => 0, ouvrir = null } = {}) {
  const appels = [];
  const journal = [];
  const file = [...lots];
  const ouvrirConnexion = ouvrir ?? (async () => ({
    liberer() {},
    async interroger(sql, valeurs = []) {
      appels.push({ sql, valeurs });
      if (sql === SQL_LOT) { const r = file.shift(); if (r instanceof Error) throw r; return { rows: [{ resultat: r }] }; }
      if (sql === SQL_ECARTS) { if (ecarts instanceof Error) throw ecarts; return { rows: ecarts }; }
      return { rows: [] };
    },
  }));
  const s = creerServiceCarnetsPassage({ lireConfiguration: config, ouvrirConnexion, lireModulesActifs: modules, maintenant: horloge, journal: (e) => journal.push(e) });
  return { s, appels, journal, lignes: () => journal.map((e) => JSON.parse(ligneDeJournalCarnets(e))), nbLots: () => appels.filter((a) => a.sql === SQL_LOT).length };
}
const lot = (traites, refaits, restants) => ({ traites, refaits, restants });
const FINI = lot(0, 0, 0);

describe('le passage du jour des carnets', () => {
  test('NP-23 120 articles : trois lots de 50, une transaction chacun, puis arrêt et lecture de la vue de contrôle', async () => {
    const m = monter({ lots: [lot(50, 50, 70), lot(50, 50, 20), lot(20, 20, 0)] });
    const r = await m.s.passage();
    assert.deepEqual([r.motif, r.lots, r.refaits, r.restants], ['ok', 3, 120, 0]);
    assert.deepEqual(m.appels.filter((a) => a.sql === SQL_LOT).map((a) => a.valeurs), [[TAILLE_LOT], [TAILLE_LOT], [TAILLE_LOT]]);
    assert.equal(m.appels.filter((a) => a.sql === 'begin').length, 3);
    assert.equal(m.appels.filter((a) => a.sql === 'begin read only').length, 1, 'la vue de contrôle : en lecture seule');
    assert.equal(m.appels.filter((a) => a.sql === 'set local role porte').length, 4);
    const reglages = m.appels.find((a) => a.sql.startsWith("select set_config('app.espace_id'")).valeurs;
    assert.deepEqual([reglages[0], reglages[1], reglages[4]], ['espace-a', 'robot:routine', 'robot:routine']);
    assert.equal(m.appels.filter((a) => /statement_timeout', \$1/.test(a.sql)).every((a) => a.valeurs[0] === String(DELAI_REQUETE_PASSAGE_MS)), true);
    assert.equal(m.journal.length, 1, 'une seule ligne de journal');
  });
  test('NP-23 un lot qui ne refait rien arrête la boucle, même s’il reste des articles', async () => {
    const m = monter({ lots: [lot(50, 0, 70), lot(50, 50, 20)], ecarts: [{ sens: 'manque', nombre: 70 }] });
    const r = await m.s.passage();
    assert.deepEqual([m.nbLots(), r.motif, r.restants], [1, 'ecart', 70]);
  });
  test('NP-23 arrêt par le temps : UNE ligne en ERREUR, budget_epuise, avec le nombre restant', async () => {
    let t = 0;
    const m = monter({ lots: Array.from({ length: 50 }, (_, i) => lot(50, 50, 5000 - 50 * i)), horloge: () => { t += 20_000; return t; } });
    const r = await m.s.passage();
    assert.equal(r.motif, 'budget_epuise');
    assert.ok(r.restants > 0 && m.nbLots() < 50);
    assert.deepEqual(m.lignes().map((l) => [l.severity, l.motif, l.restants, l.message]), [['ERROR', 'budget_epuise', r.restants, MESSAGE_ALERTE_CARNETS]]);
    assert.ok(BUDGET_PASSAGE_MS + 2 * DELAI_REQUETE_PASSAGE_MS + ESSAIS_CONTROLE * DELAI_REQUETE_CONTROLE_MS < 720_000, 'le dernier lot, la lecture et le contrôle de la répartition (rejoué) tiennent dans la durée de la fonction');
  });
  test('NP-23 coupure ou interblocage : rejoué, trois essais au plus ; une autre erreur n’est pas rejouée', async () => {
    const ok = monter({ lots: [erreur('40P01'), erreur('ECONNRESET'), lot(3, 3, 0)] });
    assert.deepEqual([(await ok.s.passage()).motif, ok.nbLots()], ['ok', 3]);
    const trop = monter({ lots: [erreur('40P01'), erreur('40P01'), erreur('40P01'), lot(3, 3, 0)] });
    assert.deepEqual([(await trop.s.passage()).motif, trop.nbLots()], ['base_injoignable', ESSAIS_MAX]);
    const autre = monter({ lots: [erreur('P0001', 'secret', { detail: 'carnet_non_refait' }), lot(3, 3, 0)] });
    assert.deepEqual([(await autre.s.passage()).motif, autre.nbLots()], ['panne', 1]);
    assert.equal(autre.lignes()[0].severity, 'ERROR');
    const coupee = monter({ ouvrir: async () => { throw new ErreurConnexionBase('ETIMEDOUT'); } });
    assert.equal((await coupee.s.passage()).motif, 'base_injoignable');
  });

  test('NP-24 un écart restant = ERREUR ; seulement des factures mal datées = INFO avec leur nombre ; rien = INFO', async () => {
    for (const sens of ['manque', 'en_trop', 'total']) {
      const m = monter({ lots: [FINI], ecarts: [{ sens, nombre: 2 }, { sens: 'date_trop_ancienne', nombre: 1 }] });
      await m.s.passage();
      const [l] = m.lignes();
      assert.deepEqual([l.severity, l.motif, l.message, l[sens], l.date_trop_ancienne], ['ERROR', 'ecart', MESSAGE_ALERTE_CARNETS, 2, 1], sens);
    }
    const dates = monter({ lots: [FINI], ecarts: [{ sens: 'date_trop_ancienne', nombre: 4 }] });
    await dates.s.passage();
    assert.deepEqual([dates.lignes()[0].severity, dates.lignes()[0].motif, dates.lignes()[0].date_trop_ancienne], ['INFO', 'ok', 4]);
    const rien = monter({ lots: [FINI] });
    await rien.s.passage();
    assert.deepEqual([rien.lignes()[0].severity, rien.lignes()[0].motif], ['INFO', 'ok']);
    const inconnu = monter({ lots: [FINI], ecarts: [{ sens: 'nouveau_sens', nombre: 1 }] });
    await inconnu.s.passage();
    assert.deepEqual([inconnu.lignes()[0].severity, inconnu.lignes()[0].autres], ['ERROR', 1]);
  });
  test('NP-24 le journal : nombres et codes seulement, jamais un texte de facture', async () => {
    const m = monter({ lots: [erreur('23514')] });
    await m.s.passage();
    const texte = ligneDeJournalCarnets(m.journal[0]);
    assert.ok(!/secret|1234/.test(texte));
    assert.equal(JSON.parse(texte).code, '23514');
    const piege = JSON.parse(ligneDeJournalCarnets({ severity: 'ERROR', message: 'Fournisseur secret', motif: 'un texte libre', code: 'P0001', fournisseur: 'x', manque: '3', total: 1.5, restants: 7 }));
    assert.deepEqual(piege, { severity: 'ERROR', message: MESSAGE_ALERTE_CARNETS, code: 'P0001', restants: 7 });
  });

  test('NP-25 pas de base : fin sans erreur, sans connexion ni ligne de journal', async () => {
    const m = monter({ config: async () => { throw new ConfigurationAbsente('absente'); } });
    assert.equal((await m.s.passage()).motif, 'pas_branchee');
    assert.deepEqual([m.appels.length, m.journal.length], [0, 0]);
    const illisible = monter({ config: async () => { throw new Error('secret'); } });
    assert.equal((await illisible.s.passage()).motif, 'configuration_illisible');
    assert.equal(illisible.lignes()[0].severity, 'ERROR');
  });
  test('NP-25 137 pas installée (fonction, vue ou schéma absents) : fin sans erreur ni ligne de journal', async () => {
    for (const code of ['42883', '42P01', '3F000']) {
      const m = monter({ lots: [erreur(code)] });
      assert.equal((await m.s.passage()).motif, 'pas_installe', code);
      assert.equal(m.journal.length, 0, code);
    }
    const vue = monter({ lots: [FINI], ecarts: erreur('42P01') });
    assert.deepEqual([(await vue.s.passage()).motif, vue.journal.length], ['pas_installe', 0]);
    const droits = monter({ lots: [erreur('42501')] });
    assert.deepEqual([(await droits.s.passage()).motif, droits.lignes()[0].severity], ['acces_refuse', 'ERROR']);
  });
  test('NP-25 module des Achats éteint : fin sans ouvrir la base ; fiche illisible : on continue', async () => {
    const m = monter({ modules: async () => ['devis'] });
    assert.deepEqual([(await m.s.passage()).motif, m.appels.length, m.journal.length], ['module_absent', 0, 0]);
    const illisible = monter({ lots: [FINI], modules: async () => { throw new Error('illisible'); } });
    assert.equal((await illisible.s.passage()).motif, 'ok');
    assert.match(lire('functions/partage/registre.js'), new RegExp(`id: '${MODULE_ACHATS}'`));
  });

  test('NP-23 le déclencheur : chaque nuit à 0 h 40, heure de Paris, sur le compte de la porte, un seul exemplaire ; le fichier n’écrit rien lui-même', () => {
    const m = /export const achatsCarnetsPassage = onSchedule\(\s*\{([^}]*)\}/.exec(lire('functions/src/index.js'));
    assert.ok(m);
    for (const attendu of [/schedule: '40 0 \* \* \*'/, /timeZone: 'Europe\/Paris'/, /region: 'europe-west9'/, /timeoutSeconds: 720/, /memory: '256MiB'/, /maxInstances: 1/, /concurrency: 1/, /compteDeService\('porte-serveur'\)/]) assert.match(m[1], attendu);
    assert.ok(!/secrets/.test(m[1]));
    const code = lire('functions/src/base/carnets-passage.js').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
    assert.ok(!/\b(insert|update|delete)\b/i.test(code));
    assert.deepEqual([...code.matchAll(/public\.(\w+)/g)].map((x) => x[1]), ['carnets_passage_du_jour', 'v_carnets_hausses_ecarts']);
  });
});
