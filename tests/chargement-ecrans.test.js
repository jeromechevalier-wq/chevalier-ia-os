// Étape 4B du temps de chargement (05/12/2026) : chaque module a un index.js LÉGER (chargé à l'ouverture de la session) et un ecrans.js (chargé à l'ouverture d'un écran).
// Contrôle sans navigateur, sur les imports statiques (même calcul que scripts/prechargement.js) : un index.js qui se remet à importer un écran fait échouer ce test.
// Le nombre de fichiers réellement demandés avant l'accueil est mesuré dans le navigateur par tests/e2e/chargement-accueil.spec.js (critère C1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { noyau, RACINE } from '../scripts/prechargement.js';
import { MODULES_DECLARES } from '../js/os/registre.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
// Dossier du code de chaque module déclaré : lu dans js/os/modules.js (table MONTAGES), la seule liste du code des modules.
const DOSSIERS = Object.fromEntries([...lire('js/os/modules.js').matchAll(/^\s*([a-z]+): \(\) => import\('\.\.\/modules\/([a-z]+)\/index\.js'\)/gm)].map((m) => [m[1], m[2]]));
const NOYAU = new Set(noyau());
// Plafond = valeur comptée le 05/12/2026 (noyau 87 + index.js légers de tous les modules de la racine : 180 fichiers ; 410 avant l'étape 4B) + une marge de 12 fichiers.
// Un chantier qui ajoute des fichiers au démarrage le dit dans sa PR avant de relever ce plafond.
const PLAFOND_DEMARRAGE = 201; // 201 : + 1 : js/os/menu-modules.js (la colonne des modules, 23/12/2026) ; avant, 200 : - 1 : js/os/portail-introuvable.js (portail débranché) est chargé à la demande (23/12/2026) ; avant, 201 : + 1 : js/modules/crm/recherche-texte.js (la comparaison commune des recherches, sortie de crm/logique.js, 22/12/2026) ; avant, 200 : C2 (15/12/2026) : js/os/unites-libelles.js remplace achatscommun/unite-achat.js au démarrage (0 fichier de plus) ; 200 : + 3 : js/os/connexion-moyens.js, connexion-logique.js et connexion-ecrans.js (se connecter sans compte Google, 11/12/2026) ; avant, 197 : + 1 : js/os/periodes.js (menu des périodes des filtres « Du / Au », 08/12/2026) ; avant, 196 : + 1 achatscommun/unite-achat.js (08/12/2026, un prix dit son unité) ; avant, 195 : 192 avant la solution 1 de docs/etude-lenteur-affichage.md (07/12/2026) : + 3 petits fichiers du noyau (js/os/reperes.js, prechargement-modules.js, prechargement-liste.js)

test('4B.0 la page Réglages n’est plus dans le noyau : js/main.js et js/os/espace-modules.js passent par js/os/reglages-differe.js', () => {
  assert.ok(!NOYAU.has('js/os/reglages.js'), 'js/os/reglages.js est chargé à l’ouverture de #/reglages, pas au démarrage');
  for (const f of ['js/main.js', 'js/os/espace-modules.js']) {
    assert.match(lire(f), /import \{ monterReglages \} from '\.\/(os\/)?reglages-differe\.js';/, f);
    assert.doesNotMatch(lire(f), /from '\.\/(os\/)?reglages\.js'/, `${f} n'importe plus reglages.js statiquement`);
  }
  assert.match(lire('js/os/reglages-differe.js'), /import\('\.\/reglages\.js'\)/);
});

