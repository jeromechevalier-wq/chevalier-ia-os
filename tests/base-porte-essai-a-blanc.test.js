// Essai à blanc de la porte de la base (décision de Jérôme du 04/12/2026) : pour les tests automatiques qui ne doivent laisser AUCUNE trace dans la base
// (le déclencheur `socle_pas_de_suppression` interdit tout DELETE). La transaction fait son travail puis la porte envoie `rollback` au lieu de `commit`.
// Ici : faux `pg` en mémoire, faux vérificateur de jeton, aucune base réelle, aucun réseau ; adresses en exemple.fr / exemple.test (« jerome@exemple.fr » est une adresse INVENTÉE qui
// joue le compte de Jérôme : la vraie liste est injectée dans functions/src/index.js). Le vrai PostgreSQL (aucune ligne laissée, trous de numérotation) : outils/base/tester-porte.mjs (EB-R*).
// Chaque test porte le numéro de son critère d'acceptation (EB1 à EB14).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  creerGestionnaireBasePorte, creerAccesBase, validerConfiguration, ConfigurationAbsente, ligneDeJournalPorte, ENTETES_CORS,
  ENTETE_ESSAI_A_BLANC, MESSAGE_ESSAI_A_BLANC_REFUSE, MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE, demandeEssaiABlanc, essaiABlancPermis, exigerEssaiABlanc,
  UTILISATEUR_N8N, UTILISATEUR_ROBOT_COURRIER, UTILISATEUR_ROBOT_LECTURE,
} from '../functions/src/base/porte-base.js';
import { ErreurPorte, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC, VOIES_ACHATSBASE } from '../functions/src/base/achats-base.js';
import { creerServiceCourrierActions, ACTIONS_COURRIER, ACTIONS_COURRIER_A_BLANC, ACTIONS_COURRIER_REFUSEES_A_BLANC } from '../functions/src/base/courrier-actions.js';
import { ACTIONS_DEVISBASE, ACTIONS_DEVISBASE_A_BLANC, ACTIONS_DEVISBASE_REFUSEES_A_BLANC } from '../functions/src/base/devis-base.js';
import { creerServiceCourrier } from '../functions/src/base/courrier-base.js';
import { creerServiceLecture } from '../functions/src/base/lecture-courrier.js';
import { recevoirPieceCourrier, ACTION_LANCER_LECTURE } from '../functions/src/base/achats-pont-courrier.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const JEROME = 'jerome@exemple.fr';          // adresse inventée : le seul compte de la liste `comptesEssaiABlanc` de ces tests
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE] };
const CONFIG_OUVERTE = validerConfiguration(JSON.stringify({ ...SECRET, essai_a_blanc: true }));   // une maison d'essai
const CONFIG_FERMEE = validerConfiguration(JSON.stringify(SECRET));                                  // la vraie maison : le champ est ABSENT
const A_BLANC = { 'X-Porte-Essai-A-Blanc': 'true' };
const F = '00000000-0000-4000-8000-000000000001';

const RELATIONS = [{ relation: 'factures', colonne: 'id', type: 'uuid' }, { relation: 'factures', colonne: 'numero', type: 'text' }];
const FONCTIONS = [
  { nom: 'modifier_agence', ensemble: false, composite: false, vide: true, noms: ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'jsonb', 'text', 'uuid'] },
  { nom: 'marquer_test_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_test', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'boolean', 'text', 'uuid'] },
  { nom: 'creer_chantier', ensemble: false, composite: false, vide: false, noms: ['p_nom', 'p_code', 'p_client', 'p_adresse', 'p_budget_ht', 'p_statut', 'p_date_debut', 'p_date_fin_prevue', 'p_qui', 'p_qui_id'], modes: [], types: ['text', 'text', 'text', 'text', 'numeric', 'text', 'date', 'date', 'text', 'uuid'] },
  { nom: 'basculer_favori_os', ensemble: false, composite: false, vide: true, noms: ['p_cle'], modes: [], types: ['text'] },
];

/** Faux `pg` : note chaque requête ; `repondre(sql, valeurs)` rend { rows } ou lève. */
function fausseBase(repondre = () => ({ rows: [] })) {
  const journal = [];
  const liberes = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
        if (/^(begin|commit|rollback|set local role|set constraints|savepoint|release savepoint|rollback to savepoint)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer(casse) { liberes.push(casse); },
    };
  };
  return { ouvrir, journal, liberes, sqls: () => journal.map((j) => j.sql), ouvertures: () => ouvertures };
}
/** La fin d'une transaction telle que la base l'a vue : 'commit', 'rollback' ou null (aucune transaction). */
const fins = (base) => base.sqls().filter((s) => s === 'commit' || s === 'rollback');

