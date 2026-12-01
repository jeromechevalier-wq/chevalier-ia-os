// Code partagé des modules Achats : téléchargement d'un fichier CSV fabriqué dans le navigateur (aucun envoi). Déplacé depuis tableauachats/export.js
// (C12, 01/12/2026) pour servir aussi à l'export du détail du calcul du surcoût ; tableauachats/export.js le réexporte. Seul fichier de achatscommun qui touche la page.
import { h } from '../../os/ui.js';

/** Télécharge un texte comme fichier CSV (type text/csv en UTF-8 ; l'adresse temporaire est libérée juste après le clic). */
export function telechargerCsv(nom, contenu) {
  const adresse = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  const lien = h('a', { href: adresse, download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 1000);
}
