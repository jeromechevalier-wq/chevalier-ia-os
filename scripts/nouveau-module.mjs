#!/usr/bin/env node
// Le générateur de module (gabarit 2E) : recopie le module témoin sous un nouveau nom et pose ses lignes dans les fichiers communs.
//   node scripts/nouveau-module.mjs <nom> --libelle "<Nom à l'écran>" [--essai] [--numero N]     (dit ce qui serait écrit, n'écrit rien)
//   node scripts/nouveau-module.mjs <nom> --libelle "<Nom à l'écran>" --oui                      (écrit)
// Mode d'emploi : docs/creer-un-module.md. Gardé par tests/gabarit-module.test.js. Aucune dépendance ; aucune base, aucun réseau.
//
// AUCUNE liste de fichiers n'est écrite ici :
//   - les fichiers PROPRES au module sont « tout fichier dont le chemin contient `temoin` » (un fichier ajouté au témoin est pris d'office) ;
//   - les fichiers COMMUNS sont ceux qui portent un repère, en commentaire :   gabarit:debut <zone>  …lignes du témoin…  gabarit:<zone>
// Ce qui ne vaut que pour le module d'exemple est entre `gabarit:verrou-debut` et `gabarit:verrou-fin` : retiré d'un module neuf. Après `gabarit:verrou-sinon`
// (facultatif), les lignes en commentaire prennent sa place, décommentées. Un fichier qui commence par `gabarit:propre` n'est jamais recopié.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TEMOIN = Object.freeze({ id: 'temoin', libelle: 'Fiches témoin' });
const MIGRATIONS = 'outils/base/migrations';
const RESERVES = ['temoin', 'gabarit', 'fiche', 'fiches', 'module', 'commun', 'socle', 'base', 'porte'];

const COMMENTAIRE = '^\\s*(?:\\/\\/|--|<!--)\\s*';
const DEBUT = new RegExp(`${COMMENTAIRE}gabarit:debut ([a-z0-9-]+)`);
const finDe = (zone) => new RegExp(`${COMMENTAIRE}gabarit:${zone}(?![a-z0-9-])`);
const VERROU = new RegExp(`${COMMENTAIRE}gabarit:verrou-(debut|sinon|fin)\\b`);
const PROPRE = new RegExp(`${COMMENTAIRE}gabarit:propre\\b`);

// ———————————————————— les fichiers

