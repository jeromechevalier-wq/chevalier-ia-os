// P5 « Onglets PR2 » : la logique pure de la barre des onglets de travail dans la coque (js/os/postes-coque.js), sans serveur ni navigateur.
// P5.17 la règle de `activer` (cas a à d, collision, accueil, table de partage Factures, titres de repli) et la surbrillance du menu extraite ; P5.16 l'erreur du magasin ne sort pas ;
// P5.18 le bloc de CSS (aucune couleur en dur, aucune règle téléphone) ; répartition de la ligne (Q7) ; fermeture (O8) ; statique (fichiers purs, branchés dans shell.js seulement).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes, cleDeListe } from '../js/os/postes.js';
import { entreesAllumees, posteDeRoute, appliquerRoute, appliquerRouteSure, cibleDeFermeture, croixVisible, repartir, POSTES_PARTAGES, posteVise, demandeCorrespond, creerPostesDeEcran } from '../js/os/postes-coque.js';
import { cleDeChose } from '../js/os/postes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

// La vraie table du menu (shell.js), lue dans le code : si elle change, ce test la suit.
const SOUS_ENTREE = new Function(`return ${/const ROUTES_SOUS_ENTREE = (\[\[.*?\]\]);/.exec(lire('js/os/shell.js'))[1]}`)();

const ENTREES = [
  { chemin: 'crm/accueil', libelle: 'Accueil' },
  { chemin: 'crm/personnes', libelle: 'Personnes' },
  { chemin: 'crm/affaires', libelle: 'Affaires' },
  { chemin: 'projets/projets', libelle: 'Projets', prefixe: 'projets' },
  { chemin: 'devis/liste', libelle: 'Devis' },
  { chemin: 'devis/relances', libelle: 'Relances' },
  { chemin: 'achatsfactures/liste/a-examiner', libelle: 'Factures à contrôler' },
  { chemin: 'tableauachats/tableau/hausses', libelle: 'Hausses de prix' },
  { chemin: 'tableauachats/negociations', libelle: 'Négociations' },
  { chemin: 'achatsfournisseurs/liste', libelle: 'Fournisseurs', prefixe: 'achatsfournisseurs' },
  { chemin: 'achatsfactures/liste', libelle: 'Toutes les factures', prefixe: 'achatsfactures' },
  { chemin: 'tableauachats/tableau', libelle: 'Tableau de bord des achats', prefixe: 'tableauachats' },
];
const lienDe = (r) => `#/${r}`;
const CTX = (extra = {}) => ({ entrees: ENTREES, sousEntree: SOUS_ENTREE, accueil: 'crm/accueil', lienDe, nomDeModule: (s) => ({ pilotage: 'Pilotage', crm: 'Affaires', devisbase: 'Devis 0.2.0' }[s] ?? null), ...extra });

// L'ANCIENNE logique de surbrillance (shell.js, `activer` avant P5), recopiée telle quelle sur des objets simples : la nouvelle doit donner EXACTEMENT les mêmes résultats.
function ancienne(route, entrees, sousEntree) {
  const direct = (a) => route === a.chemin || route.startsWith(`${a.chemin}/`);
  const exacte = entrees.some(direct);
  const plusLongue = Math.max(0, ...entrees.filter(direct).map((a) => a.chemin.length));
  return entrees.map((a) => {
    const chemin = sousEntree.find(([prefixe]) => route === prefixe || route.startsWith(`${prefixe}/`))?.[1];
    return (direct(a) && a.chemin.length === plusLongue) || (!exacte && chemin === a.chemin)
      || Boolean(!exacte && a.prefixe && route.startsWith(`${a.prefixe}/`));
  });
}

describe('P5.17 surbrillance du menu extraite : mêmes résultats qu\'avant', () => {
  const ROUTES = [
    '', 'crm/accueil', 'crm/personnes', 'crm/personnes/p1', 'crm/organisations', 'crm/organisations/o1', 'crm/affaires', 'crm/affaires/a1', 'projets/projets', 'projets/archives',
    'projets/modeles', 'projets/modeles/m1', 'projets/fiche/x', 'devis/liste', 'devis/relances', 'devis/relances/x', 'devis/editeur/d1', 'devis/voir/d1', 'achatsfactures/liste',
    'achatsfactures/liste/a-examiner', 'achatsfactures/liste/a-examiner/f1', 'achatsfactures/examiner/f1', 'achatsfactures/pile', 'achatsfactures/tableau', 'tableauachats/tableau',
    'tableauachats/tableau/hausses', 'tableauachats/tableau/hausses/x', 'tableauachats/negociations', 'tableauachats/negociations/n1', 'tableauachats/autre', 'achatsfournisseurs/liste',
    'achatsfournisseurs/fiche/f1', 'reglages', 'journal', 'crm/journal', 'inconnu/page', 'mcp/infos', 'crm/accueilx', 'crm/personnesx',
  ];
  test('P5.17 toutes les routes (dont celles de ROUTES_SOUS_ENTREE, data-prefixe, entrées imbriquées) allument les mêmes entrées qu\'avant', () => {
    for (const route of ROUTES) assert.deepEqual(entreesAllumees(route, ENTREES, SOUS_ENTREE), ancienne(route, ENTREES, SOUS_ENTREE), route);
    for (const [prefixe] of SOUS_ENTREE) assert.deepEqual(entreesAllumees(`${prefixe}/x`, ENTREES, SOUS_ENTREE), ancienne(`${prefixe}/x`, ENTREES, SOUS_ENTREE), prefixe);
  });
  test('P5.17 entrée imbriquée : la plus longue gagne ; menu sans entrée : aucun allumage, sans erreur', () => {
    const a = entreesAllumees('achatsfactures/liste/a-examiner', ENTREES, SOUS_ENTREE);
    assert.deepEqual(ENTREES.filter((_, i) => a[i]).map((e) => e.chemin), ['achatsfactures/liste/a-examiner']);
    assert.deepEqual(entreesAllumees('crm/accueil', [], SOUS_ENTREE), []);
  });
});

