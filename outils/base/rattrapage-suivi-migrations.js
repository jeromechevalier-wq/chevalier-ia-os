#!/usr/bin/env node
// RATTRAPAGE du suivi des migrations (décision de Jérôme du 18/12/2026) : pour les bases où des migrations étaient DÉJÀ installées avant la table de suivi (119).
// Pour chaque migration du dépôt qui n'a pas encore de ligne de suivi, le programme cherche dans le catalogue de la base les objets que son fichier crée (tables, vues,
// fonctions, déclencheurs, colonnes ajoutées, index, types) et, SEULEMENT SI TOUS EXISTENT, enregistre une ligne : installateur = « rattrapage », date d'installation
// NULL (inconnue : on n'invente jamais une date), empreinte = celle du fichier du dépôt aujourd'hui. Méthode du 18/12/2026 (372 objets cherchés un par un), automatisée.
//   - un objet que le fichier crée mais qu'une migration PLUS RÉCENTE (ou le même fichier, plus bas) retire ne compte pas (il n'existe plus à juste titre) ;
//   - une migration dont des objets MANQUENT n'est PAS enregistrée et est signalée (ses objets manquants sont listés) ;
//   - seuls comptent comme preuve les objets que le fichier crée POUR LA PREMIÈRE FOIS (un « create or replace » d'un objet créé par une migration plus ancienne ne prouve rien) ;
//   - une migration sans aucun objet vérifiable (droits, « create or replace » seuls, données) n'est PAS enregistrée et est listée ; --accepter 007,010 les enregistre
//     quand Jérôme le décide (note « acceptée sans preuve ») ;
//   - REJOUABLE : une ligne qui existe n'est jamais touchée (on conflict do nothing) ; deux passages donnent le même état.
// Sur une vraie base (pas d'essai), --ecrire exige aussi --confirmer <nom exact de la base>.
// LECTURE SEULE tant qu'on ne passe pas --ecrire (la session psql est alors en lecture seule). Avec --ecrire : UNE transaction, le compte doit pouvoir écrire dans outillage
// (le compte qui installe). Ne s'utilise qu'APRÈS l'installation de 119 dans la base (sinon : « la table de suivi n'existe pas »).
//
// Utilisation :   node outils/base/rattrapage-suivi-migrations.js --base chevalier_ia_<espace>_db [--connexion <fichier>] [--accepter 007,010] [--ecrire [--confirmer <nom de la base>]]
// Connexion : comme installer.js (INSTALLER_* ou --connexion). Sauvegarde de la base AVANT --ecrire (usage du dépôt), accord de Jérôme pour une vraie base.
'use strict';

const fs = require('fs');
const suivi = require('./suivi-migrations');
const { trouverPsql, creerPsql, lireConnexion, Refus } = require('./installer');
const { verifierNomBaseSuivi } = require('./etat-migrations');

const ID = '(?:"?(\\w+)"?\\.)?"?(\\w+)"?';   // [schéma.]nom

/** Le SQL sans ses commentaires (« -- » jusqu'à la fin de la ligne, et « /* … *​/ »). Les chaînes entre apostrophes ne sont pas analysées : un faux objet repéré dans une chaîne n'existera pas en base, la migration ne sera donc pas enregistrée (côté prudent). */
function sansCommentaires(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, '');
}

/**
 * Les objets que le fichier CRÉE. Rend [{ genre, schema, nom, table?, colonne?, position }], dédoublonnés.
 * genres : table, view, func, trig (nom + table), col (table + colonne), idx (nom + table), type.
 */
