#!/usr/bin/env node
// Mesure d'un module : combien de fichiers et de lignes lui sont PROPRES, par couche, et (avec --pr) quels fichiers COMMUNS ses PR ont retouchés.
//
//   node outils/mesure-module.mjs <nom> [--pr 12,34,…] [--ref <commit>] [--json]
//
// Lecture seule : l'outil ne fait que lire l'historique git du dépôt où il est lancé (aucun réseau, aucun fichier écrit).
// - Fichier PROPRE au module : tout fichier suivi par git dont le chemin contient le nom du module (sans tenir compte de la casse).
// - Lignes : le nombre de fins de ligne du fichier, comme `wc -l`.
// - Fichier COMMUN : tout autre fichier touché par une des PR données. Une PR se retrouve par son commit de fusion
//   (« Merge pull request #<n> ») dans l'historique du commit mesuré ; on compte ce que la fusion a apporté à la branche principale.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const COUCHES = ['Écrans', 'Serveur', 'Assistant', 'Base', 'Tests', 'Autres'];
export const FAMILLES = ['Coque des écrans', 'Serveur', 'Base', 'Tests', 'Clients et divers'];
const NOM_VALIDE = /^[a-z0-9]{3,16}$/;

/** Erreur à montrer telle quelle à la personne (sans pile d'appels). */
export class ErreurMesure extends Error {}

