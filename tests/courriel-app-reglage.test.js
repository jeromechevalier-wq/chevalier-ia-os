// Gabarit « fenêtre e-mail », PR E4 : régler la boîte d'envoi depuis les Réglages (actions `courriel_regler` et `courriel_debrancher` du service d'écran `courriel_`).
// Un test par critère 26 à 29 de la spec (§ 14), plus les cas du brief : essai envoyé à la boîte seule, débrancher, secret jamais rendu ni journalisé, droit d'écriture manquant.
// AUCUN e-mail ne part et AUCUNE connexion n'est ouverte : la bibliothèque d'envoi est FAUSSE (injectée), l'écrivain de secrets est FAUX, la base est une fausse base en mémoire.
// Exemples inventés : adresses en « .test », mot de passe inventé évident, aucun nom réel.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServiceCourrielApp, ligneDeJournalCourrielApp, nomSecretCourrielApp, adresseValide, ACTIONS_COURRIEL_APP, PLAFOND_JOUR, LIMITE_PORTE_MS, BUDGET_ENVOI_MS, RESTE_MIN_ESSAI_MS, DELAIS_ESSAI } from '../functions/src/base/courriel-app.js';
import {
  ACTIONS_REGLAGE_COURRIEL, CHAMPS_REGLAGE, CODES_REFUS_REGLAGE, ISSUES_ESSAI, MAX_MOT_DE_PASSE, OBJET_ESSAI, MESSAGE_ESSAI, BUDGET_VERIFICATION_MS, BUDGET_ECRITURE_MS,
  controlerReglage, refusReglage, texteBoiteBranchee, texteBoiteDebranchee, brancheLe,
} from '../functions/src/base/courriel-reglage.js';
import { envoyerCourriel, verifierBoite, serveursDeBoite, numeroDeServeur, lireReglageEnvoi, TYPES_BOITE, TYPES_BOITE_A_NUMERO, ErreurEnvoi, PREFIXE_ID_APP } from '../functions/src/base/tresorerie-courriel-envoi.js';
import { creerEcrivainSecrets, ErreurEcritureSecret } from '../functions/src/securite/ecrire-secret.js';

const RACINE = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, RACINE), 'utf8');
const TITULAIRE = 'titulaire@entreprise-exemple.test';
const AUTRE = 'collegue@entreprise-exemple.test';
const BOITE = 'achats@entreprise-exemple.test';
const MOT_DE_PASSE = 'faux-mot-de-passe-INVENTE-pour-les-essais';
const NOM_SECRET = 'ESPACEESSAI_COURRIEL_ENVOI_SMTP';
const HOTE_MX = ['smtp', 'mail', 'ovh', 'net'].join('.');
const HOTES_INTERDITS = /mail\.ovh\.net|ssl0\.ovh|\bpro\d+\.|\bex\d+\./;
const TEXTE_BIB = 'texte-de-la-bibliotheque-a-ne-jamais-recopier';
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const NAV = (email = TITULAIRE) => ({ voie: 'navigateur', email });
const REGLER = (sur = {}) => ({ action: 'courriel_regler', type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, ...sur });
const code = (promesse, attendu, statut) => assert.rejects(promesse, (e) => { assert.equal(e.code, attendu, `${e.code} : ${e.message}`); if (statut) assert.equal(e.statut, statut); return true; });
const erreurBib = (c, commande) => Object.assign(new Error(`535 ${HOTE_MX} ${MOT_DE_PASSE} ${TEXTE_BIB} pour ${BOITE}`), { code: c, command: commande, response: `535 ${TEXTE_BIB}` });

/**
 * La FAUSSE bibliothèque d'envoi : ne parle à personne. `verif[i]` (la i-ème vérification de connexion) et `envoi[i]` (le i-ème e-mail) : { erreur } | { jamais: true } | rien (accepté).
 * `fil` garde tout dans l'ordre : { quoi: 'verification' | 'envoi', o (les options de connexion), m (l'e-mail) }.
 */
function fausseBib({ verif = [], envoi = [] } = {}, fil = []) {
  let nv = 0;
  let ne = 0;
  return { fil, verifications: () => fil.filter((x) => x.quoi === 'verification'), envois: () => fil.filter((x) => x.quoi === 'envoi'),
    createTransport: (o) => ({
      verify: async () => { const s = verif[nv] ?? {}; nv += 1; fil.push({ quoi: 'verification', o }); if (s.erreur) throw s.erreur; if (s.jamais) return new Promise(() => {}); return true; },
      sendMail: async (m) => { const s = envoi[ne] ?? {}; ne += 1; fil.push({ quoi: 'envoi', o, m }); if (s.erreur) throw s.erreur; if (s.jamais) return new Promise(() => {}); return { accepted: [...m.to, ...(m.cc ?? [])].map((x) => x.address), rejected: [] }; },
      close() {},
    }) };
}

/** Une FAUSSE base en mémoire : les trois fonctions de la migration 231 (réserver, noter l'issue, lire l'état), avec de vraies transactions (un rollback défait tout). */
function fausseBase({ plafond = null, pasInstallee = false } = {}) {
  let etat = { envois: [] };
  let sauvegarde = null;
  let ouvertures = 0;
  const requetes = [];
  const refus = (detail) => Object.assign(new Error(`E-mail : ${detail}`), { code: 'P0001', detail });
  const compte = () => etat.envois.filter((e) => e.issue?.issue !== 'echec').length;
  async function interroger(sql, v = []) {
    requetes.push(sql);
    if (/^begin/.test(sql)) { sauvegarde = structuredClone(etat); return { rows: [] }; }
    if (sql === 'rollback') { etat = sauvegarde ?? etat; return { rows: [] }; }
    if (!sql.includes('public.courriel_')) return { rows: [] };
    if (pasInstallee) throw Object.assign(new Error('function does not exist'), { code: '42883' });
    const max = plafond ?? v.at(-1);
    if (sql.includes('courriel_lire_etat')) return { rows: [{ r: { plafond: max, compte: compte(), restant: Math.max(0, max - compte()) } }] };
    if (sql.includes('courriel_reserver')) {
      const [demande, usage, cible, destinataires, copies, , , , , renvoi] = v;
      if (usage !== 'essai') throw refus('usage_refuse');
      if (compte() >= max) throw refus('plafond');
      const e = { id: randomUUID(), demande, usage, cible, destinataires, copies, renvoi, issue: null };
      etat.envois.push(e);
      return { rows: [{ r: { resultat: 'reserve', envoi_id: e.id, etat: 'en_cours', restant: max - compte() } }] };
    }
    if (sql.includes('courriel_noter_issue')) {
      const [envoi, issue, codeIssue] = v;
      const e = etat.envois.find((x) => x.id === envoi);
      if (!e) throw refus('envoi_introuvable');
      e.issue = { issue, code: codeIssue };
      return { rows: [{ r: { envoi_id: e.id, etat: issue } }] };
    }
    return { rows: [] };
  }
  return { ouvrir: async () => { ouvertures += 1; return { interroger, liberer() {} }; }, ouvertures: () => ouvertures, requetes, envois: () => etat.envois };
}

/**
 * Le service, avec tout en faux. Le FAUX coffre (`coffre`) est partagé par le faux lecteur et le faux écrivain de secrets : ce que « Tester et enregistrer » range, `courriel_etat` le relit.
 * `o` : verif, envoi (scénarios de la fausse bibliothèque), ecrire (remplace le faux écrivain), sansEcrivain, titulaires (fonction), comptes, plafond, pasInstallee, attendre, maintenant, secret (valeur de départ).
 */