describe('P5.17 posteDeRoute : clé, type et titre', () => {
  test('P5.17 une entrée du menu = un poste (titre = libellé) ; la table de partage met deux raccourcis dans UN poste « Factures »', () => {
    const n = posteDeRoute('tableauachats/negociations', CTX());
    assert.deepEqual(n, { cle: 'liste:tableauachats/negociations', type: 'tableauachats/negociations', titre: 'Négociations', adresse: '#/tableauachats/negociations' });
    const a = posteDeRoute('achatsfactures/liste', CTX());
    const b = posteDeRoute('achatsfactures/liste/a-examiner', CTX());
    assert.equal(a.cle, b.cle);
    assert.equal(a.cle, cleDeListe('factures'));
    assert.equal(a.titre, 'Factures');
    assert.equal(b.titre, 'Factures');
    assert.notEqual(a.adresse, b.adresse);
    assert.ok(POSTES_PARTAGES['achatsfactures/liste'] && POSTES_PARTAGES['achatsfactures/liste/a-examiner']);
    // une fiche reste dans l'entrée que le menu allume (M4)
    assert.equal(posteDeRoute('achatsfactures/examiner/f1', CTX()).cle, cleDeListe('factures'));
    assert.equal(posteDeRoute('crm/personnes/p1', CTX()).titre, 'Personnes');
  });
  test('P5.17 titres de repli : Réglages, Journal, nom du module, premier segment avec majuscule ; jamais vide ni « undefined »', () => {
    assert.equal(posteDeRoute('reglages', CTX()).titre, 'Réglages');
    assert.equal(posteDeRoute('reglages/espace', CTX()).cle, cleDeListe('reglages'));
    assert.equal(posteDeRoute('journal', CTX()).titre, 'Journal');
    assert.equal(posteDeRoute('crm/journal', CTX()).titre, 'Journal');
    assert.equal(posteDeRoute('pilotage/tableau', CTX()).titre, 'Pilotage');
    assert.equal(posteDeRoute('devisbase/x', CTX()).titre, 'Devis 0.2.0');
    assert.equal(posteDeRoute('mcp/infos', CTX()).titre, 'Mcp');
    for (const nom of [() => { throw new Error('x'); }, () => '', () => '  ', () => undefined, null]) {
      const p = posteDeRoute('machin/chose', CTX({ nomDeModule: nom }));
      assert.equal(p.titre, 'Machin');
      assert.notEqual(p.titre, 'undefined');
      assert.ok(p.titre.trim());
    }
    assert.equal(posteDeRoute('', CTX()), null);
  });
  test('P5.17 l\'Accueil passe avant la table et avant l\'entrée du menu qui porte la même route (chez Jérôme comme chez un client)', () => {
    assert.deepEqual(posteDeRoute('crm/accueil', CTX()), { cle: 'liste:accueil', type: 'accueil', titre: 'Accueil', adresse: '#/crm/accueil' });
    const client = CTX({ accueil: 'devis/liste' });
    assert.equal(posteDeRoute('devis/liste', client).cle, 'liste:accueil');
    assert.equal(posteDeRoute('devis/liste', client).titre, 'Devis'); // le libellé de l'entrée qui porte exactement la route (décision prise seul)
    assert.equal(posteDeRoute('crm/accueil', CTX()).titre, 'Accueil');
    assert.equal(posteDeRoute('devis/liste', CTX({ accueil: 'devis/liste', entrees: [] })).titre, 'Accueil');
    assert.equal(posteDeRoute('crm/accueil', client).cle, 'liste:crm/accueil'); // plus l'accueil : une entrée comme une autre
    // accueil vide ou null : pas de poste Accueil, rien ne plante
    for (const accueil of [null, '', undefined]) assert.equal(posteDeRoute('crm/accueil', CTX({ accueil })).cle, 'liste:crm/accueil');
  });
});

