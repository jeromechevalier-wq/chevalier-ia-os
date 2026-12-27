// C1.7 (PR 1E, 27/12/2026) : trois fichiers que tout le monde utilise sont SORTIS des Achats : csv.js, telecharger-csv.js et fenetre-action.js vivent
// dans js/os/. À l'ancien endroit (js/modules/achatscommun/) reste un fichier de renvoi d'une ligne : les imports d'avant marchent toujours.
//   - l'ancien et le nouveau chemin donnent exactement les mêmes noms et les mêmes valeurs ;
//   - le serveur reçoit le VRAI fichier (functions/partage/achats-csv.js), jamais le renvoi : js/os/csv.js reste sans import ;
//   - aucun NOUVEL import vers l'ancien chemin : la liste ci-dessous est figée. Un fichier hors liste : ROUGE (importe js/os/…). Un fichier de la liste
//     qui n'importe plus l'ancien chemin : ROUGE aussi (retire sa ligne et baisse le maximum : la liste ne fait que raccourcir).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const TROIS = ['csv.js', 'telecharger-csv.js', 'fenetre-action.js'];
const ANCIEN = (f) => `js/modules/achatscommun/${f}`;
const NOUVEAU = (f) => `js/os/${f}`;
const lire = (chemin, racine = RACINE) => readFileSync(join(racine, ...chemin.split('/')), 'utf8');

// Les fichiers de js/ qui importent ENCORE l'ancien chemin (comptés le 27/12/2026). Cette liste ne fait que raccourcir.
const ENCORE = {
  'csv.js': [
    'js/modules/achatscommun/calcul-surcout-vue.js',
    'js/modules/achatscommun/cout-hausses-fiche-vue.js',
    'js/modules/achatscommun/surcout-fournisseurs-vue.js',
    'js/modules/echeances/ecran-liste.js',
    'js/modules/echeances/ecran-materiel.js',
    'js/modules/echeances/salaries.js',
    'js/modules/previsionnel/export-logique.js',
    'js/modules/rentabilite/heures-logique.js',
    'js/modules/rentabilite/liste-logique.js',
    'js/modules/tableauachats/csv.js',
    'js/modules/tableauachats/rapport-logique.js',
  ],
  'telecharger-csv.js': [
    'js/modules/achatscommun/calcul-surcout-vue.js',
    'js/modules/achatscommun/cout-hausses-fiche-vue.js',
    'js/modules/achatscommun/negociation-fournisseur-simple-vue.js',
    'js/modules/achatscommun/surcout-fournisseurs-vue.js',
    'js/modules/echeances/ecran-liste.js',
    'js/modules/echeances/ecran-materiel.js',
    'js/modules/echeances/reglages.js',
    'js/modules/echeances/salaries.js',
    'js/modules/rentabilite/heures.js',
    'js/modules/rentabilite/liste.js',
    'js/modules/tableauachats/export.js',
    'js/modules/tableauachats/rapport.js',
    'js/modules/visites/reglages.js',
  ],
  'fenetre-action.js': [
    'js/modules/achatscommun/fenetre-fournisseur.js',
    'js/modules/achatscommun/fenetre-ouvrir-negociation.js',
    'js/modules/achatscommun/fenetre-resultat.js',
    'js/modules/achatscommun/fiche-fournisseur.js',
    'js/modules/achatscommun/nouveau-chantier.js',
    'js/modules/achatsfactures/fenetre-rejet.js',
    'js/modules/achatsfactures/fenetres.js',
    'js/modules/achatsfactures/saisie-main.js',
    'js/modules/previsionnel/ajout-documents.js',
    'js/modules/previsionnel/depot.js',
    'js/modules/rentabilite/reglages.js',
    'js/modules/rentabilite/taux.js',
    'js/modules/tresorerie/fenetres-societes.js',
    'js/modules/tresorerie/fenetres.js',
  ],
};
// Le nombre de fichiers au départ (27/12/2026) : il ne monte jamais.
const DEPART = { 'csv.js': 11, 'telecharger-csv.js': 13, 'fenetre-action.js': 14 };

