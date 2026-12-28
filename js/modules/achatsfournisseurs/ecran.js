// Écran « Fournisseurs » (module Achats). 12/12/2026 : l'IBAN n'est plus qu'une INFORMATION (plus d'état, de pastille, de cadre « IBAN suspects », de bouton « J'ai vérifié ») :
//  - UNE ligne par fournisseur : nom, SIREN, l'IBAN montré (le plus récemment vu sur une facture) et « + N autres » (dépliable) ;
//  - A35 (29/11/2026) : les fournisseurs qui n'ont encore aucun IBAN sont aussi dans la liste (« – » avec sa bulle), lus dans la table des fournisseurs ;
//  - la barre commune des listes (recherche, Filtres, tri), « Exporter » (une ligne par IBAN, sans l'IBAN), le compteur.
// Pas de boutons de vue Kanban/Liste/Archives (liste de référence, rien à archiver : écart voulu, décision A22).
// Page à vues (07/12/2026) : le titre est le bouton « Vue ▾ » (deux vues fournies, vues.js, et « Mes vues »), la phrase sous le titre, « Colonnes » (gardées par vue).
// La vue « Négociations » est celle de l'adresse liste/negociations ; elle ne montre ni IBAN ni « J'ai vérifié » par défaut (le geste reste dans la fiche).
// A49 (29/11/2026) : le bouton jaune « + Fournisseur » ouvre LA fenêtre commune des Achats (achatscommun/fenetre-fournisseur.js), la même que dans le volet : un fournisseur
// se crée avant sa première facture. Chez Supabase, le bouton est grisé avec sa raison dessous. SIREN déjà connu : « Ouvrir sa fiche » montre sa ligne.
// A53 (29/11/2026, règle « fiche = vue table ») : un clic sur le nom d'un fournisseur ouvre SA fiche, LA MÊME que dans le volet de l'application Factures (« Modifier », crayon
// d'agence, « + Agence », « Le fournisseur a changé d'IBAN », adresses sous les agences) : achatscommun/fiche-fournisseur.js. Elle remplace la liste ; « ← Fournisseurs » y ramène.
// Ses lectures ne partent qu'à l'ouverture d'une fiche ; après une écriture, la fiche ET la liste sont relues.
// A67 (29/11/2026) : la fiche a sa propre adresse, #/achatsfournisseurs/liste/<identifiant> (comme crm/personnes/<id>, même routeur js/os/router.js). Ouvrir la fiche
// change l'adresse ; le bouton « retour » du navigateur (ou du téléphone) la referme et revient à la liste, ses filtres gardés (l'écran n'est pas redessiné : index.js
// appelle `montrerFiche`) ; recharger l'adresse rouvre la fiche ; une adresse de fiche inconnue revient à la liste avec un petit message.
// Cinq états à l'écran : chargement, accès à régler (non réglé, badge à renouveler, réglages illisibles), erreur de lecture (« Réessayer »), liste vide, liste sans résultat (« Tout effacer »).
// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne se filtre selon son type dans la fenêtre « Filtres » (un groupe par colonne, dans l'ordre des
// colonnes ; types communs de js/os/filtres-colonnes.js) ; l'entonnoir de chaque en-tête ouvre la fenêtre sur le groupe de sa colonne (en couleur quand la colonne est
// filtrée) ; chaque colonne se trie par son en-tête ; la ligne ouvre la fiche du fournisseur (inchangé).
import { h, icone, remplir, vider, toast, dialogue, iconeInfo, valeurManquante, lirePreference, ecrirePreference, ouvrirMenu } from '../../os/ui.js';
import { garderDefilement } from '../../os/hauteur-retenue.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { groupeContient, groupeIntervalle, amenerGroupe, entonnoirColonne } from '../../os/filtres-colonnes.js';
import { lien, naviguer, remplacerAdresse, routePrecedente, segments } from '../../os/router.js';
import { requeteDeEtat } from './adresse-etat.js';
import { verifierAcces, clientBase } from '../../os/acces-base.js';
import { GENRE_ENTREPRISE } from '../achatscommun/favoris.js';
import { chargerFavoris, estFavori, etoileFavori, garderFavoris, groupeMesFavoris, libellePastille, ligneFavori, marqueFavori, nomsFavoris, optionsFavoris, surFavoris } from '../achatscommun/favoris-partages.js';
import { memoireFournisseurs } from './memoire.js';