const JETONS = {
  jerome: { email: 'Jerome@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  editeur: { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },      // un compte d'un client, éditeur
  lecteur: { email: 'max@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },      // un compte d'un client, lecteur
  intrus: { email: 'intrus@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },    // hors des comptes de la maison
  jeromeNonVerifie: { email: JEROME, email_verified: false, role: 'authenticated', espace_base: ESPACE },
  jeromeAutreEspace: { email: JEROME, email_verified: true, role: 'authenticated', espace_base: 'autre-espace' },
};
const COMPTES_MAISON = [JEROME, 'lea@exemple.fr', 'max@exemple.fr'];

function porte({ base = fausseBase(), config = CONFIG_OUVERTE, comptesEssaiABlanc = [JEROME], services = {}, avecAchats = true } = {}) {
  const evenements = [];
  const fichiers = new Map();
  const stockage = {
    async ecrire(bucket, nom, contenu) { fichiers.set(`${bucket}/${nom}`, contenu); },
    async lire(bucket, nom) { return fichiers.get(`${bucket}/${nom}`) ?? null; },
  };
  const annuaire = [];
  const serviceAchats = avecAchats ? creerServiceAchatsBase({
    lireConfiguration: async () => config, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => COMPTES_MAISON.includes(e),
    chercherEntreprise: async (n) => { annuaire.push(n); return { disponible: true, trouve: false }; }, comptesEssai: comptesEssaiABlanc,
  }) : null;
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => config,
    lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => COMPTES_MAISON.includes(email),
    ouvrirConnexion: base.ouvrir,
    originesParDefaut: () => [ORIGINE],
    stockage,
    serviceAchats,
    comptesEssaiABlanc,
    journal: (e) => evenements.push(e),
    ...services,
  });
  return { gestionnaire, base, evenements, fichiers, annuaire, serviceAchats };
}

function requete(methode, url, { entetes = {}, corps, brut } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  return { method: methode, originalUrl: url, url, headers: h, body: corps, rawBody: brut, get: (n) => h[n.toLowerCase()] };
}
function reponse() {
  return {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; },
    end() { return this; },
    json() { return JSON.parse(this.corps); },
  };
}
async function appeler(p, methode, url, options) {
  const res = reponse();
  await p.gestionnaire(requete(methode, url, options), res);
  return res;
}
const nav = (jeton, plus = {}) => ({ Authorization: `Bearer ${jeton}`, ...plus });
const refuse = (code, statut) => (e) => { assert.ok(e instanceof ErreurPorte, e?.message); assert.equal(e.code, code); if (statut) assert.equal(e.statut, statut); return true; };

describe('EB1 le champ du secret', () => {
  test('EB1 validerConfiguration : champ absent = fermé ; true = ouvert ; false = fermé ; toute autre valeur = configuration refusée (jamais ouvert par une coquille)', () => {
    assert.equal(CONFIG_FERMEE.essai_a_blanc, false);
    assert.equal(CONFIG_OUVERTE.essai_a_blanc, true);
    assert.equal(validerConfiguration(JSON.stringify({ ...SECRET, essai_a_blanc: false })).essai_a_blanc, false);
    for (const v of ['true', 1, 'oui', null, {}, []]) {
      assert.throws(() => validerConfiguration(JSON.stringify({ ...SECRET, essai_a_blanc: v })), (e) => e instanceof ConfigurationAbsente && !/mdp-essai/.test(e.message), JSON.stringify(v));
    }
    assert.ok(Object.isFrozen(CONFIG_OUVERTE));
  });
});

describe('EB2 dansTransaction à blanc', () => {
  test('EB2 à blanc : begin → rôle → réglages → travail → ROLLBACK (jamais commit) ; le résultat du travail est rendu ; la connexion est rendue saine', async () => {
    const base = fausseBase(() => ({ rows: [{ n: 1 }] }));
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrir, comptesEssaiABlanc: [JEROME] });
    const r = await acces.dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME, aBlanc: true }, false, async (cx) => (await cx.interroger('insert into public.essai values (1) returning 1 as n')).rows[0]);
    assert.deepEqual(r, { n: 1 });
    assert.deepEqual(fins(base), ['rollback']);
    assert.equal(base.sqls()[0], 'begin');
    assert.equal(base.sqls().at(-1), 'rollback');
    assert.equal(base.sqls().at(-2), 'set constraints all immediate', 'les contrôles différés de la base sont joués juste avant d\'annuler');
    assert.deepEqual(base.liberes, [false]);
  });
  test('EB2 quinquies à blanc : un contrôle différé refusé (au moment de « set constraints all immediate ») remonte comme au vrai commit, puis rollback ; sans le mode, cette requête n\'est jamais envoyée', async () => {
    const refus = Object.assign(new Error('contrainte différée'), { code: '23503' });
    const base = fausseBase();
    const ouvrir = async () => { const cx = await base.ouvrir(); const interroger = cx.interroger; return { ...cx, interroger: async (sql, v) => { const r = await interroger(sql, v); if (sql === 'set constraints all immediate') throw refus; return r; } }; };
    const acces = creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: [JEROME] });
    await assert.rejects(acces.dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME, aBlanc: true }, false, async () => 'fait'), (e) => e === refus);
    assert.deepEqual(fins(base), ['rollback']);
    const reel = fausseBase();
    await creerAccesBase({ ouvrirConnexion: reel.ouvrir, comptesEssaiABlanc: [JEROME] }).dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME }, false, async () => 'fait');
    assert.ok(!reel.sqls().includes('set constraints all immediate'));
  });
  test('EB2 bis sans aBlanc (ou avec une valeur qui n\'est pas exactement true) : commit, comme avant', async () => {
    for (const aBlanc of [undefined, false]) {
      const base = fausseBase();
      const acces = creerAccesBase({ ouvrirConnexion: base.ouvrir, comptesEssaiABlanc: [JEROME] });
      await acces.dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME, aBlanc }, false, async () => null);
      assert.deepEqual(fins(base), ['commit']);
    }
  });
  test('EB2 ter à blanc, le travail lève : rollback (une seule fois), l\'erreur remonte', async () => {
    const base = fausseBase();
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrir, comptesEssaiABlanc: [JEROME] });
    await assert.rejects(acces.dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME, aBlanc: true }, false, async () => { throw new Error('boum'); }), /boum/);
    assert.deepEqual(fins(base), ['rollback']);
  });
  test('EB2 quater à blanc, le rollback final échoue : l\'erreur remonte et la connexion est détruite (jamais remise dans le pool avec une transaction ouverte)', async () => {
    const liberes = [];
    const ouvrir = async () => ({ async interroger(sql) { if (sql === 'rollback') throw new Error('connexion perdue'); if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS }; if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS }; return { rows: [] }; }, liberer(c) { liberes.push(c); } });
    const acces = creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: [JEROME] });
    await assert.rejects(acces.dansTransaction(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME, aBlanc: true }, false, async () => 1), /connexion perdue/);
    assert.deepEqual(liberes, [true]);
  });
});

