// La réserve des factures : « fichier absent » n'est pas « accès refusé » (functions/src/base/reserve-factures.js). Mécanique seulement, aucune vraie facture.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireFichierFacture, ligneJournalReserve, MESSAGES_RESERVE } from '../functions/src/base/reserve-factures.js';
import { creerStockageGcs, creerAccesBase } from '../functions/src/base/porte-base.js';
import { relireParCode, relireFacture } from '../functions/src/base/relecture-facture.js';
import { creerServiceRelectureCode, ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER } from '../functions/src/base/relecture-code-lot.js';
import { creerServiceRefaireCadres, ACTION_REFAIRE_CADRES } from '../functions/src/base/factures-reperes-refaire.js';
import { CONFIG, JEROME, F1, F2, facture, lecture, fauxMonde } from './faux-relecture-code.js';
import { fausseBase, cadre, CONFIG as CONFIG_CADRES } from './_refaire-cadres-base.js';

const ADMIN = 'administrateur@exemple.test';
const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const SECRET = 'compte@projet n\'a pas storage.objects.get sur seau-prive/factures/courrier/x.pdf';
const erreur = (code) => Object.assign(new Error(SECRET), { code });
const enPanne = (code) => ({ lire: async () => { throw erreur(code); } });
const reserve = (code) => (e) => { assert.equal(e.statut, 503); assert.equal(e.code, code); assert.equal(e.message, MESSAGES_RESERVE[code]); return true; };

describe('Réserve des factures : absent, refusée, injoignable', () => {
  test('1 lireFichierFacture : absent ou vide = null ; 401 et 403 = refusée ; le reste = injoignable ; ni chemin ni compte dans la phrase', async () => {
    assert.equal(await lireFichierFacture({ lire: async () => null }, 'b', 'x.pdf'), null);
    assert.equal(await lireFichierFacture({ lire: async () => ({ contenu: Buffer.alloc(0) }) }, 'b', 'x.pdf'), null);
    const vus = [];
    await lireFichierFacture({ lire: async (...a) => { vus.push(a); return { contenu: Buffer.from('x') }; } }, 'b', 'x.pdf');
    assert.deepEqual(vus, [['b', 'factures/x.pdf']]);
    for (const c of [401, 403, '403']) await assert.rejects(lireFichierFacture(enPanne(c), 'b', 'x.pdf'), reserve('reserve_refusee'));
    for (const c of [500, 'ECONNRESET', undefined]) await assert.rejects(lireFichierFacture(enPanne(c), 'b', 'x.pdf'), reserve('reserve_injoignable'));
  });

  test('2 le stockage réel : 404 = null sans journal ; 403 = une ligne de journal, sans secret ni chemin, et l\'erreur continue', async () => {
    const lignes = [];
    const stockage = (code) => creerStockageGcs({ noterReserve: (l) => lignes.push(l),
      obtenir: async () => ({ bucket: () => ({ file: () => ({ getMetadata: async () => { throw erreur(code); }, download: async () => { throw erreur(code); } }) }) }) });
    assert.equal(await stockage(404).lire('b', 'factures/x.pdf'), null);
    assert.deepEqual(lignes, []);
    await assert.rejects(stockage(403).lire('b', 'factures/x.pdf'), (e) => e.code === 403);
    assert.deepEqual(lignes, [{ severity: 'ERROR', evenement: 'reserve_lecture', code: 'reserve_refusee', cause: '403' }]);
    assert.equal(ligneJournalReserve(new Error(SECRET)).cause, 'Error');
  });

  test('3 relire par le code : réserve refusée = refus nommé, jamais « gardée, PDF introuvable », rien d\'écrit ; fichier absent = raison « fichier » comme avant', async () => {
    const monde = (plus = {}) => fauxMonde({ factures: { [F1]: facture(plus), [F2]: facture(plus) }, lu: { [F1]: lecture(), [F2]: lecture() } });
    const service = (m, stockage) => creerServiceRelectureCode({ lireConfiguration: async () => CONFIG, ouvrirConnexion: m.ouvrirConnexion, stockage, lireFacture: m.lireFacture,
      comptesJerome: [JEROME], versionRegles: async () => 'abcdef012345' });
    const ecran = { voie: 'navigateur', email: JEROME };
    for (const action of [ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER]) {
      const m = monde();
      const r = await service(m, enPanne(403)).executer(ecran, { action, factures: [F1, F2] });
      assert.deepEqual(r.factures.map((f) => f.refus), ['reserve_refusee', 'reserve_refusee']);
      assert.equal(r.totaux.refus.reserve_refusee, 2);
      assert.equal(r.totaux.raisons.fichier, 0);
      assert.deepEqual([m.ecritures.scans.length, m.ecritures.fiches.length, m.ecritures.journaux.length], [0, 0, 0]);
    }
    const absent = monde({ sansFichier: true });
    const r = await service(absent, absent.stockage).executer(ecran, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] });
    assert.deepEqual(r.factures[0].raisons, ['fichier']);
    const m = monde();
    const commun = { lireFacture: m.lireFacture, acces: creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion }), robot: { voie: 'robot_lecture', utilisateur: 'robot:lecture' }, config: CONFIG,
      factureId: F1, qui: JEROME, parOu: 'ecran', stockage: enPanne(500), espace: null };
    await assert.rejects(relireParCode({ ...commun, routine: { voie: 'routine', utilisateur: 'robot:routine' } }), reserve('reserve_injoignable'));
    await assert.rejects(relireFacture({ ...commun, stockage: enPanne(403) }), reserve('reserve_refusee'));
  });

  test('4 refaire les cadres : réserve refusée = « non traitée » avec sa raison et sa phrase, jamais « sans PDF » ; fichier absent = comme avant', async () => {
    for (const [stockage, attendu] of [[enPanne(403), ['non_traitee', 'reserve_refusee', MESSAGES_RESERVE.reserve_refusee]], [{ lire: async () => null }, ['pdf_sans_positions', undefined, undefined]]]) {
      const base = fausseBase();
      const id = base.ajouterFacture();
      const garde = base.poser(id, cadre('ligne', 1));
      const s = creerServiceRefaireCadres({ lireConfiguration: async () => CONFIG_CADRES, ouvrirConnexion: base.ouvrirConnexion, stockage, comptes: [ADMIN] });
      const r = await s.executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_REFAIRE_CADRES, facture_id: id, niveau: 'ajouter' });
      assert.deepEqual([r.lignes[0].lecture, r.lignes[0].raison, r.lignes[0].message], attendu);
      assert.equal(r.totaux.non_traitees, attendu[1] ? 1 : 0);
      assert.deepEqual(base.actifs(id).map((c) => c.id), [garde]);
      assert.deepEqual(base.ecritures, []);
    }
  });

  test('5 le serveur de l\'assistant : 512 Mio et 120 s, chez nous et sur la plateforme clients ; la phrase des deux outils dit la réserve', () => {
    const bloc = lire('functions/src/index.js').split('export const mcp = onRequest(')[1].split('export const porte ')[0];
    assert.match(bloc, /memory: '512MiB'/);
    assert.match(bloc, /timeoutSeconds: 120/);
    assert.match(lire('functions-plateforme/src/index.js').split('export const mcpclients')[1].slice(0, 200), /memory: '512MiB', timeoutSeconds: 120/);
    assert.equal(lire('functions/src/base/assistant-achats.js').split('phraseReserve(').length - 1, 2);
  });
});
