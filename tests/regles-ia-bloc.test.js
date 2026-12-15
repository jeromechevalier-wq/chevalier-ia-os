// Moteur de règles, PR R1 : l'ORDRE EN BLOC « Traitée » (functions/src/base/regles-ia-bloc.js) : Jérôme seul (vérifié AVANT la base), filtre fermé, essai à blanc obligatoire,
// empreinte, annulation par lot, branchement dans la porte (écran seulement). Faux PostgreSQL en mémoire, aucun réseau. Données INVENTÉES (exemple.test).
// La règle de la base (factures exclues, une ligne par facture, journal, lot) est vérifiée sur une vraie base : outils/base/tests/R1_etat_factures.sql et outils/base/tester-porte.mjs.
// Chaque test commence par le numéro du critère du brief R1. Cette PR CONSTRUIT la porte, elle ne la lance pas.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceReglesBloc, ACTION_MARQUER, ACTION_ANNULER, ACTIONS_REGLES_BLOC, PREFIXE_REGLES_BLOC, MESSAGES_BLOC } from '../functions/src/base/regles-ia-bloc.js';

const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const config = (essai = true) => validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE], ...(essai ? { essai_a_blanc: true } : {}),
}));
const JEROME = 'titulaire@exemple.test';
const AUTRE = 'autre@exemple.test';
const LOT = '44444444-4444-4444-8444-444444444444';
const FO = '33333333-3333-4333-8333-333333333333';
const EMPREINTE = 'a'.repeat(32);
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai/i.test(String(e.message));

/** Faux `pg` : `marquer_traitee_ia_bloc` rend { nombre, empreinte, lot_id } ; une empreinte différente de EMPREINTE = refus essai_perime (comme la base). */
function fausseBase({ installe = true, nombre = 3 } = {}) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role|set constraints)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.includes('to_regprocedure')) return { rows: [{ installe }] };
      if (sql.includes('marquer_traitee_ia_bloc')) {
        if (valeurs[2] !== null && valeurs[2] !== EMPREINTE) throw Object.assign(new Error('interne'), { code: 'P0001', detail: 'essai_perime' });
        return { rows: [{ r: { nombre, empreinte: EMPREINTE, lot_id: valeurs[2] === null ? null : LOT } }] };
      }
      if (sql.includes('annuler_traitee_ia_bloc')) return { rows: [{ r: { nombre, lot_id: valeurs[0] } }] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, ouvertures: () => journal.filter((j) => /^begin/.test(j.sql)).length, fin: () => journal.filter((j) => /^(commit|rollback)$/.test(j.sql)).map((j) => j.sql) };
}
const service = ({ base = fausseBase(), essai = true, titulaires = [JEROME] } = {}) => ({
  base, s: creerServiceReglesBloc({ lireConfiguration: async () => config(essai), ouvrirConnexion: base.ouvrir, comptesTitulaires: titulaires, comptesJerome: [], comptesEssaiABlanc: [JEROME] }),
});
const ECRAN = { voie: 'navigateur', email: JEROME };

