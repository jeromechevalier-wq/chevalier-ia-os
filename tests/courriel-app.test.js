// Gabarit « fenêtre e-mail », PR E3 : le service d'écran `courriel_` (functions/src/base/courriel-app.js). Un test par critère 17 à 25 de la spec (§ 14), plus les cas du brief.
// AUCUN e-mail ne part : la bibliothèque d'envoi est FAUSSE (injectée), le secret est faux, la base est une fausse base en mémoire (le vrai PostgreSQL : outils/base/tester-courriel-app.mjs).
// Exemples inventés : adresses en « .test », aucun nom réel.
import { fauxSmtp, versFauxSmtp } from './_faux-smtp.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { creerGestionnaireBasePorte, validerConfiguration, LECTURES_INTERDITES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import {
  creerServiceCourrielApp, controlerDemande, lireEchecEnvoi, ligneDeJournalCourrielApp, nomSecretCourrielApp, adresseValide, adresseNue, nomPropre, extension, premiersOctetsDuType,
  ACTIONS_COURRIEL_APP, PREFIXE_COURRIEL_APP, CODES_REFUS_COURRIEL, PLAFOND_JOUR, LIMITE_PORTE_MS, BUDGET_ENVOI_MS, RESTE_MIN_ESSAI_MS, DELAIS_ESSAI, MESSAGE_ALERTE_BOITE,
  MAX_ADRESSES, MAX_LONGUEUR_ADRESSE, MAX_OBJET, MAX_MESSAGE, MAX_PIECES, POIDS_MAX, MAX_NOM_PIECE, EXTENSIONS_PERMISES, nomPieceProposee,
} from '../functions/src/base/courriel-app.js';
import { USAGES_COURRIEL, RefusUsage, usageValide } from '../functions/src/base/courriel-usages.js';
import { usageEssai } from '../functions/src/base/courriel-usage-essai.js';
import { envoyerCourriel, PREFIXE_ID_APP, PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES, DELAIS_ENVOI, CODES_ENVOI, ErreurEnvoi } from '../functions/src/base/tresorerie-courriel-envoi.js';
import { traduire, estCopieEnvoiApp, estCourrielTresorerie, PREFIXES_ID_COPIES_ECARTEES, PREFIXES_ID_ECARTES } from '../functions/src/base/courrier-releve.js';
import { nomSecretEnvoi } from '../functions/src/base/tresorerie-courriel.js';

const RACINE = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, RACINE), 'utf8');
const TITULAIRE = 'titulaire@entreprise-exemple.test';
const AUTRE = 'collegue@entreprise-exemple.test';
const BOITE = 'achats@entreprise-exemple.test';
const MOT_DE_PASSE = 'faux-mot-de-passe-des-essais';
const HOTE = 'envoi.hote-exemple.test';
const SECRET = JSON.stringify({ hote: HOTE, port: 465, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: `Achats Exemple <${BOITE}>` });
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const NAV = (email = TITULAIRE) => ({ voie: 'navigateur', email });
const OBJET = 'Essai d’envoi depuis l’appli';
const MESSAGE = 'Bonjour,\nCeci est un essai, pour 100,00 € HT.\nCordialement';
const DEMANDE = (sur = {}) => ({ usage: 'essai', cible: {}, demande_id: randomUUID(), a: ['commercial@exemple.test'], cc: [], copie_a_moi: true, objet: OBJET, message: MESSAGE, pieces_proposees: [], pieces_ajoutees: [], renvoyer: false, ...sur });
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 32)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500, 1)]);
const piece = (nom, contenu) => ({ nom, contenu: contenu.toString('base64') });
const code = (promesse, attendu, statut) => assert.rejects(promesse, (e) => { assert.equal(e.code, attendu, `${e.code} : ${e.message}`); if (statut) assert.equal(e.statut, statut); return true; });
const erreurBib = (c, commande) => Object.assign(new Error(`550 ${HOTE} ${MOT_DE_PASSE} refus pour ${BOITE}`), { code: c, command: commande });

/** La FAUSSE bibliothèque d'envoi : note chaque e-mail fabriqué, ne parle à personne. `scenario[i]` : { erreur } | { jamais: true } | { rejected: [adresses] } | rien (tout accepté). */
function fausseBib(scenario = [], surAppel = () => {}) {
  const appels = [];
  return { appels, createTransport: (o) => ({ sendMail: async (m) => {
    const s = scenario[appels.length] ?? {};
    appels.push({ o, m });
    await surAppel(appels.length);
    if (s.erreur) throw s.erreur;
    if (s.jamais) return new Promise(() => {});
    const toutes = [...m.to, ...(m.cc ?? [])].map((x) => x.address);
    return { accepted: toutes.filter((x) => !(s.rejected ?? []).includes(x)), rejected: s.rejected ?? [] };
  }, close() {} }) };
}

/** Une FAUSSE base en mémoire qui joue les trois fonctions de la migration 231 (réserver, noter l'issue, lire l'état) avec de vraies transactions (un rollback défait tout). */
function fausseBase({ maintenant = Date.now, plafond = null, surIssue = () => {}, pasInstallee = false } = {}) {
  let etat = { envois: [] };
  let sauvegarde = null;
  let ouvertures = 0;
  const requetes = [];
  const refus = (detail) => Object.assign(new Error(`E-mail : ${detail}`), { code: 'P0001', detail });
  const etatDe = (e) => (e.issue ? e.issue.issue : (maintenant() - e.cree < 600_000 ? 'en_cours' : 'incertain'));
  const rendu = (e) => ({ envoi_id: e.id, demande_id: e.demande, etat: etatDe(e), code: e.issue?.code ?? null, reserve_le: new Date(e.cree).toISOString(), parti_le: e.issue?.parti_le ?? null,
    nb_refusees: e.issue?.nb_refusees ?? 0, geste_joue: e.issue?.geste_joue ?? false, reference_metier: e.issue?.reference ?? null });
  const cle = (liste) => [...new Set(liste.map((x) => x.toLowerCase()))].sort().join(',');
  const compte = () => etat.envois.filter((e) => etatDe(e) !== 'echec').length;
  async function interroger(sql, v = []) {
    requetes.push(sql);
    if (/^begin/.test(sql)) { sauvegarde = structuredClone(etat); return { rows: [] }; }
    if (sql === 'rollback') { etat = sauvegarde ?? etat; return { rows: [] }; }
    if (!sql.includes('public.courriel_')) return { rows: [] };
    if (pasInstallee) throw Object.assign(new Error('function does not exist'), { code: '42883' });
    const max = plafond ?? v.at(-1);
    if (sql.includes('courriel_lire_etat')) return { rows: [{ r: { jour: '2026-12-27', plafond: max, compte: compte(), restant: Math.max(0, max - compte()) } }] };
    if (sql.includes('courriel_reserver')) {
      const [demande, usage, cible, destinataires, copies, factures, nbProposees, nbAjoutees, poids, renvoi] = v;
      const deja = etat.envois.find((e) => e.demande === demande);
      if (deja) return { rows: [{ r: { resultat: 'deja_vu', ...rendu(deja) } }] };
      if (!['essai', 'hausse_fournisseur', 'essai_geste', 'essai_pieces'].includes(usage)) throw refus('usage_refuse');
      if (compte() >= max) throw refus('plafond');
      if (!renvoi) {
        const memes = etat.envois.filter((e) => e.usage === usage && e.cible === cible && cle(e.destinataires) === cle(destinataires) && ['parti', 'en_cours'].includes(etatDe(e)) && maintenant() - e.cree < 600_000);
        if (memes.length) return { rows: [{ r: { resultat: 'a_confirmer', minutes: Math.floor((maintenant() - Math.max(...memes.map((e) => e.cree))) / 60_000) } }] };
      }
      const e = { id: randomUUID(), demande, usage, cible, destinataires, copies, factures, nbProposees, nbAjoutees, poids, renvoi, cree: maintenant(), issue: null };
      etat.envois.push(e);
      return { rows: [{ r: { resultat: 'reserve', envoi_id: e.id, etat: 'en_cours', restant: max - compte() } }] };
    }
    if (sql.includes('courriel_noter_issue')) {
      const [envoi, issue, codeIssue, partiLe, nbRefusees, gesteJoue, reference, poids] = v;
      await surIssue({ envoi, issue, code: codeIssue, geste_joue: gesteJoue });
      const e = etat.envois.find((x) => x.id === envoi);
      if (!e) throw refus('envoi_introuvable');
      if (e.issue) throw refus('issue_deja_notee');
      e.issue = { issue, code: codeIssue, parti_le: partiLe, nb_refusees: nbRefusees, geste_joue: gesteJoue, reference, poids };
      return { rows: [{ r: rendu(e) }] };
    }
    return { rows: [] };
  }
  return { ouvrir: async () => { ouvertures += 1; return { interroger, liberer() {} }; }, ouvertures: () => ouvertures, requetes, envois: () => etat.envois, etatDe };
}

