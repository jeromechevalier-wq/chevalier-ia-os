// Étape 4A du temps de chargement (04/12/2026) : préchargement du noyau (scripts/prechargement.js) et montage parallèle des modules (js/os/montage.js).
// Sans réseau, sans émulateur : le dépôt n'est jamais modifié. Le nom de chaque test commence par le numéro du critère de la spec (C1, C4, C6).
// Si C4 échoue après avoir ajouté ou retiré un import du noyau : `cd tests && npm run precharger`, puis commiter index.html.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE, ENTREE, DEBUT, FIN, LISTE, noyau, fermeture, importsStatiques, sansCommentaires, blocPrechargement, pageAJour, verifier, dossiersDesModules, listesDesModules, contenuListe, verifierListe } from '../scripts/prechargement.js';
import { PRECHARGEMENT } from '../js/os/prechargement-liste.js';
import { fichiersAPrecharger, precharger, prechargerModules, prechargerEcransAuRepos } from '../js/os/prechargement-modules.js';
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
    const liens = [...html.slice(debut, fin).matchAll(/<link rel="modulepreload"[^>]*>/g)].map((m) => m[0]);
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

// Solution 1 de docs/etude-lenteur-affichage.md (07/12/2026) : SDK et init.json dans la page, fichiers des modules ACTIFS préchargés depuis une liste générée.
describe('Solution 1 : liste des fichiers par module (js/os/prechargement-liste.js)', () => {
  test('S1b le fichier généré est à jour avec js/os/modules.js (sinon : cd tests && npm run precharger)', () => {
    assert.ok(verifierListe().aJour, `${LISTE} à régénérer : cd tests && npm run precharger`);
    assert.deepEqual(Object.keys(PRECHARGEMENT), Object.keys(dossiersDesModules(lire('js/os/modules.js'))).sort());
  });

  test('S1b chaque module : ses fichiers existent, jamais ceux du noyau, jamais un fichier dans les deux étapes ; ecrans.js est dans « ecrans »', () => {
    const dansNoyau = new Set(noyau());
    for (const [id, l] of Object.entries(PRECHARGEMENT)) {
      for (const f of [...l.modules, ...l.ecrans]) {
        assert.ok(existsSync(join(RACINE, f)), `${id} : ${f} n'existe pas`);
        assert.ok(!dansNoyau.has(f), `${id} : ${f} est déjà préchargé par index.html`);
      }
      assert.deepEqual(l.modules.filter((f) => l.ecrans.includes(f)), [], `${id} : fichier dans les deux étapes`);
      assert.ok(l.modules.some((f) => /\/index\.js$/.test(f)), `${id} : index.js manque`);
      assert.deepEqual(l.modules, [...l.modules].sort());
    }
    assert.ok(PRECHARGEMENT.devis.ecrans.includes('js/modules/devis/ecrans.js'));
    assert.ok(PRECHARGEMENT.affaires.modules.includes('js/modules/crm/index.js'));
  });

  test('S1b un module est préchargé seul : la liste d\'un module ne contient pas les fichiers propres à un autre (un client n\'a que ses modules)', () => {
    assert.ok(!PRECHARGEMENT.rdv.modules.some((f) => f.startsWith('js/modules/devis/')));
    assert.ok(!PRECHARGEMENT.veille.modules.some((f) => f.startsWith('js/modules/rdv/')));
  });

  test('S1b génération : fermeture des imports statiques moins le noyau, sans import() ; un module sans ecrans.js a « ecrans » vide ; le texte est stable', () => {
    const faux = {
      'js/main.js': "import './os/a.js';",
      'js/os/a.js': 'export const a = 1;',
      'js/os/modules.js': "const MONTAGES = {\n  unmodule: () => import('../modules/un/index.js'),\n  // vieux: () => import('../modules/vieux/index.js'),\n  sans: () => import('../modules/sans/index.js'),\n};",
      'js/modules/un/index.js': "import '../../os/a.js';\nimport { x } from './x.js';\nconst e = () => import('./ecrans.js');",
      'js/modules/un/x.js': "import './partage.js';",
      'js/modules/un/partage.js': '',
      'js/modules/un/ecrans.js': "import './x.js';\nimport './liste.js';",
      'js/modules/un/liste.js': '',
      'js/modules/sans/index.js': '',
    };
    const lireFaux = (f) => { if (!(f in faux)) throw new Error(f); return faux[f]; };
    assert.deepEqual(dossiersDesModules(faux['js/os/modules.js']), { unmodule: 'js/modules/un', sans: 'js/modules/sans' });
    const l = listesDesModules({ lire: lireFaux, existe: (f) => f in faux });
    assert.deepEqual(l.unmodule, { modules: ['js/modules/un/index.js', 'js/modules/un/partage.js', 'js/modules/un/x.js'], ecrans: ['js/modules/un/ecrans.js', 'js/modules/un/liste.js'] });
    assert.deepEqual(l.sans, { modules: ['js/modules/sans/index.js'], ecrans: [] });
    assert.equal(contenuListe(l), contenuListe(JSON.parse(JSON.stringify(l))));
    assert.equal(verifierListe({ contenu: contenuListe(l), listes: l }).aJour, true);
    assert.equal(verifierListe({ contenu: contenuListe(l) + '// à la main', listes: l }).aJour, false);
    assert.deepEqual(fermeture('js/os/a.js', { lire: lireFaux }), ['js/os/a.js']);
  });
});

