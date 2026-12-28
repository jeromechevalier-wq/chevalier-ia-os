#!/usr/bin/env node
// Banc de mesure de la vitesse des vues lentes, sur une base PostgreSQL 17 JETABLE et un jeu INVENTÉ (banc-vitesse-jeu.sql).
// Mode d'emploi : BANC-VITESSE.md. Ce n'est PAS un test : rien ne le lance tout seul et aucun temps ne le fait échouer.
// Ne touche jamais une vraie base : refus si PGHOST / DATABASE_URL existe, prise locale seulement, serveur créé puis arrêté ici.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const baseJetable = require('./base-jetable.js');
const ICI = path.dirname(fileURLToPath(import.meta.url));

const FACTURE = "facture_id = '10000000-0000-4000-8000-000000000007'";
const NEGOCIATIONS = [['Négociations', 'v_negociations'], ['Négociations, totaux', 'v_negociations_totaux']];
const BL = [
  ['Factures, rapprochement des BL', 'v_bons_facture'],
  ['Factures, « Factures sans BL »', 'v_bl_rapprochement'],
  ['Tableau de bord, BL', 'v_bl_facture'],
  ['Avancement des BL', 'v_bl_factures_avancement'],
];
const VUES = {
  charge: [
    ['Liste des factures', 'factures'],
    ['Liste des factures (étapes)', 'v_factures_avancement_etape'],
    ...BL,
    ['Prix en hausse, à traiter', 'v_hausses_a_traiter'],
    ['Articles, association', 'v_hausses_cartes'],
    ['Surcoût, lignes', 'v_hausses_surcout_lignes'],
    ['Surcoût par fournisseur', 'v_hausses_surcout_fournisseurs'],
    ['Surcoût par mois', 'v_hausses_surcout_mois'],
    ['Calcul du surcoût', 'v_hausses_calcul_surcout'],
    ...NEGOCIATIONS,
    ['Comptabilité, montants', 'v_comptes_montants'],
    ['Rentabilité', 'v_rentabilite_chantiers'],
    ['Fiche facture : BL', `v_bl_rapprochement where ${FACTURE}`],
    ['Fiche facture : catégories', `v_categories_facture where ${FACTURE}`],
    ['Fiche facture : liens IA', `v_liens_ia_facture where ${FACTURE}`],
    ['Enjeux (30 articles)', 'v_enjeux_hausses where article_fournisseur_id in (select id from public.articles_fournisseur order by id limit 30)'],
  ],
  'sans-bl': BL,
  negociations: NEGOCIATIONS,
};
const TITRES = {
  charge: 'Cas chargé (BL reçus)',
  'sans-bl': 'Client qui ne scanne pas encore ses BL',
  negociations: '20 négociations ouvertes',
};

const arret = (message) => { console.error(message); process.exit(2); };

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  arret('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce banc ne mesure qu\'une base jetable : retire ces variables.');
}

const reglages = { volumes: '1000,5000,20000', cas: Object.keys(VUES).join(','), limite: '60', sortie: null, avec: [] };
for (let i = 2; i < process.argv.length; i += 2) {
  const nom = process.argv[i].replace(/^--/, '');
  const valeur = process.argv[i + 1];
  if (!(nom in reglages) || !valeur) arret(`Option inconnue ou sans valeur : ${process.argv[i]} (voir outils/base/BANC-VITESSE.md)`);
  if (nom === 'avec') reglages.avec.push(path.resolve(valeur));
  else reglages[nom] = valeur;
}
const volumes = reglages.volumes.split(',').map(Number);
const cas = reglages.cas.split(',');
const limite = Number(reglages.limite);
if (!volumes.every((n) => Number.isInteger(n) && n >= 100 && n <= 90000)) arret('--volumes : des nombres de factures entre 100 et 90000, séparés par des virgules.');
if (!cas.every((c) => Object.hasOwn(VUES, c))) arret(`--cas : ${Object.keys(VUES).join(', ')}.`);
if (!(limite > 0)) arret('--limite : un nombre de secondes.');
for (const f of reglages.avec) if (!fs.existsSync(f)) arret(`--avec : fichier introuvable : ${f}`);

const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
if (!fs.existsSync(path.join(BIN, 'initdb'))) arret(`PostgreSQL 17 introuvable dans ${BIN} : installe Postgres.app ou donne le dossier dans PG_BIN.`);
const ENV_PROPRE = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (nom, args, plus = {}, stdio = 'pipe') => baseJetable.siInterrompu(
  spawnSync(path.join(BIN, nom), args, { encoding: 'utf8', env: { ...ENV_PROPRE, ...plus }, maxBuffer: 1e8, stdio }));

const jetable = baseJetable.creer('bv-', { bin: BIN });
const dossier = jetable.dossier;
const donnees = path.join(dossier, 'd');
const PORT = String(55001 + Math.floor(Math.random() * 4900));   // nomme seulement la prise locale : aucun port réseau n'est ouvert

const verifier = (r, quoi) => { if (r.status !== 0) throw new Error(`${quoi} :\n${r.stderr || r.error?.message || ''}`); return r; };
const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', dossier, '-p', PORT, '-U', 'plan_admin', '-d', base, ...args],
  { PGOPTIONS: '-c client_min_messages=warning' });
