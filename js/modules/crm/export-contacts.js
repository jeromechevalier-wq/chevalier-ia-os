// Export des contacts en fiches de téléphone (.vcf) : la petite fenêtre « Exporter les contacts » (tout, ou seulement les modifications depuis le dernier export).
// Ouverte depuis Réglages (Affaires ; et Devis dans un espace sans Affaires). Elle vivait sur l'écran Personnes (critère 26, lot C).
import { h, dialogue, toast } from '../../os/ui.js';
import * as D from './donnees.js';
import * as L from './logique.js';
import { telecharger } from './composants.js';

export async function ouvrirExportContacts() {
  const c = L.choixExportContacts(D.etat.personnes, D.etat.reglages.dernierExportContacts);
  const corps = h('div', { class: 'pile fenetre-export-contacts' },
    h('p', { 'data-role': 'phrase-export' }, c.phrase),
    h('p', { class: 'vide-discret', 'data-role': 'detail-export' },
      ...(c.peutTout
        ? [`Exporter tout : ${c.nombreTout} ${c.nombreTout > 1 ? 'contacts' : 'contact'}.`, h('br'), `Seulement les modifications : ${c.detailModifs.charAt(0).toLowerCase()}${c.detailModifs.slice(1)}${c.detailModifs.endsWith('.') ? '' : '.'}`]
        : ["Tu n'as aucun contact à exporter pour le moment."])));
  const choix = await dialogue({
    titre: 'Exporter les contacts',
    contenu: corps,
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: 'Exporter seulement les modifications', valeur: 'modifs', desactive: !c.peutModifs },
      { libelle: 'Exporter tout', valeur: 'tout', style: 'principal', desactive: !c.peutTout },
    ],
  });
  if (choix === 'tout' || choix === 'modifs') await exporterContactsTelephone(choix);
}

async function exporterContactsTelephone(choix) {
  const { nouvelles, modifiees } = L.personnesAExporterVcf(D.etat.personnes, D.etat.reglages.dernierExportContacts);
  const tout = choix === 'tout';
  const aExporter = tout ? L.personnesExportables(D.etat.personnes) : [...nouvelles, ...modifiees];
  if (!aExporter.length) { toast(tout ? 'Aucun contact à exporter' : "Rien n'a changé depuis le dernier export"); return; }
  try {
    telecharger(L.nomFichierExport(new Date(), 'contacts'), L.vcardPersonnes(aExporter, { organisations: D.etat.organisations }), 'text/vcard;charset=utf-8');
    await D.noterExportContacts();
    if (tout) { toast(`Contacts exportés : ${aExporter.length} ${aExporter.length > 1 ? 'contacts' : 'contact'}`); return; }
    const morceaux = [];
    if (nouvelles.length) morceaux.push(`${nouvelles.length} nouveau${nouvelles.length > 1 ? 'x' : ''}`);
    if (modifiees.length) morceaux.push(`${modifiees.length} modifié${modifiees.length > 1 ? 's' : ''}`);
    toast(`Contacts exportés : ${morceaux.join(', ')}`);
  } catch (e) {
    console.warn(e);
    toast('Export impossible', { type: 'erreur' });
  }
}
