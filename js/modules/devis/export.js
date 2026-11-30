// Réglages > Devis > « Sauvegarde » : un fichier JSON avec les données du module (devis de toutes les versions, catalogue, familles, réglages et « Mon entreprise »)
// et les fiches du socle commun (personnes, organisations, historique : le socle n'a pas d'écran, son export est porté par ce bouton). Aucune date de dernier export n'est écrite.
import { h, icone, toast } from '../../os/ui.js';
import { telecharger } from '../crm/composants.js';
import * as L from '../crm/logique.js';
import * as D from './donnees.js';
import { aDesSourcesExport, messageApresExport, messageEchecExport } from '../../os/sources-export.js';

/**
 * Télécharge les données du module Devis. `lire` se remplace dans les tests. Renvoie true si le fichier est parti.
 * Mode base (limite 6) : le catalogue et ses familles viennent de la base SQL (source d'export déclarée par donnees.js) ; une base illisible = aucun fichier,
 * « Export impossible » suivi de la raison ; un catalogue de plus de 5 000 articles part quand même, avec un message rouge qui dit qu'il est incomplet.
 */
export async function exporterDevis({ lire = D.lireToutPourExport } = {}) {
  try {
    if (aDesSourcesExport()) toast('Préparation de la sauvegarde…');
    const avertissements = [];
    const collections = await lire({ avertissements });
    const maintenant = new Date();
    telecharger(L.nomFichierExport(maintenant, 'devis'), L.exportJson(collections, maintenant), 'application/json;charset=utf-8');
    const m = messageApresExport(avertissements);
    toast(m.texte, { type: m.type });
    return true;
  } catch (e) {
    console.warn(e);
    toast(messageEchecExport(e), { type: 'erreur' });
    return false;
  }
}

/** La section « Sauvegarde » de Réglages > Devis : un seul bouton, secondaire (le jaune reste à « Enregistrer »). */
export function reglagesExportDevis(page) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-devis' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Télécharge tes données de devis (devis, catalogue, familles, réglages, informations de ton entreprise) et tes fiches clients (personnes, organisations et leur historique) dans un fichier.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-devis' }, onclick: () => exporterDevis() }, icone('download', { taille: 16 }), 'Exporter mes données'))));
}