const IGNORES = new Set(['node_modules', '.git', 'ateliers', 'captures', 'test-results', 'playwright-report', 'partage']);
/** Les chemins (depuis la racine, avec « / ») : ceux de git dans un dépôt ; sinon (dossier d'essai) tout le dossier. */
export function listerFichiers(racine) {
  if (existsSync(join(racine, '.git'))) {
    const r = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: racine, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`git ls-files : ${r.stderr}`);
    return [...new Set(r.stdout.split('\0').filter((f) => f && existsSync(join(racine, f))))].sort();
  }
  const vus = [];
  const parcourir = (d) => {
    for (const e of readdirSync(join(racine, d), { withFileTypes: true })) {
      const f = d ? `${d}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!IGNORES.has(e.name)) parcourir(f); } else vus.push(f);
    }
  };
  parcourir('');
  return vus.sort();
}
const lire = (racine, f) => readFileSync(join(racine, f), 'utf8');
const TEXTE = /\.(js|mjs|cjs|json|css|sql|inc|md|html)$/;

export const fichiersPropres = (racine, id) => listerFichiers(racine).filter((f) => f.includes(id) && TEXTE.test(f) && !PROPRE.test(lire(racine, f).split('\n', 1)[0]));
export const fichiersCommuns = (racine) => listerFichiers(racine).filter((f) => TEXTE.test(f) && lire(racine, f).split('\n').some((l) => DEBUT.test(l)));

/** Les zones d'un fichier commun : [{ zone, debut, fin }] (numéros des deux lignes de repère). Un repère sans fin, ou une zone en double, arrête tout. */
export function zonesDe(texte, fichier = '?') {
  const lignes = texte.split('\n');
  const zones = [];
  for (let i = 0; i < lignes.length; i += 1) {
    const zone = DEBUT.exec(lignes[i])?.[1];
    if (!zone) continue;
    const fermeture = finDe(zone);
    const fin = lignes.findIndex((l, j) => j > i && fermeture.test(l));
    if (fin < 0) throw new Error(`${fichier} : repère « gabarit:debut ${zone} » sans sa fin « gabarit:${zone} ».`);
    if (zones.some((z) => z.zone === zone)) throw new Error(`${fichier} : la zone « ${zone} » est ouverte deux fois.`);
    zones.push({ zone, debut: i, fin });
    i = fin;
  }
  return zones;
}

// ———————————————————— les noms

const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const minuscule = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/** Toutes les écritures d'un module. Pour le témoin, ce sont ses mots ; pour un autre, elles sont tirées de son libellé, toutes différentes (l'aller-retour est exact). */
export function formes({ id, libelle }) {
  const commun = { id, Id: majuscule(id), ID: id.toUpperCase(), libelle, libelleMin: minuscule(libelle) };
  if (id === TEMOIN.id) return { ...commun, un: 'Fiche témoin', unMin: 'fiche témoin', Mot: 'Témoin', mot: 'témoin', MOT: 'TÉMOIN' };
  return { ...commun, un: `Fiche ${commun.libelleMin}`, unMin: `fiche ${commun.libelleMin}`, Mot: `“${libelle}”`, mot: `“${commun.libelleMin}”`, MOT: `“${libelle.toUpperCase()}”` }; // guillemets à part : le témoin n'en écrit jamais de tels
}

const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Une fonction qui remplace, en UNE passe (le plus long d'abord), toutes les écritures de `de` par celles de `vers`. */
export function renommeur(de, vers) {
  const a = formes(de);
  const b = formes(vers);
  const paires = new Map();
  for (const cle of ['libelle', 'libelleMin', 'un', 'unMin', 'Mot', 'mot', 'MOT', 'id', 'Id', 'ID']) if (!paires.has(a[cle])) paires.set(a[cle], b[cle]);
  const motif = new RegExp([...paires.keys()].sort((x, y) => y.length - x.length).map(echapper).join('|'), 'g');
  return (texte) => texte.replace(motif, (m) => paires.get(m));
}

/** Retire ce qui ne vaut que pour le module d'exemple (blocs « verrou ») et met à sa place les lignes « sinon », décommentées. */
export function sansVerrous(texte, fichier = '?') {
  const sortie = [];
  let etat = 'hors';
  for (const ligne of texte.split('\n')) {
    const repere = VERROU.exec(ligne)?.[1];
    if (repere) {
      const attendu = { debut: ['hors'], sinon: ['debut'], fin: ['debut', 'sinon'] }[repere];
      if (!attendu.includes(etat)) throw new Error(`${fichier} : « gabarit:verrou-${repere} » mal placé.`);
      etat = repere === 'fin' ? 'hors' : repere;
      continue;
    }
    if (etat === 'hors') sortie.push(ligne);
    else if (etat === 'sinon') sortie.push(ligne.replace(/^(\s*)<!-- (.*) -->$/, '$1$2').replace(/^(\s*)(?:\/\/|--) /, '$1'));
  }
  if (etat !== 'hors') throw new Error(`${fichier} : un bloc « gabarit:verrou-debut » n'est pas fermé.`);
  // La mention « module d'exemple » d'une phrase (aide d'un outil, en-tête d'une feuille) ne suit pas non plus.
  return sortie.join('\n').replace(/module d'exemple, /g, '').replace(/ \(module d'exemple\)/g, '');
}

// ———————————————————— ce qui serait écrit

export function prochainNumero(racine) {
  const numeros = readdirSync(join(racine, MIGRATIONS)).map((f) => /^(\d+)_.*\.sql$/.exec(f)?.[1]).filter(Boolean).map(Number);
  return Math.max(0, ...numeros) + 1;
}

