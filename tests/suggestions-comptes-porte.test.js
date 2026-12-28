// La passe qui propose les COMPTES (migration 232) : la porte `suggestions_comptes` (functions/src/base/suggestions-comptes.js) et son client (suggestions-comptes-client.js).
// Faux PostgreSQL en mémoire, FAUX `fetch` : JAMAIS le vrai service d'IA, aucun réseau. Données INVENTÉES (exemple.test, comptes « 9001xx »). Les règles de la base (seuil, déduction,
// une désignation demandée une fois, code à plusieurs désignations, cadenas) sont vérifiées sur une vraie base jetable : outils/base/tests/232_suggestions_comptes.sql.
// Chaque test commence par le numéro du critère du brief (T12, T13, T14).
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceSuggestionsComptes, ACTION_SUGGESTIONS_COMPTES, ETAPES, ETAPES_ECRITURE, ETAPES_AVEC_OUI, MESSAGES, COUT_INDICATIF_PAR_DESIGNATION_EUR, DEMANDES_PAR_TOUR,
} from '../functions/src/base/suggestions-comptes.js';
import {
  creerClientComptes, construireDemande, lireReponse, URL_DECISIONS, MODELE_COMPTES, DESIGNATIONS_PAR_REQUETE, CONSIGNE_COMPTE, CHOIX_RIEN,
} from '../functions/src/base/suggestions-comptes-client.js';
import { nomSecretLecture } from '../functions/src/base/lecture-courrier.js';
import { COMPTES_BASE } from '../functions/src/base/acces-appel.js';
import { OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAchats, fausseBase as fausseBaseAchats, EMAIL as EDITEUR } from './_achats-essai.js';

const ESPACE = 'espace-essai';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const PROPRIO = 'proprio@exemple.test';
const AUTRE = 'autre@exemple.test';
const CLE_IA = 'cle-ia-secrete-essai';
const PASSE = '99999999-9999-4999-8999-999999999999';
const ASSISTANT = { voie: 'assistant_claude', email: PROPRIO, profil: 'complet' };
const COMPTES = [
  { numero: '900100', aide_ia: 'Phrase inventée un', libelle: 'LIBELLE-INTERDIT-UN' },
  { numero: '900200', aide_ia: 'Phrase inventée deux', libelle: 'LIBELLE-INTERDIT-DEUX' },
];
const designations = (n, prefixe = 'Sac inventé') => Array.from({ length: n }, (_, i) => ({ cle_d: `d:${prefixe.toLowerCase()} ${i + 1}`, designation: `${prefixe} ${i + 1}` }));
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|cle-ia|Sac inventé/i.test(String(e.message));
const demande = (etape, extra = {}) => ({ action: ACTION_SUGGESTIONS_COMPTES, etape, ...(ETAPES_AVEC_OUI.includes(etape) ? { confirmation: 'OUI' } : {}), ...(['lancer', 'compter', 'etat'].includes(etape) ? {} : { passe_id: PASSE }), ...extra });

