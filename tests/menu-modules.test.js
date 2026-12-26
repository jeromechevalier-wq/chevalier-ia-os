// Colonne des modules (disposition « façon Gmail », 23/12/2026) : les règles pures de js/os/menu-modules.js. Un test par point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocsDeLaColonne, blocDeLaRoute, totalAFaire, texteTotal, phraseTotal, creationsDuBloc, nomsCreables } from '../js/os/menu-modules.js';
import { blocsDuMenu, MODULES_DECLARES, ORDRE_COLONNE, CREATIONS_DU_MENU } from '../js/os/registre.js';

const blocs = () => blocsDuMenu(MODULES_DECLARES.map((m) => m.id));
const visibles = () => blocs().filter((b) => b.sections.length);


test('1 la colonne suit l’ordre du dessin, puis celui du registre ; aucun module à entrées n’est perdu ; un module sans entrée n’y est pas', () => {
  const ids = blocsDeLaColonne(blocs()).map((b) => b.id);
  const dessin = ORDRE_COLONNE.filter((id) => visibles().some((b) => b.id === id));
  assert.deepEqual(ids.slice(0, dessin.length), dessin);
  assert.deepEqual([...ids].sort(), visibles().map((b) => b.id).sort());
  assert.ok(!ids.includes('mcp'));
  const reste = ids.filter((id) => !ORDRE_COLONNE.includes(id));
  assert.deepEqual(reste, visibles().map((b) => b.id).filter((id) => !ORDRE_COLONNE.includes(id)));
});

test('2 chaque icône de la colonne est différente pour les modules du dessin, et « Prospection » n’est que le nom de la colonne', () => {
  const dessin = blocsDeLaColonne(blocs()).filter((b) => ['crm', 'achats', 'devis', 'comptabilite', 'courrier'].includes(b.id));
  assert.equal(new Set(dessin.map((b) => b.icone)).size, dessin.length);
  const crm = dessin.find((b) => b.id === 'crm');
  assert.deepEqual([crm.nomColonne, crm.libelle], ['Prospection', 'Affaires et projets']);
});

test('3 le module d’une adresse : par l’entrée allumée, sinon par le module de l’adresse, sinon aucun (Réglages, Journal, adresse inconnue)', () => {
  const l = visibles();
  assert.equal(blocDeLaRoute(l, 'crm/personnes', 'crm/personnes'), 'crm');
  assert.equal(blocDeLaRoute(l, 'achatsfactures/facture/xyz'), 'achats');
  assert.equal(blocDeLaRoute(l, 'tableauachats/tableau'), 'achats');
  for (const route of ['reglages', 'xyz', '', undefined]) assert.equal(blocDeLaRoute(l, route), null);
});

test('4 le nombre d’un module : la somme des nombres connus ; inconnu et 0 ne comptent pas ; « 99+ » au-delà de 99', () => {
  assert.equal(totalAFaire([{ n: 12 }, { n: 3 }, { n: null }, { n: 0 }, { n: undefined }]), 15);
  assert.equal(totalAFaire([]), 0);
  assert.deepEqual([1, 99, 100, 2400].map(texteTotal), ['1', '99', '99+', '99+']);
  assert.equal(phraseTotal([{ n: 12, texte: 'en cours' }, { n: 0, texte: 'rien' }, { n: 3, texte: 'à décider' }]), '12 en cours, 3 à décider');
});

test('5 « + Nouveau » (bouton unique) : les choses du module, module par module ; rien de déclaré = toute la liste, comme avant', () => {
  const apis = new Map([['achatsfactures', { creationsDuModule: [{ id: 'facture', libelle: 'Facture' }, { id: 'bl', libelle: 'Bon de livraison (bientôt disponible)', desactive: true }], actionsRapides: [] }], ['affaires', { actionsRapides: [{ id: 'personne', libelle: 'Personne' }] }], ['projets', { actionsRapides: [{ id: 'projet', libelle: 'Projet' }] }]]);
  const toutes = [{ id: 'personne', libelle: 'Personne' }];
  const noms = (bloc, options) => creationsDuBloc(bloc, apis, toutes, options).map((c) => c.libelle);
  assert.deepEqual(creationsDuBloc({ modules: ['achatsfactures', 'achatsarticles'] }, apis, toutes).map((c) => [c.libelle, c.desactive]),
    [['Facture', false], ['Bon de livraison (bientôt disponible)', true]]);
  assert.deepEqual(noms({ modules: ['affaires', 'projets'] }), ['Personne', 'Projet']); // les actions rapides d'un module sont ses choses ; elles s'additionnent
  assert.deepEqual(noms({ modules: ['achatsfournisseurs'] }), ['Personne']); // Achats sans le module Factures : la liste complète
  assert.deepEqual(noms(undefined), ['Personne']);
  assert.deepEqual(noms({ modules: ['projets'] }, { accueil: true }), ['Personne']); // Accueil : la liste complète
});

test('bouton unique 2, 4, 5 : ordre du bloc, ajout d’un autre bloc, cachée, grisée avec sa raison, noms de la ligne grise', () => {
  const apis = new Map([['achatsfactures', { creationsDuModule: [{ id: 'facture', libelle: 'Facture' }] }], ['achatsfournisseurs', { creationsDuModule: [{ id: 'fournisseur', libelle: 'Fournisseur', desactive: () => true, raison: 'Pas possible.' }] }],
    ['achatschantiers', { creationsDuModule: [{ id: 'chantier', libelle: 'Chantier' }] }], ['rentabilite', { creationsDuModule: [{ id: 'chantier', libelle: 'Chantier', visible: () => false }] }]]);
  const entrees = creationsDuBloc({ modules: ['achatsfournisseurs', 'achatsfactures'] }, apis, [], { regle: CREATIONS_DU_MENU.achats });
  assert.deepEqual(entrees.map((c) => c.libelle), ['Facture', 'Chantier', 'Fournisseur']);
  assert.equal(entrees[2].titreInfo, 'Pas possible.');
  assert.equal(nomsCreables(entrees), 'Facture, Chantier'); // une entrée grisée n'est pas écrite
  assert.deepEqual(creationsDuBloc({ modules: ['rentabilite'] }, apis, [{ libelle: 'Personne' }]), []); // déclarée mais cachée : pas de bouton
});
