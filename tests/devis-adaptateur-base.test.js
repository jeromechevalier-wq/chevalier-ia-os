// A50 (29/11/2026, première tranche) : l'adaptateur qui fait parler les écrans du Catalogue de Devis 0.1 à la base SQL par les portes de devisBase
// (js/modules/devis/adaptateur-base.js) et le drapeau qui le choisit (js/modules/devis/source-donnees.js). Fausse porte, sans réseau ni navigateur.
// Données fictives, prix à partir de 100 €. Chaque nom de test commence par « A50-adaptateur ».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerAdaptateurCatalogue, MESSAGE_PORTE_PRIX_FORCE, MESSAGE_PORTE_ORDRE } from '../js/modules/devis/adaptateur-base.js';
import { sourceCatalogue, CLE_SOURCE_CATALOGUE } from '../js/modules/devis/source-donnees.js';
import { reglagesDevis } from '../js/modules/devis/articles.js';
import { FAMILLES_PAR_DEFAUT } from '../js/modules/devis/familles.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const D = (n) => `2026-11-29T10:00:00.${String(n).padStart(3, '0')}Z`;

/** Fausse porte devisBase : garde des familles et des articles en mémoire, note chaque demande, rend les réponses du vrai service (forme). */
function faussePorte({ familles = null, articles = null, composants = null } = {}) {
  let horloge = 100;
  const tic = () => D(horloge++);
  const etatPorte = {
    familles: familles ?? [
      { id: U(1), nom: 'Fournitures', parentId: null, type: 'type01', cleDepart: 'famille-1', actif: true, modifieLe: D(1) },
      { id: U(2), nom: 'Électricité', parentId: U(1), type: null, cleDepart: 'famille-1-8', actif: true, modifieLe: D(2) },
      { id: U(3), nom: 'Ouvrages', parentId: null, type: 'compose', cleDepart: 'famille-3', actif: true, modifieLe: D(3) },
      { id: U(4), nom: 'Rayon libre', parentId: U(1), type: null, cleDepart: null, actif: true, modifieLe: D(4) },
    ],
    articles: articles ?? [
      { id: U(10), libelle: 'Prise double', code: 'PD', unite: 'u', prixAchat: '100.00', tauxTva: '20', type: 'type01', marge: null, prixVenteForce: null, reference: '', marque: '', familleId: U(2), actif: true, modifieLe: D(10) },
      { id: U(11), libelle: 'Câble', code: 'CA', unite: 'm', prixAchat: '100', tauxTva: null, type: 'type01', marge: '25', prixVenteForce: null, familleId: U(1), actif: true, modifieLe: D(11) },
      { id: U(12), libelle: 'Gaine', code: '', unite: 'm', prixAchat: '100', type: 'type01', familleId: U(1), actif: true, modifieLe: D(12) },
      { id: U(20), libelle: 'Pose d’une prise', code: 'OPP', unite: 'u', prixAchat: null, type: 'compose', familleId: U(3), actif: true, modifieLe: D(20) },
    ],
    composants: composants ?? { [U(20)]: [{ composantId: U(11), quantite: '3', ordre: 2 }, { composantId: U(10), quantite: '1', ordre: 1 }] },
  };
  const appels = [];
  const refusSuivant = [];
  async function appeler(demande) {
    appels.push(structuredClone(demande));
    if (refusSuivant.length && refusSuivant[0].action === demande.action) return refusSuivant.shift().reponse;
    const art = (id) => etatPorte.articles.find((a) => a.id === id);
    switch (demande.action) {
      case 'lister_familles': return { ok: true, familles: etatPorte.familles.map((f) => ({ ...f })) };
      case 'lister_articles': return { ok: true, articles: etatPorte.articles.slice(demande.decalage, demande.decalage + demande.limite).map((a) => ({ ...a })), total: etatPorte.articles.length };
      case 'lire_ouvrage': return { ok: true, article: { ...art(demande.id) }, composants: (etatPorte.composants[demande.id] ?? []).map((c) => ({ ...c })), calcul: {} };
      case 'creer_article': {
        const a = { ...demande.article, id: U(100 + etatPorte.articles.length), actif: true, modifieLe: tic() };
        etatPorte.articles.push(a);
        return { ok: true, article: { ...a } };
      }
      case 'modifier_article': { const a = art(demande.id); Object.assign(a, demande.patch, { modifieLe: tic() }); return { ok: true, article: { ...a } }; }
      case 'activer_article': { const a = art(demande.id); a.actif = demande.actif; a.modifieLe = tic(); return { ok: true, article: { ...a } }; }
      case 'ajouter_composant': case 'modifier_composant': case 'retirer_composant': {
        const liste = etatPorte.composants[demande.articleComposeId] ??= [];
        if (demande.action === 'ajouter_composant') liste.push({ composantId: demande.composantId, quantite: demande.quantite, ordre: liste.length + 1 });
        if (demande.action === 'modifier_composant') liste.find((c) => c.composantId === demande.composantId).quantite = demande.quantite;
        if (demande.action === 'retirer_composant') liste.splice(liste.findIndex((c) => c.composantId === demande.composantId), 1);
        const a = art(demande.articleComposeId); a.modifieLe = tic();
        return { ok: true, article: { ...a }, composants: liste, calcul: {} };
      }
      case 'poser_familles_depart': {
        etatPorte.familles = FAMILLES_PAR_DEFAUT.map((f, i) => ({ id: U(500 + i), nom: f.nom, cleDepart: f.id, actif: true, modifieLe: tic() }));
        for (const f of etatPorte.familles) { const d = FAMILLES_PAR_DEFAUT.find((x) => x.id === f.cleDepart); f.parentId = d.parentId ? etatPorte.familles.find((x) => x.cleDepart === d.parentId).id : null; }
        return { ok: true, familles: etatPorte.familles };
      }
      case 'creer_famille': { const f = { id: U(900 + etatPorte.familles.length), nom: demande.nom, parentId: demande.parentId ?? null, cleDepart: null, actif: true, modifieLe: tic() }; etatPorte.familles.push(f); return { ok: true, famille: { ...f } }; }
      case 'renommer_famille': { const f = etatPorte.familles.find((x) => x.id === demande.id); f.nom = demande.nom; f.modifieLe = tic(); return { ok: true, famille: { ...f } }; }
      case 'activer_famille': { const f = etatPorte.familles.find((x) => x.id === demande.id); f.actif = demande.actif; f.modifieLe = tic(); return { ok: true, famille: { ...f } }; }
      default: throw new Error(`action inattendue ${demande.action}`);
    }
  }
  return { appeler, appels, etatPorte, refuser: (action, reponse) => refusSuivant.push({ action, reponse }) };
}

