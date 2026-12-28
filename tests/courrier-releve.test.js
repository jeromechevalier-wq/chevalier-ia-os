// Courrier PR 5 (07/12/2026) : la relève des boîtes. AUCUNE vraie boîte, aucun réseau : fausse messagerie, faux `pg`, faux dépôt. Données INVENTÉES (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  creerServiceReleve, nomSecretBoite, lireReglage, lireAuthentification, traduire, RAISONS, SQL_INSTALLE, SQL_BOITES, SQL_VERROU, SQL_EN_COURS, SQL_TOURNEE, SQL_ETATS, SQL_DERNIER_ANCIEN, SQL_TRACE,
  sansBalises, OBJET_ABANDON,
} from '../functions/src/base/courrier-releve.js';
import { ouvrirBoite } from '../functions/src/base/courrier-imap.js';
import { calculerCle, TAILLE_EMAIL_MAX } from '../functions/src/base/courrier-base.js';
import { validerConfiguration, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const SECRET = JSON.stringify({ hote: 'hote.test', port: 993, utilisateur: 'boite@exemple.test', mot_de_passe: 'MOTDEPASSE-INVENTE', serveur_auth: 'mx.exemple.test' });
const mail = (entetes = [], corps = 'Bonjour (inventé)') => Buffer.from([
  'From: Fournisseur <compta@exemple.test>', 'To: boite@exemple.test', 'Subject: Facture 100', 'Message-ID: <1@exemple.test>', ...entetes, '', corps].join('\r\n'));
const message = (uid, autre = {}) => ({ uid, date: new Date('2026-12-08T10:00:00Z'), taille: 500, source: mail(), ...autre });

function banc({ messages = [message(1)], secret = SECRET, boite = {}, depot, ouvrir, enCours = false, installe = true, uidvalidity = 5, ancien = null, erreurLecture = null, delaiParEmailMs } = {}) {
  const horloge = { t: Date.parse('2026-12-08T12:00:00Z') };
  const traces = [];
  const tournees = [];
  const journal = [];
  const demandes = [];
  const depots = [];
  const secretsLus = [];
  const ouvrirConnexion = async () => ({
    async interroger(sql, v) {
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS || sql === SQL_VERROU) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_INSTALLE && erreurLecture) throw erreurLecture;
      if (sql === SQL_INSTALLE) return { rows: [{ installe }] };
      if (sql === SQL_BOITES) return { rows: [{ boite_id: 'b1', code: '1', adresse: 'boite@exemple.test', nom_secret: 'ESPACEESSAI_COURRIER_IMAP_1', depart: '2026-12-07T00:00:00Z', ...boite }] };
      if (sql === SQL_EN_COURS) return { rows: [{ en_cours: enCours }] };
      if (sql === SQL_TOURNEE) { tournees.push({ etat: v[1], nb: v[2], raison: v[3], debut: v[4] }); return { rows: [{ id: `t${tournees.length}` }] }; }
      if (sql === SQL_TRACE) { traces.push({ uidvalidity: v[1], uid: v[2], etat: v[3], le: horloge.t }); return { rows: [] }; }
      if (sql === SQL_DERNIER_ANCIEN) return { rows: [{ dernier: ancien }] };
      if (sql === SQL_ETATS) {
        const de = traces.filter((t) => t.uidvalidity === v[1]);
        return { rows: [...new Set(de.map((t) => t.uid))].map((uid) => {
          const l = de.filter((t) => t.uid === uid);
          const echecs = l.filter((t) => t.etat === 'echec');
          return { uid, essais: l.filter((t) => t.etat === 'essai').length, echecs: echecs.length, vu: l.some((t) => t.etat === 'vu'), dernier_echec: echecs.length ? new Date(echecs.at(-1).le) : null };
        }) };
      }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const messagerie = {
    uidvalidity,
    async lister(depuis) { demandes.push(['lister', depuis.toISOString()]); return messages.map(({ uid, date, taille }) => ({ uid, date, taille })); },
    async source(uid) { demandes.push(['source', uid]); const m = messages.find((x) => x.uid === uid); if (m.casse) throw new Error('hote.test a coupé'); return m.source; },
    async entetes(uid) { demandes.push(['entetes', uid]); return mail(); },
    async fermer() { demandes.push(['fermer']); },
  };
  const service = creerServiceReleve({
    lireConfiguration: async () => CONFIG, ouvrirConnexion, journal: (e) => journal.push(e), maintenant: () => horloge.t, delaiParEmailMs,
    lireSecret: async (nom) => { secretsLus.push(nom); return secret; },
    ouvrirBoite: ouvrir ?? (async () => messagerie),
    creerDepot: () => ({ async deposer(code, c) { const r = depot ? await depot(c) : { deja: false }; depots.push(c); return r; } }),
  });
  return { service, traces, tournees, journal, demandes, depots, secretsLus, horloge };
}
const fin = (b) => b.tournees.at(-1);

describe('Courrier PR 5 : relève', () => {
  test('071 le classement vient après les dépôts, hors du délai par e-mail ; son échec ne compte aucun e-mail en échec', async () => {
    const ordre = [];
    const classer = async () => { await new Promise((ok) => setTimeout(ok, 150)); ordre.push('classer'); throw new Error('panne'); };
    const b = banc({ messages: [message(1), message(2)], delaiParEmailMs: 100, depot: async () => { ordre.push('depot'); return { deja: false, classer: ordre.length > 1 ? undefined : classer }; } });
    const bilan = await b.service.routine();
    assert.deepEqual(ordre, ['depot', 'depot', 'classer']);
    assert.equal(bilan.deposes, 2);
    assert.equal(bilan.echecs, 0);
    assert.equal(b.traces.filter((t) => t.etat === 'echec').length, 0);
    assert.ok(b.journal.some((e) => e.code === 'classement_interrompu'));
  });
  test('5.2 deux tours : un seul dépôt, un seul téléchargement ; la trace « essai » précède le téléchargement', async () => {
    const b = banc();
    await b.service.routine();
    await b.service.routine();
    assert.equal(b.depots.length, 1);
    assert.equal(b.demandes.filter((d) => d[0] === 'source').length, 1);
    assert.deepEqual(b.traces.map((t) => t.etat), ['essai', 'vu']);
    assert.deepEqual([b.tournees[1].etat, b.tournees[1].nb, b.tournees[1].debut], ['reussie', 1, 't1']);
  });

  test('5.3 une tournée de moins de 6 minutes en cours : « sautee_verrou », rien lu', async () => {
    const b = banc({ enCours: true });
    await b.service.routine();
    assert.deepEqual(b.tournees.map((t) => t.etat), ['sautee_verrou']);
    assert.equal(b.demandes.length, 0);
  });

  test('5.4 la liste part de la date de création de la boîte', async () => {
    const b = banc();
    await b.service.routine();
    assert.deepEqual(b.demandes[0], ['lister', '2026-12-07T00:00:00.000Z']);
  });

  test('B1 échec de dépôt : « echec », suivants traités, réessai espacé sans limite, jamais abandonné', async () => {
    let enPanne = true;
    const b = banc({ messages: [message(1), message(2, { source: mail(['X-Deux: oui']) })], depot: async (c) => { if (c.imapUid === 1 && enPanne) throw new Error('panne'); return { deja: false }; } });
    const essais = () => b.traces.filter((t) => t.uid === 1 && t.etat === 'essai').length;
    await b.service.routine();
    assert.deepEqual([fin(b).etat, fin(b).nb, fin(b).raison], ['reussie', 1, 'E-mails en échec : 1']);
    await b.service.routine();
    assert.equal(essais(), 1, 'pas de nouvel essai avant 5 minutes');
    for (let n = 0; n < 5; n += 1) { b.horloge.t += 7 * 3600_000; await b.service.routine(); }
    assert.equal(essais(), 6);
    enPanne = false;
    b.horloge.t += 7 * 3600_000;
    await b.service.routine();
    assert.ok(b.traces.some((t) => t.uid === 1 && t.etat === 'vu'));
    assert.ok(!b.journal.some((e) => e.code === 'email_abandonne'));
  });

  test('B1 bis trois essais sans suite : journal ERROR, dépôt minimal sans téléchargement, une seule fois', async () => {
    const b = banc();
    for (let n = 0; n < 3; n += 1) b.traces.push({ uidvalidity: 5, uid: 1, etat: 'essai', le: b.horloge.t });
    await b.service.routine();
    await b.service.routine();
    assert.equal(b.demandes.filter((d) => d[0] === 'source').length, 0);
    assert.deepEqual([b.depots.length, b.depots[0].objet, b.depots[0].illisible], [1, OBJET_ABANDON, true]);
    assert.match(b.depots[0].corps, /5-1/);
    assert.deepEqual(b.journal.filter((e) => e.code === 'email_abandonne').map((e) => e.severity), ['ERROR']);
  });

  test('B2 un HTML piégé est lu en moins d\'une seconde, corps plafonné et identique d\'une lecture à l\'autre', async () => {
    for (const piege of ['<'.repeat(1_000_000), '<style>'.repeat(200_000), '<a'.repeat(500_000), `<p>${'x '.repeat(1_000_000)}`]) {
      const source = Buffer.from(['From: a@exemple.test', 'Subject: x', 'Content-Type: text/html; charset=utf-8', '', piege].join('\r\n'));
      const debut = Date.now();
      const c = await traduire(source, { uid: 1, uidvalidity: 1 });
      assert.ok(Date.now() - debut < 1000, `${Date.now() - debut} ms`);
      assert.ok(c.corps.length <= 200_000);
      assert.equal((await traduire(source, { uid: 1, uidvalidity: 1 })).corps, c.corps);
    }
    assert.equal(sansBalises('<style>a{}</style><p>Un</p>deux').replace(/\s+/g, ' '), 'Un deux');
  });

  test('4 une image du corps de plus de 50 Ko est une pièce, un petit logo non', async () => {
    const image = (cid, octets) => ['--B', 'Content-Type: image/png', `Content-ID: <${cid}>`, `Content-Disposition: inline; filename=${cid}.png`, 'Content-Transfer-Encoding: base64', '', Buffer.alloc(octets, 1).toString('base64')];
    const source = Buffer.from(['From: a@exemple.test', 'Subject: x', 'MIME-Version: 1.0', 'Content-Type: multipart/related; boundary=B', '', '--B', 'Content-Type: text/html', '', '<p>ici</p>',
      ...image('logo', 1000), ...image('photo', 60_000), '--B--'].join('\r\n'));
    assert.deepEqual((await traduire(source, { uid: 1, uidvalidity: 1 })).pieces.map((p) => p.nom), ['photo.png']);
  });

  test('5 droits manquants et base injoignable : des erreurs, pas « rien à lire »', async () => {
    for (const [erreur, code] of [[Object.assign(new Error('x'), { code: '42501' }), 'droits_manquants'], [new ErreurConnexionBase('x'), 'base_injoignable']]) {
      const b = banc({ erreurLecture: erreur });
      assert.deepEqual(await b.service.routine(), { erreur: true, motif: code });
      assert.deepEqual([b.journal.at(-1).statut, b.journal.at(-1).severity, b.journal.at(-1).code], ['erreur', 'ERROR', code]);
    }
  });

  test('7 UIDVALIDITY changé : on repart du dernier e-mail connu (un jour de marge), pas de la création de la boîte', async () => {
    const b = banc({ uidvalidity: 6, ancien: new Date('2026-12-20T10:00:00Z') });
    await b.service.routine();
    assert.deepEqual(b.demandes[0], ['lister', '2026-12-19T10:00:00.000Z']);
  });

  test('9 DMARC décide quand il est présent', () => {
    const ar = (v) => `Authentication-Results: mx.exemple.test; ${v}`;
    assert.equal(lireAuthentification(ar('spf=pass; dkim=pass; dmarc=fail'), 'mx.exemple.test'), 'echouee');
    assert.equal(lireAuthentification(ar('spf=fail; dkim=fail; dmarc=pass'), 'mx.exemple.test'), 'reussie');
    assert.equal(lireAuthentification(ar('spf=pass; dmarc=none'), 'mx.exemple.test'), 'reussie');
  });

  test('5.5 bis boîte coupée pendant la lecture : un « echec » ; mot de passe refusé, serveur injoignable : « ratee »', async () => {
    const coupee = banc({ messages: [message(1, { casse: true })] });
    await coupee.service.routine();
    assert.deepEqual([fin(coupee).etat, fin(coupee).raison, coupee.traces.map((t) => t.etat).join()], ['reussie', 'E-mails en échec : 1', 'essai,echec']);
    for (const [erreur, raison] of [[{ authenticationFailed: true }, RAISONS.motDePasse], [{}, RAISONS.injoignable]]) {
      const b = banc({ ouvrir: async () => { throw Object.assign(new Error('hote.test boite@exemple.test'), erreur); } });
      await b.service.routine();
      assert.deepEqual([fin(b).etat, fin(b).raison], ['ratee', raison]);
    }
  });

  test('5.6 plus de 20 Mo : en-têtes seuls, aucun contenu demandé', async () => {
    const b = banc({ messages: [message(1, { taille: TAILLE_EMAIL_MAX + 1 })] });
    await b.service.routine();
    assert.deepEqual(b.demandes.filter((d) => d[0] === 'source' || d[0] === 'entetes').map((d) => d[0]), ['entetes']);
    assert.deepEqual([b.depots[0].tropLourd, b.depots[0].brut, b.depots[0].pieces.length, b.depots[0].corps], [true, null, 0, '']);
  });

  test('5.7 pièces gardées, image du corps ignorée, en-têtes en double : le premier', async () => {
    const partie = (type, plus, contenu) => ['--B', `Content-Type: ${type}`, ...plus, 'Content-Transfer-Encoding: base64', '', Buffer.from(contenu).toString('base64')];
    const source = Buffer.from(['From: a@exemple.test', 'Subject: Premier', 'Subject: Second', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=B', '',
      '--B', 'Content-Type: text/html; charset=utf-8', '', '<p>Bonjour <img src="cid:logo"></p>',
      ...partie('image/png', ['Content-ID: <logo>', 'Content-Disposition: inline'], 'logo'),
      ...partie('image/jpeg', ['Content-Disposition: attachment; filename=photo.jpg'], 'photo'),
      ...partie('application/pdf', ['Content-Disposition: attachment; filename=f.pdf'], '%PDF-1'), '--B--'].join('\r\n'));
    const c = await traduire(source, { uid: 1, uidvalidity: 1, recuLe: new Date(), adresseBoite: 'boite@exemple.test' });
    assert.equal(c.objet, 'Premier');
    assert.deepEqual(c.pieces.map((p) => p.nom), ['photo.jpg', 'f.pdf']);
    assert.match(c.corps, /Bonjour/);
    assert.ok(!c.corps.includes('<p>'));
    assert.equal(c.brut, source);
  });

  test('un e-mail écrit seulement en HTML : les lettres accentuées écrites en code sont rendues en clair', async () => {
    const html = '<p>Re&ccedil;u &Eacute;chu &eacute;t&#233; l&#x2019;ao&ucirc;t&nbsp;: 100&#160;&euro; &laquo;&nbsp;pay&eacute;&nbsp;&raquo; c&oelig;ur &yuml;</p><p>Dupont &amp;eacute; &amp; fils &inconnu; &#1114112; &lt;b&gt;</p>';
    const c = await traduire(Buffer.from(['From: a@exemple.test', 'Subject: x', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n')), { uid: 1, uidvalidity: 1 });
    assert.equal(c.corps.replace(/\s*\n\s*/g, '\n'), 'Reçu Échu été l’août : 100 € « payé » cœur ÿ\nDupont &eacute; & fils &inconnu; &#1114112; <b>');
  });

  test('une date d\'en-tête illisible reste vide : le même e-mail relu plus tard garde la même clé (jamais déposé deux fois)', async () => {
    const lire = (date) => traduire(mail([`Date: ${date}`]), { uid: 1, uidvalidity: 1 });
    assert.equal((await lire('date inventée illisible')).dateCourriel ?? null, null);
    const lisible = await traduire(Buffer.from(['From: a@exemple.test', 'Subject: x', 'Date: Tue, 8 Dec 2026', '\t10:00:00 +0100 (CET)', '', 'c'].join('\r\n')), { uid: 1, uidvalidity: 1 });
    assert.equal(lisible.dateCourriel.toISOString(), '2026-12-08T09:00:00.000Z');
  });

  test('5.7 bis deux e-mails illisibles différents ont deux clés ; un e-mail lisible garde sa clé d\'avant', async () => {
    const a = await traduire(Buffer.from('\u0000\u0001 n\'importe quoi'), { uid: 1, uidvalidity: 1 });
    assert.equal(a.illisible, true);
    const cle = (brut) => calculerCle({ objet: '', corps: '', pieces: [], brutIllisible: brut }).cle;
    assert.notEqual(cle(Buffer.from('un')), cle(Buffer.from('deux')));
    assert.equal(calculerCle({ objet: 'a' }).cle, calculerCle({ objet: 'a', brutIllisible: null }).cle);
  });

  test('5.8 authentification : premier en-tête signé du serveur de la boîte seulement', async () => {
    const ar = (v) => `Authentication-Results: ${v}`;
    assert.equal(lireAuthentification(ar('mx.exemple.test; spf=fail; dkim=pass'), 'mx.exemple.test'), 'reussie');
    assert.equal(lireAuthentification(ar('mx.exemple.test; spf=softfail (x; y); dkim=fail'), 'mx.exemple.test'), 'echouee');
    assert.equal(lireAuthentification(ar('mx.exemple.test; spf=fail'), 'mx.exemple.test'), 'absente');
    assert.equal(lireAuthentification(ar('autre.test; spf=pass'), 'mx.exemple.test'), 'absente');
    assert.equal(lireAuthentification(ar('mx.exemple.test; spf=pass'), null), 'absente');
    const c = await traduire(mail([ar('mx.exemple.test; spf=fail; dkim=fail'), ar('mx.exemple.test; spf=pass')]), { uid: 1, uidvalidity: 1, serveurAuth: 'mx.exemple.test' });
    assert.equal(c.authentification, 'echouee');
  });

  test('5.9 journaux et tournées sans mot de passe, hôte ni utilisateur ; un secret mal écrit ne fuit pas', async () => {
    assert.equal(lireReglage('{"mot_de_passe":"MOTDEPASSE-INVENTE"'), null);
    for (const b of [banc({ secret: 'MOTDEPASSE-INVENTE' }), banc({ messages: [message(1, { casse: true })] }), banc({ depot: async () => { throw new Error('MOTDEPASSE-INVENTE hote.test'); } })]) {
      await b.service.routine();
      assert.doesNotMatch(JSON.stringify([b.journal, b.tournees]), /MOTDEPASSE|hote\.test|boite@/);
    }
  });

  test('5.10 nom de secret non conforme : refusé sans le lire', async () => {
    assert.equal(nomSecretBoite('espace-essai', '1'), 'ESPACEESSAI_COURRIER_IMAP_1');
    const b = banc({ boite: { nom_secret: 'BASE_PORTE' } });
    await b.service.routine();
    assert.equal(b.secretsLus.length, 0);
    assert.deepEqual([fin(b).etat, fin(b).raison], ['ratee', RAISONS.reglage]);
  });

  test('5.11 rien à lire : pas branchée ou pas installée, aucune erreur', async () => {
    const b = banc({ installe: false });
    assert.equal((await b.service.routine()).motif, 'pas_installe');
    const s = creerServiceReleve({ lireConfiguration: async () => { throw new ConfigurationAbsente('x'); }, ouvrirConnexion: async () => { throw new Error('jamais'); } });
    assert.equal((await s.routine()).motif, 'pas_branchee');
  });

  test('5.1 la boîte est ouverte en lecture seule, avec les délais, journal coupé, et aucune commande qui la change', async () => {
    let options; let ouverture; const appels = [];
    const Faux = class {
      constructor(o) { options = o; return new Proxy(this, { get: (cible, nom) => {
        if (nom === 'then') return undefined;
        return (...a) => {
          appels.push(nom);
          if (nom === 'mailboxOpen') { ouverture = a; return Promise.resolve({ uidValidity: 9n }); }
          if (nom === 'search') return Promise.resolve([1]);
          if (nom === 'fetch') return (async function* f() { yield { uid: 1, internalDate: new Date('2026-12-06'), size: 1 }; yield { uid: 2, internalDate: new Date('2026-12-08'), size: 1 }; }());
          if (nom === 'fetchOne') return Promise.resolve({ source: Buffer.from('x'), headers: Buffer.from('y') });
          return Promise.resolve();
        };
      } }); }
    };
    const m = await ouvrirBoite({ hote: 'hote.test', port: 993, utilisateur: 'u', mot_de_passe: 'p' }, { Client: Faux });
    assert.deepEqual((await m.lister(new Date('2026-12-07'))).map((x) => x.uid), [2]);
    await m.source(2); await m.entetes(2); await m.fermer();
    assert.deepEqual(ouverture, ['INBOX', { readOnly: true }]);
    assert.deepEqual([options.secure, options.logger, options.connectionTimeout, options.socketTimeout], [true, false, 15000, 60000]);
    assert.deepEqual([...new Set(appels)].sort(), ['connect', 'fetch', 'fetchOne', 'logout', 'mailboxOpen', 'on', 'search']);
  });

  test('5.1 bis recherche refusée par le serveur de la boîte : une erreur, jamais « aucun e-mail » ; une boîte vide reste vide', async () => {
    let reponse;
    const Faux = class {
      on() {} async connect() {} async logout() {}
      async mailboxOpen() { return { uidValidity: 9n }; }
      async search() { return reponse; }   // la bibliothèque rend `false` sur un refus du serveur, [] quand rien ne correspond
    };
    const m = await ouvrirBoite({ hote: 'hote.test', port: 993, utilisateur: 'u', mot_de_passe: 'p' }, { Client: Faux });
    reponse = false;
    await assert.rejects(m.lister(new Date('2026-12-07')), /recherche_refusee/);
    reponse = [];
    assert.deepEqual(await m.lister(new Date('2026-12-07')), []);
  });

  test('5.13 un seul fichier importe la bibliothèque de messagerie', () => {
    const dossier = new URL('../functions/src/', import.meta.url);
    const fichiers = readdirSync(dossier, { recursive: true }).filter((f) => f.endsWith('.js') && /from 'imapflow'|import\('imapflow'\)/.test(readFileSync(new URL(f, dossier), 'utf8')));
    assert.deepEqual(fichiers, ['base/courrier-imap.js']);
  });
});
