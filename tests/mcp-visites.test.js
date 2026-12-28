// Les Visites par l'assistant (brief V-ASSISTANT, critères VA). Faux PostgreSQL, faux stockage, faux jetons, VRAI gestionnaire HTTP du MCP et VRAI lien de photos. Données INVENTÉES.
// La base elle-même : outils/base/tests/218_visites_assistant.sql et outils/base/tester-visites.mjs (à la main).
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { OUTILS } from '../functions/src/mcp/outils/index.js';
import { OUTILS_VISITES } from '../functions/src/mcp/outils/visites.js';
import { creerVisitesBase, creerVisitesOuvertes, SQL_VISITES } from '../functions/src/base/visites-base.js';
import { creerAssistantVisites, identifiantPhoto } from '../functions/src/base/visites-assistant.js';
import { creerGestionnaireDepot, DUREE_DEPOT_MS, ESSAIS_PAR_LIEN, TAILLE_DEPOT_MAX_OCTETS } from '../functions/src/coeur/depot-lien.js';
import { creerGestionnaireBasePorte, validerConfiguration, jetonLienValide, DOSSIERS } from '../functions/src/base/porte-base.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison, lireReglageMaisonEcran } from '../functions/src/coeur/config.js';
import { collections as baseDonnees, MAINTENANT } from './_donnees-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'base_essai', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
const ALICE = 'alice@exemple.test';
const TITULAIRE = 'titulaire@exemple.test';
const CLIENT = '33333333-3333-4333-8333-333333333333';
const V = '11111111-1111-4111-8111-111111111111';
const D = '44444444-4444-4444-8444-444444444444';
const E = '22222222-2222-4222-8222-222222222222';
const photo = (n) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n]);
const net = (t) => String(t).replace(/^ +| +$/g, '');