describe('Solution 1 : préchargement par le code (js/os/prechargement-modules.js)', () => {
  const liste = { affaires: { modules: ['js/m/a.js', 'js/m/b.js'], ecrans: ['js/m/ea.js'] }, devis: { modules: ['js/m/b.js', 'js/m/d.js'], ecrans: ['js/m/ed.js'] } };
  const faux = (existants = []) => {
    const liens = existants.map((href) => ({ href }));
    const doc = {
      liens,
      head: { append: (l) => liens.push(l) },
      querySelectorAll: () => liens,
      createElement: () => ({}),
    };
    return doc;
  };

  test('S1b seuls les modules allumés sont demandés, sans doublon, un module inconnu est ignoré', () => {
    assert.deepEqual(fichiersAPrecharger(['affaires', 'devis'], 'modules', liste), ['js/m/a.js', 'js/m/b.js', 'js/m/d.js']);
    assert.deepEqual(fichiersAPrecharger(['devis'], 'modules', liste), ['js/m/b.js', 'js/m/d.js']);
    assert.deepEqual(fichiersAPrecharger(['inconnu'], 'ecrans', liste), []);
    assert.deepEqual(fichiersAPrecharger([], 'modules', liste), []);
  });

  test('S1b un <link rel="modulepreload"> par fichier, à l\'adresse absolue de l\'import(), sans doubler un lien déjà présent ; sans page : rien', () => {
    const doc = faux([new URL('../js/m/a.js', import.meta.url).href]);
    const ajoutes = precharger(['js/m/a.js', 'js/m/b.js', 'js/m/b.js'], doc);
    assert.equal(ajoutes.length, 1);
    assert.match(ajoutes[0], /\/js\/m\/b\.js$/);
    assert.deepEqual(precharger(['js/m/a.js'], { head: null }), []);
    assert.deepEqual(prechargerModules(['affaires'], { head: null }), []);
    assert.equal(doc.liens.at(-1).rel, 'modulepreload');
  });

  test('S1c les ecrans.js sont préchargés au repos seulement (rien tant que le navigateur n\'est pas au repos)', () => {
    const doc = faux();
    let repos = null;
    prechargerEcransAuRepos(['affaires'], { doc, repos: (a) => { repos = a; } });
    assert.equal(doc.liens.length, 0, 'rien avant le repos');
    assert.ok(repos);
    repos();
    assert.equal(doc.liens.length, PRECHARGEMENT.affaires.ecrans.length, 'les écrans du module allumé, la liste réelle');
    assert.ok(doc.liens.length > 0);
  });

  test('S1b/S1c le montage précharge les modules avant les import() ; la session ouverte précharge les écrans ; chez Jérôme comme chez un client', () => {
    const montage = sansCommentaires(lire('js/os/montage.js'));
    assert.ok(montage.indexOf('prechargerModules(') !== -1 && montage.indexOf('prechargerModules(') < montage.indexOf('m.monter()'), 'les liens partent avant les import()');
    for (const f of ['js/main.js', 'js/os/espace-modules.js']) assert.match(sansCommentaires(lire(f)), /sessionOuverte\(/, `${f} : écrans préchargés au repos`);
    assert.match(sansCommentaires(lire('js/os/reperes.js')), /prechargerEcransAuRepos\(/);
  });
});

describe('Solution 1 : SDK Firebase et init.json dans index.html', () => {
  const html = lire('index.html');
  const sdk = [...sansCommentaires(lire('js/os/firebase.js')).matchAll(/'(https:\/\/www\.gstatic\.com\/firebasejs\/[^']+)'/g)].map((m) => m[1]);

  test('S1a les trois fichiers du SDK de js/os/firebase.js sont préchargés (même version, mêmes adresses), avec la connexion préparée', () => {
    assert.equal(sdk.length, 3);
    for (const u of sdk) assert.ok(html.includes(`<link rel="modulepreload" href="${u}">`), `${u} absent de index.html`);
    assert.equal([...html.matchAll(/<link rel="modulepreload" href="https:\/\/www\.gstatic\.com[^"]*">/g)].length, 3, 'aucun fichier de SDK en trop (autre version)');
    assert.ok(html.includes('<link rel="preconnect" href="https://www.gstatic.com/firebasejs/12.19.0/" crossorigin>'));
  });

  test('S1a init.json est préchargé là où il sera lu seulement : pas chez un client (#/espace/), pas avec les émulateurs ; la lecture est une demande ordinaire', () => {
    assert.ok(html.includes("cfg.rel = 'preload'; cfg.as = 'fetch'; cfg.href = '/__/firebase/init.json'; cfg.crossOrigin = 'anonymous';"));
    assert.ok(html.includes('#\\/espace\\/') && html.includes('emulateurs=1'));
    assert.ok(html.indexOf("cfg.href = '/__/firebase/init.json'") < html.indexOf(DEBUT), 'avant le noyau');
    assert.match(lire('js/os/firebase-init.js'), /essai === 0 \? \{ credentials: 'same-origin' \} : \{ cache: 'no-store' \}/);
  });
});
