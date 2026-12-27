// Boîte à outils, partie écran (js/os/outils-ecran.js, 27/12/2026). C1.2 : chaque fonction rend la même chose que son MODÈLE d'origine.
// Tant que le modèle est dans le module, il n'est pas recopié ici : son texte est lu dans le fichier du module puis évalué tel quel ; ceux de Visites et d'Échéances,
// passés sur la brique (PR 1B), sont figés dans tests/modeles-figes-boite-a-outils.js. Tous jouent avec le vrai h() et le vrai icone() de js/os/ui.js,
// sur une fausse page minimale (juste ce que ui.js utilise). On compare le HTML produit par le modèle et par la brique : cas vide, cas faux, cas juste.
import { describe, test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Figes from './modeles-figes-boite-a-outils.js';

const adresseDe = (chemin) => new URL(`../${chemin}`, import.meta.url);
const lire = (chemin) => readFileSync(fileURLToPath(adresseDe(chemin)), 'utf8');

// ---------------------------------------------------------------- la fausse page
const enTirets = (cle) => cle.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`);
const echapper = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
class Node {
  constructor() { this.enfants = []; this.parent = null; }
  append(...ns) { for (const n of ns) { n.parent = this; this.enfants.push(n); } }
  get textContent() { return this.enfants.map((e) => e.textContent).join(''); }
}
class Texte extends Node {
  constructor(t) { super(); this.texte = t; }
  get textContent() { return this.texte; }
  get html() { return echapper(this.texte); }
}
/** Ce que rend `<template>.content.firstElementChild` : le HTML posé, gardé tel quel (l'icône). */
class Brut extends Node {
  constructor(source) { super(); this.source = source; }
  get textContent() { return ''; }
  get html() { return this.source; }
}
class Element extends Node {
  constructor(tag) { super(); this.tag = tag; this.dataset = {}; this.attributs = {}; this.style = {}; this.ecouteurs = {}; this.className = ''; }
  setAttribute(k, v) { this.attributs[k] = String(v); }
  getAttribute(k) { return this.attributs[k] ?? null; }
  addEventListener(nom, f) { (this.ecouteurs[nom] ??= []).push(f); }
  set innerHTML(source) { this.content = { firstElementChild: new Brut(source) }; }
  /** Tous les attributs que porterait la balise, dans l'ordre alphabétique : deux écritures du même élément donnent le même texte. */
  get attributsEcrits() {
    const tous = { ...this.attributs, ...Object.fromEntries(Object.entries(this.dataset).map(([k, v]) => [`data-${enTirets(k)}`, String(v)])) };
    if (this.className) tous.class = this.className;
    for (const propriete of ['rel', 'href']) if (this[propriete] !== undefined) tous[propriete] = this[propriete];
    return Object.entries(tous).sort(([a], [b]) => a.localeCompare(b));
  }
  get html() { return `<${this.tag}${this.attributsEcrits.map(([k, v]) => ` ${k}="${echapper(v)}"`).join('')}>${this.enfants.map((e) => e.html).join('')}</${this.tag}>`; }
  cliquer() { return (this.ecouteurs.click ?? []).map((f) => f.call(this, { type: 'click', target: this })); }
  trouver(test) { for (const e of this.enfants) { if (e instanceof Element) { if (test(e)) return e; const dedans = e.trouver(test); if (dedans) return dedans; } } return null; }
}
/** Une page neuve. `querySelector` ne connaît que la forme utilisée par les feuilles : `link[data-x]` et `link[data-x="valeur"]` (nom d'attribut exact). */
function pageNeuve() {
  const head = new Element('head');
  const demandes = [];
  return {
    head, demandes,
    body: new Element('body'),
    createElement: (tag) => new Element(tag),
    createTextNode: (t) => new Texte(t),
    getElementById: () => null,
    querySelector(selecteur) {
      demandes.push(selecteur);
      const lu = /^link\[(data-[a-z0-9-]+)(?:="([^"]*)")?\]$/.exec(selecteur);
      assert.ok(lu, `sélecteur inattendu : ${selecteur}`);
      return head.trouver((e) => e.tag === 'link' && e.attributsEcrits.some(([k, v]) => k === lu[1] && (lu[2] === undefined || v === lu[2])));
    },
  };
}

// ---------------------------------------------------------------- les modèles, lus dans le code des modules
function extraire(chemin, motif) {
  const trouve = motif.exec(lire(chemin));
  assert.ok(trouve, `${chemin} : modèle introuvable (${motif}). Le modèle a changé : relis la brique et ce test.`);
  return trouve[1];
}
let Outils; let Formats; let M;
before(async () => {
  globalThis.Node = Node;
  globalThis.document = pageNeuve();
  const { h, icone } = await import('../js/os/ui.js');
  Outils = await import('../js/os/outils-ecran.js');
  Formats = await import('../js/os/formats-communs.js');
  const evaluer = (corps) => new Function('h', 'icone', 'messageRefus', corps);
  const { messageRefus } = Figes;
  const visites = Figes.ecranVisites(h, icone);
  M = {
    messageRefus,
    chargementBloc: visites.chargement,
    chargementPage: () => Figes.chargementPage(h),
    // Le modèle de la forme « page » avec un texte pour les lecteurs d'écran : l'attente du démarrage (js/main.js).
    chargementPageTexte: evaluer(`return () => ${extraire('js/main.js', /remplir\(racine, (h\('div', \{ class: 'chargement', role: 'status' \}, h\('span', \{ class: 'rond-chargement' \}\), h\('span', \{ class: 'sr-only' \}, 'Chargement'\)\))\);/)};`)(h, icone, messageRefus),
    carteErreur: visites.carteErreur,
    vide: evaluer(`return ${extraire('js/modules/visites/ecran-liste.js', /^ {2}const vide = (.+);$/m)};`)(h, icone, messageRefus),
    feuilleVisites: Figes.feuilleVisites(adresseDe('js/modules/visites/ecrans.js').href),
    feuilleEcheances: Figes.feuilleEcheances(adresseDe('js/modules/echeances/ecrans.js').href),
    feuilleReseaux: Figes.feuilleReseaux(adresseDe('js/modules/reseauxsociaux/ecrans.js').href),
    feuilleCourrier: Figes.feuilleCourrier(adresseDe('js/modules/courrier/ecrans.js').href),
    feuilleHistorique: Figes.feuilleHistorique(adresseDe('js/os/historique-gabarit.js').href),
    h,
  };
});
beforeEach(() => { globalThis.document = pageNeuve(); });

const refus = (message, details) => Object.assign(new Error(message), details === undefined ? {} : { details });

describe('C1.2 chargement : même HTML que les modèles', () => {
  test('C1.2 forme « bloc » par défaut (cas vide : aucun réglage) = chargement() de visites/commun.js', () => {
    const attendu = M.chargementBloc().html;
    assert.equal(attendu, '<div class="chargement-bloc" data-etat="chargement" role="status"><span class="rond-chargement"></span><span class="aide">Chargement…</span></div>');
    assert.equal(Outils.chargement().html, attendu);
    assert.equal(Outils.chargement({}).html, attendu);
    assert.equal(Outils.chargement({ forme: 'bloc' }).html, attendu);
    assert.equal(Outils.chargement({ forme: 'bloc', texte: 'Chargement…' }).html, attendu);
  });
  test('C1.2 forme « bloc », texte au choix : seul le texte change', () => {
    assert.equal(Outils.chargement({ texte: 'Lecture des visites…' }).html, M.chargementBloc().html.replace('Chargement…', 'Lecture des visites…'));
  });
  test('C1.2 forme « page » = l’attente de crm/affaires.js (le rond seul, aucun texte)', () => {
    const attendu = M.chargementPage().html;
    assert.equal(attendu, '<div class="chargement" role="status"><span class="rond-chargement"></span></div>');
    assert.equal(Outils.chargement({ forme: 'page' }).html, attendu);
    assert.equal(Outils.chargement({ forme: 'page', texte: '' }).html, attendu);
  });
  test('C1.2 forme « page » avec un texte = l’attente du démarrage (js/main.js) : le texte est pour les lecteurs d’écran, invisible', () => {
    assert.equal(Outils.chargement({ forme: 'page', texte: 'Chargement' }).html, M.chargementPageTexte().html);
    assert.match(Outils.chargement({ forme: 'page', texte: 'Chargement' }).html, /<span class="sr-only">Chargement<\/span>/);
  });
  test('C1.2 cas faux : une forme inconnue rend la forme « bloc » (jamais un écran sans rond)', () => {
    assert.equal(Outils.chargement({ forme: 'inconnue' }).html, M.chargementBloc().html);
  });
});

describe('C1.2 carteErreur : même HTML que carteErreur de visites/commun.js', () => {
  const PHRASE = 'Cette visite n’a pas pu être lue.';
  const CAS = [
    ['cas vide : aucune erreur', undefined],
    ['cas vide : null', null],
    ['panne sans phrase du serveur', refus('internal')],
    ['réseau coupé', refus('Failed to fetch [503]')],
    ['refus du serveur : sa phrase, sans « [400] »', refus('Cette visite est déjà relue. [400]', { code: 'deja_relue' })],
    ['refus du serveur sans phrase', refus('', { code: 'muet' })],
  ];
  test('C1.2 cas vide, cas faux, cas juste : le message et le bouton « Réessayer »', () => {
    for (const [nom, e] of CAS) assert.equal(Outils.carteErreur(e, PHRASE, () => {}).html, M.carteErreur(e, PHRASE, () => {}).html, nom);
    const carte = Outils.carteErreur(CAS[4][1], PHRASE, () => {}).html;
    assert.match(carte, /^<div class="etat-vide carte-section" data-etat="erreur" role="alert"><p>Cette visite est déjà relue\.<\/p><button class="bouton bouton-secondaire" data-action="reessayer" type="button"><svg /);
    assert.match(carte, /<\/svg>Réessayer<\/button><\/div>$/);
    assert.match(Outils.carteErreur(refus('internal'), PHRASE, () => {}).html, /<p>Cette visite n’a pas pu être lue\.<\/p>/);
    assert.match(Outils.carteErreur(refus('', { code: 'muet' }), PHRASE, () => {}).html, new RegExp(`<p>${Formats.REFUS_PAR_DEFAUT}</p>`));
  });
  test('C1.2 un clic sur « Réessayer » relance une fois, comme le modèle', () => {
    const compte = { brique: 0, modele: 0 };
    const bouton = (carte) => carte.trouver((e) => e.dataset.action === 'reessayer');
    bouton(Outils.carteErreur(null, PHRASE, () => { compte.brique += 1; })).cliquer();
    bouton(M.carteErreur(null, PHRASE, () => { compte.modele += 1; })).cliquer();
    assert.deepEqual(compte, { brique: 1, modele: 1 });
  });
});

describe('C1.2 etatVide : même HTML que vide() de visites/ecran-liste.js', () => {
  const bouton = () => M.h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' } }, 'Tout effacer');
  test('C1.2 cas juste : une phrase seule, « vide » par défaut', () => {
    const attendu = M.vide('vide', 'Aucune visite pour l’instant.').html;
    assert.equal(attendu, '<div class="etat-vide carte-section" data-etat="vide" role="status"><p>Aucune visite pour l’instant.</p></div>');
    assert.equal(Outils.etatVide('Aucune visite pour l’instant.').html, attendu);
    assert.equal(Outils.etatVide('Aucune visite pour l’instant.', {}).html, attendu);
    assert.equal(Outils.etatVide('Aucune visite pour l’instant.', { action: null }).html, attendu);
  });
  test('C1.2 cas juste : avec un bouton et un autre état (« sans-resultat »)', () => {
    const attendu = M.vide('sans-resultat', 'Aucune visite ne correspond à ta recherche.', bouton()).html;
    assert.equal(Outils.etatVide('Aucune visite ne correspond à ta recherche.', { etat: 'sans-resultat', action: bouton() }).html, attendu);
    assert.match(attendu, /data-etat="sans-resultat".*<button class="bouton bouton-secondaire" data-action="tout-effacer" type="button">Tout effacer<\/button><\/div>$/);
  });
  test('C1.2 cas vide et cas faux : phrase vide, phrase avec des balises (écrites en texte, jamais en HTML)', () => {
    assert.equal(Outils.etatVide('').html, M.vide('vide', '').html);
    assert.equal(Outils.etatVide('<b>rien</b>').html, M.vide('vide', '<b>rien</b>').html);
    assert.match(Outils.etatVide('<b>rien</b>').html, /<p>&lt;b>rien&lt;\/b><\/p>/);
  });
});

describe('C1.2 chargerFeuille : même balise que ajouterFeuille() des modules', () => {
  const tete = () => globalThis.document.head.enfants.map((e) => e.html);
  /** Joue `geste` sur une page neuve et rend ce que la page a reçu. */
  function surPageNeuve(geste) {
    globalThis.document = pageNeuve();
    geste();
    return { balises: tete(), demandes: [...globalThis.document.demandes] };
  }

  test('C1.2 cas juste : la feuille de Visites, même adresse finale, même repère data-visites="1"', () => {
    const modele = surPageNeuve(() => M.feuilleVisites());
    const brique = surPageNeuve(() => Outils.chargerFeuille('visites'));
    assert.deepEqual(brique, modele);
    assert.equal(modele.balises.length, 1);
    assert.equal(modele.balises[0], `<link data-visites="1" href="${adresseDe('css/visites.css').href}" rel="stylesheet"></link>`);
    assert.ok(existsSync(fileURLToPath(adresseDe('css/visites.css'))), 'la feuille visée existe bien');
  });
  test('C1.2 cas vide : la feuille est déjà là, un second appel ne pose rien (modèle et brique)', () => {
    const modele = surPageNeuve(() => { M.feuilleVisites(); M.feuilleVisites(); });
    const brique = surPageNeuve(() => { Outils.chargerFeuille('visites'); Outils.chargerFeuille('visites'); });
    assert.deepEqual(brique, modele);
    assert.equal(brique.balises.length, 1);
    // Et dans les deux sens : la brique ne repose pas la feuille posée par une copie restante, ni l'inverse.
    assert.equal(surPageNeuve(() => { M.feuilleVisites(); Outils.chargerFeuille('visites'); }).balises.length, 1);
    assert.equal(surPageNeuve(() => { Outils.chargerFeuille('visites'); M.feuilleVisites(); }).balises.length, 1);
  });
  test('C1.2 variante à repère nommé : les deux feuilles d’Échéances (data-echeances-fiche sur la feuille commune, puis data-echeances)', () => {
    const modele = surPageNeuve(() => M.feuilleEcheances());
    const brique = surPageNeuve(() => { Outils.chargerFeuille('achatsfactures-appli', { repere: 'echeances-fiche' }); Outils.chargerFeuille('echeances'); });
    assert.deepEqual(brique, modele);
    assert.deepEqual(modele.balises, [
      `<link data-echeances-fiche="1" href="${adresseDe('css/achatsfactures-appli.css').href}" rel="stylesheet"></link>`,
      `<link data-echeances="1" href="${adresseDe('css/echeances.css').href}" rel="stylesheet"></link>`,
    ]);
    assert.deepEqual(modele.demandes, ['link[data-echeances-fiche]', 'link[data-echeances]']);
  });
  const reseaux = (nom) => Outils.chargerFeuille(nom, { repere: 'reseauxsociaux', valeur: nom });
  test('C1.2 repère commun (`valeur`) : les feuilles de Réseaux sociaux, chacune posée une seule fois', () => {
    const noms = ['reseauxsociaux', 'reseauxsociaux-idees', 'reseauxsociaux', 'reseauxsociaux-idees'];
    const modele = surPageNeuve(() => noms.forEach((n) => M.feuilleReseaux(n)));
    const brique = surPageNeuve(() => noms.forEach(reseaux));
    assert.deepEqual(brique, modele);
    assert.equal(modele.balises.length, 2);
    assert.equal(surPageNeuve(() => { M.feuilleReseaux('reseauxsociaux'); reseaux('reseauxsociaux'); }).balises.length, 1);
  });
  test('C1.2 repère commun : les deux feuilles du Courrier, et un second appel ne pose rien', () => {
    const brique = () => { for (const nom of ['achatsfournisseurs', 'courrier']) Outils.chargerFeuille(nom, { repere: 'courrier', valeur: nom }); };
    const attendu = surPageNeuve(() => { M.feuilleCourrier(); M.feuilleCourrier(); }).balises;
    assert.equal(attendu.length, 2);
    assert.deepEqual(surPageNeuve(() => { brique(); brique(); }).balises, attendu);
  });
  test('C1.2 repère et valeur différents du nom (historique) : même balise, `data-feuille-historique="historique"`', () => {
    const brique = () => Outils.chargerFeuille('historique-gabarit', { repere: 'feuille-historique', valeur: 'historique' });
    const attendu = surPageNeuve(() => M.feuilleHistorique()).balises;
    assert.deepEqual(surPageNeuve(() => { brique(); brique(); }).balises, attendu);
    assert.match(attendu[0], /data-feuille-historique="historique"/);
  });
  test('C1.2 cas faux : deux modules ne se confondent pas (un repère ne vaut que pour sa feuille)', () => {
    const { balises } = surPageNeuve(() => { Outils.chargerFeuille('achatsfactures-appli', { repere: 'echeances-fiche' }); Outils.chargerFeuille('echeances'); Outils.chargerFeuille('visites'); Outils.chargerFeuille('echeances'); });
    assert.equal(balises.length, 3);
  });
});
