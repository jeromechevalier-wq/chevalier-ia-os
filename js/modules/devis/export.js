// Réglages > Devis > « Sauvegarde » : un fichier JSON avec les données du module (devis de toutes les versions, catalogue, familles, réglages et « Mon entreprise »)
// et les fiches du socle commun (personnes, organisations, historique : le socle n'a pas d'écran, son export est porté par ce bouton). Aucune date de dernier export n'est écrite.
import { h, icone, toast } from '../../os/ui.js';
import { telecharger } from '../crm/composants.js';
import * as L from '../crm/logique.js';
import * as D from './donnees.js';
import { fichierVocabulaire } from './vocabulaire-ecran.js';
import { devisSansAffaires } from '../../os/registre.js';
import { ouvrirExportContacts } from '../crm/export-contacts.js';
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

const MOTS_PAS_LUS = 'Les mots appris ne sont pas encore lus.';
const AUCUN_MOT = 'Aucun mot à exporter pour l’instant.';

/** Télécharge le vocabulaire appris (CSV). `fabriquer` et `telechargerFichier` se remplacent dans les tests. Renvoie true si le fichier est parti. */
export function exporterVocabulaire({ fabriquer = fichierVocabulaire, telechargerFichier = telecharger } = {}) {
  const { nom, contenu, nombre } = fabriquer();
  if (!nombre) { toast(AUCUN_MOT); return false; }
  telechargerFichier(nom, contenu, 'text/csv;charset=utf-8');
  toast('Fichier téléchargé');
  return true;
}

/** La section « Sauvegarde » de Réglages > Devis (boutons secondaires : le jaune reste à « Enregistrer »). Renvoie de quoi arrêter le suivi des mots appris. */
export function reglagesExportDevis(page, ctx = {}) {
  const bouton = (action, libelle, onclick, attributs = {}) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action, ...attributs }, onclick }, icone('download', { taille: 16 }), libelle);
  const vocabulaire = bouton('exporter-vocabulaire', 'Exporter le vocabulaire (CSV)', () => { exporterVocabulaire(); }, { lecteurPermis: '' });
  const raison = h('p', { class: 'aide', dataset: { role: 'raison-vocabulaire' } });
  const majVocabulaire = () => {
    const texte = !D.estPretVocabulaire() || D.etat.erreurLectureVocabulaire ? MOTS_PAS_LUS : D.etat.vocabulaire.length ? '' : AUCUN_MOT;
    vocabulaire.disabled = Boolean(texte);
    vocabulaire.title = texte;
    raison.textContent = texte;
    raison.hidden = !texte;
  };
  majVocabulaire();
  const arret = D.surChangement(majVocabulaire);
  // Espace Devis sans Affaires : la page Réglages du CRM n'existe pas, l'export des contacts est ici.
  const contacts = devisSansAffaires(ctx.actifs) ? bouton('exporter-contacts', 'Exporter les contacts', () => ouvrirExportContacts(), { lecteurPermis: '' }) : null;
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-devis' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Télécharge tes données de devis (devis, catalogue, familles, réglages, informations de ton entreprise) et tes fiches clients (personnes, organisations et leur historique) dans un fichier.'),
    h('div', { class: 'ligne-boutons' }, bouton('exporter-devis', 'Exporter mes données', () => exporterDevis()), vocabulaire, contacts),
    raison));
  return arret;
}
