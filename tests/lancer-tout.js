// Lanceur des paliers de tests : complet (npm run test:complet, ordinateur), nuit (--nuit : format ordinateur, 3 passages par défaut, seulement en local ; sur GitHub, la nuit est découpée en 7 jobs qui lancent chacun une partie avec --e2e --shard), rapide (--rapide : sans navigateur), module (--module <nom>) ou navigateur seul (--e2e …, utilisé par test:smoke).
// Les séries (chacune avec ses propres émulateurs, donc ses propres ports) tournent en même temps ; le code de sortie est non nul si UNE échoue.
// Les commandes viennent de package.json (scripts test:regles, test:logique, test:storage…) ; les fichiers de chaque série, de series.js.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, createWriteStream } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decalage, ports, RANGS, portsPris } from './ports.js';
import { fichiersDeSerie, SERIES } from './series.js';

const TESTS = fileURLToPath(new URL('.', import.meta.url));
const RACINE = resolve(TESTS, '..');
const DOSSIER = join(TESTS, '.config-ports');
const SCRIPTS = JSON.parse(readFileSync(join(TESTS, 'package.json'), 'utf8')).scripts;
const RAPIDE = process.argv.includes('--rapide');
// `--sans-navigateur` : le palier complet moins la série navigateur (noyau, storage, outil client, automatisations). GitHub le lance en parallèle des 6 parties navigateur (`--e2e … --shard=i/6`) ; à eux tous, ils couvrent exactement le palier complet.
const SANS_NAVIGATEUR = process.argv.includes('--sans-navigateur');
// `--module <nom>` : seulement les fichiers dont le nom commence par <nom> (tests/<nom>*.test.js et tests/e2e/<nom>*.spec.js), format ordinateur.
const POS_MODULE = process.argv.indexOf('--module');
const MODULE = POS_MODULE === -1 ? null : (process.argv[POS_MODULE + 1] || '');
// Palier « complet » = format ordinateur (ce que GitHub lance sur chaque PR) ; `--nuit` = format ordinateur aussi (plus de version téléphone, 01/12/2026), chaque scénario TESTS_REPETER fois (3 par défaut ; usage local, GitHub lance les parties une à une).
const NUIT = process.argv.includes('--nuit');
// TESTS_REPETER : nombre de passages de la suite de nuit (3 par défaut, en local ; le workflow GitHub découpe la nuit et met 1).
const REPETER = `--repeat-each=${Number(process.env.TESTS_REPETER) || 3}`;
// `node lancer-tout.js --e2e <arguments de playwright>` : seulement la série navigateur (un fichier de spec, --repeat-each…), mêmes ports et mêmes émulateurs.
const POS_E2E = process.argv.indexOf('--e2e');
const ARGS_E2E = POS_E2E === -1 ? null : process.argv.slice(POS_E2E + 1).map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');

// Java : le même que celui de la session de Jérôme s'il n'est pas déjà dans le PATH.
const JDK = join(homedir(), '.local/jdk-21/Contents/Home');
const env = { ...process.env };
if (spawnSync('java', ['-version'], { stdio: 'ignore', env }).status !== 0 && existsSync(join(JDK, 'bin/java'))) {
  env.JAVA_HOME = JDK;
  env.PATH = `${join(JDK, 'bin')}:${env.PATH}`;
}

const d = decalage();
const pad = (n) => String(Math.round(n)).padStart(2, '0');
const duree = (ms) => `${pad(ms / 60000 | 0)} min ${pad((ms / 1000) % 60)} s`;

/** Copie de firebase.json / firebase.plateforme.json avec les ports de la série (le fichier d'origine ne change pas). */
function genererConfig(source, serie) {
  const p = ports(RANGS[serie]);
  const c = JSON.parse(readFileSync(join(RACINE, source), 'utf8'));
  for (const k of ['firestore', 'storage']) if (c[k]?.rules) c[k].rules = join(RACINE, c[k].rules);
  if (Array.isArray(c.functions)) c.functions = c.functions.map((f) => ({ ...f, source: join(RACINE, f.source) }));
  const e = c.emulators ?? {};
  e.singleProjectMode = false; // un projet par worker
  e.auth = { host: '127.0.0.1', port: p.auth };
  e.firestore = { host: '127.0.0.1', port: p.firestore, websocketPort: p.websocket };
  if (e.storage) e.storage = { host: '127.0.0.1', port: p.storage };
  delete e.functions;
  e.hub = { host: '127.0.0.1', port: p.hub };
  e.logging = { host: '127.0.0.1', port: p.logging };
  e.ui = { enabled: false };
  c.emulators = e;
  mkdirSync(DOSSIER, { recursive: true });
  const fichier = join(DOSSIER, `${d}-${serie}.json`);
  writeFileSync(fichier, JSON.stringify(c, null, 2));
  return fichier;
}

