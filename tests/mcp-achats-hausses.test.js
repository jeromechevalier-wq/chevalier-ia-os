// 043 (idée 13, proposition A) : les hausses de prix par l'assistant. lister_hausses_achat lit v_hausses_etat (calculée par la base) et le nom des articles ;
// decider_hausse_achat passe par le service des Achats (la même porte que l'écran), avec la date et le prix VUS. Sans la vue (043 pas installée) : aucune erreur.
// Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { lister_hausses_achat, decider_hausse_achat, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { COLONNES_HAUSSES, MESSAGE_HAUSSES_ABSENTES } from '../functions/src/base/assistant-achats.js';
import { service, fausseBase, donneesDeBase, EMAIL, id, FO1 } from './_achats-essai.js';

const A1 = id(601), A2 = id(602), A3 = id(603), DEC = id(701);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const ligne = (article, x) => ({ article_fournisseur_id: article, nb_dates: 2, date_premier: '2026-01-10', date_dernier: '2026-11-20', prix_premier: 20, prix_dernier: 26, variation_pct: 0.3,
  article_reference_id: null, coefficient: null, en_hausse: true, a_traiter: true, decision_id: null, decision: null, prix_decision: null, date_prix_decision: null,
  reference_decision: null, coefficient_decision: null, decide_par: null, decide_le: null, ...x });
function avecHausses(etat) {
  const d = donneesDeBase();
  d.v_hausses_etat = etat;
  d.articles_fournisseur = [{ id: A1, designation: 'Rail 3 m', reference: 'R3', unite: 'u', fournisseur_id: FO1 }, { id: A2, designation: 'Vis', reference: 'V5', unite: 'boîte', fournisseur_id: FO1 }];
  return fausseBase({ donnees: d, colonnesEnPlus: { v_hausses_etat: [...COLONNES_HAUSSES, 'en_hausse'], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'] } });
}

describe('043 : les hausses de prix par l’assistant', () => {
  test('H-M1 lister : les articles à traiter par défaut, avec fournisseur, désignation, prix et dates ; « À négocier » seulement si la décision est en cours', async () => {
    const base = avecHausses([ligne(A1, {}), ligne(A2, { a_traiter: false, decision: 'a_negocier', prix_decision: 26, date_prix_decision: '2026-11-20', decide_par: 'bruno@exemple.test' }), ligne(A3, { en_hausse: false, a_traiter: false })]);
    const { s } = service({ base });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.deepEqual(r.hausses.map((h) => h.articleFournisseurId), [A1]);
    const h = r.hausses[0];
    assert.equal(h.designation, 'Rail 3 m');
    assert.equal(h.fournisseur !== null, true);
    assert.deepEqual([h.dateDernier, h.prixDernier, h.prixPremier, h.variationPct, h.aTraiter, h.decision], ['2026-11-20', 26, 20, 0.3, true, null]);
    const n = await lister_hausses_achat.executer(contexte(s, { filtre: 'a_negocier' }));
    assert.deepEqual(n.hausses.map((x) => [x.articleFournisseurId, x.decision, x.decidePar]), [[A2, 'a_negocier', 'bruno@exemple.test']]);
    const toutes = await lister_hausses_achat.executer(contexte(s, { filtre: 'toutes' }));
    assert.deepEqual(toutes.hausses.map((x) => x.articleFournisseurId).sort(), [A1, A2].sort(), 'jamais un article qui n’est pas en hausse');
    assert.ok(!base.tablesLues().includes('decisions_hausses'), 'la table des décisions n’est jamais lue en direct');
  });

  test('H-M2 lister sans la vue (043 pas installée) : aucune ligne, une phrase, aucune erreur', async () => {
    const { s, base } = service({ base: fausseBase() });
    const r = await lister_hausses_achat.executer(contexte(s, {}));
    assert.deepEqual([r.hausses, r.total, r.message], [[], 0, MESSAGE_HAUSSES_ABSENTES]);
    assert.ok(!base.tablesLues().includes('v_hausses_etat'));
  });

  test('H-M3 décider : une seule fonction de la base, par la porte, qui = la personne, avec la date et le prix VUS ; rend decisionId', async () => {
    const base = avecHausses([ligne(A1, {})]);
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (sql.includes('"decider_hausse"') ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: DEC }] }) : lire(sql, v)) }; };
    const { s } = service({ base });
    const r = await decider_hausse_achat.executer(contexte(s, { articleFournisseurId: A1, decision: 'acceptee', dateDernier: '2026-11-20', prixDernier: 26 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, articleFournisseurId: A1, decision: 'acceptee', decisionId: DEC });
    const appels = base.journal.filter((j) => j.sql.includes('"decider_hausse"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0].valeurs, [A1, 'acceptee', '2026-11-20', 26, EMAIL]);
  });

  test('H-M4 les outils : lecture pour tous les profils de lecture, décision pour les profils d’écriture ; schéma strict (décision fermée, date AAAA-MM-JJ, prix positif)', () => {
    assert.deepEqual(lister_hausses_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(decider_hausse_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(decider_hausse_achat.stricte, true);
    const schema = z.strictObject(decider_hausse_achat.schema);
    const bon = { articleFournisseurId: A1, decision: 'a_negocier', dateDernier: '2026-11-20', prixDernier: 26 };
    assert.equal(schema.safeParse(bon).success, true);
    for (const mauvais of [{ ...bon, decision: 'refusee' }, { ...bon, dateDernier: '20/11/2026' }, { ...bon, prixDernier: 0 }, { ...bon, qui: 'pirate@exemple.test' }, { ...bon, articleFournisseurId: '1 or 1=1' }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    }
    assert.match(decider_hausse_achat.description, /accord/);
    assert.equal(z.strictObject(lister_hausses_achat.schema).safeParse({ filtre: 'toutes', limite: 101 }).success, false);
  });
});
