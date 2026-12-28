#!/usr/bin/env node
// Installe le plan de la base (outils/base/migrations, de 001 à la dernière) sur une BASE D'ESSAI, et sur rien d'autre.
// Décision de Jérôme du 04/12/2026 : une base d'essai séparée, gardée durablement, pour les essais à l'écran sans trace dans la vraie base.
//
// CE QUE CE PROGRAMME REFUSE, AVANT TOUTE CONNEXION :
//   - toute base dont le nom n'est pas EXACTEMENT de la forme chevalier_ia_<espace>essai_db (lettres minuscules et chiffres, voir verifierNomBase) :
//     « achats », « postgres », « chevalier_ia_<espace>_db » (une vraie base) sont refusées ; il n'existe aucune option pour passer outre ;
//   - un espace qui n'est pas celui du nom de la base ; un compte de connexion au nom douteux ; une connexion incomplète.
// Et la base se revérifie elle-même : la première instruction de la transaction relit current_database() et s'arrête si le nom n'est pas celui d'une base d'essai.
//
//   Après la connexion : une instance qui contient une base applicative qui n'est pas une base d'essai (« achats », « chevalier_ia_…_db » sans « essai ») est
//   refusée (code 2) : les rôles sont ceux de l'instance. Et le compte de --compte est refusé s'il a un pouvoir d'administration ou s'il est le compte qui installe.
//   SEULE EXCEPTION, nommée (décision de Jérôme du 05/12/2026, choix « M1 » : la base d'essai d'un client dans l'instance partagée avec sa vraie base) :
//   --voisine-reelle <nom exact> exempte CETTE base et aucune autre, seulement si elle existe dans l'instance. Le nom passe par une liste blanche de forme
//   (« achats » ou chevalier_ia_<…>_db ; ni « postgres », ni une base d'essai, ni la cible) puis par une variable de psql, jamais collé dans du SQL. Le programme
//   ne se connecte JAMAIS à cette base. En contrepartie, la transaction (à blanc comme pour de bon) relève les appartenances de rôles (pg_auth_members) avant la
//   première migration et s'arrête si l'une d'elles, existante, a disparu ou changé (migration) ; le geste du compte, lui, saute les appartenances préexistantes (I-19)
//   et crée seulement les manquantes (inherit false, set true), globales à l'instance : c'est ce qui protège la vraie base voisine.
//
// CE QU'IL FAIT :
//   1. une RÉPÉTITION À BLANC, toujours : toutes les migrations dans UNE transaction (lock_timeout 5 s), puis preparer_espace(<espace>),
//      courrier_preparer_espace(<espace>), le geste hors migration (le compte de connexion peut endosser les rôles de la porte : « with inherit false, set true »),
//      des contrôles, et « rollback » ;
//   2. seulement avec --pour-de-bon, et seulement si la répétition a réussi : la même séquence terminée par « commit ».
//   SUIVI DES MIGRATIONS (décision de Jérôme du 18/12/2026) : l'installateur joue d'abord migrations/119_suivi_migrations.sql (elle crée outillage.suivi_migrations ; rejouable), puis écrit,
//   APRÈS CHAQUE MIGRATION ET DANS LA MÊME TRANSACTION, une ligne (numéro, fichier, SHA-256 du fichier, date, installateur, commit, durée). Une migration qui échoue : aucune ligne
//   (la transaction entière est annulée). À blanc : rien n'est écrit, le programme dit seulement ce qu'il écrirait.
//   --etat             LECTURE SEULE (session en lecture seule) : pour chaque migration, installée / absente / modifiée depuis l'installation / inconnue. Mêmes refus de nom de base.
//   --creer            crée la base si elle n'existe pas encore (vide ; le nom est déjà contrôlé).
//   --remise-a-zero    SUPPRIME la base d'essai, la recrée vide et rejoue tout. Exige --pour-de-bon ET --confirmer <nom exact de la base>.
//                      --couper-les-connexions : coupe les connexions ouvertes sur la base d'essai (sinon la suppression est refusée tant qu'il y en a).
//
// LA VARIABLE email_jerome N'EST JAMAIS DONNÉE (garde-fou de 054, repris par 058 : un rejeu complet avec elle est refusé dès que le rôle robot_courrier
// existe, car 010 réécrirait les lignes « robot:courrier »). Sans elle, 010 ne réécrit rien. Ce programme n'a aucune option pour la donner.
//
// LA CONNEXION ne vient jamais du dépôt ni de la ligne de commande : variables d'environnement INSTALLER_HOTE, INSTALLER_PORT (5432 par défaut),
// INSTALLER_UTILISATEUR, INSTALLER_MOT_DE_PASSE (facultatif : prise locale), INSTALLER_SSLMODE (exigé hors hôte local : require, verify-ca ou verify-full) ; ou --connexion <fichier> (mêmes clés, « CLE=valeur »,
// fichier HORS du dépôt, droits 600). Le mot de passe passe à psql par son environnement (PGPASSWORD), jamais par ses arguments, et n'est jamais affiché.
// Les variables PG* du terminal (PGHOST, PGDATABASE…) sont ignorées : psql reçoit un environnement propre.
//
// Utilisation :
//   node outils/base/installer.js --base chevalier_ia_<espace>essai_db --espace <espace>essai [--compte <compte de connexion>]                 (à blanc)
//   node outils/base/installer.js --base … --espace … --etat                                                                                (lecture seule : état du suivi des migrations)
//   node outils/base/installer.js --base … --espace … [--compte …] --pour-de-bon [--creer]
//   node outils/base/installer.js --base … --espace … [--compte …] --voisine-reelle <nom exact de la vraie base de l'instance> [--pour-de-bon]   (instance partagée seulement)
//   node outils/base/installer.js --base … --espace … [--compte …] --pour-de-bon --remise-a-zero --confirmer chevalier_ia_<espace>essai_db
// Essai sur une base jetable du Mac : node outils/base/tester-installer.mjs   (ce programme n'est jamais essayé sur une vraie base).
// Binaires : psql de ~/Applications/Postgres.app/Contents/Versions/17/bin, ou le dossier donné par PG_BIN.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const suivi = require('./suivi-migrations');

