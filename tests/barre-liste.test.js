// Barre commune des écrans de liste (règle de Jérôme, 05/11/2026) : les écrans de liste n'écrivent pas leur champ de recherche à la main.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');

const ECRANS = [
  'js/modules/reseauxsociaux/relations-ecran.js',
  'js/modules/devis/liste-ecran.js', 'js/modules/crm/affaires.js', 'js/modules/projets/projets.js',
  'js/modules/devis/relances-ecran.js', 'js/modules/devis/bordereau.js', 'js/modules/devis/vocabulaire-ecran.js',
  // PR 2 (05/11/2026)
  'js/modules/crm/personnes.js', 'js/modules/crm/organisations.js', 'js/os/journal.js', 'js/modules/veille/ecran.js',
  'js/modules/automatisations/ecran.js', 'js/modules/automatisations/a-valider.js', 'js/modules/tableaudebord/ecran.js', 'js/modules/projets/modeles.js',
  // Réseaux sociaux (11/11/2026) : écran Posts (vues Kanban | Statistiques)
  'js/modules/reseauxsociaux/posts-ecran.js',
  // Rendez-vous (14/11/2026) : liste Kanban | Liste | Archives
  'js/modules/rdv/liste.js',
  // Achats (PR 5, 25/11/2026) : liste des fournisseurs (barre commune, sans boutons de vue)
  'js/modules/achatsfournisseurs/ecran.js',
  // Devis 0.2.0 (PR 3a, 28/11/2026) : Catalogue lu dans la base, vues Liste | Archives
  'js/modules/devisbase/ecran.js',
  // Trésorerie, Échéancier (PR C, 16/12/2026) : barre commune, titre « <vue> ▾ », sans boutons de vue
  'js/modules/tresorerie/ecran-tableau.js',
];