/** Le service, avec tout ce qu'on lui donne en faux. `o` : comptes, secret (null = absent), scenario (de la fausse bibliothèque), usages, stockage, maintenant, attendre, base. */
function monter(o = {}) {
  const base = o.base ?? fausseBase(o);
  const bib = o.bib ?? fausseBib(o.scenario);
  const journal = [];
  const lus = { secrets: [], config: 0, comptes: 0 };
  const service = creerServiceCourrielApp({
    lireConfiguration: async () => { lus.config += 1; return CONFIG; },
    ouvrirConnexion: base.ouvrir,
    lireSecret: async (nom) => { lus.secrets.push(nom); if (o.secret === null) throw new Error('absent'); return o.secret ?? SECRET; },
    stockage: o.stockage ?? { lire: async () => { throw new Error('jamais'); } },
    estCompteAutorise: async (e) => { lus.comptes += 1; return (o.comptes ?? [TITULAIRE, AUTRE]).includes(e); },
    outilsUsages: { estTitulaire: async (e) => e === TITULAIRE },
    envoyer: (args) => envoyerCourriel({ ...args, nodemailer: bib }),
    usages: o.usages,
    maintenant: o.maintenant,
    attendre: o.attendre,
    journal: (e) => journal.push(e),
  });
  const envoyer = (sur = {}, qui = NAV()) => service.executer(qui, { action: 'courriel_envoyer', ...DEMANDE(sur) });
  return { service, base, bib, journal, lus, envoyer };
}

// Deux usages d'essai, pour prouver la forme d'un usage (ils n'existent pas en production : la liste fermée du serveur n'a que « essai »).
const REFERENCE = '7f3e1c52-9a4b-4d6e-8f10-2b3c4d5e6f70';
const usageGeste = (geste) => ({ essai_geste: { nom: 'essai_geste', peutEnvoyer: async () => true, cible: (c) => ({ sujets: [...(c.sujets ?? [])].sort() }), controler: null, piecesAjoutees: true, geste } });
const FACTURES = { 'a1b2c3d4-0000-4000-8000-000000000001': { nom: 'FA-2026-0031 du 12/03/26.pdf', chemin: 'espace-essai/f1.pdf' }, 'a1b2c3d4-0000-4000-8000-000000000002': { nom: 'FA-2026-0088 du 03/07/26.pdf', chemin: 'espace-essai/f2.pdf' } };
const usagePieces = () => ({ essai_pieces: { nom: 'essai_pieces', peutEnvoyer: async () => true, cible: () => ({}), piecesAjoutees: false, geste: null,
  controler: async (cx, { pieces }) => ({ pieces: pieces.map((id) => { if (!FACTURES[id]) throw new RefusUsage('piece_refusee'); return { id, ...FACTURES[id] }; }) }) } });

describe('E3 le service : forme, liste fermée des usages, secret', () => {
  test('le service est un service d’écran : préfixe `courriel_`, écran seulement, liste d’actions gelée (régler et débrancher, E4 : tests/courriel-app-reglage.test.js)', () => {
    const { service } = monter();
    assert.deepEqual([service.prefixe, service.ecranSeulement, [...service.actions]], ['courriel_', true, ['courriel_etat', 'courriel_envoyer', 'courriel_regler', 'courriel_debrancher', 'courriel_suivi']]);
    assert.equal(PREFIXE_COURRIEL_APP, 'courriel_');
    assert.ok(Object.isFrozen(ACTIONS_COURRIEL_APP) && Object.isFrozen(CODES_REFUS_COURRIEL));
    assert.deepEqual([...CODES_REFUS_COURRIEL], ['pas_branche', 'boite_refusee', 'boite_injoignable', 'envoi_refuse', 'plafond', 'adresse_refusee', 'piece_refusee', 'trop_lourd', 'texte_refuse', 'usage_refuse', 'autre']);
    assert.equal(service.actionsABlanc, undefined, 'aucune action ne se fait en essai à blanc');
  });
  test('usages en liste fermée : dans cette PR « essai » seulement ; sa forme est valide ; un usage inconnu, ou connu de la base mais pas encore servi, est refusé avant la base', async () => {
    assert.deepEqual(Object.keys(USAGES_COURRIEL), ['essai', 'hausse_fournisseur']); // E5 : l'usage des hausses est servi (tests/courriel-app-hausse.test.js) ; ci-dessous, sa demande SANS sujet reste refusée avant la base
    assert.ok(Object.isFrozen(USAGES_COURRIEL) && Object.isFrozen(usageEssai) && usageValide(usageEssai));
    assert.deepEqual([usageEssai.nom, usageEssai.controler, usageEssai.piecesAjoutees, usageEssai.geste], ['essai', null, true, null]);
    for (const usage of ['hausse_fournisseur', 'inconnu', 'constructor', '__proto__', 'toString']) {
      const p = monter();
      await code(p.envoyer({ usage }), 'usage_refuse', 403);
      assert.deepEqual([p.base.ouvertures(), p.bib.appels.length, p.lus.secrets.length], [0, 0, 0], usage);
    }
    // Une déclaration mal formée, ou rangée sous un autre nom que le sien, n'est jamais servie.
    for (const usages of [{ essai_geste: { nom: 'essai_geste' } }, { autre_nom: usageGeste(null).essai_geste }]) await code(monter({ usages }).envoyer({ usage: Object.keys(usages)[0] }), 'usage_refuse');
    assert.equal(usageValide({ ...usageEssai, geste: 'x' }), false);
  });
  test('usage « essai » : comptes titulaires seulement, cible vide seulement, aucune pièce proposée, pièces ajoutées permises', async () => {
    const autre = monter();
    await code(autre.envoyer({}, NAV(AUTRE)), 'usage_refuse', 403);
    assert.deepEqual([autre.base.ouvertures(), autre.bib.appels.length, autre.lus.secrets.length], [0, 0, 0], 'refus avant la base et avant le secret');
    await code(monter().envoyer({ cible: { sujet: 'sujet-1' } }), 'usage_refuse');
    await code(monter().envoyer({ pieces_proposees: [randomUUID()] }), 'piece_refusee');
    const p = monter();
    const r = await p.envoyer({ pieces_ajoutees: [piece('devis.pdf', PDF), piece('photo.png', PNG)] });
    assert.equal(r.etat, 'parti');
    assert.deepEqual(p.bib.appels[0].m.attachments.map((x) => [x.filename, x.content.length]), [['devis.pdf', PDF.length], ['photo.png', PNG.length]]);
    assert.deepEqual([p.base.envois()[0].nbAjoutees, p.base.envois()[0].poids, p.base.envois()[0].issue.poids], [2, PDF.length + PNG.length, PDF.length + PNG.length]);
  });
  test('un compte qui n’écrit pas dans l’espace : acces_refuse avant la configuration, le secret et la base', async () => {
    for (const email of ['inconnu@ailleurs.test', '', undefined, 'sans-arobase']) {
      const p = monter();
      for (const action of ACTIONS_COURRIEL_APP) await code(p.service.executer({ voie: 'navigateur', email }, { action, ...DEMANDE() }), 'acces_refuse', 403);
      assert.deepEqual([p.lus.config, p.lus.secrets.length, p.base.ouvertures(), p.bib.appels.length], [0, 0, 0, 0]);
    }
    await code(monter().service.executer(NAV(), { action: 'courriel_lire_secret' }), 'action_inconnue', 404);
    await code(monter().service.executer({ ...NAV(), aBlanc: true }, { action: 'courriel_envoyer', ...DEMANDE() }), 'essai_a_blanc_impossible');
  });
  test('le secret : `<ESPACE>_COURRIEL_ENVOI_SMTP`, un secret À PART de celui de l’assistant, lu par le lecteur injecté ; jamais dans une réponse', async () => {
    assert.equal(nomSecretCourrielApp('espace-essai'), 'ESPACEESSAI_COURRIEL_ENVOI_SMTP');
    assert.equal(nomSecretCourrielApp('mca-etancheite').replace('_COURRIEL_ENVOI_SMTP', ''), nomSecretEnvoi('mca-etancheite').replace('_TRESORERIE_SMTP', ''), 'construit comme nomSecretEnvoi');
    assert.notEqual(nomSecretCourrielApp('espace-essai'), nomSecretEnvoi('espace-essai'));
    assert.match(nomSecretCourrielApp('Pas Un Espace !'), /^ESPACE_INVALIDE_/);
    const p = monter();
    const etat = await p.service.executer(NAV(AUTRE), { action: 'courriel_etat' });
    const parti = await p.envoyer();
    assert.deepEqual([...new Set(p.lus.secrets)], ['ESPACEESSAI_COURRIEL_ENVOI_SMTP']);
    assert.doesNotMatch(JSON.stringify([etat, parti, p.journal]), new RegExp(`${MOT_DE_PASSE}|${HOTE.replaceAll('.', '\\.')}|Achats Exemple`));
  });
});