const ICI = __dirname;
const RACINE_DEPOT = path.join(ICI, '..', '..');

// La forme d'une base d'essai. <espace> : 3 à 11 lettres minuscules ou chiffres, suivi de « essai » : l'identifiant de l'espace d'essai (« <espace>essai »)
// tient ainsi dans les 16 caractères d'un identifiant d'espace. Ancrée des deux côtés, sans drapeau : aucun retour à la ligne, aucun autre caractère.
const FORME_BASE_ESSAI = /^chevalier_ia_([a-z0-9]{3,11}essai)_db$/;
// La même, relue par la base elle-même (POSIX), en tête de la transaction.
const FORME_BASE_ESSAI_SQL = '^chevalier_ia_[a-z0-9]{3,11}essai_db$';
// Les rôles que la porte endosse (ROLES de functions/src/base/porte-base.js) : le compte de connexion doit en être membre (geste hors migration).
const ROLES_DU_COMPTE = ['porte', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'];
const SSLMODES = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'];
const SSLMODES_CHIFFRES = ['require', 'verify-ca', 'verify-full'];

class Refus extends Error {}

/** Rend l'identifiant de l'espace d'essai porté par le nom, ou lève un Refus. Seule porte d'entrée d'un nom de base dans ce programme. */
function verifierNomBase(nom) {
  if (typeof nom !== 'string' || nom === '') throw new Refus('Refus : aucun nom de base donné (--base chevalier_ia_<espace>essai_db).');
  const m = FORME_BASE_ESSAI.exec(nom);
  if (!m) {
    throw new Refus('Refus : ce nom n\'est pas celui d\'une base d\'essai. Seule la forme chevalier_ia_<espace>essai_db est acceptée '
      + '(lettres minuscules et chiffres). Ce programme n\'installe rien sur une autre base.');
  }
  return m[1];
}

/**
 * La seule base non d'essai que l'instance a le droit de contenir (--voisine-reelle). Liste blanche de forme : « achats » ou chevalier_ia_<minuscules, chiffres, _>_db,
 * 63 caractères au plus ; jamais « postgres » ni une base de service, jamais une base d'essai, jamais la cible de l'installation. Rend le nom ou lève un Refus.
 */
function verifierVoisine(voisine, base) {
  if (voisine === undefined) return undefined;
  if (typeof voisine !== 'string' || voisine.length > 63 || !/^(achats|chevalier_ia_[a-z0-9_]+_db)$/.test(voisine)) {
    throw new Refus('Refus : --voisine-reelle attend le nom exact d\'une vraie base de l\'instance (« achats » ou chevalier_ia_<espace>_db, minuscules, chiffres et « _ » seulement).');
  }
  if (FORME_BASE_ESSAI.test(voisine) || voisine === base) {
    throw new Refus('Refus : --voisine-reelle ne peut être ni une base d\'essai ni la base à installer.');
  }
  return voisine;
}

/** L'espace donné doit être EXACTEMENT celui du nom de la base (égalité stricte : un espace d'essai n'a ni tiret ni autre écriture). */
function verifierEspace(espace, espaceDuNom) {
  if (typeof espace !== 'string' || !/^[a-z0-9]{8,16}$/.test(espace)) {
    throw new Refus('Refus : --espace manquant ou invalide (lettres minuscules et chiffres, fini par « essai »).');
  }
  if (espace !== espaceDuNom) {
    throw new Refus(`Refus : l'espace donné n'est pas celui de la base (attendu : ${espaceDuNom}).`);
  }
  return espace;
}

function verifierCompte(compte) {
  if (compte === undefined) return undefined;
  if (typeof compte !== 'string' || !/^[a-z_][a-z0-9_-]{0,62}$/.test(compte)) {
    throw new Refus('Refus : --compte invalide (un nom de compte PostgreSQL simple : lettres minuscules, chiffres, « _ », « - »).');
  }
  if (ROLES_DU_COMPTE.includes(compte) || compte === 'indicateurs' || compte.startsWith('pg_')) {
    throw new Refus('Refus : --compte doit être le compte de CONNEXION de la porte, pas un des rôles de la base.');
  }
  return compte;
}

/** Lit les arguments. Rend { base, espace, compte, pourDeBon, creer, remiseAZero, confirmer, couper, connexionFichier }. */
function lireArguments(argv) {
  const avecValeur = { '--base': 'base', '--espace': 'espace', '--compte': 'compte', '--confirmer': 'confirmer', '--connexion': 'connexionFichier', '--voisine-reelle': 'voisineReelle' };
  const sansValeur = { '--pour-de-bon': 'pourDeBon', '--creer': 'creer', '--remise-a-zero': 'remiseAZero', '--couper-les-connexions': 'couper', '--etat': 'etat' };
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (avecValeur[a]) {
      if (i + 1 >= argv.length) throw new Refus(`Refus : ${a} attend une valeur.`);
      if (o[avecValeur[a]] !== undefined) throw new Refus(`Refus : ${a} est donné deux fois.`);
      o[avecValeur[a]] = argv[i += 1];
    } else if (sansValeur[a]) {
      o[sansValeur[a]] = true;
    } else {
      // Un argument inconnu n'est jamais ignoré (une faute de frappe sur --pour-de-bon ne doit pas devenir autre chose en silence).
      throw new Refus('Refus : argument inconnu. Arguments : --base, --espace, --compte, --connexion, --voisine-reelle, --pour-de-bon, --creer, --remise-a-zero, --confirmer, --couper-les-connexions, --etat.');
    }
  }
  return o;
}

