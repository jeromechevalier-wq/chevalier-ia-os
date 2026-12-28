// AM3 (18/12/2026) : l'état d'une liste dans l'adresse. Routeur (requête en argument à part, jamais devinée dans un chemin) et outil commun js/os/etat-adresse.js.
// Un test par critère, le nom commence par son numéro (1 à 5, 24 et 25 du brief).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { definirPrefixe, routeDepuisHash, requeteDepuisHash, estSousPrefixe, lien, adresseAvecRequete, remplacerAdresse, surAdresseRemplacee, ROUTE_DEFAUT } from '../js/os/router.js';
import { etatVersRequete, requeteVersValeurs, estStandard, centimesDeTexte, ECRANS_BRANCHES, LONGUEUR_ECRITE_MAX, LONGUEUR_LUE_MAX } from '../js/os/etat-adresse.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

describe('AM3 · routeur', () => {
  const SANS_REQUETE = ['', '#/', '#/crm/personnes/', '#/crm/personnes/ab%20c', '#/achatsfactures/liste', '#/achatsfactures/liste/a-examiner', '#/achatsfactures/dev/toutes',
    '#/achatsfactures/examiner/f1', '#/achatsfactures/fournisseur/f1/a2', '#/achatsfactures/fournisseur-sans-fiche/Nom%20X/a2', '#/achatsfactures/chantier/c1/a2',
    '#/achatsfactures/article/x/a2', '#/achatsfactures/article-seul/y%2Fz/a2', '#/achatsfactures/historique', '#/achatsfactures/pile', '#/reglages'];
  const ancienne = (hash, pref = '') => { // la fonction d'AVANT cette PR, recopiée : le résultat sans « ? » doit être identique
    const brut = decodeURIComponent(String(hash ?? '').replace(/^#\/?/, '')).replace(/\/+$/, '');
    if (!pref) return brut || ROUTE_DEFAUT;
    const bas = brut.toLowerCase(); const p = pref.toLowerCase();
    if (bas === p) return '';
    if (bas.startsWith(`${p}/`)) return brut.slice(p.length + 1);
    return '';
  };
  test('1. sans « ? », routeDepuisHash donne exactement le résultat d’avant (avec et sans préfixe client)', () => {
    for (const h of SANS_REQUETE) {
      assert.equal(routeDepuisHash(h), ancienne(h), h);
      const avecPrefixe = h.replace('#/', '#/espace/acme/');
      if (h.startsWith('#/') && h !== '#/') assert.equal(routeDepuisHash(avecPrefixe, 'espace/acme'), ancienne(avecPrefixe, 'espace/acme'), avecPrefixe);
    }
  });
  test('1. une adresse mal encodée (« % » seul) se lit telle quelle, sans exception', () => {
    for (const h of ['#/courrier/tri/abc%', '#/achatsfactures/examiner/%E0%A4%A']) assert.equal(routeDepuisHash(h), h.slice(2), h);
    assert.equal(routeDepuisHash('#/espace/acme/courrier/tri/abc%', 'espace/acme'), 'courrier/tri/abc%');
  });
  test('1. avec « ? » : la route est celle du chemin ; %3F reste dans le chemin ; requeteDepuisHash ne lève jamais', () => {
    assert.equal(routeDepuisHash('#/achatsfactures/liste?tri=montant&sens=desc'), 'achatsfactures/liste');
    assert.equal(routeDepuisHash('#/espace/acme/achatsfactures/liste/a-examiner?q=x', 'espace/acme'), 'achatsfactures/liste/a-examiner');
    assert.equal(routeDepuisHash('#/achatsfactures/article-seul/a%3Fb/f1'), 'achatsfactures/article-seul/a?b/f1');
    assert.equal(routeDepuisHash('#/achatsfactures/article-seul/a%3Fb/f1?tri=montant'), 'achatsfactures/article-seul/a?b/f1');
    assert.equal(requeteDepuisHash('#/achatsfactures/liste?tri=montant&sens=desc'), 'tri=montant&sens=desc');
    assert.equal(requeteDepuisHash('#/achatsfactures/liste'), '');
    for (const h of ['%E0%A4%A', '?', '??', '?a=%', '#/x?%', null, undefined, '#/x?a=%E0%A4%A']) assert.doesNotThrow(() => requeteDepuisHash(h), String(h));
    assert.equal(requeteDepuisHash('?'), '');
    assert.equal(requeteDepuisHash('#/x?a=1?b=2'), 'a=1?b=2');
  });
  test('1. estSousPrefixe accepte une adresse avec requête ; lien() ne devine jamais une requête dans un chemin', () => {
    assert.equal(estSousPrefixe('#/espace/x?tri=montant', 'espace/x'), true);
    assert.equal(estSousPrefixe('#/espace/x/achatsfactures/liste?q=a', 'espace/x'), true);
    assert.equal(estSousPrefixe('#/espace/xy?q=a', 'espace/x'), false);
    assert.equal(lien('achatsfactures/liste', ''), '#/achatsfactures/liste');
    assert.equal(lien('achatsfactures/article-seul/a?b/f1', ''), '#/achatsfactures/article-seul/a?b/f1'); // le « ? » d'un chemin reste un caractère du chemin : aucune coupure
    assert.equal(adresseAvecRequete('achatsfactures/liste', 'tri=montant', ''), '#/achatsfactures/liste?tri=montant');
    assert.equal(adresseAvecRequete('achatsfactures/liste', '', ''), '#/achatsfactures/liste');
    assert.equal(adresseAvecRequete('achatsfactures/liste', '?q=a', 'espace/acme'), '#/espace/acme/achatsfactures/liste?q=a');
  });
});

const SCHEMA = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: ['date', 'montant', 'nom'], defaut: 'date', ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: 'desc', ecrireSiNonStandard: true, defautSelon: (v) => (v.tri === 'nom' ? 'asc' : 'desc') },
  { cle: 'statuts', param: 'statut', type: 'liste', autorises: ['a', 'b', 'c'], defaut: [] },
  { cle: 'noms', param: 'nom', type: 'liste', defaut: [] },
  { cle: 'du', param: 'du', type: 'date', defaut: '' },
  { cle: 'mini', param: 'mini', type: 'montant', defaut: '' },
  { cle: 'tests', param: 'tests', type: 'choix', choix: ['exclure', 'seulement'], equivalents: { inclure: '' }, defaut: '' },
  { cle: 'q', param: 'q', type: 'texte', max: 200, defaut: '' },
]);
const lire = (r) => requeteVersValeurs(r, SCHEMA);

