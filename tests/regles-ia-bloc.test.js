// Moteur de règles, PR R1 : l'ORDRE EN BLOC « Traitée » (functions/src/base/regles-ia-bloc.js) : Jérôme seul (vérifié EN PREMIER, avant la base), filtre fermé, essai en
// lecture seule (`regles_bloc_essayer`), empreinte obligatoire, annulation par lot, branchement dans la porte (écran seulement). Faux PostgreSQL en mémoire, aucun réseau.
// Données INVENTÉES (exemple.test). La règle de la base (factures exclues, une ligne par facture, journal, lot) est vérifiée sur une vraie base :
// outils/base/tests/R1_etat_factures.sql et outils/base/tester-porte.mjs. Chaque test commence par le numéro du critère du brief R1. Cette PR CONSTRUIT la porte, elle ne la lance pas.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceReglesBloc, ACTION_ESSAYER, ACTION_MARQUER, ACTION_ANNULER, ACTIONS_REGLES_BLOC, PREFIXE_REGLES_BLOC, MESSAGES_BLOC } from '../functions/src/base/regles-ia-bloc.js';

const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const config = () => validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const JEROME = 'titulaire@exemple.test';
const AUTRE = 'autre@exemple.test';
const LOT = '44444444-4444-4444-8444-444444444444';
const FO = '33333333-3333-4333-8333-333333333333';
const EMPREINTE = 'a'.repeat(32);
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai/i.test(String(e.message));

/** Faux `pg` : l'essai rend { nombre, empreinte } ; l'ordre exige EMPREINTE (sinon essai_perime, comme la base). */
function fausseBase({ installe = true, nombre = 3 } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role|set constraints)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.includes('to_regprocedure')) return { rows: [{ installe }] };
      if (sql.includes('essayer_traitee_ia_bloc')) return { rows: [{ r: { nombre, empreinte: EMPREINTE } }] };
      if (sql.includes('marquer_traitee_ia_bloc')) {
        if (valeurs[2] !== EMPREINTE) throw Object.assign(new Error('interne'), { code: 'P0001', detail: 'essai_perime' });
        return { rows: [{ r: { nombre, empreinte: EMPREINTE, lot_id: LOT } }] };
      }
      if (sql.includes('annuler_traitee_ia_bloc')) return { rows: [{ r: { nombre, lot_id: valeurs[0] } }] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length, debuts: () => journal.filter((j) => /^begin/.test(j.sql)).map((j) => j.sql),
    fin: () => journal.filter((j) => /^(commit|rollback)$/.test(j.sql)).map((j) => j.sql) };
}
const service = ({ base = fausseBase(), titulaires = [JEROME] } = {}) => ({
  base, s: creerServiceReglesBloc({ lireConfiguration: async () => config(), ouvrirConnexion: base.ouvrir, comptesTitulaires: titulaires, comptesJerome: [] }),
});
const ECRAN = { voie: 'navigateur', email: JEROME };

