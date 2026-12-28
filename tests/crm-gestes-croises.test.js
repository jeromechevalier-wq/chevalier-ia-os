// Deux gestes de l'assistant qui se croisent sur une affaire (liens) ou une organisation (e-mail, téléphone ajoutés) : la liste est réécrite
// en entier, donc le second geste, calculé sur une lecture dépassée, doit être refusé et jamais effacer le premier (données fictives en
// mémoire, vrai serveur d'assistant).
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

const AFFAIRE = { id: 'aff-croise', titre: 'Affaire fictive', etape: 'prospect', statut: 'ouverte', archive: false, documents: [] };
const ORGA = { id: 'org-croise', nom: 'Société fictive', emails: [], email: '', telephones: [], telephone: '', archive: false };

async function demarrer() {
  const collections = structuredClone(base);
  (collections.crm_affaires ||= []).push(structuredClone(AFFAIRE));
  (collections.crm_organisations ||= []).push(structuredClone(ORGA));
  const donnees = creerAccesMemoire(collections);
  // `entreDeux` : joué une seule fois, juste APRÈS la première lecture de la fiche par l'outil (un autre geste arrive entre la lecture et l'écriture).
  const croisement = { entreDeux: null };
  const lire = donnees.document.bind(donnees);
  donnees.document = async (nom, id) => {
    const doc = await lire(nom, id);
    if ((id === AFFAIRE.id || id === ORGA.id) && croisement.entreDeux) {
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
  const reussir = async (nom, args) => { const r = await appeler(nom, args); assert.equal(r.isError, false, r.texte); return r; };
  const affaire = () => collections.crm_affaires.find((a) => a.id === AFFAIRE.id);
  const orga = () => collections.crm_organisations.find((o) => o.id === ORGA.id);
  return { appeler, reussir, croisement, affaire, orga };
}

const lien = (libelle) => ({ affaireId: AFFAIRE.id, libelle, url: `https://exemple.fr/${libelle}` });
const libelles = (s) => s.affaire().documents.map((d) => d.libelle);
const refuse = (r) => { assert.equal(r.isError, true, r.texte); assert.match(r.texte, /recommence/); };

describe('CRM : deux gestes croisés ne s’effacent pas', () => {
  test('CGC1 un lien joint à une affaire entre-temps n’est pas effacé par un second lien', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = () => s.reussir('joindre_lien', lien('plan'));
    refuse(await s.appeler('joindre_lien', lien('devis')));
    assert.deepEqual(libelles(s), ['plan']);
    // Rejoué après le refus, le geste passe et les deux liens sont là.
    await s.reussir('joindre_lien', lien('devis'));
    assert.deepEqual(libelles(s), ['plan', 'devis']);
  });

  test('CGC2 retirer un lien sur une liste dépassée n’efface pas le lien ajouté entre-temps', async () => {
    const s = await demarrer();
    await s.reussir('joindre_lien', lien('plan'));
    s.croisement.entreDeux = () => s.reussir('joindre_lien', lien('devis'));
    refuse(await s.appeler('retirer_document', { affaireId: AFFAIRE.id, url: 'https://exemple.fr/plan' }));
    assert.deepEqual(libelles(s), ['plan', 'devis']);
  });

  for (const [n, champ, liste, a, b] of [['CGC3', 'email', 'emails', 'a@exemple.fr', 'b@exemple.fr'], ['CGC4', 'telephone', 'telephones', '06 00 00 00 01', '06 00 00 00 02']]) {
    test(`${n} ${liste} d’une organisation : une valeur ajoutée entre-temps n’est pas effacée`, async () => {
      const s = await demarrer();
      s.croisement.entreDeux = () => s.reussir('modifier_organisation', { id: ORGA.id, [champ]: a });
      refuse(await s.appeler('modifier_organisation', { id: ORGA.id, [champ]: b }));
      assert.deepEqual(s.orga()[liste].map((x) => x.valeur), [a]);
      await s.reussir('modifier_organisation', { id: ORGA.id, [champ]: b });
      assert.deepEqual(s.orga()[liste].map((x) => x.valeur), [a, b]);
    });
  }

  test('CGC5 une liste complète donnée remplace toujours, sans refus (rien n’est calculé sur la lecture)', async () => {
    const s = await demarrer();
    s.croisement.entreDeux = () => s.reussir('modifier_organisation', { id: ORGA.id, ville: 'Manosque' });
    await s.reussir('modifier_organisation', { id: ORGA.id, emails: [{ valeur: 'c@exemple.fr', type: 'travail' }] });
    assert.equal(s.orga().ville, 'Manosque');
  });
});
