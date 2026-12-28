// Module « Visites », PR 1 : le service (faux PostgreSQL, faux stockage), et la fonction appelable. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerVisitesBase, creerVisitesOuvertes, photoRecue, SQL_VISITES, ACTIONS_VISITES } from '../functions/src/base/visites-base.js';
import { rassemblerVisites } from '../js/modules/visites/export.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, DOSSIERS } from '../functions/src/base/porte-base.js';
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

// ------------------------------------------------------------ réserve au titulaire : répertoire réservé = visites réservées (26/12/2026)

const TITULAIRE = 'titulaire@exemple.test';
const AUTRE = 'alice@exemple.test';
const PHOTO = [{ chemin: 'visites/essai/v/e.jpg', type_mime: 'image/jpeg' }];
/** Le vrai service branché sur la vraie règle ; `reglage` : la fiche telle que la rend lireReglageMaisonEcran. Rend aussi ce qui a été touché. */
function reserve(reglage, { titulaires = async () => [TITULAIRE] } = {}) {
  const touche = [];
  const journal = [];
  const service = creerVisitesBase({
    lireConfiguration: async () => { touche.push('configuration'); return { espace: 'essai', bucket: 'reserve-essai' }; },
    ouvrirConnexion: async () => ({ interroger: async (sql) => { touche.push(sql); return { rows: sql === SQL_VISITES.photo ? PHOTO : [] }; }, liberer: () => {} }),
    moduleAllume: creerVisitesOuvertes({ lireReglageModules: async () => reglage, comptesTitulaires: titulaires, journal: (e) => journal.push(e) }),
    stockage: { ecrire: async () => { touche.push('ecrire'); }, lire: async () => { touche.push('lire'); return Buffer.from('x'); } },
  });
  return { service, touche, journal, comme: (email, demande) => service.executer({ ...ECRAN, email }, demande) };
}
const fiche = (jeromeSeul, brut = ['affaires', 'visites']) => ({ etat: 'present', brut, jeromeSeul });
// Toutes les actions du service (une nouvelle action est essayée d'office), avec de quoi aller jusqu'à la base pour les portes sensibles.
const EXEMPLES = { lire_visite: { visite_id: V }, lire_photo: { element_id: E }, envoyer: envoi({ genre: 'photo', photo: JPEG }), corriger_texte: { element_id: E, texte: 'a' } };
const PORTES_ESSAYEES = ACTIONS_VISITES.map((action) => ({ action, ...EXEMPLES[action] }));
const passe = (p) => p.then(() => true, (e) => e.code !== 'module_eteint');

for (const reserves of [['affaires'], ['visites']]) {
  test(`réservé (${reserves[0]}) : le titulaire passe par toutes les portes`, async () => {
    const s = reserve(fiche(reserves));
    for (const d of PORTES_ESSAYEES) assert.equal(await passe(s.comme(' Titulaire@Exemple.TEST', d)), true, d.action);
    assert.ok(s.touche.includes('configuration') && s.touche.includes(SQL_VISITES.lister_clients) && s.touche.includes('lire'));
  });
  test(`réservé (${reserves[0]}) : un autre compte est refusé partout, sans base ni fichier`, async () => {
    const s = reserve(fiche(reserves));
    for (const d of PORTES_ESSAYEES) await assert.rejects(s.comme(AUTRE, d), code('module_eteint'), d.action);
    assert.deepEqual(s.touche, []);
  });
}

test('« les derniers clients visités d’abord » : classés sur la date de leur dernière visite, pas de leur dernière demande', () => {
  assert.equal(SQL_VISITES.lister_clients.match(/max\(v\.cree_le\) from public\.crmsql_affaires d join public\.visites v/g)?.length, 2);
  assert.doesNotMatch(SQL_VISITES.lister_clients, /max\(d\.cree_le\)/);
});

test('répertoire réservé mais module affaires éteint : fermé quand même aux autres comptes', async () => {
  await assert.rejects(reserve(fiche(['affaires'], ['visites'])).comme(AUTRE, { action: 'lister_clients' }), code('module_eteint'));
});

test('liste des titulaires illisible ou vide : personne ne passe ; fiche indisponible : fermé', async () => {
  for (const titulaires of [async () => { throw new Error('panne'); }, async () => []]) {
    await assert.rejects(reserve(fiche(['affaires']), { titulaires }).comme(TITULAIRE, { action: 'lister_clients' }), code('module_eteint'));
  }
  await assert.rejects(reserve({ etat: 'indisponible', brut: undefined }).comme(TITULAIRE, { action: 'lister_clients' }), code('module_eteint'));
});