/** Contrôle TOUT ce qui peut l'être sans connexion. Rend le plan de travail, ou lève un Refus. */
function preparerPlan(argv) {
  const o = lireArguments(argv);
  const espaceDuNom = verifierNomBase(o.base);
  const espace = verifierEspace(o.espace, espaceDuNom);
  const compte = verifierCompte(o.compte);
  const voisineReelle = verifierVoisine(o.voisineReelle, o.base);
  if (o.remiseAZero) {
    if (!o.pourDeBon) throw new Refus('Refus : --remise-a-zero supprime la base d\'essai : il exige aussi --pour-de-bon.');
    if (o.confirmer !== o.base) {
      throw new Refus('Refus : --remise-a-zero supprime la base d\'essai et tout ce qu\'elle contient. Pour confirmer, ajouter : --confirmer <le nom exact de la base>.');
    }
  } else {
    if (o.confirmer !== undefined) throw new Refus('Refus : --confirmer ne sert qu\'avec --remise-a-zero.');
    if (o.couper) throw new Refus('Refus : --couper-les-connexions ne sert qu\'avec --remise-a-zero.');
  }
  if (o.creer && !o.pourDeBon) throw new Refus('Refus : --creer ne sert qu\'avec --pour-de-bon (une répétition à blanc ne crée rien).');
  if (o.etat && (o.pourDeBon || o.creer || o.remiseAZero || o.couper || o.compte || o.voisineReelle)) {
    throw new Refus('Refus : --etat est une lecture seule : il ne se combine avec aucune option qui écrit (--pour-de-bon, --creer, --remise-a-zero, --couper-les-connexions, --compte, --voisine-reelle).');
  }
  return { base: o.base, espace, compte, pourDeBon: !!o.pourDeBon, creer: !!o.creer, remiseAZero: !!o.remiseAZero, couper: !!o.couper, connexionFichier: o.connexionFichier, voisineReelle, etat: !!o.etat };
}

function estDansLeDepot(fichier) {
  const reel = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const rel = path.relative(reel(RACINE_DEPOT), reel(fichier));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** La connexion : un fichier privé hors du dépôt (--connexion) ou les variables INSTALLER_*. Jamais de valeur en dur, jamais d'affichage. */
function lireConnexion(env, fichier) {
  let source = env;
  if (fichier !== undefined) {
    if (!fs.existsSync(fichier)) throw new Refus('Refus : le fichier de connexion est introuvable.');
    if (estDansLeDepot(fichier)) throw new Refus('Refus : le fichier de connexion est DANS le dépôt (public). Le ranger hors du dépôt (ex. ~/.<nom>, droits 600).');
    if ((fs.statSync(fichier).mode & 0o077) !== 0) throw new Refus('Refus : le fichier de connexion est lisible par d\'autres comptes. Faire : chmod 600 <fichier>.');
    source = {};
    for (const ligne of fs.readFileSync(fichier, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(INSTALLER_[A-Z_]+)\s*=(.*)$/.exec(ligne);
      if (m) source[m[1]] = m[2].trim();
    }
  }
  const hote = source.INSTALLER_HOTE || '';
  const utilisateur = source.INSTALLER_UTILISATEUR || '';
  const port = source.INSTALLER_PORT || '5432';
  const sslmode = source.INSTALLER_SSLMODE || '';
  if (!hote || !utilisateur) {
    throw new Refus('Refus : connexion incomplète. Donner INSTALLER_HOTE et INSTALLER_UTILISATEUR (et INSTALLER_MOT_DE_PASSE si besoin) '
      + 'dans l\'environnement, ou --connexion <fichier privé hors du dépôt>.');
  }
  if (/[\0\n\r]/.test(hote) || hote.startsWith('-')) throw new Refus('Refus : INSTALLER_HOTE invalide.');
  if (!/^[A-Za-z_][A-Za-z0-9_.@-]{0,62}$/.test(utilisateur)) throw new Refus('Refus : INSTALLER_UTILISATEUR invalide.');
  if (!/^[0-9]{1,5}$/.test(port)) throw new Refus('Refus : INSTALLER_PORT invalide.');
  if (sslmode && !SSLMODES.includes(sslmode)) throw new Refus('Refus : INSTALLER_SSLMODE invalide.');
  // Hôte local = une prise locale (chemin) ou la boucle locale (dont un proxy lancé sur le Mac). Tout autre hôte : chiffrement exigé.
  const local = hote.startsWith('/') || ['localhost', '127.0.0.1', '::1'].includes(hote);
  if (!local && !SSLMODES_CHIFFRES.includes(sslmode)) {
    throw new Refus('Refus : l\'hôte n\'est pas local : INSTALLER_SSLMODE doit valoir require, verify-ca ou verify-full.');
  }
  return { hote, port, utilisateur, motDePasse: source.INSTALLER_MOT_DE_PASSE || '', sslmode };
}

function fichiersSql(dossier) {
  return fs.readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dossier, f));
}

