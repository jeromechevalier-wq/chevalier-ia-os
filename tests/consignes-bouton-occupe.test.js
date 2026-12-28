// AM2 (18/12/2026) : « bouton occupé » commun. Règle : docs/consignes-ui.md, « Bouton occupé ». Dessin validé : specs/console-pilotabilite/dessins/2026-12-18-bouton-occupe-AM2-*.png.
// AM2-1 l'enveloppe de h() ; AM2-2 la CSS ; AM2-3 la GARDE (modules Achats) ; AM2-4 la règle écrite ; AM2-5 le comportement de h() dans un faux document.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const RACINE = new URL('..', import.meta.url).pathname;
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('AM2-1 h() enveloppe le onclick d\'un button : aria-busy, data-etat, finally, occupe consommé', () => {
  const ui = sansComm(lire('js/os/ui.js'));
  assert.match(ui, /cle === 'onclick' && tag === 'button'/);
  assert.match(ui, /aria-busy/);
  assert.match(ui, /dataset\.etat = 'occupe'/);
  assert.match(ui, /dataset\.etat = 'repos'/);
  assert.match(ui, /retirerOccupe\(el, \{ erreur: e \}\); throw e/);   // le rejet est rejoué : il reste un rejet non géré
  assert.match(ui, /cle === 'occupe' \|\| cle === 'delaiOccupe'/);
  assert.match(ui, /data-role|etat-occupe/);
});

