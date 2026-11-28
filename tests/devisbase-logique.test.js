// Devis 0.2.0, PR 3a (28/11/2026) : règles pures de l'écran Catalogue (js/modules/devisbase/logique.js) et du direct (signal.js), sans navigateur.
// Données fictives, prix à partir de 100 €. Le nom de chaque test commence par le numéro de son critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/devisbase/logique.js';
import { suivreSignal } from '../js/modules/devisbase/signal.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const FAMILLES = [
  { id: 'f1', nom: 'Fournitures', type: 'fourniture', actif: true },
  { id: 'f1a', nom: 'Électricité', parentId: 'f1', type: null, actif: true },
  { id: 'f2', nom: 'Main d’œuvre', type: 'main_oeuvre', actif: true },
];
const brut = (x) => ({ id: x.id, libelle: x.libelle ?? 'Article', unite: 'u', prixAchat: '100.00', marge: null, tauxTva: '20.00', type: 'fourniture', code: '', reference: '', marque: '', familleId: '', actif: true, ...x });

describe('C5 mise en forme', () => {
  test('C5 prix de vente : 100 € à 20 % → 120,00 € ; marge vide = 20 % (défaut) ; marge reçue en chaîne lue comme un nombre', () => {
    const a = L.preparerArticle(brut({ id: 'a1', libelle: 'Prise double' }));
    assert.equal(a.prixVente, 120);
    assert.match(L.euros(a.prixVente), /^120,00\s€$/);
    assert.equal(L.texteMarge(a), '20 % (défaut)');
    const b = L.preparerArticle(brut({ id: 'a2', marge: '50.00' }));
    assert.equal(b.marge, 50);
    assert.equal(b.prixVente, 150);
    assert.equal(L.texteMarge(b), '50 %');
    assert.equal(L.pourcent(b.tauxTva), '20 %');
  });
  test('C5 prix forcé : gagne sur le calcul', () => {
    const a = L.preparerArticle(brut({ id: 'a1', prixVenteForce: '99.90', marge: 20 }));
    assert.equal(a.prixVente, 99.9);
    assert.equal(L.texteMarge(a), '—');
  });
  test('C5 article sans prix (type texte, ou prix d\'achat absent) : « — » partout, jamais 0,00 € ni NaN ; unité absente « — »', () => {
    for (const x of [{ id: 't', type: 'texte', prixAchat: null }, { id: 'p', prixAchat: null }, { id: 'n', prixAchat: 'pas un nombre' }]) {
      const a = L.preparerArticle(brut(x));
      assert.equal(a.prixVente, null);
      assert.equal(L.euros(a.prixVente), '—');
      assert.equal(L.texteMarge(a), '—');
      assert.ok(a.sansPrix);
    }
    assert.equal(L.nombreOuNull(''), null);
    assert.equal(L.nombreOuNull('20.00'), 20);
    assert.equal(L.nombreOuNull(Number.NaN), null);
    assert.equal(L.pourcent(null), '—');
  });
  test('C5 chemin de famille « Parent › Sous-famille », « — » sans famille ou famille inconnue', () => {
    const f = FAMILLES.map(L.preparerFamille);
    assert.equal(L.cheminDe(f, { familleId: 'f1a' }), 'Fournitures › Électricité');
    assert.equal(L.cheminDe(f, { familleId: 'f2' }), 'Main d’œuvre');
    assert.equal(L.cheminDe(f, { familleId: '' }), '—');
    assert.equal(L.cheminDe([], { familleId: 'f1' }), '—');
  });
  test('C5 compteur', () => {
    assert.equal(L.texteCompteur(1, 'liste'), '1 article');
    assert.equal(L.texteCompteur(3, 'liste'), '3 articles');
    assert.equal(L.texteCompteur(2, 'archives'), '2 articles désactivés');
  });
});

