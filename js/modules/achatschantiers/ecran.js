// Écran « Chantiers » du module Achats (24/11/2026, PR 6) : titre + compteur, « + Chantier » et « Exporter », barre commune (recherche, Filtres, Kanban | Liste | Archives, tri),
// puis le Kanban par statut ou le tableau. Actions de ligne dans un menu « … » (Modifier, Archiver / Désarchiver) ; l'étoile met un chantier en favori. Pas de glisser-déposer :
// le statut se change dans « Modifier ». Un chantier ne se supprime pas : il s'archive.
// LECTURES : seulement par le client de la base ; ÉCRITURES (créer, modifier, archiver) : seulement par les actions métier (n8n garde les règles) ; la liste est relue après chaque écriture.
// Les trois cas de chaque écran : chargement, cas vide (aucun chantier), cas d'erreur (lecture impossible, accès à renouveler, connexion non réglée), tous avec leur bouton.
// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne se filtre selon son type dans la fenêtre « Filtres » (un groupe par colonne, dans l'ordre des
// colonnes ; types communs de js/os/filtres-colonnes.js) ; l'entonnoir de chaque en-tête ouvre la fenêtre sur le groupe de sa colonne (en couleur quand la colonne est
// filtrée) ; chaque colonne se trie ; la ligne ouvre la fenêtre du chantier. Le Kanban, la Liste et les Archives ont les mêmes filtres.
import { annoncerMenu, h, icone, iconeInfo, remplir, dialogue, confirmer, toast, ouvrirMenu, lirePreference, ecrirePreference, valeurManquante } from '../../os/ui.js';
import { groupeContient, groupeIntervalle, amenerGroupe, entonnoirColonne } from '../../os/filtres-colonnes.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { lien, naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { memoireChantiers } from './memoire.js';
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { enteteListe, barreListe, basculeVues } from '../crm/barre-liste.js';
import { texteAcces } from '../achatscommun/etat.js';
import { creerDonnees, avecStatutEnVigueur } from './donnees.js';
import { direResultatChantier, ouvrirFenetreChantier } from '../achatscommun/chantier-gestes.js';
import { infoStatut } from '../achatscommun/chantier-entete.js';
import { titreDesVues, prendreChangementDeVue } from '../achatscommun/chantiers-vues.js';
import { lesDeuxMontes, rentabiliteMontee, noterModeRelie } from '../achatscommun/module-voisin.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { peindreCreationTiers } from '../achatscommun/creation-tiers.js';
import { lireModeChantier, PHRASE_RELIE_CHANTIERS } from '../achatscommun/vendu-chantier.js';
import { EVENEMENT_CHANTIERS } from '../achatscommun/chantier-creation.js';
import { groupeMesFavoris, noterFavori } from '../achatscommun/favoris-partages.js';
import { creerMagasinFavoris, GENRE_CHANTIER } from './favoris.js';
import { posteDeChantier, adresseRentabiliteChantier } from '../achatscommun/onglet-chantier-liens.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { motNiveau, niveauMauvais } from './fiche-logique.js';
import { chantiersCsv, nomFichierExport, TEXTE_RIEN_A_EXPORTER } from './export-csv.js';
import { boutonEtoile, selecteurTri, boutonFiltres, etatVide, etatErreur, chargement, telechargerTexte } from './composants.js';
import {
  CRITERES_CHANTIERS_VIDES, CRITERES_TRI_CHANTIERS, STATUTS_CHANTIER, LIBELLE_ACTION_CHANTIER, COULEUR_STATUT_CHANTIER,
  actionArchivageChantier, actionsChantier, annulerArchivage, estArchive, archiverPuisRelire, chantiersDeVue, colonneFiltreeChantier, criteresChantiersActifs, dateFr, dateJourFichier, euros, filtrerChantiers, triApresClicColonneChantier,
  libelleChantier, libelleStatutChantier, lireTriChantiers, lireVueChantiers, nombreFiltresChantiers, pastillesChantiers, regrouperParStatut, retirerCritereChantier,
  textePourcentage, texteCompteurChantiers, texteTeteColonne, textesArchivage, totalBudget, trierChantiers, chantierSeul, DUREE_ANNULATION, DUREE_MESSAGE, MESSAGE_REMIS,
  TEXTE_PAS_DISPONIBLE, BULLES_CHANTIER,
} from './logique.js';

export const TITRE = 'Chantiers';
export const AIDE = 'Les chantiers de l’espace, lus dans la base.';
const ROUTE = 'achatschantiers/liste';
const ICONE_ACTION = { modifier: 'pencil', archiver: 'archive', desarchiver: 'archive-restore' };
const MESSAGE_LECTURE = 'Impossible de charger les chantiers. Vérifie ta connexion, puis réessaie.';
const MESSAGE_VIDE = 'Aucun chantier pour l’instant. Crée le premier avec « + Nouveau », à gauche.';
const MESSAGE_VIDE_SANS_CREATION = 'Aucun chantier pour l’instant.'; // compte lecteur, ou chantiers venus d'un logiciel relié
const ICONES_ETAT = { 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };

/** Montre l'état de l'accès quand il n'est pas bon (connexion non réglée, badge à renouveler, réglages illisibles), avec le bouton qui convient. */
function dessinerEtatAcces(zone, etat, relancer) {
  const alerte = etat !== 'non-regle';
  const bouton = (libelle, forcer) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
    h('p', { class: alerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES_ETAT[etat] ?? 'triangle-alert', { taille: 18 })), h('span', { dataset: { role: 'achats-etat-texte' } }, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer', false) : null));
}

/** Colonnes du tableau, dans l'ordre : `id` = critère de tri et groupe de la fenêtre « Filtres ». */
const COLONNES = [
  { id: 'code', libelle: 'Code' }, { id: 'nom', libelle: 'Chantier' }, { id: 'statut', libelle: 'Statut' },
  { id: 'budget', libelle: 'Budget HT', classe: 'col-montant' }, { id: 'part', libelle: 'Part du budget', classe: 'col-montant' },
  { id: 'debut', libelle: 'Début' }, { id: 'fin', libelle: 'Fin prévue' },
];

/**
 * Fenêtre « Filtres » (vue table, A39) : un groupe par colonne, dans l'ordre des colonnes du tableau. Code et Chantier : contient (et, sous Chantier, Client : contient, le
 * filtre d'avant) ; Statut : valeurs (4 : liste à cases) ; Budget HT et Part du budget : de … à … ; Début et Fin prévue : du … au …. La recherche garde son propre champ.
 * `groupe` : colonne sur laquelle ouvrir la fenêtre (clic sur l'entonnoir de son en-tête). `chiffresDisponibles` : faux quand la vue des chiffres n'a pas pu être lue.
 * Renvoie les nouveaux critères, ou null si on ferme sans choisir.
 */
async function fenetreFiltres(criteres, { groupe = null, chiffresDisponibles = true } = {}) {
  let brouillon = { ...CRITERES_CHANTIERS_VIDES, ...criteres, statuts: [...(criteres.statuts ?? [])] };
  const champ = (cle) => (v) => { brouillon = { ...brouillon, [cle]: v }; };
  const bornes = (de, a) => ({ de: x, a: y }) => { brouillon = { ...brouillon, [de]: x, [a]: y }; };
  // Règle du 01/12/2026 : plus de 3 choix = liste déroulante à cases avec « Rechercher » (js/os/liste-a-cases.js) ; 3 au plus = cases en ligne.
  const changerStatuts = (valeurs) => { brouillon = { ...brouillon, statuts: [...valeurs] }; };
  const corpsStatuts = enListeDeroulante(STATUTS_CHANTIER.length)
    ? listeACases({ libelle: 'Statut', cle: 'statuts', options: STATUTS_CHANTIER.map((s) => ({ valeur: s.id, libelle: s.libelle })), choisis: brouillon.statuts, libelleTout: 'Tous', surChange: changerStatuts }).element
    : h('div', { class: 'cases' }, STATUTS_CHANTIER.map((s) => h('label', { class: 'case' },
      h('input', { type: 'checkbox', checked: brouillon.statuts.includes(s.id), dataset: { cle: 'statuts', valeur: s.id },
        onchange: (e) => { brouillon = { ...brouillon, statuts: e.target.checked ? [...brouillon.statuts, s.id] : brouillon.statuts.filter((x) => x !== s.id) }; } }), s.libelle)));
  const statuts = h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { groupe: 'statut', type: 'valeurs' } }, h('legend', { class: 'etiquette' }, 'Statut'), corpsStatuts);
  // Part du budget : un pourcentage (le groupe commun « de … à … » écrit « € » : on le remplace par « % »).
  const part = groupeIntervalle({ type: 'montant', cle: 'part', libelle: 'Part du budget', de: brouillon.partDe, a: brouillon.partA, cles: { de: 'partDe', a: 'partA' }, surChange: bornes('partDe', 'partA') });
  for (const u of part.querySelectorAll('.filtre-unite')) u.textContent = '%';
  if (!chiffresDisponibles) part.append(h('p', { class: 'aide', dataset: { role: 'chiffres-indisponibles' } }, 'Les chiffres du budget ne sont pas disponibles pour l’instant : ce filtre ne garde aucun chantier.'));
  const corps = h('div', { class: 'pile filtres-corps' },
    groupeMesFavoris(brouillon.favoris, champ('favoris')),
    groupeContient({ cle: 'code', libelle: 'Code', valeur: brouillon.code, surChange: champ('code') }),
    groupeContient({ cle: 'nom', libelle: 'Chantier', valeur: brouillon.nom, surChange: champ('nom') }),
    groupeContient({ cle: 'client', libelle: 'Client', valeur: brouillon.client, surChange: champ('client') }),
    statuts,
    groupeIntervalle({ type: 'montant', cle: 'budget', libelle: 'Budget HT', de: brouillon.budgetDe, a: brouillon.budgetA, cles: { de: 'budgetDe', a: 'budgetA' }, surChange: bornes('budgetDe', 'budgetA') }),
    part,
    groupeIntervalle({ type: 'date', cle: 'debut', libelle: 'Début', de: brouillon.debutDu, a: brouillon.debutAu, cles: { de: 'debutDu', a: 'debutAu' }, surChange: bornes('debutDu', 'debutAu') }),
    groupeIntervalle({ type: 'date', cle: 'fin', libelle: 'Fin prévue', de: brouillon.finDu, a: brouillon.finAu, cles: { de: 'finDu', a: 'finAu' }, surChange: bornes('finDu', 'finAu') }));
  const r = await dialogue({
    titre: 'Filtres', classe: 'dialogue-formulaire dialogue-filtres', contenu: corps,
    boutons: [{ libelle: 'Tout effacer', valeur: 'effacer' }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  if (r === 'effacer') return { ...CRITERES_CHANTIERS_VIDES, recherche: criteres.recherche };
  if (r === 'appliquer') return { ...brouillon, statuts: STATUTS_CHANTIER.map((s) => s.id).filter((id) => brouillon.statuts.includes(id)) };
  return null;
}

/** Les critères de départ : ceux gardés dans l'onglet de la liste (formes vérifiées une à une), sinon vides. */
function criteresDepart(etat) {
  const c = etat?.criteres;
  const r = { ...CRITERES_CHANTIERS_VIDES, statuts: [] };
  if (!c || typeof c !== 'object') return r;
  for (const cle of Object.keys(CRITERES_CHANTIERS_VIDES)) {
    if (Array.isArray(CRITERES_CHANTIERS_VIDES[cle])) r[cle] = Array.isArray(c[cle]) ? c[cle].filter((x) => typeof x === 'string') : [];
    else r[cle] = typeof c[cle] === 'string' ? c[cle] : '';
  }
  return r;
}

/**
 * Monte l'écran dans `conteneur`. Renvoie la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 * `poste` : l'onglet de travail donné par la coque (onglets à deux niveaux) ; sans lui, la liste fait ce qu'elle faisait avant (la ligne ouvre la fenêtre « Modifier »).
 * `seul` : identifiant d'un chantier (adresse « achatschantiers/liste/<id> », ouverte par une petite maison du village de l'accueil) : l'écran ne montre que lui,
 * archivé ou non, quelle que soit la vue, avec une pastille « Chantier : … » dont la croix ramène à la liste complète. Absent de la liste : un état vide calme.
 */
export function rendreEcran(conteneur, { seul = null, poste = null, memoire = memoireChantiers } = {}) {
  let vivant = true;
  // PERF1 · P1 : le dernier état lu de la liste (mémoire du module), montré tout de suite au retour dans l'onglet ; la liste est relue en arrière-plan.
  const cleMemoire = () => cleInstantane(clientBase(), 'chantiers-liste');
  const instantane = memoire?.retrouver(cleMemoire()) ?? null;
  let luA = null;
  let relectureRatee = false;
  let favorisLus = null;
  let etatAcces = 'chargement'; // chargement | connecte | non-regle | reconnexion | illisible
  let chantiers = [];
  let chiffres = null; // Map (identifiant -> ligne de la vue des chiffres) ; null = lecture impossible
  let favorisDispo = false;
  let lecture = 'chargement'; // chargement | ok | erreur
  let avertissement = '';
  let mode = null; // mode de la rentabilité (« relie » : les chantiers viennent du logiciel de chantier) ; null : pas lu, rien n'est caché
  let occupe = false;
  let fenetreOuverte = false; // la fenêtre est modale : elle ne grise pas les boutons de l'écran (ils le resteraient après « Annuler »)
  let numeroLecture = 0;
  // Onglets à deux niveaux : la recherche, les filtres et la vue sont gardés dans l'onglet de la liste (`poste.garder`) et repris au retour ; un état illisible = critères vides.
  const autreVue = prendreChangementDeVue();
  let criteres = seul === null ? criteresDepart(autreVue ? null : poste?.etat) : { ...CRITERES_CHANTIERS_VIDES };
  let vue = ['kanban', 'liste', 'archives'].includes(poste?.etat?.vue) && seul === null ? poste.etat.vue : lireVueChantiers(lirePreference('vue.achatschantiers', ''));
  let defilementRepris = false;
  let dernierDefilement = Number.isFinite(poste?.etat?.defilement) ? poste.etat.defilement : 0; // la DERNIÈRE position vue : garderEtat ne réécrit jamais celle du montage
  // Un clic de ligne ouvre l'ONGLET du chantier avec la coque d'onglets ET le module Factures dans le menu ; sinon la fenêtre « Modifier » comme avant (repli : rien ne se perd).
  const ongletsActifs = () => Boolean(poste?.ouvrirOnglet) && ongletsPossibles();
  const garderEtat = (avecDefilement = false) => {
    if (seul !== null) return; // la vue d'un seul chantier (village de l'accueil) n'écrase pas l'état de la liste
    if (avecDefilement) dernierDefilement = Math.max(0, Math.round(conteneur.scrollTop));
    try {
      poste?.garder?.({ criteres: JSON.parse(JSON.stringify(criteres)), vue, defilement: dernierDefilement });
    } catch { /* l'état de l'onglet n'est pas gardé : la liste marche quand même */ }
  };
  let tri = lireTriChantiers(lirePreference('tri.achatschantiers', ''));
  const donnees = () => creerDonnees({ client: clientBase(), actions: actionsBase() });
  const favoris = creerMagasinFavoris(async (genre, cle) => noterFavori(genre, cle, await donnees().basculerFavori(genre, cle)));

  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const avis = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'chantiers-avis' } });
  const erreurAction = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'action' } });
  const phraseRelie = h('p', { class: 'aide', hidden: true, dataset: { role: 'chantiers-relie' } }, PHRASE_RELIE_CHANTIERS);
  const zoneCreation = h('div', { class: 'creation-zone', hidden: true });
  const zone = h('div', { class: 'zone-affaires', dataset: { role: 'chantiers-zone' } });
  const bascule = h('div', { class: 'zone-bascule' });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const filtres = boutonFiltres({ auClic: () => { void ouvrirFiltres(null); } });
  /** Ouvre « Filtres » (sur le groupe d'une colonne quand on vient de son entonnoir). */
  async function ouvrirFiltres(groupe) {
    const r = await fenetreFiltres(criteres, { groupe: typeof groupe === 'string' ? groupe : null, chiffresDisponibles: chiffres !== null });
    if (r && vivant) { criteres = r; rendre(); }
  }
  const choixTri = selecteurTri({ options: CRITERES_TRI_CHANTIERS, valeur: tri.critere, sens: tri.sens, surChangement: (t) => changerTri(t) });
  function changerTri(t) { tri = { critere: t.critere, sens: t.sens }; ecrirePreference('tri.achatschantiers', `${tri.critere}:${tri.sens}`); rendre(); }
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter-chantiers' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un chantier', libelleAria: 'Rechercher un chantier', valeur: criteres.recherche, surSaisie: (v) => { criteres = { ...criteres, recherche: v }; rendre(); } },
    elements: { filtres: filtres.element, vues: bascule, pastilles: zonePastilles }, tri: choixTri.element,
  });
  barre.element.hidden = true;
  boutonExport.disabled = true;

  // Les deux modules montés : le titre est le bouton « Vue » (jamais sur la vue d'un seul chantier).
  const titre = lesDeuxMontes() && seul === null ? titreDesVues('suivi') : TITRE;
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-achats-chantiers', dataset: { module: 'achats' } },
    enteteListe({ titre, compteur, actions: [boutonExport] }),
    phraseRelie, zoneCreation, barre.element, avis, erreurAction, zone));

  const montrerErreurAction = (message) => { erreurAction.textContent = message ?? ''; erreurAction.hidden = !message; };

  // ------------------------------------------------------------ lecture
  async function verifier(forcer = false, enArrierePlan = false) {
    // PERF1 · P1 : avec un instantané, la liste est déjà affichée : ni rond ni texte de chargement, la lecture se fait en arrière-plan.
    if (!enArrierePlan) { etatAcces = 'chargement'; lecture = 'chargement'; rendre(); }
    let etat = 'illisible';
    try { etat = (await verifierAcces(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    etatAcces = etat;
    if (etat === 'connecte') await charger(enArrierePlan, enArrierePlan); else { memoire?.oublier(cleMemoire()); relectureRatee = false; rendre(); }
  }

  /** Lit les chantiers (obligatoire), puis les chiffres du budget et les favoris (facultatifs : leur échec ne bloque pas la liste). `silencieux` : relecture après une écriture (pas d'écran de chargement). */
  async function charger(silencieux, arrierePlan = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque : sa réponse tardive est ignorée
    if (!silencieux) { lecture = 'chargement'; rendre(); }
    const d = donnees();
    const ep = memoire?.epoque(); // relecture Fable : une lecture partie avant une écriture n'est jamais rangée
    // Le statut en vigueur et le mode ne se lisent que si la rentabilité est montée ; illisibles : notre statut et « + Chantier » comme avant.
    const [c, ch, fa, st, mo] = await Promise.allSettled([d.chargerChantiers(), d.chargerChiffres(), d.chargerFavoris(),
      rentabiliteMontee() ? d.chargerStatuts() : Promise.resolve(null), rentabiliteMontee() ? lireModeChantier(clientBase) : Promise.resolve(null)]);
    if (!vivant || numero !== numeroLecture) return;
    const avant = arrierePlan ? [chantiers, chiffres, favorisDispo, favorisLus, avertissement, mode] : null;
    mode = mo.status === 'fulfilled' ? mo.value : null;
    const etaitRatee = relectureRatee;
    if (c.status === 'fulfilled') {
      chantiers = avecStatutEnVigueur(c.value.chantiers, st.status === 'fulfilled' ? st.value : null); lecture = 'ok';
      avertissement = c.value.tronque ? c.value.message : '';
      luA = Date.now(); relectureRatee = false;
    } else if (c.reason?.code === 'reconnexion') {
      etatAcces = 'reconnexion'; memoire?.oublier(cleMemoire()); relectureRatee = false; rendre(); return;
    } else if (!silencieux) {
      console.warn('Chantiers : lecture impossible', c.reason?.code ?? c.reason?.message);
      lecture = 'erreur';
    } else if (arrierePlan) relectureRatee = true; // PERF1 · P1 : relecture d'arrière-plan ratée : le dernier état reste, avec son heure
    // Relecture silencieuse (après une écriture) : si la vue des chiffres ou les favoris échouent, on garde ce qui était déjà affiché.
    if (ch.status === 'fulfilled') chiffres = ch.value.chiffres; else if (!silencieux) chiffres = null;
    if (ch.status === 'fulfilled' && ch.value.tronque) avertissement = avertissement || ch.value.message;
    if (fa.status === 'fulfilled') { favorisDispo = true; favorisLus = fa.value; favoris.charger(fa.value); } else if (!silencieux) { favorisDispo = false; favorisLus = null; }
    if (lecture === 'ok' && c.status === 'fulfilled') memoire?.garder(cleMemoire(), { chantiers, chiffres, favorisDispo, favorisLus, avertissement, mode }, { epoque: ep, lueA: luA });
    // PERF1 · P1 : une relecture d'arrière-plan qui rend les mêmes données ne redessine rien (aucun clignotement).
    if (avant && !etaitRatee && !relectureRatee && memesDonnees(avant, [chantiers, chiffres, favorisDispo, favorisLus, avertissement, mode])) return;
    rendre();
  }

  // ------------------------------------------------------------ dessin
  function etoile(c) {
    if (!favorisDispo) return null;
    return boutonEtoile({ favori: favoris.est(GENRE_CHANTIER, c.id), libelle: libelleChantier(c), surBascule: () => { void favoris.basculer(GENRE_CHANTIER, c.id).then(() => { if (vivant) refocaliser(c.id, 'basculer-favori'); }); } });
  }
  function boutonMenu(c) {
    if (compteLecteur()) return null; // un compte lecteur ne modifie ni n'archive
    const titre = libelleChantier(c);
    const entrees = () => actionsChantier(c).map((a) => ({ libelle: LIBELLE_ACTION_CHANTIER[a], icone: ICONE_ACTION[a], action: () => surAction(c, a) }));
    return annoncerMenu(h('button', {
      type: 'button', class: 'bouton-icone carte-menu', 'aria-label': `Actions : ${titre}`, 'aria-haspopup': 'menu', disabled: occupe, dataset: { action: 'menu-chantier' },
      onclick: (e) => { e.stopPropagation(); ouvrirMenu(e.currentTarget, entrees()); },
    }, icone('ellipsis', { taille: 16 })), entrees);
  }
  /**
   * Part du budget affichée. Relecture Fable de la PR 894 : la vue des chiffres a TOUJOURS une ligne par chantier (jointure à gauche) ; une ligne absente ou
   * contradictoire (budget sur le chantier, pas dans la vue) n'est donc pas « aucune facture » : « Pas disponible pour l'instant ». Sans budget : « non
   * calculable sans budget ». 0 % s'écrit « 0 % ». null seulement quand le chantier n'a pas de budget.
   */
  const pourcentage = (c) => {
    if (!c.budget_ht) return null;
    const l = chiffres?.get(c.id);
    return l && l.budget_renseigne ? textePourcentage(l.pct_budget_consomme) : TEXTE_PAS_DISPONIBLE;
  };
  /** Part du budget consommée (nombre), pour le filtre et le tri de sa colonne ; null quand elle n'est pas affichée (« — »). */
  const part = (c) => { const l = chiffres?.get(c.id); return l && l.budget_renseigne && typeof l.pct_budget_consomme === 'number' && Number.isFinite(l.pct_budget_consomme) ? l.pct_budget_consomme : null; };
  // Règle du 02/12/2026 (docs/consignes-ui.md) : une donnée manquante s'écrit « – » suivi du ⓘ commun ; la bulle dit pourquoi et quoi faire. Jamais de phrase dans la case.
  const manque = (bulle, libelle) => valeurManquante(bulle, libelle);
  /** La part du budget d'une case de la Liste : le pourcentage, ou « – ⓘ » (sans budget : non calculable ; chiffres illisibles ou ligne absente : pas disponible). */
  const cellulePart = (c) => {
    const pct = pourcentage(c);
    if (pct === null) return manque(BULLES_CHANTIER.sansBudgetCalcul, 'Part du budget');
    if (pct === TEXTE_PAS_DISPONIBLE) return manque(BULLES_CHANTIER.pasDisponible, 'Part du budget');
    // D5 (05/12/2026) : le niveau EN MOTS à côté du pourcentage quand il est mauvais (le même mot que la fiche) ; sinon rien de plus. La couleur n'est jamais seule.
    const niveau = chiffres?.get(c.id)?.niveau;
    return niveauMauvais(niveau) ? [pct, ' · ', h('span', { class: `fc-niveau niveau-${niveau}`, dataset: { role: 'niveau-budget', niveau } }, motNiveau(niveau))] : pct;
  };
  const dateOuManque = (v, libelle) => (v ? dateFr(v) : manque(BULLES_CHANTIER.date, libelle));

  function ouvrirRentabilite(id, nom) {
    const adresse = adresseRentabiliteChantier(id);
    if (ongletsActifs()) {
      try { garderEtat(true); poste.ouvrirOnglet({ ...posteDeChantier(id, nom), adresse }); return; } catch (e) { console.warn('Chantiers : onglet non ouvert', e?.message); }
    }
    naviguer(adresse);
  }

  /** Ouvre la fiche (la fenêtre « Modifier ») au clic, ou avec Entrée sur l'élément qui a le focus ; même chemin pour la carte du Kanban et la ligne de la Liste.
   *  Un clic sur un bouton ou un lien de l'élément (étoile, menu « … ») ne l'ouvre pas. */
  const surOuverture = (c) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrirChantier(c); };
  const libelleOuverture = () => (ongletsActifs() ? 'Ouvrir le chantier' : 'Modifier le chantier');
  /** Ouvre l'onglet du chantier (le même quel que soit l'écran d'arrivée) ; sans onglet possible ou en cas d'erreur de la coque, la fenêtre « Modifier » comme avant. */
  function ouvrirChantier(c) {
    // Q5 (06/12/2026) : un chantier ARCHIVÉ ouvre sa fiche dans l'onglet (lecture seule, mention « Chantier archivé ») ; sans onglet possible il n'ouvre rien (la fenêtre « Modifier » ne sert pas à un archivé).
    if (estArchive(c) && !ongletsActifs()) return;
    if (ongletsActifs()) {
      try { garderEtat(true); poste.ouvrirOnglet(posteDeChantier(c.id, c.nom)); return; } catch (e) { console.warn('Chantiers : onglet non ouvert', e?.message); }
    }
    void ouvrirFenetre(c);
  }

  function carte(c) {
    const titre = libelleChantier(c);
    const pct = pourcentage(c);
    return h('article', {
      class: 'carte-affaire', tabIndex: 0, dataset: { chantier: c.id }, 'aria-label': `${libelleOuverture()} : ${titre}`,
      onclick: surOuverture(c), onkeydown: surOuverture(c),
    },
    h('div', { class: 'carte-ligne' }, h('strong', { class: 'carte-titre' }, titre), infoStatut(c), etoile(c), boutonMenu(c)),
    // Règle du 02/12/2026, cas 1 tranché par Jérôme : sur une carte (pas d'en-tête de colonne), le libellé est écrit devant : « Code : – ⓘ », « Dates : – ⓘ », « Budget : – ⓘ » ; une seule date manque : « Début : – ⓘ » ou « Fin : – ⓘ ».
    h('span', { class: 'carte-sous', dataset: { role: 'code-client' } }, c.code ?? ['Code : ', manque(BULLES_CHANTIER.code, 'Code')], c.client ? ` · ${c.client}` : null),
    c.date_debut || c.date_fin_prevue ? h('span', { class: 'carte-sous', dataset: { role: 'dates' } }, c.date_debut ? dateFr(c.date_debut) : ['Début : ', manque(BULLES_CHANTIER.date, 'Date de début')], ' → ', c.date_fin_prevue ? dateFr(c.date_fin_prevue) : ['Fin : ', manque(BULLES_CHANTIER.date, 'Date de fin prévue')], c.date_fin_reelle ? ` (réelle ${dateFr(c.date_fin_reelle)})` : null)
      : h('span', { class: 'carte-sous', dataset: { role: 'dates-vides' } }, 'Dates : ', manque(BULLES_CHANTIER.dates, 'Dates')),
    h('div', { class: 'carte-pied' }, h('span', { class: 'carte-montant', dataset: { role: 'budget' } }, !c.budget_ht ? ['Budget : ', manque(BULLES_CHANTIER.budget, 'Budget')] : `${euros(c.budget_ht)} HT`),
      pct === null ? null : pct === TEXTE_PAS_DISPONIBLE ? h('span', { class: 'carte-sous', dataset: { role: 'part-raison' } }, 'Part du budget : ', manque(BULLES_CHANTIER.pasDisponible, 'Part du budget'))
        : h('span', { class: 'carte-sous', dataset: { valeur: 'part-budget' } }, `${pct} du budget`)));
  }

  function rendreKanban(liste) {
    const groupes = regrouperParStatut(liste);
    // Filtre Statut posé (A39) : une colonne dont le statut n'est pas coché reste affichée, vide, et la phrase grise dit pourquoi (jamais une colonne qui disparaît).
    const cacheeParStatut = (id) => (criteres.statuts?.length ?? 0) > 0 && !criteres.statuts.includes(id);
    const vide = (s) => (cacheeParStatut(s.id)
      ? h('p', { class: 'colonne-vide', dataset: { role: 'cachee-par-statut' } }, 'Cachées par le filtre Statut.')
      : h('p', { class: 'colonne-vide' }, 'Aucun chantier'));
    return h('div', { class: 'kanban tableau-chantiers-colonnes' }, STATUTS_CHANTIER.map((s) => h('section', { class: 'colonne', dataset: { colonne: s.id }, 'aria-label': s.libelle, style: { '--couleur': COULEUR_STATUT_CHANTIER[s.id] } },
      h('header', { class: 'colonne-tete' }, h('h2', {}, s.libelle), h('span', { class: 'colonne-totaux' }, texteTeteColonne(groupes[s.id].length, totalBudget(groupes[s.id])))),
      h('div', { class: 'colonne-corps' }, groupes[s.id].length === 0 ? vide(s) : groupes[s.id].map(carte)))));
  }

  function rendreTableau(liste) {
    // A36 (règle « fiche = vue table » du 29/11/2026) : la ligne ouvre la même fiche que la carte du Kanban. Un chantier archivé ne se modifie pas (son menu ne propose que « Désarchiver ») :
    // avec les onglets (Q5, 06/12/2026) sa ligne ouvre sa fiche en lecture seule ; sans onglets, elle n'ouvre rien.
    const ouvrable = (c) => (estArchive(c) && !ongletsActifs() ? {} : { tabIndex: 0, 'aria-label': `${libelleOuverture()} : ${libelleChantier(c)}`, onclick: surOuverture(c), onkeydown: surOuverture(c) });
    // A39 : chaque en-tête porte le bouton de tri (clic = trier, re-clic = sens inverse) et, à côté, l'entonnoir qui ouvre « Filtres » sur le groupe de la colonne.
    const entetes = COLONNES.map((c) => h('th', { scope: 'col', class: c.classe ?? '', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' },
        h('button', { type: 'button', class: 'tri', dataset: { tri: c.id }, onclick: () => changerTri(triApresClicColonneChantier(tri, c.id)) },
          c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
        entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonneFiltreeChantier(criteres, c.id), auClic: (colonne) => { void ouvrirFiltres(colonne); } }))));
    const lignes = liste.map((c) => h('tr', { class: 'ligne-liste', dataset: { chantier: c.id }, ...ouvrable(c) },
      h('td', { class: 'col-code', dataset: { libelle: 'Code' } }, c.code ?? manque(BULLES_CHANTIER.code, 'Code')),
      h('td', { dataset: { libelle: 'Chantier' } }, h('span', { class: 'cellule-nom' }, libelleChantier(c)), c.client ? h('span', { class: 'aide' }, ` · ${c.client}`) : null),
      h('td', { dataset: { libelle: 'Statut' } }, h('span', { class: 'pastille-statut', style: { '--couleur': COULEUR_STATUT_CHANTIER[c.statut] ?? 'var(--texte2)' } }, libelleStatutChantier(c.statut)), infoStatut(c) ? [' ', infoStatut(c)] : null),
      // Règle du 02/12/2026 : une cellule sans valeur montre « – » et le ⓘ ; la bulle dit pourquoi, avec les mêmes mots que la carte et la fenêtre.
      h('td', { class: 'montant', dataset: { libelle: 'Budget HT', role: 'budget' } }, !c.budget_ht ? manque(BULLES_CHANTIER.budget, 'Budget HT') : euros(c.budget_ht)),
      h('td', { class: 'montant', dataset: { libelle: 'Part du budget', role: 'part' } }, cellulePart(c)),
      h('td', { dataset: { libelle: 'Début', role: 'debut' } }, dateOuManque(c.date_debut, 'Début')),
      h('td', { dataset: { libelle: 'Fin prévue', role: 'fin' } }, dateOuManque(c.date_fin_prevue, 'Fin prévue'), c.date_fin_reelle ? h('span', { class: 'aide' }, ` · réelle ${dateFr(c.date_fin_reelle)}`) : null),
      h('td', { class: 'col-actions' }, etoile(c), boutonMenu(c))));
    return h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-chantiers' },
      h('thead', {}, h('tr', {}, entetes, h('th', { scope: 'col', class: 'col-actions' }, h('span', { class: 'sr-only' }, 'Actions')))),
      h('tbody', {}, lignes)));
  }

  let dernier = { archives: false, affiches: [] };
  function rendre() {
    if (!vivant) return;
    // un seul chantier (adresse « liste/<id> ») : pas de bouton « Archives » (il montrerait d'autres chantiers) ; archivé, il est montré en tableau, donc « Liste » est cochée
    const seulArchive = seul !== null && chantierSeul(chantiers, seul).some((c) => c.archive === true);
    const vuesPossibles = [['kanban', 'Kanban', 'square-kanban'], ['liste', 'Liste', 'list'], ...(seul !== null ? [] : [['archives', 'Archives', 'archive']])];
    remplir(bascule, basculeVues({ vues: vuesPossibles, courante: seulArchive && vue === 'kanban' ? 'liste' : vue, surChangement: changerVue }));
    const pret = etatAcces === 'connecte' && lecture === 'ok';
    // « + Chantier » : jamais pour un compte lecteur, ni en mode relié (les chantiers viennent alors du logiciel de chantier, dit sous l'en-tête).
    phraseRelie.hidden = mode !== 'relie';
    if (etatAcces === 'connecte') void peindreCreationTiers(zoneCreation, { relie: mode === 'relie', lecteur: compteLecteur(), client: clientBase, chantiers: () => chantiers, apres: () => window.dispatchEvent(new CustomEvent(EVENEMENT_CHANTIERS)) });
    if (mode !== null) noterModeRelie(mode === 'relie');
    barre.element.hidden = !(pret && chantiers.length > 0);
    avis.hidden = !(pret && avertissement) && !(pret && !favorisDispo) && !(pret && relectureRatee);
    // PERF1 · P1 : la phrase de la relecture ratée porte data-role="relecture-impossible" (le même repère sur tous les écrans).
    const mots = !pret ? [] : [relectureRatee ? h('span', { dataset: { role: 'relecture-impossible' } }, texteRelectureImpossible(luA)) : '', avertissement, favorisDispo ? '' : 'Les favoris ne sont pas disponibles pour l’instant.'].filter(Boolean);
    remplir(avis, ...mots.flatMap((m, i) => (i === 0 ? [m] : [' ', m])));
    remplir(compteur, '');
    if (etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement')) { remplir(zone, chargement()); boutonExport.disabled = true; return; }
    if (etatAcces !== 'connecte') { dessinerEtatAcces(zone, etatAcces, (forcer) => verifier(forcer)); boutonExport.disabled = true; return; }
    if (lecture === 'erreur') { remplir(zone, etatErreur(MESSAGE_LECTURE, () => charger(false))); boutonExport.disabled = true; return; }
    if (chantiers.length === 0) {
      const creable = !compteLecteur() && mode !== 'relie'; // le bouton du milieu : seulement quand on peut créer, et seulement tant qu'il n'y a aucun chantier
      const zoneVide = etatVide(creable ? MESSAGE_VIDE : MESSAGE_VIDE_SANS_CREATION);
      if (creable) zoneVide.append(h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'nouveau-chantier' }, onclick: () => ouvrirFenetre(null) }, icone('plus', { taille: 16 }), 'Chantier'));
      remplir(zone, zoneVide); boutonExport.disabled = true; return;
    }
    const archives = vue === 'archives';
    const unSeul = seul !== null ? chantierSeul(chantiers, seul) : null;
    const dansLaVue = unSeul ?? chantiersDeVue(chantiers, vue);
    const affiches = trierChantiers(filtrerChantiers(criteres.favoris === 'oui' && favorisDispo ? dansLaVue.filter((c) => favoris.est(GENRE_CHANTIER, c.id)) : dansLaVue, criteres, { part }), tri, { part });
    dernier = { archives, affiches };
    filtres.majCompte(nombreFiltresChantiers(criteres));
    choixTri.maj(tri.critere, tri.sens);
    remplir(zonePastilles,
      unSeul?.length ? h('span', { class: 'pastille-filtre', dataset: { role: 'pastille-chantier-seul' } }, `Chantier : ${libelleChantier(unSeul[0])}`,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': 'Voir tous les chantiers', onclick: () => naviguer(ROUTE) }, icone('x', { taille: 12 }))) : null,
      pastillesChantiers(criteres).map((p) => h('span', { class: 'pastille-filtre' }, p.cle === 'favoris' && !favorisDispo ? `${p.libelle} (pas lus pour l’instant : tout est montré)` : p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => { criteres = retirerCritereChantier(criteres, p); rendre(); } }, icone('x', { taille: 12 })))),
      nombreFiltresChantiers(criteres) > 1 || (nombreFiltresChantiers(criteres) && criteres.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => { criteres = { ...CRITERES_CHANTIERS_VIDES }; majChampRecherche(); rendre(); } }, 'Tout effacer') : null);
    remplir(compteur, texteCompteurChantiers(dansLaVue.length, affiches.length, archives));
    boutonExport.disabled = affiches.length === 0;
    boutonExport.title = affiches.length === 0 ? TEXTE_RIEN_A_EXPORTER : 'Télécharger ce qui est affiché (fichier pour tableur)';
    if (unSeul && unSeul.length === 0) { // le chantier de l'adresse n'est plus dans la liste (supprimé dans la base) : un état vide calme, pas une erreur
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'chantier-absent' } },
        h('p', {}, 'Ce chantier n’est plus dans la liste.'),
        h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE), dataset: { action: 'voir-tous-chantiers' } }, 'Voir tous les chantiers')));
      return;
    }
    if (affiches.length === 0) {
      const filtre = criteresChantiersActifs(criteres);
      remplir(zone, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } },
        h('p', {}, filtre ? 'Aucun chantier ne correspond à ta recherche.' : archives ? 'Aucun chantier archivé.' : 'Tous les chantiers sont archivés.'),
        filtre ? h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: () => { criteres = { ...CRITERES_CHANTIERS_VIDES }; majChampRecherche(); rendre(); } }, 'Tout effacer') : null));
      return;
    }
    // un seul chantier archivé : le Kanban ne montre jamais les archivés, il est donc montré en tableau
    remplir(zone, vue === 'kanban' && !unSeul?.some((c) => c.archive === true) ? rendreKanban(affiches) : rendreTableau(affiches));
    garderEtat();
    if (!defilementRepris) { defilementRepris = true; const d = poste?.etat?.defilement; if (Number.isFinite(d) && d > 0) conteneur.scrollTop = d; } // position de défilement reprise une seule fois
  }
  const majChampRecherche = () => { if (barre.champ.value !== criteres.recherche) barre.champ.value = criteres.recherche; };

  function changerVue(v) {
    vue = v; montrerErreurAction(null);
    if (v !== 'archives') ecrirePreference('vue.achatschantiers', v); // « Archives » n'est jamais la vue par défaut
    rendre();
  }

  /** Après une relecture, le focus revient sur l'élément de la ligne concernée (celui qui le tenait a pu disparaître). */
  function refocaliser(id, action) {
    setTimeout(() => { zone.querySelector(`[data-chantier="${CSS.escape(id)}"] [data-action="${action}"]`)?.focus(); }, 0);
  }

  // ------------------------------------------------------------ actions
  async function ouvrirFenetre(c) {
    if (occupe || fenetreOuverte) return;
    fenetreOuverte = true;
    montrerErreurAction(null);
    let r;
    try {
      r = await ouvrirFenetreChantier({
        client: clientBase, actions: actionsBase, chantier: c, chiffres: c ? chiffres?.get(c.id) ?? null : null, chiffresDisponibles: chiffres !== null, chantiers,
        sansChiffres: ongletsActifs(), // avec les onglets, les chiffres sont sur la fiche du chantier (dessin D1) ; sans, la fenêtre garde son bloc
        surRefus: () => { void charger(true); }, // un autre a pu fermer ou archiver le chantier : on relit la liste, la fenêtre garde le message du serveur
      });
    } finally { fenetreOuverte = false; }
    if (!vivant) return;
    if (!r.ecrit && !r.message) return;
    if (r.message) direResultatChantier(r);
    // Créé mais vendu refusé (B-D4) : le chantier s'ouvre sur son volet « Rentabilité » pour le ressaisir.
    if (r.venduRefuse && r.id !== null) { ouvrirRentabilite(r.id, r.nom); return; }
    if (!c && seul !== null) { naviguer(ROUTE); return; } // créé depuis la vue d'un seul chantier : la liste complète, pour le voir
    await charger(true);
    if (c) refocaliser(c.id, 'menu-chantier');
  }

  /** Archiver (confirmation, puis « Annuler » pendant 8 s) ou désarchiver (direct, sans confirmation) ; la liste est relue après. */
  async function archiver(c) {
    if (occupe) return;
    const nom = libelleChantier(c);
    const t = textesArchivage(nom);
    montrerErreurAction(null);
    if (!actionArchivageChantier(c).archive) {
      occupe = true; rendre();
      try { await donnees().desarchiver(c.id); } catch (e) { montrerErreurAction(e instanceof Error && e.message ? e.message : 'Une erreur est survenue, réessaie dans un instant.'); occupe = false; await charger(true); return; }
      occupe = false; await charger(true);
      if (vivant) toast(t.desarchive, { duree: DUREE_MESSAGE });
      return;
    }
    if (!(await confirmer(t.titre, t.message, { libelleOk: t.libelleOk }))) return;
    occupe = true; rendre();
    const res = await archiverPuisRelire(() => donnees().archiver(c.id), () => charger(true));
    occupe = false;
    if (!vivant) return;
    rendre();
    if (!res.ok) { montrerErreurAction(res.message); return; }
    toast(t.fait, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
      const r = await annulerArchivage(() => donnees().desarchiver(c.id), () => charger(true));
      if (vivant) toast(r.ok ? MESSAGE_REMIS : r.message, { type: r.ok ? 'info' : 'erreur', duree: r.ok ? DUREE_MESSAGE : 6000 });
    } } });
  }

  const surAction = (c, a) => { if (a === 'modifier') ouvrirFenetre(c); else archiver(c); };

  function exporter() {
    if (dernier.affiches.length === 0) return;
    telechargerTexte(nomFichierExport(dateJourFichier()), chantiersCsv(dernier.affiches));
    toast('Export téléchargé', { duree: DUREE_MESSAGE });
  }

  // PERF1 · P1 : l'état de l'instantané est posé AVANT l'abonnement aux favoris (l'abonnement dessine tout de suite : sinon un rond passerait un instant).
  if (instantane?.valeur) {
    const v = instantane.valeur;
    mode = v.mode ?? null; chantiers = v.chantiers ?? []; chiffres = v.chiffres ?? null; favorisDispo = v.favorisDispo === true; favorisLus = v.favorisLus ?? null; avertissement = v.avertissement ?? '';
    if (favorisDispo && favorisLus) favoris.charger(favorisLus);
    etatAcces = 'connecte'; lecture = 'ok'; luA = instantane.quand;
  }
  // Une étoile qui change redessine la liste tout de suite ; un échec d'enregistrement du favori est dit à l'endroit habituel des erreurs.
  const arreterFavoris = favoris.abonner(() => { const e = favoris.lireErreur(); if (e) montrerErreurAction(e.message); rendre(); });
  // La position de défilement est gardée dans l'onglet (au plus une fois par image) pour être reprise au retour.
  let imageDefilement = 0;
  const surDefilement = () => { if (!poste || imageDefilement) return; imageDefilement = requestAnimationFrame(() => { imageDefilement = 0; if (vivant) garderEtat(true); }); };
  if (poste) conteneur.addEventListener('scroll', surDefilement, { passive: true });
  const surCreation = () => { if (!vivant) return; if (seul !== null) { naviguer(ROUTE); return; } void charger(true); }; // créé par « + Nouveau » du menu (vue d'un seul chantier : la liste complète, pour le voir)
  window.addEventListener(EVENEMENT_CHANTIERS, surCreation);
  // PERF1 · P1 : l'instantané (s'il y en a un) remet tout de suite la liste de la visite d'avant, dessinée juste après le montage (après la remise à zéro du défilement
  // faite par ecrans.js, pour que la position gardée soit reprise) ; elle est relue en arrière-plan.
  if (instantane?.valeur) queueMicrotask(() => { if (vivant) rendre(); });
  else rendre();
  void verifier(false, !!instantane?.valeur);
  return () => { vivant = false; window.removeEventListener(EVENEMENT_CHANTIERS, surCreation); arreterFavoris(); conteneur.removeEventListener('scroll', surDefilement); if (imageDefilement) cancelAnimationFrame(imageDefilement); };
}
