// Machine à calculer les hausses, PR 2a (22/12/2026, migration 156) : proposer, ouvrir et régler une négociation par UNE porte (POST /action/…), commune à l'écran et à l'assistant,
// jamais n8n ; et l'ouverture à l'écran des vues des carnets. Faux `pg` en mémoire, faux vérificateur de jeton : aucune base réelle, aucun réseau. Exemple à 100 € puis 104 €.
// Le vrai PostgreSQL (NP-1 à NP-15, NP-26, NP-28) : outils/base/tests/156_negociation_porte.sql. Le passage du jour (NP-23 à NP-25) : achats-carnets-passage.test.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, RPC_INTERDITES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, reponseNegociation, REFUS_NEGOCIATION, phraseAucunAchatDepuis,
  MESSAGE_NEGOCIATION_PAS_INSTALLEE, MESSAGE_PERSONNE, MESSAGE_SOUCI,
} from '../functions/src/base/achats-base.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const f = (nom, args) => ({ nom, ensemble: false, composite: false, vide: false, noms: args.map((a) => a[0]), modes: [], types: args.map((a) => a[1]) });
const REFERENCE = [['p_facture_id', 'uuid'], ['p_date_reference', 'date'], ['p_prix_tape', 'numeric'], ['p_origine_tape', 'text']];
const QUI = [['p_qui', 'text'], ['p_qui_id', 'uuid']];
const REGLER = f('regler_reference_negociation', [['p_decision_id', 'uuid'], ...REFERENCE, ...QUI]);
const FONCTIONS = [
  f('suggerer_negociation', [['p_article_fournisseur_id', 'uuid'], ...REFERENCE]),
  f('ouvrir_negociation', [['p_article_fournisseur_id', 'uuid'], ['p_date_prix_vu', 'date'], ['p_prix_vu', 'numeric'], ['p_ligne_id', 'uuid'], ['p_prix_facture_vu', 'numeric'], ...REFERENCE, ...QUI]),
  REGLER,
];
const OUVERTES = ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'carnets_hausses_lignes'];
const FERMEES = ['v_carnets_hausses_ecarts', 'carnets_hausses', 'negociations_references'];
const RELATIONS = [...OUVERTES, ...FERMEES].map((relation) => ({ relation, colonne: 'id', type: 'uuid' }));
const SECRET = 'texte interne de pg : facture 1234 secrète';
const erreurPg = (code, detail) => Object.assign(new Error(SECRET), { code, ...(detail ? { detail } : {}) });

function fausseBase(repondre = () => ({ rows: [] }), fonctions = FONCTIONS) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures, sqls: () => journal.map((j) => j.sql), reglages: () => journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"))?.valeurs ?? null };
}
const JETONS = {
  bon: { email: 'Lea@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  inconnu: { email: 'lecteur@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
};
function monter({ base = fausseBase(), comptes = ['lea@exemple.fr'] } = {}) {
  const journal = [];
  const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => comptes.includes(e), journal: (e) => journal.push(e) });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => comptes.includes(email), ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, serviceAchats: service, journal: () => {},
  });
  return { gestionnaire, service, base, journal };
}
async function appeler(p, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
  };
  await p.gestionnaire({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };
const uuidN = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ART = uuidN(1), FAC = uuidN(2), LIGNE = uuidN(3), DEC = uuidN(4), CARNET = uuidN(5);
const PAR_ARTICLE = { article_fournisseur_id: ART, date_prix_dernier: '2026-09-18', prix_dernier: 104, facture_id: FAC };
const PAR_LIGNE = { ligne_id: LIGNE, prix_facture: 104 };
const BONS = { suggerer_negociation: { article_fournisseur_id: ART }, ouvrir_negociation: PAR_ARTICLE, regler_reference_negociation: { decision_id: DEC, date_reference: '2026-06-12' } };
const ACTIONS = Object.keys(BONS);
const OUVERT = { decision_id: DEC, deja_ouverte: false, carnet_id: CARNET, date_reference: '2026-06-12', facture_id: FAC, facture_reliee_par: 'personne', prix_reference: 100, origine_reference: 'achat', total_euros: 28, etat: 'calcule' };
const rend = (rendu) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: rendu }] } : { rows: [] }));
const leve = (...erreurs) => fausseBase((sql) => { if (/ as valeur$/.test(sql) && erreurs.length) { const e = erreurs.shift(); if (e) throw e; } return { rows: [{ valeur: OUVERT }] }; });
const appels = (b) => b.journal.filter((j) => / as valeur$/.test(j.sql));
const agir = (p, action, corps = BONS[action], entetes = NAV) => appeler(p, 'POST', `/action/${action}`, { entetes, corps });
/** Les arguments nommés d'un appel : { p_x: valeur }. */
const args = ({ sql, valeurs }) => Object.fromEntries([...sql.matchAll(/"(p_\w+)" => \$(\d+)/g)].map((m) => [m[1], valeurs[Number(m[2]) - 1]]));

