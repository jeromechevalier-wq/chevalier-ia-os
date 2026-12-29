// L5-B : le connecteur d'envoi et sa connexion, devant un FAUX logiciel de chantier monté ici (aucun réseau, aucune vraie donnée).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { creerConnecteurMcp, CATEGORIES_LA_BAS, OUTILS } from '../functions/src/base/connecteurs/envoi-mcp.js';
import { creerTransportMcp } from '../functions/src/base/connecteurs/transport-mcp.js';
import { creerConnexionLogiciel, nomSecretEnvoi } from '../functions/src/base/connecteurs/envoi-mcp-connexion.js';
import { creerBranchementEnvoi, pageRetour } from '../functions/src/base/tiers-envoi-branchement.js';
import { CATEGORIES } from '../js/modules/rentabilite/envoyer-logique.js';

const ADRESSE = 'https://logiciel.exemple.test/mcp';
const TEMOIN = 'jeton-temoin-a-ne-jamais-voir';

function fauxLogiciel({ reponseImport, achats = {}, liste = [] } = {}) {
  const f = { appels: [], renouvellements: 0, inscriptions: 0, valides: new Set(), defi: null };
  const json = (corps, status = 200, entetes = {}) => new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json', ...entetes } });
  f.fetch = async (url, o = {}) => {
    const u = new URL(url);
    if (u.pathname === '/.well-known/oauth-authorization-server') {
      return json({ authorization_endpoint: `${u.origin}/authorize`, token_endpoint: `${f.ailleurs ?? u.origin}/token`, registration_endpoint: `${u.origin}/register` });
    }
    if (u.pathname === '/register') { f.inscriptions += 1; return json({ client_id: 'appli-1' }); }
    if (u.pathname === '/token') {
      const p = new URLSearchParams(o.body);
      if (p.get('grant_type') === 'authorization_code') {
        if (createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== f.defi) return json({ error: 'invalid_grant' }, 400);
      } else {
        f.renouvellements += 1;
        if (f.coupe) return json({ error: 'invalid_grant' }, 400);
      }
      const acces = `${TEMOIN}-${f.valides.size}`;
      f.valides.add(acces);
      return json({ access_token: acces, refresh_token: `renouvellement-${f.valides.size}`, expires_in: 3600 });
    }
    if (!f.valides.has(o.headers.authorization.slice(7))) return json({}, 401);
    const m = JSON.parse(o.body);
    if (m.method === 'initialize') return json({ jsonrpc: '2.0', id: m.id, result: {} }, 200, { 'mcp-session-id': 's1' });
    if (m.method === 'notifications/initialized') return new Response('', { status: 202 });
    const { name, arguments: a } = m.params;
    f.appels.push({ name, a });
    if (f.muet && name === 'import-facture') throw Object.assign(new Error('x'), { name: 'TimeoutError' });
    const r = name === 'import-facture' ? reponseImport : name === 'get-achat-affecte' ? { achat_affecte: achats[a.achat_affecte] } : { achats_affectes: liste };
    // Réponse en « event-stream » : la forme que peut prendre un connecteur d'assistant.
    return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }] } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  };
  return f;
}

const connecteur = (f) => {
  f.valides.add('acces');
  const { appelerOutil } = creerTransportMcp({ adresse: ADRESSE, fetchImpl: f.fetch });
  return creerConnecteurMcp({ appelerOutil, jeton: async () => 'acces' });
};
const PARTS = [
  { designation: 'Ciment', quantite: 2, montant_ht: 120, categorie: 'materiaux', cible_ref: 'ch-a', tache_ref: 'ta-1' },
  { designation: 'Vis', quantite: 10, montant_ht: 100, categorie: 'fournitures', cible_ref: null },
];
const ENVOI = { fournisseur_nom: 'Fournisseur 1', numero_envoye: 'F-1', date_objet: '2026-03-10', parts: PARTS };
const achat = (o = {}) => ({ achat_affecte_id: 'a1', chantier_id: 'ch-a', tache_id: 'ta-1', prix_total: 120, categorie: 'Matériaux', id_facture: 'F-1', fournisseur: 'Fournisseur 1', designation: 'Ciment', ...o });
const REPONSE = { error: null, achats_affectes: [{ achat_affecte_id: 'a1' }], entrees_stock: [{}], ecart_facture: null };

