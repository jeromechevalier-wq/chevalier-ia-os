// Deux gestes qui se croisent sur un projet (factures, liens) : la liste est réécrite en entier, donc le second geste, calculé sur une
// lecture dépassée, doit être refusé et jamais effacer le premier (données fictives en mémoire, vrai serveur d'assistant).
import './_fiche-essai.js';
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
process.env.GCLOUD_PROJECT = 'chevalier-ia-os';

const JETON = `cia_${'C'.repeat(43)}`;
const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });

const facture = (id, montant) => ({ id, libelle: id, montant, dateEnvoi: null, datePaiement: null, statut: 'a_payer' });
const PROJET = { id: 'pr-croise', titre: 'Projet fictif', phase: 'lancement', statut: 'actif', archive: false, factures: [facture('f1', 100)], documents: [] };

async function demarrer() {
  const collections = structuredClone(base);
  (collections.projets_projets ||= []).push(structuredClone(PROJET));
  const donnees = creerAccesMemoire(collections);
  // `entreDeux` : joué une seule fois, juste APRÈS la première lecture du projet par l'outil (un autre geste arrive entre la lecture et l'écriture).
  const croisement = { entreDeux: null };
  const lire = donnees.document.bind(donnees);
  donnees.document = async (nom, id) => {
    const doc = await lire(nom, id);
    if (nom === 'projets_projets' && croisement.entreDeux) {
      const geste = croisement.entreDeux;
      croisement.entreDeux = null;
      await geste();
    }
    return doc;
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
  const projet = () => collections.projets_projets.find((p) => p.id === PROJET.id);
  return { appeler, croisement, projet };
}

describe('projets : deux gestes croisés ne s’effacent pas', () => {
  test('PGC1 une facture ajoutée entre-temps n’est pas effacée par un second ajout', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = async () => assert.equal((await s.appeler('ajouter_facture', { projetId: PROJET.id, montant: 200 })).isError, false);
    const r = await s.appeler('ajouter_facture', { projetId: PROJET.id, montant: 300 });
    assert.equal(r.isError, true, r.texte);
    assert.match(r.texte, /recommence/);
    assert.deepEqual(s.projet().factures.map((f) => f.montant), [100, 200]);
    // Rejoué après le refus, le geste passe et les trois factures sont là.
    assert.equal((await s.appeler('ajouter_facture', { projetId: PROJET.id, montant: 300 })).isError, false);
    assert.deepEqual(s.projet().factures.map((f) => f.montant), [100, 200, 300]);
  });

  test('PGC2 « facture payée » calculé sur une liste dépassée n’efface pas la facture ajoutée entre-temps', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = async () => { await s.appeler('ajouter_facture', { projetId: PROJET.id, montant: 200 }); };
    const r = await s.appeler('marquer_facture_payee', { projetId: PROJET.id, factureId: 'f1' });
    assert.equal(r.isError, true, r.texte);
    assert.deepEqual(s.projet().factures.map((f) => [f.montant, f.statut]), [[100, 'a_payer'], [200, 'a_payer']]);
  });

  test('PGC3 un projet ne se termine pas sur une liste de factures dépassée', async () => {
    const s = await demarrer();
    s.projet().factures = [];
    s.croisement.entreDeux = async () => { await s.appeler('ajouter_facture', { projetId: PROJET.id, montant: 200 }); };
    const r = await s.appeler('terminer_projet', { id: PROJET.id });
    assert.equal(r.isError, true, r.texte);
    assert.equal(s.projet().statut, 'actif');
  });

  test('PGC4 un lien joint entre-temps n’est pas effacé par un second lien', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = async () => { await s.appeler('joindre_lien', { projetId: PROJET.id, libelle: 'Plan', url: 'https://exemple.fr/plan' }); };
    const r = await s.appeler('joindre_lien', { projetId: PROJET.id, libelle: 'Devis', url: 'https://exemple.fr/devis' });
    assert.equal(r.isError, true, r.texte);
    assert.deepEqual(s.projet().documents.map((d) => d.libelle), ['Plan']);
  });
});