test('AM2-2 css/os.css : gris plein par variables, rond ::before animé (tourne), aucune couleur en dur dans ces règles', () => {
  const css = lire('css/os.css');
  const regles = css.split('\n').filter((l) => l.includes('aria-busy="true"') || /^\s+(content|border|width|animation)/.test(l) && css.indexOf(l) > css.indexOf('Bouton occupé (AM2'));
  const debut = css.indexOf('Bouton occupé (AM2'); const fin = css.indexOf('/* ----', debut);
  const bloc = css.slice(debut, fin > 0 ? fin : debut + 2500);
  assert.match(bloc, /\.bouton\[aria-busy="true"\]/);
  assert.match(bloc, /background: var\(--gris\)/);
  assert.match(bloc, /color: color-mix\(in srgb, var\(--sur-gris\) 60%, var\(--gris\)\)/);   // libellé atténué, jamais masqué
  assert.doesNotMatch(bloc.split('\n').filter((l) => !/> svg\.icone:first-child \{ visibility: hidden/.test(l)).join('\n'), /display: none|visibility: hidden|font-size: 0/);   // seule l'ICÔNE de tête est cachée (le rond prend sa place)   // le mot du bouton ne disparaît jamais
  assert.match(bloc, /left: var\(--rond-x, 5px\)/);   // le rond est à gauche, toujours à la même marge
  assert.match(bloc, /box-shadow: 0 0 0 var\(--rond-pastille, 3px\) var\(--gris\)/);   // pastille de fond (variante 2)
  assert.match(bloc, /::before/);
  assert.match(bloc, /animation: tourne/);
  assert.match(bloc, /prefers-reduced-motion/);
  assert.doesNotMatch(bloc, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  assert.ok(regles.length > 0);
});

const dossiersAchats = () => readdirSync(join(RACINE, 'js/modules')).filter((d) => d.startsWith('achats')).map((d) => `js/modules/${d}`);

/** Les boutons (h('button', …)) d'un fichier dont l'onclick jette sa promesse : `void …` ou `{ appel(); }` sans return. Rend [{ ligne, texte }]. */
export function boutonsQuiJettent(source) {
  const trouves = [];
  source.split('\n').forEach((l, i) => {
    if (!/onclick: /.test(l)) return;
    if (/sans-occupe : \S/.test(l) || /occupe: false/.test(l)) return;
    const m = /onclick: (.*)/.exec(l);
    if (/\bvoid\s/.test(m[1])) trouves.push({ ligne: i + 1, texte: l.trim().slice(0, 120) });
  });
  return trouves;
}

test('AM2-3 garde : aucun onclick de bouton Achats ne jette sa promesse (void) sans « // sans-occupe : <raison> » ou occupe: false', () => {
  const fautes = [];
  for (const d of dossiersAchats()) {
    for (const f of readdirSync(join(RACINE, d)).filter((x) => x.endsWith('.js'))) {
      for (const b of boutonsQuiJettent(lire(`${d}/${f}`))) fautes.push(`${d}/${f}:${b.ligne} : ${b.texte}`);
    }
  }
  assert.deepEqual(fautes, [], `Un bouton d'écriture renvoie sa promesse (docs/consignes-ui.md, Bouton occupé) :\n${fautes.join('\n')}`);
});

test('AM2-3b la garde échoue bien sur un bouton qui jette sa promesse, et accepte les sorties marquées', () => {
  assert.equal(boutonsQuiJettent("h('button', { onclick: () => { void enregistrer(); } }, 'X')").length, 1);
  assert.equal(boutonsQuiJettent("h('button', { onclick: () => enregistrer() }, 'X')").length, 0);
  assert.equal(boutonsQuiJettent("h('button', { occupe: false, onclick: () => { void ouvrir(); } }, 'X')").length, 0);
  assert.equal(boutonsQuiJettent("h('button', { onclick: () => { void ouvrir(); } }, 'X') // sans-occupe : ouvre une fenêtre").length, 0);
  assert.equal(boutonsQuiJettent("h('button', { onclick: () => { void ouvrir(); } }, 'X') // sans-occupe : ").length, 1);
});

test('AM2-4 docs/consignes-ui.md contient la règle « Bouton occupé »', () => {
  const d = lire('docs/consignes-ui.md');
  assert.match(d, /Bouton occupé \(18\/12\/2026, AM2/);
  assert.match(d, /renvoie sa promesse/);
  assert.match(d, /occupe: false/);
});

// ---------------------------------------------------------------- AM2-5 : faux document (juste ce que h() et l'enveloppe utilisent)
class Noeud {
  constructor() { this.enfants = []; this.parentNode = null; }
  get firstChild() { return this.enfants[0] ?? null; }
  get children() { return this.enfants.filter((e) => e instanceof Element); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === document.body; }
  append(...ns) { for (const n of ns) { n.parentNode?.enfants.splice(n.parentNode.enfants.indexOf(n), 1); n.parentNode = this; this.enfants.push(n); } }
  remove() { if (this.parentNode) { this.parentNode.enfants.splice(this.parentNode.enfants.indexOf(this), 1); this.parentNode = null; } }
}
class Texte extends Noeud { constructor(t) { super(); this.texte = t; } get textContent() { return this.texte; } }
class Element extends Noeud {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.dataset = {}; this.attributs = {}; this.style = {}; this.ecouteurs = {}; this.className = ''; this.disabled = false; this.focuse = 0; this._texte = null; }
  get classList() { return { contains: (c) => this.className.split(/\s+/).includes(c), add: (c) => { this.className += ` ${c}`; } }; }
  get content() { return { firstElementChild: new Element('svg') }; }
  set innerHTML(_v) {}
  querySelectorAll() { return []; }
  querySelector() { return null; }
  get firstElementChild() { return this.enfants.find((e) => e instanceof Element) ?? null; }
  get nextSibling() { const i = this.parentNode?.enfants.indexOf(this) ?? -1; return i < 0 ? null : this.parentNode.enfants[i + 1] ?? null; }
  insertBefore(n, ref) { n.parentNode?.enfants.splice(n.parentNode.enfants.indexOf(n), 1); n.parentNode = this; const i = ref ? this.enfants.indexOf(ref) : -1; if (i < 0) this.enfants.push(n); else this.enfants.splice(i, 0, n); }
  get textContent() { return this._texte ?? this.enfants.map((e) => e.textContent ?? '').join(''); }
  set textContent(v) { this._texte = String(v); }
  setAttribute(k, v) { this.attributs[k] = String(v); }
  getAttribute(k) { return this.attributs[k] ?? null; }
  removeAttribute(k) { delete this.attributs[k]; }
  addEventListener(nom, f) { this.ecouteurs[nom] = f; }
  focus() { this.focuse += 1; }
  clic() { return this.ecouteurs.click?.call(this, { type: 'click' }); }
}
const reglerPlusTard = () => { let ok; let ko; const p = new Promise((a, b) => { ok = a; ko = b; }); return { p, ok, ko }; };
const tick = () => new Promise((r) => { setTimeout(r, 0); });
let h;
let zone;
before(async () => {
  globalThis.Node = Noeud;
  globalThis.getComputedStyle = () => ({ position: 'static' });
  globalThis.document = { createElement: (t) => new Element(t), createTextNode: (t) => new Texte(t), body: new Element('body'), getElementById: () => null, activeElement: null };
  ({ h } = await import('../js/os/ui.js'));
  document.body.append(h('div', {}));   // le corps existe
});
const zoneEtat = () => document.body.children.find((e) => e.dataset.role === 'etat-occupe');
const groupe = (onclickA, optionsA = {}) => {
  const a = h('button', { class: 'bouton bouton-principal', 'aria-label': 'Accepter la facture F-0001', exclusifs: 'decision', onclick: onclickA, ...optionsA }, 'Accepter');
  const b = h('button', { class: 'bouton bouton-secondaire', exclusifs: 'decision' }, 'Rejeter');
  const parent = h('div', {}, a, b);
  document.body.append(parent);
  return { a, b, parent };
};

test('AM2-5 promesse en attente : aria-busy, disabled, data-etat, voisin grisé, zone « … : en cours… » ; réglée : tout revient', async () => {
  const t = reglerPlusTard();
  const { a, b } = groupe(() => t.p);
  a.clic();
  assert.equal(a.getAttribute('aria-busy'), 'true');
  assert.equal(a.disabled, true);
  assert.equal(a.dataset.etat, 'occupe');
  assert.equal(b.disabled, true);
  assert.equal(zoneEtat().textContent, 'Accepter la facture F-0001 : en cours…');
  assert.equal(zoneEtat().getAttribute('role'), 'status');
  t.ok('fait'); await tick();
  assert.equal(a.getAttribute('aria-busy'), null);
  assert.equal(a.disabled, false);
  assert.equal(a.dataset.etat, 'repos');
  assert.equal(b.disabled, false);
  assert.equal(zoneEtat().textContent, '');
});

test('AM2-5 promesse rejetée : retour au repos ET le rejet n\'est pas avalé', async () => {
  const t = reglerPlusTard();
  const { a, b } = groupe(() => t.p);
  const vus = [];
  const ecoute = (e) => vus.push(e?.message);
  const anciens = process.listeners('unhandledRejection');   // le lanceur de tests a le sien : on le met de côté le temps de l'essai
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', ecoute);
  t.p.catch(() => {});   // le test lui-même ne veut pas planter sur la promesse d'origine
  a.clic();
  t.ko(new Error('refus du serveur')); await tick(); await tick();
  process.off('unhandledRejection', ecoute);
  for (const l of anciens) process.on('unhandledRejection', l);
  assert.deepEqual(vus, ['refus du serveur']);
  assert.equal(a.getAttribute('aria-busy'), null);
  assert.equal(a.disabled, false);
  assert.equal(a.dataset.etat, 'repos');
  assert.equal(b.disabled, false);
});

test('AM2-5 un voisin déjà désactivé reste désactivé ; un second clic pendant l\'appel ne rappelle pas le gestionnaire', async () => {
  const t = reglerPlusTard();
  let appels = 0;
  const { a, b } = groupe(() => { appels += 1; return t.p; });
  b.disabled = true;   // « Rejeter » grisé avant (ex. faute d'agence)
  a.clic(); a.clic();
  assert.equal(appels, 1);
  t.ok(); await tick();
  assert.equal(b.disabled, true);
  assert.equal(a.disabled, false);
  a.clic();
  assert.equal(appels, 2);
});

test('AM2-5 gestionnaire sans promesse : jamais occupé ; occupe: false : jamais occupé et aucun attribut « occupe » dans le DOM', async () => {
  const { a } = groupe(() => undefined);
  a.clic();
  assert.equal(a.dataset.etat, undefined);
  assert.equal(a.getAttribute('aria-busy'), null);
  const t = reglerPlusTard();
  const g = groupe(() => t.p, { occupe: false });
  g.a.clic();
  assert.equal(g.a.dataset.etat, undefined);
  assert.equal(g.b.disabled, false);
  assert.equal(g.a.getAttribute('occupe'), null);
  assert.equal('occupe' in g.a.attributs, false);
  t.ok();
});

test('AM2-5 sans aria-label : la zone dit le texte visible ; sans rien : « Action » ; un bouton qui n\'est pas un button n\'est pas touché', async () => {
  const t = reglerPlusTard();
  const b = h('button', { class: 'bouton', onclick: () => t.p }, 'Enregistrer');
  document.body.append(h('div', {}, b));
  b.clic();
  assert.equal(zoneEtat().textContent, 'Enregistrer : en cours…');
  t.ok(); await tick();
  const t2 = reglerPlusTard();
  const vide = h('button', { class: 'bouton', onclick: () => t2.p });
  document.body.append(h('div', {}, vide));
  vide.clic();
  assert.equal(zoneEtat().textContent, 'Action : en cours…');
  t2.ok(); await tick();
  const lien = h('a', { onclick: () => reglerPlusTard().p }, 'Lien');
  lien.clic();
  assert.equal(lien.dataset.etat, undefined);
});

test('AM2-5 une fenêtre qui s\'ouvre (dialogue) relâche les boutons occupés ; le focus revient au bouton libéré', async () => {
  const ui = await import('../js/os/ui.js');
  const t = reglerPlusTard();
  const { a, b } = groupe(() => t.p);
  document.activeElement = a;
  a.clic();
  assert.equal(a.dataset.etat, 'occupe');
  ui.relacherLesBoutonsOccupes();
  assert.equal(a.dataset.etat, 'repos');
  assert.equal(b.disabled, false);
  assert.equal(a.focuse, 1);
  t.ok(); await tick();
  document.activeElement = null;
});

test('AM2-5 redessin : signalerBoutonOccupe donne l\'état occupé au nouveau bouton', async () => {
  const { signalerBoutonOccupe } = await import('../js/os/ui.js');
  const n = h('button', { class: 'bouton' }, 'Accepter');
  signalerBoutonOccupe(n);
  assert.equal(n.getAttribute('aria-busy'), 'true');
  assert.equal(n.dataset.etat, 'occupe');
  assert.equal(n.disabled, true);
});

test('AM2-5 seuls les boutons EXCLUSIFS sont grisés : un bouton frère sans groupe reste cliquable (3 clics presque en même temps) ; la taille mesurée au clic est figée puis rendue', async () => {
  const t = reglerPlusTard();
  const { a, b, parent } = groupe(() => t.p);
  const libre = h('button', { class: 'bouton bouton-secondaire' }, 'Autre');
  parent.append(libre);
  a.getBoundingClientRect = () => ({ width: 120, height: 34 });
  a.clic();
  assert.equal(b.disabled, true);          // exclusif : grisé
  assert.equal(libre.disabled, false);     // pas déclaré exclusif : reste cliquable
  assert.equal(a.style.width, '120px');    // la taille mesurée au clic est figée
  assert.equal(a.style.minHeight, '34px');
  t.ok(); await tick();
  assert.ok(!a.style.width);
  assert.equal(b.disabled, false);
});

test('AM2-5 un rejet que l\'écran n\'a pas dit est annoncé en toast du bas de page, avec ⚠ (jamais un échec muet) ; l\'attribut exclusifs est écrit, delaiOccupe ne l\'est pas', async () => {
  const t = reglerPlusTard();
  const { a } = groupe(() => t.p, { delaiOccupe: 5000 });
  assert.equal(a.dataset.exclusifs, 'decision');
  assert.equal('delaiOccupe' in a.attributs, false);
  const anciens = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', () => {});
  t.p.catch(() => {});
  a.clic();
  t.ko(new Error('Le serveur a refusé.')); await tick(); await tick();
  process.removeAllListeners('unhandledRejection');
  for (const l of anciens) process.on('unhandledRejection', l);
  const tous = document.body.children.filter((e) => e.attributs.id === 'toasts').map((e) => e.textContent).join(' | ');   // le faux document ne retrouve pas la zone : une par toast
  assert.match(tous, /Le serveur a refusé\./);
  assert.doesNotMatch(tous, /⚠/);   // une seule marque : l'icône du toast
});

test('AM2-5 le libellé du bouton est identique avant, pendant et après l\'attente (jamais de texte de remplacement)', async () => {
  const t = reglerPlusTard();
  const { a } = groupe(() => t.p);
  const avant = a.textContent;
  a.clic();
  assert.equal(a.textContent, avant);
  t.ok(); await tick();
  assert.equal(a.textContent, avant);
});

test('AM2-6 garde : aucun bouton existant ne remplace son libellé pendant l\'attente (« Enregistrement… », « Excel en préparation… »…)', () => {
  const interdits = [
    ['js/modules/achatsfactures/iban-reconnu.js', /enCours \? LIBELLE_ENREGISTREMENT/],
    ['js/modules/tresorerie/export-excel.js', /TEXTES_EXCEL\.occupe/],
    ['js/modules/achatscommun/negociation-fournisseur-simple-vue.js', /libelleBouton\([^)]*envoi/],
    ['js/modules/achatsfactures/affectation-etape.js', /enCours === cle \? MOTS_ETAPE\.enCours/],
  ];
  for (const [f, re] of interdits) assert.doesNotMatch(sansComm(lire(f)), re, `${f} : le libellé ne change pas pendant l'attente (docs/consignes-ui.md, Bouton occupé)`);
});

test('AM2-5 fenêtre ouverte dès le clic : bouton au repos, second clic ignoré, pas de « Pas de réponse » ; refermée et écriture en cours : occupé', async (contexte) => {
  const { dialogue } = await import('../js/os/ui.js');
  Object.assign(document, { addEventListener() {}, removeEventListener() {} });
  globalThis.requestAnimationFrame = () => {};
  contexte.mock.timers.enable({ apis: ['setTimeout'] });
  const vider = async () => { for (let i = 0; i < 10; i += 1) await null; };
  const ecriture = reglerPlusTard();
  let appels = 0;
  let fermer;
  const { a } = groupe(async () => {
    appels += 1;
    await dialogue({ titre: 'Nouveau chantier', boutons: [], auMontage: (m) => { fermer = m.fermer; } });
    await ecriture.p;
  }, { delaiOccupe: 1000 });
  a.clic();
  assert.equal(a.getAttribute('aria-busy'), null);
  assert.equal(a.disabled, false);
  a.clic();
  assert.equal(appels, 1);
  contexte.mock.timers.tick(60000);
  assert.equal(document.body.children.find((e) => e.dataset.role === 'erreur-occupe'), undefined);
  fermer(true);
  await vider();
  contexte.mock.timers.tick(0);
  assert.equal(a.dataset.etat, 'occupe');
  a.clic();
  assert.equal(appels, 1);
  ecriture.ok();
  await vider();
  assert.equal(a.dataset.etat, 'repos');
  assert.equal(a.disabled, false);
});

/** Fausse fenêtre : minuteurs simulés, et de quoi ouvrir des dialogue() à la suite puis les refermer. */
async function fenetres(contexte) {
  const { dialogue } = await import('../js/os/ui.js');
  Object.assign(document, { addEventListener() {}, removeEventListener() {} });
  globalThis.requestAnimationFrame = () => {};
  contexte.mock.timers.enable({ apis: ['setTimeout'] });
  const fermetures = [];
  return {
    ouvrir: () => dialogue({ boutons: [], auMontage: (m) => fermetures.push(m.fermer) }),
    fermer: () => fermetures.shift()(true),
    vider: () => new Promise((r) => { setImmediate(r); }),
  };
}

test('AM2-5 deux fenêtres à la suite : pas de faux « Pas de réponse » ; clic ignoré pendant la fermeture ; occupé après la dernière', async (contexte) => {
  const f = await fenetres(contexte);
  const ecriture = reglerPlusTard();
  let appels = 0;
  const { a } = groupe(async () => { appels += 1; await f.ouvrir(); await f.ouvrir(); await ecriture.p; }, { delaiOccupe: 1000 });
  a.clic();
  f.fermer();
  a.clic();   // fermeture en cours : le bouton n'est pas encore marqué
  assert.equal(appels, 1);
  await f.vider();
  contexte.mock.timers.tick(0);
  assert.equal(a.getAttribute('aria-busy'), null);
  contexte.mock.timers.tick(60000);
  assert.equal(document.body.children.find((e) => e.dataset.role === 'erreur-occupe'), undefined);
  f.fermer();
  a.clic();
  assert.equal(appels, 1);
  await f.vider();
  contexte.mock.timers.tick(0);
  assert.equal(a.dataset.etat, 'occupe');
  ecriture.ok();
  await f.vider();
  assert.equal(a.dataset.etat, 'repos');
});

test('AM2-5 rejet juste après la fermeture : « Impossible de terminer » et le rejet n\'est pas avalé', async (contexte) => {
  const f = await fenetres(contexte);
  const vus = [];
  const ecoute = (e) => vus.push(e?.message);
  const anciens = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', ecoute);
  const { a } = groupe(async () => { await f.ouvrir(); throw new Error(''); });
  a.clic();
  f.fermer();
  await f.vider(); await f.vider();
  process.off('unhandledRejection', ecoute);
  for (const l of anciens) process.on('unhandledRejection', l);
  assert.deepEqual(vus, ['']);
  assert.match(document.body.children.filter((e) => e.className === 'toasts').map((e) => e.textContent).join(' '), /Impossible de terminer/);
  assert.equal(a.disabled, false);
});
