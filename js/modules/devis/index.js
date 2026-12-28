// Module Devis (cadrage-devis.md) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Ce fichier est chargé à l'ouverture de la session : il ne garde que les données,
// ce que le module pose sur les affaires (pastille, mot d'état, bouton), la recherche, le « + » et le contrôle du déploiement. Tout ce qui dessine (les six écrans, les réglages,
// le contenu de l'onglet « Devis » d'une affaire) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js). Les routes sont décrites en tête d'ecrans.js.
// Le module lit le CRM (étapes des affaires) : le socle commun démarre avant lui (le module Devis ne dépend d'aucun autre module ; le CRM complet tourne si Affaires est actif).
import { h, remplir } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { creerEcransDifferes, blocEchecEcran } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';
import * as CRM from '../crm/donnees.js';
import { estExpire } from './logique.js';
import { dernierContact } from './relances.js';
import { inscrirePastilleAffaire, inscrireEtatDevisAffaire, inscrireOngletAffaire, inscrireActionAffaire, inscrireDevisARelancer, signaler } from '../crm/pastilles-externes.js';
import { pastilleDevisDeAffaire, etatDevisDeAffaire } from './pastille-affaire.js';
import { actionEnteteDevis, devisDeAffaire, compteurOnglet, LIBELLE_CHARGEMENT } from './onglet-affaire-logique.js';
import { rechercherDevis } from './recherche.js';
import { ETAPES_DEPLOIEMENT_DEVIS, controlerDeploiementDevis } from './deploiement.js';
import { attendreQue } from '../../os/deploiement.js';

// Les écrans (ecrans.js) : chargés au premier affichage d'un écran du module, de ses réglages, de l'onglet « Devis » d'une affaire ou d'une action.
const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

const avecEcrans = E.action; // une action qui a besoin des écrans : elle les fait venir puis s'exécute (fichier introuvable : un message)

// Feuille de style propre au module, ajoutée au démarrage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-devis]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/devis.css', import.meta.url).href;
  l.dataset.devis = '1';
  document.head.append(l);
  // Les puces d'adresses (éditeur, fenêtre « Préparer l'e-mail ») sont stylées par la feuille du socle : posée ici aussi, dès le montage, pour que le premier affichage soit déjà stylé.
  if (document.querySelector('link[data-feuille-email]')) return;
  const e = document.createElement('link');
  e.rel = 'stylesheet';
  e.href = new URL('../../../css/email.css', import.meta.url).href;
  e.dataset.feuilleEmail = '1';
  document.head.append(e);
}

/** Entrées du bouton « + » de la barre supérieure : « Devis » crée un brouillon sans affaire et ouvre l'éditeur. */
const ENTREE_DEVIS = { id: 'devis', libelle: 'Devis', icone: 'file-text', action: avecEcrans((m) => m.creerDevisSansAffaire()) };
// Sans Affaires, personne d'autre ne fournit « Personne » et « Organisation » : Devis les ajoute (avec Affaires, la fiche du CRM les fournit déjà : pas de doublon). Recomposé à chaque demarrer().
const ENTREES_SOCLE = [
  { id: 'personne', libelle: 'Client', icone: 'user-plus', raccourci: 'n', action: avecEcrans((m) => m.ouvrirCreationPersonne({ clients: true })) }, // sans Affaires, on dit « Client » partout (spec « bouton unique », l. 41)
  { id: 'organisation', libelle: 'Organisation', icone: 'building-2', action: avecEcrans((m) => m.ouvrirCreationOrganisation()) },
];
export const actionsRapides = [ENTREE_DEVIS];
// « + Nouveau » du module (25/12/2026) : Devis, Article, puis Client et Organisation quand aucun CRM ne les fournit. Recomposée à chaque demarrer().
const ENTREE_ARTICLE = { id: 'article', libelle: 'Article', icone: 'tag', action: avecEcrans((m) => m.creerArticleDepuisLeMenu()) };
export const creationsDuModule = [ENTREE_DEVIS, ENTREE_ARTICLE];

let retirerPastille = null;
let retirerEtat = null;
let retirerOnglet = null;
let retirerAction = null;
let retirerDevisARelancer = null;
let arretSignal = null;

