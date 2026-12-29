// Gabarit 2D : les deux outils de l'assistant du module témoin (functions/src/mcp/outils/temoin.js), servis par le VRAI gestionnaire HTTP et le VRAI service
// (base/temoin-base.js) sur une base simulée. Dont C2.6 : hors du mode d'essai, l'assistant ne voit jamais les outils du témoin. Données inventées.
import { describe, test, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { OUTILS } from '../functions/src/mcp/outils/index.js';
import { OUTILS_TEMOIN, PARAMETRES_TEMOIN, MESSAGE_TEMOIN_SOUCI, MESSAGE_TEMOIN_PAS_BRANCHE } from '../functions/src/mcp/outils/temoin.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { creerServiceTemoin } from '../functions/src/base/temoin-base.js';
import { creerMagasin, empreinte } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const MAINTENANT = new Date('2026-12-27T10:00:00Z');
const QUI = 'bureau@exemple.test';
const TITULAIRE = 'titulaire@exemple.test';
const ID = '00000000-0000-4000-8000-000000000001';
const FICHES = [
  { id: '00000000-0000-4000-8000-000000000011', nom: 'Échafaudage', jour: '2026-12-20', montant: '300.00', etat: 'a_faire' },
  { id: '00000000-0000-4000-8000-000000000012', nom: 'Benne', jour: '2026-11-05', montant: '150.50', etat: 'fait' },
  { id: '00000000-0000-4000-8000-000000000013', nom: 'Clôture', jour: '2026-10-01', montant: '900.10', etat: 'a_faire' },
];
const SAISIE = { nom: 'Fiche d’essai', jour: '2026-12-27', montant: 150.5 };
const NOMS = ['lister_fiches_temoin', 'ajouter_fiche_temoin'];

/** Une base simulée : `sql` garde les requêtes, `fin` les « commit » ou « rollback ». */
function base({ fiches = FICHES, panne = null } = {}) {
  const sql = [];
  const reponses = (texte) => {
    if (texte.includes('to_regclass')) return [{ installe: true }];
    if (panne) throw Object.assign(new Error(`détail secret de la base : ${panne}`), { code: panne });
    if (texte.includes('public.temoin_ajouter')) return [{ r: { id: ID } }];
    if (texte.includes('from public.temoin_fiches')) return fiches;
    return [];
  };
  const ouvrirConnexion = async () => ({ interroger: async (texte) => { sql.push(texte); const rows = reponses(texte); return { rows, rowCount: rows.length }; }, liberer: () => {} });
  return { sql, ouvrirConnexion };
}

const STATIQUE = `cia_${'C'.repeat(43)}`;
const [BUREAU, CHEF, LECTEUR] = ['1', '2', '3'].map((n) => `oa_${n.repeat(40)}`);
const OAUTH = { [BUREAU]: { email: QUI, profil: 'complet' }, [CHEF]: { email: TITULAIRE, profil: 'complet' }, [LECTEUR]: { email: QUI, profil: 'lecture' } };
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

async function demarrer({ ecran = { modules: ['temoin'] }, essai = () => true, b = base(), branche = true, outilsTemoin = OUTILS_TEMOIN, comptesAutorises = [QUI, TITULAIRE] } = {}) {
  viderCacheConfigurationMaison();
  const collections = { reglages_maison: [{ id: 'ecran', personnes: [], ...structuredClone(ecran) }] };
  const donnees = creerAccesMemoire(collections);
  const service = creerServiceTemoin({
    lireReglageModules: async () => ({ etat: 'present', brut: ecran.modules, jeromeSeul: ecran.modules_jerome_seul }),
    lireConfiguration: async () => ({ espace: 'esp-essai' }), ouvrirConnexion: b.ouvrirConnexion,
    estCompteAutorise: async (e) => comptesAutorises.includes(e), comptesTitulaires: [TITULAIRE], enEssai: essai,
  });
  const magasin = creerMagasin({ lire: async () => JSON.stringify([{ jeton: 'essai-complet', acteur: 'essai-complet', profil: 'complet', empreinte: empreinte(STATIQUE), actif: true }]), dureeCacheMs: 0 });
  const oauth = { traiter: async () => false, verifierAcces: async (x) => (OAUTH[x] ? { jeton: `google_${x.slice(3, 9)}`, acteur: 'claude-ai-essai', ...OAUTH[x], actif: true } : null) };
  const limiteur = creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() });
  const reservations = [];
  const compte = { ...limiteur, requete: (...a) => limiteur.requete(...a), reserver: async (...a) => { reservations.push(a); return limiteur.reserver(...a); }, suppressionsRestantes: (...a) => limiteur.suppressionsRestantes(...a) };
  const gestionnaire = creerGestionnaire({
    magasin, donnees, oauth, limiteur: compte, ...(branche ? { modulesNeufs: () => [{ id: 'temoin', outils: outilsTemoin, service }] } : {}), ...(essai ? { enEssaiGabarit: essai } : {}),
    comptesTitulaires: [TITULAIRE], baseLien: 'https://site.exemple.test', maintenant: () => MAINTENANT.getTime(), journal: () => {},
  });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => { try { req.body = JSON.parse(Buffer.concat(m).toString('utf8')); } catch { req.body = undefined; } gestionnaire(req, res); });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  let n = 0;
  const rpc = async (corps, bearer) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, ...corps }),
    });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  /** La réponse « tools/list » telle qu'elle sort, sans son numéro d'appel. */
  const catalogue = async (bearer = BUREAU) => JSON.stringify((await rpc({ method: 'tools/list' }, bearer)).result);
  const lister = async (bearer = BUREAU) => JSON.parse(await catalogue(bearer)).tools.map((t) => t.name);
  const appeler = async (name, args = {}, bearer = BUREAU) => {
    const c = await rpc({ method: 'tools/call', params: { name, arguments: args } }, bearer);
    if (c.error) return { isError: true, texte: c.error.message };
    const texte = c.result.content?.[0]?.text ?? '';
    return { isError: !!c.result.isError, texte, r: c.result.isError ? null : JSON.parse(texte) };
  };
  return { ...b, catalogue, lister, appeler, reservations };
}
const temoins = (liste) => liste.filter((n) => NOMS.includes(n));

