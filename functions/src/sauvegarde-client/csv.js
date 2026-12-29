// Les CSV de la sauvegarde : le format « Excel français » déjà utilisé partout (BOM, « ; », virgule décimale), avec les mêmes protections.
import { BOM, SEPARATEUR, FIN_DE_LIGNE, echapper, protegerFormule } from '../../partage/achats-csv.js';

/** `nombre` : la valeur garde TOUTES ses décimales, seul le point devient une virgule. Texte : protégé contre les formules. */
export function cellule(v, nombre = false) {
  if (v === null || v === undefined) return '';
  return nombre ? String(v).replace('.', ',') : echapper(protegerFormule(String(v)));
}

/** `lignes` : des tableaux de cellules DÉJÀ formées. */
export function fichierCsv(entetes, lignes) {
  return Buffer.from(BOM + [entetes.map((e) => cellule(e)), ...lignes].map((l) => l.join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE, 'utf8');
}