function monter(o = {}) {
  const fil = [];
  const base = fausseBase(o);
  const bib = fausseBib(o, fil);
  const journal = [];
  const coffre = new Map(o.secret ? [[NOM_SECRET, o.secret]] : []);
  const lus = { config: 0, secrets: [], titulaires: 0 };
  const ecritures = [];
  const ecrireFaux = async (nom, texte) => { fil.push({ quoi: 'ecriture', nom }); ecritures.push({ nom, texte }); coffre.set(nom, texte); };
  const service = creerServiceCourrielApp({
    lireConfiguration: async () => { lus.config += 1; return CONFIG; },
    ouvrirConnexion: base.ouvrir,
    lireSecret: async (nom) => { lus.secrets.push(nom); if (!coffre.has(nom)) throw Object.assign(new Error('absent'), { code: 5 }); return coffre.get(nom); },
    ecrireSecret: o.sansEcrivain ? undefined : (o.ecrire ? async (nom, texte) => { fil.push({ quoi: 'ecriture', nom }); return o.ecrire(nom, texte); } : ecrireFaux),
    estCompteAutorise: async (e) => (o.comptes ?? [TITULAIRE, AUTRE]).includes(e),
    outilsUsages: o.sansTitulaires ? {} : { estTitulaire: o.titulaires ?? (async (e) => { lus.titulaires += 1; return e === TITULAIRE; }) },
    envoyer: (args) => envoyerCourriel({ ...args, nodemailer: bib }),
    verifier: (args) => verifierBoite({ ...args, nodemailer: bib }),
    maintenant: o.maintenant,
    attendre: o.attendre,
    journal: (e) => journal.push(e),
  });
  const regler = (sur = {}, qui = NAV()) => service.executer(qui, REGLER(sur));
  const etat = (qui = NAV(), corps = { reglage: true }) => service.executer(qui, { action: 'courriel_etat', ...corps });
  const debrancher = (qui = NAV()) => service.executer(qui, { action: 'courriel_debrancher' });
  /** Tout ce qui est sorti du service : les lignes de journal (brutes et telles qu'écrites) ; les réponses et les refus sont ajoutés par l'appelant. */
  const sorties = (...autres) => JSON.stringify([journal, journal.map((e) => ligneDeJournalCourrielApp(e)), ...autres]);
  return { service, base, bib, fil, journal, coffre, lus, ecritures, regler, etat, debrancher, sorties };
}
/** Un refus, tel qu'il part à l'écran : tout ce que l'erreur porte (message, code, statut, pile, cause…). */
const refusEntier = async (promesse) => { const e = await promesse.then(() => assert.fail('devait être refusé'), (x) => x); return { message: e.message, code: e.code, statut: e.statut, pile: String(e.stack), cause: String(e.cause ?? ''), brut: JSON.stringify(e, Object.getOwnPropertyNames(e)) }; };
const reponseHttp = () => ({ statut: null, entetes: {}, corps: undefined, status(x) { this.statut = x; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); } });

describe('E4 le service : quatre actions, liste fermée, forme de la demande', () => {
  test('le service garde son préfixe `courriel_`, écran seulement ; il sert maintenant QUATRE actions, liste gelée ; aucune ne se fait en essai à blanc', async () => {
    const { service } = monter();
    assert.deepEqual([service.prefixe, service.ecranSeulement, [...service.actions]], ['courriel_', true, ['courriel_etat', 'courriel_envoyer', 'courriel_regler', 'courriel_debrancher', 'courriel_suivi']]);
    assert.deepEqual([...ACTIONS_REGLAGE_COURRIEL], ['courriel_regler', 'courriel_debrancher']);
    assert.ok(Object.isFrozen(ACTIONS_COURRIEL_APP) && Object.isFrozen(ACTIONS_REGLAGE_COURRIEL) && Object.isFrozen(CODES_REFUS_REGLAGE) && Object.isFrozen(CHAMPS_REGLAGE) && Object.isFrozen(TYPES_BOITE));
    assert.equal(service.actionsABlanc, undefined);
    for (const action of ACTIONS_REGLAGE_COURRIEL) await code(monter().service.executer({ ...NAV(), aBlanc: true }, { ...REGLER(), action }), 'essai_a_blanc_impossible');
    await code(monter().service.executer(NAV(), { action: 'courriel_lire_secret' }), 'action_inconnue', 404);
  });
  test('les refus du réglage : liste fermée, phrases fixes ; « pas possible » dit exactement « Pas possible pour l’instant. » et rien d’autre', () => {
    assert.deepEqual([...CODES_REFUS_REGLAGE], ['reglage_refuse', 'boite_refusee', 'boite_injoignable', 'pas_installe', 'pas_possible']);
    assert.deepEqual([refusReglage('pas_possible').message, refusReglage('pas_possible').statut, refusReglage('pas_possible').code], ['Pas possible pour l’instant.', 409, 'pas_possible']);
    assert.deepEqual([refusReglage('reglage_refuse').statut, refusReglage('boite_refusee').statut, refusReglage('boite_injoignable').statut], [400, 409, 409]);
    assert.equal(refusReglage('n’importe quoi').code, 'pas_possible', 'un code inconnu ne sort jamais');
    for (const c of CODES_REFUS_REGLAGE) assert.doesNotMatch(refusReglage(c).message, /\.net|:\d|@|secret|mot de passe refusé par/i, c);
    assert.deepEqual([...ISSUES_ESSAI], ['parti', 'plafond', 'echec', 'incertain']);
  });
  test('forme de la demande : type de la liste, numéro seulement là où il en faut un, adresse à la règle unique, mot de passe borné ; le mot de passe n’est ni rogné ni changé', () => {
    const bon = (d) => controlerReglage({ action: 'courriel_regler', ...d }, { adresseValide });
    assert.deepEqual(bon({ type: 'ovh_mxplan', adresse: ` ${BOITE} `, mot_de_passe: '  avec espaces  ' }), { type: 'ovh_mxplan', numero: null, adresse: BOITE, motDePasse: '  avec espaces  ' });
    assert.deepEqual(bon({ type: 'ovh_pro', numero: 3, adresse: BOITE, mot_de_passe: 'x' }).numero, '3');
    assert.deepEqual(bon({ type: 'ovh_exchange', numero: ' 12 ', adresse: BOITE, mot_de_passe: 'x' }).numero, '12');
    assert.deepEqual(bon({ type: 'ovh_mxplan', numero: '', adresse: BOITE, mot_de_passe: 'x' }).numero, null);
    const mauvaises = [
      null, [], 'texte', {}, { type: 'ovh_mxplan' },
      { type: 'ovh_mxplan', adresse: BOITE }, { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: '' }, { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: '   ' }, { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: 12 },
      { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: 'x'.repeat(MAX_MOT_DE_PASSE + 1) }, { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: 'a\nb' }, { type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: 'a\u0000b' },
      { type: 'ovh_mxplan', adresse: 'pas une adresse', mot_de_passe: 'x' }, { type: 'ovh_mxplan', adresse: `Nom <${BOITE}>`, mot_de_passe: 'x' }, { type: 'ovh_mxplan', adresse: `${BOITE}\r\nBcc: x@exemple.test`, mot_de_passe: 'x' },
      { type: 'ovh_mxplan', adresse: [BOITE], mot_de_passe: 'x' }, { type: 'ovh_mxplan', numero: '3', adresse: BOITE, mot_de_passe: 'x' },
      { type: 'ovh_pro', adresse: BOITE, mot_de_passe: 'x' }, { type: 'ovh_pro', numero: '0', adresse: BOITE, mot_de_passe: 'x' }, { type: 'ovh_exchange', numero: '1000', adresse: BOITE, mot_de_passe: 'x' },
    ];
    for (const d of mauvaises) assert.throws(() => controlerReglage(d, { adresseValide }), (e) => e.code === 'reglage_refuse' && e.statut === 400, JSON.stringify(d));
    assert.throws(() => controlerReglage({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: 'x' }, {}), (e) => e.code === 'reglage_refuse', 'sans règle d’adresse : refus');
    assert.equal(MAX_MOT_DE_PASSE, 200);
  });
});

