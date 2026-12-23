// Écran « Factures » du module Achats (25/11/2026, PR 8a) : titre + compteur, « Exporter », barre commune (recherche, Filtres, Kanban | Liste, tri),
// puis le Kanban (trois colonnes toujours présentes) ou le tableau. Chaque carte ou ligne porte la pastille des contrôles automatiques et un menu « … » (Examiner).
// « Examiner » (la page d'une facture, le lecteur de PDF : examiner.js, PR 8b) s'ouvre par un clic sur la carte ou la ligne, ou par le menu « … ».
// Pas de glisser-déposer : le statut d'une facture se décide sur la page Examiner. « + Facture » (bouton jaune de la barre) envoie un PDF par les actions métier (fenetres.js).
// LECTURES : seulement par le client de la base ; ÉCRITURES (marquer comme test, rejeter…) : seulement par les actions métier (n8n garde les règles) ; la liste est relue après chaque écriture.
// Les trois cas de l'écran : chargement, cas vide (aucune facture), cas d'erreur (lecture impossible, accès à renouveler, connexion non réglée), tous avec leur bouton.
// Vue table (A39, règles validées le 29/11/2026) : une fiche = une table ; chaque colonne se filtre selon son type dans la fenêtre « Filtres » (un groupe par colonne,
// dans l'ordre des colonnes ; types communs de js/os/filtres-colonnes.js) ; l'entonnoir de chaque en-tête ouvre la fenêtre sur le groupe de sa colonne (en couleur quand
// la colonne est filtrée) ; chaque colonne se trie ; la ligne ouvre la facture. Le Kanban et la Liste ont les mêmes filtres.
// A64 (30/11/2026, décision du titulaire) : les factures de TEST (vue v_factures_test, migration 036) : étiquette [TEST] orange, menu « Marquer comme test » / « Ce n'est plus un test »,
// filtre « Tests », 2e ligne des têtes de colonnes ; « + Facture » en mode test marque la nouvelle facture. Sans la vue (036 pas installée, Supabase) : ni menu ni filtre.
import { surFactureRemise } from './suite-factures.js';
import { h, icone, remplir, dialogue, confirmer, toast, ouvrirMenu, lirePreference, ecrirePreference, iconeInfo, valeurManquante } from '../../os/ui.js';
import { ouManque, badgeAvecBulle } from '../achatscommun/donnee-manquante.js';
import { lien, naviguer, remplacerAdresse, segments } from '../../os/router.js';
import { annoncerCompteur } from '../../os/badges.js';
import { CLE_COMPTEUR_FACTURES, ROUTE_LISTE, criteresDuFiltre, filtreEncorePose, nombreAExaminer } from './compteur-menu.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { memoireFactures } from './memoire.js';
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { enteteListe, barreListe, basculeVues, boutonVue, phraseListe } from '../crm/barre-liste.js';
import { texteAcces } from '../achatscommun/etat.js';
import { creerDonnees, originesDeLaListe } from './donnees.js';
import {
  VUES_FACTURES, appliquerVue, vueParId, vueLisible, adresseDeVue, phraseFactures, BULLES_CASES, MOT_CONTROLES_INCONNUS, bulleChantier, bulleDecision, BULLE_VUE_ILLISIBLE, MOTS_EFFACER,
} from './vues.js';
import { etatApresChangementDeVue, etatValide, filtresAjoutesVides } from './etat-vues.js';
import { requeteDeEtat } from './adresse-etat.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { estIdDeVuePerso } from '../achatscommun/preferences-listes.js';
import { PILE_FACTURES_ACTIVE } from './logique-appli.js';
import { MOTS_ETAPE } from './affectation-mots.js';
import { estRejetee, dateDecision, textePourcent, CHOIX_FILTRE_AVANCEMENT, CHOIX_FILTRE_CONTROLES, CRITERES_TRI, CRITERES_VIDES, LIBELLE_STATUT, MOT_REJETEE, COLONNES_AVANCEMENT_FILTRE, SANS_CHANTIER, SANS_FOURNISSEUR, STATUTS, VUES, colonneFiltree, criteresActifs, dateFr, dateHeureFr, dateJourFichier, eurosFacture, filtrer, lireTri, lireVue, nomChantier, nomFournisseurAffiche, nomAConfirmer, titreNomFournisseur, nomFiltreFournisseur, nombreFiltres, pastillesCarte, pastillesFiltres, regrouper, retirerCritere, texteCompteur, texteTete, texteTri, totauxAvecTests, texteTeteTests, OPTIONS_FILTRE_TESTS, proposerFiltreTests, trier, triApresClicColonne, valeursDeFiltre, DUREE_ANNULATION, DUREE_MESSAGE, MESSAGE_ANALYSES_NON_LUES, MESSAGE_PEUT_ETRE_ANCIENNE, MESSAGE_LISTE_INCOMPLETE, MESSAGE_REMIS, MESSAGE_ERREUR_PAR_DEFAUT, BULLES_FACTURE, lecturePasFinie, texteBandeauLimite } from './logique.js';
import { fenetreAjout } from './fenetres.js';
import { MESSAGE_DEJA_CONNUE } from './upload.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { groupeContient, groupeIntervalle, groupeOuiNon, amenerGroupe, entonnoirColonne } from '../../os/filtres-colonnes.js';
import { noterFavori } from '../achatscommun/favoris-partages.js';
import { creerMagasinFavoris, favorisDeListe, clesParNom, cleEntreprise, ordonnerAvecFavoris, GENRE_CHANTIER, GENRE_ENTREPRISE } from './favoris.js';
import { facturesCsv, nomFichierExport, TEXTE_RIEN_A_EXPORTER } from './export-csv.js';
import { calculerPastilles, lignesContenuDeLaListe, PASTILLE_INCONNUE } from './pastilles.js';
import { agenceRetenue } from './agences.js';
import { indexerIbansReconnus, indexerPointsAcquittes, reconnusValables, texteAcquittes } from './controles.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { ETATS_FACTURE, MOTS_LISTE_SANS_VALIDATION, TEXTES_SANS_VALIDATION, bulleRejetee, lireInterrupteur } from '../achatscommun/sans-validation.js';
import { pastilleSansValidation, phraseControlesDAbordListe } from './liste-sans-validation.js';
import { modeTestAllume } from '../../os/mode-test.js';
import { chargerIdentiteEspace } from '../achatscommun/identite-espace.js';
import { boutonEtoile, selecteurTri, boutonFiltres, etatVide, etatErreur, chargement, telechargerTexte, pastilleControles, etiquetteAvoir } from './composants.js';

/** Facture venue du Courrier pas encore lue : la bulle des cases vides dit « Lecture en cours » (ou « Pas lue »), pas « Non lu sur la facture ». */
const bulleNonLue = (f) => lecturePasFinie(f)?.bulle ?? BULLES_FACTURE.nonLu;
/** Le badge « Lecture en cours » / « Pas lue » avec son ⓘ ; rien pour une facture lue ou arrivée par un autre chemin. */
const badgeLecture = (f) => { const l = lecturePasFinie(f); return l ? badgeAvecBulle(l.libelle, l.bulle, { role: 'lecture-differee', classe: l.etat === 'pas_lue' ? 'lecture-pas-lue' : 'lecture-en-cours' }) : null; };

export const TITRE = 'Factures';
export const AIDE = 'Les factures de l’espace, lues dans la base.';
const MESSAGE_LECTURE = 'Impossible de charger les factures. Vérifie ta connexion, puis réessaie.';
const MESSAGE_VIDE = 'Aucune facture pour l’instant. Elles arrivent par e-mail.';
// A64 : les factures de test (mots validés le 30/11/2026).
export const PHRASE_TEST_PAR_FOURNISSEUR = 'Facture d’un fournisseur de test : ce fournisseur se règle dans Réglages › Mes tests (administrateur seulement).'; // 20/12/2026 : la case a quitté la fiche du fournisseur
export const TEXTE_CONFIRMER_TEST = 'Cette facture ne comptera plus dans les chiffres : tableau de bord, prix des articles, budget du chantier.';
export const TEXTE_CONFIRMER_PLUS_TEST = 'Cette facture comptera de nouveau dans les chiffres : tableau de bord, prix des articles, budget du chantier.';
export const MESSAGE_AJOUT_A_LIRE = 'Facture ajoutée : elle est dans « À valider », sa lecture arrive dans quelques minutes';
export const MESSAGE_AJOUT_TEST = 'Facture de test ajoutée : elle est dans « À valider »';
export const MESSAGE_AJOUT_TEST_IMPOSSIBLE = 'Facture ajoutée, mais pas marquée test : cette base ne sait pas encore le faire.';
export const MESSAGE_LECTURE_A_COMPLETER = 'La lecture automatique est à compléter.';
export const MESSAGE_AJOUT_TEST_A_COMPLETER = 'Facture de test ajoutée : la lecture automatique est à compléter';
const ICONES_ETAT = { 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };
const CLASSE_STATUT = { a_valider: 'badge-attention', acceptee: 'badge-succes', refusee: 'badge-retard' };
const CLASSE_TON = { attention: 'badge-attention', retard: 'badge-retard', neutre: '' };
const BULLE_POURQUOI_AUCUNE = 'Aucune alerte.';
const BULLE_POURQUOI_DECIDEE = 'Facture déjà décidée : plus de contrôle.';
const BULLE_POURQUOI_NON_FAITS = 'Contrôles non faits dans la liste : ouvre la facture.';
const COLONNES = [
  { id: 'fournisseur', libelle: 'Fournisseur' }, { id: 'numero', libelle: 'N°' }, { id: 'date', libelle: 'Date' }, { id: 'chantier', libelle: 'Chantier' },
  { id: 'montant', libelle: 'Montant TTC', classe: 'col-montant' }, { id: 'statut', libelle: 'Statut' }, { id: 'decision', libelle: 'Décidée le/par' },
  { id: 'controles', libelle: 'Contrôles', classe: 'col-pastille' },
  { id: 'pourquoi', libelle: 'Détail des contrôles', classe: 'col-pourquoi', surDemande: true, sansTri: true }, // masquée par défaut (bouton « Colonnes ») : la raison de chaque alerte, lue dans les pastilles déjà calculées
];

