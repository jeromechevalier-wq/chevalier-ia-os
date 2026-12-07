// Chantier « Négociations », PR 1 (06/12/2026) : la liste des fournisseurs filtrée « Négociations en cours », la colonne « En négociation », l'entrée de menu. Règles pures (sans navigateur).
// Un nom de test commence par le numéro du critère du brief (N7, N8, N10, N30…). Fournisseurs inventés.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CRITERES_FOURNISSEURS_VIDES, CRITERES_TRI_FOURNISSEURS, colonneFiltreeFournisseur, filtrerFournisseurs, lireAdresseFournisseurs, negociationsParFournisseur,
  nombreFiltresFournisseurs, pastillesFournisseurs, retirerCritereFournisseur, ROUTE_NEGOCIATIONS, trierFournisseurs,
} from '../js/modules/achatsfournisseurs/logique.js';
import { ENTETES_FOURNISSEURS, fournisseursCsv } from '../js/modules/achatsfournisseurs/csv.js';
import { lireTotauxNegociations } from '../js/modules/achatscommun/negociations-donnees.js';
import { entreesAllumees } from '../js/os/postes-coque.js';
import { blocsDuMenu } from '../js/os/registre.js';

const f = (id) => ({ cle: id, fournisseurId: id, nom: `Fournisseur de test ${id}`, siren: null, ibans: [], etat: null, nbFactures: null });
const liste = [f('a'), f('b'), f('c')];
const nombres = new Map([['a', 1], ['b', 2], ['c', 0]]);
const valeur = (x) => nombres.get(x.fournisseurId);
const avec = { ...CRITERES_FOURNISSEURS_VIDES, negociation: true };
const ids = (l) => l.map((x) => x.cle);

describe('N2 N3 filtre « Négociations en cours »', () => {
  test('N2 seuls les fournisseurs qui ont au moins un article en négociation restent ; en lecture : aucun pour l’instant ; en échec : la liste complète', () => {
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, valeur)), ['a', 'b']);
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, () => null, 'attente')), []);
    assert.deepEqual(ids(filtrerFournisseurs(liste, avec, undefined, () => null, 'echec')), ['a', 'b', 'c']);
    assert.deepEqual(ids(filtrerFournisseurs(liste, CRITERES_FOURNISSEURS_VIDES, undefined, valeur)), ['a', 'b', 'c']);
  });
  test('N3 le critère se compte, colore l’entonnoir, a sa pastille et se retire', () => {
    assert.equal(nombreFiltresFournisseurs(avec), 1);
    assert.equal(colonneFiltreeFournisseur(avec, 'negociation'), true);
    const [p] = pastillesFournisseurs(avec);
    assert.equal(p.libelle, 'En négociation : en cours');
    assert.equal(retirerCritereFournisseur(avec, p).negociation, false);
  });
  test('N6 tri décroissant d’abord ; sans article ou nombre inconnu en dernier, dans les deux sens ; critère hors du menu « Trier par »', () => {
    const tri = (sens) => ids(trierFournisseurs(liste, { critere: 'negociation', sens }, undefined, undefined, valeur));
    assert.deepEqual(tri('desc'), ['b', 'a', 'c']);
    assert.deepEqual(tri('asc'), ['a', 'b', 'c']);
    const c = CRITERES_TRI_FOURNISSEURS.find((x) => x.id === 'negociation');
    assert.deepEqual([c.sens, c.menu], ['desc', false]);
  });
});

describe('N30 nombre et silence par fournisseur', () => {
  test('N30 le nombre vient de la ligne des totaux, le silence le plus long de ses négociations ouvertes ; lecture manquante : le nombre reste, rien n’est calculé', () => {
    const maintenant = new Date('2026-12-07T12:00:00Z');
    const totaux = new Map([['a', { nb_a_negocier: 2 }], ['b', { nb_a_negocier: 1 }], ['c', { nb_a_negocier: 0 }]]);
    const l = (id, f, depuis) => ({ decision_id: id, fournisseur_id: f, etat: 'a_negocier', depuis });
    const lignes = [l('1', 'a', '2026-10-31'), l('2', 'a', '2026-12-01'), l('3', 'b', '2026-12-04')];
    const r = negociationsParFournisseur(totaux, lignes, [], maintenant);
    assert.deepEqual([...r].map(([id, x]) => [id, x.nombre, x.inactivite.jours, x.inactivite.aRelancer]), [['a', 2, 37, true], ['b', 1, 3, false]]);
    for (const [li, jo] of [[null, []], [lignes, null], [lignes.slice(1), []]]) assert.equal(negociationsParFournisseur(totaux, li, jo, maintenant).get('a').inactivite, null);
  });
});