/** Faux `pg` qui tient les règles utiles de la migration : renvoi sans effet, texte d'origine, transaction annulée. */
function fausseBase({ avecVisite = true, clients = [{ genre: 'personne', id: CLIENT, nom: 'Client A' }] } = {}) {
  let etat = {
    demandes: avecVisite ? [{ demande_id: D, client_id: CLIENT, adresse: '12 rue Essai', etat: 'en_cours' }] : [],
    visites: avecVisite ? [{ visite_id: V, demande_id: D, numero: 1, etat: 'a_relire' }] : [],
    elements: avecVisite ? [{ element_id: E, visite_id: V, genre: 'texte', texte: 'mur humide', texte_origine: null, retire: false }] : [],
  };
  let avant = null;
  const ecritures = [];
  const vue = (v) => { const d = etat.demandes.find((x) => x.demande_id === v.demande_id); return { ...v, client_genre: 'personne', client_id: d.client_id, client_nom: 'Client A', adresse: d.adresse, demande_etat: d.etat }; };
  const demande = (id, client, adresse) => { if (!etat.demandes.some((d) => d.demande_id === id)) etat.demandes.push({ demande_id: id, client_id: client, adresse, etat: 'en_cours' }); };
  const corriger = (el, t) => { if (el.texte_origine === null && el.texte !== t) el.texte_origine = el.texte; el.texte = t; };
  async function interroger(sql, p = []) {
    if (sql.startsWith('begin')) { avant = structuredClone(etat); return { rows: [] }; }
    if (sql === 'rollback') { if (avant) etat = avant; return { rows: [] }; }
    const el = () => etat.elements.find((x) => x.element_id === p[0] && !x.retire);
    switch (sql) {
      case SQL_VISITES.lister_clients: return { rows: (p[2] && p[2] !== CLIENT ? [] : clients).slice(0, p[1]) };
      case SQL_VISITES.lister_demandes: return { rows: etat.demandes.filter((d) => d.client_id === p[1] && d.etat === 'en_cours').map((d) => ({ demande_id: d.demande_id, adresse: d.adresse, etat: d.etat, nb_visites: etat.visites.filter((v) => v.demande_id === d.demande_id).length })) };
      case SQL_VISITES.lister_visites: return { rows: etat.visites.map((v) => ({ ...vue(v), total: etat.visites.length })).slice(p[4], p[4] + p[3]) };
      case SQL_VISITES.visite: return { rows: etat.visites.filter((v) => v.visite_id === p[0]).map(vue) };
      case SQL_VISITES.elements: return { rows: etat.elements.filter((x) => x.visite_id === p[0] && !x.retire).map((x) => ({ element_id: x.element_id, genre: x.genre, texte: x.texte ?? null, corrige: x.texte_origine != null && x.texte_origine !== x.texte, cree_le: null })) };
      case SQL_VISITES.photo: return { rows: etat.elements.filter((x) => x.element_id === p[0] && x.genre === 'photo' && !x.retire).map((x) => ({ chemin: x.chemin, type_mime: 'image/jpeg' })) };
      case SQL_VISITES.texte_origine: return { rows: el() ? [{ texte: el().texte, texte_origine: el().texte_origine }] : [] };
      case SQL_VISITES.texte_verrouille: return { rows: el() ? [{ texte: el().texte }] : [] };
      case SQL_VISITES.ouvrir_ecriture: return { rows: [] };
      case SQL_VISITES.envoyer: {
        const [visite, , client, dem, adr, element, genre, texte, , , chemin] = p;
        ecritures.push('envoyer');
        const deja = etat.elements.some((x) => x.element_id === element);
        if (!deja) {
          if (!etat.visites.some((v) => v.visite_id === visite)) { demande(dem, client, adr); etat.visites.push({ visite_id: visite, demande_id: dem, numero: etat.visites.filter((v) => v.demande_id === dem).length + 1, etat: 'a_relire' }); }
          etat.elements.push({ element_id: element, visite_id: visite, genre, texte: texte === null ? null : net(texte), texte_origine: null, chemin, retire: false });
        }
        const v = etat.visites.find((x) => x.visite_id === visite);
        return { rows: [{ r: { deja, visite_id: visite, demande_id: v.demande_id, numero: v.numero } }] };
      }
      case SQL_VISITES.corriger_texte: ecritures.push('corriger'); corriger(el(), net(p[1])); return { rows: [] };
      case SQL_VISITES.marquer_relue: ecritures.push('relue'); etat.visites.find((v) => v.visite_id === p[0]).etat = p[1] ? 'relue' : 'a_relire'; return { rows: [] };
      case SQL_VISITES.modifier_demande: ecritures.push('modifier'); Object.assign(etat.demandes.find((d) => d.demande_id === p[0]), p[1] === null ? {} : { adresse: p[1] }, p[2] ? { etat: p[2] } : {}); return { rows: [] };
      case SQL_VISITES.changer_demande: ecritures.push('changer'); demande(p[3], p[2], p[4]); etat.visites.find((v) => v.visite_id === p[0]).demande_id = p[3]; return { rows: [] };
      default: return { rows: [] };
    }
  }
  return { ouvrir: async () => ({ interroger, liberer() {} }), ecritures, etat: () => etat };
}

const STATIQUE = `cia_${'A'.repeat(43)}`;
const OAUTH = { [`oa_${'1'.repeat(40)}`]: { email: ALICE, profil: 'complet' }, [`oa_${'2'.repeat(40)}`]: { email: TITULAIRE, profil: 'complet' }, [`oa_${'3'.repeat(40)}`]: { email: ALICE, profil: 'lecture' } };
const [ALICE_J, TITULAIRE_J, LECTURE_J] = Object.keys(OAUTH);
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

async function ecouter(gestionnaire) {
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      req.rawBody = Buffer.concat(m);
      try { req.body = JSON.parse(req.rawBody.toString('utf8')); } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  return `http://127.0.0.1:${serveur.address().port}`;
}

