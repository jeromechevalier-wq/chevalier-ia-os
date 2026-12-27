// Code partagé des modules Achats : fabrication des fichiers CSV (Excel français). LOGIQUE PURE (aucun réseau, aucun écran, aucun import), testée par node.
// Séparateur « ; », UTF-8 avec BOM, virgule décimale. Déplacé depuis tableauachats/csv.js (C12, 01/12/2026) pour servir aussi à l'export du détail du calcul
// du surcoût ; tableauachats/csv.js le réexporte (exports existants inchangés). achatsarticles/export.js garde encore ses propres aides (à aligner plus tard).

export const BOM = '﻿';
export const SEPARATEUR = ';';
export const FIN_DE_LIGNE = '\r\n';

/** Montant ou nombre : `decimales` décimales (2 par défaut), virgule décimale, pas d'espace de milliers. C12 : 4 pour un écart par unité, 3 pour une quantité. */
export const nombreCsv = (n, decimales = 2) => n.toFixed(decimales).replace('.', ',');
/** Un texte qui commence par =, +, - ou @ (ou une tabulation, un retour chariot) est lu comme une formule par Excel : on le fait précéder d'une apostrophe. */
export const protegerFormule = (t) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);
/** Met entre guillemets (et double les guillemets) si la valeur contient « ; », un guillemet ou un saut de ligne. */
export const echapper = (t) => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);

/**
 * Une cellule : du texte (protégé contre les formules Excel), un nombre (écrit avec virgule, 2 décimales), un nombre avec ses décimales
 * ({ nombre, decimales }, C12 : écart par unité à 4 décimales, quantité à 3) ou rien.
 */
export function formaterCellule(c) {
  if (c === null || c === undefined) return '';
  if (typeof c === 'number') return Number.isFinite(c) ? nombreCsv(c) : '';
  if (typeof c === 'object' && typeof c.nombre === 'number') return Number.isFinite(c.nombre) ? nombreCsv(c.nombre, c.decimales ?? 2) : '';
  return echapper(protegerFormule(String(c)));
}

/** Fichier complet : BOM, en-têtes, puis une ligne par enregistrement. */
export function construireCsv(entetes, lignes) {
  return BOM + [entetes, ...lignes].map((l) => l.map(formaterCellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}
