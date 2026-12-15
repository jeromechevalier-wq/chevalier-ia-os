// Moteur de règles, PR R1 : les PORTES DE VALIDATION des cases (functions/src/base/regles-ia-cases.js), les cases posées à l'ARRIVÉE (functions/src/base/cases-arrivee.js, appelé par
// ajout-facture.js et achats-pont-courrier.js) et la PASSE DE RATTRAPAGE de la routine de lecture (lecture-courrier.js). Faux PostgreSQL en mémoire, aucun réseau.
// Données INVENTÉES (exemple.test). Les règles de la base (a changé, ia_auto, cadenas, report du chantier) sont vérifiées sur une vraie base : outils/base/tests/R1_etat_factures.sql
// et outils/base/tester-porte.mjs. Chaque test commence par le numéro du critère du brief R1.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceReglesCases, ACTION_VALIDER_CASE, ACTION_VALIDER_CASES, ACTION_FIABILITE, ACTIONS_REGLES_CASES, PREFIXE_REGLES_CASES, MESSAGES_CASES, SQL_VALIDER, SQL_FIABILITE,
} from '../functions/src/base/regles-ia-cases.js';
import { assurerCasesFacture, SQL_ASSURER_CASES, SQL_CASES_INSTALLEES, SQL_RATTRAPER_CASES } from '../functions/src/base/cases-arrivee.js';

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const ALICE = 'alice@exemple.test';
const FA = '11111111-1111-4111-8111-111111111111';
const AG = '22222222-2222-4222-8222-222222222222';
const FO = '33333333-3333-4333-8333-333333333333';
const ECRAN = { voie: 'navigateur', email: ALICE };
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|alice/i.test(String(e.message));
const erreurBase = (detail) => Object.assign(new Error('détail interne alice@exemple.test'), { code: 'P0001', detail });

/** Faux `pg` : rend ce que `repondre(sql, valeurs)` rend pour les requêtes du service ; note tout. */
function fausseBase({ installe = true, repondre = () => ({ rows: [{ r: { validees: 1, inchangees: 0 } }] }) } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.includes('to_regprocedure')) return { rows: [{ installe }] };
      return repondre(sql, valeurs);
    },
    liberer() {},
  });
  return { ouvrir, journal, ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length, qui: () => journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).at(-1)?.valeurs };
}
const service = (base = fausseBase()) => ({ base, s: creerServiceReglesCases({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, maintenant: () => 1_800_000_000_000 }) });
const uneCase = (extra = {}) => ({ case_code: 'chantier', valeur: 'aucun', valeur_affichee: null, proposition_attendue: null, pause_attendue: null, ...extra });

