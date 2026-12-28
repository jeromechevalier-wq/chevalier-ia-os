// Couche d'accès à la base (js/os/supabase.js) : faux réseau en mémoire, aucun appel réel. Adresses, clés et jetons ci-dessous : inventés (domaine réservé « .invalid »).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, describe } from 'node:test';
import { creerClient, adresseHttps, ErreurBase, MESSAGE_RECONNEXION, PAGES_MAX, TAILLE_PAGE, REFUS_RESERVES } from '../js/os/supabase.js';

const BASE = ['https', '://base-essai.invalid'].join('');
const connexion = () => ({ adresseBase: BASE, clePublique: 'cle-publique-inventee', espace: 'essai', webhooks: {} });
const badgeBon = async () => ({ jeton: 'badge-inventé', claims: { role: 'authenticated', espace_base: 'essai' } });

function fauxReseau(repondre) {
  const appels = [];
  const f = async (url, init) => {
    appels.push({ url: new URL(url), init });
    const r = await repondre(new URL(url), init, appels.length);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: (n) => (r.entetes && r.entetes[n]) || null }, json: async () => r.corps };
  };
  f.appels = appels;
  return f;
}
const client = (rep, extra = {}) => { const f = fauxReseau(rep); return { f, c: creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: f, ...extra }) }; };
/** Même client, branché sur une base Supabase (adresse en .supabase.co, inventée) : le comptage de la 1re page y est gardé. */
const SUPABASE = ['https', '://essai-invente.supabase.co'].join('');
const clientSupabase = (rep) => client(rep, { lireConnexion: () => ({ ...connexion(), adresseBase: SUPABASE }) });

describe('lecture', () => {
  test('colonnes nommées, filtres, tri : bonne adresse, en-têtes apikey et Bearer', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [{ id: 'a' }] }));
    const r = await c.lire('factures', { colonnes: ['id', 'statut'], filtres: [['statut', 'eq', 'a_valider'], ['id', 'in', ['x', 'y"z']]], tri: [{ col: 'created_at', asc: false }, 'id'] });
    assert.deepEqual(r.lignes, [{ id: 'a' }]);
    assert.equal(r.tronque, false);
    const { url, init } = f.appels[0];
    assert.equal(url.origin, BASE);
    assert.equal(url.pathname, '/rest/v1/factures');
    assert.equal(url.searchParams.get('select'), 'id,statut');
    assert.equal(url.searchParams.get('statut'), 'eq.a_valider');
    assert.equal(url.searchParams.get('id'), 'in.("x","y\\"z")');
    assert.equal(url.searchParams.get('order'), 'created_at.desc,id.asc');
    assert.equal(init.headers.apikey, 'cle-publique-inventee');
    assert.equal(init.headers.Authorization, 'Bearer badge-inventé');
  });
  test('refuse l’étoile, les noms douteux et les opérateurs inconnus : rien n’est envoyé', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [] }));
    await assert.rejects(c.lire('factures', { colonnes: ['*'] }), /refusé/);
    await assert.rejects(c.lire('factures', { colonnes: [] }), /nommer/);
    await assert.rejects(c.lire('factures; drop', { colonnes: ['id'] }), /refusé/);
    await assert.rejects(c.lire('factures', { colonnes: ['id'], filtres: [['id', 'ou', 1]] }), /inconnu/);
    await assert.rejects(c.lire('factures', { colonnes: ['id'], filtres: [['id) or (1', 'eq', 1]] }), /refusé/);
    assert.equal(f.appels.length, 0);
  });
  test('page par page : s’arrête à la première page non pleine', async () => {
    const { f, c } = client((u) => ({ status: 200, corps: Number(u.searchParams.get('offset')) === 0 ? Array.from({ length: 3 }, (_, i) => ({ i })) : [{ i: 99 }] }));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(r.lignes.length, 4);
    assert.equal(r.tronque, false);
    assert.deepEqual(f.appels.map((a) => a.url.searchParams.get('offset')), ['0', '3']);
  });
  test('plafond de 20 pages DIT à voix haute (jamais une liste coupée en silence)', async () => {
    const { f, c } = client(() => ({ status: 200, corps: Array.from({ length: TAILLE_PAGE }, (_, i) => ({ i })) }));
    const r = await c.lire('t', { colonnes: ['i'], tri: ['i'] });
    assert.equal(f.appels.length, PAGES_MAX);
    assert.equal(r.lignes.length, PAGES_MAX * TAILLE_PAGE);
    assert.equal(r.tronque, true);
    assert.match(r.message, /20 pages/);
  });
  test('cas vide : liste vide, pas tronquée, pas de message', async () => {
    const { c } = client(() => ({ status: 200, corps: [] }));
    assert.deepEqual(await c.lire('t', { colonnes: ['i'] }), { lignes: [], tronque: false, message: '' });
  });
  test('réponse qui n’est pas une liste : erreur, pas une liste vide', async () => {
    const { c } = client(() => ({ status: 200, corps: { message: 'x' } }));
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reponse');
  });
});

describe('compter (plan C8, 044)', () => {
  test('C8-3 une ligne demandée, Prefer count=exact, total lu dans Content-Range ; sans total : erreur (jamais un faux 0) ; nom douteux : rien n’est envoyé', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [{ article_fournisseur_id: 'a' }], entetes: { 'Content-Range': '0-0/20' } }));
    assert.equal(await c.compter('v_hausses_a_traiter', 'article_fournisseur_id'), 20);
    const { url, init } = f.appels[0];
    assert.equal(url.pathname, '/rest/v1/v_hausses_a_traiter');
    assert.equal(url.searchParams.get('select'), 'article_fournisseur_id');
    assert.equal(url.searchParams.get('limit'), '1');
    assert.equal(url.searchParams.get('order'), 'article_fournisseur_id.asc');
    assert.equal(init.headers.Prefer, 'count=exact');
    const vide = client(() => ({ status: 200, corps: [], entetes: { 'Content-Range': '*/0' } }));
    assert.equal(await vide.c.compter('v_hausses_a_traiter', 'article_fournisseur_id'), 0);
    const sans = client(() => ({ status: 200, corps: [] }));
    await assert.rejects(sans.c.compter('v_hausses_a_traiter', 'article_fournisseur_id'), (e) => e.code === 'reponse');
    const douteux = client(() => ({ status: 200, corps: [] }));
    await assert.rejects(douteux.c.compter('t; drop', 'id'), /refusé/);
    assert.equal(douteux.f.appels.length, 0);
  });
});

describe('badge, reconnexion et erreurs', () => {
  test('sans la mention role : un rafraîchissement forcé, puis « Reconnecte-toi » (jamais une liste vide)', async () => {
    const demandes = [];
    const f = fauxReseau(() => ({ status: 200, corps: [] }));
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: async (forcer) => { demandes.push(Boolean(forcer)); return { jeton: 'j', claims: {} }; }, fetchImpl: f });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reconnexion' && e.message === MESSAGE_RECONNEXION);
    assert.deepEqual(demandes, [false, true]);
    assert.equal(f.appels.length, 0, 'aucun appel avec un badge sans mention');
  });
  test('mention absente puis présente après rafraîchissement : ça passe', async () => {
    let n = 0;
    const f = fauxReseau(() => ({ status: 200, corps: [] }));
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: async (forcer) => ({ jeton: forcer ? 'neuf' : 'vieux', claims: forcer ? { role: 'authenticated', espace_base: 'essai' } : {} }), fetchImpl: f });
    await c.lire('t', { colonnes: ['i'] });
    assert.equal(f.appels[0].init.headers.Authorization, 'Bearer neuf');
    assert.equal(n, 0);
  });
  test('401 et 403 de la base : « Reconnecte-toi »', async () => {
    for (const statut of [401, 403]) {
      const { c } = client(() => ({ status: statut, corps: { message: 'jwt' } }));
      await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reconnexion' && e.statut === statut);
    }
  });
  test('A15-1 401 et 403 : message et code inchangés ; le code de la porte (corps) est gardé dans codeServeur, jamais un texte libre', async () => {
    for (const [corps, attendu] of [[{ code: 'lecture_refusee', message: 'x' }, 'lecture_refusee'], [{ code: 'acces_refuse' }, 'acces_refuse'], [{ message: 'jwt' }, null], [{ code: 'Pas Un Code !' }, null], [null, null]]) {
      const { c } = client(() => ({ status: 403, corps }));
      await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reconnexion' && e.message === MESSAGE_RECONNEXION && e.statut === 403 && e.codeServeur === attendu);
    }
  });
  test('erreur 500 et réseau coupé : messages en français', async () => {
    await assert.rejects(client(() => ({ status: 500, corps: {} })).c.lire('t', { colonnes: ['i'] }), /souci/);
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: async () => { throw new Error('coupé'); } });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reseau' && /impossible/.test(e.message));
  });
  test('connexion non réglée : l’erreur de lireConnexion remonte', async () => {
    const c = creerClient({ lireConnexion: () => { throw new Error('Connexion à la base non réglée'); }, obtenirBadge: badgeBon, fetchImpl: fauxReseau(() => ({ status: 200, corps: [] })) });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), /non réglée/);
  });
  test('MODE_EMULATEURS : aucun appel réseau réel sans faux réseau explicite', async () => {
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, modeEmulateurs: true });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'mode_test');
  });
});

