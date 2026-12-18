#!/usr/bin/env node
// L'ÉTAT DES MIGRATIONS d'une base (d'essai ou VRAIE) : pour chaque fichier de outils/base/migrations, est-il installé (une ligne dans outillage.suivi_migrations,
// même empreinte), absent, modifié depuis l'installation (empreinte différente) ? Et y a-t-il en base une ligne dont le fichier n'existe pas (inconnue) ?
// LECTURE SEULE, toujours : la session psql est en lecture seule (default_transaction_read_only = on), il n'y a aucune option qui écrit.
// Décision de Jérôme du 18/12/2026 : savoir précisément quelle architecture est installée. Remplace la liste « installée / pas encore installée » tenue à la main dans REGLES.md.
//
// Utilisation :   node outils/base/etat-migrations.js --base chevalier_ia_<espace>_db [--connexion <fichier privé hors du dépôt>] [--tout]
//   --tout : montre aussi les migrations installées sans anomalie (sinon : seulement les anomalies et le résumé).
// Connexion : mêmes variables que installer.js (INSTALLER_HOTE, INSTALLER_PORT, INSTALLER_UTILISATEUR, INSTALLER_MOT_DE_PASSE, INSTALLER_SSLMODE) ou --connexion <fichier>.
// Pour une vraie base, passer par le proxy local de l'instance (hôte 127.0.0.1) ; le compte doit pouvoir lire outillage.suivi_migrations (le compte qui installe).
// Noms acceptés : chevalier_ia_<espace>_db, chevalier_ia_<espace>essai_db et « achats » (l'ancienne base d'un espace). Aucun autre : « postgres » est refusé.
'use strict';

const suivi = require('./suivi-migrations');
const { trouverPsql, creerPsql, lireConnexion, Refus } = require('./installer');

const FORME_BASE = /^(achats|chevalier_ia_[a-z0-9]{3,16}_db)$/;

/** Le nom d'une base dont on peut lire l'état (d'essai ou vraie). Seule porte d'entrée d'un nom dans les programmes de suivi. */
function verifierNomBaseSuivi(nom) {
  if (typeof nom !== 'string' || !FORME_BASE.test(nom)) {
    throw new Refus('Refus : --base doit être le nom exact d\'une base de Chevalier IA OS : chevalier_ia_<espace>_db, chevalier_ia_<espace>essai_db ou achats (minuscules et chiffres).');
  }
  return nom;
}

function lireArgumentsEtat(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--base' || a === '--connexion') {
      if (i + 1 >= argv.length) throw new Refus(`Refus : ${a} attend une valeur.`);
      const cle = a === '--base' ? 'base' : 'connexionFichier';
      if (o[cle] !== undefined) throw new Refus(`Refus : ${a} est donné deux fois.`);
      o[cle] = argv[i += 1];
    } else if (a === '--tout') o.tout = true;
    else throw new Refus('Refus : argument inconnu. Arguments : --base, --connexion, --tout (lecture seule : aucune option n\'écrit).');
  }
  verifierNomBaseSuivi(o.base);
  return { base: o.base, connexionFichier: o.connexionFichier, tout: !!o.tout };
}

function etat(plan, cx, { env = process.env, dire = console.log } = {}) {
  const lecture = creerPsql(trouverPsql(env), cx, env, { lectureSeule: true });
  try {
    const s = suivi.lireSuivi(lecture, plan.base);
    for (const l of suivi.formaterEtat(plan.base, suivi.comparer(suivi.listerMigrations(), s.lignes), { tout: plan.tout, tableAbsente: s.tableAbsente })) dire(l);
    return 0;
  } catch (e) { dire(`Erreur : ${e.message}`); return 1; }
}

function principal() {
  try {
    const plan = lireArgumentsEtat(process.argv.slice(2));
    process.exit(etat(plan, lireConnexion(process.env, plan.connexionFichier)));
  } catch (e) {
    if (e instanceof Refus) { console.error(e.message); process.exit(2); }
    console.error(`Erreur inattendue : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { verifierNomBaseSuivi, lireArgumentsEtat, etat };

if (require.main === module) principal();
