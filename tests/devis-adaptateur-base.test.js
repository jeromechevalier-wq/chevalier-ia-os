// A50 (29/11/2026, première tranche) : l'adaptateur qui fait parler les écrans du Catalogue de Devis 0.1 à la base SQL par les portes de devisBase
// (js/modules/devis/adaptateur-base.js) et le réglage de l'espace qui le choisit (js/modules/devis/source-donnees.js). Fausse porte, sans réseau ni navigateur.
// Données fictives, prix à partir de 100 €. Tests de la PR 847 : « A50-adaptateur » ; « Devis, un seul module » PR 3 (30/11/2026) : « SC » + numéro du critère.
// Le test « A50-adaptateur 20 » (drapeau du stockage du navigateur) est REMPLACÉ par SC1 : le drapeau disparaît (décision de Jérôme, R1 : aucun bouton, aucun drapeau).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { creerAdaptateurCatalogue, MESSAGE_PORTE_PRIX_FORCE, MESSAGE_PORTE_ORDRE, UNITES_BASE_VERS_ECRAN, MESSAGE_OUVRAGE_CREE_INCOMPLET, MESSAGE_PORTE_PRIX_FORCE_TYPE, MESSAGE_ECRITURE_PARTIELLE } from '../js/modules/devis/adaptateur-base.js';
import { sourceCatalogue } from '../js/modules/devis/source-donnees.js';
import { reglagesDevis, UNITES_PROPOSEES } from '../js/modules/devis/articles.js';
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js';
import { MESSAGE_ETEINT, MESSAGE_NON_BRANCHE, MESSAGE_ACCES, MESSAGE_SOUCI, MESSAGE_SESSION } from '../js/modules/devisbase/logique.js';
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

