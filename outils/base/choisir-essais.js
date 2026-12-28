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
const TOUS_SI = new Set(['.github/workflows/base-essais.yml', 'outils/base/choisir-essais.js', 'outils/base/choisir-tests.js', 'functions/package.json', 'functions/package-lock.json',
  '.github/workflows/tests.yml', '.github/workflows/tests-nuit.yml', 'tests/niveau-de-test.js', 'scripts/preparer-fonctions.js']);
const PARTS_MAX = 8;
const PAR_PART = 5;
// Ces essais rejouent toutes les migrations sur une base remplie et ont chacun leur machine et leur délai.
const LONGS = ANCIENNE_BASE;
// Deux d'entre eux jouent en plus tous les fichiers de tests (45 à 50 minutes sur une machine) : cette liste est répartie sur plusieurs machines
// (« --partie i/n », part-essai.js). Le reste de l'essai est joué par chaque part : aucun contrôle ni fichier n'est sauté.
const DECOUPES = { 'tester-espace-partout.mjs': 4, 'tester-renommage.mjs': 4 };
const DELAIS = { court: { delai: 600, limite: 60 }, long: { delai: 5400, limite: 100 } };   // secondes par essai ; minutes par job
const LIT_LES_TESTS = /readdirSync\(\s*dossierTests\b|readdirSync\([^;\n]*'tests'\)/;

const existe = (rel) => { try { return fs.statSync(path.join(RACINE, rel)).isFile(); } catch { return false; } };
const lireTexte = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');
const listerDossier = (rel, garde) => fs.readdirSync(path.join(RACINE, rel)).filter(garde).sort();

const tousLesEssais = () => listerDossier('outils/base', (f) => /^tester-.*\.mjs$/.test(f));

// functions/partage/ n'est pas dans le dépôt : GitHub le fabrique avant les essais (scripts/preparer-fonctions.js). Pour le choix, un fichier de
// ce dossier est remplacé par sa SOURCE. La table dit exactement ce que le script copie (un test la compare aux fichiers fabriqués).
const COPIES = {
  'achats-adresse-schema.js': 'js/modules/achatsfactures/adresse-schema.js', 'achats-affectation-logique.js': 'js/modules/achatsfactures/affectation-logique.js',
  'achats-affectation-mots.js': 'js/modules/achatsfactures/affectation-mots.js', 'achats-agences.js': 'js/modules/achatsfactures/agences.js',
  'achats-alias-saisie.js': 'js/modules/achatscommun/alias-saisie.js', 'achats-base-supabase.js': 'js/modules/achatscommun/base-supabase.js',
  'achats-calcul-surcout.js': 'js/modules/achatscommun/calcul-surcout.js', 'achats-categories.js': 'js/modules/achatscommun/categories-achats.js',
  'achats-chantiers-logique.js': 'js/modules/achatscommun/chantiers-logique.js', 'achats-favoris.js': 'js/modules/achatscommun/favoris.js',
  'achats-fiche-logique.js': 'js/modules/achatschantiers/fiche-logique.js', 'achats-lettres.js': 'js/modules/achatscommun/lettres.js',
  'achats-contact-lu.js': 'js/modules/achatsfactures/contact-lu.js', 'achats-controles.js': 'js/modules/achatsfactures/controles.js',
  'achats-cout-hausses-mots.js': 'js/modules/achatscommun/cout-hausses-mots.js', 'achats-csv.js': 'js/os/csv.js',
  'achats-decision.js': 'js/modules/achatsfactures/decision.js', 'achats-ecarts.js': 'js/modules/achatscommun/ecarts.js',
  'achats-enjeu-mots.js': 'js/modules/achatscommun/enjeu-mots.js', 'achats-etat-adresse.js': 'js/os/etat-adresse.js', 'achats-etat-ia.js': 'js/modules/achatsfactures/etat-ia.js',
  'achats-formats-prix.js': 'js/modules/achatscommun/formats-prix.js', 'achats-historique-facture.js': 'js/modules/achatsfactures/historique-facture-logique.js',
  'achats-identite.js': 'js/modules/achatscommun/identite-destinataire.js', 'achats-logique.js': 'js/modules/achatsfactures/logique.js',
  'achats-negociations.js': 'js/modules/achatscommun/negociations.js', 'achats-noms-courts.js': 'js/modules/achatscommun/noms-courts.js',
  'achats-pastilles.js': 'js/modules/achatsfactures/pastilles.js', 'achats-rapport-logique.js': 'js/modules/tableauachats/rapport-logique.js',
  'achats-rapport-mots.js': 'js/modules/tableauachats/rapport-mots.js', 'achats-surcout-fournisseurs.js': 'js/modules/achatscommun/surcout-fournisseurs.js',
  'achats-une-page-logique.js': 'js/modules/tableauachats/une-page-logique.js', 'achats-unite-achat.js': 'js/modules/achatscommun/unite-achat.js',
  'achats-upload.js': 'js/modules/achatsfactures/upload.js', 'achats-vues-communes.js': 'js/modules/achatscommun/vues-communes.js', 'chemins.js': 'js/os/chemins.js', 'connexion-moyens.js': 'js/os/connexion-moyens.js',
  'devis-articles.js': 'js/modules/devis/articles.js', 'devis-brouillon.js': 'js/modules/devis/brouillon.js', 'devis-document.js': 'js/modules/devis/document.js',
  'devis-editeur.js': 'js/modules/devis/editeur-logique.js', 'devis-email.js': 'js/modules/devis/email-brouillon.js', 'devis-familles.js': 'js/modules/devis/familles.js',
  'devis-numeros.js': 'js/modules/devis/numeros-lignes.js', 'devis-ouvrages.js': 'js/modules/devis/ouvrages.js', 'devis-vocabulaire.js': 'js/modules/devis/vocabulaire.js',
  'devis.js': 'js/modules/devis/logique.js', 'echeances-regles.js': 'js/modules/echeances/vues-regles.js', 'email-logique.js': 'js/os/email-logique.js', 'fichiers-regles.js': 'js/modules/crm/fichiers-regles.js', 'logique.js': 'js/modules/crm/logique.js',
  'maison-modules.js': 'js/os/maison-modules.js', 'marque.js': 'js/os/marque.js', 'membres.js': 'js/os/membres.js',
  'pieces-refusees.js': 'js/modules/achatscommun/pieces-refusees.js', 'pilotage-formats.js': 'js/modules/pilotage/formats.js', 'projets.js': 'js/modules/projets/logique.js',
  'propositions.js': 'js/modules/automatisations/propositions.js', 'rdv.js': 'js/modules/rdv/logique.js', 'recherche-texte.js': 'js/modules/crm/recherche-texte.js',
  'registre.js': 'js/os/registre.js', 'rs-idees.js': 'js/modules/reseauxsociaux/idees-logique.js', 'rs-inspirations.js': 'js/modules/reseauxsociaux/inspirations-logique.js',
  'rs-logique.js': 'js/modules/reseauxsociaux/logique.js', 'rs-pistes.js': 'js/modules/reseauxsociaux/pistes-logique.js', 'types-base.js': 'js/modules/devisbase/types-base.js',
  'veille-lien.js': 'js/modules/veille/lien.js', 'version.json': 'version.json', 'village-jeu-regles.js': 'js/os/village-jeu-regles.js',
};
// Les dossiers copiés tels quels : préfixe dans functions/partage/ → dossier source.
const DOSSIERS = { 'modules/': 'js/modules/', 'porte/': 'scripts/porte/', 'automatisations/': 'functions-plateforme/src/' };
const SOURCES_A_PLAT = new Set(Object.values(COPIES));
function sources(rel) {
  const nom = rel.slice('functions/partage/'.length);
  const dossier = Object.keys(DOSSIERS).find((d) => nom.startsWith(d));
  const source = dossier ? DOSSIERS[dossier] + nom.slice(dossier.length) : COPIES[nom];
  return source && existe(source) ? [source] : [];
}
// Depuis une source de copie, seuls les imports qui sont EUX AUSSI copiés sont suivis (le reste, l'écran, n'arrive jamais au serveur).
const suivreDepuisCopie = (depuis, cible) => SOURCES_A_PLAT.has(cible) || cible.startsWith('scripts/porte/') || cible.startsWith('functions-plateforme/src/')
  || (depuis.startsWith('js/modules/') && cible.startsWith('js/modules/'));

// Les fichiers du dépôt qu'un essai lit : { fichiers: Set de chemins, texte: tout leur contenu, inconnus: imports qu'on ne sait pas relier }.
function lectures(essai) {
  const depart = `outils/base/${essai}`;
  const fichiers = new Set();
  const file = [depart];
  const textes = [];
  const inconnus = [];
  const deCopie = new Set();   // les sources atteintes par une copie de functions/partage/
  while (file.length) {
    const f = file.pop();
    if (f.startsWith('functions/partage/')) {
      fichiers.add(f);
      const s = sources(f);
      if (!s.length) inconnus.push(f);
      s.forEach((x) => deCopie.add(x));
      file.push(...s);
      continue;
    }
    if (fichiers.has(f) || !existe(f)) continue;
    fichiers.add(f);
    const texte = lireTexte(f);
    textes.push(texte);
    if (!/\.(?:m?js)$/.test(f)) continue;
    // Modules chargés par un chemin relatif (import, import(), require), lus depuis le dossier du fichier.
    const code = texte.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');   // un chemin cité dans un commentaire n'est pas un import
    for (const m of code.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\w*(?:\([^()]*\))?\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const cible = path.posix.join(path.posix.dirname(f), m[1]);
      if (deCopie.has(f) && !cible.startsWith('functions/partage/')) {
        if (!suivreDepuisCopie(f, cible)) continue;
        deCopie.add(cible);
      }
      if (!cible.startsWith('functions/partage/') && !existe(cible)) inconnus.push(`${f} : ${m[1]}`);
      file.push(cible);
    }
    // Dans l'essai lui-même : les chemins écrits depuis la racine, et les noms de fichiers de outils/base.
    if (f !== depart) continue;
    for (const m of texte.matchAll(/['"`]((?:functions|tests|scripts|js)\/[A-Za-z0-9_./-]+\.(?:m?js|json))['"`]/g)) file.push(m[1]);
    for (const m of texte.matchAll(/([A-Za-z0-9_.-]+\.(?:sql|inc))\b/g)) {
      for (const d of ['outils/base', 'outils/base/tests', 'outils/base/scripts', 'outils/base/migrations', 'outils/base/gabarit']) if (existe(`${d}/${m[1]}`)) file.push(`${d}/${m[1]}`);
    }
  }
  return { fichiers, texte: textes.join('\n'), inconnus };
}

// changements : [{ statut: 'A' | 'M' | 'D'..., fichier }] ; rend { essais: [noms], raison }. Fonction sans git ni réseau (testée).
function choisir(changements, { essais = tousLesEssais(), lire = lectures, migrations = null } = {}) {
  const candidats = essais.filter((e) => !DE_NUIT.includes(e));
  const tous = (raison) => ({ essais: candidats, raison: `tous : ${raison}` });
  const lus = new Map(candidats.map((e) => [e, lire(e)]));
  if (changements.some((c) => !c.fichier.endsWith('.md'))) {
    const inconnu = [...lus.values()].flatMap((l) => l.inconnus || [])[0];
    if (inconnu) return { ...tous(`import qu'on ne sait pas relier : ${inconnu}`), inconnu };
  }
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
    // Un essai qui lit TOUT le dossier des tests SQL est concerné par chacun d'eux.
    const unTest = fichier.startsWith('outils/base/tests/');
    for (const [essai, l] of lus) if (l.fichiers.has(fichier) || (unTest && LIT_LES_TESTS.test(l.texte))) choisis.add(essai);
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

// Des parts de taille proche, puis une part par essai long ; chaque essai est dans UNE part exactement, sauf les découpés (une part par morceau).
function repartir(essais) {
  const courts = essais.filter((e) => !LONGS.includes(e));
  const n = Math.min(PARTS_MAX, Math.ceil(courts.length / PAR_PART));
  const parts = Array.from({ length: n }, (_, i) => ({ essais: courts.filter((_e, j) => j % n === i).join(' '), args: '', ...DELAIS.court }));
  for (const e of essais.filter((x) => LONGS.includes(x))) {
    const m = DECOUPES[e] || 1;
    for (let i = 1; i <= m; i += 1) parts.push({ essais: e, args: m > 1 ? `--partie ${i}/${m}` : '', ...DELAIS.long });
  }
  return parts.map((p, i) => ({ partie: `${i + 1}/${parts.length}`, ...p }));
}

// Les fichiers changés depuis un commit. git en panne : l'erreur remonte, le job échoue.
function changementsDepuis(depuis) {
  const { execFileSync } = require('node:child_process');
  return execFileSync('git', ['diff', '--name-status', '--no-renames', depuis, 'HEAD'], { cwd: RACINE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean).map((l) => { const [statut, fichier] = l.split('\t'); return { statut, fichier }; });
}

module.exports = { COPIES, DECOUPES, LONGS, PAR_PART, sources, DE_NUIT, ANCIENNE_BASE, TOUS_SI, PARTS_MAX, tousLesEssais, lectures, choisir, repartir, changementsDepuis };

// Sur GitHub (job « Choix des essais ») : node outils/base/choisir-essais.js [<commit de départ>]. Sans commit : tous (hors DE_NUIT).
if (require.main === module) {
  const depuis = process.argv[2] || '';
  const r = depuis ? choisir(changementsDepuis(depuis)) : { essais: tousLesEssais().filter((e) => !DE_NUIT.includes(e)), raison: 'tous (nuit, à la main ou palier complet)' };
  const titre = `Essais de la base : ${r.essais.length} à jouer (${r.raison})`;
  console.log(`${titre}\n${r.essais.join('\n')}`);
  // Un import non relié fait TOUT jouer : le dire en évidence (avertissement du job et résumé), pour qu'on corrige la table COPIES.
  const alerte = r.inconnu ? `ATTENTION : import non résolu, tous les essais sont joués : ${r.inconnu}` : '';
  if (alerte) console.log(`::warning title=Import non résolu::${alerte}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Essais de la base\n\n${titre}\n${alerte ? `\n**${alerte}**\n` : ''}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `matrice=${JSON.stringify(repartir(r.essais))}\n`);
}
