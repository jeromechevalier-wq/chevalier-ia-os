// Module Achats « Fournisseurs » : téléchargement du CSV (le fichier se fabrique dans csv.js) et section « Sauvegarde » des Réglages.
import { h, icone, toast } from '../../os/ui.js';
import { dateJourFichier, fournisseursDepuis, lignesIban } from './logique.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { fournisseursCsv, nomFichierFournisseurs, comptesCsv, construireCsv, TEXTE_RIEN_A_EXPORTER } from './csv.js';
import { lireFournisseurs, lireSurcouts, lireFacturesDepense, lireNegociationsFournisseurs, lireDetailsKanban, lireDetailNegociations } from './donnees.js';
import { fichierNegociationsDetail } from '../achatscommun/negociations-lignes.js';
import { totauxDepenses, valeurTotal } from './logique.js';
import { hausseFournisseur, exportHausse } from '../achatscommun/hausse-an.js';
import { TEXTES_AVOIR, lireAvoirsListe, avoirDeListe } from '../achatscommun/negociation-fournisseur-avoir.js';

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
export function exporterLignes(lignes, surcouts = null, totaux = null, negociations = null) {
  if (!lignes.length) return false;
  telechargerCsv(nomFichierFournisseurs(dateJourFichier()), fournisseursCsv(lignes, surcouts, totaux, negociations));
  return true;
}

/**
 * N4 (D2) : « Exporter le détail par article » : une ligne par article en négociation, TOUTES les colonnes de l'ancien export + « Sans nouvelles depuis (jours) ». `joursDe(ligne)` : l'inactivité
 * de l'écran pour cette ligne (ou null). Renvoie true si le fichier est parti ; ne lève jamais (un échec de lecture est dit dans un message).
 */
export async function exporterDetailNegociations({ lire = lireDetailNegociations, joursDe = () => null } = {}) {
  try {
    const { negociations, lettres } = await lire();
    if (!negociations.length) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    const fichier = fichierNegociationsDetail(negociations, lettres, dateJourFichier(), joursDe);
    telechargerCsv(`fournisseurs-${fichier.nom}-${dateJourFichier()}.csv`, construireCsv(fichier.entetes, fichier.lignes));
    return true;
  } catch (e) {
    console.warn('Export du détail des négociations impossible', e?.code ?? e?.message);
    toast('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Lit tous les fournisseurs et fabrique le fichier de sauvegarde, sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture.
 *  Sert au bouton ci-dessous ET à la sauvegarde complète des achats (.zip) : même contenu, mêmes colonnes, jamais de coordonnées bancaires. */
export async function fichierFournisseurs({ lire = lireFournisseurs, lireSurcout = lireSurcouts, lireDepenses = lireFacturesDepense, lireNegociations = () => lireNegociationsFournisseurs(null, { frais: true }), lireAvoirs = lireAvoirsListe, lireDetails = lireDetailsKanban } = {}) {
  const { file, confirmations, faux, fournisseurs: fiches, message, nomsCourts = null, historique = null } = await lire();
  const fournisseurs = fournisseursDepuis(lignesIban(file, confirmations, faux, [], historique), fiches, nomsCourts); // 11/12/2026 : même état que l'écran (IBAN connu par l'historique)
  // Idée 33 : le surcoût part avec la sauvegarde, lu À PART : un échec (vue absente, panne) ne fait jamais échouer la sauvegarde, les colonnes disent « pas disponible pour l'instant ».
  let surcouts = null;
  try { const lues = await lireSurcout(); if (lues instanceof Map) surcouts = { lues: true, ligneDe: (f) => lues.get(String(f.fournisseurId)) ?? null, periodeMois: periodeAchats() }; } catch { surcouts = null; }
  // Total dépensé (toutes les factures acceptées, sans période : une sauvegarde est complète ; seul le CSV de l'écran suit la période de l'écran) : lu à part aussi, un échec laisse la colonne vide avec sa remarque.
  let totaux = { lus: false };
  try { const f = await lireDepenses(); if (Array.isArray(f)) { const t = totauxDepenses(f); totaux = { lus: true, valeurDe: (x) => valeurTotal(t, x.fournisseurId) }; } } catch { totaux = { lus: false }; }
  // Articles en négociation : lus à part aussi, un échec laisse la colonne vide avec sa remarque.
  let negociations = { lues: false };
  try { const n = await lireNegociations(); if (n instanceof Map) negociations = { lues: true, lignes: n, valeurDe: (x) => n.get(String(x.fournisseurId))?.nombre ?? 0, inactiviteDe: (x) => n.get(String(x.fournisseurId))?.inactivite ?? null, comptesDe: (x) => comptesCsv(n.get(String(x.fournisseurId))) }; } catch { negociations = { lues: false }; }
  // « Avoir envisageable » : lu à part aussi ; sans lui, la colonne reste vide avec sa remarque.
  if (negociations.lues) {
    let avoirs;
    try { avoirs = await lireAvoirs(); } catch { avoirs = { lecture: 'panne' }; }
    const lignes = negociations.lignes;
    negociations.avoirDe = (x) => {
      const s = lignes.get(String(x.fournisseurId))?.statuts;
      return avoirDeListe([...(s?.a_negocier ?? []), ...(s?.en_negociation ?? [])].map((a) => a.id), avoirs, TEXTES_AVOIR.sansNegociationFournisseur);
    };
  }
  // « Hausse sur un an » : lue à part aussi (le même calcul que l'écran).
  if (negociations.lues) {
    let details = null;
    try { details = await lireDetails(negociations.lignes); } catch { details = null; }
    const lignes = negociations.lignes;
    negociations.hausseDe = (x) => exportHausse(hausseFournisseur(lignes.get(String(x.fournisseurId)), details));
  }
  return { nom: nomFichierFournisseurs(dateJourFichier()), contenu: fournisseursCsv(fournisseurs, surcouts, totaux, negociations), message: message || '', nombre: fournisseurs.length };
}

/** Réglages > Achats > Sauvegarde : lit tous les fournisseurs dans la base de l'espace puis télécharge le fichier. `lire` se remplace dans les tests. Renvoie true si le fichier est parti. */
export async function exporterFournisseurs({ lire = lireFournisseurs, lireSurcout = lireSurcouts, lireDepenses = lireFacturesDepense, lireNegociations = lireNegociationsFournisseurs, lireAvoirs = lireAvoirsListe } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierFournisseurs({ lire, lireSurcout, lireDepenses, lireNegociations, lireAvoirs });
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
