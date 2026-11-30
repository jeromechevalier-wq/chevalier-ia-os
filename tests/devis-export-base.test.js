// Limite 6 du mode SQL (30/11/2026) : les sauvegardes JSON lisent le catalogue dans la base (js/os/sources-export.js, js/modules/devis/export-base.js,
// lirePourExport de js/modules/devis/adaptateur-base.js). Fausse porte, sans réseau ni navigateur. Données fictives, prix à partir de 100 €.
// Noms des tests : numéro du critère d'acceptation de la PR (6-1 à 6-8).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerAdaptateurCatalogue } from '../js/modules/devis/adaptateur-base.js';
import { sourcesExportCatalogueBase, MESSAGE_EXPORT_INCOMPLET } from '../js/modules/devis/export-base.js';
import {
  declarerSourceExport, oublierSourcesExport, appliquerSourceExport, aDesSourcesExport, messageApresExport, messageEchecExport,
} from '../js/os/sources-export.js';
import { exportJson } from '../js/modules/crm/logique.js';
import { MESSAGE_SOUCI, MESSAGE_LECTURE } from '../js/modules/devisbase/logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const D = (n) => `2026-11-29T10:00:00.${String(n).padStart(3, '0')}Z`;
const DATE = new Date('2026-11-30T09:00:00Z');

const FAMILLES = [
  { id: U(1), nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'famille-1', actif: true, modifieLe: D(1) },
  { id: U(2), nom: 'Électricité', parentId: U(1), type: null, cleDepart: 'famille-1-8', actif: true, modifieLe: D(2) },
  { id: U(3), nom: 'Ouvrages', parentId: null, type: 'compose', cleDepart: 'famille-3', actif: true, modifieLe: D(3) },
  { id: U(4), nom: 'Rayon libre', parentId: U(1), type: null, cleDepart: null, actif: false, modifieLe: D(4) },
];
const ARTICLES = [
  { id: U(10), libelle: 'Prise double', code: 'PD', unite: 'u', prixAchat: '100.00', tauxTva: '20', type: 'type01', marge: null, prixVenteForce: null, familleId: U(2), actif: true, modifieLe: D(10) },
  { id: U(11), libelle: 'Câble', code: 'CA', unite: 'm2', prixAchat: '100', tauxTva: null, type: 'type01', marge: '25', prixVenteForce: null, familleId: U(4), actif: false, modifieLe: D(11) },
  { id: U(20), libelle: 'Pose d’une prise', code: 'OPP', unite: 'u', prixAchat: null, type: 'compose', familleId: U(3), actif: true, modifieLe: D(20) },
];
const COMPOSANTS = { [U(20)]: [{ composantId: U(11), quantite: '3', ordre: 2 }, { composantId: U(10), quantite: '1', ordre: 1 }] };

/** Fausse porte : lectures seulement (lister_familles, lister_articles, lire_ouvrage) ; `panne` = action qui échoue ; `total` forcé pour simuler > 5 000. */
function faussePorte({ familles = FAMILLES, articles = ARTICLES, panne = null, total = null } = {}) {
  const appels = [];
  async function appeler(demande) {
    appels.push(demande.action);
    if (panne === demande.action) throw Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
    if (demande.action === 'lister_familles') return { ok: true, familles: familles.map((f) => ({ ...f })) };
    if (demande.action === 'lister_articles') {
      if (total !== null) return { ok: true, articles: [{ ...articles[0], id: U(1000 + demande.decalage) }], total };
      return { ok: true, articles: articles.slice(demande.decalage, demande.decalage + demande.limite).map((a) => ({ ...a })), total: articles.length };
    }
    if (demande.action === 'lire_ouvrage') return { ok: true, article: { ...articles.find((a) => a.id === demande.id) }, composants: (COMPOSANTS[demande.id] ?? []).map((c) => ({ ...c })) };
    throw new Error(`action inattendue ${demande.action}`);
  }
  return { appeler, appels };
}

const etatVide = () => ({ articles: [], familles: [], reglages: {}, pret: false });
const DOCS_PARAMETRES_FIRESTORE = [
  { id: 'reglages', marge: 25, tauxTvaDefaut: 20 },
  { id: 'familles', liste: [{ id: 'famille-1', nom: 'Ancienne copie Firestore', actif: true }] },
];
const DOCS_ARTICLES_FIRESTORE = [{ id: 'ancien', libelle: 'Copie Firestore périmée', prixAchat: 100 }];

/** Déclare les deux sources comme donnees.js en mode base ; rend l'adaptateur et la fausse porte. */
function declarerBase(options = {}) {
  const porte = faussePorte(options);
  const etat = etatVide();
  const adaptateur = creerAdaptateurCatalogue({ appeler: porte.appeler, etat });
  const sources = sourcesExportCatalogueBase(() => Promise.resolve(adaptateur));
  declarerSourceExport('devis_articles', sources.devis_articles);
  declarerSourceExport('devis_parametres', sources.devis_parametres);
  return { porte, etat, adaptateur };
}