async function monter(options) {
  const porte = faussePorte(options);
  const etat = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
  let notifications = 0;
  const ad = creerAdaptateurCatalogue({ appeler: porte.appeler, etat, notifier: () => { notifications += 1; } });
  await ad.charger();
  porte.appels.length = 0;
  return { porte, etat, ad, notifications: () => notifications };
}
const ecritures = (appels) => appels.filter((a) => !['lister_familles', 'lister_articles', 'lire_ouvrage'].includes(a.action));

describe('A50-adaptateur : lecture du catalogue (forme de Devis 0.1)', () => {
  test('A50-adaptateur 1 familles : id de départ de 0.1 (cle_depart), parent traduit, famille libre gardée sous son uuid', async () => {
    const { etat } = await monter();
    assert.deepEqual(etat.familles.find((f) => f.nom === 'Électricité'), { id: 'famille-1-8', nom: 'Électricité', actif: true, parentId: 'famille-1' });
    assert.deepEqual(etat.familles.find((f) => f.nom === 'Rayon libre'), { id: U(4), nom: 'Rayon libre', actif: true, parentId: 'famille-1' });
    assert.ok(etat.familles.some((f) => f.id === 'famille-3' && !f.parentId));
  });
  test('A50-adaptateur 2 articles : type 0.1, nombres, famille traduite ; ouvrage avec ses composants dans l\'ordre de la base', async () => {
    const { etat, notifications } = await monter();
    const prise = etat.articles.find((a) => a.code === 'PD');
    assert.equal(prise.type, 'fourniture');
    assert.equal(prise.prixAchat, 100);
    assert.equal(prise.tauxTva, 20);
    assert.equal(prise.familleId, 'famille-1-8');
    assert.equal(etat.articles.find((a) => a.code === 'CA').marge, 25);
    const ouvrage = etat.articles.find((a) => a.code === 'OPP');
    assert.equal(ouvrage.type, 'ouvrage');
    assert.deepEqual(ouvrage.composants, [{ articleId: U(10), quantite: 1 }, { articleId: U(11), quantite: 3 }]);
    assert.equal(etat.pret, true);
    assert.ok(notifications() >= 1);
  });
  test('A50-adaptateur 3 compteur d\'utilisation : porte manquante, colonne en tiret (jamais d\'erreur bloquante)', async () => {
    const { etat } = await monter();
    assert.equal(etat.usages.size, 0);
    assert.equal(etat.usagesPrets, true);
    assert.equal(etat.erreurLectureUsages, true);
  });
  test('A50-adaptateur 4 lecture impossible : la liste reste, erreurLecture vrai, rien ne lève', async () => {
    const etat = { articles: [{ id: 'garde' }], familles: [], reglages: reglagesDevis(null) };
    const ad = creerAdaptateurCatalogue({ appeler: async () => { throw Object.assign(new Error('pg: relation absente'), { code: 'functions/unavailable' }); }, etat });
    await ad.charger();
    assert.equal(etat.erreurLecture, true);
    assert.deepEqual(etat.articles, [{ id: 'garde' }]);
  });
});