// Liste des factures (20/12/2026, page à vues) : la colonne « Statut » a disparu ; après « Montant TTC », les trois colonnes d'avancement (ordre et mots des étapes de la fiche) ;
// « Décidée le/par » est cachée par défaut (bouton « Colonnes »). L'ancienne page (en sommeil) garde COLONNES.
const COLONNES_VUES = [
  { id: 'fournisseur', libelle: 'Fournisseur' }, { id: 'numero', libelle: 'N°' }, { id: 'date', libelle: 'Date' }, { id: 'chantier', libelle: 'Chantier' },
  { id: 'montant', libelle: 'Montant TTC', classe: 'col-montant' },
  ...COLONNES_AVANCEMENT_FILTRE.map((c) => ({ id: c.id, libelle: c.libelle, classe: 'col-avancement' })),
  { id: 'decision', libelle: 'Décidée le/par', surDemande: true },
  { id: 'controles', libelle: 'Contrôles', classe: 'col-pastille' },
  { id: 'pourquoi', libelle: 'Détail des contrôles', classe: 'col-pourquoi', surDemande: true, sansTri: true },
];
export const BULLE_AVANCEMENT_NON_LU = 'Avancement pas encore calculé pour cette facture : ouvre-la pour le voir.';
export const BULLE_AVANCEMENT_ABSENT = 'Avancement pas encore disponible sur cette base : ouvre la facture pour le voir.';
export const BULLE_AVANCEMENT_PANNE = 'Avancement indisponible pour l\u2019instant';
const BULLES_AVANCEMENT = { bons: MOTS_ETAPE.bulleBons, sans_montant: MOTS_ETAPE.bulleSansMontant, sans_ligne: MOTS_ETAPE.bulleSansLigneCategories, non_lu: BULLE_AVANCEMENT_NON_LU, panne: BULLE_AVANCEMENT_PANNE };

/** Montre l'état de l'accès quand il n'est pas bon (connexion non réglée, badge à renouveler, réglages illisibles), avec le bouton qui convient. */
export function dessinerEtatAcces(zone, etat, relancer) {
  const alerte = etat !== 'non-regle';
  const bouton = (libelle, forcer) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
    h('p', { class: alerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES_ETAT[etat] ?? 'triangle-alert', { taille: 18 })), h('span', { dataset: { role: 'achats-etat-texte' } }, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer', false) : null));
}

/**
 * Fenêtre « Filtres » (vue table, A39) : un groupe par colonne, dans l'ordre des colonnes du tableau. Fournisseur et Chantier : valeurs (plusieurs possibles, favoris en haut
 * avec leur étoile) ; N° : contient ; Date : du … au … ; Montant TTC : de … à … ; Statut : valeurs ; Décidée le : du … au … ; Contrôles : Tous / Oui / Non.
 * `groupe` : colonne sur laquelle ouvrir la fenêtre (clic sur l'entonnoir de son en-tête). La recherche garde son propre champ.
 * Renvoie les nouveaux critères, ou null si on ferme sans choisir. Les étoiles se mettent à jour pendant que la fenêtre est ouverte (le magasin des favoris prévient).
 */
async function fenetreFiltres(criteres, valeurs, listes, magasin, groupe = null, proposerTests = false, avecAvancement = false, allume = false) {
  const mots = allume ? { etat: TEXTES_SANS_VALIDATION.etat, noms: ETATS_FACTURE, le: TEXTES_SANS_VALIDATION.passesLe, malgre: TEXTES_SANS_VALIDATION.malgreAlerte } : { etat: 'Statut', noms: LIBELLE_STATUT, le: 'Décidée le', malgre: 'Acceptée malgré une alerte' };
  let brouillon = { ...CRITERES_VIDES, ...criteres, fournisseurs: [...criteres.fournisseurs], chantiers: [...criteres.chantiers], statuts: [...(criteres.statuts ?? [])] };
  const erreurFavori = h('p', { class: 'erreur favori-erreur', role: 'alert', hidden: true });
  // Règle du 29/11/2026 (A38) : aucune boîte qui défile dans la fenêtre. 3 valeurs ou moins : cases en ligne ; plus de 3 : liste déroulante à cases avec « Rechercher » (js/os/liste-a-cases.js).
  // Dans les deux cas, les favoris d'abord (avec leur étoile), puis les autres ; un trait fin les sépare dans la liste déroulante.
  const groupeFavoris = (colonne, cle, titre, toutes, favori, genre) => {
    const ordre = () => ordonnerAvecFavoris(toutes, (v) => favori.peut(v) && favori.est(v));
    const etoile = (v) => (favori.peut(v) ? boutonEtoile({ favori: favori.est(v), libelle: v, surBascule: () => favori.basculer(v) }) : null);
    const changer = (valeurs) => { brouillon = { ...brouillon, [cle]: valeurs }; };
    let dessiner = () => {};
    let corps;
    if (toutes.length === 0) {
      corps = h('span', { class: 'aide' }, 'Aucun pour l’instant.');
    } else if (enListeDeroulante(toutes.length)) {
      const options = () => {
        const { favoris, autres } = ordre();
        const enOption = (v) => ({ valeur: v, libelle: v });
        return [...favoris.map(enOption), ...(favoris.length && autres.length ? [{ separateur: true }] : []), ...autres.map(enOption)];
      };
      const liste = listeACases({ libelle: titre, cle, options: options(), choisis: brouillon[cle], surChange: changer,
        ligne: (o, label) => h('div', { class: 'ligne-favori', dataset: { valeur: o.valeur } }, label, etoile(o.valeur)) });
      corps = liste.element;
      dessiner = () => liste.redessiner(options());
    } else {
      corps = h('div', { class: 'cases cases-favoris' });
      dessiner = () => {
        const { favoris, autres } = ordre();
        remplir(corps, [...favoris, ...autres].map((v) => h('div', { class: 'ligne-favori', dataset: { valeur: v } },
          h('label', { class: 'case' },
            h('input', { type: 'checkbox', checked: brouillon[cle].includes(v), dataset: { cle, valeur: v }, onchange: (e) => changer(e.target.checked ? [...brouillon[cle], v] : brouillon[cle].filter((x) => x !== v)) }), v),
          etoile(v))));
      };
      dessiner();
    }
    return { element: h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { genre, filtre: cle, groupe: colonne, type: 'valeurs' } }, h('legend', { class: 'etiquette' }, titre), corps), dessiner };
  };
  const fournisseurs = groupeFavoris('fournisseur', 'fournisseurs', 'Fournisseur', valeurs.fournisseurs, listes.fournisseur, GENRE_ENTREPRISE);
  const chantiers = groupeFavoris('chantier', 'chantiers', 'Chantier', valeurs.chantiers, listes.chantier, GENRE_CHANTIER);
  // Statut : trois valeurs (3 au plus) : cases en ligne.
  const statuts = h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { filtre: 'statuts', groupe: 'statut', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, mots.etat),
    h('div', { class: 'cases' }, STATUTS.map((st) => h('label', { class: 'case' },
      h('input', { type: 'checkbox', checked: brouillon.statuts.includes(st.id), dataset: { cle: 'statuts', valeur: st.id },
        onchange: (e) => { brouillon = { ...brouillon, statuts: e.target.checked ? [...brouillon.statuts, st.id] : brouillon.statuts.filter((x) => x !== st.id) }; } }),
      mots.noms[st.id]))));
  const champ = (cle) => (v) => { brouillon = { ...brouillon, [cle]: v }; };
  const corps = h('div', { class: 'pile filtres-corps' },
    fournisseurs.element,
    groupeContient({ cle: 'numero', libelle: 'N°', valeur: brouillon.numero, surChange: champ('numero') }),
    groupeIntervalle({ type: 'date', cle: 'date', libelle: 'Date', de: brouillon.du, a: brouillon.au, cles: { de: 'du', a: 'au' }, surChange: ({ de, a }) => { brouillon = { ...brouillon, du: de, au: a }; } }),
    chantiers.element,
    erreurFavori,
    groupeIntervalle({ type: 'montant', cle: 'montant', libelle: 'Montant TTC', de: brouillon.montantDe, a: brouillon.montantA, cles: { de: 'montantDe', a: 'montantA' }, surChange: ({ de, a }) => { brouillon = { ...brouillon, montantDe: de, montantA: a }; } }),
    statuts,
    groupeIntervalle({ type: 'date', cle: 'decision', libelle: mots.le, de: brouillon.decideeDu, a: brouillon.decideeAu, cles: { de: 'decideeDu', a: 'decideeAu' }, surChange: ({ de, a }) => { brouillon = { ...brouillon, decideeDu: de, decideeAu: a }; } }),
    // Liste des factures (20/12/2026) : les trois colonnes d'avancement, puis « acceptée malgré une alerte » (l'ancienne vue fournie est devenue un filtre).
    // Seulement sur la page à vues (`avecAvancement`) : l'ancienne page, en sommeil, garde un groupe par colonne.
    ...(avecAvancement ? COLONNES_AVANCEMENT_FILTRE : []).map((c) => h('label', { class: 'bloc-champ', dataset: { groupe: c.id, filtre: c.cle } }, h('span', { class: 'etiquette' }, `${c.libelle} (avancement)`),
      h('select', { class: 'champ', dataset: { cle: c.cle }, onchange: (e) => { brouillon = { ...brouillon, [c.cle]: e.target.value }; } },
        CHOIX_FILTRE_AVANCEMENT.map(([v, texte]) => h('option', { value: v, selected: (brouillon[c.cle] || '') === v }, texte))))),
    avecAvancement ? groupeOuiNon({ cle: 'malgreAlerte', libelle: mots.malgre, valeur: brouillon.malgreAlerte, surChange: champ('malgreAlerte') }) : null,
    groupeOuiNon({ cle: 'controles', libelle: 'Contrôles', choix: CHOIX_FILTRE_CONTROLES, valeur: brouillon.controles, surChange: champ('controles') }), // Acquitter 2 (dessin page 15)
    // A64 : dernier groupe, « Tests » (mêmes mots que les fiches du mode test) ; absent quand la base ne connaît pas les factures de test.
    proposerTests ? h('label', { class: 'bloc-champ', dataset: { groupe: 'tests', filtre: 'tests' } }, h('span', { class: 'etiquette' }, 'Tests'),
      h('select', { class: 'champ', dataset: { cle: 'tests' }, onchange: (e) => { brouillon = { ...brouillon, tests: e.target.value === 'inclure' ? '' : e.target.value }; } },
        OPTIONS_FILTRE_TESTS.map((o) => h('option', { value: o.valeur, selected: (brouillon.tests || 'inclure') === o.valeur }, o.libelle)))) : null);
  const arreter = magasin.abonner(() => { fournisseurs.dessiner(); chantiers.dessiner(); const e = magasin.lireErreur(); erreurFavori.textContent = e?.message ?? ''; erreurFavori.hidden = !e; });
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  arreter();
  magasin.effacerErreur();
  if (r === 'effacer') return { ...CRITERES_VIDES, recherche: criteres.recherche };
  if (r === 'appliquer') return brouillon;
  return null;
}

