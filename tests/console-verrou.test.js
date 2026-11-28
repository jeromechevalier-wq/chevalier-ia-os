// Le verrou de la Console (`console_active`, 28/11/2026, docs/console.md section 15) : une deuxième ceinture, en plus de l'identité.
// La Console ne s'allume que si la fiche reglages_maison/maison a `console_active === true` (strictement). Un test par critère, le nom commence par son numéro (VC1…).
// VC11 (règles, émulateur) : tests/regles.test.js. Dépôt public : adresses et projets inventés seulement.
import './_fiche-essai.js';
import { test, describe, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brancherFicheEssai, FICHE_ESSAI, FICHE_INVENTEE, avecProjet } from './_reglages-maison-essai.js';
import { validerReglagesMaison, consoleActive, remplacerSourcePourEssais, lireReglagesMaison } from '../functions/src/securite/reglages-maison.js';
import {
  creerAppelConsole, creerAppelConsoleVersions, creerAppelConsoleBatiments, creerAppelConsoleConformite, verifierAccesConsole, ligneDeJournalConsole,
} from '../functions/src/console/appel.js';
import { creerPorteRobotConformite, ligneDeJournalRobot } from '../functions/src/console/conformite.js';
import { releverBatiments, ligneDeJournalReleve } from '../functions/src/console/releve.js';

const racine = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(`${racine}${chemin}`, 'utf8');

const ADMIN = 'admin@exemple.test'; // « Jérôme » de FICHE_INVENTEE
const demande = (token) => ({ auth: token === undefined ? undefined : { token }, data: {} });
const ADMIN_VERIFIE = demande({ email: ADMIN, email_verified: true });
const SANS_VERROU = (() => { const f = { ...FICHE_INVENTEE }; delete f.console_active; return Object.freeze(f); })();
const avecVerrou = (valeur) => ({ ...FICHE_INVENTEE, console_active: valeur });

/** Les 4 fonctions appelables de la Console, avec des lectures comptées (aucune ne doit tourner verrou fermé). */
function quatreAppels({ verrou, journal } = {}) {
  const lu = { versions: 0, batiments: 0, conformite: 0 };
  const extra = { ...(verrou ? { verrou } : {}), ...(journal ? { journal } : {}) };
  const appels = {
    etat: creerAppelConsole({ version: '9.9.9', ...extra }),
    versions: creerAppelConsoleVersions({ lireVersions: async () => { lu.versions += 1; return { version_reference: '9.9.9', batiments: [] }; }, ...extra }),
    batiments: creerAppelConsoleBatiments({ lireBatiments: async () => { lu.batiments += 1; return { maisons: [] }; }, ...extra }),
    conformite: creerAppelConsoleConformite({ lireConformite: async () => { lu.conformite += 1; return { passage: null, lignes: [], motifs: [] }; }, ...extra }),
  };
  return { appels, lu };
}
const ATTENDU = {
  etat: { version: '9.9.9', serveur: 'ok', plateforme: 'projet-essai-verrou' },
  versions: { version_reference: '9.9.9', batiments: [] },
  batiments: { maisons: [] },
  conformite: { passage: null, lignes: [], motifs: [] },
};
const introuvable = (e) => e.code === 'not-found' && e.message === 'Introuvable.';
const appeler = (a, r) => avecProjet('projet-essai-verrou', () => a(r));

beforeEach(async () => { await brancherFicheEssai(FICHE_INVENTEE); });
after(async () => { await brancherFicheEssai(FICHE_ESSAI); });

