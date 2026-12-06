// Module Achats « Fournisseurs » : téléchargement du CSV (le fichier se fabrique dans csv.js) et section « Sauvegarde » des Réglages.
import { h, icone, toast } from '../../os/ui.js';
import { dateJourFichier, fournisseursDepuis, lignesIban } from './logique.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { fournisseursCsv, nomFichierFournisseurs, TEXTE_RIEN_A_EXPORTER } from './csv.js';
import { lireFournisseurs, lireSurcouts, lireFacturesDepense } from './donnees.js';
import { totauxPeriode, valeurTotal, textePeriodeTotal, CRITERES_FOURNISSEURS_VIDES } from './logique.js';

/** Télécharge un texte comme fichier CSV (aucun envoi : le fichier est fabriqué dans le navigateur). */
export function telechargerCsv(nom, contenu) {
  const adresse = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  const lien = h('a', { href: adresse, download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 1000);
}

/** Exporte les lignes données (la liste affichée) : renvoie true si le fichier est parti. `surcouts` : { lues, ligneDe, periodeMois } (idée 33 ; sans lecture : « pas disponible pour l'instant »). */
export function exporterLignes(lignes, surcouts = null, totaux = null) {
  if (!lignes.length) return false;
  telechargerCsv(nomFichierFournisseurs(dateJourFichier()), fournisseursCsv(lignes, surcouts, totaux));
  return true;
}

/** Lit tous les fournisseurs et fabrique le fichier de sauvegarde, sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture.
 *  Sert au bouton ci-dessous ET à la sauvegarde complète des achats (.zip) : même contenu, mêmes colonnes, jamais de coordonnées bancaires. */
export async function fichierFournisseurs({ lire = lireFournisseurs, lireSurcout = lireSurcouts, lireDepenses = lireFacturesDepense } = {}) {
  const { file, confirmations, faux, fournisseurs: fiches, message } = await lire();
  const fournisseurs = fournisseursDepuis(lignesIban(file, confirmations, faux), fiches);
  // Idée 33 : le surcoût part avec la sauvegarde, lu À PART : un échec (vue absente, panne) ne fait jamais échouer la sauvegarde, les colonnes disent « pas disponible pour l'instant ».
  let surcouts = null;
  try { const lues = await lireSurcout(); if (lues instanceof Map) surcouts = { lues: true, ligneDe: (f) => lues.get(String(f.fournisseurId)) ?? null, periodeMois: periodeAchats() }; } catch { surcouts = null; }
  // Total dépensé (factures acceptées des 12 derniers mois, la période par défaut de l'écran) : lu à part aussi, un échec laisse la colonne vide avec sa remarque.
  let totaux = { lus: false };
  try { const f = await lireDepenses(); if (Array.isArray(f)) { const t = totauxPeriode(f, CRITERES_FOURNISSEURS_VIDES); totaux = { lus: true, valeurDe: (x) => valeurTotal(t, x.fournisseurId), periode: textePeriodeTotal(CRITERES_FOURNISSEURS_VIDES), sansDateDe: (x) => t.sansDate?.get(String(x.fournisseurId)) ?? 0 }; } } catch { totaux = { lus: false }; }
  return { nom: nomFichierFournisseurs(dateJourFichier()), contenu: fournisseursCsv(fournisseurs, surcouts, totaux), message: message || '', nombre: fournisseurs.length };
}

/** Réglages > Achats > Sauvegarde : lit tous les fournisseurs dans la base de l'espace puis télécharge le fichier. `lire` se remplace dans les tests. Renvoie true si le fichier est parti. */
export async function exporterFournisseurs({ lire = lireFournisseurs, lireSurcout = lireSurcouts, lireDepenses = lireFacturesDepense } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierFournisseurs({ lire, lireSurcout, lireDepenses });
    if (!nombre) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Sauvegarde téléchargée. ${message}` : 'Sauvegarde téléchargée');
    return true;
  } catch (e) {
    console.warn('Export des fournisseurs impossible', e?.code ?? e?.message);
    toast('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

export function reglagesExportFournisseurs(page) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-achatsfournisseurs' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde des fournisseurs'),
    h('p', { class: 'aide' }, 'Télécharge la liste des fournisseurs dans un fichier pour Excel, une ligne par IBAN (nom, SIREN, état de l’IBAN, nombre de factures, dernière facture) et une ligne pour chaque fournisseur sans IBAN. Les coordonnées bancaires n’y figurent jamais.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-achatsfournisseurs' }, onclick: () => exporterFournisseurs() }, icone('download', { taille: 16 }), 'Exporter mes données'))));
}