describe('E4 critères 26 à 29 de la spec', () => {
  test('26 un compte non titulaire qui appelle `courriel_regler` (ou `courriel_debrancher`) est refusé, avant la configuration, le secret, la base, toute connexion et toute écriture', async () => {
    for (const action of ACTIONS_REGLAGE_COURRIEL) {
      // Un compte qui écrit dans l'espace mais n'est pas titulaire ; un compte inconnu ; pas de compte.
      for (const email of [AUTRE, 'inconnu@ailleurs.test', '', undefined]) {
        const p = monter();
        await code(p.service.executer({ voie: 'navigateur', email }, { ...REGLER(), action }), 'acces_refuse', 403);
        assert.deepEqual([p.lus.config, p.lus.secrets.length, p.base.ouvertures(), p.fil.length, p.ecritures.length], [0, 0, 0, 0, 0], `${action} ${email}`);
      }
      // Le contrôle est fait par le serveur à CHAQUE appel.
      const p = monter();
      await p.service.executer(NAV(), { ...REGLER(), action });
      await p.service.executer(NAV(), { ...REGLER(), action });
      assert.equal(p.lus.titulaires >= 2, true, 'la liste des titulaires est relue à chaque appel');
      // Fiche des titulaires illisible, ou pas de liste du tout : refus (jamais d'ouverture par défaut).
      for (const sur of [{ titulaires: async () => { throw new Error('fiche illisible'); } }, { titulaires: async () => 'oui' }, { titulaires: async () => undefined }, { sansTitulaires: true }]) {
        const q = monter(sur);
        await code(q.service.executer(NAV(), { ...REGLER(), action }), 'acces_refuse', 403);
        assert.deepEqual([q.lus.config, q.fil.length, q.ecritures.length], [0, 0, 0]);
      }
    }
  });
  for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt', 'n8n', 'routine', 'robot_courrier', 'robot_lecture', 'robot_copie', 'robot_tiers', undefined]) {
    test(`26 l’assistant aussi : la voie « ${voie} » est refusée avant tout, même avec l’e-mail d’un titulaire`, async () => {
      const p = monter();
      for (const action of ACTIONS_REGLAGE_COURRIEL) await code(p.service.executer({ voie, email: TITULAIRE }, { ...REGLER(), action }), 'voie_refusee', 403);
      assert.deepEqual([p.lus.titulaires, p.lus.config, p.lus.secrets.length, p.base.ouvertures(), p.fil.length, p.ecritures.length], [0, 0, 0, 0, 0, 0]);
    });
  }
  test('26 par la porte HTTP : n8n est refusé (403) sans que le service soit appelé ; rien dans le serveur de l’assistant ni sur la plateforme des clients', async () => {
    const p = monter();
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), ouvrirConnexion: p.base.ouvrir, originesParDefaut: () => ['https://site-essai.web.app'], stockage: {},
      verifierJeton: async () => ({ email: AUTRE, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' }), estCompteAutorise: async () => true, servicesEcran: [p.service],
    });
    const appeler = async (url, entetes, corps) => { const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v])); const res = reponseHttp(); await g({ method: 'POST', originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res); return res; };
    for (const action of ACTIONS_REGLAGE_COURRIEL) {
      const n8n = await appeler(`/action/${action}`, { 'X-Porte-Cle': 'n'.repeat(64) }, REGLER());
      assert.deepEqual([n8n.statut, n8n.json().code], [403, 'voie_refusee'], action);
    }
    assert.deepEqual([p.journal.length, p.fil.length, p.ecritures.length], [0, 0, 0], 'n8n : le service n’est même pas appelé');
    // À l'écran, un compte de l'espace qui n'est pas titulaire : 403, le code fermé arrive dans le corps, rien n'est fait.
    const nonTitulaire = await appeler('/action/courriel_regler', { Authorization: 'Bearer bon', Origin: 'https://site-essai.web.app' }, REGLER());
    assert.deepEqual([nonTitulaire.statut, nonTitulaire.json().code, p.fil.length, p.ecritures.length], [403, 'acces_refuse', 0, 0]);
    assert.doesNotMatch(nonTitulaire.corps, new RegExp(MOT_DE_PASSE));
    const fichiers = (dossier) => readdirSync(new URL(dossier, RACINE), { recursive: true }).filter((f) => /\.(js|mjs|json)$/.test(String(f)) && !String(f).includes('node_modules')).map((f) => `${dossier}/${f}`);
    for (const f of [...fichiers('functions/src/mcp'), ...fichiers('functions-plateforme/src')]) assert.doesNotMatch(lire(f), /courriel_regler|courriel_debrancher|courriel-reglage|verifierBoite|COURRIEL_ENVOI/, f);
    for (const f of fichiers('functions/src')) if (!['functions/src/index.js', 'functions/src/base/courriel-app.js', 'functions/src/base/courriel-reglage.js', 'functions/src/base/tresorerie-courriel-envoi.js'].includes(f)) assert.doesNotMatch(lire(f), /courriel_regler|courriel_debrancher|verifierBoite/, f);
  });

  test('27 connexion refusée par le serveur d’envoi : aucun secret écrit, aucun e-mail, code `boite_refusee` ; sans réponse : `boite_injoignable`, rien d’écrit non plus', async () => {
    // Mot de passe refusé dès le premier port : on n'essaie pas l'autre (il le refuserait aussi).
    const refuse = monter({ verif: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }] });
    await code(refuse.regler(), 'boite_refusee', 409);
    assert.deepEqual([refuse.bib.verifications().length, refuse.ecritures.length, refuse.bib.envois().length, refuse.base.ouvertures(), refuse.coffre.size], [1, 0, 0, 1, 0]);   // la base : la seule lecture « est-ce installé ? »
    // Un refus du serveur d'envoi pendant la vérification (réponse 5xx) : pareil.
    const refuse5 = monter({ verif: [{ erreur: Object.assign(new Error(TEXTE_BIB), { responseCode: 535 }) }] });
    await code(refuse5.regler(), 'boite_refusee', 409);
    assert.deepEqual([refuse5.ecritures.length, refuse5.bib.envois().length], [0, 0]);
    // Aucun des deux ports ne répond.
    const muet = monter({ verif: [{ erreur: erreurBib('ECONNECTION', 'CONN') }, { erreur: erreurBib('ETIMEDOUT', 'CONN') }] });
    await code(muet.regler(), 'boite_injoignable', 409);
    assert.deepEqual([muet.bib.verifications().map((x) => x.o.port), muet.ecritures.length, muet.bib.envois().length, muet.base.ouvertures()], [[465, 587], 0, 0, 1]);
    // Une panne qu'on ne sait pas lire : rien d'écrit.
    const panne = monter({ verif: [{ erreur: new Error(TEXTE_BIB) }, { erreur: new Error(TEXTE_BIB) }] });
    await code(panne.regler(), 'boite_injoignable', 409);
    assert.equal(panne.ecritures.length, 0);
    // La vérification dépasse son temps (40 s) : rien d'écrit, rien d'envoyé.
    const attentes = [];
    const lent = monter({ verif: [{ jamais: true }], attendre: async (ms) => { attentes.push(ms); } });
    await code(lent.regler(), 'boite_injoignable', 409);
    assert.deepEqual([attentes, lent.ecritures.length, lent.bib.envois().length], [[BUDGET_VERIFICATION_MS], 0, 0]);
    // Une boîte DÉJÀ branchée reste branchée, avec son ancien réglage, quand un nouvel essai est refusé.
    const ancien = JSON.stringify({ hote: 'envoi.hote-exemple.test', port: 465, utilisateur: 'ancienne@entreprise-exemple.test', mot_de_passe: 'ancien-faux-mot-de-passe', de: 'ancienne@entreprise-exemple.test' });
    const deja = monter({ secret: ancien, verif: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }] });
    await code(deja.regler(), 'boite_refusee');
    assert.equal(deja.coffre.get(NOM_SECRET), ancien);
    assert.deepEqual(await deja.etat(), { branche: true, de: 'ancienne@entreprise-exemple.test', restant_aujourd_hui: PLAFOND_JOUR, branche_le: null });
    assert.deepEqual(refuse.journal.map((e) => [e.action, e.statut, e.code]), [['courriel_regler', 'refus', 'boite_refusee']]);
  });

  test('28 aucune réponse du serveur ne contient le mot de passe (ni le nom d’hôte, ni le texte d’une erreur) : réponses, refus, journal', async () => {
    const tout = [];
    const garder = async (p, promesse) => { tout.push(await promesse.catch(async () => refusEntier(promesse))); tout.push(p.sorties()); };
    const ok = monter();
    await garder(ok, ok.regler());
    await garder(ok, ok.etat());
    await garder(ok, ok.etat(NAV(AUTRE)));
    await garder(ok, ok.service.executer(NAV(), { action: 'courriel_envoyer', usage: 'essai', cible: {}, demande_id: randomUUID(), a: ['commercial@exemple.test'], objet: 'Essai', message: 'Bonjour' }));
    await garder(ok, ok.debrancher());
    await garder(ok, ok.etat());
    for (const sur of [{ verif: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }] }, { verif: [{ erreur: erreurBib('ECONNECTION', 'CONN') }, { erreur: erreurBib('ESOCKET', 'CONN') }] }, { envoi: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }] },
      { envoi: [{ erreur: erreurBib('EENVELOPE', 'RCPT TO') }] }, { ecrire: async () => { throw new ErreurEcritureSecret('permission'); } }, { ecrire: async (nom, texte) => { throw new Error(`échec pour ${nom} : ${texte}`); } }, { plafond: 0 }, { pasInstallee: true }]) {
      const p = monter(sur);
      await garder(p, p.regler());
      await garder(p, p.regler({ type: 'ovh_exchange', numero: '5' }));
    }
    const p = monter();
    await garder(p, p.regler({ hote: HOTE_MX }));
    await garder(p, p.regler({ mot_de_passe: `${MOT_DE_PASSE}\n` }));
    await garder(p, p.service.executer(NAV(AUTRE), REGLER()));
    await garder(p, p.service.executer({ voie: 'n8n', email: TITULAIRE }, REGLER()));
    const sorti = JSON.stringify(tout);
    assert.ok(tout.length > 40 && sorti.includes('boite_refusee') && sorti.includes('pas_possible') && sorti.includes('"essai":"parti"'), 'les cas ont bien été joués');
    assert.doesNotMatch(sorti, new RegExp(MOT_DE_PASSE), 'le mot de passe ne sort jamais');
    assert.doesNotMatch(sorti, HOTES_INTERDITS, 'le nom d’hôte ne sort jamais');
    assert.doesNotMatch(sorti, new RegExp(`${TEXTE_BIB}|mdp-essai`), 'le texte d’une erreur de la bibliothèque ne sort jamais');
    // La réponse d'un réglage réussi : ces cinq clés, rien d'autre.
    assert.deepEqual(Object.keys(await monter().regler()).sort(), ['branche', 'branche_le', 'de', 'essai', 'type']);
    // Le mot de passe n'est jamais RELU : régler n'appelle pas le lecteur de secrets, et l'état ne rend que l'adresse et la date.
    const q = monter();
    await q.regler();
    assert.deepEqual(q.lus.secrets, [], 'régler ne lit aucun secret');
    assert.deepEqual(Object.keys(await q.etat()).sort(), ['branche', 'branche_le', 'de', 'restant_aujourd_hui', 'type']);
  });
  test('28 l’écran ne ré-affiche jamais le mot de passe : champ masqué, jamais pré-rempli, vidé après l’appel, rien de gardé dans le navigateur', () => {
    const ecran = lire('js/os/boite-envoi-ecran.js');
    const champ = /const motDePasse = h\('input', \{([^\n]*)\}\);/.exec(ecran)?.[1] ?? '';
    assert.match(champ, /type: 'password'/);
    assert.match(champ, /autocomplete: 'new-password'/);
    assert.doesNotMatch(champ, /\bvalue\b/, 'jamais pré-rempli');
    assert.match(ecran, /finally \{\n\s*motDePasse\.value = '';/, 'vidé après chaque appel, réussi ou non');
    assert.equal((ecran.match(/motDePasse\.value/g) ?? []).length, 3, 'lu pour le contrôle et pour la demande, vidé ensuite : jamais recopié ailleurs');
    assert.doesNotMatch(ecran, /localStorage|sessionStorage|indexedDB|document\.cookie|console\./, 'rien n’est gardé ni écrit hors de la demande');
    assert.doesNotMatch(ecran, /mot_de_passe(?!: motDePasse\.value)/, 'le mot de passe n’est jamais lu dans une réponse');
    assert.doesNotMatch(ecran, /fetch\(|XMLHttpRequest|https?:\/\//, 'tout passe par la porte');
  });

  test('29 un serveur hors de la liste fermée est refusé : type inconnu, nom d’hôte ou port dans la demande, numéro qui n’est pas un numéro ; aucune connexion, rien d’écrit', async () => {
    const p = monter();
    const hors = [
      { type: 'gmail' }, { type: 'smtp' }, { type: 'OVH_MXPLAN' }, { type: 'ovh' }, { type: '' }, { type: null }, { type: undefined }, { type: ['ovh_mxplan'] }, { type: 'constructor' }, { type: '__proto__' }, { type: 'toString' },
      { type: 'serveur.pirate.test' }, { type: `${HOTE_MX}` },
      { hote: 'serveur.pirate.test' }, { host: 'serveur.pirate.test' }, { serveur: 'serveur.pirate.test' }, { port: 25 }, { port: 465 }, { de: 'autre@exemple.test' }, { utilisateur: 'autre' }, { a: ['espion@exemple.test'] }, { cc: ['espion@exemple.test'] },
      { type: 'ovh_pro', numero: '3.serveur.pirate.test' }, { type: 'ovh_pro', numero: '3/../x' }, { type: 'ovh_pro', numero: '-1' }, { type: 'ovh_pro', numero: '03' }, { type: 'ovh_pro', numero: '1e2' }, { type: 'ovh_pro', numero: 3.5 },
      { type: 'ovh_exchange', numero: ['3'] }, { type: 'ovh_exchange', numero: '3\n' + 'x' }, { type: 'ovh_mxplan', numero: '3' }, { type: 'ovh_mxplan', numero: 'serveur.pirate.test' },
    ];
    for (const sur of hors) await code(p.regler(sur), 'reglage_refuse', 400);
    assert.deepEqual([p.fil.length, p.ecritures.length, p.base.ouvertures(), p.lus.secrets.length], [0, 0, 0, 0], 'aucune connexion, aucune écriture, pas de base');
    assert.deepEqual([...CHAMPS_REGLAGE], ['action', 'type', 'numero', 'adresse', 'mot_de_passe'], 'les seuls champs qu’une demande peut porter');
    // La liste fermée vit dans le fichier d'envoi : trois types, des serveurs d'OVH seulement, ports 465 et 587 seulement.
    assert.deepEqual([[...TYPES_BOITE], [...TYPES_BOITE_A_NUMERO]], [['ovh_mxplan', 'ovh_pro', 'ovh_exchange'], ['ovh_pro', 'ovh_exchange']]);
    assert.deepEqual(serveursDeBoite('ovh_mxplan'), [{ hote: HOTE_MX, port: 465 }, { hote: HOTE_MX, port: 587 }]);
    assert.deepEqual(serveursDeBoite('ovh_pro', '3'), [{ hote: 'pro3.mail.ovh.net', port: 587 }]);
    assert.deepEqual(serveursDeBoite('ovh_exchange', 12), [{ hote: 'ex12.mail.ovh.net', port: 587 }]);
    for (const [type, numero] of [['gmail'], ['constructor'], ['__proto__'], ['ovh_pro'], ['ovh_pro', '0'], ['ovh_pro', '1000'], ['ovh_pro', '3.x'], ['ovh_mxplan', '3'], [null], [undefined], [12]]) assert.equal(serveursDeBoite(type, numero), null, `${type} ${numero}`);
    for (const type of TYPES_BOITE) for (const n of [undefined, '1', '9', '10', '99', '999']) for (const s of serveursDeBoite(type, n) ?? []) {
      assert.match(s.hote, /^(smtp|pro[1-9][0-9]{0,2}|ex[1-9][0-9]{0,2})\.mail\.ovh\.net$/, s.hote);
      assert.ok([465, 587].includes(s.port));
    }
    assert.deepEqual([numeroDeServeur('7'), numeroDeServeur(7), numeroDeServeur(' 7 '), numeroDeServeur('07'), numeroDeServeur(''), numeroDeServeur(null), numeroDeServeur('7 '.repeat(2)), numeroDeServeur(1.5)], ['7', '7', '7', null, null, null, null, null]);
    // La vérification elle-même refuse tout ce qui n'est pas dans la liste, AVANT toute connexion, même appelée sans le service.
    const bib = fausseBib();
    for (const args of [{ type: 'gmail' }, { type: 'ovh_pro' }, { type: 'serveur.pirate.test' }, { type: 'ovh_mxplan', numero: '2' }, { type: 'ovh_mxplan', adresse: 'pas une adresse' }, { type: 'ovh_mxplan', mot_de_passe: '' }]) {
      await assert.rejects(verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, ...args, nodemailer: bib }), (e) => e instanceof ErreurEnvoi && e.code === 'reglage_smtp' && e.sansConnexion === true);
    }
    assert.equal(bib.fil.length, 0);
    // Un nom d'hôte glissé dans les arguments de la vérification n'est jamais lu : le serveur joint reste celui de la liste.
    await verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, hote: 'serveur.pirate.test', host: 'serveur.pirate.test', port: 25, nodemailer: bib });
    assert.deepEqual([bib.fil[0].o.host, bib.fil[0].o.port], [HOTE_MX, 465]);
    // Le fichier d'envoi reste le seul à écrire un nom de serveur d'envoi ; ni le service, ni le réglage, ni l'écran n'en écrivent.
    for (const f of ['functions/src/base/courriel-app.js', 'functions/src/base/courriel-reglage.js', 'functions/src/index.js']) assert.doesNotMatch(lire(f), /ovh\.net|smtp(?:\.|:)|createTransport|\bverify\(/i, f);
    assert.doesNotMatch(lire('js/os/boite-envoi-ecran.js'), /smtp|createTransport|\bhote\b|\bhost\b|\bport\b/i, 'l’écran ne propose ni serveur ni port');
  });
});