const entreApostrophes = (chemin) => `'${chemin.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * Le script joué par psql : UNE transaction. Les valeurs (espace, compte) n'y sont jamais collées : elles arrivent par des variables de psql
 * (:'espace', :'compte'), que psql met lui-même entre apostrophes. `fin` = 'rollback' (à blanc) ou 'commit'.
 */
function ecrireScript(migrations, { avecCompte, fin, protegerAppartenances = false, suivi: suiviOption }) {
  if (fin !== 'rollback' && fin !== 'commit') throw new Error('fin invalide');
  // Le suivi (facultatif) : { version, empreintes: { <chemin d'une migration>: <sha256> } }. Chaque migration joue puis s'enregistre.
  let socle;
  if (suiviOption) {
    socle = migrations.find((f) => path.basename(f) === suivi.FICHIER_SOCLE);
    if (!socle) throw new Error(`le suivi des migrations demande ${suivi.FICHIER_SOCLE}`);
    for (const f of migrations) {
      if (!/^[0-9a-f]{64}$/.test(suiviOption.empreintes[f] || '') || !suivi.FORME_FICHIER.test(path.basename(f))) throw new Error('suivi : empreinte ou nom de migration invalide');
    }
    if (suiviOption.version != null && !/^[0-9a-zA-Z._+-]{1,64}$/.test(suiviOption.version)) throw new Error('suivi : version invalide');
  }
  const l = [];
  l.push('\\set ON_ERROR_STOP 1');
  l.push('begin;');
  l.push("set local lock_timeout = '5s';");
  // La base se revérifie elle-même, avant la première migration.
  l.push(`do $garde$ begin if current_database() !~ '${FORME_BASE_ESSAI_SQL}' then raise exception 'installer : cette base n''est pas une base d''essai (chevalier_ia_<espace>essai_db) : rien n''est fait'; end if; end $garde$;`);
  l.push('select current_database() = :\'base\' as bonne_base \\gset');
  l.push('\\if :bonne_base');
  l.push('\\else');
  l.push("do $$ begin raise exception 'installer : la base jointe n''est pas celle demandée : rien n''est fait'; end $$;");
  l.push('\\endif');
  if (avecCompte) {
    // Le compte de connexion est contrôlé AVANT la première migration (échec rapide, rien n'est joué) : il existe, il peut se connecter, il n'a aucun
    // pouvoir d'administration, et ce n'est pas le compte qui joue l'installation (le propriétaire des tables ne doit jamais être le compte de la porte).
    l.push("select set_config('installer.compte', :'compte', true);");
    l.push(`do $$
declare v_compte text := current_setting('installer.compte'); r record; v_admin text;
begin
  select * into r from pg_roles where rolname = v_compte;
  if not found or not r.rolcanlogin then
    raise exception 'installer : le compte de connexion donné n''existe pas dans cette instance (ou ne peut pas se connecter) : le créer d''abord';
  end if;
  if v_compte = current_user or v_compte = session_user then
    raise exception 'installer : le compte de connexion donné est le compte qui joue l''installation : la porte doit avoir son propre compte';
  end if;
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication then
    raise exception 'installer : le compte de connexion donné a un pouvoir d''administration (superutilisateur, BYPASSRLS, CREATEROLE, CREATEDB ou REPLICATION) : ce n''est pas un compte pour la porte';
  end if;
  -- Un pouvoir d'administration PRÊTÉ par un rôle (instance gérée, lecture ou écriture de toutes les données) compte autant qu'un attribut du compte.
  select string_agg(rolname, ', ') into v_admin from pg_roles where rolname in ('cloudsqlsuperuser', 'pg_read_all_data', 'pg_write_all_data') and pg_has_role(v_compte, oid, 'member');
  if v_admin is not null then
    raise exception 'installer : le compte de connexion donné est membre d''un rôle d''administration de l''instance (%) : ce n''est pas un compte pour la porte', v_admin;
  end if;
end $$;`);
  }
  if (protegerAppartenances) {
    // Instance partagée avec une vraie base (--voisine-reelle) : les rôles et leurs appartenances sont ceux de l'instance. Instantanés AVANT la première
    // migration (appartenances, rôles et leurs attributs, réglages de rôle), comparés après le geste « grant » (voir plus bas). Les tables temporaires
    // disparaissent avec la transaction (commit comme rollback). Les mots de passe ne sont pas lisibles sans être superutilisateur : non comparés.
    l.push('create temp table installer_appartenances_avant on commit drop as select roleid, member, grantor, admin_option, inherit_option, set_option from pg_catalog.pg_auth_members;');
    l.push('create temp table installer_roles_avant on commit drop as select oid as roleoid, rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit, rolvaliduntil, rolconfig from pg_catalog.pg_roles;');
    l.push('create temp table installer_reglages_avant on commit drop as select setdatabase, setrole, setconfig from pg_catalog.pg_db_role_setting where setdatabase <> (select oid from pg_catalog.pg_database where datname = current_database());');
    if (avecCompte) {
      // Le compte de connexion DOIT déjà être membre de « porte » : sinon l'installation lui donnerait, dans une instance qui porte une vraie base, l'accès
      // à ses données. (L'essai à part, sans voisine, peut au contraire donner ces rôles à un compte neuf.)
      l.push(`do $$
begin
  if not exists (select 1 from installer_appartenances_avant a join pg_catalog.pg_roles r on r.oid = a.roleid and r.rolname = 'porte'
                   join pg_catalog.pg_roles c on c.oid = a.member and c.rolname = current_setting('installer.compte')) then
    raise exception 'installer : le compte de connexion donné n''est pas déjà membre du rôle porte : avec une vraie base dans l''instance, on ne lui donne pas ces rôles : rien n''est fait';
  end if;
