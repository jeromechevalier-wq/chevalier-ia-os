// Module « Visites » : Réglages › Visites (sauvegarde).
import { h, icone, toast } from '../../os/ui.js';
import { telechargerBlob } from '../achatscommun/telecharger-csv.js';
import { donnees, messageRefus } from './donnees.js';
import { NOM_FICHIER, rassemblerVisites } from './export.js';

export function sectionsReglages(page) {
  const exporter = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-visites' }, onclick: async () => {
    exporter.disabled = true;
    toast('Préparation de la sauvegarde…');
    try {
      const sortie = await rassemblerVisites(donnees);
      telechargerBlob(NOM_FICHIER, new Blob([JSON.stringify(sortie, null, 2)], { type: 'application/json' }));
    } catch (e) { toast(messageRefus(e), { type: 'erreur' }); }
    exporter.disabled = false;
  } }, icone('download', { taille: 16 }), 'Exporter');
  page.append(h('section', { class: 'carte-section', id: 'reglages-visites-sauvegarde' },
    h('h2', {}, 'Sauvegarde'), h('p', { class: 'aide' }, 'Toutes les visites et leurs comptes rendus, sans les photos.'), exporter));
}
