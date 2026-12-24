// Colonne des modules (disposition « façon Gmail », 23/12/2026) : les règles pures de js/os/menu-modules.js. Un test par point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocsDeLaColonne, blocDeLaRoute, totalAFaire, texteTotal, phraseTotal, creationsDuBloc } from '../js/os/menu-modules.js';
import { blocsDuMenu, MODULES_DECLARES, ORDRE_COLONNE } from '../js/os/registre.js';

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

test('2 chaque icône de la colonne est différente pour les modules du dessin, et « Relations » n’est que le nom de la colonne', () => {
  const dessin = blocsDeLaColonne(blocs()).filter((b) => ['crm', 'achats', 'devis', 'tresorerie', 'previsionnel', 'courrier'].includes(b.id));
  assert.equal(new Set(dessin.map((b) => b.icone)).size, dessin.length);
  const crm = dessin.find((b) => b.id === 'crm');
  assert.deepEqual([crm.nomColonne, crm.libelle], ['Relations', 'Affaires et projets']);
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

test('5 « + Nouveau » : les créations du module s’il en déclare, sinon toutes celles de l’espace', () => {
  const apis = new Map([['achatsfactures', { creationsDuModule: [{ libelle: 'Facture' }, { libelle: 'Bon de livraison (bientôt disponible)', desactive: true }], actionsRapides: [] }], ['affaires', { actionsRapides: [{ libelle: 'Personne' }] }]]);
  const toutes = [{ libelle: 'Personne' }];
  assert.deepEqual(creationsDuBloc({ modules: ['achatsfactures', 'achatsarticles'] }, apis, toutes).map((c) => [c.libelle, c.desactive === true]),
    [['Facture', false], ['Bon de livraison (bientôt disponible)', true]]);
  assert.equal(creationsDuBloc({ modules: ['affaires'] }, apis, toutes), toutes);
  assert.equal(creationsDuBloc({ modules: ['achatsfournisseurs'] }, apis, toutes), toutes); // Achats sans le module Factures : l'ancien « + »
  assert.equal(creationsDuBloc(undefined, apis, toutes), toutes);
});
