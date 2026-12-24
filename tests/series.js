// Quels fichiers chaque série `npm run test:<série>` joue (24/12/2026). La liste se construit toute seule : un fichier neuf n'a RIEN à inscrire,
// deux PR en parallèle n'ont plus de ligne commune à modifier.
//   tests/<nom>.test.js            → logique (sans serveur)
//   tests/<nom>.<série>.test.js    → la série nommée : fonctions, porte, regles, statique, storage, automatisations, outil-client
// Les fichiers d'avant cette règle gardent leur nom : ils sont notés dans series.json, qui n'est plus à compléter.
// Seul le dossier tests/ lui-même est lu : les parcours navigateur (e2e/*.spec.js, joués par Playwright), les aides (_*.js) et fixtures/ ne sont jamais pris.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SERIES = ['regles', 'logique', 'statique', 'fonctions', 'porte', 'storage', 'automatisations', 'outil-client'];
const DOSSIER = fileURLToPath(new URL('.', import.meta.url));

export const lireAnciens = () => JSON.parse(readFileSync(new URL('./series.json', import.meta.url), 'utf8'));
export const fichiersDuDossier = () => readdirSync(DOSSIER, { withFileTypes: true }).filter((e) => !e.isDirectory() && e.name.endsWith('.test.js')).map((e) => e.name);

/** Série écrite dans le nom (`x.porte.test.js`), ou null. Un suffixe inconnu (faute de frappe) arrête tout : jamais de rangement au hasard. */
export function serieDuNom(fichier) {
  const suffixe = /\.([^.]+)\.test\.js$/.exec(fichier)?.[1] ?? null;
  if (suffixe !== null && !SERIES.includes(suffixe)) throw new Error(`${fichier} : série « ${suffixe} » inconnue. Séries possibles : ${SERIES.join(', ')}.`);
  return suffixe;
}

/** Les fichiers d'une série (noms relatifs à tests/). Les paramètres ne servent qu'aux essais. */
export function fichiersDeSerie(serie, { disque = fichiersDuDossier(), anciens = lireAnciens() } = {}) {
  if (!SERIES.includes(serie)) throw new Error(`Série inconnue : « ${serie} ». Séries possibles : ${SERIES.join(', ')}.`);
  const { logiqueAussi = [], jamais = [], ...listes } = anciens;
  // Une clé mal écrite (ou « logique », qui se calcule) serait ignorée en silence et ses fichiers glisseraient ailleurs.
  const inconnues = Object.keys(listes).filter((k) => k === 'logique' || !SERIES.includes(k));
  if (inconnues.length) throw new Error(`series.json : clé inconnue « ${inconnues.join(', ')} ».`);
  const ranges = new Set(Object.values(listes).flat());
  for (const f of [...ranges, ...jamais, ...logiqueAussi]) {
    if (!disque.includes(f)) throw new Error(`series.json cite ${f}, absent de tests/ : retire sa ligne (ou rends-lui son nom).`);
  }
  const nommes = disque.filter((f) => !ranges.has(f) && !jamais.includes(f)).map((f) => [f, serieDuNom(f)]);
  if (serie === 'logique') return [...nommes.filter(([, s]) => s === null || s === 'logique').map(([f]) => f), ...logiqueAussi].sort();
  return [...(listes[serie] ?? []), ...nommes.filter(([, s]) => s === serie).map(([f]) => f).sort()];
}
