// Gestes de l'assistant renvoyés ou mal datés : rien n'est fait deux fois, et la réponse dit ce qui a vraiment été écrit (données fictives en mémoire).
import './_fiche-essai.js';
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
import * as L from '../js/modules/crm/logique.js';
process.env.GCLOUD_PROJECT = 'chevalier-ia-os';

const JETON = `cia_${'C'.repeat(43)}`;
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });

const facture = (id, montant) => ({ id, libelle: id, montant, dateEnvoi: null, datePaiement: null, statut: 'a_payer' });
const PROJET = { id: 'pr-renvoi', titre: 'Projet fictif', phase: 'lancement', statut: 'actif', archive: false, factures: [facture('f1', 100)], documents: [] };

async function demarrer() {
  const collections = structuredClone(base);
  (collections.projets_projets ||= []).push(structuredClone(PROJET));
  const donnees = creerAccesMemoire(collections);
  // `entreDeux` : joué une seule fois, juste APRÈS la première lecture de la liste des projets (un second envoi arrive avant que le premier ait écrit).
  const croisement = { entreDeux: null };
  const lister = donnees.liste.bind(donnees);
  donnees.liste = async (nom, filtre) => {
    const docs = await lister(nom, filtre);
    if (nom === 'projets_projets' && croisement.entreDeux) {
      const geste = croisement.entreDeux;
      croisement.entreDeux = null;
      await geste();
    }
    return docs;
  };
  const secret = JSON.stringify([{ jeton: 'code', acteur: 'claude-code-jerome', profil: 'claude-code', empreinte: empreinte(JETON), actif: true }]);
  const horloge = () => MAINTENANT.getTime();
  const gestionnaire = creerGestionnaire({ magasin: creerMagasin({ lire: async () => secret, dureeCacheMs: 0 }), donnees, limiteur: creerLimiteur({ donnees, maintenant: horloge }), maintenant: horloge, journal: () => {} });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => { req.body = JSON.parse(Buffer.concat(m).toString('utf8')); gestionnaire(req, res); });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  let n = 0;
  const appeler = async (nom, args) => {
    const r = await fetch(`http://127.0.0.1:${serveur.address().port}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${JETON}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: nom, arguments: args } }),
    });
    const corps = await r.json();
    return { isError: !!corps.result?.isError || !!corps.error, texte: corps.result?.content?.[0]?.text ?? corps.error?.message };
  };
  return { appeler, croisement, liste: (nom) => collections[nom] ?? [] };
}

describe('assistant : gestes renvoyés, réponses fidèles', () => {
  test('GRV1 le projet d’une affaire gagnée demandé deux fois en même temps n’est créé qu’une fois', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = async () => assert.equal((await s.appeler('creer_projet_depuis_affaire', { affaireId: 'a2' })).isError, false);
    const r = await s.appeler('creer_projet_depuis_affaire', { affaireId: 'a2' });
    assert.equal(r.isError, true, r.texte);
    assert.equal(s.liste('projets_projets').filter((p) => p.affaireId === 'a2').length, 1);
  });

  test('GRV2 « marquer perdue » renvoyé à l’identique n’ajoute pas un second événement au fil', async () => {
    const s = await demarrer();
    const perdus = () => s.liste('crm_evenements').filter((e) => e.type === 'affaire_perdue').length;
    const args = { id: 'a1', raison: L.RAISONS_PERDUE[0], detail: 'trop tard' };
    assert.equal((await s.appeler('marquer_perdue', args)).isError, false);
    const avant = perdus();
    const r = await s.appeler('marquer_perdue', args);
    assert.equal(r.isError, false, r.texte);
    assert.match(r.texte, /Rien à changer/);
    assert.equal(perdus(), avant);
    // Sans redonner la précision : elle n'est pas effacée.
    assert.equal((await s.appeler('marquer_perdue', { id: 'a1', raison: args.raison })).isError, false);
    assert.equal(s.liste('crm_affaires').find((a) => a.id === 'a1').raisonPerdueDetail, 'trop tard');
    // Une précision corrigée s’enregistre toujours.
    assert.equal((await s.appeler('marquer_perdue', { ...args, detail: 'budget coupé' })).isError, false);
    assert.equal(s.liste('crm_affaires').find((a) => a.id === 'a1').raisonPerdueDetail, 'budget coupé');
  });

  test('GRV3 terminer avec impayé n’annonce abandonnées que les factures vraiment abandonnées', async () => {
    const s = await demarrer();
    s.liste('crm_parametres').find((x) => x.id === 'reglages').clotureBloquee = false; // clôture jamais bloquée : la facture reste « à payer »
    const r = await s.appeler('terminer_projet', { id: PROJET.id, impaye: { raison: 'client parti' } });
    assert.equal(r.isError, false, r.texte);
    const statut = s.liste('projets_projets').find((p) => p.id === PROJET.id).factures[0].statut;
    assert.equal(statut, 'a_payer');
    assert.deepEqual(JSON.parse(r.texte).abandonnees, []);
  });

  test('GRV4 un projet ne se crée pas avec une fin avant son début (aujourd’hui d’office)', async () => {
    const s = await demarrer();
    const n = s.liste('projets_projets').length;
    for (const [outil, args] of [['creer_projet', { titre: 'Fin passée', dateFin: '2020-01-15' }], ['creer_projet_depuis_affaire', { affaireId: 'a2', dateFin: '2020-01-15' }]]) {
      const r = await s.appeler(outil, args);
      assert.equal(r.isError, true, r.texte);
      assert.match(r.texte, /fin ne peut pas précéder/);
    }
    assert.equal(s.liste('projets_projets').length, n);
  });
});
