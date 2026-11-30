// Export des données : sauvegarde complète en JSON (toutes les collections du CRM).
import { toast } from '../../os/ui.js';
import * as D from './donnees.js';
import * as L from './logique.js';
import { telecharger } from './composants.js';
import { aDesSourcesExport, messageApresExport, messageEchecExport } from '../../os/sources-export.js';

/** Télécharge toutes les collections du CRM en un fichier JSON et note la date de l'export. */
export async function exporterToutesLesDonnees() {
  try {
    if (aDesSourcesExport()) toast('Préparation de la sauvegarde…');
    const avertissements = []; // limite 6 : une collection rangée dans la base SQL (catalogue de Devis) vient de sa source ; un fichier incomplet le dit en rouge
    const collections = await D.toutesLesCollections({ avertissements });
    telecharger(L.nomFichierExport(new Date(), 'complet'), L.exportJson(collections, new Date()), 'application/json;charset=utf-8');
    await D.noterExportComplet();
    const m = messageApresExport(avertissements);
    toast(m.texte, { type: m.type });
    return true;
  } catch (e) {
    console.warn(e);
    toast(messageEchecExport(e), { type: 'erreur' });
    return false;
  }
}
