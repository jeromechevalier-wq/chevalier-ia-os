// L'onglet d'un fournisseur, à DEUX NIVEAUX (gabarit « onglets à deux niveaux », dessin validé le 05/12/2026, modèle Salesforce) : l'onglet du haut est le fournisseur (la chose
// parente), la rangée de sous-onglets dessous (dessinée par la coque, js/os/barre-sous-postes.js) a « Fiche fournisseur » en premier, puis une facture par sous-onglet. Cet écran ne dessine
// qu'UN sous-onglet à la fois, celui que dit l'adresse :
//  - achatsfactures/fournisseur/<id>                 : la fiche du fournisseur EN PLEINE LARGEUR (fiche + « À négocier » + « Payé en trop »), seule ;
//  - achatsfactures/fournisseur/<id>/<facture>       : la facture, qui occupe TOUTE la page (la page Examiner montée telle quelle) ;
//  - achatsfactures/fournisseur-sans-fiche/<nom>[/<facture>] : même chose pour une facture dont le fournisseur n'a pas de fiche (nom lu sur la facture, ou « _inconnu ») : le sous-onglet
//    « Fiche fournisseur » dit « pas de fiche pour l'instant » et propose « Créer la fiche » (la même fenêtre et la même action `creer_agence` que la page Examiner : aucune porte nouvelle).
// La fiche est LA fiche commune des Achats (achatscommun/fiche-fournisseur.js) : on ne copie rien d'achatsfournisseurs ; les deux textes d'erreur sont recopiés ici (aucun module Achats
// n'en importe un autre). Aucune lecture ni écriture nouvelle : les lectures de la fiche et de la facture sont celles qui existent, rien n'est gardé dans le navigateur.
// Le poste (l'onglet de travail) vient de la coque : `poste.nommer(nom)` donne à l'onglet du haut le vrai nom du fournisseur, `poste.nommerSous(titre)` à la facture son titre de sous-onglet.
import { h, icone, remplir } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { normaliserIdentifiant } from '../../os/postes.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { creerFicheFournisseur } from '../achatscommun/fiche-fournisseur.js';
import { fournisseursDuVolet } from '../achatscommun/fiche-fournisseur-logique.js';
import { TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { creerDonneesAppli } from './donnees-appli.js';
import { rendreExaminer } from './examiner.js';
import { fenetreAgence } from './fenetres.js';
import { titreOngletFacture, SANS_NOM_LISIBLE, TITRE_SANS_NOM_LISIBLE } from './onglets-liens.js';
import { posteDeFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';

export const TEXTE_FICHE_ILLISIBLE = 'Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.';
export const TEXTE_FICHE_INTROUVABLE = 'Cette fiche est introuvable : elle a peut-être été retirée.';
export const TEXTE_SANS_FICHE = 'Nom lu sur la facture, pas de fiche pour l’instant.';
export const TEXTE_SANS_FICHE_INCONNU = 'Pas de fiche.';
export const BULLE_NOM_ILLISIBLE = 'Aucun nom de fournisseur n’a pu être lu sur la facture : crée la fiche pour le saisir.';
export const TEXTE_FICHE_CREEE_SANS_ONGLET = 'La fiche est créée. Retrouve-la dans la liste des fournisseurs.';

/**
 * Monte l'écran dans `conteneur`. `fournisseurId` : l'identifiant lu dans l'adresse (déjà décodé par le routeur), ou, avec `sansFiche`, le NOM lu sur la facture (`_inconnu` : aucun nom) ;
 * `factureId` : la facture ouverte (son sous-onglet), ou null (la fiche) ; `poste` : le contexte de l'onglet donné par la coque (ou null : l'écran marche sans, le titre reste celui de l'adresse).
 * Renvoie la fonction d'arrêt.
 */
export function rendreOngletFournisseur(conteneur, { fournisseurId, factureId = null, poste = null, sansFiche = false } = {}) {
  const id = String(fournisseurId);
  let vivant = true;
  let etat = { etat: 'chargement', lignes: [] }; // etat : chargement | ok | erreur
  let lecture = null;
  let donneesFiche = null;
  let modeEmploi = null;
  let modeEmploiDemande = false;
  let arretFacture = null;
  let nomPose = null;
  let ficheFournisseur = null;
  const donnees = () => {
    if (!donneesFiche) donneesFiche = creerDonneesAppli({ client: () => clientBase(), actions: () => actionsBase() });
    return donneesFiche;
  };

  /** Donne à l'onglet du haut le vrai nom du fournisseur (une seule fois par nom) ; une erreur de la coque ne gêne jamais l'écran. */
  function nommer(nom) {
    const n = typeof nom === 'string' ? nom.trim() : '';
    if (!n || n === nomPose || !poste?.nommer) return;
    try { poste.nommer(n); nomPose = n; } catch (e) { console.warn('Onglet fournisseur : titre non changé', e?.message); }
  }

  /** Lit les fournisseurs de la fiche. Ne lève jamais : l'état dit « erreur ». */
  function lireFiche() {
    if (lecture) return lecture;
    etat = { etat: 'chargement', lignes: etat.lignes };
    lecture = (async () => {
      try {
        const { etat: acces } = await verifierAcces(false);
        if (acces !== 'connecte') throw Object.assign(new Error('Accès à la base non prêt'), { code: acces });
        const lu = await donnees().lireFournisseurs();
        if (!vivant) return;
        etat = { etat: 'ok', lignes: fournisseursDuVolet(lu) };
      } catch (e) {
        if (!vivant) return;
        console.warn('Onglet fournisseur : lecture des fournisseurs impossible', e?.code ?? e?.message);
        etat = { etat: 'erreur', lignes: [] };
      } finally { lecture = null; }
    })();
    return lecture;
  }

  const arreter = () => {
    vivant = false;
    try { if (ficheFournisseur) ficheFournisseur.liberer(); } catch (e) { console.warn('Onglet fournisseur : libération de la fiche', e?.message); }
    try { arretFacture?.(); } catch (e) { console.warn('Onglet fournisseur : arrêt de la facture', e?.message); }
    arretFacture = null;
  };

  // ---------------------------------------------------------------- sous-onglet d'une facture : la facture a TOUTE la page
  if (factureId) {
    // « Fermer la facture » n'existe plus en bouton : la croix du sous-onglet fait la même chose (ramène à la fiche, ou à la facture voisine).
    arretFacture = rendreExaminer(conteneur, String(factureId), {
      sansRetour: true,
      surRendu: ({ etat: e, f }) => { if (e === 'ok' && f) { try { poste?.nommerSous?.(titreOngletFacture(f)); } catch (err) { console.warn('Onglet fournisseur : titre de la facture non changé', err?.message); } } },
    });
    // L'onglet du haut doit porter le vrai nom même quand l'adresse est ouverte directement sur la facture (signet) : une lecture des fiches, sans rien dessiner.
    if (!sansFiche) void lireFiche().then(() => { if (vivant) nommer(etat.lignes.find((l) => String(l.id) === id)?.nom); });
    return arreter;
  }

  // ---------------------------------------------------------------- sous-onglet « Fiche fournisseur »
  const corpsFiche = h('div', { class: 'onglet-fournisseur-fiche', dataset: { role: 'onglet-fournisseur-fiche' } });
  conteneur.replaceChildren(h('div', { class: 'page onglet-fournisseur', dataset: { role: 'onglet-fournisseur', module: 'achats' } }, corpsFiche));

  const blocEtat = (role, valeur, ...contenu) => h('div', { class: 'etat-vide carte-section', role, dataset: { etat: valeur } }, ...contenu);

  // Fournisseur sans fiche : le nom lu sur la facture, « Créer la fiche ». Fiche créée : l'onglet devient celui de la fiche (même place), l'étiquette disparaît.
  if (sansFiche) {
    const sansNom = id === SANS_NOM_LISIBLE;
    const nom = sansNom ? '' : id.trim();
    const creer = async () => {
      const r = await fenetreAgence({
        champsInitiaux: { nom_fournisseur: nom, siret: '', siren: '', nom_agence: '', ville: '' },
        executer: (champs) => donnees().creerFournisseur(champs),
      });
      if (!r?.ok || !vivant) return;
      const agenceId = r.resultat?.agence_id;
      let fiche = null;
      try {
        const lu = await donnees().lireFournisseurs();
        const lignes = fournisseursDuVolet(lu);
        fiche = lignes.find((l) => agenceId && l.agences.some((a) => a.id === agenceId)) ?? lignes.find((l) => nom && normaliserIdentifiant(l.nom) === normaliserIdentifiant(nom)) ?? null;
      } catch (e) { console.warn('Onglet fournisseur : fiche créée mais non retrouvée', e?.message); }
      if (!vivant) return;
      if (!fiche) { remplir(corpsFiche, blocEtat('status', 'fiche-creee', h('p', {}, TEXTE_FICHE_CREEE_SANS_ONGLET))); return; }
      const cible = posteDeFournisseur(fiche.id, fiche.nom);
      if (poste?.ouvrirOnglet) poste.ouvrirOnglet({ ...cible, remplacerParCelui: true });
      else naviguer(cible.adresse);
    };
    remplir(corpsFiche, h('section', { class: 'carte-section', dataset: { role: 'sans-fiche', etat: sansNom ? 'sans-nom' : 'nom-lu' } },
      h('p', { class: 'sans-fiche-nom' }, h('b', {}, sansNom ? TITRE_SANS_NOM_LISIBLE : nom), ' ', sansNom ? null : h('span', { class: 'poste-etiquette' }, 'fiche à créer')),
      h('p', { class: 'aide' }, sansNom ? [TEXTE_SANS_FICHE_INCONNU, ' Nom lu sur la facture : ', ouManque(null, BULLE_NOM_ILLISIBLE, 'Nom lu sur la facture')] : TEXTE_SANS_FICHE),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'creer-fiche' }, onclick: () => { void creer(); } }, 'Créer la fiche')));
    return arreter;
  }

  ficheFournisseur = creerFicheFournisseur({
    donnees, // la fiche appelle `donnees()` elle-même
    rechargerFournisseurs: async () => { if (lecture) await lecture; return lireFiche(); }, // après une écriture : toujours une lecture NEUVE
    dessiner: () => dessinerFiche(),
    surEcriture: () => {},
    vivant: () => vivant,
    lireModeEmploi: () => modeEmploi,
    racine: () => corpsFiche,
  });

  /** Le mode d'emploi de la base, lu une fois, après le premier dessin (une fiche en cours de modification n'est pas redessinée). */
  async function lireModeEmploiFiche() {
    if (modeEmploiDemande || !vivant) return;
    modeEmploiDemande = true;
    try {
      const mode = await donnees().lireModeEmploi?.();
      if (!vivant || !mode) return;
      modeEmploi = mode;
      if (!corpsFiche.querySelector('[data-role="fiche"][data-mode="modification"]')) dessinerFiche();
    } catch (e) { console.warn('Onglet fournisseur : mode d’emploi illisible', e?.message); }
  }

  function dessinerFiche() {
    if (!vivant) return;
    const fo = etat.lignes.find((l) => String(l.id) === id);
    if (fo) {
      remplir(corpsFiche, ...ficheFournisseur.elements(fo));
      nommer(fo.nom);
      void lireModeEmploiFiche();
    } else if (etat.etat === 'chargement') {
      remplir(corpsFiche, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT)));
    } else if (etat.etat === 'erreur') {
      remplir(corpsFiche, blocEtat('alert', 'erreur', h('p', { class: 'mon-espace-erreur' }, TEXTE_FICHE_ILLISIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-fiche' }, onclick: () => { void lireFiche().then(dessinerFiche); dessinerFiche(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
    } else {
      remplir(corpsFiche, blocEtat('status', 'vide', h('p', {}, TEXTE_FICHE_INTROUVABLE)));
    }
  }

  dessinerFiche();
  void lireFiche().then(dessinerFiche);
  return arreter;
}
