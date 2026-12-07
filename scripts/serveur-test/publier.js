// Publie le SERVEUR DE TEST à la main, depuis un poste connecté à Google (firebase login) et à GitHub (gh). Décision du 07/12/2026 : aucun compte de publication automatique.
//
//   node scripts/serveur-test/publier.js <projet> [commit] [--a-blanc]
//
// Publie le dernier commit de main (ou le commit donné, présent dans main) depuis une copie neuve et temporaire du dépôt : rien du dossier courant ne part,
// et ni connexion-base.json ni .env ne restent derrière. Seules cibles : le site de test et la porte de test, jamais « --force ».
// La clé publique et le nom d'espace sont repris du site de test déjà en ligne (sinon variables CLE_PUBLIQUE_TEST et ESPACE_BADGE).
// Après une publication réussie, le commit est marqué sur GitHub : la production n'accepte qu'un commit marqué. « --a-blanc » : contrôles seuls, rien n'est publié.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RACINE, FICHIER_CONFIG_TEST, CIBLE_HOSTING_TEST, CONTEXTE_PREUVE, problemesConfigTest, problemesCible, problemesProjet, preparerPublication, valeurOnly } from '../serveur-test-verrou.js';

const OUTIL = 'firebase-tools@15.32.0';

function executerVraiment(commande, args, { cwd, capture = false } = {}) {
  return execFileSync(commande, args, { cwd, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
}

async function lireSiteVraiment(projet) {
  const r = await fetch(`https://${projet}-test.web.app/connexion-base.json`);
  if (!r.ok) throw new Error('connexion du site de test illisible : donner CLE_PUBLIQUE_TEST et ESPACE_BADGE');
  return r.json();
}

const refuser = (problemes) => { if (problemes.length) throw new Error(`Rien n'est publié :\n - ${problemes.join('\n - ')}`); };

export async function publier({ projet, commit, aBlanc = false, env = process.env, racine = RACINE, executer = executerVraiment, lireSite = lireSiteVraiment, dire = console.log } = {}) {
  refuser([...problemesProjet(projet, racine), ...problemesCible(valeurOnly())]);
  const git = (...a) => executer('git', a, { cwd: racine, capture: true }).trim();
  git('fetch', '--quiet', 'origin', 'main');
  const sha = git('rev-parse', '--verify', `${commit || 'origin/main'}^{commit}`);
  try { git('merge-base', '--is-ancestor', sha, 'origin/main'); } catch { refuser(['ce commit n\'est pas dans main']); }
  // Les verrous appliqués sont ceux de CE dossier : ils doivent être ceux du commit publié.
  try { git('diff', '--quiet', sha, '--', 'scripts/serveur-test-verrou.js', 'scripts/serveur-test/publier.js'); } catch { refuser(['le verrou ou publier.js de ce dossier diffèrent du commit publié : mettre le dossier à jour (git pull sur main)']); }

  let { CLE_PUBLIQUE_TEST, ESPACE_BADGE } = env;
  if (!CLE_PUBLIQUE_TEST || !ESPACE_BADGE) {
    const publie = await lireSite(projet);
    CLE_PUBLIQUE_TEST ||= publie.clePublique;
    ESPACE_BADGE ||= publie.espace;
  }

  const temporaire = mkdtempSync(join(tmpdir(), 'publication-test-'));
  const copie = join(temporaire, 'depot');
  try {
    git('worktree', 'add', '--detach', '--quiet', copie, sha);
    const site = `${projet}-test`;
    refuser(problemesConfigTest(JSON.parse(readFileSync(join(copie, FICHIER_CONFIG_TEST), 'utf8')), { siteTest: site }));
    preparerPublication({ PROJET_FIREBASE: projet, SITE_TEST: site, CLE_PUBLIQUE_TEST, ESPACE_BADGE }, copie);
    if (aBlanc) { dire(`À blanc : commit ${sha} prêt, cibles « ${valeurOnly()} ». Rien n'a été publié.`); return { sha, publie: false }; }
    executer('npm', ['ci', '--prefix', 'functions'], { cwd: copie });
    executer('npx', ['--yes', OUTIL, 'target:apply', 'hosting', CIBLE_HOSTING_TEST, site, '--project', projet], { cwd: copie });
    // Jamais « --force » : si l'outil voulait supprimer quelque chose, la publication échoue.
    executer('npx', ['--yes', OUTIL, 'deploy', '--only', valeurOnly(), '--config', FICHIER_CONFIG_TEST, '--project', projet, '--non-interactive'], { cwd: copie });
  } finally {
    try { git('worktree', 'remove', '--force', copie); } catch { /* copie jamais créée */ }
    rmSync(temporaire, { recursive: true, force: true });
  }
  try {
    executer('gh', ['api', '--silent', '-X', 'POST', `repos/{owner}/{repo}/statuses/${sha}`, '-f', 'state=success', '-f', `context=${CONTEXTE_PREUVE}`, '-f', 'description=Publié par publier.js'], { cwd: racine });
  } catch {
    throw new Error(`Le serveur de test EST publié (${sha}), mais le commit n'a pas pu être marqué sur GitHub : la production le refusera. Vérifier « gh auth status » et relancer.`);
  }
  dire(`Serveur de test publié : commit ${sha}, marqué « ${CONTEXTE_PREUVE} ».`);
  return { sha, publie: true };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [projet, commit] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!projet) { console.error('Usage : node scripts/serveur-test/publier.js <projet> [commit] [--a-blanc]'); process.exit(2); }
  publier({ projet, commit, aBlanc: process.argv.includes('--a-blanc') }).catch((e) => { console.error(e.message); process.exit(1); });
}