/** Tous les fichiers .js de js/ (chemins du dépôt, triés). */
function fichiersDeJs(racine) {
  const sortie = [];
  const visiter = (rel) => {
    if (!existsSync(join(racine, ...rel.split('/')))) return;
    for (const e of readdirSync(join(racine, ...rel.split('/')), { withFileTypes: true })) {
      if (e.isDirectory()) visiter(`${rel}/${e.name}`);
      else if (e.name.endsWith('.js')) sortie.push(`${rel}/${e.name}`);
    }
  };
  visiter('js');
  return sortie.sort();
}

/** Les chemins relatifs qu'un fichier importe (`import … from`, `export … from`, `import '…'`, `import('…')`), hors lignes de commentaire. */
function cheminsImportes(texte) {
  const code = texte.split('\n').filter((l) => !/^\s*(?:\/\/|\/?\*)/.test(l)).join('\n');
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"`](\.{1,2}\/[^'"`]+)['"`]/g)].map((m) => m[1]);
}

/** Pour chacun des trois fichiers : les fichiers de js/ qui importent son ANCIEN chemin, avec le nombre d'imports ({ 'csv.js': { 'js/…': 1 } }). */
function importeurs(racine) {
  const sortie = Object.fromEntries(TROIS.map((f) => [f, {}]));
  for (const chemin of fichiersDeJs(racine)) {
    for (const importe of cheminsImportes(lire(chemin, racine))) {
      const cible = posix.join(posix.dirname(chemin), importe);
      const f = TROIS.find((x) => cible === ANCIEN(x));
      if (f) sortie[f][chemin] = (sortie[f][chemin] ?? 0) + 1;
    }
  }
  return sortie;
}

/** Le contrôle : rend la liste des fautes (vide = tout va bien). */
function controler(racine, encore = ENCORE, depart = DEPART) {
  const trouves = importeurs(racine);
  const fautes = [];
  for (const f of TROIS) {
    const liste = encore[f] ?? [];
    for (const chemin of Object.keys(trouves[f])) {
      if (!liste.includes(chemin)) fautes.push(`import neuf vers l'ancien chemin : ${chemin} importe ${ANCIEN(f)}. Importe ${NOUVEAU(f)}.`);
    }
    for (const chemin of liste) {
      if (!trouves[f][chemin]) fautes.push(`ligne périmée : ${chemin} n'importe plus ${ANCIEN(f)}. Retire sa ligne de tests/sortie-achats.test.js et baisse le maximum.`);
    }
    if (liste.length > (depart[f] ?? 0)) fautes.push(`trop de fichiers pour ${f} : ${liste.length} pour ${depart[f] ?? 0} au plus. La liste ne fait que raccourcir.`);
  }
  return fautes;
}

/** Un faux dépôt dans un dossier temporaire : `fichiers` = { 'js/…': contenu }. */
function fauxDepot(fichiers) {
  const racine = mkdtempSync(join(tmpdir(), 'sortie-achats-'));
  mkdirSync(join(racine, 'js'));
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(join(racine, ...chemin.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(racine, ...chemin.split('/')), contenu);
  }
  return racine;
}

