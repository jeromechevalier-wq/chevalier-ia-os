#!/usr/bin/env node
// Essaie outils/base/installer.js (l'installation d'une BASE D'ESSAI) contre un PostgreSQL 17 JETABLE du Mac, comme tester.js et tester-porte.mjs.
// Lancé à part (pas dans la coche des tests) :   node outils/base/tester-installer.mjs
// Même prudence que tester.js : refuse PGHOST / DATABASE_URL, prise locale seulement (listen_addresses vide), arrêt par « pg_ctl stop -D », effacement du
// seul dossier temporaire créé. AUCUNE base réelle n'est jointe : installer.js reçoit INSTALLER_HOTE = le dossier de la prise locale du serveur jetable.
// Tout est joué « comme Cloud SQL » : le compte qui installe (admin_cloudsql) n'est NI superutilisateur NI BYPASSRLS (createrole et createdb seulement).
// Les refus qui ne demandent aucune base (noms, arguments, connexion) sont aussi dans tests/base-installer.test.js (coche « Tests »).
// QUATRE GROUPES, TROIS à la fois au plus : A (I-1 à I-12), B (I-14 à I-16b), C (I-17 à I-19), D (I-20 à I-29) ; I-13 (le secret) est joué dans chacun. Seul A
// a besoin de l'instance voisine (deux serveurs ; B, C et D un seul) : jamais plus de 4 serveurs jetables en même temps. Un seul groupe : « --groupe B ».
// Un essai ajouté ne doit compter que sur ce que SON groupe a préparé.
// Par la file d'attente du Mac, ajouter « --blocage 0 » : le travail est fait par les serveurs jetables, que la file ne voit pas travailler.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const TOUT_VERT = 'Tout est vert : installer.js (base d\'essai) sur base jetable, comme Cloud SQL.';

// Sans « --groupe » : ce processus lance les quatre groupes (les plus longs d'abord), recopie leurs lignes et rend un échec si l'un d'eux échoue.
const GROUPES = ['A', 'B', 'C', 'D'];
const GROUPE = process.argv[2] === '--groupe' ? process.argv[3] : null;
if (process.argv.length > 2 && !GROUPES.includes(GROUPE)) {
  console.error(`Usage : node outils/base/tester-installer.mjs [--groupe ${GROUPES.join('|')}]`);
  process.exit(2);
}
if (!GROUPE) {
  const enfants = [];
  const aJouer = ['C', 'B', 'A', 'D'];
  const codes = {};
  // Un signal reçu ici est passé aux groupes : chacun arrête et range SES serveurs, puis on attend leur fin. Aucun autre groupe ne démarre (il compte en échec).
  for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(signal, () => { aJouer.length = 0; for (const e of enfants) e.kill(signal); });
  const jouerGroupe = (groupe) => new Promise((fin) => {
    const e = spawn(process.execPath, [fileURLToPath(import.meta.url), '--groupe', groupe], { stdio: ['ignore', 'pipe', 'pipe'] });
    enfants.push(e);
    for (const flux of [e.stdout, e.stderr]) createInterface({ input: flux }).on('line', (ligne) => console.log(`[${groupe}] ${ligne}`));
    e.on('close', (code) => fin(code));
  });
  const place = async () => { while (aJouer.length) { const groupe = aJouer.shift(); codes[groupe] = await jouerGroupe(groupe); } };
  await Promise.all([place(), place(), place()]);
  const rates = GROUPES.filter((groupe) => codes[groupe] !== 0);
  console.log(rates.length ? `\nÉCHEC dans le(s) groupe(s) ${rates.join(', ')}` : `\n${TOUT_VERT}`);
  process.exit(rates.length ? 1 : 0);
}
const INSTALLER = path.join(ICI, 'installer.js');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
// La sortie d'un programme doit être lue EN ENTIER : au-delà de 1 Mo (réglage de départ de Node), spawnSync le coupe et rend « status null », que
// « if (x.status) » laisse passer. L'empreinte du schéma dépasse 3 Mo : deux empreintes coupées ne comparaient qu'une partie du schéma. Un programme coupé
// ou jamais lancé arrête l'essai.
const SORTIE_MAX = 256 * 1024 * 1024;
const entier = (x) => { baseJetable.siInterrompu(x); if (x.error) throw x.error; return x; };
const lancer = (n, a) => entier(spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, maxBuffer: SORTIE_MAX }));

