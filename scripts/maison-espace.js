// Écrit le SEUL champ `espace` de la fiche reglages_maison/maison d'un projet (29/11/2026) : il donne le nom de la clé d'API n8n du bâtiment, <NOM>_N8N_API_KEY
// (functions/src/securite/cle-n8n.js). « os » pour le CRM de Jérôme, « immeuble » pour l'immeuble, l'identifiant interne d'une maison.
//
//   node scripts/maison-espace.js --projet <id du projet Firebase> --espace <identifiant de l'espace>
//        vérifie l'identifiant et dit quel nom de clé il donnera (essai à blanc : rien n'est écrit, rien n'est lu en ligne)
//   ... la même commande avec --oui      écrit vraiment, et SEULEMENT ce champ (PATCH avec updateMask.fieldPaths=espace) ; la fiche doit déjà exister
//                                        (currentDocument.exists=true : le script ne crée jamais une fiche vide qui ferait refuser tout le serveur).
//
// Se lance depuis le Mac, avec le compte gcloud de Jérôme (gcloud auth print-access-token), comme scripts/console-registre.js : aucune clé ni secret ici.
// Dépôt public : aucun identifiant d'espace ni de projet dans ce fichier ; tout arrive par les arguments.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nomCleN8n } from '../functions/src/securite/nom-espace.js';
import { MOTIF_PROJET, COLLECTION_REGISTRE } from '../functions/src/console/registre.js';

/** Lit les arguments ; renvoie { projet, espace, oui } ou lance une erreur en français. */
export function lireArguments(args) {
  const r = { oui: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--oui') r.oui = true;
    else if (['--projet', '--espace'].includes(a)) r[a.slice(2)] = args[++i] ?? '';
    else throw new Error(`argument inconnu : ${a}`);
  }
  if (!MOTIF_PROJET.test(r.projet || '')) throw new Error('--projet manquant ou invalide (identifiant du projet Firebase)');
  if (!nomCleN8n(r.espace)) throw new Error('--espace manquant ou invalide (identifiant d\'espace : « os », « immeuble », ou l\'identifiant interne d\'une maison). Rien n\'a été écrit.');
  return r;
}

const adresseFiche = (projet) => `https://firestore.googleapis.com/v1/projects/${projet}/databases/(default)/documents/${COLLECTION_REGISTRE}/maison`; // reglages_maison/maison (même collection que le registre de la Console)

/** Écrit le seul champ `espace` (REST) ; la fiche doit exister. */
export async function ecrireEspace({ projet, jeton, espace, requete = fetch }) {
  const params = new URLSearchParams();
  params.append('updateMask.fieldPaths', 'espace');
  params.append('currentDocument.exists', 'true');
  const rep = await requete(`${adresseFiche(projet)}?${params}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${jeton}`, 'x-goog-user-project': projet, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { espace: { stringValue: espace } } }),
  });
  if (rep.status !== 200) {
    const corps = await rep.json().catch(() => ({}));
    const statut = corps?.error?.status;
    if (statut === 'NOT_FOUND' || statut === 'FAILED_PRECONDITION') throw new Error('la fiche reglages_maison/maison n\'existe pas dans ce projet : rien n\'a été écrit.');
    throw new Error(`écriture refusée (${statut || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  }
}

/** Le déroulé ; réseau et jeton remplaçables dans les tests (aucun appel réseau dans les tests). Rend 'essai' ou 'ecrit'. */
export async function principal(args, {
  lireJeton = () => execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim(),
  requete = fetch,
  afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  afficher(`Clé d'API n8n que lira ce bâtiment : ${nomCleN8n(a.espace)} (repli sur l'ancien nom tant qu'elle manque).`);
  if (!a.oui) { afficher('Essai à blanc : rien n\'a été écrit. Ajoute --oui pour écrire le champ « espace ».'); return 'essai'; }
  await ecrireEspace({ projet: a.projet, jeton: lireJeton(), espace: a.espace, requete });
  afficher('Fait : champ « espace » écrit (et seulement lui). Compter environ 6 minutes avant que les fonctions lisent le nouveau nom (fiche gardée 1 minute, clé gardée 5 minutes).');
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
