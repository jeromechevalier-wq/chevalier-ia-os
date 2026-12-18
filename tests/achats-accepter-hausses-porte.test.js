// 118 (PR NG1, 18/12/2026, spec « fiche fournisseur et négociation » §7, critère NG-12) : accepter d'un coup les N hausses par UNE porte (POST /action/accepter_hausses), commune à l'écran
// et à l'assistant, jamais n8n. Faux `pg` en mémoire, faux vérificateur de jeton : aucune base réelle, aucun réseau. Exemples à 100 € puis 112 €, adresses en exemple.fr.
// Le vrai PostgreSQL (tout ou rien, la trace, les droits) : outils/base/tests/118_accepter_hausses.sql et outils/base/tester-porte.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { creerGestionnaireBasePorte, validerConfiguration, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, FONCTIONS_ACHATSBASE, traduireErreurAchats, reponseHausses,
  MESSAGE_HAUSSES_PAS_INSTALLE, MESSAGE_HAUSSES_TROP_LONG, MESSAGE_HAUSSES_VIDE, MESSAGE_HAUSSES_TROP, MESSAGE_HAUSSES_DOUBLON, HAUSSES_LOT_MAX, MESSAGE_PERSONNE,
} from '../functions/src/base/achats-base.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const FONCTIONS = [
  { nom: 'accepter_hausses', ensemble: false, composite: false, vide: false, noms: ['p_hausses', 'p_qui', 'p_qui_id'], modes: [], types: ['jsonb', 'text', 'uuid'] },
  { nom: 'decider_hausse', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_decision', 'p_date_prix_vu', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'date', 'numeric', 'text', 'uuid'] },
];
const erreurPg = (detail, hint = null, message = 'texte interne de pg : facture 1234 secrète') => Object.assign(new Error(message), { code: 'P0001', detail, ...(hint ? { hint } : {}) });

