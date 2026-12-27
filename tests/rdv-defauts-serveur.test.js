// Défauts du module Rendez-vous corrigés le 27/12/2026. Tout en mémoire : ni Firebase ni réseau, aucun SMS.
//  1. deux « STOP » reçus en même temps : aucun numéro ne se perd dans la liste des désinscrits ;
//  2. une réponse arrivée après la confirmation n'est signalée qu'une fois, même après « Proposer d'autres créneaux » ;
//  3. « Renvoyer le SMS » ne renvoie pas un rappel « demain » ni une confirmation quand le moment est passé (mêmes bornes que l'envoi automatique).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { ACTIONS_RDV } from '../scripts/porte/actions-rdv.js';
import { lancerAction } from '../scripts/porte/actions-veille.js';
import { PRECONDITION_ECHOUEE } from '../scripts/porte/adaptateur.js';
import { renvoyerSms } from '../functions/src/coeur/rdv-envoi.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import * as R from '../js/modules/rdv/logique.js';

const T0 = Date.parse('2026-11-16T10:00:00Z');
const JOUR = 86400000;
const iso = (ms) => new Date(ms).toISOString();

/** Base en mémoire : même contrat que scripts/porte/adaptateur.js pour ce qu'utilise « réponse reçue ». */
function creerBase(depart) {
  let version = 0;
  const docs = new Map(Object.entries(depart).map(([c, d]) => [c, { d: { ...d }, v: ++version }]));
  const lire = (c) => (docs.has(c) ? { ...docs.get(c).d, id: c.split('/').pop(), updateTime: docs.get(c).v } : null);
  return {
    docs,
    lireDoc: async (c) => lire(c),
    creerSiAbsent: async (c, d) => { if (docs.has(c)) return false; docs.set(c, { d: { ...d }, v: ++version }); return true; },
    majDoc: async (c, p, { lastUpdateTime } = {}) => {
      if (!docs.has(c)) return false;
      if (lastUpdateTime !== undefined && docs.get(c).v !== lastUpdateTime) return PRECONDITION_ECHOUEE;
      docs.set(c, { d: { ...docs.get(c).d, ...p }, v: ++version });
      return true;
    },
    listerPar: async (chemin, champ, valeur) => [...docs.keys()].filter((c) => c.startsWith(`${chemin}/`) && docs.get(c).d[champ] === valeur).map((c) => { const { updateTime, ...sans } = lire(c); return sans; }),
    ecrireLot: async (operations) => { for (const o of operations) docs.set(o.chemin, { d: { ...(docs.get(o.chemin)?.d ?? {}), ...o.donnees }, v: ++version }); },
  };
}
const stop = (base, numero, id) => lancerAction(ACTIONS_RDV['rdv.enregistrerReponse'], { numero, texte: 'STOP', idFournisseur: id }, { base: '', donnees: base, auteur: 'essai', maintenant: () => T0, services: {} });

describe('STOP reçus en même temps', () => {
  for (const [titre, depart] of [['liste déjà là', { 'rdv_parametres/desinscrits': { numeros: ['+33600000009'] } }], ['aucune liste encore', {}]]) {
    test(`${titre} : les deux numéros sont gardés`, async () => {
      const base = creerBase(depart);
      await Promise.all([stop(base, '+33600000001', 'a1'), stop(base, '+33600000002', 'a2')]);
      const numeros = base.docs.get('rdv_parametres/desinscrits').d.numeros;
      for (const n of ['+33600000001', '+33600000002', ...(depart['rdv_parametres/desinscrits']?.numeros ?? [])]) assert.ok(numeros.includes(n), `${n} manque`);
    });
  }
});

describe('réponse après la confirmation, puis nouvelle série de créneaux', () => {
  const parametres = { numerosAlerte: [{ id: 'n1', numero: '+33700000001', actif: true }] };
  const participant = { id: 'p1', rendezVousId: 'r1', nom: 'M. Petit', telephone: '+33600000001', etatReponse: 'attente', reponseTardive: 'empêchement', idReponseTardive: 'in_x', reponseTardiveLe: iso(T0) };
  const rdv = { id: 'r1', client: 'M. Durand', creneaux: [iso(T0 + 4 * JOUR)], etat: 'en_attente', tour: 2 };
  const alertes = (messages) => R.smsDus({ rdv, participants: [participant], parametres, messages, maintenant: T0 }).filter((d) => d.sousType === 'tardive');

  test('déjà signalée à la série 1 : pas de second SMS à la série 2', () => {
    const deja = { etatEnvoi: 'envoye', sens: 'sortant', echeance: R.idEcheance('r1', 1, 'alerte-tardive-p1-in_x', 'n1') };
    assert.equal(alertes([deja]).length, 0);
  });
  test('jamais signalée (nouvelle série avant le tir) : l’alerte part quand même', () => assert.equal(alertes([]).length, 1));
});

describe('Renvoyer un SMS dont le moment est passé', () => {
  const creneau = T0 + 4 * JOUR;
  const scene = (type) => ({
    rdv_rendezvous: [{ id: 'r1', creneaux: [iso(creneau)], creneauChoisi: iso(creneau), etat: 'confirme', archive: false, annule: false, tour: 1 }],
    rdv_participants: [{ id: 'p1', rendezVousId: 'r1', nom: 'M. Durand', telephone: '+33600000001' }],
    rdv_messages: [{ id: 'm1', rendezVousId: 'r1', participantId: 'p1', tour: 1, sens: 'sortant', typeMessage: type, etatEnvoi: 'abandonne', numero: '+33600000001', texte: 'Texte', caracteres: 5, segments: 1, creeLe: new Date(T0) }],
  });
  const sortie = { brancheRdv: async () => true, tirerRdv: async () => undefined };
  const renvoyer = (type, maintenant) => renvoyerSms({ donnees: creerAccesMemoire(scene(type)), ctx: { maintenant: new Date(maintenant) }, espace: 'interne', sortie, rendezVousId: 'r1', participantId: 'p1' });
  const ecran = (type, maintenant) => { const s = scene(type); return R.smsARenvoyer(s.rdv_rendezvous[0], s.rdv_participants[0], s.rdv_messages, { maintenant }); };

  // [type, moment, encore renvoyable ?]
  const cas = [
    ['rappel', creneau - JOUR, true],
    ['rappel', R.debutDuJour(creneau), false],
    ['rappel', creneau + JOUR, false],
    ['confirmation', creneau - 60000, true],
    ['confirmation', creneau + 60000, false],
  ];
  for (const [type, quand, attendu] of cas) {
    test(`${type} à ${iso(quand)} : ${attendu ? 'renvoyé' : 'refusé'} (serveur et écran d’accord)`, async () => {
      assert.equal(ecran(type, quand) !== null, attendu);
      if (attendu) assert.equal((await renvoyer(type, quand)).ok, true);
      else await assert.rejects(() => renvoyer(type, quand), (e) => e.code === 'failed-precondition' && /passé/.test(e.message));
    });
  }
});
