// Serveur de test : contrôle du nom du site Hosting de test, utilisable AVANT `firebase target:apply`.
// Règle : l'identifiant du site vaut EXACTEMENT « <identifiant du projet>-test » (la barrière d'origine des fonctions de production en dépend).
// Usage : PROJET=<projet> SITE_TEST=<site> node scripts/serveur-test/verifier-site.js   (code de sortie 1 si le nom est faux ; aucune valeur n'est écrite dans le dépôt).
import { fileURLToPath } from 'node:url';

export function verifierNomSite(projet, site) {
  if (typeof projet !== 'string' || !projet.trim()) return { ok: false, message: 'PROJET manque.' };
  if (typeof site !== 'string' || !site.trim()) return { ok: false, message: 'SITE_TEST manque.' };
  if (site !== `${projet}-test`) return { ok: false, message: 'Le site de test doit s\'appeler exactement « <projet>-test » : refus.' };
  return { ok: true, message: 'Nom du site de test conforme.' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = verifierNomSite(process.env.PROJET, process.env.SITE_TEST);
  console.log(r.ok ? `OK : ${r.message}` : `ECHEC : ${r.message}`);
  process.exit(r.ok ? 0 : 1);
}
