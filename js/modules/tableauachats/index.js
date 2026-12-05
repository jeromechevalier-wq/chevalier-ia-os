// Module Achats « Tableau de bord 2 » (25/11/2026) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Six onglets de graphiques et de tableaux LUS dans la base de l'espace (lecture seule, rien n'est écrit).
// Route : tableauachats/tableau. Aucune donnée dans Firebase. Réglages : une section « Sauvegarde » (export des factures lues ; 043 : et des décisions sur les hausses).
import { vider } from '../../os/ui.js';
import { naviguer, remplacerAdresse } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportTableauAchats, fichierSauvegarde, fichierSauvegardeDecisions, fichierSauvegardeResultats, fichierSauvegardeContestations, fichierSauvegardeResultatsContestations } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { compterHaussesATraiter } from './donnees.js';
import { CLE_COMPTEUR_HAUSSES, FILTRE_HAUSSES } from './compteur-hausses.js';
import { CLE_COMPTEUR_NEGOCIATIONS, lireNegociationsPartage } from '../achatscommun/periode-base.js';
import { annoncerCompteur } from '../../os/badges.js';
import { compterNegociations } from '../achatscommun/negociations-donnees.js';
import { rendreNegociations } from './negociations.js';
import { decisionDuLien } from './negociations-logique.js';
import { NEGOCIATIONS_A_VUES, adresseDeVue, vueDeSegments } from './vues-negociations.js';
import { etatDepartDuPoste, etatApresChangementDeVue, etatValide } from './etat-negociations.js';
import { negociationsAVues } from '../achatscommun/negociations-vues-branche.js';
import { posteDeFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { HAUSSES_A_VUES, adresseDeVue as adresseDeVueHausses, vueDeSegments as vueDeSegmentsHausses } from './vues-hausses.js';
import { etatDepartDuPoste as etatDepartHausses } from './etat-hausses.js';
import { haussesAVues } from '../achatscommun/hausses-vues-branche.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-tableauachats]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tableauachats.css', import.meta.url).href;
  l.dataset.tableauachats = '1';
  document.head.append(l);
}

// Page à vues de « Négociations » (PR P7) : l'interrupteur et le crochet de test (émulateurs seulement) sont dans achatscommun/negociations-vues-branche.js.
const listeAVues = () => negociationsAVues(NEGOCIATIONS_A_VUES);
// Page à vues de « Prix et hausses » (PR P9) : l'interrupteur et le crochet de test (émulateurs seulement) sont dans achatscommun/hausses-vues-branche.js.
const listeHaussesAVues = () => haussesAVues(HAUSSES_A_VUES);
const AVIS_VUE_INCONNUE = 'Cette vue n’existe pas : la vue « À traiter » est affichée.';

/** Ce que fait un clic sur une ligne : ouvrir (ou retrouver) l'onglet de son fournisseur. Une erreur de la coque ne bloque jamais l'écran. */
function ouvrirLigneDe(poste) {
  return (ligne) => {
    try { poste.ouvrirOnglet(posteDeFournisseur(ligne.fournisseur_id, ligne.fournisseur)); } catch { /* la navigation ne dépend pas de l'onglet */ }
  };
}
/** Le garde de l'état de l'onglet : une erreur du magasin ne bloque jamais l'écran. */
function garderDe(poste) {
  return (etat) => { try { poste.garder(etat); } catch { /* l'état n'est pas gardé, l'écran marche */ } };
}

export const actionsRapides = []; // rien à créer depuis l'écran

/** Réglages du module : une seule section, « Sauvegarde » (export des factures lues). */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Tableau de bord', fabriquer: () => fichierSauvegarde() }, ctx);
  // 043 (idée 13) : 2e table du module dans la sauvegarde complète, les décisions sur les hausses (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Décisions sur les hausses', fabriquer: () => fichierSauvegardeDecisions() }, ctx);
  // Négociation des hausses (048) : 3e table du module, les résultats des négociations (tout l'historique ; jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des négociations', fabriquer: () => fichierSauvegardeResultats() }, ctx);
  // Négociation des hausses, partie 2 (051) : 4e et 5e tables du module, les contestations et l'historique de leurs résultats (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Contestations', fabriquer: () => fichierSauvegardeContestations() }, ctx);
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des contestations', fabriquer: () => fichierSauvegardeResultatsContestations() }, ctx);
  reglagesExportTableauAchats(zone);
}

let montee = null;
// Étape 3 : le nombre « à traiter » de la première lecture des prix de l'écran ouvert par tableau/hausses (promesse posée par l'écran, vidée dès qu'elle est réglée ou que l'écran est quitté).
let nombreDeLEcran = null;
export const DELAI_ATTENTE_NOMBRE_MS = 10000;

export function demarrer() { /* aucune donnée à écouter : tout est lu dans la base à l'ouverture de l'écran */ }

export function arreter() {
  quitter();
}

function quitter() {
  montee?.();
  montee = null;
  nombreDeLEcran = null;
}