function extraireObjets(sql) {
  const t = sansCommentaires(sql);
  const objets = [];
  const vus = new Set();
  const ajouter = (o, position) => {
    const cle = [o.genre, o.schema, o.nom, o.table || '', o.colonne || ''].join('|');
    if (vus.has(cle)) { objets.find((x) => x.cle === cle).position = Math.max(objets.find((x) => x.cle === cle).position, position); return; }
    vus.add(cle);
    objets.push({ ...o, cle, position });
  };
  const sch = (s) => s || 'public';
  let m;
  const re = (motif) => new RegExp(motif, 'gi');
  // Un nom construit à l'exécution (« public.%I » dans un format(…)) ne peut pas être vérifié : l'objet est ignoré. Les objets d'un schéma temporaire aussi.
  const dynamique = (x) => ['.', '%', '$'].includes(t[x.index + x[0].length]) || /%[Is]/.test(x[0]);
  for (const [genre, motif] of [
    ['table', `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${ID}`],
    ['view', `create\\s+(?:or\\s+replace\\s+)?(?:recursive\\s+)?(?:materialized\\s+)?view\\s+(?:if\\s+not\\s+exists\\s+)?${ID}`],
    ['func', `create\\s+(?:or\\s+replace\\s+)?(?:function|procedure)\\s+${ID}`],
    ['type', `create\\s+type\\s+${ID}`],
  ]) {
    const r = re(motif);
    while ((m = r.exec(t))) if (!dynamique(m) && sch(m[1]) !== 'pg_temp') ajouter({ genre, schema: sch(m[1]), nom: m[2] }, m.index);
  }
  let r = re(`create\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\s+"?(\\w+)"?\\s+(?:before|after|instead\\s+of)\\b[^;]*?\\bon\\s+${ID}`);
  while ((m = r.exec(t))) if (!dynamique(m)) ajouter({ genre: 'trig', schema: sch(m[2]), nom: m[1], table: m[3] }, m.index);
  r = re(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${ID}\\s+add\\s+column\\s+(?:if\\s+not\\s+exists\\s+)?"?(\\w+)"?`);
  while ((m = r.exec(t))) if (!dynamique(m)) ajouter({ genre: 'col', schema: sch(m[1]), nom: m[2], table: m[2], colonne: m[3] }, m.index);
  r = re(`create\\s+(?:unique\\s+)?index\\s+(?:concurrently\\s+)?(?:if\\s+not\\s+exists\\s+)?"?(\\w+)"?\\s+on\\s+(?:only\\s+)?${ID}`);
  while ((m = r.exec(t))) if (!dynamique(m)) ajouter({ genre: 'idx', schema: sch(m[2]), nom: m[1], table: m[3] }, m.index);
  // Les colonnes : « nom » de col = la table ; on garde `table` pour les repérer, `nom` = table aussi (clé unique avec `colonne`).
  return objets.map(({ cle, ...o }) => o);
}

/** Ce que le fichier RETIRE : [{ genre, schema, nom, table?, colonne?, position }] (genre « rel » = table ou vue). */
function extraireRetraits(sql) {
  const t = sansCommentaires(sql);
  const retraits = [];
  const sch = (s) => s || 'public';
  let m;
  let r = new RegExp(`drop\\s+(?:table|view|materialized\\s+view)\\s+(?:if\\s+exists\\s+)?${ID}(?:\\s*,\\s*${ID})*`, 'gi');
  while ((m = r.exec(t))) {
    // « drop table a, b » : chaque nom de la liste
    const liste = new RegExp(ID, 'g');
    const reste = m[0].replace(/^drop\s+(?:table|view|materialized\s+view)\s+(?:if\s+exists\s+)?/i, '');
    let n;
    while ((n = liste.exec(reste))) { if (n[2]) retraits.push({ genre: 'rel', schema: sch(n[1]), nom: n[2], position: m.index }); }
  }
  r = new RegExp(`drop\\s+(?:function|procedure)\\s+(?:if\\s+exists\\s+)?${ID}`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'func', schema: sch(m[1]), nom: m[2], position: m.index });
  r = new RegExp(`drop\\s+type\\s+(?:if\\s+exists\\s+)?${ID}`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'type', schema: sch(m[1]), nom: m[2], position: m.index });
  r = new RegExp(`drop\\s+index\\s+(?:concurrently\\s+)?(?:if\\s+exists\\s+)?${ID}`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'idx', schema: sch(m[1]), nom: m[2], position: m.index });
  r = new RegExp(`drop\\s+trigger\\s+(?:if\\s+exists\\s+)?"?(\\w+)"?\\s+on\\s+${ID}`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'trig', schema: sch(m[2]), nom: m[1], table: m[3], position: m.index });
  r = new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${ID}\\s+drop\\s+column\\s+(?:if\\s+exists\\s+)?"?(\\w+)"?`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'col', schema: sch(m[1]), nom: m[2], table: m[2], colonne: m[3], position: m.index });
  r = new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?${ID}\\s+rename\\s+to\\s+"?\\w+"?`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'rel', schema: sch(m[1]), nom: m[2], position: m.index });
  r = new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?${ID}\\s+rename\\s+column\\s+"?(\\w+)"?\\s+to`, 'gi');
  while ((m = r.exec(t))) retraits.push({ genre: 'col', schema: sch(m[1]), nom: m[2], table: m[2], colonne: m[3], position: m.index });
  return retraits;
}

