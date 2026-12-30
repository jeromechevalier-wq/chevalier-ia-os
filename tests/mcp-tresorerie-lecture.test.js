// M1 (24/12/2026) : la Trésorerie LUE par l'assistant. Faux PostgreSQL, faux jetons, VRAI gestionnaire HTTP du MCP. Aucun réseau ; données INVENTÉES (exemple.test, « Société A », à partir de 100 €).
// La base elle-même (M1.17 à M1.20, M1.33) : outils/base/tests/201_tresorerie_assistant.sql et outils/base/tester-tresorerie-lecture.mjs (à la main, hors coche).
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison } from '../functions/src/mcp/outils-maison.js';
import { OUTILS } from '../functions/src/mcp/outils/index.js';
import { OUTILS_TRESORERIE, MESSAGE_TRESORERIE_SOUCI, lire_echeancier_tresorerie } from '../functions/src/mcp/outils/tresorerie.js';
import { creerServiceTresorerie, ACTIONS_TRESORERIE, SQL_NOTES_INSTALLEES, SQL_NOTES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECHEANCES, SQL_COPIE, SQL_ECARTS_INSTALLES, SQL_ECARTS_PAYES, SQL_MEME_PAYEE_INSTALLEE, SQL_MEME_PAYEE, SQL_SOCIETES, SQL_SOCIETES_ECRAN, SQL_FOURNISSEURS_LIBRES, SQL_REPETITIONS, ligneBrute } from '../functions/src/base/tresorerie-base.js';
import { ACTIONS_ASSISTANT_TRESORERIE, VOIES_ASSISTANT_TRESORERIE, VUES_ASSISTANT, SQL_ASSISTANT_INSTALLE, SQL_ENTRER_ASSISTANT, SQL_MARQUES_ECHEANCES, SQL_MARQUES_SOCIETES, euros } from '../functions/src/base/tresorerie-assistant.js';
import { construireTableau } from '../functions/src/base/tresorerie-onglets.js';
import { construirePrevision, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import { enCentimes } from '../functions/src/base/tresorerie-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { collections as baseDonnees, MAINTENANT } from './_donnees-essai.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'base_essai', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
const ALICE = 'alice@exemple.test';       // comptes_tresorerie
const TITULAIRE = 'titulaire@exemple.test';
const AUTRE = 'autre@exemple.test';       // super administrateur ou éditeur : hors des deux listes
const JOUR = '2026-12-15';
// Des noms et des numéros pièges sur les lignes de salaires : ils ne doivent sortir nulle part.
const PIEGES = ['Zébulon Piègenom', 'Ursule Piègeux', 'NUM-PIEGE-1', 'NUM-PIEGE-2', 'e-sal-1', 'e-sal-2', 'l-sal-1', 'l-sal-2', 's-sal', 's-sal2', 'r-sal'];

const ligne = (sur) => ({
  echeance_id: 'e1', ligne_id: 'l1', societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: 'F-1', date_piece: '2026-12-01',
  montant_signe: '-100.00', avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
  urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
});
const LIGNES = [
  ligne({}),
  ligne({ echeance_id: 'e2', ligne_id: 'l2', nom: 'Zèbre SARL', numero: 'F-2', montant_signe: '250.50', sens: 'client' }),
  ligne({ echeance_id: 'e-sal-1', ligne_id: 'l-sal-1', societe_id: 's-sal', nom: PIEGES[0], numero: 'NUM-PIEGE-1', montant_signe: '-1500.00', date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
  ligne({ echeance_id: 'e-sal-2', ligne_id: 'l-sal-2', societe_id: 's-sal2', nom: PIEGES[1], numero: 'NUM-PIEGE-2', montant_signe: '-1700.00', date_echeance: '2026-12-28', date_saisie: '2026-12-28', urgent: true }),
  ligne({ echeance_id: 'e3', ligne_id: 'l3', nom: 'Société B', numero: 'F-3', montant_signe: null, date_echeance: null, date_saisie: null }),
];
const MARQUES = new Set(['e-sal-1', 'e-sal-2']);
const marquesEcheances = (lignes) => lignes.map((l) => ({ echeance_id: l.echeance_id, salaires: MARQUES.has(l.echeance_id) }));
const SOCIETES = [
  { id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_id: 'f-interne', fournisseur_nom: 'Fournisseur A', nb_lignes: 1, nb_repetitions: 0, derniere_activite: '2026-12-01' },
  { id: 's-sal', nom: PIEGES[0], sens: 'fournisseur', famille: 'normal', salaires: true, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 2, nb_repetitions: 1, derniere_activite: '2026-11-01' },
  { id: 's-sal2', nom: PIEGES[1], sens: 'fournisseur', famille: 'normal', salaires: true, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 3, nb_repetitions: 0, derniere_activite: '2026-12-02' },
  { id: 's-z', nom: 'Zèbre SARL', sens: 'client', famille: 'normal', salaires: false, fournisseur_id: null, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0, derniere_activite: null },
];
const REPETITIONS = [
  { id: 'r1', societe_id: 's1', societe_nom: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 5, montant: '100.00', moyen: 'virement', avoir: false, prochaine_le: '2027-01-05', arretee: false, montant_prochain: null, nb_lignes: 1, prochaine_ligne: null },
  { id: 'r-sal', societe_id: 's-sal', societe_nom: PIEGES[0], sens: 'fournisseur', periodicite: 'mois', jour: 28, montant: '1500.00', moyen: 'virement', avoir: false, prochaine_le: '2027-01-28', arretee: false, montant_prochain: null, nb_lignes: 2, prochaine_ligne: '2026-12-28' },
  { id: 'r-sal-2', societe_id: 's-sal2', societe_nom: PIEGES[1], sens: 'fournisseur', periodicite: 'mois', jour: 28, montant: '1700.00', moyen: 'virement', avoir: false, prochaine_le: '2026-12-28', arretee: false, montant_prochain: '1800.00', nb_lignes: 3, prochaine_ligne: null },
];
const RESUME = { solde_saisi: '10000.00', date_solde: '2026-12-01', saisi_jour: '2026-12-01', paye_depuis: '0', recu_depuis: '0', solde_calcule: '10000.00', a_payer_fin_mois: '3300.00', nb_sans_date: 1, a_recevoir_fin_mois: '250.50', dont_en_retard: '0', va_rester: '6950.50', fin_mois: '2026-12-31', fin_repetitions: '2027-02-28' };
const SEMAINES = [{ rang: 0, debut: '2026-12-15', fin: '2026-12-20', a_payer: '100.00', a_recevoir: '250.50', solde_fin: '10150.50' }, { rang: 1, debut: '2026-12-21', fin: '2026-12-31', a_payer: '3200.00', a_recevoir: '0', solde_fin: '6950.50' }];
const PREVISION_LIGNES = LIGNES.filter((l) => l.montant_signe !== null).map((l) => ({ ...l, est_regle: false, delegation: false, depuis_saisie: false }));
const DONNEES = { lignes: LIGNES, societes: SOCIETES, repetitions: REPETITIONS, resume: RESUME, semaines: SEMAINES, previsionLignes: PREVISION_LIGNES };

/** Faux `pg` : `erreur` = { sql, code, message } ; `installe` = réponse de la question d'installation ; `ouvert` = la personne est dans la liste de la base. */
function fausseBase({ donnees = DONNEES, installe = { tresorerie: true, assistant: true }, listee = true, erreur = null, marques = null } = {}) {
  const journal = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push(sql);
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role|savepoint|release)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (erreur && sql === erreur.sql) throw Object.assign(new Error(erreur.message ?? 'boum'), { code: erreur.code, ...(erreur.detail ? { detail: erreur.detail } : {}) });
        if (sql === SQL_ASSISTANT_INSTALLE) return { rows: [installe] };
        if (sql === SQL_ENTRER_ASSISTANT) {
          if (!listee) throw Object.assign(new Error('Accès refusé.'), { code: 'P0001', detail: 'acces_refuse' });
          return { rows: [{ qui: ALICE }] };
        }
        if (sql === SQL_ACCES) return { rows: [{ ouvert: listee }] };
        const lues = {
          [SQL_AUJOURDHUI]: [{ aujourdhui: JOUR }], [SQL_NOTES_INSTALLEES]: [{ installee: donnees.notes !== undefined }], [SQL_NOTES]: donnees.notes ?? [], [SQL_ECHEANCES]: donnees.lignes, [SQL_COPIE]: [{}], [SQL_ECARTS_INSTALLES]: [{ installee: (donnees.ecarts ?? null) !== null }], [SQL_ECARTS_PAYES]: donnees.ecarts ?? [],
          [SQL_MEME_PAYEE_INSTALLEE]: [{ installee: (donnees.memes ?? null) !== null }], [SQL_MEME_PAYEE]: donnees.memes ?? [],
          [SQL_MARQUES_ECHEANCES]: marques ?? marquesEcheances(donnees.lignes), [SQL_MARQUES_SOCIETES]: marques ?? donnees.societes.map((s) => ({ id: s.id, salaires: s.salaires })),
          [SQL_PREVISION]: donnees.resume ? [donnees.resume] : [], [SQL_PREVISION_SEMAINES]: donnees.semaines, [SQL_PREVISION_LIGNES]: donnees.previsionLignes,
          [SQL_SOCIETES_ECRAN]: donnees.societes, [SQL_FOURNISSEURS_LIBRES]: [{ id: 'f9', nom: 'Libre' }], [SQL_REPETITIONS]: donnees.repetitions, [SQL_SOCIETES]: donnees.societes,
        };
        if (!Object.hasOwn(lues, sql)) throw new Error(`requête inattendue : ${sql} ${valeurs ?? ''}`);
        return { rows: lues[sql] };
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures: () => ouvertures };
}

function service({ base = fausseBase(), tresorerie = [ALICE], titulaires = [TITULAIRE] } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceTresorerie({
    lireConfiguration: async () => { lectures += 1; return CONFIG; }, ouvrirConnexion: base.ouvrir, comptesTresorerie: tresorerie, comptesTitulaires: titulaires,
    journal: (e) => evenements.push(e),
  });
  return { s, base, evenements, lectures: () => lectures };
}
const CLAUDE = { voie: 'assistant_claude', email: ALICE };
const lireAssistant = (p, action, args = {}) => p.s.executer(CLAUDE, { action, ...args });
const TABLEAU = 'tresorerie_lire_tableau';
const PREVISION = 'tresorerie_lire_prevision';
const SOC = 'tresorerie_lire_societes';
const REP = 'tresorerie_lire_repetitions';
const rien = (p) => { assert.equal(p.lectures(), 0, 'configuration non lue'); assert.equal(p.base.ouvertures(), 0, 'aucune connexion'); };

// ————— Le vrai gestionnaire HTTP —————
const STATIQUES = { lecture: 'A', ecriture: 'B', complet: 'C', n8n: 'D', 'claude-code': 'E' };
const jetonStatique = (profil) => `cia_${STATIQUES[profil].repeat(43)}`;
const OAUTH = { [`oa_${'1'.repeat(40)}`]: ALICE, [`oa_${'2'.repeat(40)}`]: TITULAIRE, [`oa_${'3'.repeat(40)}`]: AUTRE, [`oa_${'4'.repeat(40)}`]: 'jerome.chevalier@exemple.test' };
const oauthDe = (email) => Object.keys(OAUTH).find((k) => OAUTH[k] === email);
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

async function demarrer({ ecran = { modules: ['tresorerie'] }, comptesTresorerie = [ALICE], comptesTitulaires = [TITULAIRE], tresorerie = service().s, journal = () => {}, outils } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(baseDonnees);
  if (ecran) collections.reglages_maison = [{ id: 'ecran', personnes: [], ...structuredClone(ecran) }];
  const donnees = creerAccesMemoire(collections);
  const entrees = Object.keys(STATIQUES).map((profil) => ({ jeton: `essai-${profil}`, acteur: `essai-${profil}`, profil: profil === 'n8n' ? 'complet' : profil, empreinte: empreinte(jetonStatique(profil)), actif: true }));
  const magasin = creerMagasin({ lire: async () => JSON.stringify(entrees), dureeCacheMs: 0 });
  const oauth = {
    traiter: async () => false,
    verifierAcces: async (bearer) => (OAUTH[bearer] ? { jeton: `google_${bearer.slice(3, 9)}`, acteur: 'claude-ai-essai', profil: 'complet', email: OAUTH[bearer], actif: true } : null),
  };
  const gestionnaire = creerGestionnaire({
    magasin, donnees, oauth, limiteur: creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() }), outilsTresorerie: OUTILS_TRESORERIE, tresorerie: () => tresorerie,
    comptesTresorerie, comptesTitulaires, maintenant: () => MAINTENANT.getTime(), journal, ...(outils ? { outils } : {}),
  });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      try { req.body = JSON.parse(Buffer.concat(m).toString('utf8')); } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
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
  const lister = async (bearer) => (await rpc({ method: 'tools/list' }, bearer)).result.tools.map((t) => t.name);
  const appeler = async (name, bearer, args = {}) => {
    const c = await rpc({ method: 'tools/call', params: { name, arguments: args } }, bearer);
    if (c.error) return { isError: true, texte: c.error.message };
    return { isError: !!c.result.isError, texte: c.result.content?.[0]?.text ?? '' };
  };
  return { lister, appeler };
}
const NOMS = ['lire_echeancier_tresorerie', 'lire_solde_a_venir_tresorerie', 'lister_societes_tresorerie', 'lister_depenses_qui_reviennent_tresorerie'];
const tresoreriDe = (liste) => liste.filter((n) => /tresorerie/.test(n));

