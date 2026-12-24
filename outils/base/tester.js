#!/usr/bin/env node
// Joue le PLAN de la base (outils/base/migrations puis outils/base/tests) sur une base PostgreSQL 17 JETABLE, créée pour l'occasion
// dans un dossier temporaire, puis arrêtée. Ne touche JAMAIS une vraie base :
//   - refuse de démarrer si PGHOST ou DATABASE_URL est défini (signe qu'une vraie base est configurée dans le terminal) ;
//   - ne se connecte que par la prise locale (socket) du serveur qu'il vient de créer, jamais par le réseau (listen_addresses vide) ;
//   - arrête le serveur avec « pg_ctl stop -D <dossier> » (jamais de kill).
// Utilisation : node outils/base/tester.js            (migrations + tests)
//               node outils/base/tester.js --avec-a-activer   (en plus : une 2e base avec les fichiers de a-activer/ et leurs tests)
//               node outils/base/tester.js --comme-cloudsql   (migrations et tests joués par un compte d'administration
//                 NON superutilisateur, comme « postgres » dans Cloud SQL : CREATEROLE et CREATEDB, sans SUPERUSER ni BYPASSRLS ;
//                 il crée la base et les rôles, il en est propriétaire, et la sécurité par ligne forcée s'applique à lui)
//               node outils/base/tester.js --seul <motif>     (pendant le travail : les migrations sont TOUJOURS jouées deux fois, puis seulement
//                 les fichiers de tests dont le nom contient <motif>, plus les fichiers transversaux, toujours inclus ; la sortie dit
//                 « PARTIEL : N fichiers sur M », jamais « Tout est vert » : avant une PR, le passage ENTIER reste obligatoire)
//               node outils/base/tester.js --tout-jouer       (pour GitHub : un fichier de tests rouge n'arrête plus le passage ; tous les fichiers
//                 sont joués, puis un BILAN liste les rouges et le programme sort en erreur. Une migration rouge arrête toujours tout.)
//               node outils/base/tester.js --liste "a.sql b.sql" et / ou --partie 2/5   (pour GitHub : une sélection, une part ; voir choisir-tests.js)
// Vitesse : BASE_ESSAIS_VITESSE=3 (1 par défaut) rejoue jusqu'à 3 fois, sur une copie neuve, un fichier dont l'échec est un chronomètre dépassé
//   (machine chargée ou partagée). Aucun test n'est sauté ni allégé : un fichier encore trop lent au dernier essai reste rouge (« LENT » au bilan).
// Binaires : ~/Applications/Postgres.app/Contents/Versions/17/bin (PostgreSQL 17), ou le dossier donné par PG_BIN.
// S'arrête en erreur au premier échec.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawnSync } = require('child_process');

const ICI = __dirname;
const AVEC_A_ACTIVER = process.argv.includes('--avec-a-activer');
const COMME_CLOUDSQL = process.argv.includes('--comme-cloudsql');
// --seul <motif> : un passage PARTIEL. Les fichiers transversaux (structure, isolement, surveillant, reflets, mode d'emploi, espace partout,
// rejeux, droits des robots, cadenas voisins) sont toujours joués : leur nom COMMENCE exactement par l'un de ces préfixes.
const i_seul = process.argv.indexOf('--seul');
const SEUL = i_seul >= 0 ? process.argv[i_seul + 1] : null;
if (i_seul >= 0 && (!SEUL || SEUL.startsWith('--'))) {
  console.error('--seul demande un motif (exemple : --seul 137)');
  process.exit(1);
}
const { duSocle, repartir } = require('./choisir-tests.js');   // le socle et la répartition : un seul endroit
const { scriptDuRejeu } = require('./liste-migrations.js');   // le rejeu complet joué par les tests (\i :toutes_migrations)
// --liste "a.sql b.sql" : seulement ces fichiers (choisis par choisir-tests.js sur une PR). --partie 2/5 : la 2e part sur 5 (de la liste, ou de tous).
const valeur = (nom) => { const i = process.argv.indexOf(nom); return i >= 0 ? (process.argv[i + 1] || '') : null; };
const LISTE = valeur('--liste') === null ? null : valeur('--liste').split(/\s+/).filter(Boolean);
const PARTIE = valeur('--partie') === null ? null : /^([1-9]\d?)\/([1-9]\d?)$/.exec(valeur('--partie'));
if ((LISTE && LISTE.length === 0) || (process.argv.includes('--partie') && (!PARTIE || Number(PARTIE[1]) > Number(PARTIE[2]))) || (SEUL && (LISTE || PARTIE))) {
  console.error('--liste demande des noms de fichiers, --partie un numéro comme 2/5 ; ni l\'un ni l\'autre avec --seul.');
  process.exit(1);
}
const TOUT_JOUER = process.argv.includes('--tout-jouer');
const ESSAIS_VITESSE = Math.max(1, Math.min(5, Number.parseInt(process.env.BASE_ESSAIS_VITESSE || '1', 10) || 1));
// Les messages des contrôles au chronomètre des fichiers de tests (41, 45, 48, 49, 50, 52, 53, 54, 106, 132, 137) et le délai de requête dépassé.
const VITESSE = /trop lent|fois plus rapide|en moins d'une seconde|prend moins de \d+ s|statement timeout/i;
// Le compte qui joue les migrations et les tests. plan_admin = le superutilisateur créé par initdb (il passe outre la sécurité
// par ligne) ; admin_cloudsql = un compte ordinaire qui a seulement les pouvoirs de « postgres » dans Cloud SQL.
const ADMIN = COMME_CLOUDSQL ? 'admin_cloudsql' : 'plan_admin';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}

