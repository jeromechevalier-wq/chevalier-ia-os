// Préchargement du noyau (étape 4A de l'optimisation du temps de chargement, 04/12/2026).
// js/main.js importe statiquement une centaine de fichiers qui s'importent les uns les autres : sans aide, le navigateur doit lire un fichier
// pour découvrir les suivants (une « vague » par niveau). Ce script calcule la fermeture des imports STATIQUES de js/main.js et l'écrit dans
// index.html en <link rel="modulepreload">, entre deux commentaires repères : le navigateur demande alors tous ces fichiers en même temps.
// Précharger n'est pas exécuter : l'ordre d'exécution des modules ne change pas. Les `import()` (chargés à la demande) n'y sont jamais :
// la liste reste celle du noyau, jamais « tous les fichiers » (un fichier préchargé pour rien coûte de la bande passante).
// Elle écrit aussi js/os/prechargement-liste.js (fichiers de chaque module, voir plus bas). Aucune dépendance. Usage (depuis tests/) : npm run precharger   |   node ../scripts/prechargement.js --verifier (échoue si index.html n'est pas à jour).
// tests/prechargement.test.js (palier rapide) refait cette vérification : après avoir ajouté ou retiré un import du noyau, relancer `npm run precharger`.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, posix } from 'node:path';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ENTREE = 'js/main.js';
export const PAGE = 'index.html';
export const DEBUT = '<!-- prechargement:debut (généré par scripts/prechargement.js, ne pas modifier à la main : cd tests && npm run precharger) -->';
export const FIN = '<!-- prechargement:fin -->';
const BALISE_ENTREE = '<script type="module" src="js/main.js"></script>';

/** Le code sans ses commentaires (un `import … from` cité dans un commentaire n'est pas un import). Les chaînes et les modèles sont gardés tels quels. */
export function sansCommentaires(code) {
  let sortie = '';
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const d = code[i + 1];
    if (c === '/' && d === '/') { while (i < code.length && code[i] !== '\n') i += 1; continue; }
    if (c === '/' && d === '*') { const fin = code.indexOf('*/', i + 2); i = fin === -1 ? code.length : fin + 2; sortie += ' '; continue; }
    if (c === '\'' || c === '"' || c === '`') {
      let j = i + 1;
      while (j < code.length && code[j] !== c) { if (code[j] === '\\') j += 1; if (c !== '`' && code[j] === '\n') break; j += 1; }
      sortie += code.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    sortie += c;
    i += 1;
  }
  return sortie;
}