function estRetire(o, retraits) {
  return retraits.some((x) => {
    if (x.genre === 'rel') {
      if ((o.genre === 'table' || o.genre === 'view') && o.schema === x.schema && o.nom === x.nom) return true;
      // retirer la table retire ses colonnes, ses déclencheurs et ses index
      if (['col', 'trig', 'idx'].includes(o.genre) && o.schema === x.schema && o.table === x.nom) return true;
      return false;
    }
    if (x.genre !== o.genre || x.schema !== o.schema || x.nom !== o.nom) return false;
    if (o.genre === 'trig' || o.genre === 'col') return (x.table || '') === (o.table || '') && (x.colonne || '') === (o.colonne || '');
    return true;
  });
}

const cleObjet = (o) => [o.genre, o.schema, o.nom, o.table || '', o.colonne || ''].join('|');

/**
 * Les objets d'une migration qui comptent COMME PREUVE : ceux que ce fichier crée POUR LA PREMIÈRE FOIS (un « create or replace » d'une fonction ou d'une vue déjà créée par
 * une migration plus ancienne ne prouve rien : l'objet existe grâce à l'ancienne), et que ni une migration plus récente ni le même fichier (plus bas) ne retirent.
 */
function objetsAVerifier(fichiers, i) {
  const f = fichiers[i];
  const plusRecents = fichiers.slice(i + 1).flatMap((g) => extraireRetraits(g.sql));
  const dejaCrees = new Set(fichiers.slice(0, i).flatMap((g) => extraireObjets(g.sql)).map(cleObjet));
  return extraireObjets(f.sql).filter((o) => {
    if (dejaCrees.has(cleObjet(o))) return false;
    if (estRetire(o, plusRecents)) return false;
    const memeFichier = extraireRetraits(f.sql).filter((x) => x.position > o.position);
    return !estRetire(o, memeFichier);
  });
}

const GENRES = ['table', 'view', 'func', 'trig', 'col', 'idx', 'type'];
const identifiant = (x) => /^\w+$/.test(x);

/** La requête de lecture : une ligne « ok|genre|schema|nom|table|colonne|ref » par objet. `objets` : [{ ref, genre, schema, nom, table?, colonne? }]. */
function sqlVerification(objets) {
  if (objets.length === 0) return '';
  const valeurs = objets.map((o) => {
    if (!GENRES.includes(o.genre) || ![o.schema, o.nom, o.table || 'x', o.colonne || 'x'].every(identifiant) || !/^[0-9]{3,4}$/.test(o.ref)) throw new Error('objet invalide');
    return `('${o.ref}', '${o.genre}', '${o.schema}', '${o.nom}', '${o.table || ''}', '${o.colonne || ''}')`;
  }).join(',\n  ');
  return `with veut(ref, genre, schema, nom, tbl, col) as (values\n  ${valeurs}\n)
select ref || '|' || genre || '|' || schema || '|' || nom || '|' || tbl || '|' || col || '|' || case genre
  when 'table' then exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = schema and c.relname = nom and c.relkind in ('r', 'p'))
  when 'view' then exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = schema and c.relname = nom and c.relkind in ('v', 'm'))
  when 'func' then exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = schema and p.proname = nom)
  when 'trig' then exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and t.tgname = nom and c.relname = tbl and n.nspname = schema)
  when 'col' then exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = schema and c.relname = tbl and a.attname = col and a.attnum > 0 and not a.attisdropped)
  when 'idx' then exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = schema and c.relname = nom and c.relkind in ('i', 'I'))
  when 'type' then exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = schema and t.typname = nom)
end::text from veut order by ref, genre, schema, nom;
`;
}

