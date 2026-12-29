// Réglages « Rentabilité chantier » (25/12/2026) : la logique d'écran et la déclaration du module. Sans réseau ni émulateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/modules/rentabilite/reglages-logique.js';
import { moduleDeclare } from '../js/os/registre.js';
import { MESSAGE_MODE_RENTABILITE_RESERVE } from '../functions/src/base/achats-base.js';
import { RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, RPC_ASSISTANT } from '../functions/src/base/porte-base.js';
import { creerDonnees } from '../js/modules/rentabilite/donnees.js';
import { refusReserve } from '../js/os/supabase.js';

const bouton = (mode, administrateur, lecteur = false) => R.peutChangerMode({ mode, administrateur, lecteur });

test('RC4-C2 et C3 : deux blocs, le mode en service marqué ; « relié » grisé tant qu’il n’est pas en service', () => {
  const [a, r] = R.blocsMode('autonome');
  assert.deepEqual([a.id, a.actif, a.grise, r.id, r.actif, r.grise], ['autonome', true, false, 'relie', false, true]);
  assert.equal(a.detail, 'Tout se saisit ici : les chantiers, le vendu, les heures de chaque personne.');
  assert.equal(r.detail, 'Les chantiers, le vendu, les tâches et les heures arrivent du logiciel de chantier. Les achats partent d\'ici.');
  assert.deepEqual(R.blocsMode('relie').map((b) => [b.actif, b.grise]), [[false, false], [true, false]]);
});

test('RC4-C4 la phrase de réserve est celle du serveur, mot pour mot', () => {
  assert.equal(R.TEXTES_MODE.reserve, MESSAGE_MODE_RENTABILITE_RESERVE);
});

test('RC4-C2 à C5 la phrase sous les blocs : l’administrateur en autonome lit que le relié n’est pas possible ; sinon la réserve', () => {
  const phrase = (mode, administrateur) => R.phraseSousLesBlocs({ mode, administrateur });
  assert.equal(phrase('autonome', true), 'Le mode « Outil tiers : Suivi Chantier » n\'est pas encore possible.');
  for (const [mode, administrateur] of [['autonome', false], ['relie', true], ['relie', false]]) assert.equal(phrase(mode, administrateur), R.TEXTES_MODE.reserve);
});

test('RC4-C5, C6 et C7 le bouton : l’administrateur seul, en mode relié seulement ; jamais un lecteur', () => {
  assert.equal(bouton('autonome', true), false);
  assert.equal(bouton('autonome', false), false);
  assert.equal(bouton('relie', true), true);
  assert.equal(bouton('relie', false), false);
  assert.equal(bouton('relie', true, true), false);
});

test('RC4-C9 les trois messages après le geste', () => {
  const p = { depuisLe: '2027-01-05' };
  assert.equal(R.messageApresChangement({ ...p, reponse: { ok: true }, mode: 'autonome' }), 'Mode autonome en service.');
  assert.equal(R.messageApresChangement({ ...p, reponse: { ok: true }, mode: 'relie' }), 'Le mode autonome vaudra à partir du 05/01/2027.');
  assert.equal(R.messageApresChangement({ ...p, reponse: { ok: true, inchange: true }, mode: 'relie' }), 'Rien n\'a changé : c\'était déjà ce réglage.');
});

test('RC4-C10 le refus du serveur (403) garde sa phrase : ce n’est pas un « Reconnecte-toi »', () => {
  assert.equal(refusReserve('regler_mode_rentabilite', 'mode_rentabilite_reserve'), true);
});

test('RC4-C11 le mode est lu par la seule fonction `rentabilite_mode` ; une réponse inconnue est une panne, jamais devinée', async () => {
  const appels = [];
  const donnees = (reponse) => creerDonnees({ client: { appeler: async (...a) => { appels.push(a); return reponse; } }, actions: {} });
  assert.equal(await donnees('relie').lireMode(), 'relie');
  assert.deepEqual(appels, [['rentabilite_mode', {}]]);
  for (const r of [null, '', [], 'autre']) await assert.rejects(donnees(r).lireMode());
});

test('RC4-C12 textes : aucun nom d’outil, pas « CRM »', () => {
  // 26/12, propriétaire : le nom de l'outil ne paraît que dans le nom du mode.
  assert.doesNotMatch(Object.values(R.TEXTES_MODE).join(' ').replaceAll('Outil tiers : Suivi Chantier', ''), /suivi ?chantier|\bCRM\b/i);
});

test('RC4-C13 registre : la section est déclarée, module réservé et allumé sur réglage, version 0.7.0, aucun outil d’assistant', () => {
  const m = moduleDeclare('rentabilite');
  assert.deepEqual([m.version, m.seulJerome, m.surReglage, m.outilsMcp], ['0.7.0', true, true, []]);
  assert.deepEqual(m.reglages, { sections: [{ id: R.ID_SECTION, libelle: 'D’où viennent les chiffres' }, { id: 'reglages-rentabilite-taux', libelle: 'Personnes et taux horaires' }, { id: 'reglages-rentabilite-connexion', libelle: 'Connexion au logiciel de chantier' },
    { id: 'reglages-rentabilite-relier', libelle: 'Chantiers à relier' }, { id: 'reglages-rentabilite-historique', libelle: 'Historique de connexion' }, { id: 'reglages-rentabilite-sauvegarde', libelle: 'Sauvegarde' }] });
});

test('RC4-C14 `rentabilite_mode` : lecture ouverte à l’écran seulement, ni à n8n ni à l’assistant', () => {
  assert.ok(RPC_NAVIGATEUR.includes('rentabilite_mode'));
  assert.ok(RPC_INTERDITES_N8N.includes('rentabilite_mode') && !RPC_PERMISES_N8N.includes('rentabilite_mode'));
  assert.ok(!RPC_ASSISTANT.includes('rentabilite_mode'));
});

test('26/12 changement de mode fermé : bouton affiché et inactif pour tous, avec la raison ; rallumé : les règles d’avant', () => {
  assert.equal(R.CHANGEMENT_DE_MODE_OUVERT, false);
  for (const mode of ['autonome', 'relie']) for (const administrateur of [true, false]) for (const lecteur of [true, false]) {
    const compte = { mode, administrateur, lecteur, possible: true };
    assert.deepEqual(R.boutonDuMode(compte), { affiche: true, actif: false, phrase: 'Le changement de mode se fait avec Chevalier IA, pour vérifier les chiffres avant et après.' });
    assert.deepEqual(R.boutonDuMode(compte, true), { affiche: R.peutChangerMode(compte), actif: true, phrase: R.phraseSousLesBlocs(compte) });
  }
});
