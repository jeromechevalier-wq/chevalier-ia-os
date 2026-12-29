// Sauvegarde du client, le dépôt dans le Drive (PR C2). Aucun réseau, aucune base, aucun Drive : faux `fetch` (un Drive en mémoire), faux secrets, faux Firestore,
// faux coffres. Données, comptes et identifiants INVENTÉS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { creerServiceSauvegardeClient, creerCoffres, nomDeVersion, MESSAGE_ALERTE_ECHEC, MESSAGE_ALERTE_RETARD, MESSAGE_ALERTE_PLEIN, BUDGET_MS, TAILLE_MAX_FICHIER } from '../functions/src/sauvegarde-client/depot.js';
import { creerServiceAccord, fabriquerJeton, jetonValide, DUREE_LIEN_S } from '../functions/src/sauvegarde-client/accord.js';
import { PORTEE, ADRESSE_JETON } from '../functions/src/sauvegarde-client/drive.js';
import { principal as lien } from '../scripts/maison/sauvegarde-client-lien.js';
import { politiqueAttendue } from '../scripts/maison/alerte-sauvegarde-client.js';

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

function monter({ base = BASE, reglage = REGLAGE, accord = ACCORD, drive = fauxDrive(), etat = {}, collections = [], quand = '2027-01-01T03:00:00Z', projet = 'projet-essai' } = {}) {
  const m = { drive, etat: { ...etat }, journal: [], maintenant: Date.parse(quand), ouvertes: 0, liberees: 0, donnees: faussesDonnees(), accord, secretsLus: [] };
  const secrets = { BASE_SAUVEGARDE: base, ESSAI_SAUVEGARDE_CLIENT: reglage, AUTRE_SAUVEGARDE_CLIENT: reglage };
  m.lireSecret = async (nom) => {
    m.secretsLus.push(nom);
    const v = nom.endsWith('_ACCORD') ? m.accord : secrets[nom];
    if (!v) throw absent();
    return JSON.stringify(v);
  };
  m.service = creerServiceSauvegardeClient({
    projet,
    lireSecret: m.lireSecret,
    ouvrirConnexion: async () => { m.ouvertes += 1; return { interroger, liberer: () => { m.liberees += 1; } }; },
    firestore: {
      doc: () => ({ get: async () => ({ data: () => ({ ...m.etat }) }), set: async (c) => { Object.assign(m.etat, c); } }),
      listCollections: async () => collections.map((id) => ({ id, path: id, listDocuments: async () => [] })),
    },
    storage: m.donnees.storage, coffreParDefaut: () => 'coffre-par-defaut', fetch: drive.fetch, maintenant: () => m.maintenant, journal: (e) => m.journal.push(e),
  });
  m.passage = () => m.service.passage();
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
  assert.equal(politiqueAttendue({ espace: 'essai', canal: null }).conditions.length, 3);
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
    firestore: { doc: () => ({ get: async () => ({ data: () => ({}) }), set: async () => {} }), listCollections: async () => [] },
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
  const service = creerServiceSauvegardeClient({ projet: 'projet-essai', lireSecret: f.lireSecret, firestore: { doc: () => ({ get: async () => casser() }), listCollections: async () => [] }, journal: (e) => f.journal.push(e) });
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