// DEUX serveurs jetables dans le groupe A (le seul qui joue contre la voisine ; les autres n'allument que le premier) : l'instance d'ESSAI (elle ne contient que des bases d'essai, comme l'exige installer.js) et une instance « VOISINE » qui porte
// des bases témoins qui ne sont PAS des bases d'essai (« achats », « chevalier_ia_demo_db »…) : rien ne doit jamais y être touché.
const jetable = baseJetable.creer('pi-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 2400);
const jetableT = baseJetable.creer('pt-', { bin: BIN });
const racineT = jetableT.dossier;
const portT = port + 2450;
const AVEC_VOISINE = GROUPE === 'A';
const { ecrireScript } = createRequire(import.meta.url)('./installer.js');
const ADMIN = 'admin_cloudsql';
const BASE = 'chevalier_ia_demoessai_db';
const ESPACE = 'demoessai';
const COMPTE = 'porte_fn';
// Un faux mot de passe, reconnaissable : il ne doit apparaître dans AUCUNE sortie (l'authentification locale est « trust », il n'ouvre rien).
const FAUX_SECRET = 'FAUX-mot-de-passe-7f3a9c1e';
let echecs = 0;
const sorties = [];

function verifier(nom, fn) {
  try { fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); }
}

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c autovacuum=off -c log_connections=on`]);
  if (r.status) throw new Error(r.stderr);
  if (AVEC_VOISINE) {
    r = lancer('initdb', ['-D', path.join(racineT, 'd'), '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
    if (r.status) throw new Error(r.stderr);
    r = lancer('pg_ctl', ['start', '-D', path.join(racineT, 'd'), '-w', '-l', path.join(racineT, 'log'), '-o', `-k "${racineT}" -p ${portT} -c listen_addresses='' -c fsync=off -c autovacuum=off`]);
    if (r.status) throw new Error(r.stderr);
  }
  const psqlSur = (ou, p) => (qui, base, args) => lancer('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', ou, '-p', String(p), '-U', qui, '-d', base, ...args]);
  const psqlEn = psqlSur(racine, port);
  const psqlEnT = psqlSur(racineT, portT);
  const sqlPar = (outil) => (base, texte, qui = ADMIN) => {
    const x = outil(qui, base, ['-c', texte]);
    if (x.status) throw new Error(`${texte}\n${x.stderr}`);
    return x.stdout.trim();
  };
  const sql = sqlPar(psqlEn);
  const sqlT = sqlPar(psqlEnT);
  // Le compte d'administration « comme Cloud SQL », et le compte de connexion de la porte : un compte ordinaire, SANS « noinherit » (c'est le « grant … with
  // inherit false » d'installer.js qui doit l'empêcher d'hériter), sans aucun droit propre. Les mêmes comptes dans l'instance voisine.
  for (const outil of AVEC_VOISINE ? [sql, sqlT] : [sql]) {
    outil('postgres', `create role ${ADMIN} login createrole createdb nosuperuser nobypassrls noreplication`, 'plan_admin');
    outil('postgres', `create role ${COMPTE} login`, 'plan_admin');
  }
  // Des comptes qui ne sont PAS des comptes pour la porte (refus attendus, essai I-6b).
  for (const [nom, pouvoir] of [['c_super', 'superuser'], ['c_bypass', 'bypassrls'], ['c_createrole', 'createrole'], ['c_createdb', 'createdb'], ['c_replication', 'replication'], ['c_sans_connexion', 'nologin']]) {
    sql('postgres', `create role ${nom} ${pouvoir === 'nologin' ? 'nologin' : `login ${pouvoir}`}`, 'plan_admin');
  }
  // Des comptes ordinaires qui ont un pouvoir d'administration PRÊTÉ par un rôle (le rôle de l'instance gérée existe ici sous le même nom, sans pouvoir réel).
  sql('postgres', 'create role cloudsqlsuperuser nologin', 'plan_admin');
  for (const [nom, role] of [['c_lit_tout', 'pg_read_all_data'], ['c_ecrit_tout', 'pg_write_all_data'], ['c_cloud', 'cloudsqlsuperuser']]) {
    sql('postgres', `create role ${nom} login`, 'plan_admin');
    sql('postgres', `grant ${role} to ${nom}`, 'plan_admin');
  }
  // Dans l'instance VOISINE : trois bases qui NE SONT PAS des bases d'essai, avec un témoin : aucune ne doit être touchée, quoi qu'on demande.
  const INTERDITES = ['achats', 'chevalier_ia_demo_db', 'chevalier_ia_demoessai'];
  if (AVEC_VOISINE) for (const b of INTERDITES) { sqlT('postgres', `create database ${b}`); sqlT(b, "create table temoin (v text); insert into temoin values ('intact')"); }
  const temoinsIntacts = () => {
    for (const b of INTERDITES) {
      assert.equal(sqlT(b, 'select v from temoin'), 'intact', `témoin de ${b}`);
      assert.equal(sqlT(b, "select count(*) from pg_tables where schemaname = 'public'"), '1', `${b} : aucune table en plus`);
    }
    assert.equal(sqlT('postgres', "select count(*) from pg_tables where schemaname = 'public'"), '0', 'postgres (voisine) : aucune table');
    assert.equal(sqlT('postgres', "select count(*) from pg_database where datname ~ 'essai_db$'"), '0', 'aucune base d\'essai créée dans l\'instance voisine');
    assert.equal(sqlT('postgres', "select count(*) from pg_roles where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage', 'robot_sauvegarde')"), '0', 'aucun rôle créé dans l\'instance voisine');
    assert.equal(sqlT('postgres', `select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = '${COMPTE}'`), '0', 'le compte n\'est membre de rien dans l\'instance voisine');
  };
  const ENV_VOISINE = { ...ENV, PG_BIN: BIN, INSTALLER_HOTE: racineT, INSTALLER_PORT: String(portT), INSTALLER_UTILISATEUR: ADMIN, INSTALLER_MOT_DE_PASSE: FAUX_SECRET };

  const ENV_INSTALLER = { ...ENV, PG_BIN: BIN, INSTALLER_HOTE: racine, INSTALLER_PORT: String(port), INSTALLER_UTILISATEUR: ADMIN, INSTALLER_MOT_DE_PASSE: FAUX_SECRET };
  // « vacuum analyze » avant chaque passage sur une base d'essai de l'instance d'essai (ce qu'autovacuum fait sur une vraie base). Sans lui, le planificateur
  // croit minuscules les tables que la base vient de remplir, les lignes mortes s'entassent, et chaque rejeu dure plusieurs fois plus. Ne change ni schéma ni donnée ;
  // si la base n'existe pas encore, psql échoue et rien d'autre ne se passe.
  const analyser = (base) => { if (/^chevalier_ia_[a-z0-9]+essai_db$/.test(base || '')) psqlEn('plan_admin', base, ['-c', 'vacuum analyze']); };
  const installer = (args, env = ENV_INSTALLER) => {
    if (env.INSTALLER_PORT === String(port) && args.includes('--base')) analyser(args[args.indexOf('--base') + 1]);
    const x = entier(spawnSync(process.execPath, [INSTALLER, ...args], { encoding: 'utf8', env, maxBuffer: SORTIE_MAX }));
    sorties.push(x.stdout, x.stderr);
    return x;
  };
  const nbTables = (base) => sql(base, "select count(*) from pg_tables where schemaname = 'public'");
  const roleExiste = (nom) => sql('postgres', `select count(*) from pg_roles where rolname = '${nom}'`) === '1';
  const membre = (role) => sql('postgres', `select pg_has_role('${COMPTE}', '${role}', 'member')`) === 't';
  const COMMUN = ['--base', BASE, '--espace', ESPACE, '--compte', COMPTE];

  // La voisine « achats » (témoin), les appartenances de rôles et le script joué à blanc : servent aux groupes B et C.
  const creerVoisineAchats = () => {
    sql('postgres', 'create database achats');
    sql('achats', "create table temoin (v text); insert into temoin values ('intact')");
  };
  const appartenances = () => sql('postgres', "select coalesce(string_agg(x, ',' order by x), '') from (select roleid::regrole || '>' || member::regrole || '/' || grantor::regrole || ':' || admin_option || inherit_option || set_option as x from pg_auth_members) t");
  const voisineIntacte = (quand) => {
    assert.equal(sql('achats', 'select v from temoin'), 'intact', `${quand} : témoin d'achats`);
    assert.equal(sql('achats', "select count(*) from pg_tables where schemaname = 'public'"), '1', `${quand} : achats n'a aucune table en plus`);
  };
  // Les cas qu'on ne peut pas provoquer par installer.js (un geste ajouté à la fin des migrations) : le MÊME script que celui d'installer.js, joué à blanc,
  // avec un fichier de plus après les vraies migrations.
  const jouerAvecEnPlus = (sqlEnPlus, { avecCompte }) => {
    const migrations = fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort().map((f) => path.join(ICI, 'migrations', f));
    if (sqlEnPlus) { const en = path.join(racine, 'z-en-plus.sql'); fs.writeFileSync(en, sqlEnPlus); migrations.push(en); }
    const script = path.join(racine, 'avec-en-plus.sql');
    fs.writeFileSync(script, ecrireScript(migrations, { avecCompte, fin: 'rollback', protegerAppartenances: true }));
    analyser(BASE);
    return psqlEn(ADMIN, BASE, ['-v', `base=${BASE}`, '-v', `espace=${ESPACE}`, '-v', `compte=${COMPTE}`, '-f', script]);
  };

  // Pour les groupes B, C et D : la base d'essai installée, là où A l'a laissée après ses remises à zéro.
  const installerLaBase = () => {
    sql('postgres', `create database ${BASE}`);
    const x = installer([...COMMUN, '--pour-de-bon']);
    if (x.status !== 0) throw new Error(`préparation : installation impossible\n${x.stdout}${x.stderr}`);
  };

  // La référence : la base « plan », où les migrations sont jouées une par une, comme le fait tester.js (aucune transaction commune). Groupes A et C.
  const jouerFichierParFichier = () => {
    for (const f of fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) {
      const x = psqlEn(ADMIN, 'plan', ['-f', path.join(ICI, 'migrations', f)]);
      if (x.status) throw new Error(`${f} : ${x.stderr}`);
    }
  };

  if (GROUPE === 'A') {
  // ---------------------------------------------------------------- 1. Refus AVANT toute connexion (les bases interdites existent et sont joignables)
  verifier('I-1 refus des noms qui ne sont pas une base d\'essai (code 2, rien de touché)', () => {
    const noms = ['achats', 'postgres', 'chevalier_ia_maison01_db', 'chevalier_ia_demo_db', 'chevalier_ia_demoessai', '', 'essai_db', 'chevalier_ia_essai_db',
      'chevalier_ia_demoessai_db; drop database achats', "chevalier_ia_demoessai_db' or '1'='1", 'chevalier_ia_demoessai_db"', 'CHEVALIER_IA_DEMOESSAI_DB',
      'chevalier_ia_demoessai_db\n', ' chevalier_ia_demoessai_db', 'chevalier_ia_demo-essai_db', 'achats --base chevalier_ia_demoessai_db', 'xchevalier_ia_demoessai_db',
      'chevalier_ia_demoessai_db_essai_db_x', '../chevalier_ia_demoessai_db'];
    for (const n of noms) {
      for (const plus of [[], ['--pour-de-bon'], ['--pour-de-bon', '--creer'], ['--pour-de-bon', '--remise-a-zero', '--confirmer', n, '--couper-les-connexions']]) {
        const x = installer(['--base', n, '--espace', ESPACE, ...plus], ENV_VOISINE);   // l'instance où ces bases existent vraiment
        assert.equal(x.status, 2, `« ${n} » ${plus.join(' ')} : code ${x.status}\n${x.stderr}`);
        assert.match(x.stderr, /^Refus/, `« ${n} »`);
      }
    }
    temoinsIntacts();
    assert.equal(sql('postgres', `select count(*) from pg_database where datname = '${BASE}'`), '0', 'la base d\'essai n\'a pas été créée par un refus');
  });

  verifier('I-1b une instance qui contient une base applicative hors essai est refusée (code 2), même pour un bon nom de base d\'essai', () => {
    for (const plus of [[], ['--pour-de-bon'], ['--pour-de-bon', '--creer'], ['--pour-de-bon', '--remise-a-zero', '--confirmer', BASE, '--couper-les-connexions']]) {
      for (const debut of [COMMUN, COMMUN.slice(0, 4)]) {
        const x = installer([...debut, ...plus], ENV_VOISINE);
        assert.equal(x.status, 2, `${plus.join(' ')} : code ${x.status}\n${x.stdout}${x.stderr}`);
        assert.match(x.stdout, /Refus : cette instance contient une base applicative/);
      }
    }
    temoinsIntacts();
  });

  verifier('I-2 refus : espace d\'une autre base, compte douteux, argument inconnu, base donnée deux fois', () => {
    for (const args of [
      ['--base', BASE, '--espace', 'demo'], ['--base', BASE, '--espace', 'autreessai'], ['--base', BASE], ['--base', BASE, '--espace', "demoessai'; drop table x; --"],
      [...COMMUN.slice(0, 4), '--compte', 'porte'], [...COMMUN.slice(0, 4), '--compte', 'x"; drop role porte; --'], [...COMMUN, '--pour-de-bon=oui'], [...COMMUN, '--pourdebon'],
      [...COMMUN, '--base', 'achats'], [...COMMUN, '-v', 'email_jerome=x@example.org'], [...COMMUN, '--email-jerome', 'x@example.org'],
    ]) {
      const x = installer(args);
      assert.equal(x.status, 2, `${args.join(' ')} : code ${x.status}`);
    }
  });

  verifier('I-3 refus : connexion incomplète ; fichier de connexion dans le dépôt ou lisible par d\'autres', () => {
    assert.equal(installer(COMMUN, { ...ENV, PG_BIN: BIN }).status, 2, 'sans INSTALLER_*');
    // Les variables PG* du terminal ne remplacent jamais INSTALLER_* (elles sont ignorées).
    assert.equal(installer(COMMUN, { ...ENV, PG_BIN: BIN, PGHOST: racineT, PGPORT: String(portT), PGUSER: ADMIN, PGDATABASE: 'achats' }).status, 2, 'PG* seules');
    assert.equal(installer(COMMUN, { ...ENV_INSTALLER, INSTALLER_HOTE: 'base.exemple.test' }).status, 2, 'hôte distant sans INSTALLER_SSLMODE');
    assert.equal(installer(COMMUN, { ...ENV_INSTALLER, INSTALLER_HOTE: 'base.exemple.test', INSTALLER_SSLMODE: 'prefer' }).status, 2, 'hôte distant, sslmode trop faible');
    assert.equal(installer([...COMMUN, '--connexion', path.join(ICI, 'REGLES.md')]).status, 2, 'fichier dans le dépôt');
    const f = path.join(racine, 'connexion');
    fs.writeFileSync(f, `INSTALLER_HOTE=${racine}\nINSTALLER_PORT=${port}\nINSTALLER_UTILISATEUR=${ADMIN}\nINSTALLER_MOT_DE_PASSE=${FAUX_SECRET}\n`, { mode: 0o644 });
    fs.chmodSync(f, 0o644);
    assert.equal(installer([...COMMUN, '--connexion', f]).status, 2, 'fichier 644');
  });

  // ---------------------------------------------------------------- 2. La base n'existe pas encore
  verifier('I-4 base absente : à blanc, rien n\'est créé ; --creer exige --pour-de-bon', () => {
    const x = installer(COMMUN);
    assert.equal(x.status, 1, x.stdout + x.stderr);
    assert.match(x.stdout, /n'existe pas/);
    assert.equal(installer([...COMMUN, '--creer']).status, 2);
    assert.equal(sql('postgres', `select count(*) from pg_database where datname = '${BASE}'`), '0');
  });

  // ---------------------------------------------------------------- 3. Répétition à blanc sur une base vide : rien ne reste
  sql('postgres', `create database ${BASE}`);
  verifier('I-5 à blanc (fichier de connexion privé, hors dépôt, 600) : réussit et ne laisse RIEN (ni table, ni rôle, ni membre)', () => {
    const f = path.join(racine, 'connexion-600');
    fs.writeFileSync(f, `# essai\r\nINSTALLER_HOTE=${racine}\r\nINSTALLER_PORT=${port}\r\nINSTALLER_UTILISATEUR=${ADMIN}\r\nINSTALLER_MOT_DE_PASSE=${FAUX_SECRET}\r\n`, { mode: 0o600 });   // fins de ligne Windows comprises
    const x = installer([...COMMUN, '--connexion', f], { ...ENV, PG_BIN: BIN });
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /Répétition à blanc réussie : RIEN n'a été écrit/);
    assert.equal(nbTables(BASE), '0');
    for (const role of ['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage', 'robot_sauvegarde']) assert.equal(roleExiste(role), false, `rôle ${role} resté`);
  });

  verifier('I-6 répétition qui échoue (compte de connexion inconnu) + --pour-de-bon : rien n\'est installé', () => {
    const x = installer(['--base', BASE, '--espace', ESPACE, '--compte', 'compte_inconnu', '--pour-de-bon']);
    assert.equal(x.status, 1, x.stdout + x.stderr);
    assert.match(x.stdout, /répétition à blanc a échoué/);
    assert.doesNotMatch(x.stdout, /terminée par « commit »/);
    assert.equal(nbTables(BASE), '0');
    assert.equal(roleExiste('porte'), false);
  });

  verifier('I-6b comptes refusés pour la porte (avant la première migration) : superutilisateur, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION, sans connexion, le compte qui installe', () => {
    for (const [compte, motif] of [['c_super', /pouvoir d'administration/], ['c_bypass', /pouvoir d'administration/], ['c_createrole', /pouvoir d'administration/],
      ['c_createdb', /pouvoir d'administration/], ['c_replication', /pouvoir d'administration/], ['c_sans_connexion', /ne peut pas se connecter/],
      ['c_lit_tout', /rôle d'administration de l'instance/], ['c_ecrit_tout', /rôle d'administration de l'instance/], ['c_cloud', /rôle d'administration de l'instance/], [ADMIN, /compte qui joue l'installation/]]) {
      const x = installer(['--base', BASE, '--espace', ESPACE, '--compte', compte, '--pour-de-bon']);
      assert.equal(x.status, 1, `${compte} : code ${x.status}\n${x.stdout}${x.stderr}`);
      assert.match(x.stdout, motif, compte);
      assert.match(x.stdout, /répétition à blanc a échoué/, compte);
      assert.doesNotMatch(x.stdout, /001_socle/, `${compte} : refusé avant la première migration`);
    }
    assert.equal(nbTables(BASE), '0');
    assert.equal(roleExiste('porte'), false);
  });

  verifier('I-6c la garde du script est jouée pour de vrai : le script d\'ecrireScript refuse une base qui n\'est pas d\'essai, et une base d\'essai qui n\'est pas celle demandée', () => {
    const migrations = fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort().map((f) => path.join(ICI, 'migrations', f));
    const script = path.join(racine, 'garde.sql');
    fs.writeFileSync(script, ecrireScript(migrations, { avecCompte: true, fin: 'commit' }));
    // (a) joué directement, sans installer.js, sur des bases de l'instance voisine qui ne sont pas des bases d'essai : arrêt à la première instruction.
    for (const b of ['achats', 'chevalier_ia_demo_db', 'chevalier_ia_demoessai', 'postgres']) {
      const x = psqlEnT(ADMIN, b, ['-v', `base=${b}`, '-v', `espace=${ESPACE}`, '-v', `compte=${COMPTE}`, '-f', script]);
      assert.notEqual(x.status, 0, `${b} : le script aurait dû échouer`);
      assert.match(x.stderr, /n'est pas une base d'essai/, b);
      assert.doesNotMatch(x.stderr, /001_socle/, `${b} : arrêt avant la première migration`);
    }
    temoinsIntacts();
    // (b) une base d'essai, mais pas celle demandée : arrêt aussi.
    sql('postgres', 'create database chevalier_ia_autreessai_db');
    const y = psqlEn(ADMIN, 'chevalier_ia_autreessai_db', ['-v', `base=${BASE}`, '-v', `espace=${ESPACE}`, '-v', `compte=${COMPTE}`, '-f', script]);
    assert.notEqual(y.status, 0);
    assert.match(y.stderr, /n'est pas celle demandée/);
    assert.equal(nbTables('chevalier_ia_autreessai_db'), '0');
    assert.equal(roleExiste('porte'), false);
  });

  // ---------------------------------------------------------------- 4. Installation pour de bon
  let empreinteInstallee = '';
  // Trois fonctions (104, 114, 139) sont créées une seule fois avec l'HEURE d'installation de leur base : leur corps diffère forcément d'une base à l'autre.
  // Même règle que tester-espace-partout.mjs : seul leur md5 est masqué (retour, definer, volatilité, réglages et langue restent comparés), et ce que le md5 ne
  // dit plus est vérifié à la place : chacune existe et son corps est « select '<date et heure>'::timestamptz », rien d'autre.
  const DATES_D_INSTALLATION = ['r1_installee_le', 'liens_arrivee_installee_le', 'bl_lecture_depuis'];
  const empreinte = (base) => {
    const x = psqlEn(ADMIN, base, ['-f', path.join(ICI, 'empreinte-schema.sql')]);
    if (x.status) throw new Error(x.stderr);
    for (const f of DATES_D_INSTALLATION) {
      assert.equal(sql(base, `select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = '${f}' and prosrc ~ $x$^\\s*select\\s+'\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d(\\.\\d+)?[+-]\\d\\d(:\\d\\d)?'::timestamptz\\s*;?\\s*$$x$`), '1', `${base} : ${f} ne contient pas seulement une date`);
    }
    return x.stdout.replace(new RegExp(`^(fonction\\|(?:${DATES_D_INSTALLATION.join('|')})\\(\\)\\|.*?\\|md5=)[0-9a-f]+`, 'gm'), '$1---');
  };
  // Compare deux empreintes et ne montre que les lignes qui diffèrent (l'empreinte entière fait des milliers de lignes).
  const memeEmpreinte = (obtenue, attendue, quoi) => {
    if (obtenue === attendue) return;
    const A = new Set(obtenue.split('\n')); const B = new Set(attendue.split('\n'));
    const enPlus = [...A].filter((x) => !B.has(x)).slice(0, 15); const enMoins = [...B].filter((x) => !A.has(x)).slice(0, 15);
    assert.fail(`${quoi} : empreinte différente\n  en plus :\n    ${enPlus.join('\n    ')}\n  en moins :\n    ${enMoins.join('\n    ')}`);
  };
  verifier('I-7 --pour-de-bon : tout est installé, l\'espace est préparé, le compte est membre des rôles de la porte', () => {
    const x = installer([...COMMUN, '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /répétition à blanc[\s\S]*terminée par « commit »/, 'la répétition passe AVANT l\'installation');
    assert.ok(Number(nbTables(BASE)) > 30, `${nbTables(BASE)} tables`);
    const lire = (t) => sql(BASE, `begin; select set_config('app.espace_id', '${ESPACE}', true); select count(*) from public.${t}; commit;`).split('\n').pop();
    assert.ok(Number(lire('registre_tables')) > 0, 'registre de l\'espace');
    assert.ok(Number(lire('mode_emploi_champs')) > 0, 'mode d\'emploi de l\'espace');
    assert.equal(lire('courrier_etiquettes'), '3', 'étiquettes de départ du Courrier');
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage']) assert.equal(membre(role), true, `membre de ${role}`);
    assert.equal(membre('indicateurs'), false, 'pas membre de indicateurs');
    // « with inherit false, set true » : le compte (créé SANS noinherit) n'hérite d'aucun droit ; sans « set role », il ne lit rien.
    assert.equal(sql('postgres', `select rolinherit from pg_roles where rolname = '${COMPTE}'`), 't', 'le compte lui-même hérite par défaut (la preuve porte sur le grant)');
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage']) {
      assert.equal(sql('postgres', `select pg_has_role('${COMPTE}', '${role}', 'usage')::text || pg_has_role('${COMPTE}', '${role}', 'set')::text`), 'falsetrue', `${role} : inherit false, set true`);
    }
    for (const lecture of ['select count(*) from public.registre_tables', 'select count(*) from public.fournisseurs', 'select count(*) from public.journal_modifications']) {
      const sans = psqlEn(COMPTE, BASE, ['-c', `begin; select set_config('app.espace_id', '${ESPACE}', true); ${lecture}; commit;`]);
      assert.notEqual(sans.status, 0, `sans set role, « ${lecture} » aurait dû être refusé`);
      assert.match(sans.stderr, /permission denied/, lecture);
    }
    // Avec « set role », il lit SON espace.
    assert.equal(sql(BASE, `begin; set local role porte; select set_config('app.espace_id', '${ESPACE}', true); select count(*) > 0 from public.registre_tables; commit;`, COMPTE).split('\n').pop(), 't');
    empreinteInstallee = empreinte(BASE);
  });

  verifier('I-8 même schéma qu\'une base installée fichier par fichier (empreinte identique)', () => {
    sql('postgres', 'create database plan');
    jouerFichierParFichier();
    assert.ok(empreinteInstallee.split('\n').length > 500, 'empreinte lue');
    memeEmpreinte(empreinteInstallee, empreinte('plan'), 'installée contre fichier par fichier');
  });

  verifier('I-9 rejeu --pour-de-bon sur la base installée (rôle robot_courrier déjà là : garde-fou de 054 franchi sans email_jerome) : même schéma qu\'un rejeu fichier par fichier, rien de supprimé', () => {
    sql(BASE, "create schema temoin; create table temoin.temoin_essai (v text); insert into temoin.temoin_essai values ('garde')");
    const x = installer([...COMMUN, '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(BASE, 'select v from temoin.temoin_essai'), 'garde', 'un rejeu ne supprime rien');
    // Référence du rejeu : « plan » rejouée fichier par fichier (le 2e passage de tester.js). Constat du 05/12/2026, qui vient des migrations et non de ce
    // programme : après un rejeu complet, « indicateurs » garde le droit d'exécuter trois fonctions de déclencheur (007 rejouée le redonne, rien ne le retire ensuite).
    jouerFichierParFichier();
    memeEmpreinte(empreinte(BASE), empreinte('plan'), 'après rejeu, contre un rejeu fichier par fichier');
  });

  verifier('I-9b variables PG* hostiles dans le terminal (autre instance, autre base, service, lecture seule) : ignorées, l\'installation vise la bonne base', () => {
    const hostile = { ...ENV_INSTALLER, PGHOST: racineT, PGHOSTADDR: '203.0.113.1', PGPORT: String(portT), PGUSER: 'plan_admin', PGDATABASE: 'achats', PGSERVICE: 'service_inconnu',
      PGSERVICEFILE: '/nexiste/pas', PGPASSFILE: '/nexiste/pas', PGPASSWORD: 'autre', PGOPTIONS: '-c default_transaction_read_only=on -c search_path=pg_temp', PGSSLMODE: 'verify-full',
      PGAPPNAME: 'hostile', DATABASE_URL: `postgresql://plan_admin@localhost:${portT}/achats` };
    sql(BASE, "update temoin.temoin_essai set v = 'avant hostile'");
    const x = installer([...COMMUN, '--pour-de-bon'], hostile);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /terminée par « commit »/);
    assert.equal(sql(BASE, 'select v from temoin.temoin_essai'), 'avant hostile');
    temoinsIntacts();
  });

  // ---------------------------------------------------------------- 5. Remise à zéro
  verifier('I-10 --remise-a-zero refusée sans confirmation exacte, sans --pour-de-bon, ou sur une autre base : rien n\'est supprimé', () => {
    sql(BASE, "update temoin.temoin_essai set v = 'avant remise à zéro'");
    for (const plus of [['--pour-de-bon', '--remise-a-zero'], ['--pour-de-bon', '--remise-a-zero', '--confirmer', 'oui'], ['--pour-de-bon', '--remise-a-zero', '--confirmer', 'achats'],
      ['--remise-a-zero', '--confirmer', BASE], ['--pour-de-bon', '--remise-a-zero', '--confirmer', `${BASE} `], ['--pour-de-bon', '--couper-les-connexions'], ['--pour-de-bon', '--confirmer', BASE]]) {
      assert.equal(installer([...COMMUN, ...plus]).status, 2, plus.join(' '));
    }
    for (const b of INTERDITES) {
      assert.equal(installer(['--base', b, '--espace', ESPACE, '--pour-de-bon', '--remise-a-zero', '--confirmer', b]).status, 2, b);
    }
    assert.equal(sql(BASE, 'select v from temoin.temoin_essai'), 'avant remise à zéro');
    temoinsIntacts();
  });

  verifier('I-11 --remise-a-zero confirmée : la base d\'essai est supprimée, recréée et réinstallée ; les autres bases sont intactes', () => {
    const x = installer([...COMMUN, '--pour-de-bon', '--remise-a-zero', '--confirmer', BASE]);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(BASE, "select count(*) from pg_tables where tablename = 'temoin_essai'"), '0', 'le témoin a disparu avec l\'ancienne base');
    memeEmpreinte(empreinte(BASE), empreinteInstallee, 'après remise à zéro');
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage']) {
      assert.equal(sql('postgres', `select pg_has_role('${COMPTE}', '${role}', 'usage')::text || pg_has_role('${COMPTE}', '${role}', 'set')::text`), 'falsetrue', `${role} : inherit false, set true`);
    }
    temoinsIntacts();
  });

  verifier('I-12 --remise-a-zero avec une connexion ouverte : refusée sans --couper-les-connexions (base intacte), faite avec', () => {
    sql(BASE, "create schema temoin; create table temoin.temoin_essai (v text); insert into temoin.temoin_essai values ('encore là')");
    const tenue = spawnSync('sh', ['-c', `"${path.join(BIN, 'psql')}" -X -q -h "${racine}" -p ${port} -U ${ADMIN} -d ${BASE} -c "select pg_sleep(600)" >/dev/null 2>&1 & echo $!`], { encoding: 'utf8', env: ENV });
    try {
      for (let i = 0; i < 50 && sql('postgres', `select count(*) from pg_stat_activity where datname = '${BASE}'`) === '0'; i += 1) spawnSync('sleep', ['0.1']);
      const x = installer([...COMMUN, '--pour-de-bon', '--remise-a-zero', '--confirmer', BASE]);
      assert.equal(x.status, 1, x.stdout + x.stderr);
      assert.equal(sql(BASE, 'select v from temoin.temoin_essai'), 'encore là');
      const y = installer([...COMMUN, '--pour-de-bon', '--remise-a-zero', '--confirmer', BASE, '--couper-les-connexions']);
      assert.equal(y.status, 0, y.stdout + y.stderr);
      memeEmpreinte(empreinte(BASE), empreinteInstallee, 'après remise à zéro forcée');
    } finally {
      // La connexion tenue vise la base jetable ; si elle vit encore, c'est le serveur jetable qui la ferme à l'arrêt (pg_ctl stop -m fast).
      void tenue;
    }
  });

  }

  if (GROUPE === 'B') {
  installerLaBase();
  // ---------------------------------------------------------------- 5 bis. Instance PARTAGÉE avec une vraie base (--voisine-reelle, choix M1 du 05/12/2026)
  // Ici « achats » est créée dans l'instance jetable d'essai : une voisine témoin, que le programme ne doit jamais joindre ni changer.
  verifier('I-14 --voisine-reelle : refusée sans l\'option ; refusée si la voisine est absente, mal écrite, « postgres », une base d\'essai ou la cible ; refusée si une AUTRE vraie base existe', () => {
    creerVoisineAchats();
    const avant = appartenances();
    for (const plus of [[], ['--pour-de-bon'], ['--pour-de-bon', '--creer']]) {
      const x = installer([...COMMUN, ...plus]);
      assert.equal(x.status, 2, `sans option ${plus.join(' ')} : code ${x.status}\n${x.stdout}${x.stderr}`);
      assert.match(x.stdout, /Refus : cette instance contient une base applicative/);
    }
    for (const n of ['postgres', 'template1', 'achats ', 'achats\n', 'achats; drop database achats', "achats' or '1'='1", 'Achats', '', BASE, 'chevalier_ia_autreessai_db']) {
      const x = installer([...COMMUN, '--voisine-reelle', n, '--pour-de-bon']);
      assert.equal(x.status, 2, `voisine « ${n} » : code ${x.status}\n${x.stdout}${x.stderr}`);
      assert.match(x.stderr, /^Refus/, `voisine « ${n} »`);
    }
    // Un nom de bonne forme mais absent de l'instance (faute de frappe) : refus avant tout geste.
    const absent = installer([...COMMUN, '--voisine-reelle', 'chevalier_ia_absente_db', '--pour-de-bon']);
    assert.equal(absent.status, 2, absent.stdout + absent.stderr);
    assert.match(absent.stdout, /n'existe pas dans cette instance/);
    // La cible ne peut pas être la voisine.
    assert.equal(installer(['--base', 'achats', '--espace', ESPACE, '--voisine-reelle', 'achats', '--pour-de-bon']).status, 2);
    // Une SECONDE vraie base dans l'instance : l'exception ne couvre que la base nommée, pas celle-là.
    sql('postgres', 'create database chevalier_ia_autre_db');
    for (const plus of [[], ['--pour-de-bon']]) {
      const x = installer([...COMMUN, '--voisine-reelle', 'achats', ...plus]);
      assert.equal(x.status, 2, `autre vraie base : code ${x.status}\n${x.stdout}${x.stderr}`);
      assert.match(x.stdout, /Refus : cette instance contient une base applicative/);
    }
    sql('postgres', 'drop database chevalier_ia_autre_db');
    assert.equal(appartenances(), avant, 'aucune appartenance changée par un refus');
    voisineIntacte('après les refus');
  });

  verifier('I-15 --voisine-reelle achats : répétition à blanc puis installation, la voisine et les appartenances sont intactes ; rien n\'est joint à « achats »', () => {
    // Le journal du serveur (log_connections). On note ce qu'il contient AVANT : le témoin ne porte que sur les connexions des passages de cet essai.
    const journal = () => fs.readFileSync(path.join(racine, 'log'), 'utf8').split('\n').filter((l) => /connection authorized/.test(l));
    const duProgramme = () => journal().filter((l) => /installer-base-essai/.test(l));
    const dejaLues = duProgramme().length;
    const avant = appartenances();
    const a = installer([...COMMUN, '--voisine-reelle', 'achats']);
    assert.equal(a.status, 0, a.stdout + a.stderr);
    assert.match(a.stdout, /instance PARTAGÉE avec la VRAIE base « achats »/);
    assert.match(a.stdout, /Répétition à blanc réussie : RIEN n'a été écrit/);
    assert.equal(appartenances(), avant);
    // --pour-de-bon passe d'abord par la répétition à blanc.
    const x = installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /répétition à blanc[\s\S]*terminée par « commit »/);
    assert.equal(appartenances(), avant, 'mêmes appartenances, mêmes options, avant et après');
    voisineIntacte('après l\'installation');
    // Un rejeu complet reste sans effet sur la voisine.
    assert.equal(installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']).status, 0);
    assert.equal(appartenances(), avant);
    voisineIntacte('après le rejeu');
    // Le programme (application_name installer-base-essai) s'est connecté à la base d'essai et à « postgres », JAMAIS à « achats ».
    const ici = duProgramme().slice(dejaLues);
    const dans = (lignes, base) => lignes.filter((l) => new RegExp(`database=${base}( |$)`).test(l));
    const vers = (base) => dans(ici, base).length;
    // Trois passages ci-dessus : à blanc (1 connexion à la base), installation et rejeu (2 chacun) ; chacun interroge « postgres » 4 fois.
    assert.ok(vers(BASE) >= 5, `témoin : ${vers(BASE)} connexions du programme à la base d'essai journalisées`);
    assert.ok(vers('postgres') >= 12, `témoin : ${vers('postgres')} connexions du programme à « postgres » journalisées`);
    // Témoin du refus : une connexion à « achats » se voit dans ce journal (celles de voisineIntacte, qui ne sont pas du programme).
    assert.ok(dans(journal(), 'achats').length > 0, 'témoin : une connexion à achats est journalisée');
    assert.deepEqual(dans(duProgramme(), 'achats'), [], 'aucune connexion du programme à achats');
  });

  verifier('I-16 --voisine-reelle : une appartenance préexistante qui hérite (celle de la vraie porte) n\'est PAS touchée : ni refus, ni regrant, options inchangées', () => {
    sql('postgres', `grant porte to ${COMPTE} with inherit true, set true`);
    const avant = appartenances();
    for (const plus of [[], ['--pour-de-bon']]) {
      const x = installer([...COMMUN, '--voisine-reelle', 'achats', ...plus]);
      assert.equal(x.status, 0, `${plus.join(' ')} : code ${x.status}\n${x.stdout}${x.stderr}`);
    }
    assert.equal(appartenances(), avant, 'les options n\'ont pas été touchées');
    assert.equal(sql('postgres', `select pg_has_role('${COMPTE}', 'porte', 'usage')`), 't');
    voisineIntacte('après la préservation');
    sql('postgres', `grant porte to ${COMPTE} with inherit false, set true`);   // retour à l'état d'avant l'essai
  });

  verifier('I-16b appartenance posée par un AUTRE auteur du grant : respectée, sans doublon ; appartenance DISPARUE : refusée', () => {
    const lignes = () => sql('postgres', `select count(*) from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = 'porte' and c.rolname = '${COMPTE}'`);
    sql('postgres', `revoke porte from ${COMPTE}`);   // la ligne de l'installateur
    sql('postgres', `grant porte to ${COMPTE} with inherit false, set true`, 'plan_admin');   // une ligne d'un autre auteur (le compte est déjà membre)
    assert.equal(lignes(), '1');
    const x = installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(lignes(), '1', 'la ligne de l\'autre auteur existe déjà : l\'installateur n\'en ajoute pas, et ne la change pas');
    sql('postgres', `grant porte to ${COMPTE} with inherit false, set true`);   // retour à l'état d'avant l'essai : la ligne de l'installateur
    sql('postgres', `revoke porte from ${COMPTE}`, 'plan_admin');
    assert.equal(lignes(), '1');
    // Une appartenance qui DISPARAÎT pendant l'installation (sans --compte : rien ne la remet).
    assert.equal(jouerAvecEnPlus(null, { avecCompte: false }).status, 0, 'le même script sans geste en plus passe');
    const y = jouerAvecEnPlus(`revoke robot_courrier from ${COMPTE};`, { avecCompte: false });
    assert.notEqual(y.status, 0);
    assert.match(y.stderr, /a changé ou disparu/);
  });

  }

  if (GROUPE === 'C') {
  installerLaBase();
  creerVoisineAchats();   // faite par I-14 dans le groupe B
  // « plan » remplie comme quand I-8 l'avait faite avant I-18 : robot_lecture y a ses droits réels, qu'I-18 doit retirer avant de supprimer le rôle.
  sql('postgres', 'create database plan');
  jouerFichierParFichier();
  assert.ok(Number(sql('postgres', "select count(*) from pg_shdepend d join pg_database b on b.oid = d.dbid where b.datname = 'plan' and d.refobjid = 'robot_lecture'::regrole")) > 0, 'témoin : robot_lecture a des droits dans « plan »');
  verifier('I-17 --voisine-reelle : un compte qui n\'est PAS déjà membre de « porte » est refusé (code 2), aucune appartenance créée ; le script le refuse aussi', () => {
    sql('postgres', 'create role compte_neuf login', 'plan_admin');
    const avant = appartenances();
    for (const plus of [[], ['--pour-de-bon']]) {
      const x = installer(['--base', BASE, '--espace', ESPACE, '--compte', 'compte_neuf', '--voisine-reelle', 'achats', ...plus]);
      assert.equal(x.status, 2, `${plus.join(' ')} : code ${x.status}\n${x.stdout}${x.stderr}`);
      assert.match(x.stdout, /DÉJÀ être membre du rôle porte/);
    }
    assert.equal(appartenances(), avant, 'aucune appartenance créée');
    // Le script lui-même se protège (au cas où le contrôle de installer.js serait contourné) : exception avant la première migration.
    const migrations = fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort().map((f) => path.join(ICI, 'migrations', f));
    const script = path.join(racine, 'compte-neuf.sql');
    fs.writeFileSync(script, ecrireScript(migrations, { avecCompte: true, fin: 'commit', protegerAppartenances: true }));
    const y = psqlEn(ADMIN, BASE, ['-v', `base=${BASE}`, '-v', `espace=${ESPACE}`, '-v', 'compte=compte_neuf', '-f', script]);
    assert.notEqual(y.status, 0);
    assert.match(y.stderr, /n'est pas déjà membre du rôle porte/);
    assert.doesNotMatch(y.stderr, /001_socle/);
    assert.equal(appartenances(), avant);
    voisineIntacte('après le refus du compte neuf');
  });

  verifier('I-18 --voisine-reelle : appartenance nouvelle entre rôles existants, attribut ou réglage de rôle modifié = refus ; rôle créé dans la transaction (comme 058) = permis', () => {
    const refus = (gestes, motif) => {
      const x = jouerAvecEnPlus(gestes, { avecCompte: true });
      assert.notEqual(x.status, 0, gestes);
      assert.match(x.stderr, motif, gestes + ' => ' + x.stderr.split('\n').filter((l) => /ERROR/.test(l)).join(' ').slice(0, 300));
    };
    { const t = jouerAvecEnPlus(null, { avecCompte: true }); assert.equal(t.status, 0, 'témoin : le même script sans geste en plus passe ' + t.stderr.split('\n').filter((l) => /ERROR/.test(l)).join(' ')); }
    refus('grant robot_courrier to robot_reflets with inherit true, set true;', /NOUVELLE/);
    refus('grant porte to robot_reflets with inherit false, set false;', /NOUVELLE/);
    refus(`grant porte to ${COMPTE} with inherit true, set true;`, /a changé/);   // un geste d'une migration qui changerait une appartenance existante
    refus('alter role porte connection limit 5;', /changé d'attributs/);
    refus('alter role robot_lecture login;', /changé d'attributs/);
    refus("alter role robot_reflets set work_mem = '8MB';", /changé d'attributs/);
    // Un rôle créé dans la transaction peut recevoir des appartenances (c'est le cas de 058 : robot_reflets vers robot_lecture).
    assert.equal(jouerAvecEnPlus('create role r_neuf nologin; grant porte to r_neuf; grant r_neuf to robot_reflets with inherit false, set false;', { avecCompte: true }).status, 0);
    // Cas réel de 058 : robot_lecture n'existe plus, la réinstallation le recrée avec son appartenance (sans héritage ni set) : permis.
    for (const b of [BASE, 'plan']) sql(b, 'drop owned by robot_lecture', 'plan_admin');
    sql('postgres', 'drop role robot_lecture', 'plan_admin');
    assert.equal(roleExiste('robot_lecture'), false);
    const x = installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql('postgres', "select pg_has_role('robot_lecture', 'robot_reflets', 'member')"), 't', '058 : robot_reflets reste membre de robot_lecture');
    assert.equal(sql('postgres', "select inherit_option::text || set_option::text from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = 'robot_reflets' and c.rolname = 'robot_lecture'"), 'falsefalse');
    voisineIntacte('après 058 rejouée');
  });

  verifier('I-19 --voisine-reelle sur l\'état RÉEL de la vraie porte : le compte hérite déjà de porte et robot_reflets (inherit true) : ces appartenances ne sont pas touchées, les quatre manquantes sont créées', () => {
    const ligne = (role) => sql('postgres', `select coalesce(string_agg(admin_option::text || inherit_option::text || set_option::text, ','), 'absent') from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = '${role}' and c.rolname = '${COMPTE}'`);
    // L'état mesuré sur l'instance partagée : porte et robot_reflets avec inherit true, set true ; ni robot_courrier ni robot_lecture ; robot_lecture vers robot_reflets sans héritage ni set.
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage']) sql('postgres', `revoke ${role} from ${COMPTE}`);
    for (const role of ['porte', 'robot_reflets']) sql('postgres', `grant ${role} to ${COMPTE} with inherit true, set true`);
    sql('postgres', 'revoke robot_reflets from robot_lecture; grant robot_reflets to robot_lecture with inherit false, set false');
    assert.deepEqual(['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'].map(ligne), ['falsetruetrue', 'falsetruetrue', 'absent', 'absent', 'absent', 'absent']);
    const lectureRobot = () => sql('postgres', "select inherit_option::text || set_option::text from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = 'robot_reflets' and c.rolname = 'robot_lecture'");
    const avant = appartenances();
    const a = installer([...COMMUN, '--voisine-reelle', 'achats']);
    assert.equal(a.status, 0, a.stdout + a.stderr);
    assert.equal(appartenances(), avant, 'à blanc : rien n\'est écrit');
    const x = installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.deepEqual(['porte', 'robot_reflets'].map(ligne), ['falsetruetrue', 'falsetruetrue'], 'les options préexistantes sont inchangées (inherit reste true)');
    assert.deepEqual(['robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'].map(ligne), ['falsefalsetrue', 'falsefalsetrue', 'falsefalsetrue', 'falsefalsetrue'], 'les quatre manquantes sont créées : inherit false, set true');
    assert.equal(lectureRobot(), 'falsefalse', 'robot_lecture vers robot_reflets : inchangé');
    voisineIntacte('après l\'état réel');
    // Un rejeu ne change plus rien.
    const apres = appartenances();
    assert.equal(installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']).status, 0);
    assert.equal(appartenances(), apres);
    sql('postgres', 'drop database achats with (force)');
  });

  }

  if (GROUPE === 'D') {
  installerLaBase();
  // ---------------------------------------------------------------- 5b. Le SUIVI DES MIGRATIONS (migration 119, décision de Jérôme du 18/12/2026)
  const migrationsDuDepot = fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort();
  const sha = (f) => createHash('sha256').update(fs.readFileSync(path.join(ICI, 'migrations', f))).digest('hex');
  const ETAT = path.join(ICI, 'etat-migrations.js');
  const RATTRAPAGE = path.join(ICI, 'rattrapage-suivi-migrations.js');
  const lancerNode = (script, args, env = ENV_INSTALLER) => {
    const x = entier(spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env, maxBuffer: SORTIE_MAX }));
    sorties.push(x.stdout, x.stderr);
    return x;
  };
  const jouerSur = (base) => {
    for (const f of migrationsDuDepot) {
      const x = psqlEn(ADMIN, base, ['-f', path.join(ICI, 'migrations', f)]);
      if (x.status) throw new Error(`${f} : ${x.stderr}`);
    }
  };
  const SUIVI = 'outillage.suivi_migrations';

  verifier('I-20 l\'installation écrit UNE ligne par migration, avec l\'empreinte SHA-256 de son fichier, installateur « installateur », une date, une durée', () => {
    const x = installer([...COMMUN, '--pour-de-bon', '--remise-a-zero', '--confirmer', BASE]);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /suivi des migrations : \d+ lignes écrites/);
    assert.equal(sql(BASE, `select count(*) from ${SUIVI}`), String(migrationsDuDepot.length), 'une ligne par migration');
    const lignes = sql(BASE, `select numero || '|' || fichier || '|' || empreinte_sha256 || '|' || installateur || '|' || (installe_le is not null) || '|' || coalesce(duree_ms >= 0, false) || '|' || nb_installations from ${SUIVI} order by numero`).split('\n');
    assert.equal(lignes.length, migrationsDuDepot.length);
    lignes.forEach((l, i) => {
      const f = migrationsDuDepot[i];
      assert.equal(l, `${Number(f.slice(0, 3))}|${f}|${sha(f)}|installateur|true|true|1`, f);
    });
    assert.match(sql(BASE, `select version_outil from ${SUIVI} where numero = 119`), /^([0-9a-f]{7,40}(\+modifie)?)?$/, 'version = commit du dépôt, « +modifie » si des fichiers ne sont pas commités (ou vide hors git)');
    // L'empreinte est stable : la même du fichier, deux fois (et la table ne porte aucune donnée métier : seulement ces colonnes).
    assert.equal(sha(migrationsDuDepot[0]), sha(migrationsDuDepot[0]));
    assert.equal(sql(BASE, `select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema = 'outillage' and table_name = 'suivi_migrations'`),
      'numero,fichier,empreinte_sha256,installe_le,installateur,version_outil,duree_ms,nb_installations,rejouee_le,note,enregistre_le');
  });

  verifier('I-21 --etat (lecture seule) : tout est « installée » ; la lecture n\'écrit rien et refuse de s\'combiner avec une option qui écrit', () => {
    const avant = sql(BASE, `select md5(string_agg(t::text, ',' order by numero)) from ${SUIVI} t`);
    const x = installer(['--base', BASE, '--espace', ESPACE, '--etat']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, new RegExp(`Résumé : ${migrationsDuDepot.length} installée\\(s\\) \\(dont 0 par rattrapage, date inconnue\\), 0 absente\\(s\\), 0 modifiée\\(s\\), 0 inconnue\\(s\\)`));
    assert.equal(sql(BASE, `select md5(string_agg(t::text, ',' order by numero)) from ${SUIVI} t`), avant, 'rien n\'a changé');
    for (const plus of [['--pour-de-bon'], ['--creer'], ['--remise-a-zero'], ['--compte', COMPTE], ['--voisine-reelle', 'achats']]) {
      assert.equal(installer([...COMMUN.slice(0, 4), '--etat', ...plus]).status, 2, plus.join(' '));
    }
    // Le programme autonome (vraies bases) : même résultat, même lecture seule.
    const y = lancerNode(ETAT, ['--base', BASE, '--tout']);
    assert.equal(y.status, 0, y.stdout + y.stderr);
    assert.match(y.stdout, /119  installée/);
    for (const mauvais of ['postgres', 'achats; drop table x', 'chevalier_ia_X_db', '']) assert.equal(lancerNode(ETAT, ['--base', mauvais]).status, 2, mauvais);
    assert.equal(lancerNode(ETAT, ['--base', BASE, '--ecrire']).status, 2, 'aucune option qui écrit');
  });

  verifier('I-22 --etat détecte : installée, MODIFIÉE (empreinte changée), INCONNUE (ligne sans fichier), ABSENTE (fichier sans ligne) ; une ligne ne se supprime pas', () => {
    // Pas de suppression, même pour le propriétaire (déclencheurs).
    const del = psqlEn(ADMIN, BASE, ['-c', `delete from ${SUIVI} where numero = 5`]);
    assert.notEqual(del.status, 0); assert.match(del.stderr, /ne se supprime pas/);
    const tr = psqlEn(ADMIN, BASE, ['-c', `truncate ${SUIVI}`]);
    assert.notEqual(tr.status, 0); assert.match(tr.stderr, /ne se supprime pas/);
    const faux = 'a'.repeat(64);
    sql(BASE, `update ${SUIVI} set empreinte_sha256 = '${faux}' where numero = 10`);                                       // modifiée
    sql(BASE, `insert into ${SUIVI} (numero, fichier, empreinte_sha256, installe_le, installateur) values (998, '998_fantome.sql', '${faux}', now(), 'installateur')`);   // inconnue
    sql(BASE, `alter table ${SUIVI} disable trigger suivi_migrations_pas_de_suppression`);
    sql(BASE, `delete from ${SUIVI} where numero = 20`);                                                                     // absente
    sql(BASE, `alter table ${SUIVI} enable trigger suivi_migrations_pas_de_suppression`);
    const x = installer(['--base', BASE, '--espace', ESPACE, '--etat']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /010  MODIFIÉE depuis l'installation/);
    assert.match(x.stdout, /998  INCONNUE/);
    assert.match(x.stdout, /020  ABSENTE/);
    assert.match(x.stdout, new RegExp(`Résumé : ${migrationsDuDepot.length - 2} installée\\(s\\) \\(dont 0 par rattrapage, date inconnue\\), 1 absente\\(s\\), 1 modifiée\\(s\\), 1 inconnue\\(s\\)`));
    assert.doesNotMatch(x.stdout, /\n  005 /, 'une migration installée sans anomalie n\'est pas listée (sans --tout)');
  });

  verifier('I-23 REJEU : nombre d\'installations +1, date du rejeu, première date gardée, une seule ligne par migration', () => {
    const avant = sql(BASE, `select installe_le::text from ${SUIVI} where numero = 30`);
    const x = installer([...COMMUN, '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(BASE, `select installe_le::text || '|' || nb_installations || '|' || (rejouee_le is not null) from ${SUIVI} where numero = 30`), `${avant}|2|true`);
    assert.equal(sql(BASE, `select count(*) from ${SUIVI} where numero = 30`), '1');
    // La ligne « modifiée » de 10 a été remise à l'empreinte du fichier par le rejeu ; la ligne « absente » (20) est revenue.
    assert.equal(sql(BASE, `select empreinte_sha256 from ${SUIVI} where numero = 10`), sha(migrationsDuDepot.find((f) => f.startsWith('010_'))));
    assert.equal(sql(BASE, `select count(*) from ${SUIVI} where numero = 20`), '1');
  });

  verifier('I-24 DROITS : aucun droit pour porte, robot_reflets, robot_courrier, robot_lecture, indicateurs ni le compte de connexion ; le propriétaire seul écrit', () => {
    for (const q of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage', 'indicateurs', COMPTE]) {
      for (const p of ['select', 'insert', 'update', 'delete', 'truncate']) assert.equal(sql(BASE, `select has_table_privilege('${q}', '${SUIVI}', '${p}')`), 'f', `${q} ${p}`);
      assert.equal(sql(BASE, `select has_schema_privilege('${q}', 'outillage', 'usage')`), 'f', `${q} usage du schéma`);
      for (const fn of ['suivi_enregistrer(integer, text, text, timestamptz, text, text)', 'suivi_rattraper(integer, text, text, text)']) {
        assert.equal(sql(BASE, `select has_function_privilege('${q}', 'outillage.${fn}', 'execute')`), 'f', `${q} ${fn}`);
      }
    }
    // Pour de vrai : le rôle de la porte, une fois endossé, ne voit même pas le schéma.
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage']) {
      const x = psqlEn(COMPTE, BASE, ['-c', `set role ${role}; select count(*) from ${SUIVI}`]);
      assert.notEqual(x.status, 0, role); assert.match(x.stderr, /permission denied for schema outillage/, role);
    }
    assert.equal(sql(BASE, `select count(*) from information_schema.table_privileges where table_schema = 'outillage' and grantee <> '${ADMIN}'`), '0', 'aucun droit accordé à quiconque');
  });

  verifier('I-25 une migration qui ÉCHOUE n\'écrit aucune ligne (même transaction) ; un script réussi les écrit toutes', () => {
    sql('postgres', 'create database chevalier_ia_cassureessai_db');
    const tmp = path.join(racine, 'migs'); fs.mkdirSync(tmp, { recursive: true });
    // Une « migration » de remplacement qui pose le minimum que les gestes de fin d'installation lisent (aucune vraie migration n'est jouée sur cette base).
    fs.writeFileSync(path.join(tmp, '998_bonne.sql'), `create table public.registre_tables (x int); insert into public.registre_tables values (1);
create table public.mode_emploi_champs (x int); insert into public.mode_emploi_champs values (1);
create table public.courrier_etiquettes (x int); insert into public.courrier_etiquettes select generate_series(1, 3);
create function public.preparer_espace(text) returns void language sql as 'select';
create function public.courrier_preparer_espace(text) returns void language sql as 'select';
`);
    fs.writeFileSync(path.join(tmp, '999_cassee.sql'), 'select 1/0;\n');
    const socle = path.join(ICI, 'migrations', '119_suivi_migrations.sql');
    const jouerScript = (fichiers, fin, nom) => {
      const empreintes = Object.fromEntries(fichiers.map((f) => [f, createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));
      const script = path.join(racine, nom);
      fs.writeFileSync(script, ecrireScript(fichiers, { avecCompte: false, fin, suivi: { version: null, empreintes } }));
      return psqlEn(ADMIN, 'chevalier_ia_cassureessai_db', ['-v', 'base=chevalier_ia_cassureessai_db', '-v', 'espace=cassureessai', '-f', script]);
    };
    // 1. La 2e migration échoue : la table n'existe même pas (tout est annulé, la table de suivi comprise).
    let x = jouerScript([socle, path.join(tmp, '998_bonne.sql'), path.join(tmp, '999_cassee.sql')], 'commit', 'cassee.sql');
    assert.notEqual(x.status, 0); assert.match(x.stderr, /division by zero/);
    assert.equal(sql('chevalier_ia_cassureessai_db', "select to_regclass('outillage.suivi_migrations') is null"), 't', 'aucune ligne, aucune table');
    // 2. Sans la cassée, avec « rollback » (à blanc) : rien n'est écrit non plus.
    x = jouerScript([socle, path.join(tmp, '998_bonne.sql')], 'rollback', 'blanc.sql');
    assert.equal(x.status, 0, x.stderr);
    assert.equal(sql('chevalier_ia_cassureessai_db', "select to_regclass('outillage.suivi_migrations') is null"), 't', 'à blanc : rien d\'écrit');
    // 3. Avec « commit » : les deux lignes (119 et 998) sont là, 119 s'est enregistrée elle-même.
    x = jouerScript([socle, path.join(tmp, '998_bonne.sql')], 'commit', 'bonne.sql');
    assert.equal(x.status, 0, x.stderr);
    assert.equal(sql('chevalier_ia_cassureessai_db', `select string_agg(numero::text, ',' order by numero) from ${SUIVI}`), '119,998');
  });

  verifier('I-26 base ANCIENNE (sans la table) : --etat le dit ; l\'installateur la crée d\'abord et enregistre toutes les migrations ; à blanc : rien n\'est créé', () => {
    const B = 'chevalier_ia_vieilleessai_db';
    sql('postgres', `create database ${B}`);
    for (const f of migrationsDuDepot.filter((x) => !x.startsWith('119_'))) {
      const r = psqlEn(ADMIN, B, ['-f', path.join(ICI, 'migrations', f)]);
      if (r.status) throw new Error(`${f} : ${r.stderr}`);
    }
    assert.equal(sql(B, "select to_regclass('outillage.suivi_migrations') is null"), 't');
    const args = ['--base', B, '--espace', 'vieilleessai'];
    let x = installer([...args, '--etat']);
    assert.equal(x.status, 0, x.stdout + x.stderr); assert.match(x.stdout, /la table de suivi \(outillage\.suivi_migrations\) n'existe pas encore/);
    x = installer(args);
    assert.equal(x.status, 0, x.stdout + x.stderr); assert.match(x.stdout, /suivi des migrations : \d+ lignes seraient écrites/);
    assert.equal(sql(B, "select to_regclass('outillage.suivi_migrations') is null"), 't', 'à blanc : la table n\'est pas créée');
    x = installer([...args, '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(B, `select count(*) from ${SUIVI}`), String(migrationsDuDepot.length));
  });

  verifier('I-27 RATTRAPAGE : lecture seule par défaut ; --ecrire n\'enregistre que les migrations dont TOUS les objets existent, sans date ; rejouable ; objet manquant = non enregistrée', () => {
    const B = 'chevalier_ia_rattrapessai_db';
    sql('postgres', `create database ${B}`);
    jouerSur(B);
    sql(B, 'drop index public.articles_fournisseur_code_fourre_tout');   // un objet de 073 disparaît : 073 ne doit PAS être enregistrée
    const args = ['--base', B];
    assert.equal(sql(B, `select count(*) from ${SUIVI}`), '0', 'jouée fichier par fichier : aucune ligne');
    let x = lancerNode(RATTRAPAGE, args);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /LECTURE SEULE : rien n'a été écrit/);
    assert.match(x.stdout, /073  PAS enregistrée : il manque en base 1 objet\(s\)/);
    assert.equal(sql(B, `select count(*) from ${SUIVI}`), '0', 'lecture seule : toujours aucune ligne');
    x = lancerNode(RATTRAPAGE, [...args, '--ecrire']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /ÉCRIT : \d+ ligne\(s\) de rattrapage/);
    const n1 = Number(sql(B, `select count(*) from ${SUIVI}`));
    assert.ok(n1 > 80 && n1 < migrationsDuDepot.length, `${n1} lignes`);
    assert.equal(sql(B, `select count(*) from ${SUIVI} where installe_le is not null or installateur <> 'rattrapage' or duree_ms is not null`), '0', 'jamais de date inventée');
    assert.equal(sql(B, `select count(*) from ${SUIVI} where numero = 73`), '0', '073 : objet manquant, non enregistrée');
    // Preuve réelle seulement : 018 et 095 ne font que « create or replace » d'objets créés plus tôt : « non vérifiables », jamais enregistrées d'office.
    assert.equal(sql(B, `select count(*) from ${SUIVI} where numero in (18, 26, 95)`), '0', 'create or replace seul : aucune preuve, pas de ligne');
    assert.match(x.stdout, /018  PAS enregistrée : aucun objet vérifiable/);
    assert.equal(sql(B, `select count(*) from ${SUIVI} where numero = 119`), '1', '119 s\'enregistre en rattrapage');
    const empreintes = sql(B, `select numero || '|' || empreinte_sha256 from ${SUIVI} order by numero`).split('\n');
    for (const l of empreintes) { const [num, e] = l.split('|'); assert.equal(e, sha(migrationsDuDepot.find((f) => Number(f.slice(0, 3)) === Number(num)))); }
    // Rejouable : un deuxième passage ne change rien (même contenu, aucune ligne en plus).
    const photo = sql(B, `select md5(string_agg(t::text, ',' order by numero)) from ${SUIVI} t`);
    x = lancerNode(RATTRAPAGE, [...args, '--ecrire']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(B, `select md5(string_agg(t::text, ',' order by numero)) from ${SUIVI} t`), photo, 'deuxième passage : identique');
    // Les migrations sans objet vérifiable ne sont pas enregistrées d'office, mais --accepter les enregistre (avec sa note).
    const nonVerif = [...x.stdout.matchAll(/^\s+(\d{3})  PAS enregistrée : aucun objet vérifiable/gm)].map((m) => m[1]);
    assert.ok(nonVerif.includes('007'), 'la 007 (droits) n\'est pas vérifiable');
    assert.equal(sql(B, `select count(*) from ${SUIVI} where numero = 7`), '0');
    x = lancerNode(RATTRAPAGE, [...args, '--accepter', '007', '--ecrire']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.equal(sql(B, `select note from ${SUIVI} where numero = 7`), 'rattrapage : acceptée sans preuve (décision humaine)');
    // L'état : les lignes de rattrapage sont « installées (date inconnue) », 073 est « absente ».
    x = lancerNode(ETAT, args);
    assert.match(x.stdout, /073  ABSENTE/);
    assert.match(x.stdout, /dont \d+ par rattrapage, date inconnue/);
    // Refus : mauvais nom de base, option inconnue, --accepter mal écrit.
    // Écrire sur une base qui n'est pas d'essai exige --confirmer <nom exact> (refus avant toute connexion).
    const reelle = ['--base', 'chevalier_ia_rattrap_db', '--ecrire'];
    assert.equal(lancerNode(RATTRAPAGE, reelle).status, 2, 'vraie base sans --confirmer');
    assert.equal(lancerNode(RATTRAPAGE, [...reelle, '--confirmer', 'chevalier_ia_autre_db']).status, 2, 'mauvais nom confirmé');
    for (const mauvais of [['--base', 'postgres'], [...args, '--force'], [...args, '--accepter', 'sept'], [...args, '--accepter', '7']]) assert.equal(lancerNode(RATTRAPAGE, mauvais).status, 2, mauvais.join(' '));
  });

  verifier('I-29 INSTALLATION À LA MAIN : le programme imprime la commande (lecture seule) ; jouée telle quelle, elle installe ET inscrit la ligne « manuel » datée, dans une seule transaction', () => {
    const COMMANDE = path.join(path.dirname(INSTALLER), 'commande-installation-manuelle.js');
    const B = 'chevalier_ia_manuelessai_db';
    sql('postgres', `create database ${B}`);
    const x = lancerNode(COMMANDE, ['--migration', '119', '--base', B]);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.match(x.stdout, /suivi_enregistrer\(119, '119_suivi_migrations\.sql', '[0-9a-f]{64}', null, .*'manuel'\);/);
    assert.match(x.stdout, /-1 -d chevalier_ia_manuelessai_db -f /);
    assert.equal(sql(B, "select to_regclass('outillage.suivi_migrations') is null"), 't', 'imprimer ne crée rien');
    for (const mauvais of [['--migration', '119'], ['--base', B], ['--migration', 'x', '--base', B], ['--migration', '999', '--base', B], ['--migration', '119', '--base', 'postgres']]) {
      assert.equal(lancerNode(COMMANDE, mauvais).status, 2, mauvais.join(' '));
    }
    // On joue les arguments exacts que la commande imprimée donne à psql (même module : ce que le programme imprime est ce qu'il calcule).
    const { argumentsPsql } = createRequire(import.meta.url)('./commande-installation-manuelle.js');
    const psqlArgs = argumentsPsql({ migration: '119', base: B }).args;
    const j = psqlArgs.indexOf('-d');
    const r = psqlEn(ADMIN, B, [...psqlArgs.slice(0, j), ...psqlArgs.slice(j + 2)]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(sql(B, `select installateur || '|' || (installe_le is not null) || '|' || (duree_ms is null) || '|' || empreinte_sha256 from ${SUIVI} where numero = 119`), `manuel|true|true|${sha(migrationsDuDepot.find((f) => f.startsWith('119_')))}`);
  });

  verifier('I-28 RATTRAPAGE sans la table (119 pas installée) : il le dit et n\'écrit rien', () => {
    const B = 'chevalier_ia_sanstableessai_db';
    sql('postgres', `create database ${B}`);
    const x = lancerNode(RATTRAPAGE, ['--base', B, '--ecrire']);
    assert.equal(x.status, 1, x.stdout + x.stderr);
    assert.match(x.stdout, /installer d'abord la migration 119/);
    assert.equal(sql(B, "select to_regclass('outillage.suivi_migrations') is null"), 't');
  });

  }

  // ---------------------------------------------------------------- 6. Le secret
  verifier('I-13 le mot de passe n\'apparaît dans aucune sortie, ni dans les arguments de psql', () => {
    // Témoin : un seuil par groupe (deux sorties, stdout et stderr, par programme lancé). A en lance 127, B 24, C 7, D 37.
    const attendues = { A: 250, B: 48, C: 14, D: 70 }[GROUPE];
    assert.ok(sorties.length >= attendues, `${sorties.length} sorties lues, au moins ${attendues} attendues`);
    for (const s of sorties) assert.ok(!String(s).includes(FAUX_SECRET), 'mot de passe affiché');
    const source = fs.readFileSync(INSTALLER, 'utf8');
    assert.match(source, /envPsql\.PGPASSWORD = cx\.motDePasse/);
    assert.doesNotMatch(source, /['"`]-W['"`]|--password|postgres(ql)?:\/\//);
  });
} catch (e) {
  echecs += 1;
  console.error(`\n${e.stack || e.message}`);
} finally {
  // Arrêt des DEUX serveurs jetables (pg_ctl stop -D, jamais de kill) puis effacement des seuls dossiers temporaires créés ci-dessus.
  for (const j of [jetable, jetableT]) if (!j.ranger()) echecs += 1;
}
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : `\nGroupe ${GROUPE} vert.`);
process.exit(echecs ? 1 : 0);
