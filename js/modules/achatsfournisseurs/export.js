// Module Achats « Fournisseurs » : téléchargement du CSV (le fichier se fabrique dans csv.js) et section « Sauvegarde » des Réglages.
import { h, icone, toast } from '../../os/ui.js';
import { dateJourFichier, fournisseursDepuis, lignesIban } from './logique.js';
import { fournisseursCsv, nomFichierFournisseurs, comptesCsv, construireCsv, coutsPourCsv, TEXTE_RIEN_A_EXPORTER } from './csv.js';
import { lireFournisseurs, lireFacturesDepense, lireNegociationsFournisseurs, lireDetailNegociations } from './donnees.js';
import { fichierNegociationsDetail } from '../achatscommun/negociations-lignes.js';
import { vueAbsente } from '../achatscommun/negociations-donnees.js';
import { totauxDepenses, valeurTotal } from './logique.js';
import { lireCoutsFournisseurs } from '../achatscommun/cout-hausses-liste-donnees.js';
import { TEXTES_AVOIR, lireAvoirsListe, avoirDeListe } from '../achatscommun/negociation-fournisseur-avoir.js';
import { lireCarnetsOuverts } from '../achatscommun/negociation-carnets-ouverts.js';
import { coutRecent, lireAnnuelsListe } from '../achatscommun/negociation-cout-recent.js';

/** Télécharge un texte comme fichier CSV (aucun envoi : le fichier est fabriqué dans le navigateur). */
export function telechargerCsv(nom, contenu) {
  const adresse = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  const lien = h('a', { href: adresse, download: nom });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(adresse), 1000);
}

/** L'inactivité (« Sans nouvelles depuis ») d'une ligne du détail, d'après les statuts par fournisseur (le même calcul que la vue « Négociations »). */
const joursDepuisStatuts = (statuts) => (l) => {
  const s = statuts instanceof Map ? statuts.get(String(l.fournisseur_id)) : null;
  return s ? [...s.statuts.a_negocier, ...s.statuts.en_negociation].find((a) => a.id === String(l.article_fournisseur_id))?.inactivite ?? null : null;
};

/**
 * N4 (D2) : le détail des négociations : une ligne par article en négociation, TOUTES les colonnes de l'ancien export + « Sans nouvelles depuis (jours) ». Sans le télécharger :
 * { nom, contenu, message, nombre }. Sert au bouton de Réglages ET à la sauvegarde complète des achats (.zip). Base sans les négociations : en-têtes seuls et un message.
 */
export async function fichierDetailNegociations({ lire = lireDetailNegociations, joursDe = null, lireStatuts = () => lireNegociationsFournisseurs(null, { frais: true }) } = {}) {
  let detail, message = '';
  try { detail = await lire(); } catch (e) {
    if (!vueAbsente(e)) throw e;
    detail = { negociations: [], lettres: new Map() };
    message = 'Les négociations ne sont pas encore installées dans ta base : le fichier est vide.';
  }
  let jours = joursDe;
  if (!jours) {
    let statuts = null;
    try { statuts = detail.negociations.length ? await lireStatuts() : null; } catch (e) { console.warn('Détail des négociations : « Sans nouvelles depuis » illisible', e?.code ?? e?.message); }
    jours = joursDepuisStatuts(statuts);
  }
  const fichier = fichierNegociationsDetail(detail.negociations, detail.lettres, dateJourFichier(), jours);
  return { nom: `fournisseurs-${fichier.nom}-${dateJourFichier()}.csv`, contenu: construireCsv(fichier.entetes, fichier.lignes), message, nombre: detail.negociations.length };
}

/** Réglages > Achats > « Détail des négociations par article » : télécharge le fichier. Renvoie true s'il est parti ; ne lève jamais (un échec de lecture est dit dans un message). */
export async function exporterDetailNegociations(options = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierDetailNegociations(options);
    if (!nombre) { toast(message || TEXTE_RIEN_A_EXPORTER); return false; }
    telechargerCsv(nom, contenu);
    toast('Détail téléchargé');
    return true;
  } catch (e) {
    console.warn('Export du détail des négociations impossible', e?.code ?? e?.message);
    toast('Export impossible : vérifie ta connexion à la base, puis réessaie.', { type: 'erreur' });
    return false;
  }
}