/** La commande « node --test … » d'un script `firebase emulators:exec … --only X "commande"` de package.json. */
const interieur = (script) => SCRIPTS[script].match(/--only (\S+) "(.*)"$/s).slice(1, 3);
const sansPreparer = (script) => SCRIPTS[script].replace(/^npm run preparer && /, '');

const etape = (nom, commande) => `etape ${nom} ${commande}`;
const SCRIPT_ETAPES = `etape() { n=$1; shift; s=$(date +%s); "$@"; r=$?; echo "@@ETAPE $n $(( $(date +%s) - s )) s code=$r"; [ $r -ne 0 ] && echo "@@ECHEC $n"; return 0; }; `;

function serie({ nom, config, only, etapes, env: envPlus = {} }) {
  return { nom, config, only, etapes, envPlus, rang: RANGS[nom] ?? RANGS[nom.replace(/-rapide$/, '')] ?? 0 };
}

/** Palier « module » : les tests dont le nom commence par `nom`, rangés dans la série d'émulateurs qui leur convient. */
function seriesModule(nom, onlyStorage, onlyOutil, onlyAuto) {
  if (!/^[a-z0-9-]+$/i.test(nom)) { console.error('Usage : npm run test:module <nom>  (ex. : projets, liens-documents, veille)'); process.exit(2); }
  const fichiers = readdirSync(TESTS).filter((f) => f.startsWith(nom) && f.endsWith('.test.js'));
  const specs = existsSync(join(TESTS, 'e2e')) ? readdirSync(join(TESTS, 'e2e')).filter((f) => f.startsWith(nom) && f.endsWith('.spec.js')) : [];
  if (!fichiers.length && !specs.length) { console.error(`Aucun fichier de test ne commence par « ${nom} » (tests/${nom}*.test.js, tests/e2e/${nom}*.spec.js).`); process.exit(2); }
  const parPlateforme = [['storage', onlyStorage], ['outil-client', onlyOutil], ['automatisations', onlyAuto]];
  const series = [];
  let restants = fichiers;
  for (const [serieNom, only] of parPlateforme) {
    const liste = fichiersDeSerie(serieNom);
    const siens = restants.filter((f) => liste.includes(f));
    restants = restants.filter((f) => !siens.includes(f));
    if (siens.length) series.push(serie({ nom: serieNom, config: 'firebase.plateforme.json', only, etapes: [etape(serieNom, `node --test --test-concurrency=1 ${siens.join(' ')}`)] }));
  }
  const noyau = restants;
  if (noyau.length) series.push(serie({ nom: 'noyau', config: 'firebase.json', only: 'auth,firestore', etapes: [etape('noyau', `node --test --test-concurrency=1 ${noyau.join(' ')}`)] }));
  if (specs.length) series.push(serie({ nom: 'e2e', config: 'firebase.json', only: 'auth,firestore', etapes: [etape('e2e', `npx playwright test --project=ordinateur ${specs.map((f) => `e2e/${f}`).join(' ')}`)] }));
  return series;
}