describe('C6 chargement par pages', () => {
  const fauxServeur = (total, { familles = [] } = {}) => {
    const appels = [];
    const lire = async (d) => {
      appels.push(d);
      if (d.action === 'lister_familles') return { ok: true, familles };
      const n = Math.max(0, Math.min(d.limite, total - d.decalage));
      return { ok: true, total, articles: Array.from({ length: n }, (_, i) => brut({ id: `a${d.decalage + i}` })) };
    };
    return { appels, lire };
  };
  test('C6 total 1 200 → lister_familles puis 3 appels (0, 500, 1 000), 1 200 articles, complet ; actif « tous » seulement', async () => {
    const s = fauxServeur(1200);
    const r = await L.chargerCatalogue(s.lire);
    assert.deepEqual(s.appels.map((a) => a.action), ['lister_familles', 'lister_articles', 'lister_articles', 'lister_articles']);
    assert.deepEqual(s.appels.slice(1).map((a) => a.decalage), [0, 500, 1000]);
    for (const a of s.appels.slice(1)) assert.deepEqual(Object.keys(a).sort(), ['actif', 'action', 'decalage', 'limite']);
    assert.ok(s.appels.slice(1).every((a) => a.actif === 'tous' && a.limite === 500));
    assert.equal(r.articles.length, 1200);
    assert.equal(r.incomplet, false);
  });
  test('C6 total > 5 000 → 10 appels au plus, 5 000 articles, incomplet', async () => {
    const s = fauxServeur(6200);
    const r = await L.chargerCatalogue(s.lire);
    assert.equal(s.appels.filter((a) => a.action === 'lister_articles').length, 10);
    assert.equal(r.articles.length, 5000);
    assert.equal(r.incomplet, true);
    assert.equal(L.MESSAGE_INCOMPLET, 'Le catalogue a plus de 5 000 articles : la liste est incomplète.');
  });
  test('C6 total exactement 5 000 : complet', async () => {
    const r = await L.chargerCatalogue(fauxServeur(5000).lire);
    assert.equal(r.incomplet, false);
  });
  test('C6 page vide (le total a changé) : arrêt ; doublons retirés par identifiant', async () => {
    const appels = [];
    const lire = async (d) => {
      appels.push(d);
      if (d.action === 'lister_familles') return { ok: true, familles: [] };
      if (d.decalage === 0) return { ok: true, total: 1500, articles: [brut({ id: 'x' }), brut({ id: 'x' }), ...Array.from({ length: 498 }, (_, i) => brut({ id: `y${i}` }))] };
      return { ok: true, total: 1500, articles: [] };
    };
    const r = await L.chargerCatalogue(lire);
    assert.equal(appels.length, 3);
    assert.equal(r.articles.length, 499);
    assert.equal(r.incomplet, false);
  });
  test('C6 réponse `ok: false` ou mal formée → ErreurReponse (« Le catalogue ne se charge pas. »), jamais le contenu de `erreurs`', async () => {
    for (const rep of [{ ok: false, erreurs: { actif: 'détail' } }, null, { ok: true }]) {
      await assert.rejects(L.chargerCatalogue(async () => rep), (e) => e instanceof L.ErreurReponse && L.classerErreurAppel(e).message === 'Le catalogue ne se charge pas.');
    }
  });
});

