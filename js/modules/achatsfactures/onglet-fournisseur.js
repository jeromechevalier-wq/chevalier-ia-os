// L'onglet d'un fournisseur, à DEUX NIVEAUX (gabarit « onglets à deux niveaux », dessin validé le 05/12/2026, modèle Salesforce) : l'onglet du haut est le fournisseur (la chose
// parente), la rangée de sous-onglets dessous (dessinée par la coque, js/os/barre-sous-postes.js) a « Fiche fournisseur » en premier, puis une facture par sous-onglet. Cet écran ne dessine
// qu'UN sous-onglet à la fois, celui que dit l'adresse :
//  - achatsfactures/fournisseur/<id>                 : la fiche du fournisseur EN PLEINE LARGEUR (fiche + « À négocier » + « Payé en trop » + « Factures de ce fournisseur »), seule ;
//  - achatsfactures/fournisseur/<id>/<facture>       : la facture, qui occupe TOUTE la page (la page Examiner montée telle quelle) ;
//  - achatsfactures/fournisseur-sans-fiche/<nom>[/<facture>] : même chose pour une facture dont le fournisseur n'a pas de fiche (nom lu sur la facture, ou « _inconnu ») : le sous-onglet
//    « Fiche fournisseur » dit « pas de fiche pour l'instant » et propose « Créer la fiche » (la même fenêtre et la même action `creer_agence` que la page Examiner : aucune porte nouvelle).
// La fiche est LA fiche commune des Achats (achatscommun/fiche-fournisseur.js) : on ne copie rien d'achatsfournisseurs ; les deux textes d'erreur sont recopiés ici (aucun module Achats
// n'en importe un autre). Aucune lecture ni écriture nouvelle : les lectures de la fiche et de la facture sont celles qui existent, rien n'est gardé dans le navigateur.
// Le poste (l'onglet de travail) vient de la coque : `poste.nommer(nom)` donne à l'onglet du haut le vrai nom du fournisseur, `poste.nommerSous(titre)` à la facture son titre de sous-onglet.
import { h, icone, remplir } from '../../os/ui.js';
import { garderDefilement } from '../../os/hauteur-retenue.js';
import { naviguer } from '../../os/router.js';
import { normaliserIdentifiant } from '../../os/postes.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { creerFicheFournisseur } from '../achatscommun/fiche-fournisseur.js';
import { fournisseursDuVolet } from '../achatscommun/fiche-fournisseur-logique.js';
import { TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { creerDonneesAppli } from './donnees-appli.js';
import { monterFactureSous } from './onglet-facture-sous.js';
import { fenetreAgence } from './fenetres.js';
import { noterFicheCreee, SANS_NOM_LISIBLE, TITRE_SANS_NOM_LISIBLE } from './onglets-liens.js';
import { posteDeFournisseur, adresseFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { creerDonneesExaminer } from './donnees-examiner.js';
import { champsAgenceDepuis } from './agences.js';

export const TEXTE_FICHE_ILLISIBLE = 'Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.';
export const TEXTE_FICHE_INTROUVABLE = 'Cette fiche est introuvable : elle a peut-être été retirée.';
export const TEXTE_SANS_FICHE = 'Nom lu sur la facture, pas de fiche pour l’instant.';
export const TEXTE_SANS_FICHE_INCONNU = 'Pas de fiche.';
export const BULLE_NOM_ILLISIBLE = 'Aucun nom de fournisseur n’a pu être lu sur la facture : crée la fiche pour le saisir.';
export const CONSIGNE_CREER_AVEC_SIREN = 'La fiche du fournisseur et son agence seront créées. Les factures de ce fournisseur la retrouveront grâce au SIREN lu sur la facture.';
export const CONSIGNE_CREER_SANS_SIREN = 'La fiche du fournisseur et son agence seront créées. Aucun SIREN n’a été lu sur la facture : elle reste à rattacher à cette fiche, depuis sa page.';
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

  /** Le titre de l'onglet est-il encore provisoire (« Fournisseur ») ? Alors seulement on relit les fiches pour lui donner son vrai nom. */
  function etatTitreProvisoire() {
    try { const t = typeof poste?.titre === 'string' ? poste.titre : null; return t === null || t === 'Fournisseur'; } catch { return true; }
  }

  /** La fiche qui vient d'être créée (retrouvée par son agence, sinon par son nom), ou null. Ne lève jamais. */
  async function retrouverFiche(agenceId, nom) {
    try {
      const lignes = fournisseursDuVolet(await donnees().lireFournisseurs());
      return lignes.find((l) => agenceId && l.agences.some((a) => a.id === agenceId)) ?? lignes.find((l) => nom && normaliserIdentifiant(l.nom) === normaliserIdentifiant(nom)) ?? null;
    } catch (e) { console.warn('Onglet fournisseur : fiche créée mais non retrouvée', e?.message); return null; }
  }

  /** Fiche créée : l'onglet du nom lu cède sa place, à la même place, à l'onglet de la fiche ; ses factures ouvertes sont reprises. `factureId` : la facture qui reste affichée (sinon la fiche). Rend false si la fiche n'a pas été retrouvée. */
  async function basculerVersFiche(agenceId, factureId = null) {
    const nomLu = id === SANS_NOM_LISIBLE ? '' : id.trim();
    const fiche = await retrouverFiche(agenceId, nomLu);
    if (!fiche) return false;
    noterFicheCreee(nomLu, fiche); // rouvrir une facture de ce nom retrouve l'onglet de la fiche, pas un onglet provisoire
    const cible = { ...posteDeFournisseur(fiche.id, fiche.nom), adresse: adresseFournisseur(fiche.id, factureId) };
    if (poste?.ouvrirOnglet) poste.ouvrirOnglet({ ...cible, remplacerParCelui: true });
    else naviguer(cible.adresse);
    return true;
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
    // Le code du sous-onglet d'une facture est PARTAGÉ avec l'onglet du chantier (onglet-facture-sous.js).
    arretFacture = monterFactureSous(conteneur, {
      factureId, poste,
      // Fiche créée par la page Examiner dans l'onglet d'un nom lu : l'onglet du haut devient celui de la fiche (plus d'étiquette, plus de bouton), cette facture reste ouverte.
      surAgenceCreee: sansFiche ? ({ agenceId }) => { void basculerVersFiche(agenceId, String(factureId)); } : null,
    });
    // L'onglet du haut doit porter le vrai nom même quand l'adresse est ouverte directement sur la facture (signet) : une lecture des fiches, sans rien dessiner.
    if (!sansFiche && etatTitreProvisoire()) void lireFiche().then(() => { if (vivant) nommer(etat.lignes.find((l) => String(l.id) === id)?.nom); }); // pas de relecture si l'onglet porte déjà son vrai nom
    return arreter;
  }

  // ---------------------------------------------------------------- sous-onglet « Fiche fournisseur »
  const corpsFiche = h('div', { class: 'onglet-fournisseur-fiche', dataset: { role: 'onglet-fournisseur-fiche' } });
  conteneur.replaceChildren(h('div', { class: 'page onglet-fournisseur', dataset: { role: 'onglet-fournisseur', module: 'achats' } }, corpsFiche));

  const blocEtat = (role, valeur, ...contenu) => h('div', { class: 'etat-vide carte-section', role, dataset: { etat: valeur } }, ...contenu);

  // Fournisseur sans fiche : le nom lu sur la facture, « Créer la fiche » (petit bouton jaune, à droite du nom : dessin validé le 05/12/2026). Fiche créée : l'onglet devient celui de la fiche
  // (même place, étiquette partie), ses factures ouvertes sont reprises. Pas de menu « Plus » : il n'y a pas d'autre action pour l'instant.
  if (sansFiche) {
    const sansNom = id === SANS_NOM_LISIBLE;
    const nom = sansNom ? '' : id.trim();
    let creation = false; // un double clic pendant la lecture de la facture n'ouvre qu'une fenêtre
    const creer = async () => {
      if (creation) return;
      creation = true;
      try { await creerLaFiche(); } finally { creation = false; }
    };
    const creerLaFiche = async () => {
      // Ce que la lecture a vu sur la facture d'où l'on vient (la 1re ouverte dans cet onglet) : nom, SIRET, SIREN, ville ; sans lecture, seulement le nom lu.
      let champs = { nom_fournisseur: nom, siret: '', siren: '', nom_agence: '', ville: '' };
      const origine = (poste?.sousOuverts?.() ?? []).find((s) => typeof s.cle === 'string' && s.cle.startsWith('facture:'));
      if (origine) {
        try {
          const f = await creerDonneesExaminer({ client: () => clientBase(), actions: () => actionsBase() }).lireFacture(origine.cle.slice('facture:'.length));
          if (f) { const lu = champsAgenceDepuis(f.extraction); champs = { ...lu, nom_fournisseur: lu.nom_fournisseur || nom }; }
        } catch (e) { console.warn('Onglet fournisseur : facture d’origine non lue', e?.message); }
      }
      if (!vivant) return;
      const r = await fenetreAgence({
        champsInitiaux: champs,
        consigne: champs.siren || champs.siret ? CONSIGNE_CREER_AVEC_SIREN : CONSIGNE_CREER_SANS_SIREN,
        executer: (saisis) => donnees().creerFournisseur(saisis),
      });
      if (!r?.ok || !vivant) return;
      const ok = await basculerVersFiche(r.resultat?.agence_id, null);
      if (!ok && vivant) remplir(corpsFiche, blocEtat('status', 'fiche-creee', h('p', {}, TEXTE_FICHE_CREEE_SANS_ONGLET)));
    };
    remplir(corpsFiche, h('section', { class: 'carte-section sans-fiche', dataset: { role: 'sans-fiche', etat: sansNom ? 'sans-nom' : 'nom-lu' } },
      h('div', { class: 'sans-fiche-tete' },
        h('div', { class: 'sans-fiche-titre' },
          h('span', { class: 'sans-fiche-legende' }, 'Fournisseur'),
          h('p', { class: 'sans-fiche-nom' }, h('b', {}, sansNom ? TITRE_SANS_NOM_LISIBLE : nom), ' ', sansNom ? null : h('span', { class: 'poste-etiquette' }, 'fiche à créer'))),
        // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
        h('div', { class: 'sans-fiche-actions' }, h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', dataset: { action: 'creer-fiche' }, onclick: () => creer() }, 'Créer la fiche'))),
      h('p', { class: 'aide' }, sansNom ? [TEXTE_SANS_FICHE_INCONNU, ' Nom lu sur la facture : ', ouManque(null, BULLE_NOM_ILLISIBLE, 'Nom lu sur la facture')] : TEXTE_SANS_FICHE)));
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
    // Une ligne du bloc « Factures de ce fournisseur » : la facture s'ouvre en sous-onglet, à côté de « Fiche fournisseur ».
    ouvrirFacture: (fo, f) => {
      const cible = { ...posteDeFournisseur(fo.id, fo.nom), adresse: adresseFournisseur(fo.id, f.id) };
      if (poste?.ouvrirOnglet) poste.ouvrirOnglet(cible); else naviguer(cible.adresse);
    },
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
      garderDefilement(corpsFiche, () => remplir(corpsFiche, ...ficheFournisseur.elements(fo)));
      nommer(fo.nom);
      void lireModeEmploiFiche();
    } else if (etat.etat === 'chargement') {
      remplir(corpsFiche, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT)));
    } else if (etat.etat === 'erreur') {
      remplir(corpsFiche, blocEtat('alert', 'erreur', h('p', { class: 'mon-espace-erreur' }, TEXTE_FICHE_ILLISIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-fiche' }, onclick: () => { const lu = lireFiche().then(dessinerFiche); dessinerFiche(); return lu; } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
    } else {
      remplir(corpsFiche, blocEtat('status', 'vide', h('p', {}, TEXTE_FICHE_INTROUVABLE)));
    }
  }

  dessinerFiche();
  void lireFiche().then(dessinerFiche);
  return arreter;
}