describe('R1.7 à R1.9 : la porte de validation (même code pour l’écran et l’assistant)', () => {
  test('R1.7 l’écran valide : la base reçoit la facture et ce que l’écran montrait, au nom de la personne, par l’écran', async () => {
    const { s, base } = service();
    const r = await s.executer(ECRAN, { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase(), uneCase({ case_code: 'agence', valeur: AG })] });
    assert.deepEqual(r, { ok: true, facture_id: FA, validees: 1, inchangees: 0 });
    const appel = base.journal.find((j) => j.sql === SQL_VALIDER);
    assert.equal(appel.valeurs[0], FA);
    assert.deepEqual(JSON.parse(appel.valeurs[1]).map((c) => c.case_code), ['chantier', 'agence']);
    assert.deepEqual(base.qui().slice(0, 2), ['espace-essai', ALICE]);
    assert.equal(base.qui()[4], 'ecran');
  });
  test('R1.7 une seule case (valider_case) passe par la même porte', async () => {
    const { s, base } = service();
    await s.executer(ECRAN, { action: ACTION_VALIDER_CASE, facture_id: FA, ...uneCase() });
    assert.deepEqual(JSON.parse(base.journal.find((j) => j.sql === SQL_VALIDER).valeurs[1]), [uneCase()]);
  });
  test('R1.12 l’assistant passe par la même porte (par où = assistant) avec un profil d’écriture ; profil lecture ou absent : refus avant la base', async () => {
    const { s, base } = service();
    await s.validerCases({ voie: 'assistant_claude', email: ALICE, profil: 'complet' }, { facture_id: FA, cases: [uneCase()] });
    assert.equal(base.qui()[4], 'assistant:claude');
    const avant = base.ouvertures();
    await assert.rejects(s.validerCases({ voie: 'assistant', email: ALICE, profil: 'lecture' }, { facture_id: FA, cases: [uneCase()] }), refuse(403, 'profil_insuffisant'));
    await assert.rejects(s.validerCases({ voie: 'assistant', email: ALICE }, { facture_id: FA, cases: [uneCase()] }), refuse(403, 'profil_insuffisant'));
    assert.equal(base.ouvertures(), avant);
  });
  test('R1.18 n8n ne valide jamais (refus avant la base), ni une voie de robot', async () => {
    const { s, base } = service();
    for (const voie of ['n8n', 'robot_regles', 'robot_lecture', 'courrier_auto', 'routine']) {
      await assert.rejects(s.validerCases({ voie, email: ALICE }, { facture_id: FA, cases: [uneCase()] }), refuse(403, 'voie_refusee'), voie);
    }
    assert.equal(base.ouvertures(), 0);
  });
  test('R1.9 « a changé » : message de la spec, statut 409 ; les autres refus de la base sont traduits sans texte interne', async () => {
    for (const [detail, statut, code] of [['a_change', 409, 'a_change'], ['facture_deja_decidee', 409, 'facture_deja_decidee'], ['valeur_invalide', 400, 'valeur_invalide'],
      ['chantier_ferme', 400, 'chantier_ferme'], ['case_non_attendue', 400, 'case_non_attendue'], ['facture_introuvable', 404, 'facture_introuvable'], ['validation_personne_obligatoire', 403, 'voie_refusee'],
      // Relecture du 15/12 : l'agence se choisit en acceptant ; une facture rejetée ne bouge plus ; les refus de la porte d'AF1 (le chantier passe par elle).
      ['agence_par_acceptation', 400, 'agence_par_acceptation'], ['facture_rejetee', 409, 'facture_rejetee'], ['facture_refusee', 409, 'facture_rejetee'], ['facture_archivee', 409, 'facture_archivee'],
      ['chantier_termine', 400, 'chantier_ferme'], ['chantier_suspendu', 400, 'chantier_ferme'], ['chantier_archive', 400, 'chantier_ferme'], ['chantier_introuvable', 400, 'valeur_invalide'],
      ['reponse_interdite', 400, 'valeur_invalide'], ['voie_refusee', 403, 'voie_refusee'], ['personne_obligatoire', 403, 'voie_refusee']]) {
      const { s } = service(fausseBase({ repondre: () => { throw erreurBase(detail); } }));
      await assert.rejects(s.executer(ECRAN, { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase()] }), refuse(statut, code), detail);
    }
    assert.equal(MESSAGES_CASES.a_change, 'Cette facture vient de changer : recharge la page.');
  });
  test('R1.9 une demande mal formée est refusée AVANT la base (champ en trop, case inconnue, doublon, valeur vide, trop de cases)', async () => {
    const { s, base } = service();
    const mauvaises = [
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase({ intrus: 1 })] },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase({ case_code: 'montant' })] },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase(), uneCase()] },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase({ valeur: '' })] },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [] },
      { action: ACTION_VALIDER_CASES, facture_id: 'pas-un-uuid', cases: [uneCase()] },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: Array.from({ length: 11 }, (_, i) => uneCase({ case_code: `c${i}` })) },
      { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase()], valide_par: 'autre@exemple.test' },
    ];
    for (const d of mauvaises) await assert.rejects(s.executer(ECRAN, d), refuse(400, 'demande_invalide'));
    assert.equal(base.ouvertures(), 0);
  });
  test('R1.15 sans la migration 104 : la validation est refusée avec une phrase, rien ne plante ; la fiabilité rend 0 sur 0', async () => {
    const { s } = service(fausseBase({ installe: false }));
    await assert.rejects(s.executer(ECRAN, { action: ACTION_VALIDER_CASES, facture_id: FA, cases: [uneCase()] }), refuse(503, 'non_installe'));
    const f = await s.executer(ECRAN, { action: ACTION_FIABILITE, module: 'achatsfactures', case_code: 'agence', fournisseur_id: FO });
    assert.equal(f.installe, false);
    assert.equal(f.jugees, 0);
  });
  test('R1.13 la fiabilité : 20 et 5 dernières, en lecture seule', async () => {
    const { s, base } = service(fausseBase({ repondre: (sql) => (sql === SQL_FIABILITE ? { rows: [{ validees: 17, jugees: 20, validees_5: 5, jugees_5: 5 }] } : { rows: [] }) }));
    const f = await s.executer(ECRAN, { action: ACTION_FIABILITE, module: 'achatsfactures', case_code: 'agence', fournisseur_id: FO });
    assert.deepEqual([f.validees, f.jugees, f.validees_5, f.jugees_5], [17, 20, 5, 5]);
    assert.ok(base.journal.some((j) => j.sql === 'begin read only'));
    await assert.rejects(s.executer(ECRAN, { action: ACTION_FIABILITE, module: 'courrier', case_code: 'agence', fournisseur_id: FO }), refuse(403, 'module_non_declare'));
  });
});