/** La couche d'un fichier propre au module. L'ordre compte : un test du serveur reste un test. */
export function coucheDe(chemin) {
  if (chemin.startsWith('tests/')) return 'Tests';
  if (chemin.startsWith('outils/base/')) return 'Base';
  if (/^functions[^/]*\//.test(chemin)) return chemin.includes('/mcp/') ? 'Assistant' : 'Serveur';
  if (chemin.startsWith('js/') || chemin.startsWith('css/')) return 'Écrans';
  return 'Autres';
}

/** La famille d'un fichier commun retouché. */
export function familleDe(chemin) {
  if (chemin.startsWith('tests/')) return 'Tests';
  if (chemin.startsWith('outils/base/')) return 'Base';
  if (/^functions[^/]*\//.test(chemin)) return 'Serveur';
  if (chemin.startsWith('js/') || chemin.startsWith('css/') || /^[^/]+\.html$/.test(chemin)) return 'Coque des écrans';
  return 'Clients et divers';
}

/** Lit la ligne de commande. Rend { nom, prs, ref, json } ou lève une ErreurMesure. */
export function lireArguments(args) {
  const rendu = { nom: null, prs: [], ref: 'HEAD', json: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') rendu.json = true;
    else if (a === '--pr' || a === '--ref') {
      const valeur = args[++i];
      if (valeur === undefined || valeur.startsWith('--')) throw new ErreurMesure(`Il manque la valeur après ${a}.`);
      if (a === '--ref') rendu.ref = valeur;
      else {
        for (const morceau of valeur.split(',').map((m) => m.trim().replace(/^#/, '')).filter(Boolean)) {
          if (!/^[1-9][0-9]*$/.test(morceau)) throw new ErreurMesure(`Numéro de PR illisible : « ${morceau} ». Exemple : --pr 12,34`);
          if (!rendu.prs.includes(Number(morceau))) rendu.prs.push(Number(morceau));
        }
      }
    } else if (a.startsWith('--')) throw new ErreurMesure(`Option inconnue : ${a}.`);
    else if (rendu.nom === null) rendu.nom = a;
    else throw new ErreurMesure(`Un seul nom de module à la fois (reçu « ${rendu.nom} » et « ${a} »).`);
  }
  if (rendu.nom === null) throw new ErreurMesure('Usage : node outils/mesure-module.mjs <nom> [--pr 12,34,…] [--ref <commit>] [--json]');
  if (!NOM_VALIDE.test(rendu.nom)) throw new ErreurMesure(`Nom de module refusé : « ${rendu.nom} ». Il faut 3 à 16 minuscules et chiffres, sans rien d'autre.`);
  return rendu;
}

/** Lance une commande git de LECTURE dans `dossier` et rend sa sortie (un Buffer). Aucun verrou facultatif posé dans le dépôt. */
function git(dossier, args, { entree } = {}) {
  const r = spawnSync('git', args, { cwd: dossier, input: entree, maxBuffer: 1024 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  if (r.error) throw new ErreurMesure(`git ne se lance pas : ${r.error.message}`);
  if (r.status !== 0) throw new ErreurMesure(`git ${args[0]} a échoué : ${String(r.stderr).trim() || `code ${r.status}`}`);
  return r.stdout;
}

/** Le nombre de lignes (fins de ligne, comme `wc -l`) de chaque fichier de `chemins` au commit `commit`, en un seul appel git. */
function compterLignes(dossier, commit, chemins) {
  const lignes = new Map();
  if (!chemins.length) return lignes;
  const sortie = git(dossier, ['cat-file', '--batch'], { entree: chemins.map((c) => `${commit}:${c}\n`).join('') });
  let position = 0;
  for (const chemin of chemins) {
    const finEntete = sortie.indexOf(10, position);
    const entete = sortie.subarray(position, finEntete).toString();
    const taille = Number(/^[0-9a-f]+ blob ([0-9]+)$/.exec(entete)?.[1] ?? NaN);
    if (Number.isNaN(taille)) throw new ErreurMesure(`Fichier illisible dans git : ${chemin} (${entete}).`);
    let n = 0;
    for (let i = finEntete + 1; i < finEntete + 1 + taille; i++) if (sortie[i] === 10) n++;
    lignes.set(chemin, n);
    position = finEntete + 1 + taille + 1;
  }
  return lignes;
}

/** Le commit de fusion de la PR `numero` dans l'historique de `commit`, ou null. */
function fusionDeLaPr(dossier, commit, numero) {
  const sortie = git(dossier, ['log', commit, '--merges', '--fixed-strings', `--grep=Merge pull request #${numero} `, '--format=%H %s']).toString();
  const debut = `Merge pull request #${numero} `;
  const trouve = sortie.split('\n').filter((l) => l.slice(41).startsWith(debut));
  return trouve.length ? trouve[trouve.length - 1].slice(0, 40) : null; // la plus ancienne : la vraie fusion, pas une citation plus tard
}

/** La mesure complète. `dossier` : n'importe où dans le dépôt à mesurer. */
export function mesurer({ nom, prs = [], ref = 'HEAD', dossier = process.cwd() }) {
  if (!NOM_VALIDE.test(nom)) throw new ErreurMesure(`Nom de module refusé : « ${nom} ». Il faut 3 à 16 minuscules et chiffres, sans rien d'autre.`);
  let commit;
  try {
    commit = git(dossier, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).toString().trim();
  } catch {
    throw new ErreurMesure(`Commit introuvable : « ${ref} » (ou ce dossier n'est pas un dépôt git).`);
  }
  const estPropre = (chemin) => chemin.toLowerCase().includes(nom);

  const suivis = git(dossier, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', commit]).toString().split('\0').filter(Boolean);
  const cheminsPropres = suivis.filter(estPropre).sort();
  if (!cheminsPropres.length) throw new ErreurMesure(`Aucun fichier pour le module « ${nom} » au commit ${commit.slice(0, 9)} : aucun chemin suivi par git ne contient ce nom.`);
  const lignes = compterLignes(dossier, commit, cheminsPropres);
  const fichiers = cheminsPropres.map((chemin) => ({ chemin, couche: coucheDe(chemin), lignes: lignes.get(chemin) }));
  const couches = COUCHES.map((couche) => {
    const les = fichiers.filter((f) => f.couche === couche);
    return { couche, fichiers: les.length, lignes: les.reduce((s, f) => s + f.lignes, 0) };
  }).filter((c) => c.fichiers > 0 || c.couche !== 'Autres');
  const propres = { fichiers: fichiers.length, lignes: fichiers.reduce((s, f) => s + f.lignes, 0), couches, detail: fichiers };
  const rendu = { module: nom, commit, propres, communs: null };
  if (!prs.length) return rendu;

  const fusions = prs.map((numero) => ({ numero, fusion: fusionDeLaPr(dossier, commit, numero) }));
  const introuvables = fusions.filter((f) => !f.fusion).map((f) => `#${f.numero}`);
  if (introuvables.length) throw new ErreurMesure(`PR introuvable dans l'historique de ${commit.slice(0, 9)} : ${introuvables.join(', ')} (aucun commit « Merge pull request ${introuvables[0]} … »).`);

  const parFichier = new Map();
  let commits = 0;
  for (const { numero, fusion } of fusions) {
    // Ce que la fusion a apporté à la branche principale : écart entre son premier parent et elle-même.
    const stat = git(dossier, ['diff-tree', '-r', '-z', '--numstat', '--no-renames', `${fusion}^1`, fusion]).toString().split('\0').filter(Boolean);
    for (const entree of stat) {
      const [ajoutees, , chemin] = entree.split('\t');
      if (estPropre(chemin)) continue;
      const f = parFichier.get(chemin) ?? { chemin, famille: familleDe(chemin), ajoutees: 0, prs: [] };
      f.ajoutees += ajoutees === '-' ? 0 : Number(ajoutees); // « - » : fichier binaire, aucune ligne comptée
      f.prs.push(numero);
      parFichier.set(chemin, f);
    }
    commits += Number(git(dossier, ['rev-list', '--count', '--no-merges', `${fusion}^1..${fusion}`]).toString().trim());
  }
  const detail = [...parFichier.values()].sort((a, b) => a.chemin.localeCompare(b.chemin));
  const familles = FAMILLES.map((famille) => {
    const les = detail.filter((f) => f.famille === famille);
    return { famille, fichiers: les.length, ajoutees: les.reduce((s, f) => s + f.ajoutees, 0) };
  });
  rendu.communs = { prs: fusions.map((f) => f.numero), commits, fichiers: detail.length, ajoutees: detail.reduce((s, f) => s + f.ajoutees, 0), familles, detail };
  return rendu;
}

const nombre = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Un tableau texte : première colonne à gauche, les nombres à droite. */
function tableau(entetes, rangees) {
  const tout = [entetes, ...rangees].map((r) => r.map(String));
  const largeurs = entetes.map((_, i) => Math.max(...tout.map((r) => r[i].length)));
  const ligne = (r) => r.map((c, i) => (i === 0 ? c.padEnd(largeurs[i]) : c.padStart(largeurs[i]))).join('  ').trimEnd();
  const trait = largeurs.map((l) => '-'.repeat(l)).join('  ');
  return [ligne(tout[0]), trait, ...tout.slice(1, -1).map(ligne), trait, ligne(tout[tout.length - 1])].join('\n');
}

/** Le texte en français à afficher. */
export function enTexte(m) {
  const morceaux = [`Module « ${m.module} », mesuré au commit ${m.commit.slice(0, 9)}`, '', 'Fichiers propres au module (chemin qui contient son nom)', ''];
  morceaux.push(tableau(['Couche', 'Fichiers', 'Lignes'], [...m.propres.couches.map((c) => [c.couche, nombre(c.fichiers), nombre(c.lignes)]), ['Total', nombre(m.propres.fichiers), nombre(m.propres.lignes)]]));
  if (m.communs) {
    const c = m.communs;
    morceaux.push('', `Fichiers communs retouchés par ${c.prs.length} PR (${c.prs.map((n) => `#${n}`).join(', ')}), ${nombre(c.commits)} commits`, '');
    morceaux.push(tableau(['Famille', 'Fichiers', 'Lignes ajoutées'], [...c.familles.map((f) => [f.famille, nombre(f.fichiers), nombre(f.ajoutees)]), ['Total', nombre(c.fichiers), nombre(c.ajoutees)]]));
    morceaux.push('', 'Détail des fichiers communs', '');
    for (const f of c.detail) morceaux.push(`  ${f.famille.padEnd(17)} ${String(f.ajoutees).padStart(5)}  ${f.chemin}`);
  } else morceaux.push('', 'Fichiers communs : non mesurés (donner les PR du module avec --pr 12,34,…).');
  return morceaux.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { json, ...demande } = lireArguments(process.argv.slice(2));
    const mesure = mesurer(demande);
    process.stdout.write(json ? JSON.stringify(mesure, null, 2) + '\n' : enTexte(mesure));
  } catch (e) {
    if (!(e instanceof ErreurMesure)) throw e;
    process.stderr.write(e.message + '\n');
    process.exit(1);
  }
}
