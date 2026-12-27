// Module témoin : Réglages › Fiches témoin (sauvegarde).
import { h, icone, toast } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { messageRefus } from '../../os/formats-communs.js';
import { telechargerBlob } from '../achatscommun/telecharger-csv.js';
import { donnees } from './donnees.js';
import { NOM_FICHIER, rassemblerFiches } from './export.js';

export function sectionsReglages(page) {
  const exporter = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-temoin' }, onclick: async () => {
    exporter.disabled = true;
    toast('Préparation de la sauvegarde…');
    try {
      await verifierAcces(); // les réglages de la connexion à la base, lus une fois par session
      const sortie = await rassemblerFiches(donnees);
      telechargerBlob(NOM_FICHIER, new Blob([JSON.stringify(sortie, null, 2)], { type: 'application/json' }));
    } catch (e) { toast(messageRefus(e), { type: 'erreur' }); }
    exporter.disabled = false;
  } }, icone('download', { taille: 16 }), 'Exporter');
  page.append(h('section', { class: 'carte-section', id: 'reglages-temoin-sauvegarde' },
    h('h2', {}, 'Sauvegarde'), h('p', { class: 'aide' }, 'Toutes les fiches témoin de l’espace, dans un fichier.'), exporter));
}
