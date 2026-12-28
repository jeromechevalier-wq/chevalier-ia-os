// Porte `comptageMensuel` (rapport mensuel, étape 1) : contrôles d'entrée, réponse faite de nombres seulement, transaction en lecture seule. Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerPorteComptageMensuel, ligneDeJournalComptage, SQL_FACTURES, SQL_BONS, SQL_COUTS_IA } from '../functions/src/base/comptage-mensuel.js';
import { ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { validerReglagesMaison } from '../functions/src/securite/reglages-maison.js';

const COMPTE = 'robot-rapport@projet-essai.iam.gserviceaccount.com';
const AUDIENCE = 'https://exemple.test/comptageMensuel';

function monter({ compte = COMPTE, charge = { aud: AUDIENCE, email: COMPTE, email_verified: true }, configuration = async () => ({ espace: 'espace-essai' }) } = {}) {
  const requetes = [];
  let lectures = 0;
  const porte = creerPorteComptageMensuel({
    verifierJeton: async (jeton) => { if (jeton !== 'bon') throw new Error('jeton refusé'); return charge; },
    audience: () => AUDIENCE,
    compteRobot: async () => { lectures += 1; return compte; },
    lireConfiguration: configuration,
    ouvrirConnexion: async () => ({
      interroger: async (sql, valeurs) => {
        requetes.push({ sql, valeurs });
        if (sql === SQL_FACTURES) return { rows: [{ n: 12 }] };
        if (sql === SQL_BONS) return { rows: [{ n: 4 }] };
        if (sql === SQL_COUTS_IA) return { rows: [{ eur: 1.25, appels: 30, sans_prix: 2 }] };
        return { rows: [] };
      },
      liberer() {},
    }),
  });
  const appeler = async ({ methode = 'POST', jeton = 'bon', corps = { mois: '2026-11' } } = {}) => {
    const res = { code: 0, corps: null, status(c) { this.code = c; return this; }, json(o) { this.corps = o; return this; } };
    await porte({ method: methode, body: corps, get: () => jeton }, res);
    return res;
  };
  return { appeler, requetes, lectures: () => lectures };
}

test('la porte ne renvoie que des nombres, lus en lecture seule sous le rôle robot_comptage', async () => {
  const m = monter();
  const r = await m.appeler();
  assert.equal(r.code, 200);
  assert.deepEqual(r.corps, { factures: 12, bons_livraison: 4, cout_ia_eur: 1.25, appels_ia: 30, appels_sans_prix: 2 });
  for (const v of Object.values(r.corps)) assert.equal(typeof v, 'number');
  const sql = m.requetes.map((q) => q.sql);
  assert.equal(sql[0], 'begin isolation level repeatable read read only');
  assert.equal(sql[1], 'set local role robot_comptage');
  assert.equal(m.requetes[2].valeurs[0], 'espace-essai');
  assert.equal(sql.at(-1), 'commit');
  for (const q of m.requetes.filter((x) => [SQL_FACTURES, SQL_BONS, SQL_COUTS_IA].includes(x.sql))) assert.deepEqual(q.valeurs, ['2026-11-01']);
});

test('sans le bon jeton : refus, rien de lu (ni fiche ni base)', async () => {
  for (const [options, appel] of [
    [{}, { methode: 'GET' }], [{}, { jeton: '' }], [{}, { jeton: 'faux' }],
    [{ charge: { aud: 'https://ailleurs.test', email: COMPTE, email_verified: true } }, {}],
    [{ charge: { aud: AUDIENCE, email: COMPTE, email_verified: false } }, {}],
  ]) {
    const m = monter(options);
    assert.equal((await m.appeler(appel)).code, 403);
    assert.equal(m.lectures(), 0);
    assert.equal(m.requetes.length, 0);
  }
});

test('un autre compte est refusé ; sans compte réglé la porte est inerte', async () => {
  const autre = monter({ charge: { aud: AUDIENCE, email: 'autre@projet-essai.iam.gserviceaccount.com', email_verified: true } });
  assert.equal((await autre.appeler()).code, 403);
  const inerte = monter({ compte: '' });
  assert.equal((await inerte.appeler()).code, 404);
  assert.equal(autre.requetes.length + inerte.requetes.length, 0);
});

test('un mois mal formé ou un champ en plus est refusé avant la base', async () => {
  const m = monter();
  for (const corps of [undefined, null, 'texte', [], {}, { mois: '2026-13' }, { mois: '2026-1' }, { mois: '2026-11-01' }, { mois: ['2026-11'] }, { mois: "2026-11'; drop" }, { mois: '2026-11', espace: 'x' }]) {
    assert.equal((await m.appeler({ corps: corps === undefined ? '' : corps })).code, 400, JSON.stringify(corps));
  }
  assert.equal(m.requetes.length, 0);
});

test('base non branchée : 503, sans détail', async () => {
  const m = monter({ configuration: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
  const r = await m.appeler();
  assert.equal(r.code, 503);
  assert.doesNotMatch(JSON.stringify(r.corps), /secret/);
});

test('fiche de la maison : seul un compte de service bien formé est retenu, un champ faux ne ferme rien', () => {
  assert.equal(validerReglagesMaison({ comptage_robot_compte: ` ${COMPTE} ` }).comptage_robot_compte, COMPTE);
  for (const v of ['jean@exemple.test', 12, '', undefined]) assert.equal(validerReglagesMaison({ comptage_robot_compte: v }).comptage_robot_compte, undefined);
});

test('chaque requête filtre sur l\'espace, au mois de Paris, et le test de base joue la même requête', () => {
  const base = readFileSync(new URL('../outils/base/tests/228_comptage_mensuel.sql', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const sql of [SQL_FACTURES, SQL_BONS, SQL_COUTS_IA]) {
    assert.match(sql, /\.espace_id = public\.espace_courant\(\)/);
    assert.match(sql, /at time zone 'Europe\/Paris'/);
    assert.ok(base.includes(sql.replace(/\s+/g, ' ')), 'le test de base 228 doit préparer cette requête mot pour mot');
  }
});

test('le journal ne porte que le statut', () => {
  assert.equal(ligneDeJournalComptage({ statut: 'ok', autre: 'x' }), '{"severity":"INFO","message":"comptage-mensuel ok"}');
});