describe('P5.17 la règle de activer(route) : cas (a) à (d) et collision', () => {
  const nouveauMagasin = () => creerMagasinPostes();
  const aller = (m, route, extra = {}) => appliquerRoute(m, route, CTX(extra));

  test('P5.17 (a) route vide : rien ne change ; sans poste, le poste Accueil s\'ouvre (la barre n\'est jamais vide) ; sans accueil, rien', () => {
    const m = nouveauMagasin();
    aller(m, 'tableauachats/negociations');
    const avant = JSON.stringify(m.liste());
    assert.equal(aller(m, '').action, 'rien');
    assert.equal(JSON.stringify(m.liste()), avant);
    const vide = nouveauMagasin();
    assert.equal(aller(vide, '').action, 'ouvert');
    assert.deepEqual(vide.liste().map((p) => p.cle), ['liste:accueil']);
    const sans = nouveauMagasin();
    assert.equal(aller(sans, '', { accueil: null }).action, 'rien');
    assert.deepEqual(sans.liste(), []);
  });
  test('P5.17 (b) un poste porte déjà cette adresse : il devient actif, rien n\'est créé ni remplacé', () => {
    const m = nouveauMagasin();
    aller(m, 'achatsfactures/liste');
    aller(m, 'tableauachats/negociations', { depuisMenu: true });
    const r = aller(m, 'achatsfactures/liste');
    assert.equal(r.action, 'active');
    assert.equal(m.actif().cle, 'liste:factures');
    assert.deepEqual(m.liste().map((p) => p.titre), ['Factures', 'Négociations']);
  });
  test('P5.17 (c) depuis le menu : ouvre un poste à droite, retrouve celui de la même clé (une entrée de la table change son adresse), sans remplacer l\'actif', () => {
    const m = nouveauMagasin();
    aller(m, 'crm/personnes');
    assert.equal(aller(m, 'tableauachats/negociations', { depuisMenu: true }).action, 'ouvert');
    assert.equal(aller(m, 'achatsfactures/liste', { depuisMenu: true }).action, 'ouvert');
    assert.equal(aller(m, 'achatsfactures/liste/a-examiner', { depuisMenu: true }).action, 'ouvert'); // même clé : retrouvé, pas doublé
    assert.deepEqual(m.liste().map((p) => p.titre), ['Personnes', 'Négociations', 'Factures']);
    assert.equal(m.actif().adresse, '#/achatsfactures/liste/a-examiner');
    aller(m, 'crm/personnes', { depuisMenu: true });
    assert.equal(m.actif().cle, 'liste:crm/personnes');
    assert.equal(m.liste().length, 3);
  });
  test('P5.17 (d) sinon (lien, Retour sans onglet, signet) : dans le poste ACTIF, même place, clé, titre et adresse changent ; sans poste actif, un poste est créé', () => {
    const m = nouveauMagasin();
    assert.equal(aller(m, 'crm/personnes').action, 'ouvert'); // premier affichage (O12)
    aller(m, 'tableauachats/negociations', { depuisMenu: true });
    aller(m, 'crm/affaires', { depuisMenu: true });
    aller(m, 'crm/personnes'); // l'adresse d'un autre onglet : il s'active (b)
    const r = aller(m, 'devis/relances');
    assert.equal(r.action, 'remplace');
    assert.deepEqual(m.liste().map((p) => p.titre), ['Relances', 'Négociations', 'Affaires']); // l'actif était Personnes, en première place
    assert.equal(m.actif().cle, 'liste:devis/relances');
  });
  test('P5.17 collision : la clé calculée existe déjà sur un AUTRE poste = c\'est lui qui s\'active, l\'actif d\'avant reste tel quel', () => {
    const m = nouveauMagasin();
    aller(m, 'achatsfactures/liste');
    aller(m, 'crm/personnes', { depuisMenu: true });
    const avant = m.trouver('liste:crm/personnes');
    const r = aller(m, 'achatsfactures/examiner/f1'); // clé « factures », portée par le premier poste
    assert.equal(r.action, 'remplace');
    assert.equal(m.actif().cle, 'liste:factures');
    assert.equal(m.actif().adresse, '#/achatsfactures/examiner/f1');
    assert.deepEqual(m.trouver('liste:crm/personnes'), avant);
    assert.equal(m.liste().length, 2);
  });
  test('P5.16 une erreur du magasin ne sort pas : appliquerRouteSure rend « erreur » sans lever, et le magasin reste cohérent', () => {
    const casse = { liste: () => [], actif: () => ({ cle: 'liste:x' }), trouverParAdresse: () => null, remplacerActif: () => { throw new Error('panne simulée'); }, ouvrir: () => { throw new Error('panne simulée'); } };
    const r = appliquerRouteSure(casse, 'crm/personnes', CTX());
    assert.equal(r.action, 'erreur');
    assert.match(r.message, /panne simulée/);
    assert.doesNotThrow(() => appliquerRouteSure(null, 'crm/personnes', CTX()));
  });
});