describe('EB3 les deux verrous, au plus bas (dansTransaction) : refus AVANT d\'ouvrir la base', () => {
  const travail = async (cx) => { await cx.interroger('insert into public.essai values (1)'); return 'fait'; };
  const essayer = async (config, appelant, comptes = [JEROME]) => {   // comptes null : liste non donnée (défaut de creerAccesBase)
    const base = fausseBase();
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrir, ...(comptes === null ? {} : { comptesEssaiABlanc: comptes }) });
    await assert.rejects(acces.dansTransaction(config, { ...appelant, aBlanc: true }, false, travail), refuse('essai_a_blanc_refuse', 403), JSON.stringify(appelant));
    assert.equal(base.ouvertures(), 0, 'aucune connexion ouverte');
    assert.equal(base.journal.length, 0, 'aucune requête');
  };
  test('EB3.1 secret SANS le champ (la vraie maison) : refus, même pour le compte de Jérôme', async () => {
    await essayer(CONFIG_FERMEE, { voie: 'navigateur', utilisateur: JEROME });
  });
  test('EB3.2 n8n : refus', async () => {
    await essayer(CONFIG_OUVERTE, { voie: 'n8n', utilisateur: UTILISATEUR_N8N });
    await essayer(CONFIG_OUVERTE, { voie: 'n8n', utilisateur: JEROME });
  });
  test('EB3.3 assistants (les trois voies), même avec le compte de Jérôme : refus', async () => {
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) await essayer(CONFIG_OUVERTE, { voie, utilisateur: JEROME });
  });
  test('EB3.4 éditeur d\'un client : refus', async () => {
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: 'lea@exemple.fr' });
  });
  test('EB3.5 lecteur d\'un client : refus', async () => {
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: 'max@exemple.fr' });
  });
  test('EB3.6 robots (courrier, lecture) : refus', async () => {
    await essayer(CONFIG_OUVERTE, { voie: 'robot_courrier', utilisateur: UTILISATEUR_ROBOT_COURRIER });
    await essayer(CONFIG_OUVERTE, { voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
  });
  test('EB3.7 liste des comptes vide ou absente (défaut) : personne, pas même Jérôme ; utilisateur vide ou absent : refus', async () => {
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME }, []);
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: JEROME }, null);
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: '' }, ['']);
    await essayer(CONFIG_OUVERTE, { voie: 'navigateur' });
  });
  test('EB3.8 les fonctions pures : essaiABlancPermis et exigerEssaiABlanc disent la même chose ; une config trafiquée (« true » en texte) ne passe pas', () => {
    const j = { voie: 'navigateur', utilisateur: JEROME };
    assert.equal(essaiABlancPermis(CONFIG_OUVERTE, j, [JEROME]), true);
    assert.equal(essaiABlancPermis(CONFIG_OUVERTE, { voie: 'navigateur', utilisateur: ' Jerome@Exemple.FR ' }, [JEROME]), true);
    assert.equal(essaiABlancPermis({ ...CONFIG_OUVERTE, essai_a_blanc: 'true' }, j, [JEROME]), false);
    assert.equal(essaiABlancPermis(CONFIG_FERMEE, j, [JEROME]), false);
    assert.equal(essaiABlancPermis(null, j, [JEROME]), false);
    assert.equal(essaiABlancPermis(CONFIG_OUVERTE, j, 'jerome@exemple.fr'), false, 'une liste qui n\'est pas un tableau = personne');
    assert.doesNotThrow(() => exigerEssaiABlanc(CONFIG_OUVERTE, j, [JEROME]));
    assert.throws(() => exigerEssaiABlanc(CONFIG_FERMEE, j, [JEROME]), (e) => e.message === MESSAGE_ESSAI_A_BLANC_REFUSE);
  });
});