const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const outil = (nom) => path.join(BIN, nom);
for (const nom of ['initdb', 'pg_ctl', 'psql']) {
  if (!fs.existsSync(outil(nom))) {
    console.error(`Introuvable : ${outil(nom)}. Installe Postgres.app (PostgreSQL 17) ou donne le dossier des binaires dans PG_BIN.`);
    process.exit(2);
  }
}

// Environnement PROPRE pour les programmes de PostgreSQL : aucune variable PG* ni réglage hérité du terminal.
const ENV_PROPRE = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };

function lancer(nom, args, plus = {}) {
  const r = spawnSync(outil(nom), args, { encoding: 'utf8', env: { ...ENV_PROPRE, ...plus } });
  if (r.error) throw r.error;
  return r;
}

function portLibre(port) {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once('error', () => ok(false));
    s.once('listening', () => s.close(() => ok(true)));
    s.listen(port, '127.0.0.1');
  });
}

async function choisirPort(dossierPrise) {
  for (let i = 0; i < 200; i += 1) {
    const port = 55001 + Math.floor(Math.random() * 4900);   // toujours au-dessus de 55000
    if (fs.existsSync(path.join(dossierPrise, `.s.PGSQL.${port}`))) continue;
    if (await portLibre(port)) return port;
  }
  throw new Error('Aucun port libre trouvé au-dessus de 55000');
}

function fichiersSql(dossier) {
  if (!fs.existsSync(dossier)) return [];
  return fs.readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dossier, f));
}

