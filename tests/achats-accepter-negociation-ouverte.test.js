// « Accepter » une hausse est REFUSÉ si une négociation a été ouverte depuis l'affichage de l'écran (côté serveur, pour l'écran et l'assistant).
// La personne envoie la négociation qu'elle a VUE (negociation_vue, l'identifiant de sa décision « À négocier ») ; la porte la compare, sous le verrou de l'article et dans la même
// transaction, à la négociation ouverte en base. Faux `pg` en mémoire : aucune base réelle, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { corpsDecision } from '../js/modules/tableauachats/hausses-logique.js';

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONCTIONS = [
  { nom: 'accepter_hausses', ensemble: false, composite: false, vide: false, noms: ['p_hausses', 'p_qui', 'p_qui_id'], modes: [], types: ['jsonb', 'text', 'uuid'] },
  { nom: 'decider_hausse', ensemble: false, composite: false, vide: false, noms: ['p_article_fournisseur_id', 'p_decision', 'p_date_prix_vu', 'p_prix_vu', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'date', 'numeric', 'text', 'uuid'] },
];
const uuidN = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A1 = uuidN(0xa1), A2 = uuidN(0xa2), N1 = uuidN(0xe1), N2 = uuidN(0xe2), D = uuidN(0xd1);

/** `ouvertes` : article → identifiant de sa négociation ouverte EN BASE au moment du geste. */
function monter(ouvertes = {}) {
  const journal = [];
  const ouvrirConnexion = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
      if (/from public\.decisions_hausses/.test(sql)) return { rows: ouvertes[valeurs[0]] ? [{ id: ouvertes[valeurs[0]] }] : [] };
      if (/"accepter_hausses"/.test(sql)) return { rows: [{ valeur: { decision_ids: [D], nb: 1 } }] };
      if (/"decider_hausse"/.test(sql)) return { rows: [{ valeur: D }] };
      return { rows: [] };
    },
    liberer() {},
  });
  const service = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion, estCompteAutorise: async () => true, journal: () => {} });
  const appels = () => journal.filter((j) => /"(decider_hausse|accepter_hausses)"/.test(j.sql));
  return { executer: (demande, voie = 'navigateur') => service.executer({ voie, email: 'lea@exemple.fr' }, demande), journal, appels };
}
const accepter = (extra = {}) => ({ action: 'decider_hausse', article_fournisseur_id: A1, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 112, ...extra });
const lot = (...articles) => ({ action: 'accepter_hausses', hausses: articles.map((a) => ({ date_prix_dernier: '2026-11-20', prix_dernier: 112, ...a })) });
const refus = async (p) => { try { await p; } catch (e) { return e; } assert.fail('un refus était attendu'); return null; };

describe('29 : accepter une hausse quand une négociation a été ouverte depuis l’affichage', () => {
  for (const voie of ['navigateur', 'assistant', 'assistant_claude']) {
    test(`29a (${voie}) : négociation ouverte que la personne n’a pas vue : refus 409 clair, rien n’est écrit`, async () => {
      const p = monter({ [A1]: N1 });
      const e = await refus(p.executer(accepter(), voie));
      assert.deepEqual([e.statut, e.code], [409, 'negociation_ouverte']);
      assert.match(e.message, /négociation a été ouverte/);
      assert.equal(p.appels().length, 0);
      assert.ok(p.journal.some((j) => j.sql === 'rollback'));
    });
  }
  test('29b : la négociation VUE (« Clore au prix ») : acceptée comme avant ; le verrou de l’article est pris AVANT la lecture, puis la fonction', async () => {
    const p = monter({ [A1]: N1 });
    assert.equal((await p.executer(accepter({ negociation_vue: N1.toUpperCase() }))).ok, true);
    const rang = (motif) => p.journal.findIndex((j) => motif.test(j.sql));
    assert.ok(rang(/pg_advisory_xact_lock/) >= 0 && rang(/pg_advisory_xact_lock/) < rang(/from public\.decisions_hausses/));
    assert.ok(rang(/from public\.decisions_hausses/) < rang(/"decider_hausse"/));
  });
  test('29c : une AUTRE négociation que celle vue : refus ; aucune négociation ouverte : acceptée', async () => {
    assert.equal((await refus(monter({ [A1]: N2 }).executer(accepter({ negociation_vue: N1 })))).code, 'negociation_ouverte');
    assert.equal((await monter().executer(accepter())).ok, true);
    assert.equal((await monter().executer(accepter({ negociation_vue: N1 }))).ok, true);
  });
  test('29d : « À négocier » n’est pas concerné', async () => {
    const p = monter({ [A1]: N1 });
    assert.equal((await p.executer(accepter({ decision: 'a_negocier' }))).ok, true);
    assert.ok(!p.journal.some((j) => /pg_advisory_xact_lock/.test(j.sql)));
  });
  test('29e : lot : un seul article négocié sans que la personne l’ait vu refuse TOUT le lot et le nomme ; vu : le lot passe et la base reçoit ses trois clés, sans negociation_vue', async () => {
    const p = monter({ [A2]: N2 });
    const e = await refus(p.executer(lot({ article_fournisseur_id: A1 }, { article_fournisseur_id: A2 })));
    assert.deepEqual([e.statut, e.code, e.details], [409, 'negociation_ouverte', { article_fournisseur_id: A2 }]);
    assert.equal(p.appels().length, 0);
    const q = monter({ [A2]: N2 });
    assert.equal((await q.executer(lot({ article_fournisseur_id: A2, negociation_vue: N2 }, { article_fournisseur_id: A1 }))).ok, true);
    assert.deepEqual(JSON.parse(q.appels()[0].valeurs[0]).map((h) => Object.keys(h).sort()), [['article_fournisseur_id', 'date_prix_vu', 'prix_vu'], ['article_fournisseur_id', 'date_prix_vu', 'prix_vu']]);
    // Les verrous dans l'ordre des identifiants (le même que la fonction de la base : pas d'étreinte mortelle).
    assert.deepEqual(q.journal.filter((j) => /pg_advisory_xact_lock/.test(j.sql)).map((j) => j.valeurs[0]), [A1, A2]);
  });
  test('29f : une negociation_vue mal formée est refusée avant la base', async () => {
    const p = monter();
    assert.equal((await refus(p.executer(accepter({ negociation_vue: 'x' })))).code, 'demande_invalide');
    assert.equal((await refus(p.executer(lot({ article_fournisseur_id: A1, negociation_vue: 12 })))).code, 'demande_invalide');
    assert.equal((await refus(p.executer(lot({ article_fournisseur_id: A1, autre: 'x' })))).code, 'demande_invalide');
    assert.equal(p.journal.length, 0);
  });
  test('29g écran : « Accepter » envoie la négociation affichée (celle de la carte, sinon celle de la décision), et rien sans négociation', () => {
    const h = { article_fournisseur_id: A1, date_dernier: '2026-11-20', prix_dernier: 112 };
    assert.equal(corpsDecision({ ...h, decision: 'a_negocier', decision_id: N1 }, 'acceptee').negociation_vue, N1);
    assert.equal(corpsDecision({ ...h, decision: null }, 'acceptee', { decision_id: N2 }).negociation_vue, N2);
    assert.equal('negociation_vue' in corpsDecision({ ...h, decision: 'acceptee', decision_id: D }, 'acceptee'), false);
    assert.equal('negociation_vue' in corpsDecision({ ...h, decision: 'a_negocier', decision_id: N1 }, 'a_negocier'), false);
  });
});
