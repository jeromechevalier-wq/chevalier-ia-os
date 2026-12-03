// Optimisation du chargement, étape 1 + vérification serveur de l'étape 2 : une ligne de journal par lecture réussie de la porte (nom de la vue et nombres seulement),
// et la lecture sans « Prefer: count=exact » ne lance aucun count(*). Faux `pg`, horloge qui avance : aucune connexion réelle, données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { creerGestionnaireBasePorte, validerConfiguration, ligneDeJournalPorte } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const MAIL = 'essai@exemple.test';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const RELATIONS = ['id:uuid', 'numero:text', 'statut:text', 'email_message_id:text', 'espace_id:text'].map((c) => ({ relation: 'factures', colonne: c.split(':')[0], type: c.split(':')[1] }));
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };

function mise({ lignes = [{ id: 'u1', numero: MAIL }], echec = null, pas = 7, ouvertureLente = 0 } = {}) {
  const sqls = [];
  let t = 1_800_000_000_000;
  const maintenant = () => { t += pas; return t; };
  const ouvrir = async () => { t += ouvertureLente; return {
    async interroger(sql) {
      sqls.push(sql);
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (echec && sql.startsWith('select "')) throw echec;
      if (sql.startsWith('select count')) return { rows: [{ total: 12 }] };
      return { rows: lignes };
    },
    liberer() {},
  }; };
  const evenements = [];
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64),
    verifierJeton: async () => ({ email: MAIL, email_verified: true, role: 'authenticated', espace_base: ESPACE }),
    estCompteAutorise: async () => true, ouvrirConnexion: ouvrir, originesParDefaut: () => [ORIGINE],
    stockage: { async ecrire() {}, async lire() { return null; } }, maintenant, journal: (e) => evenements.push(e),
  });
  return { gestionnaire, evenements, sqls };
}
async function lire(m, url, entetes = NAV) {
  const res = { statut: null, entetes: {}, corps: undefined, status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(b) { this.corps = b; return this; }, end() { return this; } };
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  await m.gestionnaire({ method: 'GET', originalUrl: url, url, headers: h, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}

describe('P1 · durées dans le journal de la porte', () => {
  test('P1.1 une lecture réussie écrit une ligne : vue, décalage, lignes, attente, lecture, comptage, total', async () => {
    const m = mise({ lignes: [{ id: 'u1' }, { id: 'u2' }], ouvertureLente: 40 });
    const r = await lire(m, '/rest/v1/factures?select=id&order=id.asc&limit=1000&offset=0', { ...NAV, Prefer: 'count=exact' });
    assert.equal(r.statut, 200);
    assert.equal(m.evenements.length, 1);
    const e = m.evenements[0];
    assert.equal(e.vue, 'factures');
    assert.equal(e.offset, 0);
    assert.equal(e.lignes, 2);
    assert.ok(e.attenteMs >= 40, `attente ${e.attenteMs}`);
    assert.ok(e.lectureMs > 0 && e.comptageMs > 0 && e.totalMs >= e.lectureMs + e.comptageMs);
    const ligne = JSON.parse(ligneDeJournalPorte(e));
    assert.equal(ligne.severity, 'INFO');
    assert.deepEqual(Object.keys(ligne).sort(), ['attenteMs', 'comptageMs', 'lectureMs', 'lignes', 'message', 'offset', 'severity', 'totalMs', 'vue']);
  });
  test('P1.1b sans comptage demandé : comptageMs absent de la ligne, aucun count(*)', async () => {
    const m = mise();
    await lire(m, '/rest/v1/factures?select=id&order=id.asc&limit=10&offset=1000');
    const ligne = JSON.parse(ligneDeJournalPorte(m.evenements[0]));
    assert.equal('comptageMs' in ligne, false);
    assert.equal(ligne.offset, 1000);
  });
  test('P1.2 aucune valeur métier dans la ligne : ni e-mail (lignes, filtre, appelant), ni filtre, ni adresse, ni espace', async () => {
    const m = mise({ lignes: [{ id: 'u1', numero: MAIL, email_message_id: MAIL }] });
    await lire(m, `/rest/v1/factures?select=id,numero&email_message_id=eq.${MAIL}&order=id.asc`, { ...NAV, Prefer: 'count=exact' });
    assert.equal(m.evenements.length, 1);
    const texte = ligneDeJournalPorte(m.evenements[0]);
    for (const interdit of [MAIL, 'exemple.test', ESPACE, 'email_message_id', 'eq.', 'Bearer', 'numero']) assert.equal(texte.includes(interdit), false, interdit);
    // même si un appelant mal avisé passait d'autres champs ou des textes à la place de nombres, rien ne sort de la liste blanche
    const sale = JSON.parse(ligneDeJournalPorte({ voie: 'navigateur', action: 'table', statut: 200, vue: 'factures', lignes: MAIL, offset: '5', email: MAIL, filtre: 'x=eq.1', espace: ESPACE, attenteMs: NaN, lectureMs: Infinity }));
    assert.deepEqual(Object.keys(sale).sort(), ['message', 'severity', 'vue']);
    assert.equal(JSON.parse(ligneDeJournalPorte({ voie: 'navigateur', action: 'table', statut: 200, vue: `${MAIL}; drop`, lignes: 3 })).vue, undefined);
  });
  test('P1.3 une erreur écrit toujours sa ligne d’avant (voie, action, statut, code), et pas de ligne de lecture réussie', async () => {
    const m = mise({ echec: new Error('boom') });
    const r = await lire(m, '/rest/v1/factures?select=id');
    assert.equal(r.statut, 500);
    assert.equal(m.evenements.length, 1);
    assert.equal(m.evenements[0].statut, 500);
    assert.equal(m.evenements[0].vue, undefined);
    assert.equal(JSON.parse(ligneDeJournalPorte(m.evenements[0])).message, 'basePorte navigateur table 500');
  });
  test('P1.4 une ligne par demande, pas une par ligne de donnée', async () => {
    const m = mise({ lignes: Array.from({ length: 300 }, (_, i) => ({ id: `u${i}` })) });
    await lire(m, '/rest/v1/factures?select=id&limit=1000');
    assert.equal(m.evenements.length, 1);
    assert.equal(m.evenements[0].lignes, 300);
  });
});

describe('P1.5 · le statut du journal est celui de la réponse', () => {
  test('P1.5 une réponse 406 (une seule ligne attendue, plusieurs rendues) n’écrit pas de ligne « 200 »', async () => {
    const m = mise({ lignes: [{ id: 'u1' }, { id: 'u2' }] });
    const r = await lire(m, '/rest/v1/factures?select=id', { ...NAV, Accept: 'application/vnd.pgrst.object+json' });
    assert.equal(r.statut, 406);
    assert.equal(m.evenements.some((e) => e.statut === 200), false);
  });
  test('P1.5b une réponse 200 écrit une ligne 200 avec la vue', async () => {
    const m = mise();
    await lire(m, '/rest/v1/factures?select=id');
    assert.equal(m.evenements.length, 1);
    assert.equal(m.evenements[0].statut, 200);
  });
});

describe('P2 (serveur) · sans en-tête de comptage, la porte ne lance pas count(*)', () => {
  test('P2.10 GET sans Prefer : une seule requête SQL de lecture, aucun count(*), Content-Range « …/* »', async () => {
    const m = mise({ lignes: [{ id: 'u1' }] });
    const r = await lire(m, '/rest/v1/factures?select=id&order=id.asc&limit=1000&offset=1000');
    assert.equal(r.statut, 200);
    const lectures = m.sqls.filter((s) => s.startsWith('select "'));
    assert.equal(lectures.length, 1);
    assert.equal(m.sqls.some((s) => /count\(\*\)/.test(s)), false);
    assert.equal(r.entetes['Content-Range'], '1000-1000/*');
  });
  test('P2.10b avec Prefer: count=exact : la lecture ET le comptage (comportement gardé pour la 1re page et pour compter)', async () => {
    const m = mise();
    const r = await lire(m, '/rest/v1/factures?select=id&order=id.asc&limit=1000&offset=0', { ...NAV, Prefer: 'count=exact' });
    assert.equal(m.sqls.filter((s) => /count\(\*\)/.test(s)).length, 1);
    assert.match(r.entetes['Content-Range'], /\/12$/);
  });
});