async function principal() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-'));   // chemin court : la prise locale ne dépasse pas 103 caractères
  const donnees = path.join(racine, 'd');
  const journal = path.join(racine, 'serveur.log');
  const rejeu = path.join(racine, 'toutes_migrations.sql');
  let demarre = false;
  let code = 0;
  let nettoye = false;
  // Les fichiers de tests rouges notés par --tout-jouer, et leur bilan (lu par le workflow GitHub : tout ce qui suit la ligne « BILAN »
  // est recopié dans le résumé du lancement). Écrit en fin de passage, ou depuis le « catch » si une erreur dure arrête le passage avant.
  const echecs = [];
  const ecrireBilan = (suite) => {
    console.error(`\nBILAN : ${echecs.length} fichier(s) de tests ROUGE(S) ${suite}`);
    for (const x of echecs) {
      const lignes = x.message.split('\n').filter((l) => l.trim() !== '');
      console.error(`- ${x.lent ? `LENT (chronomètre dépassé, ${x.essais} essai(s))` : 'ROUGE'} : ${x.fichier}\n    ${lignes.slice(1, 4).join('\n    ')}`);
    }
  };
  // Arrêt de LA base jetable (pg_ctl stop -D, jamais de kill) puis effacement de CE seul dossier temporaire.
  const nettoyer = () => {
    if (nettoye) return;
    nettoye = true;
    let arrete = true;
    if (demarre) {
      const arret = lancer('pg_ctl', ['stop', '-D', donnees, '-m', 'fast', '-w']);
      if (arret.status !== 0) {
        console.error(`Arrêt difficile : ${arret.stderr}`);
        arrete = false;
        code = code || 1;
      }
    }
    if (process.argv.includes('--garder') || !arrete) {
      console.log(`Dossier gardé : ${racine}`);
    } else {
      fs.rmSync(racine, { recursive: true, force: true });   // seulement le dossier temporaire créé ci-dessus
    }
  };
  // Ctrl-C ou arrêt demandé : on nettoie avant de sortir.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      console.error(`\nInterrompu (${signal}) : arrêt de la base jetable.`);
      code = 130;
      nettoyer();
      process.exit(130);
    });
  }
  try {
    const init = lancer('initdb', ['-D', donnees, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
    if (init.status !== 0) throw new Error(`initdb a échoué :\n${init.stderr}`);
    const port = await choisirPort(racine);
    const opts = `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c log_min_messages=warning`;
    const dem = lancer('pg_ctl', ['start', '-D', donnees, '-w', '-t', '60', '-l', journal, '-o', opts]);
    if (dem.status !== 0) throw new Error(`Démarrage refusé :\n${dem.stderr}\n${fs.existsSync(journal) ? fs.readFileSync(journal, 'utf8') : ''}`);
    demarre = true;
    console.log(`Base jetable démarrée (PostgreSQL ${BIN.includes('/17/') ? '17' : '?'}, prise locale ${racine}, port ${port}).`);

    const psql = (base, fichier) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port),
      '-U', ADMIN, '-d', base, '-v', `toutes_migrations=${rejeu}`, '-f', fichier], { PGOPTIONS: '-c client_min_messages=warning' });
    const commandeEn = (qui, base, sql) => lancer('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port),
      '-U', qui, '-d', base, '-c', sql]);
    const commande = (base, sql) => commandeEn(ADMIN, base, sql);

    // Le plan vise PostgreSQL 17 (comme Cloud SQL) : une version plus ancienne n'a pas les mêmes règles (ex. rôles en 16).
    const ver = commandeEn('plan_admin', 'postgres', 'show server_version_num');
    if (ver.status !== 0 || !(Number(ver.stdout.trim()) >= 170000)) {
      throw new Error(`PostgreSQL 17 ou plus récent est exigé (server_version_num = ${ver.stdout.trim() || '?'}) : donne le bon dossier dans PG_BIN.`);
    }

    if (COMME_CLOUDSQL) {
      // Comme Cloud SQL : « postgres » n'est pas superutilisateur. Il peut créer des rôles et des bases, rien de plus.
      const c = commandeEn('plan_admin', 'postgres',
        `create role ${ADMIN} login createrole createdb nosuperuser nobypassrls noreplication`);
      if (c.status !== 0) throw new Error(c.stderr);
      const v = commande('postgres', 'select rolsuper::text || rolbypassrls::text from pg_roles where rolname = current_user');
      if (v.status !== 0 || v.stdout.trim() !== 'falsefalse') {
        throw new Error(`Le compte ${ADMIN} devrait être ni superutilisateur ni BYPASSRLS : ${v.stdout}${v.stderr}`);
      }
      console.log(`Mode « comme Cloud SQL » : tout est joué par ${ADMIN} (ni superutilisateur, ni BYPASSRLS).`);
    }

    // Entre deux fichiers, on laisse passer un tour : un Ctrl-C (SIGINT) est alors traité tout de suite (arrêt propre).
    const jouer = async (base, fichiers, etiquette) => {
      for (const f of fichiers) {
        await new Promise((ok) => setImmediate(ok));
        const r = psql(base, f);
        if (r.status !== 0) {
          throw new Error(`ÉCHEC ${etiquette} ${path.relative(ICI, f)}\n${r.stderr}${r.stdout}`);
        }
        console.log(`  ok  ${etiquette} ${path.relative(ICI, f)}`);
      }
    };

    const migrations = fichiersSql(path.join(ICI, 'migrations'));
    const tousLesTests = fichiersSql(path.join(ICI, 'tests'));
    let tests = SEUL
      ? tousLesTests.filter((f) => { const n = path.basename(f); return n.includes(SEUL) || duSocle(n); })
      : tousLesTests;
    if (LISTE) {
      const inconnu = LISTE.find((n) => !tousLesTests.some((f) => path.basename(f) === n));
      if (inconnu) throw new Error(`--liste : fichier de tests inconnu : ${inconnu}`);
      tests = tousLesTests.filter((f) => LISTE.includes(path.basename(f)));
    }
    if (PARTIE) {
      const part = repartir(tests.map((f) => path.basename(f)), Number(PARTIE[2]))[Number(PARTIE[1]) - 1];
      tests = tests.filter((f) => part.includes(path.basename(f)));
      if (tests.length === 0) throw new Error(`--partie ${PARTIE[0]} : aucun fichier dans cette part`);
    }
    const PARTIEL = SEUL || LISTE || PARTIE;
    if (SEUL && !tousLesTests.some((f) => path.basename(f).includes(SEUL))) throw new Error(`--seul ${SEUL} : aucun fichier de tests ne porte ce motif`);
    if (migrations.length === 0) throw new Error('Aucune migration trouvée');
    fs.writeFileSync(rejeu, scriptDuRejeu(migrations));

    let r = commande('postgres', 'create database plan');
    if (r.status !== 0) throw new Error(r.stderr);
    await jouer('plan', migrations, 'migration');
    // Les migrations se rejouent sans erreur (create or replace, if not exists).
    await jouer('plan', migrations, 'migration (2e passage)');
    if (COMME_CLOUDSQL) {
      // Pour les TESTS seulement (« set role porte ») ; robot_courrier (054, Courrier PR 1) est le quatrième rôle et robot_lecture (058, PR 7b) le cinquième : depuis PostgreSQL 16, celui qui crée un rôle sans être superutilisateur
      // en devient administrateur mais ne peut pas « devenir » ce rôle. Il se donne ce droit (SET), sans hériter de ses droits.
      // Les migrations, elles, sont déjà jouées SANS ce droit.
      const g = commande('plan', 'grant porte, robot_reflets, indicateurs, robot_courrier, robot_lecture to current_user with set true, inherit false');
      if (g.status !== 0) throw new Error(`Droit SET sur les rôles refusé :\n${g.stderr}`);
    }
    // Chaque fichier de test part d'une copie neuve de la base migrée (les données d'un test ne gênent pas le suivant).
    // Sans option : arrêt au premier fichier rouge (comme toujours). --tout-jouer : on note le rouge (echecs) et on continue.
    const testerChacun = async (modele, fichiers, etiquette) => {
      for (const [i, f] of fichiers.entries()) {
        for (let essai = 1; ; essai += 1) {
          const base = essai === 1 ? `${modele}_t${i}` : `${modele}_t${i}_e${essai}`;
          const c = commande('postgres', `create database ${base} template ${modele}`);
          if (c.status !== 0) throw new Error(c.stderr);
          try {
            await jouer(base, [f], etiquette);
            break;
          } catch (e) {
            const lent = VITESSE.test(e.message);
            if (lent && essai < ESSAIS_VITESSE) {
              console.log(`  lent (essai ${essai} sur ${ESSAIS_VITESSE}), rejoué sur une copie neuve : ${path.relative(ICI, f)}\n${e.message}`);
              continue;
            }
            if (!TOUT_JOUER) throw e;
            console.error(`\n${e.message}`);
            echecs.push({ fichier: path.relative(ICI, f), etiquette, lent, essais: essai, message: e.message });
            break;
          }
        }
      }
    };
    await testerChacun('plan', tests, 'test');
    let total = tests.length;

    // En plusieurs parts, les fichiers « à activer » sont joués par la première.
    if (AVEC_A_ACTIVER && (!PARTIE || PARTIE[1] === '1')) {
      r = commande('postgres', 'create database plan_a_activer');
      if (r.status !== 0) throw new Error(r.stderr);
      await jouer('plan_a_activer', migrations, 'migration');
      await jouer('plan_a_activer', fichiersSql(path.join(ICI, 'a-activer')), 'à activer');
      const testsA = fichiersSql(path.join(ICI, 'tests', 'a-activer'));
      await testerChacun('plan_a_activer', testsA, 'test (à activer)');
      total += testsA.length;
    } else {
      console.log('  (fichiers de a-activer/ non testés : relancer avec --avec-a-activer)');
    }
    if (echecs.length > 0) {
      ecrireBilan(`sur ${total}${PARTIEL ? ' (passage PARTIEL)' : ''}${COMME_CLOUDSQL ? ' (comme Cloud SQL)' : ''}, ${migrations.length} migrations jouées deux fois.`);
      code = 1;
      process.exitCode = 1;   // le « return » saute le process.exit(code) du bas : le code de sortie est posé ici
      return;
    }
    if (SEUL) {
      console.log(`\nPARTIEL : ${tests.length} fichiers sur ${tousLesTests.length} (motif « ${SEUL} » et fichiers transversaux), ${migrations.length} migrations jouées deux fois${COMME_CLOUDSQL ? ' (comme Cloud SQL)' : ''}. Le passage ENTIER reste obligatoire avant une PR.`);
      return;
    }
    if (PARTIEL) {
      console.log(`\nVert, PARTIEL : ${total} fichiers${PARTIE ? `, part ${PARTIE[0]}` : ''}${LISTE ? ` d'une sélection de ${LISTE.length}` : ''} (sur ${tousLesTests.length} en tout), ${migrations.length} migrations jouées deux fois${COMME_CLOUDSQL ? ' (comme Cloud SQL)' : ''}.`);
      return;
    }
    console.log(`\nTout est vert : ${migrations.length} migrations, ${total} fichiers de tests${COMME_CLOUDSQL ? ' (comme Cloud SQL, sans superutilisateur)' : ''}.`);
  } catch (e) {
    console.error(`\n${e.message}`);
    // Une erreur dure (migration rouge, base qui ne se crée pas) après des fichiers rouges déjà notés : leur liste n'est pas perdue.
    if (echecs.length > 0) ecrireBilan(`avant l'arrêt du passage par l'erreur ci-dessus${COMME_CLOUDSQL ? ' (comme Cloud SQL)' : ''} : le passage n'est PAS allé au bout.`);
    code = 1;
  } finally {
    nettoyer();
  }
  process.exit(code);
}

principal();
