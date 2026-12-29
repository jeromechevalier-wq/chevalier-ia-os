// Choisit les fichiers de outils/base/tests à jouer sur une PR (décision du 22/12/2026 : sur une PR, les tests liés à la modification plus un socle ;
// le passage ENTIER chaque nuit, sur main, et avant toute mise en ligne). Utilisé par le job « Choix » de .github/workflows/base.yml ; tester.js s'en sert pour le socle et la répartition.
//
// Règle : DANS LE DOUTE, TOUT. Une fonction pure (choisir) répond « tout », avec la raison, ou une liste de fichiers.
//   - « tout » : tester.js, ce fichier, le workflow, les aides communes des tests, une migration déjà sur main modifiée ou retirée, un fichier de
//     tests/a-activer ou de a-activer/, un fichier inconnu, une migration qui fabrique ses instructions, une liste vide ;
//   - une migration AJOUTÉE : tous les tests qui nomment un objet (table, vue, fonction) qu'elle crée ou change, ou un objet qui en DÉPEND, de proche
//     en proche (une vue ou une fonction qui le nomme ; la table dont un déclencheur appelle la fonction, touchée ou atteinte de proche en proche) ;
//   - un test ajouté ou modifié : ce test ; un script .sql : les tests qui le jouent (\ir) ;
//   - toujours : le SOCLE (structure, isolement, surveillant, mode d'emploi, rejeux...), qui parcourt tout le catalogue ;
//   - si la sélection couvre une grande part du temps total (fonction ou table partagée) : tout.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Le socle : les fichiers transversaux (leur nom COMMENCE par l'un de ces préfixes).
const SOCLE = ['01_', '02_', '11_', '13_', '14_', '51_', '56_', '60_', 'AF3a_', '113_', '128_', '74_', '75_', '73_', '53_', '62_', '65_', 'E_liens', '240_'];
const duSocle = (nom) => SOCLE.some((p) => nom.startsWith(p));
const PART_MAX = 0.6;

// Durées mesurées sur GitHub (secondes, « comme Cloud SQL », 22/12/2026) des fichiers longs ; les autres comptent 3. Ne sert qu'à répartir et à
// comparer : une durée fausse ne fait jamais sauter un test.
const DUREES = {
  '137_carnets_hausses.sql': 133, '41_vues_prix_rapides.sql': 85, '56_rejeu_robot_courrier.sql': 73, 'AF2_chiffres_par_parts.sql': 73,
  '106_vues_legeres.sql': 69, '49_negociations.sql': 63, '52_prix_reference.sql': 61, '53_a_negocier.sql': 58,
  '50_surcout_fournisseurs.sql': 42, '48_calcul_surcout.sql': 40, '51_espace_id_partout.sql': 39, '45_hausses_traitees.sql': 28,
  '54_note_suivi.sql': 23, 'AF3a_repartition_rangee.sql': 21, '83_tresorerie_pont.sql': 18, '107_lecture_ia_acquittements.sql': 17,
  '157_bl_liens.sql': 17, '92_erreurs_connues.sql': 12, '02_isolement_espaces.sql': 11, '120_crmsql.sql': 11,
  '142_points_acquittes.sql': 11, '91_ecarts_lecture.sql': 11, '93_ibans_reconnus.sql': 11, 'E_liens_arrivee.sql': 10,
  '65_journal_negociation.sql': 9, '116_erreurs_rallumage.sql': 8, '139_bl_lectures.sql': 8, '57_tables_courrier.sql': 8,
  '73_references_fourre_tout.sql': 8,
};
const duree = (nom) => DUREES[nom] || 3;

const lignesDeCommentaire = /^[ \t]*--.*$/gm;
const INSTRUCTION_OBJET = /^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+)?(?:unique\s+)?(?:materialized\s+|recursive\s+)?(table|view|function|procedure|type|domain|sequence|aggregate)\s+(?:if\s+not\s+exists\s+)?([a-z_"][\w".]*)/i;
const nomCourt = (n) => n.replace(/"/g, '').split('.').pop().toLowerCase();

// Découpe un fichier SQL en instructions, sans couper dans les corps $...$, les textes '...' ni les commentaires.
function instructions(sql) {
  const sorties = [];
  let debut = 0;
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'") { i = sql.indexOf("'", i + 1); if (i < 0) break; i += 1; continue; }
    if (c === '"') { i = sql.indexOf('"', i + 1); if (i < 0) break; i += 1; continue; }
    if (c === '-' && sql[i + 1] === '-') { i = sql.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && sql[i + 1] === '*') { i = sql.indexOf('*/', i); if (i < 0) break; i += 2; continue; }
    if (c === '$') {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
      if (m) { i = sql.indexOf(m[0], i + m[0].length); if (i < 0) break; i += m[0].length; continue; }
    }
    if (c === ';') { sorties.push(sql.slice(debut, i)); debut = i + 1; }
    i += 1;
  }
  sorties.push(sql.slice(debut));
  return sorties.map((s) => s.replace(lignesDeCommentaire, '').trim()).filter(Boolean);
}

