// Logiciel de chantier relié (L3-C) : la logique d'écran. Sans réseau ni émulateur, données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as T from '../js/modules/rentabilite/tiers-logique.js';
import * as R from '../js/modules/rentabilite/reglages-logique.js';
import { cartes, BULLES } from '../js/modules/rentabilite/fiche-logique.js';
import { rangee } from '../js/modules/rentabilite/liste-logique.js';
import { ligne } from './e2e/_faux-rentabilite-donnees.js';

const simple = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('L3-C2 ancienneté de la dernière copie, au jour de Paris', () => {
  const maintenant = new Date('2026-12-25T10:00:00Z');
  assert.equal(T.ancienneteCopie('2026-12-25T01:10:00Z', maintenant).texte, 'aujourd\'hui à 02:10');
  assert.equal(T.ancienneteCopie('2026-12-24T01:10:00Z', maintenant).texte, 'hier à 02:10');
  const trois = T.ancienneteCopie('2026-12-22T01:10:00Z', maintenant);
  assert.equal(trois.texte, 'il y a 3 jours');
  assert.equal(T.enRetard({ etat: 'a_jour' }, trois), true);
  assert.equal(T.enRetard({ etat: 'a_jour' }, { jours: 1 }), false);
  assert.equal(T.enRetard({ etat: 'en_retard' }, { jours: 0 }), true);
  assert.equal(T.ancienneteCopie(null), null);
});

test('L3-C3 la phrase du problème : la clé refusée a la sienne, le reste dit la raison du serveur', () => {
  assert.equal(T.phraseProbleme('echec', { raison: 'cle_refusee_ou_introuvable' }), T.TEXTES_TIERS.cleRefusee);
  assert.equal(T.phraseProbleme('partiel', { raison: 'injoignable', phrase: 'Le logiciel de chantier ne répond pas.' }), 'La dernière copie est incomplète. Le logiciel de chantier ne répond pas.');
  assert.equal(T.phraseProbleme('echec', null), 'La dernière copie a échoué.');
});

test('L3-C6 le texte de dépannage reprend les seules lignes données, sans adresse de personne', () => {
  const texte = T.texteDepannage([{ quand: '2026-12-25T00:23:00Z', genre: 'copie_nuit', lance_par: 'personne', qui: 'essai@exemple.test', resultat: 'echec', raison: 'refus_du_logiciel', phrase: 'Refus.', duree_ms: 1200, nb_lus: 2,
    detail: { appels: [{ appel: 'lecture', parametres: { page: 1 }, code: 401, message: 'clé […] refusée', essais: 3 }], notes: ['statut inconnu'] } }]);
  assert.match(simple(texte), /25\/12\/2026 à 01:23 · Copie de nuit · une personne · Échec · 1 s · 2 lignes lues/);
  assert.match(texte, /message : clé \[…\] refusée/);
  assert.match(texte, /Note : statut inconnu/);
  assert.doesNotMatch(texte, /essai@exemple/);
});

test('L3-C8 « Changer de mode… » vers relié : l’administrateur seul, et seulement après un essai réussi', () => {
  const peut = (x) => R.peutChangerMode({ mode: 'autonome', administrateur: true, lecteur: false, possible: true, ...x });
  assert.equal(peut({}), true);
  assert.equal(peut({ administrateur: false }), false);
  assert.equal(peut({ possible: false }), false);
  assert.equal(peut({ lecteur: true }), false);
  assert.equal(R.blocsMode('autonome', { possible: true })[1].grise, false);
  assert.equal(R.messageApresChangement({ reponse: { ok: true }, mode: 'relie', depuisLe: '2026-12-25', vers: 'relie' }), 'Mode « Outil tiers : Suivi Chantier » en service.');
  assert.equal(R.messageApresChangement({ reponse: { ok: true }, mode: 'autonome', depuisLe: '2027-01-05', vers: 'relie' }), 'Le mode « Outil tiers : Suivi Chantier » vaudra à partir du 05/01/2027.');
});

test('L3-C10 et C11 fiche et liste en mode relié : origine, chantier non relié, heures sans coût', () => {
  const chiffres = { mode: 'relie', vendu_ht: 1000, achats_ht: 100, nb_factures_comptees: 1, main_oeuvre_ht: 200, heures: 10, marge_ht: 700, marge_pct: 70, marge_etat: 'ok' };
  const c = (recues) => Object.fromEntries(cartes({ chiffres, vendu: { vendu_origine: 'tiers' }, factures: [], recues }).map((k) => [k.id, k]));
  assert.equal(c({ heures_cout_zero: 0 }).vendu.detail, 'reçu du logiciel de chantier');
  assert.equal(simple(c({ heures_cout_zero: 0 })['main-oeuvre'].detail), '10 h · reçu du logiciel de chantier');
  assert.equal(c({ heures_cout_zero: 0 })['main-oeuvre'].note, undefined);
  assert.equal(c({ heures_cout_zero: 2 })['main-oeuvre'].note, '2 lignes d\'heures sans coût');
  assert.equal(c(null)['main-oeuvre'].manque, BULLES.nonRelie);
  const nue = ligne(1, { mode: 'relie', vendu_ht: null });
  assert.equal(rangee(nue, { relies: new Set([nue.chantier_id]) }).vendu.manque, BULLES.venduAbsentRelie);
  assert.equal(rangee(nue, { relies: new Set() }).mainOeuvre.manque, BULLES.nonRelie);
});

test('L3-C9 aucun nom de logiciel ni d’outil dans les textes du module (R22)', () => {
  const dossier = new URL('../js/modules/rentabilite/', import.meta.url);
  for (const f of readdirSync(dossier)) assert.doesNotMatch(readFileSync(new URL(f, dossier), 'utf8'), /n8n|\bERP\b|\bEBP\b/i, f);
});

test('L3-C3 un test de connexion raté n’est pas une copie ratée', () => {
  assert.equal(T.phraseProbleme('echec', { phrase: 'Refus.' }, 'connexion'), 'Le dernier test de connexion a échoué. Refus.');
  assert.equal(T.phraseProbleme('echec', null, 'envoi'), 'Le dernier échange avec le logiciel de chantier a échoué.');
  assert.equal(T.phraseProbleme('echec', null, 'copie_nuit'), 'La dernière copie a échoué.');
});

test('L3-C7 « Tous les chantiers sont reliés. » seulement après une copie réussie', () => {
  assert.equal(T.phraseARelier({ labas: 0, ici: 0 }, false), 'Aucune copie pour l\'instant.');
  assert.equal(T.phraseARelier({ labas: 0, ici: 0 }, true), 'Tous les chantiers sont reliés.');
});