describe('156 : proposer, ouvrir et régler une négociation par la porte', () => {
  test('NP-7 (porte) ouvrir par l’article : les bons arguments, une transaction, qui = e-mail vérifié, réponse en liste blanche', async () => {
    const p = monter({ base: rend({ ...OUVERT, secret: 'x', espace_id: ESPACE }) });
    const r = await agir(p, 'ouvrir_negociation');
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, ...OUVERT });
    assert.equal(p.base.sqls().filter((s) => s === 'begin').length, 1);
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = args(appels(p.base)[0]);
    assert.deepEqual([a.p_article_fournisseur_id, a.p_date_prix_vu, Number(a.p_prix_vu), a.p_ligne_id, a.p_facture_id, a.p_prix_tape, a.p_origine_tape, a.p_qui],
      [ART, '2026-09-18', 104, null, FAC, null, null, 'lea@exemple.fr']);
  });
  test('NP-8 (porte) ouvrir par la ligne : la ligne et son prix vu, sans facture ni date', async () => {
    const p = monter({ base: rend(OUVERT) });
    assert.equal((await agir(p, 'ouvrir_negociation', PAR_LIGNE)).statut, 200);
    const a = args(appels(p.base)[0]);
    assert.deepEqual([a.p_article_fournisseur_id, a.p_ligne_id, Number(a.p_prix_facture_vu), a.p_facture_id, a.p_date_reference], [null, LIGNE, 104, null, null]);
  });
  test('NP-5 (porte) proposer : transaction en lecture seule, aucun « qui » envoyé ; un vide de la base reste vide, jamais 0', async () => {
    const p = monter({ base: rend({ cas: 'aucune_hausse', facture_id: null, facture_reliee_par: null, date_reference: null, prix_reference: null, origine_reference: null, reference_date: null, unite: null, total_euros: null, etat: null, nb_achats: null, nb_hors_unite: null }) });
    const r = await agir(p, 'suggerer_negociation');
    assert.equal(p.base.sqls()[0], 'begin read only');
    assert.ok(!Object.hasOwn(args(appels(p.base)[0]), 'p_qui'));
    assert.equal(r.json().cas, 'aucune_hausse');
    assert.deepEqual(Object.entries(r.json()).filter(([k, v]) => !['ok', 'cas'].includes(k) && v !== null), []);
    assert.equal(Object.keys(r.json()).length, 13);
  });
  test('NP-28 (porte) l’origine « prix_convenu » part avec un prix, « tape » par défaut ; sans prix, aucune origine', async () => {
    for (const [corps, attendu] of [[{ prix_reference: 97, origine_prix: 'prix_convenu' }, 'prix_convenu'], [{ prix_reference: 97 }, 'tape'], [{ origine_prix: 'prix_convenu' }, null]]) {
      const p = monter({ base: rend(OUVERT) });
      await agir(p, 'suggerer_negociation', { article_fournisseur_id: ART, ...corps });
      assert.equal(args(appels(p.base)[0]).p_origine_tape, attendu);
    }
  });
  test('NP-7 (porte) une valeur de mauvaise forme n’est jamais rendue', () => {
    assert.deepEqual(reponseNegociation({ decision_id: 'x', facture_id: FAC, prix_reference: '100', total_euros: Number.NaN, etat: 'Un texte libre', cas: 'autre', date_reference: '12/06/26', deja_ouverte: 1 }), { ok: true, facture_id: FAC });
    for (const v of [null, 'x', [], 3]) assert.deepEqual(reponseNegociation(v), { ok: true });
  });

  test('NP-16 n8n : 403 avant la base, par /action et par /rpc', async () => {
    for (const action of ACTIONS) {
      const p = monter();
      const r = await agir(p, action, BONS[action], N8N);
      assert.deepEqual([r.statut, r.json().code, r.json().message], [403, 'personne_obligatoire', MESSAGE_PERSONNE], action);
      assert.equal(p.base.ouvertures.n, 0, action);
    }
    for (const nom of [...ACTIONS, 'carnets_passage_du_jour', 'refaire_carnets_article', 'carnets_refaire_tout']) {
      assert.ok(RPC_INTERDITES_N8N.includes(nom), nom);
      const p = monter();
      assert.equal((await appeler(p, 'POST', `/rest/v1/rpc/${nom}`, { entetes: N8N, corps: {} })).statut, 403, nom);
      assert.equal(p.base.journal.filter((j) => j.sql.includes(`"${nom}"`)).length, 0, `${nom} : jamais appelée`);
      const nav = monter();
      assert.equal((await appeler(nav, 'POST', `/rest/v1/rpc/${nom}`, { entetes: NAV, corps: {} })).statut, 403, `${nom} : pas par /rpc pour l'écran non plus`);
    }
  });
  test('NP-17 un compte non autorisé est refusé ; un assistant sans compte de la maison aussi ; l’identité vient du serveur', async () => {
    for (const action of ACTIONS) {
      const p = monter();
      assert.equal((await agir(p, action, BONS[action], { ...NAV, Authorization: 'Bearer inconnu' })).statut, 403, action);
      assert.equal((await agir(p, action, BONS[action], { ...NAV, Authorization: 'Bearer faux' })).statut, 401, action);
      for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
        await assert.rejects(p.service.executer({ voie, email: 'lecteur@exemple.fr' }, { action, ...BONS[action] }), (e) => e.statut === 403 && e.code === 'acces_refuse');
      }
      assert.equal(p.base.ouvertures.n, 0, action);
      assert.equal((await agir(p, action, { ...BONS[action], qui: 'pirate@exemple.fr' })).json().code, 'demande_invalide', `${action} : « qui » ne se donne pas`);
    }
    const p = monter({ base: rend(OUVERT) });
    await p.service.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'ouvrir_negociation', ...PAR_ARTICLE });
    assert.equal(args(appels(p.base)[0]).p_qui, 'lea@exemple.fr');
  });
  test('NP-18 clé inconnue, prix 0, date illisible, deux formes à la fois : refus avant la base', async () => {
    const mauvais = [
      ['suggerer_negociation', {}], ['suggerer_negociation', { article_fournisseur_id: 'x' }], ['suggerer_negociation', { article_fournisseur_id: ART, prix_reference: 0 }],
      ['suggerer_negociation', { article_fournisseur_id: ART, date_reference: '2026-02-31' }], ['suggerer_negociation', { article_fournisseur_id: ART, autre: 1 }],
      ['suggerer_negociation', { article_fournisseur_id: ART, prix_reference: 97, origine_prix: 'inventee' }], ['ouvrir_negociation', { ...PAR_ARTICLE, prix_dernier: 0 }],
      ['ouvrir_negociation', { ...PAR_ARTICLE, date_prix_dernier: '18/09/2026' }], ['ouvrir_negociation', { ...PAR_ARTICLE, prix_reference: '97' }], ['ouvrir_negociation', { ...PAR_LIGNE, p_qui: 'x' }],
      ['regler_reference_negociation', { date_reference: '2026-06-12' }], ['regler_reference_negociation', { decision_id: DEC, date_reference: 'hier' }], ['regler_reference_negociation', { ...BONS.regler_reference_negociation, prix_reference: -1 }],
    ];
    const incoherents = [{ ...PAR_ARTICLE, ...PAR_LIGNE }, {}, { facture_id: FAC }, { ...PAR_LIGNE, article_fournisseur_id: ART }, { ligne_id: LIGNE }, { article_fournisseur_id: ART, facture_id: FAC }];
    const sansRepere = [['ouvrir_negociation', { ...PAR_ARTICLE, facture_id: null }], ['regler_reference_negociation', { decision_id: DEC }]];
    for (const [action, corps, code] of [...mauvais.map((x) => [...x, 'demande_invalide']), ...incoherents.map((x) => ['ouvrir_negociation', x, 'demande_incoherente']), ...sansRepere.map((x) => [...x, 'date_obligatoire'])]) {
      const p = monter();
      const r = await agir(p, action, corps);
      assert.deepEqual([r.statut, r.json().code], [400, code], `${action} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0, JSON.stringify(corps));
    }
  });

  test('NP-19 chaque refus de la base a sa phrase en français, sans code ni texte de la base', async () => {
    const sql = ['156_negociation_porte.sql', '161_negocier_facture_non_rejetee.sql', '161_negocier_facture_non_rejetee.sql', '052_a_negocier.sql'];   // 161 redéfinit trois fonctions
    const detailsDe = (fichier, fonctions) => {
      const texte = lireMigration(fichier);
      return fonctions.flatMap((nom) => { const i = texte.indexOf(`function public.${nom}(`); assert.ok(i > 0, nom); return [...texte.slice(i, texte.indexOf('end $$;', i)).matchAll(/detail = '(\w+)'/g)].map((m) => m[1]); });
    };
    const details = new Set([...detailsDe(sql[0], ['ouvrir_negociation']), ...detailsDe(sql[1], ['negociation_achats_article', 'suggerer_negociation', 'regler_reference_negociation']),
      ...detailsDe('163_proposition_negociation.sql', ['suggerer_negociation', 'regler_reference_negociation', 'ouvrir_negociation']),   // 163 redéfinit les trois
      ...detailsDe(sql[2], ['decider_hausse']), ...detailsDe(sql[3], ['mettre_a_negocier_ligne']), 'facture_rejetee', 'carnet_non_refait']);
    details.delete('decision_inconnue');   // la décision est écrite par la base elle-même (« a_negocier ») : ce refus ne peut pas sortir d'ici
    assert.ok(details.size >= 17, [...details].join(','));
    for (const detail of details) {
      assert.ok(Object.hasOwn(REFUS_NEGOCIATION, detail), `phrase manquante : ${detail}`);
      for (const action of ACTIONS) {
        const r = await agir(monter({ base: leve(erreurPg('P0001', detail)) }), action);
        const { code, message } = r.json();
        assert.equal(code, detail);
        assert.ok(r.statut >= 400 && !r.corps.includes('1234') && !message.includes('_') && /^[A-ZÀ-Ý].*[.]$/.test(message), `${detail} : ${message}`);
      }
    }
    const date = await agir(monter({ base: leve(erreurPg('P0001', 'aucun_achat_depuis')) }), 'regler_reference_negociation', { decision_id: DEC, date_reference: '2026-09-19' });
    assert.equal(date.json().message, 'Aucun achat de cet article depuis le 19/09/26.');
    assert.equal(phraseAucunAchatDepuis(undefined), 'Aucun achat de cet article depuis cette date.');
    assert.equal(REFUS_NEGOCIATION.facture_sans_cet_article[1], 'Cette facture ne peut pas servir à négocier cet article : choisis-en une autre.');
    // Une erreur inattendue : la phrase générale, jamais le texte de la base.
    const autre = await agir(monter({ base: leve(erreurPg('XX000')) }), 'ouvrir_negociation');
    assert.deepEqual([autre.statut, autre.json().message], [500, MESSAGE_SOUCI]);
  });
  test('NP-27 (porte) facture rejetée : 409 et sa phrase', async () => {
    const r = await agir(monter({ base: leve(erreurPg('P0001', 'facture_rejetee')) }), 'ouvrir_negociation', PAR_LIGNE);
    assert.deepEqual([r.statut, r.json().message], [409, 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.']);
  });

  test('NP-20 un interblocage : rejoué une fois dans une transaction neuve ; deux fois : erreur ; jamais de troisième essai ; les autres actions ne changent pas', async () => {
    for (const action of ['ouvrir_negociation', 'regler_reference_negociation']) {
      const une = monter({ base: leve(erreurPg('40P01')) });
      const r = await agir(une, action);
      assert.equal(r.statut, 200, r.corps);
      assert.deepEqual([appels(une.base).length, une.base.ouvertures.n], [2, 2], action);
      assert.deepEqual(une.base.sqls().filter((s) => /^(begin|commit|rollback)$/.test(s)), ['begin', 'rollback', 'begin', 'commit'], action);
      assert.equal(une.journal.length, 1, 'une seule ligne de journal');
      const deux = monter({ base: leve(erreurPg('40P01'), erreurPg('40P01'), null) });
      const r2 = await agir(deux, action);
      assert.deepEqual([r2.statut, r2.json().message, appels(deux.base).length], [500, MESSAGE_SOUCI, 2], action);
      const autre = monter({ base: leve(erreurPg('P0001', 'prix_change'), null) });
      assert.equal((await agir(autre, action)).statut, 409);
      assert.equal(appels(autre.base).length, 1, `${action} : un refus n'est jamais rejoué`);
    }
    const lecture = monter({ base: leve(erreurPg('40P01'), null) });
    assert.equal((await agir(lecture, 'suggerer_negociation')).statut, 500);
    assert.equal(appels(lecture.base).length, 1);
  });
  test('NP-21 base sans 156 : « pas encore installé » ; régler marche dès 137', async () => {
    for (const action of ACTIONS) {
      const p = monter({ base: fausseBase(() => ({ rows: [] }), []) });
      const r = await agir(p, action);
      assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', MESSAGE_NEGOCIATION_PAS_INSTALLEE], action);
      assert.match(r.json().message, /pas encore installé/);
    }
    const p = monter({ base: fausseBase((s) => (/ as valeur$/.test(s) ? { rows: [{ valeur: OUVERT }] } : { rows: [] }), [REGLER]) });
    assert.equal((await agir(p, 'regler_reference_negociation')).statut, 200);
  });
  test('NP-22 lectures : cinq ouvertes à l’écran, trois fermées, quatre vues pour l’assistant (PR 2b), n8n 403', async () => {
    for (const nom of [...OUVERTES, ...FERMEES]) {
      const ouverte = OUVERTES.includes(nom);
      assert.equal(LECTURES_NAVIGATEUR.includes(nom), ouverte, nom);
      assert.equal(LECTURES_ASSISTANT.includes(nom), ouverte && nom !== 'carnets_hausses_lignes', `assistant : ${nom}`); // jamais les achats un par un
      assert.ok(LECTURES_INTERDITES_N8N.includes(nom), `n8n : ${nom}`);
      const nav = monter();
      const r = await appeler(nav, 'GET', `/rest/v1/${nom}?select=id`, { entetes: NAV });
      assert.equal(r.statut, ouverte ? 200 : 403, nom);
      if (!ouverte) assert.equal(nav.base.ouvertures.n, 0, nom);
      const n8n = monter();
      const rn = await appeler(n8n, 'GET', `/rest/v1/${nom}?select=id`, { entetes: N8N });
      assert.deepEqual([rn.statut, rn.json().code, n8n.base.ouvertures.n], [403, 'lecture_refusee', 0], nom);
    }
  });
  test('NP-22 les trois actions sont dans les listes fermées (porte, essai à blanc, écran par la porte seulement)', () => {
    for (const a of ACTIONS) {
      assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
      assert.equal(ACTIONS_PAR_LA_PORTE[a], a);
      assert.ok(ACTIONS_PORTE_SEULEMENT.includes(a), a);
    }
  });
});

