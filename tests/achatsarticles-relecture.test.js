// Module Articles, A45 (29/11/2026) : l'écran se met à jour après un rapprochement, même si la lecture rend encore l'état d'avant (même méthode que l'écran Examiner, A30).
// Logique pure (js/modules/achatsarticles/relecture.js) : ce que chaque écriture confirmée change, et la relecture jusqu'à 3 fois. Un test par point, le nom commence par A45-1.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { construireListe, statistiquesLignes, texteCompteur } from '../js/modules/achatsarticles/logique.js';
import { DELAIS_RELECTURE_MS, ecritRepris, ecritsEnchaines, ecritSortis, ecritValides, relireJusquaVoir } from '../js/modules/achatsarticles/relecture.js';

const T0 = '2026-03-01T10:00:00Z';
const avant = () => ({
  articles: [
    { id: 'a1', fournisseur_id: 'f1', designation: 'Seuil alu 90', unite: 'u', fournisseurs: { nom: 'Bois du Sud' } },
    { id: 'a2', fournisseur_id: 'f2', designation: 'Seuil aluminium 90 cm', unite: 'u', fournisseurs: { nom: 'Fer et Fils' } },
    { id: 'a3', fournisseur_id: 'f1', designation: 'Colle', unite: 'u', fournisseurs: { nom: 'Bois du Sud' } },
  ],
  references: [{ id: 'r9', nom: 'Colle', unite_reference: 'u', actif: true }],
  rapprochements: [],
  lignes: [],
  refusees: [{ article_fournisseur_id: 'a3', refuse_par: 'Essai', refuse_le: T0, article_reference_id: 'r9', coefficient: 2 }],
  refuseesIndisponibles: false,
  tronque: false,
});
const etats = (d) => Object.fromEntries(construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), d.refusees).map((x) => [x.article.id, x.etat]));
const compteur = (d) => texteCompteur(construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), d.refusees));
const RAPPROCHEMENT = ecritValides([{ id: 'a1', referenceId: 'r1', coefficient: 1 }, { id: 'a2', referenceId: 'r1', coefficient: 0.5 }], { id: 'r1', nom: 'Seuil alu', unite_reference: 'u' });

describe('A45-1 l’écran montre l’état confirmé après un rapprochement', () => {
  test('A45-1 corriger : les 2 articles passent « validé » dans le même article interne (créé), les compteurs suivent', () => {
    const d = avant();
    assert.equal(RAPPROCHEMENT.attendu(d), false);
    const c = RAPPROCHEMENT.corriger(d);
    assert.equal(RAPPROCHEMENT.attendu(c), true);
    assert.deepEqual(etats(c), { a1: 'valide', a2: 'valide', a3: 'refusee' });
    assert.ok(c.references.some((r) => r.id === 'r1' && r.nom === 'Seuil alu'));
    assert.notEqual(compteur(c), compteur(d));
    assert.match(compteur(c), /2 rapprochés/);
    assert.deepEqual(etats(d), { a1: 'a_rapprocher', a2: 'a_rapprocher', a3: 'refusee' }, 'les données lues ne sont jamais modifiées sur place');
  });

  test('A45-1 relecture : la lecture rend 2 fois l’état d’avant, puis le bon : 3 lectures, l’état lu est gardé', async () => {
    const lectures = [avant(), avant(), RAPPROCHEMENT.corriger(avant())];
    let n = 0;
    const attentes = [];
    const d = await relireJusquaVoir(async () => lectures[Math.min(n++, lectures.length - 1)], RAPPROCHEMENT, { attendre: async (ms) => { attentes.push(ms); } });
    assert.equal(n, 3);
    assert.deepEqual(attentes, DELAIS_RELECTURE_MS.slice(0, 2));
    assert.deepEqual(etats(d), { a1: 'valide', a2: 'valide', a3: 'refusee' });
  });

  test('A45-1 relecture : la lecture ne montre jamais l’écriture : 1 + 3 lectures (300, 700, 1500 ms), puis l’état confirmé (jamais l’ancien)', async () => {
    let n = 0;
    const attentes = [];
    const d = await relireJusquaVoir(async () => { n += 1; return avant(); }, RAPPROCHEMENT, { attendre: async (ms) => { attentes.push(ms); } });
    assert.equal(n, 4);
    assert.deepEqual(attentes, [300, 700, 1500]);
    assert.deepEqual(etats(d), { a1: 'valide', a2: 'valide', a3: 'refusee' });
  });

  test('A45-1 relecture : la lecture montre déjà l’écriture : une seule lecture ; sans écriture : une lecture simple', async () => {
    let n = 0;
    await relireJusquaVoir(async () => { n += 1; return RAPPROCHEMENT.corriger(avant()); }, RAPPROCHEMENT, { attendre: async () => { throw new Error('pas d’attente'); } });
    assert.equal(n, 1);
    n = 0;
    const d = await relireJusquaVoir(async () => { n += 1; return avant(); }, null);
    assert.equal(n, 1);
    assert.deepEqual(etats(d), etats(avant()));
  });

  test('A45-1 relecture : écran quitté (ou lecture plus récente lancée) : on s’arrête, rien n’est rendu ; une erreur de lecture remonte', async () => {
    let vivant = true;
    const d = await relireJusquaVoir(async () => avant(), RAPPROCHEMENT, { encore: () => vivant, attendre: async () => { vivant = false; } });
    assert.equal(d, null);
    await assert.rejects(relireJusquaVoir(async () => { throw Object.assign(new Error('panne'), { code: 'reseau' }); }, RAPPROCHEMENT), /panne/);
  });

  test('A45-1 renommage : attendu tant que le nouveau nom ne se lit pas (casse et espaces ignorés)', () => {
    const d = RAPPROCHEMENT.corriger(avant());
    const e = ecritValides([{ id: 'a1', referenceId: 'r1', coefficient: 1 }], { id: 'r1', nom: 'Seuil  ALU' });
    assert.equal(e.attendu(d), true);
    const e2 = ecritValides([], { id: 'r1', nom: 'Seuil alu 90' });
    assert.equal(e2.attendu(d), false);
    assert.equal(e2.corriger(d).references.find((r) => r.id === 'r1').nom, 'Seuil alu 90');
  });

  test('A45-1 un coefficient corrigé : attendu seulement quand le nouveau coefficient se lit', () => {
    const d = RAPPROCHEMENT.corriger(avant());
    const e = ecritValides([{ id: 'a2', referenceId: 'r1', coefficient: 2 }]);
    assert.equal(e.attendu(d), false);
    const c = e.corriger(d);
    assert.equal(e.attendu(c), true);
    assert.equal(c.rapprochements.filter((r) => r.article_fournisseur_id === 'a2').length, 1);
  });
});

