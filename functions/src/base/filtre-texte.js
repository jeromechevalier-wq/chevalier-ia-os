// Le filtre texte d'une lecture faite PAR LA BASE (« fournisseur contient… », « libellé contient… »), avec la comparaison commune des recherches (22/12/2026).
// La base sait seulement chercher un morceau tel quel (`ilike`) : « XYZ » n'y trouve pas « X.Y.Z. ». Ici, le serveur lit d'abord les noms de la colonne (une colonne, par paquets), les
// compare avec `correspondSaisie` (la même règle que l'écran), puis demande à la base les lignes qui portent EXACTEMENT ces noms (`in`). Aucune migration, aucun opérateur neuf à la porte.
// Si la comparaison commune ne trouve rien de plus que la base, ou si la liste est trop longue pour être comparée en entier, le filtre reste celui d'avant : jamais moins de résultats.
import { correspondSaisie } from '../../partage/recherche-texte.js';
import { LIMITE_MAX } from './porte-requetes.js';

/** Paquets de noms lus au plus (10 000 lignes) et noms au plus dans la liste envoyée à la base (borne de `listeIn`). */
export const PAQUETS_MAX = 10;
export const NOMS_MAX = 1000;

const entreGuillemets = (v) => `"${v.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** Rend le filtre [colonne, condition]. `lire` : la lecture de la transaction en cours ; `motif(saisie)` : le filtre d'avant (`ilike`) ; `filtres` : ceux qui bornent déjà la liste ; `cle` : la colonne unique qui ordonne les paquets. */
export async function filtreTexte(lire, table, colonne, saisie, motif, filtres = [], cle = 'id') {
  const avant = [colonne, motif(saisie)];
  if (!/\p{L}/u.test(saisie)) return avant; // un nombre ou un numéro : comparé comme il est écrit
  const noms = new Set();
  for (let paquet = 0; ; paquet += 1) {
    if (paquet === PAQUETS_MAX) return avant;
    const { lignes } = await lire(table, { colonnes: [colonne], filtres, tri: [cle], limite: LIMITE_MAX, decalage: paquet * LIMITE_MAX });
    for (const l of lignes) if (typeof l[colonne] === 'string' && l[colonne] !== '') noms.add(l[colonne]);
    if (lignes.length < LIMITE_MAX) break;
  }
  const brut = String(saisie).toLowerCase();
  const parLaBase = (n) => n.toLowerCase().includes(brut);
  const trouves = [...noms].filter((n) => parLaBase(n) || correspondSaisie(saisie, [n], { phrase: true }));
  if (trouves.length > NOMS_MAX || trouves.every(parLaBase)) return avant;
  return [colonne, `in.(${trouves.map(entreGuillemets).join(',')})`];
}