describe('A50-adaptateur : articles', () => {
  test('A50-adaptateur 5 créer : règles de 0.1 d\'abord (libellé vide, code pris) et rien ne part', async () => {
    const { porte, ad } = await monter();
    assert.ok((await ad.creerArticle({ libelle: '', unite: 'u', prixAchat: '100' })).erreurs.libelle);
    assert.match((await ad.creerArticle({ libelle: 'Autre', code: 'PD', unite: 'u', prixAchat: '100' })).erreurs.code, /déjà utilisé/);
    assert.deepEqual(ecritures(porte.appels), []);
  });
  test('A50-adaptateur 6 créer un article : champs de la base (type traduit, famille en uuid), nouvel id rendu', async () => {
    const { porte, ad, etat } = await monter();
    const r = await ad.creerArticle({ libelle: 'Interrupteur', unite: 'u', prixAchat: '100', familleId: 'famille-1-8', code: 'INT' });
    assert.deepEqual(r.erreurs, {});
    const [demande] = ecritures(porte.appels);
    assert.equal(demande.action, 'creer_article');
    assert.deepEqual(demande.article, { libelle: 'Interrupteur', unite: 'u', prixAchat: 100, code: 'INT', familleId: U(2), type: 'type01' });
    assert.ok(etat.articles.some((a) => a.id === r.id && a.familleId === 'famille-1-8'));
  });
  test('A50-adaptateur 7 créer un ouvrage : l\'article d\'abord (sans prix d\'achat), puis ses composants un par un avec l\'« attendu » rendu', async () => {
    const { porte, ad, etat } = await monter();
    const r = await ad.creerArticle({ libelle: 'Pose câble', unite: 'u', familleId: 'famille-3', composants: [{ articleId: U(11), quantite: 2 }, { articleId: U(12), quantite: 1 }] });
    assert.deepEqual(r.erreurs, {});
    const e = ecritures(porte.appels);
    assert.deepEqual(e.map((x) => x.action), ['creer_article', 'ajouter_composant', 'ajouter_composant']);
    assert.equal(e[0].article.type, 'compose');
    assert.ok(!('prixAchat' in e[0].article));
    assert.equal(e[1].attendu, D(100), 'le premier geste part du modifieLe rendu par creer_article');
    assert.notEqual(e[2].attendu, e[1].attendu, 'chaque geste repart du modifieLe rendu par le précédent');
    assert.deepEqual(etat.articles.find((a) => a.id === r.id).composants, [{ articleId: U(11), quantite: 2 }, { articleId: U(12), quantite: 1 }]);
  });
  test('A50-adaptateur 8 prix de vente forcé : porte manquante, refus avant toute écriture (création et modification)', async () => {
    const { porte, ad } = await monter();
    const c = await ad.creerArticle({ libelle: 'Forfait', unite: 'u', familleId: 'famille-3', composants: [{ articleId: U(11), quantite: 1 }], prixVenteForce: '100' });
    assert.equal(c.erreurs.prixVenteForce, MESSAGE_PORTE_PRIX_FORCE);
    const m = await ad.majArticle(U(20), { prixVenteForce: '100' });
    assert.equal(m.erreurs.prixVenteForce, MESSAGE_PORTE_PRIX_FORCE);
    assert.deepEqual(ecritures(porte.appels), []);
  });
  test('A50-adaptateur 9 modifier une case (geste de la liste) : modifier_article avec le seul champ changé et l\'« attendu » lu', async () => {
    const { porte, ad } = await monter();
    const r = await ad.majArticle(U(10), { libelle: 'Prise double 16 A' });
    assert.deepEqual(r, { erreurs: {}, patch: { libelle: 'Prise double 16 A' } });
    assert.deepEqual(ecritures(porte.appels), [{ action: 'modifier_article', id: U(10), patch: { libelle: 'Prise double 16 A' }, attendu: D(10) }]);
  });
  test('A50-adaptateur 10 changer la famille sur place : la famille part en uuid, le type 0.1 traduit', async () => {
    const { porte, ad } = await monter();
    await ad.majArticle(U(12), { familleId: 'famille-1-8' });
    const [d] = ecritures(porte.appels);
    assert.equal(d.patch.familleId, U(2));
  });
  test('A50-adaptateur 11 composition : retraits, puis quantités, puis ajouts à la fin', async () => {
    const { porte, ad } = await monter();
    const r = await ad.majArticle(U(20), { composants: [{ articleId: U(11), quantite: 4 }, { articleId: U(12), quantite: 1 }] });
    assert.deepEqual(r.erreurs, {});
    assert.deepEqual(ecritures(porte.appels).map((x) => [x.action, x.composantId, x.quantite]), [
      ['retirer_composant', U(10), undefined], ['modifier_composant', U(11), '4'], ['ajouter_composant', U(12), '1']]);
  });
  test('A50-adaptateur 12 ordre des composants changé : porte manquante, refus sans écrire', async () => {
    const { porte, ad } = await monter();
    const r = await ad.majArticle(U(20), { composants: [{ articleId: U(11), quantite: 3 }, { articleId: U(10), quantite: 1 }] });
    assert.equal(r.erreurs.composants, MESSAGE_PORTE_ORDRE);
    const r2 = await ad.majArticle(U(20), { composants: [{ articleId: U(12), quantite: 1 }, { articleId: U(10), quantite: 1 }, { articleId: U(11), quantite: 3 }] });
    assert.equal(r2.erreurs.composants, MESSAGE_PORTE_ORDRE);
    assert.deepEqual(ecritures(porte.appels), []);
  });
  test('A50-adaptateur 13 refus du serveur (modifié entre-temps) : ses messages par champ sont rendus tels quels', async () => {
    const { porte, ad } = await monter();
    porte.refuser('modifier_article', { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps.' } });
    const r = await ad.majArticle(U(10), { libelle: 'Nouveau' });
    assert.deepEqual(r.erreurs, { general: 'Cet article a été modifié entre-temps.' });
  });
  test('A50-adaptateur 14 lot de modifications (prix des composants + ouvrage) : tous les plans d\'abord, puis une écriture par article', async () => {
    const { porte, ad } = await monter();
    const mauvais = await ad.majArticles([{ id: U(11), patch: { prixAchat: 'abc' } }, { id: U(10), patch: { libelle: 'X' } }]);
    assert.ok(mauvais.erreurs[U(11)].prixAchat);
    assert.deepEqual(ecritures(porte.appels), []);
    const bon = await ad.majArticles([{ id: U(11), patch: { prixAchat: '110' } }, { id: U(10), patch: { libelle: 'X' } }]);
    assert.deepEqual(bon.erreurs, {});
    assert.deepEqual(ecritures(porte.appels).map((x) => x.id), [U(11), U(10)]);
  });
  test('A50-adaptateur 15 désactiver / réactiver : activer_article avec l\'« attendu » ; déjà dans cet état : rien ne part', async () => {
    const { porte, ad } = await monter();
    assert.deepEqual(await ad.activerArticle(U(12), false), { erreurs: {} });
    assert.deepEqual(ecritures(porte.appels), [{ action: 'activer_article', id: U(12), actif: false, attendu: D(12) }]);
    porte.appels.length = 0;
    assert.deepEqual(await ad.activerArticle(U(10), true), { erreurs: {} });
    assert.deepEqual(ecritures(porte.appels), []);
  });
  test('A50-adaptateur 16 panne réseau : une Error au message lisible (jamais le texte technique)', async () => {
    const panne = creerAdaptateurCatalogue({ appeler: async () => { throw Object.assign(new Error('ECONNRESET pg'), { code: 'functions/unavailable' }); }, etat: { articles: [], familles: FAMILLES_PAR_DEFAUT.map((f) => ({ ...f })), reglages: reglagesDevis(null) } });
    await assert.rejects(panne.activerFamille('famille-1-2', false), (e) => !/ECONNRESET|pg/.test(e.message) && e.message.length > 0);
  });
});

describe('A50-adaptateur : familles (Réglages > Familles d\'articles de 0.1)', () => {
  test('A50-adaptateur 17 base sans famille : les sept familles de 0.1 montrées d\'office, posées dans la base au premier geste qui en a besoin', async () => {
    const { porte, ad, etat } = await monter({ familles: [], articles: [], composants: {} });
    assert.equal(etat.familles.filter((f) => !f.parentId).length, 7);
    const r = await ad.creerArticle({ libelle: 'Vis', unite: 'u', prixAchat: '100', familleId: 'famille-1' });
    assert.deepEqual(r.erreurs, {});
    const e = ecritures(porte.appels);
    assert.deepEqual(e.map((x) => x.action), ['poser_familles_depart', 'creer_article']);
    assert.equal(e[1].article.familleId, porte.etatPorte.familles.find((f) => f.cleDepart === 'famille-1').id);
  });
  test('A50-adaptateur 18 créer, renommer, désactiver une sous-famille : uuid et « attendu » envoyés ; réponses { erreur, famille } de 0.1', async () => {
    const { porte, ad } = await monter();
    const c = await ad.creerFamille('Domotique', 'famille-1');
    assert.equal(c.erreur, null);
    assert.equal(c.famille.nom, 'Domotique');
    assert.equal(c.famille.parentId, 'famille-1');
    assert.deepEqual(ecritures(porte.appels)[0], { action: 'creer_famille', nom: 'Domotique', parentId: U(1) });
    porte.appels.length = 0;
    assert.equal((await ad.renommerFamille('famille-1-8', 'Électricité générale')).erreur, null);
    assert.deepEqual(ecritures(porte.appels)[0], { action: 'renommer_famille', id: U(2), nom: 'Électricité générale', attendu: D(2) });
    porte.appels.length = 0;
    assert.equal((await ad.activerFamille('famille-1-8', false)).erreur, null);
    assert.equal(ecritures(porte.appels)[0].action, 'activer_famille');
  });
  test('A50-adaptateur 19 règles de 0.1 gardées : pas de famille de premier niveau, nom en double refusé, sans appel', async () => {
    const { porte, ad } = await monter();
    assert.match((await ad.creerFamille('Nouvelle', '')).erreur, /premier niveau ne change pas/);
    assert.ok((await ad.creerFamille('Électricité', 'famille-1')).erreur);
    assert.deepEqual(ecritures(porte.appels), []);
  });
});

describe('A50-adaptateur : drapeau et branchement', () => {
  test('A50-adaptateur 20 drapeau désactivé par défaut : « base » seulement si le stockage le dit exactement', () => {
    const stock = (v) => ({ getItem: (k) => (k === CLE_SOURCE_CATALOGUE ? v : null) });
    assert.equal(sourceCatalogue(stock(null)), 'firestore');
    assert.equal(sourceCatalogue(stock('Base')), 'firestore');
    assert.equal(sourceCatalogue(stock('base')), 'base');
    assert.equal(sourceCatalogue({ getItem: () => { throw new Error('refusé'); } }), 'firestore');
    assert.equal(sourceCatalogue(undefined), 'firestore');
  });
  test('A50-adaptateur 21 donnees.js : sans le drapeau, les écouteurs Firestore du catalogue d\'avant ; l\'adaptateur ne se charge qu\'à la demande ; chaque écriture du catalogue passe par lui en mode base', () => {
    const code = sansCommentaires(lire('js/modules/devis/donnees.js'));
    assert.match(code, /if \(sourceCatalogue\(\) === SOURCE_BASE\) demarrerCatalogueBase\(\); else demarrerCatalogueFirestore\(\);/);
    assert.doesNotMatch(code, /^import .*adaptateur-base/m);
    assert.match(code, /import\('\.\/adaptateur-base\.js'\)/);
    for (const nom of ['creerArticle', 'majArticle', 'majArticles', 'activerArticle', 'creerFamille', 'renommerFamille', 'activerFamille']) {
      assert.match(code, new RegExp(`viaBase\\(\\) \\? \\(await viaBase\\(\\)\\)\\.${nom}\\(|if \\(viaBase\\(\\)\\) return \\(await viaBase\\(\\)\\)\\.${nom}\\(`), nom);
    }
  });
  test('A50-adaptateur 22 l\'adaptateur est pur et n\'appelle que des portes existantes de devisBase (ACTIONS_APPELEES de Devis 0.2.0)', () => {
    const a = lire('js/modules/devis/adaptateur-base.js');
    assert.doesNotMatch(a, /firebase-firestore|firebase-functions|httpsCallable|onSnapshot|document\./);
    const bloc = /export const ACTIONS_APPELEES = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(lire('js/modules/devisbase/donnees.js'));
    const permises = [...bloc[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    const citees = [...sansCommentaires(a).matchAll(/action: '([a-z_]+)'/g)].map((m) => m[1]);
    assert.ok(citees.length >= 10);
    for (const c of citees) assert.ok(permises.includes(c), c);
    assert.doesNotMatch(sansCommentaires(a), /suppr|delete/i);
  });
});