const jouer = (base, fichier, plus = []) => verifier(psql(base, [...plus, '-f', fichier]), `ÉCHEC de ${path.basename(fichier)}`);
const copier = (base, modele) => verifier(psql('postgres', ['-c', `create database ${base} template ${modele}`]), `Copie ${base} impossible`);
const dire = (texte) => console.error(texte);

// Une vue lue comme le serveur la lit (rôle « porte », espace posé). Rend { s, vide } ; s = null si la limite est dépassée.
function mesurer(base, requete) {
  const sql = `select set_config('app.espace_id', 'espace-volume', false); set statement_timeout = '${Math.round(limite * 1000)}ms'; set role porte; `
    + `explain (analyze, timing off, costs off) select * from public.${requete};`;
  const r = psql(base, ['-At', '-c', sql]);
  const temps = /Execution Time: ([\d.]+)/.exec(r.stdout || '');
  if (temps) return { s: Number(temps[1]) / 1000, vide: /actual rows=0(\.0+)? /.test(r.stdout.split('\n')[1] || '') };
  if ((r.stderr || '').includes('statement timeout')) return { s: null };
  return { erreur: (r.stderr || r.error?.message || 'sortie illisible').trim().split('\n')[0] };
}

const virgule = (n) => n.toFixed(1).replace('.', ',');
function ecrire(m) {
  if (!m) return '';
  if (m.erreur) return 'ERREUR';
  if (m.s === null) return `> ${limite}`;
  return (m.s < 0.1 ? '< 0,1' : virgule(m.s)) + (m.vide ? ' (vide)' : '');
}

const erreurs = [];
const resultats = {};   // resultats[cas][volume][requête] = [mesure actuelle, mesure avec les fichiers --avec]
try {
  verifier(lancer('initdb', ['-D', donnees, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']), 'initdb a échoué');
  // stdio « ignore » : le serveur lancé garderait sinon le tuyau ouvert.
  const dem = lancer('pg_ctl', ['start', '-D', donnees, '-w', '-t', '60', '-l', path.join(dossier, 'serveur.log'),
    '-o', `-k "${dossier}" -p ${PORT} -c listen_addresses='' -c fsync=off`], {}, 'ignore');
  if (dem.status !== 0) throw new Error(`Démarrage refusé :\n${fs.readFileSync(path.join(dossier, 'serveur.log'), 'utf8')}`);

  dire('Base jetable démarrée ; migrations…');
  verifier(psql('postgres', ['-c', 'create database modele']), 'Création impossible');
  const migrations = path.join(ICI, 'migrations');
  for (const f of fs.readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) jouer('modele', path.join(migrations, f));

  for (const n of volumes) {
    for (const c of cas) {
      const base = `v${n}_${c.replace('-', '_')}`;
      dire(`Jeu inventé : ${n} factures, cas ${c}…`);
      copier(base, 'modele');
      jouer(base, path.join(ICI, 'banc-vitesse-jeu.sql'), ['-v', `n=${n}`, '-v', `cas=${c}`]);
      const bases = [base];
      if (reglages.avec.length) {
        copier(`${base}_avec`, base);
        for (const f of reglages.avec) jouer(`${base}_avec`, f);
        bases.push(`${base}_avec`);
      }
      for (const [ecran, requete] of VUES[c]) {
        const mesures = bases.map((b) => mesurer(b, requete));
        for (const m of mesures) if (m.erreur) erreurs.push(`${ecran} (${n}, ${c}) : ${m.erreur}`);
        ((resultats[c] ??= {})[n] ??= {})[requete] = mesures;
        dire(`  ${ecran} : ${mesures.map(ecrire).join(' → ')}`);
      }
      // La base mesurée ne sert plus : la retirer évite d'empiler des gigaoctets aux gros volumes.
      for (const b of bases) verifier(psql('postgres', ['-c', `drop database ${b}`]), `Retrait de ${b} impossible`);
    }
  }

  const lignes = [`# Temps des vues (secondes) : ${new Date().toISOString().slice(0, 10)}, jeu inventé, base jetable locale`];
  if (reglages.avec.length) lignes.push(`Chaque case : actuel → avec ${reglages.avec.map((f) => path.basename(f)).join(', ')}.`);
  for (const c of cas) {
    lignes.push('', `## ${TITRES[c]}`, '', `| Écran | Vue | ${volumes.map((n) => `${n} factures`).join(' | ')} |`, `|---|---|${volumes.map(() => '---|').join('')}`);
    for (const [ecran, requete] of VUES[c]) {
      const vue = requete.split(' ')[0] + (requete.includes(FACTURE) ? ' (1 facture)' : '');
      lignes.push(`| ${ecran} | \`${vue}\` | ${volumes.map((n) => resultats[c][n][requete].map(ecrire).join(' → ')).join(' | ')} |`);
    }
  }
  lignes.push('', 'Une seule mesure par case : des ordres de grandeur (un Mac chargé fausse les temps). « vide » : la vue n\'a rendu aucune ligne.');
  const tableau = `${lignes.join('\n')}\n`;
  process.stdout.write(`\n${tableau}`);
  if (reglages.sortie) fs.writeFileSync(path.resolve(reglages.sortie), tableau);
  if (erreurs.length) { dire(`\nVues en ERREUR :\n- ${erreurs.join('\n- ')}`); process.exitCode = 1; }
} catch (e) {
  dire(e.message);
  process.exitCode = 1;
} finally {
  jetable.ranger();
}
