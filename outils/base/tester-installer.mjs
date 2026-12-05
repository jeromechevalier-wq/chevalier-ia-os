#!/usr/bin/env node
// Essaie outils/base/installer.js (l'installation d'une BASE D'ESSAI) contre un PostgreSQL 17 JETABLE du Mac, comme tester.js et tester-porte.mjs.
// Lancé à part (pas dans la coche des tests) :   node outils/base/tester-installer.mjs
// Même prudence que tester.js : refuse PGHOST / DATABASE_URL, prise locale seulement (listen_addresses vide), arrêt par « pg_ctl stop -D », effacement du
// seul dossier temporaire créé. AUCUNE base réelle n'est jointe : installer.js reçoit INSTALLER_HOTE = le dossier de la prise locale du serveur jetable.
// Tout est joué « comme Cloud SQL » : le compte qui installe (admin_cloudsql) n'est NI superutilisateur NI BYPASSRLS (createrole et createdb seulement).
// Les refus qui ne demandent aucune base (noms, arguments, connexion) sont aussi dans tests/base-installer.test.js (coche « Tests »).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const INSTALLER = path.join(ICI, 'installer.js');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });

// DEUX serveurs jetables : l'instance d'ESSAI (elle ne contient que des bases d'essai, comme l'exige installer.js) et une instance « VOISINE » qui porte
// des bases témoins qui ne sont PAS des bases d'essai (« achats », « chevalier_ia_demo_db »…) : rien ne doit jamais y être touché.
const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-'));
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 2400);
const racineT = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
const portT = port + 2450;
const { ecrireScript } = createRequire(import.meta.url)('./installer.js');
const ADMIN = 'admin_cloudsql';
const BASE = 'chevalier_ia_demoessai_db';
const ESPACE = 'demoessai';
const COMPTE = 'porte_fn';
// Un faux mot de passe, reconnaissable : il ne doit apparaître dans AUCUNE sortie (l'authentification locale est « trust », il n'ouvre rien).
const FAUX_SECRET = 'FAUX-mot-de-passe-7f3a9c1e';
let demarre = false;
let demarreT = false;
let echecs = 0;
const sorties = [];

