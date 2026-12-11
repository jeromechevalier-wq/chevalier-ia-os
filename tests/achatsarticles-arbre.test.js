// « Tous les articles » à déplier : la logique pure (arbre.js). Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { construireListe, CRITERES_ARTICLES_VIDES, filtrerArticles } from '../js/modules/achatsarticles/logique.js';
import { construireArbre, groupesDe, idsDansLeFiltre, moinsChersDe, ouvertDOffice, surPrixAffiche, texteFournisseursGroupe } from '../js/modules/achatsarticles/arbre.js';

const art = (id, designation, fournisseur) => ({ id, designation, reference: null, unite: 'u', fournisseurs: { nom: fournisseur } });
const lien = (a, r, valide = true) => ({ article_fournisseur_id: a, article_reference_id: r, coefficient: 1, valide_le: valide ? '2026-01-01' : null });
const stats = new Map([['a1', { dernierPrix: 100, nbLignes: 1 }], ['a2', { dernierPrix: 120, nbLignes: 1 }], ['a3', { dernierPrix: 90, nbLignes: 1 }], ['a4', { dernierPrix: 80, nbLignes: 1 }]]);
const liste = construireListe(
  [art('a1', 'Fer HA10', 'Un'), art('a2', 'Acier 10 mm', 'Deux'), art('a3', 'Ciment', 'Un'), art('a4', 'Sable', 'Un')],
  [lien('a1', 'r1'), lien('a2', 'r1'), lien('a3', 'r1', false), lien('a4', 'r2')],
  [{ id: 'r1', nom: 'Fer à béton' }, { id: 'r2', nom: 'Sable fin' }], stats);
const arbre = (tri, passants = liste) => construireArbre({ liste, passants, tri, statuts: null });
const resume = (n) => (n.type === 'groupe' ? `${n.id}(${n.enfants.map((x) => x.article.id)})` : n.id);

test('un article interne d’au moins 2 articles validés ; la suggestion et le « Sans équivalent » restent des lignes simples', () => {
  assert.deepEqual([...groupesDe(liste).keys()], ['r1']);
  assert.deepEqual(arbre({ critere: 'designation', sens: 'asc' }).map(resume), ['a3', 'r1(a2,a1)', 'a4']);
});
test('le premier niveau se trie sur la valeur du groupe, les enfants entre eux', () => {
  assert.deepEqual(arbre({ critere: 'prix', sens: 'desc' }).map(resume), ['r1(a2,a1)', 'a3', 'a4']);
  assert.deepEqual(arbre({ critere: 'prix', sens: 'asc' }).map(resume), ['a4', 'a3', 'r1(a1,a2)']);
});
test('un groupe passe par un seul de ses articles et garde ses totaux entiers', () => {
  const [n] = arbre({ critere: 'designation', sens: 'asc' }, filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'acier' }));
  assert.equal(resume(n), 'r1(a2,a1)'); // le groupe entier
  assert.deepEqual([...n.horsFiltre], ['a1']);
  assert.deepEqual([...idsDansLeFiltre([n])], ['a2']); // l'export ne prend pas la ligne grisée
  assert.equal(n.groupe.nb, 2);
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, recherche: 'acier' }), true);
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, recherche: 'béton' }), false); // trouvé par son propre nom : reste replié
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, fournisseurs: ['Deux'] }), true);
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, poids: ['A'] }), false);
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, statuts: ['en_discussion'] }), true, 'N5 : le filtre d\u2019état de négociation déplie les groupes');
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, aRelancer: true }), true, 'N5 : « À relancer » aussi');
});
test('« N fournisseurs », ou « 1 fournisseur · N articles »', () => {
  assert.equal(texteFournisseursGroupe({ fournisseursAffiches: ['Un', 'Deux'], nb: 2 }), '2 fournisseurs');
  assert.equal(texteFournisseursGroupe({ fournisseursAffiches: ['Un'], nb: 2 }), '1 fournisseur · 2 articles');
});
test('le prix lu, le tri et « le moins cher » : le prix ramené à l’unité de l’article interne', () => {
  const l = construireListe([art('a1', 'Sac', 'Un'), art('a2', 'Palette', 'Deux')], [lien('a1', 'r1'), { ...lien('a2', 'r1'), coefficient: 0.5 }], [{ id: 'r1', nom: 'Chaux' }], stats);
  assert.deepEqual(surPrixAffiche(l).map((x) => x.stats.dernierPrix).sort((a, b) => a - b), [60, 100]); // a2 : 120 facturé, 60 ramené
  const [n] = construireArbre({ liste: l, passants: l, tri: { critere: 'prix', sens: 'asc' }, statuts: null });
  assert.equal(resume(n), 'r1(a2,a1)');
  assert.deepEqual([...moinsChersDe(n.groupe)], ['a2']);
});