// gabarit:verrou-debut
describe('C2.6 hors du mode d’essai, l’assistant ne voit jamais les outils du témoin', () => {
  test('C2.6 le catalogue est identique octet pour octet, avec ou sans le branchement du témoin, module nommé ou non', async () => {
    for (const modules of [['temoin', 'affaires'], ['affaires'], ['temoin']]) {
      for (const bearer of [BUREAU, CHEF, LECTEUR, STATIQUE]) {
        const sans = await (await demarrer({ ecran: { modules }, branche: false, essai: null })).catalogue(bearer);
        // Branché sans signal, ou avec un signal qui n'est pas exactement `true`, ou qui plante : fermé.
        for (const essai of [null, () => false, () => 'true', () => 1, () => { throw new Error('illisible'); }]) {
          assert.equal(await (await demarrer({ ecran: { modules }, essai })).catalogue(bearer), sans, `${modules} ${essai}`);
        }
        assert.doesNotMatch(sans, /temoin/);
      }
    }
  });
  test('C2.6 appelé quand même par son nom, l’outil n’existe pas et la base n’est pas ouverte', async () => {
    const m = await demarrer({ essai: () => false });
    for (const nom of NOMS) assert.equal((await m.appeler(nom, nom === 'ajouter_fiche_temoin' ? { ...SAISIE, confirme: true } : {})).isError, true);
    assert.deepEqual(m.sql, []);
    assert.equal(m.reservations.length, 0);
  });
  test('C2.6 le signal du serveur ne vient que de `enModeEssai` (index.js, une fois), et aucun autre code du serveur ne le passe', () => {
    const vus = [];
    const parcourir = (d) => { for (const e of readdirSync(join(RACINE, d), { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) parcourir(f); else if (f.endsWith('.js')) vus.push(...(readFileSync(join(RACINE, f), 'utf8').match(/enEssaiGabarit:[^,}]*\}?\)?/g) ?? []).map((t) => `${relative('.', f)} ${t}`)); } };
    parcourir('functions/src');
    assert.deepEqual(vus, ['functions/src/index.js enEssaiGabarit: () => enModeEssai()']);
  });
});
// gabarit:verrou-fin