describe('fermeture (O8) et croix de l\'Accueil', () => {
  const postes = (...cles) => cles.map((c) => ({ cle: c, adresse: `#/${c}` }));
  test('P5.5 voisin de gauche, sinon de droite, sinon l\'accueil, sinon rien ; sans toucher au magasin', () => {
    const l = postes('a', 'b', 'c');
    assert.deepEqual(cibleDeFermeture(l, 'b', 'crm/accueil'), { adresse: '#/a' });
    assert.deepEqual(cibleDeFermeture(l, 'a', 'crm/accueil'), { adresse: '#/b' });
    assert.deepEqual(cibleDeFermeture(postes('a'), 'a', 'crm/accueil'), { accueil: true });
    assert.equal(cibleDeFermeture(postes('a'), 'a', null), null);
    assert.equal(cibleDeFermeture(l, 'inconnu', 'crm/accueil'), null);
    assert.equal(l.length, 3);
  });
  test('P5.6 l\'Accueil n\'a pas de croix quand il est seul, et en a une dès qu\'il y a un autre onglet', () => {
    const accueil = { cle: 'liste:accueil' };
    assert.equal(croixVisible([accueil], accueil), false);
    assert.equal(croixVisible([accueil, { cle: 'liste:x' }], accueil), true);
    assert.equal(croixVisible([{ cle: 'liste:x' }], { cle: 'liste:x' }), true);
  });
});

describe('Q7 une seule ligne : répartition des onglets', () => {
  test('P5.7 tout tient = rien de caché ; sinon les derniers vont dans « autres » et le nombre est exact', () => {
    assert.deepEqual(repartir([100, 100, 100], 0, 300, 90), { visibles: [0, 1, 2], caches: [] });
    const r = repartir([100, 100, 100, 100], 0, 350, 90);
    assert.deepEqual(r.visibles, [0, 1]);
    assert.deepEqual(r.caches, [2, 3]);
  });
  test('P5.7 le poste actif est toujours visible : il prend la place du dernier visible, l\'ordre ne change pas', () => {
    const r = repartir([100, 100, 100, 100], 3, 350, 90);
    assert.deepEqual(r.visibles, [0, 3]);
    assert.deepEqual(r.caches, [1, 2]);
    const seul = repartir([300, 300], 1, 200, 90); // même seul, l'actif reste visible
    assert.deepEqual(seul.visibles, [1]);
    assert.deepEqual(seul.caches, [0]);
    for (let actif = 0; actif < 6; actif += 1) assert.ok(repartir([120, 90, 140, 100, 110, 130], actif, 330, 90).visibles.includes(actif));
  });
  test('P5.7 aucune liste : rien à répartir, sans erreur', () => {
    assert.deepEqual(repartir([], -1, 500, 90), { visibles: [], caches: [] });
  });
});

