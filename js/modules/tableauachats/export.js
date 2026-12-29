// Module Achats « Tableau de bord 2 » : téléchargement du CSV (les fichiers se fabriquent dans csv.js) et section « Sauvegarde » des Réglages.
import { h, icone, toast } from '../../os/ui.js';
import { dateJourFichier } from './filtrage.js';
import { evolutionArticles, filtrerLignesPrix, trierArticles, TRI_DEFAUT } from './prix.js';
import { csvDe, fichierFactures, fichierDecisionsHausses, fichierResultatsDecisions, fichierContestations, fichierResultatsContestations, fichierArticles, nomFichier, TEXTE_RIEN_A_EXPORTER } from './csv.js';
import { lireDonnees, lireDecisionsHausses, MESSAGE_DECISIONS_ABSENTES, lireResultatsNegociations, MESSAGE_RESULTATS_ABSENTS, lireContestationsSauvegarde, lireResultatsContestationsSauvegarde, MESSAGE_CONTESTATIONS_ABSENTES, lirePrix } from './donnees.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';

// C12 (01/12/2026) : déplacé dans achatscommun/telecharger-csv.js (export du détail du calcul du surcoût), réexporté ici.
export { telechargerCsv };

/**
 * Le tableau des prix de « Prix en hausse », SANS filtre : un article par ligne, plus grosse dépense d'abord. Sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture.
 */
export async function fichierSauvegardePrix({ lire = lirePrix } = {}) {
  const { lignes, attributs, tronque, message } = await lire();
  const fichier = fichierArticles(trierArticles(evolutionArticles(filtrerLignesPrix(lignes, {}), attributs), TRI_DEFAUT));
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: tronque ? (message || 'La liste des prix est peut-être incomplète.') : '', nombre: fichier.lignes.length };
}