function definirSeries() {
  if (ARGS_E2E !== null) return [serie({ nom: 'e2e', config: 'firebase.json', only: 'auth,firestore', etapes: [etape('e2e', `npx playwright test ${ARGS_E2E}`)] })];
  const [onlyStorage, cmdStorage] = interieur('test:storage');
  const [onlyOutil, cmdOutil] = interieur('test:outil-client');
  const [onlyAuto, cmdAuto] = interieur('test:automatisations');
  if (RAPIDE) {
    // Palier « rapide » : tout sauf le navigateur et les émulateurs de la plateforme clients.
    return [serie({ nom: 'noyau', config: 'firebase.json', only: 'auth,firestore', etapes: [
      etape('regles', 'npm run test:regles'), etape('logique', 'npm run test:logique'), etape('statique', 'npm run test:statique'),
      etape('fonctions', sansPreparer('test:fonctions')), etape('porte', 'npm run test:porte')] })];
  }
  if (MODULE !== null) return seriesModule(MODULE, onlyStorage, onlyOutil, onlyAuto);
  const autres = [
    serie({ nom: 'noyau', config: 'firebase.json', only: 'auth,firestore', etapes: [
      etape('regles', 'npm run test:regles'), etape('logique', 'npm run test:logique'), etape('statique', 'npm run test:statique'),
      etape('fonctions', sansPreparer('test:fonctions')), etape('porte', 'npm run test:porte')] }),
    serie({ nom: 'storage', config: 'firebase.plateforme.json', only: onlyStorage, etapes: [etape('storage', cmdStorage)] }),
    serie({ nom: 'outil-client', config: 'firebase.plateforme.json', only: onlyOutil, etapes: [etape('outil-client', cmdOutil)] }),
    serie({ nom: 'automatisations', config: 'firebase.plateforme.json', only: onlyAuto, etapes: [etape('automatisations', cmdAuto)] }),
  ];
  if (SANS_NAVIGATEUR) return autres;
  return [
    // Nuit : format ordinateur seul, chaque scénario TESTS_REPETER fois (la série « e2e-telephone » est retirée le 01/12/2026 ; son rang reste réservé dans ports.js).
    ...(NUIT ? [
      serie({ nom: 'e2e', config: 'firebase.json', only: 'auth,firestore', etapes: [etape('e2e', `npx playwright test --project=ordinateur ${REPETER}`)] }),
    ] : [serie({ nom: 'e2e', config: 'firebase.json', only: 'auth,firestore', etapes: [etape('e2e', `npx playwright test --project=ordinateur`)] })]),
    ...autres,
  ];
}

function lancer(s) {
  const debut = Date.now();
  const rang = s.rang;
  const config = genererConfig(s.config, s.nom.replace(/-rapide$/, ''));
  const journal = join(DOSSIER, `${d}-${s.nom}.log`);
  const dossierSerie = join(DOSSIER, `${d}-${s.nom}`);
  mkdirSync(dossierSerie, { recursive: true });
  // Dossier temporaire propre à la série : l'émulateur Storage y range ses fichiers et le hub y pose son repère (sinon deux séries se marchent dessus).
  const tmp = join(tmpdir(), `chevalier-tests-${d}-${s.nom}`); // hors du dépôt (l'outil client refuse d'écrire dans le dépôt)
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const commande = `${SCRIPT_ETAPES}cd '${TESTS}'; ${s.etapes.join('; ')}`;
  const sortie = createWriteStream(journal);
  const fb = join(TESTS, 'node_modules/.bin/firebase');
  const enfant = spawn(fb, ['emulators:exec', '--config', config, '--project', 'demo-chevalier-ia-os', '--only', s.only, commande],
    { cwd: dossierSerie, env: { ...env, ...s.envPlus, TMPDIR: tmp, TESTS_RANG: String(rang), TESTS_DECALAGE: String(d) } });
  enfant.stdout.pipe(sortie, { end: false });
  enfant.stderr.pipe(sortie, { end: false });
  // end() ne fait que demander la fin : on relit le journal à la fermeture du fichier, sinon (machine chargée) il est incomplet et une série verte passe pour rouge.
  return new Promise((ok) => enfant.on('close', (code) => sortie.end().on('close', () => {
    const texte = readFileSync(journal, 'utf8');
    const etapes = [...texte.matchAll(/@@ETAPE (\S+) (\d+) s code=(\d+)/g)].map((m) => ({ nom: m[1], secondes: Number(m[2]), code: Number(m[3]) }));
    const echecs = etapes.filter((e) => e.code !== 0).map((e) => e.nom);
    const ok_ = code === 0 && echecs.length === 0 && etapes.length === s.etapes.length;
    ok({ nom: s.nom, ok: ok_, code, duree: Date.now() - debut, etapes, echecs, journal, texte });
  })));
}