describe('P5.18 statique : fichiers purs, CSS sans couleur en dur ni règle téléphone', () => {
  test('P5.17 postes-coque.js est pur : ni document, ni window, ni stockage, ni fetch (code lu sans commentaires)', () => {
    const code = sansComm(lire('js/os/postes-coque.js'));
    for (const mot of ['document', 'window', 'localStorage', 'sessionStorage', 'fetch']) assert.doesNotMatch(code, new RegExp(`\\b${mot}\\b`), mot);
    assert.doesNotMatch(code, /CRM/);
    assert.doesNotMatch(sansComm(lire('js/os/barre-postes.js')), /CRM|localStorage|sessionStorage|innerHTML/);
  });
  test('P5.18 le bloc de CSS de la barre : aucune couleur en dur, aucune taille ou graisse en dur, aucune règle @media', () => {
    const css = lire('css/os.css');
    const debut = css.indexOf('barre des onglets de travail (P5');
    const fin = css.indexOf('champ intelligent */', debut);
    assert.ok(debut > 0 && fin > debut);
    const bloc = css.slice(debut, fin).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(bloc, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(bloc, /\brgba?\(/);
    assert.doesNotMatch(bloc, /@media/);
    assert.doesNotMatch(bloc, /font-size: *\d+px|font-weight: *[5-9]00\b|bold/);
    assert.match(bloc, /--poids-moyen/);
    assert.match(lire('css/tokens.css'), /--h-barre-postes: *\d+px/);
  });
  test('P5.20 seul shell.js crée le magasin et branche la barre ; main.js, router.js et espace-modules.js ne changent pas de rôle ; js/os/onglets.js est intact', () => {
    const shell = sansComm(lire('js/os/shell.js'));
    assert.match(shell, /creerMagasinPostes\(\)/);
    assert.match(shell, /creerBarrePostes\(/);
    assert.match(shell, /surNavigationAnnulee\(/);
    assert.doesNotMatch(shell, /localStorage|sessionStorage/);
    for (const f of ['js/main.js', 'js/os/router.js', 'js/os/espace-modules.js']) assert.doesNotMatch(lire(f), /barre-postes|postes-coque|creerMagasinPostes/, f);
    assert.doesNotMatch(sansComm(lire('js/os/barre-postes.js')), /data-onglet|class: 'onglet|dataset: \{ onglet/);
  });
  test('P5.17 le drapeau « vient du menu » : posé par clic simple (pas Ctrl, Cmd, Maj, Alt) sur le menu et le logo et par le menu du compte, effacé par une navigation annulée, jamais de minuteur', () => {
    const shell = sansComm(lire('js/os/shell.js'));
    assert.match(shell, /clicSimple = \(e\) => e\.button === 0 && !e\.ctrlKey && !e\.metaKey && !e\.shiftKey && !e\.altKey/);
    assert.match(shell, /nav\.addEventListener\('click', surClicMenu, true\)/);
    assert.match(shell, /marqueNom\.addEventListener\('click', surClicLogo, true\)/);
    assert.match(shell, /marqueHaut\.addEventListener\('click', surClicLogo, true\)/);
    assert.match(shell, /allerDepuisMenu = \(route\) => \(\) => \{[^}]*marquerMenu\(lien\(route\)\)/);
    assert.match(shell, /surNavigationAnnulee\(\(\) => \{ fermetureEnAttente = null; depuisMenu = false; \}\)/);
    const bloc = shell.slice(shell.indexOf('function activerPostes'), shell.indexOf('/** Nouveau nom et nouveau logo'));
    assert.doesNotMatch(bloc, /setTimeout|requestAnimationFrame/);
  });
});

// ───────────────────────────── P6 : contexte de la coque pour l'écran (posteVise, demande de poste, postes de chose, file d'attente de l'état)
describe('P6.13 posteVise : la même décision qu\u2019appliquerRoute', () => {
  const faire = () => { const m = creerMagasinPostes(); appliquerRoute(m, 'crm/accueil', CTX({ depuisMenu: true })); return m; };
  test('P6.13a route vide : le poste actif ; (b) un poste porte déjà l\u2019adresse : lui ; (c) menu et (d) onglet actif : la clé de posteDeRoute', () => {
    const m = faire();
    assert.equal(posteVise(m, '', CTX()).cle, cleDeListe('accueil'));
    assert.equal(posteVise(creerMagasinPostes(), '', CTX()), null);
    appliquerRoute(m, 'crm/personnes', CTX({ depuisMenu: true }));
    assert.equal(posteVise(m, 'crm/personnes', CTX()).cle, cleDeListe('crm/personnes')); // (b) l'adresse existe
    const attendu = posteDeRoute('crm/affaires', CTX());
    assert.equal(posteVise(m, 'crm/affaires', CTX()).cle, attendu.cle); // (c) et (d) : même clé que celle qu'`appliquerRoute` utilisera
    const r = appliquerRoute(m, 'crm/affaires', CTX());
    assert.equal(r.poste.cle, attendu.cle);
  });
  test('P6.13a collision : la vue d\u2019un poste existant rend la clé de ce poste, et appliquerRoute active le même', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/liste', CTX({ depuisMenu: true }));
    const vise = posteVise(m, 'achatsfactures/liste/a-examiner', CTX());
    assert.equal(vise.cle, cleDeListe('factures'));
    assert.equal(appliquerRoute(m, 'achatsfactures/liste/a-examiner', CTX({ depuisMenu: true })).poste.cle, vise.cle);
    assert.equal(m.liste().length, 1);
  });
});

describe('P6.13b demande de poste', () => {
  const DEMANDE = { poste: { cle: cleDeChose('fournisseur', 'fo1'), type: 'fournisseur', titre: 'Point Q Matériaux' }, adresse: '#/achatsfactures/fournisseur/fo1/f1' };
  test('P6.13b une demande qui correspond à la route : l\u2019onglet est ouvert, l\u2019adresse rangée est celle de la route reçue (jamais celle de l\u2019écran)', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/liste', CTX({ depuisMenu: true }));
    const vise = posteVise(m, 'achatsfactures/fournisseur/fo1/f1', CTX(), DEMANDE);
    assert.equal(vise.cle, DEMANDE.poste.cle);
    const r = appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f1', CTX({ demande: DEMANDE }));
    assert.deepEqual([r.action, r.poste.cle, r.poste.titre, r.poste.adresse], ['ouvert', DEMANDE.poste.cle, 'Point Q Matériaux', '#/achatsfactures/fournisseur/fo1/f1']);
    assert.deepEqual(m.liste().map((p) => p.cle), [cleDeListe('factures'), DEMANDE.poste.cle]);
  });
  test('P6.13b adresse comparée décodée des deux côtés ; une demande d\u2019une AUTRE route est abandonnée : la règle ordinaire s\u2019applique', () => {
    assert.equal(demandeCorrespond({ poste: DEMANDE.poste, adresse: '#/achatsfactures/fournisseur/a%20b' }, 'achatsfactures/fournisseur/a b', lienDe), true);
    assert.equal(demandeCorrespond(DEMANDE, 'achatsfactures/liste', lienDe), false);
    assert.equal(demandeCorrespond(null, 'achatsfactures/liste', lienDe), false);
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/liste', CTX({ depuisMenu: true }));
    const r = appliquerRoute(m, 'achatsfactures/liste/archivees', CTX({ demande: DEMANDE }));
    assert.equal(r.action, 'remplace');
    assert.equal(m.liste().length, 1);
  });
  test('P6.13b deux clics sur le même fournisseur : UN seul onglet, l\u2019adresse et la facture changent', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/liste', CTX({ depuisMenu: true }));
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f1', CTX({ demande: DEMANDE }));
    appliquerRoute(m, 'achatsfactures/liste', CTX());
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f2', CTX({ demande: { ...DEMANDE, adresse: '#/achatsfactures/fournisseur/fo1/f2' } }));
    assert.equal(m.liste().length, 2);
    assert.equal(m.actif().adresse, '#/achatsfactures/fournisseur/fo1/f2');
  });
});

describe('P6.13c postes de chose (adresses de fournisseur)', () => {
  test('P6.13c les deux familles d\u2019adresses rendent la clé de chose, le type fournisseur et un titre provisoire', () => {
    for (const route of ['achatsfactures/fournisseur/fo1', 'achatsfactures/fournisseur/fo1/f9']) {
      const p = posteDeRoute(route, CTX());
      assert.deepEqual([p.cle, p.type, p.titre, p.titreProvisoire, p.adresse], [cleDeChose('fournisseur', 'fo1'), 'fournisseur', 'Fournisseur', true, lienDe(route)], route);
    }
  });
  test('P6.13c identifiant pris TEL QUEL (le routeur a déjà décodé), jamais décodé deux fois ; adresse mal formée ou trop longue : règle ordinaire, jamais d\u2019exception', () => {
    assert.equal(posteDeRoute('achatsfactures/fournisseur/100%25', CTX()).cle, cleDeChose('fournisseur', '100%25'));
    for (const route of ['achatsfactures/fournisseur', 'achatsfactures/fournisseur/', 'achatsfactures/fournisseur//f1', 'achatsfactures/fournisseur/a/b/c', 'achatsfactures/fournisseurs/x']) {
      let p = null;
      assert.doesNotThrow(() => { p = posteDeRoute(route, CTX()); }, route);
      assert.notEqual(p?.type, 'fournisseur', route);
      assert.notEqual(p?.titreProvisoire, true, route);
    }
  });
  test('P6.13c « Examiner » reste dans l\u2019onglet Factures (M4 de P5) ; B5 : une route de fournisseur ouvre TOUJOURS son onglet, même sans passer par le menu', () => {
    assert.equal(posteDeRoute('achatsfactures/examiner/f1', CTX()).cle, cleDeListe('factures'));
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/liste', CTX({ depuisMenu: true }));
    const r = appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f1', CTX({ depuisMenu: false }));
    assert.equal(r.action, 'ouvert');
    assert.deepEqual(m.liste().map((p) => p.cle), [cleDeListe('factures'), cleDeChose('fournisseur', 'fo1')]);
    assert.equal(m.liste().length, 2); // l'onglet Factures n'a pas été remplacé
  });
  test('P6.13c M2 : le titre provisoire garde le vrai nom d\u2019un onglet existant (la fermeture de la facture ne change que l\u2019adresse) ; sans onglet, « Fournisseur »', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f1', CTX());
    assert.equal(m.actif().titre, 'Fournisseur');
    m.renommer(cleDeChose('fournisseur', 'fo1'), 'Point Q Matériaux');
    const r = appliquerRoute(m, 'achatsfactures/fournisseur/fo1', CTX());
    assert.equal(r.poste.titre, 'Point Q Matériaux');
    assert.equal(r.poste.adresse, '#/achatsfactures/fournisseur/fo1');
    assert.equal(m.liste().filter((p) => p.type === 'fournisseur').length, 1);
  });
});

describe('B1 postes de chose (adresses de chantier : fiche et factures dans deux modules, UN onglet père)', () => {
  test('B1 la fiche (achatschantiers/chantier/<id>) et une facture (achatsfactures/chantier/<id>/<facture>) désignent le MÊME onglet, de type chantier', () => {
    for (const route of ['achatschantiers/chantier/c1', 'achatsfactures/chantier/c1/f9']) {
      const p = posteDeRoute(route, CTX());
      assert.deepEqual([p.cle, p.type, p.titre, p.titreProvisoire], [cleDeChose('chantier', 'c1'), 'chantier', 'Chantier', true], route);
      assert.equal(p.adresse, lienDe(route), route);
    }
    assert.equal(posteDeRoute('achatsfactures/chantier/c1/f9', CTX()).fiche.adresse, lienDe('achatschantiers/chantier/c1')); // la fiche est TOUJOURS celle du module Chantiers
    assert.equal(posteDeRoute('achatschantiers/chantier/c1', CTX()).sous, null); // la fiche seule : pas de sous-onglet d'élément
    assert.equal(posteDeRoute('achatsfactures/chantier/c1/f9', CTX()).sous.cle, 'facture:f9');
  });
  test('B1 adresses mal formées ou d\u2019une autre famille : jamais d\u2019exception, jamais un onglet de chantier', () => {
    for (const route of ['achatschantiers/chantier', 'achatschantiers/chantier/', 'achatschantiers/chantier/c1/f9', 'achatsfactures/chantier/c1', 'achatsfactures/chantier/c1/', 'achatsfactures/chantier//f9', 'achatschantiers/liste/c1', 'achatschantiers/chantiers/c1']) {
      let p = null;
      assert.doesNotThrow(() => { p = posteDeRoute(route, CTX()); }, route);
      assert.notEqual(p?.type, 'chantier', route);
    }
  });
  test('B1 deux ouvertures du même chantier (fiche, puis facture) : UN seul onglet ; le vrai nom est gardé ; les fournisseurs ne sont pas touchés', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatschantiers/chantier/c1', CTX());
    m.renommer(cleDeChose('chantier', 'c1'), 'Villa Orvaline');
    const r = appliquerRoute(m, 'achatsfactures/chantier/c1/f9', CTX());
    assert.equal(r.poste.titre, 'Villa Orvaline');
    assert.equal(m.liste().filter((p) => p.type === 'chantier').length, 1);
    const f = posteDeRoute('achatsfactures/fournisseur/fo1/f1', CTX());
    assert.equal(f.type, 'fournisseur');
    assert.equal(f.fiche.adresse, lienDe('achatsfactures/fournisseur/fo1'));
  });
});

