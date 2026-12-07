// N5 (04/12/2026) : trois petites retouches des pages à vues, sans changement visible.
//  1. filtres « null » : une vue que la base ne sait pas filtrer ne fait jamais lire avec `filtres: null`, et le nombre reste juste ;
//  2. filtreEncorePose (Factures) : même comportement, critères absents ou sans liste de statuts = faux ;
//  3. le nombre « Négociations » du menu n'est lu qu'une fois quand le menu et l'écran le demandent ensemble.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerDonnees, TABLE_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { filtreEncorePose } from '../js/modules/achatsfactures/compteur-menu.js';
import { lireNegociationsPartage, recompterNegociations, GARDE_LECTURE_NEGOCIATIONS, oublierLectureNegociations } from '../js/modules/achatscommun/periode-base.js';

test('N5.1 le nombre des factures à valider se lit avec une liste de filtres (jamais null)', async () => {
  const appels = [];
  const client = { lire: async (table, opts) => { appels.push({ table, ...opts }); return { lignes: [{ id: 'a', statut: 'a_valider', archivee_le: null }, { id: 'b', statut: 'acceptee', archivee_le: null }], tronque: false, message: '' }; }, appeler: async () => ({}) };
  const donnees = creerDonnees({ client, actions: { appelerActionMetier: async () => ({}) } });
  assert.equal(await donnees.compterFacturesAValider(), 2); // la base filtre : le nombre = les lignes lues (comme avant)
  assert.equal(appels[0].table, TABLE_FACTURES);
  assert.ok(Array.isArray(appels[0].filtres));
});

test('N5.2 filtreEncorePose : critères absents, sans liste ou autres statuts = faux ; Statut = À valider seul = vrai', () => {
  assert.equal(filtreEncorePose(undefined), false);
  assert.equal(filtreEncorePose({}), false);
  assert.equal(filtreEncorePose({ statuts: null }), false);
  assert.equal(filtreEncorePose({ statuts: [] }), false);
  assert.equal(filtreEncorePose({ statuts: ['acceptee'] }), false);
  assert.equal(filtreEncorePose({ statuts: ['a_valider', 'acceptee'] }), false);
  assert.equal(filtreEncorePose({ statuts: ['a_valider'] }), true);
});

test('N5.3 le nombre du menu « Négociations » n\'est lu qu\'une fois quand le menu et l\'écran le demandent ensemble (puis après 5 s)', async () => {
  oublierLectureNegociations();
  let lectures = 0;
  const lire = async () => { lectures += 1; return 3; };
  let t = 1000;
  const maintenant = () => t;
  const [a, b] = await Promise.all([lireNegociationsPartage(lire, maintenant), lireNegociationsPartage(lire, maintenant)]);
  assert.equal(lectures, 1);
  assert.deepEqual([a, b], [3, 3]);
  t += 1000;
  assert.equal(await lireNegociationsPartage(lire, maintenant), 3);
  assert.equal(lectures, 1, 'encore la lecture partagée');
  t += GARDE_LECTURE_NEGOCIATIONS;
  await lireNegociationsPartage(lire, maintenant);
  assert.equal(lectures, 2, 'au-delà de 5 s : lecture neuve');
});

test('N5.3 une erreur n\'est jamais gardée ; un recomptage après un geste (sans partage) relit pour de vrai', async () => {
  oublierLectureNegociations();
  await assert.rejects(lireNegociationsPartage(async () => { throw new Error('panne'); }));
  await new Promise((r) => setImmediate(r));
  assert.equal(await lireNegociationsPartage(async () => 7), 7);
  const compter = (n) => ({ compter: async () => n });
  const dits = [];
  await recompterNegociations({ c: compter(5), annoncer: (_c, n) => dits.push(n), fournisseurs: () => {}, partage: true });
  await recompterNegociations({ c: compter(6), annoncer: (_c, n) => dits.push(n), fournisseurs: () => {} });
  await recompterNegociations({ c: compter(9), annoncer: (_c, n) => dits.push(n), fournisseurs: () => {}, partage: true });
  assert.deepEqual(dits, [7, 6, 9]); // 1er : lecture partagée déjà là (7) ; 2e : neuve (6) ; 3e : la 2e a oublié la partagée, relit (9)
});

test('N5.3 l\'écran ne prend la lecture du menu qu\'une fois : un retour sur l\'onglet relit pour de vrai', async () => {
  const { lireNegociationsPourEcran } = await import('../js/modules/achatscommun/periode-base.js');
  oublierLectureNegociations();
  let lectures = 0;
  const lire = async () => ++lectures;
  assert.equal(await lireNegociationsPartage(lire), 1); // le menu lit
  assert.equal(await lireNegociationsPourEcran(lire), 1); // l'écran prend cette lecture : une seule lecture
  assert.equal(await lireNegociationsPourEcran(lire), 2); // retour sur l'onglet : lecture neuve
  assert.equal(await lireNegociationsPartage(lire), 2); // le menu, s'il lit juste après, reprend la lecture neuve
  assert.equal(lectures, 2);
});