describe('C7 recherche, filtres, vues, tri', () => {
  const familles = FAMILLES.map(L.preparerFamille);
  const articles = [
    brut({ id: '1', libelle: 'Prisé murale', familleId: 'f1a' }),
    brut({ id: '2', libelle: 'Câble', code: 'PRISE-02', familleId: 'f1' }),
    brut({ id: '3', libelle: 'Pose', reference: 'REF-prise', familleId: 'f2', prixAchat: '200' }),
    brut({ id: '4', libelle: 'Interrupteur', marque: 'Prisemaster', familleId: '' }),
    brut({ id: '5', libelle: 'Ancienne prise', actif: false, familleId: 'f1a' }),
    brut({ id: '6', libelle: 'Lampe', familleId: 'f2', prixAchat: null }),
  ].map(L.preparerArticle);
  const ids = (l) => l.map((a) => a.id).sort();
  test('C7 recherche sans accents ni casse sur libellé, code, référence, marque ; les désactivés hors de la vue Liste', () => {
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { recherche: 'PRISE' })), ['1', '2', '3', '4']);
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { recherche: 'cable' })), ['2']);
  });
  test('C7 filtre Famille : une famille de premier niveau compte ses sous-familles ; deux cases = « ou » ; « Sans famille »', () => {
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { cochees: ['f1'] })), ['1', '2']);
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { cochees: ['f1a'] })), ['1']);
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { cochees: ['f1a', 'f2'] })), ['1', '3', '6']);
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { cochees: [L.SANS_FAMILLE] })), ['4']);
  });
  test('C7 Archives = articles désactivés seulement', () => {
    assert.deepEqual(ids(L.filtrerArticles(articles, familles, { vue: 'archives' })), ['5']);
  });
  test('C7 tri : libellé (alphabétique), prix de vente (décroissant, sans prix à la fin), dernière modification', () => {
    const actifs = L.filtrerArticles(articles, familles, {});
    assert.deepEqual(L.trierArticles(actifs, { critere: 'libelle', sens: 'asc' }).map((a) => a.libelle), ['Câble', 'Interrupteur', 'Lampe', 'Pose', 'Prisé murale']);
    assert.deepEqual(L.trierArticles(actifs, { critere: 'prixVente', sens: 'desc' }).map((a) => a.id), ['3', '2', '4', '1', '6']);
    assert.deepEqual(L.trierArticles(actifs, { critere: 'prixVente', sens: 'asc' }).map((a) => a.id).at(-1), '6');
    const dates = [brut({ id: 'v', libelle: 'Vieux', modifieLe: '2026-01-01T10:00:00Z' }), brut({ id: 'n', libelle: 'Neuf', modifieLe: '2026-11-01T10:00:00Z' })].map(L.preparerArticle);
    assert.deepEqual(L.trierArticles(dates, { critere: 'modifieLe', sens: 'desc' }).map((a) => a.id), ['n', 'v']);
  });
  test('C7 options du groupe « Famille » : arbre, « Sans famille » si un article n\'en a pas, aucun groupe sans familles', () => {
    const o = L.optionsFamilles(familles, articles);
    assert.deepEqual(o.map((x) => [x.valeur, x.niveau]), [['f1', 0], ['f1a', 1], ['f2', 0], [L.SANS_FAMILLE, 0]]);
    assert.equal(o[0].note, 'inclut ses sous-familles');
    assert.equal(o[1].parent, 'f1');
    assert.deepEqual(L.optionsFamilles([], articles), []);
  });
});

describe('C9 erreurs de l\'appel', () => {
  const c = (code, message = '') => L.classerErreurAppel(Object.assign(new Error(message), { code: `functions/${code}` }));
  test('C9 table des erreurs : messages connus seulement, bouton qui convient', () => {
    assert.deepEqual(c('permission-denied', `${L.MESSAGE_ETEINT} [403]`), { message: L.MESSAGE_ETEINT, bouton: null }, 'le SDK ajoute le statut HTTP au message');
    assert.deepEqual(c('failed-precondition', `${L.MESSAGE_PAS_INSTALLE} [400]`), { message: L.MESSAGE_PAS_INSTALLE, bouton: 'reessayer' });
    assert.deepEqual(c('permission-denied', L.MESSAGE_ETEINT), { message: 'Devis 0.2.0 n\'est pas allumé dans cet espace.', bouton: null });
    for (const m of ['Accès à la base refusé.', 'Accès refusé par la base.', 'Ce compte n\'a pas accès aux devis.']) assert.deepEqual(c('permission-denied', m), { message: 'Ton accès à la base n\'est pas à jour.', bouton: 'reverifier' });
    assert.deepEqual(c('unauthenticated', 'x'), { message: 'Ta session a expiré : reconnecte-toi.', bouton: 'reessayer' });
    assert.deepEqual(c('failed-precondition', L.MESSAGE_PAS_BRANCHEE), { message: 'La base n\'est pas encore branchée.', bouton: 'reessayer' });
    assert.deepEqual(c('failed-precondition', L.MESSAGE_PAS_INSTALLE), { message: 'Le catalogue n\'est pas encore installé dans la base.', bouton: 'reessayer' });
    assert.deepEqual(c('failed-precondition', 'détail technique'), { message: 'Le catalogue ne se charge pas.', bouton: 'reessayer' });
    assert.deepEqual(c('unavailable', 'x'), { message: 'La base a un souci, réessaie dans un instant.', bouton: 'reessayer' });
    for (const k of ['not-found', 'unimplemented', 'internal']) assert.deepEqual(c(k, 'x'), { message: 'Le catalogue n\'est pas encore branché sur cet espace.', bouton: 'reessayer' });
    assert.deepEqual(c('invalid-argument', 'Demande invalide.'), { message: 'Le catalogue ne se charge pas.', bouton: 'reessayer' });
    assert.deepEqual(L.classerErreurAppel(new TypeError('Failed to fetch')), { message: 'Le catalogue ne se charge pas.', bouton: 'reessayer' });
  });
});