// ---------------------------------------------------------------- VC1 à VC4 : les 4 fonctions appelables
describe('VC1 à VC4 : les fonctions appelables de la Console', () => {
  test('VC1 verrou absent de la fiche : les 4 appelables refusent Jérôme vérifié par « not-found » « Introuvable. » (même code, même message)', async () => {
    await brancherFicheEssai(SANS_VERROU);
    const { appels, lu } = quatreAppels();
    const messages = new Set();
    for (const [nom, a] of Object.entries(appels)) {
      await assert.rejects(() => appeler(a, ADMIN_VERIFIE), (e) => { messages.add(`${e.code}|${e.message}`); return introuvable(e); }, nom);
    }
    assert.deepEqual([...messages], ['not-found|Introuvable.']);
    assert.deepEqual(lu, { versions: 0, batiments: 0, conformite: 0 });
  });

  test('VC2 verrou à false ou toute valeur qui n\'est pas strictement true : même refus ; la fiche reste valide (les listes de comptes se lisent toujours)', async () => {
    for (const valeur of [false, 'true', 1, 'oui', null, {}, [true]]) {
      const v = validerReglagesMaison(avecVerrou(valeur));
      assert.equal(v.console_active, false, JSON.stringify(valeur));
      assert.deepEqual([...v.comptes_jerome_seul], [ADMIN], 'un verrou mal écrit ne ferme pas le reste de la maison');
      await brancherFicheEssai(avecVerrou(valeur));
      assert.deepEqual([...(await lireReglagesMaison()).comptes_autorises], [...FICHE_INVENTEE.comptes_autorises]);
      assert.equal(await consoleActive(), false);
      const { appels } = quatreAppels();
      for (const [nom, a] of Object.entries(appels)) await assert.rejects(() => appeler(a, ADMIN_VERIFIE), introuvable, `${nom} ${JSON.stringify(valeur)}`);
    }
  });

  test('VC3 verrou à true et Jérôme vérifié : les 4 appelables répondent comme avant', async () => {
    await brancherFicheEssai(avecVerrou(true));
    assert.equal(await consoleActive(), true);
    const { appels, lu } = quatreAppels();
    for (const [nom, a] of Object.entries(appels)) assert.deepEqual(await appeler(a, ADMIN_VERIFIE), ATTENDU[nom], nom);
    assert.deepEqual(lu, { versions: 1, batiments: 1, conformite: 1 });
  });

  test('VC4 verrou à true : bot, éditeur, lecteur, jeton d\'assistant, e-mail non vérifié refusés (« permission-denied », inchangé) ; sans connexion : « unauthenticated » sans consulter le verrou', async () => {
    await brancherFicheEssai(avecVerrou(true));
    const { appels, lu } = quatreAppels();
    const refuses = [
      demande({ email: 'bot@exemple.test', email_verified: true }), demande({ email: 'editeur@client-fictif.example', email_verified: true }),
      demande({ email: 'lecteur@client-fictif.example', email_verified: true }), demande({ email_verified: true }), demande({ sub: 'bot', role: 'complet', email_verified: true }),
      demande({ email: ADMIN, email_verified: false }), demande({ email: ADMIN }),
    ];
    for (const [nom, a] of Object.entries(appels)) {
      for (const r of refuses) await assert.rejects(() => appeler(a, r), (e) => e.code === 'permission-denied' && e.message === 'Ce compte n\'a pas accès à la Console.', nom);
    }
    assert.deepEqual(lu, { versions: 0, batiments: 0, conformite: 0 });
    for (const ouvert of [true, false]) {
      let consulte = 0;
      const { appels: a2 } = quatreAppels({ verrou: async () => { consulte += 1; return ouvert; } });
      for (const [nom, a] of Object.entries(a2)) await assert.rejects(() => appeler(a, demande(undefined)), (e) => e.code === 'unauthenticated' && e.message === 'Connexion nécessaire.', nom);
      assert.equal(consulte, 0, 'un visiteur anonyme ne coûte aucune lecture');
    }
  });
});