/** Relit la sortie de sqlVerification : { <ref>: { presents: n, manquants: [texte] } }. */
function lireVerification(sortie) {
  const r = {};
  for (const ligne of sortie.split('\n').filter((x) => x.trim() !== '')) {
    const [ref, genre, schema, nom, tbl, col, ok] = ligne.split('|');
    r[ref] = r[ref] || { presents: 0, manquants: [] };
    if (ok === 'true') r[ref].presents += 1;
    else r[ref].manquants.push(`${genre} ${schema}.${col ? `${tbl}.${col}` : nom}${genre === 'trig' || genre === 'idx' ? ` (sur ${tbl})` : ''}`.replace(/\.\(sur/, ' (sur'));
  }
  return r;
}

/**
 * Le classement de chaque migration SANS ligne de suivi.
 * `fichiers` : [{ numero, fichier, empreinte, sql }] ; `dejaSuivies` : Set de « numero|fichier » ; `verification` : lireVerification ; `accepter` : Set de numéros.
 * Rend [{ numero, fichier, empreinte, etat, ... }] ; etat : 'suivie' (déjà une ligne), 'a_enregistrer', 'incomplete', 'non_verifiable', 'acceptee'.
 */
function classer(fichiers, dejaSuivies, verification, accepter = new Set()) {
  return fichiers.map((f, i) => {
    const base = { numero: f.numero, fichier: f.fichier, empreinte: f.empreinte };
    if (dejaSuivies.has(`${f.numero}|${f.fichier}`)) return { ...base, etat: 'suivie' };
    const ref = String(f.numero).padStart(3, '0');
    const attendus = objetsAVerifier(fichiers, i).length;
    const v = verification[ref];
    if (attendus === 0) {
      return accepter.has(f.numero) ? { ...base, etat: 'acceptee', objets: 0 } : { ...base, etat: 'non_verifiable', objets: 0 };
    }
    if (!v || v.manquants.length > 0 || v.presents < attendus) return { ...base, etat: 'incomplete', objets: attendus, manquants: v ? v.manquants : ['(objets non lus)'] };
    return { ...base, etat: 'a_enregistrer', objets: attendus };
  });
}

/** Le script d'écriture : UNE transaction, une ligne par migration à enregistrer (jamais d'écrasement). */
function ecrireScriptRattrapage(lignes) {
  const l = ['\\set ON_ERROR_STOP 1', 'begin;', "set local lock_timeout = '5s';"];
  for (const x of lignes) {
    if (!/^[0-9a-f]{64}$/.test(x.empreinte) || !suivi.FORME_FICHIER.test(x.fichier)) throw new Error('rattrapage : empreinte ou nom de migration invalide');
    const note = x.etat === 'acceptee' ? 'rattrapage : acceptée sans preuve (décision humaine)' : `rattrapage : ${x.objets} objet(s) vérifié(s) présent(s)`;
    l.push(`select outillage.suivi_rattraper(${x.numero}, '${x.fichier}', '${x.empreinte}', '${note}');`);
  }
  l.push('commit;');
  return `${l.join('\n')}\n`;
}

function lireArgumentsRattrapage(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--base' || a === '--connexion' || a === '--accepter' || a === '--confirmer') {
      if (i + 1 >= argv.length) throw new Refus(`Refus : ${a} attend une valeur.`);
      const cle = { '--base': 'base', '--connexion': 'connexionFichier', '--accepter': 'accepter', '--confirmer': 'confirmer' }[a];
      if (o[cle] !== undefined) throw new Refus(`Refus : ${a} est donné deux fois.`);
      o[cle] = argv[i += 1];
    } else if (a === '--ecrire') o.ecrire = true;
    else throw new Refus('Refus : argument inconnu. Arguments : --base, --connexion, --accepter <numéros séparés par des virgules>, --ecrire, --confirmer <nom de la base>.');
  }
  verifierNomBaseSuivi(o.base);
  let accepter = new Set();
  if (o.accepter !== undefined) {
    if (!/^[0-9]{3,4}(,[0-9]{3,4})*$/.test(o.accepter)) throw new Refus('Refus : --accepter attend des numéros de migration à 3 ou 4 chiffres séparés par des virgules (ex. 007,010).');
    accepter = new Set(o.accepter.split(',').map(Number));
  }
  // Sur une VRAIE base (ni d'essai), écrire exige de redire le nom exact de la base : --confirmer <nom> (comme --remise-a-zero de installer.js).
  const essai = /^chevalier_ia_[a-z0-9]{3,16}essai_db$/.test(o.base);
  if (o.confirmer !== undefined && !o.ecrire) throw new Refus('Refus : --confirmer ne sert qu\'avec --ecrire.');
  if (o.ecrire && !essai && o.confirmer !== o.base) {
    throw new Refus(`Refus : ${o.base} n'est pas une base d'essai : pour écrire, ajouter --confirmer ${o.base} (le nom exact de la base).`);
  }
  if (o.confirmer !== undefined && o.confirmer !== o.base) throw new Refus('Refus : --confirmer doit être le nom exact de la base donnée par --base.');
  return { base: o.base, connexionFichier: o.connexionFichier, accepter, ecrire: !!o.ecrire };
}

