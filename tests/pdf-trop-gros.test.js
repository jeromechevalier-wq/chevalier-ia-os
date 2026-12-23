// T58 (23/12/2026) : un PDF de facture de plus de 10 Mo donne la MÊME phrase claire à toutes les portes d'entrée. Données inventées, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifierMetadonnees, MESSAGES } from '../js/modules/achatsfactures/upload.js';
import { texteNonGardee } from '../js/modules/courrier/logique.js';
import { creerServiceAjout, verifierPdf } from '../functions/src/base/ajout-facture.js';
import { rangerPieces } from '../functions/src/base/courrier-base.js';
import { pieceRendue, COLONNES_LISTE } from '../functions/src/base/assistant-courrier.js';
import { creerGestionnaireDepot, emettreLienDepot } from '../functions/src/coeur/depot-lien.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';

const MO = 1024 * 1024;
const PHRASE = 'Ce PDF fait 14 Mo : c’est trop gros (maximum 10 Mo). Réduis-le ou scanne-le en moins haute qualité.';
const SANS_TAILLE = 'Ce PDF est trop gros (maximum 10 Mo). Réduis-le ou scanne-le en moins haute qualité.';
const LIGNE = { nom_fichier: 'facture-inventee.pdf', type_mime: 'application/pdf', taille_octets: 14 * MO, raison_non_gardee: 'trop_lourde' };

describe('T58 PDF de plus de 10 Mo : la même phrase à toutes les portes', () => {
  test('T58.1 « + Facture » (écran) : la phrase avec la taille ; 10 Mo tout juste passe ; juste au-dessus, jamais « fait 10 Mo, maximum 10 Mo »', () => {
    const f = (size) => verifierMetadonnees({ name: 'facture.pdf', type: 'application/pdf', size });
    assert.equal(f(14 * MO), PHRASE);
    assert.equal(f(10 * MO), null);
    assert.equal(f(10 * MO + 1), SANS_TAILLE);
    assert.equal(MESSAGES.trop_gros, SANS_TAILLE);
  });

  test('T58.2 porte du serveur : la question (taille seule) et le fichier disent la vraie raison, pas « Demande invalide »', async () => {
    const service = creerServiceAjout({ lireConfiguration: async () => ({}), ouvrirConnexion: async () => { throw new Error('jamais ouverte'); }, stockage: {}, lireSecret: async () => 'x' });
    const question = (taille) => service.executer({ voie: 'navigateur', email: 'lea@exemple.test' }, { action: 'achats_ajouter_facture', taille, empreinte: 'a'.repeat(64) });
    await assert.rejects(question(14 * MO), (e) => e.statut === 413 && e.code === 'trop_gros' && e.message === PHRASE);
    await assert.rejects(question(0), (e) => e.code === 'demande_invalide');
    assert.throws(() => verifierPdf(Buffer.alloc(14 * MO)), (e) => e.statut === 413 && e.message === PHRASE);
  });

  test('T58.3 e-mail relevé : la pièce est écartée, et le Courrier dit pourquoi et quoi faire', async () => {
    const [ligne] = await rangerPieces({ stockage: {}, bucket: 'b' }, '1', 'cle', [{ nom: LIGNE.nom_fichier, type: 'application/pdf', contenu: Buffer.alloc(14 * MO), taille: 100 }]);
    assert.deepEqual([ligne.raison_non_gardee, ligne.fichier_path], ['trop_lourde', null]);
    assert.equal(texteNonGardee(ligne), `${PHRASE} Il n’a pas été enregistré.`);
    assert.equal(texteNonGardee({ ...LIGNE, type_mime: 'application/octet-stream', taille_octets: String(14 * MO) }), `${PHRASE} Il n’a pas été enregistré.`, 'reconnu à son nom ; taille rendue en texte');
    assert.equal(texteNonGardee({ ...LIGNE, taille_octets: null }), `${SANS_TAILLE} Il n’a pas été enregistré.`, 'taille inconnue');
    assert.equal(texteNonGardee({ ...LIGNE, nom_fichier: 'photos.zip', type_mime: 'application/zip' }), 'Pièce jointe trop lourde (14 Mo, au-delà de 10 Mo) : non enregistrée', 'pas un PDF : inchangé');
    assert.equal(texteNonGardee({ ...LIGNE, raison_non_gardee: null }), null);
  });

  test('T58.4 assistant qui lit le Courrier : la même phrase que l’écran ; rien de plus pour une pièce gardée', () => {
    assert.ok(COLONNES_LISTE.includes('taille_octets'));
    assert.equal(pieceRendue(LIGNE).message_non_gardee, `${PHRASE} Il n’a pas été enregistré.`);
    assert.equal('message_non_gardee' in pieceRendue({ ...LIGNE, raison_non_gardee: null }), false);
  });

  test('T58.5 lien d’envoi de l’assistant : la page le dit avant l’envoi, le serveur le redit, le lien ressert', async () => {
    const donnees = creerAccesMemoire({});
    const maintenant = Date.UTC(2026, 11, 23);
    const recus = [];
    const gerer = creerGestionnaireDepot({ donnees: () => donnees, stockage: {}, maintenant: () => maintenant, deposerAchat: async ({ octets }) => { recus.push(octets.length); return { statut: 200, corps: { ok: true }, rendreLien: false }; } });
    const jeton = await emettreLienDepot({ donnees, genre: 'depot_achat', email: 'lea@exemple.test', acteur: 'essai', maintenant });
    const appeler = async (method, rawBody) => { const res = { setHeader() {}, end(c) { this.corps = c; } }; await gerer({ method, url: `/depot/${jeton}?nom=facture.pdf`, rawBody }, res); return res; };
    const page = (await appeler('GET')).corps;
    const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
    // Le script de la page, joué avec un faux document : un gros fichier n'est jamais envoyé.
    const elements = Object.fromEntries(['f', 'b', 'm'].map((id) => [id, { files: [], ecoute: {}, addEventListener(n, g) { this.ecoute[n] = g; } }]));
    let envois = 0;
    new Function('document', 'fetch', 'location', script)({ getElementById: (id) => elements[id] }, () => { envois += 1; return new Promise(() => {}); }, { pathname: '/depot/x' });
    elements.f.files = [{ name: 'facture.pdf', size: 40 * MO }];
    elements.b.ecoute.click();
    assert.deepEqual([envois, elements.m.textContent, elements.m.className], [0, SANS_TAILLE, ''], 'dit en gris, jamais en rouge');
    elements.f.files = [{ name: 'facture.pdf', size: 10 * MO }];
    elements.b.ecoute.click();
    assert.equal(envois, 1);
    const gros = await appeler('PUT', Buffer.alloc(14 * MO));
    assert.deepEqual([gros.statusCode, JSON.parse(gros.corps).erreur, recus.length], [413, PHRASE, 0]);
    assert.equal((await appeler('PUT', Buffer.alloc(200))).statusCode, 200, 'le lien servait encore');
  });

  test('T58.6 une seule limite et une seule phrase dans le code des factures', () => {
    for (const f of ['js/modules/achatsfactures/upload.js', 'js/modules/courrier/logique.js', 'functions/src/base/ajout-facture.js', 'functions/src/base/assistant-achats.js', 'functions/src/base/courrier-base.js', 'functions/src/base/lecture-factures/pdf.js']) {
      const code = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      assert.ok(!/= 10 \* 1024 \* 1024|Ce PDF est trop gros/.test(code), f);
    }
  });
});
