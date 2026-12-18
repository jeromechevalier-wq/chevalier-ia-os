// Le SUIVI DES MIGRATIONS : les parties qui ne parlent à aucune base (empreinte d'un fichier, liste des fichiers, comparaison fichiers / lignes de suivi, texte de l'état).
// Utilisé par installer.js (écriture dans la transaction, option --etat), etat-migrations.js (l'état d'une vraie base, lecture seule) et rattrapage-suivi-migrations.js.
// Décision de Jérôme du 18/12/2026 : savoir à tout moment quelles migrations sont installées dans une base. La table : migrations/119_suivi_migrations.sql
// (schéma « outillage », table « suivi_migrations »). Aucun secret, aucune connexion ici : les programmes qui se connectent passent une fonction `psql` (injectée).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DOSSIER_MIGRATIONS = path.join(__dirname, 'migrations');
const FICHIER_SOCLE = '119_suivi_migrations.sql';     // la migration qui crée la table : jouée d'abord par l'installateur, avant toute autre
const FORME_FICHIER = /^([0-9]{3,4})_([a-z0-9_]+)\.sql$/;

/** SHA-256 (hexadécimal, 64 caractères) du CONTENU d'un fichier, octet pour octet. */
function empreinteFichier(chemin) {
  return crypto.createHash('sha256').update(fs.readFileSync(chemin)).digest('hex');
}

/** Les migrations du dossier, dans l'ordre : [{ numero, fichier, chemin, empreinte }]. Un nom qui n'a pas la forme « 119_nom.sql » est refusé. */
function listerMigrations(dossier = DOSSIER_MIGRATIONS) {
  return fs.readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort().map((fichier) => {
    const m = FORME_FICHIER.exec(fichier);
    if (!m) throw new Error(`Nom de migration inattendu : ${fichier} (forme attendue : 119_nom_en_minuscules.sql)`);
    const chemin = path.join(dossier, fichier);
    return { numero: Number(m[1]), fichier, chemin, empreinte: empreinteFichier(chemin) };
  });
}

