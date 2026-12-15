// Module Trésorerie, PR 7 : ranger des octets sous un nom, dans le dossier de téléchargements du navigateur (aucun envoi). Même geste que celui du Prévisionnel, copié (chaque module est indépendant).
import { h } from '../../os/ui.js';

export function enregistrerOctets(nom, octets, type) {
  const lien = h('a', { href: URL.createObjectURL(new Blob([octets], { type })), download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 30_000);
}
