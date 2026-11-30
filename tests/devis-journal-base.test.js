// Limite 9 du mode SQL (30/11/2026) : lignes du journal du catalogue (rendues par lire_journal_catalogue) mises à la forme du Journal de Firebase
// (js/modules/devis/journal-base.js, pur). Le nom de chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  lignesJournalDepuisBase, copieEcran, actionDe, viaDe, operationIdBase, sourceJournalCatalogueBase, LIBELLES_JOURNAL_BASE, AVIS_JOURNAL_BASE, aideJournalBase, OUTIL_JOURNAL_BASE,
} from '../js/modules/devis/journal-base.js';
import { depuisBase } from '../js/modules/devisbase/types-base.js';
import * as L from '../js/modules/crm/logique.js';

const A1 = '00000000-0000-4000-8000-000000000011';
const A2 = '00000000-0000-4000-8000-000000000012';
const F1 = '00000000-0000-4000-8000-000000000001';
const Q1 = '2026-11-29T09:00:00.100Z';
const Q2 = '2026-11-29T08:00:00.200Z';
const EMAIL = 'lea@exemple.fr';
const article = (champs = {}) => ({ id: A1, libelle: 'Colle carrelage', unite: 'sac', prixAchat: 100, code: 'C2', tauxTva: 20, type: 'type01', prixVenteForce: null, marge: null,
  reference: null, marque: null, familleId: F1, urlSource: null, actif: true, creeLe: Q2, modifieLe: Q2, ...champs });
const ligne = (id, champs = {}) => ({ id: String(id), table: 'articles_vente', enregistrementId: A1, action: 'update', qui: EMAIL, parOu: 'ecran', quand: Q1,
  avant: article(), apres: article({ prixAchat: 120 }), ...champs });
const CTX = { typeEcran: depuisBase, idFamille: (u) => (u === F1 ? 'famille-1' : undefined), libelleArticle: (id) => (id === A1 ? 'Colle carrelage' : undefined) };