export function afficher(conteneur, segs, ctx = {}) {
  const poste = ctx?.poste ?? null;
  // Décision de Jérôme du 02/12/2026 : la fiche d'appel imprimable est retirée. Un ancien lien tableauachats/appel/<fournisseur> tombe sur « Prix et hausses » (jamais une page vide).
  if (segs[0] === 'appel') {
    quitter();
    naviguer('tableauachats/tableau/hausses', { remplacer: true });
    return quitter;
  }
  // Négociation des hausses : l'écran « Négociations » (entrée du menu des Achats) ; il n'est pas dans les onglets du Tableau de bord.
  if (segs[0] === 'negociations') {
    quitter();
    vider(conteneur);
    ajouterFeuille();
    const aVues = listeAVues();
    const decision = decisionDuLien(segs);
    // `decision/<id>` n'est pas une vue (la vue « Toutes » montre la ligne seule) ; `decision` sans identifiant vaut `negociations` seul.
    const famille = decision ? { vue: 'toutes', canonique: true, inconnue: false } : vueDeSegments(segs[1] === 'decision' ? [segs[0]] : segs, aVues);
    // Interrupteur faux et adresse qui n'est pas `dev…` : l'ANCIENNE page, strictement inchangée.
    if (!aVues && segs[1] !== 'dev') {
      montee = rendreNegociations(conteneur, { decision });
    } else {
      if (!decision && (segs[1] === 'decision' || !famille.canonique)) remplacerAdresse(adresseDeVue(famille.vue, aVues)); // alias ou vue inconnue : adresse canonique, sans entrée d'historique
      const etatGarde = poste?.etat ?? null;
      // La ligne seule d'une carte est TOUJOURS remontrée : on ne reprend que le tri de l'état gardé.
      const etatDepart = decision ? (etatValide(etatGarde) ? etatApresChangementDeVue(etatGarde, 'toutes') : null) : etatDepartDuPoste(etatGarde, famille.vue);
      montee = rendreNegociations(conteneur, { decision, vues: {
        vueId: famille.vue, aVues, avis: famille.inconnue ? AVIS_VUE_INCONNUE : null, etatDepart,
        surEtat: poste ? garderDe(poste) : null, ouvrirLigne: poste ? ouvrirLigneDe(poste) : null,
      } });
    }
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] !== 'tableau') {
    naviguer('tableauachats/tableau', { remplacer: true });
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  // A21 et plan C8 : tableau/hausses = onglet « Prix et hausses » avec la pastille « À traiter » allumée.
  const surPremierNombre = (promesse) => {
    nombreDeLEcran = promesse;
    promesse.then(() => { if (nombreDeLEcran === promesse) nombreDeLEcran = null; });
  };
  const surHausses = segs[1] === FILTRE_HAUSSES;
  const aVuesHausses = listeHaussesAVues();
  const devHausses = surHausses && segs[2] === 'dev';
  // Interrupteur faux et adresse qui n'est pas `hausses/dev…` : l'ANCIENNE page, strictement inchangée.
  if (!aVuesHausses && !devHausses) {
    montee = rendreEcran(conteneur, { hausses: surHausses, surPremierNombre });
  } else {
    // B1 : la page à vues reste dans la famille d'adresses où elle a été montée (la clé du poste ne change pas, l'état gardé survit). Sur `hausses…` : la vue de l'adresse ; sur `tableau` : aucune vue d'adresse.
    const famille = surHausses ? vueDeSegmentsHausses(segs.slice(2), aVuesHausses) : null;
    if (famille && !famille.canonique) remplacerAdresse(adresseDeVueHausses(famille.vue, aVuesHausses)); // alias ou vue inconnue : adresse canonique, sans entrée d'historique
    const etatDepart = etatDepartHausses(poste?.etat ?? null, famille ? famille.vue : null);
    montee = rendreEcran(conteneur, { hausses: surHausses, surPremierNombre, vues: {
      aVues: aVuesHausses, vueId: famille ? famille.vue : (etatDepart?.vue ?? null), surHausses, avis: famille?.inconnue ? AVIS_VUE_INCONNUE : null, etatDepart, surEtat: poste ? garderDe(poste) : null,
    } });
  }
  conteneur.scrollTop = 0;
  return quitter;
}

/** Compteur du menu par métiers (A21, plan C8) : nombre de hausses à traiter, compté par la base. Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle === CLE_COMPTEUR_NEGOCIATIONS) return lireNegociationsPartage(() => compterNegociations()); // « Négociations » : compté par la base, null si la vue n'existe pas encore (jamais un faux 0)
  if (cle !== CLE_COMPTEUR_HAUSSES) return null;
  // Étape 3 : écran ouvert par tableau/hausses et première lecture des prix en cours : il annonce lui-même ce nombre (même vue que la pastille « À traiter »), pas de seconde lecture.
  // Au moindre doute (lecture ratée, vue absente, liste coupée, accès non réglé, écran quitté avant la fin) : on compte comme avant, et on annonce le résultat (le menu a peut-être abandonné entre-temps).
  const attendu = nombreDeLEcran;
  if (attendu) {
    // Décision prise seul : au bout de 10 s sans nombre de l'écran, le menu compte comme avant (un menu sans nombre est pire qu'un nombre en retard).
    let minuteur;
    const trop = new Promise((r) => { minuteur = setTimeout(() => r(null), DELAI_ATTENTE_NOMBRE_MS); });
    const n = await Promise.race([attendu, trop]).finally(() => clearTimeout(minuteur));
    if (Number.isInteger(n) && n >= 0) return n;
    const compte = await compterHaussesATraiter();
    annoncerCompteur(CLE_COMPTEUR_HAUSSES, compte);
    return compte;
  }
  return compterHaussesATraiter();
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
