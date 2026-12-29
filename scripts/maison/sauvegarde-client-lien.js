// Fabrique le lien « Autoriser » de la sauvegarde mensuelle d'un client (spec « sauvegardes et restauration », C2), valable 7 jours.
//
//   node scripts/maison/sauvegarde-client-lien.js --projet <projet de la maison> --espace <identifiant de l'espace>
//
// Lit le réglage `<ESPACE>_SAUVEGARDE_CLIENT` avec gcloud (jamais affiché) et n'écrit que le lien. Le lien seul ne suffit pas : l'accord n'est gardé que s'il vient
// du compte Google écrit dans le réglage. Dépôt public : aucun projet ni adresse ici.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { adresseFonction } from '../../functions/src/securite/maison.js';
import { nomSecretReglage, lireReglage } from '../../functions/src/sauvegarde-client/branchement.js';
import { fabriquerJeton } from '../../functions/src/sauvegarde-client/accord.js';

const lireAvecGcloud = (projet, secret) => execFileSync('gcloud', ['secrets', 'versions', 'access', 'latest', `--secret=${secret}`, `--project=${projet}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

export function principal(args, { lire = lireAvecGcloud, maintenant = Date.now, afficher = (t) => console.log(t) } = {}) {
  const valeur = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
  const projet = valeur('--projet');
  const espace = valeur('--espace');
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projet ?? '') || !espace) throw new Error('usage : --projet <projet> --espace <espace>');
  let reglage = null;
  try { reglage = lireReglage(lire(projet, nomSecretReglage(espace))); } catch { /* absent ou illisible : même message */ }
  if (!reglage) throw new Error('réglage absent ou mal formé : rien n’a été fabriqué');
  afficher(`${adresseFonction('sauvegardeClientAccord', projet)}?lien=${fabriquerJeton(reglage.clientSecret, Math.floor(maintenant() / 1000), { projet, espace })}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { principal(process.argv.slice(2)); } catch (e) { console.error(`Refusé : ${e.message}`); process.exit(1); }
}