test('les écrans de liste n\'écrivent pas leur recherche à la main (type search)', () => {
  for (const chemin of ECRANS) {
    assert.doesNotMatch(lire(chemin), /type:\s*['"]search['"]/,
      `${chemin} pose un champ de recherche à la main. Règle (docs/consignes-ui.md, « Écrans de liste ») : la recherche avec sa loupe vient de js/modules/crm/barre-liste.js (barreListe / champRecherche).`);
  }
});

test('les écrans de liste ne reconstruisent pas les boutons de vue à la main', () => {
  for (const chemin of ECRANS) {
    assert.doesNotMatch(lire(chemin), /class:\s*[`'"]bascule-vue/,
      `${chemin} fabrique ses boutons de vue. Règle : utiliser basculeVues de js/modules/crm/barre-liste.js (« Archives » y est un bouton de vue, jamais mémorisé).`);
  }
});

test('le composant commun garde la loupe et la structure attendue par le CSS', () => {
  const src = lire('js/modules/crm/barre-liste.js');
  assert.match(src, /champ-avec-icone/);
  assert.match(src, /barre-filtres-ligne/);
  assert.match(src, /bascule-vues/);
});

test('chacun des écrans de liste importe le composant commun', () => {
  for (const chemin of ECRANS) {
    assert.match(lire(chemin), /from '(\.\/|\.\.\/crm\/|\.\.\/modules\/crm\/)barre-liste\.js'|from '\.\/barre-liste\.js'/,
      `${chemin} n'importe plus js/modules/crm/barre-liste.js : un écran de liste utilise la barre commune (docs/consignes-ui.md).`);
  }
});

test('les boutons de vue disent « Kanban | Liste » (jamais « Tableau ») et les boutons jaunes « + Module » (jamais « + Nouveau … »)', () => {
  const regle = 'Règle (docs/consignes-ui.md, « Écrans de liste : une seule barre ») : boutons de vue Kanban | Liste | Archives, bouton jaune « + <module au singulier> ».';
  for (const chemin of ECRANS) {
    const src = lire(chemin);
    assert.doesNotMatch(src, /vues:\s*\[[^\n]*'Tableau'/, `${chemin} écrit « Tableau » dans ses vues. ${regle}`);
    if (chemin === 'js/modules/devisbase/ecran.js') {
      // Devis 0.2.0 (PR 3a, 28/11/2026, brief de Jérôme) : un catalogue n'a pas de Kanban ; vues « Liste | Archives » seulement (déclarées dans logique.js).
      assert.match(lire('js/modules/devisbase/logique.js'), /VUES = Object\.freeze\(\[\['liste', 'Liste', 'list'\], \['archives', 'Archives', 'archive'\]\]\)/, `${chemin} : vues Liste | Archives. ${regle}`);
    } else if (src.includes('basculeVues(')) {
      // L'écran Posts n'a pas de liste : sa seconde vue est le tableau des « Statistiques ».
      assert.match(src, /\[\s*'(kanban|tableau)',\s*'Kanban',\s*'square-kanban'\s*\],\s*\[\s*'(liste',\s*'Liste',\s*'list|stats',\s*'Statistiques',\s*'chart-column)'\s*\]/,
        `${chemin} : les vues ne commencent pas par Kanban puis Liste. ${regle}`);
    }
    assert.doesNotMatch(src, /icone\('plus'[^)]*\),\s*'Nouve(au|lle) /, `${chemin} a un bouton « + Nouveau … ». ${regle}`);
  }
});

// PR P2 (vues, listes et onglets, 03/12/2026) : le bouton « Vue ▾ » et la phrase sous le titre sont des éléments COMMUNS de la barre ; aucun écran ne les fabrique à la main.
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const racinesJs = (dossier) => {
  const sortie = [];
  for (const nom of readdirSync(join(RACINE, dossier), { withFileTypes: true })) {
    const chemin = `${dossier}/${nom.name}`;
    if (nom.isDirectory()) sortie.push(...racinesJs(chemin));
    else if (nom.name.endsWith('.js')) sortie.push(chemin);
  }
  return sortie;
};

test('P2.20 la barre commune exporte boutonVue et phraseListe et n’importe toujours que js/os/ui.js', () => {
  const src = lire('js/modules/crm/barre-liste.js');
  assert.match(src, /export function boutonVue\(/);
  assert.match(src, /export function phraseListe\(/);
  const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(imports, ['../../os/ui.js']);
  // la signature d'enteteListe n'a pas changé : un titre (chaîne ou élément) et un compteur
  assert.match(src, /export function enteteListe\(\{ titre, compteur = null, retour = null, actions = \[\] \}\)/);
  assert.match(src, /export function basculeVues\(\{ vues, courante, surChangement \}\)/);
});

test('P2.20 (suite) aucun écran hors de la barre commune ne fabrique class « bouton-vue » ni « phrase-liste » à la main', () => {
  for (const chemin of racinesJs('js')) {
    if (chemin === 'js/modules/crm/barre-liste.js') continue;
    const code = sansComm(lire(chemin));
    assert.doesNotMatch(code, /class:\s*[`'"](?:[^`'"]*\s)?(?:bouton-vue|phrase-liste)(?=[\s`'"])/, `${chemin} fabrique le bouton « Vue ▾ » ou la phrase à la main : utiliser boutonVue et phraseListe de barre-liste.js.`);
  }
});

test('P2.20 (suite) les fichiers de la PR : imports permis, aucune adresse, aucun appel réseau, aucun prénom ni nom de client', () => {
  const importsDe = (chemin) => [...lire(chemin).matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(importsDe('js/modules/achatscommun/vues-communes.js'), []);
  assert.deepEqual(importsDe('js/modules/achatsfactures/vues.js'), ['../achatscommun/vues-communes.js', './logique.js']);
  assert.deepEqual(importsDe('js/modules/achatsfactures/etat-vues.js'), ['./logique.js', './vues.js']);
  for (const chemin of ['js/modules/achatscommun/vues-communes.js', 'js/modules/achatsfactures/vues.js', 'js/modules/achatsfactures/etat-vues.js', 'js/modules/crm/barre-liste.js']) {
    const code = sansComm(lire(chemin));
    assert.doesNotMatch(code, /https?:\/\//, chemin);
    assert.doesNotMatch(code, /\bfetch\s*\(/, chemin);
    assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/, chemin);
    assert.doesNotMatch(lire(chemin), /\bfetch\s*\(|pilotage/i, chemin);
    assert.doesNotMatch(code, /essai/i, chemin);
  }
});

// PR C (Trésorerie, 16/12/2026) : une vue peut porter un rond de couleur avec son nombre et un ⓘ ; sans ces options, les entrées des Achats sont celles d'avant.
test('C2 boutonVue sait dessiner un rond (nombre dedans, texte lu, couleurs du thème) et un ⓘ, sans rien changer aux vues sans rond', () => {
  const src = lire('js/modules/crm/barre-liste.js');
  assert.match(src, /export function rondDeVue\(rond\)/);
  assert.match(src, /\['rouge', 'orange', 'gris'\]\.includes\(rond\.couleur\)/, 'seulement trois couleurs');
  assert.match(src, /class: 'sr-only' \}, ` \$\{rond\.texte \?\? rond\.nombre\}`/, 'le texte lu (« 3 à traiter ») accompagne la couleur');
  assert.match(src, /const riche = g\.vues\.some\(\(v\) => v\.lisible !== false && !\(v\.retirable && surRetirer\) && \(v\.rond \|\| v\.info\)\);/, 'un groupe est « riche » seulement si une de ses vues a un rond ou un ⓘ');
  assert.match(src, /\} else if \(riche\) \{/, 'branche à part : un groupe sans rond ni ⓘ (Achats) garde l\'entrée d\'avant');
  assert.match(src, /class: 'menu-vue-case-rond'/, 'case fixe du rond');
  assert.match(src, /class: 'menu-vue-case-info'/, 'case fixe du ⓘ');
  assert.match(src, /items\.push\(\{ libelle: v\.nom, nombre: v\.nombre, icone: v\.id === courante \? 'check' : null, action: \(\) => surChoix\(v\.id\) \}\);/, 'entrée des Achats inchangée');
  const css = lire('css/crm.css');
  for (const c of ['rouge', 'orange', 'gris']) assert.match(css, new RegExp(`\\.menu-vue-rond--${c} \\{ background: var\\(--`), `rond ${c} : une variable du thème, jamais une couleur en dur`);
  assert.doesNotMatch(css.slice(css.indexOf('.menu-vue-riche')), /^\.menu-vue-rond[^\n]*#[0-9a-f]{3,8}/im, 'aucune couleur en dur');
});