describe('R1.17 l’ordre en bloc « Traitée »', () => {
  test('R1.17 l’essai compte dans une transaction EN LECTURE SEULE, puis l’ordre réel avec l’empreinte écrit un lot', async () => {
    const { s, base } = service();
    const essai = await s.executer(ECRAN, { action: ACTION_ESSAYER, acceptee_avant: '2026-01-01' });
    assert.deepEqual(essai, { ok: true, nombre: 3, empreinte: EMPREINTE });
    assert.deepEqual(base.debuts(), ['begin read only'], 'l’essai ne peut rien écrire');
    assert.equal(base.journal.some((j) => j.sql.includes('marquer_traitee_ia_bloc') && !j.sql.includes('to_regprocedure')), false, 'l’essai n’appelle jamais l’ordre');
    const reel = await s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01', empreinte: essai.empreinte });
    assert.deepEqual(reel, { ok: true, nombre: 3, empreinte: EMPREINTE, lot_id: LOT });
    assert.deepEqual(base.debuts(), ['begin read only', 'begin']);
  });
  test('R1.17 sans essai (pas d’empreinte) : refus avant la base ; empreinte périmée : « L’essai ne correspond plus »', async () => {
    const { s, base } = service();
    await assert.rejects(s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(400, 'essai_obligatoire'));
    assert.equal(base.ouvertures(), 0);
    await assert.rejects(s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01', empreinte: 'b'.repeat(32) }), refuse(409, 'essai_perime'));
    assert.equal(MESSAGES_BLOC.essai_perime, 'L\'essai ne correspond plus : refais-le.');
  });
  test('R1.17 Jérôme seul, vérifié EN PREMIER (même une demande mal formée) : une autre personne, n8n, un assistant sont refusés AVANT la base', async () => {
    const { s, base } = service();
    for (const action of ACTIONS_REGLES_BLOC) {
      await assert.rejects(s.executer({ voie: 'navigateur', email: AUTRE }, { action, acceptee_avant: '2026-01-01', lot_id: LOT }), refuse(403, 'reserve_jerome'), action);
      await assert.rejects(s.executer({ voie: 'navigateur', email: AUTRE }, { action, champ_inconnu: 1 }), refuse(403, 'reserve_jerome'), `${action} mal formée`);
      await assert.rejects(s.executer({ voie: 'n8n', email: 'n8n' }, { action, acceptee_avant: '2026-01-01' }), refuse(403, 'voie_refusee'), action);
      for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_regles']) {
        await assert.rejects(s.executer({ voie, email: JEROME }, { action, lot_id: LOT }), refuse(403, 'voie_refusee'), `${action} ${voie}`);
      }
    }
    // Les fonctions exportées (essayer, marquer, annuler) contrôlent aussi Jérôme en première ligne.
    await assert.rejects(s.essayer({ voie: 'navigateur', email: AUTRE }, { acceptee_avant: '2026-01-01' }), refuse(403, 'reserve_jerome'));
    await assert.rejects(s.marquer({ voie: 'navigateur', email: AUTRE }, {}), refuse(403, 'reserve_jerome'));
    await assert.rejects(s.annuler({ voie: 'assistant', email: JEROME }, {}), refuse(403, 'voie_refusee'));
    assert.equal(base.ouvertures(), 0);
    const illisible = service({ titulaires: async () => { throw new Error('fiche illisible'); } });
    await assert.rejects(illisible.s.executer(ECRAN, { action: ACTION_ESSAYER, acceptee_avant: '2026-01-01' }), refuse(403, 'reserve_jerome'), 'fiche illisible : fermé');
  });
  test('R1.17 filtre FERMÉ : champ hors liste, date absente ou fausse, fournisseur mal formé : refus avant la base', async () => {
    const { s, base } = service();
    for (const d of [{ acceptee_avant: '2026-01-01', statut: 'acceptee' }, {}, { acceptee_avant: '01/01/2026' }, { acceptee_avant: '2026-02-31' },
      { acceptee_avant: '2026-01-01', fournisseur_id: 'pas-un-uuid' }, { acceptee_avant: 20260101 }, { acceptee_avant: '2026-01-01', empreinte: EMPREINTE }]) {
      await assert.rejects(s.executer(ECRAN, { action: ACTION_ESSAYER, ...d }), refuse(400, 'filtre_invalide'), JSON.stringify(d));
    }
    assert.equal(base.ouvertures(), 0);
    const avecFournisseur = await s.executer(ECRAN, { action: ACTION_ESSAYER, acceptee_avant: '2026-01-01', fournisseur_id: FO });
    assert.equal(avecFournisseur.nombre, 3);
    assert.equal(base.journal.find((j) => j.sql.startsWith('select public.essayer_traitee_ia_bloc')).valeurs[1], FO);
  });
  test('R1.17 plus de mécanisme « à blanc » : une demande marquée à blanc est refusée, rien n’est ouvert', async () => {
    const { s, base } = service();
    assert.equal('actionsABlanc' in s, false);
    for (const action of ACTIONS_REGLES_BLOC) {
      await assert.rejects(s.executer({ ...ECRAN, aBlanc: true }, { action, acceptee_avant: '2026-01-01', lot_id: LOT }), refuse(400, 'demande_invalide'), action);
    }
    assert.equal(base.ouvertures(), 0);
  });
  test('R1.17 l’annulation du lot : une ligne « annuler » par facture (dans la base)', async () => {
    const { s, base } = service();
    assert.deepEqual(await s.executer(ECRAN, { action: ACTION_ANNULER, lot_id: LOT }), { ok: true, nombre: 3, lot_id: LOT });
    assert.equal(base.journal.find((j) => j.sql.startsWith('select public.annuler_traitee_ia_bloc')).valeurs[0], LOT);
    await assert.rejects(s.executer(ECRAN, { action: ACTION_ANNULER, lot_id: 'x' }), refuse(400, 'demande_invalide'));
  });
  test('R1.17 sans la migration 104 : refus lisible, rien ne plante ; essai sans aucune facture : 0', async () => {
    await assert.rejects(service({ base: fausseBase({ installe: false }) }).s.executer(ECRAN, { action: ACTION_ESSAYER, acceptee_avant: '2026-01-01' }), refuse(503, 'non_installe'));
    const vide = await service({ base: fausseBase({ nombre: 0 }) }).s.executer(ECRAN, { action: ACTION_ESSAYER, acceptee_avant: '2026-01-01' });
    assert.equal(vide.nombre, 0);
  });
});