describe('9-2 et 9-3 : une opération lisible, avec les noms de champs de 0.1', () => {
  test('9-2 noms de champs de 0.1 : prixAchat 100 → 120 dans le tableau Champ / Avant / Après ; modifieLe et creeLe retirés ; famille, type et unité traduits', () => {
    const [l] = lignesJournalDepuisBase([ligne(7)], CTX);
    assert.deepEqual(L.differencesJournal(l.copie.avant, l.copie.apres), [{ champ: 'prixAchat', avant: 100, apres: 120 }]);
    assert.deepEqual(l.champsModifies, ['prixAchat']);
    assert.ok(!('modifieLe' in l.copie.apres) && !('creeLe' in l.copie.apres));
    assert.equal(l.copie.apres.familleId, 'famille-1');
    assert.equal(l.copie.apres.type, depuisBase('type01'));
    assert.equal(copieEcran('articles_vente', article({ unite: 'm2' }), CTX).unite, 'm²');
    // nombres de la base en texte → nombres ; un type ou une valeur inconnus restent bruts, jamais d'erreur (anciennes lignes, migration)
    assert.equal(copieEcran('articles_vente', article({ prixAchat: '12.50', type: 'ancien_nom' }), CTX).prixAchat, 12.5);
    assert.equal(copieEcran('articles_vente', article({ type: 'ancien_nom', prixAchat: 'n/a' }), CTX).type, 'ancien_nom');
    assert.equal(copieEcran('articles_vente', article({ prixAchat: 'n/a' }), CTX).prixAchat, 'n/a');
    assert.equal(copieEcran('articles_vente', null, CTX), null);
  });
  test('9-3 libellés : article du catalogue, famille d’articles, composant d’ouvrage, lien vers un article interne ; création, modification, désactivation, réactivation', () => {
    assert.deepEqual(Object.keys(LIBELLES_JOURNAL_BASE), ['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references']);
    assert.equal(LIBELLES_JOURNAL_BASE.articles_vente[0], 'article du catalogue');
    const cas = [
      [ligne(1, { action: 'insert', avant: null }), 'creer', 'Création'],
      [ligne(2), 'modifier', 'Modification'],
      [ligne(3, { apres: article({ actif: false }) }), 'desactiver', 'Désactivation'],
      [ligne(4, { avant: article({ actif: false }), apres: article() }), 'reactiver', 'Réactivation'],
    ];
    for (const [l, action, libelle] of cas) {
      const [r] = lignesJournalDepuisBase([l], CTX);
      assert.equal(r.action, action, l.id);
      assert.equal(L.libelleActionJournal(r.action), libelle);
      assert.equal(r.docId, 'Colle carrelage');
      assert.equal(r.collection, 'articles_vente');
      assert.equal(r.outil, OUTIL_JOURNAL_BASE);
    }
    const [creation] = lignesJournalDepuisBase([cas[0][0]], CTX);
    assert.equal(creation.copie.avant, null);
    assert.deepEqual(creation.champsModifies, []);
    // famille : son id de départ (cle_depart), son nom comme document ; composant : le libellé de l'ouvrage ; lien : le libellé de l'article de vente
    const [fam] = lignesJournalDepuisBase([ligne(5, { table: 'familles_articles', enregistrementId: F1, avant: { id: F1, nom: 'Fournitures', cleDepart: 'famille-1', type: 'type01', actif: true },
      apres: { id: F1, nom: 'Fournitures et pose', cleDepart: 'famille-1', type: 'type01', actif: true } })], CTX);
    assert.deepEqual([fam.docId, fam.copie.apres.id, fam.action], ['Fournitures et pose', 'famille-1', 'modifier']);
    assert.deepEqual(L.differencesJournal(fam.copie.avant, fam.copie.apres), [{ champ: 'nom', avant: 'Fournitures', apres: 'Fournitures et pose' }]);
    const [comp] = lignesJournalDepuisBase([ligne(6, { table: 'articles_vente_composants', enregistrementId: A2, action: 'insert', avant: null,
      apres: { id: A2, articleComposeId: A1, composantId: A2, quantite: '2.5', ordre: 1, actif: true } })], CTX);
    assert.deepEqual([comp.docId, comp.copie.apres.articleId, comp.copie.apres.quantite], ['Colle carrelage', A2, 2.5]);
    const [lien] = lignesJournalDepuisBase([ligne(8, { table: 'articles_vente_references', enregistrementId: A2, avant: { articleVenteId: A1, actif: true }, apres: { articleVenteId: A1, actif: false } })], CTX);
    assert.deepEqual([lien.docId, lien.action], ['Colle carrelage', 'desactiver']);
    // résumé de l'opération (même fonction que Firebase) avec les libellés déclarés
    const ops = L.grouperJournal(lignesJournalDepuisBase([ligne(2)], CTX));
    assert.equal(ops.length, 1);
    assert.match(ops[0].resume, /^Modification de 1 /);
  });
  test('9-3 une ligne d’une autre table, sans date ou à l’identifiant mal formé est ignorée (jamais d’erreur)', () => {
    const r = lignesJournalDepuisBase([ligne(1, { table: 'factures' }), ligne(2, { quand: null }), ligne('x'), null, ligne(3)], CTX);
    assert.deepEqual(r.map((l) => l.id), ['base-3']);
    assert.deepEqual(lignesJournalDepuisBase(undefined), []);
  });
});

describe('9-4 canaux', () => {
  test('9-4 canaux : ecran → Appli, assistant:claude / assistant:chatgpt / assistant → MCP, migration → Migration ; le filtre « Canal » du Journal les reconnaît', () => {
    assert.deepEqual(viaDe('ecran'), { via: 'ecran' });
    for (const p of ['assistant', 'assistant:claude', 'assistant:chatgpt']) assert.deepEqual(viaDe(p), { via: 'mcp' }, p);
    assert.deepEqual(viaDe('migration'), { via: 'migration', canal: 'Migration' });
    assert.deepEqual(viaDe(null), { via: 'inconnu', canal: 'Inconnu' });
    const lignes = lignesJournalDepuisBase([
      ligne(1, { parOu: 'ecran', quand: '2026-11-29T09:00:00.001Z' }),
      ligne(2, { parOu: 'assistant:claude', quand: '2026-11-29T09:00:00.002Z' }),
      ligne(3, { parOu: 'migration', qui: 'migration', quand: '2026-11-29T09:00:00.003Z' }),
    ], CTX);
    const ops = L.grouperJournal(lignes);
    assert.deepEqual(ops.map((o) => o.canal), ['Migration', 'MCP', 'Appli']);
    assert.deepEqual(L.filtrerJournal(ops, { canaux: ['mcp'] }).map((o) => o.canal), ['MCP']);
    assert.deepEqual(L.filtrerJournal(ops, { canaux: ['ecran'] }).map((o) => o.canal), ['Appli']);
    // l'acteur à l'écran : l'e-mail (pas de prénom inventé pour un compte inconnu)
    assert.equal(ops.at(-1).acteur, EMAIL);
  });
});