// ———————————————— la porte HTTP (même mécanique que tests/regles-ia-porte.test.js)
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const reponse = () => ({
  statut: null, entetes: {}, corps: undefined,
  status(s) { this.statut = s; return this; },
  set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
  send(b) { this.corps = b; return this; }, end() { return this; },
  json() { return JSON.parse(this.corps); },
});
async function appelerHttp(g, url, entetes, corps) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = reponse();
  await g({ method: 'POST', originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const ENTETE_N8N = { 'X-Porte-Cle': CLE_N8N };

describe('R1 : branchement dans la porte (service d’écran, préfixe regles_cases_)', () => {
  const porte = (base) => creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
    verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' }),
    estCompteAutorise: async (e) => e === ALICE,
    servicesEcran: [creerServiceReglesCases({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir })],
  });
  test('R1.18 les trois actions sont servies à l’écran ; n8n est refusé par la porte AVANT d’ouvrir la base', async () => {
    assert.deepEqual([...ACTIONS_REGLES_CASES], [ACTION_VALIDER_CASE, ACTION_VALIDER_CASES, ACTION_FIABILITE]);
    assert.ok(ACTIONS_REGLES_CASES.every((a) => a.startsWith(PREFIXE_REGLES_CASES)));
    const base = fausseBase();
    const g = porte(base);
    const ok = await appelerHttp(g, `/action/${ACTION_VALIDER_CASES}`, NAV, { facture_id: FA, cases: [uneCase()] });
    assert.equal(ok.statut, 200);
    assert.equal(ok.json().validees, 1);
    const avant = base.ouvertures();
    for (const action of ACTIONS_REGLES_CASES) {
      const r = await appelerHttp(g, `/action/${action}`, ENTETE_N8N, { facture_id: FA, cases: [uneCase()] });
      assert.equal(r.statut, 403, action);
    }
    assert.equal(base.ouvertures(), avant, 'aucune base ouverte pour n8n');
    const inconnue = await appelerHttp(g, '/action/regles_cases_tout', NAV, {});
    assert.equal(inconnue.statut, 404);
  });
});

describe('R1.18 : les cases posées à l’arrivée et par le rattrapage', () => {
  const cx = (reponses = {}) => {
    const sqls = [];
    return { sqls, interroger: async (sql, v) => { sqls.push([sql, v]); if (reponses[sql] instanceof Error) throw reponses[sql]; return reponses[sql] ?? { rows: [] }; } };
  };
  test('R1.18 assurerCasesFacture : point de sauvegarde, porte de la base, libération', async () => {
    const c = cx({ [SQL_CASES_INSTALLEES]: { rows: [{ installe: true }] }, [SQL_ASSURER_CASES]: { rows: [{ n: 2 }] } });
    assert.deepEqual(await assurerCasesFacture(c, FA), { pose: true, n: 2 });
    assert.deepEqual(c.sqls.map(([s]) => s), ['savepoint r1_cases_facture', SQL_CASES_INSTALLEES, SQL_ASSURER_CASES, 'release savepoint r1_cases_facture']);
    assert.deepEqual(c.sqls[2][1], [FA, 'arrivee']);
  });
  test('R1.18 l’arrivée n’échoue jamais à cause du moteur : erreur de la base = retour au point de sauvegarde ; sans 104 : rien ; sans facture : aucune requête', async () => {
    const c = cx({ [SQL_CASES_INSTALLEES]: { rows: [{ installe: true }] }, [SQL_ASSURER_CASES]: Object.assign(new Error('refus'), { code: '42501' }) });
    assert.deepEqual(await assurerCasesFacture(c, FA), { pose: false, raison: 'erreur' });
    assert.deepEqual(c.sqls.slice(-2).map(([s]) => s), ['rollback to savepoint r1_cases_facture', 'release savepoint r1_cases_facture']);
    const sans = cx({ [SQL_CASES_INSTALLEES]: { rows: [{ installe: false }] } });
    assert.deepEqual(await assurerCasesFacture(sans, FA), { pose: false, raison: 'non_installe' });
    assert.ok(!sans.sqls.some(([s]) => s === SQL_ASSURER_CASES));
    const vide = cx();
    assert.deepEqual(await assurerCasesFacture(vide, null), { pose: false, raison: 'sans_facture' });
    assert.equal(vide.sqls.length, 0);
    const casse = { interroger: async () => { throw new Error('connexion perdue'); } };
    assert.deepEqual(await assurerCasesFacture(casse, FA), { pose: false, raison: 'erreur' });
  });
  test('R1.18 chaque chemin d’arrivée côté serveur appelle la porte juste après avoir créé la facture, dans la même transaction', () => {
    const lire = (f) => readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
    const ajout = lire('ajout-facture.js');
    assert.match(ajout, /const s = \(await cx\.interroger\(SQL_AJOUT[^\n]+\n[^\n]*\n\s*await assurerCasesFacture\(cx, s\.facture_id, 'arrivee'\);/);
    const pont = lire('achats-pont-courrier.js');
    assert.match(pont, /throw refus\(500, 'piece_refusee'\);\n[^\n]*\n\s*await assurerCasesFacture\(cx, s\.facture_id, 'arrivee'\);/);
    const lecture = lire('lecture-courrier.js');
    assert.match(lecture, /await rattraperCases\(config, debut\);/);
    assert.match(lecture, /voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES/);
    assert.match(SQL_RATTRAPER_CASES, /rattraper_cases_factures/);
  });
});