describe('R1.17 branchement dans la porte et dans index.js', () => {
  test('R1.17 écran seulement : n8n refusé par la porte avant le service ; aucune action « à blanc »', async () => {
    const { s } = service();
    assert.equal(s.ecranSeulement, true);
    assert.equal(s.prefixe, PREFIXE_REGLES_BLOC);
    assert.equal(s.actionsABlanc, undefined);
    assert.ok(ACTIONS_REGLES_BLOC.every((a) => a.startsWith(PREFIXE_REGLES_BLOC)));
    const appels = [];
    const espion = { ...s, executer: async (a, d) => { appels.push(d); return { ok: true }; } };
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => config(), lireCleN8n: async () => CLE_N8N, ouvrirConnexion: async () => { throw new Error('jamais'); }, originesParDefaut: () => [ORIGINE], stockage: {},
      verifierJeton: async () => ({ email: JEROME, email_verified: true }), estCompteAutorise: async () => true, servicesEcran: [espion],
    });
    const h = { 'x-porte-cle': CLE_N8N };
    const res = { statut: null, status(c) { this.statut = c; return this; }, set() { return this; }, send() { return this; }, end() { return this; } };
    await g({ method: 'POST', originalUrl: `/action/${ACTION_MARQUER}`, url: `/action/${ACTION_MARQUER}`, headers: h, body: { acceptee_avant: '2026-01-01' }, get: (n) => h[n.toLowerCase()] }, res);
    assert.equal(res.statut, 403);
    assert.equal(appels.length, 0);
  });
  test('R1.17 index.js branche les deux services d’écran, Jérôme seul (comptes_jerome_seul et COMPTES_BASE), jamais dans basePorteTest', () => {
    const texte = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(texte, /servicesEcran: \[[^\]]*serviceReglesCasesPorte, serviceReglesBlocPorte[,\]]/);
    const bloc = texte.slice(texte.indexOf('const serviceReglesBlocPorte'), texte.indexOf('});', texte.indexOf('const serviceReglesBlocPorte')));
    assert.match(bloc, /comptesTitulaires: comptesJeromeSeul/);
    assert.match(bloc, /comptesJerome: COMPTES_BASE/);
    assert.doesNotMatch(bloc, /comptesEssaiABlanc/, 'plus de mécanisme à blanc pour l’ordre en bloc');
    const test = texte.slice(texte.indexOf('export const basePorteTest'));
    assert.doesNotMatch(test.slice(0, test.indexOf(') : undefined;')), /serviceRegles(Cases|Bloc)Porte/);
  });
  test('R1.17 aucun autre service du serveur n’appelle marquer_traitee_ia_bloc (seul regles-ia-bloc.js)', () => {
    const dossier = new URL('../functions/src/', import.meta.url);
    const fichiers = readdirSync(dossier, { recursive: true }).filter((f) => String(f).endsWith('.js'));
    const appelants = fichiers.filter((f) => readFileSync(new URL(String(f), dossier), 'utf8').includes('marquer_traitee_ia_bloc'));
    assert.deepEqual(appelants.map((f) => String(f).replaceAll('\\', '/')), ['base/regles-ia-bloc.js']);
  });
});