describe('C1.7 les trois fichiers sortis des Achats marchent aux deux adresses', () => {
  for (const f of TROIS) {
    test(`C1.7 ${f} : l'ancien et le nouveau chemin exportent exactement les mêmes noms et les mêmes valeurs`, async () => {
      const ancien = await import(`../${ANCIEN(f)}`);
      const nouveau = await import(`../${NOUVEAU(f)}`);
      assert.ok(Object.keys(nouveau).length > 0, 'le vrai fichier exporte quelque chose');
      assert.deepEqual(Object.keys(ancien).sort(), Object.keys(nouveau).sort());
      for (const nom of Object.keys(nouveau)) assert.ok(ancien[nom] === nouveau[nom], `${nom} : la même valeur aux deux adresses`);
      // `export *` ne renvoie pas un `export default` : le vrai fichier n'en a pas.
      assert.ok(!Object.keys(nouveau).includes('default'), 'pas d’export par défaut');
      assert.doesNotMatch(lire(NOUVEAU(f)), /\bexport\s+default\b/);
    });

    test(`C1.7 ${f} : l'ancien fichier ne contient que le renvoi (un commentaire d'une ligne, puis une ligne utile)`, () => {
      assert.equal(lire(ANCIEN(f)), `// Renvoi (PR 1E, 27/12/2026) : le vrai fichier est js/os/${f} ; les imports d'avant marchent toujours, un import neuf vise js/os/${f}.\nexport * from '../../os/${f}';\n`);
    });
  }

  test('C1.7 les noms attendus sont bien là (les mêmes qu’avant la sortie)', async () => {
    const noms = async (f) => Object.keys(await import(`../${ANCIEN(f)}`)).sort();
    assert.deepEqual(await noms('csv.js'), ['BOM', 'FIN_DE_LIGNE', 'SEPARATEUR', 'construireCsv', 'echapper', 'formaterCellule', 'nombreCsv', 'protegerFormule']);
    assert.deepEqual(await noms('telecharger-csv.js'), ['telechargerBlob', 'telechargerCsv']);
    assert.deepEqual(await noms('fenetre-action.js'), ['MESSAGE_PAR_DEFAUT', 'fenetreAction']);
  });

  test('C1.7 js/os/csv.js n’a aucun import (il est copié tel quel au serveur) ; les deux autres n’importent que ./ui.js', () => {
    assert.deepEqual(cheminsImportes(lire(NOUVEAU('csv.js'))), []);
    assert.doesNotMatch(lire(NOUVEAU('csv.js')), /^\s*import\b|\bfrom\s*['"`]/m);
    assert.deepEqual(cheminsImportes(lire(NOUVEAU('telecharger-csv.js'))), ['./ui.js']);
    assert.deepEqual(cheminsImportes(lire(NOUVEAU('fenetre-action.js'))), ['./ui.js']);
  });
});

describe('C1.7 le serveur reçoit le vrai fichier, pas le renvoi', () => {
  // La préparation est jouée dans une COPIE du dépôt (dossier temporaire) : rien n'est réécrit dans functions/partage/ pendant que d'autres tests le lisent.
  const copie = mkdtempSync(join(tmpdir(), 'sortie-achats-serveur-'));
  for (const d of ['js', 'scripts', 'functions/src', 'functions-plateforme/src']) cpSync(join(RACINE, ...d.split('/')), join(copie, ...d.split('/')), { recursive: true });
  for (const f of ['version.json', 'functions/package.json']) cpSync(join(RACINE, ...f.split('/')), join(copie, ...f.split('/')));
  const preparer = () => spawnSync(process.execPath, [join(copie, 'scripts', 'preparer-fonctions.js')], { cwd: copie, encoding: 'utf8', env: { ...process.env, RESOURCE_DIR: '' } });

  test('C1.7 après préparation, functions/partage/achats-csv.js est la copie exacte de js/os/csv.js, et le rapport l’importe', async () => {
    const r = preparer();
    assert.equal(r.status, 0, r.stderr);
    const recu = readFileSync(join(copie, 'functions', 'partage', 'achats-csv.js'));
    assert.ok(recu.equals(readFileSync(join(RACINE, 'js', 'os', 'csv.js'))), 'octets identiques au vrai fichier');
    assert.ok(!recu.equals(readFileSync(join(RACINE, 'js', 'modules', 'achatscommun', 'csv.js'))), 'ce n’est pas le renvoi');
    assert.doesNotMatch(recu.toString('utf8'), /\bfrom\s*'/);
    assert.match(readFileSync(join(copie, 'functions', 'partage', 'achats-rapport-logique.js'), 'utf8'), /^import \{ construireCsv \} from '\.\/achats-csv\.js';$/m);
    // Le serveur le charge vraiment : la copie se suffit à elle-même.
    const charge = await import(pathToFileURL(join(copie, 'functions', 'partage', 'achats-csv.js')).href);
    assert.equal(charge.construireCsv(['A', 'B'], [['x', 1.5]]), '\uFEFFA;B\r\nx;1,50\r\n');
    const rapport = await import(pathToFileURL(join(copie, 'functions', 'partage', 'achats-rapport-logique.js')).href);
    assert.ok(Object.keys(rapport).length > 0);
  });

  test('C1.7 cas d’erreur : si js/os/csv.js prend un import, la préparation s’arrête et le dit', () => {
    const chemin = join(copie, 'js', 'os', 'csv.js');
    const vrai = readFileSync(chemin, 'utf8');
    writeFileSync(chemin, `import { h } from './ui.js';\n${vrai}`);
    const r = preparer();
    writeFileSync(chemin, vrai);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /js\/os\/csv\.js : ce fichier doit rester sans import/);
  });

  test('C1.7 cas d’erreur : si la copie repartait de l’ancien chemin (le renvoi), la préparation s’arrêterait au lieu d’envoyer une ligne au serveur', () => {
    const script = join(copie, 'scripts', 'preparer-fonctions.js');
    const vrai = readFileSync(script, 'utf8');
    assert.match(vrai, /\['\.\.\/os\/csv\.js', 'achats-csv\.js'\]/);
    writeFileSync(script, vrai.replace("['../os/csv.js', 'achats-csv.js']", "['achatscommun/csv.js', 'achats-csv.js']"));
    const r = preparer();
    writeFileSync(script, vrai);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /import inattendu \(\.\.\/\.\.\/os\/csv\.js\)/);
  });

  test('C1.7 le choix des essais de base suit le vrai fichier, et l’ancien chemin reste suivi par la chaîne des imports', () => {
    const texte = lire('outils/base/choisir-essais.js');
    assert.match(texte, /'achats-csv\.js': 'js\/os\/csv\.js'/);
    assert.doesNotMatch(texte, /'achats-csv\.js': 'js\/modules\/achatscommun\/csv\.js'/);
    const sortie = execFileSync(process.execPath, ['-e', `
      const { lectures, tousLesEssais } = require('./outils/base/choisir-essais.js');
      const lus = new Set(tousLesEssais().flatMap((e) => [...lectures(e).fichiers]));
      console.log(JSON.stringify(['functions/partage/achats-csv.js', 'js/os/csv.js', 'js/modules/achatscommun/csv.js'].map((f) => lus.has(f))));
    `], { cwd: RACINE, encoding: 'utf8' });
    const [copieLue, vraiLu, renvoiLu] = JSON.parse(sortie);
    // Si un essai lit la copie du serveur, il suit alors le vrai fichier ; et qui passe encore par le renvoi suit les deux.
    if (copieLue) assert.ok(vraiLu, 'un essai lit functions/partage/achats-csv.js : sa source js/os/csv.js doit être suivie');
    if (renvoiLu) assert.ok(vraiLu, 'le renvoi mène au vrai fichier');
  });
});

describe('C1.7 aucun nouvel import vers l’ancien chemin', () => {
  test('C1.7 le dépôt est propre : seuls les fichiers de la liste importent encore l’ancien chemin, et aucune ligne n’est périmée', () => {
    assert.deepEqual(controler(RACINE), []);
  });

  test('C1.7 les maximums sont ceux du départ (27/12/2026) ou plus bas, et les nombres comptés sont ceux de la liste', () => {
    const DEPART_FIGE = { 'csv.js': 11, 'telecharger-csv.js': 13, 'fenetre-action.js': 14 };
    const trouves = importeurs(RACINE);
    for (const f of TROIS) {
      assert.ok(DEPART[f] <= DEPART_FIGE[f], `${f} : le maximum ${DEPART[f]} dépasse le nombre de départ ${DEPART_FIGE[f]}`);
      assert.ok(ENCORE[f].length <= DEPART[f], `${f} : plus de fichiers que le maximum`);
      assert.deepEqual(Object.keys(trouves[f]).sort(), [...ENCORE[f]].sort());
      assert.deepEqual(ENCORE[f], [...ENCORE[f]].sort(), `${f} : liste triée`);
    }
  });

  test('C1.7 un fichier de js/os/ n’importe jamais l’ancien chemin, et les renvois ne se comptent pas eux-mêmes', () => {
    for (const f of TROIS) {
      for (const chemin of ENCORE[f]) assert.ok(!chemin.startsWith('js/os/'), chemin);
      assert.ok(!ENCORE[f].includes(ANCIEN(f)));
    }
  });

  describe('C1.7 preuve dans un dossier temporaire', () => {
    const RENVOI = "export * from '../../os/csv.js';\n";
    const IMPORT_ANCIEN = "import { construireCsv } from '../achatscommun/csv.js';\nexport const f = construireCsv;\n";
    const IMPORT_NOUVEAU = "import { construireCsv } from '../../os/csv.js';\nexport const f = construireCsv;\n";
    const socle = { 'js/os/csv.js': 'export const construireCsv = () => 1;\n', 'js/modules/achatscommun/csv.js': RENVOI };
    const regle = (liste, max) => [{ 'csv.js': liste, 'telecharger-csv.js': [], 'fenetre-action.js': [] }, { 'csv.js': max, 'telecharger-csv.js': 0, 'fenetre-action.js': 0 }];

    test('C1.7 cas faux : un import neuf vers l’ancien chemin est refusé, et le message nomme le fichier et la bonne adresse', () => {
      const racine = fauxDepot({ ...socle, 'js/modules/essai/ecran.js': IMPORT_ANCIEN });
      const fautes = controler(racine, ...regle([], 0));
      assert.deepEqual(fautes, ['import neuf vers l\'ancien chemin : js/modules/essai/ecran.js importe js/modules/achatscommun/csv.js. Importe js/os/csv.js.']);
    });
    test('C1.7 cas faux, avec la vraie liste du dépôt : l’import neuf est refusé aussi', () => {
      const racine = fauxDepot({ ...socle, 'js/modules/essai/ecran.js': IMPORT_ANCIEN });
      assert.ok(controler(racine).includes('import neuf vers l\'ancien chemin : js/modules/essai/ecran.js importe js/modules/achatscommun/csv.js. Importe js/os/csv.js.'));
    });
    test('C1.7 cas faux : un import neuf depuis le dossier des Achats (./csv.js), à la demande (import()) ou par `export … from` est refusé aussi', () => {
      const racine = fauxDepot({ ...socle,
        'js/modules/achatscommun/neuf.js': "import { construireCsv } from './csv.js';\nexport const f = construireCsv;\n",
        'js/modules/essai/demande.js': "export const f = async () => (await import('../achatscommun/telecharger-csv.js')).telechargerCsv;\n",
        'js/modules/essai/redonne.js': "export { fenetreAction } from '../achatscommun/fenetre-action.js';\n" });
      assert.equal(controler(racine, { 'csv.js': [], 'telecharger-csv.js': [], 'fenetre-action.js': [] }, { 'csv.js': 0, 'telecharger-csv.js': 0, 'fenetre-action.js': 0 }).length, 3);
    });
    test('C1.7 cas juste : le même import, inscrit dans la liste, passe ; l’import du nouveau chemin ne compte pas ; un autre csv.js non plus', () => {
      const racine = fauxDepot({ ...socle, 'js/modules/essai/ecran.js': IMPORT_ANCIEN, 'js/modules/essai/neuf.js': IMPORT_NOUVEAU,
        'js/modules/essai/csv.js': 'export const a = 1;\n', 'js/modules/essai/voisin.js': "import { a } from './csv.js';\nexport const b = a;\n",
        'js/modules/essai/cite.js': "// import { construireCsv } from '../achatscommun/csv.js';\nexport const c = 1;\n" });
      assert.deepEqual(controler(racine, ...regle(['js/modules/essai/ecran.js'], 1)), []);
    });
    test('C1.7 cas vide : un dossier js/ sans fichier ne lève aucune faute', () => {
      assert.deepEqual(controler(fauxDepot({}), ...regle([], 0)), []);
    });
    test('C1.7 une ligne dont le fichier n’importe plus l’ancien chemin est refusée (la liste raccourcit)', () => {
      const racine = fauxDepot({ ...socle, 'js/modules/essai/ecran.js': IMPORT_NOUVEAU });
      const fautes = controler(racine, ...regle(['js/modules/essai/ecran.js'], 1));
      assert.equal(fautes.length, 1);
      assert.match(fautes[0], /^ligne périmée : js\/modules\/essai\/ecran\.js /);
    });
    test('C1.7 plus de fichiers que le maximum : refusé', () => {
      const racine = fauxDepot({ ...socle, 'js/modules/essai/a.js': IMPORT_ANCIEN, 'js/modules/essai/b.js': IMPORT_ANCIEN });
      const fautes = controler(racine, ...regle(['js/modules/essai/a.js', 'js/modules/essai/b.js'], 1));
      assert.deepEqual(fautes, ['trop de fichiers pour csv.js : 2 pour 1 au plus. La liste ne fait que raccourcir.']);
    });
  });
});