describe('A50-adaptateur : réglage de l\'espace et branchement', () => {
  test('A50-adaptateur 21 donnees.js : sans le drapeau, les écouteurs Firestore du catalogue d\'avant ; l\'adaptateur ne se charge qu\'à la demande ; chaque écriture du catalogue passe par lui en mode base', () => {
    const code = sansCommentaires(lire('js/modules/devis/donnees.js'));
    assert.match(code, /if \(sourceCatalogue\(\) === SOURCE_BASE\) \{ declarerExportBase\(\); demarrerCatalogueBase\(\); \} else demarrerCatalogueFirestore\(\);/); // limite 6 : sources d'export déclarées en mode base seulement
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

// ———————————————————————————————————————— « Devis, un seul module » PR 3 (30/11/2026) : critères SC1 à SC6

/** Fiche « mode SQL » : le champ de la source des données du Devis, dans la fiche `ecran` d'une maison. */
const FICHE_SQL = Object.freeze({ personnes: [], modules: ['devis'], source_devis: 'sql' });

describe('SC : source des données du Catalogue (réglage de l\'espace, plus de drapeau)', () => {
  test('SC1 sourceCatalogue suit le réglage de l\'espace (devisSurSql), fermé par défaut, ne lève jamais (remplace « A50-adaptateur 20 »)', () => {
    // Valeurs données (essais).
    assert.equal(sourceCatalogue({ modules: ['devis'], source: 'sql' }), 'base');
    assert.equal(sourceCatalogue({ modules: ['devis', 'devisbase'], source: 'sql' }), 'base');
    for (const modules of [undefined, null, 'devis', {}, [], ['devisbase'], ['affaires']]) {
      assert.equal(sourceCatalogue({ modules, source: 'sql' }), 'firestore', JSON.stringify(modules));
    }
    assert.equal(sourceCatalogue({ source: 'sql' }), 'firestore', 'modules absent');
    for (const source of [undefined, null, 'firebase', 'SQL', ' sql', true, 1]) {
      assert.equal(sourceCatalogue({ modules: ['devis'], source }), 'firestore', String(source));
    }
    assert.equal(sourceCatalogue({ modules: ['devis'] }), 'firestore', 'source absente');
    // Sans argument : la mémoire de la fiche, avec les VRAIES fonctions de js/os/comptes-maison.js.
    viderComptesMaison();
    assert.equal(sourceCatalogue(), 'firestore');
    remplirComptesMaison(FICHE_SQL);
    assert.equal(sourceCatalogue(), 'base');
    remplirComptesMaison({ personnes: [], source_devis: 'sql' }); // le CRM de Jérôme : pas de champ modules
    assert.equal(sourceCatalogue(), 'firestore');
    viderComptesMaison();
    assert.equal(sourceCatalogue(), 'firestore');
    // Pièges : un accesseur qui lève, une liste piégée → 'firestore', sans exception.
    const piege = { get modules() { throw new Error('piège'); }, source: 'sql' };
    assert.doesNotThrow(() => sourceCatalogue(piege));
    assert.equal(sourceCatalogue(piege), 'firestore');
    const liste = new Proxy(['devis'], { get() { throw new Error('piège'); } });
    assert.doesNotThrow(() => sourceCatalogue({ modules: liste, source: 'sql' }));
    assert.equal(sourceCatalogue({ modules: liste, source: 'sql' }), 'firestore');
    assert.equal(sourceCatalogue(null), 'firestore');
    // Avec un objet donné, la mémoire de la fiche n'est jamais lue (pas de mélange champ par champ).
    remplirComptesMaison(FICHE_SQL);
    try {
      assert.equal(sourceCatalogue(), 'base');
      assert.equal(sourceCatalogue({}), 'firestore');
      assert.equal(sourceCatalogue({ source: 'sql' }), 'firestore');
      assert.equal(sourceCatalogue({ modules: ['devis'] }), 'firestore');
    } finally {
      viderComptesMaison();
    }
  });

  /** Tous les fichiers .js de js/ (sous-dossiers compris). */
  function fichiersJs(dossier = 'js') {
    const sortie = [];
    for (const e of readdirSync(new URL(`../${dossier}`, import.meta.url), { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const chemin = `${dossier}/${e.name}`;
      if (e.isDirectory()) sortie.push(...fichiersJs(chemin));
      else if (/\.(js|mjs|cjs)$/.test(e.name)) sortie.push(chemin);
    }
    return sortie;
  }
  const STOCKAGE_NAVIGATEUR = [/localStorage/, /sessionStorage/, /indexedDB/, /location\./, /document\.cookie/, /URLSearchParams/];
  /** Les moyens du navigateur trouvés dans un texte (commentaires retirés) : stockage, adresse, cookie. */
  const stockageDans = (texte) => STOCKAGE_NAVIGATEUR.filter((m) => m.test(sansCommentaires(texte))).map(String);
  /** Texte de js/modules/devis/source-donnees.js dans la PR 847 (drapeau du stockage local), recopié pour la contre-épreuve. */
  const SOURCE_PR_847 = "export const CLE_SOURCE_CATALOGUE = 'devis.sourceCatalogue';\nexport const SOURCE_FIRESTORE = 'firestore';\nexport const SOURCE_BASE = 'base';\n"
    + "export function sourceCatalogue(stockage = globalThis.localStorage) {\n"
    + "  try { return stockage?.getItem?.(CLE_SOURCE_CATALOGUE) === SOURCE_BASE ? SOURCE_BASE : SOURCE_FIRESTORE; } catch { return SOURCE_FIRESTORE; }\n}\n";

  test('SC2 verrou : plus aucun drapeau dans le navigateur ; un seul point de choix ; adaptateur jamais importé d\'office', () => {
    const tous = fichiersJs();
    assert.ok(tous.length >= 100, `parcours de js/ trop court : ${tous.length} fichiers`);
    for (const f of tous) {
      const t = lire(f);
      assert.ok(!t.includes('devis.sourceCatalogue'), `${f} : ancien drapeau devis.sourceCatalogue`);
      assert.ok(!t.includes('CLE_SOURCE_CATALOGUE'), `${f} : ancienne constante CLE_SOURCE_CATALOGUE`);
    }
    for (const f of ['js/modules/devis/source-donnees.js', 'js/modules/devis/adaptateur-base.js', 'js/modules/devis/donnees.js']) {
      assert.deepEqual(stockageDans(lire(f)), [], f);
    }
    const source = sansCommentaires(lire('js/modules/devis/source-donnees.js'));
    const imports = [...source.matchAll(/^import [^;]*? from '([^']+)';/gm)].map((m) => m[1]);
    assert.deepEqual(imports.sort(), ['../../os/comptes-maison.js', '../../os/maison-modules.js']);
    assert.doesNotMatch(source, /import\(/, 'aucun import à la demande dans source-donnees.js');
    const donnees = sansCommentaires(lire('js/modules/devis/donnees.js'));
    const horsImports = donnees.replace(/^import [^;]*;$/gm, '');
    assert.equal(horsImports.split('sourceCatalogue(').length - 1, 1, 'un seul point de choix dans donnees.js');
    assert.doesNotMatch(donnees, /^import [^;]*adaptateur-base/m);
    assert.doesNotMatch(donnees, /^import [^;]*\.\.\/devisbase\//m);
    // Contre-épreuve : la même recherche signale bien le stockage du drapeau de la PR 847.
    assert.deepEqual(stockageDans(SOURCE_PR_847), ['/localStorage/']);
    assert.ok(SOURCE_PR_847.includes('devis.sourceCatalogue') && SOURCE_PR_847.includes('CLE_SOURCE_CATALOGUE'));
  });
});

describe('SC : corrections de l\'adaptateur (PR 3)', () => {
  test('SC3 ouvrage illisible : toute la lecture est en échec, la liste d\'avant reste (jamais un ouvrage sans ses composants)', async () => {
    for (const reponse of [{ ok: false, erreurs: { general: 'Article introuvable.' } }, { ok: true }]) {
      const { porte, etat, ad } = await monter();
      const avant = structuredClone(etat.articles);
      const famillesAvant = structuredClone(etat.familles);
      assert.deepEqual(avant.find((a) => a.code === 'OPP').composants.length, 2);
      porte.etatPorte.familles.push({ id: U(7), nom: 'Nouvelle', parentId: U(1), type: null, cleDepart: null, actif: true, modifieLe: D(7) });
      porte.refuser('lire_ouvrage', reponse);
      await assert.doesNotReject(ad.charger());
      assert.equal(etat.erreurLecture, true, JSON.stringify(reponse));
      assert.deepEqual(etat.articles, avant);
      assert.deepEqual(etat.familles, famillesAvant, 'familles d\'avant gardées (tout ou rien)');
      assert.equal(etat.articles.find((a) => a.code === 'OPP').composants.length, 2);
      // Tables internes gardées aussi : une écriture suivante vise toujours la famille d'avant par son uuid.
      porte.appels.length = 0;
      await ad.majArticle(U(12), { familleId: 'famille-1-8' });
      assert.equal(ecritures(porte.appels)[0].patch.familleId, U(2));
    }
    // Premier chargement, même panne : liste vide, erreurLecture vrai, pret vrai.
    const porte = faussePorte();
    porte.refuser('lire_ouvrage', { ok: false, erreurs: { general: 'Article introuvable.' } });
    const etat = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
    const ad = creerAdaptateurCatalogue({ appeler: porte.appeler, etat });
    await assert.doesNotReject(ad.charger());
    assert.deepEqual(etat.articles, []);
    assert.equal(etat.erreurLecture, true);
    assert.equal(etat.pret, true);
  });

  test('SC4 unités : la forme de la base revient sous la forme de 0.1 ; une unité part telle que tapée ; pas de fausse modification', async () => {
    const art = (n, unite) => ({ id: U(n), libelle: `Article ${unite}`, code: `C${n}`, unite, prixAchat: '100', type: 'type01', familleId: U(1), actif: true, modifieLe: D(n) });
    const { porte, etat, ad } = await monter({ articles: [art(30, 'm2'), art(31, 'm3'), art(32, 'l'), art(33, 'ens'), art(34, 'u'), art(35, 'sac')], composants: {} });
    assert.deepEqual([30, 31, 32, 33, 34, 35].map((n) => etat.articles.find((a) => a.id === U(n)).unite), ['m²', 'm³', 'L', 'ensemble', 'u', 'sac']);
    assert.ok(Object.isFrozen(UNITES_BASE_VERS_ECRAN));
    for (const v of Object.values(UNITES_BASE_VERS_ECRAN)) assert.ok(UNITES_PROPOSEES.includes(v), v);
    const c = await ad.creerArticle({ libelle: 'Carrelage', unite: 'm²', prixAchat: '100' });
    assert.deepEqual(c.erreurs, {});
    assert.equal(ecritures(porte.appels)[0].action, 'creer_article');
    assert.equal(ecritures(porte.appels)[0].article.unite, 'm²');
    porte.appels.length = 0;
    const m = await ad.majArticle(U(30), { libelle: 'Article carré' });
    assert.deepEqual(m.erreurs, {});
    const [d] = ecritures(porte.appels);
    assert.equal(d.action, 'modifier_article');
    assert.deepEqual(d.patch, { libelle: 'Article carré' });
    assert.ok(!('unite' in d.patch));
  });

  test('SC5 message de lecture : liste fermée ; « Devis 0.2.0 » n\'apparaît jamais ; vide après une lecture réussie', async () => {
    const cas = [
      [{ code: 'functions/permission-denied', message: MESSAGE_ETEINT }, MESSAGE_NON_BRANCHE],
      [{ code: 'functions/permission-denied', message: 'autre' }, MESSAGE_ACCES],
      [{ code: 'functions/unavailable' }, MESSAGE_SOUCI],
      [{ code: 'functions/unauthenticated' }, MESSAGE_SESSION],
    ];
    for (const [erreur, attendu] of cas) {
      const porte = faussePorte();
      let enPanne = true;
      const etat = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
      const ad = creerAdaptateurCatalogue({ appeler: async (d) => { if (enPanne) throw Object.assign(new Error(erreur.message ?? 'technique'), erreur); return porte.appeler(d); }, etat });
      await ad.charger();
      assert.equal(etat.erreurLecture, true);
      assert.equal(etat.messageLecture, attendu, erreur.code);
      assert.ok(!etat.messageLecture.includes('0.2.0'));
      enPanne = false;
      await ad.charger();
      assert.equal(etat.messageLecture, '');
      assert.equal(etat.erreurLecture, false);
    }
  });

  test('SC6 gros catalogue : au-delà de 5 000 articles, catalogueIncomplet vrai et la liste reste utilisable', async () => {
    const tous = Array.from({ length: 5200 }, (_, i) => ({ id: U(10000 + i), libelle: `Article ${i}`, code: '', unite: 'u', prixAchat: '100', type: 'type01', familleId: U(1), actif: true, modifieLe: D(1) }));
    const porte = faussePorte({ articles: tous, composants: {} });
    const etat = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
    const avertissements = [];
    const warn = console.warn;
    console.warn = (...a) => avertissements.push(a);
    try {
      await creerAdaptateurCatalogue({ appeler: porte.appeler, etat }).charger();
    } finally {
      console.warn = warn;
    }
    const pages = porte.appels.filter((a) => a.action === 'lister_articles');
    assert.ok(pages.every((a) => a.limite === 500));
    assert.equal(etat.catalogueIncomplet, true);
    assert.equal(etat.articles.length, 5000);
    assert.equal(etat.erreurLecture, false);
    assert.equal(avertissements.length, 1);
    assert.ok(!JSON.stringify(avertissements).includes('Article '), 'avertissement sans donnée');
    const normal = await monter();
    assert.equal(normal.etat.catalogueIncomplet, false);
  });
});

// Corrections après la relecture de la PR 866 (30/11/2026) : un test par point, son nom commence par le numéro du point.
describe('Corrections du mode SQL après relecture (PR 866)', () => {
  /** Porte qu'on peut retenir : chaque lecture de familles attend qu'on la libère (pour croiser les lectures). */
  function porteRetenue(porte) {
    const enAttente = [];
    let enVol = 0;
    let maxEnVol = 0;
    const appeler = async (demande) => {
      if (demande.action === 'lister_familles') {
        enVol += 1; maxEnVol = Math.max(maxEnVol, enVol);
        await new Promise((ok) => enAttente.push(ok));
        try { return await porte.appeler(demande); } finally { enVol -= 1; }
      }
      return porte.appeler(demande);
    };
    const liberer = async () => { while (!enAttente.length) await new Promise((r) => setTimeout(r, 0)); enAttente.shift()(); };
    return { appeler, liberer, maxEnVol: () => maxEnVol, enAttente };
  }
  const lectures = (appels) => appels.filter((a) => a.action === 'lister_familles').length;

  test('1 ouvrage créé mais composant refusé : l\'id est rendu avec le message « créé, à compléter depuis la liste » (même au premier composant) ; la fenêtre ne recrée jamais l\'article', async () => {
    const { porte, ad, etat } = await monter();
    porte.refuser('ajouter_composant', { ok: false, erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    const r = await ad.creerArticle({ libelle: 'Pose câble', unite: 'u', familleId: 'famille-3', composants: [{ articleId: U(11), quantite: 2 }, { articleId: U(12), quantite: 1 }] });
    assert.ok(r.id, 'l\'article existe : son id est rendu');
    assert.equal(r.erreurs.composants, `Cet article a été modifié entre-temps : recharge-le. ${MESSAGE_OUVRAGE_CREE_INCOMPLET}`);
    assert.ok(!r.erreurs.composants.includes(MESSAGE_ECRITURE_PARTIELLE));
    assert.deepEqual(ecritures(porte.appels).map((x) => x.action), ['creer_article', 'ajouter_composant']);
    assert.ok(etat.articles.some((a) => a.id === r.id), 'l\'article créé est dans la liste relue');
    // Deuxième composant refusé : même message (le premier est écrit).
    const deux = await monter();
    let n = 0;
    const appeler = deux.porte.appeler;
    const ad2 = creerAdaptateurCatalogue({ appeler: async (d) => (d.action === 'ajouter_composant' && ++n === 2 ? { ok: false, erreurs: { composants: 'Refus du serveur.' } } : appeler(d)), etat: deux.etat });
    await ad2.charger();
    const r2 = await ad2.creerArticle({ libelle: 'Pose gaine', unite: 'u', familleId: 'famille-3', composants: [{ articleId: U(11), quantite: 2 }, { articleId: U(12), quantite: 1 }] });
    assert.ok(r2.id);
    assert.equal(r2.erreurs.composants, `Refus du serveur. ${MESSAGE_OUVRAGE_CREE_INCOMPLET}`);
    // La fenêtre « Ajouter un article » : un id avec des erreurs = article déjà créé → fermeture et message, jamais un second creer_article.
    const b = sansCommentaires(lire('js/modules/devis/bordereau.js'));
    assert.match(b, /if \(cles\.length && r\.id\) \{\s*identifiant = r\.id;\s*avertissement = Object\.values\(r\.erreurs\)\.join\(' '\);\s*return true;\s*\}/);
    assert.match(b, /if \(r && identifiant && avertissement\) \{ toast\(avertissement, \{ type: 'erreur'/);
  });

  test('2 après l\'arrêt du module : une lecture encore en route n\'écrit plus rien dans etat ni ne prévient ; le démarrage en échec non plus', async () => {
    const porte = faussePorte();
    const retenue = porteRetenue(porte);
    const etat = { articles: [{ id: 'vide-apres-arret' }], familles: [], reglages: reglagesDevis(null), pret: false };
    let actif = true;
    let notifications = 0;
    const ad = creerAdaptateurCatalogue({ appeler: retenue.appeler, etat, notifier: () => { notifications += 1; }, estActif: () => actif });
    const lecture = ad.charger();
    actif = false; // arreter() pendant la lecture
    await retenue.liberer();
    await lecture;
    assert.deepEqual(etat.articles, [{ id: 'vide-apres-arret' }]);
    assert.equal(etat.pret, false);
    assert.equal(etat.usages, undefined);
    assert.equal(notifications, 0);
    // Lecture en échec après l'arrêt : pas d'erreurLecture posée.
    const etat2 = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
    let actif2 = true;
    const ad2 = creerAdaptateurCatalogue({ appeler: async () => { actif2 = false; throw Object.assign(new Error('x'), { code: 'functions/unavailable' }); }, etat: etat2, estActif: () => actif2 });
    await ad2.charger();
    assert.equal(etat2.erreurLecture, undefined);
    assert.equal(etat2.pret, false);
    // donnees.js : la génération est passée à l'adaptateur, et le .catch du démarrage la vérifie avant d'écrire.
    const d = sansCommentaires(lire('js/modules/devis/donnees.js'));
    assert.match(d, /const actif = \(\) => generation === generationBase;/);
    assert.match(d, /estActif: actif/);
    assert.match(d, /catalogueBase\.catch\(\(e\) => \{\s*if \(generation !== generationBase\) return;/);
  });

  test('3 relectures sérialisées : jamais deux lectures en même temps ; des demandes pendant une lecture en font refaire UNE seule après, et chacune attend la relecture', async () => {
    const porte = faussePorte();
    const retenue = porteRetenue(porte);
    const etat = { articles: [], familles: [], reglages: reglagesDevis(null), pret: false };
    const ad = creerAdaptateurCatalogue({ appeler: retenue.appeler, etat });
    const p1 = ad.charger();
    const p2 = ad.charger();
    const p3 = ad.charger();
    assert.equal(p2, p1); assert.equal(p3, p1);
    // Une écriture arrive pendant la première lecture : la seconde lecture la voit.
    porte.etatPorte.articles.push({ id: U(30), libelle: 'Arrivé pendant la lecture', code: '', unite: 'u', prixAchat: '100', type: 'type01', familleId: U(1), actif: true, modifieLe: D(30) });
    await retenue.liberer();
    await retenue.liberer();
    await p1;
    assert.equal(lectures(porte.appels), 2, 'une lecture, puis UNE seule relecture pour les deux demandes');
    assert.equal(retenue.maxEnVol(), 1, 'jamais deux lectures qui se croisent');
    assert.ok(etat.articles.some((a) => a.id === U(30)));
    // Ensuite, une nouvelle demande relance une lecture normale.
    const p4 = ad.charger();
    assert.notEqual(p4, p1);
    await retenue.liberer();
    await p4;
    assert.equal(lectures(porte.appels), 3);
  });

  test('4 ouvrage à prix forcé qui quitte le type « ouvrage » : le bon message (pas « Laisse le champ vide »), sous le champ touché, rien n\'est écrit', async () => {
    const { porte, ad } = await monter();
    porte.etatPorte.articles.find((a) => a.id === U(20)).prixVenteForce = '100';
    await ad.charger();
    porte.appels.length = 0;
    const m = await ad.majArticle(U(20), { familleId: 'famille-1', prixAchat: '100' });
    assert.deepEqual(m.erreurs, { familleId: MESSAGE_PORTE_PRIX_FORCE_TYPE });
    assert.ok(!MESSAGE_PORTE_PRIX_FORCE_TYPE.includes('Laisse le champ vide'));
    const t = await ad.majArticle(U(20), { familleId: 'famille-1-8', type: 'fourniture', prixAchat: '100' });
    assert.deepEqual(t.erreurs, { familleId: MESSAGE_PORTE_PRIX_FORCE_TYPE }, 'une sous-famille de Fournitures, type donné aussi : même message');
    // Changer le prix forcé lui-même garde le message d'avant.
    const f = await ad.majArticle(U(20), { prixVenteForce: '120' });
    assert.deepEqual(f.erreurs, { prixVenteForce: MESSAGE_PORTE_PRIX_FORCE });
    assert.deepEqual(ecritures(porte.appels), []);
  });

  test('5 doc des limites du mode SQL : prix forcé pas posable à la création ; « Essayer une phrase » du Vocabulaire classe sans le compteur d\'utilisation', () => {
    const doc = lire('docs/activer-desactiver-modules.md');
    assert.match(doc, /1\. Prix de vente forcé d'un ouvrage : lu et affiché, ni modifiable ni posable à la création/);
    assert.match(doc, /8\. Colonne et tri « Utilisation » : « — » ; écran Vocabulaire, « Essayer une phrase » classe les articles sans le compteur d'utilisation/);
  });
});