async function demarrer({ ecran = { modules: ['visites'] }, pg = fausseBase() } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(baseDonnees);
  collections.reglages_maison = [{ id: 'ecran', personnes: [], ...structuredClone(ecran) }];
  const donnees = creerAccesMemoire(collections);
  const fichiers = new Map();
  let panne = false;
  const stockage = { ecrire: async (b, nom, contenu) => { if (panne) throw new Error('panne'); fichiers.set(nom, contenu); }, lire: async () => null };
  const visitesBase = creerVisitesBase({
    lireConfiguration: async () => CONFIG, ouvrirConnexion: pg.ouvrir, moduleAllume: creerVisitesOuvertes({ lireReglageModules: () => lireReglageMaisonEcran(donnees), comptesTitulaires: [TITULAIRE] }), stockage,
    lireConnexion: async () => ({ adresseBase: 'https://base.exemple.test' }), estCompteAutorise: async (e) => [ALICE, TITULAIRE].includes(e),
  });
  const fiches = [];
  const repertoire = { executer: async (appelant, d) => {
    if (d.action === 'chercher_fiches') return { fiches: d.texte ? fiches.filter((f) => f.nom === d.texte) : [], etiquettes: [{ id: 'et-part', code: 'client_particulier' }, { id: 'et-ent', code: 'client_entreprise' }] };
    if (!d.confirmer_doublon && fiches.some((f) => f.nom === d.nom)) throw Object.assign(new Error('Une fiche porte déjà ce nom.'), { name: 'ErreurCrmsqlBase', code: 'doublon_nom', details: { fiche_existante: { nom: d.nom } } });
    await appelant.avantEcriture?.();
    fiches.push({ genre: 'personne', id: CLIENT, ...d });
    return { fiche: { id: CLIENT, nom: d.nom } };
  } };
  const assistant = creerAssistantVisites({ service: visitesBase, repertoire, lireReglage: () => lireReglageMaisonEcran(donnees), estTitulaire: async (e) => e === TITULAIRE });
  const entrees = [{ jeton: 'essai', acteur: 'essai', profil: 'complet', empreinte: empreinte(STATIQUE), actif: true }];
  const horloge = { t: MAINTENANT.getTime() };
  const gestionnaire = creerGestionnaire({
    magasin: creerMagasin({ lire: async () => JSON.stringify(entrees), dureeCacheMs: 0 }), donnees,
    oauth: { traiter: async () => false, verifierAcces: async (b) => (OAUTH[b] ? { jeton: `google_${b.slice(3, 9)}`, acteur: 'claude-ai-essai', actif: true, ...OAUTH[b] } : null) },
    limiteur: creerLimiteur({ donnees, maintenant: () => horloge.t }), outilsVisites: OUTILS_VISITES, visites: () => assistant,
    comptesTitulaires: [TITULAIRE], maintenant: () => horloge.t, journal: () => {}, lienDepot: true, baseLien: 'https://app.exemple.test',
  });
  const url = await ecouter(gestionnaire);
  const depot = await ecouter(creerGestionnaireDepot({ donnees: () => donnees, stockage: null, maintenant: () => horloge.t, deposerPhotoVisite: (x) => assistant.deposerPhoto(x) }));
  let n = 0;
  const rpc = async (corps, bearer) => (await fetch(`${url}/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, ...corps }),
  })).json();
  const lister = async (bearer = ALICE_J) => (await rpc({ method: 'tools/list' }, bearer)).result.tools.map((t) => t.name);
  const appeler = async (name, args = {}, bearer = ALICE_J) => {
    const c = await rpc({ method: 'tools/call', params: { name, arguments: args } }, bearer);
    if (c.error) return { isError: true, texte: c.error.message };
    const texte = c.result.content?.[0]?.text ?? '';
    return { isError: !!c.result.isError, texte, r: c.result.isError ? null : JSON.parse(texte) };
  };
  const ok = async (name, args, bearer) => { const x = await appeler(name, args, bearer); assert.equal(x.isError, false, x.texte); return x.r; };
  const oui = (name, recap, bearer) => ok(name, { ...recap.a_renvoyer, confirme: true }, bearer);
  const envoyerPhoto = async (lien, octets) => {
    const r = await fetch(`${depot}/depot/${lien.split('/').pop()}?nom=p.jpg`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: octets });
    return { statut: r.status, corps: await r.json() };
  };
  return { pg, donnees, collections, fichiers, fiches, horloge, lister, appeler, ok, oui, envoyerPhoto, depot, assistant, visitesBase, panne: (v) => { panne = v; } };
}
const NOMS = OUTILS_VISITES.map((o) => o.nom);
const visites = (liste) => liste.filter((x) => NOMS.includes(x));
const photosDe = (s) => s.pg.etat().elements.filter((x) => x.genre === 'photo');
const liensDe = (s) => (s.collections.mcp_codes ?? []).filter((d) => d.genre === 'depot_visite');

describe('Visites par l\'assistant', () => {
  test('VA-1 liste et compte rendu identiques à la porte de l\'écran', async () => {
    const s = await demarrer();
    const ecran = { voie: 'navigateur', email: ALICE, mentions: { role: 'authenticated', espace_base: 'essai' } };
    for (const [nom, action, args] of [['lister_visites', 'lister_visites', {}], ['lire_visite', 'lire_visite', { visite_id: V }]]) {
      assert.deepEqual(await s.ok(nom, args), await s.visitesBase.executer(ecran, { action, ...args }));
    }
  });

  test('VA-2 sans confirme : un récapitulatif, rien d\'écrit, aucun lien, aucune fiche', async () => {
    const s = await demarrer();
    const appels = [
      ['creer_client_visite', { type: 'particulier', nom: 'Client B' }],
      ['ajouter_texte_visite', { visite_id: V, texte: 'x' }],
      ['ajouter_texte_visite', { client_genre: 'personne', client_id: CLIENT, nouvelle_demande: true, texte: 'x' }],
      ['demander_lien_photos_visite', { visite_id: V }],
      ['corriger_texte_visite', { visite_id: V, element_id: E, texte: 'Mur humide.' }],
      ['modifier_demande_visite', { visite_id: V, etat: 'acceptee' }],
      ['changer_demande_visite', { visite_id: V, nouveau_client_genre: 'personne', nouveau_client_id: CLIENT, nouvelle_demande: true }],
      ['marquer_visite_relue', { visite_id: V }],
    ];
    for (const [nom, args] of appels) assert.equal((await s.ok(nom, args)).confirmation_requise, true, nom);
    assert.deepEqual([s.pg.ecritures, s.fiches, liensDe(s)], [[], [], []]);
  });

  test('VA-3 après un « oui » : visite créée par la voie de l\'assistant ; rejouer n\'écrit rien deux fois', async () => {
    const s = await demarrer({ pg: fausseBase({ avecVisite: false }) });
    const r = await s.ok('ajouter_texte_visite', { client_genre: 'personne', client_id: CLIENT, adresse: '1 rue Neuve', texte: 'Toiture à refaire' });
    assert.deepEqual([r.recapitulatif.client, r.recapitulatif.adresse, r.recapitulatif.visite_n, r.recapitulatif.texte], ['Client A', '1 rue Neuve', 1, 'Toiture à refaire']);
    assert.equal((await s.oui('ajouter_texte_visite', r)).deja, false);
    assert.equal((await s.oui('ajouter_texte_visite', r)).deja, true);
    assert.deepEqual([s.pg.etat().visites.length, s.pg.etat().elements.length], [1, 1]);
  });

  test('VA-4 une demande en cours : on demande laquelle', async () => {
    const s = await demarrer();
    const r = await s.ok('ajouter_texte_visite', { client_genre: 'personne', client_id: CLIENT, texte: 'x', confirme: true });
    assert.equal(r.demandes[0].demande_id, D);
    assert.deepEqual(s.pg.ecritures, []);
  });

  test('VA-5 client existant : montré, pas de seconde fiche sans accord', async () => {
    const s = await demarrer();
    const args = { type: 'particulier', nom: 'B', prenom: 'Client' };
    await s.ok('creer_client_visite', { ...args, confirme: true });
    assert.deepEqual([s.fiches[0].nom, s.fiches[0].action, s.fiches[0].etiquettes], ['Client B', 'creer_personne', ['et-part']]);
    assert.equal((await s.ok('creer_client_visite', args)).fiches_deja_la[0].nom, 'Client B');
    assert.equal((await s.ok('creer_client_visite', { ...args, confirme: true })).ok, false);
    assert.equal(s.fiches.length, 1);
    await s.ok('creer_client_visite', { ...args, confirme: true, creer_quand_meme: true });
    assert.equal(s.fiches.length, 2);
  });

  test('VA-6 plusieurs photos par un lien, même visite ; 31e et lien périmé refusés par le serveur ; échec non décompté ; renvoi sans effet', async () => {
    const s = await demarrer();
    const { lien } = await s.oui('demander_lien_photos_visite', await s.ok('demander_lien_photos_visite', { visite_id: V }));
    const echeance = liensDe(s)[0].valideJusqua;
    s.horloge.t += 60_000;
    s.panne(true);
    assert.equal((await s.envoyerPhoto(lien, photo(1))).statut, 503);
    s.panne(false);
    assert.deepEqual([liensDe(s)[0].restantes, photosDe(s).length], [30, 0]);
    for (let i = 1; i <= 30; i += 1) assert.equal((await s.envoyerPhoto(lien, photo(i))).statut, 200, `photo ${i}`);
    assert.deepEqual([photosDe(s).length, liensDe(s)[0].restantes, liensDe(s)[0].valideJusqua], [30, 0, echeance]);
    const trop = await s.envoyerPhoto(lien, photo(31));
    assert.equal(trop.statut, 409);
    assert.match(trop.corps.erreur, /30 photos/);
    assert.equal(photosDe(s).length, 30);
    const second = (await s.oui('demander_lien_photos_visite', await s.ok('demander_lien_photos_visite', { visite_id: V }))).lien;
    assert.equal((await s.envoyerPhoto(second, photo(1))).statut, 200); // la même photo : une seule ligne, non comptée
    assert.equal(photosDe(s).length, 30);
    assert.equal(liensDe(s).find((l) => l.restantes === 30) !== undefined, true);
    photosDe(s).find((p) => p.element_id === identifiantPhoto(V, photo(2))).retire = true;
    const comptees = () => liensDe(s).map((l) => l.restantes);
    const avantRetiree = comptees();
    const retiree = await s.envoyerPhoto(second, photo(2));
    assert.equal(retiree.statut, 409);
    assert.match(retiree.corps.erreur, /retirée du compte rendu/);
    assert.deepEqual([comptees(), photosDe(s).length], [avantRetiree, 30]); // non comptée
    s.horloge.t += DUREE_DEPOT_MS + 1;
    assert.equal((await s.envoyerPhoto(second, photo(40))).statut, 404);
  });

  test('VA-6 le module et la réserve sont rejoués au dépôt ; la page choisit plusieurs fichiers', async () => {
    const s = await demarrer();
    const { lien } = await s.oui('demander_lien_photos_visite', await s.ok('demander_lien_photos_visite', { visite_id: V }));
    const page = await (await fetch(`${s.depot}/depot/${lien.split('/').pop()}`)).text();
    assert.match(page, /multiple accept="image\/jpeg,image\/png,image\/webp"/);
    assert.match(page, /Choisir des fichiers/);
    for (const [ecran, message] of [[{ modules: [] }, /pas allumé/], [{ modules: ['visites'], modules_jerome_seul: ['visites'] }, /Accès/]]) {
      Object.assign(s.collections.reglages_maison[0], { modules_jerome_seul: undefined }, ecran);
      viderCacheConfigurationMaison();
      const r = await s.envoyerPhoto(lien, photo(1));
      assert.equal(r.statut, 403);
      assert.match(r.corps.erreur, message);
    }
    assert.equal(photosDe(s).length, 0);
  });

  test('VA-6 essais plafonnés ; photo trop grosse : message de photo ; réservé : le titulaire dépose', async () => {
    const s = await demarrer({ ecran: { modules: ['visites'], modules_jerome_seul: ['visites'], comptes_jerome_seul: [TITULAIRE] } });
    const demander = async () => (await s.oui('demander_lien_photos_visite', await s.ok('demander_lien_photos_visite', { visite_id: V }, TITULAIRE_J), TITULAIRE_J)).lien;
    const lien = await demander();
    const grosse = await s.envoyerPhoto(lien, Buffer.alloc(TAILLE_DEPOT_MAX_OCTETS + 1));
    assert.equal(grosse.statut, 413);
    assert.match(grosse.corps.erreur, /^Photo trop grosse/);
    assert.equal((await s.envoyerPhoto(lien, photo(1))).statut, 200);
    assert.equal(photosDe(s).length, 1);
    for (let i = 1; i < ESSAIS_PAR_LIEN; i += 1) assert.equal((await s.envoyerPhoto(lien, Buffer.from('pas une photo'))).statut, 422);
    const fin = await s.envoyerPhoto(lien, photo(2));
    assert.equal(fin.statut, 409);
    assert.match(fin.corps.erreur, /Trop d'essais/);
    assert.deepEqual([photosDe(s).length, liensDe(s)[0].restantes], [1, 29]);
  });

  test('VA-11 bis élément retiré : le texte d\'origine n\'est plus lisible', async () => {
    const s = await demarrer();
    s.pg.etat().elements[0].retire = true;
    const r = await s.appeler('lire_texte_origine_visite', { element_id: E });
    assert.equal(r.isError, true);
    assert.match(r.texte, /Élément introuvable/);
    assert.match(SQL_VISITES.texte_origine, /e\.archive_le is null and v\.archive_le is null/); // visite archivée aussi (vraie base : tester-visites.mjs)
  });

  test('VA-8 « affaires » réservé : les visites par l\'assistant sont au seul titulaire, aux appels et au dépôt', async () => {
    const s = await demarrer();
    const demande = await s.ok('demander_lien_photos_visite', { visite_id: V });
    const { lien } = await s.oui('demander_lien_photos_visite', demande);
    Object.assign(s.collections.reglages_maison[0], { modules_jerome_seul: ['affaires'], comptes_jerome_seul: [TITULAIRE] });
    viderCacheConfigurationMaison();
    const depot = await s.envoyerPhoto(lien, photo(1));
    assert.equal(depot.statut, 403);
    assert.match(depot.corps.erreur, /Accès/);
    const noms = async (j) => (await s.lister(j)).filter((n) => n.includes('visite'));
    assert.deepEqual(await noms(ALICE_J), []);
    assert.equal((await noms(TITULAIRE_J)).length, OUTILS_VISITES.length);
    const lecture = { action: 'lister_visites' };
    await assert.rejects(s.assistant.executer({ voie: 'assistant', email: ALICE, profil: 'complet' }, lecture));
    await s.ok('lister_visites', {}, TITULAIRE_J);
    const sien = await s.oui('demander_lien_photos_visite', await s.ok('demander_lien_photos_visite', { visite_id: V }, TITULAIRE_J), TITULAIRE_J);
    assert.equal((await s.envoyerPhoto(sien.lien, photo(1))).statut, 200);
  });

  test('VA-6 bis visite existante : récapitulatif tiré de la visite ; client ou demande différents à la confirmation : rien d\'écrit', async () => {
    const s = await demarrer();
    const r = await s.ok('ajouter_texte_visite', { visite_id: V, texte: 'Prévoir un traitement', adresse: 'adresse inventée' });
    assert.deepEqual([r.recapitulatif.client, r.recapitulatif.adresse, r.recapitulatif.visite_n], ['Client A', '12 rue Essai', 1]);
    for (const change of [{ demande_id: CLIENT }, { client_id: D }]) assert.equal((await s.ok('ajouter_texte_visite', { ...r.a_renvoyer, ...change, confirme: true })).confirmation_requise, true);
    assert.deepEqual(s.pg.ecritures, []);
  });

  test('VA-6 ter correction : sans « oui » rien ; texte changé entre-temps : rien', async () => {
    const s = await demarrer();
    const r = await s.ok('corriger_texte_visite', { visite_id: V, element_id: E, texte: 'Mur humide.' });
    assert.deepEqual([r.recapitulatif.avant, r.recapitulatif.apres], ['mur humide', 'Mur humide.']);
    s.pg.etat().elements[0].texte = 'corrigé au bureau';
    const apres = await s.ok('corriger_texte_visite', { ...r.a_renvoyer, confirme: true });
    assert.equal(apres.confirmation_requise, true);
    assert.equal(apres.recapitulatif.avant, 'corrigé au bureau');
    assert.deepEqual([s.pg.ecritures, s.pg.etat().elements[0].texte], [[], 'corrigé au bureau']);
  });

  test('VA-11 original relu intact après deux corrections', async () => {
    const s = await demarrer();
    for (const texte of ['Mur humide.', 'Le mur est humide.']) await s.oui('corriger_texte_visite', await s.ok('corriger_texte_visite', { visite_id: V, element_id: E, texte }));
    assert.deepEqual(await s.ok('lire_texte_origine_visite', { element_id: E }), { ok: true, texte: 'Le mur est humide.', texte_origine: 'mur humide' });
    assert.equal((await s.ok('lire_visite', { visite_id: V })).elements[0].corrige, true);
  });

  test('VA-12 ajout remis au propre : l\'original est la version dictée ; renvoi : rien ne bouge', async () => {
    const s = await demarrer();
    const r = await s.ok('ajouter_texte_visite', { visite_id: V, texte: 'La fenêtre est à remplacer.', texte_dicte: ' alors la fenêtre faut la remplacer ' });
    assert.equal(r.recapitulatif.texte_dicte, 'alors la fenêtre faut la remplacer');
    await s.oui('ajouter_texte_visite', r);
    const el = () => s.pg.etat().elements[1];
    assert.deepEqual([el().texte, el().texte_origine], ['La fenêtre est à remplacer.', 'alors la fenêtre faut la remplacer']);
    el().texte = 'retouche du bureau';
    await s.oui('ajouter_texte_visite', r);
    assert.equal(el().texte, 'retouche du bureau');
    const pareil = await s.ok('ajouter_texte_visite', { visite_id: V, texte: 'identique', texte_dicte: '  identique ' });
    s.pg.ecritures.length = 0;
    await s.oui('ajouter_texte_visite', pareil);
    assert.deepEqual(s.pg.ecritures, ['envoyer']);
  });

  test('les autres écritures, après un « oui »', async () => {
    const s = await demarrer();
    await s.oui('marquer_visite_relue', await s.ok('marquer_visite_relue', { visite_id: V }));
    await s.oui('modifier_demande_visite', await s.ok('modifier_demande_visite', { visite_id: V, etat: 'sans_suite' }));
    await s.oui('changer_demande_visite', await s.ok('changer_demande_visite', { visite_id: V, nouveau_client_genre: 'personne', nouveau_client_id: CLIENT, nouvelle_demande: true }));
    assert.deepEqual(s.pg.ecritures, ['relue', 'modifier', 'changer']);
  });

  test('VA-7 aucun outil ne supprime, ne retire ni n\'envoie ; aucun nom ni description ne dit « affaire »', () => {
    assert.deepEqual(NOMS.filter((n) => /supprimer|retirer|envoyer/.test(n)), []);
    for (const o of OUTILS_VISITES) assert.doesNotMatch(`${o.nom} ${o.description}`, /affaire/i);
    for (const o of OUTILS_VISITES.filter((x) => !x.profils.includes('lecture'))) assert.match(o.description, /sans un OUI écrit/);
  });

  test('VA-8 jeton fixe, profil lecture, module éteint ou réservé, n8n et robots : refus', async () => {
    const s = await demarrer();
    assert.deepEqual(visites(await s.lister(ALICE_J)), NOMS);
    assert.deepEqual(visites(await s.lister(STATIQUE)), []);
    assert.ok(visites(await s.lister(LECTURE_J)).every((n) => /^(lire|lister|obtenir)_/.test(n)));
    for (const voie of ['n8n', 'robot:routine']) await assert.rejects(s.assistant.executer({ voie, email: ALICE }, { action: 'lister_visites' }), (e) => e.code === 'voie_refusee');
    const claude = { voie: 'assistant_claude', email: ALICE };
    await assert.rejects(s.assistant.executer({ ...claude, profil: 'lecture' }, { action: 'marquer_relue', visite_id: V }), (e) => e.code === 'acces_refuse');
    await assert.rejects(s.assistant.executer({ ...claude, profil: 'complet' }, { action: 'retirer_element', element_id: E }), (e) => e.code === 'voie_refusee');
    await assert.rejects(s.assistant.executer({ ...claude, profil: 'complet' }, { action: 'corriger_texte', element_id: E, texte: 'x' }), (e) => e.code === 'demande_invalide');
    await assert.rejects(s.assistant.executer({ ...claude, profil: 'complet' }, { action: 'envoyer', genre: 'localisation', visite_id: V, element_id: E, latitude: 1, longitude: 1 }), (e) => e.code === 'voie_refusee');
    assert.deepEqual(visites(await (await demarrer({ ecran: { modules: [] } })).lister(ALICE_J)), []);
    const reserve = await demarrer({ ecran: { modules: ['visites'], modules_jerome_seul: ['visites'] } });
    assert.deepEqual(visites(await reserve.lister(ALICE_J)), []);
    assert.deepEqual(visites(await reserve.lister(TITULAIRE_J)), NOMS);
  });

  test('VA-9 lien de photo : 10 minutes, ce fichier seul, no-store ; la porte ne dépose ni ne signe dans « visites »', async () => {
    const s = await demarrer();
    const P = '55555555-5555-4555-8555-555555555555';
    s.pg.etat().elements.push({ element_id: P, visite_id: V, genre: 'photo', chemin: `visites/essai/${V}/${P}.jpg`, retire: false });
    const r = await s.ok('obtenir_photo_visite', { element_id: P });
    assert.equal(r.lienValableMinutes, 10);
    const u = new URL(r.lien);
    assert.equal(u.pathname, `/storage/v1/object/sign/visites/essai/${V}/${P}.jpg`);
    const t = Math.floor(Date.now() / 1000);
    assert.equal(jetonLienValide(CONFIG.cle_liens, `visites/essai/${V}/${P}.jpg`, u.searchParams.get('token'), t), true);
    assert.equal(jetonLienValide(CONFIG.cle_liens, `visites/essai/${V}/autre.jpg`, u.searchParams.get('token'), t), false);
    assert.deepEqual([...DOSSIERS], ['factures', 'courrier']);
    let horlogePorte = Date.now();
    const porte = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'x'.repeat(48), estCompteAutorise: async () => true,
      verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: 'essai' }), maintenant: () => horlogePorte,
      ouvrirConnexion: s.pg.ouvrir, stockage: { lire: async () => ({ contenu: photo(1), contentType: 'image/jpeg' }) },
    });
    const entetes = {}; let statut = 0;
    const res = { status(c) { statut = c; return this; }, set(x, y) { Object.assign(entetes, typeof x === 'string' ? { [x]: y } : x); return this; }, setHeader(x, y) { entetes[x] = y; }, send() { return this; }, json() { return this; }, end() { return this; } };
    await porte({ method: 'GET', url: u.pathname + u.search, originalUrl: u.pathname + u.search, path: u.pathname, headers: {}, get: () => undefined }, res);
    assert.deepEqual([statut, entetes['Cache-Control']], [200, 'no-store']);
    // Identités VALIDES (clé n8n pour le dépôt, écran pour la signature) : « visites » reste un dossier inconnu.
    for (const [url, entetesDe] of [
      [`/storage/v1/object/visites/essai/${V}/${P}.jpg`, { 'x-porte-cle': 'x'.repeat(48), 'content-type': 'image/jpeg' }],
      [`/storage/v1/object/sign/visites/essai/${V}/${P}.jpg`, { authorization: 'Bearer bon' }],
    ]) {
      statut = 0;
      await porte({ method: 'POST', url, originalUrl: url, path: url, headers: entetesDe, get: (n) => entetesDe[n.toLowerCase()], body: {}, rawBody: photo(1) }, res);
      assert.equal(statut, 404, url);
    }
    // Le lien de lecture périmé est refusé.
    horlogePorte += 11 * 60_000;
    await porte({ method: 'GET', url: u.pathname + u.search, originalUrl: u.pathname + u.search, path: u.pathname, headers: {}, get: () => undefined }, res);
    assert.equal(statut, 400);
  });

  test('VA-11 liste des clients coupée : dite (tronque), sinon rien de plus', async () => {
    const clients = Array.from({ length: 21 }, (_, i) => ({ genre: 'personne', id: CLIENT, nom: `Client ${i + 1}` }));
    const s = await demarrer({ pg: fausseBase({ clients }) });
    const r = await s.ok('lister_clients_visites', {});
    assert.deepEqual([r.clients.length, r.tronque], [20, true]);
    const tout = await s.ok('lister_clients_visites', { limite: 21 });
    assert.deepEqual([tout.clients.length, 'tronque' in tout], [21, false]);
  });

  test('VA-12 une page après la dernière : le total des visites reste juste', async () => {
    const s = await demarrer();
    const r = await s.ok('lister_visites', { decalage: 50 });
    assert.deepEqual([r.visites, r.total], [[], 1]);
  });

  test('VA-10 sans service branché : la liste des autres outils ne change pas, et un outil répond « pas branché »', async () => {
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsVisites: OUTILS_VISITES, reglage: { etat: 'absent' }, personne: true }), OUTILS);
    const lister = OUTILS_VISITES.find((o) => o.nom === 'lister_visites');
    await assert.rejects(lister.executer({ visites: () => null, args: {} }), /pas branchées/);
  });
});
