// js/os/ecrans-differes.js (étape 4B du temps de chargement) : la logique d'attente, sans navigateur (faux document minimal, juste ce que h(), remplir() et vider() utilisent).
// Les parcours à l'écran sont dans tests/e2e/chargement-ecrans.spec.js ; ici, les cas de minutage qu'un navigateur ne rejoue pas à coup sûr.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

class Node {
  constructor() { this.enfants = []; this.parent = null; }
  get firstChild() { return this.enfants[0] ?? null; }
  append(...ns) { for (const n of ns) { n.parent?.enfants.splice(n.parent.enfants.indexOf(n), 1); n.parent = this; this.enfants.push(n); } }
  replaceChildren(...ns) { for (const e of [...this.enfants]) e.remove(); this.append(...ns); }
  remove() { if (this.parent) { this.parent.enfants.splice(this.parent.enfants.indexOf(this), 1); this.parent = null; } }
}
class Texte extends Node { constructor(t) { super(); this.texte = t; } }
class Element extends Node {
  constructor(tag) { super(); this.tag = tag; this.dataset = {}; this.attributs = {}; this.style = {}; this.ecouteurs = {}; this.className = ''; }
  setAttribute(k, v) { this.attributs[k] = v; }
  addEventListener(nom, f) { this.ecouteurs[nom] = f; }
}
const roles = (el) => el.enfants.filter((e) => e instanceof Element).map((e) => e.dataset.role ?? e.tag);
const repos = () => new Promise((r) => { setTimeout(r, 0); });

let creerEcransDifferes;
before(async () => {
  globalThis.Node = Node;
  globalThis.document = { createElement: (tag) => new Element(tag), createTextNode: (t) => new Texte(t), body: new Element('body'), getElementById: () => null };
  ({ creerEcransDifferes } = await import('../js/os/ecrans-differes.js'));
});

/** Un importeur que le test fait aboutir (ou échouer) quand il veut. */
function importeurTenu() {
  let resoudre; let rejeter;
  const promesse = new Promise((ok, ko) => { resoudre = ok; rejeter = ko; });
  let appels = 0;
  return { importer: () => { appels += 1; return promesse; }, resoudre, rejeter, appels: () => appels };
}

test('ED1 fichier pas encore là : le rond, puis l’écran ; `quitter` rendu tout de suite appelle celui de l’écran', async () => {
  const t = importeurTenu();
  const E = creerEcransDifferes(t.importer);
  const zone = new Element('main');
  const vus = [];
  let quitte = 0;
  const quitter = E.afficher(zone, ['liste'], { a: 1 });
  assert.equal(typeof quitter, 'function');
  assert.deepEqual(roles(zone), ['chargement-ecran']);
  assert.equal(E.enCours(), true);
  t.resoudre({ afficher: (c, segs, ctx) => { vus.push([segs, ctx]); c.append(new Element('ecran')); return () => { quitte += 1; }; } });
  await repos();
  assert.deepEqual(roles(zone), ['ecran']);
  assert.deepEqual(vus, [[['liste'], { a: 1 }]]);
  assert.equal(E.enCours(), false);
  quitter();
  assert.equal(quitte, 1);
});

test('ED2 l’utilisateur est parti avant l’arrivée du fichier, ou a demandé un autre écran : seul le dernier est monté', async () => {
  const t = importeurTenu();
  const E = creerEcransDifferes(t.importer);
  const zone = new Element('main');
  const vus = [];
  E.afficher(zone, ['a']);
  const quitterB = E.afficher(zone, ['b']);
  t.resoudre({ afficher: (c, segs) => { vus.push(segs[0]); } });
  await repos();
  assert.deepEqual(vus, ['b']);
  assert.equal(t.appels(), 1, 'un seul import pour deux demandes');
  // Parti : rien n'est monté.
  const t2 = importeurTenu();
  const E2 = creerEcransDifferes(t2.importer);
  const vus2 = [];
  E2.afficher(zone, ['a'])();
  t2.resoudre({ afficher: () => { vus2.push('monté'); } });
  await repos();
  assert.deepEqual(vus2, []);
  assert.equal(typeof quitterB, 'function');
});

