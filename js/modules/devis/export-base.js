// Limite 6 du mode SQL (30/11/2026) : en mode base, les sauvegardes JSON (Réglages > Devis > « Sauvegarde », menu du compte « Exporter mes données »,
// « Espace complet ») prennent le catalogue dans la base SQL, pas dans la copie Firestore (périmée). On garde les boutons, le nom du fichier et le format JSON :
//  - `devis_articles` : tous les articles de la base (désactivés compris), à la forme de 0.1 (composants des ouvrages compris) ;
//  - `devis_parametres` : les documents Firestore (réglages…) inchangés, SAUF `familles`, remplacé par les familles de la base ({ id: 'familles', liste }).
//    Base encore sans famille : pas de document `familles` dans le fichier, comme en Firebase quand il est absent (= les sept familles de départ, montrées mais pas écrites).
// Fichier PUR (aucun accès à Firebase ni au DOM) : `catalogue()` est injecté (promesse de l'adaptateur de donnees.js ; une fausse dans les tests).
import { ID_DOCUMENT_FAMILLES } from './familles.js';
import { MESSAGE_LECTURE } from '../devisbase/logique.js';
import { erreurExportLisible } from '../../os/sources-export.js';

export const MESSAGE_EXPORT_INCOMPLET = 'Sauvegarde téléchargée, mais le catalogue dépasse 5 000 articles : il est incomplet.';
const CLE_PARTAGE = 'devis-catalogue-base';

/**
 * Sources d'export du catalogue en mode base : { devis_articles, devis_parametres } (à passer à declarerSourceExport).
 * `catalogue()` rend la promesse de l'adaptateur (elle échoue si le démarrage a échoué ; null = module arrêté) : l'export échoue alors, jamais de repli sur Firestore.
 * Une seule lecture de la base par fichier (`partage`).
 */
export function sourcesExportCatalogueBase(catalogue) {
  async function lire(partage) {
    if (partage?.has(CLE_PARTAGE)) return partage.get(CLE_PARTAGE);
    const promesse = (async () => {
      const p = catalogue();
      if (!p) throw erreurExportLisible(MESSAGE_LECTURE);
      let adaptateur;
      try { adaptateur = await p; } catch { throw erreurExportLisible(MESSAGE_LECTURE); }
      if (!adaptateur || typeof adaptateur.lirePourExport !== 'function') throw erreurExportLisible(MESSAGE_LECTURE);
      return adaptateur.lirePourExport();
    })();
    partage?.set(CLE_PARTAGE, promesse);
    return promesse;
  }
  return {
    devis_articles: async (_docsFirestore, { avertir = () => {}, partage } = {}) => {
      const lu = await lire(partage);
      if (lu.incomplet) avertir(MESSAGE_EXPORT_INCOMPLET);
      return lu.articles.map((a) => ({ ...a }));
    },
    devis_parametres: async (docsFirestore, { avertir = () => {}, partage } = {}) => {
      const lu = await lire(partage);
      if (lu.incomplet) avertir(MESSAGE_EXPORT_INCOMPLET);
      const autres = (docsFirestore ?? []).filter((d) => d?.id !== ID_DOCUMENT_FAMILLES);
      return lu.aucuneFamille ? autres : [...autres, { liste: lu.familles.map((f) => ({ ...f })), id: ID_DOCUMENT_FAMILLES }];
    },
  };
}
