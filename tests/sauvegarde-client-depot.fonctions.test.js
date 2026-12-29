// Sauvegarde du client, le dépôt dans le Drive (PR C2). Aucun réseau, aucune base, aucun Drive : faux `fetch` (un Drive en mémoire), faux secrets, faux Firestore,
// faux coffres. Données, comptes et identifiants INVENTÉS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { creerServiceSauvegardeClient, creerCoffres, nomDeVersion, MESSAGE_ALERTE_ECHEC, MESSAGE_ALERTE_RETARD, MESSAGE_ALERTE_PLEIN, MESSAGE_ALERTE_PAS_ENVOYEE, MESSAGE_ALERTE_COURRIEL, CHAMPS_PLACE, tailleLisible, manqueDePlace, DUREE_MAX_ENVOI_MS, VERROU_MS, BUDGET_MS, TAILLE_MAX_FICHIER } from '../functions/src/sauvegarde-client/depot.js';
import { creerServiceAccord, fabriquerJeton, jetonValide, DUREE_LIEN_S } from '../functions/src/sauvegarde-client/accord.js';
import { PORTEE, ADRESSE_JETON } from '../functions/src/sauvegarde-client/drive.js';
import { principal as lien } from '../scripts/maison/sauvegarde-client-lien.js';
import { ErreurEnvoi } from '../functions/src/base/tresorerie-courriel-envoi.js';
import { PHRASE_RETARD } from '../functions/src/sauvegarde-client/courriel.js';
import { politiquesAttendues, principal as alerte, E_MAIL_PAS_ENVOYEE } from '../scripts/maison/alerte-sauvegarde-client.js';

const BASE = { instance: 'projet-essai:europe-west9:instance-essai', base: 'base_essai', utilisateur: 'sauvegarde_fn', mot_de_passe: 'x', espace: 'essai', bucket: 'coffre-essai', seul_espace_du_projet: true };
const REGLAGE = { client_id: 'client-essai', client_secret: 'secret-inventé-0123456789', compte: 'Dirigeant@exemple.test' };
const ACCORD = { refresh_token: 'accord-inventé', compte: 'dirigeant@exemple.test', le: '2027-01-01T00:00:00.000Z' };
const absent = () => Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
const md5 = (b) => createHash('md5').update(b).digest('hex');
const reponse = (statut, corps, entetes = {}) => ({ status: statut, text: async () => (corps === undefined ? '' : JSON.stringify(corps)), headers: { get: (n) => entetes[n.toLowerCase()] ?? null } });