describe('corrections de la relecture', () => {
  test('badge d’un autre espace (ou sans espace) : « Reconnecte-toi », rien n’est envoyé', async () => {
    for (const claims of [{ role: 'authenticated', espace_base: 'autre' }, { role: 'authenticated' }]) {
      const f = fauxReseau(() => ({ status: 200, corps: [] }));
      const c = creerClient({ lireConnexion: connexion, obtenirBadge: async () => ({ jeton: 'j', claims }), fetchImpl: f });
      await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'reconnexion');
      assert.equal(f.appels.length, 0);
    }
  });
  test('refus SQL 400 « acces_base_refuse » : « Reconnecte-toi » ; autres détails exposés dans `detail`', async () => {
    await assert.rejects(client(() => ({ status: 400, corps: { details: 'acces_base_refuse' } })).c.appeler('f'), (e) => e.code === 'reconnexion' && e.detail === 'acces_base_refuse');
    for (const d of ['ticket_trop_de_demandes', 'favori_cle_inconnue']) {
      await assert.rejects(client(() => ({ status: 400, corps: { message: 'm', details: d } })).c.appeler('f'), (e) => e.code === 'refus' && e.detail === d);
    }
  });
  test('2e page sans tri : refusée ; avec tri : lue', async () => {
    const pleine = (u) => ({ status: 200, corps: Array.from({ length: 2 }, (_, i) => ({ i })) });
    await assert.rejects(client(pleine).c.lire('t', { colonnes: ['i'], tailleLot: 2 }), /sans tri/);
    const { f, c } = client((u) => ({ status: 200, corps: Number(u.searchParams.get('offset')) ? [{ i: 9 }] : [{ i: 1 }, { i: 2 }] }));
    assert.equal((await c.lire('t', { colonnes: ['i'], tailleLot: 2, tri: ['i'] })).lignes.length, 3);
    assert.equal(f.appels[0].init.headers.Prefer, undefined); // PERF1 · P4 : plus de comptage à la 1re page derrière la porte
  });
  test('tailleLot borné à 1000 ; derrière la porte (total seulement sur count=exact, comme elle) : arrêt à la page vide ; sans tri + page pleine = erreur', async () => {
    // Faux serveur comme la porte : 1 000 lignes en tout ; le total n'est annoncé que si la demande porte `count=exact`.
    const porte = (u, init) => {
      const off = Number(u.searchParams.get('offset'));
      const n = off === 0 ? 1000 : 0;
      return { status: 200, corps: Array.from({ length: n }, (_, i) => ({ i })), entetes: init.headers.Prefer === 'count=exact' ? { 'Content-Range': `0-999/1000` } : { 'Content-Range': `${off}-${off + n - 1}/*` } };
    };
    const { f, c } = client(porte);
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 5000, tri: ['i'] });
    assert.equal(f.appels.length, 2);
    assert.equal(f.appels[0].url.searchParams.get('limit'), '1000');
    assert.equal(r.lignes.length, 1000);
    assert.equal(r.tronque, false);
    await assert.rejects(client(porte).c.lire('t', { colonnes: ['i'], tailleLot: 5000 }), /sans tri/);
    // Base Supabase (comptage à la 1re page) : une seule demande, comme avant.
    const s = clientSupabase(porte);
    assert.equal((await s.c.lire('t', { colonnes: ['i'], tailleLot: 5000 })).tronque, false);
    assert.equal(s.f.appels.length, 1);
  });
  test('noms réservés refusés comme colonnes ; null et undefined refusés comme valeurs de filtre ; « * » littéral dans like', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [] }));
    for (const nom of ['select', 'order', 'limit', 'offset', 'and', 'or', 'not']) {
      await assert.rejects(c.lire('t', { colonnes: [nom] }), /réservé/, nom);
      await assert.rejects(c.lire('t', { colonnes: ['i'], filtres: [[nom, 'eq', 1]] }), /réservé/, nom);
    }
    await assert.rejects(c.lire('t', { colonnes: ['i'], filtres: [['i', 'eq', null]] }), /valeur/);
    await assert.rejects(c.lire('t', { colonnes: ['i'], filtres: [['i', 'eq', undefined]] }), /valeur/);
    assert.equal(f.appels.length, 0);
    await c.lire('t', { colonnes: ['i'], filtres: [['i', 'is', null], ['n', 'ilike', 'a*b']] });
    assert.equal(f.appels[0].url.searchParams.get('i'), 'is.null');
    assert.equal(f.appels[0].url.searchParams.get('n'), 'ilike.a\\*b');
  });
  test('les appels refusent les redirections', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [] }));
    await c.appeler('f');
    assert.equal(f.appels[0].init.redirect, 'error');
  });
});

describe('adresses : https seulement, vérifié par la couche elle-même', () => {
  test('adresseHttps accepte https, refuse le reste', () => {
    assert.equal(adresseHttps(BASE).origin, BASE);
    for (const mauvaise of ['http://a.invalid', 'ftp://a.invalid', 'javascript:alert(1)', 'a.invalid', '', null, undefined, 'data:text/html,x', '//a.invalid']) {
      assert.throws(() => adresseHttps(mauvaise), (e) => e instanceof ErreurBase && e.code === 'adresse', String(mauvaise));
    }
  });
  test('une adresse de base en http est refusée avant tout envoi (le badge ne part jamais)', async () => {
    const f = fauxReseau(() => ({ status: 200, corps: [] }));
    const c = creerClient({ lireConnexion: () => ({ ...connexion(), adresseBase: 'http://base-essai.invalid' }), obtenirBadge: badgeBon, fetchImpl: f });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), (e) => e.code === 'adresse');
    await assert.rejects(c.appeler('une_fonction'), (e) => e.code === 'adresse');
    assert.equal(f.appels.length, 0);
  });
  test('clé publique absente : refus', async () => {
    const c = creerClient({ lireConnexion: () => ({ ...connexion(), clePublique: '' }), obtenirBadge: badgeBon, fetchImpl: fauxReseau(() => ({ status: 200, corps: [] })) });
    await assert.rejects(c.lire('t', { colonnes: ['i'] }), /clé publique/);
  });
});

describe('fonctions, ticket, lien de PDF, test de connexion', () => {
  test('appeler : POST sur la fonction, arguments nommés', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [1] }));
    assert.deepEqual(await c.appeler('lister_favoris_os', { p_objet: 'x' }), [1]);
    assert.equal(f.appels[0].url.pathname, '/rest/v1/rpc/lister_favoris_os');
    assert.equal(f.appels[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(f.appels[0].init.body), { p_objet: 'x' });
    await assert.rejects(c.appeler('x/../y'), /refusé/);
  });
  test('demanderTicket : appelle demander_ticket_n8n avec l’usage ; accepte une chaîne ; refuse une réponse vide', async () => {
    const { f, c } = client(() => ({ status: 200, corps: 'ticket-inventé' }));
    assert.equal(await c.demanderTicket('actions'), 'ticket-inventé');
    assert.equal(f.appels[0].url.pathname, '/rest/v1/rpc/demander_ticket_n8n');
    assert.deepEqual(JSON.parse(f.appels[0].init.body), { p_usage: 'actions' });
    await assert.rejects(client(() => ({ status: 200, corps: null })).c.demanderTicket('actions'), (e) => e.code === 'reponse');
  });
  test('lienPdf : lien signé relatif complété avec l’adresse de la base ; chemins douteux refusés ; lien d’une autre origine refusé', async () => {
    const { f, c } = client(() => ({ status: 200, corps: { signedURL: '/object/sign/factures/a/b%20c.pdf?token=zzz' } }));
    const lien = await c.lienPdf('factures', 'a/b c.pdf', 600);
    assert.equal(lien, `${BASE}/storage/v1/object/sign/factures/a/b%20c.pdf?token=zzz`);
    assert.equal(f.appels[0].url.pathname, '/storage/v1/object/sign/factures/a/b%20c.pdf');
    assert.deepEqual(JSON.parse(f.appels[0].init.body), { expiresIn: 600 });
    await assert.rejects(c.lienPdf('factures', '../secret.pdf'), /refusé/);
    await assert.rejects(c.lienPdf('factures', '/a.pdf'), /refusé/);
    const autre = client(() => ({ status: 200, corps: { signedURL: 'https://autre.invalid/x' } })).c;
    await assert.rejects(autre.lienPdf('factures', 'a.pdf'), /refusé/);
    await assert.rejects(client(() => ({ status: 200, corps: {} })).c.lienPdf('factures', 'a.pdf'), (e) => e.code === 'reponse');
  });
  test('lireFichier : UN lien signé, puis le fichier lu avec ce lien seul (ni badge ni clé) ; fichier introuvable : la phrase de la base ; réseau coupé : dit', async () => {
    const appels = [];
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: async (url, init) => {
      appels.push({ url: String(url), init });
      if (init.method === 'POST') return new Response(JSON.stringify({ signedURL: '/object/sign/factures/a.pdf?token=zzz' }), { status: 200 });
      return new Response('%PDF-essai', { status: 200 });
    } });
    assert.equal(await (await c.lireFichier('factures', 'a.pdf', 600)).text(), '%PDF-essai');
    assert.deepEqual(appels.map((a) => a.init.method), ['POST', 'GET']);
    assert.equal(appels[1].url, `${BASE}/storage/v1/object/sign/factures/a.pdf?token=zzz`);
    assert.equal(appels[1].init.headers, undefined);
    const avec = (suite) => creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: async (url, init) => (init.method === 'POST' ? new Response(JSON.stringify({ signedURL: '/object/sign/factures/a.pdf?token=z' }), { status: 200 }) : suite()) });
    await assert.rejects(avec(() => new Response(JSON.stringify({ message: 'Fichier introuvable.' }), { status: 404 })).lireFichier('factures', 'a.pdf'), (e) => e.message === 'Fichier introuvable.' && e.statut === 404);
    await assert.rejects(avec(() => { throw new Error('coupé'); }).lireFichier('factures', 'a.pdf'), (e) => e.code === 'reseau');
    await assert.rejects(c.lireFichier('factures', '../a.pdf'), /refusé/);
  });
  test('tester : appelle lister_favoris_os (une liste vide ne suffit pas à dire « ça marche » : un refus est une erreur)', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [] }));
    assert.deepEqual(await c.tester(), { ok: true });
    assert.equal(f.appels[0].url.pathname, '/rest/v1/rpc/lister_favoris_os');
    const refus = client(() => ({ status: 400, corps: { message: 'refus', details: 'acces_base_refuse' } })).c;
    await assert.rejects(refus.tester(), (e) => e.code === 'reconnexion');
  });
});