/** L'adresse affichée par le navigateur (null hors navigateur : tests sans page). */
const adresseActuelle = () => (typeof location === 'undefined' ? null : location.hash);

/** Monte l'écran dans `conteneur`. Renvoie la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée). */
/** `filtre` (A21) : dernier segment de l'adresse (`a-examiner` = « Statut : À valider » déjà posé, ouvert depuis « Factures en cours » du menu).
 * `vues` (PR P2, page facture-dev ; P6 : la liste elle-même) : { vueId, etatDepart = null, surEtat = null, avis = null, aVues, ouvrirLigne = null } allume le mode « vues » : le titre est le bouton « Vue ▾ », la phrase remplace le compteur,
 * pas de Kanban ni de pastilles de filtres. `etatDepart` redessine l'écran à l'identique (objet d'état O1) ; `surEtat(etat)` reçoit l'état après chaque geste ; `avis` : une ligne d'avis ;
 * `aVues` : l'interrupteur de la page à vues (adresses canoniques, vues.js) ; `etatDansAdresse` (AM3) : l'état de la liste (tri, filtres, recherche) est écrit dans l'adresse ; `ouvrirLigne(f, { fichesLues })` : ce que fait l'ouverture d'une ligne. `vues = null` : l'écran d'avant. */
export function rendreEcran(conteneur, { filtre = null, vues = null, memoire = memoireFactures } = {}) {
  const dev = vues !== null;
  const depart = dev && vues.etatDepart && etatValide(vues.etatDepart) ? vues.etatDepart : null;
  let vivant = true;
  // PERF1 · P1 : le dernier état lu de la liste (mémoire du module), montré tout de suite au retour dans l'onglet ; la liste est relue en arrière-plan.
  const cleMemoire = () => cleInstantane(clientBase(), 'factures-liste');
  const instantane = memoire?.retrouver(cleMemoire()) ?? null;
  let luA = null;
  let relectureRatee = false; // la relecture d'arrière-plan a échoué : le dernier état reste, avec son heure
  let favorisLus = null;
  let etatAcces = 'chargement'; // chargement | connecte | non-regle | reconnexion | illisible
  let toutes = [];
  let complete = true;
  let analysesLues = true;
  let pastilles = {}; // identifiant de facture -> pastille de contrôles
  let allume = false; // « plus de validation » (PR B3) : l'interrupteur de l'espace est allumé ; faux = la liste d'avant, mot pour mot
  let essais = null; // A41 : fournisseurs de test ({ ids, sirens }) ou null (contrôle SIRET)
  let fichesLues = false; // P6 : les fiches fournisseurs ont été lues en entier (sinon un clic de ligne ne sait pas dans quel onglet ranger la facture)
  let testsLus = false; // A64 : la vue des factures de test (036) a été lue : menu « Marquer comme test » et filtre « Tests »
  let favorisDispo = false;
  let lecture = 'chargement'; // chargement | ok | erreur
  let messageLecture = '';
  let numeroLecture = 0; // chaque lecture prend un numéro ; une lecture plus récente rend la précédente caduque (sa réponse tardive est ignorée)
  let peutEtreAncienne = false; // une relecture silencieuse (après un geste) a échoué : la liste affichée peut ne pas être à jour
  let limiteLecture = null; // { limite, nombre } : la limite du jour des lectures par l'IA est atteinte et des factures attendent
  let occupe = false;
  let vueId = dev ? (depart?.vue ?? (vueParId(vues.vueId) ? vues.vueId : (VUES_FACTURES.find((v) => v.compteur) ?? VUES_FACTURES[0]).id)) : null;
  let criteres = dev ? { ...CRITERES_VIDES, ...(depart?.filtresAjoutes ?? {}), recherche: depart?.recherche ?? '' } : criteresDuFiltre(filtre, CRITERES_VIDES);
  let filtreAdresse = dev ? false : filtreEncorePose(criteres); // le filtre vient de l'adresse : quand il est éteint, l'adresse redevient celle de la liste sans filtre
  let vue = lireVue(lirePreference('vue.achatsfactures', ''));
  let tri = depart ? { ...depart.tri } : lireTri(lirePreference('tri.achatsfactures', ''));
  const donnees = () => creerDonnees({ client: clientBase(), actions: actionsBase() });
  // AM3 : l'état de la liste dans l'adresse. Écrit seulement quand la liste est prête (un lien reçu garde ses réglages si la base est en panne), sans entrée d'historique ;
  // la recherche attend 0,4 s après la dernière frappe (ou la sortie du champ, ou Entrée) ; rien n'est écrit par un écran quitté.
  const adr = dev && vues.etatDansAdresse === true;
  const DELAI_RECHERCHE = 400;
  let minuterieAdresse = null;
  let rechercheVue = criteres.recherche; // la recherche à la dernière synchronisation : un changement = une frappe (écriture différée)
  // L'adresse que CET écran tient (celle de son ouverture, puis celles qu'il écrit lui-même). Une autre adresse = quelqu'un d'autre a changé de page (lien tapé, menu,
  // retour arrière), même si l'événement « hashchange » n'est pas encore arrivé : la liste ne l'écrase jamais (22/12/2026, cause du test P6.9 instable : la lecture
  // de l'ancienne vue finissait entre le changement d'adresse et son événement, remettait son adresse, et la nouvelle vue ne s'affichait pas).
  let adresseTenue = adresseActuelle();
  const tenirAdresse = () => { adresseTenue = adresseActuelle(); };
  function ecrireAdresse() {
    if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; }
    if (!adr || !vivant || etatAcces !== 'connecte' || lecture !== 'ok') return;
    const s = segments(); // l'adresse actuelle est-elle encore celle de la liste ? (jamais d'écriture par-dessus une autre page)
    if (s[0] !== 'achatsfactures' || (s[1] !== 'liste' && s[1] !== 'dev')) return;
    if (adresseActuelle() !== adresseTenue) return; // jamais par-dessus une adresse arrivée d'ailleurs (autre vue de la même liste, lien reçu) : l'écran qui la suit va s'afficher
    remplacerAdresse(adresseDeVue(vueId, vues.aVues), { requete: requeteDeEtat(etatCourant()) });
    tenirAdresse();
  }
  /** Écrit tout de suite une écriture d'adresse en attente (avant d'ouvrir une facture, à la sortie du champ de recherche, à Entrée). */
  function purgerAdresse() { if (minuterieAdresse !== null) ecrireAdresse(); }
  function synchroniserAdresse() {
    if (!adr) return;
    if (criteres.recherche !== rechercheVue) {
      rechercheVue = criteres.recherche;
      if (minuterieAdresse !== null) clearTimeout(minuterieAdresse);
      minuterieAdresse = setTimeout(ecrireAdresse, DELAI_RECHERCHE);
    } else ecrireAdresse();
  }
  const favoris = creerMagasinFavoris(async (genre, cle) => noterFavori(genre, cle, await donnees().basculerFavori(genre, cle)));
  // PR P8 (page à vues seulement) : les colonnes choisies et les vues enregistrées de la personne (lecture facultative, la liste ne l'attend pas).
  // Le titre de « Décidée le/par » se lit au moment de dessiner : « Contrôles passés le » quand l'interrupteur est allumé (même identifiant : colonnes choisies et vues enregistrées restent valables).
  const motSelonInterrupteur = (x, mot) => ({ ...x, get libelle() { return allume ? mot : x.libelle; } });
  const colonnesVues = COLONNES_VUES.map((c) => (c.id === 'decision' ? motSelonInterrupteur(c, TEXTES_SANS_VALIDATION.passesLe) : c));
  const criteresTri = CRITERES_TRI.map((c) => (c.id === 'decision' ? motSelonInterrupteur(c, TEXTES_SANS_VALIDATION.passesLe) : c.id === 'statut' ? motSelonInterrupteur(c, TEXTES_SANS_VALIDATION.etat) : c));
  const prefs = dev ? creerPreferencesListe({ typeListe: 'facture', colonnes: colonnesVues, etatValide, nomsFournis: VUES_FACTURES.map((v) => v.nom), lireEtat: () => etatCourant(), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, vueFournie: () => vueParId(vueId), depart: instantane?.valeur?.prefs ?? null }) : null;

  const compteur = dev ? h('div', { class: 'zone-phrase', 'aria-live': 'polite' }) : h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const zoneTitre = dev ? h('div', { class: 'zone-titre-vue' }) : null;
  const avisVue = dev ? h('p', { class: 'aide', role: 'status', hidden: !vues.avis, dataset: { role: 'vue-avis' } }, vues.avis ?? '') : null;
  const alerteListe = h('p', { class: 'erreur', role: 'status', hidden: true, dataset: { role: 'factures-incomplete' } });
  const avis = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'factures-avis' } });
  const erreurAction = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'action' } });
  const zone = h('div', { class: 'zone-affaires', dataset: { role: 'factures-zone' } });
  const bascule = h('div', { class: 'zone-bascule' });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const filtres = boutonFiltres({ auClic: ouvrirFiltres });
  const choixTri = selecteurTri({ options: criteresTri, valeur: tri.critere, sens: tri.sens, surChangement: (t) => changerTri({ critere: t.critere, sens: t.sens }) });
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-factures' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  // « Valider à la suite » débranché le 30/11/2026 (un seul type d'affichage) : pour rebrancher, PILE_FACTURES_ACTIVE = true dans logique-appli.js.
  const boutonPile = !PILE_FACTURES_ACTIVE ? null : h('a', { class: 'bouton bouton-secondaire', href: lien('achatsfactures/pile'), dataset: { action: 'valider-a-la-suite' } }, icone('check-check', { taille: 16 }), 'Valider à la suite');
  const boutonAjout = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ajouter-facture' }, onclick: () => ajouterFacture() }, icone('plus', { taille: 16 }), 'Facture');
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher une facture', libelleAria: 'Rechercher une facture', valeur: criteres.recherche, surSaisie: (v) => { criteres = { ...criteres, recherche: v }; rendre(); } },
    elements: { filtres: filtres.element, colonnes: prefs?.bouton ?? null, vues: dev ? null : bascule, pastilles: dev ? null : zonePastilles }, tri: choixTri.element,
  });
  barre.element.hidden = true;
  boutonExport.disabled = true;
  if (adr) { // AM3 : sortie du champ de recherche et Entrée écrivent tout de suite
    barre.champ.addEventListener('blur', purgerAdresse);
    barre.champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') purgerAdresse(); });
  }

  conteneur.replaceChildren(h('div', { class: 'page page-liste page-affaires page-achats-factures', dataset: { module: 'achats' } },
    enteteListe({ titre: dev ? zoneTitre : TITRE, compteur, actions: [boutonExport, boutonPile, boutonAjout] }),
    avisVue, barre.element, alerteListe, avis, erreurAction, zone));

  const montrerErreurAction = (message) => { erreurAction.textContent = message ?? ''; erreurAction.hidden = !message; };
  const majChampRecherche = () => { if (barre.champ.value !== criteres.recherche) barre.champ.value = criteres.recherche; };

  // ------------------------------------------------------------ lecture
  async function verifier(forcer = false, enArrierePlan = false) {
    // PERF1 · P1 : avec un instantané, la liste est déjà affichée : ni rond ni texte de chargement, la lecture se fait en arrière-plan.
    if (!enArrierePlan) { etatAcces = 'chargement'; lecture = 'chargement'; rendre(); }
    let etat = 'illisible';
    try { etat = (await verifierAcces(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    etatAcces = etat;
    if (etat === 'connecte') { void prefs?.charger(); await charger(enArrierePlan, enArrierePlan); } else { memoire?.oublier(cleMemoire()); relectureRatee = false; rendre(); }
  }

  /** Range le dernier état lu de la liste dans la mémoire du module (PERF1 · P1). */
  let epoqueLecture; // l'époque des écritures au départ de la lecture (relecture Fable : une lecture partie avant une écriture n'est jamais rangée)
  function garderInstantane() {
    if (lecture !== 'ok' || etatAcces !== 'connecte') return;
    memoire?.garder(cleMemoire(), { toutes, complete, analysesLues, messageLecture, testsLus, limiteLecture, fichesLues, essais, pastilles, favorisDispo, favorisLus, allume,
      prefs: prefs?.instantane() ?? instantane?.valeur?.prefs ?? null }, { epoque: epoqueLecture, lueA: luA });
  }

  /** Lit les factures (obligatoire), puis le nombre de lignes et les favoris (facultatifs : leur échec ne bloque pas la liste). `silencieux` : relecture après une écriture. */
  async function charger(silencieux, arrierePlan = false) {
    const numero = ++numeroLecture;
    if (!silencieux) { lecture = 'chargement'; rendre(); }
    const d = donnees();
    const ep = memoire?.epoque();
    let lue;
    try { lue = await d.chargerFactures({ interrupteur: dev ? lireInterrupteur(clientBase()) : null }); /* l'ancienne page (en sommeil) ne lit pas l'interrupteur : elle garde TOUS les mots d'avant, jamais un mélange */ } catch (e) {
      if (!vivant || numero !== numeroLecture) return;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; memoire?.oublier(cleMemoire()); relectureRatee = false; rendre(); return; }
      console.warn('Factures : lecture impossible', e?.code ?? e?.message);
      if (silencieux && arrierePlan) { relectureRatee = true; rendre(); return; } // PERF1 · P1 : relecture d'arrière-plan ratée : le dernier état reste, avec son heure
      if (silencieux) { peutEtreAncienne = true; rendre(); return; } // on garde ce qui était affiché, avec un avis
      lecture = 'erreur'; rendre();
      return;
    }
    if (!vivant || numero !== numeroLecture) return;
    // « Même contenu » : les lignes de quelques factures seulement (celles qui ont une voisine de même total), lues en même temps que le reste ; absent ou en échec : contrôle gris, jamais vert.
    const [nb, fa, es, qui, ct, ir, pa] = await Promise.allSettled([d.chargerNombreLignes(lue.liste), d.chargerFavoris(),
      typeof d.chargerEssais === 'function' ? d.chargerEssais() : Promise.resolve(null), chargerIdentiteEspace(),
      lignesContenuDeLaListe(d, lue.liste, { analysesLues: lue.analysesLues, complete: lue.complete }),
      typeof d.chargerIbansReconnus === 'function' ? d.chargerIbansReconnus() : Promise.resolve([]),
      typeof d.chargerPointsAcquittes === 'function' ? d.chargerPointsAcquittes() : Promise.resolve(null)]); // Acquitter 2 : lecture en échec, les points restent allumés
    if (!vivant || numero !== numeroLecture) return;
    const avant = arrierePlan ? [toutes, complete, analysesLues, testsLus, limiteLecture, fichesLues, essais, pastilles, favorisDispo, favorisLus, allume] : null;
    toutes = lue.liste; complete = lue.complete; analysesLues = lue.analysesLues; messageLecture = lue.complete ? '' : lue.message;
    testsLus = lue.testsLus === true;
    allume = dev && lue.allume === true;
    limiteLecture = lue.limiteLecture ?? null;
    fichesLues = lue.fichesLues === true;
    if (!testsLus && criteres.tests) criteres = { ...criteres, tests: '' }; // filtre impossible sans la vue : jamais de liste vidée par un filtre invisible
    lecture = 'ok'; peutEtreAncienne = false;
    essais = es.status === 'fulfilled' ? es.value : null;
    // A41 : l'identité de l'espace (réglages de la maison) pour le contrôle « Destinataire » ; les fournisseurs de test pour le contrôle SIRET.
    // A2-2 : les IBAN reconnus (lus UNE fois pour l'espace, jugés avec les statuts de la liste déjà chargée) ; lecture en échec ou vue absente : aucun, comme avant.
    const reconnus = indexerIbansReconnus(reconnusValables(ir.status === 'fulfilled' ? ir.value : [], originesDeLaListe(toutes)));
    pastilles = calculerPastilles(toutes, nb.status === 'fulfilled' ? nb.value : null, complete, analysesLues, qui.status === 'fulfilled' ? qui.value : null, essais, ct.status === 'fulfilled' ? ct.value : null, reconnus, lue.agences ?? null, agenceRetenue, indexerPointsAcquittes(pa.status === 'fulfilled' ? pa.value : null));
    if (allume) pastilles = Object.fromEntries(toutes.map((f) => [f.id, pastilleSansValidation(f, pastilles[f.id])]).filter(([, p]) => p));
    favorisDispo = fa.status === 'fulfilled';
    favorisLus = favorisDispo ? fa.value : null;
    if (favorisDispo) favoris.charger(fa.value);
    const etaitRatee = relectureRatee;
    luA = Date.now(); relectureRatee = false; epoqueLecture = ep;
    garderInstantane();
    const aExaminer = nombreAExaminer(toutes, complete);
    if (aExaminer !== null) annoncerCompteur(CLE_COMPTEUR_FACTURES, aExaminer); // le compteur du menu suit la liste lue (A21), sans nouvelle lecture
    // PERF1 · P1 : une relecture d'arrière-plan qui rend les mêmes données ne redessine rien (aucun clignotement).
    if (!etaitRatee && avant !== null && memesDonnees(avant, [toutes, complete, analysesLues, testsLus, limiteLecture, fichesLues, essais, pastilles, favorisDispo, favorisLus, allume])) return;
    rendre();
  }

  // ------------------------------------------------------------ dessin
  // Page à vues (P6) : l'ouverture d'une ligne (clic, Entrée, « Examiner » du menu « … » : UN seul chemin) est confiée à `vues.ouvrirLigne` (l'onglet du fournisseur, ou de la facture seule) ;
  // sans elle (autre appelant, tests unitaires) et dans l'ancienne page : la page Examiner, comme avant.
  let affichesVue = []; // spec 10 (C7) : les lignes affichées, dans l'ordre de l'écran (notées à l'ouverture d'une ligne : la facture suivante d'un rejet)
  const ouvrirExaminer = (f) => { purgerAdresse(); if (dev && typeof vues.ouvrirLigne === 'function') vues.ouvrirLigne(f, { fichesLues, ordre: affichesVue }); else naviguer(`achatsfactures/examiner/${f.id}`); };
  const surOuverture = (f) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrirExaminer(f); };

  function boutonMenu(f) {
    const titre = nomFournisseurAffiche(f);
    return h('button', {
      type: 'button', class: 'bouton-icone carte-menu', 'aria-label': `Actions : ${titre}`, 'aria-haspopup': 'menu', disabled: occupe, dataset: { action: 'menu-facture' },
      onclick: (e) => {
        e.stopPropagation();
        ouvrirMenu(e.currentTarget, [
          { libelle: 'Examiner', icone: 'file-text', action: () => ouvrirExaminer(f) },
          ...entreesTest(f),
        ]);
      },
      onkeydown: (e) => e.stopPropagation(),
    }, icone('ellipsis', { taille: 16 }));
  }

  /**
   * A64 : entrées « Marquer comme test » / « Ce n'est plus un test » du menu « … » , seulement quand la vue des factures de test est lue.
   * Facture d'un fournisseur de test : « Ce n'est plus un test » grisé (jamais caché), avec la raison en infobulle et en ligne grise dessous.
   */
  function entreesTest(f) {
    if (!testsLus) return [];
    if (f.test && f.testParFournisseur) {
      return [{ libelle: 'Ce n’est plus un test', icone: 'tag', desactive: true, titreInfo: PHRASE_TEST_PAR_FOURNISSEUR, action: () => {} }, { texte: PHRASE_TEST_PAR_FOURNISSEUR }];
    }
    return [{ libelle: f.test ? 'Ce n’est plus un test' : 'Marquer comme test', icone: 'tag', action: () => basculerTest(f) }];
  }

  const pastilleDe = (f) => pastilleControles(pastilles[f.id] ?? PASTILLE_INCONNUE);
  /** A64 : l'étiquette [TEST] d'une facture de test (marquée, ou d'un fournisseur de test) ; rien sinon. */
  const essaiDe = (f) => (f.test === true ? etiquetteTest() : null);

  function carte(f) {
    const titre = nomFournisseurAffiche(f);
    const nom = titre === SANS_FOURNISSEUR ? null : titre;
    const p = pastilles[f.id] ?? PASTILLE_INCONNUE;
    return h('article', {
      class: 'carte-affaire', tabIndex: 0, dataset: { facture: f.id }, 'aria-label': `Examiner la facture : ${titre}. ${p.texte}`,
      onclick: surOuverture(f), onkeydown: surOuverture(f),
    },
    h('div', { class: 'carte-ligne' }, h('strong', { class: `carte-titre${nom ? '' : ' nom-inconnu'}`, title: titreNomFournisseur(f) }, titre, essaiDe(f)), boutonMenu(f)),
    // Règle du 02/12/2026 : sur une carte (pas d'en-tête de colonne), le libellé est devant : « N° – ⓘ », « date : – ⓘ ».
    h('span', { class: 'carte-sous', dataset: { role: 'numero-date' } }, icone('file-text', { taille: 12 }), 'N° ', f.numero ?? ouManque('—', bulleNonLue(f), 'Numéro'), etiquetteAvoir(f), ' · ', f.date_facture ? dateFr(f.date_facture) : ['date : ', ouManque('—', bulleNonLue(f), 'Date')]),
    h('span', { class: 'carte-sous' }, nomChantier(f)),
    h('div', { class: 'carte-pied' },
      h('span', { class: 'carte-montant' }, `${eurosFacture(f.montant_ttc, f)} TTC`),
      pastillesCarte(f, { documentAcquitte: pastilles[f.id]?.documentAcquitte === true }).map((x) => h('span', { class: `badge ${CLASSE_TON[x.ton]}` }, x.libelle)),
      badgeLecture(f),
      pastilleDe(f)));
  }

  function rendreKanban(liste) {
    const groupes = regrouper(liste);
    // Filtre Statut posé (A39) : une colonne dont le statut n'est pas coché est vide parce que le filtre la cache, pas parce qu'il n'y a aucune facture : la phrase grise le dit
    // (même comportement que la Liste, où ces factures sont simplement absentes).
    const cacheeParStatut = (id) => (criteres.statuts?.length ?? 0) > 0 && !criteres.statuts.includes(id);
    const vide = (s) => (cacheeParStatut(s.id)
      ? h('p', { class: 'colonne-vide', dataset: { role: 'cachee-par-statut' } }, 'Cachées par le filtre Statut.')
      : h('p', { class: 'colonne-vide' }, `Aucune facture ${LIBELLE_STATUT[s.id].toLowerCase()}.`));
    // A64 (règle de la PR 541) : 1re ligne sans les tests ; 2e ligne « 2 factures [TEST] · 100,00 € » seulement s'il y en a.
    const tete = (s) => {
      const t = totauxAvecTests(groupes[s.id]);
      const lt = t.tests ? texteTeteTests(t.tests) : null;
      return h('header', { class: 'colonne-tete' }, h('h2', {}, s.titre), h('span', { class: 'colonne-totaux' }, texteTete(t.principal)),
        lt ? h('span', { class: 'colonne-totaux-tests', dataset: { role: 'totaux-tests' } }, `${lt.nombre} `, etiquetteTest(), lt.montant ? ` · ${lt.montant}` : '') : null);
    };
    return h('div', { class: 'kanban' }, STATUTS.map((s) => h('section', { class: 'colonne', dataset: { colonne: s.id }, 'aria-label': s.titre, style: { '--couleur': s.couleur } },
      tete(s),
      h('div', { class: 'colonne-corps' }, groupes[s.id].length === 0 ? vide(s) : groupes[s.id].map(carte)))));
  }

  /** Colonne « Détail des contrôles » : une ligne par alerte (le rouge avant l'orange, le mot écrit devant) ; sans alerte, « – » et son ⓘ qui dit pourquoi. */
  function caseDePourquoi(f, p) {
    const points = Array.isArray(p.points) ? [...p.points].sort((a, b) => Number(b.rouge) - Number(a.rouge)) : [];
    // Acquitter 2 (dessins pages 09 et 15) : « 2 points acquittés », sous les points allumés ou seul.
    const acquittes = p.acquittes > 0 && f.statut === 'a_valider' ? h('div', { class: 'pourquoi-ligne', dataset: { role: 'points-acquittes' } }, texteAcquittes(p.acquittes),
      p.nonFait || p.remarque ? [' ', iconeInfo(p.nonFait ? p.texte : p.remarque, 'Détail des contrôles')] : null) : null;
    if (points.length > 0) return h('td', { class: 'col-pourquoi', dataset: { libelle: 'Détail des contrôles', role: 'pourquoi' } }, points.map((a) => h('div', { class: 'pourquoi-ligne', dataset: { niveau: a.rouge ? 'rouge' : 'orange' } }, h('strong', {}, a.rouge ? 'Anomalie' : 'À vérifier'), ` · ${a.message}`,
      a.autre ? [' ', h('a', { href: lien(`achatsfactures/examiner/${a.autre}`), dataset: { role: 'autre-facture' }, onclick: (e) => e.stopPropagation() }, 'Ouvrir l’autre facture')] : null)), acquittes);
    if (acquittes) return h('td', { class: 'col-pourquoi', dataset: { libelle: 'Détail des contrôles', role: 'pourquoi' } }, acquittes); // tout est acquitté (ou un contrôle non fait, dit par la pastille)
    // Document qui n'est pas une facture : UNE ligne grise (jamais une alerte), avec son ⓘ ; la ligne reste dans la liste.
    if (p.nonFacture && f.statut === 'a_valider') return h('td', { class: 'col-pourquoi', dataset: { libelle: 'Détail des contrôles', role: 'pourquoi' } }, h('span', { class: 'aide', dataset: { role: 'non-facture' } }, p.texte, ' ', iconeInfo(p.remarque, 'Document')));
    // Contrôles 1 : une pastille grise « non fait » (facture pas lue, panne, réglage vide) dit SON texte dans la bulle du « – ⓘ ».
    const bulle = f.statut !== 'a_valider' ? (allume ? (estRejetee(f) ? 'Facture rejetée : plus de contrôle.' : TEXTES_SANS_VALIDATION.controlesPasses) : BULLE_POURQUOI_DECIDEE) : p.nonFait ? p.texte : p.remarque ? p.remarque : (p.niveau === 'ok' ? BULLE_POURQUOI_AUCUNE : BULLE_POURQUOI_NON_FAITS);
    return h('td', { class: 'col-pourquoi', dataset: { libelle: 'Détail des contrôles', role: 'pourquoi' } }, valeurManquante(bulle, 'Détail des contrôles'));
  }

  /**
   * Une case d'avancement (BL, Chantiers, Catégories) : la pastille « 50 % » ou « 100 % ✓ » de la fiche ; « – ⓘ » quand la fiche montre « – ⓘ » (même bulle) ;
   * un tiret simple pour une facture rejetée. Jamais une case vide.
   */
  function caseAvancement(f, c) {
    const attributs = { class: 'col-avancement', dataset: { libelle: c.libelle, role: `avancement-${c.colonne}` } };
    if (estRejetee(f)) return h('td', attributs, h('span', { class: 'aide', 'aria-label': 'Facture rejetée' }, '–'));
    // « Plus de validation » (dessin page 08) : une facture qui ne compte pas encore ne se range pas : « – ⓘ » qui dit pourquoi.
    if (allume && f.controlesDAbord && c.colonne !== 'bl') return h('td', { ...attributs, dataset: { ...attributs.dataset, ferme: 'oui' } }, valeurManquante(phraseControlesDAbordListe(pastilles[f.id]), c.libelle));
    const a = f.avancement?.[c.colonne] ?? (c.colonne === 'bl' ? { pct: null, raison: 'bons' } : null);
    if (!a) return h('td', attributs, valeurManquante(BULLE_AVANCEMENT_ABSENT, c.libelle));
    if (a.pct === null) return h('td', attributs, valeurManquante(BULLES_AVANCEMENT[a.raison] ?? BULLE_AVANCEMENT_NON_LU, c.libelle));
    return h('td', { ...attributs, dataset: { ...attributs.dataset, pct: String(a.pct) } }, h('span', { class: `badge pastille-avancement${a.complet ? ' badge-succes' : ''}` }, textePourcent(a)));
  }

  /** « Contrôles passés le » (interrupteur allumé) : depuis quand la facture compte ; une ancienne facture montre la date de sa validation. Sinon « – » et sa bulle. */
  const caseControlesPasses = (f) => h('td', { dataset: { libelle: TEXTES_SANS_VALIDATION.passesLe, role: 'decision' } }, dateDecision(f) ? dateHeureFr(dateDecision(f))
    : estRejetee(f) ? h('span', { class: 'aide', 'aria-label': 'Facture rejetée' }, '–') : ouManque(null, bulleDecision(f, MOTS_LISTE_SANS_VALIDATION), TEXTES_SANS_VALIDATION.passesLe));

  /** Ligne du tableau de la page facture-dev : une case sans information montre « – » et son ⓘ (M1 à M5) ; la ligne reste visible. */
  function ligneVues(f) {
    const nom = nomFournisseurAffiche(f);
    const p = pastilles[f.id] ?? PASTILLE_INCONNUE;
    const rejetee = estRejetee(f);
    // PR P8 : une case par colonne (clé = identifiant de COLONNES) ; la ligne montre les colonnes choisies, dans l'ordre choisi.
    const cases = {
      fournisseur: h('td', { title: titreNomFournisseur(f) }, nom !== SANS_FOURNISSEUR ? ouManque(nom, BULLES_CASES.fournisseur, 'Fournisseur') : (badgeLecture(f) ?? ouManque(null, BULLES_CASES.fournisseur, 'Fournisseur')), essaiDe(f),
        rejetee ? [' ', allume && bulleRejetee(f, dateFr) ? h('span', { class: 'badge badge-retard', title: bulleRejetee(f, dateFr), dataset: { role: 'rejetee' } }, MOT_REJETEE, ' ', iconeInfo(bulleRejetee(f, dateFr), MOT_REJETEE)) : h('span', { class: 'badge badge-retard', dataset: { role: 'rejetee' } }, MOT_REJETEE)] : null),
      ...Object.fromEntries(COLONNES_AVANCEMENT_FILTRE.map((c) => [c.id, caseAvancement(f, c)])),
      numero: h('td', { dataset: { libelle: 'N°', role: 'numero' } }, ouManque(f.numero, lecturePasFinie(f)?.bulle ?? BULLES_CASES.numero, 'N°'), etiquetteAvoir(f)),
      date: h('td', { dataset: { libelle: 'Date', role: 'date' } }, ouManque(dateFr(f.date_facture), bulleNonLue(f), 'Date')),
      chantier: h('td', { dataset: { libelle: 'Chantier', role: 'chantier' } }, ouManque(f.chantiers?.nom, bulleChantier(f, allume ? MOTS_LISTE_SANS_VALIDATION : null), 'Chantier')),
      montant: h('td', { class: 'montant', dataset: { libelle: 'Montant TTC', role: 'montant' } }, ouManque(eurosFacture(f.montant_ttc, f), bulleNonLue(f), 'Montant TTC')),
      statut: h('td', { dataset: { libelle: 'Statut' } }, h('span', { class: `badge ${CLASSE_STATUT[f.statut] ?? ''}` }, `${LIBELLE_STATUT[f.statut] ?? f.statut}${f.statut === 'acceptee' && f.acceptee_malgre_alerte ? ' malgré alerte' : ''}`)),
      decision: allume ? caseControlesPasses(f) : h('td', { dataset: { libelle: 'Décidée le/par', role: 'decision' } }, f.date_decision ? [dateHeureFr(f.date_decision), f.decide_par ? h('span', { class: 'aide' }, ` par ${f.decide_par}`) : null] : ouManque(null, bulleDecision(f), 'Décidée le/par')),
      controles: h('td', { class: 'col-pastille', dataset: { libelle: 'Contrôles', role: 'controles' } }, p.texte === PASTILLE_INCONNUE.texte
        ? h('span', { class: 'controles-inconnus' }, pastilleDe(f), h('span', { class: 'aide' }, MOT_CONTROLES_INCONNUS), iconeInfo(BULLES_CASES.controles, 'Contrôles'))
        : pastilleDe(f)),
      pourquoi: caseDePourquoi(f, p),
    };
    return h('tr', { class: `ligne-liste${rejetee ? ' ligne-rejetee' : ''}`, tabIndex: 0, dataset: { facture: f.id, ...(rejetee ? { rejetee: 'oui' } : {}) }, 'aria-label': `Examiner la facture : ${nom}`, onclick: surOuverture(f), onkeydown: surOuverture(f) },
      colonnesAffichees().map((c) => cases[c.id]),
      h('td', { class: 'col-actions' }, boutonMenu(f)));
  }

  /** Les colonnes du tableau : toutes dans l'ancienne page ; dans la page à vues, celles que la personne a choisies, dans son ordre (PR P8). */
  const colonnesAffichees = () => (prefs ? prefs.ids().map((id) => colonnesVues.find((c) => c.id === id)).filter(Boolean) : COLONNES.filter((c) => !c.surDemande));

  function rendreTableau(liste) {
    // Chaque en-tête : le bouton de tri (clic = trier, re-clic = sens inverse) et, à côté, l'entonnoir qui ouvre « Filtres » sur le groupe de la colonne.
    const entetes = colonnesAffichees().map((c) => c.sansTri ? h('th', { scope: 'col', class: c.classe ?? '', dataset: { colonne: c.id } }, h('div', { class: 'entete-colonne' }, h('span', { class: 'tri' }, c.libelle))) : h('th', { scope: 'col', class: c.classe ?? '', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' },
        h('button', { type: 'button', class: 'tri', dataset: { tri: c.id }, onclick: () => changerTri(triApresClicColonne(tri, c.id)) },
          c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
        entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonneFiltree(criteres, c.id), auClic: (colonne) => ouvrirFiltres(colonne) }))));
    const lignes = dev ? liste.map(ligneVues) : liste.map((f) => {
      const nom = nomFournisseurAffiche(f);
      return h('tr', { class: 'ligne-liste', tabIndex: 0, dataset: { facture: f.id }, 'aria-label': `Examiner la facture : ${nom}`, onclick: surOuverture(f), onkeydown: surOuverture(f) },
        h('td', { title: titreNomFournisseur(f) }, nom !== SANS_FOURNISSEUR ? h('span', { class: 'cellule-nom' }, nom) : (badgeLecture(f) ?? h('span', { class: 'cellule-nom nom-inconnu' }, nom)), essaiDe(f)),
        h('td', { dataset: { libelle: 'N°', role: 'numero' } }, f.numero ?? ouManque('—', bulleNonLue(f), 'N°'), etiquetteAvoir(f)),
        h('td', { dataset: { libelle: 'Date', role: 'date' } }, ouManque(dateFr(f.date_facture), bulleNonLue(f), 'Date')),
        h('td', { dataset: { libelle: 'Chantier' } }, f.chantiers?.nom ?? SANS_CHANTIER),
        h('td', { class: 'montant', dataset: { libelle: 'Montant TTC', role: 'montant' } }, ouManque(eurosFacture(f.montant_ttc, f), bulleNonLue(f), 'Montant TTC')),
        h('td', { dataset: { libelle: 'Statut' } }, h('span', { class: `badge ${CLASSE_STATUT[f.statut] ?? ''}` }, `${LIBELLE_STATUT[f.statut] ?? f.statut}${f.statut === 'acceptee' && f.acceptee_malgre_alerte ? ' malgré alerte' : ''}`)),
        h('td', { dataset: { libelle: 'Décidée le/par' } }, f.date_decision ? [dateHeureFr(f.date_decision), f.decide_par ? h('span', { class: 'aide' }, ` par ${f.decide_par}`) : null] : '—'), // facture pas encore décidée : sans objet, pas un manque (décision du 02/12/2026) : l'affichage d'avant
        h('td', { class: 'col-pastille', dataset: { libelle: 'Contrôles' } }, pastilleDe(f)),
        h('td', { class: 'col-actions' }, boutonMenu(f)));
    });
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-factures' },
      h('thead', {}, h('tr', {}, entetes,
        h('th', { scope: 'col', class: 'col-actions' }, h('span', { class: 'sr-only' }, 'Actions')))),
      h('tbody', {}, lignes)));
  }

  let dernier = { affiches: [] };

  // ------------------------------------------------------------ page facture-dev (PR P2) : bouton « Vue ▾ », phrase sous le titre, objet d'état O1
  /** L'objet d'état O1 de ce qu'on voit : un objet simple (jamais une fonction), copié, qui survit à JSON. */
  function etatCourant() {
    const { recherche, ...ajoutes } = criteres;
    const modele = filtresAjoutesVides();
    const filtresAjoutes = Object.fromEntries(Object.keys(modele).map((k) => [k, Array.isArray(modele[k]) ? [...(ajoutes[k] ?? [])] : (ajoutes[k] ?? '')]));
    return { typeListe: 'facture', vue: vueId, filtresAjoutes, recherche: recherche ?? '', tri: { critere: tri.critere, sens: tri.sens }, page: null, ligneOuverte: null };
  }
  const groupesDeVues = () => [{ titre: 'Vues fournies', vues: VUES_FACTURES.map((v) => ({ id: v.id, nom: v.nom, lisible: vueLisible(v), raison: BULLE_VUE_ILLISIBLE })) }, prefs.groupeMesVues()];
  function majTitre() {
    const perso = prefs.active();
    remplir(zoneTitre, boutonVue({ nom: perso?.nom ?? vueParId(vueId)?.nom ?? '', groupes: groupesDeVues(), courante: perso?.id ?? vueId, surChoix: changerVueListe,
      surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }));
  }
  /** PR P8 : une vue de la personne = sa vue fournie de départ, ses filtres (posés comme filtres ajoutés : la phrase les dit, le « ✕ » les retire), son tri et ses colonnes. */
  function ouvrirVuePerso(id) {
    const v = prefs.vuePerso(id);
    if (!v || prefs.active()?.id === id) return;
    prefs.activer(v);
    vueId = v.etat.vue; criteres = { ...CRITERES_VIDES, ...JSON.parse(JSON.stringify(v.etat.filtresAjoutes)), recherche: '' }; tri = { ...v.etat.tri };
    majChampRecherche(); montrerErreurAction(null);
    remplacerAdresse(adresseDeVue(vueId, vues.aVues)); // l'adresse reste celle de la vue fournie de départ (une vue de la personne n'a pas d'adresse)
    tenirAdresse();
    majTitre(); rendre();
    zoneTitre.querySelector('button')?.focus();
  }
  function changerVueListe(id) {
    if (estIdDeVuePerso(id)) { ouvrirVuePerso(id); return; }
    if ((id === vueId && !prefs.active()) || !vueParId(id)) return;
    prefs.activer(null);
    const e = etatApresChangementDeVue(etatCourant(), id); // Q5 : les filtres ajoutés et la recherche sont retirés, le tri est gardé
    vueId = e.vue; criteres = { ...CRITERES_VIDES };
    majChampRecherche(); montrerErreurAction(null);
    remplacerAdresse(adresseDeVue(id, vues.aVues)); // aucune entrée d'historique en plus ; l'écran se redessine lui-même
    tenirAdresse();
    majTitre(); rendre();
    zoneTitre.querySelector('button')?.focus();
  }
  function effacerPhrase(quoi) {
    if (quoi === 'recherche') criteres = { ...criteres, recherche: '' };
    else if (quoi === 'filtre') criteres = { ...CRITERES_VIDES, recherche: criteres.recherche };
    else criteres = { ...CRITERES_VIDES };
    majChampRecherche(); rendre();
  }
  const phraseDe = (affichees, dansLaVue) => phraseListe(
    phraseFactures({ vue: vueParId(vueId), affichees, lignesVue: dansLaVue.length, tri, filtresAjoutes: criteres, recherche: criteres.recherche, complete, baseVide: toutes.length === 0, mots: allume ? MOTS_LISTE_SANS_VALIDATION : null }),
    { surRetirer: (fl) => { criteres = retirerCritere(criteres, fl); rendre(); }, surBouton: effacerPhrase, motsBouton: MOTS_EFFACER });
  const dansLaVueCourante = () => (dev ? appliquerVue(toutes, vueParId(vueId)) : toutes);

  function rendre() {
    if (!vivant) return;
    if (dev) vues.surEtat?.(etatCourant());
    boutonAjout.disabled = etatAcces !== 'connecte';
    if (!dev) remplir(bascule, basculeVues({ vues: VUES, courante: vue, surChangement: changerVue }));
    // (Ancienne liste, en sommeil : cette écriture n'a pas la garde de l'adresse tenue ; elle ne part que d'un geste de la personne sur l'écran affiché.)
    if (filtreAdresse && !filtreEncorePose(criteres)) { filtreAdresse = false; remplacerAdresse(ROUTE_LISTE); } // filtre de l'adresse éteint (pastille, « Tout effacer », fenêtre « Filtres »)
    const pret = etatAcces === 'connecte' && lecture === 'ok';
    if (pret) synchroniserAdresse();
    barre.element.hidden = !(pret && toutes.length > 0);
    alerteListe.hidden = !(pret && !complete);
    alerteListe.textContent = pret && !complete ? [MESSAGE_LISTE_INCOMPLETE, messageLecture].filter(Boolean).join(' ') : '';
    const mots = [];
    if (pret && limiteLecture) mots.push(texteBandeauLimite(limiteLecture.limite, limiteLecture.nombre));
    if (pret && !analysesLues) mots.push(MESSAGE_ANALYSES_NON_LUES);
    if (pret && peutEtreAncienne) mots.push(MESSAGE_PEUT_ETRE_ANCIENNE);
    // PERF1 · P1 : la phrase de la relecture ratée porte data-role="relecture-impossible" (le même repère sur tous les écrans).
    if (pret && relectureRatee && !peutEtreAncienne) mots.push(h('span', { dataset: { role: 'relecture-impossible' } }, texteRelectureImpossible(luA)));
    if (pret && !favorisDispo) mots.push('Les favoris ne sont pas disponibles pour l’instant.');
    avis.hidden = mots.length === 0;
    remplir(avis, ...mots.flatMap((m, i) => (i === 0 ? [m] : [' ', m])));
    remplir(compteur, '');
    if (etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement')) { remplir(zone, chargement()); boutonExport.disabled = true; return; }
    if (etatAcces !== 'connecte') { dessinerEtatAcces(zone, etatAcces, (forcer) => verifier(forcer)); boutonExport.disabled = true; return; }
    if (lecture === 'erreur') { remplir(zone, etatErreur(MESSAGE_LECTURE, () => charger(false))); boutonExport.disabled = true; return; }
    if (dev && toutes.length === 0) { remplir(compteur, phraseDe([], [])); remplir(zone, ''); boutonExport.disabled = true; return; }
    if (toutes.length === 0) { remplir(zone, etatVide(MESSAGE_VIDE)); boutonExport.disabled = true; return; }
    if (dev) {
      const dansLaVue = appliquerVue(toutes, vueParId(vueId));
      const affiches = trier(filtrer(dansLaVue, criteres, { pastilles }), tri, { pastilles });
      affichesVue = affiches;
      dernier = { affiches };
      filtres.majCompte(nombreFiltres(criteres));
      choixTri.maj(tri.critere, tri.sens);
      remplir(compteur, phraseDe(affiches, dansLaVue));
      boutonExport.disabled = affiches.length === 0;
      boutonExport.title = affiches.length === 0 ? TEXTE_RIEN_A_EXPORTER : 'Télécharger ce qui est affiché (fichier pour tableur)';
      remplir(zone, affiches.length === 0 ? '' : rendreTableau(affiches));
      return;
    }
    const dansLaVue = toutes;
    const affiches = trier(filtrer(dansLaVue, criteres, { pastilles }), tri, { pastilles });
    dernier = { affiches };
    const n = nombreFiltres(criteres);
    filtres.majCompte(n);
    choixTri.maj(tri.critere, tri.sens);
    const effacer = () => { criteres = { ...CRITERES_VIDES }; majChampRecherche(); rendre(); };
    remplir(zonePastilles,
      pastillesFiltres(criteres, dateFr).map((p) => h('span', { class: 'pastille-filtre' }, p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => { criteres = retirerCritere(criteres, p); rendre(); } }, icone('x', { taille: 12 })))),
      n > 1 || (n && criteres.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: effacer }, 'Tout effacer') : null);
    remplir(compteur, texteCompteur(dansLaVue.length, affiches.length, criteresActifs(criteres)));
    boutonExport.disabled = affiches.length === 0;
    boutonExport.title = affiches.length === 0 ? TEXTE_RIEN_A_EXPORTER : 'Télécharger ce qui est affiché (fichier pour tableur)';
    if (affiches.length === 0 && vue !== 'kanban') {
      remplir(zone, videFiltre(effacer));
      return;
    }
    if (affiches.length === 0) remplir(zone, videFiltre(effacer), rendreKanban(affiches));
    else remplir(zone, vue === 'kanban' ? rendreKanban(affiches) : rendreTableau(affiches));
  }

  function videFiltre(effacer) {
    const filtre = criteresActifs(criteres);
    return h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } },
      h('p', {}, filtre ? 'Aucune facture ne correspond à ta recherche.' : 'Aucune facture.'),
      filtre ? h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: effacer }, 'Tout effacer') : null);
  }

  function changerVue(v) {
    vue = v; montrerErreurAction(null);
    ecrirePreference('vue.achatsfactures', v);
    rendre();
  }
  function changerTri(t) { tri = t; ecrirePreference('tri.achatsfactures', texteTri(t)); rendre(); }

  async function ouvrirFiltres(groupe = null) {
    const dansLaVue = dansLaVueCourante();
    const cles = {
      chantier: clesParNom(dansLaVue.map((f) => ({ nom: nomChantier(f), cle: f.chantier_id }))),
      fournisseur: clesParNom(dansLaVue.map((f) => ({ nom: nomFiltreFournisseur(f), cle: cleEntreprise(f.etablissements_fournisseur?.siret, f.fournisseur_siren) }))),
    };
    const listes = { chantier: favorisDeListe(GENRE_CHANTIER, cles.chantier, favoris), fournisseur: favorisDeListe(GENRE_ENTREPRISE, cles.fournisseur, favoris) };
    const r = await fenetreFiltres(criteres, valeursDeFiltre(dansLaVue), listes, favoris, typeof groupe === 'string' ? groupe : null, proposerFiltreTests(testsLus, toutes, criteres), dev, allume);
    if (r && vivant) { criteres = r; rendre(); }
  }

  /** Après une relecture, le focus revient sur l'élément de la ligne concernée (celui qui le tenait a pu disparaître). */
  function refocaliser(id, action) {
    setTimeout(() => { zone.querySelector(`[data-facture="${CSS.escape(id)}"] [data-action="${action}"]`)?.focus(); }, 0);
  }

  // ------------------------------------------------------------ actions
  /**
   * A64 : marquer ou démarquer une facture de test, par la porte. Facture acceptée : une fenêtre de confirmation d'abord (elle sort ou rentre dans les chiffres).
   * Refus ou panne : le message dit à l'endroit habituel des erreurs, la liste est relue.
   */
  async function basculerTest(f) {
    if (occupe) return;
    const voulu = f.test !== true;
    montrerErreurAction(null);
    if (f.statut === 'acceptee') {
      const ok = await confirmer(voulu ? 'Marquer comme test ?' : 'Ce n’est plus un test ?', voulu ? TEXTE_CONFIRMER_TEST : TEXTE_CONFIRMER_PLUS_TEST,
        { libelleOk: voulu ? 'Marquer comme test' : 'Ce n’est plus un test' });
      if (!ok || !vivant) return;
    }
    occupe = true; rendre();
    try { await donnees().marquerTest(f.id, voulu); } catch (e) {
      montrerErreurAction(e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT); occupe = false; await charger(true); return;
    }
    occupe = false; await charger(true);
    if (vivant) { toast(voulu ? 'Facture marquée « test »' : 'Ce n’est plus une facture de test', { duree: DUREE_MESSAGE }); refocaliser(f.id, 'menu-facture'); }
  }

  /** « + Facture » : fenêtre d'envoi d'un PDF ; la facture arrive « À valider » après lecture. Le message du serveur reste dans la fenêtre si l'envoi échoue. */
  async function ajouterFacture() {
    if (occupe) return;
    const r = await fenetreAjout({ actions: actionsBase(), lireFiche: (id) => donnees().lireFicheAjoutee(id), allume });
    if (!vivant || !r?.ok) return;
    // A64 : mode test allumé + facture NOUVELLE (jamais une facture déjà connue) : elle est marquée « test » avant la relecture de la liste.
    let test = null; // null : pas en mode test ; true : marquée ; false : pas marquée (base qui ne sait pas le faire, refus)
    if (!r.resultat.dejaConnue && modeTestAllume() && r.resultat.factureId) {
      try { await donnees().marquerTest(r.resultat.factureId, true); test = true; } catch (e) { console.warn('Facture de test : marquage impossible', e?.code ?? e?.message); test = false; }
    }
    // Nouveau scan d'une facture « à valider » déjà connue : succès distinct (lecture mise à jour) ; la liste est rechargée dans les deux cas.
    // La lecture automatique ratée reste dite, même pour une facture de test.
    const message = r.resultat.dejaConnue ? MESSAGE_DEJA_CONNUE
      : r.resultat.lectureEnAttente && test === null ? (allume ? TEXTES_SANS_VALIDATION.ajouteeALire : MESSAGE_AJOUT_A_LIRE)
      : test === true ? (r.resultat.lectureReussie ? (allume ? TEXTES_SANS_VALIDATION.ajouteeTest : MESSAGE_AJOUT_TEST) : MESSAGE_AJOUT_TEST_A_COMPLETER)
        : test === false ? (r.resultat.lectureReussie ? MESSAGE_AJOUT_TEST_IMPOSSIBLE : `${MESSAGE_AJOUT_TEST_IMPOSSIBLE} ${MESSAGE_LECTURE_A_COMPLETER}`)
          : r.resultat.lectureReussie ? (allume ? TEXTES_SANS_VALIDATION.ajoutee : 'Facture ajoutée : elle est dans « À valider »') : 'Facture ajoutée : la lecture automatique est à compléter';
    toast(message, { duree: DUREE_MESSAGE });
    await charger(true);
  }

  function exporter() {
    if (dernier.affiches.length === 0) return;
    telechargerTexte(nomFichierExport(dateJourFichier()), facturesCsv(dernier.affiches, { allume }));
    toast('Export téléchargé', { duree: DUREE_MESSAGE });
  }

  // Une étoile qui change redessine la liste tout de suite ; un échec d'enregistrement du favori est dit à l'endroit habituel des erreurs (la fenêtre Filtres le dit aussi chez elle).
  const arreterFavoris = favoris.abonner(() => { rendre(); });
  // PR P8 : les préférences arrivées (ou changées) redessinent le titre et le tableau ; la liste ne les a pas attendues.
  prefs?.ecouter(() => { if (!vivant) return; garderInstantane(); majTitre(); rendre(); });
  if (dev) majTitre();
  // PERF1 · P1 : l'instantané (s'il y en a un) remet tout de suite la liste de la visite d'avant ; elle est relue en arrière-plan.
  if (instantane?.valeur) {
    const v = instantane.valeur;
    toutes = v.toutes ?? []; complete = v.complete !== false; analysesLues = v.analysesLues !== false; messageLecture = v.messageLecture ?? ''; testsLus = v.testsLus === true;
    limiteLecture = v.limiteLecture ?? null; fichesLues = v.fichesLues === true; essais = v.essais ?? null; pastilles = v.pastilles ?? {}; favorisDispo = v.favorisDispo === true; favorisLus = v.favorisLus ?? null; allume = dev && v.allume === true;
    if (favorisDispo && favorisLus) favoris.charger(favorisLus);
    if (!testsLus && criteres.tests) criteres = { ...criteres, tests: '' };
    etatAcces = 'connecte'; lecture = 'ok'; luA = instantane.quand; epoqueLecture = memoire.epoque();
  }
  rendre();
  void verifier(false, !!instantane?.valeur);
  // Spec 10 (C7) : « Annuler » d'un rejet a remis une facture en place : la liste affichée se relit sans rond (la ligne revient).
  const sansRemise = surFactureRemise(() => { if (vivant && etatAcces === 'connecte') void charger(true, true); });
  return () => { vivant = false; if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; } sansRemise(); arreterFavoris(); prefs?.arreter(); };
}