describe('E3 courriel_etat', () => {
  test('boîte branchée : { branche, de (adresse NUE), restant_aujourd_hui } pour tout compte qui écrit dans l’espace ; lecture seule', async () => {
    const p = monter();
    assert.deepEqual(await p.service.executer(NAV(AUTRE), { action: 'courriel_etat' }), { branche: true, de: BOITE, restant_aujourd_hui: PLAFOND_JOUR });
    assert.ok(p.base.requetes.includes('begin read only'));
    assert.equal(p.bib.appels.length, 0);
    await p.envoyer();
    assert.equal((await p.service.executer(NAV(), { action: 'courriel_etat' })).restant_aujourd_hui, PLAFOND_JOUR - 1);
    assert.equal(PLAFOND_JOUR, 50);
  });
  test('pas branchée : secret absent, illisible, « débranché », expéditeur hors règle, ou base sans la migration 231 : { branche: false, de: null }, jamais le reste du secret', async () => {
    const pas = { branche: false, de: null, restant_aujourd_hui: null };
    for (const secret of [null, '', '{}', 'debranche', JSON.stringify({ debranche: true }), SECRET.replace(`<${BOITE}>`, '<pas une adresse@exemple.test>')]) {
      const p = monter({ secret });
      assert.deepEqual(await p.service.executer(NAV(), { action: 'courriel_etat' }), pas, String(secret));
      assert.equal(p.base.ouvertures(), 0, 'sans boîte, la base n’est pas ouverte');
      await code(p.envoyer(), 'pas_branche', 409);
      assert.deepEqual([p.base.ouvertures(), p.bib.appels.length], [0, 0]);
    }
    const sans231 = monter({ pasInstallee: true });
    assert.deepEqual(await sans231.service.executer(NAV(), { action: 'courriel_etat' }), pas);
    await code(sans231.envoyer(), 'pas_branche');
    assert.equal(sans231.bib.appels.length, 0);
  });
});