test('4B.5 (relecture, point 9) page Réglages : une section qui plante pendant le montage différé donne le message d’échec, comme un fichier absent', () => {
  const r = lire('js/os/reglages.js');
  assert.match(r, /try \{ poser\(\); \} catch \(e\) \{[^\n]*\n\s*console\.error\([^\n]*\n\s*remplir\(contenu, blocEchecEcran\(\)\);/);
  assert.match(r, /if \(!etat\.vivant\) return;\n\s*try \{ poser\(\); \}/, 'jamais après avoir quitté la page');
});

test('4B.1 chaque module déclaré a son index.js (monté par la coque) et son ecrans.js (chargé à la demande)', () => {
  assert.deepEqual(Object.keys(DOSSIERS).sort(), MODULES_DECLARES.map((m) => m.id).sort(), 'js/os/modules.js monte exactement les modules déclarés');
  for (const dossier of Object.values(DOSSIERS)) {
    assert.ok(existsSync(join(RACINE, `js/modules/${dossier}/index.js`)), `${dossier}/index.js`);
    assert.ok(existsSync(join(RACINE, `js/modules/${dossier}/ecrans.js`)), `${dossier}/ecrans.js`);
  }
});

test('4B.2 index.js branche ses écrans par creerEcransDifferes et un import() ; ecrans.js exporte afficher et arreterEcrans', () => {
  for (const dossier of Object.values(DOSSIERS)) {
    const index = lire(`js/modules/${dossier}/index.js`);
    assert.match(index, /const E = creerEcransDifferes\(\(\) => import\('\.\/ecrans\.js'\)\);/, `${dossier}/index.js : écrans chargés à la demande`);
    assert.match(index, /^export const afficher = E\.afficher;$/m, `${dossier}/index.js : afficher vient des écrans différés`);
    assert.match(index, /E\.charges\(\)\?\.arreterEcrans\(\)/, `${dossier}/index.js : arreter() arrête l'écran monté`);
    const ecrans = lire(`js/modules/${dossier}/ecrans.js`);
    assert.match(ecrans, /^export function afficher\(/m, `${dossier}/ecrans.js : afficher`);
    assert.match(ecrans, /^export function arreterEcrans\(/m, `${dossier}/ecrans.js : arreterEcrans`);
    // Un module qui a des réglages les rend depuis ecrans.js ; l'index.js les expose alors avec preparerReglages (attendu par js/os/reglages.js).
    const expose = /^export const reglages = E\.reglages;$/m.test(index);
    assert.equal(/^export function reglages\(/m.test(ecrans), expose, `${dossier} : reglages dans ecrans.js <=> exposé par index.js`);
    assert.equal(/^export const preparerReglages = E\.preparerReglages;/m.test(index), expose, `${dossier} : reglages et preparerReglages vont ensemble`);
  }
});

test('4B.3 aucun index.js n’importe statiquement un fichier d’écrans (ni le sien ni celui d’un autre module), et le noyau non plus', () => {
  const ecrans = Object.values(DOSSIERS).map((d) => `js/modules/${d}/ecrans.js`);
  assert.deepEqual(ecrans.filter((f) => NOYAU.has(f)), [], 'le noyau (js/main.js) ne tire aucun ecrans.js');
  for (const dossier of Object.values(DOSSIERS)) {
    const fermeture = noyau({ entree: `js/modules/${dossier}/index.js` });
    assert.deepEqual(fermeture.filter((f) => ecrans.includes(f)), [], `${dossier}/index.js ne tire aucun ecrans.js`);
    // Fichiers d'écran du module lui-même (noms d'usage) : jamais dans la fermeture de son index.js.
    const interdits = fermeture.filter((f) => f.startsWith(`js/modules/${dossier}/`) && /\/(ecran|ecran-[a-z-]+|[a-z-]+-ecran|fiche|fiche-[a-z-]+|reglages|export|examiner|appli)\.js$/.test(f));
    assert.deepEqual(interdits, [], `${dossier}/index.js tire des fichiers d'écran`);
  }
});

test(`4B.4 C1 fichiers chargés au démarrage (noyau + index.js de tous les modules de la racine) : au plus ${PLAFOND_DEMARRAGE} (410 avant l’étape 4B)`, () => {
  const demarrage = new Set(NOYAU);
  for (const m of MODULES_DECLARES.filter((d) => !d.surReglage)) for (const f of noyau({ entree: `js/modules/${DOSSIERS[m.id]}/index.js` })) demarrage.add(f);
  assert.ok(demarrage.size <= PLAFOND_DEMARRAGE, `${demarrage.size} fichiers au démarrage, plafond ${PLAFOND_DEMARRAGE}`);
  assert.ok(demarrage.size > NOYAU.size, 'le noyau puis les modules');
});