function fauxDrive({ limite = 1_000_000, occupe = 0, email = 'dirigeant@exemple.test' } = {}) {
  const d = { elements: [], appels: [], panne: null, limite, occupe, email, apresEnvoi: () => {} };
  const enAttente = new Map();
  d.fetch = async (adresse, options = {}) => {
    const url = new URL(adresse);
    d.appels.push({ adresse, methode: options.method });
    const panne = d.panne?.(url, options);
    if (panne) return panne;
    if (adresse === ADRESSE_JETON) return reponse(200, { access_token: 'jeton-essai', refresh_token: 'accord-neuf', scope: PORTEE });
    if (url.pathname === '/drive/v3/about') return reponse(200, { user: { emailAddress: d.email }, storageQuota: { limit: String(d.limite), usage: String(d.occupe) } });
    if (url.pathname === '/drive/v3/files' && options.method === 'GET') return reponse(200, { files: d.elements.map(({ id, appProperties, md5Checksum }) => ({ id, appProperties, md5Checksum })) });
    if (url.pathname === '/drive/v3/files' && options.method === 'POST') {
      const e = { id: `id-${d.elements.length}`, ...JSON.parse(options.body) };
      d.elements.push(e);
      return reponse(200, { id: e.id });
    }
    if (url.pathname === '/upload/drive/v3/files' && options.method === 'POST') {
      const n = enAttente.size;
      enAttente.set(String(n), JSON.parse(options.body));
      return reponse(200, undefined, { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${n}` });
    }
    if (options.method === 'PUT') {
      const octets = Buffer.from(options.body);
      const e = { id: `id-${d.elements.length}`, ...enAttente.get(url.searchParams.get('upload_id')), octets, md5Checksum: md5(octets) };
      d.elements.push(e);
      d.occupe += octets.length;
      d.apresEnvoi(e);
      return reponse(200, { id: e.id, md5Checksum: e.md5Checksum });
    }
    return reponse(404, {});
  };
  d.chemin = (e) => (e.parents ? `${d.chemin(d.elements.find((x) => x.id === e.parents[0]))}/${e.name}` : e.name);
  d.fichiers = () => d.elements.filter((e) => e.octets).map((e) => d.chemin(e).replace('Sauvegarde Chevalier IA (essai)/', ''));
  return d;
}

function faussesDonnees() {
  const contenus = new Map([['coffre-essai', new Map([['factures/a.pdf', 'aaa'], ['logos/l.png', 'llll']])]]);
  return {
    contenus,
    storage: {
      bucket: (b) => ({
        getFiles: async () => {
          if (!contenus.has(b)) throw Object.assign(new Error('absent'), { code: 404 });
          return [[...contenus.get(b)].map(([name, c]) => ({ name, metadata: { size: String(c.length), md5Hash: md5(Buffer.from(c)) } }))];
        },
        file: (name) => ({ download: async () => [Buffer.from(contenus.get(b).get(name))] }),
      }),
    },
  };
}

const interroger = async (sql) => {
  if (sql.includes('from pg_policy')) return { rows: [{ n: 0 }] };
  if (sql.includes('from pg_class c')) return { rows: [{ table: 'fiches', colonne: 'espace_id', type: 'text' }, { table: 'fiches', colonne: 'nom', type: 'text' }] };
  if (sql.includes('as t where')) return { rows: [{ nom: 'Une fiche' }] };
  return { rows: [] };
};

/** Comme Firestore : les transactions passent l'une après l'autre. */
function transactions() {
  let file = Promise.resolve();
  return (f) => { const r = file.then(() => f({ get: (ref) => ref.get(), set: (ref, c, o) => ref.set(c, o) })); file = r.catch(() => {}); return r; };
}

function monter({ base = BASE, reglage = REGLAGE, accord = ACCORD, drive = fauxDrive(), etat = {}, collections = [], quand = '2027-01-01T03:00:00Z', projet = 'projet-essai', envoyer = null, boite = 'boite-inventée' } = {}) {
  const m = { drive, etat: { ...etat }, journal: [], maintenant: Date.parse(quand), ouvertes: 0, liberees: 0, donnees: faussesDonnees(), accord, secretsLus: [] };
  const secrets = { BASE_SAUVEGARDE: base, ESSAI_SAUVEGARDE_CLIENT: reglage, AUTRE_SAUVEGARDE_CLIENT: reglage, ESSAI_COURRIEL_ENVOI_SMTP: boite };
  m.secrets = secrets;
  m.lireSecret = async (nom) => {
    m.secretsLus.push(nom);
    const v = nom.endsWith('_ACCORD') ? m.accord : secrets[nom];
    if (!v) throw absent();
    return JSON.stringify(v);
  };
  m.service = creerServiceSauvegardeClient({
    projet,
    envoyer,
    lireSecret: m.lireSecret,
    ouvrirConnexion: async () => { m.ouvertes += 1; return { interroger, liberer: () => { m.liberees += 1; } }; },
    firestore: {
      runTransaction: transactions(),
      doc: () => ({ get: async () => ({ data: () => ({ ...m.etat }) }), set: async (c) => { Object.assign(m.etat, c); } }),
      listCollections: async () => collections.map((id) => ({ id, path: id, listDocuments: async () => [] })),
    },
    storage: m.donnees.storage, coffreParDefaut: () => 'coffre-par-defaut', fetch: drive.fetch, maintenant: () => m.maintenant, journal: (e) => m.journal.push(e),
  });
  m.passage = (quoi) => m.service.passage(quoi);
  m.categorie = () => m.journal.findLast((e) => e.categorie)?.categorie;
  m.alertes = () => m.journal.filter((e) => e.severity === 'ERROR').map((e) => e.message);
  return m;
}

test('C2-1 rien d’activé : sans secret ou sans accord, rien n’est lu en base et rien ne part', async () => {
  for (const [options, motif] of [[{ base: null }, 'pas_branchee'], [{ reglage: null }, 'pas_branchee'], [{ accord: null }, 'sans_accord'], [{ accord: { ...ACCORD, compte: 'autre@exemple.test' } }, 'sans_accord']]) {
    const m = monter(options);
    assert.equal((await m.passage()).motif, motif);
    assert.equal(m.drive.appels.length, 0);
    assert.equal(m.ouvertes, 0);
    assert.deepEqual(m.alertes(), []);
  }
});

test('C2-2 un projet à plusieurs espaces est refusé : non déclaré, ou collections de la plateforme', async () => {
  for (const options of [{ base: { ...BASE, seul_espace_du_projet: undefined } }, { collections: ['clients'] }, { collections: ['marques'] }]) {
    const m = monter(options);
    assert.equal((await m.passage()).motif, 'projet_partage');
    assert.equal(m.drive.appels.length, 0);
    assert.equal(m.ouvertes, 0);
    assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
  }
});

test('C2-3 le premier envoi : les données (la liste des fichiers en dernier), puis les fichiers ; relancer ne dépose rien', async () => {
  const m = monter();
  assert.equal((await m.passage()).motif, 'ok');
  assert.deepEqual(m.drive.fichiers(), ['Données 2027-01/Tables/fiches.csv', 'Données 2027-01/Factures.xlsx', 'Données 2027-01/Liste des fichiers.csv', 'Fichiers/factures/a.pdf', 'Fichiers/logos/l.png']);
  assert.equal(m.liberees, 1);
  assert.equal(m.etat.mois_fait, '2027-01');
  assert.equal(m.etat.fichiers, 2);
  const avant = m.drive.elements.length;
  assert.equal((await m.passage()).motif, 'deja_fait');
  delete m.etat.mois_fait; // même sans mémoire : le Drive dit ce qui est déjà là
  assert.deepEqual(await m.passage(), { motif: 'ok', envoyes: 0, octets: 0 });
  assert.equal(m.drive.elements.length, avant);
});

test('C2-4 le mois suivant : une photo neuve, seuls les fichiers neufs ou changés, l’ancien reste', async () => {
  const m = monter();
  await m.passage();
  m.donnees.contenus.get('coffre-essai').set('factures/a.pdf', 'changé').set('factures/b.pdf', 'bbb');
  m.maintenant = Date.parse('2027-02-01T03:00:00Z');
  const n = m.drive.fichiers().length;
  await m.passage();
  assert.deepEqual(m.drive.fichiers().slice(n), ['Données 2027-02/Tables/fiches.csv', 'Données 2027-02/Factures.xlsx', 'Données 2027-02/Liste des fichiers.csv',
    'Fichiers/factures/a (version du 2027-02-01).pdf', 'Fichiers/factures/b.pdf']);
  assert.ok(m.drive.fichiers().includes('Fichiers/factures/a.pdf'));
  assert.equal(nomDeVersion('Fichiers/sans-point', '2027-02-01'), 'sans-point (version du 2027-02-01)');
});

test('C2-5 un envoi arrêté par la limite de temps reprend là où il en était, sans doublon', async () => {
  const m = monter();
  m.drive.apresEnvoi = (e) => { if (e.name === 'a.pdf') m.maintenant += BUDGET_MS + 1; };
  assert.equal((await m.passage()).motif, 'a_reprendre');
  assert.equal(m.etat.mois_fait, undefined);
  m.drive.apresEnvoi = () => {};
  assert.equal((await m.passage()).motif, 'ok');
  assert.equal(new Set(m.drive.fichiers()).size, m.drive.fichiers().length);
  assert.equal(m.drive.fichiers().length, 5);
  assert.equal(m.ouvertes, 1); // données déjà entières : la base n'est pas relue
});

test('C2-6 accord retiré : alerte, un seul essai par jour ; un nouvel accord fait repartir', async () => {
  const m = monter();
  m.drive.panne = (url) => (url.host === 'oauth2.googleapis.com' ? reponse(400, { error: 'invalid_grant' }) : null);
  assert.deepEqual(await m.passage(), { motif: 'echec', code: 'accord_retire', envoyes: 0 });
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
  m.maintenant += 3_600_000;
  assert.equal((await m.passage()).motif, 'attente_apres_echec');
  m.drive.panne = null;
  m.accord = { ...ACCORD, le: new Date(m.maintenant).toISOString() };
  assert.equal((await m.passage()).motif, 'ok');
});

test('C2-7 réseau coupé : deux reprises silencieuses, l’alerte au troisième passage', async () => {
  const m = monter();
  m.drive.panne = () => reponse(503, {});
  for (const attendu of ['a_reprendre', 'a_reprendre', 'echec']) assert.equal((await m.passage()).motif, attendu);
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
});

test('C2-8 Drive plein : aucun fichier envoyé, alerte ; rempli à 80 % : alerte', async () => {
  const plein = monter({ drive: fauxDrive({ limite: 100_000, occupe: 99_999 }) });
  const r = await plein.passage();
  assert.equal(r.code, 'drive_plein');
  assert.ok(!plein.drive.fichiers().some((f) => f.startsWith('Fichiers/')));
  const presque = monter({ drive: fauxDrive({ limite: 100_000, occupe: 79_000 }) });
  assert.equal((await presque.passage()).motif, 'ok');
  assert.deepEqual(presque.alertes(), [MESSAGE_ALERTE_PLEIN]);
});

test('C2-9 plus de 35 jours sans réussite : une alerte par jour', async () => {
  const m = monter({ quand: '2027-02-10T03:00:00Z' });
  m.drive.panne = () => reponse(503, {});
  await m.passage();
  m.maintenant += 3_600_000;
  await m.passage();
  assert.equal(m.alertes().filter((a) => a === MESSAGE_ALERTE_RETARD).length, 1);
});

test('C2-10 à la demande : une date posée dans l’état refait une photo à cette date', async () => {
  const m = monter();
  await m.passage();
  m.etat.demande = '2027-01-15';
  assert.equal((await m.passage()).motif, 'ok');
  assert.ok(m.drive.fichiers().includes('Données 2027-01-15/Liste des fichiers.csv'));
  assert.equal(m.etat.demande, null);
});

test('C2-11 compte Drive différent du réglage : rien n’est déposé ; règles de 240 à rejouer : échec nommé', async () => {
  const autre = monter({ drive: fauxDrive({ email: 'quelquun@exemple.test' }) });
  assert.equal((await autre.passage()).code, 'acces_refuse');
  assert.equal(autre.drive.elements.length, 0);
});

test('C2-12 le journal ne cite ni compte, ni jeton, ni nom de fichier', async () => {
  const m = monter();
  await m.passage();
  assert.doesNotMatch(JSON.stringify(m.journal), /exemple\.test|jeton|accord-|\.pdf|secret-invent/);
});

test('C2-13 plusieurs coffres : un même nom est rangé sous son coffre ; le coffre par défaut peut manquer, pas les autres', async () => {
  const d = faussesDonnees();
  d.contenus.set('second', new Map([['factures/a.pdf', 'z']]));
  const noms = (await creerCoffres({ storage: d.storage, coffres: ['coffre-essai', 'absent-defaut', 'second'], facultatif: 'absent-defaut' }).lister()).map((f) => f.nom);
  assert.deepEqual(noms, ['factures/a.pdf', 'logos/l.png', 'second/factures/a.pdf']);
  await assert.rejects(creerCoffres({ storage: d.storage, coffres: ['absent'] }).lister(), /absent/);
});

function accord({ drive = fauxDrive(), reglage = REGLAGE } = {}) {
  const ecrits = [];
  const secrets = { BASE_SAUVEGARDE: BASE, ESSAI_SAUVEGARDE_CLIENT: reglage };
  const service = creerServiceAccord({
    projet: 'projet-essai',
    lireSecret: async (n) => { if (!secrets[n]) throw absent(); return JSON.stringify(secrets[n]); },
    ecrireSecret: async (n, t) => { ecrits.push([n, JSON.parse(t)]); },
    retour: () => 'https://retour.exemple.test/sauvegardeClientAccord', fetch: drive.fetch, maintenant: () => 1_800_000_000_000,
  });
  return { ecrits, appeler: (query, methode = 'GET') => service({ methode, query }) };
}
const ICI = { projet: 'projet-essai', espace: 'essai' };
const JETON = fabriquerJeton(REGLAGE.client_secret, 1_800_000_000, ICI);

test('C2-14 le lien : signé, 7 jours, mène à Google avec le seul droit drive.file', async () => {
  assert.equal(jetonValide(REGLAGE.client_secret, JETON, 1_800_000_000, ICI), true);
  assert.equal(jetonValide(REGLAGE.client_secret, JETON, 1_800_000_000 + DUREE_LIEN_S + 1, ICI), false);
  assert.equal(jetonValide('autre-clé-0123456789', JETON, 1_800_000_000, ICI), false);
  const a = accord();
  assert.equal((await a.appeler({ lien: 'faux' })).statut, 403);
  assert.equal((await a.appeler({ lien: JETON }, 'POST')).statut, 405);
  assert.equal((await accord({ reglage: null }).appeler({ lien: JETON })).statut, 404);
  const u = new URL((await a.appeler({ lien: JETON })).adresse);
  assert.equal(u.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('state'), JETON);
});

test('C2-15 le retour : l’accord n’est gardé que pour le compte prévu', async () => {
  const bon = accord();
  assert.equal((await bon.appeler({ state: JETON, code: 'code' })).statut, 200);
  assert.deepEqual(bon.ecrits.map(([n, v]) => [n, v.refresh_token, v.compte]), [['ESSAI_SAUVEGARDE_CLIENT_ACCORD', 'accord-neuf', 'dirigeant@exemple.test']]);
  const autre = accord({ drive: fauxDrive({ email: 'intrus@exemple.test' }) });
  assert.equal((await autre.appeler({ state: JETON, code: 'code' })).statut, 403);
  assert.deepEqual(autre.ecrits, []);
  const refus = accord();
  await refus.appeler({ state: JETON, error: 'access_denied' });
  await refus.appeler({ state: 'faux', code: 'code' });
  assert.deepEqual(refus.ecrits, []);
});

test('C2-16 le code ne réécrit, n’efface et ne partage rien dans le Drive', () => {
  const code = readFileSync(new URL('../functions/src/sauvegarde-client/drive.js', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/\*\*)/.test(l)).join('\n');
  assert.doesNotMatch(code, /delete|PATCH|permissions|\/copy|trashed\s*:/i);
  assert.equal(PORTEE, 'https://www.googleapis.com/auth/drive.file');
});

test('C2-17 les scripts : le lien n’affiche que le lien ; l’alerte suit les trois messages', () => {
  const lignes = [];
  lien(['--projet', 'projet-essai', '--espace', 'essai'], { lire: () => JSON.stringify(REGLAGE), maintenant: () => 1_800_000_000_000, afficher: (t) => lignes.push(t) });
  assert.deepEqual(lignes, [`https://europe-west9-projet-essai.cloudfunctions.net/sauvegardeClientAccord?lien=${JETON}`]);
  assert.throws(() => lien(['--projet', 'projet-essai', '--espace', 'essai'], { lire: () => { throw new Error('x'); } }), /réglage absent/);
  const politiques = politiquesAttendues({ espace: 'essai', canal: null });
  assert.deepEqual(politiques.map((p) => p.conditions.length), [1, 1, 1, 1, 1]); // une alerte sur journal n'accepte qu'une condition
  assert.deepEqual(politiques.map((p) => p.conditions[0].conditionMatchedLog.filter),
    [MESSAGE_ALERTE_ECHEC, MESSAGE_ALERTE_RETARD, MESSAGE_ALERTE_PLEIN, MESSAGE_ALERTE_PAS_ENVOYEE, MESSAGE_ALERTE_COURRIEL].map((m) => `jsonPayload.message="${m}"`));
});

const grosCoffre = (m, taille) => {
  const vrai = m.donnees.storage.bucket;
  const lus = [];
  m.donnees.storage.bucket = (b) => ({
    getFiles: async () => { const [f] = await vrai(b).getFiles(); return [f.map((x) => (x.name === 'factures/a.pdf' ? { ...x, metadata: { ...x.metadata, size: String(taille) } } : x))]; },
    file: (name) => ({ download: async () => { lus.push(name); return vrai(b).file(name).download(); } }),
  });
  return lus;
};

test('C2-18 un fichier trop gros n’est pas lu, il est signalé et les suivants partent', async () => {
  const m = monter({ drive: fauxDrive({ limite: 1_000_000 }) });
  const lus = grosCoffre(m, TAILLE_MAX_FICHIER + 1);
  const r = await m.passage();
  assert.deepEqual([r.motif, r.sautes, m.categorie()], ['incomplet', 1, 'coffre']);
  assert.deepEqual(lus, ['logos/l.png']);
  assert.ok(m.drive.fichiers().includes('Fichiers/logos/l.png'));
  assert.deepEqual(m.etat.fichiers_sautes, [{ nom: 'factures/a.pdf', cause: 'trop_gros' }]);
  assert.equal(m.etat.mois_fait, '2027-01');
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
  assert.doesNotMatch(JSON.stringify(m.journal), /a\.pdf/);
});

test('C2-19 un fichier refusé par le Drive est sauté, les suivants partent, nouvel essai le lendemain', async () => {
  const m = monter();
  m.drive.panne = (url, o) => (url.pathname === '/upload/drive/v3/files' && o.method === 'POST' && JSON.parse(o.body).name === 'a.pdf' ? reponse(400, {}) : null);
  const r = await m.passage();
  assert.deepEqual([r.motif, r.sautes, m.categorie()], ['incomplet', 1, 'drive']);
  assert.ok(m.drive.fichiers().includes('Fichiers/logos/l.png'));
  assert.equal(m.etat.mois_fait, undefined);
  m.maintenant += 3_600_000;
  assert.equal((await m.passage()).motif, 'attente_apres_echec');
  m.drive.panne = null;
  m.maintenant += 86_400_000;
  assert.equal((await m.passage()).motif, 'ok');
  assert.ok(m.drive.fichiers().includes('Fichiers/factures/a.pdf'));
  assert.deepEqual(m.etat.fichiers_sautes, []);
});

test('C2-20 après un passage coupé net : un seul essai par jour', async () => {
  const m = monter({ etat: { essais: 1, commence_le: '2027-01-01T02:00:00Z' } });
  assert.equal((await m.passage()).motif, 'attente_apres_coupure');
  assert.equal(m.drive.appels.length, 0);
  m.maintenant += 86_400_000;
  assert.equal((await m.passage()).motif, 'ok');
  assert.equal(m.etat.essais, 0);
});

test('C2-21 la base lue, « pas le droit de lire » la suite alerte ; un secret pas créé reste muet', async () => {
  for (const [nom, motif] of [['ESSAI_SAUVEGARDE_CLIENT', 'reglage_illisible'], ['ESSAI_SAUVEGARDE_CLIENT_ACCORD', 'accord_illisible'], ['BASE_SAUVEGARDE', 'pas_branchee']]) {
    const journal = [];
    const service = creerServiceSauvegardeClient({
      projet: 'projet-essai',
      lireSecret: async (n) => {
        if (n === nom) throw Object.assign(new Error('7 PERMISSION_DENIED'), { code: 7 });
        return JSON.stringify(n === 'BASE_SAUVEGARDE' ? BASE : REGLAGE);
      },
      journal: (e) => journal.push(e),
    });
    assert.equal((await service.passage()).motif, motif);
    assert.equal(journal.filter((e) => e.severity === 'ERROR').length, motif === 'pas_branchee' ? 0 : 1);
  }
});

test('C2-22 le lien ne vaut que pour son projet et son espace ; les marques et le dossier les distinguent', async () => {
  for (const autre of [{ ...ICI, projet: 'autre-projet' }, { ...ICI, espace: 'autre' }]) assert.equal(jetonValide(REGLAGE.client_secret, JETON, 1_800_000_000, autre), false);
  const drive = fauxDrive();
  await monter({ drive }).passage();
  const n = drive.fichiers().length;
  for (const options of [{ base: { ...BASE, espace: 'autre' } }, { projet: 'autre-projet' }]) assert.equal((await monter({ drive, ...options }).passage()).motif, 'ok');
  assert.equal(drive.fichiers().length, 3 * n); // chacun dépose tout chez lui : aucun ne prend les fichiers de l'autre pour les siens
  assert.deepEqual(drive.elements.filter((e) => !e.parents).map((e) => e.name), ['Sauvegarde Chevalier IA (essai)', 'Sauvegarde Chevalier IA (autre)', 'Sauvegarde Chevalier IA (essai)']);
  assert.equal(new Set(drive.elements.map((e) => e.appProperties.origine)).size, 3);
});

test('C2-23 les marques de lecture et d’appels d’IA du coffre ne partent pas', async () => {
  const m = monter();
  m.donnees.contenus.get('coffre-essai').set('lecture-factures/cadres-scans/appels/abc', '{}').set('relecture-fond/v1/arret.json', '{}');
  assert.equal((await m.passage()).motif, 'ok');
  assert.equal(m.etat.fichiers, 2);
  assert.ok(!m.drive.fichiers().some((f) => /lecture|relecture/.test(f)));
});

test('C2-24 la catégorie d’un échec vient d’une liste fermée, sans texte d’erreur', async () => {
  const casser = () => { throw new Error('texte privé'); };
  const b = monter();
  const enBase = creerServiceSauvegardeClient({
    projet: 'projet-essai', lireSecret: b.lireSecret, ouvrirConnexion: async () => ({ interroger: async () => casser(), liberer: () => {} }),
    firestore: { runTransaction: transactions(), doc: () => ({ get: async () => ({ data: () => ({}) }), set: async () => {} }), listCollections: async () => [] },
    storage: b.donnees.storage, fetch: b.drive.fetch, maintenant: () => b.maintenant, journal: (e) => b.journal.push(e),
  });
  const c = monter();
  c.donnees.storage.bucket = () => ({ getFiles: async () => casser() });
  for (const [categorie, service2, m] of [['base', enBase, b], ['coffre', c.service, c]]) {
    const r = await service2.passage();
    assert.deepEqual([r.motif, m.categorie()], ['echec', categorie]);
    assert.doesNotMatch(JSON.stringify(m.journal), /texte privé/);
  }
  const f = monter();
  const service = creerServiceSauvegardeClient({ projet: 'projet-essai', lireSecret: f.lireSecret, firestore: { runTransaction: transactions(), doc: () => ({ get: async () => casser() }), listCollections: async () => [] }, journal: (e) => f.journal.push(e) });
  await service.passage();
  assert.equal(f.categorie(), 'firestore');
  const d = monter();
  d.drive.panne = (url) => (url.pathname === '/drive/v3/about' ? reponse(400, {}) : null);
  await d.passage();
  assert.equal(d.categorie(), 'drive');
});

test('C2-25 page de succès rechargée : « déjà autorisé », pas « n’a pas pu être enregistré »', async () => {
  const drive = fauxDrive();
  const secrets = { BASE_SAUVEGARDE: JSON.stringify(BASE), ESSAI_SAUVEGARDE_CLIENT: JSON.stringify(REGLAGE) };
  const service = creerServiceAccord({
    projet: 'projet-essai', lireSecret: async (n) => { if (!secrets[n]) throw absent(); return secrets[n]; }, ecrireSecret: async (n, t) => { secrets[n] = t; },
    retour: () => 'https://retour.exemple.test/r', fetch: drive.fetch, maintenant: () => 1_800_000_000_000,
  });
  const retour = () => service({ methode: 'GET', query: { state: JETON, code: 'code' } });
  assert.equal((await retour()).statut, 200);
  drive.panne = (url) => (url.host === 'oauth2.googleapis.com' ? reponse(400, { error: 'invalid_grant' }) : null);
  const r = await retour();
  assert.equal(r.statut, 200);
  assert.match(r.texte, /déjà autorisé/);
  delete secrets.ESSAI_SAUVEGARDE_CLIENT_ACCORD;
  assert.equal((await retour()).statut, 500);
});

test('C2-26 une demande posée pendant un passage n’est pas effacée', async () => {
  const m = monter();
  m.drive.apresEnvoi = () => { m.etat.demande = '2027-01-15'; };
  assert.equal((await m.passage()).motif, 'ok');
  assert.equal(m.etat.demande, '2027-01-15');
});

test('C2-27 un coffre nommé au réglage et absent : pas de « ok » sans fichiers', async () => {
  const m = monter({ base: { ...BASE, bucket: 'coffre-par-defaut' } });
  const r = await m.passage();
  assert.deepEqual([r.motif, m.categorie()], ['echec', 'coffre']);
  assert.equal(m.etat.mois_fait, undefined);
});

const bloque = () => monter({ drive: fauxDrive({ limite: 100_000, occupe: 89_999 }) });
const pasEnvoyees = (m) => m.alertes().filter((a) => a === MESSAGE_ALERTE_PAS_ENVOYEE).length;

test('C2-28 le Drive dépasserait 90 % : rien n’est envoyé, pas même le dossier ; la ligne d’alerte dit la place', async () => {
  const m = bloque();
  const r = await m.passage();
  assert.deepEqual([r.motif, r.code, r.envoyes], ['drive_trop_plein', 'drive_plein', 0]);
  assert.deepEqual(m.drive.elements, []);
  assert.equal(m.liberees, 1);
  assert.equal(m.etat.mois_fait, undefined);
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_PAS_ENVOYEE]);
  const ligne = m.journal.at(-1);
  for (const champ of CHAMPS_PLACE) assert.equal(typeof ligne[champ], 'string', champ);
  assert.equal(ligne.place_totale, '97,7 Ko');
  assert.equal(ligne.place_libre, '9,8 Ko');
});

test('C2-29 la limite : 90 % pile passe, un octet de plus non ; sans plafond connu, pas de blocage', () => {
  assert.equal(manqueDePlace({ limite: 1000, occupe: 800 }, 100), null);
  assert.equal(manqueDePlace({ limite: 1000, occupe: 800 }, 101).rempli_apres, '91 %');
  assert.equal(manqueDePlace({ limite: 1000, occupe: 950 }, 0), null); // rien à envoyer
  assert.equal(manqueDePlace({ limite: null, occupe: 950 }, 100), null);
  assert.deepEqual([tailleLisible(0), tailleLisible(1536), tailleLisible(15 * 1024 ** 3)], ['0 octets', '1,5 Ko', '15 Go']);
});

test('C2-30 une seule alerte : ni à l’heure suivante, ni la nuit suivante ; nouvel essai chaque jour ; le mois d’après, une nouvelle', async () => {
  const m = bloque();
  await m.passage();
  m.maintenant += 3_600_000;
  assert.equal((await m.passage()).motif, 'attente_apres_echec');
  m.maintenant += 86_400_000;
  assert.equal((await m.passage()).motif, 'drive_trop_plein');
  assert.equal(pasEnvoyees(m), 1);
  m.maintenant = Date.parse('2027-02-01T03:00:00Z');
  assert.equal((await m.passage()).motif, 'drive_trop_plein');
  assert.equal(pasEnvoyees(m), 2);
});

test('C2-31 la place libérée : la sauvegarde part au nouvel essai, et un prochain blocage sera redit', async () => {
  const m = bloque();
  await m.passage();
  m.drive.occupe = 0;
  m.maintenant += 86_400_000;
  assert.equal((await m.passage()).motif, 'ok');
  assert.ok(m.drive.fichiers().includes('Fichiers/factures/a.pdf'));
  assert.equal(m.etat.plein_dit, null);
});

test('C2-32 les fichiers comptent avec les données : un seul gros fichier suffit à tout retenir', async () => {
  const m = monter({ drive: fauxDrive({ limite: 1_000_000 }) });
  grosCoffre(m, 950_000);
  assert.equal((await m.passage()).motif, 'drive_trop_plein');
  assert.deepEqual(m.drive.elements, []);
});

test('C2-33 le script crée les cinq alertes sur la seule adresse donnée ; l’alerte « pas envoyée » reprend chaque chiffre', async () => {
  const ecrits = [];
  const requete = async ({ methode, url, corps }) => {
    if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
    if (methode === 'GET') return { statut: 200, json: {} };
    ecrits.push(corps);
    return { statut: 200, json: { name: 'canaux/1' } };
  };
  const args = ['--projet', 'projet-essai', '--espace', 'essai', '--courriel', 'quelquun@exemple.test', '--oui'];
  assert.equal(await alerte(args, { lireJeton: () => 'jeton', requete, afficher: () => {} }), 'ecrit');
  assert.deepEqual(ecrits.filter((c) => c.type === 'email').map((c) => c.labels.email_address), ['quelquun@exemple.test']);
  assert.equal(ecrits.filter((c) => c.conditions).length, 5);
  const pasEnvoyee = ecrits.find((c) => c.documentation?.subject);
  assert.deepEqual(Object.keys(pasEnvoyee.conditions[0].conditionMatchedLog.labelExtractors), [...CHAMPS_PLACE]);
  for (const champ of CHAMPS_PLACE) assert.ok(E_MAIL_PAS_ENVOYEE.includes(`\${log.extracted_label.${champ}}`), champ);
});

/** Une fausse boîte d'envoi : rien ne part, on garde ce qui serait parti. */
function fausseBoite() {
  const b = { partis: [], panne: null };
  b.envoyer = async (args) => { if (b.panne) throw b.panne; b.partis.push(args); return { acceptes: 1, rejetes: 0 }; };
  return b;
}
const demain = (m) => { m.maintenant += 86_400_000; };

test('C2-34 réussie : un e-mail au compte du réglage avec le lien du dossier, un seul par mois', async () => {
  const b = fausseBoite();
  const m = monter({ envoyer: b.envoyer });
  await m.passage();
  for (let i = 0; i < 3; i += 1) { demain(m); await m.passage(); }
  assert.equal(b.partis.length, 1);
  const [e] = b.partis;
  assert.deepEqual([e.a, e.reglage], [['dirigeant@exemple.test'], '"boite-inventée"']);
  assert.match(e.objet, /Ta sauvegarde est faite \(janvier 2027\)/);
  const racine = m.drive.elements.find((x) => !x.parents).id;
  assert.ok(e.texte.includes(`https://drive.google.com/drive/folders/${racine}`));
  m.etat.demande = '2027-01-10';
  await m.passage();
  assert.equal(b.partis.length, 1); // une demande dans le même mois ne redit rien
  m.maintenant = Date.parse('2027-02-01T03:00:00Z');
  await m.passage();
  assert.equal(b.partis.length, 2);
  assert.doesNotMatch(JSON.stringify(m.journal), /exemple\.test|drive\.google|boite-/);
});

test('C2-35 Drive trop plein puis place libérée : un « pas faite » avec les chiffres, puis un « faite », rien entre les deux', async () => {
  const b = fausseBoite();
  const m = monter({ drive: fauxDrive({ limite: 100_000, occupe: 89_999 }), envoyer: b.envoyer });
  await m.passage();
  for (let i = 0; i < 3; i += 1) { m.maintenant += 3_600_000; await m.passage(); demain(m); await m.passage(); }
  assert.equal(b.partis.length, 1);
  assert.match(b.partis[0].objet, /n’est pas faite/);
  for (const bout of ['97,7 Ko', '9,8 Ko', 'La sauvegarde aurait pris', 'Quoi faire : Libère au moins']) assert.ok(b.partis[0].texte.includes(bout), bout);
  m.drive.occupe = 0;
  demain(m);
  await m.passage();
  demain(m);
  await m.passage();
  assert.deepEqual(b.partis.map((e) => /est faite \(/.test(e.objet) && !/pas/.test(e.objet)), [false, true]);
  assert.notEqual(b.partis[0].marque, b.partis[1].marque); // deux identifiants de message différents
});

test('C2-36 accord retiré et panne : la raison et quoi faire, une seule fois malgré les essais ; l’alerte au propriétaire reste', async () => {
  for (const [panne, attendu] of [
    [(url) => (url.host === 'oauth2.googleapis.com' ? reponse(400, { error: 'invalid_grant' }) : null), /L’accès à ton Google Drive a été retiré[\s\S]*nouveau lien/],
    [(url) => (url.pathname === '/drive/v3/about' ? reponse(400, {}) : null), /pris du retard, on s’en occupe/],
  ]) {
    const b = fausseBoite();
    const m = monter({ envoyer: b.envoyer });
    m.drive.panne = panne;
    for (let i = 0; i < 4; i += 1) { await m.passage(); demain(m); }
    assert.equal(b.partis.length, 1);
    assert.match(b.partis[0].texte, attendu);
    assert.ok(m.alertes().includes(MESSAGE_ALERTE_ECHEC));
  }
});

test('C2-37 boîte d’envoi pas branchée : la sauvegarde réussit, une alerte, l’e-mail part quand la boîte arrive', async () => {
  const b = fausseBoite();
  const m = monter({ envoyer: b.envoyer, boite: null });
  assert.equal((await m.passage()).motif, 'ok');
  for (let i = 0; i < 3; i += 1) { demain(m); await m.passage(); }
  assert.equal(b.partis.length, 0);
  assert.equal(m.alertes().filter((a) => a === MESSAGE_ALERTE_COURRIEL).length, 1);
  assert.equal(m.journal.filter((e) => e.message === MESSAGE_ALERTE_COURRIEL).length, 1); // l'alerte suit le texte, pas la gravité
  m.secrets.ESSAI_COURRIEL_ENVOI_SMTP = 'boite';
  demain(m);
  await m.passage();
  demain(m);
  await m.passage();
  assert.equal(b.partis.length, 1);
  assert.equal(m.etat.courriel_attente, null);
});

test('C2-38 envoi douteux : jamais de second envoi ; échec avant le contenu : nouvel essai le lendemain', async () => {
  for (const [erreur, attendus] of [[new ErreurEnvoi('smtp_injoignable', false), 0], [new ErreurEnvoi('smtp_injoignable', true), 1]]) {
    const b = fausseBoite();
    b.panne = erreur;
    const m = monter({ envoyer: b.envoyer });
    await m.passage();
    b.panne = null;
    m.maintenant += 3_600_000;
    await m.passage();
    assert.equal(b.partis.length, 0);
    demain(m);
    await m.passage();
    assert.equal(b.partis.length, attendus);
  }
});

test('C2-39 la page d’accord ne lit jamais le secret de la base ; un lien sans espace ne lit rien', async () => {
  const lus = [];
  const drive = fauxDrive();
  const service = creerServiceAccord({
    projet: 'projet-essai', lireSecret: async (n) => { lus.push(n); if (n !== 'ESSAI_SAUVEGARDE_CLIENT') throw absent(); return JSON.stringify(REGLAGE); },
    ecrireSecret: async () => {}, retour: () => 'https://retour.exemple.test/r', fetch: drive.fetch, maintenant: () => 1_800_000_000_000,
  });
  assert.equal((await service({ methode: 'GET', query: { lien: 'faux' } })).statut, 403);
  assert.deepEqual(lus, []);
  assert.equal((await service({ methode: 'GET', query: { state: JETON, code: 'code' } })).statut, 200);
  assert.ok(!lus.includes('BASE_SAUVEGARDE'));
});

/** Chaque envoi d'un fichier « dure » plus que le budget : un fichier par passage. */
const lent = (m, duree = BUDGET_MS + 1) => { m.drive.apresEnvoi = () => { m.maintenant += duree; }; };
/** Joue le passage rapproché, toutes les 10 minutes, tant qu'un envoi est ouvert. */
const DIX_MINUTES = 600_000;
async function jouerLaSuite(m) {
  const motifs = [];
  for (let i = 0; i < 100; i += 1) {
    if (!m.etat.envoi) return motifs;
    m.maintenant += DIX_MINUTES;
    motifs.push((await m.passage({ suite: true })).motif);
  }
  throw new Error('boucle');
}

test('C2-40 le rythme : une fois par jour la nuit, et toutes les 10 minutes pour un envoi ouvert ; aucune file de tâches', () => {
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  const bloc = index.slice(index.indexOf('export const sauvegardeClientMensuelle'), index.indexOf('export const sauvegardeClientAccord'));
  assert.match(bloc, /schedule: '23 2 \* \* \*', timeZone: 'Europe\/Paris'/);
  assert.match(bloc, /sauvegardeClientSuite = SAUVEGARDE_CLIENT_EN_SERVICE \? onSchedule\([\s\S]*schedule: '\*\/10 \* \* \* \*'[\s\S]*passerSauvegardeClient\(\{ suite: true \}\)/);
  assert.equal(bloc.match(/region: 'europe-west9'[^\n]*maxInstances: 1, concurrency: 1/g).length, 2);
  assert.doesNotMatch(index, /onTaskDispatched|taskQueue/);
});

test('C2-41 pas fini : repris toutes les 10 minutes jusqu’au bout la même nuit, puis plus rien', async () => {
  const m = monter();
  lent(m);
  assert.equal((await m.passage()).motif, 'a_reprendre');
  assert.equal((await jouerLaSuite(m)).at(-1), 'ok');
  assert.equal(m.drive.fichiers().length, 5);
  assert.equal(m.etat.envoi, null);
  assert.equal(m.etat.verrou_jusqua, null);
  const avant = [m.secretsLus.length, m.journal.length, m.drive.appels.length];
  assert.deepEqual(await m.passage({ suite: true }), { motif: 'rien_a_suivre' });
  assert.deepEqual([m.secretsLus.length, m.journal.length, m.drive.appels.length], avant); // sans envoi ouvert : ni secret, ni journal, ni Drive
  assert.deepEqual(m.alertes(), []);
});

test('C2-42 pas fini 12 heures après son début : coupé, alerte au propriétaire, même si l’envoi est mort en route', async () => {
  const mort = monter({ etat: { envoi: { debut: '2027-01-01T03:00:00Z', sans_progres: 0 }, essais: 1, commence_le: '2027-01-01T03:00:00Z' }, quand: '2027-01-01T15:00:00Z' });
  assert.deepEqual(await mort.passage({ suite: true }), { motif: 'echec', code: 'coupee', coupure: 'douze_heures' });
  assert.deepEqual(mort.alertes(), [MESSAGE_ALERTE_ECHEC]);
  assert.equal(mort.etat.envoi, null);
  // Un envoi qui avance mais trop lentement : arrêté au milieu d'un passage.
  const m = monter();
  lent(m, DUREE_MAX_ENVOI_MS);
  assert.deepEqual([(await m.passage()).coupure, m.drive.fichiers().length], ['douze_heures', 1]);
  assert.equal(m.etat.envoi, null);
});

test('C2-43 deux reprises de suite sans un fichier de plus : coupé tout de suite, alerte au propriétaire', async () => {
  const m = monter();
  m.drive.panne = () => reponse(503, {});
  assert.equal((await m.passage()).motif, 'a_reprendre');
  assert.deepEqual(await jouerLaSuite(m), ['a_reprendre', 'echec']);
  assert.equal(m.journal.at(-1).coupure, 'sans_progres');
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
});

test('C2-44 un passage mort en route : le verrou expire, puis un seul nouvel essai dans les 12 heures', async () => {
  const debut = '2027-01-01T03:00:00Z';
  const m = monter({ quand: '2027-01-01T03:10:00Z', etat: { envoi: { debut, sans_progres: 0 }, essais: 1, commence_le: debut, verrou_jusqua: new Date(Date.parse(debut) + VERROU_MS).toISOString() } });
  assert.equal((await m.passage({ suite: true })).motif, 'deja_en_cours');
  m.maintenant = Date.parse('2027-01-01T04:00:00Z');
  assert.equal((await m.passage({ suite: true })).motif, 'attente_apres_coupure');
  m.maintenant = Date.parse('2027-01-01T09:10:00Z');
  assert.equal((await m.passage({ suite: true })).motif, 'ok');
});

test('C2-45 l’alerte des 35 jours reste, avec le passage de chaque nuit', async () => {
  const m = monter({ quand: '2027-02-10T01:23:00Z' });
  m.drive.panne = () => reponse(400, {});
  await m.passage();
  m.maintenant += 86_400_000 - 30_000;
  await m.passage();
  assert.equal(m.alertes().filter((a) => a === MESSAGE_ALERTE_RETARD).length, 2);
});

test('C2-46 après une coupure à 12 heures, la nuit suivante n’est pas sautée ; pas de second essai dans la journée', async () => {
  const m = monter({ quand: '2027-01-01T01:23:00Z', etat: { envoi: { debut: '2027-01-01T01:23:00Z', sans_progres: 0 } } });
  m.maintenant = Date.parse('2027-01-01T13:30:00Z');
  assert.equal((await m.passage({ suite: true })).coupure, 'douze_heures');
  m.maintenant += 3_600_000;
  assert.equal((await m.passage()).motif, 'attente_apres_echec');
  m.maintenant = Date.parse('2027-01-02T01:23:00Z'); // moins de 12 heures après la coupure
  assert.equal((await m.passage()).motif, 'ok');
});

test('C2-47 cause technique : rien au client les deux premiers soirs, puis une seule phrase de retard dans le mois, puis le « faite »', async () => {
  const b = fausseBoite();
  const m = monter({ envoyer: b.envoyer });
  m.drive.panne = () => reponse(503, {});
  const partis = [];
  for (let nuit = 0; nuit < 5; nuit += 1) { await m.passage(); await jouerLaSuite(m); partis.push(b.partis.length); demain(m); }
  assert.deepEqual(partis, [0, 0, 1, 1, 1]);
  assert.equal(b.partis[0].texte, `Bonjour,\n\n${PHRASE_RETARD}`);
  assert.doesNotMatch(b.partis[0].objet + b.partis[0].html, /coup|douze|reprise|connexion|503/i);
  m.drive.panne = null;
  await m.passage();
  assert.equal(b.partis.length, 2);
  assert.match(b.partis[1].objet, /est faite/);
  assert.equal(m.etat.echecs_suite, 0);
});

test('C2-51 jamais deux passages à la fois : le second sort sans rien lire du Drive', async () => {
  const m = monter();
  const deux = await Promise.all([m.passage(), m.passage()]);
  assert.deepEqual(deux.map((r) => r.motif).sort(), ['deja_en_cours', 'ok']);
  assert.equal(m.ouvertes, 1);
  assert.equal(m.drive.fichiers().length, 5);
  assert.equal(m.etat.verrou_jusqua, null);
});

test('C2-52 un message qui demande un geste passe après la phrase de retard, une seule fois ; fichiers refusés : la phrase seule', async () => {
  const b = fausseBoite();
  const m = monter({ envoyer: b.envoyer });
  m.drive.panne = (url, o) => (url.pathname === '/upload/drive/v3/files' && o.method === 'POST' && JSON.parse(o.body).name === 'a.pdf' ? reponse(400, {}) : null);
  for (let nuit = 0; nuit < 3; nuit += 1) { await m.passage(); demain(m); }
  assert.deepEqual(b.partis.map((e) => e.texte), [`Bonjour,\n\n${PHRASE_RETARD}`]);
  m.drive.panne = (url) => (url.host === 'oauth2.googleapis.com' ? reponse(400, { error: 'invalid_grant' }) : null);
  for (let nuit = 0; nuit < 3; nuit += 1) { await m.passage(); demain(m); }
  assert.equal(b.partis.length, 2);
  assert.match(b.partis[1].texte, /nouveau lien/);
  assert.notEqual(b.partis[0].marque, b.partis[1].marque);
});

test('C2-53 pas branchée en cours d’envoi : le passage rapproché se tait, puis ferme l’envoi au bout de 12 heures avec une seule alerte', async () => {
  const m = monter({ accord: null, etat: { envoi: { debut: '2027-01-01T01:23:00Z', sans_progres: 0 } } });
  assert.equal((await m.passage({ suite: true })).motif, 'sans_accord');
  assert.deepEqual(m.alertes(), []);
  m.maintenant = Date.parse('2027-01-01T13:30:00Z');
  await m.passage({ suite: true });
  await m.passage({ suite: true });
  assert.deepEqual(m.alertes(), [MESSAGE_ALERTE_ECHEC]);
  assert.equal(m.etat.envoi, null);
});

test('C2-54 fichiers trop gros : l’e-mail dit « faite, mais pas complète »', async () => {
  const b = fausseBoite();
  const m = monter({ envoyer: b.envoyer });
  grosCoffre(m, TAILLE_MAX_FICHIER + 1);
  await m.passage();
  assert.match(b.partis[0].objet, /faite, mais pas complète/);
  assert.match(b.partis[0].texte, /mais pas complète/);
});

test('C2-55 un 403 ne vaut « accès refusé » que pour une raison d’accès ; API pas activée ou quota du projet : rien au client', async () => {
  for (const [raison, code] of [['insufficientPermissions', 'acces_refuse'], ['insufficientFilePermissions', 'acces_refuse'], ['appNotAuthorizedToFile', 'acces_refuse'],
    ['accessNotConfigured', 'autre'], ['dailyLimitExceeded', 'autre'], ['domainPolicy', 'autre'], [undefined, 'autre'], ['rateLimitExceeded', 'connexion'], ['storageQuotaExceeded', 'drive_plein']]) {
    const b = fausseBoite();
    const m = monter({ envoyer: b.envoyer });
    m.drive.panne = (url) => (url.pathname === '/drive/v3/about' ? reponse(403, { error: { errors: raison ? [{ reason: raison }] : [] } }) : null);
    const r = await m.passage();
    assert.equal(r.code, code, String(raison));
    assert.equal(b.partis.length, code === 'acces_refuse' || code === 'drive_plein' ? 1 : 0, String(raison));
  }
});

test('C2-56 Firestore ne répond pas : le passage rapproché n’écrit pas le texte d’alerte, le passage de nuit si', async () => {
  const casser = async () => { throw new Error('panne'); };
  for (const [firestore, nom] of [
    [{ doc: () => ({ get: casser }) }, 'première lecture'],
    [{ runTransaction: casser, doc: () => ({ get: async () => ({ data: () => ({ envoi: { debut: '2027-01-01T03:00:00Z' } }) }) }), listCollections: async () => [] }, 'verrou'],
  ]) {
    for (const [suite, attendues] of [[true, []], [false, [MESSAGE_ALERTE_ECHEC]]]) {
      const b = monter();
      const service = creerServiceSauvegardeClient({ projet: 'projet-essai', lireSecret: b.lireSecret, firestore: { listCollections: async () => [], runTransaction: casser, ...firestore }, journal: (e) => b.journal.push(e) });
      assert.equal((await service.passage({ suite })).motif, 'panne', nom);
      assert.deepEqual(b.journal.filter((e) => e.message === MESSAGE_ALERTE_ECHEC).map((e) => e.message), attendues, nom);
      assert.deepEqual(b.alertes(), attendues, nom);
    }
  }
});

test('C2-57 la page d’accord tutoie', () => {
  const source = readFileSync(new URL('../functions/src/sauvegarde-client/accord.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bvous\b|ouvrez|ayez|cochez|mandez/i);
  assert.match(source, /Tu peux fermer cette page/);
});
