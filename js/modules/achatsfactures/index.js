// Module Achats « Factures » (25/11/2026, PR 8a et 8b) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Liste et Kanban des factures lus dans la base de l'espace,
// pastilles de contrôle, archivage et désarchivage (par les actions métier), favoris, export, « + Facture », et la page « Examiner » d'une facture (PDF, contrôles, décision).
// Routes : achatsfactures/liste, achatsfactures/examiner/<id>, et « l'application Factures » (appli.js, 27/11/2026) : achatsfactures/pile (son accueil : une facture à valider après l'autre),
// achatsfactures/tableau (tableau de bord des factures) et achatsfactures/reglages (réglages des factures). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { naviguer, remplacerAdresse } from '../../os/router.js';
import { VUES_APPLI_FACTURES_BRANCHEES } from '../../os/registre.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { rendreEcran } from './ecran.js';
import { rendreExaminer } from './examiner.js';
import { rendreAppli } from './appli.js';
import { VUES_APPLI, PILE_FACTURES_ACTIVE } from './logique-appli.js';
import { reglagesExportFactures, fichierFactures } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { retenirCompteEssai } from '../achatscommun/essai.js';
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { CLE_COMPTEUR_FACTURES, lireAExaminerPartage } from './compteur-menu.js';
import { lireNavigationFactures } from './navigateur.js';
import { etatDepuisAdresse, vueDeAdresseInconnue } from './etat-vues.js';
import { adresseDeVue, vueParId } from './vues.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsfactures]')) return;
  for (const nom of ['achatsfactures', 'achatsfactures-appli']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.achatsfactures = nom;
    document.head.append(l);
  }
}

export const actionsRapides = []; // rien à créer depuis la coque (« + Facture » est dans la barre de la liste)

/** Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées ». */
export function reglages(page, ctx) {
  reglagesExportFactures(zoneSauvegardesAchats(page, { module: 'achatsfactures', table: 'Factures', fabriquer: () => fichierFactures() }, ctx));
}

let montee = null;

// Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. A41 : le compte est retenu pour montrer (ou non) la case « fournisseur d'essai ».
export function demarrer({ compte = null } = {}) { retenirCompteEssai(compte); }

function quitter() {
  montee?.();
  montee = null;
}

export function arreter() {
  quitter();
}

// Crochet de test (émulateurs seulement, comme window.__accesBase) : `window.__pileFactures = true` rouvre la route de la pile pour que ses tests (code gardé) tournent encore.
// Il ne remet jamais le bouton « Valider à la suite ». Hors émulateurs, il est ignoré.
const pileOuverte = () => PILE_FACTURES_ACTIVE || (MODE_EMULATEURS && window.__pileFactures === true);
// « Tableau de bord des factures » et « Réglages des factures » débranchées le 01/12/2026 (js/os/registre.js, VUES_APPLI_FACTURES_BRANCHEES) : leurs adresses ouvrent la liste.
// Le même crochet de test (émulateurs seulement) rouvre l'appli gardée en entier (pile et ces deux vues), pour que ses tests tournent encore.
const vuesAppliOuvertes = () => VUES_APPLI_FACTURES_BRANCHEES || (MODE_EMULATEURS && window.__pileFactures === true);

export function afficher(conteneur, segs) {
  const examiner = segs[0] === 'examiner' && !!segs[1];
  const appli = VUES_APPLI.includes(segs[0]) && segs.length === 1;
  // « Valider à la suite » débranchée le 30/11/2026 (logique-appli.js, PILE_FACTURES_ACTIVE) : l'adresse de la pile (signet, village, lien de l'appli) ouvre la liste des factures.
  if (segs[0] === 'pile' && !pileOuverte()) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  if ((segs[0] === 'tableau' || segs[0] === 'reglages') && !vuesAppliOuvertes()) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  // Page « facture-dev » (PR P2) : achatsfactures/dev et achatsfactures/dev/<vue> ; aucun lien du menu n'y mène encore. Une vue inconnue : la vue par défaut, l'adresse remplacée, une ligne d'avis.
  const dev = segs[0] === 'dev';
  if (segs[0] !== 'liste' && !examiner && !appli && !dev) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  if (dev) {
    const etat = etatDepuisAdresse(segs);
    const inconnue = vueDeAdresseInconnue(segs);
    if (inconnue) remplacerAdresse(adresseDeVue(etat.vue));
    montee = rendreEcran(conteneur, { vues: { vueId: etat.vue, avis: inconnue ? `Cette vue n’existe pas : la vue « ${vueParId(etat.vue).nom} » est affichée.` : null } });
    conteneur.scrollTop = 0;
    return quitter;
  }
  montee = examiner ? rendreExaminer(conteneur, decodeURIComponent(segs[1]), { navigateur: () => lireNavigationFactures(decodeURIComponent(segs[1]), { donnees: () => creerDonnees({ client: clientBase, actions: actionsBase }) }) }) : appli ? rendreAppli(conteneur, segs[0]) : rendreEcran(conteneur, { filtre: segs[1] ?? null }); // A21 : liste/a-examiner = filtre allumé
  conteneur.scrollTop = 0;
  return quitter;
}

/** Compteur du menu par métiers (A21) : factures à examiner (« à valider », non archivées), ou null (lecture incomplète). Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle !== CLE_COMPTEUR_FACTURES) return null;
  return lireAExaminerPartage(async () => {
    await connexionPrete();
    return creerDonnees({ client: clientBase, actions: actionsBase }).compterFacturesAValider();
  });
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
