// Migration 229 (26/12/2026) : seuls les vrais achats donnent un prix. La preuve en base vit dans outils/base/tests/229_prix_vrais_achats.sql ; ici, ce qui tourne sans base.
// Données INVENTÉES.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { MOTIF_ECO } from '../functions/src/base/lecture-factures/eco-contribution.js';
import { lireAVerifier, marquerArticles, marquerHausses } from '../js/modules/achatscommun/a-verifier.js';
import { idsDeLaVue } from '../js/modules/tableauachats/vues-hausses.js';

const sql = readFileSync(new URL('../outils/base/migrations/229_prix_vrais_achats.sql', import.meta.url), 'utf8');
const info = { article_fournisseur_id: 'a1', libelle_avant: 'Camion benne', libelle_dernier: 'Remise en état', facture_avant_id: 'f1', facture_dernier_id: 'f2' };

test('229-4 la règle en base reprend le motif éco-contribution des cadres, à l’identique', () => {
  assert.ok(sql.includes(`!~* '${MOTIF_ECO}'`));
});

test('229-4 chaque lecteur de lignes à prix passe par la seule fonction ligne_est_un_prix', () => {
  // v_td_prix_lignes, carnets_achats_article, negociation_achats_article, v_lignes_prix_reference, avoirs envisageables.
  assert.equal(sql.match(/quantite > 0 (AND|and) [a-z0-9]+\.montant_ht > 0 (AND|and) public\.ligne_est_un_prix/g).length, 4);
  assert.match(sql, /and public\.ligne_est_un_prix\(l0\.designation\) +-- 229/);
});

test('229-6 une hausse à vérifier n’est ni « en hausse » ni « à décider », sans pourcentage', () => {
  const carte = new Map([['a1', info]]);
  const [h1, h2] = marquerHausses([{ article_fournisseur_id: 'a1', en_hausse: true, a_traiter: true }, { article_fournisseur_id: 'a2', en_hausse: true, a_traiter: true }], carte);
  assert.deepEqual([h1.en_hausse, h1.a_traiter, h1.a_verifier.etait_a_traiter], [false, false, true]);
  assert.deepEqual([h2.en_hausse, h2.a_traiter, h2.a_verifier], [true, true, undefined]);
  const [a] = marquerArticles([{ article_fournisseur_id: 'a1', variation_pct: 3300, en_hausse: true }], carte);
  assert.deepEqual([a.variation_pct, a.en_hausse], [null, false]);
  // La liste « Prix en hausse » la montre encore.
  assert.deepEqual([...idsDeLaVue('a-traiter', ['a1', 'a2', 'a3'], { aTraiter: new Set(['a2']), hausses: [h1, h2], negociations: [] })].sort(), ['a1', 'a2']);
});

test('229 sans la vue (migration pas installée) : rien ne change', async () => {
  const carte = await lireAVerifier(async () => { throw Object.assign(new Error('x'), { code: 'relation_inconnue' }); });
  assert.equal(carte.size, 0);
  const hausses = [{ article_fournisseur_id: 'a1', en_hausse: true }];
  assert.equal(marquerHausses(hausses, carte), hausses);
});