describe('N10 export', () => {
  const lignesCsv = (neg) => fournisseursCsv(liste, null, null, neg).split('\r\n').filter(Boolean);
  test('N10 une colonne « Articles en négociation » à la fin, les mêmes nombres qu’à l’écran ; vide sans article', () => {
    assert.equal(ENTETES_FOURNISSEURS.at(-2), 'Articles en négociation');
    const l = lignesCsv({ lues: true, valeurDe: valeur });
    assert.deepEqual(l.slice(1).map((x) => x.split(';').at(-2)), ['1', '2', '']);
  });
  test('N10 nombre non lu : colonne vide et « Remarque » le dit', () => {
    const l = lignesCsv({ lues: false });
    assert.ok(l.slice(1).every((x) => x.endsWith(';;') && x.includes('Articles en négociation : pas disponible pour l’instant')));
  });
});

describe('N8 adresses', () => {
  test('N8 `negociations` n’est jamais un identifiant de fournisseur ; la fiche garde sa place ; une adresse en trop est refusée', () => {
    assert.deepEqual(lireAdresseFournisseurs(['liste']), { valide: true, negociation: false, fiche: null });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'f1']), { valide: true, negociation: false, fiche: 'f1' });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'negociations']), { valide: true, negociation: true, fiche: null });
    assert.deepEqual(lireAdresseFournisseurs(['liste', 'negociations', 'f1']), { valide: true, negociation: true, fiche: 'f1' });
    assert.equal(lireAdresseFournisseurs(['liste', 'f1', 'x']).valide, false);
    assert.equal(lireAdresseFournisseurs(['liste', 'negociations', 'f1', 'x']).valide, false);
    assert.equal(lireAdresseFournisseurs([]).valide, false);
  });
});

describe('N7 menu allumé', () => {
  const entrees = blocsDuMenu(['achatsfactures', 'achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'tableauachats'])[0].sections.flat().filter((e) => e.chemin);
  const allumees = (route) => entreesAllumees(route, entrees).map((oui, i) => (oui ? entrees[i].libelle : null)).filter(Boolean);
  test('N7 une seule entrée allumée sur chaque adresse', () => {
    assert.deepEqual(allumees(ROUTE_NEGOCIATIONS), ['Négociations']);
    assert.deepEqual(allumees(`${ROUTE_NEGOCIATIONS}/f1`), ['Négociations']);
    assert.deepEqual(allumees('achatsfournisseurs/liste'), ['Fournisseurs']);
    assert.deepEqual(allumees('achatsfactures/fournisseur/f1'), ['Fournisseurs']);
    assert.deepEqual(allumees('tableauachats/negociations'), ['Négociations (ancien écran)']);
    assert.deepEqual(allumees('tableauachats/negociations/decision/d1'), ['Négociations (ancien écran)']);
  });
});

describe('N5 vue absente ou refusée', () => {
  const client = (totaux) => ({ lire: async () => { if (totaux instanceof Error) throw totaux; return { lignes: totaux }; } });
  test('N5 sans ligne « total » (vue absente ou refusée) la colonne passe par l’échec, jamais « aucun article » ; avec elle et zéro négociation, la ligne « total » est là', async () => {
    for (const codeServeur of ['relation_inconnue', 'lecture_refusee']) assert.equal((await lireTotauxNegociations(client(Object.assign(new Error('x'), { codeServeur })))).espace, null);
    assert.notEqual((await lireTotauxNegociations(client([{ fournisseur_id: null, total: true, nb_a_negocier: 0 }]))).espace, null);
    // donnees.js ne se charge pas sous Node (accès à la base) : la ligne est vérifiée dans le source, le comportement dans le navigateur (N5-vue-absente).
    assert.match(readFileSync(new URL('../js/modules/achatsfournisseurs/donnees.js', import.meta.url), 'utf8'), /if \(totaux\.espace === null\) return null;/);
  });
});
