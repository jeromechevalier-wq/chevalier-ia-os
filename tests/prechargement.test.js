// Étape 4A du temps de chargement (04/12/2026) : préchargement du noyau (scripts/prechargement.js) et montage parallèle des modules (js/os/montage.js).
// Sans réseau, sans émulateur : le dépôt n'est jamais modifié. Le nom de chaque test commence par le numéro du critère de la spec (C1, C4, C6).
// Si C4 échoue après avoir ajouté ou retiré un import du noyau : `cd tests && npm run precharger`, puis commiter index.html.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE, ENTREE, DEBUT, FIN, noyau, importsStatiques, sansCommentaires, blocPrechargement, pageAJour, verifier } from '../scripts/prechargement.js';
import { monterModules, EchecMontage } from '../js/os/montage.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

describe('Préchargement du noyau (index.html)', () => {
  test('C4 index.html est à jour : chaque fichier du noyau de js/main.js y est préchargé, rien en trop', () => {
    const r = verifier();
    assert.deepEqual(r.manquants, [], 'fichiers du noyau absents de index.html : cd tests && npm run precharger');
    assert.deepEqual(r.enTrop, [], 'fichiers préchargés qui ne sont plus dans le noyau : cd tests && npm run precharger');
    assert.ok(r.aJour, 'bloc de préchargement à régénérer : cd tests && npm run precharger');
  });

  test('C4 un fichier du noyau qui manque dans index.html est signalé, et relancer le script le remet', () => {
    const html = lire('index.html');
    const ligne = '<link rel="modulepreload" href="js/os/shell.js">\n';
    assert.ok(html.includes(ligne));
    const abime = html.replace(ligne, '');
    const r = verifier({ html: abime });
    assert.deepEqual(r.manquants, ['js/os/shell.js']);
    assert.equal(r.aJour, false);
    assert.equal(pageAJour(abime, noyau()), html);
    const enTrop = html.replace(FIN, `<link rel="modulepreload" href="js/modules/devis/editeur-ecran.js">\n${FIN}`);
    assert.deepEqual(verifier({ html: enTrop }).enTrop, ['js/modules/devis/editeur-ecran.js']);
  });

  test('C4 la liste est celle du noyau seulement : fichiers existants, entrée comprise, aucun fichier chargé à la demande (import())', () => {
    const fichiers = noyau();
    assert.ok(fichiers.includes(ENTREE));
    for (const f of fichiers) assert.ok(existsSync(join(RACINE, f)), `${f} n'existe pas`);
    for (const f of ['js/os/shell.js', 'js/os/modules.js', 'js/os/registre.js', 'js/os/montage.js', 'js/os/ui.js']) assert.ok(fichiers.includes(f), `${f} devrait être dans le noyau`);
    // Chargés par import() : l'espace d'un client, le point d'entrée de chaque module (js/os/modules.js) et leurs écrans.
    for (const f of ['js/os/espace.js', 'js/os/espace-modules.js', 'js/modules/devis/index.js', 'js/modules/crm/index.js', 'js/modules/rdv/index.js', 'js/modules/devis/editeur-ecran.js']) {
      assert.ok(!fichiers.includes(f), `${f} est chargé à la demande : il ne doit pas être préchargé`);
    }
    assert.deepEqual(fichiers, [...fichiers].sort(), 'liste triée (stable)');
    assert.equal(new Set(fichiers).size, fichiers.length);
  });

  test('C4 la page : le bloc est entre les deux repères, juste avant la balise de js/main.js, une ligne par fichier (jamais l’entrée elle-même)', () => {
    const html = lire('index.html');
    const debut = html.indexOf(DEBUT);
    const fin = html.indexOf(FIN);
    assert.ok(debut !== -1 && fin > debut);
    assert.ok(html.slice(fin + FIN.length).startsWith('\n<script type="module" src="js/main.js"></script>'));
    assert.ok(!html.slice(debut, fin).includes(`href="${ENTREE}"`));
    assert.equal(html.slice(debut, fin + FIN.length), blocPrechargement(noyau()));
    const liens = [...html.matchAll(/<link rel="modulepreload"[^>]*>/g)].map((m) => m[0]);
    assert.equal(liens.length, noyau().length - 1);
    for (const l of liens) assert.match(l, /^<link rel="modulepreload" href="js\/[a-z0-9/_-]+\.js">$/, 'même site, sans attribut en plus (même mode de demande que <script type="module">)');
    // Une page sans bloc le reçoit ; des repères abîmés sont refusés.
    const sans = html.slice(0, debut) + html.slice(fin + FIN.length + 1);
    assert.equal(pageAJour(sans, noyau()), html);
    assert.throws(() => pageAJour(html.replace(FIN, ''), noyau()), /repères/);
  });

  test('C4 lecture des imports : statiques seulement (import … from, import nu, export … from, sur plusieurs lignes), ni commentaire ni import()', () => {
    const code = [
      "// import { faux } from './commentaire.js';",
      "/* import './bloc.js'; */",
      "import { a } from './a.js';",
      "import b, { c as d } from \"./b.js\";",
      "import * as e from '../e.js';",
      "import './effet.js';",
      "import {\n  f,\n  g,\n} from './multi.js';",
      "export { h } from './reexport.js';",
      "export * from './tout.js';",
      "import { x } from 'https://exemple.test/sdk.js';",
      "const paresseux = () => import('./paresseux.js');",
      "import('./paresseux2.js').then(() => {});",
      "const texte = \"import { z } from './chaine.js'\";",
      "export const y = 1;",
    ].join('\n');
    assert.deepEqual(importsStatiques(code), ['./a.js', './b.js', '../e.js', './effet.js', './multi.js', './reexport.js', './tout.js', 'https://exemple.test/sdk.js']);
    assert.ok(!sansCommentaires("a // 'x'\nb /* y */ c 'z // pas un commentaire'").includes('y'));
    assert.ok(sansCommentaires("'z // pas un commentaire'").includes('pas un commentaire'));
    // Fermeture sur un faux dépôt : suit les imports de proche en proche, ignore le SDK d'un autre site et les import().
    const faux = {
      'js/main.js': "import './os/a.js';\nimport { s } from 'https://exemple.test/sdk.js';\nconst m = () => import('./modules/m.js');",
      'js/os/a.js': "import { b } from './b.js';\nexport { c } from '../c.js';",
      'js/os/b.js': "import './a.js';", // cycle
      'js/c.js': 'export const c = 1;',
      'js/modules/m.js': "import './jamais.js';",
    };
    assert.deepEqual(noyau({ lire: (f) => faux[f] }), ['js/c.js', 'js/main.js', 'js/os/a.js', 'js/os/b.js']);
  });
});

