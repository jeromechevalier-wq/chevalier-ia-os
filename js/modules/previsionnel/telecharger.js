// Écran « Prévisionnel » : télécharger un fichier fabriqué dans le navigateur (aucun envoi). Le fichier Excel rempli (rendu en base64 par le serveur) et le zip de la sauvegarde passent par ici.
import { h } from '../../os/ui.js';

/** Range des octets sous `nom` (le navigateur propose son dossier de téléchargements ; l'adresse temporaire est libérée plus tard). */
export function enregistrerOctets(nom, octets, type) {
  const lien = h('a', { href: URL.createObjectURL(new Blob([octets], { type })), download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 30_000);
}

export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