const mots = (texte) => new Set((texte.toLowerCase().match(/[a-z_][a-z0-9_]*/g) || []));

const DECLENCHEUR = /^create\s+(?:or\s+replace\s+)?(?:constraint\s+)?(?:trigger|policy)\b[\s\S]*?\bon\s+([a-z_"][\w".]*)/i;
// Ce qu'une instruction hors « create table / view / function » change vraiment (aussi à l'intérieur d'un bloc « do »).
const CIBLES = /\b(?:alter\s+(?:table|view|function|type|sequence)(?:\s+if\s+exists)?(?:\s+only)?|drop\s+(?:table|view|function|type)(?:\s+if\s+exists)?|create\s+(?:or\s+replace\s+)?(?:table|view|function)(?:\s+if\s+not\s+exists)?|insert\s+into|update|delete\s+from|truncate(?:\s+table)?|(?:trigger|policy|index)\b[^;]*?\bon)\s+([a-z_"][\w".]*)/gi;

// migrations : [{ nom, sql }]. Rend les instructions lues, les objets connus et deux graphes : lecteurs (une vue ou une fonction qui nomme l'objet)
// et tablesDe (la table dont un déclencheur ou une règle de sécurité nomme cette fonction).
function lireMigrations(migrations) {
  const lues = migrations.map(({ nom, sql }) => ({ nom, instr: instructions(sql).map((texte) => {
    const m = INSTRUCTION_OBJET.exec(texte);
    return { texte, objet: m ? nomCourt(m[2]) : null, mots: mots(texte) };
  }) }));
  const objets = new Set(lues.flatMap((m) => m.instr.map((x) => x.objet)).filter(Boolean));
  // Un objet créé par un texte exécuté dans un bloc « do » a un nom lui aussi.
  for (const m of lues) for (const x of m.instr) for (const r of x.texte.matchAll(/\bcreate\s+(?:or\s+replace\s+)?(?:table|view|function)\s+(?:if\s+not\s+exists\s+)?([a-z_"][\w".]*)/gi)) if (nomCourt(r[1])) objets.add(nomCourt(r[1]));
  const lecteurs = new Map([...objets].map((o) => [o, new Set()]));
  const tablesDe = new Map([...objets].map((o) => [o, new Set()]));
  for (const { instr } of lues) {
    for (const x of instr) {
      const t = x.objet ? null : DECLENCHEUR.exec(x.texte);
      const qui = x.objet || (t && nomCourt(t[1]));
      if (!qui || !objets.has(qui)) continue;
      const graphe = x.objet ? lecteurs : tablesDe;
      for (const c of x.mots) if (objets.has(c) && c !== qui) graphe.get(c).add(qui);
    }
  }
  return { lues, objets, lecteurs, tablesDe };
}

// Les objets que change une migration. Rend null si on ne peut pas le savoir en la lisant (noms fabriqués par « execute »).
function objetsTouches(instr, objets) {
  const touches = new Set();
  for (const x of instr) {
    if (x.objet) { touches.add(x.objet); continue; }
    if (/^do\b/i.test(x.texte) && /\bexecute\b(?!\s+(?:function|procedure|on)\b)/i.test(x.texte)) {
      // Des instructions fabriquées à partir d'une liste du catalogue : illisibles ici. À partir de noms écrits dans le bloc : tous ces noms comptent.
      if (/\b(?:pg_(?:class|tables|proc|trigger|policy|policies|views|attribute|constraint|namespace|index|indexes)|information_schema|registre_tables|to_regclass)\b/i.test(x.texte)) return null;
      for (const w of x.mots) if (objets.has(w)) touches.add(w);
      continue;
    }
    // Droits, et fonctions appelées par la migration (« select poser_socle('ma_table') ») : tout objet nommé.
    if (/^(?:grant|revoke|select|with|call)\b/i.test(x.texte)) { for (const w of x.mots) if (objets.has(w)) touches.add(w); continue; }
    for (const r of x.texte.matchAll(CIBLES)) if (objets.has(nomCourt(r[1]))) touches.add(nomCourt(r[1]));
    for (const r of x.texte.matchAll(/\bperform\b[^;]*/gi)) for (const w of mots(r[0])) if (objets.has(w)) touches.add(w);
  }
  return touches;
}