// Onglet « Devis » de la fiche d'une affaire. Écrans déjà là : le vrai onglet (onglet-affaire.js). Sinon : le même onglet (libellé, icône, compteur) avec « chargement » dedans,
// et les écrans sont demandés ; à leur arrivée, `signaler()` fait redessiner la fiche, qui reçoit alors le vrai contenu. Un seul élément d'attente par affaire.
const attentesOnglet = new Map(); // affaireId -> élément d'attente
let echecOnglet = false; // le fichier d'écrans n'est pas arrivé : les onglets montrent le message d'échec
function ongletDeAffaire(affaireId) {
  if (!affaireId) return null;
  const ecrans = E.charges();
  if (ecrans) return ecrans.ongletDevisDeAffaire(affaireId);
  let element = attentesOnglet.get(affaireId);
  if (!element) {
    // Fichier d'écrans déjà en échec (le navigateur ne le redemandera pas avant un rechargement) : le message et « Réessayer » tout de suite, jamais un rond sans fin.
    element = h('div', { class: 'onglet-devis', dataset: { section: 'affaire-devis' } }, echecOnglet ? blocEchecEcran()
      : h('div', { class: 'chargement', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement', 'aria-hidden': 'true' }), LIBELLE_CHARGEMENT));
    attentesOnglet.set(affaireId, element);
    if (!echecOnglet) {
      E.charger().then(() => { attentesOnglet.clear(); signaler(); }, (e) => {
        console.warn('Chargement de l’onglet Devis impossible', e);
        echecOnglet = true;
        for (const el of attentesOnglet.values()) remplir(el, blocEchecEcran()); // « Cet écran n'a pas pu se charger. » + « Réessayer », à la place du rond
        attentesOnglet.clear();
      });
    }
  }
  return { id: 'devis', libelle: 'Devis', icone: 'file-text', element, compteur: compteurOnglet(devisDeAffaire(D.etat.devis, affaireId), D.estPretDevis()) };
}

export function demarrer({ cheminBase = '' } = {}) {
  ajouterFeuille(); // aussi pour la page Réglages, qui montre une section du module
  D.demarrer(cheminBase);
  actionsRapides.splice(0, actionsRapides.length, ...(D.surSocleSeul() ? ENTREES_SOCLE : []), ENTREE_DEVIS); // splice : le module reste en cache d'un client à l'autre
  creationsDuModule.splice(0, creationsDuModule.length, ENTREE_DEVIS, ENTREE_ARTICLE, ...(D.surSocleSeul() ? ENTREES_SOCLE : []));
  // Pastille « Devis : … » sur les cartes et fiches d'affaire (seulement tant que le module tourne : éteint, le CRM n'affiche rien).
  retirerPastille?.(); retirerEtat?.(); retirerOnglet?.(); retirerAction?.(); retirerDevisARelancer?.(); arretSignal?.();
  retirerPastille = inscrirePastilleAffaire((affaireId) => (D.estPretDevis() ? pastilleDevisDeAffaire(D.etat.devis, affaireId, { aujourdhui: CRM.ctx().aujourdhui }) : null));
  // Mot d'état du devis sous le montant de la fiche (« finalisé », « signé »…) : module inscrit mais devis pas encore lus = { pret: false } (la fiche n'écrit aucun mot d'état : rien ne clignote) ; module éteint ou devis introuvable = repli sur la nature du montant.
  retirerEtat = inscrireEtatDevisAffaire((affaireId, numero, version) => (D.estPretDevis() ? etatDevisDeAffaire(D.etat.devis, affaireId, numero, version, { aujourdhui: CRM.ctx().aujourdhui }) : { pret: false }));
  // Onglet « Devis » à côté d'Activité / Notes / Documents (même règle : module éteint = rien d'inscrit = pas d'onglet). Un seul signal pour la pastille et l'onglet.
  retirerOnglet = inscrireOngletAffaire(ongletDeAffaire);
  // Bouton d'action de l'en-tête de l'affaire, à côté de « Perdue » : « Créer un devis », ou « Voir le devis » quand il y en a déjà un.
  retirerAction = inscrireActionAffaire((affaireId) => {
    const r = actionEnteteDevis(D.etat.devis, affaireId, D.estPretDevis(), CRM.affaire(affaireId)?.statut === 'ouverte');
    if (!r) return null;
    return r.mode === 'creer'
      ? { libelle: r.libelle, icone: 'plus', action: avecEcrans((m) => m.ajouterDevis(affaireId)) }
      : { libelle: r.libelle, icone: 'file-text', action: () => naviguer(r.route) };
  });
  // Bloc « À relancer » de l'Accueil : les devis lus (rien tant qu'ils ne sont pas prêts).
  retirerDevisARelancer = inscrireDevisARelancer(() => (D.estPretDevis() ? D.etat.devis.map((d) => ({ ...d, expire: estExpire(d, CRM.ctx().aujourdhui), dernierContactMs: dernierContact(d), lien: d.statut === 'brouillon' ? `devis/editeur/${d.id}` : `devis/voir/${d.id}` })) : []));
  arretSignal = D.surChangement(signaler);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté, les attentes de PDF, les onglets des affaires, l'origine du « Retour » : rien à arrêter si aucun écran n'a été ouvert
  document.querySelector('.menu-pop')?.remove(); // comme avant : un menu ouvert ne survit pas à l'arrêt du module
  attentesOnglet.clear();
  echecOnglet = false;
  retirerPastille?.(); retirerPastille = null;
  retirerEtat?.(); retirerEtat = null;
  retirerOnglet?.(); retirerOnglet = null;
  retirerAction?.(); retirerAction = null;
  retirerDevisARelancer?.(); retirerDevisARelancer = null;
  arretSignal?.(); arretSignal = null;
  signaler();
  D.arreter();
}

/** Recherche globale de la barre supérieure : numéro, client, affaire. Un résultat ouvre le devis. */
export const typesRecherche = ['Devis'];
export function rechercher(saisie, options) {
  return rechercherDevis(saisie, options);
}

/** Page Réglages > Déploiement : les lignes du module Devis et leur contrôle (données déjà lues par le module). */
export function controlesDeploiement() {
  return {
    etapes: ETAPES_DEPLOIEMENT_DEVIS,
    verifier: async () => {
      const ecouter = (rappel) => { const a = D.surChangement(rappel); const b = CRM.surChangement(rappel); return () => { a?.(); b?.(); }; };
      const pret = await attendreQue(() => D.estPret() && CRM.estPret(), ecouter);
      return controlerDeploiementDevis({
        pret, reglages: D.etat.reglages, articles: D.etat.articles, erreurArticles: D.etat.erreurLecture,
      });
    },
  };
}