// ---------------------------------------------------------------- VC5 : la porte du robot
const AUD = 'https://europe-west9-projet-essai-os.cloudfunctions.net/consoleConformiteRobot';
const ROBOT = 'robot-conformite@projet-essai-os.iam.gserviceaccount.com';
const verifierJeton = async (jeton) => { if (jeton !== 'robot') throw new Error('jeton invalide'); return { aud: AUD, email: ROBOT, email_verified: true }; };
const requete = (jeton) => ({ method: 'POST', headers: jeton === undefined ? {} : { 'x-robot-jeton': jeton }, body: { action: 'plan' }, get(nom) { return this.headers[nom.toLowerCase()]; } });
const reponse = () => ({ statusCode: null, corps: null, status(c) { this.statusCode = c; return this; }, json(b) { this.corps = b; return this; } });
function fausseBase({ fiche, panne = false } = {}) {
  const compte = { ouvertures: 0, lectures: [], ecritures: 0 };
  const db = {
    collection(nom) {
      return { doc: (id) => ({ get: async () => { compte.lectures.push(`${nom}/${id}`); if (panne) throw new Error('panne projet-essai-1'); return { exists: fiche !== null, data: () => fiche }; }, set: () => { compte.ecritures += 1; } }) };
    },
    batch() { compte.ecritures += 1; return { set() {}, commit: async () => {} }; },
  };
  return { dbOs: () => { compte.ouvertures += 1; return db; }, compte };
}
function porteRobot(base, journal) {
  const actions = { n: 0 };
  const p = creerPorteRobotConformite({
    verifierJeton, audience: () => AUD, compteRobot: () => ROBOT, dbOs: base.dbOs, journal,
    planifier: async () => { actions.n += 1; return { espaces: [], motifs: [] }; }, deposer: async () => { actions.n += 1; return { motifs: [], espaces: 0, defauts: 0 }; },
  });
  return { p, actions };
}

describe('VC5 porte du robot (consoleConformiteRobot)', () => {
  test('VC5 jeton valide, projet lié présent, verrou fermé (absent, false, « true ») : 404 identique à « hors CRM », une seule lecture, aucune écriture, aucune action ; verrou à true : 200', async () => {
    const horsCrm = fausseBase({ fiche: { projet_plateforme_lie: '', console_active: true } });
    const resHorsCrm = reponse();
    await porteRobot(horsCrm).p(requete('robot'), resHorsCrm);
    assert.equal(resHorsCrm.statusCode, 404);
    for (const fiche of [{ projet_plateforme_lie: 'projet-essai-app' }, { projet_plateforme_lie: 'projet-essai-app', console_active: false }, { projet_plateforme_lie: 'projet-essai-app', console_active: 'true' }]) {
      const base = fausseBase({ fiche });
      const { p, actions } = porteRobot(base);
      const res = reponse();
      await p(requete('robot'), res);
      assert.equal(res.statusCode, 404, JSON.stringify(fiche));
      assert.equal(JSON.stringify(res.corps), JSON.stringify(resHorsCrm.corps), 'octet pour octet la réponse hors CRM');
      assert.deepEqual(base.compte.lectures, ['reglages_maison/maison']);
      assert.equal(base.compte.ecritures, 0);
      assert.equal(actions.n, 0);
    }
    const ouverte = fausseBase({ fiche: { projet_plateforme_lie: 'projet-essai-app', console_active: true } });
    const res = reponse();
    await porteRobot(ouverte).p(requete('robot'), res);
    assert.equal(res.statusCode, 200);
  });

  test('VC5 jeton invalide : 403 sans aucune lecture, verrou ouvert ou fermé', async () => {
    for (const fiche of [{ projet_plateforme_lie: 'projet-essai-app', console_active: true }, { projet_plateforme_lie: 'projet-essai-app' }]) {
      for (const jeton of [undefined, '', 'inconnu']) {
        const base = fausseBase({ fiche });
        const res = reponse();
        await porteRobot(base).p(requete(jeton), res);
        assert.equal(res.statusCode, 403);
        assert.deepEqual(res.corps, { erreur: 'Accès refusé.' });
        assert.equal(base.compte.ouvertures, 0);
      }
    }
  });
});

