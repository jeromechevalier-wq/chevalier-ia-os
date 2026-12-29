// « Envoyer les achats » (L5-A) : ce qui se prouve sans base. Les parcours complets sont joués devant un vrai PostgreSQL par outils/base/tester-envois.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServiceEnvois, CONNECTEURS_ENVOI, ACTIONS_ENVOIS, empreinteDe, motsDuBouton } from '../functions/src/base/tiers-envoi.js';
import { creerConnecteurFactice } from '../functions/src/base/connecteurs/envoi-factice.js';
import { comptesDe } from '../functions/src/securite/reglages-maison.js';
import { LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const service = (o = {}) => creerServiceEnvois({ lireConfiguration: async () => { throw new Error('jamais'); }, ouvrirConnexion: async () => { throw new Error('jamais'); },
  lireModulesActifs: async () => ['rentabilite'], estCompteAutorise: async () => true, ...o });
const code = (promesse, attendu) => assert.rejects(promesse, (e) => { assert.equal(e.code, attendu); return true; });

test('L5-23 en production, aucun connecteur d’envoi ; le câblage n’en donne aucun et rien ne choisit le factice', () => {
  assert.deepEqual(Object.keys(CONNECTEURS_ENVOI), []);
  assert.ok(Object.isFrozen(CONNECTEURS_ENVOI));
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  const appel = index.slice(index.indexOf('creerServiceEnvois({'), index.indexOf('});', index.indexOf('creerServiceEnvois({')));
  assert.ok(!/connecteurs/.test(appel));
  assert.ok(!/envoi-factice/.test(index + readFileSync(new URL('../functions/src/base/tiers-envoi.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')));
});

test('L5-21 n8n, assistant, essai à blanc, autre module : refus avant d’ouvrir la base', async () => {
  for (const voie of ['n8n', 'assistant', 'assistant_claude', 'routine']) await code(service().executer({ voie, email: 'a@exemple.fr' }, { action: 'envois_lancer' }), 'voie_refusee');
  await code(service().executer({ voie: 'navigateur', email: 'a@exemple.fr', aBlanc: true }, { action: 'envois_lancer' }), 'essai_a_blanc_impossible');
  await code(service({ lireModulesActifs: async () => [] }).executer({ voie: 'navigateur', email: 'a@exemple.fr' }, { action: 'envois_lire' }), 'action_inconnue');
  await code(service({ estCompteAutorise: async () => false }).executer({ voie: 'navigateur', email: 'a@exemple.fr' }, { action: 'envois_lire' }), 'acces_refuse');
  for (const nom of ['v_envois_tiers', 'envois_tiers', 'envois_evenements', 'rentabilite_reglages']) assert.ok(LECTURES_INTERDITES_N8N.includes(nom), nom);
  for (const nom of ['envois_creer_lot', 'envois_noter', 'envois_evenement', 'regler_date_envois']) assert.ok(RPC_INTERDITES_N8N.includes(nom), nom);
  for (const nom of ACTIONS_ENVOIS) assert.ok(ACTIONS_PAR_LA_PORTE[nom] === nom && ACTIONS_PORTE_SEULEMENT.includes(nom), nom);
});

test('L5-03 l’empreinte ne dépend pas de l’ordre, mais de chaque valeur envoyée', () => {
  const p = (cle, montant_ht) => ({ cle, cible_ref: 'c', categorie: 'materiaux', designation: cle, quantite: 1, montant_ht });
  const e = (objet_id, parts) => ({ objet_id, fournisseur_nom: 'Fournisseur 1', numero_envoye: 'F-1', date_objet: '2026-12-10', parts });
  const a = empreinteDe('x', [e('1', [p('a', 100), p('b', 200)]), e('2', [p('c', 300)])]);
  assert.equal(a, empreinteDe('x', [e('2', [p('c', 300)]), e('1', [p('b', 200), p('a', 100)])]));
  assert.notEqual(a, empreinteDe('x', [e('1', [p('a', 101), p('b', 200)]), e('2', [p('c', 300)])]));
  assert.equal(motsDuBouton(32), 'Oui, envoyer ces 32 lignes');
});

test('le connecteur factice : numéro suffixé et comparaison au centime, chantier par chantier', () => {
  const c = creerConnecteurFactice();
  assert.deepEqual([c.numeroter('N', 0), c.numeroter('N', 1), c.numeroter('N', 2)], ['N', 'N-2', 'N-3']);
  const x = [{ cible_ref: 'a', montant_ht: 100 }, { cible_ref: 'b', montant_ht: 200 }];
  assert.equal(c.comparer(x, x), null);
  assert.match(c.comparer(x, [{ cible_ref: 'a', montant_ht: 200 }, { cible_ref: 'b', montant_ht: 100 }]), /^Chantier/);
  assert.match(c.comparer(x, [{ cible_ref: 'a', montant_ht: 100 }]), /^Montant/);
  assert.match(c.comparer(x, x.map((l) => ({ ...l, tache: 't' }))), /tâche/);
});

test('titulaires : la liste arrive par une fonction asynchrone, comme en production ; un autre compte ou une liste illisible = refus', async () => {
  const moi = { voie: 'navigateur', email: 'Alice@exemple.test' };
  const autre = { voie: 'navigateur', email: 'bob@exemple.test' };
  const adresse = 'https://logiciel.exemple.test/connexion';
  const demandes = [];
  const monter = (comptesTitulaires) => service({ comptesTitulaires, lireConfiguration: async () => ({ espace: 'espace-a' }),
    branchement: async () => ({ connecteur: null, client: {}, reglee: true, connectee: false, demarrer: async (qui) => { demandes.push(qui); return adresse; } }) });
  const etat = (peut_connecter) => ({ reglee: true, connectee: false, peut_connecter });

  // Le même fabricant de liste que functions/src/index.js, sur une fausse fiche.
  const s = monter(comptesDe('comptes_jerome_seul', async () => ({ comptes_jerome_seul: ['alice@exemple.test'] })));
  assert.deepEqual(await s.executer(moi, { action: 'envois_connexion' }), etat(true));
  assert.deepEqual(await s.executer(moi, { action: 'envois_connecter' }), { adresse_connexion: adresse });
  assert.deepEqual(await s.executer(autre, { action: 'envois_connexion' }), etat(false));
  await code(s.executer(autre, { action: 'envois_connecter' }), 'connexion_reservee');
  await code(s.executer(autre, { action: 'envois_regler_depart', depuis_le: '2026-01-01' }), 'depart_reserve');

  const panne = async () => { throw new Error('panne simulée'); };
  for (const illisible of [comptesDe('comptes_jerome_seul', panne), panne, async () => null, undefined]) {
    const x = monter(illisible);
    assert.deepEqual(await x.executer(moi, { action: 'envois_connexion' }), etat(false));
    await code(x.executer(moi, { action: 'envois_connecter' }), 'connexion_reservee');
    await code(x.executer(moi, { action: 'envois_regler_depart', depuis_le: '2026-01-01' }), 'depart_reserve');
  }
  assert.deepEqual(demandes, ['alice@exemple.test']);
});

test('titulaires : functions/src/index.js donne bien la fonction, pas un tableau', () => {
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  assert.match(index, /= creerServiceEnvois\(\{[\s\S]*?\n {2}comptesTitulaires: comptesJeromeSeul,\n[\s\S]*?\n\}\);/);
});