describe('Outils et module', () => {
  test('M1.1 le catalogue : exactement 4 outils, dans l\'ordre, « Lecture seule » dans chaque description', () => {
    assert.deepEqual(OUTILS_TRESORERIE.map((o) => o.nom), NOMS);
    for (const o of OUTILS_TRESORERIE) assert.match(o.description, /Lecture seule/);
  });
  test('M1.2 module allumé, personne autorisée connectée par Google : les 4 outils, sans autre réglage ; un appel répond', async () => {
    const s = await demarrer();
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(ALICE))), NOMS);
    const r = await s.appeler('lire_echeancier_tresorerie', oauthDe(ALICE), { mois: '2026-12' });
    assert.equal(r.isError, false, r.texte);
    assert.equal(JSON.parse(r.texte).total_lignes, 4);
  });
  test('M1.3 module éteint ou absent de la liste : aucun outil ; un champ « tresorerie_assistant » ne change rien', async () => {
    for (const modules of [[], ['courrier'], 'pas-une-liste']) assert.deepEqual(tresoreriDe(await (await demarrer({ ecran: { modules } })).lister(oauthDe(ALICE))), []);
    assert.deepEqual(tresoreriDe(await (await demarrer({ ecran: { modules: ['courrier'], tresorerie_assistant: true } })).lister(oauthDe(ALICE))), []);
    assert.deepEqual(tresoreriDe(await (await demarrer({ ecran: { modules: ['tresorerie'], tresorerie_assistant: false } })).lister(oauthDe(ALICE))), NOMS);
  });
  test('M1.4 champ « modules » absent : la liste est celle d\'avant, au caractère près, sans lire les listes de personnes', async () => {
    let appels = 0;
    const compter = async () => { appels += 1; return [ALICE]; };
    const s = await demarrer({ ecran: {}, comptesTresorerie: compter, comptesTitulaires: compter });
    const reference = JSON.parse(readFileSync(new URL('./fixtures/tools-list-complet.json', import.meta.url), 'utf8')).map((t) => t.name);
    assert.deepEqual(await s.lister(oauthDe(ALICE)), reference);
    assert.equal(appels, 0);
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsTresorerie: OUTILS_TRESORERIE, reglage: { etat: 'present' }, tresorier: true }).some((o) => /tresorerie/.test(o.nom)), false);
  });
  test('module réservé au titulaire : une personne de la trésorerie non titulaire n\'a rien ; le titulaire a les 4', async () => {
    const s = await demarrer({ ecran: { modules: ['tresorerie'], modules_jerome_seul: ['tresorerie'], comptes_jerome_seul: [TITULAIRE] } });
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(ALICE))), []);
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(TITULAIRE))), NOMS);
  });
});