describe('P6.13d file d\u2019attente de l\u2019état et gestes de l\u2019écran (creerPostesDeEcran)', () => {
  function monter({ adresseCourante = '' } = {}) {
    const magasin = creerMagasinPostes();
    const appels = { naviguer: [], appliquer: [], avertir: [], redessiner: 0 };
    let courante = adresseCourante;
    const ctx = (vientDuMenu, demande) => CTX({ depuisMenu: vientDuMenu, demande });
    const g = creerPostesDeEcran({
      magasin, contexte: ctx, lien: lienDe, naviguer: (r) => { appels.naviguer.push(r); }, adresseActuelle: (a) => a === courante,
      redessiner: () => { appels.redessiner += 1; }, appliquer: (r) => { appels.appliquer.push(r); const d = g.prendreDemande(); appliquerRoute(magasin, r, ctx(false, d)); }, avertir: (m) => appels.avertir.push(m),
    });
    return { magasin, g, appels, ctx, poser: (a) => { courante = a; } };
  }
  const ETAT = { typeListe: 'facture', vue: 'toutes', filtresAjoutes: {}, recherche: 'x', tri: { critere: 'date', sens: 'desc' }, page: null, ligneOuverte: null };
  test('P6.13d écran monté avant activer : l\u2019état est mis en attente puis rangé APRÈS activer pour le bon poste', () => {
    const { magasin, g, ctx } = monter();
    const poste = g.posteDeEcran('achatsfactures/liste');
    assert.equal(poste.cle, cleDeListe('factures'));
    assert.equal(poste.etat, null);
    poste.garder(ETAT);
    assert.equal(magasin.trouver(cleDeListe('factures')), null); // pas encore de poste
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, g.prendreDemande()));
    g.rangerEtatEnAttente();
    assert.deepEqual(magasin.trouver(cleDeListe('factures')).etat, ETAT);
    // l'écran qui revient reçoit une copie de l'état gardé ; un état `{}` est rendu null (M3)
    assert.deepEqual(g.posteDeEcran('achatsfactures/liste').etat, ETAT);
    appliquerRoute(magasin, 'crm/personnes', ctx(true, null));
    assert.equal(g.posteDeEcran('crm/personnes').etat, null);
  });
  test('P6.13d l\u2019attente est abandonnée si le poste actif n\u2019est pas celui visé, effacée par un nouvel affichage et par une navigation annulée', () => {
    const { magasin, g, ctx } = monter();
    g.posteDeEcran('achatsfactures/liste').garder(ETAT);
    appliquerRoute(magasin, 'crm/personnes', ctx(true, null)); // l'écran a redirigé : un autre poste est actif
    g.rangerEtatEnAttente();
    assert.equal(magasin.trouver(cleDeListe('factures')), null);
    g.posteDeEcran('achatsfactures/liste').garder(ETAT);
    g.posteDeEcran('crm/personnes'); // nouvel affichage : l'attente d'avant est oubliée
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, null));
    g.rangerEtatEnAttente();
    assert.deepEqual(magasin.trouver(cleDeListe('factures')).etat, {});
    g.posteDeEcran('crm/affaires').garder(ETAT); // un poste qui n'existe pas encore : l'état est en attente
    g.effacer(); // navigation annulée
    appliquerRoute(magasin, 'crm/affaires', ctx(true, null));
    g.rangerEtatEnAttente();
    assert.deepEqual(magasin.trouver(cleDeListe('crm/affaires')).etat, {});
  });
  test('P6.13d M4 : l\u2019existence du poste se regarde au moment de `garder` (un alias crée le poste au milieu du montage)', () => {
    const { magasin, g, ctx } = monter();
    const poste = g.posteDeEcran('achatsfactures/liste');
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, null)); // activer pendant le montage
    poste.garder(ETAT);
    assert.deepEqual(magasin.trouver(cleDeListe('factures')).etat, ETAT);
  });
  test('P6.13d un état refusé (fonction) ne sort jamais : avertissement sans donnée, l\u2019ancien état reste', () => {
    const { magasin, g, appels, ctx } = monter();
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, null));
    const poste = g.posteDeEcran('achatsfactures/liste');
    poste.garder(ETAT);
    assert.doesNotThrow(() => poste.garder({ ...ETAT, recherche: () => 1 }));
    assert.equal(appels.avertir.length, 1);
    assert.deepEqual(magasin.trouver(cleDeListe('factures')).etat, ETAT);
  });
  test('P6.13d ouvrirOnglet : pose la demande puis navigue ; la demande est consommée par le premier activer ; naviguer sans effet : elle s\u2019applique tout de suite', () => {
    const { magasin, g, appels, ctx } = monter();
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, null));
    const cible = { cle: cleDeChose('fournisseur', 'fo1'), type: 'fournisseur', titre: 'Point Q Matériaux', adresse: 'achatsfactures/fournisseur/fo1/f1' };
    g.posteDeEcran('achatsfactures/liste').ouvrirOnglet(cible);
    assert.deepEqual(appels.naviguer, [cible.adresse]);
    assert.equal(g.posteDeEcran(cible.adresse).cle, cible.cle); // l'écran visé voit déjà son poste
    const demande = g.prendreDemande();
    assert.equal(demande?.poste.cle, cible.cle); // (posteDeEcran ne la consomme pas)
    assert.equal(g.prendreDemande(), null); // consommée une fois
    // adresse déjà courante
    const b = monter({ adresseCourante: '#/achatsfactures/fournisseur/fo1/f1' });
    appliquerRoute(b.magasin, 'achatsfactures/liste', b.ctx(true, null));
    b.g.posteDeEcran('achatsfactures/liste').ouvrirOnglet(cible);
    assert.deepEqual(b.appels.appliquer, [cible.adresse]);
    assert.equal(b.magasin.actif().cle, cible.cle);
  });
  test('P6.13d « Rester » (navigation annulée) : la demande est effacée, aucun onglet n\u2019est créé', () => {
    const { magasin, g, ctx } = monter();
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(true, null));
    g.posteDeEcran('achatsfactures/liste').ouvrirOnglet({ cle: cleDeChose('facture', 'f1'), type: 'facture', titre: 'Facture', adresse: 'achatsfactures/examiner/f1' });
    g.effacer();
    assert.equal(g.prendreDemande(), null);
    appliquerRoute(magasin, 'achatsfactures/liste', ctx(false, g.prendreDemande()));
    assert.equal(magasin.liste().length, 1);
  });
  test('P6.13d nommer change le titre sans toucher à la place ; poste inconnu ou titre vide : avertissement, jamais d\u2019exception', () => {
    const { magasin, g, appels, ctx } = monter();
    appliquerRoute(magasin, 'achatsfactures/fournisseur/fo1', ctx(true, null));
    const poste = g.posteDeEcran('achatsfactures/fournisseur/fo1');
    poste.nommer('Point Q Matériaux');
    assert.equal(magasin.trouver(cleDeChose('fournisseur', 'fo1')).titre, 'Point Q Matériaux');
    assert.equal(appels.redessiner, 1);
    assert.doesNotThrow(() => poste.nommer(''));
    magasin.fermer(cleDeChose('fournisseur', 'fo1'));
    assert.doesNotThrow(() => poste.nommer('Autre'));
    assert.equal(appels.avertir.length, 2);
  });
  test('P6.13d aucune erreur de la logique ne sort de posteDeEcran : null et un avertissement', () => {
    const g = creerPostesDeEcran({ magasin: null, contexte: () => ({}), lien: lienDe, naviguer() {}, adresseActuelle: () => false, redessiner() {}, appliquer() {}, avertir: () => {} });
    assert.equal(g.posteDeEcran('achatsfactures/liste'), null);
  });
});

