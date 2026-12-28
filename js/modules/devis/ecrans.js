// Module Devis : tout ce qui DESSINE (étape 4B du temps de chargement, 05/12/2026). Ce fichier n'est chargé qu'à l'ouverture d'un écran du module, de ses réglages,
// de l'onglet « Devis » d'une affaire ou d'une action (« + Devis », « Créer un devis ») : index.js (léger) le fait venir par js/os/ecrans-differes.js.
// Six écrans : les Statistiques (devis/statistiques), le Bordereau (articles), le Vocabulaire (mots appris), la liste des devis, l'éditeur d'un devis et les Relances (devis/relances : à relancer, déjà relancés, à relancer bientôt ; au menu du portail devis seul seulement).
// Routes : devis/bordereau, devis/vocabulaire, devis/liste, devis/voir/<id> (le même écran que l'éditeur, ouvert sur l'onglet Prévisualisation), devis/editeur (ancienne page « Nouveau devis » : crée un brouillon sans affaire et ouvre l'éditeur), devis/editeur/<id> (non déclarée dans le menu : on y arrive par la liste), et les anciennes adresses devis/pdf/<id> et devis/pdf/<id>/brouillon (la page du PDF n'existe plus : elles mènent à l'éditeur du devis ; elles sont écrites dans les Documents des affaires et dans des e-mails déjà envoyés).
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreBordereau } from './bordereau.js';
import { creerArticleDepuisLeMenu } from './creation-article.js';
import { rendreVocabulaire } from './vocabulaire-ecran.js';
import { rendreListeDevis } from './liste-ecran.js';
import { rendreRelances } from './relances-ecran.js';
import { rendreStatistiques } from './statistiques-ecran.js';
import { rendreEditeurDevis } from './editeur-ecran.js';
import { routeApresPdfSupprime } from './pdf.js';
import { annulerAttentesPdf } from './pdf-actions.js';
import { reglages as reglagesDuModule } from './reglages.js';
import { retenirDevis } from './memoire.js';
import { noterArrivee, oublierOrigine } from './origine.js';
import { oublierOnglets } from './onglet-affaire.js';

// Ce que index.js appelle une fois ce fichier arrivé : l'onglet « Devis » d'une affaire, « Créer un devis » (en-tête d'une affaire), « + Devis », « + Personne », « + Organisation ».
export { ongletDevisDeAffaire, ajouterDevis } from './onglet-affaire.js';
export { creerDevisSansAffaire } from './actions-devis.js';
export { creerArticleDepuisLeMenu };
export { ouvrirCreationPersonne } from '../crm/personnes.js';
export { ouvrirCreationOrganisation } from '../crm/organisations.js';

let montee = null; // { cle, quitter }

function quitter() {
  const avait = montee;
  montee?.quitter?.();
  montee = null;
  if (avait) document.querySelector('.menu-pop')?.remove(); // seulement en quittant un écran monté : au premier montage (fichier arrivé après coup), un menu que l'utilisateur vient d'ouvrir reste ouvert
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté, les attentes de PDF, les onglets des affaires et l'origine de la flèche « Retour ». */
export function arreterEcrans() {
  quitter();
  annulerAttentesPdf(); // une attente de PDF en cours ne doit rien faire après l'arrêt du module
  oublierOnglets();
  oublierOrigine();
}

const VUES = {
  liste: (conteneur) => rendreListeDevis(conteneur),
  relances: (conteneur) => rendreRelances(conteneur),
  statistiques: (conteneur) => rendreStatistiques(conteneur), // chiffres des devis (portail devis seul)
  editeur: (conteneur, segs) => rendreEditeurDevis(conteneur, segs[1] || null),
  voir: (conteneur, segs) => rendreEditeurDevis(conteneur, segs[1], { voir: true }), // devis/voir/<id> : le MÊME écran que devis/editeur/<id>, ouvert sur l'onglet Prévisualisation (lecture seule si le devis n'est plus un brouillon)
  bordereau: (conteneur) => rendreBordereau(conteneur),
  vocabulaire: (conteneur) => rendreVocabulaire(conteneur), // les mots appris par l'assistant (revue, ajout à la main, essai d'une phrase, export CSV)
};

export function afficher(conteneur, segs) {
  const [vue] = segs;
  // La fiche d'un devis n'existe plus : ses anciennes adresses (devis/fiche/<id>, devis/liste/<id>) ouvrent l'écran unique du devis, sur la Prévisualisation.
  if (vue === 'fiche' || (vue === 'liste' && segs[1]) || (vue === 'voir' && !segs[1])) {
    naviguer(segs[1] ? `devis/voir/${segs[1]}` : 'devis/liste', { remplacer: true });
    return quitter;
  }
  // Plus de page « PDF » : l'ancienne adresse (signet, e-mail déjà envoyé, lien des Documents d'une affaire) ouvre le devis, en lecture seule s'il est finalisé.
  if (vue === 'pdf' && segs[1]) {
    naviguer(routeApresPdfSupprime(segs[1]), { remplacer: true });
    return quitter;
  }
  if (!VUES[vue]) {
    naviguer('devis/bordereau', { remplacer: true });
    return quitter;
  }
  noterArrivee(vue); // d'où l'on vient, pour la flèche « Retour » de l'éditeur
  if (vue === 'editeur') retenirDevis(segs[1]); // le Bordereau propose « Reprendre le devis en cours »
  const cle = vue === 'editeur' || vue === 'voir' ? `${vue}/${segs[1] ?? ''}` : vue; // un éditeur par devis
  if (montee?.cle === cle && conteneur.firstChild) return quitter; // même écran : rien à refaire
  quitter();
  vider(conteneur);
  const arret = VUES[vue](conteneur, segs);
  montee = { cle, quitter: typeof arret === 'function' ? arret : null };
  conteneur.scrollTop = 0;
  window.scrollTo?.(0, 0);
  return quitter;
}

/** Réglages du module (page Réglages > Devis) : une section, déclarée dans registre.js. */
export function reglages(page, ctx = {}) {
  return reglagesDuModule(page, ctx);
}