describe('EB4 la porte : le mode se demande par un EN-TÊTE, jamais par le corps', () => {
  test('EB4.1 en-tête + maison ouverte + compte de Jérôme : l\'action est faite puis annulée (rollback), réponse { ok, a_blanc: true } et en-tête de réponse ; ce que l\'action rend est gardé', async () => {
    const p = porte({ base: fausseBase((sql) => (sql.includes('creer_chantier') ? { rows: [{ valeur: F }] } : { rows: [] })) });
    const r = await appeler(p, 'POST', '/action/creer_chantier', { entetes: nav('jerome', A_BLANC), corps: { nom: 'Chantier à blanc' } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, chantier_id: F, a_blanc: true });
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], 'true');
    assert.ok(p.base.sqls().some((s) => s.includes('creer_chantier')), 'la fonction de la base est bien appelée (le travail est fait)');
    assert.deepEqual(fins(p.base), ['rollback']);
    assert.ok(p.base.journal.some((j) => j.sql.startsWith("select set_config('app.espace_id'") && j.valeurs[1] === JEROME && j.valeurs[4] === 'ecran'), 'qui et par où : comme un vrai appel');
  });
  test('EB4.2 SANS l\'en-tête : commit, pas de a_blanc, pas d\'en-tête de réponse (rien ne change pour les appels normaux)', async () => {
    const p = porte({ base: fausseBase((sql) => (sql.includes('creer_chantier') ? { rows: [{ valeur: F }] } : { rows: [] })) });
    const r = await appeler(p, 'POST', '/action/creer_chantier', { entetes: nav('jerome'), corps: { nom: 'Chantier réel' } });
    assert.deepEqual(r.json(), { ok: true, chantier_id: F });
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined);
    assert.deepEqual(fins(p.base), ['commit']);
  });
  test('EB4.3 le corps ne déclenche JAMAIS le mode : une clé a_blanc / aBlanc / essai_a_blanc dans la demande est une clé inconnue (400), rien n\'est ouvert', async () => {
    for (const cle of ['a_blanc', 'aBlanc', 'essai_a_blanc']) {
      const p = porte();
      const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: nav('jerome'), corps: { facture_id: F, [cle]: true } });
      assert.equal(r.statut, 400, cle);
      assert.equal(r.json().code, 'demande_invalide');
      assert.equal(p.base.ouvertures(), 0);
    }
  });
  test('EB4.4 le paramètre d\'adresse ne déclenche pas le mode non plus (lecture normale, commit)', async () => {
    const p = porte();
    const r = await appeler(p, 'GET', '/rest/v1/factures?select=id&limit=1', { entetes: nav('jerome') });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(fins(p.base), ['commit']);
  });
  test('EB4.5 en-tête présent avec une autre valeur que « true » : 400, RIEN n\'est fait (jamais « pour de vrai » à la place)', async () => {
    for (const v of ['1', 'oui', 'false', '', 'TRUE!', 'true,true']) {
      const p = porte();
      const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: nav('jerome', { 'X-Porte-Essai-A-Blanc': v }), corps: { facture_id: F } });
      assert.equal(r.statut, 400, JSON.stringify(v));
      assert.equal(r.json().code, 'essai_a_blanc_invalide');
      assert.equal(p.base.ouvertures(), 0);
    }
    assert.equal(demandeEssaiABlanc(() => undefined), false);
    assert.equal(demandeEssaiABlanc(() => ' True '), true);
    assert.equal(demandeEssaiABlanc(() => ['true']), true);
    assert.throws(() => demandeEssaiABlanc(() => ['true', 'false']), refuse('essai_a_blanc_invalide', 400));
    assert.equal(demandeEssaiABlanc((n) => (n === ENTETE_ESSAI_A_BLANC ? 'true' : undefined)), true, 'le nom lu est bien celui de l\'en-tête');
  });
  test('EB4.6 lecture d\'une table à blanc : 200, les lignes, en-tête de réponse, transaction annulée', async () => {
    const p = porte({ base: fausseBase((sql) => (sql.startsWith('select') ? { rows: [{ id: F }] } : { rows: [] })) });
    const r = await appeler(p, 'GET', '/rest/v1/factures?select=id&limit=1', { entetes: nav('jerome', A_BLANC) });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), [{ id: F }]);
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], 'true');
    assert.deepEqual(fins(p.base), ['rollback']);
  });
  test('EB4.7 fonction de la base (rpc) à blanc : appelée puis annulée', async () => {
    const p = porte();
    const r = await appeler(p, 'POST', '/rest/v1/rpc/basculer_favori_os', { entetes: nav('jerome', A_BLANC), corps: { p_cle: 'facture:1' } });
    assert.equal(r.statut, 200, r.corps);
    assert.ok(p.base.sqls().some((s) => s.includes('basculer_favori_os')));
    assert.deepEqual(fins(p.base), ['rollback']);
  });
  test('EB4.8 l\'en-tête n\'est PAS dans la liste CORS de la porte : un écran (navigateur) ne peut pas l\'envoyer ; il est réservé aux tests automatiques', () => {
    assert.ok(!ENTETES_CORS.toLowerCase().includes('essai'));
  });
});