/** Les adresses importées statiquement par un fichier : `import … from '…'`, `import '…'` et `export … from '…'` en début d'instruction. Jamais `import('…')`. */
export function importsStatiques(code) {
  const propre = sansCommentaires(code);
  const adresses = [];
  const motif = /(?:^|[;\n}])\s*(?:import\s*(['"])([^'"\n]+)\1|(?:import|export)\s[^'"`;()]*?\sfrom\s*(['"])([^'"\n]+)\3)/g;
  for (const m of propre.matchAll(motif)) adresses.push(m[2] ?? m[4]);
  return adresses;
}

/** Fermeture des imports statiques de l'entrée : chemins du dépôt (« js/os/ui.js »), entrée comprise, triés (liste stable : seul un fichier ajouté ou retiré la change). */
export function noyau({ racine = RACINE, entree = ENTREE, lire = (f) => readFileSync(join(racine, f), 'utf8') } = {}) {
  return fermeture(entree, { lire });
}

/** Fermeture des imports statiques d'un fichier (lui compris), triée. Sert au noyau (js/main.js) et à chaque module (son index.js, son ecrans.js). */
export function fermeture(entree, { lire }) {
  const vus = new Set([entree]);
  const file = [entree];
  while (file.length) {
    const fichier = file.shift();
    for (const adresse of importsStatiques(lire(fichier))) {
      if (!adresse.startsWith('.')) continue; // SDK chargé depuis un autre site (https://…) : hors de la liste (voir docs)
      const cible = posix.normalize(posix.join(posix.dirname(fichier), adresse));
      if (cible.startsWith('..')) throw new Error(`${fichier} importe un fichier hors du dépôt : ${adresse}`);
      if (!vus.has(cible)) { vus.add(cible); file.push(cible); }
    }
  }
  return [...vus].sort();
}

/** Le bloc à écrire dans la page : les deux repères et une ligne par fichier du noyau (l'entrée elle-même est déjà demandée par sa balise <script>). */
export function blocPrechargement(fichiers, entree = ENTREE) {
  return [DEBUT, ...fichiers.filter((f) => f !== entree).map((f) => `<link rel="modulepreload" href="${f}">`), FIN].join('\n');
}

/** La page avec son bloc à jour : remplace le bloc entre les repères, ou le pose juste avant la balise de l'entrée s'il n'existe pas encore. */
export function pageAJour(html, fichiers) {
  const bloc = blocPrechargement(fichiers);
  const debut = html.indexOf(DEBUT);
  const fin = html.indexOf(FIN);
  if (debut !== -1 && fin > debut) return html.slice(0, debut) + bloc + html.slice(fin + FIN.length);
  if (debut !== -1 || fin !== -1) throw new Error(`${PAGE} : repères de préchargement abîmés (un seul des deux, ou dans le désordre)`);
  if (!html.includes(BALISE_ENTREE)) throw new Error(`${PAGE} : balise de l'entrée introuvable (${BALISE_ENTREE})`);
  return html.replace(BALISE_ENTREE, `${bloc}\n${BALISE_ENTREE}`);
}

/** Écarts entre la page et le noyau : { manquants, enTrop, aJour }. `aJour` est faux aussi si seul l'ordre ou la forme du bloc diffère. */
export function verifier({ racine = RACINE, html = readFileSync(join(racine, PAGE), 'utf8'), fichiers = noyau({ racine }) } = {}) {
  const debut = html.indexOf(DEBUT);
  const fin = html.indexOf(FIN);
  const bloc = debut !== -1 && fin > debut ? html.slice(debut, fin) : '';
  const ecrits = [...bloc.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  const attendus = fichiers.filter((f) => f !== ENTREE);
  return {
    manquants: attendus.filter((f) => !ecrits.includes(f)),
    enTrop: ecrits.filter((f) => !attendus.includes(f)),
    aJour: pageAJour(html, fichiers) === html,
  };
}


// ── Solution 1 de docs/etude-lenteur-affichage.md (07/12/2026) : les fichiers des modules ACTIFS, préchargés par le code ──────────────────────────────────────
// Les `import()` de js/os/modules.js chargent chaque module après la connexion : le navigateur ne voit leurs fichiers qu'en lisant le précédent (5 vagues).
// Une page unique listant tous les modules ferait télécharger aux clients des fichiers inutiles : la liste ci-dessous est donc un fichier JS (généré, jamais écrit
// à la main) que js/os/prechargement-modules.js lit pour ne précharger QUE les modules allumés de la session. Même code chez Jérôme et chez les clients.
export const LISTE = 'js/os/prechargement-liste.js';
export const FICHIER_MODULES = 'js/os/modules.js';
export const COMMANDE_LISTE = 'cd tests && npm run precharger';

/** Les modules montés par js/os/modules.js : { id → dossier } (ex. affaires → js/modules/crm). Lit les `affaires: () => import('../modules/crm/index.js')`. */
export function dossiersDesModules(code) {
  const dossiers = {};
  for (const m of sansCommentaires(code).matchAll(/(\w+)\s*:\s*\(\)\s*=>\s*import\('\.\.\/modules\/([a-z0-9]+)\/index\.js'\)/g)) dossiers[m[1]] = `js/modules/${m[2]}`;
  return dossiers;
}

/**
 * Par module : `modules` = fermeture des imports statiques de son index.js (montage après la connexion), `ecrans` = fermeture de son ecrans.js (premier écran ouvert),
 * l'une comme l'autre sans le noyau (déjà préchargé) ; `ecrans` sans non plus les fichiers de `modules`. Triées, donc stables.
 */
export function listesDesModules({ racine = RACINE, lire = (f) => readFileSync(join(racine, f), 'utf8'), existe = (f) => existsSync(join(racine, f)) } = {}) {
  const dansLeNoyau = new Set(noyau({ lire }));
  const listes = {};
  const dossiers = dossiersDesModules(lire(FICHIER_MODULES));
  for (const id of Object.keys(dossiers).sort()) {
    const dossier = dossiers[id];
    const index = fermeture(`${dossier}/index.js`, { lire }).filter((f) => !dansLeNoyau.has(f));
    const pris = new Set([...index, ...dansLeNoyau]);
    const ecrans = existe(`${dossier}/ecrans.js`) ? fermeture(`${dossier}/ecrans.js`, { lire }).filter((f) => !pris.has(f)) : [];
    listes[id] = { modules: index, ecrans };
  }
  return listes;
}

/** Le texte du fichier généré. */
export function contenuListe(listes) {
  const ligne = (a) => (a.length ? `[\n${a.map((f) => `    '${f}',`).join('\n')}\n  ]` : '[]');
  const corps = Object.keys(listes).map((id) => `  ${id}: { modules: ${ligne(listes[id].modules)}, ecrans: ${ligne(listes[id].ecrans)} },`).join('\n');
  return [
    '// GÉNÉRÉ par scripts/prechargement.js : ne pas modifier à la main (' + COMMANDE_LISTE + '). Vérifié par tests/prechargement.test.js.',
    '// Par module (identifiant de js/os/modules.js) : `modules` = fichiers de son index.js à précharger dès que le module est allumé pour la session,',
    '// `ecrans` = fichiers de son ecrans.js, préchargés au repos quand l\'accueil est affiché. Le noyau (index.html) n\'y figure pas. Chemins du dépôt.',
    'export const PRECHARGEMENT = {',
    corps,
    '};',
    '',
  ].join('\n');
}

/** Le fichier généré est-il à jour ? { aJour, attendu }. */
export function verifierListe({ racine = RACINE, contenu = readFileSync(join(racine, LISTE), 'utf8'), listes = listesDesModules({ racine }) } = {}) {
  const attendu = contenuListe(listes);
  return { aJour: contenu === attendu, attendu };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fichiers = noyau();
  if (process.argv.includes('--verifier')) {
    const r = verifier({ fichiers });
    if (!r.aJour) {
      console.error(`${PAGE} n'est pas à jour avec le noyau de ${ENTREE}.`);
      if (r.manquants.length) console.error(`  Manquants : ${r.manquants.join(', ')}`);
      if (r.enTrop.length) console.error(`  En trop : ${r.enTrop.join(', ')}`);
      console.error('  À faire : cd tests && npm run precharger');
      process.exit(1);
    }
    const liste = verifierListe();
    if (!liste.aJour) {
      console.error(`${LISTE} n'est pas à jour avec les modules de ${FICHIER_MODULES}.`);
      console.error(`  À faire : ${COMMANDE_LISTE}`);
      process.exit(1);
    }
    console.log(`${PAGE} à jour : ${fichiers.length - 1} fichiers du noyau préchargés ; ${LISTE} à jour.`);
  } else {
    const cheminListe = join(RACINE, LISTE);
    const attendu = verifierListe({ contenu: '' }).attendu;
    const avantListe = existsSync(cheminListe) ? readFileSync(cheminListe, 'utf8') : null;
    if (avantListe !== attendu) writeFileSync(cheminListe, attendu);
    console.log(`${LISTE} : ${Object.keys(listesDesModules()).length} modules${avantListe === attendu ? ' (déjà à jour)' : ''}.`);
    const chemin = join(RACINE, PAGE);
    const avant = readFileSync(chemin, 'utf8');
    const apres = pageAJour(avant, fichiers);
    if (apres !== avant) writeFileSync(chemin, apres);
    console.log(`${PAGE} : ${fichiers.length - 1} fichiers du noyau préchargés${apres === avant ? ' (déjà à jour)' : ''}.`);
  }
}
