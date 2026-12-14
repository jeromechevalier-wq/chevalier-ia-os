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

test('S3 un article interne de plusieurs articles (validés et suggérés) est un parent ; le « Sans équivalent » reste une ligne simple', () => {
  assert.deepEqual([...groupesDe(liste).keys()], ['r1']);
  const g = groupesDe(liste).get('r1');
  assert.deepEqual([g.nb, g.nbValides, g.nbSuggeres], [3, 2, 1]);
  assert.deepEqual([g.prixMin, g.prixMax], [90, 120]); // la suggestion (90 €) compte dans les prix
  assert.deepEqual(arbre({ critere: 'designation', sens: 'asc' }).map(resume), ['r1(a2,a1,a3)', 'a4']); // la suggestion (a3) vient APRÈS les articles validés
  assert.deepEqual([...moinsChersDe(g)], ['a3']);
  assert.equal(g.moinsCherSuggere, true); // le moins cher n'est qu'une suggestion : « à valider » sur la ligne parent
});
test('le premier niveau se trie sur la valeur du groupe, les enfants entre eux', () => {
  assert.deepEqual(arbre({ critere: 'prix', sens: 'desc' }).map(resume), ['r1(a2,a1,a3)', 'a4']);
  assert.deepEqual(arbre({ critere: 'prix', sens: 'asc' }).map(resume), ['a4', 'r1(a1,a2,a3)']);
});
test('un groupe passe par un seul de ses articles et garde ses totaux entiers', () => {
  const [n] = arbre({ critere: 'designation', sens: 'asc' }, filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'acier' }));
  assert.equal(resume(n), 'r1(a2,a1,a3)'); // le groupe entier, suggestion comprise
  assert.deepEqual([...n.horsFiltre].sort(), ['a1', 'a3']);
  assert.deepEqual([...idsDansLeFiltre([n])], ['a2']); // l'export ne prend pas la ligne grisée
  assert.equal(n.groupe.nb, 3);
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

// ----- suggestions de l'IA dans l'arbre (brief du 14/12/2026) : un article interne PROPOSÉ (aucun article validé) est un parent.
const propose = (() => {
  const arts = [art('s1', 'Planche sapin 27', 'Un'), art('s2', 'Planche 27x200', 'Deux'), art('s3', 'Planche brute', 'Trois'), art('s4', 'Vis', 'Un'), art('s5', 'Clou', 'Deux')];
  const st = new Map([['s1', { dernierPrix: 100, nbLignes: 1 }], ['s2', { dernierPrix: 110, nbLignes: 1 }], ['s3', { dernierPrix: 90, nbLignes: 1 }], ['s4', { dernierPrix: 5, nbLignes: 1 }], ['s5', { dernierPrix: 6, nbLignes: 1 }]]);
  // r9 : proposé (3 suggestions, aucune validée) ; r8 : 2 suggestions vers un nom vide ; s5 : une suggestion seule d'un côté (l'autre rapprochement n'est pas dans la liste).
  const l = construireListe(arts, [lien('s1', 'r9', false), lien('s2', 'r9', false), lien('s3', 'r9', false), lien('s4', 'r8', false), lien('s5', 'r8', false)],
    [{ id: 'r9', nom: 'Planche sapin 27' }, { id: 'r8', nom: '' }], st);
  return l;
})();
const arbreP = (passants = propose, tri = { critere: 'designation', sens: 'asc' }) => construireArbre({ liste: propose, passants, tri, statuts: null });

test('S1 un article interne proposé de plusieurs suggestions est UNE ligne parent (jamais une ligne à plat par article)', () => {
  const noeuds = arbreP();
  assert.deepEqual(noeuds.map((n) => n.type), ['groupe', 'groupe']);
  const g = groupesDe(propose).get('r9');
  assert.deepEqual([g.nb, g.nbValides, g.nbSuggeres], [3, 0, 3]);
  assert.equal(texteFournisseursGroupe(g), '3 fournisseurs');
});
test('S2 le moins cher d’un article interne proposé est une suggestion ; l’écart compte la suggestion', () => {
  const g = groupesDe(propose).get('r9');
  assert.deepEqual([...moinsChersDe(g)], ['s3']);
  assert.deepEqual([g.prixMin, g.prixMax], [90, 110]);
});
test('S4 le filtre « Suggestions IA à valider » montre les parents, pas les articles à plat', () => {
  const passants = filtrerArticles(propose, { ...CRITERES_ARTICLES_VIDES, etats: ['suggere'] });
  assert.equal(passants.length, 5); // le compteur « suggestions IA » compte les articles fournisseurs : inchangé
  assert.equal(arbreP(passants).length, 2);
});
test('S7 le nom proposé vide reste vide dans l’arbre (l’écran écrit « – ⓘ »), le tri ne plante pas', () => {
  const g = groupesDe(propose).get('r8');
  assert.equal(g.nom, '');
  assert.equal(arbreP(undefined, { critere: 'designation', sens: 'desc' }).length, 2);
});
test('S8 la recherche trouve un groupe proposé par UN de ses articles et le garde entier', () => {
  const [n] = arbreP(filtrerArticles(propose, { ...CRITERES_ARTICLES_VIDES, recherche: 'brute' }));
  assert.equal(n.enfants.length, 3);
  assert.deepEqual([...n.horsFiltre].sort(), ['s1', 's2']);
  assert.equal(ouvertDOffice(n, { ...CRITERES_ARTICLES_VIDES, recherche: 'brute' }), true);
});

test('I2 vue « Rapprochés » (valideSeul) : prix, acheté, nombre et fournisseurs ne comptent que les articles VALIDÉS, la suggestion reste dessous', () => {
  const g = groupesDe(liste, { valideSeul: true }).get('r1');
  assert.deepEqual([g.prixMin, g.prixMax], [100, 120]); // sans la suggestion à 90 €
  assert.equal(g.nb, 2);
  assert.deepEqual(g.fournisseursAffiches.sort(), ['Deux', 'Un']);
  assert.equal(g.articles.length, 3); // la suggestion est toujours un enfant du groupe
  assert.equal(g.moinsCherSuggere, false);
  const [n] = construireArbre({ liste, passants: liste.filter((x) => x.etat === 'valide'), associations: [{ referenceId: 'r1' }], tri: { critere: 'designation', sens: 'asc' }, statuts: null });
  assert.equal(n.groupe.valideSeul, true);
  assert.equal(n.enfants.length, 3);
  // Un article interne qui n'a AUCUN article validé n'existe pas dans cette vue.
  assert.equal(groupesDe(propose, { valideSeul: true }).size, 0);
});
test('I1 « le moins cher » est une suggestion seulement quand elle est la moins chère du groupe entier', () => {
  assert.equal(groupesDe(liste).get('r1').moinsCherSuggere, true);
  assert.equal(groupesDe(propose).get('r9').moinsCherSuggere, true);
  const l2 = construireListe([art('a1', 'Fer', 'Un'), art('a2', 'Acier', 'Deux'), art('a3', 'Cher', 'Trois')], [lien('a1', 'r1'), lien('a2', 'r1'), lien('a3', 'r1', false)], [{ id: 'r1', nom: 'Fer' }],
    new Map([['a1', { dernierPrix: 100, nbLignes: 1 }], ['a2', { dernierPrix: 120, nbLignes: 1 }], ['a3', { dernierPrix: 150, nbLignes: 1 }]]));
  assert.equal(groupesDe(l2).get('r1').moinsCherSuggere, false);
});
