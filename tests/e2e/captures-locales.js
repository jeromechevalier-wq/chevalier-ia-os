// Sur un poste, les parcours réécrivent des captures SUIVIES par git (tests/e2e/captures/) : la copie de travail reste « modifiée » et ne se retire plus.
// En fin de série, chaque capture suivie réécrite pendant la série est rangée dans tests/captures-locales/ (ignoré par git), puis remise comme dans git.
// Pour mettre à jour les captures du dépôt exprès : CAPTURES_SUIVIES=1. Sur GitHub (CI), rien ne change.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = fileURLToPath(new URL('..', import.meta.url));

/** Rend la fonction de fin de série, ou rien quand les captures doivent rester en place. `racine` et `env` ne servent qu'aux essais. */
export function preparerCaptures({ racine = TESTS, env = process.env } = {}) {
  if (env.CI || env.CAPTURES_SUIVIES) return undefined;
  const debut = Date.now() - 1000; // marge : la date d'un fichier est parfois arrondie vers le bas
  const git = (...args) => execFileSync('git', args, { cwd: racine, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return () => {
    try {
      // Seulement les fichiers réécrits depuis le début : une capture modifiée avant et non rejouée n'est pas touchée.
      const reecrites = git('diff', '--name-only', '-z', '--relative', '--diff-filter=M', '--', 'e2e/captures').split('\0')
        .filter((f) => f && statSync(join(racine, f)).mtimeMs >= debut);
      if (!reecrites.length) return;
      for (const f of reecrites) {
        const copie = join(racine, 'captures-locales', f);
        mkdirSync(dirname(copie), { recursive: true });
        copyFileSync(join(racine, f), copie);
      }
      for (let i = 0; i < reecrites.length; i += 200) git('checkout', '--', ...reecrites.slice(i, i + 200)); // par paquets : ligne de commande bornée
      console.log(`\n${reecrites.length} capture(s) suivie(s) par git : la nouvelle version est dans tests/captures-locales/ (CAPTURES_SUIVIES=1 pour mettre le dépôt à jour).`);
    } catch (e) {
      // Un rangement raté ne fait jamais échouer les tests : les captures restent simplement modifiées.
      console.warn(`\nCaptures non rangées : ${e.message}`);
    }
  };
}

export default () => preparerCaptures();