// ─── Verrou : seuls js/os/supabase.js et js/os/actions-metier.js parlent au réseau ───
describe('verrou réseau : un appel au réseau n’existe que dans les deux fichiers de la couche d’accès', () => {
  const racine = new URL('..', import.meta.url).pathname;
  const MOTS = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b/;
  const AUTORISES = ['js/os/supabase.js', 'js/os/actions-metier.js'];
  // Décision prise seul : js/os/pwa.js lit déjà « version.json » (adresse relative, même site) pour détecter une nouvelle version : exception exacte, verrouillée ci-dessous.
  const EXCEPTION_PWA = 'js/os/pwa.js';
  const EXCEPTION_INIT = 'js/os/firebase-init.js'; // chantier 0, navigateur (26/11/2026) : configuration Firebase lue dans /__/firebase/init.json (adresse relative du site)
  const EXCEPTION_LIBHEIF = 'js/os/libheif-chargement.js'; // photos HEIC (26/12/2026) : le WebAssembly de libheif, rangé dans assets/vendor/libheif/ (même site) : exception exacte, verrouillée ci-dessous.
  const fichiers = (dossier, sortie = []) => {
    for (const nom of readdirSync(dossier)) {
      const chemin = join(dossier, nom);
      if (statSync(chemin).isDirectory()) fichiers(chemin, sortie);
      else if (/\.(js|mjs|html)$/.test(nom)) sortie.push(chemin.slice(racine.length).replaceAll('\\', '/'));
    }
    return sortie;
  };
  test('aucun autre fichier de js/ ne contient fetch(, XMLHttpRequest, sendBeacon, WebSocket ou EventSource', () => {
    const trouves = fichiers(join(racine, 'js')).filter((f) => !AUTORISES.includes(f) && f !== EXCEPTION_PWA && f !== EXCEPTION_INIT && f !== EXCEPTION_LIBHEIF && MOTS.test(readFileSync(join(racine, f), 'utf8')));
    assert.deepEqual(trouves, []);
  });
  test('exception de pwa.js : un seul fetch( relatif vers version.json, aucun autre mot réseau', () => {
    const s = readFileSync(join(racine, EXCEPTION_PWA), 'utf8');
    assert.equal([...s.matchAll(/\bfetch\s*\(/g)].length, 1);
    assert.match(s, /fetch\(`version\.json\?t=/);
    assert.doesNotMatch(s, /XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b/);
  });
  test('exception de firebase-init.js : un seul fetch(, vers l\'adresse relative /__/firebase/init.json, aucun autre mot réseau ni adresse http', () => {
    const s = readFileSync(join(racine, EXCEPTION_INIT), 'utf8');
    assert.equal([...s.matchAll(/\bfetch\s*\(/g)].length, 1);
    assert.match(s, /export const ADRESSE_CONFIG_HEBERGEMENT = '\/__\/firebase\/init\.json';/);
    assert.match(s, /await charger\(ADRESSE_CONFIG_HEBERGEMENT, essai === 0 \? \{ credentials: 'same-origin' \} : \{ cache: 'no-store' \}\)/); // 1er essai ordinaire (servi par le préchargement de index.html), reprises en no-store
    assert.doesNotMatch(s, /XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b|https?:\/\//);
  });
  test('exception de libheif-chargement.js : un seul fetch(, vers libheif.wasm dans assets/vendor/libheif/, aucun autre mot réseau ni adresse http', () => {
    const s = readFileSync(join(racine, EXCEPTION_LIBHEIF), 'utf8');
    assert.equal([...s.matchAll(/\bfetch\s*\(/g)].length, 1);
    assert.match(s, /const DOSSIER_LIBHEIF = '\.\.\/\.\.\/assets\/vendor\/libheif\/';/);
    assert.match(s, /const dossier = new URL\(DOSSIER_LIBHEIF, import\.meta\.url\);/);
    assert.match(s, /fetch\(new URL\('libheif\.wasm', dossier\)\)/);
    assert.equal([...s.matchAll(/\bchargerScript\s*\(/g)].length, 1);
    assert.equal([...s.matchAll(/createElement\s*\(/g)].length, 1);
    assert.match(s, /createElement\('script'\)/);
    assert.doesNotMatch(s, /['"`]\/\//);
    assert.doesNotMatch(s, /XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b|http/i);
  });
  // ─── Code chargé après coup : balises script créées par le code et import() (le verrou ci-dessus ne les voyait pas) ───
  // Lignes de commentaire retirées avant la recherche ; une mention en fin de ligne de code fait échouer (prudence voulue).
  // assets/vendor/ (bibliothèques tierces rangées chez nous : pdf.js, ECharts, libheif) est exclu VOLONTAIREMENT : code non écrit ici, qui crée lui-même scripts et workers.
  const sansCommentaires = (s, f = '') => s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/<!--[\s\S]*?-->/g, (c) => (f.endsWith('.html') ? '' : c)).replace(/([;{)])[ \t]+\/\/[^'"`\n]*$/gm, '$1');
  const codeCharge = () => [...fichiers(join(racine, 'js')), ...fichiers(join(racine, 'ressources')), ...fichiers(join(racine, 'espace')), ...fichiers(join(racine, 'scripts/modeles')), 'index.html']
    .map((f) => [f, sansCommentaires(readFileSync(join(racine, f), 'utf8'), f)]);
  const CREE_DU_CODE = /['"`][sS][cC][rR][iI][pP][tT]['"`]|importScripts|\bnew\s+(?:Shared)?Worker\b|\b(?:self|window|globalThis)\s*\.\s*(?:Shared)?Worker\b|serviceWorker\s*\.\s*register|document\s*\.\s*write|\beval\b|\bFunction\s*\(|\bset(?:Timeout|Interval)\s*\(\s*['"`]/;
  // Seul import() admis : un texte fixe, entier, qui commence par ./ ou ../ (ni variable, ni assemblage, ni autre adresse).
  const importsDynamiquesDouteux = (s) => [...s.matchAll(/\bimport\s*\(/g)]
    .map((m) => s.slice(m.index, m.index + 120))
    .filter((extrait) => !/^import\s*\(\s*(['"])\.\.?\/[^'"\n]*\1\s*[),]/.test(extrait));
  // Les seuls import() existants qui ne sont pas un texte fixe relatif, chacun au caractère près et une seule fois.
  const IMPORTS_ADMIS = [
    ['js/os/crmsql-appel.js', "import('https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js')"], // SDK Firebase de Google, à la demande
    ['js/os/lecture-ia-ecran.js', "import(n ? `./lecture-ia-regles.js?relu=${n}` : './lecture-ia-regles.js')"], // « Réessayer » : même fichier, adresse neuve
    ['js/os/lecture-ia-regles.js', 'import(n ? `${FICHIER_REGLES}?relu=${n}` : FICHIER_REGLES)'], // idem ; FICHIER_REGLES figé ci-dessous
  ];
  const adressesImportees = (s) => [
    ...s.matchAll(/(?:^|;|\}|\*\/)[ \t]*import\s*(?:(?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|\*\s*as\s+[\w$]+|[\w$]+)\s*from\s*)?['"]([^'"\n]*)['"]/gm),
    ...s.matchAll(/(?:^|;|\}|\*\/)[ \t]*export\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})\s*from\s*['"]([^'"\n]*)['"]/gm),
  ].map((m) => m[1]);
  const balisesAvecSource = (s) => [...s.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]*)/gi)].map((m) => m[1]);

  test('une balise script n’est créée par le code que dans google-picker.js et libheif-chargement.js ; ni worker, ni eval, ni document.write', () => {
    const trouves = codeCharge().filter(([f, s]) => f.endsWith('.html') ? CREE_DU_CODE.test(s) : (CREE_DU_CODE.test(s) || /<script[\s>]/i.test(s))).map(([f]) => f);
    assert.deepEqual(trouves.sort(), ['js/os/google-picker.js', EXCEPTION_LIBHEIF]);
  });
  test('exception de google-picker.js : une seule balise script, pour les deux scripts de Google exactement (fenêtre Drive et autorisation)', () => {
    const s = sansCommentaires(readFileSync(join(racine, 'js/os/google-picker.js'), 'utf8'));
    assert.equal(s.match(new RegExp(CREE_DU_CODE.source, 'g')).length, 1);
    assert.match(s, /createElement\('script'\), \{ src, async: true \}\)/);
    assert.deepEqual(s.match(/(?:https?:)?\/\/[^'"`\s]+/g), ['https://apis.google.com/js/api.js', 'https://accounts.google.com/gsi/client']);
    assert.match(s, /const SCRIPT_API = 'https:\/\/apis\.google\.com\/js\/api\.js';/);
    assert.match(s, /const SCRIPT_IDENTITE = 'https:\/\/accounts\.google\.com\/gsi\/client';/);
    assert.deepEqual(s.match(/chargerScript\([^)]*\)/g), ['chargerScript(src)', 'chargerScript(SCRIPT_API)', 'chargerScript(SCRIPT_IDENTITE)']);
    assert.doesNotMatch(s, /export[^\n]*chargerScript/);
  });
  test('tout import() vise un fichier de l’appli, en texte fixe (./ ou ../)', () => {
    const restants = [...IMPORTS_ADMIS];
    const refuses = codeCharge().flatMap(([f, s]) => importsDynamiquesDouteux(s).filter((e) => {
      const i = restants.findIndex(([fichier, texte]) => fichier === f && e.startsWith(texte));
      if (i < 0) return true;
      restants.splice(i, 1);
      return false;
    }).map((e) => `${f} : ${e}`));
    assert.deepEqual(refuses, []);
    assert.deepEqual(restants, [], 'exception devenue inutile : la retirer');
    assert.match(readFileSync(join(racine, 'js/os/lecture-ia-regles.js'), 'utf8'), /^export const FICHIER_REGLES = '\.\/regles-lecture-donnees\.js';$/m);
  });
  test('import et export from : fichiers de l’appli, plus les quatre fichiers Firebase exacts de Google', () => {
    const exterieures = codeCharge().flatMap(([, s]) => adressesImportees(s)).filter((a) => !/^\.\.?\//.test(a));
    assert.deepEqual([...new Set(exterieures)].sort(), ['app', 'auth', 'firestore', 'functions'].map((n) => `https://www.gstatic.com/firebasejs/12.19.0/firebase-${n}.js`));
  });
  test('pages HTML : les seules balises script avec une adresse sont js/main.js et le script.js de ressources', () => {
    const trouves = codeCharge().filter(([f]) => f.endsWith('.html')).flatMap(([f, s]) => balisesAvecSource(s).map((a) => `${f} -> ${a}`));
    assert.deepEqual(trouves.sort(), ['index.html -> js/main.js', 'ressources/index.html -> script.js']);
  });
  // Balise dont le nom n'est pas un texte fixe : elle pourrait être un script. Liste exacte de l'existant (aides h() et dessins SVG).
  const balisesVariables = (s) => [...s.matchAll(/\bcreateElement\s*\(\s*(?![\s'"])[^)]*\)|\bcreateElementNS\s*\(\s*[^,]*,\s*(?![\s'"])[^)]*\)/g)].map((m) => m[0]);
  test('createElement avec un nom variable : seulement les appels existants', () => {
    assert.deepEqual(codeCharge().flatMap(([f, s]) => balisesVariables(s).map((a) => `${f} : ${a}`)).sort(), [
      'js/modules/console/schema.js : createElementNS(NS, nom)',
      'js/modules/reseauxsociaux/carte-ecran.js : createElementNS(NS, tag)',
      'js/os/ui.js : createElement(tag)',
      'js/os/village-ecran.js : createElementNS(NS, nom)',
    ]);
  });
  test('pdf.js : son worker est le fichier rangé dans assets/vendor/, ligne figée', () => {
    const lignes = codeCharge().flatMap(([f, s]) => s.split('\n').filter((l) => /workerSrc|workerPort|GlobalWorkerOptions/.test(l)).map((l) => `${f} : ${l.trim()}`));
    assert.deepEqual(lignes, ["js/modules/achatscommun/pdf-lecteur.js : m.GlobalWorkerOptions.workerSrc = new URL('../../../assets/vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;"]);
  });
  const BASE_OU_CADRE = /<base\b[^>]*\bhref\s*=|(?:createElement|\bh)\s*\(\s*['"`]base['"`]|<iframe\b[^>]*?\ssrc\s*=\s*["']?\s*(?:[a-z][a-z0-9+.-]*:|\/\/|\$\{)/i;
  test('ni <base href> ni <iframe src> vers l’extérieur ; les cadres créés par le code restent sans adresse', () => {
    assert.deepEqual(codeCharge().filter(([, s]) => BASE_OU_CADRE.test(s)).map(([f]) => f), []);
    const cadres = codeCharge().filter(([f, s]) => !f.endsWith('.html') && /['"`]iframe['"`]/i.test(s));
    assert.deepEqual(cadres.map(([f]) => f).sort(), ['js/modules/devis/editeur-ecran.js', 'js/modules/veille/ecran.js']);
    for (const [f, s] of cadres) assert.doesNotMatch(s, /['"`]iframe['"`][^\n]*\bsrc\s*:|\b(?:cadre|corps)\.src\s*=/, f);
  });
  test('la surveillance voit bien les cas interdits (essai de la surveillance elle-même)', () => {
    const ailleurs = ['https', '://ailleurs.invalid/x.js'].join('');
    for (const s of [`await import('${ailleurs}')`, 'import(adresse)', "import('./a/' + nom)", "import(\n  '//ailleurs.invalid/x.js')", 'import(`./${nom}.js`)']) assert.equal(importsDynamiquesDouteux(s).length, 1, s);
    assert.deepEqual(importsDynamiquesDouteux("await import('../os/ui.js')"), []);
    for (const s of [`import '${ailleurs}';`, `import x from '${ailleurs}';`, `import {\n a,\n} from '${ailleurs}';`, `export * from '${ailleurs}';`]) assert.deepEqual(adressesImportees(s), [ailleurs], s);
    for (const s of ["createElement('script')", 'el("script", { src })', "createElementNS(svg, 'script')", 'new Worker(u)', 'importScripts(u)']) assert.match(s, CREE_DU_CODE);
    for (const s of ["Function('x')()", "setTimeout('a()', 1)", "(0, eval)(t)", 'new self.Worker(u)', 'new window.Worker(u)', "createElement('SCRIPT')"]) assert.match(s, CREE_DU_CODE, s);
    for (const s of ['document.createElement(nom)', 'document.createElementNS(NS, t)']) assert.equal(balisesVariables(s).length, 1, s);
    for (const s of [`<base href="/x/">`, `<iframe title="a" src="${ailleurs}"></iframe>`, "h('base', {})"]) assert.match(s, BASE_OU_CADRE, s);
    for (const s of [`} import '${ailleurs}';`, `a() /* c */ import x from '${ailleurs}';`]) assert.deepEqual(adressesImportees(s), [ailleurs], s);
    assert.match(sansCommentaires("const a = '<!--'; eval(x); const b = '-->';", 'js/x.js'), CREE_DU_CODE);
    assert.deepEqual(balisesAvecSource(`<script defer src="${ailleurs}"></script>`), [ailleurs]);
  });
  test('les deux fichiers de la couche ne contiennent aucune adresse en dur (ni http, ni https)', () => {
    for (const f of AUTORISES) assert.doesNotMatch(readFileSync(join(racine, f), 'utf8'), /https?:\/\//, f);
  });
  test('seul actions-metier.js peut envoyer à un webhook : supabase.js ne connaît pas les webhooks', () => {
    assert.doesNotMatch(readFileSync(join(racine, 'js/os/supabase.js'), 'utf8'), /webhooks/);
  });
});

// PERF1 · P4 (15/12/2026) : derrière la porte, plus de comptage à la 1re page (la porte lançait la vue deux fois) ; il reste à la 1re page d'une base Supabase
// et à la dernière page permise. Les attentes ci-dessous sont celles d'une base derrière la porte, sauf mention « Supabase ».
describe('P2 · comptage seulement à la première page (optimisation du chargement, étape 2)', () => {
  const pleine = (n) => Array.from({ length: n }, (_, i) => ({ i }));
  /** Faux serveur : annonce le total (Content-Range) seulement si la demande porte `count=exact`, comme la porte. */
  const serveur = (total, lignesParPage = 3) => (u, init) => {
    const off = Number(u.searchParams.get('offset'));
    const n = Math.max(0, Math.min(lignesParPage, total - off));
    const compte = init.headers.Prefer === 'count=exact';
    return { status: 200, corps: pleine(n), entetes: compte ? { 'Content-Range': `${off}-${off + n - 1}/${total}` } : { 'Content-Range': `${off}-${off + n - 1}/*` } };
  };
  test('P2.1 une lecture de 3 pages : aucun comptage derrière la porte (PERF1 · P4) ; base Supabase : à la page 1 seulement', async () => {
    const { f, c } = client(serveur(9));
    await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 4); // 3 pages pleines puis une page vide : la fin se voit à la page non pleine
    assert.ok(f.appels.every((a) => a.init.headers.Prefer === undefined));
    const s = clientSupabase(serveur(9));
    await s.c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(s.f.appels.length, 3);
    assert.equal(s.f.appels[0].init.headers.Prefer, 'count=exact');
    assert.equal(s.f.appels[1].init.headers.Prefer, undefined);
    assert.equal(s.f.appels[2].init.headers.Prefer, undefined);
  });
  test('P2.1b (ancien P2.1, conservé pour une base Supabase) les pages 2 et 3 partent sans comptage', async () => {
    const { f, c } = clientSupabase(serveur(9));
    await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 3);
    assert.equal(f.appels[0].init.headers.Prefer, 'count=exact');
    assert.equal(f.appels[1].init.headers.Prefer, undefined);
    assert.equal(f.appels[2].init.headers.Prefer, undefined);
  });
  test('P2.2 mêmes lignes, même tronque, même message qu’avant (pages 2+ sans total)', async () => {
    const { c } = client(serveur(8));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(r.lignes.length, 8);
    assert.equal(r.tronque, false);
    assert.equal(r.message, '');
    assert.deepEqual(Object.keys(r).sort(), ['lignes', 'message', 'tronque']);
  });
  test('P2.3 une lecture d’une seule page : une demande, sans comptage derrière la porte (PERF1 · P4)', async () => {
    const { f, c } = client(serveur(2));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 1);
    assert.equal(f.appels[0].init.headers.Prefer, undefined);
    assert.equal(r.lignes.length, 2);
  });
  test('P2.4 total exactement multiple de la taille de page : Supabase, pas de page en trop ; derrière la porte, une page vide de plus (sans comptage, PERF1 · P4)', async () => {
    const p = client(serveur(6));
    const rp = await p.c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(p.f.appels.length, 3);
    assert.equal(rp.lignes.length, 6);
    assert.equal(rp.tronque, false);
    const { f, c } = clientSupabase(serveur(6));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 2);
    assert.equal(r.lignes.length, 6);
    assert.equal(r.tronque, false);
  });
  test('P2.5 plafond de 20 pages inchangé (liste coupée dite à voix haute)', async () => {
    const { f, c } = client(serveur(5 * PAGES_MAX, 1));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 1, tri: ['i'] });
    assert.equal(f.appels.length, PAGES_MAX);
    assert.equal(r.tronque, true);
    assert.match(r.message, /20 pages/);
  });
  test('P2.6 total = 20 pages pile : 20 demandes, tronque faux', async () => {
    const { f, c } = client(serveur(PAGES_MAX * 2, 2));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 2, tri: ['i'] });
    assert.equal(f.appels.length, PAGES_MAX);
    assert.equal(r.lignes.length, PAGES_MAX * 2);
    assert.equal(r.tronque, false);
  });
  test('P2.7 total annoncé plus grand que les lignes rendues, pages non pleines : continue jusqu’au plafond, tronque vrai (comme avant, base Supabase)', async () => {
    const p = client((u, init) => ({ status: 200, corps: pleine(1), entetes: init.headers.Prefer ? { 'Content-Range': '0-0/100' } : {} }));
    assert.equal((await p.c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] })).tronque, false); // derrière la porte : page non pleine = fin (plafond de la porte = TAILLE_PAGE)
    assert.equal(p.f.appels.length, 1);
    const { f, c } = clientSupabase((u, init) => ({ status: 200, corps: pleine(1), entetes: init.headers.Prefer ? { 'Content-Range': '0-0/100' } : {} }));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, PAGES_MAX);
    assert.equal(r.tronque, true);
  });
  test('P2.8 page 1 sans total : règle « page pleine » d’avant', async () => {
    const { f, c } = client((u) => ({ status: 200, corps: Number(u.searchParams.get('offset')) === 0 ? pleine(3) : pleine(1) }));
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 2);
    assert.equal(r.lignes.length, 4);
    assert.equal(r.tronque, false);
  });
  test('P2.9 compter envoie toujours count=exact', async () => {
    const { f, c } = client(() => ({ status: 200, corps: [{ i: 1 }], entetes: { 'Content-Range': '0-0/42' } }));
    assert.equal(await c.compter('t', 'i'), 42);
    assert.equal(f.appels[0].init.headers.Prefer, 'count=exact');
  });
  test('P2.11 un total reçu sur une page suivante reste prioritaire', async () => {
    // Page 1 annonce 4, la page 2 annonce 9 (des lignes sont arrivées pendant la lecture) : on suit le dernier total reçu.
    const { f, c } = client((u) => {
      const off = Number(u.searchParams.get('offset'));
      return { status: 200, corps: pleine(3), entetes: off === 0 ? { 'Content-Range': '0-2/4' } : (off === 3 ? { 'Content-Range': '3-5/9' } : {}) };
    });
    const r = await c.lire('t', { colonnes: ['i'], tailleLot: 3, tri: ['i'] });
    assert.equal(f.appels.length, 3);
    assert.equal(r.lignes.length, 9);
  });
});