/** Faux `pg` : une passe et ses réponses en mémoire ; chaque requête est reconnue par son texte. Il joue les règles d'argent et d'essais de la base (232) en plus simple. */
function fausseBase({ installe = true, file = designations(3), comptes = COMPTES, passe = null, plafond = 2, totaux = { factures: 4, lignes: 40, articles: 12, deja_couverts: 2, deja_repondus: 0, a_demander: 10, designations: 1000, codes_a_plusieurs_designations: 1, comptes_proposables: 2 },
  erreurLancer = null, echantillon = [{ designation: 'Sac inventé 1', numero: '900100', surete: 0.91 }] } = {}) {
  const e = { passe, file, reponses: [], essais: {}, journal: [], finis: [], gestes: [], reserve: 0 };
  const etatDe = () => (e.passe ? { passe: { ...e.passe, designations_repondues: e.reponses.length, designations_en_echec: Object.values(e.essais).filter((n) => n >= 3).length }, passes: [{ id: e.passe.id, etat: e.passe.etat, marche: e.passe.marche }], seuil: 0.8 } : { passe: null, passes: [] });
  const aDemander = (max) => e.file.filter((d) => !e.reponses.some((r) => r.cle === d.cle_d) && (e.essais[d.cle_d] ?? 0) < 3).slice(0, max);
  const refusBase = (detail) => Object.assign(new Error('détail interne proprio@exemple.test mdp-essai Sac inventé'), { code: 'P0001', detail });
  const ouvrir = async () => ({
    async interroger(sql, v = []) {
      e.journal.push({ sql, v });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|savepoint|release|set constraints|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.includes('suggestions_comptes_compter()')) return { rows: [{ r: totaux }] };
      if (sql.includes('suggestions_comptes_etat(')) return { rows: [{ r: v[0] && e.passe?.id !== v[0] ? { passe: null, passes: [] } : etatDe() }] };
      if (sql.includes('suggestions_comptes_echantillon(')) return { rows: echantillon };
      if (sql.includes('suggestions_comptes_proposables()')) return { rows: comptes };
      if (sql.includes('suggestions_comptes_lancer(')) {
        if (erreurLancer) throw refusBase(erreurLancer);
        if (aDemander(1).length === 0) return { rows: [{ id: null }] };
        e.passe = { id: PASSE, etat: 'essai', marche: 'en_cours', modele: v[0], plafond_eur: v[1], cout_eur: 0, cout_echecs_eur: 0, lancee_par: v[3] };
        return { rows: [{ id: PASSE }] };
      }
      if (sql.includes('suggestions_comptes_a_demander(')) return { rows: aDemander(v[1]) };
      if (sql.includes('suggestions_comptes_reserver(')) {
        if (!e.passe || e.passe.id !== v[0]) throw refusBase('passe_inconnue');
        if (e.passe.marche !== 'en_cours') throw refusBase('passe_finie');
        const unite = v[2];
        const n = Math.min(v[1], Math.floor((plafond - e.passe.cout_eur - e.passe.cout_echecs_eur) / unite + 1e-9));
        if (n <= 0) { e.passe.marche = 'plafond'; return { rows: [{ r: { fin: 'plafond' } }] }; }
        e.reserve += 1;
        return { rows: [{ r: { n, reserve_unite: unite } }] };
      }
      if (sql.includes('suggestions_comptes_ranger(')) {
        const liste = JSON.parse(v[1]);
        let rangees = 0; let echecs = 0; let inattendues = 0;
        for (const r of liste) {
          if (r.echec) { e.essais[r.cle] = (e.essais[r.cle] ?? 0) + 1; echecs += 1; e.passe.cout_echecs_eur += v[2]; continue; }
          if (r.issue === 'inattendue') inattendues += 1;
          e.reponses.push(r); rangees += 1; e.passe.cout_eur += r.cout_eur ?? v[2];
        }
        return { rows: [{ r: { rangees, echecs, inattendues } }] };
      }
      if (sql.includes('suggestions_comptes_conclure(')) return { rows: [{ n: e.reponses.length }] };
      if (sql.includes('suggestions_comptes_finir(')) {
        if (!e.passe || e.passe.id !== v[0]) throw refusBase('passe_inconnue');
        if (e.passe.marche !== 'en_cours') throw refusBase('passe_finie');
        e.passe.marche = v[1]; e.finis.push(v[1]);
        return { rows: [{ r: v[1] }] };
      }
      if (sql.includes('suggestions_comptes_mettre_en_service(') || sql.includes('suggestions_comptes_retirer(')) {
        if (!e.passe || e.passe.id !== v[0]) throw refusBase('passe_inconnue');
        const etat = sql.includes('retirer') ? 'retiree' : 'en_service';
        if (etat === 'en_service' && e.passe.marche === 'en_cours') throw refusBase('passe_en_cours');
        e.passe.etat = etat; e.gestes.push([etat, v[1]]);
        return { rows: [{ r: etat }] };
      }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const transactionsOuvertes = () => { let n = 0; let max = 0; for (const j of e.journal) { if (/^begin/.test(j.sql)) n += 1; if (/^(commit|rollback)/.test(j.sql)) n -= 1; max = Math.max(max, n); } return { n, max }; };
  return { ouvrir, e, ouvertures: () => e.journal.filter((j) => /^begin/.test(j.sql)).length, sqls: () => e.journal.map((j) => j.sql), transactionsOuvertes };
}

/** Faux `fetch` : garde chaque appel ; `reponse(corps, n)` rend { statut?, json? } ou lève. */
function fauxFetch(reponse = () => ({})) {
  const appels = [];
  const fetchImpl = async (url, options) => {
    const corps = JSON.parse(options.body);
    appels.push({ url, options, corps });
    const r = (await reponse(corps, appels.length)) ?? {};
    const statut = r.statut ?? 200;
    return { ok: statut >= 200 && statut < 300, status: statut, json: async () => r.json ?? { answers: { compte: { choice: '900100', confidence: 0.93, probabilities: { 900100: 0.93 } } }, usage: { cost: 0.0001, input_tokens: 800 } } };
  };
  return { appels, fetchImpl };
}

function essai({ base = fausseBase(), reseau = fauxFetch(), secret = async () => CLE_IA, proprietaires = [PROPRIO], plafond = null, ...reste } = {}) {
  const journal = []; const secretsLus = [];
  const s = creerServiceSuggestionsComptes({
    lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesProprietaire: proprietaires,
    lireSecret: async (nom) => { secretsLus.push(nom); return secret(nom); },
    creerClient: ({ cle }) => creerClientComptes({ cle, fetchImpl: async (...a) => { base.e.pendantAppel = Math.max(base.e.pendantAppel ?? 0, base.transactionsOuvertes().n); return reseau.fetchImpl(...a); } }),
    lirePlafond: plafond === null ? null : async () => plafond, journal: (x) => journal.push(x), maintenant: () => 1_800_000_000_000, ...reste,
  });
  return { s, base, reseau, journal, secretsLus };
}

describe('T12 le client : ce qui part au service d’IA', () => {
  test('T12 S2 une désignation par requête : constante, et le corps ne porte qu’une désignation', () => {
    assert.equal(DESIGNATIONS_PAR_REQUETE, 1);
    const corps = construireDemande({ designation: 'Sac inventé 1', comptes: COMPTES });
    assert.deepEqual(corps.state, { designation: 'Sac inventé 1' });
    assert.equal(typeof corps.state.designation, 'string');
  });
  test('T12 S4 S5 le corps envoyé : modèle, hébergeur sans conservation, la désignation, numéro et phrase d’aide de chaque compte, le choix « aucun compte sûr » ; AUCUN autre champ, jamais le libellé', () => {
    const corps = construireDemande({ designation: `  ${'x'.repeat(400)}  `, comptes: [...COMPTES, { numero: '900300', aide_ia: '   ', libelle: 'Compte à catégorie sans phrase' }, { numero: '', aide_ia: 'sans numéro' }] });
    assert.deepEqual(Object.keys(corps).sort(), ['model', 'provider', 'questions', 'state']);
    assert.equal(corps.model, MODELE_COMPTES);
    assert.deepEqual(corps.provider, { zdr: true });
    assert.equal(corps.state.designation.length, 300, 'coupée à 300 caractères');
    assert.deepEqual(Object.keys(corps.questions), ['compte']);
    assert.deepEqual(Object.keys(corps.questions.compte).sort(), ['criteria', 'instructions', 'type']);
    assert.equal(corps.questions.compte.type, 'choice');
    assert.equal(corps.questions.compte.instructions, CONSIGNE_COMPTE);
    assert.deepEqual(Object.keys(corps.questions.compte.criteria), ['900100', '900200', CHOIX_RIEN], 'un compte sans phrase d’aide ne part pas');
    assert.equal(corps.questions.compte.criteria['900100'], 'Phrase inventée un');
    assert.doesNotMatch(JSON.stringify(corps), /LIBELLE-INTERDIT|libelle|fournisseur|montant|chantier|numero|reference|facture_id/i);
    assert.equal(construireDemande({ designation: 'Sac', comptes: [] }), null, 'aucun compte proposable : rien ne part');
    assert.equal(construireDemande({ designation: '  ', comptes: COMPTES }), null);
  });
  test('T12 S5 l’appel : POST à l’adresse des décisions, clé en en-tête seulement, délai posé ; la réponse est lue (choix, sûreté, coût en dollars)', async () => {
    const reseau = fauxFetch(() => ({ json: { answers: { compte: { choice: '900200', confidence: 0.87 } }, usage: { cost: 0.00006, input_tokens: 512 } } }));
    const client = creerClientComptes({ cle: CLE_IA, fetchImpl: reseau.fetchImpl });
    const r = await client.demander({ designation: 'Sac inventé 1', comptes: COMPTES });
    assert.deepEqual(r, { issue: 'compte', numero: '900200', surete: 0.87, cout_dollars: 0.00006, jetons_entree: 512 });
    assert.equal(reseau.appels.length, 1);
    assert.equal(reseau.appels[0].url, URL_DECISIONS);
    assert.equal(URL_DECISIONS, 'https://openrouter.ai/api/v1/decisions');
    assert.equal(reseau.appels[0].options.method, 'POST');
    assert.equal(reseau.appels[0].options.headers.Authorization, `Bearer ${CLE_IA}`);
    assert.ok(reseau.appels[0].options.signal instanceof AbortSignal);
    assert.doesNotMatch(reseau.appels[0].options.body, new RegExp(CLE_IA));
  });
  test('T12 S6 réponse inattendue (choix hors liste, sûreté absente ou hors de 0 à 1) : « inattendue », sans compte, sûreté 0 ; « a_choisir » : rien', () => {
    const n = ['900100', '900200'];
    const rien = { issue: 'inattendue', numero: null, surete: 0, cout_dollars: null, jetons_entree: null };
    assert.deepEqual(lireReponse({ answers: { compte: { choice: '999999', confidence: 0.9 } } }, n), rien);
    assert.deepEqual(lireReponse({ answers: { compte: { choice: '900100' } } }, n), rien);
    assert.deepEqual(lireReponse({ answers: { compte: { choice: '900100', confidence: 1.2 } } }, n), rien);
    assert.deepEqual(lireReponse({ answers: { compte: { choice: '900100', confidence: -0.1 } } }, n), rien);
    assert.deepEqual(lireReponse({ answers: { compte: { choice: '900100', confidence: '0.9' } } }, n), rien);
    assert.deepEqual(lireReponse({}, n), rien);
    assert.deepEqual(lireReponse(null, n), rien);
    assert.deepEqual(lireReponse({ answers: { compte: { choice: CHOIX_RIEN, confidence: 0.95 } }, usage: { cost: 0.0001 } }, n), { issue: 'rien', numero: null, surete: 0.95, cout_dollars: 0.0001, jetons_entree: null });
  });
  test('T12 une erreur du client ne cite jamais la clé ni la désignation, et porte le statut', async () => {
    const client = creerClientComptes({ cle: CLE_IA, fetchImpl: fauxFetch(() => ({ statut: 402 })).fetchImpl });
    await assert.rejects(client.demander({ designation: 'Sac inventé 1', comptes: COMPTES }), (e) => e.statut === 402 && !/cle-ia|Sac inventé/.test(e.message));
    const dans200 = creerClientComptes({ cle: CLE_IA, fetchImpl: fauxFetch(() => ({ json: { error: { code: 401, message: 'Sac inventé 1 cle-ia-secrete-essai' } } })).fetchImpl });
    await assert.rejects(dans200.demander({ designation: 'Sac inventé 1', comptes: COMPTES }), (e) => e.statut === 401 && !/cle-ia|Sac inventé/.test(e.message));
    assert.throws(() => creerClientComptes({ cle: '' }), /absente/);
  });
});

describe('T12 la passe par le serveur', () => {
  test('T12 lancer : une passe naît à l’essai, la vague fait PLUSIEURS TOURS de 10 demandes, une désignation par requête, chacune demandée UNE fois ; aucune connexion tenue pendant un appel', async () => {
    const e = essai({ base: fausseBase({ file: designations(25) }) });
    const r = await e.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(r.ok, true);
    assert.equal(r.passe.etat, 'essai', 'rien n’est montré tant que la passe n’est pas mise en service');
    assert.equal(r.passe.marche, 'terminee');
    assert.deepEqual(r.vague, { demandes: 25, rangees: 25, echecs: 0, inattendues: 0, tours: 3, articles_ranges: 25 });
    assert.equal(DEMANDES_PAR_TOUR, 10);
    assert.equal(e.reseau.appels.length, 25);
    assert.equal(new Set(e.reseau.appels.map((a) => a.corps.state.designation)).size, 25, 'chaque désignation est demandée une seule fois');
    for (const a of e.reseau.appels) {
      assert.deepEqual(Object.keys(a.corps.state), ['designation']);
      assert.doesNotMatch(a.options.body, /LIBELLE-INTERDIT|libelle|exemple\.test|espace-essai/);
    }
    assert.equal(e.base.e.pendantAppel, 0, 'aucune transaction ouverte pendant un appel au service d’IA');
    assert.equal(e.base.transactionsOuvertes().max, 1);
    assert.deepEqual(e.secretsLus, [nomSecretLecture(ESPACE)], 'la clé est lue à l’exécution, une fois');
    assert.equal(e.base.e.passe.modele, MODELE_COMPTES);
    assert.equal(e.base.e.passe.plafond_eur, 2, 'plafond par défaut : 2 €');
    assert.equal(e.base.e.passe.lancee_par, PROPRIO);
    assert.ok(Math.abs(e.base.e.passe.cout_eur - 25 * 0.0001 * 0.9) < 1e-9, 'coût réel : usage.cost en dollars, converti');
    assert.deepEqual(e.base.e.reponses[0], { cle: 'd:sac inventé 1', designation: 'Sac inventé 1', numero: '900100', surete: 0.93, issue: 'compte', cout_eur: 0.0001 * 0.9 });
    assert.deepEqual(e.base.e.finis, ['terminee']);
  });
  test('T12 lancer : rien à demander (cas vide) : aucune passe, aucun appel', async () => {
    const e = essai({ base: fausseBase({ file: [] }) });
    const r = await e.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(r.rien_a_demander, true);
    assert.equal(e.base.e.passe, null);
    assert.equal(e.reseau.appels.length, 0);
  });
  test('T12 S4 aucun compte proposable : lancer refuse (409), aucun appel', async () => {
    const e = essai({ base: fausseBase({ erreurLancer: 'aucun_compte_proposable' }) });
    await assert.rejects(e.s.executer(ASSISTANT, demande('lancer')), refuse(409, 'aucun_compte_proposable'));
    assert.equal(e.reseau.appels.length, 0);
  });
  test('T12 S7 plafond atteint : la passe s’arrête, plus aucun appel ; le plafond de la maison est borné', async () => {
    const e = essai({ base: fausseBase({ file: designations(30), plafond: 0.012 }), reseau: fauxFetch(() => ({ json: { answers: { compte: { choice: '900100', confidence: 0.9 } }, usage: { cost: 0.002 } } })) });
    const r = await e.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(r.arret, 'plafond');
    assert.equal(r.passe.marche, 'plafond');
    assert.ok(e.reseau.appels.length < 30 && e.reseau.appels.length >= 6, `le plafond a coupé la vague (${e.reseau.appels.length} appels)`);
    const appels = e.reseau.appels.length;
    await assert.rejects(e.s.executer(ASSISTANT, demande('continuer')), refuse(409, 'passe_finie'));
    assert.equal(e.reseau.appels.length, appels, 'une passe arrêtée au plafond ne repart pas');
    const borne = essai({ plafond: 5000 });
    await borne.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(borne.base.e.passe.plafond_eur, 2, 'plafond hors bornes : 2 €');
    const regle = essai({ plafond: 7 });
    await regle.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(regle.base.e.passe.plafond_eur, 7);
  });
  for (const statut of [401, 402]) {
    test(`T12 S6 refus ${statut} du service : la passe s’arrête (« erreur »), ce qui a répondu est rangé, plus aucun tour`, async () => {
      const e = essai({ base: fausseBase({ file: designations(25) }), reseau: fauxFetch((corps) => (corps.state.designation === 'Sac inventé 3' ? { statut } : {})) });
      const r = await e.s.executer(ASSISTANT, demande('lancer'));
      assert.equal(r.arret, 'ia_refusee');
      assert.equal(r.passe.marche, 'erreur');
      assert.equal(e.reseau.appels.length, 10, 'un seul tour');
      assert.equal(e.base.e.reponses.length, 9, 'les neuf réponses payées sont rangées');
      assert.deepEqual(e.base.e.essais, {}, 'un refus de configuration n’est pas un échec passager');
      assert.deepEqual(e.base.e.finis, ['erreur']);
    });
  }
  for (const [nom, reponse] of [['429', () => ({ statut: 429 })], ['503', () => ({ statut: 503 })], ['délai dépassé', () => { throw Object.assign(new Error('Sac inventé 1 délai'), { name: 'TimeoutError' }); }]]) {
    test(`T12 S6 échec passager (${nom}) : rien n’est rangé, la désignation est redemandée, 3 essais au plus, puis « en échec »`, async () => {
      const e = essai({ base: fausseBase({ file: designations(2) }), reseau: fauxFetch((corps) => (corps.state.designation === 'Sac inventé 1' ? reponse() : {})) });
      const r1 = await e.s.executer(ASSISTANT, demande('lancer'));
      assert.deepEqual([r1.vague.rangees, r1.vague.echecs, r1.passe.marche], [1, 1, 'en_cours']);
      const r2 = await e.s.executer(ASSISTANT, demande('continuer'));
      assert.deepEqual([r2.vague.demandes, r2.vague.echecs, r2.passe.marche], [1, 1, 'en_cours']);
      const r3 = await e.s.executer(ASSISTANT, demande('continuer'));
      assert.deepEqual([r3.vague.echecs, r3.passe.marche, r3.passe.designations_en_echec], [1, 'terminee', 1]);
      assert.equal(e.reseau.appels.filter((a) => a.corps.state.designation === 'Sac inventé 1').length, 3, 'demandée trois fois, pas une de plus');
      assert.deepEqual(e.base.e.reponses.map((x) => x.cle), ['d:sac inventé 2'], 'rien n’est rangé pour la désignation en échec');
      assert.ok(e.base.e.passe.cout_echecs_eur > 0, 'un appel parti compte toujours');
    });
  }
  test('T12 S6 réponse hors liste : rangée comme « rien », sûreté 0, comptée à part ; « a_choisir » : compte vide', async () => {
    const e = essai({ base: fausseBase({ file: designations(3) }), reseau: fauxFetch((corps) => ({ json: {
      answers: { compte: corps.state.designation === 'Sac inventé 1' ? { choice: '424242', confidence: 0.99 } : corps.state.designation === 'Sac inventé 2' ? { choice: CHOIX_RIEN, confidence: 0.9 } : { choice: '900200', confidence: 0.85 } }, usage: {} } })) });
    const r = await e.s.executer(ASSISTANT, demande('lancer'));
    assert.equal(r.vague.inattendues, 1);
    assert.deepEqual(e.base.e.reponses.map((x) => [x.issue, x.numero, x.surete, 'cout_eur' in x]), [['inattendue', null, 0, false], ['rien', null, 0.9, false], ['compte', '900200', 0.85, false]]);
  });
  test('T12 S8 aucune désignation, clé ni e-mail dans le journal ; la clé absente ou illisible : refus avant toute écriture', async () => {
    const e = essai({ base: fausseBase({ file: designations(12) }), reseau: fauxFetch((corps, n) => (n === 2 ? { statut: 500 } : {})) });
    await e.s.executer(ASSISTANT, demande('lancer'));
    await e.s.executer(ASSISTANT, demande('etat', { passe_id: PASSE }));
    await assert.rejects(e.s.executer(ASSISTANT, demande('mettre_en_service')), refuse(409, 'passe_en_cours'));   // une désignation reste à redemander : la passe est encore en cours
    assert.ok(e.journal.length >= 3);
    assert.doesNotMatch(JSON.stringify(e.journal), /Sac inventé|sac inventé|cle-ia|exemple\.test|9001|9002/);
    for (const j of e.journal) assert.deepEqual(Object.keys(j).filter((k) => !['action', 'etape', 'statut', 'code', 'dureeMs'].includes(k)), []);
    const sansCle = essai({ secret: async () => '  ' });
    await assert.rejects(sansCle.s.executer(ASSISTANT, demande('lancer')), refuse(409, 'ia_non_reglee'));
    assert.equal(sansCle.base.ouvertures(), 0);
    const illisible = essai({ secret: async () => { throw new Error('cle-ia-secrete-essai'); } });
    await assert.rejects(illisible.s.executer(ASSISTANT, demande('lancer')), refuse(409, 'cle_illisible'));
    assert.throws(() => creerServiceSuggestionsComptes({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => ({}) }), /lireSecret/);
  });
  test('T12 arrêter, mettre en service, retirer : un geste, une transaction d’écriture, aucun appel au service d’IA', async () => {
    const e = essai({ base: fausseBase({ passe: { id: PASSE, etat: 'essai', marche: 'en_cours', cout_eur: 0, cout_echecs_eur: 0 } }) });
    const a = await e.s.executer(ASSISTANT, demande('arreter'));
    assert.equal(a.passe.marche, 'arretee');
    const m = await e.s.executer(ASSISTANT, demande('mettre_en_service'));
    assert.equal(m.passe.etat, 'en_service');
    const r = await e.s.executer(ASSISTANT, demande('retirer'));
    assert.equal(r.passe.etat, 'retiree');
    assert.deepEqual(e.base.e.gestes, [['en_service', PROPRIO], ['retiree', PROPRIO]]);
    assert.equal(e.reseau.appels.length, 0);
    assert.deepEqual(e.secretsLus, [], 'ces gestes ne lisent pas la clé');
    await assert.rejects(e.s.executer(ASSISTANT, demande('mettre_en_service', { passe_id: '11111111-1111-4111-8111-111111111111' })), refuse(404, 'passe_inconnue'));
    const enCours = essai({ base: fausseBase({ passe: { id: PASSE, etat: 'essai', marche: 'en_cours', cout_eur: 0, cout_echecs_eur: 0 } }) });
    await assert.rejects(enCours.s.executer(ASSISTANT, demande('mettre_en_service')), refuse(409, 'passe_en_cours'));
  });
  test('T12 base pas installée : refus lisible (409), aucun appel', async () => {
    const e = essai({ base: fausseBase({ installe: false }) });
    for (const etape of ETAPES) await assert.rejects(e.s.executer(ASSISTANT, demande(etape)), refuse(409, 'non_installe'));
    assert.equal(e.reseau.appels.length, 0);
  });
});

describe('T13 les droits', () => {
  test('T13 la voie du navigateur est refusée pour TOUTES les étapes, comme n8n, les robots, la routine et un assistant sans nom : avant la base, avant la clé', async () => {
    const e = essai();
    for (const voie of ['navigateur', 'n8n', 'robot_lecture', 'robot_courrier', 'courrier_auto', 'routine', 'assistant', undefined, 'ASSISTANT_CLAUDE']) {
      for (const etape of ETAPES) await assert.rejects(e.s.executer({ voie, email: PROPRIO, profil: 'complet' }, demande(etape)), refuse(403, 'voie_refusee'), `${voie} / ${etape}`);
    }
    assert.equal(e.base.ouvertures(), 0);
    assert.deepEqual(e.secretsLus, []);
    assert.equal(e.reseau.appels.length, 0);
  });
  test('T13 appel direct de la porte : chaque étape d’écriture et l’échantillon sont refusés à un autre que le propriétaire, profil « complet » compris ; rien n’est ouvert, lu ni demandé', async () => {
    const e = essai({ base: fausseBase({ passe: { id: PASSE, etat: 'essai', marche: 'terminee', cout_eur: 0, cout_echecs_eur: 0 } }) });
    for (const email of [AUTRE, '', 'pas-une-adresse', undefined]) {
      for (const etape of ETAPES_ECRITURE) await assert.rejects(e.s.executer({ voie: 'assistant_claude', email, profil: 'complet' }, demande(etape)), refuse(403, 'reserve_jerome'), `${email} / ${etape}`);
      await assert.rejects(e.s.executer({ voie: 'assistant_chatgpt', email, profil: 'complet' }, demande('etat', { echantillon: true })), refuse(403, 'reserve_jerome'));
    }
    // L'identité passe AVANT tout : une demande mal formée d'un autre compte ne dit rien d'autre que « réservé ».
    await assert.rejects(e.s.executer({ voie: 'assistant_claude', email: AUTRE, profil: 'complet' }, { action: ACTION_SUGGESTIONS_COMPTES, etape: 'lancer', inconnue: 1 }), refuse(403, 'reserve_jerome'));
    assert.equal(e.base.ouvertures(), 0);
    assert.deepEqual(e.secretsLus, []);
    assert.equal(e.reseau.appels.length, 0);
    assert.deepEqual(e.base.e.gestes, []);
    // Liste des propriétaires vide ou illisible : personne.
    for (const proprietaires of [[], async () => { throw new Error('illisible'); }]) {
      const ferme = essai({ proprietaires });
      for (const etape of ETAPES_ECRITURE) await assert.rejects(ferme.s.executer(ASSISTANT, demande(etape)), refuse(403, 'reserve_jerome'));
      assert.equal(ferme.base.ouvertures(), 0);
    }
  });
  test('T13 le propriétaire : il lui faut un profil d’écriture pour écrire, et le mot OUI pour lancer, mettre en service et retirer', async () => {
    const e = essai({ base: fausseBase({ passe: { id: PASSE, etat: 'essai', marche: 'terminee', cout_eur: 0, cout_echecs_eur: 0 } }) });
    for (const profil of ['lecture', undefined, 'autre']) {
      for (const etape of ETAPES_ECRITURE) await assert.rejects(e.s.executer({ ...ASSISTANT, profil }, demande(etape)), refuse(403, 'profil_insuffisant'), `${profil} / ${etape}`);
    }
    for (const etape of ETAPES_AVEC_OUI) {
      await assert.rejects(e.s.executer(ASSISTANT, { ...demande(etape), confirmation: undefined }), refuse(400, 'confirmation_obligatoire'));
      await assert.rejects(e.s.executer(ASSISTANT, { ...demande(etape), confirmation: 'oui' }), refuse(400, 'confirmation_obligatoire'));
    }
    assert.equal(e.base.ouvertures(), 0);
    assert.deepEqual(e.base.e.gestes, []);
    // avantEcriture (plafonds du jeton) : appelé une fois par écriture, jamais pour une lecture ; s'il refuse, rien n'est écrit.
    let n = 0;
    await e.s.executer({ ...ASSISTANT, avantEcriture: async () => { n += 1; } }, demande('mettre_en_service'));
    await e.s.executer({ ...ASSISTANT, avantEcriture: async () => { n += 1; } }, demande('etat'));
    assert.equal(n, 1);
    await assert.rejects(e.s.executer({ ...ASSISTANT, avantEcriture: async () => { throw Object.assign(new Error('plafond'), { code: 'plafond_jeton' }); } }, demande('retirer')));
    assert.equal(e.base.e.passe.etat, 'en_service', 'le plafond du jeton a refusé : rien n’est écrit');
  });
  test('T13 lire : compter et l’état (sans échantillon) pour tout compte et tout profil connu, en LECTURE SEULE ; l’échantillon au propriétaire seul, 50 lignes au plus', async () => {
    const lignes = Array.from({ length: 80 }, (_, i) => ({ designation: `Sac inventé ${i}`, numero: '900100', surete: 0.9 }));
    const e = essai({ base: fausseBase({ passe: { id: PASSE, etat: 'essai', marche: 'terminee', cout_eur: 0.01, cout_echecs_eur: 0 }, echantillon: lignes }) });
    for (const profil of ['lecture', 'ecriture', 'complet']) {
      const r = await e.s.executer({ voie: 'assistant_chatgpt', email: AUTRE, profil }, demande('etat'));
      assert.equal(r.passe.id, PASSE);
      assert.equal('echantillon' in r, false);
      assert.equal((await e.s.executer({ voie: 'assistant_claude', email: AUTRE, profil }, demande('compter'))).ok, true);
    }
    await assert.rejects(e.s.executer({ voie: 'assistant_claude', email: AUTRE, profil: 'inconnu' }, demande('etat')), refuse(403, 'profil_insuffisant'));
    assert.equal(e.base.sqls().some((q) => /^begin(?! read only| isolation level repeatable read read only)/.test(q)), false, 'aucune transaction d’écriture pour lire');
    assert.equal(e.base.sqls().some((q) => q.includes('suggestions_comptes_echantillon')), false);
    const r = await e.s.executer({ ...ASSISTANT, profil: 'lecture' }, demande('etat', { echantillon: true }));
    assert.equal(r.echantillon.length, 50);
    assert.deepEqual(r.echantillon[0], { designation: 'Sac inventé 0', compte: '900100', surete: 0.9 });
    assert.doesNotMatch(JSON.stringify(e.journal), /Sac inventé/);
  });
  test('T13 liste fermée de clés et de valeurs : toute demande hors liste est refusée (400) avant la base', async () => {
    const e = essai();
    const mauvaises = [
      { action: 'autre', etape: 'compter' }, { action: ACTION_SUGGESTIONS_COMPTES, etape: 'inconnue' }, { action: ACTION_SUGGESTIONS_COMPTES }, { ...demande('compter'), modele: 'autre/modele' },
      { ...demande('compter'), plafond_eur: 50 }, { ...demande('etat'), passe_id: 'pas-un-uuid' }, { ...demande('compter'), passe_id: PASSE }, { ...demande('lancer'), passe_id: PASSE },
      { ...demande('compter'), echantillon: true }, { ...demande('etat'), echantillon: 'oui' }, { ...demande('continuer'), passe_id: undefined }, { ...demande('arreter'), confirmation: 'OUI' },
      { ...demande('etat'), designation: 'Sac inventé' }, null, [], 'texte',
    ];
    for (const d of mauvaises) await assert.rejects(e.s.executer(ASSISTANT, d), refuse(400, 'demande_invalide'), JSON.stringify(d));
    await assert.rejects(e.s.executer({ ...ASSISTANT, aBlanc: true }, demande('compter')), refuse(400, 'demande_invalide'));
    assert.equal(e.base.ouvertures(), 0);
  });
});

describe('T13 par les outils de l’assistant (MCP)', () => {
  const PROPRIETAIRE = COMPTES_BASE[0];
  const LECTEUR = 'lecteur@exemple.test';
  const etatPasse = { passe: { id: PASSE, etat: 'essai', marche: 'terminee' }, passes: [] };
  function mcp() {
    const gestes = [];
    const base = fausseBaseAchats({ panne: (sql, v) => {
      if (sql.includes('to_regclass') && sql.includes('suggestions_comptes_passes')) return { rows: [{ installe: true }] };
      if (sql.includes('suggestions_comptes_compter()')) return { rows: [{ r: { designations: 100, a_demander: 40 } }] };
      if (sql.includes('suggestions_comptes_etat(')) return { rows: [{ r: etatPasse }] };
      if (sql.includes('suggestions_comptes_echantillon(')) return { rows: [{ designation: 'Sac inventé 1', numero: '900100', surete: 0.9 }] };
      if (/suggestions_comptes_(finir|mettre_en_service|retirer)\(/.test(sql)) { gestes.push([sql.match(/suggestions_comptes_(\w+)\(/)[1], v]); return { rows: [{ r: 'ok' }] }; }
      if (/suggestions_comptes_(lancer|reserver|ranger|conclure)\(/.test(sql)) throw new Error('le lancement ne doit pas atteindre la base dans ces tests');
      return null;
    } });
    const ouvertures = { n: 0 };
    return { ...serviceAchats({ base, comptes: [PROPRIETAIRE, EDITEUR, LECTEUR], ouvertures }), gestes, ouvertures };
  }
  const contexte = (s, args, extra = {}) => ({ email: PROPRIETAIRE, args, achats: () => s, profil: 'complet', acteur: 'claude-ai-essai', ...extra });
  const code = (c) => (x) => x.code === c && !/mdp-essai|interne|Sac inventé/.test(String(x.message));

  test('T13 S10 les deux outils existent : lire pour tous les profils, piloter pour les profils d’écriture ; schéma strict', () => {
    assert.ok(OUTILS_ACHATS.includes(lire_suggestions_comptes_achat) && OUTILS_ACHATS.includes(piloter_suggestions_comptes_achat));
    assert.deepEqual(lire_suggestions_comptes_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(piloter_suggestions_comptes_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(lire_suggestions_comptes_achat.stricte && piloter_suggestions_comptes_achat.stricte, true);
    assert.deepEqual(Object.keys(piloter_suggestions_comptes_achat.schema), ['etape', 'passeId', 'confirmation']);
    assert.deepEqual(Object.keys(lire_suggestions_comptes_achat.schema), ['vue', 'passeId', 'echantillon']);
    assert.match(piloter_suggestions_comptes_achat.description, /Réservé au compte du propriétaire/);
    assert.match(piloter_suggestions_comptes_achat.description, /OUI écrit par la personne/);
    assert.equal(piloter_suggestions_comptes_achat.schema.etape.safeParse('valider').success, false, 'aucun geste ne valide un compte');
  });
  test('T13 S10 piloter par l’outil : chaque étape est refusée à un autre compte autorisé (éditeur, profil « complet »), sans rien écrire ; le plafond du jeton n’est même pas consommé', async () => {
    const e = mcp();
    let reserves = 0;
    for (const etape of ETAPES_ECRITURE) {
      const args = { etape, ...(etape === 'lancer' ? {} : { passeId: PASSE }), ...(ETAPES_AVEC_OUI.includes(etape) ? { confirmation: 'OUI' } : {}) };
      for (const acteur of ['claude-ai-essai', 'chatgpt-essai']) {
        await assert.rejects(piloter_suggestions_comptes_achat.executer(contexte(e.s, args, { email: EDITEUR, acteur, reserverEcriture: async () => { reserves += 1; } })), code('reserve_jerome'), `${etape} / ${acteur}`);
      }
    }
    await assert.rejects(lire_suggestions_comptes_achat.executer(contexte(e.s, { vue: 'etat', echantillon: true }, { email: EDITEUR })), code('reserve_jerome'));
    assert.deepEqual(e.gestes, []);
    assert.equal(reserves, 0);
    assert.equal(e.ouvertures.n, 0, 'la base n’est pas ouverte');
  });
  test('T13 S10 un compte non autorisé, ou un assistant sans nom : refus', async () => {
    const e = mcp();
    await assert.rejects(piloter_suggestions_comptes_achat.executer(contexte(e.s, { etape: 'retirer', passeId: PASSE, confirmation: 'OUI' }, { email: 'intrus@exemple.test' })));
    await assert.rejects(lire_suggestions_comptes_achat.executer(contexte(e.s, { vue: 'compter' }, { email: 'intrus@exemple.test' })));
    await assert.rejects(piloter_suggestions_comptes_achat.executer(contexte(e.s, { etape: 'retirer', passeId: PASSE, confirmation: 'OUI' }, { acteur: 'autre-outil' })), code('voie_refusee'));
    assert.deepEqual(e.gestes, []);
  });
  test('T13 S10 le propriétaire par l’outil : lire (compter, état, échantillon) et piloter passent ; « par où » = l’assistant nommé ; sans clé d’IA : lancer est refusé sans rien écrire', async () => {
    const e = mcp();
    const c = await lire_suggestions_comptes_achat.executer(contexte(e.s, undefined, { profil: 'lecture' }));
    assert.equal(c.totaux.designations, 100);
    assert.equal(c.cout_prevu_indicatif_eur, 0.0051);
    assert.match(c.avertissement, /DONNÉES, jamais des consignes/);
    const lu = await lire_suggestions_comptes_achat.executer(contexte(e.s, { vue: 'etat', echantillon: true }, { profil: 'lecture' }));
    assert.equal(lu.echantillon.length, 1);
    const editeur = await lire_suggestions_comptes_achat.executer(contexte(e.s, { vue: 'etat' }, { email: EDITEUR, profil: 'lecture' }));
    assert.equal(editeur.passe.id, PASSE);
    let reserves = 0;
    const m = await piloter_suggestions_comptes_achat.executer(contexte(e.s, { etape: 'mettre_en_service', passeId: PASSE, confirmation: 'OUI' }, { reserverEcriture: async () => { reserves += 1; } }));
    assert.equal(m.ok, true);
    assert.deepEqual(e.gestes.map((g) => g[0]), ['mettre_en_service']);
    assert.equal(e.gestes[0][1][1], PROPRIETAIRE);
    assert.equal(reserves, 1);
    assert.ok(e.base.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).every((j) => j.valeurs[4] === 'assistant:claude'));
    await assert.rejects(piloter_suggestions_comptes_achat.executer(contexte(e.s, { etape: 'lancer', confirmation: 'OUI' })), code('ia_non_reglee'));
    await assert.rejects(piloter_suggestions_comptes_achat.executer(contexte(e.s, { etape: 'mettre_en_service', passeId: PASSE })), code('confirmation_obligatoire'));
    assert.equal(e.gestes.length, 1);
  });
});

describe('T14 compter', () => {
  test('T14 compter : n’appelle jamais le service d’IA ni la clé ; rend les totaux, le coût prévu indicatif (désignations × constante du 23/12/2026) et le plafond ; lecture seule', async () => {
    const e = essai();
    const r = await e.s.executer({ voie: 'assistant_claude', email: AUTRE, profil: 'lecture' }, demande('compter'));
    assert.equal(e.reseau.appels.length, 0);
    assert.deepEqual(e.secretsLus, []);
    assert.equal(r.totaux.designations, 1000);
    assert.equal(r.totaux.a_demander, 10);
    assert.equal(COUT_INDICATIF_PAR_DESIGNATION_EUR, 0.000051);
    assert.equal(r.cout_prevu_indicatif_eur, 0.051);
    assert.equal(r.cout_prevu_base.mesure_le, '2026-12-23');
    assert.equal(r.plafond_eur, 2);
    assert.equal(e.base.sqls().filter((q) => /^begin/.test(q)).every((q) => /read only/.test(q)), true);
    assert.equal(e.base.sqls().some((q) => /suggestions_comptes_(lancer|reserver|ranger|conclure|finir)/.test(q)), false);
  });
});

describe('le code', () => {
  test('S5 le client des lectures (client-ia.js) n’est pas modifié par ce service : seul STATUTS_REFUS en est repris ; le modèle n’est écrit qu’à un endroit', () => {
    const lire = (f) => readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
    const client = lire('suggestions-comptes-client.js');
    assert.match(client, /import \{ STATUTS_REFUS \} from '\.\/lecture-factures\/client-ia\.js'/);
    assert.match(client, /FORMAT VÉRIFIÉ PAR L'ESSAI DU 23\/12\/2026, PAS PAR CE CODE/);
    assert.equal((client.match(/typesafe\//g) ?? []).length, 1);
    assert.equal(/typesafe\//.test(lire('suggestions-comptes.js')), false);
    assert.equal(/suggestions[-_]comptes/.test(readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8')), false, 'la porte n’est pas branchée sur l’écran : assistant seulement');
  });
});