/** Les trois fichiers de base du module d'exemple changent de place : sa migration numérotée, son test, son retour arrière. */
function rangerBase(chemin, id, numero) {
  const n = String(numero).padStart(3, '0');
  return {
    [`outils/base/gabarit/${id}.sql`]: `${MIGRATIONS}/${n}_${id}.sql`,
    [`outils/base/gabarit/${id}-test.sql`]: `outils/base/tests/${n}_${id}.sql`,
    [`outils/base/gabarit/${id}-revenir.sql`]: `outils/base/scripts/${n}-revenir.sql`,
  }[chemin] ?? chemin;
}

/**
 * Calcule, sans rien écrire, tout ce qu'un module neuf demande : `{ fichiers: [{ chemin, contenu }], communs: [{ chemin, contenu, zones }] }`.
 * `essaiExact` (tests seulement) : pur changement de nom, les verrous restent, les fichiers ne changent pas de place et les blocs des fichiers communs sont
 * REMPLACÉS dans `cible` au lieu d'être ajoutés à la suite de ceux du témoin.
 */
export function preparer({ source = RACINE, cible = source, de = TEMOIN, vers, numero = null, essaiExact = false }) {
  const renommer = renommeur(de, vers);
  const adapter = (texte, fichier) => renommer(essaiExact ? texte : sansVerrous(texte, fichier));
  const n = numero ?? (essaiExact ? 0 : prochainNumero(cible));
  const fichiers = fichiersPropres(source, de.id).map((f) => ({
    chemin: essaiExact ? renommer(f) : renommer(rangerBase(f, de.id, n)),
    contenu: adapter(lire(source, f), f),
  }));
  const communs = fichiersCommuns(source).filter((f) => !f.includes(de.id)).map((f) => {
    const modele = lire(source, f).split('\n');
    const lignes = lire(cible, f).split('\n');
    const zones = zonesDe(modele.join('\n'), f);
    // De la fin vers le début : les numéros des zones du dessus ne bougent pas.
    for (const { zone, debut, fin } of [...zones].reverse()) {
      const bloc = adapter(modele.slice(debut + 1, fin).join('\n'), `${f} (${zone})`);
      const ici = zonesDe(lignes.join('\n'), f).find((z) => z.zone === zone);
      if (!ici) throw new Error(`${f} : zone « ${zone} » absente du fichier à écrire.`);
      if (essaiExact) lignes.splice(ici.debut + 1, ici.fin - ici.debut - 1, ...bloc.split('\n'));
      else lignes.splice(ici.fin + 1, 0, ...bloc.split('\n'));
    }
    return { chemin: f, contenu: lignes.join('\n'), zones: zones.map((z) => z.zone) };
  });
  return { fichiers, communs };
}

export function ecrire({ fichiers, communs }, cible) {
  for (const { chemin, contenu } of [...fichiers, ...communs]) {
    mkdirSync(dirname(join(cible, chemin)), { recursive: true });
    writeFileSync(join(cible, chemin), contenu);
  }
}

// ———————————————————— le nom demandé

/** La raison du refus, ou null. */
export async function refusDuNom(racine, id, libelle) {
  if (!/^[a-z]{3,16}$/.test(id ?? '')) return 'Le nom fait 3 à 16 lettres minuscules, sans accent, sans chiffre ni tiret.';
  if (RESERVES.includes(id) || id.includes(TEMOIN.id)) return `Le nom « ${id} » est réservé.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ’-]{1,39}$/u.test(libelle ?? '')) return 'Donne le nom à l’écran avec --libelle "…" : 2 à 40 caractères (lettres, chiffres, espaces, tirets, apostrophe ’).';
  const { MODULES_DECLARES } = await import(`${pathToFileURL(join(racine, 'js/os/registre.js')).href}?v=${Date.now()}`);
  if (MODULES_DECLARES.some((m) => m.id === id || m.prefixe === id)) return `Le module « ${id} » existe déjà.`;
  if (MODULES_DECLARES.some((m) => m.nom.toLowerCase() === libelle.toLowerCase())) return `Un module s'appelle déjà « ${libelle} ».`;
  const pris = listerFichiers(racine).find((f) => f.startsWith(`js/modules/${id}/`) || new RegExp(`(^|/)(\\d+_)?${id}([.-]|$)`).test(f));
  if (pris) return `Le nom « ${id} » est déjà pris par le fichier ${pris}.`;
  const table = new RegExp(`(create|alter) (table|view)[^;(]*\\b(public\\.)?${id}_`, 'i');
  const migration = readdirSync(join(racine, MIGRATIONS)).find((f) => f.endsWith('.sql') && table.test(lire(racine, `${MIGRATIONS}/${f}`)));
  if (migration) return `La base a déjà des tables « ${id}_… » (${migration}).`;
  return null;
}