describe('AM3 · remplacerAdresse prévient la coque seulement quand la ROUTE change', () => {
  test('1. requête seule = aucun abonné appelé ; chemin changé = abonné appelé ; adresse identique = rien', () => {
    const avant = { location: globalThis.location, history: globalThis.history };
    globalThis.location = { hash: '#/crm/accueil', pathname: '/', search: '' };
    globalThis.history = { state: null, replaceState: (_e, _t, url) => { globalThis.location.hash = url.slice(url.indexOf('#')); } };
    const appels = [];
    const retirer = surAdresseRemplacee((route) => appels.push(route));
    try {
      remplacerAdresse('achatsfactures/liste'); // le chemin change
      assert.deepEqual(appels, ['achatsfactures/liste']);
      remplacerAdresse('achatsfactures/liste', { requete: 'tri=montant&sens=desc' }); // seule la requête change
      remplacerAdresse('achatsfactures/liste', { requete: 'tri=montant&sens=desc&q=exemple' });
      assert.equal(globalThis.location.hash, '#/achatsfactures/liste?tri=montant&sens=desc&q=exemple');
      assert.deepEqual(appels, ['achatsfactures/liste'], 'aucun abonné pour une requête seule');
      remplacerAdresse('achatsfactures/liste', { requete: 'tri=montant&sens=desc&q=exemple' }); // identique
      remplacerAdresse('achatsfactures/liste/a-examiner', { requete: 'tri=montant&sens=desc' }); // le chemin change (la vue)
      assert.deepEqual(appels, ['achatsfactures/liste', 'achatsfactures/liste/a-examiner']);
    } finally { retirer(); globalThis.location = avant.location; globalThis.history = avant.history; }
  });
});

