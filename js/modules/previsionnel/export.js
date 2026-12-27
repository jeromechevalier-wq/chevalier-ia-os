// Réglages > Prévisionnel > « Sauvegarde » (PR 7) : un bouton qui télécharge TOUTES les données du module dans un zip : valeurs par mois et ligne, toutes les corrections, les réponses du récapitulatif (CSV),
// avec le dernier fichier Excel rempli. Règle du 27/10/2026 : chaque module a son bouton d'export. Lecture seule : rien n'est écrit. Tout vient des actions `previsionnel_exporter` et
// `previsionnel_telecharger_fichier` de la porte (le serveur contrôle la personne) : aucune lecture directe. Les assistants n'ont aucun outil : ces chiffres contiennent des salaires.
import { h, icone, toast } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { texteAcces } from '../achatscommun/etat.js';
import { creerDonnees } from './donnees.js';
import { fabriquerExport } from './export-logique.js';
import { messageGeste } from './logique.js';
import { enregistrerOctets } from './telecharger.js';

const jourDuJour = (maintenant = new Date()) => `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, '0')}-${String(maintenant.getDate()).padStart(2, '0')}`;

/** Lit tout puis télécharge le zip. `verifier` et `donnees` se remplacent dans les tests. Rend true si le fichier est parti. */
export async function exporterPrevisionnel({ verifier = () => verifierAcces(), donnees = creerDonnees({ client: clientBase }) } = {}) {
  try {
    const { etat } = await verifier();
    if (etat !== 'connecte') { toast(texteAcces(etat), { type: 'erreur' }); return false; }
    const zip = await fabriquerExport({ donnees, jour: jourDuJour() });
    if (!zip) { toast('Aucune donnée à exporter.'); return false; }
    enregistrerOctets(zip.nom, zip.octets, 'application/zip');
    if (zip.message) toast(zip.message, { type: 'erreur', duree: 8000 }); else toast('Sauvegarde téléchargée');
    return true;
  } catch (e) {
    console.warn('Export du prévisionnel impossible', e?.codeServeur ?? e?.code ?? e?.message);
    toast(e?.codeServeur ? messageGeste(e) : 'Export impossible', { type: 'erreur' });
    return false;
  }
}

/** La section « Sauvegarde » de Réglages > Prévisionnel : un seul bouton, secondaire. */
export function reglagesExportPrevisionnel(page) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-previsionnel' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Télécharge toutes les données du prévisionnel dans un fichier zip : les montants de chaque mois et de chaque ligne, toutes les corrections, les réponses au récapitulatif (en CSV), et le dernier fichier Excel rempli. Les valeurs ne contiennent que les cases connues de la base (celles du fichier déjà lu). Rien n’est écrit.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-previsionnel' }, onclick: () => exporterPrevisionnel() }, icone('download', { taille: 16 }), 'Exporter mes données'))));
}