describe('E3 critères 17 à 25 de la spec', () => {
  for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt', 'n8n', 'routine', 'robot_courrier', 'robot_lecture', 'robot_copie', 'robot_tiers', undefined]) {
    test(`17 la voie « ${voie} » est refusée avant la base (ni configuration, ni secret, ni base, ni envoi)`, async () => {
      const p = monter();
      for (const action of ACTIONS_COURRIEL_APP) await code(p.service.executer({ voie, email: TITULAIRE }, { action, ...DEMANDE() }), 'voie_refusee', 403);
      assert.deepEqual([p.lus.comptes, p.lus.config, p.lus.secrets.length, p.base.ouvertures(), p.bib.appels.length], [0, 0, 0, 0, 0]);
    });
  }
  test('17 par la porte HTTP : n8n est refusé (403) sans que le service soit appelé ; l’écran est servi ; lecture directe des tables refusée', async () => {
    const p = monter();
    const reponse = () => ({ statut: null, entetes: {}, corps: undefined, status(x) { this.statut = x; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); } });
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), ouvrirConnexion: p.base.ouvrir, originesParDefaut: () => ['https://site-essai.web.app'], stockage: {},
      verifierJeton: async () => ({ email: TITULAIRE, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' }), estCompteAutorise: async () => true, servicesEcran: [p.service],
    });
    const appeler = async (methode, url, entetes, corps) => { const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v])); const res = reponse(); await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res); return res; };
    const NAVH = { Authorization: 'Bearer bon', Origin: 'https://site-essai.web.app' };
    for (const action of ACTIONS_COURRIEL_APP) {
      const n8n = await appeler('POST', `/action/${action}`, { 'X-Porte-Cle': 'n'.repeat(64) }, DEMANDE());
      assert.deepEqual([n8n.statut, n8n.json().code], [403, 'voie_refusee'], action);
    }
    assert.deepEqual([p.journal.length, p.base.ouvertures(), p.bib.appels.length, p.lus.secrets.length], [0, 0, 0, 0], 'n8n : le service n’est même pas appelé');
    const etat = await appeler('POST', '/action/courriel_etat', NAVH, {});
    assert.deepEqual([etat.statut, etat.json()], [200, { branche: true, de: BOITE, restant_aujourd_hui: 50, ok: true }]);
    const parti = await appeler('POST', '/action/courriel_envoyer', NAVH, DEMANDE());
    assert.deepEqual([parti.statut, parti.json().ok, parti.json().etat, parti.json().metier, parti.json().refusees], [200, true, 'parti', 'aucun', []]);
    const refus = await appeler('POST', '/action/courriel_envoyer', NAVH, DEMANDE({ a: [] }));
    assert.deepEqual([refus.statut, refus.json().code], [400, 'adresse_refusee'], 'le code fermé arrive dans le corps du refus');
    // Les fonctions et les vues au préfixe du service, et les deux tables, ne se lisent ni ne s'appellent en direct.
    for (const chemin of ['/rest/v1/rpc/courriel_reserver', '/rest/v1/rpc/courriel_noter_issue']) assert.equal((await appeler('POST', chemin, NAVH, {})).statut, 403, chemin);
    for (const nom of ['courriels_envois', 'courriels_envois_issues', 'v_courriels_envois']) {
      assert.ok(LECTURES_INTERDITES_N8N.includes(nom) && !LECTURES_NAVIGATEUR.includes(nom) && !LECTURES_ASSISTANT.includes(nom), nom);
      assert.notEqual((await appeler('GET', `/rest/v1/${nom}?select=id`, NAVH, undefined)).statut, 200, nom);
    }
  });
  test('17 rien dans le serveur de l’assistant ni sur la plateforme des clients ; le service est branché AU MILIEU de servicesEcran, une seule fois', () => {
    const fichiers = (dossier) => readdirSync(new URL(dossier, RACINE), { recursive: true }).filter((f) => /\.(js|mjs|json)$/.test(String(f)) && !String(f).includes('node_modules')).map((f) => `${dossier}/${f}`);
    for (const f of [...fichiers('functions/src/mcp'), ...fichiers('functions-plateforme/src')]) assert.doesNotMatch(lire(f), /courriel_envoyer|courriel_etat|courriel-app|courriel-usages/, f);
    const index = lire('functions/src/index.js');
    assert.equal((index.match(/serviceCourrielAppPorte/g) ?? []).length, 2, 'défini une fois, branché une fois (dans servicesEcran seulement)');
    assert.match(index, /servicesEcran: \[serviceControlesFacturesPorte, [^\]]*, serviceCourrielAppPorte, [^\]]*serviceAliasPorte\]/);
    const appel = index.slice(index.indexOf('creerServiceCourrielApp({'), index.indexOf('});', index.indexOf('creerServiceCourrielApp({')));
    assert.match(appel, /lireSecret: lecteurSecretsPorte,/);
    assert.match(appel, /estTitulaire: \(email\) => emailDans\(comptesJeromeSeul, email, 'normalisee'\)/);
    assert.ok(!/usages:|maintenant|attendre/.test(appel), 'la production ne choisit ni les usages ni l’horloge');
  });

  test('18 objet ou adresse contenant un retour à la ligne : refus, rien n’est réservé ni envoyé', async () => {
    const p = monter();
    for (const objet of ['Objet\r\nBcc: espion@exemple.test', 'Objet\nsuite', 'Objet\rsuite', 'Objet\u2028suite', 'Objet\u0085suite', 'Objet\tsuite', 'Objet\u0000', '', '   ', 'x'.repeat(MAX_OBJET + 1), 12]) await code(p.envoyer({ objet }), 'texte_refuse', 400);
    for (const a of [['a@exemple.test\r\nBcc: espion@exemple.test'], ['a@exemple.test\n'], ['a b@exemple.test'], ['Nom <a@exemple.test>'], ['a@exemple.test, b@exemple.test'], ['a@exemple'], [`${'a'.repeat(250)}@exemple.test`], [], [12], 'a@exemple.test',
      Array.from({ length: MAX_ADRESSES + 1 }, (_, i) => `a${i}@exemple.test`)]) await code(p.envoyer({ a }), 'adresse_refusee', 400);
    await code(p.envoyer({ cc: ['b@exemple.test\r\nBcc: espion@exemple.test'] }), 'adresse_refusee');
    for (const message of ['', ' \n ', 'x'.repeat(MAX_MESSAGE + 1), 'texte\u0000cache', 'texte\u001bcache', null]) await code(p.envoyer({ message }), 'texte_refuse');
    for (const demande_id of ['pas-un-numero', '', undefined, 12]) await code(p.envoyer({ demande_id }), 'autre', 400);
    assert.deepEqual([p.base.ouvertures(), p.bib.appels.length, p.lus.secrets.length], [0, 0, 0], 'contrôles sans base');
    // Un message de plusieurs lignes, avec tabulation, part tel quel ; l'objet est sur une ligne.
    const r = await p.envoyer({ message: 'Ligne 1\r\n\tLigne 2\nLigne 3', objet: `  ${OBJET}  ` });
    assert.equal(r.etat, 'parti');
    assert.deepEqual([p.bib.appels[0].m.subject, p.bib.appels[0].m.text], [OBJET, 'Ligne 1\r\n\tLigne 2\nLigne 3']);
  });

  test('19 l’expéditeur de l’e-mail fabriqué est celui du secret, même si la demande en propose un autre ; ni bcc ni replyTo ; la copie à soi est un Cc visible, sans doublon', async () => {
    const p = monter();
    const r = await p.envoyer({ de: 'usurpateur@ailleurs.test', from: 'usurpateur@ailleurs.test', expediteur: 'usurpateur@ailleurs.test', bcc: ['espion@exemple.test'], replyTo: 'espion@exemple.test', reply_to: 'espion@exemple.test',
      sender: 'usurpateur@ailleurs.test', headers: { 'X-Essai': '1' }, cc: ['compta@exemple.test'] });
    assert.equal(r.etat, 'parti');
    const { m } = p.bib.appels[0];
    assert.equal(m.from, `Achats Exemple <${BOITE}>`);
    assert.deepEqual(Object.keys(m).filter((k) => m[k] !== undefined).sort(), ['cc', 'from', 'messageId', 'subject', 'text', 'to']);
    assert.deepEqual([m.to, m.cc], [[{ address: 'commercial@exemple.test' }], [{ address: 'compta@exemple.test' }, { address: BOITE }]]);
    assert.doesNotMatch(JSON.stringify(m), /usurpateur|espion|X-Essai/);
    assert.deepEqual(p.base.envois()[0].copies, ['compta@exemple.test', BOITE]);
    // Sans la case : pas de copie. Boîte déjà dans « À » ou « Cc » (même en majuscules) : rien n'est ajouté. Une adresse de « À » répétée en « Cc » n'y reste pas.
    const sans = monter(); await sans.envoyer({ copie_a_moi: false });
    assert.equal(sans.bib.appels[0].m.cc, undefined);
    const dansA = monter(); await dansA.envoyer({ a: [BOITE.toUpperCase(), 'commercial@exemple.test'] });
    assert.deepEqual([dansA.bib.appels[0].m.to.length, dansA.bib.appels[0].m.cc], [2, undefined]);
    const dansCc = monter(); await dansCc.envoyer({ cc: [BOITE, 'Commercial@exemple.test'] });
    assert.deepEqual(dansCc.bib.appels[0].m.cc, [{ address: BOITE }]);
    // L'identifiant du message : la marque de l'appli et le numéro de demande ENTIER (lettres comprises), unique par e-mail.
    const id = randomUUID();
    const u = monter(); await u.envoyer({ demande_id: id });
    assert.equal(u.bib.appels[0].m.messageId, `<${PREFIXE_ID_APP}${id}-espaceessai@entreprise-exemple.test>`);
  });

  test('20 pièce ajoutée dont les premiers octets ne sont pas ceux de son type : refus avant la base ; liste fermée de types, nom nettoyé, 10 pièces, 10 Mo', async () => {
    const p = monter();
    const programme = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300, 9)]);
    for (const [nom, contenu] of [['facture.pdf', programme], ['photo.jpg', PDF], ['photo.jpeg', PNG], ['image.png', PDF], ['tableau.xlsx', PDF], ['lettre.docx', programme]]) await code(p.envoyer({ pieces_ajoutees: [piece(nom, contenu)] }), 'piece_refusee', 400);
    for (const nom of ['archive.zip', 'programme.exe', 'page.html', 'script.js', 'sans-extension', 'double.pdf.exe', '', '...', 'image.svg']) await code(p.envoyer({ pieces_ajoutees: [piece(nom, PDF)] }), 'piece_refusee');
    for (const mauvaise of [{ nom: 'a.pdf', contenu: '' }, { nom: 'a.pdf', contenu: 'pas du base64 !' }, { nom: 'a.pdf', contenu: 'JVBERi0' }, { nom: 'a.pdf' }, { contenu: PDF.toString('base64') }, 'a.pdf', null, { nom: 'a.pdf', contenu: PDF }]) await code(p.envoyer({ pieces_ajoutees: [mauvaise] }), 'piece_refusee');
    await code(p.envoyer({ pieces_ajoutees: Array.from({ length: MAX_PIECES + 1 }, (_, i) => piece(`f${i}.pdf`, PDF)) }), 'piece_refusee');
    await code(p.envoyer({ pieces_ajoutees: 'x' }), 'piece_refusee');
    const gros = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(POIDS_MAX / 2, 32)]);
    await code(p.envoyer({ pieces_ajoutees: [piece('a.pdf', gros), piece('b.pdf', gros)] }), 'trop_lourd', 400);
    assert.deepEqual([p.base.ouvertures(), p.bib.appels.length, p.lus.secrets.length], [0, 0, 0]);
    // Les bons débuts passent ; le nom est nettoyé (pas de chemin, pas de caractère de contrôle ni de signe d'en-tête, 100 caractères au plus, extension gardée).
    const classeur = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100, 2)]);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 3)]);
    const r = await p.envoyer({ pieces_ajoutees: [piece('C:\\Dossier\\..\\devis "final"\r\nBcc: x.PDF', PDF), piece('../../etc/photo.JPG', jpg), piece('tableau.xlsx', classeur), piece('notes.txt', Buffer.from('bonjour')), piece('lignes.csv', Buffer.from('a;b\n1;2')),
      piece(`${'n'.repeat(150)}.png`, PNG)] });
    assert.equal(r.etat, 'parti');
    const noms = p.bib.appels[0].m.attachments.map((x) => x.filename);
    assert.deepEqual(noms.slice(0, 5), ['devis final Bcc x.PDF', 'photo.JPG', 'tableau.xlsx', 'notes.txt', 'lignes.csv']);
    assert.deepEqual([noms[5].length, noms[5].endsWith('.png')], [MAX_NOM_PIECE, true]);
    assert.deepEqual([premiersOctetsDuType('pdf', PDF), premiersOctetsDuType('pdf', Buffer.from('%PD')), premiersOctetsDuType('txt', programme)], [true, false, true]);
    assert.deepEqual([extension('a.PDF'), extension('a'), nomPropre('/a/b/c.pdf'), nomPropre('  '), nomPropre('..')], ['pdf', '', 'c.pdf', '', '']);
    assert.deepEqual([nomPieceProposee('FA-1 du 12/03/26.pdf'), nomPieceProposee('a\\b\r\n.pdf'), nomPieceProposee('/')], ['FA-1 du 12-03-26.pdf', 'a-b .pdf', '-']);
  });

  test('21 échec AVANT le contenu : un nouvel essai, un seul, avec le même identifiant ; coupure PENDANT l’envoi : aucun nouvel essai, état « incertain », aucune issue écrite', async () => {
    // La boîte ne répond pas une fois, puis répond : parti, au 2e essai.
    const repris = monter({ scenario: [{ erreur: erreurBib('ECONNREFUSED', 'CONN') }, {}] });
    assert.equal((await repris.envoyer()).etat, 'parti');
    assert.equal(repris.bib.appels.length, 2);
    assert.equal(repris.bib.appels[0].m.messageId, repris.bib.appels[1].m.messageId);
    // Elle ne répond jamais : DEUX essais, pas trois ; refus certain, l'échec est noté (il ne compte plus dans le plafond).
    const muette = monter({ scenario: Array.from({ length: 5 }, () => ({ erreur: erreurBib('EDNS', 'CONN') })) });
    await code(muette.envoyer(), 'boite_injoignable', 409);
    assert.equal(muette.bib.appels.length, 2);
    assert.deepEqual([muette.base.envois()[0].issue.issue, muette.base.envois()[0].issue.code], ['echec', 'boite_injoignable']);
    // Coupure ou délai dépassé pendant le contenu, ou panne illisible : AUCUN nouvel essai, « incertain », aucune issue.
    for (const erreur of [erreurBib('ECONNECTION', 'CONN'), erreurBib('ESOCKET', 'CONN'), erreurBib('ETIMEDOUT', 'CONN'), erreurBib('ETIMEDOUT', 'DATA'), erreurBib('ESOCKET', 'API'), erreurBib('ECONNRESET', 'DATA'), new Error('inconnue'), erreurBib('EBIZARRE')]) {
      const p = monter({ scenario: [{ erreur }, {}] });
      assert.deepEqual(await p.envoyer(), { etat: 'incertain' });
      assert.equal(p.bib.appels.length, 1);
      assert.deepEqual([p.base.envois().length, p.base.envois()[0].issue, p.base.etatDe(p.base.envois()[0])], [1, null, 'en_cours']);
    }
    // Mot de passe refusé (avant le contenu) : `boite_refusee`, PAS de nouvel essai (un second refus ne servirait à rien), une ligne d'alerte au message fixe.
    const refusee = monter({ scenario: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }, {}] });
    await code(refusee.envoyer(), 'boite_refusee', 409);
    assert.equal(refusee.bib.appels.length, 1);
    assert.equal(refusee.base.envois()[0].issue.code, 'boite_refusee');
    assert.ok(refusee.journal.some((e) => e.severity === 'ERROR' && e.message === MESSAGE_ALERTE_BOITE));
    // Refus du serveur pendant l'envoi (adresse inconnue, pièce trop lourde) : `envoi_refuse`, un seul essai.
    for (const erreur of [erreurBib('EENVELOPE', 'RCPT TO'), erreurBib('EMESSAGE', 'DATA'), Object.assign(new Error('552'), { responseCode: 552 })]) {
      const p = monter({ scenario: [{ erreur }, {}] });
      await code(p.envoyer(), 'envoi_refuse', 409);
      assert.deepEqual([p.bib.appels.length, p.base.envois()[0].issue.code], [1, 'envoi_refuse']);
    }
    // La table de lecture d'un échec, sans trou.
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('smtp_injoignable', true)), { certain: true, code: 'boite_injoignable', reessayer: true });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('smtp_injoignable', false)), { certain: false, code: 'incertain', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('smtp_refuse', true)), { certain: true, code: 'boite_refusee', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('smtp_refuse', false)), { certain: true, code: 'envoi_refuse', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('reglage_smtp', false, true)), { certain: true, code: 'boite_refusee', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('autre', false, true)), { certain: true, code: 'autre', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(new ErreurEnvoi('autre')), { certain: false, code: 'incertain', reessayer: false });
    assert.deepEqual(lireEchecEnvoi(undefined), { certain: false, code: 'incertain', reessayer: false });
    for (const c of CODES_ENVOI) for (const avant of [true, false]) assert.ok(['boite_refusee', 'boite_injoignable', 'envoi_refuse', 'autre', 'incertain'].includes(lireEchecEnvoi(new ErreurEnvoi(c, avant)).code));
  });

  test('22 plafond atteint : refus `plafond`, rien n’est envoyé ni réservé ; le plafond donné à la base est 50', async () => {
    const p = monter({ plafond: 2 });
    await p.envoyer({ a: ['a@exemple.test'] });
    await p.envoyer({ a: ['b@exemple.test'] });
    await code(p.envoyer({ a: ['c@exemple.test'] }), 'plafond', 409);
    assert.deepEqual([p.bib.appels.length, p.base.envois().length], [2, 2]);
    assert.equal((await p.service.executer(NAV(), { action: 'courriel_etat' })).restant_aujourd_hui, 0);
    const source = lire('functions/src/base/courriel-app.js');
    assert.match(source, /demande\.renvoyer, PLAFOND_JOUR\]/);
    assert.match(source, /SQL_ETAT, \[PLAFOND_JOUR\]/);
  });

  test('23 la ligne de journal ne contient ni adresse, ni objet, ni texte, ni nom de fichier, ni nom d’hôte, ni texte d’erreur : liste blanche', async () => {
    const p = monter({ scenario: [{ rejected: ['compta@exemple.test'] }, { erreur: erreurBib('EAUTH', 'AUTH PLAIN') }] });
    await p.envoyer({ cc: ['compta@exemple.test'], pieces_ajoutees: [piece('devis-confidentiel.pdf', PDF)] });
    await assert.rejects(p.envoyer({ a: ['autre@exemple.test'] }));
    await assert.rejects(p.envoyer({ objet: 'Objet\nsecret' }));
    await assert.rejects(p.service.executer({ voie: 'n8n', email: TITULAIRE }, { action: 'courriel_envoyer', ...DEMANDE() }));
    await p.service.executer(NAV(), { action: 'courriel_etat' });
    assert.equal(p.journal.filter((e) => e.action === 'courriel_envoyer' && e.statut).length, 4, 'une ligne par envoi demandé');
    const INTERDIT = new RegExp(['@', 'exemple', 'Essai d', 'Bonjour', 'Cordialement', 'devis-confidentiel', '\\.pdf', HOTE.replaceAll('.', '\\.'), MOT_DE_PASSE, 'Achats Exemple', 'Objet'].join('|'));
    const CLES = ['severity', 'message', 'evenement', 'action', 'usage', 'statut', 'code', 'metier', 'dureeMs', 'destinataires', 'copies', 'pieces_proposees', 'pieces_ajoutees', 'poids', 'acceptes', 'refusees', 'essais'];
    for (const e of p.journal) {
      assert.doesNotMatch(JSON.stringify(e), INTERDIT, 'ce que le service donne au journal');
      const ligne = JSON.parse(ligneDeJournalCourrielApp(e));
      assert.deepEqual(Object.keys(ligne).filter((k) => !CLES.includes(k)), []);
      assert.doesNotMatch(JSON.stringify(ligne), INTERDIT);
      assert.equal(ligne.evenement, 'courriel_app');
    }
    const parti = JSON.parse(ligneDeJournalCourrielApp(p.journal.find((e) => e.code === 'parti')));
    assert.deepEqual({ ...parti, dureeMs: 0 }, { severity: 'INFO', evenement: 'courriel_app', action: 'courriel_envoyer', usage: 'essai', statut: 'ok', code: 'parti', metier: 'aucun', dureeMs: 0, destinataires: 1, copies: 2,
      pieces_proposees: 0, pieces_ajoutees: 1, poids: PDF.length, acceptes: 2, refusees: 1, essais: 1 });
    assert.deepEqual(p.journal.map((e) => e.code).filter(Boolean), ['parti', 'boite_refusee', 'boite_refusee', 'texte_refuse', 'voie_refusee']);
    // La liste blanche elle-même : tout ce qui n'est pas un mot court sans signe ou un nombre est jeté, même glissé dans une clé permise.
    const piegee = JSON.parse(ligneDeJournalCourrielApp({ severity: 'ERROR', message: `refus pour ${BOITE}`, evenement: 'courriel_app', action: 'courriel_envoyer', usage: BOITE, code: 'Objet secret', statut: `${HOTE}`,
      destinataires: [BOITE], copies: BOITE, poids: 12.4, objet: OBJET, texte: MESSAGE, a: [BOITE], nom: 'devis.pdf', erreur: new Error(MOT_DE_PASSE), hote: HOTE }));
    assert.deepEqual(piegee, { severity: 'ERROR', evenement: 'courriel_app', action: 'courriel_envoyer', poids: 12 });
    assert.equal(JSON.parse(ligneDeJournalCourrielApp({ message: MESSAGE_ALERTE_BOITE })).message, MESSAGE_ALERTE_BOITE);
    assert.equal(ligneDeJournalCourrielApp(undefined), '{"severity":"INFO"}');
  });

  test('24 tresorerie-courriel-envoi.js reste le SEUL fichier de functions/src qui cite la bibliothèque d’envoi ; un seul sendMail ; le service reçoit l’envoi par injection', () => {
    const fichiers = readdirSync(new URL('functions/src', RACINE), { recursive: true }).map(String).filter((f) => /\.(js|mjs|cjs|json)$/.test(f) && !f.includes('node_modules'));
    assert.ok(fichiers.includes('base/courriel-app.js') && fichiers.length > 100);
    assert.deepEqual(fichiers.filter((f) => /\bsendMail\b|nodemailer/i.test(lire(`functions/src/${f}`))), ['base/tresorerie-courriel-envoi.js']);
    assert.deepEqual(fichiers.filter((f) => /smtp(?:\.|:)/i.test(lire(`functions/src/${f}`))), ['base/tresorerie-courriel-envoi.js'].filter((f) => /smtp(?:\.|:)/i.test(lire(`functions/src/${f}`))));
    const envoi = lire('functions/src/base/tresorerie-courriel-envoi.js');
    assert.equal((envoi.match(/\bsendMail\b/g) ?? []).length, 1);
    assert.equal([...envoi.matchAll(/sendMail\(\{([\s\S]*?)\}\);/g)].length, 1);
    assert.ok(!/\bbcc\b|replyTo/i.test(envoi));
    assert.match(envoi, /import\('nodemailer'\)/);
    // Seul index.js charge le fichier d'envoi (à l'exécution) ; le service de l'écran n'en importe que des constantes et le lecteur du réglage.
    const importeurs = fichiers.filter((f) => lire(`functions/src/${f}`).includes("import('./base/tresorerie-courriel-envoi.js')"));
    assert.deepEqual(importeurs, ['index.js']);
    const service = lire('functions/src/base/courriel-app.js');
    assert.match(service, /import \{ lireReglageEnvoi, typeDeBoite, CODES_ENVOI, PREFIXE_ID_APP \} from '\.\/tresorerie-courriel-envoi\.js';/);
    assert.ok(!/import[^;]*envoyerCourriel|createTransport|await import\(/.test(service), 'le service n’importe pas la fonction d’envoi : elle lui est donnée');
    assert.ok(!/process\.env|console\./.test(service), 'aucune variable d’environnement, aucune écriture hors du journal injecté');
  });

  describe('25 le Courrier', () => {
    const ID = `<${PREFIXE_ID_APP}0b9d4c1e-5a2f-4e3b-9c8d-7f6e5d4c3b2a-espaceessai@entreprise-exemple.test>`;
    const entetes = (extra) => `From: ${extra.from ?? 'fournisseur@exemple.test'}\r\nTo: ${BOITE}\r\nDate: Mon, 28 Dec 2026 08:00:00 +0100\r\nSubject: ${extra.objet}\r\nMessage-ID: ${extra.id ?? '<autre@exemple.test>'}\r\n${extra.plus ?? ''}Content-Type: ${extra.type ?? 'text/plain; charset=utf-8'}\r\n\r\n${extra.corps ?? 'Bonjour'}\r\n`;
    const relever = (src) => traduire(Buffer.from(src), { uid: 1, uidvalidity: 1, recuLe: new Date('2026-12-28T08:00:00Z'), adresseBoite: BOITE });
    test('25 le Courrier écarte un message dont l’identifiant commence par `courriel-app-` (notre copie, avec ses factures jointes)', async () => {
      assert.equal((await relever(entetes({ objet: 'Hausse de prix : demande d’avoir de 116,00 € HT', id: ID, from: BOITE }))).aEcarter, true);
      assert.equal(estCopieEnvoiApp({ messageId: ID }), true);
      assert.equal(estCopieEnvoiApp({ messageId: `  ${ID}`, tropLourd: true }), true, 'même trop lourd : l’identifiant suffit');
      assert.deepEqual([...PREFIXES_ID_COPIES_ECARTEES], [PREFIXE_ID_APP]);
    });
    test('25 le Courrier LIT une réponse qui le cite (In-Reply-To, References, objet « RE: », message recopié dans le corps) : elle peut porter un avoir', async () => {
      const reponse = entetes({ objet: 'RE: Hausse de prix : demande d’avoir de 116,00 € HT', plus: `In-Reply-To: ${ID}\r\nReferences: ${ID}\r\n`, corps: `Voici l'avoir.\r\n\r\n> Message-ID: ${ID}\r\n> Bonjour,` });
      assert.equal((await relever(reponse)).aEcarter, false);
      assert.equal(estCopieEnvoiApp({ source: Buffer.from(reponse), tropLourd: false, messageId: '<autre@exemple.test>' }), false);
      assert.equal(estCourrielTresorerie({ source: Buffer.from(reponse), tropLourd: false, messageId: '<autre@exemple.test>', inReplyTo: ID, references: [ID], objet: 'RE: Hausse de prix' }), false);
      assert.equal((await relever(entetes({ objet: 'Facture 123', corps: 'Voici ma facture' }))).aEcarter, false);
    });
    test('25 le Courrier écarte l’avis de non-remise qui embarque notre e-mail (source brute), mais pas un avis qui n’a rien à voir', async () => {
      const original = `Message-ID: ${ID}\r\nSubject: Hausse de prix\r\nContent-Type: application/pdf; name="FA-2026-0031.pdf"`;
      for (const sur of [{ from: 'MAILER-DAEMON@exemple.test' }, { from: 'Mail Delivery System <postmaster@exemple.test>' }, { type: 'multipart/report; report-type=delivery-status; boundary="b"' }, { plus: 'Auto-Submitted: auto-replied\r\n' }, { plus: 'Return-Path: <>\r\n' }, { plus: 'X-Failed-Recipients: inconnu@exemple.test\r\n' }]) {
        assert.equal((await relever(entetes({ objet: 'Undelivered Mail Returned to Sender', corps: `Le message n'a pas pu être remis.\r\n\r\n${original}`, ...sur }))).aEcarter, true, JSON.stringify(sur));
      }
      assert.equal((await relever(entetes({ objet: 'Undelivered Mail Returned to Sender', from: 'MAILER-DAEMON@exemple.test', corps: 'Le message n\'a pas pu être remis.\r\n\r\nMessage-ID: <autre-chose@exemple.test>' }))).aEcarter, false);
      const avis = entetes({ objet: 'Undelivered', from: 'MAILER-DAEMON@exemple.test', corps: original });
      assert.equal(estCopieEnvoiApp({ source: Buffer.from(avis), tropLourd: true, messageId: '<x@exemple.test>' }), false, 'trop lourd : la source brute n’est pas lue, seul l’identifiant compte');
    });
    test('25 c’est une liste À PART : la liste des robots (qui écarte aussi les réponses) ne change pas, et les deux listes ne se recouvrent pas', () => {
      assert.deepEqual([...PREFIXES_ID_ECARTES], [PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES]);
      assert.ok(!PREFIXES_ID_ECARTES.includes(PREFIXE_ID_APP) && Object.isFrozen(PREFIXES_ID_COPIES_ECARTEES));
      const source = lire('functions/src/base/courrier-releve.js');
      assert.match(source, /\|\| estCopieEnvoiApp\(\{ source, tropLourd, messageId: m\.messageId \}\)/);
      const fonction = source.slice(source.indexOf('export function estCopieEnvoiApp'), source.indexOf('export const OBJET_ABANDON'));
      assert.ok(!/inReplyTo|references|objet/.test(fonction), 'ni « en réponse à », ni « références », ni l’objet');
    });
  });
});