describe('AM3 · préfixe client', () => {
  test('7. chez un client, l’adresse écrite garde le préfixe espace/<client>, la requête est lue et la route rendue est celle du module', () => {
    const avant = { location: globalThis.location, history: globalThis.history };
    globalThis.location = { hash: '#/espace/acme/crm/accueil', pathname: '/', search: '' };
    globalThis.history = { state: null, replaceState: (_e, _t, url) => { globalThis.location.hash = url.slice(url.indexOf('#')); } };
    definirPrefixe('espace/acme');
    const appels = [];
    const retirer = surAdresseRemplacee((route) => appels.push(route));
    try {
      remplacerAdresse('achatsfactures/liste', { requete: 'tri=montant&sens=desc&statut=refusee' });
      assert.equal(globalThis.location.hash, '#/espace/acme/achatsfactures/liste?tri=montant&sens=desc&statut=refusee');
      assert.deepEqual(appels, ['achatsfactures/liste']);
      assert.equal(routeDepuisHash(globalThis.location.hash, 'espace/acme'), 'achatsfactures/liste');
      assert.equal(requeteDepuisHash(globalThis.location.hash), 'tri=montant&sens=desc&statut=refusee');
      remplacerAdresse('achatsfactures/liste', { requete: 'tri=date&sens=desc&q=exemple' });
      assert.deepEqual(appels, ['achatsfactures/liste'], 'requête seule : aucun abonné');
    } finally { retirer(); definirPrefixe(''); globalThis.location = avant.location; globalThis.history = avant.history; }
  });
});

describe('AM3 · outil commun', () => {
  test('2. aller-retour exact : chaque réglage seul, puis tous ensemble ; l’état standard donne une requête vide', () => {
    const std = lire('').valeurs;
    assert.equal(etatVersRequete(std, SCHEMA), '');
    assert.equal(estStandard(std, SCHEMA), true);
    const cas = [{ statuts: ['a', 'c'] }, { noms: ['Fournisseur Exemple', 'Autre & Cie'] }, { du: '2026-03-01' }, { mini: '100.5' }, { tests: 'exclure' }, { q: 'exemple é' }, { tri: 'montant', sens: 'asc' }];
    for (const c of [...cas, Object.assign({}, ...cas)]) {
      const v = { ...std, ...c };
      const r = etatVersRequete(v, SCHEMA);
      assert.deepEqual(lire(r).valeurs, v, r);
      assert.equal(etatVersRequete(lire(r).valeurs, SCHEMA), r, `stable : ${r}`); // texte d'adresse stable
    }
  });
  test('2. un état non standard écrit toujours tri et sens, même égaux à leur défaut', () => {
    const r = etatVersRequete({ ...lire('').valeurs, statuts: ['b'] }, SCHEMA);
    assert.equal(r, 'tri=date&sens=desc&statut=b');
  });
  test('2. les montants sont égaux en VALEUR (centimes), pas en texte : « 100,50 » et 100.5', () => {
    assert.equal(centimesDeTexte('100,50'), 10050);
    assert.equal(centimesDeTexte('-100'), -10000);
    assert.equal(centimesDeTexte('1 000,25'), 100025);
    assert.equal(centimesDeTexte('abc'), null);
    assert.equal(centimesDeTexte('1234567890123'), null); // plus de 12 chiffres
    const r = etatVersRequete({ ...lire('').valeurs, mini: '100,50' }, SCHEMA);
    assert.match(r, /mini=100\.5$/);
    assert.equal(centimesDeTexte(lire(r).valeurs.mini), 10050);
  });
  test('3. une valeur invalide est ignorée sans exception ; les valeurs valables sont gardées ; `ignores` est rempli ; les négatifs sont acceptés', () => {
    const r = lire('tri=zzz&sens=haut&du=2026-02-30&mini=abc&statut=inconnu&statut=a&tests=oui&nom=Un');
    assert.equal(r.valeurs.tri, 'date');
    assert.equal(r.valeurs.sens, 'desc');
    assert.equal(r.valeurs.du, '');
    assert.equal(r.valeurs.mini, '');
    assert.deepEqual(r.valeurs.statuts, ['a']);
    assert.deepEqual(r.valeurs.noms, ['Un']);
    assert.equal(r.reconnus, true);
    for (const n of ['tri', 'sens', 'du', 'mini', 'statut', 'tests']) assert.ok(r.ignores.includes(n), n);
    assert.equal(lire('mini=-100').valeurs.mini, '-100');
    for (const mauvaise of ['', '%', '%E0%A4%A', '<script>alert(1)</script>', `q=${'x'.repeat(5000)}`, Array.from({ length: 200 }, (_, i) => `nom=F${i}`).join('&'), 'x'.repeat(3000)]) {
      assert.doesNotThrow(() => lire(mauvaise), mauvaise.slice(0, 20));
    }
    assert.equal(lire(`q=${'x'.repeat(5000)}`).reconnus, false); // au-delà de 2 000 caractères : tout est ignoré
    const deuxCents = lire(Array.from({ length: 200 }, (_, i) => `nom=F${i}`).join('&'));
    assert.equal(deuxCents.valeurs.noms.length, 50); // 50 valeurs au plus ; les autres sont ignorées
    assert.ok(deuxCents.ignores.includes('nom'));
    assert.equal(lire(`q=${'x'.repeat(500)}`).valeurs.q.length, 200); // texte tronqué
    const html = lire('q=%3Cscript%3Ealert(1)%3C%2Fscript%3E').valeurs.q;
    assert.equal(html, '<script>alert(1)</script>'); // gardé comme TEXTE : l'écran ne l'écrit que par textContent
  });
  test('4. tri sans sens prend le sens naturel de la colonne ; sens sans tri s’applique au tri par défaut ; tests=inclure est lu comme standard', () => {
    assert.deepEqual([lire('tri=nom').valeurs.tri, lire('tri=nom').valeurs.sens], ['nom', 'asc']);
    assert.deepEqual([lire('tri=montant').valeurs.tri, lire('tri=montant').valeurs.sens], ['montant', 'desc']);
    assert.deepEqual([lire('sens=asc').valeurs.tri, lire('sens=asc').valeurs.sens], ['date', 'asc']);
    const t = lire('tests=inclure');
    assert.equal(t.valeurs.tests, '');
    assert.equal(estStandard(t.valeurs, SCHEMA), true);
    assert.equal(etatVersRequete(t.valeurs, SCHEMA), '');
  });
  test('5. plus de 1 500 caractères : seuls les réglages entiers qui tiennent sont écrits, jamais d’erreur ; la requête écrite se relit', () => {
    const noms = Array.from({ length: 50 }, (_, i) => `Fournisseur Exemple numéro ${i} ${'x'.repeat(40)}`);
    const v = { ...lire('').valeurs, noms, statuts: ['a'], q: 'exemple' };
    let r;
    assert.doesNotThrow(() => { r = etatVersRequete(v, SCHEMA); });
    assert.ok(r.length <= LONGUEUR_ECRITE_MAX, String(r.length));
    assert.match(r, /^tri=date&sens=desc&statut=a/);
    const relu = lire(r).valeurs;
    for (const n of relu.noms) assert.ok(noms.includes(n), 'jamais une valeur coupée');
    assert.ok(LONGUEUR_ECRITE_MAX < LONGUEUR_LUE_MAX);
  });
});

