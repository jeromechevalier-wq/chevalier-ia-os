// L'onglet d'un fournisseur (spec vues-listes-onglets, PR P6, dessins 10 et 11) : la fiche du fournisseur EN PLEINE LARGEUR en haut, et dessous, quand l'adresse en nomme une, la facture
// ouverte (la page Examiner, montée telle quelle dans un sous-conteneur). Adresses : achatsfactures/fournisseur/<id> et achatsfactures/fournisseur/<id>/<facture>.
// La fiche est LA fiche commune des Achats (achatscommun/fiche-fournisseur.js) : on ne copie rien d'achatsfournisseurs ; les deux textes d'erreur sont recopiés ici (aucun module Achats
// n'en importe un autre). Aucune lecture ni écriture nouvelle : les lectures de la fiche et de la facture sont celles qui existent, rien n'est gardé dans le navigateur.
// Le poste (l'onglet de travail) vient de la coque : `poste.nommer(nom)` donne à l'onglet le vrai nom du fournisseur dès que la fiche est lue.
import { h, icone, remplir } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { creerFicheFournisseur } from '../achatscommun/fiche-fournisseur.js';
import { fournisseursDuVolet } from '../achatscommun/fiche-fournisseur-logique.js';
import { TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { creerDonneesAppli } from './donnees-appli.js';
import { rendreExaminer } from './examiner.js';
import { adresseFournisseur, titreFactureDansOnglet } from './onglets-liens.js';

export const TEXTE_FICHE_ILLISIBLE = 'Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.';
export const TEXTE_FICHE_INTROUVABLE = 'Cette fiche est introuvable : elle a peut-être été retirée.';

/**
 * Monte l'onglet dans `conteneur`. `fournisseurId` : l'identifiant lu dans l'adresse (déjà décodé par le routeur) ; `factureId` : la facture ouverte dessous, ou null ;
 * `poste` : le contexte de l'onglet donné par la coque (ou null : l'écran marche sans, le titre reste celui de l'adresse). Renvoie la fonction d'arrêt (fiche ET facture).
 */
export function rendreOngletFournisseur(conteneur, { fournisseurId, factureId = null, poste = null } = {}) {
  const id = String(fournisseurId);
  let vivant = true;
  let etat = { etat: 'chargement', lignes: [] }; // etat : chargement | ok | erreur
  let lecture = null;
  let donneesFiche = null;
  let modeEmploi = null;
  let modeEmploiDemande = false;
  let arretFacture = null;
  let nomPose = null;
  const donnees = () => {
    if (!donneesFiche) donneesFiche = creerDonneesAppli({ client: () => clientBase(), actions: () => actionsBase() });
    return donneesFiche;
  };

  const corpsFiche = h('div', { class: 'onglet-fournisseur-fiche', dataset: { role: 'onglet-fournisseur-fiche' } });
  const zoneFacture = h('div', { class: 'onglet-fournisseur-facture', dataset: { role: 'onglet-fournisseur-facture' }, hidden: !factureId });
  conteneur.replaceChildren(h('div', { class: 'page onglet-fournisseur', dataset: { role: 'onglet-fournisseur', module: 'achats' } }, corpsFiche, zoneFacture));

  const ficheFournisseur = creerFicheFournisseur({
    donnees, // la fiche appelle `donnees()` elle-même
    rechargerFournisseurs: async () => { if (lecture) await lecture; return lireFiche(); }, // après une écriture : toujours une lecture NEUVE
    dessiner: () => dessinerFiche(),
    surEcriture: () => {},
    vivant: () => vivant,
    lireModeEmploi: () => modeEmploi,
    racine: () => corpsFiche,
  });

  /** Donne à l'onglet le vrai nom du fournisseur (une seule fois par nom) ; une erreur de la coque ne gêne jamais l'écran. */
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

  const blocEtat = (role, valeur, ...contenu) => h('div', { class: 'etat-vide carte-section', role, dataset: { etat: valeur } }, ...contenu);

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

  // Dessous : la facture, par la page Examiner telle quelle (sans flèche de retour ni « N sur M » : ils mèneraient hors de l'onglet). « Fermer la facture » garde l'onglet.
  function montrerFacture() {
    if (!factureId) return;
    const fermer = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'fermer-facture' }, onclick: () => naviguer(adresseFournisseur(id)) }, icone('x', { taille: 16 }), 'Fermer la facture');
    arretFacture = rendreExaminer(zoneFacture, String(factureId), {
      sansRetour: true,
      actionsTete: [fermer],
      titreTete: (f) => titreFactureDansOnglet(f),
    });
  }

  dessinerFiche();
  montrerFacture();
  void lireFiche().then(dessinerFiche);

  return () => {
    vivant = false;
    try { ficheFournisseur.liberer(); } catch (e) { console.warn('Onglet fournisseur : libération de la fiche', e?.message); }
    try { arretFacture?.(); } catch (e) { console.warn('Onglet fournisseur : arrêt de la facture', e?.message); }
    arretFacture = null;
  };
}
