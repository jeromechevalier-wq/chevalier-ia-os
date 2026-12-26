// Module « Visites », PR 1 : le service (faux PostgreSQL, faux stockage), et la fonction appelable. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerVisitesBase, photoRecue, SQL_VISITES } from '../functions/src/base/visites-base.js';
import { creerAppelVisitesBase } from '../functions/src/visitesbase-appel.js';

const V = '11111111-1111-4111-8111-111111111111';
const E = '22222222-2222-4222-8222-222222222222';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const ECRAN = { voie: 'navigateur', email: 'alice@exemple.test', mentions: { role: 'authenticated', espace_base: 'essai' } };

function monter({ allume = true, deja = false, stockageEnPanne = false } = {}) {
  const requetes = []; const fichiers = [];
  const cx = {
    interroger: async (sql, valeurs) => {
      requetes.push({ sql, valeurs });
      if (sql === SQL_VISITES.envoyer) return { rows: [{ r: { deja, visite_id: V, demande_id: E, numero: 1 } }] };
      return { rows: [] };
    },
    liberer: () => {},
  };
  const service = creerVisitesBase({
    lireConfiguration: async () => ({ espace: 'essai', bucket: 'reserve-essai' }),
    ouvrirConnexion: async () => cx,
    moduleAllume: async () => allume,
    estCompteAutorise: async (e) => e === 'alice@exemple.test',
    stockage: { ecrire: async (bucket, nom) => { if (stockageEnPanne) throw new Error('panne'); fichiers.push(`${bucket}/${nom}`); }, lire: async () => null },
  });
  return { service, requetes, fichiers };
}
const envoi = (plus) => ({ action: 'envoyer', visite_id: V, element_id: E, ...plus });
const code = (c) => (e) => e.code === c;

test('module éteint, n8n et demande mal formée : refus avant la base', async () => {
  const eteint = monter({ allume: false });
  await assert.rejects(eteint.service.executer(ECRAN, { action: 'lister_visites' }), code('module_eteint'));
  const m = monter();
  await assert.rejects(m.service.executer({ voie: 'n8n', email: 'alice@exemple.test' }, { action: 'lister_visites' }), code('voie_refusee'));
  await assert.rejects(m.service.executer(ECRAN, { action: 'lister_visites', espace: 'autre' }), code('demande_invalide'));
  await assert.rejects(m.service.executer(ECRAN, envoi({ genre: 'texte', texte: 'a', photo: JPEG })), code('demande_invalide'));
  await assert.rejects(m.service.executer({ ...ECRAN, mentions: { role: 'authenticated', espace_base: 'autre' } }, { action: 'lister_visites' }), code('acces_refuse'));
  assert.equal(eteint.requetes.length + m.requetes.length, 0);
});

test('photo : format lu dans les octets, chemin fabriqué par le serveur, un renvoi ne réécrit pas', async () => {
  assert.throws(() => photoRecue(Buffer.from('<svg/>').toString('base64')), code('photo_refusee'));
  const m = monter();
  await m.service.executer(ECRAN, envoi({ genre: 'photo', photo: JPEG }));
  assert.deepEqual(m.fichiers, [`reserve-essai/visites/essai/${V}/${E}.jpg`]);
  const renvoi = monter({ deja: true });
  await renvoi.service.executer(ECRAN, envoi({ genre: 'photo', photo: JPEG }));
  assert.deepEqual(renvoi.fichiers, []);
});

test('stockage en panne : la transaction est annulée (aucune ligne sans fichier)', async () => {
  const m = monter({ stockageEnPanne: true });
  await assert.rejects(m.service.executer(ECRAN, envoi({ genre: 'photo', photo: JPEG })), code('base'));
  assert.equal(m.requetes.at(-1).sql, 'rollback');
});

test('voie assistant (décision 48) : retrait et localisation fermés ; écrire exige le profil et un compte autorisé', async () => {
  const m = monter();
  const voie = { voie: 'assistant', email: 'alice@exemple.test', profil: 'complet' };
  await assert.rejects(m.service.executer(voie, { action: 'retirer_element', element_id: E }), code('voie_refusee'));
  await assert.rejects(m.service.executer(voie, envoi({ genre: 'localisation', latitude: 1, longitude: 1 })), code('voie_refusee'));
  for (const profil of [undefined, 'lecture']) await assert.rejects(m.service.executer({ ...voie, profil }, envoi({ genre: 'texte', texte: 'a' })), code('acces_refuse'));
  await assert.rejects(m.service.executer({ ...voie, email: 'autre@exemple.test' }, { action: 'lister_visites' }), code('acces_refuse'));
  await assert.rejects(m.service.executer(voie, { action: 'corriger_texte', element_id: E, texte: 'a' }), code('demande_invalide'));
  await assert.rejects(m.service.executer(voie, envoi({ genre: 'photo', photo: JPEG, texte_origine: 'a' })), code('demande_invalide'));
  assert.equal(m.requetes.length, 0);
});

test('texte d\'origine non relu à l\'identique : tout est annulé ; texte changé sous le verrou : rien d\'écrit', async () => {
  const m = monter();
  await assert.rejects(m.service.executer(ECRAN, envoi({ genre: 'texte', texte: 'Propre.', texte_origine: 'dicté' })), code('original_non_garde'));
  assert.equal(m.requetes.at(-1).sql, 'rollback');
  const n = monter();
  await assert.rejects(n.service.executer(ECRAN, { action: 'corriger_texte', element_id: E, texte: 'b', texte_avant: 'a' }), code('element_introuvable'));
  assert.ok(!n.requetes.some((r) => r.sql === SQL_VISITES.corriger_texte));
});

test('journal d\'un refus : l\'action vient d\'une liste fermée, jamais du texte reçu', async () => {
  const notes = [];
  const appel = creerAppelVisitesBase({ service: monter().service, comptes: ['alice@exemple.test'], journal: (e) => notes.push(e) });
  await assert.rejects(appel({ data: { action: 'texte libre venu du navigateur' } }));
  assert.deepEqual(notes, [{ action: 'inconnue', statut: 'refus', code: 'compte' }]);
});

test('fonction appelable : compte refusé, puis le refus du service traduit', async () => {
  const m = monter({ allume: false });
  const appel = creerAppelVisitesBase({ service: m.service, comptes: ['alice@exemple.test'] });
  const auth = (email) => ({ uid: 'u', token: { email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...ECRAN.mentions } });
  await assert.rejects(appel({ data: { action: 'lister_visites' } }));
  await assert.rejects(appel({ auth: auth('alice@exemple.test'), data: { action: 'lister_visites' } }), (e) => e.code === 'failed-precondition' && e.details.code === 'module_eteint');
});
