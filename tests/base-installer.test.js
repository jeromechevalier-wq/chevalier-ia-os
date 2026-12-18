// outils/base/installer.js : l'installation d'une BASE D'ESSAI (décision de Jérôme du 04/12/2026). Ici, dans la coche « Tests », les REFUS qui ne demandent
// aucune base : un nom qui n'est pas celui d'une base d'essai, un espace d'une autre base, une remise à zéro sans confirmation, une connexion mal rangée.
// L'essai complet (répétition à blanc, installation, remise à zéro) tourne sur une base jetable du Mac : node outils/base/tester-installer.mjs.
// Aucun réseau, aucune base, aucun secret.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import installeur from '../outils/base/installer.js';

const { verifierNomBase, preparerPlan, lireConnexion, ecrireScript, Refus } = installeur;
const DEBUT = ['--base', 'chevalier_ia_demoessai_db', '--espace', 'demoessai'];
const SOURCE = readFileSync(new URL('../outils/base/installer.js', import.meta.url), 'utf8');
const BASE = 'chevalier_ia_demoessai_db';

describe('installer.js : seulement une base d\'essai', () => {
  test('BI-1 un nom de base d\'essai est accepté et rend son espace', () => {
    assert.equal(verifierNomBase(BASE), 'demoessai');
    assert.equal(verifierNomBase('chevalier_ia_abcessai_db'), 'abcessai');
    assert.equal(verifierNomBase('chevalier_ia_abcdefghijkessai_db'), 'abcdefghijkessai');   // 16 caractères : la limite d'un identifiant d'espace
  });

  test('BI-2 tout autre nom est refusé : vraie base, base de service, nom vide, injection', () => {
    const refuses = ['achats', 'postgres', 'template1', 'chevalier_ia_demo_db', 'chevalier_ia_maison01_db', 'chevalier_ia_demoessai', '', ' ', 'essai_db', '_essai_db',
      'chevalier_ia_essai_db', 'chevalier_ia_abessai_db', 'chevalier_ia_abcdefghijklessai_db', 'chevalier_ia_demoessai_db; drop database achats',
      "chevalier_ia_demoessai_db' or '1'='1", 'chevalier_ia_demoessai_db"', 'chevalier_ia_"demoessai_db', 'CHEVALIER_IA_DEMOESSAI_DB', 'chevalier_ia_Demoessai_db',
      'chevalier_ia_demoessai_db\n', '\nchevalier_ia_demoessai_db', 'achats\nchevalier_ia_demoessai_db', ' chevalier_ia_demoessai_db', 'chevalier_ia_demoessai_db ',
      'chevalier_ia_demo-essai_db', 'chevalier_ia_demo_essai_db', 'xchevalier_ia_demoessai_db', 'chevalier_ia_demoessai_dbx', 'chevalier_ia_demoessai_db\0',
      'chevalier_ia_démoessai_db', 'chevalier-ia-demoessai-db', '../chevalier_ia_demoessai_db', 'chevalier_ia_%essai_db', 'chevalier_ia_*essai_db'];
    for (const n of refuses) assert.throws(() => verifierNomBase(n), Refus, JSON.stringify(n));
    for (const n of [undefined, null, 42, {}, ['chevalier_ia_demoessai_db'], true]) assert.throws(() => verifierNomBase(n), Refus, String(n));
  });

  test('BI-3 le plan : espace de la base, répétition à blanc par défaut, aucun argument inconnu', () => {
    assert.deepEqual(preparerPlan(['--base', BASE, '--espace', 'demoessai']),
      { base: BASE, espace: 'demoessai', compte: undefined, pourDeBon: false, creer: false, remiseAZero: false, couper: false, connexionFichier: undefined, voisineReelle: undefined, etat: false });
    assert.equal(preparerPlan(['--base', BASE, '--espace', 'demoessai', '--pour-de-bon']).pourDeBon, true);
    for (const args of [
      ['--espace', 'demoessai'], ['--base', BASE], ['--base', BASE, '--espace', 'demo'], ['--base', BASE, '--espace', 'maison01'], ['--base', BASE, '--espace', 'DEMOESSAI'], ['--base', BASE, '--espace', 'demo-essai'], ['--base', BASE, '--espace', 'demoessai '], ['--base', BASE, '--espace', 'demoessai\n'],
      ['--base', BASE, '--espace', "demoessai'; --"], ['--base', BASE, '--espace', 'demoessai', '--base', 'achats'], ['--base', BASE, '--espace', 'demoessai', '--pourdebon'],
      ['--base', BASE, '--espace', 'demoessai', '--pour-de-bon=1'], ['--base', BASE, '--espace', 'demoessai', '--force'], ['--base', BASE, '--espace', 'demoessai', 'achats'],
      ['--base', BASE, '--espace', 'demoessai', '--compte', 'porte'], ['--base', BASE, '--espace', 'demoessai', '--compte', 'robot_lecture'],
      ['--base', BASE, '--espace', 'demoessai', '--compte', 'pg_read_all_data'], ['--base', BASE, '--espace', 'demoessai', '--compte', 'a"; drop role porte; --'],
      ['--base', BASE, '--espace', 'demoessai', '--compte'], ['--base', BASE, '--espace', 'demoessai', '--creer'],
      ['--base', BASE, '--espace', 'demoessai', '-v', 'email_jerome=x@example.org'],
    ]) assert.throws(() => preparerPlan(args), Refus, args.join(' '));
  });

  test('BI-4 remise à zéro : --pour-de-bon ET --confirmer <nom exact>, et jamais sur une autre base', () => {
    const debut = ['--base', BASE, '--espace', 'demoessai'];
    assert.equal(preparerPlan([...debut, '--pour-de-bon', '--remise-a-zero', '--confirmer', BASE]).remiseAZero, true);
    for (const plus of [['--remise-a-zero'], ['--pour-de-bon', '--remise-a-zero'], ['--remise-a-zero', '--confirmer', BASE], ['--pour-de-bon', '--remise-a-zero', '--confirmer', 'oui'],
      ['--pour-de-bon', '--remise-a-zero', '--confirmer', `${BASE} `], ['--pour-de-bon', '--remise-a-zero', '--confirmer', 'achats'], ['--pour-de-bon', '--confirmer', BASE],
      ['--pour-de-bon', '--couper-les-connexions']]) {
      assert.throws(() => preparerPlan([...debut, ...plus]), Refus, plus.join(' '));
    }
    for (const b of ['achats', 'postgres', 'chevalier_ia_demo_db']) {
      assert.throws(() => preparerPlan(['--base', b, '--espace', 'demoessai', '--pour-de-bon', '--remise-a-zero', '--confirmer', b]), Refus, b);
    }
  });

  test('BI-5 la connexion : variables INSTALLER_* seulement, jamais les PG* du terminal, jamais un fichier du dépôt', () => {
    assert.deepEqual(lireConnexion({ INSTALLER_HOTE: '127.0.0.1', INSTALLER_UTILISATEUR: 'admin' }), { hote: '127.0.0.1', port: '5432', utilisateur: 'admin', motDePasse: '', sslmode: '' });
    assert.throws(() => lireConnexion({}), Refus);
    assert.throws(() => lireConnexion({ PGHOST: '127.0.0.1', PGUSER: 'admin', PGPASSWORD: 'x', DATABASE_URL: 'x' }), Refus);
    assert.throws(() => lireConnexion({ INSTALLER_HOTE: '-d achats', INSTALLER_UTILISATEUR: 'admin' }), Refus);
    assert.throws(() => lireConnexion({ INSTALLER_HOTE: 'h', INSTALLER_UTILISATEUR: 'admin', INSTALLER_PORT: '5432 -d achats' }), Refus);
    assert.throws(() => lireConnexion({ INSTALLER_HOTE: 'h', INSTALLER_UTILISATEUR: '-d' }), Refus);
    assert.throws(() => lireConnexion({ INSTALLER_HOTE: 'h', INSTALLER_UTILISATEUR: 'admin', INSTALLER_SSLMODE: 'non' }), Refus);
    // Hôte qui n'est pas local : chiffrement exigé (require ou verify-*).
    for (const sslmode of [undefined, '', 'disable', 'allow', 'prefer']) {
      assert.throws(() => lireConnexion({ INSTALLER_HOTE: 'base.exemple.test', INSTALLER_UTILISATEUR: 'admin', INSTALLER_SSLMODE: sslmode }), Refus, String(sslmode));
      assert.throws(() => lireConnexion({ INSTALLER_HOTE: '10.0.0.5', INSTALLER_UTILISATEUR: 'admin', INSTALLER_SSLMODE: sslmode }), Refus, String(sslmode));
    }
    for (const sslmode of ['require', 'verify-ca', 'verify-full']) {
      assert.equal(lireConnexion({ INSTALLER_HOTE: 'base.exemple.test', INSTALLER_UTILISATEUR: 'admin', INSTALLER_SSLMODE: sslmode }).sslmode, sslmode);
    }
    for (const hote of ['/tmp/prise', 'localhost', '127.0.0.1', '::1']) assert.equal(lireConnexion({ INSTALLER_HOTE: hote, INSTALLER_UTILISATEUR: 'admin' }).hote, hote);
    assert.throws(() => lireConnexion({}, new URL('../outils/base/REGLES.md', import.meta.url).pathname), /DANS le dépôt/);
    // Un refus ne répète jamais une valeur reçue (ni hôte, ni compte, ni mot de passe).
    try { lireConnexion({ INSTALLER_HOTE: 'h', INSTALLER_UTILISATEUR: 'mauvais compte', INSTALLER_MOT_DE_PASSE: 'FAUX-secret-1234' }); assert.fail('accepté'); } catch (e) {
      assert.ok(e instanceof Refus); assert.doesNotMatch(e.message, /FAUX-secret-1234|mauvais compte/);
    }
  });

  test('BI-6 le script joué : une transaction, la base se revérifie, toutes les migrations, puis rollback (à blanc) ou commit', () => {
    const migrations = readdirSync(new URL('../outils/base/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort().map((f) => `/depot/migrations/${f}`);
    assert.ok(migrations.length >= 59);
    for (const fin of ['rollback', 'commit']) {
      const s = ecrireScript(migrations, { avecCompte: true, fin });
      const lignes = s.trimEnd().split('\n');
      assert.equal(lignes[1], 'begin;');
      assert.equal(lignes[lignes.length - 1], `${fin};`);
      assert.equal((s.match(/^(begin|commit|rollback);$/gm) || []).length, 2, 'un seul begin, une seule fin');
      const garde = s.indexOf("current_database() !~ '^chevalier_ia_[a-z0-9]{3,11}essai_db$'");
      assert.ok(garde > 0 && garde < s.indexOf('\\i '), 'la garde du nom passe avant la première migration');
      assert.deepEqual([...s.matchAll(/^\\i '(.*)'$/gm)].map((m) => m[1]), migrations, 'toutes les migrations, dans l\'ordre');
      assert.match(s, /select public\.preparer_espace\(:'espace'\);\nselect public\.courrier_preparer_espace\(:'espace'\);/);
      assert.match(s, /grant %I to %I with inherit false, set true/);
      // Le compte est contrôlé AVANT la première migration (pouvoirs d'administration, compte qui installe).
      const controle = s.indexOf('r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication');
      assert.ok(controle > 0 && controle < s.indexOf('\\i '), 'contrôle du compte avant les migrations');
      assert.ok(s.indexOf('v_compte = current_user or v_compte = session_user') < s.indexOf('\\i '));
      assert.doesNotMatch(s, /email_jerome|drop\s+(database|table|schema|role)|truncate|delete\s+from/i);
    }
    assert.doesNotMatch(ecrireScript(migrations, { avecCompte: false, fin: 'rollback' }), /grant %I to %I/);
    assert.throws(() => ecrireScript(migrations, { avecCompte: false, fin: 'commit; drop database achats' }));
  });

  test('BI-7 contrôles de texte : un seul « drop database », gardé ; mot de passe hors des arguments ; email_jerome jamais donné', () => {
    const code = SOURCE.split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '')).join('\n');
    assert.equal((code.match(/drop database/g) || []).length, 1);
    assert.match(code, /verifierNomBase\(plan\.base\);\s+if \(e\.oui\) \{\s+dire\([^\n]+\n\s+const r = psql\('postgres', \['-v', `base=\$\{plan\.base\}`\], `drop database :"base"/);
    assert.doesNotMatch(code, /email_jerome/);
    assert.match(code, /envPsql\.PGPASSWORD = cx\.motDePasse/);
    assert.doesNotMatch(code, /['"`]-W['"`]|--password|postgres(ql)?:\/\/|process\.env\.PG(HOST|DATABASE|USER|PASSWORD)/);
    // Aucun nom d'infrastructure ni de client (dépôt public) : seulement des formes génériques.
    assert.doesNotMatch(SOURCE.replaceAll('127.0.0.1', 'boucle-locale'), /cloudsql\.|\.run\.app|googleapis|\d+\.\d+\.\d+\.\d+/i);
  });

  test('BI-8 --voisine-reelle : un nom exact, de la forme d\'une vraie base, jamais postgres, jamais une base d\'essai, jamais la cible', () => {
    assert.equal(preparerPlan([...DEBUT, '--voisine-reelle', 'achats']).voisineReelle, 'achats');
    assert.equal(preparerPlan([...DEBUT, '--voisine-reelle', 'chevalier_ia_maison01_db', '--pour-de-bon']).voisineReelle, 'chevalier_ia_maison01_db');
    assert.equal(preparerPlan(DEBUT).voisineReelle, undefined, 'sans l\'option, aucune voisine');
    const refuses = ['postgres', 'template0', 'template1', '', ' ', 'achats ', ' achats', 'achats\n', '\nachats', 'achats\0', 'Achats', 'ACHATS', 'achat', 'achatsx', 'xachats',
      "achats'", 'achats"', 'achats;', 'achats; drop database achats', 'achats --pour-de-bon', 'achats,postgres', 'achats postgres', 'achats*', 'achats%', '*', '%', '.*', 'chevalier_ia_.*_db',
      'chevalier_ia__db', 'chevalier_ia_db', 'chevalier_ia_x_db\n', 'chevalier_ia_x_db ', "chevalier_ia_x'_db", 'chevalier_ia_x;_db', 'chevalier_ia_X_db', 'chevalier_ia_x-y_db',
      '../achats', 'chevalier_ia_démo_db',
      BASE, 'chevalier_ia_abcessai_db', 'chevalier_ia_abcdefghijkessai_db',   // une base d'essai n'est jamais une « voisine réelle » (et la cible non plus)
      `chevalier_ia_${'a'.repeat(60)}_db`];   // plus de 63 caractères : un identifiant PostgreSQL ne va pas plus loin
    for (const n of refuses) assert.throws(() => preparerPlan([...DEBUT, '--voisine-reelle', n]), Refus, JSON.stringify(n));
    for (const args of [[...DEBUT, '--voisine-reelle'], [...DEBUT, '--voisine-reelle', 'achats', '--voisine-reelle', 'achats'], [...DEBUT, '--voisine-reelle=achats'],
      [...DEBUT, '--voisine-reelle', 'achats', '--voisine-reelle', 'chevalier_ia_maison01_db'], [...DEBUT, '--voisine', 'achats'], [...DEBUT, '--toutes-les-voisines'],
      ['--base', 'achats', '--espace', 'demoessai', '--voisine-reelle', 'achats'], ['--base', 'postgres', '--espace', 'demoessai', '--voisine-reelle', 'postgres'],
      ['--base', 'chevalier_ia_maison01_db', '--espace', 'demoessai', '--voisine-reelle', 'chevalier_ia_maison01_db']]) {
      assert.throws(() => preparerPlan(args), Refus, args.join(' '));
    }
    for (const n of [null, 42, {}, ['achats'], true]) assert.throws(() => installeur.verifierVoisine(n, BASE), Refus, String(n));
    assert.equal(installeur.verifierVoisine(undefined, BASE), undefined);
  });

  test('BI-9 le script : sans l\'option, aucune comparaison ; avec elle, l\'instantané des appartenances est pris AVANT la première migration et comparé après le geste « grant »', () => {
    const migrations = ['/depot/migrations/001_a.sql', '/depot/migrations/002_b.sql'];
    for (const avecCompte of [true, false]) {
      assert.doesNotMatch(ecrireScript(migrations, { avecCompte, fin: 'rollback' }), /pg_auth_members/, 'sans l\'option : rien de plus');
      const s = ecrireScript(migrations, { avecCompte, fin: 'rollback', protegerAppartenances: true });
      const avant = s.indexOf('create temp table installer_appartenances_avant');
      assert.ok(avant > 0 && avant < s.indexOf('\\i '), 'instantané avant la première migration');
      assert.ok(s.indexOf('current_database() !~') < avant, 'après la garde du nom');
      const controle = s.indexOf('une appartenance de rôle qui existait a changé');
      assert.ok(controle > s.lastIndexOf('\\i '), 'comparaison après les migrations');
      if (avecCompte) assert.ok(controle > s.indexOf('grant %I to %I with inherit false, set true'), 'comparaison après le geste « grant »');
      assert.ok(controle < s.indexOf('set constraints all immediate;'), 'comparaison avant la fin');
      for (const table of ['installer_roles_avant', 'installer_reglages_avant']) assert.ok(s.indexOf(`create temp table ${table}`) > 0 && s.indexOf(`create temp table ${table}`) < s.indexOf('\\i '), table);
      for (const mot of ['rolsuper', 'rolcreaterole', 'rolcreatedb', 'rolcanlogin', 'rolreplication', 'rolbypassrls', 'rolconnlimit', 'rolvaliduntil', 'rolconfig', 'pg_db_role_setting', 'NOUVELLE']) assert.ok(s.includes(mot), mot);
      // Le compte doit déjà être membre de porte, vérifié avant la première migration (seulement avec un compte).
      const exige = s.indexOf("n''est pas déjà membre du rôle porte");
      assert.equal(exige > 0, avecCompte);
      if (avecCompte) assert.ok(exige < s.indexOf('\\i '));
      assert.equal(s.includes("'cloudsqlsuperuser', 'pg_read_all_data', 'pg_write_all_data'"), avecCompte);
      for (const col of ['admin_option', 'inherit_option', 'set_option']) assert.match(s, new RegExp(col));
      assert.equal((s.match(/^(begin|commit|rollback);$/gm) || []).length, 2, 'toujours une seule transaction');
    }
  });

  test('BI-10 texte : la voisine passe par une variable de psql, aucune connexion à une autre base que « postgres » et la base d\'essai, la répétition à blanc reste obligatoire', () => {
    const code = SOURCE.split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/ .*$/, '')).join('\n');
    assert.match(code, /datname <> :'voisine'/);
    assert.match(code, /'-v', `voisine=\$\{plan\.voisineReelle\}`/);
    assert.doesNotMatch(code, /\$\{plan\.voisineReelle\}[^`\n]*(datname|drop|create)/, 'la voisine n\'est jamais collée dans du SQL');
    const bases = [...code.matchAll(/psql\(\s*([^,]+),/g)].map((m) => m[1].trim()).filter((b) => b !== 'base');
    assert.ok(bases.length >= 4);
    for (const b of bases) assert.ok(b === "'postgres'" || b === 'plan.base', `connexion à ${b}`);
    assert.match(code, /let r = jouer\('rollback'\);[\s\S]*if \(!plan\.pourDeBon\)[\s\S]*r = jouer\('commit'\)/, 'répétition à blanc d\'abord, commit ensuite');
  });
});