describe('E4 « Tester et enregistrer » : vérifier, ranger le secret, PUIS l’e-mail d’essai', () => {
  test('connexion acceptée : la connexion est vérifiée SANS rien envoyer, puis le secret est écrit par l’écrivain injecté, puis l’e-mail d’essai part ; dans cet ordre', async () => {
    const t = Date.parse('2026-12-27T10:15:00Z');
    const p = monter({ maintenant: () => t });
    const r = await p.regler();
    assert.deepEqual(r, { branche: true, de: BOITE, branche_le: '2026-12-27T10:15:00.000Z', type: 'ovh_mxplan', essai: 'parti' });
    assert.deepEqual(p.fil.map((x) => x.quoi), ['verification', 'ecriture', 'envoi']);
    // La vérification : le serveur de la liste, le compte = l'adresse, les délais courts d'un essai.
    const { o } = p.fil[0];
    assert.deepEqual([o.host, o.port, o.secure, o.requireTLS, o.auth.user, o.auth.pass === MOT_DE_PASSE, o.logger, o.debug], [HOTE_MX, 465, true, false, BOITE, true, false, false]);
    assert.deepEqual([o.connectionTimeout, o.greetingTimeout, o.socketTimeout], [DELAIS_ESSAI.connexion, DELAIS_ESSAI.accueil, DELAIS_ESSAI.inactivite]);
    // Le secret : `<ESPACE>_COURRIEL_ENVOI_SMTP`, au format du lecteur, plus la date du branchement.
    assert.equal(p.ecritures.length, 1);
    assert.deepEqual([p.ecritures[0].nom, nomSecretCourrielApp('espace-essai')], [NOM_SECRET, NOM_SECRET]);
    const range = JSON.parse(p.ecritures[0].texte);
    assert.deepEqual(range, { hote: HOTE_MX, port: 465, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: BOITE, branche_le: '2026-12-27T10:15:00.000Z' });
    assert.deepEqual(lireReglageEnvoi(p.ecritures[0].texte), { hote: HOTE_MX, port: 465, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: BOITE }, 'le lecteur du réglage le comprend');
    assert.equal(brancheLe(p.ecritures[0].texte), '2026-12-27T10:15:00.000Z');
    // Journal : une ligne, des mots et des nombres (le type, le port, ce que l'essai est devenu).
    const ligne = JSON.parse(ligneDeJournalCourrielApp(p.journal.at(-1)));
    assert.deepEqual({ ...ligne, dureeMs: 0 }, { severity: 'INFO', evenement: 'courriel_app', action: 'courriel_regler', usage: 'essai', statut: 'ok', metier: 'aucun', type: 'ovh_mxplan', essai: 'parti', dureeMs: 0,
      destinataires: 1, copies: 0, pieces_proposees: 0, pieces_ajoutees: 0, poids: 0, acceptes: 1, refusees: 0, essais: 1, port: 465 });
  });
  test('l’e-mail d’essai a la boîte elle-même pour SEUL destinataire : ni copie, ni autre adresse, ni pièce ; objet et texte fixes ; expéditeur = la boîte', async () => {
    const p = monter();
    await p.regler();
    const [{ m, o }] = p.bib.envois();
    assert.deepEqual(m.to, [{ address: BOITE }]);
    assert.equal(m.cc, undefined);
    assert.equal('bcc' in m, false);
    assert.equal(m.attachments, undefined);
    assert.deepEqual([m.from, m.subject, m.text, m.html], [BOITE, 'Essai d’envoi depuis l’appli', MESSAGE_ESSAI, undefined]);
    assert.equal(OBJET_ESSAI, 'Essai d’envoi depuis l’appli');
    assert.match(m.messageId, new RegExp(`^<${PREFIXE_ID_APP}[0-9a-f-]{36}-espaceessai@entreprise-exemple\\.test>$`), 'marqué comme un e-mail de l’appli : le Courrier écarte notre copie');
    assert.deepEqual([o.host, o.port, o.auth.user], [HOTE_MX, 465, BOITE], 'par la boîte qui vient d’être vérifiée');
    assert.equal(p.bib.envois().length, 1, 'un seul e-mail');
    // Quoi que dise la demande : un destinataire, une copie, un objet, un texte ou une pièce glissés dans la demande la font refuser, rien ne part.
    for (const sur of [{ a: ['espion@exemple.test'] }, { cc: ['espion@exemple.test'] }, { copie_a_moi: true }, { destinataire: 'espion@exemple.test' }, { objet: 'Autre objet' }, { message: 'Autre texte' }, { pieces_ajoutees: [] }, { usage: 'hausse_fournisseur' }, { renvoyer: false }]) {
      const q = monter();
      await code(q.regler(sur), 'reglage_refuse', 400);
      assert.deepEqual([q.fil.length, q.ecritures.length], [0, 0], JSON.stringify(sur));
    }
    // Dans la base : réservé pour la boîte seule, aucune copie.
    assert.deepEqual([p.base.envois()[0].destinataires, p.base.envois()[0].copies, p.base.envois()[0].usage], [[BOITE], [], 'essai']);
    const source = lire('functions/src/base/courriel-app.js');
    assert.match(source, /a: \[demande\.adresse\], cc: \[\], copie_a_moi: false, objet: OBJET_ESSAI, message: MESSAGE_ESSAI,\n\s*pieces_proposees: \[\], pieces_ajoutees: \[\], renvoyer: true \}/);
  });
  test('MX Plan / Zimbra : 465 puis 587, on garde celui qui marche ; E-mail Pro et Exchange : le serveur porte le numéro, port 587', async () => {
    const p = monter({ verif: [{ erreur: erreurBib('ECONNECTION', 'CONN') }, {}] });
    const r = await p.regler();
    assert.equal(r.essai, 'parti');
    assert.deepEqual(p.bib.verifications().map((x) => [x.o.port, x.o.secure, x.o.requireTLS]), [[465, true, false], [587, false, true]]);
    assert.equal(JSON.parse(p.ecritures[0].texte).port, 587);
    assert.deepEqual([p.bib.envois()[0].o.port, p.journal.at(-1).port], [587, 587], 'l’e-mail d’essai part par le port gardé');
    for (const [type, numero, hote] of [['ovh_pro', '3', 'pro3.mail.ovh.net'], ['ovh_exchange', 5, 'ex5.mail.ovh.net']]) {
      const q = monter();
      await q.regler({ type, numero });
      assert.deepEqual(q.bib.verifications().map((x) => [x.o.host, x.o.port, x.o.requireTLS]), [[hote, 587, true]]);
      assert.deepEqual([JSON.parse(q.ecritures[0].texte).hote, JSON.parse(q.ecritures[0].texte).port, q.bib.envois()[0].o.host], [hote, 587, hote]);
    }
  });
  test('l’essai compte dans le plafond du jour, par les fonctions de la base seulement (`courriel_reserver`, `courriel_noter_issue`) : jamais d’écriture directe dans les tables', async () => {
    const p = monter();
    await p.regler();
    assert.equal((await p.etat()).restant_aujourd_hui, PLAFOND_JOUR - 1);
    assert.deepEqual(p.base.envois().map((e) => [e.usage, e.issue.issue, e.renvoi]), [['essai', 'parti', true]]);
    const sql = p.base.requetes.filter((q) => !/^(begin|commit|rollback|select set_config|set )/i.test(q) && q.includes('courriel'));
    assert.deepEqual([...new Set(sql.map((q) => /public\.(courriel_[a-z_]+)\(/.exec(q)?.[1]))].sort(), ['courriel_lire_etat', 'courriel_noter_issue', 'courriel_reserver']);
    for (const f of ['functions/src/base/courriel-app.js', 'functions/src/base/courriel-reglage.js']) assert.doesNotMatch(lire(f), /insert\s+into|update\s+\w+\s+set|delete\s+from|courriels_envois/i, f);
    // Deux essais de suite, à la même boîte, dans les 10 minutes : le second part aussi (la personne vient de le demander), et compte aussi.
    await p.regler();
    assert.deepEqual([p.bib.envois().length, (await p.etat()).restant_aujourd_hui], [2, PLAFOND_JOUR - 2]);
  });
  test('l’e-mail d’essai ne part pas : la boîte RESTE branchée (le secret est déjà rangé), et l’écran sait pourquoi : `plafond`, `echec` ou `incertain`', async () => {
    const plein = monter({ plafond: 0 });
    assert.deepEqual([(await plein.regler()).essai, plein.ecritures.length, plein.bib.envois().length], ['plafond', 1, 0]);
    const refuse = monter({ envoi: [{ erreur: erreurBib('EENVELOPE', 'RCPT TO') }] });
    assert.deepEqual([(await refuse.regler()).essai, refuse.ecritures.length, refuse.base.envois()[0].issue.issue], ['echec', 1, 'echec']);
    const coupe = monter({ envoi: [{ erreur: erreurBib('ESOCKET', 'DATA') }] });
    const r = await coupe.regler();
    assert.deepEqual([r.essai, r.branche, r.de, coupe.base.envois()[0].issue], ['incertain', true, BOITE, null]);
    assert.deepEqual(coupe.journal.at(-1).essai, 'incertain');
    for (const p of [plein, refuse, coupe]) assert.equal((await p.etat()).branche, true);
  });
  test('base SANS la migration 231 : « Tester et enregistrer » dit que ce n’est pas installé ; aucune connexion, aucun e-mail, rien de rangé', async () => {
    const p = monter({ pasInstallee: true });
    await assert.rejects(p.regler(), (e) => {
      assert.deepEqual([e.code, e.statut], ['pas_installe', 409]);
      assert.match(e.message, /pas encore installé dans cet espace\. Rien n’a été enregistré\./);
      return true;
    });
    assert.deepEqual([p.fil, p.ecritures, p.coffre.size], [[], [], 0]);
    assert.equal((await p.etat()).branche, false);
  });
  test('durée bornée sous les 120 s de la porte : vérification 40 s, écriture 20 s, et l’e-mail d’essai ne part que s’il reste du temps', async () => {
    assert.ok(BUDGET_VERIFICATION_MS + BUDGET_ECRITURE_MS + RESTE_MIN_ESSAI_MS <= BUDGET_ENVOI_MS && BUDGET_ENVOI_MS < LIMITE_PORTE_MS);
    assert.deepEqual([BUDGET_VERIFICATION_MS, BUDGET_ECRITURE_MS], [40_000, 20_000]);
    assert.ok(2 * (DELAIS_ESSAI.connexion + DELAIS_ESSAI.accueil) <= BUDGET_VERIFICATION_MS, 'deux ports qui ne répondent pas tiennent dans le budget');
    // L'écriture du secret ne répond pas : « pas possible », rien n'est envoyé.
    const attentes = [];
    const lent = monter({ ecrire: () => new Promise(() => {}), attendre: (ms) => { attentes.push(ms); return ms === BUDGET_ECRITURE_MS ? Promise.resolve() : new Promise(() => {}); } });
    await code(lent.regler(), 'pas_possible', 409);
    assert.deepEqual([attentes, lent.bib.envois().length], [[BUDGET_VERIFICATION_MS, BUDGET_ECRITURE_MS], 0]);
    // Tout le temps est passé pendant la vérification et l'écriture : la boîte est branchée, l'essai ne part pas.
    let t = Date.parse('2026-12-27T10:00:00Z');
    const tard = monter({ maintenant: () => t, ecrire: async () => { t += BUDGET_ENVOI_MS; } });
    assert.deepEqual([(await tard.regler()).essai, tard.bib.envois().length], ['echec', 0]);
  });
});