function lireMigration(nom) { return readFileSync(new URL(`../outils/base/migrations/${nom}`, import.meta.url), 'utf8'); }

describe('156 : le texte de la migration (les tests SQL ne tournent pas dans la coche « Tests »)', () => {
  test('NP-14 et NP-15 aucun « security definer », aucune table ni vue, aucun DELETE ; droits à la porte seule ; le retour arrière ne retire que les deux fonctions', () => {
    const code = lireMigration('156_negociation_porte.sql').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
    assert.doesNotMatch(code, /security\s+definer|\bdelete\b|\btruncate\b|create\s+(table|or replace view|view)|alter\s+table|\binsert\b|\bupdate\b/i);
    assert.deepEqual([...code.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]), ['suggerer_negociation', 'ouvrir_negociation']);
    assert.match(code, /from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;/);
    assert.deepEqual([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]), ['porte']);
    const retour = readFileSync(new URL('../outils/base/scripts/156-revenir.sql', import.meta.url), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('--'));
    assert.equal(retour.length, 2);
    for (const l of retour) assert.match(l, /^drop function if exists public\.(ouvrir|suggerer)_negociation\(/);
  });
});

describe('161 : toute facture non rejetée peut partir en négociation', () => {
  const sans = (fichier) => readFileSync(new URL(`../outils/base/${fichier}`, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  const corps = (texte, nom) => { const i = texte.indexOf(`function public.${nom}(`); assert.ok(i > 0, nom); return texte.slice(i, texte.indexOf('end $$;', i)); };
  const code = sans('migrations/161_negocier_facture_non_rejetee.sql');
  test('FN-1 la porte ne demande plus « acceptee » ; seule une facture rejetée est refusée, avec son mot', () => {
    for (const nom of ['negociation_achats_article', 'suggerer_negociation', 'regler_reference_negociation']) assert.doesNotMatch(corps(code, nom), /accept[eé]e/i, nom);
    assert.match(corps(code, 'negociation_achats_article'), /= 'refusee'[^;]+then\s+raise exception [^;]+detail = 'facture_rejetee'/);
    for (const k of ['facture_sans_cet_article', 'negociation_terminee']) assert.doesNotMatch(REFUS_NEGOCIATION[k][1], /accept|compte pas/i, k);
  });
  test('FN-3 seuls les carnets de négociation changent de calcul ; aucune table, aucune vue, aucun « security definer »', () => {
    assert.match(corps(code, 'refaire_carnets_article'), /case when r\.sorte = 'negociation' then v_negociation else v_achats end/);
    assert.doesNotMatch(code, /function public\.(carnets_achats_article|carnets_calculer|mettre_a_negocier_ligne)\(p_\w+ \w+/);
    assert.doesNotMatch(code, /security\s+definer|\bdelete\b|\btruncate\b|create\s+(table|or replace view|view)|alter\s+table/i);
    assert.deepEqual([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]), ['porte']);
  });
  test('FN-8 le retour arrière remet mot pour mot les dix corps d’avant', () => {
    const retour = sans('scripts/161-revenir.sql');
    const avant = { '060_negocier_tout_article': ['decider_hausse'], '156_negociation_porte': ['suggerer_negociation'], '146_carnets_reprise_par_espace': ['carnets_passage_du_jour'],
      '137_carnets_hausses': ['regler_reference_negociation', 'refaire_carnets_article', 'carnets_refaire_factures', 'carnets_apres_ajout', 'carnets_apres_modification', 'carnets_apres_lien', 'carnets_apres_lien_modifie'] };
    for (const [fichier, noms] of Object.entries(avant)) for (const nom of noms) assert.equal(corps(retour, nom), corps(sans(`migrations/${fichier}.sql`), nom), nom);
    const refaites = [...code.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]).filter((n) => !/^negociation_/.test(n));
    assert.deepEqual(refaites.sort(), Object.values(avant).flat().sort());
  });
});

describe('164 : une facture en attente dont la copie est déjà comptée n’entre plus dans l’avoir', () => {
  const lire = (fichier) => readFileSync(new URL(`../outils/base/${fichier}`, import.meta.url), 'utf8');
  const fonction = (texte) => { const i = texte.indexOf('create or replace function public.negociation_achats_article('); assert.ok(i > 0); return texte.slice(i, texte.indexOf('end $$;', i)); };
  const migration = lire('migrations/164_copie_comptee_hors_avoir.sql');
  const de161 = fonction(lire('migrations/161_negocier_facture_non_rejetee.sql'));
  test('CC-6 le corps de 161 mot pour mot, plus un seul bloc « 164 » ; le retour arrière remet celui de 161', () => {
    const bloc = /  -- 164 : début[\s\S]*?  -- 164 : fin\.\n/g;
    assert.equal(fonction(migration).match(bloc).length, 1);
    assert.equal(fonction(migration).replace(bloc, ''), de161);
    assert.equal(fonction(lire('scripts/164-revenir.sql')), de161);
  });
  test('CC-7 une seule fonction, aucune table ni vue, aucun « security definer », droits à la porte seule, 160 et 161 demandées', () => {
    const code = migration.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
    assert.deepEqual([...code.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]), ['negociation_achats_article']);
    assert.doesNotMatch(code, /security\s+definer|\bdelete\b|\btruncate\b|\binsert\b|\bupdate\b|create\s+(table|or replace view|view)|alter\s+table/i);
    assert.deepEqual([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]), ['porte']);
    for (const n of ['160', '161']) assert.match(code, new RegExp(`raise exception '164 demande la migration ${n}`), n);
  });
});