/** PERF1 · P1 : le texte du rond pendant la lecture des listes (la vérification de l'accès garde le sien). */
export const TEXTE_CHARGEMENT_FOURNISSEURS = 'Chargement des fournisseurs…';
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { enteteListe, barreListe, boutonVue, phraseListe, basculeVues } from '../crm/barre-liste.js';
import { comboPoids, comptesPoids, TEXTE_POIDS_ERREUR, TEXTE_POIDS_INDISPONIBLE } from '../../os/poids-euros.js';
import { dessinerKanban } from './kanban-ecran.js';
import { RAISON_COLONNES_KANBAN } from './kanban.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { estIdDeVuePerso } from '../achatscommun/preferences-listes.js';
import { BULLE_VUE_ILLISIBLE, flecheTri } from '../achatscommun/vues-communes.js';
import { VUES_FOURNISSEURS, TYPE_LISTE_FOURNISSEURS, vueParId, criteresAjoutes, etatValide, triLisible, texteVue } from './vues.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { RAISON_SUPABASE, noterBaseSupabase } from '../achatscommun/base-supabase.js';
import { LIBELLE_PLUS } from '../achatscommun/nouveau-fournisseur.js';
import { creerFournisseur, surFournisseurCree } from './nouveau-fournisseur-geste.js';
import { creerFicheFournisseur } from '../achatscommun/fiche-fournisseur.js';
import { creerCadreNegociation } from '../achatscommun/negociation-fournisseur-vue.js';
import { fournisseursDuVolet, initiales } from '../achatscommun/fiche-fournisseur-logique.js';
import {
  CRITERES_FOURNISSEURS_VIDES, CRITERES_TRI_FOURNISSEURS, colonneFiltreeFournisseur, criteresFournisseursActifs, triApresClicColonneFournisseur, valeursFournisseurs, nomFiltreFournisseur, filtrerFournisseurs, fournisseursDepuis, ibanLisible,
  lignesIban, lireTriFournisseurs, nombreFiltresFournisseurs, pastillesFournisseurs, retirerCritereFournisseur, texteAutres, texteCompteur, trierFournisseurs, dateFr, jourSaisi, dateJourFichier,
  totauxPeriode, celluleTotal, valeurTotal, textePeriodeTotal, bulleNonComptees, TEXTE_12_MOIS, TEXTE_INFO_TOTAL, BULLE_TOTAL_NON_LU, BULLE_TOTAL_NON_CALCULABLE, BULLE_TOTAL_TROP, BULLE_TOTAL_BORNES, TEXTE_BORNES_TOTAL, TEXTE_TOTAL_EN_LECTURE, TEXTE_TOTAL_PANNE, periodeInversee,
  ROUTE_NEGOCIATIONS, lireAdresseFournisseurs,
  TEXTE_NEGOCIATIONS_PAS_ENCORE_LUES, TEXTE_NEGOCIATIONS_ECHEC, TEXTE_VIDE_NEGOCIATION, TEXTE_VOIR_TOUS, TEXTE_EXPORT_ATTENTE_NEGOCIATIONS, TEXTE_NEGOCIATIONS_EN_LECTURE, TEXTE_INFO_NEGOCIATION, BULLES_NEGOCIATION, STATUTS_FOURNISSEUR, STATUTS_EN_COURS, STATUTS_VUE_NEGOCIATIONS, LIBELLES_STATUT, articlesAuxStatuts, lignesStatuts,
  prioriteFournisseur, articlesCherchables, articleTrouve, ouOnEnEst, jjmmDe, LIBELLE_OU, BULLES_FERMETURE, TEXTE_OUVRIR_HAUSSES, ROUTE_HAUSSES, TEXTE_EXPORT_LISTE, TEXTE_EXPORT_DETAIL,
} from './logique.js';
import { lireFournisseurs, lireNegociationsFournisseurs, lireFacturesDepense, gestesFournisseur, donneesFiche, lirePoidsADecider, lireDetailsKanban, lireDetailNegociations } from './donnees.js';
import { ANNEE_COUT, ANNEE_COUT_DEFAUT, TITRE_COUT, colonneCout, completerColonnes, coutFournisseur, estCout, idCout, infoCoutFournisseur, libelleCout, raisonCoutNonLu, triRetire, valeurCout } from '../achatscommun/cout-hausses-liste.js';
import { lireCoutsFournisseurs } from '../achatscommun/cout-hausses-liste-donnees.js';
import { bandeauCout, celluleCout, sousTitreCout } from '../achatscommun/cout-hausses-liste-vue.js';
import { formater } from '../achatscommun/formats-prix.js';
import { texteSansNouvelles, detailSansNouvelles, BULLE_SANS_NOUVELLES_ILLISIBLE, BULLE_SANS_NEGOCIATION_OUVERTE } from '../achatscommun/negociations.js';
import { nombreFournisseursEnCours } from '../achatscommun/statuts-fournisseurs.js';
import { TEXTES_AVOIR, lireAvoirsListe, avoirDeListe, celluleAvoirListe } from '../achatscommun/negociation-fournisseur-avoir.js';
import { CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS } from '../achatscommun/periode-base.js';
import { annoncerCompteur } from '../../os/badges.js';
import { estEssai, etiquetteTest } from '../achatscommun/essai.js';
import { posteDeFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { exporterLignes, exporterDetailNegociations } from './export.js';
import { TEXTES_COUT_RECENT, celluleCoutRecent, coutRecent, lireAnnuelsListe, suiviADecider } from '../achatscommun/negociation-cout-recent.js';
import { TEXTE_RIEN_A_EXPORTER, comptesCsv, coutsPourCsv } from './csv.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { prendreAvisListe } from '../achatscommun/negociation-evidence.js';

export const TITRE = 'Fournisseurs';
export const AIDE = 'Les fournisseurs de l’espace et leurs IBAN, lus dans la base.';
export const MESSAGE_ERREUR_LECTURE = 'Impossible de charger les fournisseurs. Vérifie ta connexion, puis réessaie.';
export const TEXTE_VIDE = 'Aucun fournisseur pour l’instant. Ils apparaissent quand une facture dont le fournisseur est identifié est lue, ou avec « + Nouveau », à gauche.';
/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : le texte de la bulle de chaque case sans valeur de la liste (les mêmes mots que la fiche du fournisseur). */
export const BULLES_LISTE_FOURNISSEURS = Object.freeze({
  sansIban: 'Aucun IBAN lu sur les factures de ce fournisseur.',
  factures: 'Aucune facture lue pour ce fournisseur.',
  siren: 'SIREN inconnu : il n’a pas été lu sur les factures de ce fournisseur.',
});
export const TEXTE_SANS_RESULTAT = 'Aucun fournisseur ne correspond à ta recherche.';
/** Un filtre sur le coût des hausses posé alors qu'il n'est pas lu (en cours, ou en échec) : on le dit, ce n'est pas « aucun fournisseur ne correspond ». */
export const TEXTE_COUT_PAS_ENCORE_LU = 'Le coût des hausses n’est pas encore lu : le filtre s’appliquera dans un instant.';
export const TEXTE_EXPORT_ATTENTE = 'Le coût des hausses n’est pas encore lu : l’export sera possible dans un instant.';
export const TEXTE_EXPORT_ATTENTE_TOTAL = 'Le total dépensé est en cours de lecture : l’export sera possible dans un instant.';
export const TEXTE_EXPLICATION = 'Les fournisseurs et les IBAN lus sur leurs factures. L’IBAN est une simple information.';
export const PREFERENCE_TRI = 'tri.achatsfournisseurs';
/** La vue « Négociations » : « Kanban » (par défaut) ou « Liste », retenue pour la personne. */
export const PREFERENCE_VUE_NEGOCIATIONS = 'vue.achatsfournisseurs.negociations';
const POIDS_DEPART = Object.freeze(['A']);
/** A53 : textes de la fiche ouverte depuis la liste (les mêmes que dans le volet de l'application Factures). */
export const TEXTE_FICHE_ILLISIBLE = 'Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.';
/** L'écran Négociations ouvert sur UN fournisseur (20/12/2026, adresse `liste/negociations/<id>`) : contacter, décider et noter se font ici ; la fiche du fournisseur n'en garde qu'une carte de résumé. */
export const TEXTES_NEGOCIATIONS_FOURNISSEUR = Object.freeze({
  retour: 'Négociations', sousTitre: 'Négociations de ce fournisseur', voirFiche: 'Fiche du fournisseur →',
  indisponible: 'Les négociations de ce fournisseur ne peuvent pas être montrées ici pour l’instant.',
});
export const TEXTE_FICHE_INTROUVABLE = 'Cette fiche est introuvable : elle a peut-être été retirée.';
/** A67 : l'adresse de la liste et celle d'une fiche ; le message quand l'adresse d'une fiche ne correspond à aucun fournisseur. */
export const ROUTE_LISTE = 'achatsfournisseurs/liste';
export const routeFiche = (id) => `${ROUTE_LISTE}/${encodeURIComponent(String(id))}`;
export { ROUTE_NEGOCIATIONS, lireAdresseFournisseurs };
export const TEXTE_ADRESSE_INCONNUE = 'Ce fournisseur est introuvable : retour à la liste.';

/** Carte d'état d'accès : mêmes attributs que l'écran d'état commun (data-role « achats-etat », bouton « Revérifier » ou « Réessayer »). */
function carteAcces(etat, relancer) {
  const enAlerte = etat === 'reconnexion' || etat === 'illisible';
  const ICONES = { 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };
  const bouton = (libelle, forcer = false) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  return h('section', { class: 'carte-section', role: enAlerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
    h('p', { class: enAlerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES[etat] ?? 'triangle-alert', { taille: 18 })), h('span', { dataset: { role: 'achats-etat-texte' } }, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer') : null);
}

/** Sélecteur « Trier par » (même rendu que celui des autres listes : menu + flèche de sens). `surChangement({ critere, sens })`. Renvoie { element, maj(critere, sens) }. */
function selecteurTri({ options, valeur, sens, surChangement }) {
  let etat = { critere: valeur, sens };
  const menu = h('select', { class: 'champ champ-tri', 'aria-label': 'Trier par', onchange: (e) => {
    const c = options.find((o) => o.id === e.target.value);
    etat = { critere: e.target.value, sens: c?.sens || 'asc' };
    maj();
    surChangement({ ...etat });
  } });
  const fleche = h('button', { type: 'button', class: 'bouton-icone bouton-tri-sens', 'data-action': 'inverser-tri',
    onclick: () => { etat = { critere: etat.critere, sens: etat.sens === 'asc' ? 'desc' : 'asc' }; maj(); surChangement({ ...etat }); } });
  function maj() {
    // A39 : les critères « de colonne seulement » (menu: false) ne sont proposés que s'ils sont le critère courant (clic sur l'en-tête de leur colonne).
    remplir(menu, options.filter((o) => o.menu !== false || o.id === etat.critere).map((o) => h('option', { value: o.id, selected: o.id === etat.critere }, `Trier par : ${o.libelle}`)));
    menu.value = etat.critere;
    const texte = etat.sens === 'asc' ? 'croissant' : 'décroissant';
    fleche.setAttribute('aria-label', `Sens du tri : ${texte}. Inverser le sens`);
    fleche.title = `Sens du tri : ${texte}`;
    fleche.dataset.sens = etat.sens;
    remplir(fleche, icone(etat.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 16 }));
  }
  maj();
  return {
    element: h('div', { class: 'selecteur-tri' }, menu, fleche),
    maj: (critere, sensActuel) => { etat = { critere, sens: sensActuel }; maj(); },
  };
}

/** Colonnes de départ du tableau, dans l'ordre (les dates plus anciennes du coût des hausses s'y ajoutent à la lecture) : `id` = groupe de la fenêtre « Filtres », `tri` = critère de tri de l'en-tête. */
const COLONNES_DEPART = [
  { id: 'fournisseur', libelle: 'Fournisseur', tri: 'nom' }, { id: 'iban', libelle: 'IBAN', tri: 'iban' },
  { id: 'factures', libelle: 'Factures', tri: 'factures' },
  { id: 'total', libelle: 'Total dépensé', tri: 'total' }, // total dépensé : factures acceptées, avoirs retirés, sur la période choisie dans « Filtres », lu après l'affichage de la liste
  colonneCout(ANNEE_COUT), colonneCout(ANNEE_COUT - 1), // « Coût de la hausse depuis le 01/01/.. » : une colonne par date de départ, lues dans les carnets de la base après l'affichage de la liste
  { id: 'recent', libelle: TEXTES_COUT_RECENT.libelle, tri: 'recent', surDemande: true }, // ce qui n'est pas réglé : la colonne de départ de la vue « Négociations » (nom validé le 23/12/2026)
  { id: 'negociation', libelle: 'Négociations', tri: 'negociation' }, // une ligne par statut présent, lue après l'affichage de la liste
  { id: 'nouvelles', libelle: 'Sans nouvelles depuis', tri: 'nouvelles', sansFiltre: true }, // 07/12/2026 : le silence le plus long parmi les négociations ouvertes (dessin validé : ni entonnoir ni ⓘ)
  { id: 'avoir', libelle: TEXTES_AVOIR.libelle, tri: 'avoir', sansFiltre: true, surDemande: true }, // lu dans la base (v_avoirs_envisageables) seulement quand la colonne, le tri ou l'export en ont besoin
  { id: 'ou', libelle: LIBELLE_OU, tri: 'priorite', sansFiltre: true, surDemande: true }, // N4 : à relancer, à décider, à négocier, en négociation, fermé le… (colonne de départ de la vue « Négociations »)
];

/**
 * Fenêtre « Filtres » (vue table, A39) : un groupe par colonne, dans l'ordre des colonnes. Fournisseur : valeurs (3 ou moins : cases en ligne ; plus : liste à cases
 * avec « Rechercher ») ; IBAN : contient ; État : valeurs (le filtre d'avant, inchangé) ; Factures : nombre de … à …. La recherche garde son propre champ.
 * `groupe` : colonne sur laquelle ouvrir la fenêtre (clic sur l'entonnoir de son en-tête). Renvoie les nouveaux critères, ou null si on ferme sans choisir.
 */
async function fenetreFiltres(criteres, { groupe = null, fournisseurs = [], estFavori: favoriDuNom = () => false } = {}) {
  let brouillon = { ...CRITERES_FOURNISSEURS_VIDES, ...criteres, fournisseurs: [...(criteres.fournisseurs ?? [])], statuts: [...(criteres.statuts ?? [])] };
  const cocher = (cle, v, oui) => { brouillon = { ...brouillon, [cle]: oui ? [...brouillon[cle], v] : brouillon[cle].filter((x) => x !== v) }; };
  const caseValeur = (cle, v, libelle) => h('label', { class: 'case' },
    h('input', { type: 'checkbox', checked: brouillon[cle].includes(v), dataset: { cle, valeur: v }, onchange: (ev) => cocher(cle, v, ev.target.checked) }), libelle);
  const corpsFournisseurs = fournisseurs.length === 0 ? h('span', { class: 'aide' }, 'Aucun pour l’instant.')
    : !enListeDeroulante(fournisseurs.length) ? h('div', { class: 'cases' }, optionsFavoris(fournisseurs, favoriDuNom).filter((o) => !o.separateur).map((o) => caseValeur('fournisseurs', o.valeur, [o.libelle, o.favori ? marqueFavori() : null])))
      : listeACases({ libelle: 'Fournisseur', options: optionsFavoris(fournisseurs, favoriDuNom), ligne: ligneFavori, choisis: brouillon.fournisseurs,
        surChange: (valeurs) => { brouillon = { ...brouillon, fournisseurs: [...valeurs] }; } }).element;
  // Factures : un nombre (le groupe commun « de … à … » écrit « € » : on retire l'unité).
  const factures = groupeIntervalle({ type: 'montant', cle: 'factures', libelle: 'Factures', de: brouillon.facturesDe, a: brouillon.facturesA, cles: { de: 'facturesDe', a: 'facturesA' },
    surChange: ({ de, a }) => { brouillon = { ...brouillon, facturesDe: de, facturesA: a }; } });
  for (const u of factures.querySelectorAll('.filtre-unite')) u.remove();
  for (const c of factures.querySelectorAll('input')) c.step = '1';
  // Total dépensé : le filtre de la colonne est la PÉRIODE des factures comptées. Par défaut, les 12 derniers mois glissants ; « Toutes les factures » est un choix explicite ; des dates (du … au …, bornes comprises) remplacent les deux.
  const total = groupeIntervalle({ type: 'date', cle: 'total', libelle: 'Total dépensé : période des factures', de: brouillon.periodeDe, a: brouillon.periodeA, cles: { de: 'periodeDe', a: 'periodeA' },
    surChange: ({ de, a }) => { brouillon = { ...brouillon, periodeDe: de, periodeA: a, periodeToutes: (de || a) ? false : brouillon.periodeToutes }; avertissementPeriode.hidden = !periodeInversee(brouillon); syncModes(); } });
  const modeCourant = () => (jourSaisi(brouillon.periodeDe) || jourSaisi(brouillon.periodeA) ? 'dates' : brouillon.periodeToutes === true ? 'toutes' : 'defaut');
  const radio = (valeur, libelle) => h('label', { class: 'case' }, h('input', { type: 'radio', name: 'periode-mode', value: valeur, dataset: { mode: valeur },
    onchange: () => {
      if (valeur === 'dates') return;
      brouillon = { ...brouillon, periodeDe: '', periodeA: '', periodeToutes: valeur === 'toutes' };
      const champs = [...total.querySelectorAll('input[type="date"]')];
      for (const i of champs) i.value = ''; // vidés AVANT les `change` : le groupe commun relit les deux champs, aucun ne doit rester rempli
      for (const i of champs) i.dispatchEvent(new Event('change'));
      brouillon = { ...brouillon, periodeDe: '', periodeA: '', periodeToutes: valeur === 'toutes' }; // posé en dernier : rien ne le défait
      avertissementPeriode.hidden = true;
      syncModes();
    } }), libelle);
  const radios = h('div', { class: 'cases', dataset: { role: 'periode-modes' } }, radio('defaut', `${TEXTE_12_MOIS[0].toUpperCase()}${TEXTE_12_MOIS.slice(1)} (par défaut)`), radio('toutes', 'Toutes les factures'), radio('dates', 'Dates choisies ci-dessous'));
  const syncModes = () => { for (const r of radios.querySelectorAll('input')) r.checked = r.value === modeCourant(); radios.querySelector('[value="dates"]').disabled = modeCourant() !== 'dates'; };
  syncModes();
  const avertissementPeriode = h('p', { class: 'aide filtre-bornes-inversees', role: 'status', dataset: { role: 'periode-inversee' }, hidden: !periodeInversee(brouillon) }, TEXTE_BORNES_TOTAL, ' : le total est alors affiché « – ».');
  total.insertBefore(radios, total.children[1] ?? null);
  total.append(h('p', { class: 'aide' }, 'Ne change que la colonne « Total dépensé » ; les fournisseurs listés restent les mêmes.'), avertissementPeriode);
  // Coût des hausses depuis la date de départ par défaut : un montant en euros, « de … à … € ».
  const cout = groupeIntervalle({ type: 'montant', cle: idCout(ANNEE_COUT_DEFAUT), libelle: libelleCout(ANNEE_COUT_DEFAUT), de: brouillon.coutDe, a: brouillon.coutA, cles: { de: 'coutDe', a: 'coutA' },
    surChange: ({ de, a }) => { brouillon = { ...brouillon, coutDe: de, coutA: a }; } });
  const recent = groupeIntervalle({ type: 'montant', cle: 'recent', libelle: TEXTES_COUT_RECENT.libelle, de: brouillon.recentDe, a: brouillon.recentA, cles: { de: 'recentDe', a: 'recentA' },
    surChange: ({ de, a }) => { brouillon = { ...brouillon, recentDe: de, recentA: a }; } });
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeMesFavoris(brouillon.favoris, (v) => { brouillon = { ...brouillon, favoris: v }; }),
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'fournisseur', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Fournisseur'), corpsFournisseurs),
    groupeContient({ cle: 'iban', libelle: 'IBAN', valeur: brouillon.iban, surChange: (v) => { brouillon = { ...brouillon, iban: v }; } }),
    factures, total, cout, recent,
    // Négociations : les quatre statuts. L'entrée de menu « Négociations » (adresse `achatsfournisseurs/liste/negociations`) arrive avec les trois « en cours » cochés.
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'negociation', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Négociations'),
      enListeDeroulante(STATUTS_FOURNISSEUR.length)
        ? listeACases({ libelle: 'Statut', cle: 'statuts', options: STATUTS_FOURNISSEUR.map((v) => ({ valeur: v, libelle: LIBELLES_STATUT[v] })), choisis: brouillon.statuts, libelleTout: 'Tous',
          surChange: (valeurs) => { brouillon = { ...brouillon, statuts: [...valeurs] }; } }).element
        : h('div', { class: 'cases' }, STATUTS_FOURNISSEUR.map((v) => caseValeur('statuts', v, LIBELLES_STATUT[v])))));
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  if (r === 'effacer') return { ...CRITERES_FOURNISSEURS_VIDES, recherche: criteres.recherche, effacer: true };
  if (r === 'appliquer') return { ...brouillon, statuts: STATUTS_FOURNISSEUR.filter((v) => brouillon.statuts.includes(v)) };
  return null;
}

// `ongletsPossibles` (achatscommun/onglets-possibles.js) : les onglets de fournisseur passent par l'écran Factures ; sans lui dans le menu, la liste garde l'ancienne fiche dans la page (repli).

/** Les critères de départ : ceux gardés dans l'onglet de la liste (formes vérifiées une à une), sinon vides. */
function criteresDepart(etat) {
  const c = etat?.criteres;
  if (!c || typeof c !== 'object') return { ...CRITERES_FOURNISSEURS_VIDES };
  const r = { ...CRITERES_FOURNISSEURS_VIDES };
  for (const cle of Object.keys(CRITERES_FOURNISSEURS_VIDES)) {
    if (typeof CRITERES_FOURNISSEURS_VIDES[cle] === 'boolean') r[cle] = c[cle] === true;
    else if (Array.isArray(CRITERES_FOURNISSEURS_VIDES[cle])) r[cle] = Array.isArray(c[cle]) ? c[cle].filter((x) => typeof x === 'string') : [];
    else r[cle] = typeof c[cle] === 'string' ? c[cle] : '';
  }
  r.statuts = r.statuts.filter((x) => STATUTS_FOURNISSEUR.includes(x));
  if (c.negociation === true && !r.statuts.length) r.statuts = [...STATUTS_VUE_NEGOCIATIONS]; // état d'onglet d'avant (case « En cours »)
  return r;
}

/**
 * Monte l'écran dans `conteneur`. Renvoie la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 * `lire`, `lireCouts` (le coût des hausses de tous les fournisseurs, lireCoutsFournisseurs), `depenses` (promesse des factures acceptées pour le total dépensé, ou null), `verifier`, `fiche` (promesse des données de la fiche, A53) se remplacent dans les tests.
 */
export function rendreEcran(conteneur, { lire = lireFournisseurs, gestesCreation = gestesFournisseur, verifier = verifierAcces, lireCouts = lireCoutsFournisseurs, negociationsLues = lireNegociationsFournisseurs, negociation = null, depenses = lireFacturesDepense, poidsADecider = lirePoidsADecider, detailsKanban = lireDetailsKanban, lireDetail = lireDetailNegociations, fiche = donneesFiche, ficheInitiale = null, ongletInitial = null, aller: allerInjecte = null, poste = null, lireLesAvoirs = lireAvoirsListe, lireLesAnnuels = lireAnnuelsListe, memoire = memoireFournisseurs, etatAdresse = null, etatDansAdresse = false } = {}) {
  // PERF1 · P1 : le dernier état lu de la liste (mémoire du module), montré tout de suite au retour dans l'onglet ; la liste est relue en arrière-plan.
  const cleMemoire = () => cleInstantane(clientBase(), 'fournisseurs-liste');
  const instantane = memoire?.retrouver(cleMemoire()) ?? null;
  let rLu = null; // la dernière lecture réussie des listes
  let luA = null;
  let relectureRatee = false;
  // Onglets à deux niveaux : avec un onglet de travail (`poste`), ouvrir un fournisseur = ouvrir SON onglet (même clé que depuis Factures) ; erreur ou sans onglet : la fiche dans la page (repli).
  const aller = allerInjecte ?? ((id, options) => {
    purgerAdresse(); // AM3c : une écriture d'adresse en attente (recherche) part avant de quitter la liste
    // 20/12/2026 : dans « Négociations », un fournisseur s'ouvre sur SES négociations, dans la page (adresse `liste/negociations/<id>`) ; l'onglet de sa fiche s'ouvre depuis « Fournisseurs » (et par « Fiche du fournisseur → »).
    if (id != null && !surNegociations && poste?.ouvrirOnglet && ongletsPossibles()) {
      try { garderEtat(true); poste.ouvrirOnglet(posteDeFournisseur(id, toutes.find((x) => String(x.fournisseurId) === String(id))?.nom)); return; } catch (e) { console.warn('Fournisseurs : onglet non ouvert', e?.message); }
    }
    allerParAdresse(id, options);
  });
  // A67 : change l'adresse (fiche `id`, ou la liste si `id` est null) ; l'écran suit l'adresse (ecrans.js → montrerFiche). Arrivé par « Négociations », on reste sur ses adresses.
  const allerParAdresse = (id, options) => naviguer(id == null ? routeDeLaListe() : `${routeDeLaListe()}/${encodeURIComponent(String(id))}`, id == null && etatDansAdresse ? { ...options, requete: requeteDeLEtat() } : options); // AM3c : revenir à la liste garde ses réglages dans l'adresse
  const routeDeLaListe = () => (surNegociations ? ROUTE_NEGOCIATIONS : ROUTE_LISTE);
  const garderEtat = (avecDefilement = false) => {
    try {
      poste?.garder?.({ surNegociations, vueNeg, poids: [...poids], vuePerso: Boolean(prefs.active()), tri: { ...tri }, criteres: JSON.parse(JSON.stringify(criteres)), deplies: [...deplies], defilement: avecDefilement ? Math.max(0, Math.round(conteneur.scrollTop)) : (poste?.etat?.defilement ?? 0) });
    } catch { /* l'état de l'onglet n'est pas gardé : la liste marche quand même */ }
  };
  const page = h('div', { class: 'page page-liste page-fournisseurs', dataset: { module: 'achats' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  const avisDecision = prendreAvisListe(); // ancienne adresse d'une négociation introuvable : la liste le dit (N5)
  const effacerAvisDecision = () => page.querySelector('[data-role="avis-negociation-introuvable"]')?.remove(); // l'avis ne suit pas la personne sur « Fournisseurs »
  let toutes = [];
  let essais = null; // A41 : fournisseurs d'essai ({ ids, sirens }) ou null
  // Onglets : les critères (recherche, filtres) sont gardés dans l'onglet de la liste (`poste.garder`) et repris au retour ; le tri a déjà sa préférence. Un état illisible = critères vides.
  let criteres = criteresDepart(poste?.etat);
  // Arriver sur `liste/negociations` coche les trois statuts « en cours » ; arriver sur `liste` retire le filtre de statut. Cocher ou décocher ne change JAMAIS l'adresse.
  let surNegociations = negociation === true;
  // Un onglet repris sur le même genre d'adresse garde le choix de la personne.
  if (typeof negociation === 'boolean' && (!poste?.etat?.criteres || poste.etat.surNegociations !== negociation)) criteres = { ...criteres, statuts: negociation ? [...STATUTS_VUE_NEGOCIATIONS] : [] };
  const vueFournie = () => vueParId(surNegociations ? 'negociations' : 'tous');
  const triDeLaVue = () => (vueFournie().tri ? { ...vueFournie().tri } : lireTriFournisseurs(lirePreference(PREFERENCE_TRI, '')));
  // Un onglet repris sur la même vue garde son tri ; revenir à la liste montre la vue fournie (jamais le tri d'une de « Mes vues »).
  let tri = (poste?.etat?.surNegociations === surNegociations && !poste.etat.vuePerso ? triLisible(poste.etat.tri) : null) ?? triDeLaVue();
  const COLONNES = [...COLONNES_DEPART];
  // Colonnes (par vue) et « Mes vues » : lecture facultative, la liste ne l'attend pas.
  const prefs = creerPreferencesListe({
    typeListe: TYPE_LISTE_FOURNISSEURS, colonnes: COLONNES, etatValide, nomsFournis: VUES_FOURNISSEURS.map((v) => v.nom), raisonIllisible: BULLE_VUE_ILLISIBLE, colonneTriee: () => tri.critere, vueFournie,
    depart: instantane?.valeur?.prefs ?? null,
    lireEtat: () => { const { recherche, ...filtresAjoutes } = criteres; return { typeListe: TYPE_LISTE_FOURNISSEURS, vue: vueFournie().id, filtresAjoutes, recherche, tri: { ...tri }, page: null }; },
  });
  /** Un des statuts de la vue décoché : la liste est filtrée, même sans filtre « ajouté ». */
  const statutsReduits = () => vueFournie().statuts.some((s) => !criteres.statuts.includes(s));
  const colonnesAffichees = () => prefs.ids().map((id) => COLONNES.find((c) => c.id === id)).filter(Boolean);
  /** « Tout effacer » : les filtres ajoutés partent, ceux de la vue reviennent. */
  const criteresDeLaVue = (recherche = '') => ({ ...CRITERES_FOURNISSEURS_VIDES, statuts: [...vueFournie().statuts], recherche });
  const deplies = new Set(Array.isArray(poste?.etat?.deplies) ? poste.etat.deplies.filter((x) => typeof x === 'string') : []); // fournisseurs dont « + N autres » est déplié (gardé d'une relecture à l'autre, et dans l'onglet)
  let defilementRepris = false;
  let fenetreOuverte = false;
  let creation = null; // A49 : les gestes de la création d'un fournisseur (lus après l'accès) ; null = pas encore lus ou illisibles (bouton grisé)
  let rafraichissement = 0; // numéro de la dernière lecture : une lecture plus ancienne qui arrive après est ignorée
  // Le coût des hausses est lu À PART, juste APRÈS l'affichage de la liste : `undefined` = en lecture (« … »), sinon { lecture, lignes } (cout-hausses-liste-donnees.js).
  // Relancé seulement à l'ouverture de l'écran (pas après chaque geste sur un IBAN) et par « Réessayer ».
  let couts; let numeroCouts = 0;
  // Chantier « Négociations » : les statuts des articles de chaque fournisseur sont lus À PART, après l'affichage de la liste, sur le modèle du coût des hausses : `undefined` = en lecture (« … »),
  // `null` = échec (« – ⓘ », le filtre ne s'applique pas), Map = lue (un fournisseur absent de la Map n'a aucun article avec un statut : « – ⓘ »).
  let negociations; let numeroNegociations = 0;
  // Arrivée directe sur un fournisseur (adresse avec son identifiant) : rien de ce qui est propre à la liste CACHÉE (totaux, coûts, statuts, poids, cartes) n'est lu tant qu'on reste sur sa fiche ;
  // tout part à la sortie (`reprendreListe`). Rien n'est rangé « lu » : ces états restent « en lecture ».
  let listeDifferee = ficheInitiale != null && ficheInitiale !== '';
  // « Poids € » (A par défaut) n'agit que sur « À décider » de la vue « Négociations » : en A, c'est la lecture ci-dessus (celle du menu) ; sinon une seconde Map, avec les mêmes trois états.
  let poids = poste?.etat?.surNegociations === true && negociation === true && Array.isArray(poste.etat.poids) ? poste.etat.poids.filter((x) => ['A', 'B', 'C'].includes(x)) : [...POIDS_DEPART];
  let candidats; let lectureCandidats = false; let negociationsPoids; let numeroPoids = 0;
  const poidsParDefaut = () => poids.length === 1 && poids[0] === 'A';
  const affichees = () => (surNegociations && !poidsParDefaut() ? negociationsPoids : negociations);
  // Kanban ou Liste : seulement dans la vue FOURNIE « Négociations » (une de « Mes vues » est une liste).
  let vueNeg = ['kanban', 'liste'].includes(poste?.etat?.vueNeg) ? poste.etat.vueNeg : lirePreference(PREFERENCE_VUE_NEGOCIATIONS, 'kanban') === 'liste' ? 'liste' : 'kanban';
  // AM3c : l'adresse (réglages lus d'un lien) l'emporte ENTIÈREMENT sur l'état gardé de l'onglet et sur les préférences, quand elle a au moins un réglage reconnu ; sinon l'écran d'avant.
  if (etatAdresse) { criteres = { ...etatAdresse.criteres }; tri = { ...etatAdresse.tri }; if (surNegociations) vueNeg = etatAdresse.vueNeg; }
  const requeteDeLEtat = () => requeteDeEtat({ criteres, tri, vueNeg }, surNegociations);
  // L'état de la liste est écrit dans l'adresse quand la liste est prête, sans entrée d'historique ; la recherche attend 0,4 s après la dernière frappe (ou la sortie du champ, ou Entrée).
  const DELAI_RECHERCHE = 400;
  let minuterieAdresse = null;
  let rechercheVue = criteres.recherche;
  let requeteEcrite = requeteDeLEtat(); // la dernière requête (canonique) que cet écran a mise dans l'adresse ou lue d'elle : ecrans.js la compare à une adresse arrivée d'ailleurs
  function ecrireAdresse() {
    if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; }
    if (!etatDansAdresse || !vivant || !zone || rLu === null) return;
    const s = segments(); // jamais d'écriture par-dessus une autre adresse (fiche ouverte, autre écran, vue changée pas encore suivie)
    const attendu = surNegociations ? ['achatsfournisseurs', 'liste', 'negociations'] : ['achatsfournisseurs', 'liste'];
    if (s.length !== attendu.length || attendu.some((x, i) => s[i] !== x)) return;
    requeteEcrite = requeteDeLEtat();
    remplacerAdresse(routeDeLaListe(), { requete: requeteEcrite });
  }
  function purgerAdresse() { if (minuterieAdresse !== null) ecrireAdresse(); }
  function synchroniserAdresse() {
    if (!etatDansAdresse) return;
    if (criteres.recherche !== rechercheVue) {
      rechercheVue = criteres.recherche;
      if (minuterieAdresse !== null) clearTimeout(minuterieAdresse);
      minuterieAdresse = setTimeout(ecrireAdresse, DELAI_RECHERCHE);
    } else ecrireAdresse();
  }
  const avecBascule = () => surNegociations && !prefs.active();
  const enKanban = () => avecBascule() && vueNeg === 'kanban';
  // Dates de contact des cartes : lues seulement en Kanban, une fois par lecture des statuts.
  let details; let detailsDe = null; let numeroDetails = 0;
  const ligneNegociation = (f) => { const m = affichees(); return m instanceof Map ? m.get(String(f.fournisseurId)) ?? null : null; };
  const valeurNegociationDe = (f) => (affichees() instanceof Map ? articlesAuxStatuts(ligneNegociation(f), STATUTS_EN_COURS) : null); // le tri : les trois statuts « en cours »
  const valeurNouvellesDe = (f) => ligneNegociation(f)?.inactivite?.jours ?? null;
  // « Avoir envisageable » : une seule lecture pour toute la liste, faite à la demande (`undefined` = pas encore lue) et refaite avec les négociations.
  let avoirs;
  let lectureAvoirs = null;
  let numeroAvoirs = 0;
  function lancerAvoirs() {
    const numero = ++numeroAvoirs;
    lectureAvoirs = (async () => {
      let r;
      try { r = await lireLesAvoirs(); } catch { r = { lecture: 'panne' }; }
      if (!vivant || numero !== numeroAvoirs) return;
      avoirs = r;
      dessinerZone();
    })();
    return lectureAvoirs;
  }
  const assurerAvoirs = () => lectureAvoirs ?? lancerAvoirs();
  function avoirDe(f) {
    const l = ligneNegociation(f);
    const ids = [...(l?.statuts.a_negocier ?? []), ...(l?.statuts.en_negociation ?? [])].map((a) => a.id);
    return avoirDeListe(ids, avoirs, l?.statuts.a_decider.length ? TEXTES_AVOIR.aDecider : TEXTES_AVOIR.sansNegociationFournisseur);
  }
  const valeurAvoirDe = (f) => (avoirs ? avoirDe(f).total : null);
  // « Coût de la hausse récente » : les carnets des négociations ouvertes et les coûts des hausses « à décider », relus quand les négociations affichées changent.
  const suivi = suiviADecider({ lire: lireLesAnnuels, surLu: () => { if (vivant) dessinerZone(); } });
  function assurerRecents() {
    const m = affichees();
    if (!(m instanceof Map)) return Promise.resolve();
    return suivi.assurer(m, [...m.values()].flatMap((l) => (l.statuts?.a_decider ?? []).map((a) => a.id)));
  }
  /** La case d'un fournisseur ; null = en lecture. */
  const recentDe = (f) => (suivi.lus() === undefined ? null : coutRecent(ligneNegociation(f), suivi.ouverts(), suivi.lus()));
  const valeurRecentDe = (f) => (affichees() instanceof Map ? recentDe(f)?.total ?? null : null);
  const recentUtile = () => enKanban() || ['recent', 'priorite'].includes(tri.critere) || colonneFiltreeFournisseur(criteres, 'recent') || colonnesAffichees().some((c) => c.id === 'recent');
  const recentsEnPanne = () => [suivi.ouverts(), suivi.lus()].some((x) => x?.lecture === 'panne');
  const relireRecents = () => { suivi.oublier(); dessinerZone(); };
  // N4 : le tri « à relancer d'abord » (à relancer, puis une hausse à décider, puis le coût de la hausse récente) ; pas encore lu : 0 (le tri se refait à sa lecture).
  const valeurPrioriteDe = (f) => (affichees() instanceof Map ? prioriteFournisseur(ligneNegociation(f), valeurRecentDe(f)) : null);
  const articlesDe = (f) => (affichees() instanceof Map ? articlesCherchables(ligneNegociation(f)) : []);
  const lectureNegociations = () => (affichees() === undefined ? 'attente' : affichees() instanceof Map ? 'lues' : 'echec');
  // Kanban : UNE carte par fournisseur, dans la colonne de son étape la plus avancée ; si cette colonne est décochée dans « Statut », la carte n'est pas montrée.
  const dansUneColonneCochee = (f) => { const c = ligneNegociation(f)?.colonne; return Boolean(c) && (!criteres.statuts.length || criteres.statuts.includes(c)); };
  const trier = () => {
    const lignes = trierFournisseurs(filtrerFournisseurs(garderFavoris(toutes, criteres, (f) => estFavori(GENRE_ENTREPRISE, f.siren)), criteres, (f) => valeurCoutDe(f), ligneNegociation, lectureNegociations(), articlesDe, valeurRecentDe), tri, valeurCoutDe, valeurTotalDe, valeurNegociationDe, valeurNouvellesDe, valeurAvoirDe, valeurPrioriteDe, valeurRecentDe);
    return enKanban() && affichees() instanceof Map ? lignes.filter(dansUneColonneCochee) : lignes;
  };
  const coutDe = (f, annee = ANNEE_COUT_DEFAUT) => coutFournisseur(couts, f.fournisseurId, annee);
  const valeurCoutDe = (f, annee = ANNEE_COUT_DEFAUT) => valeurCout(coutDe(f, annee));
  // Total dépensé : les factures acceptées sont lues À PART, après l'affichage de la liste (`undefined` = en lecture, `null` = échec) ; la période du filtre est appliquée ici, sans relecture.
  let facturesDepense; let numeroDepenses = 0; let totauxCache = null;
  const totaux = () => {
    if (!Array.isArray(facturesDepense)) return facturesDepense; // undefined (en lecture), 'panne' ou 'trop'
    if (periodeInversee(criteres)) return 'bornes';
    const cle = `${criteres.periodeDe}|${criteres.periodeA}|${criteres.periodeToutes === true}|${dateJourFichier()}`; // le jour change la fenêtre des 12 mois glissants
    if (totauxCache?.cle !== cle || totauxCache.source !== facturesDepense) totauxCache = { cle, source: facturesDepense, valeur: totauxPeriode(facturesDepense, criteres) };
    return totauxCache.valeur;
  };
  const valeurTotalDe = (f) => valeurTotal(totaux(), f.fournisseurId);
  /** `garder` (PERF1 · P1, relecture d'arrière-plan) : les totaux affichés restent le temps de lire, et la zone n'est redessinée que s'ils ont changé. */
  function lancerDepenses({ garder = false } = {}) {
    if (listeDifferee) return;
    const numero = ++numeroDepenses;
    const ep = memoire?.epoque();
    const avant = facturesDepense;
    if (!garder || avant === undefined) facturesDepense = undefined;
    void (async () => {
      let r = null;
      try { r = await depenses(); } catch { r = null; }
      if (!vivant || numero !== numeroDepenses) return;
      const lu = Array.isArray(r) || r === 'trop' ? r : 'panne';
      if (garder && lu === 'panne' && avant !== undefined) return; // relecture ratée : les totaux affichés restent
      facturesDepense = lu;
      garderInstantane(ep);
      if (garder && memesDonnees(avant, lu)) return;
      dessinerZone();
    })();
  }
  /** `garder` : relecture au retour d'une fiche : les nombres affichés restent le temps de lire, et la table n'est redessinée que s'ils ont changé (le focus reste sur le nom). */
  function lancerNegociations({ garder = false } = {}) {
    if (listeDifferee) return;
    const numero = ++numeroNegociations;
    const ep = memoire?.epoque();
    const avant = garder ? negociations : undefined;
    negociations = avant;
    if (lectureAvoirs) void lancerAvoirs(); // un geste a pu changer les montants
    void (async () => {
      let r = null;
      try { r = await negociationsLues(); } catch { r = null; }
      if (!vivant || numero !== numeroNegociations) return;
      if (garder && !(r instanceof Map) && avant instanceof Map) return; // PERF1 · P1 : relecture ratée : les négociations affichées restent
      negociations = r instanceof Map ? r : null;
      garderInstantane(ep);
      annoncerCompteur(CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS, nombreFournisseursEnCours(negociations)); // le chiffre du menu suit la liste (même calcul) ; non lu : aucun chiffre
      if (!poidsParDefaut() && candidats) lancerNegociationsPoids({ garder });
      // Au retour d'une fiche, les cartes relisent aussi leurs montants et leurs dates (un contact ou un prix convenu ne change pas toujours les statuts).
      if (avant instanceof Map && negociations && JSON.stringify([...avant].sort()) === JSON.stringify([...negociations].sort())) { if (recentUtile()) void assurerRecents(); if (enKanban() || detailsDe) { detailsDe = null; lancerDetails({ garder: true }); } return; }
      const nom = garder ? document.activeElement?.dataset?.fournisseur : undefined;
      dessinerZone();
      if (nom) [...page.querySelectorAll('[data-action="ouvrir-fiche"]')].find((b) => b.dataset.fournisseur === nom)?.focus();
    })();
  }
  function lancerNegociationsPoids({ garder = false } = {}) {
    const numero = ++numeroPoids;
    if (!garder) negociationsPoids = undefined;
    if (candidats?.etat !== 'ok') return;
    void (async () => {
      let r = null;
      try { r = await negociationsLues(undefined, { aDeciderIds: [...candidats.classes].filter(([, c]) => !poids.length || poids.includes(c)).map(([id]) => id) }); } catch { r = null; }
      if (!vivant || numero !== numeroPoids) return;
      negociationsPoids = r instanceof Map ? r : null;
      dessinerZone();
    })();
  }
  /** Les poids des « À décider » : lus seulement dans la vue « Négociations ». */
  /** `garder` (PERF1 · P1, relecture Fable) : relecture au retour depuis l'instantané : les poids affichés restent (aussi si la lecture échoue), redessin seulement s'ils ont changé. */
  function lancerCandidats({ garder = false } = {}) {
    if (listeDifferee || lectureCandidats || !surNegociations) return;
    lectureCandidats = true;
    const ep = memoire?.epoque();
    const avant = candidats;
    void (async () => {
      let r = null;
      try { r = await poidsADecider(); } catch { r = null; }
      lectureCandidats = false;
      if (!vivant) return;
      if (garder && avant?.etat === 'ok' && r?.etat !== 'ok') return;
      const lu = r ?? { etat: 'erreur', classes: new Map() };
      if (garder && memesDonnees(avant, lu)) return;
      candidats = lu;
      garderInstantane(ep);
      if (candidats.etat !== 'ok') poids = [...POIDS_DEPART];
      else if (!poidsParDefaut()) lancerNegociationsPoids();
      dessinerZone();
    })();
  }
  let derniereCarte = null;
  const reperer = (carte) => ({ fournisseur: carte.dataset.fournisseur, colonne: carte.closest('[data-colonne]')?.dataset.colonne });
  const carteDe = ({ fournisseur, colonne }) => page.querySelector(`.colonne[data-colonne="${colonne}"] .carte-negociation[data-fournisseur="${CSS.escape(fournisseur)}"]`);
  function lancerDetails({ garder = false } = {}) {
    const map = affichees();
    if (!(map instanceof Map) || detailsDe === map) return;
    detailsDe = map;
    const numero = ++numeroDetails;
    const ep = memoire?.epoque();
    if (!garder) details = undefined;
    void (async () => {
      let r = null;
      try { r = await detailsKanban(map); } catch { r = null; }
      if (!vivant || numero !== numeroDetails) return;
      if (garder && r === null && details) return; // PERF1 · P1 : relecture ratée : les montants affichés restent
      const pareil = garder && memesDonnees(details, r);
      details = r;
      garderInstantane(ep);
      if (pareil) return;
      dessinerZone();
    })();
  }
  const comboDuPoids = comboPoids({ choisis: POIDS_DEPART, surChange: (classes) => { poids = classes; if (!poidsParDefaut()) lancerNegociationsPoids(); dessinerZone(); } });
  const zonePoids = h('span', { class: 'zone-poids' });
  const zoneBascule = h('span', { class: 'zone-bascule' });
  const raisonColonnes = h('span', { dataset: { role: 'colonnes-grisees' } });
  /** La barre de la vue « Négociations » : « Poids € », « Kanban | Liste » ; « Colonnes » grisé en Kanban, avec sa raison. */
  function majBarreNegociations() {
    zonePoids.hidden = !surNegociations;
    if (surNegociations) {
      if (candidats === undefined) lancerCandidats();
      comboDuPoids.maj({ choisis: poids, comptes: comptesPoids([...(candidats?.classes.values() ?? [])]), enCours: !candidats, desactive: Boolean(candidats) && candidats.etat !== 'ok',
        raison: candidats?.etat === 'erreur' ? TEXTE_POIDS_ERREUR : TEXTE_POIDS_INDISPONIBLE, reessayer: candidats?.etat === 'erreur' ? () => { candidats = undefined; dessinerZone(); } : null });
    }
    zoneBascule.hidden = !avecBascule();
    const signature = `${avecBascule()}|${vueNeg}`;
    if (zoneBascule.dataset.signature !== signature) {
      zoneBascule.dataset.signature = signature;
      const avaitFocus = zoneBascule.contains(document.activeElement);
      remplir(zoneBascule, avecBascule() ? basculeVues({ vues: [['kanban', 'Kanban', 'square-kanban'], ['liste', 'Liste', 'list']], courante: vueNeg,
        surChangement: (v) => { vueNeg = v; ecrirePreference(PREFERENCE_VUE_NEGOCIATIONS, v); dessinerZone(); } }) : null);
      if (avaitFocus) zoneBascule.querySelector('[aria-pressed="true"]')?.focus();
    }
    const grise = enKanban();
    const colonnes = prefs.bouton.querySelector('button');
    colonnes.disabled = grise;
    colonnes.title = grise ? RAISON_COLONNES_KANBAN : '';
    if (grise !== (raisonColonnes.firstChild !== null)) remplir(raisonColonnes, grise ? iconeInfo(RAISON_COLONNES_KANBAN, 'Colonnes') : null);
  }

  /** `garder` (PERF1 · P1, relecture d'arrière-plan) : les montants affichés restent le temps de lire, et la zone n'est redessinée que s'ils ont changé. */
  function lancerCouts({ garder = false } = {}) {
    if (listeDifferee) return;
    const numero = ++numeroCouts;
    const ep = memoire?.epoque();
    const avant = couts;
    if (!garder || avant === undefined) couts = undefined;
    void (async () => {
      let r;
      try { r = await lireCouts(); } catch { r = null; }
      if (!vivant || numero !== numeroCouts) return;
      if (garder && r?.lecture !== 'ok' && avant?.lecture === 'ok') return; // relecture ratée : les montants affichés restent
      couts = r ?? { lecture: 'panne', lignes: [] };
      completerColonnes(COLONNES, couts);
      garderInstantane(ep);
      if (garder && memesDonnees(avant, couts)) return;
      dessinerZone(); // la zone se redessine sur place (la barre de recherche garde son curseur)
    })();
  }

  /** Range le dernier état lu dans la mémoire du module (PERF1 · P1). Les lectures en cours (undefined) ne sont pas gardées : elles seront relues au retour. */
  // Relecture Fable : les échecs ne sont jamais rangés (au retour, ce qui a échoué est relu comme au premier passage) ; `ep` = l'époque notée au départ d'une
  // lecture à part, qui doit être celle de la lecture principale (une lecture partie avant une écriture n'est jamais rangée).
  let epoqueLecture;
  function garderInstantane(ep) {
    if (!rLu || (ep !== undefined && ep !== epoqueLecture)) return;
    memoire?.garder(cleMemoire(), { r: rLu, creation, couts: couts?.lecture === 'ok' ? couts : undefined, facturesDepense: Array.isArray(facturesDepense) || facturesDepense === 'trop' ? facturesDepense : undefined,
      negociations: negociations instanceof Map ? negociations : undefined, candidats: candidats?.etat === 'ok' ? candidats : undefined, details: details ?? undefined,
      prefs: prefs.instantane() ?? instantane?.valeur?.prefs ?? null }, { epoque: epoqueLecture, lueA: luA });
  }
  /** L'avis de lecture : le message de la lecture, suivi (relecture ratée) de la phrase « Données de HH:MM, relecture impossible. » (repère commun relecture-impossible). */
  function majAvis(message) {
    if (!avis) return;
    const morceaux = [message || null, relectureRatee ? h('span', { dataset: { role: 'relecture-impossible' } }, texteRelectureImpossible(luA)) : null].filter(Boolean);
    remplir(avis, ...morceaux.flatMap((m, i) => (i === 0 ? [m] : [' ', m])));
    avis.hidden = morceaux.length === 0;
  }

  // Le titre est le bouton « Vue ▾ » : un seul élément, redessiné quand la vue ou « Mes vues » changent.
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  let titreDessine = '';
  function majTitre() {
    const perso = prefs.active();
    const fournies = VUES_FOURNISSEURS.map((v) => ({ id: v.id, nom: v.nom, nombre: v.id === 'negociations' ? nombreFournisseursEnCours(negociations instanceof Map ? negociations : null) ?? undefined : undefined }));
    const signature = JSON.stringify([perso?.nom ?? null, vueFournie().id, fournies]);
    if (signature === titreDessine) return; // le bouton n'est refait que si ce qu'il montre change (le menu ouvert garde son ancre)
    titreDessine = signature;
    const avaitFocus = zoneTitre.contains(document.activeElement) && document.activeElement?.dataset?.action === 'ouvrir-vues';
    remplir(zoneTitre, boutonVue({ nom: perso?.nom ?? vueFournie().nom, groupes: () => [{ titre: 'Vues fournies', vues: fournies }, prefs.groupeMesVues()], courante: perso?.id ?? vueFournie().id,
      surChoix: (id) => choisirVue(id), surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }),
    iconeInfo(TEXTE_EXPLICATION, 'fournisseurs et IBAN lus sur leurs factures'));
    if (avaitFocus) zoneTitre.querySelector('button')?.focus();
  }
  const entete = (compteurListe = null, actions = []) => { majTitre(); return enteteListe({ titre: zoneTitre, compteur: compteurListe, actions }); };

  /** Choix dans « Vue ▾ » : une vue fournie (son adresse) ou une des « Mes vues » (sa vue fournie de départ, ses filtres, son tri, ses colonnes). La recherche reste. */
  function choisirVue(id) {
    const perso = estIdDeVuePerso(id) ? prefs.vuePerso(id) : null;
    const fournie = vueParId(perso ? perso.etat.vue : id);
    if (!fournie) return;
    const change = surNegociations !== (fournie.id === 'negociations');
    prefs.activer(perso);
    if (change) poids = [...POIDS_DEPART];
    surNegociations = fournie.id === 'negociations';
    if (change) effacerAvisDecision();
    if (perso) {
      criteres = criteresDepart({ criteres: { ...perso.etat.filtresAjoutes, recherche: criteres.recherche } });
      tri = triRetire(perso.etat.tri) ? triDeLaVue() : { ...perso.etat.tri }; // un tri retiré (« Surcoût sur un an ») : celui de la vue de départ
    } else {
      criteres = { ...criteres, statuts: [...fournie.statuts] };
      tri = triDeLaVue();
    }
    choixTri?.maj(tri.critere, tri.sens);
    majTitre(); dessinerZone();
    if (change) { naviguer(surNegociations ? ROUTE_NEGOCIATIONS : ROUTE_LISTE, { remplacer: true }); ecrireAdresse(); } // l'écran n'est pas remonté ; le menu suit ; l'adresse de la nouvelle vue dit l'état
    zoneTitre.querySelector('button')?.focus();
  }
  prefs.ecouter((quoi) => {
    if (!vivant) return;
    if (quoi === 'vue-retiree') { tri = triDeLaVue(); choixTri?.maj(tri.critere, tri.sens); }
    garderInstantane(); // relecture Fable : les colonnes et vues suivent dans l'instantané
    majTitre(); dessinerZone();
  });

  /** Le rond qui tourne : « Vérification de l’accès à la base… » pendant la vérification, puis « Chargement des fournisseurs… » pendant la lecture (PERF1 · P1, comme la liste Articles). */
  function montrerChargement(texte = TEXTE_CHARGEMENT) {
    quitterPageTot();
    remplir(page, entete(), h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte)));
  }
  function montrerAcces(etat) {
    quitterPageTot(); zone = null; anticipation = null;
    remplir(page, entete(), h('p', { class: 'aide' }, AIDE), carteAcces(etat, (forcer) => demarrer(forcer)));
  }
  function montrerErreur() {
    quitterPageTot(); zone = null;
    remplir(page, entete(), h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, MESSAGE_ERREUR_LECTURE),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
  }

  /** Vérifie l'accès (réglages + badge), puis lit les données. */
  async function demarrer(forcer = false, enArrierePlan = false) {
    // PERF1 · P1 : avec un instantané, la liste est déjà affichée : ni rond ni texte de chargement, la lecture se fait en arrière-plan.
    if (!enArrierePlan) montrerChargement();
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { memoire?.oublier(cleMemoire()); zone = null; montrerAcces(etat); return; }
    // L'écran Négociations d'un fournisseur demandé par l'adresse : ses lectures partent tout de suite, sans attendre la liste.
    if (surNegociations && ficheVoulue !== null && !zone) ouvrirAvantLaListe(ficheVoulue);
    prefs.charger();
    void chargerFavoris();
    await charger(enArrierePlan, enArrierePlan);
  }

  /** Lit les listes. `silencieux` : après une écriture, sans écran de chargement ni message d'erreur (la liste affichée reste). */
  async function charger(silencieux = false, arrierePlan = false) {
    const numero = ++rafraichissement;
    if (!zone) silencieux = false; // rien à garder à l'écran (un geste fait avant l'arrivée de la liste) : la lecture compte comme la première
    if (!silencieux && !ficheSeule()) montrerChargement(TEXTE_CHARGEMENT_FOURNISSEURS);
    const ep = memoire?.epoque();
    let r;
    try { r = await lire(); } catch (e) {
      if (!vivant || numero !== rafraichissement) return;
      if (e?.code === 'reconnexion' && arrierePlan) { memoire?.oublier(cleMemoire()); zone = null; montrerAcces('reconnexion'); return; }
      if (silencieux && arrierePlan && avis) { relectureRatee = true; majAvis(rLu?.message); return; } // PERF1 · P1 : le dernier état reste, avec son heure (après le message de lecture)
      if (silencieux) return;
      if (e?.code === 'reconnexion') montrerAcces('reconnexion'); else montrerErreur();
      return;
    }
    if (!vivant || numero !== rafraichissement) return;
    if (!creation) { try { creation = await gestesCreation(); noterBaseSupabase(creation?.supabase === true); } catch { creation = null; } }
    if (!vivant || numero !== rafraichissement) return;
    const etaitRatee = relectureRatee;
    const pareil = arrierePlan && memesDonnees(r, rLu);
    rLu = r; luA = Date.now(); relectureRatee = false; epoqueLecture = ep;
    garderInstantane();
    if (arrierePlan) {
      // PERF1 · P1 : les lectures « à part » sont relues aussi, sans effacer ce qui est affiché ; la liste n'est redessinée que si elle a changé.
      lancerDepenses({ garder: true }); lancerCouts({ garder: true }); lancerNegociations({ garder: true });
      if (candidats?.etat === 'ok') lancerCandidats({ garder: true }); // relecture Fable : les poids des « À décider » aussi
      if (pareil) { if (etaitRatee) majAvis(r.message); return; }
    }
    toutes = fournisseursDepuis(lignesIban(r.file), r.fournisseurs, r.nomsCourts ?? null, r.comptes ?? null);
    essais = r.essais ?? null;
    if (silencieux && zone) { majAvis(r.message); dessinerZone(); return; }
    dessinerPage(r.message);
  }

  // ---- la page (après une lecture réussie)
  let zone = null; let compteur = null; let phrase = null; let suitePhrase = null; let boutonExport = null; let etiquetteExport = null; let zonePastilles = null; let boutonFiltres = null; let barre = null; let avis = null; let champRecherche = null;

  function majFiltres() {
    const ajoutes = criteresAjoutes(criteres, vueFournie());
    const n = nombreFiltresFournisseurs(ajoutes);
    const coches = criteres.statuts.length;
    remplir(boutonFiltres, icone('funnel', { taille: 16 }), 'Filtres', enKanban() && coches ? ` · ${coches} statut${coches > 1 ? 's' : ''}` : null, n ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
    remplir(zonePastilles,
      pastillesFournisseurs(ajoutes).map((p) => h('span', { class: 'pastille-filtre' }, libellePastille(p),
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => { criteres = retirerCritereFournisseur(criteres, p); dessinerZone(); } }, icone('x', { taille: 12 })))),
      n > 1 || statutsReduits() ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => { criteres = criteresDeLaVue(criteres.recherche); dessinerZone(); } }, 'Tout effacer') : null);
  }

  /** A49 : « + Fournisseur » (le même geste que « + Nouveau » du menu). SIREN déjà connu : « Ouvrir sa fiche » cherche sa ligne. La liste est relue par `surFournisseurCree`. */
  async function nouveauFournisseur() {
    if (fenetreOuverte || !creation || creation.supabase) return;
    fenetreOuverte = true;
    try {
      await creerFournisseur({ gestes: creation, ouvrirExistant });
    } finally { fenetreOuverte = false; }
  }

  /** « Ouvrir sa fiche » (SIREN déjà connu), depuis le bouton du milieu comme depuis « + Nouveau » quand la liste est affichée. */
  function ouvrirExistant(id) {
    if (poste?.ouvrirOnglet && ongletsPossibles()) { aller(id); return; } // avec les onglets : « Ouvrir sa fiche » ouvre l'onglet du fournisseur
    const f = toutes.find((x) => x.fournisseurId === id);
    choisirVue('tous'); // la ligne cherchée n'est pas forcément dans « Négociations »
    criteres = criteresDeLaVue(f ? (f.siren ?? f.nom ?? '') : '');
    if (champRecherche) champRecherche.value = criteres.recherche;
    dessinerZone();
  }

  /** Le bouton jaune « + Fournisseur » d'une liste vide ; chez Supabase, grisé avec sa raison dessous (lisible au toucher). */
  function blocPlus() {
    const bloque = !creation || creation.supabase === true;
    const raison = creation?.supabase ? RAISON_SUPABASE : null;
    // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
    const b = h('button', { occupe: false, type: 'button', class: 'bouton bouton-principal', disabled: bloque, title: raison, dataset: { action: 'nouveau-fournisseur' }, onclick: () => nouveauFournisseur() },
      icone('plus', { taille: 16 }), LIBELLE_PLUS);
    feuilleCommune(); // la raison s'écrit sous le bouton, même sans pastille sur la page
    return raison ? h('span', { class: 'bloc-plus-grise' }, b, h('span', { class: 'aide', dataset: { role: 'raison-plus' } }, raison)) : b;
  }

  /** Ce qu'on sait de la date d'un IBAN : vérifié le…, sinon vu le… */
  const dateIban = (l) => (l.vuLe ? `vu le ${dateFr(l.vuLe)}` : '');


  /** Total dépensé : « … » pendant la lecture, « 0 € » sans facture sur la période, « – ⓘ » avec sa raison quand le montant n'est pas lu ou pas calculable. */
  function celluleTotalDepense(f) {
    const c = celluleTotal(totaux(), f.fournisseurId);
    if (c.etat === 'lecture') return h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_TOTAL_EN_LECTURE, dataset: { role: 'total-lecture' } }, '…');
    const bulle = { 'non-lu': BULLE_TOTAL_NON_LU, trop: BULLE_TOTAL_TROP, bornes: BULLE_TOTAL_BORNES, 'non-calculable': BULLE_TOTAL_NON_CALCULABLE }[c.etat];
    if (bulle) return valeurManquante(bulle, 'Total dépensé');
    const montant = h('span', { dataset: { role: 'total-montant' } }, formater(c.montant, 'euros2'));
    return c.sansDate > 0 || c.apres > 0 ? [montant, ' ', h('span', { dataset: { role: 'total-sans-date' } }, iconeInfo(bulleNonComptees(c), 'Total dépensé : factures non comptées'))] : montant;
  }

  /** « Négociations » : « … » pendant la lecture, une ligne par statut présent, « – ⓘ » avec sa raison sinon (lecture en échec, ou aucun article). */
  function celluleNegociation(f) {
    if (affichees() === undefined) return h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_NEGOCIATIONS_EN_LECTURE, dataset: { role: 'negociation-lecture' } }, '…');
    if (!(affichees() instanceof Map)) return valeurManquante(BULLES_NEGOCIATION.echec, 'Négociations');
    const lignes = lignesStatuts(ligneNegociation(f));
    if (!lignes.length) return valeurManquante(BULLES_NEGOCIATION.aucune, 'Négociations');
    return h('span', { class: 'sn-statuts', dataset: { role: 'negociation-statuts' } }, lignes.map((l) => h('span', { class: 'sn-statut', dataset: { statut: l.statut } }, l.texte)));
  }

  /** « Sans nouvelles depuis » : « 5 jours » ou « ⚠ 9 jours · à relancer » (à partir de 7 jours), avec la date de la dernière nouvelle dessous ; « – ⓘ » sans négociation ouverte ou si une date est illisible. */
  function celluleNouvelles(f) {
    if (affichees() === undefined) return h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_NEGOCIATIONS_EN_LECTURE, dataset: { role: 'nouvelles-lecture' } }, '…');
    const l = ligneNegociation(f);
    const i = l?.inactivite;
    if (!i) {
      const bulle = !(affichees() instanceof Map) || l?.nombre > 0 ? BULLE_SANS_NOUVELLES_ILLISIBLE : l?.statuts.a_decider.length ? BULLES_NEGOCIATION.rienARelancer : BULLE_SANS_NEGOCIATION_OUVERTE;
      return valeurManquante(bulle, 'Sans nouvelles depuis');
    }
    return [h('span', { class: `sn-jours${i.aRelancer ? ' sn-relancer' : ''}`, dataset: { role: 'nouvelles-jours' } }, texteSansNouvelles(i)),
      h('span', { class: 'aide sn-detail', dataset: { role: 'nouvelles-detail' } }, detailSansNouvelles(i))];
  }

  /** N4 « Où on en est » : « ⚠ à relancer (N j) », « N à décider », « N à négocier », « N en négociation », « fermé le jj/mm » (tout est réglé) ; « … » pendant la lecture, « – ⓘ » sans négociation. */
  function celluleOu(f) {
    if (affichees() === undefined) return h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_NEGOCIATIONS_EN_LECTURE, dataset: { role: 'ou-lecture' } }, '…');
    if (!(affichees() instanceof Map)) return valeurManquante(BULLES_NEGOCIATION.echec, LIBELLE_OU);
    const ou = ouOnEnEst(ligneNegociation(f));
    if (!ou) return valeurManquante(BULLES_NEGOCIATION.aucune, LIBELLE_OU);
    return h('span', { class: 'ou-statuts', dataset: { role: 'ou-statuts' } },
      ou.relancer !== null ? h('span', { class: 'pastille-relancer', dataset: { role: 'ou-relancer' } }, `⚠ à relancer (${ou.relancer} j)`) : null,
      ou.pastilles.map((p) => h('span', { class: 'pastille-ou', dataset: { statut: p.statut } }, p.texte)),
      ou.ferme ? h('span', { class: 'pastille-ou', dataset: { statut: 'termine', role: 'ou-ferme' } }, 'fermé le ', ou.ferme.le ? jjmmDe(ou.ferme.le) : valeurManquante(BULLES_FERMETURE.inconnue, 'Date de fermeture')) : null);
  }

  /** « Avoir envisageable » : « … » pendant les lectures, le montant, sinon « – ⓘ » avec sa raison. */
  function celluleRecent(f) {
    if (affichees() === null) return valeurManquante(BULLES_NEGOCIATION.echec, TEXTES_COUT_RECENT.libelle);
    return celluleCoutRecent(affichees() === undefined ? null : recentDe(f));
  }
  function celluleAvoir(f) {
    if (affichees() === null) return valeurManquante(BULLES_NEGOCIATION.echec, TEXTES_AVOIR.libelle);
    if (affichees() === undefined || avoirs === undefined) return h('span', { class: 'sf-lecture', role: 'status', title: TEXTE_NEGOCIATIONS_EN_LECTURE, dataset: { role: 'avoir-lecture' } }, '…');
    return celluleAvoirListe(avoirDe(f));
  }

  function ligneTableau(f) {
    const deplie = deplies.has(f.cle);
    const autres = f.autres > 0 ? h('button', {
      type: 'button', class: 'bouton-autres-iban', 'aria-expanded': deplie ? 'true' : 'false', dataset: { action: 'autres-iban' },
      onclick: () => { if (deplie) deplies.delete(f.cle); else deplies.add(f.cle); dessinerZone(); },
    }, texteAutres(f.autres)) : null;
    const factures = f.nbFactures === null ? valeurManquante(BULLES_LISTE_FOURNISSEURS.factures, 'Factures') : [String(f.nbFactures), f.derniere ? h('span', { class: 'aide' }, ` · dernière le ${dateFr(f.derniere)}`) : null];
    const trouve = criteres.recherche && affichees() instanceof Map ? articleTrouve(f, criteres.recherche, articlesCherchables(ligneNegociation(f))) : null; // N4 : « article : … » quand la recherche a trouvé le fournisseur par un de ses articles
    const cellules = {
      fournisseur: () => h('td', { dataset: { libelle: 'Fournisseur' } }, h('button', {
        type: 'button', class: 'cellule-nom lien-fiche', dataset: { action: 'ouvrir-fiche', fournisseur: f.fournisseurId }, title: 'Ouvrir la fiche',
        'aria-label': `Ouvrir la fiche de ${f.nom ?? 'ce fournisseur'}`, onclick: () => { if (f.fournisseurId) aller(f.fournisseurId); },
      }, h('span', { title: libelleAvecSurvol(f.nomCourt, f.nom ?? '').titre || null }, f.nomCourt || (f.nom ?? '—'))), etoileFavori(GENRE_ENTREPRISE, f.siren, f.nom ?? 'ce fournisseur'), estEssai(essais, { siren: f.siren }) ? [' ', etiquetteTest()] : null, h('span', { class: 'aide', dataset: { role: 'siren' } }, ' · SIREN ', f.siren ?? valeurManquante(BULLES_LISTE_FOURNISSEURS.siren, 'SIREN')),
        trouve ? h('span', { class: 'aide article-trouve', dataset: { role: 'article-trouve' } }, `article : ${trouve}`) : null),
      iban: () => h('td', { class: 'col-iban', dataset: { libelle: 'IBAN' } }, f.montre
        ? [h('span', { class: 'iban-complet', dataset: { role: 'iban-montre' } }, ibanLisible(f.montre.iban)), autres]
        // Règle du 02/12/2026 : « – » suivi d'un ⓘ qui dit pourquoi (aucun IBAN lu sur les factures de ce fournisseur).
        : valeurManquante(BULLES_LISTE_FOURNISSEURS.sansIban, 'IBAN')),
      factures: () => h('td', { class: 'col-factures', dataset: { libelle: 'Factures' } }, factures),
      total: () => h('td', { class: 'col-total', dataset: { libelle: 'Total dépensé', role: 'total-fournisseur' } }, celluleTotalDepense(f)),
      negociation: () => h('td', { class: 'col-negociation', dataset: { libelle: 'Négociations', role: 'negociation-fournisseur' } }, celluleNegociation(f)),
      nouvelles: () => h('td', { class: `col-nouvelles${ligneNegociation(f)?.inactivite?.aRelancer ? ' col-nouvelles-relancer' : ''}`, dataset: { libelle: 'Sans nouvelles depuis', role: 'nouvelles-fournisseur' } }, celluleNouvelles(f)),
      ou: () => h('td', { class: 'col-ou', dataset: { libelle: LIBELLE_OU, role: 'ou-fournisseur' } }, celluleOu(f)),
      recent: () => h('td', { class: 'col-cout', dataset: { libelle: TEXTES_COUT_RECENT.libelle, role: 'recent-fournisseur' } }, celluleRecent(f)),
      avoir: () => h('td', { class: 'col-avoir', dataset: { libelle: TEXTES_AVOIR.libelle, role: 'avoir-liste-fournisseur' } }, celluleAvoir(f)),
    };
    const celluleColonneCout = (c) => h('td', { class: 'col-cout', dataset: { libelle: c.libelle, role: 'cout-fournisseur', annee: c.cout } }, celluleCout(coutDe(f, c.cout), c.cout));
    const colonnes = colonnesAffichees();
    // Règle « fiche = vue table » (29/11/2026, PR 840) : un clic n'importe où sur la ligne ouvre la fiche ; un clic sur un bouton ou un lien de la ligne
    // (« + N autres », le nom) garde son propre geste. Le bouton du nom reste le chemin au clavier (la ligne n'a pas de tabindex).
    const rangs = [h('tr', {
      class: 'ligne-liste ligne-ouvrable', dataset: { cle: f.cle },
      onclick: (e) => { if (f.fournisseurId && !e.target.closest('a, button, input, select, textarea, label')) aller(f.fournisseurId); },
    },
      colonnes.map((c) => (c.cout ? celluleColonneCout(c) : cellules[c.id]())),
    )];
    if (deplie && colonnes.some((c) => c.id === 'iban')) {
      rangs.push(h('tr', { class: 'ligne-ibans' }, h('td', { colSpan: colonnes.length },
        h('ul', { class: 'liste-ibans', dataset: { role: 'ibans-fournisseur' } }, f.ibans.map((l) => h('li', { dataset: { iban: l.iban } },
          h('span', { class: 'iban-complet' }, ibanLisible(l.iban)), h('span', { class: 'aide' }, dateIban(l))))))));
    }
    return rangs;
  }

  /** La phrase sous le titre : le compte (avec les deux nombres d'IBAN dans « Tous les fournisseurs »), le tri, et les critères de la vue « Négociations ». */
  function majPhrase(visibles) {
    phrase.hidden = toutes.length === 0;
    const critere = CRITERES_TRI_FOURNISSEURS.find((c) => c.id === tri.critere)?.libelle ?? tri.critere;
    const enLecture = surNegociations && affichees() === undefined;
    compteur.textContent = !toutes.length ? '' : !surNegociations ? texteCompteur(toutes, visibles.length) : enLecture || affichees() === null ? '… fournisseurs' : `${visibles.length} fournisseur${visibles.length > 1 ? 's' : ''}`;
    const vueEnMots = affichees() === null ? '' : texteVue(criteres, vueFournie()); // illisibles : le filtre ne s'applique pas, aucun critère annoncé
    remplir(suitePhrase, toutes.length ? [' · trié par ', h('strong', {}, `${critere} ${flecheTri(tri.sens)}`), vueEnMots ? [' · vue : ', h('strong', {}, vueEnMots)] : null] : null);
  }

  /** Redessine ce qui dépend des critères : compteur, bouton d'export, pastilles et tableau (la barre de recherche, elle, n'est pas recréée : on garde le curseur). */
  function dessinerZone() {
    if (!zone || listeDifferee) return; // liste cachée et pas encore lue : dessinée à la sortie de la fiche
    majTitre();
    garderEtat();
    synchroniserAdresse();
    const visibles = trier();
    majPhrase(visibles);
    barre.style.display = toutes.length ? '' : 'none';
    const exportEnAttente = (couts === undefined || facturesDepense === undefined || affichees() === undefined) && toutes.length > 0; // pas deux fichiers pour deux clics : l'export attend la fin de la lecture du coût des hausses
    boutonExport.disabled = visibles.length === 0 || exportEnAttente;
    boutonExport.title = visibles.length === 0 ? TEXTE_RIEN_A_EXPORTER : exportEnAttente ? (couts === undefined ? TEXTE_EXPORT_ATTENTE : facturesDepense === undefined ? TEXTE_EXPORT_ATTENTE_TOTAL : TEXTE_EXPORT_ATTENTE_NEGOCIATIONS) : '';
    boutonExport.dataset.attente = exportEnAttente ? 'oui' : 'non';
    if (etiquetteExport) etiquetteExport.textContent = exportEnAttente ? 'Exporter …' : 'Exporter';
    boutonExport.hidden = toutes.length === 0;
    if (surNegociations) { boutonExport.setAttribute('aria-haspopup', 'menu'); if (!boutonExport.hasAttribute('aria-expanded')) boutonExport.setAttribute('aria-expanded', 'false'); } else { boutonExport.removeAttribute('aria-haspopup'); boutonExport.removeAttribute('aria-expanded'); }
    majBarreNegociations();
    majFiltres();
    if (toutes.length === 0) { remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, TEXTE_VIDE), blocPlus())); return; }
    // Kanban : jamais de colonnes partielles. En lecture : la phrase ; lecture en échec : l'avis, sans colonnes.
    if (enKanban() && !(affichees() instanceof Map)) {
      const avis = h('p', { class: 'aide', role: 'status', dataset: { role: affichees() === null ? 'avis-negociations' : 'texte-sans-resultat' } }, affichees() === null ? TEXTE_NEGOCIATIONS_ECHEC : TEXTE_NEGOCIATIONS_PAS_ENCORE_LUES);
      // N4-13 : la lecture en échec propose « Réessayer » (relit les négociations ; les colonnes ne s'affichent qu'à la réussite).
      const reessayer = affichees() === null ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-negociations' }, onclick: () => { lancerNegociations(); dessinerZone(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer') : null;
      remplir(zone, avis, reessayer);
      return;
    }
    // Cas vide du filtre de « Négociations » (les trois statuts « en cours », lecture réussie, aucun fournisseur) : le texte du brief et le lien qui retire le filtre.
    if (visibles.length === 0 && filtreEnCours() && affichees() instanceof Map && !toutes.some((f) => valeurNegociationDe(f) > 0)) {
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'sans-negociation' } }, h('p', { dataset: { role: 'texte-sans-negociation' } }, TEXTE_VIDE_NEGOCIATION),
        h('button', { type: 'button', class: 'bouton bouton-discret', dataset: { action: 'voir-tous-fournisseurs' }, onclick: () => voirTous() }, TEXTE_VOIR_TOUS),
        h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE_HAUSSES), dataset: { action: 'ouvrir-hausses' } }, icone('arrow-up', { taille: 16 }), TEXTE_OUVRIR_HAUSSES)));
      return;
    }
    // M5 : la lecture du coût des hausses en échec propose « Réessayer » (cette seule lecture ; la liste ou les cartes restent affichées).
    const bandeauDuCout = () => (recentUtile() && recentsEnPanne() ? bandeauCout({ lecture: 'panne' }, relireRecents) : estCout(tri.critere) || colonneFiltreeFournisseur(criteres, idCout(ANNEE_COUT_DEFAUT)) || colonnesAffichees().some((c) => c.cout) ? bandeauCout(couts, () => { lancerCouts(); dessinerZone(); }) : null);
    if (recentUtile()) void assurerRecents();
    if (visibles.length === 0) {
      remplir(zone, bandeauDuCout(), h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'sans-resultat' } }, h('p', { dataset: { role: 'texte-sans-resultat' } },
          criteres.statuts.length && affichees() === undefined ? TEXTE_NEGOCIATIONS_PAS_ENCORE_LUES
            : colonneFiltreeFournisseur(criteres, idCout(ANNEE_COUT_DEFAUT)) && couts?.lecture !== 'ok' ? (couts === undefined ? TEXTE_COUT_PAS_ENCORE_LU : raisonCoutNonLu(couts))
              : colonneFiltreeFournisseur(criteres, 'recent') && suivi.lus() === undefined ? TEXTES_COUT_RECENT.pasEncoreLu : TEXTE_SANS_RESULTAT),
        criteresFournisseursActifs(criteresAjoutes(criteres, vueFournie())) || statutsReduits() ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: () => { criteres = criteresDeLaVue(); if (champRecherche) champRecherche.value = ''; dessinerZone(); } }, 'Tout effacer') : null));
      return;
    }
    if (enKanban()) {
      lancerDetails();
      const focus = document.activeElement?.classList?.contains('carte-negociation') ? reperer(document.activeElement) : null; // le focus reste sur la carte de la MÊME colonne
      remplir(zone, bandeauDuCout(), dessinerKanban({ fournisseurs: visibles, ligne: ligneNegociation, coches: criteres.statuts, coutDe: recentDe, details, essai: (f) => estEssai(essais, { siren: f.siren }), surOuverture: (f, colonne) => { derniereCarte = { fournisseur: String(f.fournisseurId), colonne }; if (f.fournisseurId) aller(f.fournisseurId); } }));
      if (focus) carteDe(focus)?.focus();
      return;
    }
    if (tri.critere === 'avoir' || colonnesAffichees().some((c) => c.id === 'avoir')) void assurerAvoirs();
    // Lecture des totaux en échec : un vrai bouton « Réessayer » relance cette seule lecture (la liste reste affichée).
    const bandeauTotal = facturesDepense === 'panne' && colonnesAffichees().some((c) => c.id === 'total') ? h('div', { class: 'ligne-boutons', role: 'status', dataset: { role: 'total-panne' } },
      h('span', { class: 'aide' }, TEXTE_TOTAL_PANNE),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-total' }, onclick: () => { lancerDepenses(); dessinerZone(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')) : null;
    // Lecture des négociations en échec avec le filtre posé : on le dit, la liste complète reste affichée (jamais « aucun fournisseur »).
    const avisNegociations = criteres.statuts.length && affichees() === null ? h('p', { class: 'aide', role: 'status', dataset: { role: 'avis-negociations' } }, TEXTE_NEGOCIATIONS_ECHEC) : null;
    // N4-13 : « Réessayer » aussi en Liste (relit les négociations ; la liste complète reste affichée).
    const reessayerNegociations = avisNegociations ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-negociations' }, onclick: () => { lancerNegociations(); dessinerZone(); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer') : null;
    remplir(zone, bandeauTotal, bandeauDuCout(), avisNegociations, reessayerNegociations, h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-fournisseurs' },
      h('thead', {}, h('tr', {}, entetes())),
      h('tbody', {}, visibles.flatMap(ligneTableau)))));
  }

  function dessinerPage(message, { depuisInstantane = false } = {}) {
    const dejaOuverte = ficheSeule(); // la fiche ouverte avant la liste n'est ni refermée ni recréée : la liste se pose devant elle
    compteur = h('span', { class: 'compteur-liste' });
    suitePhrase = h('span', { dataset: { role: 'phrase-suite' } });
    phrase = phraseListe({ parties: [], bouton: null }); // la phrase commune des listes à vues ; le compte et sa suite y sont posés
    phrase.setAttribute('aria-live', 'polite');
    phrase.append(compteur, suitePhrase);
    const exporterListe = async () => {
      // L'export attend la lecture du coût des hausses si elle est en cours ; en échec, les colonnes sont vides et « Remarque » le dit.
      if (couts === undefined || facturesDepense === undefined || affichees() === undefined) return; // gardé aussi ici : un clic ne part jamais pendant la lecture (le bouton est grisé)
      if (!vivant) return;
      if (affichees() instanceof Map && (avoirs === undefined || !suivi.aJour(affichees()))) { boutonExport.disabled = true; await Promise.all([assurerAvoirs(), assurerRecents()]); if (!vivant) return; boutonExport.disabled = false; } // le fichier porte aussi « Avoir envisageable » et « Coût de la hausse récente »
      const visibles = trier();
      if (exporterLignes(visibles, coutsPourCsv(couts), { lus: totaux() instanceof Map, valeurDe: valeurTotalDe, periode: textePeriodeTotal(criteres), sansDateDe: (x) => celluleTotal(totaux(), x.fournisseurId).sansDate ?? 0, apresDe: (x) => celluleTotal(totaux(), x.fournisseurId).apres ?? 0 }, { lues: affichees() instanceof Map, valeurDe: (x) => ligneNegociation(x)?.nombre ?? 0, inactiviteDe: (x) => ligneNegociation(x)?.inactivite ?? null, comptesDe: (x) => comptesCsv(ligneNegociation(x)), avoirDe, recentDe })) toast('Liste téléchargée');
    };
    // N4 (D2) : dans « Négociations », « Exporter » propose deux fichiers : la liste, ou le détail par article (toutes les colonnes de l'ancien écran + « Sans nouvelles depuis (jours) »).
    const exporterDetail = async () => {
      const joursDe = (l) => { const s = negociations instanceof Map ? negociations.get(String(l.fournisseur_id)) : null; return s ? [...s.statuts.a_negocier, ...s.statuts.en_negociation].find((a) => a.id === String(l.article_fournisseur_id))?.inactivite ?? null : null; };
      if (await exporterDetailNegociations({ lire: lireDetail, joursDe })) toast('Détail téléchargé');
    };
    boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-fournisseurs' }, onclick: (e) => {
      if (!surNegociations) { void exporterListe(); return; }
      ouvrirMenu(e.currentTarget, [{ libelle: TEXTE_EXPORT_LISTE, icone: 'download', action: () => { void exporterListe(); } }, { libelle: TEXTE_EXPORT_DETAIL, icone: 'download', action: () => { void exporterDetail(); } }]);
    } }, icone('download', { taille: 16 }), etiquetteExport = h('span', {}, 'Exporter'));
    // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
    boutonFiltres = h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', 'aria-haspopup': 'dialog', dataset: { action: 'filtres' }, onclick: () => ouvrirFiltres(null) });
    zonePastilles = h('div', { class: 'pastilles-actives' });
    avis = h('p', { class: 'aide', role: 'status', dataset: { role: 'avis-lecture' }, hidden: !message }, message || '');
    choixTri = selecteurTri({ options: CRITERES_TRI_FOURNISSEURS, valeur: tri.critere, sens: tri.sens, surChangement: (t) => changerTri(t) });
    const b = barreListe({
      recherche: { placeholder: 'Rechercher un fournisseur', libelleAria: 'Rechercher un fournisseur', valeur: criteres.recherche, surSaisie: (v) => { criteres = { ...criteres, recherche: v }; dessinerZone(); } },
      elements: { filtres: boutonFiltres, colonnes: h('span', { class: 'bouton-colonnes-vue' }, prefs.bouton, raisonColonnes), signet: zonePoids, vues: zoneBascule, pastilles: zonePastilles }, tri: choixTri.element,
    });
    barre = b.element; champRecherche = b.champ;
    if (etatDansAdresse) { champRecherche.addEventListener('blur', purgerAdresse); champRecherche.addEventListener('keydown', (e) => { if (e.key === 'Enter') purgerAdresse(); }); }
    remplir(zonePoids, comboDuPoids.element);
    zone = h('div', { class: 'zone-affaires' });
    if (!dejaOuverte) {
      fermerFiche({ sansFocus: true, garderListe: true }); // une liste redessinée en entier : la fiche se referme
      vueFiche = creerVueFiche();
    }
    const morceaux = [entete(phrase, [boutonExport]), avisDecision ? h('p', { class: 'aide', role: 'status', dataset: { role: 'avis-negociation-introuvable' } }, avisDecision) : null, avis, barre, zone].filter(Boolean);
    if (dejaOuverte) { for (const n of [...page.childNodes]) if (n !== vueFiche) n.remove(); vueFiche.before(...morceaux); } else remplir(page, ...morceaux, vueFiche);
    dessinerZone();
    reprendreDefilement();
    if (!depuisInstantane) {
      lancerDepenses(); // total dépensé : lu à part, comme le coût des hausses
      lancerCouts(); // la liste est affichée ; le coût des hausses se lit maintenant, à part
      lancerNegociations(); // chantier « Négociations » : le nombre d'articles en négociation se lit aussi à part
    }
    if (ficheVoulue !== null && !dejaOuverte) void ouvrirFiche(ficheVoulue); // A67 : l'adresse demande une fiche (rechargement, lien) : elle s'ouvre dès que la liste est là
  }

  // ---- A39 (vue table) : tri par l'en-tête, entonnoir par colonne, fenêtre « Filtres » ouverte sur le groupe d'une colonne.
  let choixTri = null;
  function changerTri(t) {
    tri = { critere: t.critere, sens: t.sens };
    if (!surNegociations && !prefs.active()) ecrirePreference(PREFERENCE_TRI, `${tri.critere}:${tri.sens}`); // la préférence reste celle de « Tous les fournisseurs »
    choixTri?.maj(tri.critere, tri.sens);
    dessinerZone();
  }
  async function ouvrirFiltres(groupe) {
    const c = await fenetreFiltres(criteres, { groupe: typeof groupe === 'string' ? groupe : null, fournisseurs: valeursFournisseurs(toutes),
      estFavori: nomsFavoris(GENRE_ENTREPRISE, toutes.map((f) => ({ nom: nomFiltreFournisseur(f), cle: f.siren }))) });
    if (!c || !vivant) return;
    criteres = c.effacer ? criteresDeLaVue(c.recherche) : c; // « Tout effacer » de la fenêtre : les statuts de la vue restent cochés
    dessinerZone();
  }
  /** Chaque en-tête : le bouton de tri (clic = trier, re-clic = sens inverse) et, à côté, l'entonnoir qui ouvre « Filtres » sur le groupe de la colonne. */
  const entetes = () => colonnesAffichees().map((c) => h('th', { scope: 'col', class: c.cout || c.id === 'recent' ? 'col-cout' : c.id === 'total' ? 'col-total' : c.id === 'negociation' ? 'col-negociation' : c.id === 'nouvelles' ? 'col-nouvelles' : c.id === 'avoir' ? 'col-avoir' : c.id === 'ou' ? 'col-ou' : '', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.tri ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
    h('div', { class: 'entete-colonne' },
      h('button', { type: 'button', class: 'tri', dataset: { tri: c.tri }, onclick: () => changerTri(triApresClicColonneFournisseur(tri, c.tri)) },
        c.cout ? TITRE_COUT : c.libelle, tri.critere === c.tri ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
      c.sansFiltre ? null : entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonneFiltreeFournisseur(criteresAjoutes(criteres, vueFournie()), c.id) || (c.id === 'negociation' && statutsReduits()), auClic: (colonne) => { void ouvrirFiltres(colonne); } }),
      // Idée 33 : l'ⓘ de la colonne dit en une phrase ce que veut dire le chiffre ; le sous-titre gris dit la date de départ.
      c.cout ? iconeInfo(infoCoutFournisseur(c.cout), c.libelle) : c.id === 'total' ? iconeInfo(TEXTE_INFO_TOTAL, c.libelle) : c.id === 'negociation' ? iconeInfo(TEXTE_INFO_NEGOCIATION, c.libelle) : c.id === 'avoir' ? iconeInfo(TEXTES_AVOIR.colonne, c.libelle) : c.id === 'recent' ? iconeInfo(TEXTES_COUT_RECENT.info, c.libelle) : null),
    c.cout ? sousTitreCout(c.cout)
      : c.id === 'total' ? h('span', { class: 'aide entete-sous', dataset: { role: 'total-sous-titre' } }, textePeriodeTotal(criteres)) : null));

  // ---- A53 : la fiche d'un fournisseur, ouverte par un clic sur son nom. C'est LA fiche commune des Achats (achatscommun/fiche-fournisseur.js), branchée ici sur
  // ses propres lectures (achatscommun/fiche-fournisseur-donnees.js, par ./donnees.js). Trois cas : chargement, erreur (« Réessayer »), fiche introuvable.
  let vueFiche = null; let corpsFiche = null;
  let ficheCle = null; // identifiant du fournisseur dont la fiche est ouverte (null : la liste est montrée), toujours en texte (il vient aussi de l'adresse)
  let ficheVoulue = ficheInitiale == null ? null : String(ficheInitiale); // A67 : la fiche que demande l'adresse (null : la liste)
  let donneesDeLaFiche = null; // créées à la première ouverture
  let promesseDonnees = null;
  const chargerDonneesFiche = () => (promesseDonnees ??= Promise.resolve().then(fiche).then((d) => { donneesDeLaFiche = d; return d; }, (e) => { promesseDonnees = null; throw e; }));
  let anticipation = null; // { id, promesse } : les négociations du fournisseur demandé par l'adresse, lues avant que son cadre existe
  const creerVueFiche = () => h('section', { class: 'vue-fiche-fournisseur', 'aria-label': 'Fiche du fournisseur', hidden: true, dataset: { role: 'fiche-fournisseur' } });
  /** La fiche affichée alors que la liste n'est pas encore là. */
  const ficheSeule = () => !zone && ficheCle !== null && vueFiche?.parentNode === page;
  /** Arrivée directe : la page des négociations d'un fournisseur s'ouvre pendant que la liste se lit. */
  function ouvrirAvantLaListe(id) {
    const promesse = chargerDonneesFiche().then((d) => d.lireNegociation?.(id, { carnets: true, progressif: true }));
    promesse.catch(() => {}); // l'échec est dit par le cadre qui la reprend
    anticipation = { id, promesse };
    vueFiche = creerVueFiche();
    remplir(page, entete(), vueFiche);
    void ouvrirFiche(id);
  }
  /** Retire la page ouverte avant la liste (autre état à afficher : chargement, accès, erreur). */
  function quitterPageTot() {
    if (!ficheSeule()) return;
    ficheCle = null; corpsFiche = null; vueFiche = null;
    ficheFournisseur.liberer();
    libererNegociations();
    page.classList.remove('fiche-ouverte');
  }
  function reprendreDefilement() {
    if (defilementRepris || listeDifferee) return;
    defilementRepris = true; // position de défilement reprise une seule fois
    const d = poste?.etat?.defilement;
    if (Number.isFinite(d) && d > 0) conteneur.scrollTop = d;
  }
  /** Sortie de la fiche d'une arrivée directe : ce qui n'avait pas été lu pour la liste cachée part maintenant (et ce qui vient de l'instantané est relu). */
  function reprendreListe() {
    listeDifferee = false;
    if (!zone) return; // la liste n'est pas là : son arrivée lancera tout
    lancerDepenses({ garder: true }); lancerCouts({ garder: true }); lancerNegociations({ garder: true });
    if (candidats?.etat === 'ok') lancerCandidats({ garder: true });
    dessinerZone();
    reprendreDefilement();
  }
  let etatFiche = { etat: 'vide', lignes: [] }; // etat : vide | chargement | ok | erreur
  let lectureFiche = null; // la lecture en cours (une seule à la fois)
  let modeEmploi = null; let modeEmploiDemande = false;
  const ficheFournisseur = creerFicheFournisseur({
    donnees: () => donneesDeLaFiche,
    rechargerFournisseurs: async () => { if (lectureFiche) await lectureFiche; return lireFiche(); }, // après une écriture : toujours une lecture NEUVE
    dessiner: () => dessinerFiche(),
    surEcriture: () => { void charger(true); }, // la liste (cachée derrière la fiche) est relue en silence : elle est à jour au retour
    vivant: () => vivant,
    lireModeEmploi: () => modeEmploi,
    racine: () => corpsFiche,
  });

  /** Lit les fournisseurs de la fiche. Ne lève jamais : l'état dit « erreur ». */
  function lireFiche() {
    if (lectureFiche) return lectureFiche;
    etatFiche = { etat: 'chargement', lignes: etatFiche.lignes };
    lectureFiche = (async () => {
      try {
        if (!donneesDeLaFiche) await chargerDonneesFiche();
        const lu = await donneesDeLaFiche.lireFournisseurs();
        if (!vivant) return;
        etatFiche = { etat: 'ok', lignes: fournisseursDuVolet(lu) };
      } catch (e) {
        if (!vivant) return;
        console.warn('Fournisseurs : lecture de la fiche impossible', e?.code ?? e?.message);
        etatFiche = { etat: 'erreur', lignes: [] };
      } finally { lectureFiche = null; }
    })();
    return lectureFiche;
  }

  /** Le mode d'emploi de la base, lu une fois (comme le volet) : il n'arrive qu'après le premier dessin ; une fiche en cours de modification n'est pas redessinée. */
  async function lireModeEmploiFiche() {
    if (modeEmploiDemande || !donneesDeLaFiche?.lireModeEmploi) return;
    modeEmploiDemande = true;
    const mode = await donneesDeLaFiche.lireModeEmploi();
    if (!vivant || !mode) return;
    modeEmploi = mode;
    if (ficheCle !== null && !corpsFiche?.querySelector('[data-role="fiche"][data-mode="modification"]')) dessinerFiche();
  }

  const blocEtat = (role, etat, ...contenu) => h('div', { class: 'etat-vide carte-section', role, dataset: { etat } }, ...contenu);

  /** Dessine la fiche ouverte (ou son état) ; le focus va sur son titre s'il était dans la fiche (ou nulle part). */
  function dessinerFiche() {
    if (!vivant || ficheCle === null || !corpsFiche) return;
    const actif = document.activeElement;
    const dedans = !actif || actif === document.body || vueFiche.contains(actif);
    const fo = etatFiche.lignes.find((l) => String(l.id) === ficheCle);
    if (!(fo && surNegociations)) delete corpsFiche.dataset.negociations; // un autre état (lecture, erreur, fiche) a pris la place : la page des négociations sera reposée
    if (fo && surNegociations) { if (corpsFiche.dataset.negociations !== String(fo.id)) { corpsFiche.dataset.negociations = String(fo.id); remplir(corpsFiche, ...pageNegociations(fo)); } }
    else if (fo) garderDefilement(corpsFiche, () => remplir(corpsFiche, ...ficheFournisseur.elements(fo))); // aussi quand le geste vient d'une fenêtre (agence)
    else if (etatFiche.etat === 'chargement' || etatFiche.etat === 'vide') remplir(corpsFiche, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT)));
    else if (etatFiche.etat === 'erreur') {
      remplir(corpsFiche, blocEtat('alert', 'erreur', h('p', { class: 'mon-espace-erreur' }, TEXTE_FICHE_ILLISIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-fiche' }, onclick: () => { const lu = lireFiche().then(dessinerFiche); dessinerFiche(); return lu; } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
    } else remplir(corpsFiche, blocEtat('status', 'vide', h('p', {}, TEXTE_FICHE_INTROUVABLE)));
    if (dedans && !document.querySelector('.voile-dialogue')) corpsFiche.querySelector('[data-role="fiche-titre"]')?.focus({ preventScroll: true });
  }

  /**
   * 20/12/2026 (décision écrite : « les négociations, c'est dans la partie Négociations ») : l'écran Négociations ouvert sur UN fournisseur. Le nom, le lien « Fiche du fournisseur → » et LE cadre
   * complet des négociations (les deux chiffres, les quatre étapes, « À faire maintenant », « Contacter le fournisseur », les hausses à décider, les terminées, l'historique) : le composant qui était dans
   * la fiche, inchangé, avec ses gestes. Il se lit une fois par fournisseur ouvert et se redessine sur place ; un geste relit la liste en silence.
   */
  let cadreNegociations = null; // { id, cadre }
  let ongletVoulu = ongletInitial; // N2 : l'onglet de l'adresse (`liste/negociations/<id>/<onglet>`), null : celui par défaut
  const libererNegociations = () => { cadreNegociations?.cadre?.liberer(); cadreNegociations = null; };
  /** La première lecture du cadre reprend celle partie avant lui (arrivée directe) ; les suivantes relisent. */
  function avecLectureAnticipee(d) {
    if (typeof d.lireNegociation !== 'function') return d;
    return { ...d, lireNegociation: (i, o) => { const a = anticipation; anticipation = null; return a?.id === i && o?.progressif ? a.promesse : d.lireNegociation(i, o); } };
  }
  function pageNegociations(fo) {
    const id = String(fo.id);
    if (cadreNegociations?.id !== id) {
      libererNegociations();
      const d = donneesDeLaFiche && avecLectureAnticipee(donneesDeLaFiche);
      cadreNegociations = { id, cadre: typeof d?.lireNegociation === 'function'
        ? creerCadreNegociation({ fournisseurId: id, lire: d.lireNegociation, gestes: d.gestesNegociation ?? null, nomFournisseur: fo.nom ?? '', onglet: ongletVoulu, vivant: () => vivant, surGeste: () => { void charger(true); } }) : null };
      anticipation = null; // reprise par la première lecture du cadre (ci-dessus, lancée à sa création), ou sans objet
    }
    const versFiche = poste?.ouvrirOnglet && ongletsPossibles() ? posteDeFournisseur(id, fo.nom).adresse : `${ROUTE_LISTE}/${encodeURIComponent(id)}`;
    return [h('header', { class: 'ff-tete', dataset: { role: 'negociations-fournisseur-tete' } },
      h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initiales(fo.nom)),
      h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, fo.nom), h('p', { class: 'aide' }, TEXTES_NEGOCIATIONS_FOURNISSEUR.sousTitre), fo.essai ? h('p', { class: 'af-etiquettes' }, etiquetteTest()) : null),
      h('div', { class: 'ff-actions' }, h('a', { class: 'ct-lien', href: lien(versFiche), dataset: { role: 'voir-fiche-fournisseur' } }, TEXTES_NEGOCIATIONS_FOURNISSEUR.voirFiche))),
    cadreNegociations.cadre?.element ?? blocEtat('status', 'vide', h('p', {}, TEXTES_NEGOCIATIONS_FOURNISSEUR.indisponible))];
  }

  /** Ouvre la fiche du fournisseur `id` à la place de la liste (appelée quand l'adresse change, A67). */
  async function ouvrirFiche(cle) {
    if (!vueFiche) return; // la liste n'est pas encore lue : dessinerPage() l'ouvrira
    if (anticipation && anticipation.id !== String(cle)) anticipation = null;
    const id = String(cle);
    ficheCle = id;
    corpsFiche = h('div', { class: 'vue-fiche-corps' });
    const retour = h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'retour-liste' }, onclick: () => revenirListe() }, icone('chevron-left', { taille: 16 }), surNegociations ? TEXTES_NEGOCIATIONS_FOURNISSEUR.retour : TITRE);
    vueFiche.setAttribute('aria-label', surNegociations ? TEXTES_NEGOCIATIONS_FOURNISSEUR.sousTitre : 'Fiche du fournisseur');
    vueFiche.dataset.forme = surNegociations ? 'negociations' : 'fiche';
    remplir(vueFiche, h('div', { class: 'vue-fiche-tete' }, retour), corpsFiche);
    page.classList.add('fiche-ouverte');
    vueFiche.hidden = false;
    document.activeElement?.blur?.();
    const p = lireFiche();
    dessinerFiche();
    await p;
    if (!vivant || ficheCle !== id) return;
    // A67 : l'adresse d'une fiche inconnue (lien ancien, faute de frappe) revient à la liste avec un petit message ; une lecture en échec garde « Réessayer ».
    if (etatFiche.etat === 'ok' && !etatFiche.lignes.some((l) => String(l.id) === id)) {
      toast(TEXTE_ADRESSE_INCONNUE, { duree: DUREE_MESSAGE });
      ficheVoulue = null;
      fermerFiche({ sansFocus: true });
      aller(null, { remplacer: true });
      return;
    }
    dessinerFiche();
    void lireModeEmploiFiche();
  }

  /** A67 : l'écran suit l'adresse. `id` null : la liste (la fiche se referme, filtres et recherche gardés) ; sinon la fiche de ce fournisseur. */
  function montrerFiche(id, onglet = null) {
    ficheVoulue = id == null || id === '' ? null : String(id);
    ongletVoulu = onglet;
    if (ficheVoulue !== null && cadreNegociations?.id === ficheVoulue) cadreNegociations.cadre?.montrerOnglet(onglet);
    // Retour à la liste avant qu'une fiche ait pu s'ouvrir : la liste différée reprend quand même.
    if (ficheVoulue === null) { if (ficheCle !== null) fermerFiche(); else if (listeDifferee) reprendreListe(); return; }
    if (ficheCle === ficheVoulue) return;
    void ouvrirFiche(ficheVoulue);
  }

  /** « ← Fournisseurs » : comme le bouton « retour » du navigateur quand on vient de la liste ; sinon (adresse ouverte ou rechargée) l'adresse de la liste. */
  function revenirListe() {
    if (routePrecedente() === routeDeLaListe()) history.back();
    else aller(null);
  }

  const memesStatuts = (liste) => criteres.statuts.length === liste.length && liste.every((v) => criteres.statuts.includes(v));
  const filtreEnCours = () => memesStatuts(STATUTS_VUE_NEGOCIATIONS) || memesStatuts(STATUTS_EN_COURS);
  /** « Voir tous les fournisseurs » : la vue « Tous les fournisseurs ». */
  const voirTous = () => choisirVue('tous');

  /** L'adresse change entre `liste` et `liste/negociations` sur l'écran DÉJÀ monté : la vue change, sans remonter l'écran (recherche, autres filtres et défilement gardés). */
  function regler(voulue, { avecFiche = true } = {}) {
    if (typeof voulue !== 'boolean' || surNegociations === voulue) return;
    surNegociations = voulue;
    effacerAvisDecision();
    poids = [...POIDS_DEPART];
    prefs.activer(null);
    criteres = { ...criteres, statuts: [...vueFournie().statuts] };
    tri = triDeLaVue();
    choixTri?.maj(tri.critere, tri.sens);
    majTitre();
    if (zone) dessinerZone();
    // La page ouverte change de forme avec la vue : la fiche (« Fournisseurs ») ou les négociations du fournisseur (« Négociations »).
    // Seulement si la nouvelle adresse porte encore une fiche : sinon `montrerFiche(null)` la ferme juste après (rien à rouvrir, aucune lecture pour rien).
    if (ficheCle !== null && avecFiche) { const id = ficheCle; ficheFournisseur.liberer(); libererNegociations(); void ouvrirFiche(id); }
  }

  /** Revient à la liste ; le focus retourne sur le nom du fournisseur dont la fiche était ouverte. */
  function fermerFiche({ sansFocus = false, garderListe = false } = {}) {
    const id = ficheCle;
    const seule = ficheSeule();
    ficheCle = null; corpsFiche = null;
    anticipation = null;
    ficheFournisseur.liberer(); // idée 33 : les graphiques de la fiche sont libérés, les lectures oubliées (la prochaine ouverture relit des chiffres neufs)
    libererNegociations();
    page.classList.remove('fiche-ouverte');
    if (vueFiche) { vueFiche.hidden = true; vider(vueFiche); }
    const reprise = listeDifferee && !garderListe;
    if (reprise) reprendreListe();
    if (seule) { vueFiche = null; montrerChargement(TEXTE_CHARGEMENT_FOURNISSEURS); return; } // la fiche quittée avant la liste
    if (sansFocus || id === null) return;
    if (!reprise) lancerNegociations({ garder: true }); // repli sans onglets : la fiche a pu changer une négociation, la colonne se relit
    const nom = [...page.querySelectorAll('[data-action="ouvrir-fiche"]')].find((b) => b.dataset.fournisseur === String(id));
    (enKanban() && derniereCarte?.fournisseur === String(id) ? carteDe(derniereCarte) ?? nom : nom)?.focus();
  }

  // La position de défilement est gardée dans l'onglet (au plus une fois par image) pour être reprise au retour.
  let imageDefilement = 0;
  const surDefilement = () => { if (!poste || imageDefilement) return; imageDefilement = requestAnimationFrame(() => { imageDefilement = 0; if (vivant) garderEtat(true); }); };
  if (poste) conteneur.addEventListener('scroll', surDefilement, { passive: true });
  // L'entrée de menu de l'adresse déjà affichée ne change pas l'adresse : elle ramène quand même à la vue fournie.
  const surMenu = (e) => {
    const chemin = e.target.closest?.('.menu a.menu-entree')?.dataset.chemin;
    if (page.isConnected && prefs.active() && chemin === (surNegociations ? ROUTE_NEGOCIATIONS : ROUTE_LISTE)) choisirVue(vueFournie().id);
  };
  document.addEventListener('click', surMenu);
  // PERF1 · P1 : l'instantané (s'il y en a un) remet tout de suite la liste de la visite d'avant (et ses colonnes lues à part), dessinée juste après le montage
  // (après la remise à zéro du défilement faite par ecrans.js, pour que la position gardée soit reprise) ; tout est relu en arrière-plan.
  const v = instantane?.valeur ?? null;
  if (v?.r) {
    rLu = v.r; luA = instantane.quand; epoqueLecture = memoire.epoque(); creation = v.creation ?? null;
    toutes = fournisseursDepuis(lignesIban(v.r.file), v.r.fournisseurs, v.r.nomsCourts ?? null, v.r.comptes ?? null);
    essais = v.r.essais ?? null;
    couts = v.couts; completerColonnes(COLONNES, couts); facturesDepense = v.facturesDepense; negociations = v.negociations; candidats = v.candidats; details = v.details;
    if (negociations instanceof Map) detailsDe = details ? negociations : null;
    queueMicrotask(() => {
      if (!vivant) return;
      dessinerPage(v.r.message, { depuisInstantane: true });
      if (facturesDepense === undefined) lancerDepenses();
      if (couts === undefined) lancerCouts();
      if (negociations === undefined) lancerNegociations();
      void demarrer(false, true);
    });
  } else demarrer(false);
  const sansFavoris = surFavoris(() => { if (vivant && zone && criteres.favoris === 'oui') dessinerZone(); }); // le filtre « Mes favoris » suit les étoiles
  const sansAjout = surFournisseurCree(() => { if (vivant) void charger(true); }, ouvrirExistant);
  const arreter = () => { vivant = false; sansFavoris(); sansAjout(); if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; } prefs.arreter(); document.removeEventListener('click', surMenu); conteneur.removeEventListener('scroll', surDefilement); if (imageDefilement) cancelAnimationFrame(imageDefilement); ficheFournisseur.liberer(); libererNegociations(); };
  arreter.page = page; // A67 : index.js sait si l'écran est encore monté…
  arreter.montrerFiche = montrerFiche; // …et lui passe l'adresse sans le redessiner
  arreter.requeteEcrite = () => requeteEcrite; // AM3c : ecrans.js sait si une adresse arrivée est celle que l'écran a lui-même écrite
  arreter.regler = regler; // …y compris le filtre de statut de l'adresse (liste/negociations)
  return arreter;
}