describe('regroupement par (qui, quand)', () => {
  test('9-1 une opération = même auteur, même milliseconde ; operationId stable, sans l’e-mail en clair ; ordre d’écriture par identifiant', () => {
    const lignes = lignesJournalDepuisBase([
      ligne(12, { table: 'articles_vente_composants', enregistrementId: A2, apres: { articleComposeId: A1, composantId: A2, quantite: 1, actif: true }, avant: null, action: 'insert' }),
      ligne(11),
      ligne(10, { qui: 'marc@exemple.fr' }), // même milliseconde, autre auteur : autre opération
      ligne(9, { quand: Q2 }),
    ], CTX);
    const ops = L.grouperJournal(lignes);
    assert.equal(ops.length, 3);
    const [op] = ops.filter((o) => o.lignes.length === 2);
    assert.deepEqual(op.lignes.map((l) => l.id), ['base-11', 'base-12'], 'ordre d’écriture');
    assert.equal(op.operationId, operationIdBase(Q1, EMAIL));
    assert.equal(operationIdBase(Q1, EMAIL), operationIdBase(Q1, EMAIL));
    assert.notEqual(operationIdBase(Q1, EMAIL), operationIdBase(Q1, 'marc@exemple.fr'));
    assert.ok(!operationIdBase(Q1, EMAIL).includes('lea'), 'l’e-mail n’apparaît pas dans l’identifiant');
    assert.match(op.operationId, /^base-\d+-[0-9a-f]{8}$/);
    // le même groupe lu en deux appels (deux pages) donne le même identifiant
    const page2 = lignesJournalDepuisBase([ligne(11)], CTX);
    assert.equal(page2[0].operationId, op.operationId);
  });
  test('actionDe : une modification de plusieurs champs dont actif reste une modification', () => {
    assert.equal(actionDe({ action: 'update' }, { actif: true, libelle: 'a' }, { actif: false, libelle: 'b' }), 'modifier');
  });
});

describe('source du Journal (lire_journal_catalogue)', () => {
  test('9-1 la source appelle lire_journal_catalogue avec la limite et le curseur, et rend lignes, curseur et fin', async () => {
    const appels = [];
    const reponses = [{ ok: true, lignes: [ligne(2)], fini: false, avant: Q1 }, { ok: true, lignes: [ligne(1, { quand: Q2 })], fini: true, avant: null }];
    const s = sourceJournalCatalogueBase({ appeler: async (d) => { appels.push(d); return reponses.shift(); }, contexte: async () => CTX });
    assert.equal(s.avisErreur, AVIS_JOURNAL_BASE);
    assert.equal(s.libelles, LIBELLES_JOURNAL_BASE);
    assert.match(s.aide(false), /Claude Code \(restaurer_article_vente\)/);
    assert.match(aideJournalBase(true), /ChatGPT/);
    const p1 = await s.lire({ taille: 200 });
    assert.deepEqual([p1.lignes.map((l) => l.id), p1.curseur, p1.fini], [['base-2'], Q1, false]);
    const p2 = await s.lire({ curseur: p1.curseur, taille: 500 });
    assert.deepEqual([p2.lignes.map((l) => l.id), p2.curseur, p2.fini], [['base-1'], null, true]);
    assert.deepEqual(appels, [{ action: 'lire_journal_catalogue', limite: 200 }, { action: 'lire_journal_catalogue', limite: 200, avant: Q1 }]);
  });
  test('9-6 réponse refusée ou mal formée : la source lève (le Journal montre son avis)', async () => {
    for (const r of [{ ok: false, erreurs: { general: 'x' } }, null, { ok: true }]) {
      const s = sourceJournalCatalogueBase({ appeler: async () => r });
      await assert.rejects(s.lire({}), new RegExp(AVIS_JOURNAL_BASE.slice(0, 20)));
    }
  });
  test('9-12 le fichier est pur et sans import : rien de devisbase/ n’est chargé en mode Firebase', () => {
    const t = readFileSync(new URL('../js/modules/devis/journal-base.js', import.meta.url), 'utf8');
    assert.doesNotMatch(t, /^import /m);
    assert.doesNotMatch(t, /firebase|document\.|window\./);
  });
});