/** Réglages > Achats > « Prix en hausse » : télécharge le tableau des prix. */
export async function exporterPrix({ lire = lirePrix } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierSauvegardePrix({ lire });
    if (!nombre) { toast(message || TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Fichier téléchargé. ${message}` : 'Fichier téléchargé', { type: message ? 'erreur' : 'info' });
    return true;
  } catch (e) {
    console.warn('Export des prix impossible', e?.code ?? e?.message);
    toast('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Lit toutes les factures du tableau de bord et fabrique le fichier de sauvegarde, sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture.
 *  Sert au bouton ci-dessous ET à la sauvegarde complète des achats (.zip) : même contenu, mêmes colonnes, jamais de coordonnées bancaires. */
export async function fichierSauvegarde({ lire = lireDonnees } = {}) {
  const { factures, message } = await lire();
  const fichier = fichierFactures(factures);
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: message || '', nombre: factures.length };
}

/**
 * 043 (idée 13) : le fichier des décisions sur les hausses (tout l'historique), sans le télécharger : { nom, contenu, message, nombre }. Ne lève jamais d'erreur de lecture :
 * sans la vue, un fichier avec les en-têtes seuls et un message (la sauvegarde complète des achats reste possible).
 */
export async function fichierSauvegardeDecisions({ lire = lireDecisionsHausses } = {}) {
  // La sauvegarde complète ne casse jamais pour cette table (relecture Fable B2) : une lecture qui lève donne l'en-tête seul et le message.
  const { decisions, message } = await Promise.resolve().then(lire).catch(() => ({ decisions: [], message: MESSAGE_DECISIONS_ABSENTES }));
  const fichier = fichierDecisionsHausses(decisions);
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: message || '', nombre: decisions.length };
}

/**
 * Négociation des hausses (048) : le fichier des résultats des négociations (tout l'historique, archives comprises), sans le télécharger : { nom, contenu, message, nombre }.
 * Ne lève jamais d'erreur de lecture : sans la vue, un fichier avec les en-têtes seuls et un message (la sauvegarde complète des achats reste possible).
 */
export async function fichierSauvegardeResultats({ lire = lireResultatsNegociations } = {}) {
  const { resultats, message } = await Promise.resolve().then(lire).catch(() => ({ resultats: [], message: MESSAGE_RESULTATS_ABSENTS }));
  const fichier = fichierResultatsDecisions(resultats);
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: message || '', nombre: resultats.length };
}

/**
 * Négociation des hausses, partie 2 (051) : le fichier des contestations, puis celui de l'historique de leurs résultats, sans les télécharger : { nom, contenu, message, nombre }.
 * Ne lèvent jamais d'erreur de lecture : sans la vue, un fichier avec les en-têtes seuls et un message (la sauvegarde complète des achats reste possible).
 */
export async function fichierSauvegardeContestations({ lire = lireContestationsSauvegarde } = {}) {
  const { contestations, message } = await Promise.resolve().then(lire).catch(() => ({ contestations: [], message: MESSAGE_CONTESTATIONS_ABSENTES }));
  const fichier = fichierContestations(contestations);
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: message || '', nombre: contestations.length };
}
export async function fichierSauvegardeResultatsContestations({ lire = lireResultatsContestationsSauvegarde } = {}) {
  const { resultats, message } = await Promise.resolve().then(lire).catch(() => ({ resultats: [], message: MESSAGE_CONTESTATIONS_ABSENTES }));
  const fichier = fichierResultatsContestations(resultats);
  return { nom: nomFichier(fichier.nom, dateJourFichier()), contenu: csvDe(fichier), message: message || '', nombre: resultats.length };
}
/** Réglages > Tableau de bord 2 > Sauvegarde : télécharge un des deux fichiers des contestations (même contenu que dans la sauvegarde complète). */
export async function exporterContestations(fabriquer = fichierSauvegardeContestations) {
  try {
    const { nom, contenu, message, nombre } = await fabriquer();
    if (!nombre && !message) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Fichier téléchargé. ${message}` : 'Fichier téléchargé');
    return true;
  } catch (e) {
    console.warn('Export des contestations impossible', e?.code ?? e?.message);
    toast('Export impossible : réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Réglages > Tableau de bord 2 > Sauvegarde : le fichier des résultats des négociations (même contenu que dans la sauvegarde complète). */
export async function exporterResultatsNegociations({ lire = lireResultatsNegociations } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierSauvegardeResultats({ lire });
    if (!nombre && !message) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Fichier téléchargé. ${message}` : 'Fichier téléchargé');
    return true;
  } catch (e) {
    console.warn('Export des résultats des négociations impossible', e?.code ?? e?.message);
    toast('Export impossible : réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Réglages > Tableau de bord 2 > Sauvegarde : le fichier des décisions sur les hausses (même contenu que dans la sauvegarde complète). */
export async function exporterDecisionsHausses({ lire = lireDecisionsHausses } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierSauvegardeDecisions({ lire });
    if (!nombre && !message) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Fichier téléchargé. ${message}` : 'Fichier téléchargé');
    return true;
  } catch (e) {
    console.warn('Export des décisions sur les hausses impossible', e?.code ?? e?.message);
    toast('Export impossible : réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Réglages > Tableau de bord 2 > Sauvegarde : lit toutes les factures dans la base de l'espace puis télécharge le fichier. `lire` se remplace dans les tests. */
export async function exporterFactures({ lire = lireDonnees } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierSauvegarde({ lire });
    if (!nombre) { toast(TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast(message ? `Sauvegarde téléchargée. ${message}` : 'Sauvegarde téléchargée');
    return true;
  } catch (e) {
    console.warn('Export du tableau de bord impossible', e?.code ?? e?.message);
    toast('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

export function reglagesExportTableauAchats(page) {
  page.append(h('section', { class: 'carte-section', id: 'reglages-export-tableauachats' },
    h('h2', {}, icone('download', { taille: 18 }), 'Sauvegarde du tableau de bord'),
    h('p', { class: 'aide' }, 'Télécharge la liste de toutes les factures lues par le tableau de bord dans un fichier pour Excel (date, fournisseur, numéro, chantier, statut, montant, alertes). Les coordonnées bancaires n’y figurent jamais.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-tableauachats' }, onclick: () => exporterFactures() }, icone('download', { taille: 16 }), 'Exporter mes données'))),
    h('section', { class: 'carte-section', id: 'reglages-export-prix-hausse' },
      h('h2', {}, icone('download', { taille: 18 }), 'Prix en hausse'),
      h('p', { class: 'aide' }, 'Télécharge le tableau des prix de tous les articles (dépense, premier prix, dernier prix, variation, nombre d’achats) dans un fichier pour Excel.'),
      h('div', { class: 'ligne-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-prix-hausse', lecteurPermis: '' }, onclick: () => exporterPrix() }, icone('download', { taille: 16 }), 'Exporter les prix'))),
    // 043 (idée 13) : les décisions sur les hausses (Hausse acceptée, À négocier ; et les anciennes « Changer de fournisseur », plus proposée depuis le 30/11/2026), tout l'historique.
    h('section', { class: 'carte-section', id: 'reglages-export-decisions-hausses' },
      h('h2', {}, icone('download', { taille: 18 }), 'Décisions sur les hausses'),
      h('p', { class: 'aide' }, 'Télécharge toutes les décisions prises sur les hausses de prix (Prix et hausses) : article, fournisseur, décision, prix décidé, qui et quand, y compris les décisions remplacées.'),
      h('div', { class: 'ligne-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-decisions-hausses' }, onclick: () => exporterDecisionsHausses() }, icone('download', { taille: 16 }), 'Exporter les décisions'))),
    // Négociation des hausses (048) : les résultats notés (prix obtenu, refus, note), tout l'historique, y compris les résultats remplacés.
    h('section', { class: 'carte-section', id: 'reglages-export-resultats-negociations' },
      h('h2', {}, icone('download', { taille: 18 }), 'Résultats des négociations'),
      h('p', { class: 'aide' }, 'Télécharge tous les résultats notés après une négociation : article, fournisseur, prix convenu ou refus, somme remboursée, « accord valable jusqu’au », note, qui et quand, y compris les résultats remplacés.'),
      h('div', { class: 'ligne-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-resultats-negociations' }, onclick: () => exporterResultatsNegociations() }, icone('download', { taille: 16 }), 'Exporter les résultats'))),
    // Négociation des hausses, partie 2 (051) : les contestations (une facture plus chère que le prix négocié) et l'historique de leurs résultats.
    h('section', { class: 'carte-section', id: 'reglages-export-contestations' },
      h('h2', {}, icone('download', { taille: 18 }), 'Contestations'),
      h('p', { class: 'aide' }, 'Télécharge toutes les contestations (facture, article, fournisseur, prix négocié, prix facturé, montant demandé, résultat), et l’historique de leurs résultats, y compris les résultats remplacés.'),
      h('div', { class: 'ligne-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-contestations' }, onclick: () => exporterContestations() }, icone('download', { taille: 16 }), 'Exporter les contestations'),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-resultats-contestations' }, onclick: () => exporterContestations(fichierSauvegardeResultatsContestations) }, icone('download', { taille: 16 }), 'Exporter les résultats des contestations'))));
}