describe('Identité et droits', () => {
  test('M1.6 jeton fixe (chaque profil) : aucun outil, même avec une liste qui contient tout le monde', async () => {
    const s = await demarrer();
    for (const profil of Object.keys(STATIQUES)) assert.deepEqual(tresoreriDe(await s.lister(jetonStatique(profil))), [], profil);
  });
  test('M1.7 connexion Google hors des deux listes (profil complet, super administrateur) : aucun outil, appel refusé', async () => {
    const s = await demarrer();
    for (const email of [AUTRE, 'jerome.chevalier@exemple.test']) {
      assert.deepEqual(tresoreriDe(await s.lister(oauthDe(email))), []);
      assert.equal((await s.appeler('lire_echeancier_tresorerie', oauthDe(email))).isError, true);
    }
  });
  test('M1.8 liste de la trésorerie ou liste des titulaires : les 4 outils', async () => {
    const s = await demarrer();
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(ALICE))), NOMS);
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(TITULAIRE))), NOMS);
  });
  test('M1.9 e-mail hors liste par une voie d\'assistant : « réservé », configuration non lue, aucune connexion', async () => {
    for (const voie of VOIES_ASSISTANT_TRESORERIE) {
      const p = service();
      await assert.rejects(p.s.executer({ voie, email: AUTRE }, { action: TABLEAU }), (e) => e.code === 'tresorerie_droit_refuse' && /réservé aux personnes autorisées/.test(e.message));
      rien(p);
    }
  });
  test('M1.10 voie « assistant » sans nom, n8n, robots : « Accès à la base refusé. », aucune connexion', async () => {
    for (const voie of ['assistant', 'n8n', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'routine', 'robot_copie', 'robot_regles', undefined]) {
      const p = service();
      for (const action of ACTIONS_ASSISTANT_TRESORERIE) await assert.rejects(p.s.executer({ voie, email: ALICE }, { action }), (e) => e.code === 'voie_refusee' && e.message === 'Accès à la base refusé.');
      rien(p);
    }
  });
  test('M1.11 argument inconnu refusé ; le service reçoit l\'e-mail et la voie du jeton', async () => {
    const recus = [];
    const s = await demarrer({ tresorerie: { executer: async (appelant, demande) => { recus.push({ appelant, demande }); return { ok: true }; } } });
    for (const args of [{ voie: 'navigateur' }, { email: TITULAIRE }, { utilisateur: TITULAIRE }, { action: 'tresorerie_regler' }]) {
      assert.equal((await s.appeler('lire_echeancier_tresorerie', oauthDe(ALICE), args)).isError, true, JSON.stringify(args));
    }
    assert.equal(recus.length, 0);
    assert.equal((await s.appeler('lire_echeancier_tresorerie', oauthDe(ALICE), { vue: 'en_retard' })).isError, false);
    assert.deepEqual(recus, [{ appelant: { voie: 'assistant_claude', email: ALICE }, demande: { vue: 'en_retard', action: TABLEAU } }]);
  });
  test('M1.12 fiche de la maison illisible : aucun outil', async () => {
    const panne = async () => { throw new Error('fiche illisible'); };
    const s = await demarrer({ comptesTresorerie: panne, comptesTitulaires: panne });
    for (const email of [ALICE, TITULAIRE]) assert.deepEqual(tresoreriDe(await s.lister(oauthDe(email))), []);
  });
  test('M1.13 personne retirée de la liste : à l\'appel suivant les outils ont disparu', async () => {
    let liste = [ALICE];
    const s = await demarrer({ comptesTresorerie: async () => liste });
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(ALICE))), NOMS);
    liste = [];
    assert.deepEqual(tresoreriDe(await s.lister(oauthDe(ALICE))), []);
  });
});