function rattraper(plan, cx, { env = process.env, dire = console.log, dossier } = {}) {
  const psqlExe = trouverPsql(env);
  const lecture = creerPsql(psqlExe, cx, env, { lectureSeule: true });
  try {
    const s = suivi.lireSuivi(lecture, plan.base);
    if (s.tableAbsente) {
      dire(`Base ${plan.base} : la table de suivi n'existe pas : installer d'abord la migration 119, puis relancer le rattrapage. Rien n'a été fait.`);
      return 1;
    }
    const fichiers = suivi.listerMigrations(dossier).map((f) => ({ ...f, sql: fs.readFileSync(f.chemin, 'utf8') }));
    const aVerifier = [];
    fichiers.forEach((f, i) => { for (const o of objetsAVerifier(fichiers, i)) aVerifier.push({ ref: String(f.numero).padStart(3, '0'), ...o }); });
    const r = lecture(plan.base, ['-t', '-A'], sqlVerification(aVerifier));
    if (r.status !== 0) throw new Error(`la vérification des objets a échoué : ${(r.stderr || r.stdout).trim().split('\n')[0]}`);
    const dejaSuivies = new Set(s.lignes.map((l) => `${l.numero}|${l.fichier}`));
    const classement = classer(fichiers, dejaSuivies, lireVerification(r.stdout), plan.accepter);
    const parEtat = (e) => classement.filter((c) => c.etat === e);
    dire(`Base ${plan.base} : ${classement.length} migrations dans le dépôt, ${parEtat('suivie').length} déjà suivie(s).`);
    for (const c of parEtat('incomplete')) dire(`  ${String(c.numero).padStart(3, '0')}  PAS enregistrée : il manque en base ${c.manquants.length} objet(s) sur ${c.objets} : ${c.manquants.slice(0, 6).join(' ; ')}${c.manquants.length > 6 ? ' …' : ''}`);
    for (const c of parEtat('non_verifiable')) dire(`  ${String(c.numero).padStart(3, '0')}  PAS enregistrée : aucun objet vérifiable (droits, remplacements ou données) : à décider avec --accepter ${String(c.numero).padStart(3, '0')}`);
    const aEcrire = classement.filter((c) => c.etat === 'a_enregistrer' || c.etat === 'acceptee');
    dire(`  ${aEcrire.length} migration(s) à enregistrer en rattrapage (tous les objets existent${plan.accepter.size ? ' ; ou acceptées à la main' : ''}) : ${aEcrire.map((c) => String(c.numero).padStart(3, '0')).join(' ') || '(aucune)'}`);
    if (!plan.ecrire) {
      dire('LECTURE SEULE : rien n\'a été écrit. Pour enregistrer : la même commande avec --ecrire (sauvegarde de la base avant).');
      return 0;
    }
    if (aEcrire.length === 0) { dire('Rien à écrire.'); return 0; }
    const ecriture = creerPsql(psqlExe, cx, env);
    const w = ecriture(plan.base, ['-t', '-A'], ecrireScriptRattrapage(aEcrire));
    if (w.status !== 0) throw new Error(`l'écriture a échoué (la transaction est annulée, rien n'est écrit) : ${(w.stderr || w.stdout).trim().split('\n')[0]}`);
    const ecrites = w.stdout.split('\n').filter((x) => x.trim() === 't').length;
    const apres = suivi.lireSuivi(lecture, plan.base);
    dire(`ÉCRIT : ${ecrites} ligne(s) de rattrapage ajoutée(s) (installateur « rattrapage », date d'installation inconnue). La table compte maintenant ${apres.lignes.length} ligne(s) (avant : ${s.lignes.length}).`);
    return 0;
  } catch (e) { dire(`Erreur : ${e.message}`); return 1; }
}

function principal() {
  try {
    const plan = lireArgumentsRattrapage(process.argv.slice(2));
    process.exit(rattraper(plan, lireConnexion(process.env, plan.connexionFichier)));
  } catch (e) {
    if (e instanceof Refus) { console.error(e.message); process.exit(2); }
    console.error(`Erreur inattendue : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { sansCommentaires, extraireObjets, extraireRetraits, objetsAVerifier, sqlVerification, lireVerification, classer, ecrireScriptRattrapage, lireArgumentsRattrapage, rattraper };

if (require.main === module) principal();