describe('AM3 · périmètre', () => {
  const fichiers = (dossier) => readdirSync(dossier).flatMap((n) => { const p = join(dossier, n); return statSync(p).isDirectory() ? fichiers(p) : p.endsWith('.js') ? [p] : []; });
  const js = fichiers(join(RACINE, 'js'));
  const module = (p) => p.slice(join(RACINE, 'js/modules/').length).split('/')[0];
  test('25. chaque `etatDansAdresse: true` de js/ est dans ECRANS_BRANCHES ; seuls ces modules importent js/os/etat-adresse.js', () => {
    for (const p of js) {
      const t = readFileSync(p, 'utf8');
      if (p.startsWith(join(RACINE, 'js/modules/')) && /etatDansAdresse\s*:\s*true/.test(t)) assert.ok(ECRANS_BRANCHES.includes(module(p)), p);
      if (/from\s+['"][./]*os\/etat-adresse\.js['"]/.test(t) && p.startsWith(join(RACINE, 'js/modules/'))) assert.ok(ECRANS_BRANCHES.includes(module(p)), `${p} importe l'outil sans être dans la liste`);
    }
    assert.ok(ECRANS_BRANCHES.includes('achatsfactures'));
  });
  test('27. docs/consignes-ui.md contient la règle écrite', () => {
    const t = readFileSync(join(RACINE, 'docs/consignes-ui.md'), 'utf8');
    assert.match(t, /### L'état d'une liste vit dans l'adresse \(18\/12\/2026, AM3\)/);
  });
});

describe('lien direct mal encodé', () => {
  test('un « % » seul ou une adresse coupée ne lève pas d’erreur : la route est lue telle quelle (l’appli démarre)', () => {
    definirPrefixe('');
    assert.equal(routeDepuisHash('#/recherche/resultats/50%'), 'recherche/resultats/50%');
    assert.equal(routeDepuisHash('#/crm/fiche/abc%C3'), 'crm/fiche/abc%C3');
    assert.equal(routeDepuisHash('#/espace/acme/crm/liste%', 'espace/acme'), 'crm/liste%');
  });
});