function verifier(nom, fn) {
  try { fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); }
}

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c log_connections=on`]);
  if (r.status) throw new Error(r.stderr);
  demarre = true;
  r = lancer('initdb', ['-D', path.join(racineT, 'd'), '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', path.join(racineT, 'd'), '-w', '-l', path.join(racineT, 'log'), '-o', `-k "${racineT}" -p ${portT} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  demarreT = true;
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
  for (const outil of [sql, sqlT]) {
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
  for (const b of INTERDITES) { sqlT('postgres', `create database ${b}`); sqlT(b, "create table temoin (v text); insert into temoin values ('intact')"); }
  const temoinsIntacts = () => {
    for (const b of INTERDITES) {
      assert.equal(sqlT(b, 'select v from temoin'), 'intact', `témoin de ${b}`);
      assert.equal(sqlT(b, "select count(*) from pg_tables where schemaname = 'public'"), '1', `${b} : aucune table en plus`);
    }
    assert.equal(sqlT('postgres', "select count(*) from pg_tables where schemaname = 'public'"), '0', 'postgres (voisine) : aucune table');
    assert.equal(sqlT('postgres', "select count(*) from pg_database where datname ~ 'essai_db$'"), '0', 'aucune base d\'essai créée dans l\'instance voisine');
    assert.equal(sqlT('postgres', "select count(*) from pg_roles where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture')"), '0', 'aucun rôle créé dans l\'instance voisine');
    assert.equal(sqlT('postgres', `select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = '${COMPTE}'`), '0', 'le compte n\'est membre de rien dans l\'instance voisine');
  };
  const ENV_VOISINE = { ...ENV, PG_BIN: BIN, INSTALLER_HOTE: racineT, INSTALLER_PORT: String(portT), INSTALLER_UTILISATEUR: ADMIN, INSTALLER_MOT_DE_PASSE: FAUX_SECRET };

  const ENV_INSTALLER = { ...ENV, PG_BIN: BIN, INSTALLER_HOTE: racine, INSTALLER_PORT: String(port), INSTALLER_UTILISATEUR: ADMIN, INSTALLER_MOT_DE_PASSE: FAUX_SECRET };
  const installer = (args, env = ENV_INSTALLER) => {
    const x = spawnSync(process.execPath, [INSTALLER, ...args], { encoding: 'utf8', env });
    sorties.push(x.stdout, x.stderr);
    return x;
  };
  const nbTables = (base) => sql(base, "select count(*) from pg_tables where schemaname = 'public'");
  const roleExiste = (nom) => sql('postgres', `select count(*) from pg_roles where rolname = '${nom}'`) === '1';
  const membre = (role) => sql('postgres', `select pg_has_role('${COMPTE}', '${role}', 'member')`) === 't';
  const COMMUN = ['--base', BASE, '--espace', ESPACE, '--compte', COMPTE];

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
    for (const role of ['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) assert.equal(roleExiste(role), false, `rôle ${role} resté`);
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
  const empreinte = (base) => {
    const x = psqlEn(ADMIN, base, ['-f', path.join(ICI, 'empreinte-schema.sql')]);
    if (x.status) throw new Error(x.stderr);
    return x.stdout;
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
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture']) assert.equal(membre(role), true, `membre de ${role}`);
    assert.equal(membre('indicateurs'), false, 'pas membre de indicateurs');
    // « with inherit false, set true » : le compte (créé SANS noinherit) n'hérite d'aucun droit ; sans « set role », il ne lit rien.
    assert.equal(sql('postgres', `select rolinherit from pg_roles where rolname = '${COMPTE}'`), 't', 'le compte lui-même hérite par défaut (la preuve porte sur le grant)');
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture']) {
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

  // La référence : la base « plan », où les migrations sont jouées une par une, comme le fait tester.js (aucune transaction commune).
  const jouerFichierParFichier = () => {
    for (const f of fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) {
      const x = psqlEn(ADMIN, 'plan', ['-f', path.join(ICI, 'migrations', f)]);
      if (x.status) throw new Error(`${f} : ${x.stderr}`);
    }
  };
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
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture']) {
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

  // ---------------------------------------------------------------- 5 bis. Instance PARTAGÉE avec une vraie base (--voisine-reelle, choix M1 du 05/12/2026)
  // Ici « achats » est créée dans l'instance jetable d'essai : une voisine témoin, que le programme ne doit jamais joindre ni changer.
  const appartenances = () => sql('postgres', "select coalesce(string_agg(x, ',' order by x), '') from (select roleid::regrole || '>' || member::regrole || '/' || grantor::regrole || ':' || admin_option || inherit_option || set_option as x from pg_auth_members) t");
  const voisineIntacte = (quand) => {
    assert.equal(sql('achats', 'select v from temoin'), 'intact', `${quand} : témoin d'achats`);
    assert.equal(sql('achats', "select count(*) from pg_tables where schemaname = 'public'"), '1', `${quand} : achats n'a aucune table en plus`);
  };
  verifier('I-14 --voisine-reelle : refusée sans l\'option ; refusée si la voisine est absente, mal écrite, « postgres », une base d\'essai ou la cible ; refusée si une AUTRE vraie base existe', () => {
    sql('postgres', 'create database achats');
    sql('achats', "create table temoin (v text); insert into temoin values ('intact')");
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
    // Le journal du serveur (log_connections) : le programme (application_name installer-base-essai) s'est connecté à la base d'essai et à « postgres », JAMAIS à « achats ».
    const journal = fs.readFileSync(path.join(racine, 'log'), 'utf8').split('\n').filter((l) => /connection authorized/.test(l) && /installer-base-essai/.test(l));
    assert.ok(journal.some((l) => l.includes(`database=${BASE}`)), 'témoin : les connexions du programme sont bien journalisées');
    assert.ok(journal.length > 10, `${journal.length} connexions du programme lues`);
    assert.deepEqual(journal.filter((l) => /database=achats/.test(l)), [], 'aucune connexion du programme à achats');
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

  // Les cas qu'on ne peut pas provoquer par installer.js (un geste ajouté à la fin des migrations) : le MÊME script que celui d'installer.js, joué à blanc,
  // avec un fichier de plus après les vraies migrations.
  const jouerAvecEnPlus = (sqlEnPlus, { avecCompte }) => {
    const migrations = fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort().map((f) => path.join(ICI, 'migrations', f));
    if (sqlEnPlus) { const en = path.join(racine, 'z-en-plus.sql'); fs.writeFileSync(en, sqlEnPlus); migrations.push(en); }
    const script = path.join(racine, 'avec-en-plus.sql');
    fs.writeFileSync(script, ecrireScript(migrations, { avecCompte, fin: 'rollback', protegerAppartenances: true }));
    return psqlEn(ADMIN, BASE, ['-v', `base=${BASE}`, '-v', `espace=${ESPACE}`, '-v', `compte=${COMPTE}`, '-f', script]);
  };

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

  verifier('I-19 --voisine-reelle sur l\'état RÉEL de la vraie porte : le compte hérite déjà de porte et robot_reflets (inherit true) : ces appartenances ne sont pas touchées, les deux manquantes sont créées', () => {
    const ligne = (role) => sql('postgres', `select coalesce(string_agg(admin_option::text || inherit_option::text || set_option::text, ','), 'absent') from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = '${role}' and c.rolname = '${COMPTE}'`);
    // L'état mesuré sur l'instance partagée : porte et robot_reflets avec inherit true, set true ; ni robot_courrier ni robot_lecture ; robot_lecture vers robot_reflets sans héritage ni set.
    for (const role of ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture']) sql('postgres', `revoke ${role} from ${COMPTE}`);
    for (const role of ['porte', 'robot_reflets']) sql('postgres', `grant ${role} to ${COMPTE} with inherit true, set true`);
    sql('postgres', 'revoke robot_reflets from robot_lecture; grant robot_reflets to robot_lecture with inherit false, set false');
    assert.deepEqual(['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture'].map(ligne), ['falsetruetrue', 'falsetruetrue', 'absent', 'absent']);
    const lectureRobot = () => sql('postgres', "select inherit_option::text || set_option::text from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = 'robot_reflets' and c.rolname = 'robot_lecture'");
    const avant = appartenances();
    const a = installer([...COMMUN, '--voisine-reelle', 'achats']);
    assert.equal(a.status, 0, a.stdout + a.stderr);
    assert.equal(appartenances(), avant, 'à blanc : rien n\'est écrit');
    const x = installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']);
    assert.equal(x.status, 0, x.stdout + x.stderr);
    assert.deepEqual(['porte', 'robot_reflets'].map(ligne), ['falsetruetrue', 'falsetruetrue'], 'les options préexistantes sont inchangées (inherit reste true)');
    assert.deepEqual(['robot_courrier', 'robot_lecture'].map(ligne), ['falsefalsetrue', 'falsefalsetrue'], 'les deux manquantes sont créées : inherit false, set true');
    assert.equal(lectureRobot(), 'falsefalse', 'robot_lecture vers robot_reflets : inchangé');
    voisineIntacte('après l\'état réel');
    // Un rejeu ne change plus rien.
    const apres = appartenances();
    assert.equal(installer([...COMMUN, '--voisine-reelle', 'achats', '--pour-de-bon']).status, 0);
    assert.equal(appartenances(), apres);
    sql('postgres', 'drop database achats with (force)');
  });

  // ---------------------------------------------------------------- 6. Le secret
  verifier('I-13 le mot de passe n\'apparaît dans aucune sortie, ni dans les arguments de psql', () => {
    assert.ok(sorties.length > 50, `${sorties.length} sorties lues`);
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
  for (const [ou, vivant] of [[racine, demarre], [racineT, demarreT]]) {
    const a = vivant ? lancer('pg_ctl', ['stop', '-D', path.join(ou, 'd'), '-m', 'fast', '-w']) : { status: 0 };
    if (a.status !== 0) { console.error(`Arrêt difficile : ${a.stderr}`); echecs += 1; console.log(`Dossier gardé : ${ou}`); } else fs.rmSync(ou, { recursive: true, force: true });
  }
}
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est vert : installer.js (base d\'essai) sur base jetable, comme Cloud SQL.');
process.exit(echecs ? 1 : 0);
