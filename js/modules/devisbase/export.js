// Réglages > Devis 0.2.0 > « Sauvegarde du catalogue » (PR 3a, 28/11/2026, règle du 27/10/2026 : chaque module a son export).
// Trois boutons : « Télécharger les articles », « Télécharger les familles » et (PR 5-2) « Télécharger les liens » (liens vers les articles internes des Achats). Chacun relit TOUT par la fonction devisBase (articles actifs ET désactivés,
// même boucle et même plafond que l'écran) et télécharge un fichier pour tableur. Lecture seule : rien n'est écrit. Jamais d'identifiant interne dans les fichiers.
import { h, icone, toast } from '../../os/ui.js';
import { telecharger } from '../crm/composants.js';
import * as D from './donnees.js';
import {
  articlesCsv, famillesCsv, liensCsv, nomFichierArticles, nomFichierFamilles, nomFichierLiens, preparerArticle, preparerFamille, chargerLiens, classerErreurAppel, MESSAGE_INCOMPLET,
} from './logique.js';

const TYPE_CSV = 'text/csv;charset=utf-8';

/** Lit tout le catalogue puis télécharge le fichier demandé (`quoi` = 'articles' | 'familles'). `charger` se remplace dans les tests. Rend true si le fichier est parti. */
export async function exporterCatalogue(quoi, { charger = D.chargerTout, maintenant = new Date() } = {}) {
  try {
    const r = await charger();
    const familles = r.familles.map(preparerFamille);
    if (quoi === 'familles') {
      telecharger(nomFichierFamilles(maintenant), famillesCsv(familles), TYPE_CSV);
      toast('Familles téléchargées');
    } else {
      telecharger(nomFichierArticles(maintenant), articlesCsv(r.articles.map(preparerArticle), familles), TYPE_CSV);
      toast(r.incomplet ? `Articles téléchargés. ${MESSAGE_INCOMPLET}` : 'Articles téléchargés', { type: r.incomplet ? 'erreur' : 'info' });
    }
    return true;
  } catch (e) {
    console.warn('Devis 0.2.0 : sauvegarde du catalogue impossible', String(e?.code ?? 'inconnue').slice(0, 40));
    toast(classerErreurAppel(e).message, { type: 'erreur' });
    return false;
  }
}

/** Liens actifs (article ↔ article interne des Achats, quantité, dernier prix) dans `catalogue-liens-AAAA-MM-JJ.csv`. `lirePage` se remplace dans les tests. */
export async function exporterLiens({ lirePage = D.listerLiens, maintenant = new Date() } = {}) {
  try {
    const r = await chargerLiens(lirePage);
    telecharger(nomFichierLiens(maintenant), liensCsv(r.liens), TYPE_CSV);
    toast(r.incomplet ? 'Liens téléchargés. La liste est incomplète.' : 'Liens téléchargés', { type: r.incomplet ? 'erreur' : 'info' });
    return true;
  } catch (e) {
    console.warn('Devis 0.2.0 : sauvegarde des liens impossible', String(e?.code ?? 'inconnue').slice(0, 40));
    toast(classerErreurAppel(e).message, { type: 'erreur' });
    return false;
  }
}

/** La section « Sauvegarde du catalogue » : trois boutons secondaires. */
export function reglagesExportDevisBase(page) {
  const bouton = (quoi, libelle) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: `exporter-${quoi}` }, onclick: () => exporterCatalogue(quoi) }, icone('download', { taille: 16 }), libelle);
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-devisbase' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde du catalogue'),
    h('p', { class: 'aide' }, 'Télécharge tes articles (désactivés compris), tes familles ou les liens de tes articles vers les articles internes des Achats dans un fichier pour tableur. Le catalogue est lu dans la base de l’espace : rien n’est écrit.'),
    h('div', { class: 'ligne-boutons' }, bouton('articles', 'Télécharger les articles'), bouton('familles', 'Télécharger les familles'),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-liens' }, onclick: () => exporterLiens() }, icone('download', { taille: 16 }), 'Télécharger les liens'))));
}
