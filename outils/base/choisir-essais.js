// Choisit les essais outils/base/tester*.mjs que GitHub joue (.github/workflows/base-essais.yml) et les répartit sur plusieurs machines.
// Sur une PR : seulement les essais que la modification concerne ; la nuit et à la main : tous. tester-installer.mjs (long) : la nuit seulement, à part.
//
// Ce qu'un essai « lit » est calculé depuis son propre texte : les modules qu'il charge (et ceux qu'ils chargent, de proche en proche) et les
// fichiers .sql / .inc de outils/base qu'il nomme. Rien à tenir à jour à la main.
// Règle : DANS LE DOUTE, TOUS (choix illisible, fichier retiré ou déplacé, migration existante modifiée, outil du choix, versions des paquets).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { lireMigrations, objetsTouches, fermeture } = require('./choisir-tests.js');

const RACINE = path.join(__dirname, '..', '..');
// Long (environ une heure sur le Mac) : une fois par nuit (tests-nuit.yml), jamais sur une PR.
const DE_NUIT = ['tester-installer.mjs'];
// Ils repartent d'une ANCIENNE base et rejouent toutes les migrations d'aujourd'hui : toute migration les concerne.
const ANCIENNE_BASE = ['tester-espace-partout.mjs', 'tester-renommage.mjs', 'tester-tresorerie-rejeu.mjs'];
// Ce qui change la façon de jouer ou de choisir les essais.
const TOUS_SI = new Set(['.github/workflows/base-essais.yml', 'outils/base/choisir-essais.js', 'outils/base/choisir-tests.js', 'functions/package.json', 'functions/package-lock.json']);
const PARTS_MAX = 5;
const PAR_PART = 5;

const existe = (rel) => { try { return fs.statSync(path.join(RACINE, rel)).isFile(); } catch { return false; } };
const lireTexte = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');
const listerDossier = (rel, garde) => fs.readdirSync(path.join(RACINE, rel)).filter(garde).sort();

const tousLesEssais = () => listerDossier('outils/base', (f) => /^tester-.*\.mjs$/.test(f));

// Les fichiers du dépôt qu'un essai lit : { fichiers: Set de chemins, texte: tout leur contenu }.
function lectures(essai) {
  const depart = `outils/base/${essai}`;
  const fichiers = new Set();
  const file = [depart];
  const textes = [];
  while (file.length) {
    const f = file.pop();
    if (fichiers.has(f) || !existe(f)) continue;
    fichiers.add(f);
    const texte = lireTexte(f);
    textes.push(texte);
    if (!/\.(?:m?js)$/.test(f)) continue;
    // Modules chargés par un chemin relatif (import, import(), require), lus depuis le dossier du fichier.
    for (const m of texte.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\w*(?:\([^()]*\))?\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) file.push(path.posix.join(path.posix.dirname(f), m[1]));
    // Dans l'essai lui-même : les chemins écrits depuis la racine, et les noms de fichiers de outils/base.
    if (f !== depart) continue;
    for (const m of texte.matchAll(/['"`]((?:functions|tests|scripts|js)\/[A-Za-z0-9_./-]+\.(?:m?js|json))['"`]/g)) file.push(m[1]);
    for (const m of texte.matchAll(/([A-Za-z0-9_.-]+\.(?:sql|inc))\b/g)) {
      for (const d of ['outils/base', 'outils/base/tests', 'outils/base/scripts', 'outils/base/migrations']) if (existe(`${d}/${m[1]}`)) file.push(`${d}/${m[1]}`);
    }
  }
  return { fichiers, texte: textes.join('\n') };
}

// changements : [{ statut: 'A' | 'M' | 'D'..., fichier }] ; rend { essais: [noms], raison }. Fonction sans git ni réseau (testée).
function choisir(changements, { essais = tousLesEssais(), lire = lectures, migrations = null } = {}) {
  const candidats = essais.filter((e) => !DE_NUIT.includes(e));
  const tous = (raison) => ({ essais: candidats, raison: `tous : ${raison}` });
  const lus = new Map(candidats.map((e) => [e, lire(e)]));
  const choisis = new Set();
  const nouvelles = [];
  for (const { statut, fichier } of changements) {
    if (TOUS_SI.has(fichier)) return tous(`outil commun modifié : ${fichier}`);
    if (fichier.endsWith('.md')) continue;
    if (statut !== 'A' && statut !== 'M') {
      if (/^(?:outils\/base|functions\/src)\//.test(fichier) || /^tests\/_/.test(fichier)) return tous(`fichier retiré ou déplacé : ${fichier}`);
      continue;
    }
    const m = /^outils\/base\/migrations\/([^/]+\.sql)$/.exec(fichier);
    if (m) {
      if (statut !== 'A') return tous(`migration existante modifiée : ${m[1]}`);
      nouvelles.push(m[1]);
    }
    for (const [essai, l] of lus) if (l.fichiers.has(fichier)) choisis.add(essai);
  }
  if (nouvelles.length) {
    const lu = lireMigrations(migrations || listerDossier('outils/base/migrations', (f) => f.endsWith('.sql')).map((nom) => ({ nom, sql: lireTexte(`outils/base/migrations/${nom}`) })));
    const touches = new Set();
    for (const nom of nouvelles) {
      const mig = lu.lues.find((x) => x.nom === nom);
      const t = mig && objetsTouches(mig.instr, lu.objets);
      if (!t || t.size === 0) return tous(`migration dont on ne sait pas lire les objets : ${nom}`);
      for (const o of t) touches.add(o);
    }
    const concernes = [...fermeture(touches, lu)];
    for (const [essai, l] of lus) {
      const mots = new Set(l.texte.toLowerCase().match(/[a-z_][a-z0-9_]*/g));
      if (ANCIENNE_BASE.includes(essai) || concernes.some((o) => mots.has(o))) choisis.add(essai);
    }
  }
  return { essais: candidats.filter((e) => choisis.has(e)), raison: `${choisis.size} essai(s) concerné(s) sur ${candidats.length}` };
}

// Des parts de taille proche ; chaque essai est dans UNE part exactement.
function repartir(essais) {
  const n = Math.min(PARTS_MAX, Math.ceil(essais.length / PAR_PART));
  return Array.from({ length: n }, (_, i) => ({ partie: `${i + 1}/${n}`, essais: essais.filter((_e, j) => j % n === i).join(' ') }));
}

// Les fichiers changés depuis un commit. git en panne : l'erreur remonte, le job échoue.
function changementsDepuis(depuis) {
  const { execFileSync } = require('node:child_process');
  return execFileSync('git', ['diff', '--name-status', '--no-renames', depuis, 'HEAD'], { cwd: RACINE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean).map((l) => { const [statut, fichier] = l.split('\t'); return { statut, fichier }; });
}

module.exports = { DE_NUIT, ANCIENNE_BASE, TOUS_SI, PARTS_MAX, tousLesEssais, lectures, choisir, repartir, changementsDepuis };

// Sur GitHub (job « Choix des essais ») : node outils/base/choisir-essais.js [<commit de départ>]. Sans commit : tous (hors DE_NUIT).
if (require.main === module) {
  const depuis = process.argv[2] || '';
  const r = depuis ? choisir(changementsDepuis(depuis)) : { essais: tousLesEssais().filter((e) => !DE_NUIT.includes(e)), raison: 'tous (nuit, à la main ou palier complet)' };
  const titre = `Essais de la base : ${r.essais.length} à jouer (${r.raison})`;
  console.log(`${titre}\n${r.essais.join('\n')}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Essais de la base\n\n${titre}\n`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `matrice=${JSON.stringify(repartir(r.essais))}\n`);
}