describe('Aucune écriture', () => {
  test('M1.14 toute action hors des 4 lectures, par chaque voie d\'assistant : refus avant la configuration', async () => {
    const autres = ACTIONS_TRESORERIE.filter((a) => !ACTIONS_ASSISTANT_TRESORERIE.includes(a));
    assert.ok(autres.length > 30, 'la liste entière est bien parcourue');
    for (const voie of VOIES_ASSISTANT_TRESORERIE) {
      const p = service();
      for (const action of [...autres, 'inconnue', undefined]) await assert.rejects(p.s.executer({ voie, email: TITULAIRE }, { action }), (e) => e.code === 'voie_refusee', String(action));
      rien(p);
    }
  });
  test('M1.15 les 4 lectures ouvrent une transaction en lecture seule, entrent par la porte de l\'assistant, jamais par celle de l\'écran', async () => {
    for (const action of ACTIONS_ASSISTANT_TRESORERIE) {
      const p = service();
      await lireAssistant(p, action);
      const begins = p.base.journal.filter((x) => x.startsWith('begin'));
      assert.deepEqual(begins, ['begin isolation level repeatable read read only'], action);
      assert.ok(p.base.journal.includes(SQL_ENTRER_ASSISTANT) && !p.base.journal.includes(SQL_ACCES), action);
    }
  });
  test('M1.16 le fichier des outils : aucun nom d\'action d\'écriture, aucun import de base/', () => {
    const texte = readFileSync(new URL('../functions/src/mcp/outils/tresorerie.js', import.meta.url), 'utf8');
    for (const action of ACTIONS_TRESORERIE.filter((a) => !ACTIONS_ASSISTANT_TRESORERIE.includes(a))) assert.ok(!new RegExp(`\\b${action}\\b`).test(texte), action);
    assert.ok(!/from\s+'[^']*base\//.test(texte));
  });
});