describe('EB5 la porte : refus sans le champ du secret', () => {
  test('EB5 maison fermée (champ absent) + compte de Jérôme + en-tête : 403 essai_a_blanc_refuse sur chaque route ; aucune base ouverte, aucun service appelé, rien fait pour de vrai', async () => {
    const appels = [];
    for (const [methode, url, corps] of [['POST', '/action/demarquer_test_facture', { facture_id: F }], ['GET', '/rest/v1/factures?select=id', undefined], ['POST', '/rest/v1/rpc/basculer_favori_os', { p_cle: 'x' }], ['POST', '/storage/v1/object/sign/factures/a.pdf', { expiresIn: 60 }]]) {
      const p = porte({ config: CONFIG_FERMEE });
      const r = await appeler(p, methode, url, { entetes: nav('jerome', A_BLANC), corps });
      assert.equal(r.statut, 403, `${methode} ${url}`);
      assert.equal(r.json().code, 'essai_a_blanc_refuse');
      assert.equal(r.json().message, MESSAGE_ESSAI_A_BLANC_REFUSE);
      assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined, 'pas d\'en-tête « à blanc » sur un refus');
      assert.equal(p.base.ouvertures(), 0);
      appels.push(p.evenements.at(-1));
    }
    assert.ok(appels.every((e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse'));
  });
});

describe('EB6 la porte : refus pour chaque identité interdite (maison OUVERTE)', () => {
  const tenter = async (entetes, attendu, code) => {
    const p = porte();
    const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes, corps: { facture_id: F } });
    assert.equal(r.statut, attendu, JSON.stringify(entetes));
    assert.equal(r.json().code, code);
    assert.equal(p.base.ouvertures(), 0, 'aucune base ouverte');
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined);
    return p;
  };
  test('EB6.1 n8n (clé valide) : 403 essai_a_blanc_refuse', async () => {
    await tenter({ 'X-Porte-Cle': CLE_N8N, ...A_BLANC }, 403, 'essai_a_blanc_refuse');
  });
  test('EB6.2 éditeur d\'un client (compte de la maison, pas Jérôme) : 403 essai_a_blanc_refuse', async () => {
    await tenter(nav('editeur', A_BLANC), 403, 'essai_a_blanc_refuse');
  });
  test('EB6.3 lecteur d\'un client : 403 essai_a_blanc_refuse', async () => {
    await tenter(nav('lecteur', A_BLANC), 403, 'essai_a_blanc_refuse');
  });
  test('EB6.4 compte hors de la maison, jeton non vérifié, jeton d\'un autre espace (même au nom de Jérôme), jeton invalide, pas de jeton : refusés avant même le mode', async () => {
    await tenter(nav('intrus', A_BLANC), 403, 'acces_refuse');
    await tenter(nav('jeromeNonVerifie', A_BLANC), 403, 'acces_refuse');
    await tenter(nav('jeromeAutreEspace', A_BLANC), 403, 'acces_refuse');
    await tenter(nav('inconnu', A_BLANC), 401, 'jeton_refuse');
    await tenter({ ...A_BLANC }, 401, 'connexion_necessaire');
  });
  test('EB6.5 liste des comptes vide dans la porte (défaut) : même Jérôme est refusé', async () => {
    const p = porte({ comptesEssaiABlanc: [] });
    const r = await appeler(p, 'POST', '/action/demarquer_test_facture', { entetes: nav('jerome', A_BLANC), corps: { facture_id: F } });
    assert.equal(r.statut, 403);
    assert.equal(r.json().code, 'essai_a_blanc_refuse');
    assert.equal(p.base.ouvertures(), 0);
  });
  test('EB6.6 assistants : le service des Achats appelé comme par le serveur MCP avec aBlanc (les trois voies, même au nom de Jérôme) refuse 403 avant la base', async () => {
    for (const voie of VOIES_ACHATSBASE.filter((v) => v.startsWith('assistant'))) {
      const p = porte();
      await assert.rejects(p.serviceAchats.executer({ voie, email: JEROME, aBlanc: true }, { action: 'modifier_agence', id: F, champs: { ville: 'Essai' } }), refuse('essai_a_blanc_refuse', 403), voie);
      assert.equal(p.base.ouvertures(), 0, voie);
    }
    assert.equal(VOIES_ACHATSBASE.filter((v) => v.startsWith('assistant')).length, 3);
  });
  test('EB6.7 service des Achats appelé directement : n8n, éditeur et lecteur d\'un client avec aBlanc → 403 avant la base ; maison fermée → 403 même pour Jérôme', async () => {
    for (const appelant of [{ voie: 'n8n' }, { voie: 'navigateur', email: 'lea@exemple.fr' }, { voie: 'navigateur', email: 'max@exemple.fr' }]) {
      const p = porte();
      await assert.rejects(p.serviceAchats.executer({ ...appelant, aBlanc: true }, { action: 'modifier_agence', id: F, champs: { ville: 'Essai' } }), refuse('essai_a_blanc_refuse', 403), JSON.stringify(appelant));
      assert.equal(p.base.ouvertures(), 0);
    }
    const p = porte({ config: CONFIG_FERMEE });
    await assert.rejects(p.serviceAchats.executer({ voie: 'navigateur', email: JEROME, aBlanc: true }, { action: 'modifier_agence', id: F, champs: { ville: 'Essai' } }), refuse('essai_a_blanc_refuse', 403));
    assert.equal(p.base.ouvertures(), 0);
  });
});