// ---------------------------------------------------------------- VC6, VC7
describe('VC6 et VC7 : rien lu avant le contrôle ; lecture en échec = fermé', () => {
  test('VC6 verrou fermé : aucune autre donnée lue ; un appel accepté ne lit la fiche qu\'une fois pour le verrou et l\'identité', async () => {
    const { appels, lu } = quatreAppels({ verrou: async () => false });
    for (const a of Object.values(appels)) await assert.rejects(() => appeler(a, ADMIN_VERIFIE), introuvable);
    assert.deepEqual(lu, { versions: 0, batiments: 0, conformite: 0 });

    for (const nom of Object.keys(ATTENDU)) {
      let lectures = 0;
      remplacerSourcePourEssais(async () => { lectures += 1; return structuredClone(avecVerrou(true)); });
      const { appels: a2 } = quatreAppels();
      assert.deepEqual(await appeler(a2[nom], ADMIN_VERIFIE), ATTENDU[nom], nom);
      assert.equal(lectures, 1, `${nom} : une seule lecture de la fiche (même lecteur, même cache)`);
    }
  });

  test('VC7 un verrou qui lève ou une fiche illisible : « not-found » (fermé) ; l\'échec n\'est pas gardé (fiche réparée = l\'appel suivant passe) ; porte du robot : 503 inchangé', async () => {
    const { appels } = quatreAppels({ verrou: async () => { throw new Error('panne projet-essai-1'); } });
    for (const a of Object.values(appels)) await assert.rejects(() => appeler(a, ADMIN_VERIFIE), introuvable);

    let panne = true;
    remplacerSourcePourEssais(async () => { if (panne) throw new Error('Firestore en panne'); return structuredClone(avecVerrou(true)); });
    assert.equal(await consoleActive(), false, 'lecture en échec : fermé, ne lève jamais');
    const { appels: a2 } = quatreAppels();
    for (const a of Object.values(a2)) await assert.rejects(() => appeler(a, ADMIN_VERIFIE), introuvable);
    panne = false;
    assert.deepEqual(await appeler(a2.etat, ADMIN_VERIFIE), ATTENDU.etat, 'fiche réparée : l\'appel suivant passe');

    remplacerSourcePourEssais(async () => ['pas', 'une', 'fiche']); // fiche mal formée
    assert.equal(await consoleActive(), false);

    const base = fausseBase({ fiche: null, panne: true });
    const res = reponse();
    await porteRobot(base).p(requete('robot'), res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.corps, { erreur: 'Service indisponible pour l\'instant.' });
  });
});

// ---------------------------------------------------------------- VC8 : le relevé horaire
describe('VC8 releverBatiments', () => {
  test('VC8 verrou fermé (ou en échec, ou fiche sans verrou) : { statut: « inerte », resultats: {} }, aucune base ouverte, rien d\'écrit ; verrou ouvert : comportement d\'avant', async () => {
    const ouvertures = { os: 0, app: 0, maison: 0 };
    const args = (verrou) => ({
      dbOs: () => { ouvertures.os += 1; throw new Error('ne doit pas être ouvert'); }, dbApp: async () => { ouvertures.app += 1; return null; },
      ouvrirBase: () => { ouvertures.maison += 1; return null; }, horodatage: () => 1, ...(verrou === undefined ? {} : { verrou }),
    });
    for (const verrou of [async () => false, async () => 'true', async () => { throw new Error('panne'); }]) {
      const lignes = [];
      assert.deepEqual(await releverBatiments({ ...args(verrou), journal: (e) => lignes.push(e) }), { statut: 'inerte', resultats: {} });
      assert.deepEqual(lignes, [{ statut: 'inerte' }]);
    }
    await brancherFicheEssai(SANS_VERROU);
    assert.deepEqual(await releverBatiments(args()), { statut: 'inerte', resultats: {} }, 'verrou par défaut : la fiche de la maison');
    assert.deepEqual(ouvertures, { os: 0, app: 0, maison: 0 });

    await brancherFicheEssai(avecVerrou(true));
    assert.equal((await releverBatiments(args())).statut, 'sans_immeuble', 'verrou ouvert : le garde-fou « sans immeuble » d\'avant');
    assert.equal(ouvertures.app, 1);
    assert.equal(ouvertures.os, 0);
    assert.equal(JSON.parse(ligneDeJournalReleve({ statut: 'inerte' })).severity, 'INFO', 'une maison est inerte toutes les heures : pas d\'alerte');
  });
});