describe('P6.13 statique : main.js ET espace-modules.js passent `poste` au module ; la coque le rend', () => {
  test('P6.13 les deux appels du module reçoivent le contexte de l\u2019onglet, la coque rend posteDeEcran, le menu n\u2019a pas changé', () => {
    for (const f of ['js/main.js', 'js/os/espace-modules.js']) assert.match(sansComm(lire(f)), /afficher\(coquille\.contenu, segs\.slice\(1\), \{[^}]*poste: coquille\.posteDeEcran/, f);
    assert.match(sansComm(lire('js/os/shell.js')), /return \{ contenu, activer, posteDeEcran/);
    const registre = lire('js/os/registre.js');
    assert.match(registre, /chemin: 'achatsfactures\/liste\/a-examiner'/);
    assert.match(registre, /chemin: 'achatsfactures\/liste'/);
    assert.doesNotMatch(registre, /achatsfactures\/dev/);
  });
  test('P6.13 le garde de sortie : la demande et l\u2019attente sont effacées par un SECOND abonnement (le premier garde son texte), sans minuteur', () => {
    const shell = sansComm(lire('js/os/shell.js'));
    assert.match(shell, /surNavigationAnnulee\(\(\) => \{ fermetureEnAttente = null; depuisMenu = false; \}\)/);
    assert.match(shell, /surNavigationAnnulee\(\(\) => postesDeEcran\.effacer\(\)\)/);
    assert.doesNotMatch(sansComm(lire('js/os/postes-coque.js')), /setTimeout|requestAnimationFrame/);
  });
});