/** La version de l'outil qui installe : le commit du dépôt (12 caractères) si git répond, sinon null ; « +modifie » si des fichiers suivis sont modifiés sans être commités. */
function versionOutil(racine = path.join(__dirname, '..', '..')) {
  try {
    const r = spawnSync('git', ['-C', racine, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', timeout: 5000 });
    const v = (r.stdout || '').trim();
    if (r.status !== 0 || !/^[0-9a-f]{7,40}$/.test(v)) return null;
    const s = spawnSync('git', ['-C', racine, 'status', '--porcelain', '--untracked-files=no', '--', 'outils/base'], { encoding: 'utf8', timeout: 10000 });
    return s.status === 0 && (s.stdout || '').trim() !== '' ? `${v}+modifie` : v;
  } catch { return null; }
}

/**
 * Compare les fichiers du dépôt aux lignes de la table de suivi.
 * `lignes` : [{ numero, fichier, empreinte, installateur, installeLe, nbInstallations }]
 * Rend { elements: [{ statut, numero, fichier, ... }], resume }. Statuts : installee, absente, modifiee, inconnue.
 */
function comparer(fichiers, lignes) {
  const parCle = new Map(lignes.map((l) => [`${l.numero}|${l.fichier}`, l]));
  const vus = new Set();
  const elements = [];
  for (const f of fichiers) {
    const cle = `${f.numero}|${f.fichier}`;
    const l = parCle.get(cle);
    vus.add(cle);
    if (!l) elements.push({ statut: 'absente', numero: f.numero, fichier: f.fichier });
    else elements.push({ statut: l.empreinte === f.empreinte ? 'installee' : 'modifiee', numero: f.numero, fichier: f.fichier, ligne: l });
  }
  for (const l of lignes) {
    if (!vus.has(`${l.numero}|${l.fichier}`)) elements.push({ statut: 'inconnue', numero: l.numero, fichier: l.fichier, ligne: l });
  }
  elements.sort((a, b) => a.numero - b.numero || a.fichier.localeCompare(b.fichier));
  const resume = { installee: 0, absente: 0, modifiee: 0, inconnue: 0, rattrapage: 0 };
  for (const e of elements) {
    resume[e.statut] += 1;
    if (e.statut === 'installee' && e.ligne.installateur === 'rattrapage') resume.rattrapage += 1;
  }
  return { elements, resume };
}

const LIBELLES = {
  installee: 'installée',
  absente: 'ABSENTE (le fichier existe, aucune ligne de suivi)',
  modifiee: 'MODIFIÉE depuis l\'installation (l\'empreinte du fichier a changé)',
  inconnue: 'INCONNUE (présente en base, aucun fichier du dépôt de ce nom)',
};

/** Les lignes à afficher pour un état. `tout` = aussi les migrations installées sans anomalie. */
function formaterEtat(base, comparaison, { tout = false, tableAbsente = false } = {}) {
  const l = [];
  if (tableAbsente) {
    l.push(`Base ${base} : la table de suivi (outillage.suivi_migrations) n'existe pas encore : la migration 119 n'est pas installée.`);
    l.push('Aucune migration n\'est suivie : rien ne peut être dit par cette commande tant que 119 n\'est pas installée (puis le rattrapage pour celles d\'avant).');
    return l;
  }
  const { elements, resume } = comparaison;
  l.push(`Base ${base} : ${elements.filter((e) => e.statut !== 'inconnue').length} fichiers de migration dans le dépôt.`);
  for (const e of elements) {
    if (e.statut === 'installee' && !tout) continue;
    let detail = '';
    if (e.ligne) {
      const quand = e.ligne.installeLe ? `le ${e.ligne.installeLe}` : 'date inconnue';
      detail = ` — ${e.ligne.installateur}, ${quand}${e.ligne.nbInstallations > 1 ? `, jouée ${e.ligne.nbInstallations} fois` : ''}`;
    }
    l.push(`  ${String(e.numero).padStart(3, '0')}  ${LIBELLES[e.statut]}${detail}  (${e.fichier})`);
  }
  l.push(`Résumé : ${resume.installee} installée(s) (dont ${resume.rattrapage} par rattrapage, date inconnue), ${resume.absente} absente(s), ${resume.modifiee} modifiée(s), ${resume.inconnue} inconnue(s).`);
  return l;
}

/** Lit la table de suivi par `psql(base, args, entree)` (voir creerPsql). Rend { tableAbsente, lignes } ; lève une erreur lisible si la lecture échoue. */
function lireSuivi(psql, base, argsBase = []) {
  const t = psql(base, ['-t', '-A', ...argsBase], "select to_regclass('outillage.suivi_migrations') is not null;\n");
  if (t.status !== 0) throw new Error(`la base n'a pas pu être lue (connexion, compte ou nom de base) : ${(t.stderr || t.stdout).trim().split('\n')[0]}`);
  if (t.stdout.trim() !== 't') return { tableAbsente: true, lignes: [] };
  const r = psql(base, ['-t', '-A', '-F', '|', ...argsBase],
    "select numero, fichier, empreinte_sha256, installateur, coalesce(to_char(installe_le at time zone 'Europe/Paris', 'DD/MM/YYYY HH24:MI'), ''), nb_installations from outillage.suivi_migrations order by numero, fichier;\n");
  if (r.status !== 0) throw new Error(`la table de suivi n'a pas pu être lue : ${(r.stderr || r.stdout).trim().split('\n')[0]}`);
  const lignes = r.stdout.split('\n').filter((x) => x.trim() !== '').map((x) => {
    const [numero, fichier, empreinte, installateur, installeLe, nb] = x.split('|');
    return { numero: Number(numero), fichier, empreinte, installateur, installeLe, nbInstallations: Number(nb) };
  });
  return { tableAbsente: false, lignes };
}

module.exports = { DOSSIER_MIGRATIONS, FICHIER_SOCLE, FORME_FICHIER, empreinteFichier, listerMigrations, versionOutil, comparer, formaterEtat, lireSuivi };