describe('R1.17 l’ordre en bloc « Traitée »', () => {
  test('R1.17 l’essai à blanc compte sans rien écrire (transaction annulée, a_blanc: true), puis l’ordre réel avec l’empreinte écrit un lot', async () => {
    const { s, base } = service();
    const essai = await s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' });
    assert.deepEqual(essai, { ok: true, nombre: 3, empreinte: EMPREINTE, lot_id: null, a_blanc: true });
    assert.deepEqual(base.fin(), ['rollback']);
    assert.equal(base.journal.find((j) => j.sql.startsWith('select public.marquer_traitee_ia_bloc')).valeurs[2], null, 'à blanc : la base ne fait que compter');
    const reel = await s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01', empreinte: essai.empreinte });
    assert.deepEqual(reel, { ok: true, nombre: 3, empreinte: EMPREINTE, lot_id: LOT });
    assert.deepEqual(base.fin(), ['rollback', 'commit']);
  });
  test('R1.17 sans essai (pas d’empreinte) : refus avant la base ; empreinte périmée : « L’essai à blanc ne correspond plus »', async () => {
    const { s, base } = service();
    await assert.rejects(s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(400, 'essai_obligatoire'));
    assert.equal(base.ouvertures(), 0);
    await assert.rejects(s.executer(ECRAN, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01', empreinte: 'b'.repeat(32) }), refuse(409, 'essai_perime'));
    assert.equal(MESSAGES_BLOC.essai_perime, 'L\'essai à blanc ne correspond plus : refais-le.');
  });
  test('R1.17 Jérôme seul : une autre personne, n8n, un assistant sont refusés AVANT la base', async () => {
    const { s, base } = service();
    await assert.rejects(s.executer({ voie: 'navigateur', email: AUTRE, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(403, 'reserve_jerome'));
    await assert.rejects(s.executer({ voie: 'n8n', email: 'n8n', aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(403, 'voie_refusee'));
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_regles']) {
      await assert.rejects(s.executer({ voie, email: JEROME }, { action: ACTION_ANNULER, lot_id: LOT }), refuse(403, 'voie_refusee'), voie);
    }
    await assert.rejects(s.executer({ voie: 'navigateur', email: AUTRE }, { action: ACTION_ANNULER, lot_id: LOT }), refuse(403, 'reserve_jerome'));
    assert.equal(base.ouvertures(), 0);
    const illisible = service({ titulaires: async () => { throw new Error('fiche illisible'); } });
    await assert.rejects(illisible.s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(403, 'reserve_jerome'), 'fiche illisible : fermé');
  });
  test('R1.17 filtre FERMÉ : champ hors liste, date absente ou fausse, fournisseur mal formé : refus avant la base', async () => {
    const { s, base } = service();
    for (const d of [{ acceptee_avant: '2026-01-01', statut: 'acceptee' }, {}, { acceptee_avant: '01/01/2026' }, { acceptee_avant: '2026-02-31' },
      { acceptee_avant: '2026-01-01', fournisseur_id: 'pas-un-uuid' }, { acceptee_avant: 20260101 }]) {
      await assert.rejects(s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, ...d }), refuse(400, 'filtre_invalide'), JSON.stringify(d));
    }
    assert.equal(base.ouvertures(), 0);
    const avecFournisseur = await s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01', fournisseur_id: FO });
    assert.equal(avecFournisseur.nombre, 3);
    assert.equal(base.journal.find((j) => j.sql.startsWith('select public.marquer_traitee_ia_bloc')).valeurs[1], FO);
  });
  test('R1.17 essai à blanc refusé si la maison ne le permet pas (secret sans essai_a_blanc) : rien n’est ouvert', async () => {
    const { s, base } = service({ essai: false });
    await assert.rejects(s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), (e) => e.statut === 403);
    assert.equal(base.ouvertures(), 0);
  });
  test('R1.17 l’annulation du lot : une ligne « annuler » par facture (dans la base) ; jamais à blanc', async () => {
    const { s, base } = service();
    assert.deepEqual(await s.executer(ECRAN, { action: ACTION_ANNULER, lot_id: LOT }), { ok: true, nombre: 3, lot_id: LOT });
    assert.equal(base.journal.find((j) => j.sql.startsWith('select public.annuler_traitee_ia_bloc')).valeurs[0], LOT);
    await assert.rejects(s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_ANNULER, lot_id: LOT }), refuse(400, 'demande_invalide'));
    await assert.rejects(s.executer(ECRAN, { action: ACTION_ANNULER, lot_id: 'x' }), refuse(400, 'demande_invalide'));
  });
  test('R1.17 sans la migration 104 : refus lisible, rien ne plante ; ordre sans aucune facture : 0', async () => {
    await assert.rejects(service({ base: fausseBase({ installe: false }) }).s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' }), refuse(503, 'non_installe'));
    const vide = await service({ base: fausseBase({ nombre: 0 }) }).s.executer({ ...ECRAN, aBlanc: true }, { action: ACTION_MARQUER, acceptee_avant: '2026-01-01' });
    assert.equal(vide.nombre, 0);
  });
});

describe('R1.17 branchement dans la porte et dans index.js', () => {
  test('R1.17 écran seulement : n8n refusé par la porte avant le service ; essai à blanc permis pour marquer seulement', async () => {
    const { s } = service();
    assert.equal(s.ecranSeulement, true);
    assert.equal(s.prefixe, PREFIXE_REGLES_BLOC);
    assert.deepEqual([...s.actionsABlanc], [ACTION_MARQUER]);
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
    const test = texte.slice(texte.indexOf('export const basePorteTest'));
    assert.doesNotMatch(test.slice(0, test.indexOf(') : undefined;')), /serviceRegles(Cases|Bloc)Porte/);
  });
});