describe('162 : le montant gardé à la copie du message, et l’enjeu par an', () => {
  const sans = (fichier) => readFileSync(new URL(`../outils/base/${fichier}`, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '').trimEnd()).filter(Boolean).join('\n');
  const morceau = (texte, debut, fin) => { const i = texte.indexOf(debut); assert.ok(i >= 0, debut); return texte.slice(i, texte.indexOf(fin, i) + fin.length); };
  const fonction = (texte, nom) => morceau(texte, `create or replace function public.${nom}(`, 'end $$;');
  const code = sans('migrations/162_copie_message_enjeu_an.sql');
  const retour = sans('scripts/162-revenir.sql');
  test('4B-8 la table des copies ne se lit par aucune voie de la porte', () => {
    assert.ok(LECTURES_INTERDITES_N8N.includes('negociations_copies'));
    assert.ok(!LECTURES_NAVIGATEUR.includes('negociations_copies') && !LECTURES_ASSISTANT.includes('negociations_copies'));
  });
  test('4B-8 aucun « security definer », rien n’est supprimé, les droits vont à la porte seule', () => {
    assert.doesNotMatch(code, /security\s+definer|\bdelete\b|\btruncate\b|drop\s+(table|view|function)/i);
    assert.deepEqual([...new Set([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]))], ['porte']);
    assert.doesNotMatch(retour, /drop table|\bdelete\b|\btruncate\b/i);
    for (const n of ['079', '137', '161']) assert.match(code, new RegExp(`raise exception '162 demande la migration ${n}`), n);
  });
  test('4B-1 les montants de la copie sont lus dans le carnet par la base ; copier et annuler gardent leur signature', () => {
    assert.match(fonction(code, 'noter_contacts_groupes'), /insert into public\.negociations_copies[\s\S]+left join public\.carnets_hausses c/);
    const entete = (texte, nom) => fonction(texte, nom).split('\nbegin')[0].split('\ndeclare')[0];
    for (const nom of ['noter_contacts_groupes', 'annuler_contacts_groupes']) assert.equal(entete(code, nom), entete(sans('migrations/079_appel_negociation.sql'), nom), nom);
  });
  test('4B-8 le retour arrière remet mot pour mot les deux fonctions de 079 et les deux vues de 137', () => {
    for (const nom of ['noter_contacts_groupes', 'annuler_contacts_groupes']) assert.equal(fonction(retour, nom), fonction(sans('migrations/079_appel_negociation.sql'), nom), nom);
    const m137 = sans('migrations/137_carnets_hausses.sql');
    const vue = (texte, nom, fin) => morceau(texte, `create or replace view public.${nom} with`, fin);
    assert.equal(vue(retour, 'v_carnets_hausses', 'where c.archive_le is null'), vue(m137, 'v_carnets_hausses', 'where c.archive_le is null'));
    assert.equal(vue(retour, 'v_carnets_negociations', 'and d.archive_le is null'), vue(m137, 'v_carnets_negociations', 'and d.archive_le is null'));
  });
  test('4B-12 les fonctions de calcul sont dans la liste des colonnes, jamais dans un « lateral »', () => {
    assert.doesNotMatch(code, /\blateral\b/i);
    assert.equal((code.match(/create or replace function public\.carnets_(quantite_12_mois|enjeu_an)\(/g) || []).length, 2);
  });
});