describe('C10 direct (signal.js)', () => {
  const minuteur = () => {
    const poses = [];
    return { poses, poser: (f) => { poses.push({ f, annule: false }); return poses.length - 1; }, annuler: (t) => { poses[t].annule = true; }, tirer: () => { for (const p of poses.splice(0)) if (!p.annule) p.f(); } };
  };
  test('C10 premier instantané : rien ; ensuite plusieurs changements rapprochés = UN rechargement ; arrêt : plus rien', () => {
    const m = minuteur();
    let rappel = null;
    let arretee = false;
    let recharges = 0;
    const arret = suivreSignal({ ecouter: (ok) => { rappel = ok; return () => { arretee = true; }; }, recharger: () => { recharges += 1; }, minuteur: m });
    rappel({ objet: '<b>x</b>' });
    m.tirer();
    assert.equal(recharges, 0);
    rappel(); rappel(); rappel(42);
    assert.equal(m.poses.length, 1, 'regroupés : un seul minuteur');
    m.tirer();
    assert.equal(recharges, 1);
    rappel();
    arret();
    m.tirer();
    assert.equal(recharges, 1, 'après l\'arrêt, aucun rechargement');
    assert.equal(arretee, true);
    rappel();
    assert.equal(m.poses.length, 0);
  });
  test('C10 erreur d\'écoute : un avertissement sans le texte de Firestore, rien ne casse', () => {
    const avertis = [];
    let surErreur = null;
    suivreSignal({ ecouter: (_ok, ko) => { surErreur = ko; return () => {}; }, recharger: () => {}, avertir: (m) => avertis.push(m) });
    surErreur(new Error('permission-denied: détail technique'));
    assert.equal(avertis.length, 1);
    assert.doesNotMatch(avertis[0], /permission|détail/);
    const avertis2 = [];
    suivreSignal({ ecouter: () => { throw new Error('x'); }, recharger: () => {}, avertir: (m) => avertis2.push(m) })();
    assert.equal(avertis2.length, 1);
  });
});