describe('A45-1 Refuser, Reprendre, dissocier : même défaut, même correction', () => {
  test('A45-1 sortie : un lien dissocié redevient libre, une suggestion refusée passe « Refusé » (avec son article interne, pour la reprendre)', () => {
    const d = { ...RAPPROCHEMENT.corriger(avant()) };
    d.rapprochements = [...d.rapprochements.filter((r) => r.article_fournisseur_id !== 'a2'), { article_fournisseur_id: 'a2', article_reference_id: 'r1', coefficient: 0.5, valide_le: null, valide_par: null, suggere_par_ia: true }];
    const e = ecritSortis([{ id: 'a1', action: 'dissocier', referenceId: 'r1', coefficient: 1 }, { id: 'a2', action: 'refuser', referenceId: 'r1', coefficient: 0.5 }]);
    assert.equal(e.attendu(d), false);
    const c = e.corriger(d);
    assert.equal(e.attendu(c), true);
    assert.deepEqual(etats(c), { a1: 'a_rapprocher', a2: 'refusee', a3: 'refusee' });
    assert.deepEqual(c.refusees.find((s) => s.article_fournisseur_id === 'a2'), { article_fournisseur_id: 'a2', refuse_par: null, refuse_le: c.refusees.find((s) => s.article_fournisseur_id === 'a2').refuse_le, article_reference_id: 'r1', coefficient: 0.5 });
  });

  test('A45-1 sortie : table des refus illisible : aucun refus inventé, seul le rapprochement disparu est attendu', () => {
    const d = { ...RAPPROCHEMENT.corriger(avant()), refusees: [], refuseesIndisponibles: true };
    const e = ecritSortis([{ id: 'a1', action: 'refuser', referenceId: 'r1', coefficient: 1 }]);
    const c = e.corriger(d);
    assert.equal(c.refusees.length, 0);
    assert.equal(e.attendu(c), true);
  });

  test('A45-1 Reprendre : la suggestion revient (même article interne, même coefficient), le refus disparaît', () => {
    const d = avant();
    const e = ecritRepris(d.refusees);
    assert.equal(e.attendu(d), false);
    const c = e.corriger(d);
    assert.equal(e.attendu(c), true);
    assert.equal(c.refusees.length, 0);
    assert.deepEqual(c.rapprochements, [{ article_fournisseur_id: 'a3', article_reference_id: 'r9', coefficient: 2, valide_le: null, valide_par: null, suggere_par_ia: true }]);
  });

  test('A45-1 un même geste valide PUIS fait sortir : les deux écritures sont attendues et appliquées dans l’ordre', () => {
    const d = { ...avant(), rapprochements: [{ article_fournisseur_id: 'a3', article_reference_id: 'r9', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false }], refusees: [] };
    const e = ecritsEnchaines(ecritValides([{ id: 'a1', referenceId: 'r9', coefficient: 1 }]), null, ecritSortis([{ id: 'a3', action: 'dissocier' }]));
    const c = e.corriger(d);
    assert.equal(e.attendu(c), true);
    assert.deepEqual(etats(c), { a1: 'valide', a2: 'a_rapprocher', a3: 'a_rapprocher' });
    assert.equal(ecritsEnchaines(null, null), null);
  });
});