describe('EB7 les actions qui ne se font pas à blanc sont refusées, avec un message clair', () => {
  test('EB7.1 la lecture des factures de Courrier (4 transactions + IA) : la porte refuse 400 essai_a_blanc_impossible AVANT d\'appeler le service', async () => {
    const appels = [];
    const serviceLecture = { actions: [ACTION_LANCER_LECTURE], executer: async (a) => { appels.push(a); return { ok: true }; } };
    const p = porte({ services: { serviceLecture } });
    const r = await appeler(p, 'POST', `/action/${ACTION_LANCER_LECTURE}`, { entetes: nav('jerome', A_BLANC), corps: { fiche_id: F } });
    assert.equal(r.statut, 400, r.corps);
    assert.equal(r.json().code, 'essai_a_blanc_impossible');
    assert.equal(r.json().message, MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE);
    assert.match(r.json().message, /plusieurs transactions/);
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined, 'aucune transaction annulée : pas d\'en-tête « à blanc »');
    assert.equal(appels.length, 0);
    assert.equal(p.base.ouvertures(), 0);
    // sans l'en-tête, la même action passe (rien n'a changé pour elle)
    assert.equal((await appeler(p, 'POST', `/action/${ACTION_LANCER_LECTURE}`, { entetes: nav('jerome'), corps: { fiche_id: F } })).statut, 200);
    assert.equal(appels.length, 1);
    assert.equal(appels[0].aBlanc, undefined);
  });
  test('EB7.2 le VRAI service de lecture, appelé avec aBlanc : refus avant la configuration, la base, le fichier et l\'IA', async () => {
    const touches = [];
    const base = fausseBase();
    const s = creerServiceLecture({
      lireConfiguration: async () => { touches.push('config'); return CONFIG_OUVERTE; }, ouvrirConnexion: base.ouvrir, modele: 'modele-essai',
      stockage: { lire: async () => { touches.push('fichier'); return null; } }, lireSecret: async () => { touches.push('secret'); return 'x'; },
      creerClient: () => { touches.push('ia'); return {}; },
    });
    assert.equal(s.actionsABlanc, undefined, 'aucune action de ce service n\'est déclarée faisable à blanc');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME, aBlanc: true }, { action: ACTION_LANCER_LECTURE, fiche_id: F }), refuse('essai_a_blanc_impossible', 400));
    assert.deepEqual(touches, []);
    assert.equal(base.ouvertures(), 0);
  });
  test('EB7.3 le dépôt d\'un e-mail par le robot (2 transactions + fichiers) : refusé à blanc avant la configuration, la base et les fichiers', async () => {
    const touches = [];
    const base = fausseBase();
    const s = creerServiceCourrier({
      ouvrirConnexion: base.ouvrir, lireConfiguration: async () => { touches.push('config'); return CONFIG_OUVERTE; }, lireModulesActifs: async () => { touches.push('modules'); return []; },
      stockage: { ecrire: async () => { touches.push('ecrire'); }, lire: async () => null }, bucket: 'reserve-essai',
    });
    for (const aBlanc of [true, 'true', 1]) await assert.rejects(s.deposer('1', { messageId: '<a@exemple.test>' }, { aBlanc }), refuse('essai_a_blanc_impossible', 400), String(aBlanc));
    assert.deepEqual(touches, []);
    assert.equal(base.ouvertures(), 0);
  });
  test('EB7.4 l\'annuaire officiel (service extérieur, sans base) : refusé à blanc par la porte ET par le service, sans appeler l\'annuaire ; toutes les autres actions des Achats sont faisables à blanc', async () => {
    assert.deepEqual(ACTIONS_ACHATSBASE.filter((a) => !ACTIONS_ACHATSBASE_A_BLANC.includes(a)), ['chercher_entreprise']);
    assert.deepEqual([...ACTIONS_ACHATSBASE_REFUSEES_A_BLANC], ['chercher_entreprise']);
    const p = porte();
    const r = await appeler(p, 'POST', '/action/chercher_entreprise', { entetes: nav('jerome', A_BLANC), corps: { numero: '123456789' } });
    assert.equal(r.statut, 400, r.corps);
    assert.equal(r.json().code, 'essai_a_blanc_impossible');
    await assert.rejects(p.serviceAchats.executer({ voie: 'navigateur', email: JEROME, aBlanc: true }, { action: 'chercher_entreprise', numero: '123456789' }), refuse('essai_a_blanc_impossible', 400));
    assert.deepEqual(p.annuaire, []);
    // sans le mode : l'annuaire répond comme avant
    assert.equal((await appeler(p, 'POST', '/action/chercher_entreprise', { entetes: nav('jerome'), corps: { numero: '123456789' } })).statut, 200);
    assert.equal(p.annuaire.length, 1);
  });
  test('EB7.5 un service sans liste `actionsABlanc` (ou dont la liste ne cite pas l\'action) n\'est jamais appelé à blanc', async () => {
    for (const actionsABlanc of [undefined, [], ['demarquer_test_facture'], 'creer_chantier']) {
      const appels = [];
      const serviceAchats = { actions: ['creer_chantier'], actionsABlanc, executer: async (a) => { appels.push(a); return { ok: true, a_blanc: true }; } };
      const p = porte({ avecAchats: false, services: { serviceAchats } });
      const r = await appeler(p, 'POST', '/action/creer_chantier', { entetes: nav('jerome', A_BLANC), corps: { nom: 'x' } });
      assert.equal(r.json().code, 'essai_a_blanc_impossible', JSON.stringify(actionsABlanc));
      assert.equal(appels.length, 0);
    }
  });
  test('EB7.6 filet : un service déclaré « à blanc » qui ne confirme pas (réponse sans a_blanc: true) → 500 essai_a_blanc_non_tenu, jamais un faux « à blanc »', async () => {
    const recus = [];
    const serviceAchats = { actions: ['creer_chantier'], actionsABlanc: ['creer_chantier'], executer: async (a) => { recus.push(a); return { ok: true, chantier_id: F }; } };
    const p = porte({ avecAchats: false, services: { serviceAchats } });
    const r = await appeler(p, 'POST', '/action/creer_chantier', { entetes: nav('jerome', A_BLANC), corps: { nom: 'x' } });
    assert.equal(r.statut, 500);
    assert.equal(r.json().code, 'essai_a_blanc_non_tenu');
    assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined, 'rien ne prouve l\'annulation : pas d\'en-tête « à blanc »');
    assert.deepEqual(recus, [{ voie: 'navigateur', email: JEROME, aBlanc: true }], 'le service reçoit bien aBlanc dans `appelant`');
  });
});