test('L5-B les catégories envoyées couvrent exactement nos huit codes', () => {
  assert.deepEqual(Object.keys(CATEGORIES_LA_BAS), Object.keys(CATEGORIES));
  assert.deepEqual(Object.values(CATEGORIES_LA_BAS), Object.values(CATEGORIES));
});

test('L5-B la charge : chantier et tâche sur la part, « stock » sans chantier, sans fichier, jamais de doublon forcé', async () => {
  const f = fauxLogiciel({ reponseImport: REPONSE });
  const c = connecteur(f);
  const charge = c.fabriquer(ENVOI);
  assert.equal(charge.montant_ht_facture, 220);
  assert.deepEqual(charge.lignes[0], { designation: 'Ciment', quantite: 2, montant: 120, categorie: 'Matériaux', chantier: 'ch-a', tache: 'ta-1' });
  assert.deepEqual(charge.lignes[1], { designation: 'Vis', quantite: 10, montant: 100, categorie: 'Fournitures', stock: { quantite: 10 } });
  assert.deepEqual(await c.ecrire(charge, 'oui'), { ids: ['a1'], ecart_total: 0, nb_stock: 1 });
  assert.equal(f.appels.length, 1);
  assert.equal(f.appels[0].a.confirmation_utilisateur, 'oui');
  assert.ok(!JSON.stringify(f.appels[0].a).includes('forcer_doublon'));
});

test('L5-B refus traduits ; réponse sans liste = doute ; une écriture sans réponse n’est jamais rejouée ; stock sans quantité = rien n’est appelé', async () => {
  for (const [message, code] of [['Doublon : déjà importée', 'doublon'], ['Le chantier est terminé', 'chantier_termine'], ['autre souci', 'autre']]) {
    const c = connecteur(fauxLogiciel({ reponseImport: { error: message } }));
    assert.equal((await c.ecrire(c.fabriquer(ENVOI), 'oui')).refus.code, code);
  }
  const vide = connecteur(fauxLogiciel({ reponseImport: {} }));
  await assert.rejects(vide.ecrire(vide.fabriquer(ENVOI), 'oui'), { raison: 'reponse_illisible' });
  const f = fauxLogiciel({ reponseImport: REPONSE });
  f.muet = true;
  const c = connecteur(f);
  await assert.rejects(c.ecrire(c.fabriquer(ENVOI), 'oui'), { raison: 'delai_depasse' });
  assert.equal(f.appels.length, 1);
  const g = fauxLogiciel();
  const d = connecteur(g);
  assert.equal((await d.ecrire(d.fabriquer({ ...ENVOI, parts: [{ ...PARTS[1], quantite: 0 }] }), 'oui')).refus.code, 'stock_quantite');
  assert.equal(g.appels.length, 0);
});

test('L5-B relecture : par identifiants, au centime, chantier, tâche et catégorie ; les parts « stock » ne valent que comptées par l’import', async () => {
  const lire = async (o, nbStock = 1) => {
    const c = connecteur(fauxLogiciel({ achats: { a1: achat(o) } }));
    const r = await c.relire({ charge: c.fabriquer(ENVOI), ids: ['a1'], numero: 'F-1', nbStock });
    return c.comparer(PARTS, r.parts);
  };
  assert.equal(await lire({}), null);
  assert.match(await lire({ prix_total: 120.01 }), /^Montant/);
  assert.match(await lire({ chantier_id: 'ch-b' }), /^Chantier/);
  assert.match(await lire({ tache_id: null }), /^Tâche/);
  assert.match(await lire({ categorie: 'Autres' }), /^Catégorie/);
  assert.match(await lire({}, 0), /^Montant/);
});

