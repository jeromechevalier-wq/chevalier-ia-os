// La fiche d'un bon de livraison (lot D3) : la logique pure. Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adresseBon, affichage, bulleManque, commePiece, corpsGarderBon, corpsRejeterBon, origineDe, noterOrdreBons, oublierOrdreBons, voisinsBon, morceauxFacture, CHAMPS_BON, TEXTES_DOUBLON_BON } from '../js/modules/achatsfactures/fiche-bon-logique.js';
import { boutonsGrises, etatAutre } from '../js/modules/achatsfactures/doublon-gestes-logique.js';

const sain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const fiche = (plus = {}) => ({ bl_recu_id: 'b1', saisi_main: false, rejet: null, ordre_rejet: null, champs: {
  numero: { valeur: 'BL 7', valeur_lue: 'BL 1', origine: 'personne' }, date_bon: { valeur: '2027-01-05', valeur_lue: '2027-01-05', origine: 'ia' },
  montant_ht: { valeur: 390, valeur_lue: null, origine: 'personne' }, fournisseur_id: { id: 'f1', valeur: 'Fournisseur A', valeur_lue: 'Fournisseur B', origine: 'personne' } }, ...plus });

test('F1 « ‹ 1 sur N › » suit l’ordre de la liste d’où l’on vient ; sans liste, rien', () => {
  assert.equal(voisinsBon('b1'), null);
  noterOrdreBons(['b3', 'b1', 'b2']);
  assert.deepEqual(voisinsBon('b1'), { position: 2, total: 3, precedentId: 'b3', suivantId: 'b2' });
  assert.equal(voisinsBon('b3').precedentId, null);
  oublierOrdreBons();
  assert.equal(voisinsBon('b1'), null);
  assert.equal(adresseBon('b 1'), 'achatsfactures/bon/b%201');
});

test('F2 F3 les six champs ; la valeur d’origine sous la saisie, et le numéro d’un bon saisi ne se « remet » pas', () => {
  assert.deepEqual(CHAMPS_BON.map((c) => c.libelle), ['Fournisseur', 'Numéro', 'Date', 'Agence', 'Chantier', 'Montant HT']);
  assert.equal(origineDe(fiche(), 'date_bon'), null);
  assert.deepEqual(origineDe(fiche(), 'fournisseur_id'), { intro: 'Lu sur le bon : ', valeur: 'Fournisseur B', remettre: true });
  assert.deepEqual(origineDe(fiche({ saisi_main: true }), 'numero'), { intro: 'Saisi au départ : ', valeur: 'BL 1', remettre: false });
  assert.equal(sain(affichage('montant_ht', 1240)), '1 240,00 €');
  assert.equal(affichage('date_bon', '2027-01-05'), '05/01/2027');
  assert.equal(affichage('chantier_id', null), '');
  for (const c of CHAMPS_BON) { assert.ok(bulleManque(c.cle, false)); assert.ok(bulleManque(c.cle, true)); }
  assert.deepEqual(morceauxFacture({ numero: null, date_facture: null, montant_ht: null }), { numero: '', date: '', ht: '' });
});

test('F5 « Rejeter celui-ci » part avec l’autre comme original ; « Garder celui-ci » rejette l’autre ; un bon rejeté grise « Rejeter »', () => {
  const p = commePiece(fiche({ ordre_rejet: 12 }));
  assert.deepEqual(corpsRejeterBon(p, 'b2'), { bl_recu_id: 'b1', motif: 'doublon', original_id: 'b2', ordre_vu: 12 });
  assert.deepEqual(corpsGarderBon(commePiece(fiche({ bl_recu_id: 'b2' })), 'b1'), { bl_recu_id: 'b2', motif: 'doublon', original_id: 'b1' });
  const rejete = commePiece(fiche({ rejet: { motif: 'doublon' } }));
  assert.equal(etatAutre(rejete), 'rejetee');
  const g = boutonsGrises({ statutCelleCi: rejete.statut, autre: 'rejetee', textes: TEXTES_DOUBLON_BON });
  assert.equal(g.rejeter, 'Déjà rejeté');
  assert.equal(g.garder, 'L’autre bon est déjà rejeté.');
  assert.equal(boutonsGrises({ lecteur: true, textes: TEXTES_DOUBLON_BON }).rejeter, TEXTES_DOUBLON_BON.lecteur);
});