describe('EB8 ce qui sort de la transaction est neutralisé', () => {
  const PIECE = { id: '00000000-0000-4000-8000-0000000000a1', courriel_id: '00000000-0000-4000-8000-0000000000b1', nom_fichier: 'f.pdf', type_mime: 'application/pdf', fichier_path: 'courrier/1/abc/1', recu_le: '2026-12-01T09:00:00Z' };
  const faux = () => {
    const ecrits = []; const sqls = [];
    const stockage = { lire: async () => ({ contenu: Buffer.from('%PDF-1.7 essai'), contentType: 'application/pdf' }), ecrire: async (b, nom) => { ecrits.push(nom); } };
    const cx = { interroger: async (sql) => { sqls.push(sql); if (sql.startsWith('insert into public.factures_scans')) return { rows: [{ id: 's1', facture_id: F }] }; if (sql.startsWith('insert into public.achats_bl_recus')) return { rows: [{ id: 'b1' }] }; return { rows: [] }; } };
    return { ecrits, sqls, stockage, cx };
  };
  test('EB8.1 pont Courrier → Achats à blanc : le fichier est lu et contrôlé mais JAMAIS recopié ; les lignes sont bien insérées dans la transaction (qui sera annulée) ; même réponse', async () => {
    for (const etiquette of ['facture', 'bl']) {
      const reel = faux();
      const rReel = await recevoirPieceCourrier(reel.cx, { stockage: reel.stockage, bucket: 'reserve-essai', piece: PIECE, etiquette });
      assert.equal(reel.ecrits.length, 1, 'sans le mode : le fichier est recopié, comme avant');
      const blanc = faux();
      const rBlanc = await recevoirPieceCourrier(blanc.cx, { stockage: blanc.stockage, bucket: 'reserve-essai', piece: PIECE, etiquette, aBlanc: true });
      assert.deepEqual(blanc.ecrits, [], etiquette);
      assert.deepEqual(blanc.sqls, reel.sqls, 'les mêmes requêtes dans la transaction');
      assert.deepEqual(rBlanc, rReel);
    }
  });
  test('EB8.2 pont : seule la valeur exacte `true` coupe l\'écriture du fichier (une valeur approchante écrit, comme avant) ; un fichier illisible refuse aussi à blanc', async () => {
    for (const aBlanc of [undefined, false, 'true', 1]) {
      const f = faux();
      await recevoirPieceCourrier(f.cx, { stockage: f.stockage, bucket: 'reserve-essai', piece: PIECE, etiquette: 'facture', aBlanc });
      assert.equal(f.ecrits.length, 1, String(aBlanc));
    }
    const f = faux();
    f.stockage.lire = async () => null;
    await assert.rejects(recevoirPieceCourrier(f.cx, { stockage: f.stockage, bucket: 'reserve-essai', piece: PIECE, etiquette: 'facture', aBlanc: true }), refuse('fichier_introuvable', 503));
  });
  test('EB8.3 service du Courrier : toutes ses actions tiennent en une transaction (liste à blanc = liste des actions) ; à blanc → rollback et a_blanc: true ; sans le mode → commit', async () => {
    const fabriquer = (config = CONFIG_OUVERTE, comptes = [JEROME]) => {
      const base = fausseBase();
      const ecrits = [];
      const s = creerServiceCourrierActions({ lireConfiguration: async () => config, ouvrirConnexion: base.ouvrir, lireModulesActifs: async () => ['courrier'], stockage: { lire: async () => null, ecrire: async (b, n) => { ecrits.push(n); } }, ...(comptes ? { comptesEssaiABlanc: comptes } : {}) });
      return { base, s, ecrits };
    };
    const a = fabriquer();
    assert.equal(a.s.actionsABlanc, ACTIONS_COURRIER_A_BLANC);
    assert.notEqual(a.s.actionsABlanc, ACTIONS_COURRIER, 'une liste à part, écrite nom par nom : jamais le tableau de toutes les actions');
    assert.deepEqual([...ACTIONS_COURRIER_A_BLANC], ['courrier_trier', 'courrier_ajouter_regle', 'courrier_retirer_regle', 'courrier_reessayer_rangement', 'courrier_exporter']);
    const r = await a.s.executer({ voie: 'navigateur', email: JEROME, aBlanc: true }, { action: 'courrier_exporter' });
    assert.equal(r.ok, true);
    assert.equal(r.a_blanc, true);
    assert.deepEqual(fins(a.base), ['rollback']);
    const b = fabriquer();
    const r2 = await b.s.executer({ voie: 'navigateur', email: JEROME }, { action: 'courrier_exporter' });
    assert.equal(r2.a_blanc, undefined);
    assert.deepEqual(fins(b.base), ['commit']);
    // refus : maison fermée, éditeur d'un client, liste des comptes absente (défaut = personne) ; avant la base
    for (const [config, email, comptes] of [[CONFIG_FERMEE, JEROME, [JEROME]], [CONFIG_OUVERTE, 'lea@exemple.fr', [JEROME]], [CONFIG_OUVERTE, JEROME, null]]) {
      const c = fabriquer(config, comptes);
      await assert.rejects(c.s.executer({ voie: 'navigateur', email, aBlanc: true }, { action: 'courrier_exporter' }), refuse('essai_a_blanc_refuse', 403));
      assert.equal(c.base.ouvertures(), 0);
    }
  });
  test('EB8.4 route de dépôt de fichier à blanc : rien n\'est écrit (la voie de l\'écran y est déjà refusée ; n8n n\'a pas droit au mode)', async () => {
    const p = porte();
    const pdf = Buffer.from('%PDF-1.4 essai');
    const r = await appeler(p, 'POST', '/storage/v1/object/factures/2026/a.pdf', { entetes: nav('jerome', { ...A_BLANC, 'Content-Type': 'application/pdf' }), brut: pdf });
    assert.equal(r.statut, 403);
    const n = await appeler(p, 'POST', '/storage/v1/object/factures/2026/a.pdf', { entetes: { 'X-Porte-Cle': CLE_N8N, ...A_BLANC, 'Content-Type': 'application/pdf' }, brut: pdf });
    assert.equal(n.statut, 403);
    assert.equal(n.json().code, 'essai_a_blanc_refuse');
    assert.equal(p.fichiers.size, 0);
    // sans le mode non plus : n8n ne dépose plus de facture (26/12/2026)
    assert.equal((await appeler(p, 'POST', '/storage/v1/object/factures/2026/a.pdf', { entetes: { 'X-Porte-Cle': CLE_N8N, 'Content-Type': 'application/pdf' }, brut: pdf })).statut, 403);
    assert.equal(p.fichiers.size, 0);
  });
});

