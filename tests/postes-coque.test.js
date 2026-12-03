// P5 « Onglets PR2 » : la logique pure de la barre des onglets de travail dans la coque (js/os/postes-coque.js), sans serveur ni navigateur.
// P5.17 la règle de `activer` (cas a à d, collision, accueil, table de partage Factures, titres de repli) et la surbrillance du menu extraite ; P5.16 l'erreur du magasin ne sort pas ;
// P5.18 le bloc de CSS (aucune couleur en dur, aucune règle téléphone) ; répartition de la ligne (Q7) ; fermeture (O8) ; statique (fichiers purs, branchés dans shell.js seulement).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes, cleDeListe } from '../js/os/postes.js';
import { entreesAllumees, posteDeRoute, appliquerRoute, appliquerRouteSure, cibleDeFermeture, croixVisible, repartir, POSTES_PARTAGES } from '../js/os/postes-coque.js';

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