describe('163 : la proposition complète, la nouvelle négociation par la même facture, la date plancher', () => {
  const lire = (fichier) => readFileSync(new URL(`../outils/base/${fichier}`, import.meta.url), 'utf8');
  const sans = (fichier) => lire(fichier).split('\n').map((l) => l.replace(/--.*$/, '').trimEnd()).filter(Boolean).join('\n');
  const fonction = (texte, nom) => { const i = texte.indexOf(`create or replace function public.${nom}(`); assert.ok(i >= 0, nom); return texte.slice(i, texte.indexOf('end $$;', i)); };
  const code = sans('migrations/163_proposition_negociation.sql');
  const retour = sans('scripts/163-revenir.sql');
  const NEUVES = { facture_numero: 'FA-1', facture_date: '2026-06-12', facture_prix: 104, quantite_12_mois: 160, enjeu_an: 640, date_plancher: '2026-07-01' };
  test('ON-17 (porte) les six valeurs de la proposition arrivent à l’écran ; vides, elles restent là, vides', async () => {
    const r = await agir(monter({ base: rend({ cas: 'proposition', facture_id: FAC, ...NEUVES, secret: 'x' }) }), 'suggerer_negociation');
    assert.deepEqual(r.json(), { ok: true, facture_id: FAC, cas: 'proposition', ...NEUVES });
    const vides = Object.fromEntries(Object.keys(NEUVES).map((k) => [k, null]));
    assert.deepEqual(reponseNegociation({ cas: 'aucune_hausse', ...vides }), { ok: true, cas: 'aucune_hausse', ...vides });
  });
  test('ON-17 (porte) une valeur de mauvaise forme n’est pas rendue ; la clé facture_numero reste (vide) : elle dit que la base est à jour', () => {
    assert.deepEqual(reponseNegociation({ facture_numero: 'x'.repeat(201), facture_date: '12/06/26', facture_prix: '104', quantite_12_mois: Number.NaN, enjeu_an: -1, date_plancher: '' }), { ok: true, facture_numero: null });
    assert.ok(!Object.hasOwn(reponseNegociation({ cas: 'proposition' }), 'facture_numero'), 'base sans 163 : la clé manque, l’écran garde le geste d’avant');
  });
  test('ON-17 aucune table, aucune vue, aucun « security definer », rien n’est supprimé ; droits à la porte seule', () => {
    assert.doesNotMatch(code, /security\s+definer|\bdelete\b|\btruncate\b|create\s+(table|or replace view|view)|alter\s+table|\bdrop\b/i);
    assert.deepEqual([...new Set([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]))], ['porte']);
    for (const n of ['156', '161', '162']) assert.match(code, new RegExp(`raise exception '163 demande la migration ${n}`), n);
  });
  test('ON-17 le retour arrière remet mot pour mot les trois corps d’avant ; ceux de 163 gardent les lignes « 161 »', () => {
    for (const [nom, fichier] of [['suggerer_negociation', '161_negocier_facture_non_rejetee'], ['regler_reference_negociation', '161_negocier_facture_non_rejetee'], ['ouvrir_negociation', '156_negociation_porte']]) {
      const avant = sans(`migrations/${fichier}.sql`);
      assert.equal(fonction(retour, nom), fonction(avant, nom), nom);
      assert.equal(fonction(code, nom).split('\nas $$')[0].split('\ndeclare')[0], fonction(avant, nom).split('\ndeclare')[0], `${nom} : même signature`);
    }
    for (const nom of ['suggerer_negociation', 'regler_reference_negociation']) assert.match(fonction(code, nom), /negociation_achats_article\(/, nom);
    assert.match(fonction(code, 'regler_reference_negociation'), /app\.negociation_reglage/);
  });
  test('ON-19 et ON-20 une seule règle : la nouvelle négociation passe par decider_hausse ; proposer et régler lisent le même plancher et le même repère', () => {
    assert.match(fonction(code, 'ouvrir_negociation'), /mettre_a_negocier_ligne\([\s\S]+resultats_decisions[\s\S]+decider_hausse\(v_article/);
    for (const nom of ['suggerer_negociation', 'regler_reference_negociation']) assert.match(fonction(code, nom), /negociation_date_plancher\([\s\S]+negociation_repere_propose\(/, nom);
    assert.equal((code.match(/carnets_suggestion_negociation\(/g) || []).length, 1, 'la règle T5 est appelée à un seul endroit');
    assert.match(fonction(code, 'suggerer_negociation'), /carnets_enjeu_an\(/);
  });
});

describe('165 : la proposition et l’enjeu par an plus rapides, mêmes résultats', () => {
  const lire = (fichier) => readFileSync(new URL(`../outils/base/${fichier}`, import.meta.url), 'utf8');
  const sans = (fichier) => lire(fichier).split('\n').map((l) => l.replace(/--.*$/, '').trimEnd()).filter(Boolean).join('\n');
  const morceau = (texte, debut, fin) => { const i = texte.indexOf(debut); assert.ok(i >= 0, debut); return texte.slice(i, texte.indexOf(fin, i) + fin.length); };
  const code = sans('migrations/165_vitesse_negociation.sql');
  const retour = sans('scripts/165-revenir.sql');
  test('VN-5 aucune donnée ni table touchée, aucun « security definer » ; droits à la porte seule ; refus sans les migrations demandées', () => {
    assert.doesNotMatch(code, /security\s+definer|\b(delete|truncate|insert|update)\b|create\s+table|alter\s+table|\bdrop\b/i);
    assert.deepEqual([...new Set([...code.matchAll(/\bto (\w+);/g)].map((m) => m[1]))], ['porte']);
    for (const n of ['132', '137', '161', '162', '163']) assert.match(code, new RegExp(`raise exception '165 demande la migration ${n}`), n);
  });
  test('VN-6 negociation_achats_article : son réglage seulement, jamais son texte', () => {
    assert.doesNotMatch(code, /create or replace function public\.(negociation|carnets)_achats_article/);
    assert.equal((code.match(/alter function public\.\w+\([^)]*\) set plan_cache_mode = force_generic_plan;/g) || []).length, 2);
  });
  test('VN-5 le retour arrière remet mot pour mot le texte de 163 et les deux vues de 162', () => {
    const repere = (t) => morceau(t, 'create or replace function public.negociation_repere_propose(', 'end $$;');
    assert.equal(repere(retour), repere(sans('migrations/163_proposition_negociation.sql')));
    for (const [vue, fin] of [['v_carnets_hausses', 'where c.archive_le is null;'], ['v_carnets_negociations', "where d.decision = 'a_negocier' and d.archive_le is null;"]]) {
      const v = (t) => morceau(t, `create or replace view public.${vue} `, fin);
      assert.equal(v(retour), v(sans('migrations/162_copie_message_enjeu_an.sql')), vue);
    }
  });
});