describe('Contenu', () => {
  test('M1.21 échéancier : totaux, vues, onglets et nombre de lignes sont ceux de construireTableau (les 9 vues)', async () => {
    const sansSalaires = LIGNES.filter((l) => !MARQUES.has(l.echeance_id));
    for (const lignes of [LIGNES, sansSalaires]) {
      const p = service({ base: fausseBase({ donnees: { ...DONNEES, lignes } }) });
      for (const vue of VUES_ASSISTANT) {
        const r = await lireAssistant(p, TABLEAU, { vue });
        const duMois = ['tout', 'a_payer', 'a_recevoir'].includes(vue);
        const t = construireTableau(lignes.map(ligneBrute), { aujourdhui: JOUR, vue: duMois ? 'mois' : vue });
        assert.deepEqual(r.totaux, { a_payer: euros(t.totaux.a_payer), a_recevoir: euros(t.totaux.a_recevoir), delegation: euros(t.totaux.delegation) }, vue);
        for (const v of VUES_ASSISTANT) assert.deepEqual(r.vues[v], { nb: t.vues[v].nb, nb_lignes: t.vues[v].nb_lignes, total: euros(t.vues[v].total) }, `${vue} ${v}`);
        assert.deepEqual(r.onglets, t.onglets);
        assert.deepEqual(r.bandeau, { nb: t.bandeau.nb, total: euros(t.bandeau.total) });
        const attendues = duMois && vue !== 'tout' ? t.lignes.filter((l) => l.boutons.includes(vue)) : t.lignes;
        const salaires = attendues.filter((l) => MARQUES.has(l.echeance_id)).length;
        assert.equal(r.total_lignes, attendues.length - Math.max(0, salaires - 1), vue);
      }
    }
  });
  test('M1.22 chaque réponse a exactement les clés prévues ; un champ ajouté à la porte ne sort pas', async () => {
    const donnees = {
      ...DONNEES, lignes: LIGNES.map((l) => ({ ...l, champ_neuf: 'secret-neuf' })), societes: SOCIETES.map((s) => ({ ...s, champ_neuf: 'secret-neuf' })),
      repetitions: REPETITIONS.map((r) => ({ ...r, champ_neuf: 'secret-neuf' })), previsionLignes: PREVISION_LIGNES.map((l) => ({ ...l, champ_neuf: 'secret-neuf' })),
    };
    const p = service({ base: fausseBase({ donnees }) });
    const cles = (o) => Object.keys(o).sort();
    const t = await lireAssistant(p, TABLEAU);
    assert.deepEqual(cles(t), ['aujourdhui', 'bandeau', 'lignes', 'limite', 'mois', 'mois_courant', 'onglets', 'page', 'total_lignes', 'totaux', 'tronque', 'vue', 'vues']);
    for (const l of t.lignes) assert.deepEqual(cles(l), ['a_confirmer', 'date_a_verifier', 'date_piece', 'ecart_paye', 'echeance', 'echeance_id', 'etat', 'etiquette', 'ligne_id', 'meme_payee', 'montant', 'moyen', 'nb_parts', 'nom', 'note', 'numero', 'origine', 'paye_en', 'rang', 'regle_le', 'report', 'sans_date', 'sans_montant', 'sens', 'urgent']);
    const pr = await lireAssistant(p, PREVISION, { detail: true });
    assert.deepEqual(cles(pr), ['a_payer_fin_mois', 'a_recevoir_fin_mois', 'aujourdhui', 'dont_en_retard', 'fin_mois', 'fin_repetitions', 'lignes', 'nb_a_recevoir_sans_date', 'nb_sans_date', 'paye_depuis', 'recu_depuis', 'rubriques', 'saisie', 'semaines', 'solde_calcule', 'va_rester']);
    for (const l of Object.values(pr.lignes)) assert.deepEqual(cles(l), ['a_confirmer', 'date_echeance', 'echeance_id', 'en_retard', 'montant', 'nom', 'numero', 'regle', 'urgent']);
    for (const s of pr.semaines) assert.deepEqual(cles(s), ['a_payer', 'a_recevoir', 'debut', 'fin', 'rang', 'solde_fin']);
    const so = await lireAssistant(p, SOC);
    assert.deepEqual(cles(so), ['societes']);
    for (const s of so.societes) assert.deepEqual(cles(s), ['derniere_activite', 'fournisseur_nom', 'id', 'nb_lignes', 'nb_repetitions', 'nb_societes', 'nom', 'sens']);
    const re = await lireAssistant(p, REP);
    assert.deepEqual(cles(re), ['aujourdhui', 'repetitions']);
    for (const r of re.repetitions) assert.deepEqual(cles(r), ['arretee', 'avoir', 'id', 'jour', 'montant', 'montant_prochain', 'moyen', 'nb_lignes', 'periodicite', 'prochaine_le', 'prochaine_ligne', 'sens', 'societe_nom']);
    assert.ok(!JSON.stringify([t, pr, so, re]).includes('secret-neuf'));
  });
  test('M1.22 écart d\'un montant payé (199) : en euros sur une ligne ordinaire, null sur la ligne « Salaires »', async () => {
    const payees = LIGNES.map((l) => (['e1', 'e-sal-1', 'e-sal-2'].includes(l.echeance_id) ? { ...l, regle_le: '2026-12-10' } : l));
    const ecarts = ['l1', 'l-sal-1'].map((id) => ({ ligne_id: id, nb_parts: 1, montant_paye: '100.00', total_ligne: '100.00', montant_facture: '90.00', ecart: '10.00', sens_change: false }));
    const r = await lireAssistant(service({ base: fausseBase({ donnees: { ...DONNEES, lignes: payees, ecarts } }) }), TABLEAU);
    assert.deepEqual(r.lignes.find((l) => l.ligne_id === 'l1').ecart_paye, { paye: '100.00', total: '100.00', facture: '90.00', ecart: '10.00', parts: 1, sens_change: false });
    assert.equal(r.lignes.find((l) => l.nom === 'Salaires').ecart_paye, null);
  });
  test('B14 « même facture payée » : liste de colonnes fermée, montant en euros ; absente : nul (200)', async () => {
    const memes = [{ ligne_gardee_id: 'l1', ligne_payee_id: 'l-sal-1', payee_le: '2026-12-10', deux_payees: false, report_possible: true, gardee_echeance: '2026-12-20', payee_montant: '100.00', payee_moyen: 'cheque' }];
    const r = await lireAssistant(service({ base: fausseBase({ donnees: { ...DONNEES, memes } }) }), TABLEAU);
    assert.deepEqual(r.lignes.find((l) => l.ligne_id === 'l1').meme_payee, { role: 'gardee', autre_ligne_id: 'l-sal-1', payee_le: '2026-12-10', deux_payees: false, report_possible: true, echeance_gardee: '2026-12-20', montant: '100.00', moyen: 'cheque' });
    assert.equal(r.lignes.find((l) => l.nom === 'Salaires').meme_payee, null);
    const sans = await lireAssistant(service(), TABLEAU);
    assert.ok(sans.lignes.every((l) => l.meme_payee === null));
  });
  test('M1.23 montants en texte à 2 décimales avec le signe ; absent = null, jamais zéro', async () => {
    assert.deepEqual([euros(-10000), euros(25050), euros(5), euros(-5), euros(0), euros(null), euros(undefined)], ['-100.00', '250.50', '0.05', '-0.05', '0.00', null, null]);
    assert.throws(() => euros(1.5));
    const r = await lireAssistant(service(), TABLEAU);
    assert.deepEqual(r.lignes.map((l) => l.montant).sort(), ['-100.00', '-3200.00', '250.50', null].sort());
  });
  test('M1.24 pagination (100 par défaut, 200 au plus, coupe toujours dite) ; recherche sans accents ni casse, totaux de la vue entière', async () => {
    const beaucoup = Array.from({ length: 130 }, (_, i) => ligne({ echeance_id: `n${i}`, ligne_id: `m${i}`, numero: `F-${i}` }));
    const p = service({ base: fausseBase({ donnees: { ...DONNEES, lignes: beaucoup } }) });
    const un = await lireAssistant(p, TABLEAU);
    assert.deepEqual([un.lignes.length, un.limite, un.page, un.total_lignes, un.tronque], [100, 100, 1, 130, true]);
    const deux = await lireAssistant(p, TABLEAU, { page: 2 });
    assert.deepEqual([deux.lignes.length, deux.total_lignes, deux.tronque], [30, 130, false]);
    const tout = await lireAssistant(p, TABLEAU, { limite: 200 });
    assert.deepEqual([tout.lignes.length, tout.tronque], [130, false]);
    for (const args of [{ limite: 201 }, { limite: 0 }, { page: 0 }, { limite: 1.5 }, { recherche: 'x'.repeat(201) }]) await assert.rejects(lireAssistant(p, TABLEAU, args), (e) => e.code === 'demande_invalide');
    const q = service();
    const entier = await lireAssistant(q, TABLEAU);
    const r = await lireAssistant(q, TABLEAU, { recherche: 'ZEBRE' });
    assert.deepEqual([r.total_lignes, r.lignes[0].nom], [1, 'Zèbre SARL']);
    assert.deepEqual([r.totaux, r.vues], [entier.totaux, entier.vues]);
    assert.equal((await lireAssistant(q, TABLEAU, { recherche: 'f-3' })).total_lignes, 1);
  });
  test('M1.25 mois hors plage ou mal écrit, vue inconnue : « Demande invalide. »', async () => {
    for (const args of [{ mois: '2026-13' }, { vue: 'urgent' }, { vue: 'mois' }, { inconnu: 1 }]) {
      const p = service();
      await assert.rejects(lireAssistant(p, TABLEAU, args), (e) => e.code === 'demande_invalide' && e.message === 'Demande invalide.');
      rien(p);
    }
    await assert.rejects(lireAssistant(service(), TABLEAU, { mois: '1999-01' }), (e) => e.code === 'demande_invalide');
  });
  test('M1.26 solde à venir : les chiffres de la porte ; sans solde saisi null ; sans detail ni lignes ni rubriques', async () => {
    const r = await lireAssistant(service(), PREVISION);
    const t = construirePrevision({ aujourdhui: JOUR, resume: RESUME, semaines: SEMAINES, lignes: PREVISION_LIGNES }, enCentimes);
    assert.equal(r.va_rester, euros(t.va_rester));
    assert.equal(r.a_payer_fin_mois, euros(t.a_payer_fin_mois));
    assert.deepEqual(r.saisie, { montant: '10000.00', date: '2026-12-01', saisi_jour: '2026-12-01' });
    assert.ok(!('lignes' in r) && !('rubriques' in r));
    const vide = await lireAssistant(service({ base: fausseBase({ donnees: { ...DONNEES, resume: { fin_mois: '2026-12-31', nb_sans_date: 0 }, semaines: [], previsionLignes: [] } }) }), PREVISION);
    assert.deepEqual([vide.saisie, vide.va_rester, vide.solde_calcule, vide.a_payer_fin_mois], [null, null, null, null]);
  });
  test('SF-5 l’assistant ne rend plus la famille (sociétés et échéancier), ni dans la description de l’outil', async () => {
    const societes = SOCIETES.map((s) => ({ ...s, famille: 'cotisations' }));
    const p = service({ base: fausseBase({ donnees: { ...DONNEES, societes, lignes: LIGNES.map((l) => ({ ...l, famille: 'tva' })) } }) });
    const reponses = [await lireAssistant(p, SOC), await lireAssistant(p, TABLEAU)];
    assert.doesNotMatch(JSON.stringify(reponses), /famille|cotisations|"tva"/i);
    const { lister_societes_tresorerie: outil } = await import('../functions/src/mcp/outils/tresorerie.js');
    assert.doesNotMatch(outil.description, /famille/i);
  });
  test('M1.27 sociétés et dépenses qui reviennent : les lignes de la porte, les salaires regroupés', async () => {
    const so = (await lireAssistant(service(), SOC)).societes;
    assert.deepEqual(so.map((s) => s.nom), ['Salaires', 'Société A', 'Zèbre SARL']);
    assert.deepEqual(so[0], { id: null, nom: 'Salaires', sens: 'fournisseur', fournisseur_nom: null, nb_lignes: 5, nb_repetitions: 1, derniere_activite: '2026-12-02', nb_societes: 2 });
    assert.equal(so[1].nb_societes, 1);
    const re = (await lireAssistant(service(), REP)).repetitions;
    assert.deepEqual(re.map((r) => r.societe_nom), ['Salaires', 'Société A']);
    assert.deepEqual(re[0], { id: null, societe_nom: 'Salaires', sens: 'fournisseur', periodicite: 'mois', jour: 28, montant: '3200.00', montant_prochain: '3300.00', moyen: 'virement', avoir: false, prochaine_le: '2026-12-28', arretee: false, nb_lignes: 5, prochaine_ligne: '2026-12-28' });
  });
  test('252 l\'assistant rend la « note » d\'une ligne et la trouve par la recherche ; la ligne « Salaires » n\'en montre jamais', async () => {
    const notes = [{ ligne_id: 'l1', note: 'Situation de chantier n° 5' }, { ligne_id: 'l-sal-1', note: PIEGES[0] }];
    const q = service({ base: fausseBase({ donnees: { ...DONNEES, notes } }) });
    const r = await lireAssistant(q, TABLEAU, { recherche: 'SITUATION de' });
    assert.deepEqual(r.lignes.map((l) => [l.ligne_id, l.note]), [['l1', 'Situation de chantier n° 5']]);
    const tout = await lireAssistant(q, TABLEAU);
    assert.equal(tout.lignes.find((l) => l.nom === 'Salaires').note, null);
    assert.ok(!JSON.stringify(tout).includes(PIEGES[0]));
    assert.equal((await lireAssistant(q, TABLEAU, { recherche: PIEGES[0] })).total_lignes, 0);
  });
  test('M1.28 aucun nom, numéro ni identifiant d\'une ligne de salaires ne sort, ni par la recherche ; une ligne « Salaires » porte la somme', async () => {
    const reponses = [];
    for (const vue of VUES_ASSISTANT) reponses.push(await lireAssistant(service(), TABLEAU, { vue }));
    reponses.push(await lireAssistant(service(), PREVISION), await lireAssistant(service(), PREVISION, { detail: true }), await lireAssistant(service(), SOC), await lireAssistant(service(), REP));
    for (const recherche of [PIEGES[0], 'piegenom', 'PIEGE', 'NUM-PIEGE-1', 'ursule']) {
      const r = await lireAssistant(service(), TABLEAU, { recherche });
      assert.equal(r.total_lignes, 0, recherche);
      reponses.push(r);
    }
    const texte = JSON.stringify(reponses);
    for (const piege of [...PIEGES, 'Piège']) assert.ok(!texte.includes(piege), piege);
    const t = await lireAssistant(service(), TABLEAU);
    const s = t.lignes.find((l) => l.nom === 'Salaires');
    assert.deepEqual([s.montant, s.nb_parts, s.numero, s.date_piece, s.echeance_id, s.ligne_id, s.origine, s.rang, s.urgent], ['-3200.00', 2, null, null, null, null, null, 1, true]);
    assert.equal(t.totaux.a_payer, '3300.00');
    assert.deepEqual(t.lignes.map((l) => l.nom), ['Salaires', 'Société A', 'Société B', 'Zèbre SARL'], 'rangée d\'après « Salaires », pas à la place d\'un membre');
    const p = await lireAssistant(service(), PREVISION, { detail: true });
    assert.deepEqual(p.lignes['salaires-1'], { echeance_id: 'salaires-1', nom: 'Salaires', numero: null, montant: '-3200.00', date_echeance: '2026-12-28', regle: false, urgent: true, a_confirmer: false, en_retard: false });
    assert.deepEqual(p.rubriques.a_payer, ['e1', 'salaires-1']);
  });
  test('M1.28 fermé par défaut : sans la marque (colonne absente, nulle, identifiant introuvable), rien ne sort, pour chaque outil', async () => {
    const cas = [
      (l) => l.map((x) => ({ echeance_id: x.echeance_id })), (l) => l.map((x) => ({ ...x, salaires: null })), () => [],
    ];
    for (const action of [TABLEAU, PREVISION, REP]) {
      for (const casse of cas) {
        const marques = casse(action === REP ? SOCIETES.map((s) => ({ id: s.id, salaires: s.salaires })) : marquesEcheances(LIGNES));
        const p = service({ base: fausseBase({ marques }) });
        await assert.rejects(lireAssistant(p, action, action === PREVISION ? { detail: true } : {}), (e) => e.code === 'erreur_base' && !/Piège/.test(e.message), action);
      }
    }
    const societes = SOCIETES.map(({ salaires, ...s }) => s);
    await assert.rejects(lireAssistant(service({ base: fausseBase({ donnees: { ...DONNEES, societes }, marques: [] }) }), SOC), (e) => e.code === 'erreur_base');
  });
});