describe('2D en mode d’essai : qui voit les deux outils', () => {
  test('2D un outil de lecture et un outil d’écriture, à une connexion avec e-mail et module listé seulement', async () => {
    assert.deepEqual(OUTILS_TEMOIN.map((o) => o.nom), NOMS);
    assert.ok(!OUTILS.some((o) => NOMS.includes(o.nom)), 'jamais dans le catalogue de base');
    const m = await demarrer();
    assert.deepEqual(temoins(await m.lister(BUREAU)), NOMS);
    assert.deepEqual(temoins(await m.lister(LECTEUR)), ['lister_fiches_temoin']);
    assert.deepEqual(temoins(await m.lister(STATIQUE)), [], 'jamais un jeton fixe');
    assert.deepEqual(temoins(await (await demarrer({ ecran: { modules: ['affaires'] } })).lister()), []);
  });
  test('2D module réservé au titulaire : lui seul voit les outils', async () => {
    const m = await demarrer({ ecran: { modules: ['temoin'], modules_jerome_seul: ['temoin'] } });
    assert.deepEqual(temoins(await m.lister(BUREAU)), []);
    assert.deepEqual(temoins(await m.lister(CHEF)), NOMS);
    assert.equal((await m.appeler('lister_fiches_temoin', {}, CHEF)).r.total, 3);
  });
  test('2D sans le champ `modules` (le CRM) : la liste de base, telle quelle', () => {
    const tous = { outils: OUTILS, modulesNeufs: [{ id: 'temoin', outils: OUTILS_TEMOIN }], personne: true, essaiGabarit: true };
    assert.equal(outilsDeLaMaison({ ...tous, reglage: { etat: 'absent' } }), OUTILS);
    assert.equal(outilsDeLaMaison({ ...tous, reglage: null }), OUTILS);
  });
});