describe('Montage parallèle des modules (js/os/montage.js)', () => {
  const attendre = (ms) => new Promise((r) => { setTimeout(r, ms); });

  test('C1 tous les modules sont demandés en même temps, et la Map garde l’ordre du registre quel que soit l’ordre d’arrivée', async () => {
    const departs = [];
    const module = (id, ms) => ({ id, monter: async () => { departs.push(id); await attendre(ms); return { id }; } });
    const modules = [module('affaires', 30), module('projets', 1), module('devis', 15)];
    const promesse = monterModules(modules);
    assert.deepEqual(departs, ['affaires', 'projets', 'devis'], 'les trois chargements sont partis avant la première réponse');
    const apis = await promesse;
    assert.deepEqual([...apis.keys()], ['affaires', 'projets', 'devis']);
    assert.deepEqual([...apis.values()].map((a) => a.id), ['affaires', 'projets', 'devis']);
    assert.equal((await monterModules([])).size, 0);
  });

  test('C6 un module qui ne se charge pas : EchecMontage (avec la cause), aucune interface rendue', async () => {
    const modules = [{ id: 'affaires', monter: async () => ({}) }, { id: 'rdv', monter: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')) }];
    await assert.rejects(() => monterModules(modules), (e) => e instanceof EchecMontage && /dynamically imported/.test(e.cause.message));
  });

  test('C1 js/main.js et js/os/espace-modules.js montent par monterModules : plus de boucle « await m.monter() » ; l’échec affiche « Réessayer » chez Jérôme et chez un client', () => {
    for (const f of ['js/main.js', 'js/os/espace-modules.js']) {
      const code = sansCommentaires(lire(f));
      assert.ok(!/await\s+m\.monter\(\)/.test(code), `${f} : boucle de montage un par un`);
      assert.match(code, /await monterModules\(/, f);
    }
    assert.match(lire('js/main.js'), /remplir\(racine, blocEchecMontage\(\)\)/);
    assert.match(lire('js/os/espace.js'), /remplir\(racine, blocEchecMontage\(\)\)/);
    assert.match(lire('js/os/montage.js'), /blocEchecMontage\(reessayer = \(\) => location\.reload\(\)\)/); // « Réessayer » recharge la page : seul moyen de redemander un fichier dont l'import a échoué
    assert.match(lire('js/os/montage.js'), /Impossible de charger cette partie de l’application\./);
  });
});