function fausseBase(repondre = () => ({ rows: [] }), fonctions = FONCTIONS) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer() {},
    };
  };
  const reglages = () => journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"))?.valeurs ?? null;
  return { ouvrir, journal, ouvertures, sqls: () => journal.map((j) => j.sql), reglages };
}
const JETONS = { bon: { email: 'Lea@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE } };
function monter({ base = fausseBase(), comptes = ['lea@exemple.fr'] } = {}) {
  const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => comptes.includes(e), journal: () => {} });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => comptes.includes(email), ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, serviceAchats: service, journal: () => {},
  });
  return { gestionnaire, service, base };
}
async function appeler(p, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; },
    end() { return this; },
    json() { return JSON.parse(this.corps); },
  };
  await p.gestionnaire({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

const uuidN = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A1 = uuidN(0xa1), A2 = uuidN(0xa2), A3 = uuidN(0xa3);
const D1 = uuidN(0xd1), D2 = uuidN(0xd2);
const hausse = (id, extra = {}) => ({ article_fournisseur_id: id, date_prix_dernier: '2026-11-20', prix_dernier: 112, ...extra });
const BON = { hausses: [hausse(A1), hausse(A2, { prix_dernier: 112.5 })] };
const base = (rendu = { decision_ids: [D1, D2], nb: 2 }) => fausseBase((sql) => (/ as valeur$/.test(sql) ? { rows: [{ valeur: rendu }] } : { rows: [] }));
const appelDe = (b) => b.journal.find((j) => j.sql.includes('"accepter_hausses"'));

describe('118 (NG1) : accepter les N hausses d’un coup par la porte (écran, assistant ; jamais n8n)', () => {
  test('NG-12f porte : /action/accepter_hausses appelle la fonction avec p_hausses traduit (date_prix_vu, prix_vu), rend decision_ids et nb ; par_ou = ecran, rôle porte, qui = e-mail vérifié', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps: BON });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true, decision_ids: [D1, D2], nb: 2 });
    assert.equal(p.base.sqls()[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['lea@exemple.fr', 'ecran']);
    const a = appelDe(p.base);
    assert.match(a.sql, /"p_hausses" => \$1::jsonb/);
    assert.match(a.sql, /"p_qui" => \$2::text/);
    assert.deepEqual(JSON.parse(a.valeurs[0]), [
      { article_fournisseur_id: A1, date_prix_vu: '2026-11-20', prix_vu: 112 },
      { article_fournisseur_id: A2, date_prix_vu: '2026-11-20', prix_vu: 112.5 }]);
    assert.equal(a.valeurs[1], 'lea@exemple.fr');
    assert.ok(FONCTIONS_ACHATSBASE.includes('accepter_hausses'));
    assert.ok(ACTIONS_ACHATSBASE.includes('accepter_hausses'));
    assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes('accepter_hausses'), 'une seule transaction : faisable à blanc');
  });

  test('NG-12g porte : corps refusé AVANT la base : liste vide, 26 articles, doublon (aussi en majuscules) ; clé inconnue, prix négatif ou nul, date impossible, liste trop longue : demande_invalide ; la base n’est jamais ouverte', async () => {
    const cent = (n) => Array.from({ length: n }, (_, i) => hausse(uuidN(0x1000 + i)));
    const refus = [
      [{ hausses: [] }, 'liste_vide', MESSAGE_HAUSSES_VIDE],
      [{ hausses: cent(HAUSSES_LOT_MAX + 1) }, 'trop_d_articles', MESSAGE_HAUSSES_TROP],
      [{ hausses: [hausse(A1), hausse(A1)] }, 'doublon', MESSAGE_HAUSSES_DOUBLON],
      [{ hausses: [hausse(A1), hausse(A1.toUpperCase())] }, 'doublon', MESSAGE_HAUSSES_DOUBLON],
    ];
    for (const [corps, code, message] of refus) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps });
      assert.deepEqual([r.statut, r.json().code, r.json().message], [400, code, message], code);
      assert.equal(p.base.ouvertures.n, 0, code);
    }
    assert.equal(HAUSSES_LOT_MAX, 25);
    assert.equal(MESSAGE_HAUSSES_TROP, 'Pas plus de 25 hausses à la fois.');
    // Un lot de 25 (le plafond) passe la forme (la base n'est ouverte que pour lui).
    const ok = monter({ base: base({ decision_ids: [], nb: 25 }) });
    assert.equal((await appeler(ok, 'POST', '/action/accepter_hausses', { entetes: NAV, corps: { hausses: cent(25) } })).statut, 200);
    const mauvais = [
      {}, { hausses: 'texte' }, { hausses: null }, { hausses: cent(201) }, { hausses: [hausse(A1, { qui: 'pirate@exemple.test' })] }, { ...BON, qui: 'pirate@exemple.test' }, { ...BON, p_qui: 'x' },
      { hausses: [hausse(A1, { prix_dernier: -1 })] }, { hausses: [hausse(A1, { prix_dernier: 0 })] }, { hausses: [hausse(A1, { prix_dernier: '112' })] },
      { hausses: [hausse(A1, { prix_dernier: Number.NaN })] }, { hausses: [hausse(A1, { date_prix_dernier: '2026-02-31' })] }, { hausses: [hausse(A1, { date_prix_dernier: '20/11/2026' })] },
      { hausses: [hausse('pas-un-uuid')] }, { hausses: [(({ prix_dernier, ...x }) => x)(hausse(A1))] }, { hausses: [(({ date_prix_dernier, ...x }) => x)(hausse(A1))] },
      { hausses: [{ ...hausse(A1), decision: 'acceptee' }] }, { hausses: ['texte'] }, { hausses: [null] }, { hausses: [[]] }, { hausses: [A1] },
    ];
    for (const corps of mauvais) {
      const p = monter();
      const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps });
      assert.equal(r.statut, 400, JSON.stringify(corps));
      assert.equal(r.json().code, 'demande_invalide', JSON.stringify(corps));
      assert.equal(p.base.ouvertures.n, 0, JSON.stringify(corps));
    }
  });

  test('NG-12h porte : n8n refusé (403), par /action comme par /rpc, avant la base', async () => {
    const p = monter({ base: base() });
    const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: N8N, corps: BON });
    assert.deepEqual([r.statut, r.json().code], [403, 'personne_obligatoire']);
    assert.equal(r.json().message, MESSAGE_PERSONNE);
    assert.equal(p.base.ouvertures.n, 0);
    assert.ok(RPC_INTERDITES_N8N.includes('accepter_hausses'));
    const q = monter();
    const rpc = await appeler(q, 'POST', '/rest/v1/rpc/accepter_hausses', { entetes: N8N, corps: { p_hausses: [], p_qui: 'n8n' } });
    assert.equal(rpc.statut, 403);
    assert.equal(q.base.ouvertures.n, 0);
  });

  test('NG-12i porte : phrases des refus en français, sans mot technique ; details.article_fournisseur_id rendu seulement si le hint de la base est un uuid (sinon details vaut null)', async () => {
    const cas = [
      ['prix_change', 409, 'Le prix d’un des articles a changé depuis l’affichage : relis-les.'],
      ['pas_en_hausse', 409, 'Le prix d’un des articles n’est plus en hausse sur la période : recharge la page.'],
      ['aucun_achat', 409, 'Un des articles n’a aucun achat sur la période : il n’y a pas de prix à accepter. Recharge la page.'],
      ['article_introuvable', 404, 'Un des articles n’existe pas (ou plus) : recharge la page.'],
      ['liste_vide', 400, MESSAGE_HAUSSES_VIDE], ['trop_d_articles', 400, MESSAGE_HAUSSES_TROP], ['doublon', 400, MESSAGE_HAUSSES_DOUBLON],
      ['liste_invalide', 400, 'La liste des hausses est mal formée : recharge la page.'],
      ['qui_obligatoire', 403, MESSAGE_PERSONNE],
    ];
    for (const [code, statut, message] of cas) {
      const e = traduireErreurAchats(erreurPg(code, A3), 'accepter_hausses');
      assert.deepEqual([e.statut, e.code, e.message], [statut, code, message], code);
      assert.doesNotMatch(e.message, /secrète|pg|uuid|hint|detail|SQL|P0001/i, code);
      assert.deepEqual(e.details, { article_fournisseur_id: A3 }, `${code} : l’article en cause est rendu`);
      for (const hint of [null, 'pas un identifiant', `${A3}; drop table`, '', 42]) {
        const sans = traduireErreurAchats(Object.assign(erreurPg(code), { hint }), 'accepter_hausses');
        assert.equal(sans.details, null, `${code} avec le hint ${JSON.stringify(hint)} : details vaut null`);
      }
    }
    // Par la route : le corps rendu à l'écran porte le code, la phrase et l'article.
    const p = monter({ base: fausseBase((sql) => { if (/ as valeur$/.test(sql)) throw erreurPg('prix_change', A2); return { rows: [] }; }) });
    const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps: BON });
    assert.equal(r.statut, 409);
    assert.deepEqual([r.json().code, r.json().message, r.json().details], ['prix_change', 'Le prix d’un des articles a changé depuis l’affichage : relis-les.', { article_fournisseur_id: A2 }]);
    // Les phrases de decider_hausse (une seule hausse) ne changent pas.
    assert.equal(traduireErreurAchats(erreurPg('prix_change', A3), 'decider_hausse').message, 'Le prix a changé depuis l’affichage : relis-le.');
    assert.equal(traduireErreurAchats(erreurPg('prix_change', A3), 'decider_hausse').details, null);
  });

  test('NG-12j porte : base sans la migration 118 : 503 pas_installe avec sa phrase', async () => {
    const p = monter({ base: fausseBase(() => ({ rows: [] }), FONCTIONS.filter((f) => f.nom !== 'accepter_hausses')) });
    const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps: BON });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'pas_installe', MESSAGE_HAUSSES_PAS_INSTALLE]);
    assert.doesNotMatch(r.json().message, /118|migration/i);
  });

  test('NG-12n délai : le code Postgres 57014 rend 503 trop_long avec sa phrase ; une autre erreur que P0001 (étreinte mortelle, droits) n’a ni hint ni détail rendus ; reponseHausses en liste blanche', async () => {
    const delai = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    const e = traduireErreurAchats(delai, 'accepter_hausses');
    assert.deepEqual([e.statut, e.code, e.message], [503, 'trop_long', MESSAGE_HAUSSES_TROP_LONG]);
    assert.equal(MESSAGE_HAUSSES_TROP_LONG, 'Trop de hausses d’un coup : accepte-les en plusieurs fois.');
    // Seulement pour cette action : ailleurs, 57014 reste « la base a un souci ».
    assert.equal(traduireErreurAchats(delai, 'decider_hausse').code, 'erreur_base');
    const p = monter({ base: fausseBase((sql) => { if (/ as valeur$/.test(sql)) throw delai; return { rows: [] }; }) });
    const r = await appeler(p, 'POST', '/action/accepter_hausses', { entetes: NAV, corps: BON });
    assert.deepEqual([r.statut, r.json().code, r.json().message], [503, 'trop_long', MESSAGE_HAUSSES_TROP_LONG]);
    // Une autre erreur : jamais le texte de pg, jamais d'article.
    for (const code of ['40P01', '42501', '23505']) {
      const autre = traduireErreurAchats(Object.assign(new Error('texte interne de pg : facture 1234 secrète'), { code, hint: A3 }), 'accepter_hausses');
      assert.doesNotMatch(autre.message, /secrète|pg/);
      assert.equal(autre.details, null, code);
      assert.notEqual(autre.code, 'trop_long');
    }
    // La réponse : liste blanche.
    assert.deepEqual(reponseHausses({ decision_ids: [D1, D2], nb: 2 }), { ok: true, decision_ids: [D1, D2], nb: 2 });
    for (const mauvais of [null, undefined, 'texte', 42, [], [D1], { decision_ids: 'x', nb: 'y' }, {}]) assert.deepEqual(reponseHausses(mauvais), { ok: true, decision_ids: [], nb: 0 }, JSON.stringify(mauvais));
    assert.deepEqual(reponseHausses({ decision_ids: [D1, 'pas un uuid', 7, null, `${D2}`], nb: 5, secret: 'x' }), { ok: true, decision_ids: [D1, D2], nb: 5 });
    assert.deepEqual(reponseHausses({ decision_ids: [D1], nb: -1 }), { ok: true, decision_ids: [D1], nb: 0 });
    assert.deepEqual(reponseHausses({ decision_ids: [D1], nb: 1.5 }), { ok: true, decision_ids: [D1], nb: 0 });
    assert.equal(reponseHausses({ decision_ids: Array.from({ length: 150 }, () => D1), nb: 150 }).decision_ids.length, HAUSSES_LOT_MAX);
  });

  test('NG-12o essai à blanc : accepter_hausses se fait à blanc (une seule transaction annulée, comme decider_hausse) ; les refus de decider_hausse ne changent pas', () => {
    assert.ok(ACTIONS_ACHATSBASE_A_BLANC.includes('decider_hausse') && ACTIONS_ACHATSBASE_A_BLANC.includes('accepter_hausses'));
    assert.equal(traduireErreurAchats(erreurPg('pas_en_hausse', A3), 'decider_hausse').message, 'Ce prix n’est plus en hausse sur la période : recharge la page.');
  });
});
