// Tri des secrets d'un robot (brief A4, 28/11/2026). AUCUNE dépendance : seulement des modules « node: », car il tourne AVANT tout `npm ci`.
//
//   node scripts/robots/commun/secrets-tri.js NOM_1 NOM_2 …
//
// Pour chaque nom reçu en argument (aucune liste en dur), lit la variable d'environnement du même nom (posée par l'`env:` de l'étape),
// pose `::add-mask::` sur la valeur entière, sur chaque sous-valeur d'un JSON et sur l'hôte d'une adresse (GitHub ne masque que la valeur
// entière d'un secret), sauf les morceaux de moins de 4 caractères (un masque de 2 lettres rendrait le journal illisible sans rien protéger).
// Écrit ensuite les secrets présents dans `$RUNNER_TEMP/robot-secrets.json`, droits 600, pour l'étape du robot.
// Le journal ne reçoit que des ordres de masquage, des noms de secrets (publics) et un compte. Jamais une valeur.
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FICHIER_SECRETS = 'robot-secrets.json';
export const LONGUEUR_MIN_MASQUE = 4;
const NOM_VALIDE = /^[A-Z][A-Z0-9_]{0,99}$/;

/** Hôte d'une adresse web, ou null. */
export function hoteDe(texte) {
  if (typeof texte !== 'string' || !/^[a-z][a-z0-9+.-]*:\/\//i.test(texte.trim())) return null;
  try { return new URL(texte.trim()).hostname || null; } catch { return null; }
}

/** Tous les morceaux à masquer d'une valeur : la valeur entière, chaque feuille d'un JSON, l'hôte d'une adresse, chaque ligne. */
export function sousValeurs(valeur) {
  const morceaux = new Set();
  const ajouter = (v) => {
    if (v === null || v === undefined || typeof v === 'boolean') return;
    const t = String(v);
    for (const ligne of t.split(/\r?\n/)) {
      const l = ligne.trim();
      if (l.length >= LONGUEUR_MIN_MASQUE) morceaux.add(l);
    }
    const h = hoteDe(t);
    if (h && h.length >= LONGUEUR_MIN_MASQUE) morceaux.add(h);
  };
  const parcourir = (v) => {
    if (Array.isArray(v)) v.forEach(parcourir);
    else if (v && typeof v === 'object') Object.values(v).forEach(parcourir);
    else ajouter(v);
  };
  if (typeof valeur !== 'string') { parcourir(valeur); return [...morceaux]; }
  ajouter(valeur);
  const t = valeur.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    try { parcourir(JSON.parse(t)); } catch { /* pas un JSON : la valeur entière et ses lignes suffisent */ }
  }
  return [...morceaux];
}

/** Les ordres `::add-mask::` d'une valeur (une ligne par morceau). */
// GitHub décode %25, %0D et %0A dans une commande : on les encode pour que le masque porte bien sur la valeur exacte.
const encoder = (m) => m.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
export const ordresMasque = (valeur) => sousValeurs(valeur).map((m) => `::add-mask::${encoder(m)}`);

/**
 * Trie les secrets : masque tout, puis écrit le fichier (droits 600). Rend { chemin, presents: [noms] }.
 * `ecrire` reçoit une ligne de journal ; `env` et `dossier` sont injectés pour les tests.
 */
export function trier({ noms, env = process.env, dossier = process.env.RUNNER_TEMP, ecrire = (l) => process.stdout.write(`${l}\n`) }) {
  if (!Array.isArray(noms) || !noms.length || !noms.every((n) => NOM_VALIDE.test(n))) {
    ecrire('::error::E_NOM_SECRET');
    return { erreur: 'E_NOM_SECRET' };
  }
  if (!dossier) { ecrire('::error::E_DOSSIER_TEMPORAIRE'); return { erreur: 'E_DOSSIER_TEMPORAIRE' }; }
  const presents = {};
  // 1. Les masques d'abord, avant toute autre ligne.
  for (const nom of noms) {
    const v = env[nom];
    if (typeof v !== 'string' || !v.trim()) continue;
    for (const o of ordresMasque(v)) ecrire(o);
    presents[nom] = v;
  }
  // 2. Le fichier, lisible par le seul utilisateur du runner.
  const chemin = join(dossier, FICHIER_SECRETS);
  const ancien = process.umask(0o077);
  try {
    writeFileSync(chemin, JSON.stringify(presents), { mode: 0o600 });
    chmodSync(chemin, 0o600);
  } finally { process.umask(ancien); }
  // 3. Des noms (publics) et un compte, jamais une valeur.
  for (const nom of noms) if (!(nom in presents)) ecrire(`secret absent : ${nom}`);
  ecrire(`secrets présents : ${Object.keys(presents).length} sur ${noms.length}`);
  return { chemin, presents: Object.keys(presents) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = trier({ noms: process.argv.slice(2) });
  process.exitCode = r.erreur ? 2 : 0;
}