describe('C11 lecture seule', () => {
  test('C11 aucun fichier du module ne nomme une action d\'écriture ; seules lister_articles et lister_familles partent', () => {
    const dossier = 'js/modules/devisbase/';
    for (const f of readdirSync(new URL(`../${dossier}`, import.meta.url))) {
      assert.doesNotMatch(lire(dossier + f), /creer_|modifier_|activer_|renommer_/, f);
    }
    assert.deepEqual([...L.ACTIONS_LUES], ['lister_articles', 'lister_familles']);
    assert.match(lire('js/modules/devisbase/donnees.js'), /if \(!ACTIONS_LUES\.includes\(demande\?\.action\)\) throw/);
  });
  test('C11 aucun bouton « + Article » ni bouton jaune sur l\'écran', () => {
    const e = lire('js/modules/devisbase/ecran.js');
    assert.doesNotMatch(e, /bouton-principal/);
    assert.doesNotMatch(e, /'Article'\)/);
  });
  test('C11 imports : seulement les fichiers purs de Devis 0.1.0 (ouvrages.js, familles.js), rien des Achats', () => {
    for (const f of readdirSync(new URL('../js/modules/devisbase/', import.meta.url))) {
      const t = lire(`js/modules/devisbase/${f}`);
      for (const [, chemin] of t.matchAll(/from '([^']+)'/g)) {
        assert.ok(!/achats/.test(chemin), `${f} : ${chemin}`);
        if (chemin.startsWith('../devis/')) assert.ok(['../devis/ouvrages.js', '../devis/familles.js'].includes(chemin), `${f} : ${chemin}`);
      }
    }
    assert.doesNotMatch(lire('js/modules/devis/familles.js'), /^import /m);
    assert.deepEqual([...lire('js/modules/devis/ouvrages.js').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['./logique.js']);
  });
  test('C11 seul donnees.js parle au réseau (Firestore, fonctions) ; signal.js reste pur', () => {
    for (const f of ['logique.js', 'signal.js', 'ecran.js', 'export.js', 'index.js']) assert.doesNotMatch(lire(`js/modules/devisbase/${f}`), /firebase-firestore|firebase-functions|httpsCallable|onSnapshot/, f);
    assert.doesNotMatch(lire('js/modules/devisbase/signal.js'), /^import /m);
  });
});

describe('C12 export', () => {
  const familles = FAMILLES.map(L.preparerFamille);
  test('C12 CSV des articles : en-têtes, une ligne, désactivés compris, aucun identifiant interne ; formules neutralisées', () => {
    const arts = [
      brut({ id: 'id-secret-1', libelle: 'Prise double', code: 'PR-1', familleId: 'f1a', unite: 'u', reference: 'R1', marque: 'M1', urlSource: 'https://exemple.fr/p', creeLe: '2026-11-28T09:00:00Z', modifieLe: '2026-11-28T10:00:00Z' }),
      brut({ id: 'id-secret-2', libelle: '=SOMME(A1)', actif: false, familleId: 'f2' }),
    ].map(L.preparerArticle);
    const csv = L.articlesCsv(arts, familles);
    assert.ok(csv.startsWith('﻿'));
    const lignes = csv.slice(1).split('\r\n');
    assert.equal(lignes[0], 'Libellé;Code;Famille;Sous-famille;Unité;Type;Prix d’achat HT;Marge (%);Prix de vente HT;TVA (%);Référence;Marque;Adresse de la page produit;Actif;Créé le;Modifié le');
    assert.equal(lignes[1], 'Prise double;PR-1;Fournitures;Électricité;u;Fourniture;100,00;;120,00;20,00;R1;M1;https://exemple.fr/p;Oui;28/11/2026;28/11/2026');
    assert.match(lignes[2], /^'=SOMME\(A1\);;Main d’œuvre;;u;Fourniture;100,00;;120,00;20,00;;;;Non;;$/);
    assert.doesNotMatch(csv, /id-secret|f1a|espace_id|cree_par/);
    assert.equal(L.celluleCsv('a;b'), '"a;b"');
    assert.equal(L.celluleCsv('+1'), '\'+1');
    assert.equal(L.celluleCsv('@x'), '\'@x');
  });
  test('C12 CSV des familles : nom, famille parente, type, actif', () => {
    const csv = L.famillesCsv([...familles, L.preparerFamille({ id: 'z', nom: 'Vieille', actif: false, type: 'divers' })]);
    const lignes = csv.slice(1).split('\r\n');
    assert.deepEqual(lignes.slice(0, 5), ['Nom;Famille parente;Type;Actif', 'Fournitures;;Fourniture;Oui', 'Électricité;Fournitures;;Oui', 'Main d’œuvre;;Main d’œuvre;Oui', 'Vieille;;Divers;Non']);
  });
  test('C12 noms de fichiers datés', () => {
    const d = new Date('2026-11-28T12:00:00Z');
    assert.equal(L.nomFichierArticles(d), 'catalogue-articles-2026-11-28.csv');
    assert.equal(L.nomFichierFamilles(d), 'catalogue-familles-2026-11-28.csv');
  });
});
