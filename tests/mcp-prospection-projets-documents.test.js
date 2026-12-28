// Portes de l'assistant des modules Prospection, Projets et Documents : mêmes effets que l'écran et saisies impossibles refusées (données fictives en mémoire).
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

const JETONS = { lecteur: `cia_${'L'.repeat(43)}`, biblio: `cia_${'H'.repeat(43)}`, code: `cia_${'C'.repeat(43)}` };
const entree = (jeton, nom, profil, extra = {}) => ({ jeton: nom, acteur: nom, profil, empreinte: empreinte(jeton), actif: true, ...extra });
const REGLAGES = { id: 'etiquettes', items: [{ id: 'chaud', nom: 'Prospect chaud', ordre: 1 }] };

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });

/** Démarre un serveur MCP complet (jetons, plafonds, moteur d'écriture) sur des données fraîches. */
async function demarrer({ limites = {}, jetonsExtra = {}, stockage = null, lienDepot = false } = {}) {
  const collections = structuredClone(base);
  collections.crm_parametres.push(structuredClone(REGLAGES), { id: 'offres', items: [{ id: 'o1', nom: 'Site vitrine', ordre: 1 }] });
  const donnees = creerAccesMemoire(collections);
  const horloge = { t: MAINTENANT.getTime() };
  const lignesJournal = [];
  const secret = JSON.stringify([
    entree(JETONS.lecteur, 'lecteur-essai', 'lecteur'),
    entree(JETONS.biblio, 'hermes-bibliothecaire', 'bibliothecaire', jetonsExtra.biblio),
    entree(JETONS.code, 'claude-code-jerome', 'claude-code', jetonsExtra.code),
  ]);
  const magasin = creerMagasin({ lire: async () => secret, dureeCacheMs: 0 });
  const limiteur = creerLimiteur({ donnees, maintenant: () => horloge.t });
  const gestionnaire = creerGestionnaire({ magasin, donnees, limiteur, stockage, lienDepot, maintenant: () => horloge.t, journal: (e) => lignesJournal.push(e) });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      const texte = Buffer.concat(m).toString('utf8');
      try { req.body = texte ? JSON.parse(texte) : undefined; } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  const url = `http://127.0.0.1:${serveur.address().port}/mcp`;
  let n = 0;
  const brut = (jeton, methode, params) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(jeton ? { Authorization: `Bearer ${JETONS[jeton] ?? jeton}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: methode, params }),
  });
  /** Appelle un outil : { isError, texte, data } (data = JSON de la réponse quand elle en est). */
  const appeler = async (jeton, nom, args = {}) => {
    const r = await brut(jeton, 'tools/call', { name: nom, arguments: args });
    const corps = await r.json();
    if (corps.error) return { isError: true, texte: corps.error.message, erreurProtocole: true };
    const texte = corps.result.content?.[0]?.text ?? '';
    let data;
    try { data = JSON.parse(texte); } catch { data = undefined; }
    return { isError: !!corps.result.isError, texte, data };
  };
  /** Suppression en deux temps (double confirmation) : aperçu, puis rappel avec le code. Rend la réponse du second appel (ou du premier s'il est refusé). */
  const supprimer = async (jeton, nom, args) => {
    const apercu = await appeler(jeton, nom, args);
    if (apercu.isError) return apercu;
    assert.equal(apercu.data.apercu, true, apercu.texte);
    return appeler(jeton, nom, { ...args, codeConfirmation: apercu.data.code });
  };
  const vue = () => Object.fromEntries(Object.entries(collections).filter(([k]) => !['crm_audit', 'crm_audit_avant', 'mcp_limites', 'mcp_codes'].includes(k)).map(([k, v]) => [k, structuredClone(v).sort((a, b) => a.id.localeCompare(b.id))]));
  return { collections, donnees, appeler, supprimer, brut, horloge, lignesJournal, vue, doc: (nom, id) => collections[nom]?.find((d) => d.id === id) };
}
const ok = (r) => { assert.equal(r.isError, false, r.texte); return r.data; };
const refuse = (r, motif) => { assert.equal(r.isError, true, `devait être refusé : ${r.texte}`); if (motif) assert.match(r.texte, motif); };
const nouveauProjet = async (s) => ok(await s.appeler('code', 'creer_projet', { titre: 'Projet fictif' })).id;
const lignesDocument = (s, champ, id) => (s.collections.crm_evenements || []).filter((e) => e.type === 'document' && e[champ] === id).map((e) => e.texte);

describe('Documents : le fil dit ce qui est joint ou retiré, comme à l’écran', () => {
  test('1. joindre_lien puis retirer_document sur une affaire', async () => {
    const s = await demarrer();
    ok(await s.appeler('code', 'joindre_lien', { affaireId: 'a1', url: 'https://exemple.test/plan', libelle: 'Plan' }));
    ok(await s.appeler('code', 'retirer_document', { affaireId: 'a1', url: 'https://exemple.test/plan' }));
    assert.deepEqual(lignesDocument(s, 'affaireId', 'a1'), ['Document joint : Plan', 'Document retiré : Plan']);
  });
  test('2. même chose sur un projet', async () => {
    const s = await demarrer();
    const id = await nouveauProjet(s);
    ok(await s.appeler('code', 'joindre_lien', { projetId: id, url: 'https://exemple.test/plan', libelle: 'Plan' }));
    ok(await s.appeler('code', 'retirer_document', { projetId: id, index: 0 }));
    assert.deepEqual(lignesDocument(s, 'projetId', id), ['Document joint : Plan', 'Document retiré : Plan']);
  });
});

describe('Saisies impossibles à l’écran : refusées, rien d’écrit', () => {
  test('3. une date qui n’existe pas (31 février)', async () => {
    const s = await demarrer();
    const id = await nouveauProjet(s);
    const avant = s.vue();
    const j = '2026-02-31';
    for (const [outil, args] of [
      ['creer_activite', { affaireId: 'a1', date: j }], ['creer_projet', { titre: 'Autre', dateDebut: j }], ['modifier_projet', { id, dateFin: '2027-02-31' }],
      ['creer_projet_depuis_affaire', { affaireId: 'a2', dateDebut: j }], ['ajouter_livrable_projet', { projetId: id, titre: 'Maquette', date: j }],
      ['ajouter_facture', { projetId: id, montant: 100, dateEnvoi: j }],
    ]) refuse(await s.appeler('code', outil, args), /date/i);
    assert.deepEqual(s.vue(), avant);
    ok(await s.appeler('code', 'creer_activite', { affaireId: 'a1', date: '2028-02-29' }));
  });
  test('3 bis. lire_audit : « depuis » un jour qui n’existe pas est refusé, pas reporté au mois suivant', async () => {
    const s = await demarrer();
    for (const depuis of ['2026-02-31', '2026-13-01', '2026-04-31T10:00', '2027-02-29']) refuse(await s.appeler('code', 'lire_audit', { depuis }), /illisible/);
    for (const depuis of ['2028-02-29', '2026-12-31', '2026-02-28T23:30', '2026-03-01T00:00:00Z', '2026-03-01T00:00:00+01:00']) ok(await s.appeler('code', 'lire_audit', { depuis }));
  });
  test('4. une heure qui n’existe pas (25:99)', async () => {
    const s = await demarrer();
    const id = await nouveauProjet(s);
    const avant = s.vue();
    refuse(await s.appeler('code', 'creer_activite', { affaireId: 'a1', heure: '25:99' }), /n’existe pas/);
    refuse(await s.appeler('code', 'ajouter_livrable_projet', { projetId: id, titre: 'Maquette', heure: '24:00' }), /n’existe pas/);
    assert.deepEqual(s.vue(), avant);
    ok(await s.appeler('code', 'creer_activite', { affaireId: 'a1', heure: '23:59' }));
  });
});