test('L5-B relecture sans identifiants : retrouvée au numéro envoyé ; un achat ressemblant sous un autre numéro = doute, pas « introuvable »', async () => {
  const sans = async (liste, parts = [PARTS[0]]) => {
    const c = connecteur(fauxLogiciel({ liste }));
    return c.relire({ charge: c.fabriquer({ ...ENVOI, parts }), numero: 'F-1' });
  };
  assert.equal((await sans([achat()])).trouve, true);
  assert.deepEqual(await sans([]), { trouve: false });
  await assert.rejects(sans([achat({ id_facture: 'autre' })]), { raison: 'reponse_illisible' });
  await assert.rejects(sans([], [PARTS[1]]), { raison: 'reponse_illisible' });
});

test('L5-B relecture : seule une réponse claire « n’existe pas » vaut introuvable ; toute autre erreur de l’outil reste « à vérifier »', async () => {
  const relire = (reponse) => {
    const c = creerConnecteurMcp({ appelerOutil: async () => reponse, jeton: async () => 'acces' });
    return c.relire({ charge: c.fabriquer({ ...ENVOI, parts: [PARTS[0]] }), ids: ['a1'], numero: 'F-1', nbStock: 0 });
  };
  const erreur = (texte) => ({ erreur: true, donnees: undefined, texte });
  for (const texte of ['Achat affecté introuvable', 'L’achat affecté 42 n’existe pas.', 'Not found', 'Erreur : introuvable']) {
    assert.deepEqual(await relire(erreur(texte)), { trouve: false }, texte);
  }
  assert.deepEqual(await relire({ erreur: false, donnees: { achat_affecte: null } }), { trouve: false });
  for (const reponse of [erreur('Erreur interne du serveur'), erreur('Droits insuffisants'), erreur('Chantier introuvable'), erreur('Utilisateur introuvable pour cet achat'), erreur(''),
    { erreur: false, donnees: { error: 'Droits insuffisants', achat_affecte: null } }]) {
    await assert.rejects(relire(reponse), { raison: 'reponse_illisible' }, JSON.stringify(reponse));
  }
});

test('L5-24 liste fermée : trois outils, aucun autre nom dans le connecteur', async () => {
  assert.deepEqual([...OUTILS], ['import-facture', 'get-achat-affecte', 'list-achats-affectes']);
});

function coffre(f) {
  const c = { valeur: { connecteur: 'chantier_mcp', adresse: ADRESSE }, ecritures: 0 };
  c.connexion = (cache = {}) => creerConnexionLogiciel({ lire: async () => c.valeur, ecrire: async (v) => { c.ecritures += 1; c.valeur = v; }, fetchImpl: f.fetch, cache });
  return c;
}

test('L5-26 connexion complète : inscription une fois, PKCE, état à usage unique, renouvellement rangé, deux demandes = un seul renouvellement', async () => {
  const f = fauxLogiciel();
  const c = coffre(f);
  const url = new URL(await c.connexion().demarrer('lea@exemple.fr', 'https://nous.exemple.test/retour'));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  f.defi = url.searchParams.get('code_challenge');
  const etat = url.searchParams.get('state');
  await assert.rejects(c.connexion().terminer('x'.repeat(etat.length), 'code'), { raison: 'cle_refusee_ou_introuvable' });
  await assert.rejects(c.connexion().terminer(etat, ''), { raison: 'cle_refusee_ou_introuvable' });
  assert.equal(await c.connexion().terminer(etat, 'code'), 'lea@exemple.fr');
  assert.equal(c.valeur.attente, undefined);
  assert.equal(c.valeur.renouvellement, 'renouvellement-1');
  await assert.rejects(c.connexion().terminer(etat, 'code'), { raison: 'cle_refusee_ou_introuvable' });
  assert.ok(!JSON.stringify(c.valeur).includes(TEMOIN), 'l’accès ne va jamais au coffre');

  const cache = {};
  const k = c.connexion(cache);
  const [a, b] = await Promise.all([k.jeton(), k.jeton()]);
  assert.equal(a, b);
  assert.equal(f.renouvellements, 1);
  assert.equal(c.valeur.renouvellement, 'renouvellement-2');
  assert.equal(await k.jeton(), a);
  assert.equal(f.renouvellements, 1);

  await c.connexion().demarrer('lea@exemple.fr', 'https://nous.exemple.test/retour');
  assert.equal(f.inscriptions, 1);
});