end $$;`);
    }
  }
  if (suiviOption) {
    // La table de suivi d'abord (elle ne dépend de rien ; rejouable) : une base ancienne ou neuve peut ainsi enregistrer chaque migration.
    l.push(`\\i ${entreApostrophes(socle)}`);
  }
  for (const f of migrations) {
    if (!suiviOption) { l.push(`\\i ${entreApostrophes(f)}`); continue; }
    const nom = path.basename(f);
    const numero = Number(suivi.FORME_FICHIER.exec(nom)[1]);
    l.push('select clock_timestamp()::text as suivi_debut \\gset');
    l.push(`\\i ${entreApostrophes(f)}`);
    l.push(`select outillage.suivi_enregistrer(${numero}, '${nom}', '${suiviOption.empreintes[f]}', :'suivi_debut'::timestamptz, ${suiviOption.version == null ? 'null' : `'${suiviOption.version}'`}, 'installateur');`);
  }
  if (suiviOption) {
    // Preuve, dans la transaction : chaque migration de ce passage a SA ligne, avec l'empreinte de SON fichier.
    const valeurs = migrations.map((f) => `(${Number(suivi.FORME_FICHIER.exec(path.basename(f))[1])}, '${path.basename(f)}', '${suiviOption.empreintes[f]}')`).join(', ');
    l.push(`do $$ begin
  if (select count(*) from outillage.suivi_migrations s where (s.numero, s.fichier, s.empreinte_sha256) in (values ${valeurs})) <> ${migrations.length} then
    raise exception 'installer : le suivi des migrations est incomplet (une migration n''a pas sa ligne de suivi) : rien n''est fait';
  end if;
end $$;`);
  }
  // Les gestes d'installation d'un espace (compte propriétaire) : 050 (registre et mode d'emploi), 055 (étiquettes de départ du Courrier).
  l.push("select public.preparer_espace(:'espace');");
  l.push("select public.courrier_preparer_espace(:'espace');");
  if (avecCompte) {
    // Geste hors migration (054, 058, et les rôles d'avant) : le compte de connexion peut ENDOSSER les rôles de la porte (set true) sans HÉRITER de leurs
    // droits (inherit false), comme 058 et tester.js : sans « set role », il ne lit rien. Rejouable (un rejeu remet ces deux options).
    l.push(`do $$
declare v_compte text := current_setting('installer.compte'); v_role text;
begin
  foreach v_role in array array[${ROLES_DU_COMPTE.map((r) => `'${r}'`).join(', ')}] loop
    ${protegerAppartenances
    // Instance partagée : une appartenance qui existe déjà (celle de la vraie porte) n'est JAMAIS regrantée ni changée ; seules les manquantes sont créées.
    ? `if exists (select 1 from installer_appartenances_avant a join pg_catalog.pg_roles r on r.oid = a.roleid and r.rolname = v_role
                  join pg_catalog.pg_roles c on c.oid = a.member and c.rolname = v_compte) then continue; end if;
    `
    : ''}execute format('grant %I to %I with inherit false, set true', v_role, v_compte);
  end loop;
end $$;`);
  }
  if (protegerAppartenances) {
    // Aucune appartenance qui existait ne doit avoir disparu ni changé d'options (ligne par ligne, puis rôle par rôle : une 2e ligne d'un autre auteur du
    // « grant » compte aussi). Une appartenance NOUVELLE n'est permise que si le rôle ou le membre a été créé dans la transaction, ou si c'est exactement le
    // geste du compte (un rôle de la porte, le compte en membre, sans admin ni héritage). Les attributs et réglages des rôles existants ne changent pas.
    l.push(`do $$
declare v_compte text := coalesce(current_setting('installer.compte', true), '');
begin
  if exists (select 1 from installer_appartenances_avant a
              where not exists (select 1 from pg_catalog.pg_auth_members m
                                 where m.roleid = a.roleid and m.member = a.member and m.grantor = a.grantor
                                   and m.admin_option = a.admin_option and m.inherit_option = a.inherit_option and m.set_option = a.set_option)) then
    raise exception 'installer : une appartenance de rôle qui existait a changé ou disparu (instance partagée avec une vraie base) : rien n''est fait';
  end if;
  if exists (select 1 from (select roleid, member, bool_or(admin_option) a, bool_or(inherit_option) i, bool_or(set_option) s from installer_appartenances_avant group by 1, 2) a
              join (select roleid, member, bool_or(admin_option) a, bool_or(inherit_option) i, bool_or(set_option) s from pg_catalog.pg_auth_members group by 1, 2) m
                using (roleid, member)
             where (a.a, a.i, a.s) is distinct from (m.a, m.i, m.s)) then
    raise exception 'installer : une appartenance de rôle qui existait a changé d''options (instance partagée avec une vraie base) : rien n''est fait';
  end if;
  if exists (select 1 from pg_catalog.pg_auth_members m
              where not exists (select 1 from installer_appartenances_avant a where a.roleid = m.roleid and a.member = m.member and a.grantor = m.grantor)
                and m.roleid in (select roleoid from installer_roles_avant) and m.member in (select roleoid from installer_roles_avant)
                and not (v_compte <> '' and not m.admin_option and not m.inherit_option
                         and m.roleid in (select oid from pg_catalog.pg_roles where rolname = any(array[${ROLES_DU_COMPTE.map((r) => `'${r}'`).join(', ')}]))
                         and m.member = (select oid from pg_catalog.pg_roles where rolname = v_compte))) then
    raise exception 'installer : une appartenance de rôle NOUVELLE entre des rôles qui existaient déjà (instance partagée avec une vraie base) : rien n''est fait';
  end if;
  if exists (select 1 from installer_roles_avant a join pg_catalog.pg_roles r on r.oid = a.roleoid
              where (a.rolname, a.rolsuper, a.rolinherit, a.rolcreaterole, a.rolcreatedb, a.rolcanlogin, a.rolreplication, a.rolbypassrls, a.rolconnlimit, a.rolvaliduntil, a.rolconfig)
                    is distinct from (r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin, r.rolreplication, r.rolbypassrls, r.rolconnlimit, r.rolvaliduntil, r.rolconfig)
                 or not exists (select 1 from pg_catalog.pg_roles x where x.oid = a.roleoid)) then
    raise exception 'installer : un rôle qui existait a changé d''attributs (instance partagée avec une vraie base) : rien n''est fait';
  end if;
  if exists (select 1 from installer_roles_avant a where not exists (select 1 from pg_catalog.pg_roles x where x.oid = a.roleoid)) then
    raise exception 'installer : un rôle qui existait a disparu (instance partagée avec une vraie base) : rien n''est fait';
  end if;
  if exists ((select setdatabase, setrole, setconfig from installer_reglages_avant except select setdatabase, setrole, setconfig from pg_catalog.pg_db_role_setting)
             union all
             (select setdatabase, setrole, setconfig from pg_catalog.pg_db_role_setting where setdatabase <> (select oid from pg_catalog.pg_database where datname = current_database())
              except select setdatabase, setrole, setconfig from installer_reglages_avant)) then
    raise exception 'installer : un réglage de rôle ou de base (ALTER ROLE / ALTER DATABASE … SET) a changé (instance partagée avec une vraie base) : rien n''est fait';
  end if;
