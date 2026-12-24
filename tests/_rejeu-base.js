// Le texte d'un test SQL de la base, « \i :toutes_migrations » DÉPLIÉ comme psql le jouera (T61) : une ligne « \ir ../migrations/<fichier> » par migration,
// tirées du même script que celui que tester.js écrit (outils/base/liste-migrations.js). Sert aux contrôles « la migration X est rejouée par 51 et 56 ».
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { scriptDuRejeu } = createRequire(import.meta.url)('../outils/base/liste-migrations.js');
const FICHIERS = readdirSync(new URL('../outils/base/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
const LIGNES = scriptDuRejeu(FICHIERS.map((f) => `../migrations/${f}`)).replace(/^\\i '(.*)'$/gm, '\\ir $1').trimEnd();

export const deplierRejeu = (texte) => texte.replace(/^\\i :toutes_migrations$/gm, () => LIGNES);
