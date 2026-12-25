// Module « Chantier » réuni (L6) : la logique que les écrans partagent, sans navigateur ni serveur. Données inventées.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes } from '../js/os/postes.js';
import { appliquerRoute, posteDeChose, listeARetenir, entreesAllumees } from '../js/os/postes-coque.js';
import { noterModulesMontes } from '../js/os/modules-montes.js';
import { annoncerVisibiliteMenu, surVisibiliteMenu } from '../js/os/menu-conditions.js';
import { GROUPES_MENU, MODULES_DECLARES } from '../js/os/registre.js';
import { avecStatutEnVigueur } from '../js/modules/achatscommun/chantiers-donnees.js';
import { elementsVillage } from '../js/modules/achatscommun/chantiers-logique.js';
import { cheminListeUneLigne } from '../js/modules/achatscommun/recherche-achats.js';
import { adresseChantier } from '../js/modules/tableauachats/une-page-logique.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lienDe = (r) => `#/${r}`;
const ctx = () => ({ entrees: [{ chemin: 'achatschantiers/liste', libelle: 'Chantiers' }], sousEntree: [], accueil: null, lienDe, nomDeModule: () => null });
const entreesChantier = () => GROUPES_MENU.find((g) => g.id === 'chantier').rubriques[0].entrees;

afterEach(() => noterModulesMontes(null));

describe('volet « Rentabilité » (poserVolets)', () => {
  test('MU5 le volet est posé à côté de la fiche, dans le même onglet, sans être un élément qui se ferme', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatschantiers/chantier/c1', ctx());
    const { poste } = appliquerRoute(m, 'rentabilite/chantier/c1', ctx());
    assert.equal(m.liste().length, 1);
    assert.deepEqual(poste.volets.map((v) => [v.cle, v.titre]), [['volet:rentabilite', 'Rentabilité']]);
    assert.equal(poste.sousActif, 'volet:rentabilite');
    assert.deepEqual(poste.sous, []);
    assert.equal(m.fermerSous(poste.cle, 'volet:rentabilite').resultat, 'inconnu');
    assert.equal(m.activerSous(poste.cle, 'volet:rentabilite'), true);
    assert.equal(m.activerFiche(poste.cle).adresse, lienDe('achatschantiers/chantier/c1'));
  });
  test('MU5 un seul des deux modules monté : aucun volet', () => {
    noterModulesMontes(['achatschantiers']);
    assert.equal(posteDeChose('achatschantiers/chantier/c1', lienDe).volets, undefined);
  });
  test('MU5 poserVolets refuse un volet sans clé ni adresse, et un poste sans fiche', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatschantiers/chantier/c1', ctx());
    const [p] = m.liste();
    assert.throws(() => m.poserVolets(p.cle, [{ titre: 'X', adresse: '#/x' }]));
    assert.throws(() => m.poserVolets(p.cle, [{ cle: 'v', titre: 'X' }]));
    assert.throws(() => m.poserVolets('inconnu', []));
  });
});

describe('menu : aussi, selonModule, autres listes', () => {
  test('MU1 « aussi » : la ligne « Chantiers » reste allumée sur la vue « Rentabilité » ; une entrée exacte l’emporte', () => {
    const [chantiers, , heures] = entreesChantier();
    const menu = [{ chemin: chantiers.chemin, prefixe: chantiers.prefixe, aussi: chantiers.aussi }, { chemin: heures.chemin }];
    assert.deepEqual(entreesAllumees('rentabilite/liste', menu), [true, false]);
    assert.deepEqual(entreesAllumees('rentabilite/heures', menu), [false, true]);
    assert.deepEqual(entreesAllumees('achatschantiers/liste', menu), [true, false]);
  });
  test('B-H1 « selonModule » : la ligne « Heures » attend la réponse de son module, et l’annonce la montre ou la cache', () => {
    const heures = entreesChantier().find((e) => e.chemin === 'rentabilite/heures');
    assert.equal(heures.selonModule, 'heures-semaine');
    assert.equal(heures.module, 'rentabilite');
    const recu = [];
    const retirer = surVisibiliteMenu((cle, visible) => recu.push([cle, visible]));
    annoncerVisibiliteMenu('heures-semaine', true);
    annoncerVisibiliteMenu('heures-semaine', undefined);
    retirer();
    annoncerVisibiliteMenu('heures-semaine', true);
    assert.deepEqual(recu, [['heures-semaine', true], ['heures-semaine', false]]);
  });
  test('MU2 « autres listes » : l’onglet « Chantiers » retient aussi la vue « Rentabilité », seulement si sa liste est au menu', () => {
    assert.deepEqual(listeARetenir('rentabilite/liste', [{ chemin: 'achatschantiers/liste' }]), { id: 'chantiers', route: 'rentabilite/liste' });
    assert.equal(listeARetenir('rentabilite/liste', []), null);
    assert.equal(listeARetenir('rentabilite/chantier/c1', [{ chemin: 'achatschantiers/liste' }]), null);
  });
  test('MU1b les noms et les sections de Réglages des deux modules', () => {
    const m = (id) => MODULES_DECLARES.find((x) => x.id === id);
    assert.equal(m('achatschantiers').nom, 'Chantier');
    assert.equal(m('rentabilite').nom, 'Chantier : rentabilité');
    assert.deepEqual(m('achatschantiers').reglages.sections.map((s) => s.libelle), ['Sauvegarde des chantiers']);
    assert.equal(m('rentabilite').reglages.sections.length, 5);
  });
});

describe('statut, liens et petite fenêtre', () => {
  const chantiers = [{ id: 'c1', statut: 'en_cours' }, { id: 'c2', statut: 'en_cours' }];
  test('B-S6 statut « inconnu » là-bas, ou chantier non relié : notre statut, modifiable', () => {
    const r = avecStatutEnVigueur(chantiers, new Map([['c1', { statut: null, vient_de: 'logiciel' }]]));
    assert.deepEqual(r, chantiers);
    assert.ok(r.every((c) => c.vient_de === undefined));
  });
  test('MU13 accueil, recherche du haut et tableau de bord visent des adresses du module', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    assert.equal(elementsVillage([{ id, nom: 'Chantier A', statut: 'en_cours' }])[0].cible, `#/achatschantiers/liste/${id}`);
    assert.equal(cheminListeUneLigne('Chantiers', id), `achatschantiers/liste/${id}`);
    assert.equal(adresseChantier(id).chemin, `achatschantiers/chantier/${id}`);
  });
  test('B-D6 la petite fenêtre « + Créer » d’une facture n’a pas de vendu', () => {
    const t = readFileSync(join(RACINE, 'js/modules/achatscommun/nouveau-chantier.js'), 'utf8');
    assert.doesNotMatch(t, /vendu|fenetre-chantier/i);
  });
});