end $$;`);
  }
  // Contrôles, dans la transaction : l'espace a bien reçu sa copie du registre, du mode d'emploi et ses étiquettes ; le compte est membre.
  l.push("select set_config('app.espace_id', :'espace', true);");
  l.push(`do $$
declare v_n bigint; v_role text; v_compte text := coalesce(current_setting('installer.compte', true), '');
begin
  select count(*) into v_n from public.registre_tables;
  if v_n = 0 then raise exception 'installer : le registre de l''espace est vide après preparer_espace'; end if;
  select count(*) into v_n from public.mode_emploi_champs;
  if v_n = 0 then raise exception 'installer : le mode d''emploi de l''espace est vide après preparer_espace'; end if;
  select count(*) into v_n from public.courrier_etiquettes;
  if v_n < 3 then raise exception 'installer : % étiquette(s) de départ du Courrier au lieu de 3 au moins', v_n; end if;
  if v_compte <> '' then
    foreach v_role in array array[${ROLES_DU_COMPTE.map((r) => `'${r}'`).join(', ')}] loop
      if not pg_has_role(v_compte, v_role, 'set') then raise exception 'installer : le compte de connexion ne peut pas endosser %', v_role; end if;
      ${protegerAppartenances
    // Instance partagée : une appartenance préexistante peut hériter (c'est celle de la vraie porte) ; seule celle que le script vient de créer doit être inherit false.
    ? `if pg_has_role(v_compte, v_role, 'usage') and not exists (select 1 from installer_appartenances_avant a join pg_catalog.pg_roles r on r.oid = a.roleid and r.rolname = v_role
                                                                join pg_catalog.pg_roles c on c.oid = a.member and c.rolname = v_compte) then`
    : "if pg_has_role(v_compte, v_role, 'usage') then"} raise exception 'installer : le compte de connexion hérite des droits de % (attendu : inherit false)', v_role; end if;
    end loop;
  end if;