describe('Journal, pannes, base sans trésorerie', () => {
  test('M1.30 données pièges : rien dans le journal, appel réussi ou raté', async (t) => {
    // Le journal du serveur note l'âge du processus (demarrageMs) : une mesure du hasard, qui vaut parfois 1500 comme un montant piège. On la fige.
    t.mock.method(process, 'uptime', () => 0.5);
    const sorties = [];
    const ecrire = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
    const p = service({ base: fausseBase() });
    const q = service({ base: fausseBase({ erreur: { sql: SQL_ECHEANCES, code: 'XX000', message: `valeur ${PIEGES[0]} 1500.00` } }) });
    const http = [];
    const s = await demarrer({ tresorerie: q.s, journal: (e) => http.push(e) });
    process.stderr.write = (x, ...r) => { sorties.push(String(x)); return ecrire.err(x, ...r); };
    try {
      await lireAssistant(p, TABLEAU, { recherche: PIEGES[0], mois: '2026-12' });
      await assert.rejects(lireAssistant(q, TABLEAU, { recherche: PIEGES[0] }));
      await s.appeler('lire_echeancier_tresorerie', oauthDe(ALICE), { recherche: PIEGES[0] });
    } finally { process.stderr.write = ecrire.err; }
    assert.equal(http[0].demarrageMs, 500, 'la mesure est bien figée');
    const texte = JSON.stringify([p.evenements, q.evenements, http, sorties]);
    for (const piege of [PIEGES[0], '1500', ALICE, 'NUM-PIEGE', '2026-12']) assert.ok(!texte.includes(piege), piege);
  });
  test('M1.31 une erreur de la base qui cite une valeur : phrase fixe, rien au journal ; une erreur imprévue aussi', async () => {
    const p = service({ base: fausseBase({ erreur: { sql: SQL_ECHEANCES, code: 'XX000', message: `valeur ${PIEGES[0]}` } }) });
    await assert.rejects(lireAssistant(p, TABLEAU), (e) => e.message === 'La base a un souci, réessaie dans un instant.');
    assert.ok(!JSON.stringify(p.evenements).includes(PIEGES[0]));
    await assert.rejects(lire_echeancier_tresorerie.executer({ acteur: 'claude-ai-x', email: ALICE, tresorerie: () => ({ executer: async () => { throw new TypeError(PIEGES[0]); } }) }), (e) => e.message === MESSAGE_TRESORERIE_SOUCI);
  });
  test('M1.32 base sans trésorerie, sans la migration, personne absente de la base, base vide, pas branchée : la phrase écrite', async () => {
    const phrase = async (p) => lireAssistant(p, TABLEAU).then(() => 'réponse', (e) => e.message);
    assert.equal(await phrase(service({ base: fausseBase({ installe: { tresorerie: false, assistant: false } }) })), 'La trésorerie n\'est pas encore installée dans la base de cette maison.');
    assert.equal(await phrase(service({ base: fausseBase({ installe: { tresorerie: true, assistant: false } }) })), 'La lecture par l\'assistant n\'est pas encore installée dans la base de cette maison.');
    assert.equal(await phrase(service({ base: fausseBase({ listee: false }) })), 'Cet écran est réservé aux personnes autorisées.');
    const sansBase = creerServiceTresorerie({ lireConfiguration: async () => { throw new Error('absente'); }, ouvrirConnexion: fausseBase().ouvrir, comptesTresorerie: [ALICE], comptesTitulaires: [] });
    await assert.rejects(sansBase.executer(CLAUDE, { action: TABLEAU }), (e) => e.message === 'La base n\'est pas encore branchée.');
    const vide = { lignes: [], societes: [], repetitions: [], resume: { fin_mois: '2026-12-31', nb_sans_date: 0 }, semaines: [], previsionLignes: [] };
    const p = service({ base: fausseBase({ donnees: vide }) });
    const t = await lireAssistant(p, TABLEAU);
    assert.deepEqual([t.lignes, t.total_lignes, t.vues.tout.nb, t.totaux.a_payer], [[], 0, 0, '0.00']);
    assert.deepEqual((await lireAssistant(p, SOC)).societes, []);
    assert.deepEqual((await lireAssistant(p, REP)).repetitions, []);
    assert.equal((await lireAssistant(p, PREVISION)).va_rester, null);
  });
});