describe('E4 l’écriture du secret', () => {
  test('droit d’écriture manquant : code `pas_possible`, phrase « Pas possible pour l’instant. », rien d’autre ; aucun e-mail d’essai ; la boîte n’est pas branchée', async () => {
    for (const ecrire of [async () => { throw new ErreurEcritureSecret('permission'); }, async () => { throw new ErreurEcritureSecret('indisponible'); }, async () => { throw new Error('autre panne'); }]) {
      const p = monter({ ecrire });
      const refus = await refusEntier(p.regler());
      assert.deepEqual([refus.message, refus.code, refus.statut], ['Pas possible pour l’instant.', 'pas_possible', 409]);
      assert.deepEqual([p.bib.verifications().length, p.bib.envois().length, p.base.ouvertures()], [1, 0, 1], 'la base est lue (installée ?), la connexion vérifiée, puis rien');
      assert.deepEqual(await p.etat(), { branche: false, de: null, restant_aujourd_hui: null, branche_le: null });
      const refusDebrancher = await refusEntier(p.debrancher());
      assert.deepEqual([refusDebrancher.message, refusDebrancher.code], ['Pas possible pour l’instant.', 'pas_possible']);
      assert.deepEqual(p.journal.filter((e) => e.action !== 'courriel_etat').map((e) => [e.action, e.statut, e.code]), [['courriel_regler', 'refus', 'pas_possible'], ['courriel_debrancher', 'refus', 'pas_possible']]);
    }
    // Sans écrivain du tout (câblage incomplet) : pareil, et aucune connexion n'est même tentée pour débrancher.
    const sans = monter({ sansEcrivain: true });
    await code(sans.regler(), 'pas_possible', 409);
    await code(sans.debrancher(), 'pas_possible', 409);
    assert.equal(sans.bib.envois().length, 0);
  });
  test('par le VRAI écrivain de secrets devant un FAUX client Secret Manager : une version est ajoutée à CE secret seulement ; refus de permission → « Pas possible pour l’instant. »', async () => {
    const appels = [];
    const client = { addSecretVersion: async (a) => { appels.push(['version', a.parent, a.payload.data.toString('utf8')]); }, createSecret: async (a) => { appels.push(['creer', a.secretId]); } };
    const p = monter({ ecrire: creerEcrivainSecrets({ projet: 'projet-essai', client }) });
    assert.equal((await p.regler()).essai, 'parti');
    assert.deepEqual(appels.map((a) => [a[0], a[1]]), [['version', `projects/projet-essai/secrets/${NOM_SECRET}`]]);
    assert.equal(JSON.parse(appels[0][2]).de, BOITE);
    const interdit = { addSecretVersion: async () => { throw Object.assign(new Error(`PERMISSION_DENIED ${TEXTE_BIB}`), { code: 7 }); }, createSecret: async () => { throw new Error('jamais'); } };
    const q = monter({ ecrire: creerEcrivainSecrets({ projet: 'projet-essai', client: interdit }) });
    const refus = await refusEntier(q.regler());
    assert.deepEqual([refus.message, refus.code], ['Pas possible pour l’instant.', 'pas_possible']);
    assert.doesNotMatch(JSON.stringify(refus), new RegExp(`${TEXTE_BIB}|PERMISSION|projet-essai|${NOM_SECRET}`));
    assert.equal(q.bib.envois().length, 0);
  });
  test('le câblage : l’écrivain de secrets et la vérification sont donnés au service par index.js ; le service ne charge rien lui-même', () => {
    const index = lire('functions/src/index.js');
    const appel = index.slice(index.indexOf('creerServiceCourrielApp({'), index.indexOf('});', index.indexOf('creerServiceCourrielApp({')));
    assert.match(appel, /ecrireSecret: creerEcrivainSecrets\(\),/);
    assert.match(appel, /verifier: async \(args\) => \(await import\('\.\/base\/tresorerie-courriel-envoi\.js'\)\)\.verifierBoite\(args\),/);
    assert.match(appel, /estTitulaire: \(email\) => emailDans\(comptesJeromeSeul, email, 'normalisee'\)/);
    assert.ok(!/numeroDemande|maintenant|attendre/.test(appel), 'la production ne choisit ni le numéro de demande ni l’horloge');
    for (const f of ['functions/src/base/courriel-app.js', 'functions/src/base/courriel-reglage.js']) {
      assert.ok(!/await import\(|secret-manager|SecretManager|process\.env|console\./.test(lire(f)), `${f} : ni bibliothèque, ni client de secrets, ni variable d’environnement`);
    }
    assert.match(lire('functions/src/base/courriel-reglage.js'), /import \{ TYPES_BOITE, TYPES_BOITE_A_NUMERO, numeroDeServeur \} from '\.\/tresorerie-courriel-envoi\.js';/, 'le réglage n’importe du fichier d’envoi que les mots de la liste fermée');
  });
});

describe('E4 `courriel_debrancher` et `courriel_etat`', () => {
  test('débrancher : une valeur NON VIDE que le lecteur comprend comme « pas branché » ; ensuite `courriel_etat` dit pas branché et `courriel_envoyer` répond `pas_branche`', async () => {
    const t = Date.parse('2026-12-27T11:00:00Z');
    const p = monter({ maintenant: () => t });
    await p.regler();
    assert.equal((await p.etat()).branche, true);
    assert.deepEqual(await p.debrancher(), { branche: false, de: null, branche_le: null });
    const ecrit = p.ecritures.at(-1);
    assert.deepEqual([ecrit.nom, JSON.parse(ecrit.texte)], [NOM_SECRET, { debranche: true, debranche_le: '2026-12-27T11:00:00.000Z' }]);
    assert.ok(ecrit.texte.length > 0 && lireReglageEnvoi(ecrit.texte) === null && brancheLe(ecrit.texte) === null);
    assert.doesNotMatch(ecrit.texte, new RegExp(`${MOT_DE_PASSE}|${BOITE}|ovh`), 'l’ancien réglage n’est pas recopié');
    assert.deepEqual(await p.etat(), { branche: false, de: null, restant_aujourd_hui: null, branche_le: null });
    assert.deepEqual(await p.etat(NAV(AUTRE), {}), { branche: false, de: null, restant_aujourd_hui: null });
    await code(p.service.executer(NAV(), { action: 'courriel_envoyer', usage: 'essai', cible: {}, demande_id: randomUUID(), a: ['commercial@exemple.test'], objet: 'Essai', message: 'Bonjour' }), 'pas_branche', 409);
    assert.equal(p.bib.envois().length, 1, 'seul l’e-mail d’essai du branchement est parti');
    assert.ok(p.journal.some((e) => e.action === 'courriel_debrancher' && e.statut === 'ok'));
    // Débrancher une boîte jamais branchée marche aussi ; rebrancher ensuite aussi.
    const neuf = monter();
    assert.deepEqual(await neuf.debrancher(), { branche: false, de: null, branche_le: null });
    assert.equal((await neuf.regler()).branche, true);
    assert.equal((await neuf.etat()).de, BOITE);
    assert.equal(texteBoiteDebranchee(t), ecrit.texte);
  });
  test('`courriel_etat` : la date du branchement pour un TITULAIRE qui la demande seulement ; pour tout autre compte et toute autre demande, la réponse du contrat (§ 17.1), sans rien de plus', async () => {
    const t = Date.parse('2026-12-27T10:15:00Z');
    const p = monter({ maintenant: () => t });
    await p.regler();
    const contrat = { branche: true, de: BOITE, restant_aujourd_hui: PLAFOND_JOUR - 1 };
    assert.deepEqual(await p.etat(NAV(), { reglage: true }), { ...contrat, branche_le: '2026-12-27T10:15:00.000Z', type: 'ovh_mxplan' });
    assert.deepEqual(await p.etat(NAV(), {}), contrat, 'un titulaire qui ne la demande pas : le contrat');
    assert.deepEqual(await p.etat(NAV(AUTRE), { reglage: true }), contrat, 'un compte non titulaire qui la demande : le contrat');
    for (const reglage of ['true', 1, {}, null]) assert.deepEqual(await p.etat(NAV(), { reglage }), contrat);
    // Un secret posé à la main avant E4 (sans date) : l'adresse seule.
    const main = monter({ secret: JSON.stringify({ hote: 'envoi.hote-exemple.test', port: 587, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: `Achats Exemple <${BOITE}>` }) });
    assert.deepEqual(await main.etat(), { branche: true, de: BOITE, restant_aujourd_hui: PLAFOND_JOUR, branche_le: null });
    for (const brut of [null, '', 'texte', '{}', '[]', JSON.stringify({ branche_le: 'hier' }), JSON.stringify({ branche_le: 12 }), JSON.stringify({ branche_le: '2026-12-27' }), JSON.stringify({ branche_le: `2026-12-27T10:15:00Z ${MOT_DE_PASSE}` })]) assert.equal(brancheLe(brut), null, String(brut));
    assert.equal(texteBoiteBranchee({ hote: 'h', port: 465, utilisateur: 'u', mot_de_passe: 'm', de: 'd', autre: 'jamais rangé' }, t), JSON.stringify({ hote: 'h', port: 465, utilisateur: 'u', mot_de_passe: 'm', de: 'd', branche_le: '2026-12-27T10:15:00.000Z' }));
  });
  test('l’état d’une boîte branchée rend au TITULAIRE son type (et le numéro du serveur), jamais le serveur ; rien pour les autres ; rien pour un serveur hors liste', async () => {
    for (const [sur, attendu] of [[{}, { type: 'ovh_mxplan' }], [{ type: 'ovh_pro', numero: '3' }, { type: 'ovh_pro', numero: '3' }], [{ type: 'ovh_exchange', numero: '12' }, { type: 'ovh_exchange', numero: '12' }]]) {
      const p = monter();
      const regle = await p.regler(sur);
      const lu = await p.etat();
      for (const r of [regle, lu]) assert.deepEqual([r.type, r.numero], [attendu.type, attendu.numero], JSON.stringify(sur));
      assert.doesNotMatch(JSON.stringify([regle, lu]), HOTES_INTERDITS);
      for (const autre of [await p.etat(NAV(AUTRE)), await p.etat(NAV(), {})]) assert.ok(!('type' in autre) && !('numero' in autre));
    }
    // Un serveur hors de la liste fermée (secret posé à la main) : pas de type inventé.
    for (const hote of ['envoi.hote-exemple.test', `pro3.${HOTE_MX}`, `x${HOTE_MX}`]) {
      const r = await monter({ secret: JSON.stringify({ hote, port: 587, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: BOITE }) }).etat();
      assert.ok(r.branche && !('type' in r) && !('numero' in r), hote);
    }
  });
});

describe('E4 le fichier d’envoi : vérifier une connexion sans rien envoyer', () => {
  test('`verifierBoite` ouvre la connexion et la referme, n’envoie AUCUN e-mail, et rend le réglage à ranger ; toute panne devient un code fermé, sans le texte de la bibliothèque', async () => {
    const bib = fausseBib();
    let fermees = 0;
    const avecFermeture = { createTransport: (o) => ({ ...bib.createTransport(o), close() { fermees += 1; } }) };
    assert.deepEqual(await verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, nodemailer: avecFermeture }), { hote: HOTE_MX, port: 465, utilisateur: BOITE, mot_de_passe: MOT_DE_PASSE, de: BOITE });
    assert.deepEqual([bib.fil.map((x) => x.quoi), fermees], [['verification'], 1]);
    const essai = (erreur) => verifierBoite({ type: 'ovh_pro', numero: '2', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, nodemailer: fausseBib({ verif: [{ erreur }] }) }).catch((e) => e);
    for (const [erreur, attendu] of [[erreurBib('EAUTH', 'AUTH PLAIN'), 'smtp_refuse'], [erreurBib('ECONNECTION', 'CONN'), 'smtp_injoignable'], [erreurBib('ETIMEDOUT', 'EHLO'), 'smtp_injoignable'], [erreurBib('ETLS', 'STARTTLS'), 'smtp_injoignable'], [new Error(TEXTE_BIB), 'autre']]) {
      const e = await essai(erreur);
      assert.ok(e instanceof ErreurEnvoi);
      assert.deepEqual([e.code, e.avantContenu, e.message], [attendu, true, attendu], 'code fermé, « avant le contenu » : une vérification n’envoie rien');
      assert.doesNotMatch(JSON.stringify(e, Object.getOwnPropertyNames(e)), new RegExp(`${TEXTE_BIB}|${MOT_DE_PASSE}`));
    }
    // Mot de passe refusé sur le premier port : on ne frappe pas au second.
    const refuse = fausseBib({ verif: [{ erreur: erreurBib('EAUTH', 'AUTH PLAIN') }, {}] });
    await assert.rejects(verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, nodemailer: refuse }), (e) => e.code === 'smtp_refuse');
    assert.equal(refuse.fil.length, 1);
    // Bibliothèque absente ou mal formée : refus avant toute connexion.
    await assert.rejects(verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, nodemailer: {} }), (e) => e.code === 'autre' && e.sansConnexion === true);
    // Délais : ceux des robots par défaut, raccourcis seulement.
    const d = fausseBib();
    await verifierBoite({ type: 'ovh_mxplan', adresse: BOITE, mot_de_passe: MOT_DE_PASSE, delais: { connexion: 5000, accueil: 999_999, inactivite: 30_000 }, nodemailer: d });
    assert.deepEqual([d.fil[0].o.connectionTimeout, d.fil[0].o.greetingTimeout, d.fil[0].o.socketTimeout], [5000, 20_000, 30_000]);
  });
  test('le fichier d’envoi garde ses verrous : un seul appel d’envoi, la vérification n’en ajoute pas ; ni copie cachée ni adresse de réponse', () => {
    const envoi = lire('functions/src/base/tresorerie-courriel-envoi.js');
    assert.equal((envoi.match(/\bsendMail\b/g) ?? []).length, 1);
    assert.equal((envoi.match(/\.verify\(\)/g) ?? []).length, 1);
    assert.ok(!/\bbcc\b|replyTo|reply_to/i.test(envoi));
    const verifier = envoi.slice(envoi.indexOf('export async function verifierBoite('));
    assert.doesNotMatch(verifier, /sendMail|from:|to:|subject:/, 'la vérification ne fabrique aucun e-mail');
    assert.match(verifier, /host: hote, port, secure: port === 465, requireTLS: port !== 465,/);
    assert.doesNotMatch(verifier, /\bhost: (?!hote\b)/, 'le serveur joint vient toujours de la liste fermée');
  });
});