/** Ce que fait collectionsParNoms (crm/donnees.js), sans Firestore : une Map `partage` par export. */
async function exporter(firestore, avertissements = []) {
  const partage = new Map();
  const sortie = {};
  for (const [nom, docs] of Object.entries(firestore)) sortie[nom] = await appliquerSourceExport(nom, docs, avertissements, partage);
  return sortie;
}
const FIRESTORE = () => ({ devis_articles: structuredClone(DOCS_ARTICLES_FIRESTORE), devis_parametres: structuredClone(DOCS_PARAMETRES_FIRESTORE), devis_devis: [{ id: 'd1', statut: 'brouillon' }] });

describe('Limite 6 : sauvegardes du catalogue en mode base', () => {
  beforeEach(() => oublierSourcesExport());

  test('6-1 devis_articles contient TOUS les articles de la base (désactivés compris), à la forme de 0.1, composants des ouvrages compris', async () => {
    const { etat } = declarerBase();
    const sortie = await exporter(FIRESTORE());
    const articles = sortie.devis_articles;
    assert.deepEqual(articles.map((a) => a.id).sort(), [U(10), U(11), U(20)].sort());
    assert.ok(!articles.some((a) => a.id === 'ancien'), 'jamais la copie Firestore');
    const cable = articles.find((a) => a.id === U(11));
    assert.equal(cable.actif, false);
    assert.equal(cable.unite, 'm²');
    assert.equal(cable.prixAchat, 100);
    assert.equal(cable.type, 'fourniture');
    assert.equal(cable.familleId, U(4), 'famille libre : uuid de la base');
    const prise = articles.find((a) => a.id === U(10));
    assert.equal(prise.familleId, 'famille-1-8', 'famille de départ : id de 0.1');
    assert.equal(prise.tauxTva, 20);
    assert.equal(prise.libelle, 'Prise double');
    const ouvrage = articles.find((a) => a.id === U(20));
    assert.equal(ouvrage.type, 'ouvrage');
    assert.deepEqual(ouvrage.composants, [{ articleId: U(10), quantite: 1 }, { articleId: U(11), quantite: 3 }]);
    assert.deepEqual(etat.articles, [], 'la lecture pour l’export ne touche pas la copie en mémoire');
  });

  test('6-2 devis_parametres : le document familles vient de la base (sous-familles avec parentId), les autres documents Firestore inchangés', async () => {
    declarerBase();
    const sortie = await exporter(FIRESTORE());
    const params = sortie.devis_parametres;
    assert.deepEqual(params.find((d) => d.id === 'reglages'), DOCS_PARAMETRES_FIRESTORE[0]);
    const familles = params.filter((d) => d.id === 'familles');
    assert.equal(familles.length, 1);
    assert.deepEqual(familles[0].liste, [
      { id: 'famille-1', nom: 'Fournitures', actif: true },
      { id: 'famille-1-8', nom: 'Électricité', actif: true, parentId: 'famille-1' },
      { id: 'famille-3', nom: 'Ouvrages', actif: true },
      { id: U(4), nom: 'Rayon libre', actif: false, parentId: 'famille-1' },
    ]);
  });

  test('6-2 base encore sans famille : pas de document familles, comme en Firebase quand il est absent (les sept familles de départ)', async () => {
    declarerBase({ familles: [] });
    const sortie = await exporter(FIRESTORE());
    assert.deepEqual(sortie.devis_parametres, [DOCS_PARAMETRES_FIRESTORE[0]]);
  });

  test('6-1 une seule lecture de la base par fichier, même pour deux collections', async () => {
    const { porte } = declarerBase();
    await exporter(FIRESTORE());
    assert.equal(porte.appels.filter((a) => a === 'lister_familles').length, 1);
    assert.equal(porte.appels.filter((a) => a === 'lire_ouvrage').length, 1);
  });

  test('6-5 mêmes clés qu’un export Firebase : même version, mêmes noms de collections, mêmes champs d’article', async () => {
    const firebase = JSON.parse(exportJson(FIRESTORE(), DATE));
    declarerBase();
    const base = JSON.parse(exportJson(await exporter(FIRESTORE()), DATE));
    assert.deepEqual(Object.keys(base), Object.keys(firebase));
    assert.equal(base.version, firebase.version);
    assert.deepEqual(Object.keys(base.collections), Object.keys(firebase.collections));
    assert.deepEqual(base.collections.devis_devis, firebase.collections.devis_devis);
    const CHAMPS_0_1 = new Set(['id', 'code', 'libelle', 'unite', 'prixAchat', 'tauxTva', 'type', 'composants', 'prixVenteForce', 'marge', 'reference', 'marque', 'familleId', 'actif', 'creeLe', 'modifieLe']);
    for (const a of base.collections.devis_articles) for (const k of Object.keys(a)) assert.ok(CHAMPS_0_1.has(k), `champ inconnu de 0.1 : ${k}`);
    assert.ok(base.collections.devis_parametres.find((d) => d.id === 'familles').liste.every((f) => typeof f.id === 'string' && typeof f.nom === 'string'));
  });

  test('6-6 lecture de la base en échec : l’export échoue avec une raison lisible, aucun repli sur Firestore', async () => {
    declarerBase({ panne: 'lister_articles' });
    await assert.rejects(exporter(FIRESTORE()), (e) => {
      assert.equal(e.exportLisible, true);
      assert.equal(e.message, MESSAGE_SOUCI);
      assert.equal(messageEchecExport(e), `Export impossible : ${MESSAGE_SOUCI}`);
      return true;
    });
  });

  test('6-6 export pendant le démarrage ou après un démarrage raté : aucun fichier ; pendant : il attend la fin de la lecture', async () => {
    // démarrage raté : la promesse de l'adaptateur échoue
    let sources = sourcesExportCatalogueBase(() => Promise.reject(new Error('démarrage raté')));
    declarerSourceExport('devis_articles', sources.devis_articles);
    await assert.rejects(exporter({ devis_articles: DOCS_ARTICLES_FIRESTORE }), (e) => e.exportLisible === true && e.message === MESSAGE_LECTURE);
    // module arrêté (promesse nulle)
    oublierSourcesExport();
    sources = sourcesExportCatalogueBase(() => null);
    declarerSourceExport('devis_articles', sources.devis_articles);
    await assert.rejects(exporter({ devis_articles: DOCS_ARTICLES_FIRESTORE }), (e) => e.exportLisible === true);
    // pendant le démarrage : l'export attend l'adaptateur, puis lit la base
    oublierSourcesExport();
    let pret;
    const enCours = new Promise((r) => { pret = r; });
    sources = sourcesExportCatalogueBase(() => enCours);
    declarerSourceExport('devis_articles', sources.devis_articles);
    const resultat = exporter({ devis_articles: DOCS_ARTICLES_FIRESTORE });
    const porte = faussePorte();
    pret(creerAdaptateurCatalogue({ appeler: porte.appeler, etat: etatVide() }));
    const sortie = await resultat;
    assert.equal(sortie.devis_articles.length, ARTICLES.length);
  });

  test('6-6 le démarrage du module déclare les sources AVANT la lecture, et l’arrêt les retire (texte de donnees.js)', () => {
    const t = lire('js/modules/devis/donnees.js');
    assert.match(t, /if \(sourceCatalogue\(\) === SOURCE_BASE\) \{ declarerExportBase\(\); demarrerCatalogueBase\(\); \}/);
    assert.match(t, /sourcesExportCatalogueBase\(\(\) => catalogueBase\)/);
    assert.match(t, /retraitsExport\.forEach\(\(f\) => f\(\)\)/);
  });

  test('6-7 plus de 5 000 articles : le fichier part, avec un message rouge qui dit « incomplet »', async () => {
    declarerBase({ total: 1_000_000 });
    const avertissements = [];
    const sortie = await exporter(FIRESTORE(), avertissements);
    assert.ok(sortie.devis_articles.length > 0);
    assert.deepEqual(avertissements, [MESSAGE_EXPORT_INCOMPLET], 'un seul message, même pour deux collections');
    const m = messageApresExport(avertissements);
    assert.equal(m.type, 'erreur');
    assert.match(m.texte, /incomplet/);
    assert.deepEqual(messageApresExport([]), { texte: 'Sauvegarde téléchargée', type: 'info' });
  });

  test('6-8 mode Firebase : sans déclaration, les documents passent tels quels et le fichier est identique octet pour octet', async () => {
    assert.equal(aDesSourcesExport(), false);
    const docs = FIRESTORE();
    const avant = exportJson(docs, DATE);
    const sortie = await exporter(docs);
    assert.equal(sortie.devis_articles, docs.devis_articles, 'même tableau, aucune copie');
    assert.equal(exportJson(sortie, DATE), avant);
    assert.equal(messageEchecExport(new Error('permission-denied')), 'Export impossible', 'erreur technique : jamais montrée');
  });

  test('6-8 une déclaration retirée (arrêt du module) ou oubliée (déconnexion) rend le comportement Firebase', async () => {
    const retirer = declarerSourceExport('devis_articles', async () => []);
    assert.equal(aDesSourcesExport(['devis_articles']), true);
    retirer();
    assert.equal(aDesSourcesExport(), false);
    declarerSourceExport('devis_articles', async () => []);
    oublierSourcesExport();
    const docs = FIRESTORE();
    assert.equal((await exporter(docs)).devis_articles, docs.devis_articles);
    for (const f of ['js/main.js', 'js/os/espace.js']) assert.match(lire(f), /oublierSourcesExport\(\)/, f);
  });

  test('6-8 collectionsParNoms passe chaque collection par appliquerSourceExport, et le mode Firebase ne déclare rien', () => {
    const crm = lire('js/modules/crm/donnees.js');
    assert.match(crm, /sortie\[nom\] = await appliquerSourceExport\(nom, snap\.docs\.map/);
    const devis = lire('js/modules/devis/donnees.js');
    assert.equal((devis.match(/declarerExportBase\(\);/g) ?? []).length, 1, 'un seul appel, dans la branche base');
    assert.doesNotMatch(devis, /import .*export-base\.js/, 'export-base.js n’est chargé qu’à la demande (mode base)');
  });
});