// ---------------------------------------------------------------- VC9 : aucune fuite
describe('VC9 aucune fuite', () => {
  test('VC9 la réponse et le journal d\'un refus par le verrou ne contiennent ni e-mail, ni projet, ni « verrou », ni console_active ; le journal ne porte que l\'action et « inerte »', async () => {
    await brancherFicheEssai({ ...SANS_VERROU, projet_plateforme_lie: 'projet-secret-essai' });
    const entrees = [];
    const { appels } = quatreAppels({ journal: (e) => entrees.push(e) });
    const textes = [];
    for (const a of Object.values(appels)) await assert.rejects(() => appeler(a, demande({ email: ADMIN, email_verified: true, secret: 'FAUSSE-VALEUR' })), (e) => { textes.push(`${e.code} ${e.message} ${JSON.stringify(e.details ?? null)}`); return introuvable(e); });
    assert.deepEqual(entrees, ['etat', 'versions', 'batiments', 'conformite'].map((action) => ({ action, statut: 'inerte' })));
    textes.push(...entrees.map((e) => ligneDeJournalConsole(e)));

    const robot = [];
    const res = reponse();
    await porteRobot(fausseBase({ fiche: { projet_plateforme_lie: 'projet-secret-essai' } }), (e) => robot.push(e)).p(requete('robot'), res);
    assert.deepEqual(robot, [{ action: 'appel', statut: 'inerte' }]);
    textes.push(JSON.stringify(res.corps), ...robot.map((e) => ligneDeJournalRobot(e)));

    for (const t of textes) assert.doesNotMatch(t, /@|projet|verrou|console_active|FAUSSE-VALEUR/i, t);
  });
});

// ---------------------------------------------------------------- VC10 : verrou de structure
describe('VC10 verrou de structure', () => {
  test('VC10 index.js : exactement 6 fonctions console…, chacune branchée sur sa fabrique à verrou ; les fabriques contiennent bien le contrôle', () => {
    const s = lire('functions/src/index.js');
    const FABRIQUES = {
      consoleEtat: 'creerAppelConsole(', consoleVersions: 'creerAppelConsoleVersions(', consoleBatiments: 'creerAppelConsoleBatiments(',
      consoleConformite: 'creerAppelConsoleConformite(', consoleConformiteRobot: 'creerPorteRobotConformite(', consoleReleve: 'releverBatiments(',
    };
    const trouvees = [...s.matchAll(/^export const (console\w*) = on\w+\(/gm)].map((m) => m[1]);
    assert.deepEqual(trouvees, Object.keys(FABRIQUES), 'une nouvelle fonction console… doit être ajoutée ici et passer par le verrou');
    for (const [nom, fabrique] of Object.entries(FABRIQUES)) {
      const bloc = s.slice(s.indexOf(`export const ${nom} = `));
      const corps = bloc.slice(0, bloc.indexOf('\n);'));
      assert.ok(corps.includes(fabrique), `${nom} → ${fabrique}`);
      assert.doesNotMatch(corps, /verrou\s*:/, `${nom} : le verrou par défaut, jamais remplacé dans index.js`);
    }
    const appel = lire('functions/src/console/appel.js');
    const verifier = appel.slice(appel.indexOf('export async function verifierAccesConsole'), appel.indexOf('export function creerAppelConsole('));
    assert.match(verifier, /verrou = consoleActive/);
    assert.ok(verifier.indexOf('verrouOuvert(verrou)') > verifier.indexOf('unauthenticated') && verifier.indexOf('verrouOuvert(verrou)') < verifier.indexOf('emailDans'), 'ordre : connexion, verrou, identité');
    assert.equal((appel.match(/await verifierAccesConsole\(requete, \{ comptes, verrou, journal, action: '\w+' \}\)/g) || []).length, 4);
    const conformite = lire('functions/src/console/conformite.js');
    const porte = conformite.slice(conformite.indexOf('export function creerPorteRobotConformite'), conformite.indexOf('export function actionsRobotConformite'));
    assert.match(porte, /console_active === true/);
    assert.ok(porte.indexOf('if (!consoleActive)') < porte.indexOf('if (!projetImmeuble)'), 'le verrou avant le garde-fou hors CRM');
    const releve = lire('functions/src/console/releve.js');
    const fn = releve.slice(releve.indexOf('export async function releverBatiments'));
    assert.match(fn, /verrou = consoleActive/);
    assert.ok(fn.indexOf('await verrou()') < fn.indexOf('await dbApp()'), 'le verrou avant toute base');
    assert.equal(typeof verifierAccesConsole, 'function');
  });
});