/** Lit tous les fournisseurs et fabrique le fichier de sauvegarde, sans le télécharger : { nom, contenu, message, nombre }. Lève l'erreur de lecture.
 *  Sert au bouton ci-dessous ET à la sauvegarde complète des achats (.zip) : même contenu, mêmes colonnes, jamais de coordonnées bancaires. */
export async function fichierFournisseurs({ lire = lireFournisseurs, lireCouts = lireCoutsFournisseurs, lireDepenses = lireFacturesDepense, lireNegociations = () => lireNegociationsFournisseurs(null, { frais: true }), lireAvoirs = lireAvoirsListe, lireOuverts = lireCarnetsOuverts, lireAnnuels = lireAnnuelsListe } = {}) {
  const { file, fournisseurs: fiches, message, nomsCourts = null, comptes = null } = await lire();
  const fournisseurs = fournisseursDepuis(lignesIban(file), fiches, nomsCourts, comptes);
  // Le coût des hausses part avec la sauvegarde, lu À PART : un échec ne fait jamais échouer la sauvegarde, « Remarque » le dit.
  let couts;
  try { couts = coutsPourCsv(await lireCouts()); } catch { couts = coutsPourCsv({ lecture: 'panne' }); }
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
    // « Coût de la hausse récente » : les carnets ouverts et les hausses à décider, lus à part aussi, jamais bloquants.
    let annuels, ouverts;
    try { ouverts = await lireOuverts(); } catch { ouverts = { lecture: 'panne' }; }
    try { annuels = await lireAnnuels([...lignes.values()].flatMap((l) => (l.statuts?.a_decider ?? []).map((a) => a.id))); } catch { annuels = { lecture: 'panne' }; }
    negociations.recentDe = (x) => coutRecent(lignes.get(String(x.fournisseurId)), ouverts, annuels);
    negociations.avoirDe = (x) => {
      const s = lignes.get(String(x.fournisseurId))?.statuts;
      return avoirDeListe([...(s?.a_negocier ?? []), ...(s?.en_negociation ?? [])].map((a) => a.id), avoirs, TEXTES_AVOIR.sansNegociationFournisseur);
    };
  }
  return { nom: nomFichierFournisseurs(dateJourFichier()), contenu: fournisseursCsv(fournisseurs, couts, totaux, negociations), message: message || '', nombre: fournisseurs.length };
}

/** Réglages > Achats > Sauvegarde : lit tous les fournisseurs dans la base de l'espace puis télécharge le fichier. `lire` se remplace dans les tests. Renvoie true si le fichier est parti. */
export async function exporterFournisseurs({ lire = lireFournisseurs, lireCouts = lireCoutsFournisseurs, lireDepenses = lireFacturesDepense, lireNegociations = lireNegociationsFournisseurs, lireAvoirs = lireAvoirsListe } = {}) {
  try {
    const { nom, contenu, message, nombre } = await fichierFournisseurs({ lire, lireCouts, lireDepenses, lireNegociations, lireAvoirs });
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
    h('p', { class: 'aide' }, 'Télécharge la liste des fournisseurs dans un fichier pour Excel, une ligne par IBAN (nom, SIREN, nombre de factures, dernière facture) et une ligne pour chaque fournisseur sans IBAN. Les coordonnées bancaires n’y figurent jamais.'),
    h('div', { class: 'ligne-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-achatsfournisseurs', lecteurPermis: '' }, onclick: () => exporterFournisseurs() }, icone('download', { taille: 16 }), 'Exporter mes données'))),
    h('section', { class: 'carte-section', id: 'reglages-export-negociations-detail' },
      h('h2', {}, icone('download', { taille: 18 }), 'Détail des négociations par article'),
      h('p', { class: 'aide' }, 'Télécharge un fichier pour Excel avec une ligne par article en négociation : article, fournisseur, prix, montant en jeu et « sans nouvelles depuis ».'),
      h('div', { class: 'ligne-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-negociations-detail', lecteurPermis: '' }, onclick: () => exporterDetailNegociations() }, icone('download', { taille: 16 }), 'Exporter le détail'))));
}
