#!/usr/bin/env node
// IMPRIME la commande exacte pour installer À LA MAIN une migration sur une vraie base ET l'inscrire dans le suivi (source « manuel », avec la date), dans UNE SEULE transaction :
// le fichier de migration, puis l'appel à outillage.suivi_enregistrer(…). Ce programme ne se connecte à rien, n'écrit rien (il lit le fichier et le commit du dépôt) : il PRÉPARE un texte.
// Décision de Jérôme du 18/12/2026 (relecture Fable de la PR 1228) : sans cela, une migration installée à la main sur une vraie base ne serait connue que par le rattrapage, sans date.
//
// Utilisation :   node outils/base/commande-installation-manuelle.js --migration 119 --base chevalier_ia_<espace>_db
// Pour 119 elle-même : le fichier crée la table, puis l'appel s'y inscrit (même transaction). Pour toute autre migration : 119 doit être installée avant.
// Avant de jouer la commande : sauvegarde de la base, répétition à blanc, accord de Jérôme (usage du dépôt). La connexion (hôte, port, compte) vient du terminal : ici des variables à adapter.
'use strict';

const path = require('path');
const suivi = require('./suivi-migrations');
const { verifierNomBaseSuivi } = require('./etat-migrations');
const { Refus } = require('./installer');

/** Les arguments de psql (sans le programme), prêts à être joués : une transaction (-1), le fichier, puis l'inscription au suivi. */
function argumentsPsql({ migration, base }, dossier) {
  verifierNomBaseSuivi(base);
  if (typeof migration !== 'string' || !/^[0-9]{3,4}$/.test(migration)) throw new Refus('Refus : --migration attend le numéro de la migration (3 ou 4 chiffres, ex. 119).');
  const m = suivi.listerMigrations(dossier).find((x) => x.numero === Number(migration));
  if (!m) throw new Refus(`Refus : aucune migration ${migration} dans outils/base/migrations.`);
  const appel = `select outillage.suivi_enregistrer(${m.numero}, '${m.fichier}', '${m.empreinte}', null, ${(() => { const v = suivi.versionOutil(); return v ? `'${v}'` : 'null'; })()}, 'manuel');`;
  return { m, args: ['-X', '-v', 'ON_ERROR_STOP=1', '-1', '-d', base, '-f', m.chemin, '-c', appel], appel };
}

const entreApostrophes = (t) => {
  const x = String(t);
  if (/^[A-Za-z0-9_./=:+-]+$/.test(x)) return x;
  return /^[^"$`\\]*$/.test(x) ? `"${x}"` : `'${x.replace(/'/g, "'\\''")}'`;
};

/** Le texte à montrer : la commande complète, avec les variables de connexion à adapter. */
function texteCommande(o, dossier) {
  const { m, args } = argumentsPsql(o, dossier);
  const l = [];
  l.push(`# Migration ${m.fichier} sur ${o.base} : fichier + inscription au suivi (source « manuel »), UNE transaction. Empreinte du fichier : ${m.empreinte}`);
  if (m.numero !== 119) l.push('# Prérequis : la migration 119 (table de suivi) est déjà installée dans cette base. Sauvegarde et répétition à blanc faites avant.');
  else l.push('# Cette migration crée la table de suivi puis s\'y inscrit. Sauvegarde et répétition à blanc faites avant.');
  l.push(`psql -h "$HOTE" -p "\${PORT:-5432}" -U "$COMPTE" ${args.map(entreApostrophes).join(' ')}`);
  l.push('# $HOTE, $PORT, $COMPTE : la connexion de l\'installation (proxy local de l\'instance, compte propriétaire des tables). Le mot de passe passe par PGPASSWORD, jamais écrit ici.');
  l.push('# Ensuite : node outils/base/etat-migrations.js --base ' + o.base + '  (la migration doit apparaître « installée », datée, source « manuel »).');
  return l.join('\n');
}

function lireArgumentsCommande(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--migration' || a === '--base') {
      if (i + 1 >= argv.length) throw new Refus(`Refus : ${a} attend une valeur.`);
      const cle = a.slice(2);
      if (o[cle] !== undefined) throw new Refus(`Refus : ${a} est donné deux fois.`);
      o[cle] = argv[i += 1];
    } else throw new Refus('Refus : argument inconnu. Arguments : --migration <numéro>, --base <nom de la base>.');
  }
  return o;
}

function principal() {
  try {
    console.log(texteCommande(lireArgumentsCommande(process.argv.slice(2))));
  } catch (e) {
    if (e instanceof Refus) { console.error(e.message); process.exit(2); }
    console.error(`Erreur inattendue : ${e.message}`);
    process.exit(1);
  }
}

module.exports = { argumentsPsql, texteCommande, lireArgumentsCommande, DOSSIER: path.join(__dirname, 'migrations') };

if (require.main === module) principal();