describe('2D lire : la règle commune des listes', () => {
  test('2D filtres, tri, pagination, compter et champs ; l’ordre de la porte sans « tri »', async () => {
    const m = await demarrer();
    const lire = async (args) => (await m.appeler('lister_fiches_temoin', args)).r;
    const noms = (r) => r.fiches.map((f) => f.nom);
    const tout = await lire({});
    assert.deepEqual([noms(tout), tout.total, tout.incomplet, tout.adresse_ecran], [['Échafaudage', 'Benne', 'Clôture'], 3, false, '#/temoin/liste']);
    assert.deepEqual(tout.fiches[1], { id: FICHES[1].id, nom: 'Benne', jour: '2026-11-05', montant: 150.5, etat: 'fait' });
    assert.deepEqual(noms(await lire({ tri: 'nom' })), ['Benne', 'Clôture', 'Échafaudage']);
    assert.deepEqual(noms(await lire({ tri: 'montant' })), ['Clôture', 'Échafaudage', 'Benne']);
    assert.deepEqual(noms(await lire({ tri: 'montant', sens: 'asc' })), ['Benne', 'Échafaudage', 'Clôture']);
    assert.deepEqual(noms(await lire({ recherche: 'echaf' })), ['Échafaudage']);
    assert.deepEqual(noms(await lire({ etat: 'a_faire', date_du: '2026-10-01', date_au: '2026-11-30' })), ['Clôture']);
    assert.deepEqual(noms(await lire({ montant_min: 150.5, montant_max: 300 })), ['Échafaudage', 'Benne']);
    assert.deepEqual(await lire({ compter: true }), { total: 3, adresse_ecran: '#/temoin/liste', montantTotal: 1350.6, incomplet: false });
    const page = await lire({ limite: 2 });
    assert.deepEqual([page.fiches.length, page.incomplet, page.message], [2, true, 'Liste coupée : 2 fiches sur 3. La suite : page 2.']);
    assert.deepEqual(noms(await lire({ limite: 2, page: 2 })), ['Clôture']);
    assert.deepEqual((await lire({ champs: ['nom'], limite: 1 })).fiches, [{ id: FICHES[0].id, nom: 'Échafaudage' }]);
    assert.ok(m.sql.every((s) => !s.includes('public.temoin_ajouter')), 'aucune écriture');
  });
  test('2D cas vide, coupe du serveur dite, et les réglages du socle au schéma', async () => {
    const vide = await (await demarrer({ b: base({ fiches: [] }) })).appeler('lister_fiches_temoin');
    assert.deepEqual([vide.r.total, vide.r.fiches, vide.r.incomplet], [0, [], false]);
    const plein = Array.from({ length: 2001 }, (_, i) => ({ ...FICHES[0], id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
    const coupe = (await (await demarrer({ b: base({ fiches: plein }) })).appeler('lister_fiches_temoin', { compter: true })).r;
    assert.deepEqual([coupe.total, coupe.incomplet], [2000, true]);
    assert.match(coupe.tronque, /coupé la liste/);
    const [lecture] = OUTILS_TEMOIN;
    assert.equal(lecture.liste, PARAMETRES_TEMOIN.declaration);
    for (const c of ['limite', 'page', 'tri', 'sens', 'compter', 'champs']) assert.ok(c in lecture.schema, c);
  });
  test('2D une demande fausse est refusée avec sa raison, sans aucune lecture', async () => {
    const m = await demarrer();
    for (const [args, motif] of [[{ tri: 'prix' }, /Réglage « tri » refusé/], [{ date_du: '2026-13-01' }, /date_du/], [{ compter: true, page: 2 }, /compter/]]) {
      const r = await m.appeler('lister_fiches_temoin', args);
      assert.equal(r.isError, true);
      assert.match(r.texte, motif);
    }
    assert.deepEqual(m.sql, []);
  });
});

describe('2D écrire : rien sans « confirme », par la même porte que l’écran', () => {
  test('2D sans « confirme » : récapitulatif, transaction annulée, aucun plafond compté ; avec : écrit et compté', async () => {
    const m = await demarrer();
    const essai = (await m.appeler('ajouter_fiche_temoin', SAISIE)).r;
    assert.deepEqual([essai.ecrit, essai.previsualisation, essai.recapitulatif], [false, true, SAISIE]);
    assert.match(essai.aFaire, /OUI écrit/);
    assert.match(m.sql.at(-1), /rollback/i);
    assert.equal(m.reservations.length, 0);
    assert.deepEqual((await m.appeler('ajouter_fiche_temoin', { ...SAISIE, confirme: true })).r, { ecrit: true, id: ID });
    assert.match(m.sql.at(-1), /commit/i);
    assert.equal(m.reservations.length, 1);
  });
  test('2D lecture seule, compte non autorisé, champ inconnu, date impossible : refusés, rien d’écrit', async () => {
    const m = await demarrer();
    assert.equal((await m.appeler('ajouter_fiche_temoin', { ...SAISIE, confirme: true }, LECTEUR)).isError, true);
    assert.equal((await m.appeler('ajouter_fiche_temoin', { ...SAISIE, email: TITULAIRE })).isError, true);
    const faux = await m.appeler('ajouter_fiche_temoin', { ...SAISIE, jour: '2026-02-30' });
    assert.match(faux.texte, /Demande invalide/);
    const etranger = await demarrer({ comptesAutorises: [] });
    assert.match((await etranger.appeler('ajouter_fiche_temoin', SAISIE)).texte, /Accès à la base refusé/);
    assert.deepEqual([...m.sql, ...etranger.sql].filter((s) => s.includes('public.temoin_ajouter')), []);
  });
  test('2D une panne ne dit rien de la base ; sans service branché, une phrase claire', async () => {
    const panne = await (await demarrer({ b: base({ panne: 'XX000' }) })).appeler('lister_fiches_temoin');
    assert.doesNotMatch(panne.texte, /secret/);
    assert.match(panne.texte, /La base a un souci/);
    const [lecture] = OUTILS_TEMOIN;
    await assert.rejects(lecture.executer({ args: {}, moduleNeuf: () => null }), { message: MESSAGE_TEMOIN_PAS_BRANCHE });
    await assert.rejects(lecture.executer({ args: {}, moduleNeuf: () => ({ executer: async () => { throw new TypeError('secret'); } }) }), { message: MESSAGE_TEMOIN_SOUCI });
  });
});