describe('AL.16 refus réservé des autres noms du client (PR AL, 15/12/2026)', () => {
  test('AL.16 « alias_reserve » est dans REFUS_RESERVES : un 403 de ce code ne dit pas « Reconnecte-toi », il garde son code', async () => {
    assert.ok(REFUS_RESERVES.includes('alias_reserve'));
    assert.ok(REFUS_RESERVES.includes('moteur_lecture_reserve'));
    const { c } = client(async () => ({ status: 403, corps: { code: 'alias_reserve', message: 'Seul le titulaire de l’espace peut changer ces noms.' } }));
    await assert.rejects(c.action('alias_client_ajouter', { nom: 'STE EXEMPLE 04' }), (e) => e instanceof ErreurBase && e.code === 'refus' && e.codeServeur === 'alias_reserve' && e.message !== MESSAGE_RECONNEXION);
    const autre = client(async () => ({ status: 403, corps: { code: 'acces_refuse', message: 'Accès à la base refusé.' } }));
    await assert.rejects(autre.c.action('alias_client_ajouter', { nom: 'STE EXEMPLE 04' }), (e) => e.code === 'reconnexion' && e.message === MESSAGE_RECONNEXION);
  });
});

// ---------------------------------------------------------------- PERF1 · P4 (15/12/2026) : file de 3 lectures et lectures identiques partagées (js/os/supabase.js)
describe('PERF1 · P4 · moins de lectures simultanées vers la base', async () => {
  const { LECTURES_SIMULTANEES_MAX, DELAI_PLACE_LECTURE_MS, pendantUneEcriture, etatLectures } = await import('../js/os/supabase.js');
  const { avecDelai, DELAI_COMPTEUR_MENU } = await import('../js/os/badges.js');
  const pause = () => new Promise((ok) => { setImmediate(ok); });
  /** Faux réseau qui garde chaque demande en attente jusqu'à `liberer()` ; compte le plus grand nombre de demandes en vol (GET seulement). */
  function reseauRetenu(repondre = (u) => ({ status: 200, corps: [{ table: u.pathname }] })) {
    const retenues = [];
    let enVolNb = 0;
    let max = 0;
    const appels = [];
    const f = (url, init) => {
      const u = new URL(url);
      appels.push({ url: u, init });
      if (init.method !== 'GET') { const r = repondre(u, init); return Promise.resolve({ ok: true, status: r.status, headers: { get: () => null }, json: async () => r.corps }); }
      enVolNb += 1;
      max = Math.max(max, enVolNb);
      return new Promise((ok) => {
        retenues.push(() => { enVolNb -= 1; const r = repondre(u, init); ok({ ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.corps }); });
      });
    };
    const liberer = async (n = Infinity) => { for (let i = 0; i < n && retenues.length; i += 1) retenues.shift()(); await pause(); await pause(); };
    const toutLiberer = async () => { while (retenues.length) await liberer(); };
    return { f, appels, retenues, liberer, toutLiberer, get max() { return max; }, get enVol() { return enVolNb; } };
  }
  const clientSur = (r, extra = {}) => creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: r.f, ...extra });

  test('P4.1 20 lectures lancées ensemble : jamais plus de 3 en vol, toutes rendues, chacune avec ses lignes', async () => {
    assert.equal(LECTURES_SIMULTANEES_MAX, 3);
    const r = reseauRetenu();
    const c = clientSur(r);
    const lectures = Array.from({ length: 20 }, (_, i) => c.lire(`table_${i}`, { colonnes: ['id'] }));
    await pause();
    assert.equal(r.appels.length, 3, 'trois parties, dix-sept en attente');
    while (r.retenues.length) {
      assert.ok(r.enVol <= 3);
      await r.liberer(1);
    }
    const res = await Promise.all(lectures);
    assert.equal(r.max, 3);
    assert.equal(r.appels.length, 20);
    res.forEach((x, i) => assert.deepEqual(x.lignes, [{ table: `/rest/v1/table_${i}` }]));
    assert.equal(etatLectures().enAttente, 0);
  });

  test('P4.1b pas de doublon : 20 lectures identiques lancées ensemble = une seule demande ; chaque écran reçoit sa propre copie', async () => {
    const r = reseauRetenu(() => ({ status: 200, corps: [{ id: 'a', nom: 'x' }] }));
    // Comme en vrai : `clientBase()` fabrique un client neuf à chaque appel ; la déduplication est au niveau du module.
    const lectures = Array.from({ length: 20 }, () => clientSur(r).lire('v_hausses_cartes', { colonnes: ['id', 'nom'], tri: ['id'] }));
    await pause();
    await r.toutLiberer();
    const res = await Promise.all(lectures);
    assert.equal(r.appels.length, 1);
    res[0].lignes[0].nom = 'modifié par un écran';
    assert.equal(res[1].lignes[0].nom, 'x');
    assert.equal(etatLectures().identiquesEnVol, 0, 'une lecture finie n’est plus partagée (la suivante relit)');
    const r2 = clientSur(r).lire('v_hausses_cartes', { colonnes: ['id', 'nom'], tri: ['id'] });
    await pause();
    await r.toutLiberer();
    await r2;
    assert.equal(r.appels.length, 2);
  });

  test('P4.1c lectures différentes (filtres, colonnes, comptage) : jamais confondues', async () => {
    const r = reseauRetenu((u) => ({ status: 200, corps: [{ q: u.search }] }));
    const c = clientSur(r);
    const a = c.lire('t', { colonnes: ['id'], filtres: [['id', 'eq', '1']] });
    const b = c.lire('t', { colonnes: ['id'], filtres: [['id', 'eq', '2']] });
    const d = c.lire('t', { colonnes: ['id', 'nom'], filtres: [['id', 'eq', '1']] });
    await pause();
    await r.toutLiberer();
    const [ra, rb, rd] = await Promise.all([a, b, d]);
    assert.equal(r.appels.length, 3);
    assert.notDeepEqual(ra.lignes, rb.lignes);
    assert.notDeepEqual(ra.lignes, rd.lignes);
  });

  test('P4.3 une lecture partie avant une écriture n’est jamais réutilisée après elle (relireJusquaVoir relit vraiment)', async () => {
    const r = reseauRetenu((u, init) => ({ status: 200, corps: init.method === 'GET' ? [] : { ok: true } }));
    const lecture = () => clientSur(r).lire('lignes', { colonnes: ['id'] });
    const avant = lecture();
    await pause();
    // Écriture par la porte (POST) pendant que la lecture est en vol.
    await clientSur(r).action('archiver_facture', { id: 'x' });
    const apres = lecture();
    await pause();
    assert.equal(r.appels.filter((a) => a.init.method === 'GET').length, 2, 'la lecture d’après l’écriture part à nouveau');
    // Pendant une écriture encore en cours : une lecture lancée pendant ne rejoint pas une lecture d’avant.
    let finir;
    const ecriture = pendantUneEcriture(() => new Promise((ok) => { finir = ok; }))();
    const pendant = lecture();
    await pause();
    finir();
    await ecriture;
    const ensuite = lecture();
    await pause();
    // Trois en vol (file de 3), la 4e en attente : toutes différentes, aucune jointe à une autre.
    assert.equal(r.appels.filter((a) => a.init.method === 'GET').length + etatLectures().enAttente, 4);
    await r.toutLiberer();
    await Promise.all([avant, apres, pendant, ensuite]);
  });

  test('P4.4 les POST (actions, fonctions, liens de PDF) ne passent jamais par la file : ils partent même quand 3 lectures sont en vol', async () => {
    const r = reseauRetenu((u, init) => ({ status: 200, corps: init.method === 'GET' ? [] : (u.pathname.startsWith('/storage/') ? { signedURL: '/object/sign/pdf/a.pdf?token=t' } : { ok: true }) }));
    const c = clientSur(r);
    const lectures = Array.from({ length: 5 }, (_, i) => c.lire(`t${i}`, { colonnes: ['id'] }));
    await pause();
    assert.equal(r.enVol, 3);
    await c.appeler('lister_favoris_os', {});
    await c.action('archiver_facture', { id: 'x' });
    await c.lienPdf('pdf', 'a.pdf');
    assert.equal(r.appels.filter((a) => a.init.method === 'POST').length, 3);
    assert.equal(r.enVol, 3);
    await r.toutLiberer();
    await Promise.all(lectures);
  });

  test('P4.5 l’attente dans la file compte dans le délai des compteurs du menu (10 s) : au-delà, le compteur reste inconnu', async () => {
    assert.equal(DELAI_COMPTEUR_MENU, 10000);
    const r = reseauRetenu();
    const c = clientSur(r);
    const occupees = Array.from({ length: 3 }, (_, i) => c.lire(`lente_${i}`, { colonnes: ['id'] }));
    await pause();
    // Délai raccourci pour le test : même mécanisme que le menu (avecDelai autour de la lecture entière, file comprise).
    const n = await avecDelai(() => c.compter('v_hausses_a_traiter', 'article_fournisseur_id'), 30);
    assert.equal(n, null);
    await r.toutLiberer();
    await Promise.all(occupees);
  });

  test('P4.6 count=exact seulement quand le total sert : pas pour une lecture derrière la porte, toujours pour compter', async () => {
    const r = reseauRetenu();
    const c = clientSur(r);
    const l = c.lire('t', { colonnes: ['id'] });
    await pause();
    await r.toutLiberer();
    await l;
    assert.equal(r.appels[0].init.headers.Prefer, undefined);
    const { f, c: c2 } = client(() => ({ status: 200, corps: [{ i: 1 }], entetes: { 'Content-Range': '0-0/7' } }));
    assert.equal(await c2.compter('t', 'i'), 7);
    assert.equal(f.appels[0].init.headers.Prefer, 'count=exact');
  });

  test('P4.7 une erreur est rendue à toutes les lectures identiques et libère sa place', async () => {
    const r = reseauRetenu((u) => (u.pathname.endsWith('/panne') ? { status: 503, corps: { message: 'm' } } : { status: 200, corps: [] }));
    const lectures = Array.from({ length: 4 }, () => clientSur(r).lire('panne', { colonnes: ['id'] }).then(() => 'ok', (e) => e.code));
    const autre = clientSur(r).lire('autre', { colonnes: ['id'] });
    await pause();
    await r.toutLiberer();
    assert.deepEqual(await Promise.all(lectures), ['refus', 'refus', 'refus', 'refus']);
    await autre;
    assert.equal(r.appels.length, 2);
  });

  test('P4.8 une lecture qui ne répond jamais est annulée au bout de DELAI_PLACE_LECTURE_MS : échec « reseau » pour tous, la 4e ne part qu’après l’annulation', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const r = reseauRetenu();
    const c = clientSur(r);
    const bloquees = Array.from({ length: 3 }, (_, i) => c.lire(`muette_${i}`, { colonnes: ['id'] }).then(() => 'ok', (e) => e.code));
    const jointe = clientSur(r).lire('muette_0', { colonnes: ['id'] }).then(() => 'ok', (e) => e.code);
    const quatrieme = c.lire('suivante', { colonnes: ['id'] });
    await pause();
    assert.equal(r.appels.length, 3);
    t.mock.timers.tick(DELAI_PLACE_LECTURE_MS - 1);
    await pause();
    assert.equal(r.appels.length, 3, 'avant le délai, la 4e attend');
    t.mock.timers.tick(1);
    await pause();
    assert.equal(r.appels.length, 4, 'la 4e lecture part après l’annulation');
    assert.deepEqual(await Promise.all([...bloquees, jointe]), ['reseau', 'reseau', 'reseau', 'reseau']);
    assert.ok(r.appels.slice(0, 3).every((a) => a.init.signal?.aborted === true), 'les demandes muettes sont vraiment annulées');
    t.mock.timers.reset();
    await r.toutLiberer();
    await quatrieme;
  });

  test('P4.8b après l’annulation à 20 s, la même lecture relancée (« Réessayer ») repart : 2 demandes', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const r = reseauRetenu();
    const premiere = clientSur(r).lire('muette', { colonnes: ['id'] }).then(() => 'ok', (e) => e.code);
    await pause();
    t.mock.timers.tick(DELAI_PLACE_LECTURE_MS);
    assert.equal(await premiere, 'reseau');
    assert.equal(etatLectures().identiquesEnVol, 0);
    const reessai = clientSur(r).lire('muette', { colonnes: ['id'] });
    await pause();
    assert.equal(r.appels.length, 2);
    t.mock.timers.reset();
    await r.toutLiberer();
    assert.deepEqual((await reessai).lignes, [{ table: '/rest/v1/muette' }]);
  });

  test('P4.9 deux réseaux différents (tests, faux réseau) ne partagent ni file ni lecture', async () => {
    const r1 = reseauRetenu();
    const r2 = reseauRetenu();
    const a = Array.from({ length: 3 }, () => clientSur(r1).lire('t', { colonnes: ['id'] }));
    const b = clientSur(r2).lire('t', { colonnes: ['id'] });
    await pause();
    assert.equal(r1.appels.length, 1);
    assert.equal(r2.appels.length, 1);
    await r1.toutLiberer();
    await r2.toutLiberer();
    await Promise.all([...a, b]);
  });

  test('P4.10 verrou : les gestes de actions-metier.js qui écrivent sont enveloppés (acces-base.js, GESTES_QUI_ECRIVENT)', () => {
    const racine = new URL('..', import.meta.url).pathname;
    const acces = readFileSync(join(racine, 'js/os/acces-base.js'), 'utf8');
    const metier = readFileSync(join(racine, 'js/os/actions-metier.js'), 'utf8');
    const liste = /GESTES_QUI_ECRIVENT = Object\.freeze\(\[([^\]]*)\]\)/.exec(acces)[1].match(/'([a-zA-Z]+)'/g).map((x) => x.slice(1, -1));
    const rendus = /\n {2}return \{ ([a-zA-Z, ]+) \};\n\}/.exec(metier)[1].split(',').map((x) => x.trim());
    // Tout ce que rend creerActions est soit enveloppé, soit l'une des deux exceptions (réponse immédiate, lecture).
    assert.deepEqual(rendus.filter((n) => !liste.includes(n)).sort(), ['etatLecture', 'lirePersonnesLues', 'suggestionsParLaPorteDisponible']);
    assert.ok(liste.every((n) => rendus.includes(n)));
    assert.match(acces, /pendantUneEcriture\(actions\[nom\]\)/);
  });
});

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : la réserve de lectures de la page d'une facture (js/modules/achatsfactures/page-rapide.js), V10.
describe('PERF1 · P5 · V10 la réserve ne sert jamais deux fois ni un état périmé', async () => {
  const { cleDeLecture, etatLectures } = await import('../js/os/supabase.js');
  const pr = await import('../js/modules/achatsfactures/page-rapide.js');
  const { creerMemoire } = await import('../js/modules/achatscommun/instantanes.js');
  const pause = () => new Promise((ok) => { setImmediate(ok); });
  let horloge = 1_000_000;
  const memoire = creerMemoire();
  const regler = (extra = {}) => { pr.oublierPageRapide(); memoire.vider(); horloge = 1_000_000; pr.reglerPageRapide({ maintenant: () => horloge, permis: () => true, memoire, delai: 5000, ...extra }); };
  const LIRE = { colonnes: ['id', 'statut'], filtres: [['id', 'eq', 'f1']], tri: ['id'] };
  /** Faux réseau : les GET rendent `[{ id, source: 'reseau' }]` ; POST /action/page_facture rend `lectures` (ou le statut demandé). */
  function reseau({ lectures = [{ table: 'factures', options: LIRE, lignes: [{ id: 'f1', statut: 'a_valider', source: 'action' }] }], statutAction = 200, retenir = false } = {}) {
    const appels = [];
    let liberer = null;
    const f = async (url, init) => {
      const u = new URL(url);
      appels.push({ u, init });
      if (init.method === 'GET') return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ id: 'f1', source: 'reseau' }] };
      if (u.pathname.endsWith('/action/page_facture')) {
        if (retenir) await new Promise((ok) => { liberer = ok; });
        const corps = statutAction === 200 ? { ok: true, lectures } : { ok: false, code: statutAction === 404 ? 'action_inconnue' : 'erreur', message: 'non' };
        return { ok: statutAction === 200, status: statutAction, headers: { get: () => null }, json: async () => corps };
      }
      if (u.pathname.startsWith('/storage/')) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ signedURL: '/object/sign/pdf/a.pdf?token=t' }) };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true }) };
    };
    return { f, appels, liberer: () => liberer?.(), gets: () => appels.filter((a) => a.init.method === 'GET').length, posts: () => appels.filter((a) => a.u.pathname.endsWith('/action/page_facture')).length };
  }
  const clientSur = (r, extra = {}) => creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: r.f, ...extra });

  test('V10 une entrée déposée est servie UNE fois (sans réseau), puis la lecture repart au réseau ; la copie servie modifiée ne change ni la réserve ni l’instantané', async () => {
    regler();
    const r = reseau();
    const c = clientSur(r);
    const cle = pr.cleFacture(c, 'f1');
    const lignes = [{ id: 'f1', statut: 'a_valider' }];
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes }, { table: 'factures', options: LIRE, lignes }]);
    const rc = pr.clientAvecReserve(c, cle);
    const rec = pr.enregistrerLectures(cle);
    const a = await rc.lire('factures', { ...LIRE });
    a.lignes[0].statut = 'modifié par l’écran';
    const b = await rc.lire('factures', { ...LIRE });
    assert.equal(b.lignes[0].statut, 'a_valider', 'la 2e entrée déposée n’est pas touchée');
    assert.equal(lignes[0].statut, 'a_valider');
    assert.equal(r.gets(), 0);
    const c3 = await rc.lire('factures', { ...LIRE });
    assert.equal(c3.lignes[0].source, 'reseau');
    assert.equal(r.gets(), 1);
    assert.equal(rec.arreter()[0].lignes[0].statut, 'a_valider', 'l’instantané garde ce qui a été servi, pas la copie modifiée');
  });

  test('V10 une écriture vide la réserve (surEcritureFaite) ; un POST de lecture (page_facture, lien du PDF) ne la vide pas', async () => {
    regler();
    const r = reseau();
    const c = clientSur(r);
    const cle = pr.cleFacture(c, 'f1');
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes: [] }]);
    await c.action('page_facture', { facture_id: 'f1' });
    await c.lienPdf('pdf', 'a.pdf');
    assert.equal(pr.tailleReserve(cle), 1);
    await c.action('archiver_facture', { facture_id: 'f1' });
    assert.equal(pr.tailleReserve(cle), 0);
  });

  test('V10 une écriture annoncée pendant `prechauffer` : rien n’est déposé ; un nouveau dépôt remplace l’ancien ; « jeter » vide la réserve (boucle `ecrit`)', async () => {
    regler();
    const r = reseau({ retenir: true });
    const c = clientSur(r);
    const cle = pr.cleFacture(c, 'f1');
    const p = pr.prechauffer(c, 'f1');
    await pause(); await pause();
    await c.action('archiver_facture', { facture_id: 'f1' });
    r.liberer();
    assert.equal(await p, null);
    assert.equal(pr.tailleReserve(cle), 0);
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes: [] }, { table: 'chantiers', options: { colonnes: ['id'], tri: ['id'] }, lignes: [] }]);
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes: [] }]);
    assert.equal(pr.tailleReserve(cle), 1);
    pr.jeterReserve(cle);
    assert.equal(pr.tailleReserve(cle), 0);
  });

  test('V10 une entrée non servie disparaît après 30 s', async () => {
    regler();
    const r = reseau();
    const c = clientSur(r);
    const cle = pr.cleFacture(c, 'f1');
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes: [{ id: 'f1' }] }]);
    horloge += pr.DUREE_RESERVE_MS + 1;
    assert.equal(pr.tailleReserve(cle), 0);
    const x = await pr.clientAvecReserve(c, cle).lire('factures', { ...LIRE });
    assert.equal(x.lignes[0].source, 'reseau');
  });

  test('V10 une lecture servie par la réserve ne prend pas de place dans la file de 3', async () => {
    regler();
    const retenues = [];
    const f = (url, init) => new Promise((ok) => { retenues.push(() => ok({ ok: true, status: 200, headers: { get: () => null }, json: async () => [] })); });
    const c = creerClient({ lireConnexion: connexion, obtenirBadge: badgeBon, fetchImpl: f });
    const cle = pr.cleFacture(c, 'f1');
    pr.deposer(cle, [{ table: 'factures', options: LIRE, lignes: [{ id: 'f1' }] }]);
    const enVol = [1, 2, 3, 4].map((i) => c.lire(`t${i}`, { colonnes: ['id'] }));
    await pause();
    assert.equal(etatLectures().enAttente >= 1, true);
    const servie = await pr.clientAvecReserve(c, cle).lire('factures', { ...LIRE });
    assert.deepEqual(servie.lignes, [{ id: 'f1' }]);
    while (retenues.length) { retenues.shift()(); await pause(); await pause(); }
    await Promise.all(enVol);
  });

  test('V10 cleDeLecture : la même clé que les normalisations de `lire` (tri, lot borné, valeurs) ; elle refuse ce que `lire` refuse', async () => {
    assert.equal(cleDeLecture('factures', { colonnes: ['id'], tri: ['id'] }), cleDeLecture('factures', { colonnes: ['id'], tri: [{ col: 'id', asc: true }], tailleLot: 5000 }));
    assert.equal(cleDeLecture('factures', { colonnes: ['id'], filtres: [['id', 'eq', 1]], tri: ['id'] }), cleDeLecture('factures', { colonnes: ['id'], filtres: [['id', 'eq', '1']], tri: ['id'] }));
    assert.notEqual(cleDeLecture('factures', { colonnes: ['id'], tri: ['id'] }), cleDeLecture('factures', { colonnes: ['id'], tri: [{ col: 'id', asc: false }] }));
    assert.notEqual(cleDeLecture('factures', { colonnes: ['id'], tri: ['id'], pagesMax: 1 }), cleDeLecture('factures', { colonnes: ['id'], tri: ['id'] }));
    // Mêmes adresses : deux lectures de même clé fabriquent la même requête au réseau.
    const r = reseau();
    const c = clientSur(r);
    await c.lire('factures', { colonnes: ['id'], tri: ['id'], tailleLot: 5000 });
    await c.lire('factures', { colonnes: ['id'], tri: [{ col: 'id' }] });
    assert.equal(r.appels[0].u.search, r.appels[1].u.search);
    for (const [t, o] of [['factures; drop', { colonnes: ['id'] }], ['factures', { colonnes: [] }], ['factures', { colonnes: ['id'], filtres: [['id', 'eq', undefined]] }], ['factures', { colonnes: ['id'], filtres: [['id', 'xx', 1]] }]]) {
      assert.throws(() => cleDeLecture(t, o), ErreurBase);
      await assert.rejects(c.lire(t, o), ErreurBase);
    }
  });

  test('V10 repli de l’appel unique : 404 retenu pour la base (plus redemandé), 500 et délai dépassé redemandés, réponse tardive jetée, base Supabase jamais appelée, non permis jamais appelé', async () => {
    regler();
    const r404 = reseau({ statutAction: 404 });
    assert.equal(await pr.prechauffer(clientSur(r404), 'f1'), null);
    assert.equal(await pr.prechauffer(clientSur(r404), 'f2'), null);
    assert.equal(r404.posts(), 1, '404 : plus redemandée jusqu’au rechargement');
    regler();
    const r500 = reseau({ statutAction: 500 });
    await pr.prechauffer(clientSur(r500), 'f1');
    await pr.prechauffer(clientSur(r500), 'f2');
    assert.equal(r500.posts(), 2);
    regler({ delai: 20 });
    const lent = reseau({ retenir: true });
    const cl = clientSur(lent);
    assert.equal(await pr.prechauffer(cl, 'f1'), null);
    lent.liberer();
    await pause(); await pause();
    assert.equal(pr.tailleReserve(pr.cleFacture(cl, 'f1')), 0, 'la réponse tardive est jetée');
    regler();
    const sb = reseau();
    await pr.prechauffer(creerClient({ lireConnexion: () => ({ ...connexion(), adresseBase: ['https', '://essai-invente.supabase.co'].join('') }), obtenirBadge: badgeBon, fetchImpl: sb.f }), 'f1');
    assert.equal(sb.posts(), 0);
    regler({ permis: () => false });
    const np = reseau();
    await pr.prechauffer(clientSur(np), 'f1');
    assert.equal(np.posts(), 0);
    regler();
    const ok = reseau();
    const co = clientSur(ok);
    assert.equal((await pr.prechauffer(co, 'f1')).length, 1);
    assert.equal(pr.tailleReserve(pr.cleFacture(co, 'f1')), 1);
  });

  test('V10 un chargement par facture (promesse partagée), rangé dans la mémoire avec l’époque du départ (chargement de fond) : une écriture pendant, rien n’est rangé', async () => {
    regler();
    const r = reseau({ retenir: true });
    const c = clientSur(r);
    const a = pr.chargerFacture(c, 'f1', { fond: true });
    const b = pr.chargerFacture(c, 'f1', { fond: true });
    assert.equal(a, b);
    await pause(); await pause();
    r.liberer();
    await a;
    assert.equal(r.posts(), 1);
    assert.ok(memoire.retrouver(pr.cleFacture(c, 'f1')));
    // Sans `fond` (l'écran lit lui-même la page) : l'action est appelée, rien n'est rangé (l'écran range ce qu'il a lu).
    regler();
    const r3 = reseau({ retenir: true });
    const c3 = clientSur(r3);
    const q = pr.chargerFacture(c3, 'f1');
    await pause(); await pause();
    r3.liberer();
    assert.ok(Array.isArray(await q));
    assert.equal(memoire.retrouver(pr.cleFacture(c3, 'f1')), null);
    regler();
    const r2 = reseau({ retenir: true });
    const c2 = clientSur(r2);
    const p = pr.chargerFacture(c2, 'f1', { fond: true });
    await pause(); await pause();
    await c2.action('archiver_facture', { facture_id: 'f1' });
    r2.liberer();
    await p;
    assert.equal(memoire.retrouver(pr.cleFacture(c2, 'f1')), null);
  });

  // Relecture Fable de la PR 1208 (16/12/2026).
  const { etapeSuivante, optionsDe } = await import('../js/modules/achatsfactures/lectures-page.js');
  const lectureFacture = (lignes) => { const d = etapeSuivante('f1', new Map())[0]; return { table: d.table, options: optionsDe(d), lignes }; };
  const attendre = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

  test('V9 (Fable 1) une écriture annoncée PENDANT la relecture d’arrière-plan : rien n’est déposé, rien n’est rangé, la page n’est jamais redessinée', async () => {
    regler();
    const r = reseau({ retenir: true, lectures: [lectureFacture([{ id: 'f1', statut: 'a_valider', source: 'action' }])] });
    const c = clientSur(r);
    const cle = pr.cleFacture(c, 'f1');
    memoire.garder(cle, { lectures: [lectureFacture([{ id: 'f1', statut: 'ancien' }])] }, { epoque: memoire.epoque() });
    let redessine = 0;
    const page = pr.creerPageRapide('f1', { clientBase: () => c, redessiner: () => { redessine += 1; } });
    assert.equal(page.retourImmediat(), true);
    await page.avantLecture();
    await pr.clientAvecReserve(c, cle).lire(lectureFacture().table, lectureFacture().options); // la page lit la réserve
    page.ranger(); // relecture d'arrière-plan : l'action est retenue
    await pause(); await pause();
    assert.equal(r.posts(), 1);
    await c.action('refuser_facture', { facture_id: 'f1' }); // l'écriture arrive pendant la relecture
    r.liberer();
    await attendre(50);
    assert.equal(redessine, 0, 'jamais redessinée avec un état d’avant l’écriture');
    assert.equal(pr.tailleReserve(cle), 0, 'rien n’est déposé');
    assert.equal(memoire.retrouver(cle), null, 'rien n’est rangé');
    page.arreter();
  });

  test('V12 facture quittée APRÈS la réponse de l’action mais avant l’affichage : le chargement de fond se sert de cette réponse, l’action n’est pas redemandée ; une écriture entre-temps : elle l’est', async () => {
    for (const ecriture of [false, true]) {
      regler();
      const r = reseau({ lectures: [lectureFacture([{ id: 'f1', statut: 'a_valider', source: 'action' }])] });
      const c = clientSur(r);
      const page = pr.creerPageRapide('f1', { clientBase: () => c });
      await page.avantLecture(); // l'action a répondu ; la page n'est pas encore affichée (pas de `ranger`)
      assert.equal(r.posts(), 1);
      page.arreter();
      if (ecriture) await c.action('archiver_facture', { facture_id: 'f1' });
      await attendre(50);
      assert.equal(r.posts(), ecriture ? 2 : 1, ecriture ? 'réponse périmée : redemandée' : 'une seule demande');
      assert.ok(memoire.retrouver(pr.cleFacture(c, 'f1')), 'le chargement est mené au bout');
    }
  });

  test('V10 (Fable 2) un chargement d’une autre époque n’est jamais partagé : après une écriture, un chargement neuf part', async () => {
    regler();
    const r = reseau({ retenir: true });
    const c = clientSur(r);
    const a = pr.chargerFacture(c, 'f1', { fond: true });
    await pause(); await pause();
    await c.action('archiver_facture', { facture_id: 'f1' });
    const b = pr.chargerFacture(c, 'f1', { fond: true });
    assert.notEqual(a, b);
    r.liberer(); await pause(); await pause(); r.liberer();
    assert.equal(await a, null, 'le chargement d’avant l’écriture ne rend rien');
    await b;
  });

  test('V10 (Fable 3) l’arrêt du module (oublierPageRapide) : un chargement de fond parti avant ne range plus rien', async () => {
    regler();
    const r = reseau({ retenir: true });
    const c = clientSur(r);
    const a = pr.chargerFacture(c, 'f1', { fond: true });
    await pause(); await pause();
    pr.oublierPageRapide();
    r.liberer();
    assert.equal(await a, null);
    assert.equal(memoire.retrouver(pr.cleFacture(c, 'f1')), null);
  });

  test('V10 (Fable 5) memesLectures : une clé en erreur d’un côté et avec des lignes de l’autre est « différente »', () => {
    const f = lectureFacture([{ id: 'f1' }]);
    const avecLignes = [f, { table: 'v_historique_facture', options: LIRE, lignes: [] }];
    const enErreur = [f, { table: 'v_historique_facture', options: LIRE, erreur: { statut: 404, code: 'vue_absente' } }];
    assert.equal(pr.memesLectures(avecLignes, enErreur, 'f1'), false);
    assert.equal(pr.memesLectures(enErreur, avecLignes, 'f1'), false);
    assert.equal(pr.memesLectures(enErreur, enErreur, 'f1'), true);
    assert.equal(pr.memesLectures(avecLignes, avecLignes, 'f1'), true);
  });

});