test('réglage éteint (rien de réservé, ou un autre module) : ouvert comme avant, liste des titulaires jamais lue', async () => {
  for (const jeromeSeul of [undefined, null, [], ['devis']]) {
    const s = reserve(fiche(jeromeSeul), { titulaires: async () => { throw new Error('ne doit pas être lue'); } });
    for (const d of PORTES_ESSAYEES) assert.equal(await passe(s.comme(AUTRE, d)), true, `${JSON.stringify(jeromeSeul)} ${d.action}`);
  }
});

test('champ mal formé : réservé (autre compte refusé partout, titulaire admis), journal au code seul', async () => {
  for (const jeromeSeul of ['affaires', {}, 0, false, ['devis', 7], [null]]) {
    const s = reserve(fiche(jeromeSeul));
    for (const d of PORTES_ESSAYEES) await assert.rejects(s.comme(AUTRE, d), code('module_eteint'), `${JSON.stringify(jeromeSeul)} ${d.action}`);
    assert.deepEqual(s.touche, []);
    assert.equal(await passe(s.comme(TITULAIRE, { action: 'lister_visites' })), true);
    assert.deepEqual(s.journal[0], { statut: 'refus_non_titulaires', code: 'modules_reserves_mal_formes' });
  }
});

test('module Visites éteint : fermé à tous, titulaire compris', async () => {
  const s = reserve(fiche([], ['affaires']));
  for (const email of [TITULAIRE, AUTRE]) await assert.rejects(s.comme(email, { action: 'lister_visites' }), code('module_eteint'));
});

test('aucun autre chemin : ni lecture directe des tables, ni dossier de fichiers servi par la porte', () => {
  for (const nom of [...LECTURES_NAVIGATEUR, ...LECTURES_ASSISTANT]) assert.doesNotMatch(nom, /visites|crmsql_affaires/);
  assert.ok(!DOSSIERS.includes('visites'));
});

test('VB-3 réserve : « visites » ou « affaires » réservé, un autre compte ne lit ni n\'écrit, et la base n\'est jamais ouverte', async () => {
  for (const jeromeSeul of [['visites'], ['affaires']]) {
    let ouvertures = 0;
    const service = creerVisitesBase({
      lireConfiguration: async () => ({ espace: 'essai', bucket: 'reserve-essai' }),
      ouvrirConnexion: async () => { ouvertures += 1; return { interroger: async () => ({ rows: [] }), liberer: () => {} }; },
      moduleAllume: creerVisitesOuvertes({ lireReglageModules: async () => ({ etat: 'present', brut: ['visites'], jeromeSeul }), comptesTitulaires: ['titulaire@exemple.test'] }),
    });
    for (const d of [{ action: 'lister_visites' }, { action: 'lire_visite', visite_id: V }, { action: 'corriger_texte', element_id: E, texte: 'a' }]) await assert.rejects(service.executer(ECRAN, d), code('module_eteint'));
    assert.equal(ouvertures, 0);
    await service.executer({ ...ECRAN, email: 'titulaire@exemple.test' }, { action: 'lister_visites' });
    assert.equal(ouvertures, 1);
  }
});

test('VS-1 sauvegarde : toutes les périodes, chaque visite une seule fois avec son compte rendu', async () => {
  const appels = [];
  const donnees = {
    lister: async (bornes) => { appels.push(['lister', bornes]); return [{ visite_id: 'a' }, { visite_id: 'b' }, { visite_id: 'a' }]; },
    visite: async (id) => { appels.push(['visite', id]); return { ok: true, visite: { visite_id: id, client_nom: `Client ${id}` }, elements: [{ genre: 'texte', texte: id }] }; },
  };
  const r = await rassemblerVisites(donnees, new Date('2026-12-26T10:00:00.000Z'));
  assert.deepEqual(appels, [['lister', {}], ['visite', 'a'], ['visite', 'b']]);
  assert.deepEqual(r, { exporte_le: '2026-12-26T10:00:00.000Z', visites: ['a', 'b'].map((id) => ({ visite_id: id, client_nom: `Client ${id}`, elements: [{ genre: 'texte', texte: id }] })) });
});

test('VS-2 sauvegarde : aucune visite = fichier vide ; une lecture en échec = pas de fichier', async () => {
  assert.deepEqual((await rassemblerVisites({ lister: async () => [] })).visites, []);
  const panne = new Error('panne');
  await assert.rejects(rassemblerVisites({ lister: async () => [{ visite_id: 'a' }], visite: async () => { throw panne; } }), panne);
});

test('VS-5 sauvegarde refusée, module éteint : le refus du serveur, aucun fichier, rien lu dans la base', async () => {
  const eteint = monter({ allume: false });
  const lire = (d) => eteint.service.executer(ECRAN, d);
  const donnees = { lister: async () => (await lire({ action: 'lister_visites' })).visites, visite: (visite_id) => lire({ action: 'lire_visite', visite_id }) };
  await assert.rejects(rassemblerVisites(donnees), code('module_eteint'));
  assert.equal(eteint.requetes.length, 0);
});
