// Répertoire cœur, PR C2 : la fonction appelable `crmsqlBase` (functions/src/crmsqlbase-appel.js), avec un faux service. Contrôle du compte côté serveur AVANT le service,
// voie toujours « navigateur », essai à blanc par l'en-tête seulement, erreurs rendues avec `details.code`, journal en liste blanche. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { creerAppelCrmsqlBase, enErreurAppelCrmsqlBase, ligneDeJournalCrmsqlBase, CODES_APPEL_CRMSQL } from '../functions/src/crmsqlbase-appel.js';
import { ErreurCrmsqlBase, REFUS_CRMSQL } from '../functions/src/base/crmsql-base.js';

const EMAIL = 'personne-a@exemple.test';
const MENTIONS = { email: EMAIL, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' };
const requete = (token, data, entetes) => ({ auth: token ? { uid: 'u1', token } : undefined, data, rawRequest: { headers: entetes ?? {} } });
const code = (c) => (e) => { assert.equal(e.code, c, e.message); return true; };

function appelDe({ executer = async () => ({ ok: true }), comptes = [EMAIL] } = {}) {
  const vus = [];
  const journal = [];
  const service = { executer: async (appelant, demande) => { vus.push({ appelant, demande }); return executer(appelant, demande); } };
  return { appel: creerAppelCrmsqlBase({ service, comptes, journal: (e) => journal.push(e) }), vus, journal };
}

describe('C2.27 la fonction appelable', () => {
  test('sans connexion, e-mail non vérifié ou compte non autorisé : refus avant le service', async () => {
    const a = appelDe();
    await assert.rejects(a.appel(requete(null, { action: 'choix_avec_qui' })), code('unauthenticated'));
    await assert.rejects(a.appel(requete({ ...MENTIONS, email_verified: false }, { action: 'choix_avec_qui' })), code('permission-denied'));
    await assert.rejects(a.appel(requete({ ...MENTIONS, email: 'intrus@exemple.test' }, { action: 'choix_avec_qui' })), code('permission-denied'));
    await assert.rejects(a.appel(requete({ ...MENTIONS, email: 'intrus@exemple.test' }, { action: 'choix_avec_qui' })), (e) => !/devis/i.test(e.message));
    assert.equal(a.vus.length, 0);
    assert.equal(a.journal.length, 4);
    assert.ok(a.journal.every((j) => j.statut === 'refus'));
  });
  test('la voie est écrite par le serveur (jamais lue dans la demande) ; les mentions sont celles du jeton', async () => {
    const a = appelDe();
    await a.appel(requete(MENTIONS, { action: 'choix_avec_qui', voie: 'n8n' }));
    assert.equal(a.vus[0].appelant.voie, 'navigateur');
    assert.equal(a.vus[0].appelant.email, EMAIL);
    assert.equal(a.vus[0].appelant.mentions.espace_base, 'espace-essai');
    assert.equal(a.vus[0].appelant.aBlanc, undefined);
  });
  test('essai à blanc : demandé par l\'en-tête seulement ; une valeur autre que « true » est refusée sans appeler le service ; jamais par la demande', async () => {
    const a = appelDe();
    await a.appel(requete(MENTIONS, { action: 'choix_avec_qui' }, { 'x-porte-essai-a-blanc': 'true' }));
    const b = appelDe();
    await b.appel(requete(MENTIONS, { action: 'choix_avec_qui', a_blanc: true }));
    assert.equal(b.vus[0].appelant.aBlanc, undefined);
    const c = appelDe();
    await assert.rejects(c.appel(requete(MENTIONS, { action: 'choix_avec_qui' }, { 'x-porte-essai-a-blanc': 'oui' })), code('invalid-argument'));
    assert.equal(c.vus.length, 0);
  });
  test('trois refus rendent already-exists mais portent un details.code distinct ; fiche_existante suit le refus de doublon', () => {
    const noms = Object.entries(REFUS_CRMSQL).filter(([, r]) => r.appel === 'already-exists').map(([d]) => d);
    assert.ok(noms.length >= 3);
    const fiche = { genre: 'organisation', id: '00000000-0000-4000-8000-000000000009', nom: 'Société A', archivee: false };
    const e = enErreurAppelCrmsqlBase(new ErreurCrmsqlBase('doublon_nom', REFUS_CRMSQL.doublon_nom.message, { fiche_existante: fiche }));
    assert.equal(e.code, 'already-exists');
    assert.deepEqual(e.details, { code: 'doublon_nom', fiche_existante: fiche });
    const f = enErreurAppelCrmsqlBase(new ErreurCrmsqlBase('modifie_entre_temps', REFUS_CRMSQL.modifie_entre_temps.message));
    assert.deepEqual(f.details, { code: 'modifie_entre_temps' });
    assert.equal(enErreurAppelCrmsqlBase(new Error('autre')), null);
    assert.equal(enErreurAppelCrmsqlBase(new ErreurCrmsqlBase('code_inconnu_du_tableau', 'x')).code, 'failed-precondition');
    for (const c of ['pas_branchee', 'pas_installe', 'acces_refuse', 'voie_refusee', 'demande_invalide', 'base', 'essai_a_blanc_refuse']) assert.ok(Object.hasOwn(CODES_APPEL_CRMSQL, c), c);
    assert.equal(CODES_APPEL_CRMSQL.base, 'unavailable');
  });
  test('une erreur du service est rendue en HttpsError ; une erreur inconnue devient « internal » sans le texte d\'origine', async () => {
    const a = appelDe({ executer: async () => { throw new ErreurCrmsqlBase('pas_installe', 'Le répertoire des fiches n\'est pas encore installé dans la base.'); } });
    await assert.rejects(a.appel(requete(MENTIONS, { action: 'choix_avec_qui' })), (e) => { assert.equal(e.code, 'failed-precondition'); assert.equal(e.details.code, 'pas_installe'); return true; });
    const b = appelDe({ executer: async () => { throw new Error('mot de passe de la base : abc'); } });
    await assert.rejects(b.appel(requete(MENTIONS, { action: 'choix_avec_qui' })), (e) => { assert.equal(e.code, 'internal'); assert.ok(!/abc/.test(e.message)); return true; });
    assert.equal(b.journal.at(-1).statut, 'erreur');
  });
  test('le journal ne garde que action, statut, code, durée (aucun e-mail, identifiant ni valeur)', () => {
    const l = JSON.parse(ligneDeJournalCrmsqlBase({ action: 'creer_personne', statut: 'refus', code: 'doublon_nom', dureeMs: 12, email: EMAIL, id: 'x', nom: 'Société A' }));
    assert.deepEqual(Object.keys(l).sort(), ['action', 'code', 'dureeMs', 'message', 'severity', 'statut']);
    assert.equal(JSON.parse(ligneDeJournalCrmsqlBase({ action: 'a', statut: 'erreur' })).severity, 'ERROR');
  });
});