describe('E3 pas de double envoi', () => {
  test('un numéro de demande rejoué : aucun second envoi ; « parti » rend `deja_parti` avec l’heure du premier', async () => {
    const p = monter();
    const demande = DEMANDE();
    const premier = await p.service.executer(NAV(), { action: 'courriel_envoyer', ...demande });
    assert.equal(premier.etat, 'parti');
    assert.match(premier.parti_le, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    for (const rejoue of [demande, { ...demande, a: ['quelqu-un-d-autre@exemple.test'], objet: 'Autre objet' }, { ...demande, demande_id: demande.demande_id.toUpperCase() }]) {
      assert.deepEqual(await p.service.executer(NAV(), { action: 'courriel_envoyer', ...rejoue }), { etat: 'deja_parti', parti_le: premier.parti_le });
    }
    assert.deepEqual([p.bib.appels.length, p.base.envois().length], [1, 1]);
  });
  test('un numéro rejoué pendant que le premier est en cours ou incertain : `incertain`, aucun envoi ; après un échec noté : le même refus, aucun envoi', async () => {
    const incertain = monter({ scenario: [{ erreur: erreurBib('ETIMEDOUT', 'DATA') }, {}] });
    const d1 = DEMANDE();
    assert.deepEqual(await incertain.service.executer(NAV(), { action: 'courriel_envoyer', ...d1 }), { etat: 'incertain' });
    assert.deepEqual(await incertain.service.executer(NAV(), { action: 'courriel_envoyer', ...d1 }), { etat: 'incertain' });
    assert.equal(incertain.bib.appels.length, 1);
    const echec = monter({ scenario: [{ erreur: erreurBib('EAUTH', 'AUTH') }, {}] });
    const d2 = DEMANDE();
    await code(echec.service.executer(NAV(), { action: 'courriel_envoyer', ...d2 }), 'boite_refusee');
    await code(echec.service.executer(NAV(), { action: 'courriel_envoyer', ...d2 }), 'boite_refusee');
    assert.equal(echec.bib.appels.length, 1);
    // Après ce refus certain, l'écran prend un nouveau numéro : l'e-mail part.
    assert.equal((await echec.envoyer()).etat, 'parti');
  });
  test('`a_confirmer` : même usage, même sujet, mêmes destinataires dans les 10 minutes : rien n’est envoyé ni réservé ; « Renvoyer quand même » (`renvoyer: true`, nouveau numéro) repart', async () => {
    let t = Date.parse('2026-12-28T09:00:00Z');
    const p = monter({ maintenant: () => t });
    assert.equal((await p.envoyer()).etat, 'parti');
    t += 3 * 60_000;
    assert.deepEqual(await p.envoyer({ a: ['COMMERCIAL@exemple.test'] }), { etat: 'a_confirmer', minutes: 3 });
    assert.deepEqual([p.bib.appels.length, p.base.envois().length], [1, 1]);
    assert.equal((await p.envoyer({ renvoyer: true })).etat, 'parti');
    assert.deepEqual([p.bib.appels.length, p.base.envois().length, p.base.envois()[1].renvoi], [2, 2, true]);
    // D'autres destinataires : pas de question.
    assert.equal((await p.envoyer({ a: ['autre@exemple.test'] })).etat, 'parti');
  });
  test('« même sujet » : l’usage range la cible dans un ordre stable (la base la compare telle quelle)', async () => {
    const p = monter({ usages: usageGeste(null) });
    await p.envoyer({ usage: 'essai_geste', cible: { sujets: ['b', 'a', 'c'] } });
    assert.equal(p.base.envois()[0].cible, '{"sujets":["a","b","c"]}');
    assert.equal((await p.envoyer({ usage: 'essai_geste', cible: { sujets: ['c', 'b', 'a'] } })).etat, 'a_confirmer');
    assert.equal((await p.envoyer({ usage: 'essai_geste', cible: { sujets: ['a'] } })).etat, 'parti');
  });
});

describe('E3 l’ordre d’un envoi : réservation, pièces, envoi, issue et geste métier', () => {
  test('envoi simple : UNE réservation avant l’envoi, UNE issue « parti » après, dans deux transactions ; rien d’autre n’est écrit', async () => {
    const ordre = [];
    const base = fausseBase();
    const bib = fausseBib([], () => { ordre.push('envoi'); });
    const p = monter({ base, bib });
    const r = await p.envoyer();
    assert.deepEqual(Object.keys(r), ['etat', 'parti_le', 'refusees', 'metier']);
    assert.deepEqual([r.etat, r.refusees, r.metier], ['parti', [], 'aucun']);
    const utiles = base.requetes.map((s) => (/courriel_reserver/.test(s) ? 'reserver' : /courriel_noter_issue/.test(s) ? 'issue' : /^(begin|commit|rollback)/.test(s) ? s : null)).filter(Boolean);
    assert.deepEqual(utiles, ['begin', 'reserver', 'commit', 'begin', 'issue', 'commit']);
    assert.equal(base.requetes.indexOf('commit') < base.requetes.findIndex((s) => /courriel_noter_issue/.test(s)), true);
    assert.deepEqual(ordre, ['envoi']);
    const e = base.envois()[0];
    assert.deepEqual([e.usage, e.cible, e.destinataires, e.copies, e.factures, e.nbProposees, e.nbAjoutees, e.renvoi], ['essai', '{}', ['commercial@exemple.test'], [BOITE], [], 0, 0, false]);
    assert.deepEqual([e.issue.issue, e.issue.code, e.issue.parti_le, e.issue.nb_refusees, e.issue.geste_joue, e.issue.reference], ['parti', null, r.parti_le, 0, false, null]);
    // La trace ne porte ni objet, ni texte, ni nom de pièce.
    assert.doesNotMatch(JSON.stringify(e), /Essai d|Bonjour/);
  });
  test('parti, sauf pour une adresse : `refusees` rend les adresses refusées par le serveur d’envoi (jamais journalisées), leur nombre est noté', async () => {
    const p = monter({ scenario: [{ rejected: ['inconnu@exemple.test'] }] });
    const r = await p.envoyer({ a: ['commercial@exemple.test', 'inconnu@exemple.test'] });
    assert.deepEqual([r.etat, r.refusees], ['parti', ['inconnu@exemple.test']]);
    assert.equal(p.base.envois()[0].issue.nb_refusees, 1);
    assert.doesNotMatch(JSON.stringify(p.journal), /inconnu/);
  });
  test('geste métier joué dans la transaction 2 avec l’issue : `metier: fait`, la référence rendue est notée', async () => {
    const appels = [];
    const p = monter({ usages: usageGeste(async (cx, contexte) => { appels.push(contexte); await cx.interroger('select 1 /* geste */'); return REFERENCE; }) });
    const r = await p.envoyer({ usage: 'essai_geste', cible: { sujets: ['s2', 's1'] } }, NAV(AUTRE));
    assert.deepEqual([r.etat, r.metier], ['parti', 'fait']);
    assert.deepEqual(appels.map((c) => [c.cible, c.qui, c.envoiId, c.partiLe]), [[{ sujets: ['s1', 's2'] }, AUTRE, p.base.envois()[0].id, r.parti_le]]);
    assert.deepEqual([p.base.envois()[0].issue.geste_joue, p.base.envois()[0].issue.reference], [true, REFERENCE]);
    const fin = p.base.requetes.slice(p.base.requetes.lastIndexOf('begin'));
    assert.deepEqual(fin.filter((s) => /geste|noter_issue|commit/.test(s)).map((s) => (/geste/.test(s) ? 'geste' : /noter_issue/.test(s) ? 'issue' : s)), ['geste', 'issue', 'commit'], 'le geste et l’issue dans la MÊME transaction');
  });
  test('geste métier refusé : la transaction 2 est annulée, la transaction 3 écrit « parti, geste non joué » ; l’écran reçoit `parti` et `metier: refuse` ; aucun second envoi', async () => {
    const p = monter({ usages: usageGeste(async (cx) => { await cx.interroger('select 1 /* geste */'); throw Object.assign(new Error('refus du métier'), { code: 'P0001', detail: 'etat_change' }); }) });
    const r = await p.envoyer({ usage: 'essai_geste' });
    assert.deepEqual([r.etat, r.metier, r.refusees], ['parti', 'refuse', []]);
    assert.equal(p.bib.appels.length, 1);
    assert.deepEqual([p.base.envois()[0].issue.issue, p.base.envois()[0].issue.geste_joue, p.base.envois()[0].issue.reference, p.base.envois()[0].issue.parti_le], ['parti', false, null, r.parti_le]);
    assert.ok(p.base.requetes.includes('rollback'));
    assert.equal(JSON.parse(ligneDeJournalCourrielApp(p.journal.at(-1))).metier, 'refuse');
    // Le même numéro rejoué : déjà parti.
  });
  test('l’issue ne peut pas s’écrire alors que l’e-mail est parti : l’écran reçoit quand même `parti` (jamais un second envoi), une ligne d’alerte au message fixe', async () => {
    const panne = () => { throw Object.assign(new Error('connexion perdue'), { code: '08006' }); };
    const sans = monter({ surIssue: panne });
    assert.deepEqual([(await sans.envoyer()).etat, sans.bib.appels.length, sans.base.envois()[0].issue], ['parti', 1, null]);
    assert.ok(sans.journal.some((e) => e.severity === 'ERROR' && e.code === 'parti_non_note'));
    // Une panne passagère (la première écriture seulement) : l'issue « parti » est réécrite dans une nouvelle transaction, sans alerte ni second envoi.
    let pannes = 1;
    const passagere = monter({ surIssue: () => { if (pannes > 0) { pannes -= 1; panne(); } } });
    assert.deepEqual([(await passagere.envoyer()).metier, passagere.bib.appels.length, passagere.base.envois()[0].issue.issue], ['aucun', 1, 'parti']);
    assert.ok(!passagere.journal.some((e) => e.severity === 'ERROR'));
    const avec = monter({ surIssue: panne, usages: usageGeste(async () => REFERENCE) });
    const r = await avec.envoyer({ usage: 'essai_geste' });
    assert.deepEqual([r.etat, r.metier, avec.bib.appels.length], ['parti', 'refuse', 1]);
    assert.ok(avec.journal.some((e) => e.severity === 'ERROR' && e.code === 'parti_non_note'));
  });
  test('pièces proposées : contrôlées par l’usage dans la transaction 1, lues par le serveur dans la réserve (jamais un chemin de la demande), poids total recompté', async () => {
    const [f1, f2] = Object.keys(FACTURES);
    const lus = [];
    const stockage = { lire: async (bucket, chemin) => { lus.push([bucket, chemin]); return { contenu: PDF }; } };
    const p = monter({ usages: usagePieces(), stockage });
    const r = await p.envoyer({ usage: 'essai_pieces', pieces_proposees: [f2, f1.toUpperCase()] });
    assert.equal(r.etat, 'parti');
    assert.deepEqual(lus, [['reserve-essai', 'factures/espace-essai/f2.pdf'], ['reserve-essai', 'factures/espace-essai/f1.pdf']]);
    assert.deepEqual(p.bib.appels[0].m.attachments.map((x) => x.filename), ['FA-2026-0088 du 03-07-26.pdf', 'FA-2026-0031 du 12-03-26.pdf']);
    const e = p.base.envois()[0];
    assert.deepEqual([e.factures, e.nbProposees, e.poids, e.issue.poids], [[f2, f1], 2, null, 2 * PDF.length]);
    // Une pièce que l'usage ne permet pas : la réservation est ANNULÉE (rien n'est écrit), rien n'est lu ni envoyé.
    const refus = monter({ usages: usagePieces(), stockage });
    await code(refus.envoyer({ usage: 'essai_pieces', pieces_proposees: [f1, randomUUID()] }), 'piece_refusee');
    assert.deepEqual([refus.base.envois().length, refus.bib.appels.length, lus.length], [0, 0, 2]);
    await code(refus.envoyer({ usage: 'essai_pieces', pieces_proposees: [f1, f1] }), 'piece_refusee');
    await code(refus.envoyer({ usage: 'essai_pieces', pieces_proposees: ['../../secret'] }), 'piece_refusee');
    await code(refus.envoyer({ usage: 'essai_pieces', pieces_proposees: [f1], pieces_ajoutees: [piece('a.pdf', PDF)] }), 'piece_refusee');   // cet usage ne permet pas d'ajouter un fichier
    // Un usage qui rend autre chose que ce qui est demandé (ordre, nombre, chemin vide) est refusé.
    const tricheur = { essai_pieces: { ...usagePieces().essai_pieces, controler: async () => ({ pieces: [{ id: f2, nom: 'x.pdf', chemin: 'ailleurs.pdf' }] }) } };
    await code(monter({ usages: tricheur, stockage }).envoyer({ usage: 'essai_pieces', pieces_proposees: [f1] }), 'piece_refusee');
  });
  test('pièces proposées : fichier absent → `piece_refusee` ; plus de 10 Mo une fois lues → `trop_lourd` ; réserve en panne → `autre` ; à chaque fois l’échec est noté et rien ne part', async () => {
    const [f1, f2] = Object.keys(FACTURES);
    const cas = [
      [{ lire: async () => null }, 'piece_refusee'],
      [{ lire: async () => ({ contenu: Buffer.alloc(0) }) }, 'piece_refusee'],
      [{ lire: async () => ({ contenu: Buffer.alloc(POIDS_MAX / 2 + 1, 1) }) }, 'trop_lourd'],
      [{ lire: async () => { throw Object.assign(new Error('refus'), { code: 403 }); } }, 'autre'],
    ];
    for (const [stockage, attendu] of cas) {
      const p = monter({ usages: usagePieces(), stockage });
      await code(p.envoyer({ usage: 'essai_pieces', pieces_proposees: [f1, f2] }), attendu);
      assert.deepEqual([p.bib.appels.length, p.base.envois().length, p.base.envois()[0].issue.issue, p.base.envois()[0].issue.code], [0, 1, 'echec', attendu], attendu);
    }
  });
});

describe('E3 durée bornée (la porte coupe à 120 s)', () => {
  test('les durées : l’envoi finit 30 s avant la coupure de la porte ; les délais d’un essai sont donnés au fichier d’envoi, plus courts que ceux des robots', async () => {
    assert.equal(LIMITE_PORTE_MS, 120_000);
    const index = lire('functions/src/index.js');
    const porte = index.slice(index.indexOf('export const basePorte = onRequest('), index.indexOf('avecOrigineProductionHttp(creerGestionnaireBasePorte({'));
    assert.match(porte, /timeoutSeconds: 120,/, 'la coupure de la porte : si elle change, LIMITE_PORTE_MS change avec elle');
    assert.match(porte, /memory: '1GiB',/, 'la porte qui envoie : de la place pour plusieurs envois de 10 Mo en même temps');
    assert.ok(BUDGET_ENVOI_MS <= LIMITE_PORTE_MS - 30_000 && RESTE_MIN_ESSAI_MS >= 10_000);
    assert.ok(DELAIS_ESSAI.connexion + DELAIS_ESSAI.accueil + DELAIS_ESSAI.inactivite < BUDGET_ENVOI_MS);
    for (const k of ['connexion', 'accueil', 'inactivite']) assert.ok(DELAIS_ESSAI[k] < DELAIS_ENVOI[k] || DELAIS_ESSAI[k] === DELAIS_ENVOI[k]);
    const p = monter();
    await p.envoyer();
    const { o } = p.bib.appels[0];
    assert.deepEqual([o.connectionTimeout, o.greetingTimeout, o.socketTimeout], [10_000, 10_000, 30_000]);
    assert.deepEqual([o.host, o.port, o.secure], [HOTE, 465, true]);
  });
  test('durée dépassée pendant l’envoi : AUCUNE issue écrite, réponse { etat: incertain }, aucun nouvel essai', async () => {
    const attentes = [];
    const p = monter({ scenario: [{ jamais: true }, {}], attendre: async (ms) => { attentes.push(ms); } });
    assert.deepEqual(await p.envoyer(), { etat: 'incertain' });
    assert.deepEqual([p.bib.appels.length, p.base.envois().length, p.base.envois()[0].issue], [1, 1, null]);
    assert.ok(attentes.length === 1 && attentes[0] > RESTE_MIN_ESSAI_MS && attentes[0] <= BUDGET_ENVOI_MS, 'l’envoi est borné par ce qu’il reste du budget');
    assert.equal(p.journal.at(-1).code, 'incertain');
  });
  test('21 avec la VRAIE bibliothèque et un faux serveur local : coupure ou silence après le contenu = « incertain », UNE seule connexion, aucune issue écrite', async () => {
    for (const mode of ['coupure_apres_contenu', 'silence_apres_contenu']) {
      const serveur = await fauxSmtp(mode);
      try {
        const p = monter({ bib: versFauxSmtp(serveur.port) });
        assert.deepEqual(await p.envoyer(), { etat: 'incertain' }, mode);
        assert.deepEqual([serveur.vu.connexions, serveur.vu.complets, p.base.envois()[0].issue], [1, 1, null], mode);
      } finally { await serveur.fermer(); }
    }
  });
  test('le nouvel essai n’a lieu que s’il reste du temps : sinon refus certain `boite_injoignable` après UN essai (rien n’est parti)', async () => {
    let t = Date.parse('2026-12-28T09:00:00Z');
    const bib = fausseBib([{ erreur: erreurBib('ECONNREFUSED', 'CONN') }, {}], () => { t += BUDGET_ENVOI_MS - RESTE_MIN_ESSAI_MS + 1; });
    const p = monter({ bib, maintenant: () => t });
    await code(p.envoyer(), 'boite_injoignable');
    assert.deepEqual([bib.appels.length, p.base.envois()[0].issue.code], [1, 'boite_injoignable']);
    // Tout le budget est déjà passé avant le premier essai (pièces longues à lire) : rien ne part, refus certain.
    let u = Date.parse('2026-12-28T09:00:00Z');
    const [f1] = Object.keys(FACTURES);
    const lent = monter({ usages: usagePieces(), maintenant: () => u, stockage: { lire: async () => { u += BUDGET_ENVOI_MS; return { contenu: PDF }; } } });
    await code(lent.envoyer({ usage: 'essai_pieces', pieces_proposees: [f1] }), 'autre');
    assert.deepEqual([lent.bib.appels.length, lent.base.envois()[0].issue.code], [0, 'autre']);
  });
});

describe('E3 une seule règle d’adresse : écran, serveur, base', () => {
  const BONNES = ['commercial@exemple.test', 'Prenom.Nom+achats@sous.domaine-exemple.test', "o'brien@exemple.test", 'a_b%c@exemple-1.test', 'A@B.FR', `${'a'.repeat(241)}@exemple.test`];
  const MAUVAISES = ['', ' ', 'sans-arobase', 'a@exemple', 'a@@exemple.test', 'a@exemple..test', 'a b@exemple.test', ' a@exemple.test', 'a@exemple.test ', 'a@exemple.test\n', 'a@exemple.test\r\nBcc: x@exemple.test',
    'Nom <a@exemple.test>', '<a@exemple.test>', 'a@exemple.test,b@exemple.test', 'a@exemple.test;b@exemple.test', '"a"@exemple.test', 'a(b)@exemple.test', 'é@exemple.test', 'a@éxemple.test', 'a@exemple.t', 'a@exemple.t3st',
    `${'a'.repeat(243)}@exemple.test`, 'a@-.test\u0000', null, undefined, 12, ['a@exemple.test']];
  test('le serveur applique la règle de la base (`est_email`, migration 009) et 254 caractères au plus', () => {
    const sql = lire('outils/base/migrations/009_listes_fermees.sql');
    const m = /function public\.est_email\(p text\)[\s\S]*?p ~\* '((?:[^']|'')+)'/.exec(sql);
    assert.ok(m, 'la règle de la base se lit dans la migration 009');
    const regleBase = new RegExp(m[1].replaceAll("''", "'"), 'i');
    const base = (a) => typeof a === 'string' && a.length <= 254 && regleBase.test(a);
    for (const a of [...BONNES, ...MAUVAISES]) assert.equal(adresseValide(a), base(a), `serveur et base d’accord sur ${JSON.stringify(a)}`);
    for (const a of BONNES) assert.equal(adresseValide(a), true, a);
    for (const a of MAUVAISES) assert.equal(adresseValide(a), false, JSON.stringify(a));
    assert.equal(MAX_LONGUEUR_ADRESSE, 254);
    assert.match(lire('outils/base/migrations/231_courriels_envois.sql'), /char_length\(a\) > 254 or not public\.est_email\(a\)/);
    assert.deepEqual([adresseNue(`Achats <${BOITE}>`), adresseNue(` ${BOITE} `), adresseNue('Achats <pas une adresse>'), adresseNue('Achats <a@b.test> <c@d.test>')], [BOITE, BOITE, null, 'c@d.test']);
  });
  // La brique d'écran (PR E1, js/os/email-logique.js) n'est pas encore dans cette branche : ce test s'ALLUME tout seul dès que le fichier existe (il n'est jamais désactivé à la main).
  const ecran = new URL('js/os/email-logique.js', RACINE);
  test('l’écran (js/os/email-logique.js) et le serveur ont la même règle d’adresse, les mêmes limites et le même nettoyage de nom', { skip: existsSync(ecran) ? false : 'js/os/email-logique.js arrive avec la PR E1 : le test s’allume dès que le fichier existe' }, async () => {
    const e = await import(ecran.href);
    for (const a of [...BONNES, ...MAUVAISES]) assert.equal(e.adresseValide(a), adresseValide(a), `écran et serveur d’accord sur ${JSON.stringify(a)}`);
    assert.deepEqual([e.MAX_ADRESSES, e.MAX_LONGUEUR_ADRESSE, e.MAX_OBJET, e.MAX_MESSAGE, e.MAX_PIECES, e.POIDS_MAX, e.MAX_NOM_PIECE, [...e.EXTENSIONS_PERMISES]],
      [MAX_ADRESSES, MAX_LONGUEUR_ADRESSE, MAX_OBJET, MAX_MESSAGE, MAX_PIECES, POIDS_MAX, MAX_NOM_PIECE, [...EXTENSIONS_PERMISES]]);
    for (const nom of ['devis.pdf', 'C:\\Dossier\\devis "final".PDF', '../../photo.JPG', `${'n'.repeat(150)}.png`, '  ', '..', 'sans-extension']) {
      assert.equal(e.nomPropre(nom), nomPropre(nom), nom);
      assert.equal(e.extension(nom), extension(nom), nom);
    }
    // Les refus que le serveur rend sont tous connus de l'écran, et la demande que l'écran fabrique passe les contrôles du serveur.
    assert.deepEqual([...e.CODES_DE_REFUS].sort(), [...CODES_REFUS_COURRIEL].sort());
    const demande = e.construireDemande({ usage: 'essai', cible: {}, demandeId: randomUUID(), etat: { a: ['commercial@exemple.test'], cc: [], copieAMoi: true, objet: OBJET, message: MESSAGE, proposees: [], ajoutees: [{ nom: 'devis.pdf', taille: PDF.length, contenu: PDF.toString('base64') }] } });
    assert.equal(controlerDemande(demande).ajoutees[0].contenu.length, PDF.length);
  });
  test('les limites du serveur sont celles de la spec (§ 4.4, § 9) ; `controlerDemande` rend une demande propre', () => {
    assert.deepEqual([MAX_ADRESSES, MAX_OBJET, MAX_MESSAGE, MAX_PIECES, POIDS_MAX, MAX_NOM_PIECE, [...EXTENSIONS_PERMISES]], [10, 200, 20000, 10, 10 * 1024 * 1024, 100, ['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'docx', 'csv', 'txt']]);
    const id = randomUUID();
    const d = controlerDemande(DEMANDE({ demande_id: id.toUpperCase(), a: ['a@exemple.test', 'A@exemple.test', 'b@exemple.test'], cc: ['B@exemple.test', 'c@exemple.test', 'c@exemple.test'] }));
    assert.deepEqual([d.demandeId, d.a, d.cc, d.copieAMoi, d.renvoyer, d.proposees, d.ajoutees, d.poidsAjoute], [id, ['a@exemple.test', 'b@exemple.test'], ['c@exemple.test'], true, false, [], [], 0]);
    for (const mauvaise of [null, [], 'x', 12]) assert.throws(() => controlerDemande(mauvaise), (e) => e.code === 'autre');
    assert.throws(() => controlerDemande(DEMANDE({ copie_a_moi: 'oui' })), (e) => e.code === 'autre');
    assert.throws(() => controlerDemande(DEMANDE({ cible: ['x'] })), (e) => e.code === 'usage_refuse');
  });
});