// ———————————————————— la commande

export const A_LA_MAIN = [
  'le rangement dans le menu (js/os/registre.js : un choix d’apparence, à faire valider) ;',
  'les textes à l’écran (accords, mots « fiche », « nom », « date », « montant ») et les champs de la table ;',
  'le numéro de la migration : vérifier qu’aucune PR ouverte ne l’a pris ;',
  'des données sensibles : ajouter une règle de sécurité RESTRICTIVE dans la migration et la déclarer dans outils/base/tests/01_structure.sql ;',
  'les droits particuliers, les tests à listes que « Tests » signale, et la page d’aide.',
];

export async function lancer(args, { racine = RACINE, dire = console.log } = {}) {
  const drapeaux = new Set(['--oui', '--essai']);
  const valeurs = { '--libelle': null, '--numero': null };
  const noms = [];
  for (let i = 0; i < args.length; i += 1) {
    if (drapeaux.has(args[i])) continue;
    if (Object.hasOwn(valeurs, args[i])) { valeurs[args[i]] = args[i + 1] ?? null; i += 1; } else if (args[i].startsWith('-')) { dire(`Option inconnue : ${args[i]}`); return 2; } else noms.push(args[i]);
  }
  const oui = args.includes('--oui');
  if (noms.length !== 1 || (oui && args.includes('--essai'))) { dire('Usage : node scripts/nouveau-module.mjs <nom> --libelle "<Nom à l’écran>" [--essai | --oui] [--numero N]'); return 2; }
  const [id] = noms;
  const libelle = valeurs['--libelle'];
  const refus = await refusDuNom(racine, id, libelle);
  if (refus) { dire(`Refusé : ${refus}`); return 1; }
  const numero = valeurs['--numero'] === null ? null : Number(valeurs['--numero']);
  if (numero !== null && (!Number.isInteger(numero) || numero < prochainNumero(racine))) { dire(`Refusé : --numero doit être un entier d'au moins ${prochainNumero(racine)}.`); return 1; }
  const plan = preparer({ source: racine, vers: { id, libelle }, numero });
  const existant = plan.fichiers.find((f) => existsSync(join(racine, f.chemin)));
  if (existant) { dire(`Refusé : ${existant.chemin} existe déjà (rien n'est jamais écrasé).`); return 1; }
  dire(oui ? `Module « ${libelle} » (${id}) créé.` : `ESSAI : rien n'est écrit. Voici ce que ferait --oui pour « ${libelle} » (${id}).`);
  dire(`\n${plan.fichiers.length} fichiers neufs :`);
  for (const f of plan.fichiers) dire(`  ${f.chemin}`);
  dire(`\nLignes posées dans ${plan.communs.length} fichiers communs :`);
  for (const f of plan.communs) dire(`  ${f.chemin} (${f.zones.join(', ')})`);
  if (oui) {
    ecrire(plan, racine);
    // Les listes de préchargement sont générées : on les refait.
    if (existsSync(join(racine, 'scripts/prechargement.js'))) {
      const r = spawnSync(process.execPath, ['scripts/prechargement.js'], { cwd: racine, encoding: 'utf8' });
      if (r.status !== 0) { dire(`Préchargement à refaire à la main (cd tests && npm run precharger) : ${r.stderr}`); return 1; }
      dire('  index.html et js/os/prechargement-liste.js (régénérés)');
    }
  }
  dire('\nIl naît éteint partout (réservé, sur réglage). Reste à faire à la main :');
  for (const l of A_LA_MAIN) dire(`  - ${l}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await lancer(process.argv.slice(2));