describe('EB12 listes FERMÉES des actions à blanc (écrites nom par nom)', () => {
  const sources = { achats: '../functions/src/base/achats-base.js', courrier: '../functions/src/base/courrier-actions.js', devis: '../functions/src/base/devis-base.js' };
  for (const [nom, toutes, aBlanc, refusees] of [
    ['achats', ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, ACTIONS_ACHATSBASE_REFUSEES_A_BLANC],
    ['courrier', ACTIONS_COURRIER, ACTIONS_COURRIER_A_BLANC, ACTIONS_COURRIER_REFUSEES_A_BLANC],
    ['devis', ACTIONS_DEVISBASE, ACTIONS_DEVISBASE_A_BLANC, ACTIONS_DEVISBASE_REFUSEES_A_BLANC],
  ]) {
    test(`EB12 ${nom} : toute action est SOIT dans la liste à blanc, SOIT dans la liste « refusée à blanc », jamais les deux, jamais aucune ; les listes ne sont pas calculées`, () => {
      for (const a of toutes) assert.equal(Number(aBlanc.includes(a)) + Number(refusees.includes(a)), 1, `${nom} : ${a} doit être rangée dans une liste, et une seule (une action nouvelle n'est pas faisable à blanc par défaut)`);
      for (const a of [...aBlanc, ...refusees]) assert.ok(toutes.includes(a), `${nom} : ${a} n'est pas une action du service`);
      assert.equal(new Set([...aBlanc, ...refusees]).size, aBlanc.length + refusees.length, 'aucun doublon');
      assert.ok(Object.isFrozen(aBlanc) && Object.isFrozen(refusees));
      assert.notEqual(aBlanc, toutes);
      const texte = readFileSync(new URL(sources[nom], import.meta.url), 'utf8');
      const declaration = new RegExp(`export const ACTIONS_[A-Z]+_A_BLANC = Object\\.freeze\\(\\[\\n(?:  '[a-z_',\\s]+\\n)*?\\s*'`).test(texte) || /export const ACTIONS_COURRIER_A_BLANC = Object\.freeze\(\['courrier_trier'/.test(texte);
      assert.ok(declaration, `${nom} : la liste à blanc est écrite nom par nom (pas de filter, pas de Object.keys)`);
    });
  }
});

describe('EB9 journal du serveur', () => {
  test('EB9 un essai à blanc accepté laisse une ligne « essai_a_blanc » (a_blanc: true) dans le journal du serveur ; jamais d\'e-mail ni de valeur', async () => {
    const p = porte({ base: fausseBase((sql) => (sql.includes('creer_chantier') ? { rows: [{ valeur: F }] } : { rows: [] })) });
    await appeler(p, 'POST', '/action/creer_chantier', { entetes: nav('jerome', A_BLANC), corps: { nom: 'Chantier à blanc' } });
    const e = p.evenements.find((x) => x.code === 'essai_a_blanc');
    assert.ok(e, JSON.stringify(p.evenements));
    const ligne = ligneDeJournalPorte(e);
    assert.equal(JSON.parse(ligne).a_blanc, true);
    assert.ok(!/exemple\.fr|Chantier/.test(ligne));
    assert.equal(JSON.parse(ligneDeJournalPorte({ voie: 'navigateur', action: 'table', statut: 200 })).a_blanc, undefined);
    assert.equal(JSON.parse(ligneDeJournalPorte({ voie: 'navigateur', action: 'table', statut: 200, aBlanc: 'true' })).a_blanc, undefined);
  });
});

describe('EB10 branchement réel (functions/src/index.js) et écrans', () => {
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  test('EB10.1 la porte, le service du Courrier, celui du Devis, celui des fiches (C2) et celui des Visites reçoivent la liste des comptes du propriétaire du produit (COMPTES_BASE) ; celui des Achats la reçoit par comptesEssai', () => {
    assert.equal((index.match(/comptesEssaiABlanc: COMPTES_BASE/g) ?? []).length, 5);
    assert.match(index, /creerVisitesBase\(\{(?:(?!\n\}\);)[\s\S])*?comptesEssaiABlanc: COMPTES_BASE/);
    assert.match(index, /comptesEssai: COMPTES_BASE/);
  });
  test('EB10.2 aucun écran n\'envoie l\'en-tête d\'essai à blanc (le mode ne se déclenche que par un test automatique)', () => {
    for (const f of ['../js/os/supabase.js']) {
      const texte = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.ok(!/essai-a-blanc/i.test(texte), f);
    }
  });
});