test('L5-B connexion : points de connexion ailleurs que chez le logiciel = refus ; renouvellement refusé = erreur, sans le jeton dans le message', async () => {
  const f = fauxLogiciel();
  f.ailleurs = 'https://pirate.exemple.test';
  await assert.rejects(coffre(f).connexion().demarrer('lea@exemple.fr', 'https://nous.exemple.test/retour'), { raison: 'reponse_illisible' });
  const g = fauxLogiciel();
  g.coupe = true;
  const c = coffre(g);
  c.valeur.renouvellement = TEMOIN;
  await assert.rejects(c.connexion().jeton(), (e) => e.raison === 'cle_refusee_ou_introuvable' && !`${e.message}${JSON.stringify(e)}`.includes(TEMOIN));
});

test('L5-B connexion : demander ou finir une connexion n’écrase jamais un jeton de renouvellement plus neuf (même verrou que le renouvellement)', async () => {
  for (const geste of ['demarrer', 'terminer']) {
    const f = fauxLogiciel();
    const c = coffre(f);
    let file = Promise.resolve();
    const sousVerrou = (travail) => { const r = file.then(travail); file = r.catch(() => {}); return r; };
    // La première lecture des points de connexion attend : le renouvellement passe pendant ce temps.
    let retenir = false;
    let lacher;
    const porte = new Promise((r) => { lacher = r; });
    const fetchImpl = async (url, o) => {
      if (retenir && String(url).includes('.well-known')) { retenir = false; await porte; }
      return f.fetch(url, o);
    };
    const k = () => creerConnexionLogiciel({ lire: async () => c.valeur, ecrire: async (v) => { c.valeur = v; }, sousVerrou, fetchImpl, cache: {} });
    const retour = 'https://nous.exemple.test/retour';
    const url = new URL(await k().demarrer('lea@exemple.fr', retour));
    f.defi = url.searchParams.get('code_challenge');
    c.valeur = { ...c.valeur, renouvellement: 'ancien' };
    retenir = true;
    const lent = geste === 'demarrer' ? k().demarrer('lea@exemple.fr', retour) : k().terminer(url.searchParams.get('state'), 'code');
    await new Promise((r) => setImmediate(r));
    await k().jeton();
    const neuf = c.valeur.renouvellement;
    assert.notEqual(neuf, 'ancien');
    if (geste === 'terminer') f.defi = 'autre'; // l’échange échoue : le jeton rangé par le renouvellement doit survivre
    lacher();
    if (geste === 'demarrer') { await lent; assert.ok(c.valeur.attente); } else await assert.rejects(lent, { raison: 'cle_refusee_ou_introuvable' });
    assert.equal(c.valeur.renouvellement, neuf, geste);
  }
});

test('L5-B le branchement est par espace : sans réglage, rien ; réglé sans connexion, pas de connecteur ; la page de retour ne recopie rien', async () => {
  const lus = [];
  const brancher = creerBranchementEnvoi({ lireSecret: async (n) => { lus.push(n); if (n === nomSecretEnvoi('aaa')) throw new Error('absent'); return JSON.stringify({ connecteur: 'chantier_mcp', adresse: ADRESSE }); },
    ecrireSecret: async () => {}, adresseRetour: async () => 'https://nous.exemple.test/retour' });
  assert.equal(await brancher({ espace: 'aaa' }), null);
  const b = await brancher({ espace: 'bbb' });
  assert.deepEqual([b.reglee, b.connectee, b.connecteur], [true, false, null]);
  assert.notEqual(lus[0], lus[1]);
  assert.match(pageRetour(false), /n’a pas abouti/);
  assert.equal(pageRetour.length, 1);
});