const sansCouleurs = (texte) => texte.replace(/\x1b\[[0-9;]*m/g, '');

/** Les titres d'une rubrique du résumé Playwright (rapport « list ») : « N flaky » (ou failed…) puis une ligne en retrait par test. */
function rubriquePlaywright(texte, mot) {
  const titre = new RegExp(`^ {2}\\d+ ${mot}$`);
  const liste = [];
  let dans = false;
  for (const ligne of sansCouleurs(texte).split('\n')) {
    if (titre.test(ligne)) dans = true;
    else if (dans && ligne.startsWith('    ')) liste.push(ligne.trim().replace(/[ ─]+$/, ''));
    else dans = false;
  }
  return liste;
}

/** Les tests Playwright passés seulement après reprise (« flaky »). */
const testsRepris = (texte) => rubriquePlaywright(texte, 'flaky');

/** « /chemin/tests/x.test.js:12:3 » → « x.test.js:12:3 ». */
const lieuCourt = (lieu) => lieu.replace(/^(file:\/\/)?.*\/tests\//, '');

/** Tests rouges d'une sortie « node --test » au format TAP (défaut de Node 22 hors terminal, donc sur GitHub) : le chemin complet des tests, sans répéter leurs familles.
 *  Quand c'est un fichier entier qui tombe (aucun test à nommer), on ajoute son erreur : sinon la cause est perdue avec le début du journal. */
function rougesTap(lignes) {
  const noms = []; // noms des familles ouvertes, rangés par retrait
  const rouges = [];
  const dits = []; // derniers messages hors tests (« # … »), dont la sortie d'erreur d'un fichier qui plante
  let finBloc = null; // dans le détail YAML d'un résultat : on n'y cherche pas de « not ok » (messages d'erreur)
  for (const ligne of lignes) {
    if (finBloc !== null) {
      if (ligne === finBloc) finBloc = null;
      else {
        const lieu = /^\s*location: '(.*)'$/.exec(ligne)?.[1];
        const dernier = rouges.at(-1);
        if (lieu && dernier?.attendLieu) dernier.lieu = lieuCourt(lieu);
        else if (dernier?.attendLieu && dernier.details && !/^\s*(duration_ms|type|code):/.test(ligne)) dernier.details.push(ligne.trim());
      }
      continue;
    }
    const bloc = /^(\s*)---$/.exec(ligne);
    if (bloc) { finBloc = `${bloc[1]}...`; continue; }
    if (/^# (?!Subtest:)/.test(ligne)) { dits.push(ligne); if (dits.length > 15) dits.shift(); }
    const m = /^(\s*)(# Subtest:|not ok \d+ -|ok \d+ -) (.*)$/.exec(ligne);
    if (!m) continue;
    const [, retrait, genre, brut] = m;
    const niveau = retrait.length / 4;
    for (const r of rouges) r.attendLieu = false;
    if (genre === '# Subtest:') { noms.length = niveau; noms[niveau] = brut.replace(/\\([\\#])/g, '$1'); continue; }
    if (!genre.startsWith('not ok') || / # (TODO|SKIP)\b/.test(brut)) continue;
    const chemin = [...noms.slice(0, niveau), brut.replace(/\\([\\#])/g, '$1')];
    const nom = chemin.join(' › ');
    // Une famille est « not ok » après ses enfants : on garde seulement les enfants, déjà nommés.
    if (!rouges.some((r) => r.nom.startsWith(`${nom} › `))) rouges.push({ nom, attendLieu: true, details: chemin.length === 1 && /\.[cm]?js$/.test(nom) ? [...dits] : null });
  }
  return rouges.map((r) => [r.lieu ? `${r.nom} (${r.lieu})` : r.nom, ...(r.details ?? [])].join('\n      '));
}

/** Tests rouges d'une sortie au format « spec » (défaut de Node 24, sur le Mac) : la rubrique « ✖ failing tests: » de la fin. */
function rougesSpec(lignes) {
  const rouges = [];
  let dans = false;
  let lieu = null;
  for (const ligne of lignes) {
    if (ligne === '✖ failing tests:') { dans = true; continue; }
    if (!dans) continue;
    if (ligne.startsWith('test at ')) lieu = lieuCourt(ligne.slice(8));
    else if (lieu && ligne.startsWith('✖ ')) {
      rouges.push(`${ligne.slice(2).replace(/ \([\d.]+ms\)( # .*)?$/, '')} (${lieu})`);
      lieu = null;
    }
  }
  return rouges;
}

/** Pour chaque étape ratée d'une série : le nom de ses tests rouges ; à défaut (plantage, fichier illisible…), ses dernières lignes. Lecture seule de la sortie : ne décide ni du vert ni du rouge. */
function bilanEchecs(resultat) {
  const blocs = [];
  let debut = 0;
  const lignes = sansCouleurs(resultat.texte).split(/\r?\n/);
  lignes.forEach((ligne, i) => {
    const fin = /^@@ETAPE (\S+) \d+ s code=(\d+)/.exec(ligne);
    if (!fin) return;
    const sortie = lignes.slice(debut, i);
    debut = i + 1;
    if (fin[2] === '0') return;
    let rouges = [...rougesTap(sortie), ...rougesSpec(sortie), ...['failed', 'interrupted'].flatMap((mot) => rubriquePlaywright(sortie.join('\n'), mot))];
    if (!rouges.length) rouges = ['aucun nom de test trouvé ; dernières lignes de l\'étape :', ...sortie.filter((l) => l.trim()).slice(-30).map((l) => `  ${l}`)];
    blocs.push(`  ${resultat.nom} › ${fin[1]} :\n${rouges.map((r) => `    ${r}`).join('\n')}`);
  });
  return blocs;
}

async function principal() {
  const series = definirSeries();
  const tous = series.flatMap((s) => {
    const p = ports(s.rang);
    const liste = [['auth', p.auth], ['firestore', p.firestore], ['websocket Firestore', p.websocket], ['hub', p.hub], ['logging', p.logging]];
    if (s.config.includes('plateforme') && /storage/.test(s.only)) liste.push(['storage', p.storage]);
    if (s.nom.startsWith('e2e')) liste.push(['serveur de test', p.serveur]);
    return liste.map(([n, port]) => [`${n} (série ${s.nom})`, port]);
  });
  const pris = await portsPris(tous);
  if (pris.length) {
    for (const p of pris) console.error(`Port ${p.port} pris (${p.nom}) ; relance avec TESTS_DECALAGE=${d + 1}`);
    process.exit(2);
  }
  // On ne nettoie que les fichiers de CE décalage : une autre session peut utiliser le même dossier avec un autre décalage.
  if (existsSync(DOSSIER)) for (const f of readdirSync(DOSSIER)) if (f.startsWith(`${d}-`)) rmSync(join(DOSSIER, f), { recursive: true, force: true });

  // La copie des fonctions (nécessaire pour charger les tests) est faite une seule fois, avant le départ des séries.
  const prep = spawnSync('npm', ['run', '--silent', 'preparer'], { cwd: TESTS, env, encoding: 'utf8' });
  if (prep.status !== 0) { console.error(prep.stdout, prep.stderr); process.exit(1); }

  console.log(`${RAPIDE ? 'Palier rapide' : SANS_NAVIGATEUR ? 'Palier complet sans navigateur' : MODULE !== null ? `Module « ${MODULE} »` : ARGS_E2E !== null ? 'Navigateur seul' : NUIT ? 'Suite de nuit' : 'Palier complet'} : ${series.length} séries en même temps (TESTS_DECALAGE=${d}).`);
  const debut = Date.now();
  const resultats = await Promise.all(series.map(async (s) => {
    const r = await lancer(s);
    console.log(`${r.ok ? '✔' : '✖'} série ${r.nom} : ${duree(r.duree)}${r.echecs.length ? ` (échec : ${r.echecs.join(', ')})` : ''}`);
    return r;
  }));
  console.log('\nDétail par étape :');
  for (const r of resultats) {
    const somme = r.etapes.reduce((a, e) => a + e.secondes, 0);
    console.log(`  ${r.nom} (${duree(r.duree)}, démarrage des émulateurs ≈ ${Math.max(0, Math.round(r.duree / 1000 - somme))} s) : ${r.etapes.map((e) => `${e.nom} ${e.secondes} s${e.code ? ' ✖' : ''}`).join(', ')}`);
  }
  if (ARGS_E2E === null && MODULE === null) {
    const compte = `Fichiers de test par série : ${SERIES.map((s) => `${s} ${fichiersDeSerie(s).length}`).join(', ')}.`;
    console.log(compte);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${compte}\n`);
  }
  const echecs = resultats.filter((r) => !r.ok);
  for (const r of echecs) {
    console.log(`\n===== Sortie de la série en échec : ${r.nom} (journal complet : ${r.journal}) =====`);
    console.log(r.texte.split('\n').slice(-400).join('\n'));
  }
  // La sortie d'une série verte n'est pas affichée : sans cette liste, les tests passés au 2e essai seraient invisibles.
  const repris = resultats.flatMap((r) => testsRepris(r.texte));
  if (repris.length) console.log(`\n⚠ Passés seulement après reprise (« flaky ») : ${repris.length}\n${repris.map((t) => `  ${t}`).join('\n')}`);
  // En dernier : les 400 lignes ci-dessus ne montrent que la fin de la série, pas forcément l'étape ratée.
  const bilan = echecs.flatMap(bilanEchecs);
  if (bilan.length) console.log(`\n✖ Tests en échec, étape par étape :\n${bilan.join('\n')}`);
  console.log(`\n${echecs.length ? '✖ ÉCHEC' : '✔ Tout est vert'} : ${duree(Date.now() - debut)} au total.`);
  process.exit(echecs.length ? 1 : 0);
}

principal().catch((e) => { console.error(e.message); process.exit(1); });
