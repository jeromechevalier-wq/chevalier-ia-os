// Tableau de bord des Achats, « plus de validation » (dessin validé le 23/12/2026, 4 cases) : les mots et les comptes, interrupteur ALLUMÉ ; éteint, mot pour mot ceux d'avant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOTS_AVANT, MOTS_SANS_VALIDATION, motsFactures } from '../js/modules/tableauachats/mots-factures.js';
import { delaiControlesPassesJours, delaiMedianJours, malgreAlerteCeMois, pointAcquitteCeMois, resumeDuJour } from '../js/modules/tableauachats/calculs.js';
import { STATUT_A_VALIDER, actionNAValider, actionVoirADecider, filtrerFactures, rappelAValider, texteHorsPeriode } from '../js/modules/tableauachats/filtrage.js';

const MAINTENANT = Date.parse('2026-12-23T12:00:00Z');
const F = (id, plus = {}) => ({ facture_id: id, statut: 'acceptee', created_at: '2026-12-01T08:00:00Z', date_decision: '2026-12-11T08:00:00Z', montant_ht: 100, ...plus });
const C = (le, par = 'personne@exemple.fr') => ({ comptage: { le, par } });

test('TB-a délai avant contrôles passés : de l’arrivée au premier comptage, seulement si une personne est intervenue ; rejetées, à passer et plus de 90 jours exclues', () => {
  const l = [F('1', C('2026-12-04T08:00:00Z')), F('2', C('2026-12-06T08:00:00Z')), F('3', C('2026-12-01T08:00:00Z', 'robot')), F('4', C('2026-12-01T08:00:00Z', null)), F('5', { statut: 'refusee', comptage: null }),
    F('6', { statut: 'a_valider', comptage: null }), F('7', { created_at: '2026-01-01T08:00:00Z', ...C('2026-01-03T08:00:00Z') }),
    F('8', C('2026-11-20T08:00:00Z')) /* avant son arrivée : incohérent, écarté */];
  assert.deepEqual(delaiControlesPassesJours(l, MAINTENANT), { jours: 4, nb: 2 });
  assert.deepEqual(delaiControlesPassesJours([], MAINTENANT), { jours: null, nb: 0 });
  assert.deepEqual(delaiControlesPassesJours([F('1')], MAINTENANT), { jours: null, nb: 0, illisible: true });
  assert.deepEqual(delaiMedianJours([F('1'), F('2', { statut: 'refusee' })], MAINTENANT), { jours: 10, nb: 2 }, 'éteint : le calcul d’avant, refusées comprises');
});

test('TB-b passées avec un point acquitté : des factures, du mois en cours, jamais 0 quand une lecture manque', () => {
  const l = [F('1', { ...C('2026-12-04T08:00:00Z'), avec_point_acquitte: true }), F('2', { ...C('2026-12-04T08:00:00Z'), avec_point_acquitte: false }), F('3', { ...C('2026-11-04T08:00:00Z'), avec_point_acquitte: true }),
    F('4', { statut: 'a_valider', comptage: null, avec_point_acquitte: true })];
  assert.equal(pointAcquitteCeMois(l, '2026-12-23'), 1);
  assert.equal(pointAcquitteCeMois([], '2026-12-23'), 0);
  assert.equal(pointAcquitteCeMois([F('1', C('2026-12-04T08:00:00Z'))], '2026-12-23'), null, 'points illisibles');
  assert.equal(pointAcquitteCeMois([F('1', { avec_point_acquitte: true })], '2026-12-23'), null, 'comptage illisible');
  assert.equal(malgreAlerteCeMois([F('1', { acceptee_malgre_alerte: true })], '2026-12-23'), 1, 'éteint : le compte d’avant');
});

test('TB-c les mots du dessin, et aucun mot de la validation quand l’interrupteur est allumé', () => {
  assert.equal(motsFactures(true), MOTS_SANS_VALIDATION);
  for (const non of [false, undefined, null, 'oui']) assert.equal(motsFactures(non), MOTS_AVANT);
  assert.deepEqual([MOTS_SANS_VALIDATION.aDecider, MOTS_SANS_VALIDATION.alerte, MOTS_SANS_VALIDATION.delai, MOTS_SANS_VALIDATION.refus], ['Contrôles à passer', 'Passées avec un point acquitté', 'Délai avant contrôles passés', 'Factures rejetées par mois']);
  assert.equal(MOTS_SANS_VALIDATION.voirADecider(3), 'Voir les 3 factures à contrôler');
  assert.deepEqual(Object.keys(MOTS_SANS_VALIDATION).sort(), Object.keys(MOTS_AVANT).sort(), 'aucun mot oublié');
  const tous = Object.values(MOTS_SANS_VALIDATION).flatMap((v) => (typeof v === 'function' ? [v(1), v(2)] : typeof v === 'object' ? Object.values(v) : [v])).join(' | ');
  assert.doesNotMatch(tous, /accept|valider|décid|décision|refus/i);
  assert.equal(resumeDuJour([F('1', { statut: 'a_valider', jours_attente: 2 })], [], MOTS_SANS_VALIDATION)[0].startsWith('1 facture à contrôler : '), true);
  assert.equal(resumeDuJour([], [])[0], 'Aucune facture à décider.');
});

test('TB-d filtre de la liste : « Voir les N factures » et « N à contrôler » posent le mot AFFICHÉ, donc trouvent les factures ; éteint, « À valider »', () => {
  const l = [{ ...F('1', { statut: 'a_valider', statut_fr: 'Contrôles à passer', date_ref: '2026-12-01' }) }, { ...F('2', { statut_fr: 'Contrôles passés', date_ref: '2026-12-01' }) }];
  const m = actionVoirADecider({ liste: {} }, 'Contrôles à passer');
  assert.deepEqual(filtrerFactures(l, m.liste).map((f) => f.facture_id), ['1']);
  assert.deepEqual(actionNAValider({ liste: {} }, 0, 'Contrôles à passer').liste.statut.choix, ['Contrôles à passer']);
  assert.equal(rappelAValider(l, m.liste, [], 'Contrôles à passer').total, 1);
  assert.deepEqual(actionVoirADecider({ liste: {} }).liste.statut.choix, [STATUT_A_VALIDER]);
  for (const n of [1, 2]) assert.equal(MOTS_AVANT.horsPeriode(n), texteHorsPeriode(n));
  assert.equal(MOTS_AVANT.statuts.a_valider, STATUT_A_VALIDER);
});

test('T30 interrupteur éteint : « Acceptée » de la base devient « Comptée » dans la liste, le filtre et l’export', async () => {
  const { motCompte } = await import('../js/modules/tableauachats/colonnes.js');
  const l = [{ facture_id: '1', statut: 'acceptee', statut_fr: 'Acceptée' }, { facture_id: '2', statut: 'refusee', statut_fr: 'Refusée' }].map(motCompte);
  assert.deepEqual(l.map((f) => f.statut_fr), ['Comptée', 'Refusée']);
  assert.deepEqual(filtrerFactures(l, { statut: { type: 'liste', choix: ['Comptée'] } }).map((f) => f.facture_id), ['1']);
  const { fichierFactures } = await import('../js/modules/tableauachats/csv.js');
  assert.equal(fichierFactures(l).lignes[0][4], 'Comptée');
});