// Les objets touchés et tout ce qui en dépend : les tables dont un déclencheur appelle une fonction touchée (un pas), puis, de proche en proche, les
// vues et fonctions qui les nomment, et enfin les tables dont un déclencheur appelle une fonction ainsi atteinte (une aide ou une vue changée, lue
// par la fonction d'un déclencheur : les tests de cette table sont joués). On s'arrête là : ce qui lit ces dernières tables n'est pas ajouté (sinon
// tout dépendrait toujours de tout) ; le passage entier sur main et la nuit couvre ce reste.
function fermeture(touches, { lecteurs, tablesDe }) {
  const vus = new Set(touches);
  for (const o of touches) for (const t of tablesDe.get(o) || []) vus.add(t);
  const file = [...vus];
  while (file.length) for (const d of lecteurs.get(file.pop()) || []) if (!vus.has(d)) { vus.add(d); file.push(d); }
  for (const o of [...vus]) for (const t of tablesDe.get(o) || []) vus.add(t);
  return vus;
}

const total = (noms) => noms.reduce((s, n) => s + duree(n), 0);

// changements : [{ statut: 'A' | 'M' | 'D'..., fichier: 'outils/base/...' }] ; migrations, tests, scripts : [{ nom, sql }] de la PR.
// Rend { tout: true, raison } ou { tout: false, fichiers, raison }.
function choisir({ changements, migrations, tests, scripts = [] }) {
  const tout = (raison) => ({ tout: true, raison });
  const base = (changements || []).filter((c) => /^(outils\/base\/|\.github\/workflows\/base\.yml$)/.test(c.fichier) && !c.fichier.endsWith('.md'));
  if (base.length === 0) return tout('aucun changement de la base reconnu');
  const choisis = new Set(tests.map((t) => t.nom).filter(duSocle));
  const nouvelles = [];
  const joues = new Set();   // noms des fichiers .sql changés que des tests peuvent rejouer (\ir)
  for (const { statut, fichier } of base) {
    // Les programmes .mjs et .sh (essais à la main, rattrapages) : aucun test SQL ni tester.js ne les lit (vérifié par tests/base-choix-tests.test.js).
    if (/^outils\/base\/(?:scripts\/)?[A-Za-z0-9_.-]+\.(?:mjs|sh)$/.test(fichier)) continue;
    const m = /^outils\/base\/(migrations|tests|scripts)\/([A-Za-z0-9_.-]+\.sql)$/.exec(fichier);
    if (!m) return tout(`fichier partagé, outil ou fichier inconnu : ${fichier}`);
    const [, dossier, nom] = m;
    if (statut !== 'A' && statut !== 'M') return tout(`fichier retiré ou déplacé : ${fichier}`);
    if (dossier === 'tests') {
      if (nom.startsWith('00_') || !tests.some((t) => t.nom === nom)) return tout(`aides communes des tests : ${fichier}`);
      choisis.add(nom);
    } else if (dossier === 'migrations') {
      if (statut !== 'A') return tout(`migration existante modifiée : ${nom}`);
      nouvelles.push(nom);
      joues.add(nom);
    } else {
      joues.add(nom);
    }
  }
  // Un script qui en joue un autre compte aussi.
  const joue = (sql, noms) => [...sql.matchAll(/^\s*\\(?:ir?|include(?:_relative)?)\s+(\S+)/gm)].some((r) => noms.has(path.posix.basename(r[1].replace(/['"]/g, ''))));
  for (let taille = -1; taille !== joues.size;) { taille = joues.size; for (const s of scripts) if (joue(s.sql, joues)) joues.add(s.nom); }
  for (const t of tests) if (joue(t.sql, joues)) choisis.add(t.nom);

  if (nouvelles.length) {
    const lu = lireMigrations(migrations);
    const touches = new Set();
    for (const nom of nouvelles) {
      const m = lu.lues.find((x) => x.nom === nom);
      if (!m) return tout(`migration introuvable : ${nom}`);
      const t = objetsTouches(m.instr, lu.objets);
      if (!t) return tout(`migration qui fabrique ses instructions (execute) : ${nom}`);
      if (t.size === 0) return tout(`migration dont on ne reconnaît aucun objet : ${nom}`);
      for (const o of t) touches.add(o);
    }
    const concernes = fermeture(touches, lu);
    for (const t of tests) { const w = mots(t.sql); if ([...concernes].some((o) => w.has(o))) choisis.add(t.nom); }
  }
  const fichiers = tests.map((t) => t.nom).filter((n) => choisis.has(n));
  const part = total(fichiers) / total(tests.map((t) => t.nom));
  if (part > PART_MAX) return tout(`objet partagé : la sélection couvrait déjà ${Math.round(part * 100)} % du temps`);
  return { tout: false, fichiers, raison: `${fichiers.length} fichiers sur ${tests.length} (environ ${Math.round(part * 100)} % du temps)` };
}

// Répartit des fichiers en n parts de durée proche (le plus long d'abord, dans la part la moins chargée). Chaque fichier est dans UNE part exactement,
// et le résultat ne dépend que de la liste : chaque machine retrouve la même répartition.
function repartir(noms, n) {
  const parts = Array.from({ length: n }, () => ({ poids: 0, noms: [] }));
  for (const nom of [...noms].sort((a, b) => duree(b) - duree(a) || (a < b ? -1 : 1))) {
    const p = parts.reduce((m, x) => (x.poids < m.poids ? x : m));
    p.poids += duree(nom);
    p.noms.push(nom);
  }
  return parts.map((p) => p.noms.sort());
}

// Le passage entier tourne en PARTS_MAX machines ; une sélection, en autant de machines qu'il faut pour ne pas durer plus longtemps.
const PARTS_MAX = 5;
const nombreDeParts = (noms) => Math.max(1, Math.min(PARTS_MAX, noms.length, Math.ceil(total(noms) / 250)));

module.exports = { SOCLE, duSocle, PART_MAX, PARTS_MAX, DUREES, instructions, lireMigrations, objetsTouches, fermeture, choisir, repartir, nombreDeParts };

// Sur GitHub (.github/workflows/base.yml, job « Choix ») : node outils/base/choisir-tests.js [<commit de départ>]. Sans commit : passage entier.
// Écrit « matrice » (les machines) et « liste » (vide = tous les fichiers) dans $GITHUB_OUTPUT.
if (require.main === module) {
  const { execFileSync } = require('node:child_process');
  const lire = (d) => fs.readdirSync(path.join(__dirname, d)).filter((f) => f.endsWith('.sql')).sort().map((nom) => ({ nom, sql: fs.readFileSync(path.join(__dirname, d, nom), 'utf8') }));
  const depuis = process.argv[2] || '';
  const tests = lire('tests');
  let r = { tout: true, raison: 'passage entier demandé (main, nuit, à la main, ou palier complet)' };
  if (depuis) {
    // --no-renames : un fichier déplacé compte pour un retrait et un ajout. git en panne : le programme échoue, donc « Base » est rouge.
    const lignes = execFileSync('git', ['diff', '--name-status', '--no-renames', depuis, 'HEAD'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
    const changements = lignes.map((l) => { const [statut, fichier] = l.split('\t'); return { statut, fichier }; });
    r = choisir({ changements, migrations: lire('migrations'), tests, scripts: lire('scripts') });
  }
  const fichiers = r.tout ? tests.map((t) => t.nom) : r.fichiers;
  const n = nombreDeParts(fichiers);
  const passages = [{ nom: 'comme Cloud SQL', options: '--comme-cloudsql' }];
  if (process.env.PASSAGES !== 'bloquant') passages.push({ nom: 'superutilisateur, non bloquant', options: '--avec-a-activer', non_bloquant: true });
  const matrice = passages.flatMap((p) => Array.from({ length: n }, (_, i) => ({ ...p, partie: `${i + 1}/${n}` })));
  const titre = r.tout ? `Passage ENTIER : ${tests.length} fichiers (${r.raison})` : `Passage PARTIEL : ${r.raison}`;
  console.log(`${titre}, ${n} machine(s) par passage.\n${fichiers.join('\n')}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Tests de la base\n\n${titre}, ${n} machine(s) par passage.\n`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `matrice=${JSON.stringify(matrice)}\nliste=${r.tout ? '' : fichiers.join(' ')}\n`);
}
