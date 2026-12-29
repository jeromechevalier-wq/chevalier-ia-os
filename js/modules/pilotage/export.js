// Réglages > Pilotage > « Sauvegarde » : un fichier JSON avec le réglage du tableau, et les tableaux affichés (CSV dans un .zip). Lecture seule (règle du 27/10/2026).
// La table vit côté serveur : le réglage passe par `pilotageLire({ exporter: true })`, réservé à l'administrateur ; les tableaux par la même lecture que l'écran.
import { h, icone, toast } from '../../os/ui.js';
import { telecharger } from '../crm/composants.js';
import * as L from '../crm/logique.js';
import * as D from './donnees.js';
import { messageErreurExport } from './logique.js';
import { construireCsv, nomFichierCsv, valeurNeutre } from './filtres-logique.js';
import { creerZip } from '../../os/zip.js';

/** Télécharge le réglage du Pilotage. `lire` se remplace dans les tests. Renvoie true si le fichier est parti. */
export async function exporterPilotage({ lire = D.lireReglagesPourExport } = {}) {
  try {
    const reglages = await lire();
    const maintenant = new Date();
    telecharger(L.nomFichierExport(maintenant, 'pilotage'), L.exportJson({ pilotage_parametres: [{ id: 'reglage', ...reglages }] }, maintenant), 'application/json;charset=utf-8');
    toast('Sauvegarde téléchargée');
    return true;
  } catch (e) {
    console.warn(e);
    toast(messageErreurExport(e), { type: 'erreur' });
    return false;
  }
}

/**
 * Tous les tableaux de tous les onglets, SANS filtre (le serveur applique des filtres par défaut : on relit avec les valeurs « tout »), avec les droits du compte, comme à l'écran.
 * Un CSV par tableau : { fichiers: [{ nom, contenu }], coupes: [titres arrêtés à leur limite], manques: [titres non lus], filtres: vrai si des filtres n'ont pas pu être retirés }.
 * Lève l'erreur de la première lecture (rien à donner).
 */
export async function fichiersTableaux({ lire = D.lireTableau, maintenant = new Date() } = {}) {
  const premiere = await lire({});
  const onglets = premiere.onglets?.length ? premiere.onglets.map((o) => o.id) : [null];
  const fichiers = []; const coupes = []; const manques = []; let filtres = false;
  const vus = new Set();
  for (const onglet of onglets) {
    let reponse;
    try {
      reponse = onglet === null || onglet === premiere.onglet ? premiere : await lire({ onglet });
    } catch (e) {
      console.warn('Pilotage : onglet non lu', e?.message);
      manques.push(premiere.onglets.find((o) => o.id === onglet)?.titre || onglet);
      continue;
    }
    const neutres = Object.fromEntries((reponse.filtres ?? []).map((d) => [d.id, valeurNeutre(d.type)]).filter(([, v]) => v !== null));
    if (Object.keys(neutres).length) {
      try { reponse = await lire({ ...(onglet === null ? {} : { onglet }), filtres: neutres }); } catch (e) {
        console.warn('Pilotage : filtres par défaut non retirés', e?.message);
        filtres = true;
      }
    }
    for (const e of reponse.erreurs) manques.push(reponse.tuiles.find((t) => t.id === e.id)?.titre || e.id);
    for (const t of reponse.tuiles) {
      if (t.type !== 'tableau' || vus.has(t.id) || reponse.erreurs.some((e) => e.id === t.id)) continue;
      vus.add(t.id);
      if (t.lignesInvalides) { manques.push(t.titre || t.id); continue; }
      if (!t.lignes.length) continue;
      if (t.limite && t.lignes.length >= t.limite) coupes.push(t.titre || t.id);
      fichiers.push({ nom: nomFichierCsv(t.id, maintenant), contenu: construireCsv(t.colonnes, t.lignes) });
    }
  }
  return { fichiers, coupes, manques, filtres };
}

const nomZip = (d) => `pilotage-tableaux-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;

/** Réglages > Pilotage : tous les tableaux dans un .zip. `lire` et `telechargerFichier` se remplacent dans les tests. Renvoie true si le fichier est parti. */
export async function exporterTableaux({ lire = D.lireTableau, telechargerFichier = telecharger, maintenant = new Date(), prevenir = toast } = {}) {
  try {
    const { fichiers, coupes, manques, filtres } = await fichiersTableaux({ lire, maintenant });
    const remarques = [
      manques.length ? `Non lu${manques.length > 1 ? 's' : ''} : ${manques.join(', ')}.` : '',
      coupes.length ? `Arrêté${coupes.length > 1 ? 's' : ''} aux premières lignes (limite atteinte) : ${coupes.join(', ')}.` : '',
      filtres ? 'Certains filtres par défaut sont restés appliqués.' : '',
    ].filter(Boolean).join(' ');
    if (!fichiers.length) { prevenir(remarques || 'Aucun tableau à exporter', remarques ? { type: 'erreur', duree: 8000 } : undefined); return false; }
    telechargerFichier(nomZip(maintenant), creerZip(fichiers, { date: maintenant }), 'application/zip');
    prevenir(remarques ? `Tableaux téléchargés. ${remarques}` : 'Tableaux téléchargés', remarques ? { type: 'erreur', duree: 8000 } : undefined);
    return true;
  } catch (e) {
    console.warn(e);
    prevenir(messageErreurExport(e), { type: 'erreur' });
    return false;
  }
}

export function reglagesExportPilotage(page) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-pilotage' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde'),
    h('p', { class: 'aide' }, 'Télécharge le réglage de ton tableau de pilotage dans un fichier, ou tous ses tableaux (sans filtre) dans des fichiers pour Excel. Ce réglage se modifie par Claude, à ta demande : il n\'y a rien à saisir ici.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-pilotage' }, onclick: () => exporterPilotage() }, icone('download', { taille: 16 }), 'Exporter mes données'),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-tableaux-pilotage', lecteurPermis: '' }, onclick: () => exporterTableaux() }, icone('download', { taille: 16 }), 'Exporter les tableaux'))));
}