end $$;`);
  // Comme au vrai « commit » : les contrôles différés sont joués maintenant, pour que la répétition à blanc refuse ce que l'installation refuserait.
  l.push('set constraints all immediate;');
  l.push(`${fin};`);
  return `${l.join('\n')}\n`;
}

function trouverPsql(env) {
  const dossier = env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
  const psql = path.join(dossier, 'psql');
  if (!fs.existsSync(psql)) throw new Refus(`Introuvable : ${psql}. Installer Postgres.app (PostgreSQL 17) ou donner le dossier des binaires dans PG_BIN.`);
  return psql;
}

/** Retire d'un texte toute trace du mot de passe (ceinture et bretelles : psql ne l'écrit pas, mais un message d'erreur ne doit jamais le porter). */
function sansSecret(texte, motDePasse) {
  const t = String(texte || '');
  return motDePasse ? t.split(motDePasse).join('***') : t;
}

function creerPsql(psql, cx, env, { lectureSeule = false } = {}) {
  // Environnement PROPRE : aucune variable PG* du terminal ; le mot de passe seulement ici, jamais dans les arguments.
  const envPsql = { PATH: env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C', PGCONNECT_TIMEOUT: '15', PGAPPNAME: 'installer-base-essai' };
  if (cx.motDePasse) envPsql.PGPASSWORD = cx.motDePasse;
  if (cx.sslmode) envPsql.PGSSLMODE = cx.sslmode;
  // -w : ne demande jamais un mot de passe au clavier (un programme lancé par un robot ne doit pas rester bloqué).
  const commun = ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=1', '-h', cx.hote, '-p', cx.port, '-U', cx.utilisateur];
  // `entree` : le SQL lu par psql sur son entrée (les variables :'nom' de psql n'y sont remplacées que là ou dans un fichier, jamais avec « -c »).
  return (base, args, entree) => {
    const r = spawnSync(psql, [...commun, '-d', base, ...args], { encoding: 'utf8', input: entree, env: { ...envPsql, PGOPTIONS: `-c client_min_messages=error${lectureSeule ? ' -c default_transaction_read_only=on' : ''}` }, maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw r.error;
    return { status: r.status, stdout: sansSecret(r.stdout, cx.motDePasse), stderr: sansSecret(r.stderr, cx.motDePasse) };
  };
}

/** Joue le plan. `dire` reçoit les lignes à afficher. Rend 0 (réussi) ou 1 (échec) ; les refus d'avant connexion sont levés par preparerPlan. */
function installer(plan, cx, { env = process.env, dire = console.log } = {}) {
  const migrations = fichiersSql(path.join(ICI, 'migrations'));
  if (migrations.length === 0) throw new Refus('Aucune migration trouvée.');
  // Le nom est revérifié ici : aucune fonction de ce fichier ne parle à une base sans être passée par verifierNomBase.
  verifierNomBase(plan.base);
  if (plan.etat) {
    // Lecture seule (session en lecture seule) : rien n'est créé, rien n'est écrit.
    const lecture = creerPsql(trouverPsql(env), cx, env, { lectureSeule: true });
    try {
      const s = suivi.lireSuivi(lecture, plan.base);
      for (const ligne of suivi.formaterEtat(plan.base, suivi.comparer(suivi.listerMigrations(), s.lignes), { tableAbsente: s.tableAbsente })) dire(ligne);
      return 0;
    } catch (e) { dire(`Erreur : ${e.message}`); return 1; }
  }
  const psql = creerPsql(trouverPsql(env), cx, env);
  const lignesSuivi = suivi.listerMigrations();
  const empreintes = Object.fromEntries(lignesSuivi.map((m) => [m.chemin, m.empreinte]));
  const suiviOption = { version: suivi.versionOutil(), empreintes };
  const variables = ['-v', `base=${plan.base}`, '-v', `espace=${plan.espace}`, ...(plan.compte ? ['-v', `compte=${plan.compte}`] : [])];
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'installer-base-'));
  const echec = (titre, r) => { dire(`\nÉCHEC : ${titre}\n${r.stderr}${r.stdout}`.trimEnd()); return 1; };
  try {
    dire(`Base d'essai : ${plan.base} · espace : ${plan.espace} · ${migrations.length} migrations (001 à ${path.basename(migrations[migrations.length - 1]).slice(0, 3)})`
      + ` · compte de connexion : ${plan.compte || '(non donné : geste « grant » non fait)'}`);

    // La base de service « postgres » ne sert qu'à savoir si la base d'essai existe, à la créer et, pour une remise à zéro, à la supprimer.
    const existe = () => {
      const r = psql('postgres', ['-t', '-A', '-v', `base=${plan.base}`], "select count(*) from pg_database where datname = :'base';\n");
      if (r.status !== 0) return { erreur: r };
      return { oui: r.stdout.trim() === '1' };
    };
    const e = existe();
    if (e.erreur) return echec('connexion impossible (hôte, compte ou mot de passe : vérifier INSTALLER_* ou le fichier de connexion)', e.erreur);

    // Une instance d'essai ne contient QUE des bases d'essai : les rôles (porte, robot_reflets…) sont ceux de l'instance, pas de la base. Les rendre au compte
    // de connexion, ou rejouer leurs droits, toucherait aussi une vraie base voisine. Aucune option pour passer outre.
    // Exception nommée : --voisine-reelle (valeur déjà passée par verifierVoisine), liée par une variable de psql, jamais collée dans le SQL.
    const argsVoisine = plan.voisineReelle ? ['-v', `voisine=${plan.voisineReelle}`] : [];
    if (plan.voisineReelle) {
      const v = psql('postgres', ['-t', '-A', ...argsVoisine], "select count(*) from pg_database where datname = :'voisine' and not datistemplate;\n");
      if (v.status !== 0) return echec('la liste des bases de l\'instance n\'a pas pu être lue : rien n\'est fait', v);
      if (v.stdout.trim() !== '1') {
        dire('\nRefus : la base donnée par --voisine-reelle n\'existe pas dans cette instance (faute de frappe ?). Rien n\'a été fait.');
        return 2;
      }
    }
    const voisines = psql('postgres', ['-t', '-A', ...argsVoisine],
      `select count(*) from pg_database where not datistemplate and (datname = 'achats' or datname ~ '^chevalier_ia_.*_db$') and datname !~ '${FORME_BASE_ESSAI_SQL}'${plan.voisineReelle ? " and datname <> :'voisine'" : ''};\n`);
    if (voisines.status !== 0) return echec('la liste des bases de l\'instance n\'a pas pu être lue : rien n\'est fait', voisines);
    if (voisines.stdout.trim() !== '0') {
      dire('\nRefus : cette instance contient une base applicative qui n\'est pas une base d\'essai. Une base d\'essai s\'installe dans une instance '
        + 'qui ne contient que des bases d\'essai (les rôles sont partagés par toute l\'instance). Rien n\'a été fait.');
      return 2;
    }
    if (plan.voisineReelle && plan.compte) {
      // Avant toute création : le compte doit DÉJÀ être membre de « porte » (le script le revérifie dans la transaction).
      const m = psql('postgres', ['-t', '-A', '-v', `compte=${plan.compte}`],
        "select count(*) from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles c on c.oid = m.member where r.rolname = 'porte' and c.rolname = :'compte';\n");
      if (m.status !== 0) return echec('les appartenances de rôles de l\'instance n\'ont pas pu être lues : rien n\'est fait', m);
      if (Number(m.stdout.trim()) < 1) {
        dire('\nRefus : avec une vraie base dans l\'instance, le compte de connexion doit DÉJÀ être membre du rôle porte (on ne lui donne pas ces rôles ici). Rien n\'a été fait.');
        return 2;
      }
    }
    if (plan.voisineReelle) {
      dire(`  !!  instance PARTAGÉE avec la VRAIE base « ${plan.voisineReelle} » (exception nommée ; accord de Jérôme requis) : le programme ne s'y connecte pas ; `
        + 'les appartenances de rôles qui existent déjà sont comparées avant/après, et l\'installation s\'arrête si l\'une change.');
    }

    if (plan.remiseAZero) {
      verifierNomBase(plan.base);   // juste avant le seul « drop database » de ce programme
      if (e.oui) {
        dire(`Remise à zéro : suppression de ${plan.base}…`);
        const r = psql('postgres', ['-v', `base=${plan.base}`], `drop database :"base"${plan.couper ? ' with (force)' : ''};\n`);
        if (r.status !== 0) return echec('la base d\'essai n\'a pas pu être supprimée (des connexions ouvertes ? relancer avec --couper-les-connexions). Rien n\'a été changé.', r);
      }
      const r = psql('postgres', ['-v', `base=${plan.base}`], 'create database :"base";\n');
      if (r.status !== 0) return echec('la base d\'essai n\'a pas pu être recréée. Elle n\'existe plus : relancer la même commande.', r);
      dire(`  ok  base ${plan.base} recréée, vide`);
    } else if (!e.oui) {
      if (!plan.creer) {
        dire(`\nLa base ${plan.base} n'existe pas dans cette instance. Pour la créer (vide) puis l'installer : ajouter --pour-de-bon --creer.`);
        return 1;
      }
      const r = psql('postgres', ['-v', `base=${plan.base}`], 'create database :"base";\n');
      if (r.status !== 0) return echec('la base d\'essai n\'a pas pu être créée', r);
      dire(`  ok  base ${plan.base} créée, vide`);
    }

    const jouer = (fin) => {
      const script = path.join(dossier, `${fin}.sql`);
      fs.writeFileSync(script, ecrireScript(migrations, { avecCompte: !!plan.compte, fin, protegerAppartenances: !!plan.voisineReelle, suivi: suiviOption }), { mode: 0o600 });
      return psql(plan.base, [...variables, '-o', '/dev/null', '-f', script]);   // les résultats des « select » ne sont pas affichés ; les erreurs, si
    };
    let r = jouer('rollback');
    if (r.status !== 0) return echec(`la répétition à blanc a échoué : rien n'a été installé (transaction annulée).${plan.remiseAZero ? ' La base d\'essai est VIDE (remise à zéro faite) : corriger, puis relancer la même commande.' : ''}`, r);
    dire('  ok  répétition à blanc (une transaction, terminée par « rollback »)');
    dire(`  ok  suivi des migrations : ${lignesSuivi.length} lignes seraient écrites dans outillage.suivi_migrations (une par migration, empreinte SHA-256 du fichier, dans la même transaction) ; à blanc : aucune n'est écrite`);
    if (!plan.pourDeBon) {
      dire('\nRépétition à blanc réussie : RIEN n\'a été écrit. Pour installer : la même commande avec --pour-de-bon.');
      return 0;
    }
    // Les fichiers n'ont pas changé depuis le calcul des empreintes (sinon la ligne de suivi porterait une empreinte fausse) : contrôle juste avant l'installation pour de bon.
    const change = () => suivi.listerMigrations().filter((m) => empreintes[m.chemin] !== m.empreinte).map((m) => m.fichier);
    const avant = change();
    if (avant.length > 0) {
      dire(`\nRefus : un fichier de migration a changé pendant la répétition à blanc (${avant.join(', ')}) : rien n'est installé. Relancer la commande.`);
      return 1;
    }
    r = jouer('commit');
    if (r.status !== 0) return echec(`l'installation a échoué alors que la répétition avait réussi : la transaction a dû être annulée, mais VÉRIFIER L'ÉTAT DE LA BASE avant de continuer (relancer une répétition à blanc). Si « lock timeout », relancer un peu plus tard.${plan.remiseAZero ? ' La base d\'essai est peut-être VIDE (remise à zéro faite).' : ''}`, r);
    dire('  ok  installation (une transaction, terminée par « commit »)');
    const apres = change();
    if (apres.length > 0) {
      dire(`\nATTENTION : ${apres.join(', ')} a changé PENDANT l'installation : la ligne de suivi peut porter une empreinte qui n'est pas celle du fichier joué. Relancer l'installation, ou le rattrapage après vérification.`);
      return 1;
    }
    dire(`  ok  suivi des migrations : ${lignesSuivi.length} lignes écrites (outillage.suivi_migrations)`);
    dire(`  ok  espace ${plan.espace} préparé (registre, mode d'emploi, étiquettes du Courrier)`);
    if (plan.compte) dire(`  ok  ${plan.compte} membre de ${ROLES_DU_COMPTE.join(', ')}`);
    else dire(`  à faire (compte propriétaire) : relancer avec --compte <compte de connexion> pour le rendre membre de ${ROLES_DU_COMPTE.join(', ')}`);
    dire(`\nInstallée : ${plan.base}.`);
    return 0;
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true });   // seulement le dossier temporaire créé ci-dessus (les scripts joués, sans aucun secret)
  }
}

function principal() {
  try {
    const plan = preparerPlan(process.argv.slice(2));
    const cx = lireConnexion(process.env, plan.connexionFichier);
    process.exit(installer(plan, cx));
  } catch (e) {
    if (e instanceof Refus) { console.error(e.message); process.exit(2); }
    console.error(`Erreur inattendue : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { trouverPsql, creerPsql, verifierNomBase, verifierVoisine, verifierEspace, verifierCompte, lireArguments, preparerPlan, lireConnexion, ecrireScript, installer, Refus, FORME_BASE_ESSAI, ROLES_DU_COMPTE };

if (require.main === module) principal();