test('ED3 (relecture, point 6) chemin direct pendant qu’un affichage différé est encore en route : l’affichage différé est annulé, l’écran n’est monté qu’une fois, sur la dernière adresse', async () => {
  const t = importeurTenu();
  const E = creerEcransDifferes(t.importer);
  const zone = new Element('main');
  const vus = [];
  // Une action partie AVANT (le « + », par exemple) navigue dès que le fichier arrive : son tour passe avant le montage différé demandé ensuite.
  const action = E.charger().then(() => E.afficher(zone, ['nouvelle'])); // chemin direct, le fichier est là
  E.afficher(zone, ['ancienne']); // en attente du fichier : son montage différé est derrière l'action dans la file
  t.resoudre({ afficher: (c, segs) => { vus.push(segs[0]); } });
  await action;
  await repos();
  assert.deepEqual(vus, ['nouvelle']);
});

test('ED4 fichier introuvable : le message d’échec avec « Réessayer » ; une nouvelle demande réessaie l’import', async () => {
  const E = creerEcransDifferes(() => Promise.reject(new Error('réseau coupé')));
  const zone = new Element('main');
  const avertir = console.warn; console.warn = () => {};
  try {
    E.afficher(zone, ['liste']);
    await repos(); await repos();
    assert.deepEqual(roles(zone), ['echec-ecran']);
    assert.equal(zone.enfants[0].attributs.role, 'alert');
    assert.equal(E.enCours(), false);
    assert.equal(E.charges(), null);
  } finally { console.warn = avertir; }
});

test('ED5 (relecture, point 9) l’écran plante pendant son montage différé : le message d’échec, jamais une zone vide ni une promesse rejetée', async () => {
  const E = creerEcransDifferes(() => Promise.resolve({ afficher: () => { throw new Error('boum'); } }));
  const zone = new Element('main');
  const rejets = [];
  const surRejet = (e) => rejets.push(e);
  process.on('unhandledRejection', surRejet);
  const erreur = console.error; const notees = []; console.error = (...a) => notees.push(a);
  try {
    E.afficher(zone, ['liste']);
    await repos(); await repos();
    assert.deepEqual(roles(zone), ['echec-ecran']);
    assert.equal(notees.length, 1, 'l’erreur est écrite dans la console');
    assert.deepEqual(rejets, []);
  } finally { console.error = erreur; process.off('unhandledRejection', surRejet); }
});

test('ED6 (relecture, point 5) une action redemandée pendant que le fichier arrive n’est exécutée qu’une fois ; le curseur dit « occupé » puis revient ; ensuite l’action est immédiate', async () => {
  const t = importeurTenu();
  const E = creerEcransDifferes(t.importer);
  let ouvertures = 0;
  const ouvrir = E.action((ecrans, quoi) => { ouvertures += 1; return ecrans.nom + quoi; });
  const autre = E.action(() => { ouvertures += 10; });
  const p1 = ouvrir('!');
  const p2 = ouvrir('!');
  assert.equal(document.body.style.cursor, 'progress');
  const p3 = autre(); // une AUTRE action n'est pas bloquée par la première
  t.resoudre({ nom: 'écrans' });
  assert.equal(await p1, 'écrans!');
  assert.equal(await p2, undefined);
  await p3;
  assert.equal(ouvertures, 11);
  assert.equal(document.body.style.cursor, '');
  assert.equal(await ouvrir('?'), 'écrans?'); // fichier là : tout de suite, et de nouveau possible
  assert.equal(ouvertures, 12);
});

test('ED7 réglages : `preparerReglages` rend une promesse tant que le fichier n’est pas là, puis null ; `reglages` ne dessine qu’une fois le fichier arrivé', async () => {
  const t = importeurTenu();
  const E = creerEcransDifferes(t.importer);
  const page = new Element('div');
  assert.equal(E.reglages(page, {}), undefined);
  const attente = E.preparerReglages();
  assert.ok(attente instanceof Promise);
  t.resoudre({ afficher: () => {}, reglages: (p) => { p.append(new Element('section')); return 'arrêt'; } });
  await attente;
  assert.equal(E.preparerReglages(), null);
  assert.equal(E.reglages(page, {}), 'arrêt');
  assert.deepEqual(roles(page), ['section']);
});
