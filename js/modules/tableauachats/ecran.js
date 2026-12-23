// Écran « Tableau de bord 2 » (module Achats) : six onglets (Dirigeant, Pilotage, Liste des factures, Prix et hausses, Lignes et articles, Fournisseurs et agences) lus dans la base de l'espace.
// LECTURE SEULE : rien n'est écrit, aucun lien vers une autre fiche. Chaque onglet garde ses propres filtres (Période et Chantier sont communs) tant que l'écran reste ouvert.
// États à l'écran : accès à régler, chargement, erreur de lecture (« Réessayer »), onglet vide ; le plafond de pages de la lecture est toujours dit à l'écran.
import { h, icone, remplir, vider, toast, iconeInfo } from '../../os/ui.js';
import { lien, remplacerAdresse } from '../../os/router.js';
import { annoncerCompteur } from '../../os/badges.js';
import { CLE_COMPTEUR_HAUSSES, ROUTE_TABLEAU } from './compteur-hausses.js';
import { lirePeriodeAchats, recompterNegociations } from '../achatscommun/periode-base.js';
import { verifierAcces } from '../../os/acces-base.js';
import { GENRE_CHANTIER } from '../achatscommun/favoris.js';
import { chargerFavoris, estFournisseurFavori, nomsFavoris } from '../achatscommun/favoris-partages.js';
import { memoireTableau } from './memoire.js';
import { TEXTE_CHARGEMENT_PRIX } from '../achatscommun/courbe-groupe.js'; // PERF1 · P1 : le même texte que la courbe des fiches
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { enteteListe } from '../crm/barre-liste.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { cleBaseTableau, lireDonnees, lirePrix, lirePoids, lireCalculsPrix, lireFournisseurs, compterHaussesATraiter, lireNegociationsPourCartes } from './donnees.js';
import { lireCouleurs, filtresBarre, alerte } from './composants.js';
import { FILTRES_PAR_ONGLET, actionNAValider, actionToutesPeriodes, actionVoirADecider, appliquerChangement, ecarteDuDefaut, filtrerChantiers, filtrerFacturesParParts, memoireParDefaut, nomFournisseur, rappelAValider, reinitialiser, valeursDistinctes } from './filtrage.js';
import { exporterFichier } from './export.js';
import { TEXTE_RIEN_A_EXPORTER } from './csv.js';
import { motsFactures } from './mots-factures.js';
import { rendreDirigeant, rendrePilotage, rendreListe } from './onglets-factures.js';
import { rendrePrix } from './onglet-prix.js';
import { chargerMoi } from './hausses.js';
import { rendreLignes } from './onglet-lignes.js';
import { rendreFournisseurs } from './onglet-fournisseurs.js';

export const TITRE = 'Tableau de bord des achats'; // même mot que l'entrée du menu Achats (rubrique Pilotage, js/os/registre.js), choix de Jérôme du 30/11/2026
// 30/11/2026 (Jérôme) : texte de l'icône ⓘ du titre, court (20 mots au plus).
export const EXPLICATION = 'Tes chiffres d’achats et de chantiers, tirés de tes factures. Ici, tu regardes seulement : rien n’est modifié.';
export const AIDE = 'Les tableaux de bord de tes achats et de tes chantiers, lus dans la base.';
export const ONGLETS = [
  { cle: 'dirigeant', libelle: 'Dirigeant' }, { cle: 'pilotage', libelle: 'Pilotage' }, { cle: 'liste', libelle: 'Liste des factures' },
  { cle: 'prix', libelle: 'Prix et hausses' }, { cle: 'lignes', libelle: 'Lignes et articles fournisseurs' }, { cle: 'fournisseurs', libelle: 'Fournisseurs et agences' },
];
const ONGLETS_FACTURES = ['dirigeant', 'pilotage', 'liste']; // les onglets qui affichent les factures et les chantiers
export const TEXTE_ERREUR = { factures: 'Les chiffres n’ont pas pu être lus. Réessaie dans un instant.', prix: 'Les prix n’ont pas pu être lus. Réessaie dans un instant.', lignes: 'Les lignes d’achat n’ont pas pu être lues. Réessaie dans un instant.', fournisseurs: 'Les fournisseurs n’ont pas pu être lus. Réessaie dans un instant.' };

/** Carte d'état d'accès : mêmes attributs que l'écran d'état commun des Achats (data-role « achats-etat »). */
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

const chargement = (texte) => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte));
const blocErreur = (texte, reessayer) => h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, texte),
  h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: reessayer }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));

/**
 * Monte l'écran dans `conteneur` et rend la fonction d'arrêt. `lire*`, `verifier` et `chargerEcharts` se remplacent dans les tests.
 */
/**
 * `hausses` (A21, plan C8) : ouvert depuis « Hausses de prix » du menu (adresse tableau/hausses) : onglet « Prix et hausses », pastille « À décider » allumée.
 * `lireLaPeriode` (plan C8) : la période de l'espace (12 ou 24 mois), lue une fois avant le premier affichage ; 12 sans la vue.
 * `surPremierNombre` (optimisation du chargement, étape 3) : seulement pour un écran ouvert par tableau/hausses ; reçoit, dès le montage, une promesse du nombre « à décider » de la
 * PREMIÈRE lecture des prix (null : lecture échouée, vue absente, liste coupée, accès non réglé ou écran quitté avant la fin). Le menu s'en sert au lieu de relire la même vue.
 * `vues` (PR P9) : { aVues, vueId, surHausses, avis, etatDepart, surEtat } allume la page à vues de « Prix et hausses » (bouton « Vue ▾ », phrase, état gardé) ; null = l'écran d'avant, à l'identique.
 * `lireLesCalculs` (C12, suite de la PR 892) : le calcul du surcoût en deux montants (vue 047), lu APRÈS l'affichage des prix ; ne lève jamais (null en échec).
 */
export function rendreEcran(conteneur, { liste = null, lire = lireDonnees, lireLesPrix = lirePrix, lireLePoids = lirePoids, lireLesCalculs = lireCalculsPrix, lireLesFournisseurs = lireFournisseurs, verifier = verifierAcces, chargerEcharts, hausses = false, lireLaPeriode = lirePeriodeAchats, compterATraiter = compterHaussesATraiter, lireLesNegociations = lireNegociationsPourCartes, compterLesNegociations = recompterNegociations, surPremierNombre = null, vues = null, memoireOnglets = memoireTableau } = {}) {
  // PERF1 · P1 : la page « Prix en hausse » garde son dernier état lu (mémoire du module) : au retour dans l'onglet, il s'affiche tout de suite et les prix sont relus en arrière-plan.
  // Le tableau de bord (sans `hausses`) garde son chargement d'avant.
  const cleMemoire = () => (hausses ? cleInstantane({ cleBase: cleBaseTableau }, 'prix-en-hausse') : null);
  const instantane = hausses ? memoireOnglets?.retrouver(cleMemoire()) ?? null : null;
  let luA = null;
  let relectureRatee = false; // la relecture d'arrière-plan des prix a échoué : le dernier état reste, avec son heure
  const page = h('div', { class: 'page page-liste page-tableauachats', dataset: { module: 'achats' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  // Étape 3 : le nombre « à décider » de la première lecture des prix, rendu au menu (une seule fois ; null au moindre doute, le menu recompte alors lui-même).
  let rendrePremierNombre = () => {};
  if (hausses && typeof surPremierNombre === 'function') surPremierNombre(new Promise((r) => { rendrePremierNombre = r; }));
  let pret = false; // faux tant que la période n'est pas lue : rien ne se dessine avant (les filtres par défaut et le dessin lisent periodeAchats())
  let chargerLance = false; // « charger() » (factures et chantiers) ne part qu'une fois, au bon moment (voir lancerCharger)
  let onglet = hausses ? 'prix' : 'dirigeant';
  let filtreAdresse = hausses && !vues; // filtre venu de l'adresse : quand « À décider » est éteinte ou l'onglet quitté, l'adresse redevient celle du tableau de bord
  let memoire = memoireParDefaut(); // une mémoire de filtres par onglet ; Période et Chantier restent communs
  let donnees = null, erreur = null, enCours = false; // factures et chantiers
  let prix = { donnees: null, erreur: null, chargement: false };
  let fourn = { donnees: null, erreur: null, chargement: false };
  // A87 : « Poids € » de « Prix et hausses », lu à part (vue lente), APRÈS les prix (relecture Fable 3) : null (pas encore lu) | 'calcul' | 'ok' | 'absent' | 'erreur'.
  // `tronque` : la vue a atteint le plafond de pages (l'onglet le dit).
  let poids = { etat: null, classes: null, tronque: false };
  let surPoids = null; // l'onglet affiché se met à jour sur place quand le poids arrive (la recherche garde son focus)
  let numeroNegociations = 0;
  let surNegociations = null; // négociation des hausses (PR B1) : les zones de décision des cartes se redessinent quand les négociations arrivent
  let surCalculs = null; // C12 (Q65) : seules les boîtes du surcoût du détail ouvert sont refaites quand le calcul 047 arrive
  let prixDemande = false, fournDemande = false, poidsDemande = false, poidsVoulu = false;
  let numero = 0, numeroPrix = 0, numeroFourn = 0; // une lecture plus ancienne qui arrive après est ignorée
  let fichierExport = null;
  let plein = false;
  const etats = {};
  const aLiberer = []; // ce que les onglets demandent de libérer à l'arrêt de l'écran (ctx.surArret)
  const graphiques = [];
  const ctx = {
    couleurs: () => lireCouleurs(),
    graphiques,
    chargerEcharts,
    exporter(fichier) { fichierExport = fichier; majExport(); },
    etatOnglet(nom, init) { if (!etats[nom]) etats[nom] = init(); return etats[nom]; },
    liste, // « Prix en hausse » : { deplis, ouvrir(groupe, article) } ; null = le tableau de bord
    surArret(fonction) { if (typeof fonction === 'function') aLiberer.push(fonction); },
    libererGraphiques() { for (const g of graphiques.splice(0)) g.dispose(); },
    relirePrix: () => chargerLesPrix(),
    vues: vues ? { ...vues, surVue: () => majContenu() } : null, // PR P9 : la page à vues (l'onglet « Prix et hausses » se redessine entier quand la vue change)
    aTraiterAuDepart: hausses && !vues, // plan C8 : l'onglet « Prix et hausses » démarre avec la pastille « À décider » allumée
    surATraiter(v) { if (!v) quitterFiltreAdresse(); }, // la pastille « À décider » vient de changer
    // Plan C8 : après une décision sur une hausse, le compteur du menu est recompté par la base (une erreur : le compteur garde son nombre).
    recompterMenu() { compterATraiter().then((n) => { if (vivant) annoncerCompteur(CLE_COMPTEUR_HAUSSES, n); }).catch((e) => console.warn('Hausses à décider : compteur non relu', e?.code ?? e?.message)); },
    poids: () => poids,
    relirePoids: () => chargerLePoids(),
    ecouterPoids(f) { surPoids = f; },
    ecouterCalculs(f) { surCalculs = f; },
    ecouterNegociations(f) { surNegociations = f; },
    // Négociation des hausses : après « À négocier » ou une note de résultat, on relit les négociations (sans toucher au reste) et on recompte le menu « Négociations ».
    relireNegociations: () => (prix.donnees ? chargerLesNegociations(prix.donnees) : Promise.resolve(true)),
    recompterNegociations() { void compterLesNegociations(); },
  };
  function quitterFiltreAdresse() {
    if (!filtreAdresse) return;
    filtreAdresse = false;
    remplacerAdresse(ROUTE_TABLEAU);
  }

  // ---- cadre (titre, onglets, boutons) : construit une fois, mis à jour sur place
  const boutonsOnglets = ONGLETS.map((t) => h('button', { type: 'button', class: 'ta-bouton', dataset: { onglet: t.cle }, 'aria-pressed': 'false', onclick: () => choisir(t.cle) }, t.libelle));
  const boutonActualiser = h('button', { type: 'button', class: 'ta-bouton ta-bouton-icone', dataset: { action: 'actualiser' }, 'aria-label': 'Actualiser', title: 'Actualiser', onclick: () => actualiser() }, icone('refresh-cw', { taille: 16 }));
  const boutonPlein = h('button', { type: 'button', class: 'ta-bouton ta-bouton-icone', dataset: { action: 'plein-ecran' }, 'aria-pressed': 'false', 'aria-label': 'Plein écran', title: 'Plein écran', onclick: () => basculerPlein() }, icone('maximize', { taille: 16 }));
  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'exporter' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const barre = h('div', { class: 'ta-barre' }, h('div', { class: 'ta-onglets', role: 'group', 'aria-label': 'Tableaux' }, boutonsOnglets), h('div', { class: 'ta-barre-actions' }, boutonActualiser, boutonPlein));
  const zone = h('div', { class: 'ta-zone', dataset: { role: 'zone' } });
  const quitterPlein = h('button', { type: 'button', class: 'ta-bouton ta-quitter', dataset: { action: 'quitter-plein' }, onclick: () => basculerPlein(false) }, icone('minimize', { taille: 16 }), 'Quitter le plein écran');
  const zoneFiltres = h('div', { class: 'ta-zone-filtres' });
  const zoneContenu = h('div', { class: 'ta-zone-contenu' });
  zone.append(zoneFiltres, zoneContenu);
  const entete = enteteListe({ titre: h('div', { class: 'titre-avec-aide' }, h('h1', {}, TITRE), iconeInfo(EXPLICATION, 'tableau de bord')), actions: [boutonExport] });
  const corps = h('div', { class: 'ta-corps' });
  if (liste) {
    // « Prix en hausse » : la liste seule (pas d'onglets du tableau de bord) ; « Actualiser » reste à côté d'« Exporter », le titre est le bouton de vue.
    page.classList.add('ta-liste-prix');
    liste.filtres = zoneFiltres;
    page.append(h('div', { class: 'ta-liste-actions' }, boutonActualiser, boutonExport), corps);
  } else page.append(entete, corps);

  function majExport() {
    const vide = !fichierExport || !fichierExport.lignes.length;
    boutonExport.disabled = !fichierExport;
    boutonExport.title = vide ? TEXTE_RIEN_A_EXPORTER : 'Exporter le tableau affiché (fichier pour Excel)';
  }
  function exporter() {
    if (!exporterFichier(fichierExport)) toast(TEXTE_RIEN_A_EXPORTER);
  }
  function sourceCourante() {
    if (onglet === 'fournisseurs') return fourn;
    if (onglet === 'prix' || onglet === 'lignes') return prix;
    return { donnees, erreur, chargement: enCours };
  }
  function majBarre() {
    boutonsOnglets.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.onglet === onglet)));
    const s = sourceCourante();
    const occupe = Boolean(s.chargement);
    boutonActualiser.disabled = occupe;
    const libelle = occupe ? 'Actualisation…' : 'Actualiser';
    boutonActualiser.setAttribute('aria-label', libelle);
    boutonActualiser.title = libelle;
    boutonPlein.disabled = !s.donnees || Boolean(s.erreur);
    boutonPlein.setAttribute('aria-pressed', String(plein));
    remplir(boutonPlein, icone(plein ? 'minimize' : 'maximize', { taille: 16 }));
    const l = plein ? 'Quitter le plein écran' : 'Plein écran';
    boutonPlein.setAttribute('aria-label', l);
    boutonPlein.title = l;
  }
  function basculerPlein(valeur = !plein) {
    plein = valeur;
    zone.classList.toggle('ta-plein', plein);
    document.body.classList.toggle('ta-plein-actif', plein);
    if (plein) zone.prepend(quitterPlein); else quitterPlein.remove();
    majBarre();
    majContenu(); // les graphiques prennent la nouvelle taille
  }
  const surTouche = (e) => { if (e.key === 'Escape' && plein) basculerPlein(false); };
  document.addEventListener('keydown', surTouche);

  /** Range le dernier état lu dans la mémoire du module (PERF1 · P1) : les prix (avec leurs calculs et négociations posés dessus), les factures et le « Poids € ». */
  // Relecture Fable : `ep` = l'époque des écritures notée au départ d'une lecture à part (factures, calculs, poids) ; elle doit être celle de la lecture des prix.
  let epoqueLecture;
  function garderInstantane(ep) {
    if (!hausses || !prix.donnees || (ep !== undefined && ep !== epoqueLecture)) return;
    memoireOnglets?.garder(cleMemoire(), { prix: prix.donnees, donnees, poids: poids.etat === 'ok' || poids.etat === 'absent' ? poids : null }, { epoque: epoqueLecture, lueA: luA });
  }
  /** PERF1 · P1 : l'instantané se dessine tout de suite (la période de la session est déjà connue), puis l'accès, la période et les prix sont relus en arrière-plan. */
  async function demarrerDepuisInstantane(v) {
    prix = { donnees: v.prix, erreur: null, chargement: false }; prixDemande = true;
    if (v.donnees) donnees = v.donnees;
    if (v.poids) { poids = v.poids; poidsDemande = true; }
    luA = instantane.quand; epoqueLecture = memoireOnglets.epoque();
    memoire = memoireParDefaut();
    pret = true;
    remplir(corps, liste ? null : barre, zone);
    majExport();
    choisir(onglet, true);
    rendrePremierNombre(v.prix?.aTraiter ? v.prix.aTraiter.size : null);
    let etat = 'illisible';
    try { etat = (await verifier(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { memoireOnglets?.oublier(cleMemoire()); pret = false; remplir(corps, h('p', { class: 'aide' }, AIDE), carteAcces(etat, (f) => demarrer(f))); return; }
    await lireLaPeriode();
    if (!vivant) return;
    await chargerLesPrix({ arrierePlan: true });
    if (vivant && v.poids) void chargerLePoids({ silencieux: true }); // relecture Fable : le « Poids € » est relu aussi, en silence
    if (vivant) lancerCharger();
  }

  // ---- lectures
  async function demarrer(forcer = false) {
    remplir(corps, chargement(TEXTE_CHARGEMENT));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { rendrePremierNombre(null); remplir(corps, h('p', { class: 'aide' }, AIDE), carteAcces(etat, (f) => demarrer(f))); return; }
    if (hausses) remplir(corps, chargement(TEXTE_CHARGEMENT_PRIX)); // PERF1 · P1 : l'accès est vérifié, le rond dit maintenant ce qu'il lit
    // Plan C8 : la période de l'espace est lue AVANT le premier affichage (le filtre Période de « Prix et hausses » et la courbe en dépendent). Ne lève jamais (12 sans la vue).
    // Étape 3 (c) : elle part en même temps que la lecture de l'onglet de départ (les prix pour tableau/hausses, sinon les factures) ; rien ne se dessine avant les deux (`pret`).
    const periode = lireLaPeriode();
    let lectureDepart = null;
    if (hausses) { prixDemande = true; chargerLesPrix(); } else lectureDepart = lancerCharger();
    await periode;
    if (!vivant) return;
    memoire = memoireParDefaut();
    pret = true;
    remplir(corps, liste ? null : barre, zone);
    majExport();
    choisir(onglet, true);
    apresPremierAffichagePrix();
    await lectureDepart;
  }
  /**
   * Étape 3 (b) : sur l'onglet des prix (adresse tableau/hausses), les factures et les chantiers (inutiles à cet onglet, sauf la liste du filtre « Chantier ») ne sont lus qu'APRÈS le
   * premier affichage des prix, ou dès que cette lecture échoue, ou dès qu'on clique un onglet qui en a besoin (Dirigeant, Pilotage, Liste). Une seule fois ; les relectures passent par `charger`.
   */
  function lancerCharger() {
    if (chargerLance) return null;
    chargerLance = true;
    return charger();
  }
  function apresPremierAffichagePrix() {
    if (hausses && pret && !prix.chargement) lancerCharger();
  }
  async function charger() {
    const n = ++numero;
    enCours = true; erreur = null;
    majBarre(); if (ONGLETS_FACTURES.includes(onglet)) majContenu(); // l'onglet des prix ne se redessine pas (une carte ouverte, le focus et les graphiques restent)
    const ep = memoireOnglets?.epoque();
    try { const d = await lire(); if (!vivant || n !== numero) return; donnees = d; garderInstantane(ep); } catch (e) {
      if (!vivant || n !== numero) return;
      erreur = e?.code === 'reconnexion' ? 'reconnexion' : 'lecture';
      console.warn('Tableau de bord : lecture impossible', e?.code ?? e?.message);
    }
    enCours = false;
    majBarre(); majFiltres(); if (ONGLETS_FACTURES.includes(onglet)) majContenu(); // sur Prix, Lignes ou Fournisseurs : seulement la barre et les filtres (la liste des chantiers)
  }
  /** `arrierePlan` (PERF1 · P1) : relecture d'un instantané déjà affiché : rien ne se redessine pendant la lecture, ni après si les prix n'ont pas changé. */
  async function chargerLesPrix({ arrierePlan = false } = {}) {
    const n = ++numeroPrix;
    const ep = memoireOnglets?.epoque();
    prix = { ...prix, erreur: null, chargement: true };
    majBarre(); if (!arrierePlan && (onglet === 'prix' || onglet === 'lignes' || onglet === 'fournisseurs')) majContenu();
    try {
      const [d] = await Promise.all([lireLesPrix(), chargerMoi()]); if (!vivant) { rendrePremierNombre(null); return; } if (n !== numeroPrix) return;
      luA = Date.now(); epoqueLecture = ep;
      const ancien = prix.donnees;
      if (arrierePlan && !relectureRatee && ancien && memesDonnees({ ...ancien, calculs: undefined, negociations: undefined }, d)) {
        // Mêmes prix : l'affichage reste tel quel ; les négociations et le calcul du surcoût sont relus sur place (seules leurs zones se redessinent).
        prix = { donnees: ancien, erreur: null, chargement: false };
        if (ancien.aTraiter) annoncerCompteur(CLE_COMPTEUR_HAUSSES, ancien.aTraiter.size);
        garderInstantane();
        majBarre();
        void chargerLesNegociations(ancien);
        void chargerLesCalculs(ancien);
        return;
      }
      relectureRatee = false;
      prix = { donnees: d, erreur: null, chargement: false };
      garderInstantane();
      rendrePremierNombre(d?.aTraiter ? d.aTraiter.size : null); // étape 3 : le menu reprend ce nombre (null : il recompte lui-même)
      if (d?.aTraiter) annoncerCompteur(CLE_COMPTEUR_HAUSSES, d.aTraiter.size); // plan C8 : le menu dit le même nombre que la pastille « À décider » (même vue)
      if (poidsVoulu && !poidsDemande) chargerLePoids(); // A87 : le « Poids € » (vue lente) ne part qu'une fois les prix lus
      void chargerLesNegociations(d); // négociation des hausses : les états des négociations partent aussi après l'affichage
      void chargerLesCalculs(d); // C12 : la vue 047 part juste après ; l'onglet s'affiche sans l'attendre (« Surcoût sur un an : … » dans les boîtes)
    } catch (e) {
      if (!vivant) { rendrePremierNombre(null); return; }
      if (n !== numeroPrix) return;
      console.warn('Tableau de bord : prix illisibles', e?.code ?? e?.message);
      rendrePremierNombre(null); // lecture ratée : le menu recompte lui-même (filet)
      if (e?.code === 'reconnexion') memoireOnglets?.oublier(cleMemoire());
      if (arrierePlan && prix.donnees && e?.code !== 'reconnexion') relectureRatee = true;
      prix = { donnees: e?.code === 'reconnexion' && arrierePlan ? null : prix.donnees, erreur: e?.code === 'reconnexion' ? 'reconnexion' : 'lecture', chargement: false };
    }
    majBarre(); majFiltres(); majContenu();
    apresPremierAffichagePrix();
  }
  /**
   * C12 (suite de la relecture Fable de la PR 892, Q65) : le calcul du surcoût en deux montants (vue 047, sur tout l'espace) est lu APRÈS l'affichage de l'onglet.
   * Le résultat (Map, ou null en échec : repli C5) est posé sur l'objet des prix déjà affiché (`d`, celui que l'onglet a reçu), puis seules les boîtes du
   * surcoût du détail ouvert sont refaites (rappel ecouterCalculs : ni le tableau, ni la courbe, ni une décision en cours, ni le focus ne bougent).
   * Relecture Fable de la PR 894 : une « Actualisation » en cours ou ratée ne rend PAS cette lecture caduque (sinon « … » pour toujours) ; seuls comptent des
   * prix affichés remplacés par d'autres (qui ont alors leur propre lecture du calcul).
   */
  async function chargerLesCalculs(d) {
    const ep = memoireOnglets?.epoque();
    let c = null;
    try { c = await lireLesCalculs(); } catch (e) { console.warn('Prix et hausses : calcul du surcoût en deux montants indisponible', e?.code ?? e?.message); c = null; }
    if (!vivant || prix.donnees !== d) return;
    if (c === null && d.calculs) return; // PERF1 · P1 : une relecture ratée garde le calcul déjà affiché
    d.calculs = c ?? null;
    garderInstantane(ep);
    if (onglet === 'prix' && surCalculs) surCalculs();
  }
  /**
   * Négociation des hausses (048, PR B1) : les négociations (v_negociations, vue empilée) sont lues APRÈS l'affichage, comme le calcul du surcoût : l'onglet ne les attend pas.
   * Le résultat (liste, ou null en échec : les cartes gardent leur état d'avant) est posé sur l'objet des prix affiché ; seules les zones de décision se redessinent.
   */
  async function chargerLesNegociations(d) {
    const numero = ++numeroNegociations; // seule la dernière lecture compte (une lecture lente ne remplace pas une plus récente)
    let n = null;
    try { n = await lireLesNegociations(); } catch (e) { console.warn('Prix et hausses : négociations indisponibles', e?.code ?? e?.message); n = null; }
    if (!vivant || prix.donnees !== d || numero !== numeroNegociations) return true;
    d.negociations = n ?? d.negociations ?? null;
    if (onglet === 'prix' && surNegociations) surNegociations();
    return n !== null; // faux : la relecture a échoué (la carte garde ce qu'elle savait)
  }
  /** `silencieux` (PERF1 · P1, relecture Fable) : relecture au retour depuis l'instantané : pas d'état « calcul », valeur gardée si la lecture échoue, redessin seulement si changé. */
  async function chargerLePoids({ silencieux = false } = {}) {
    poidsDemande = true;
    const ep = memoireOnglets?.epoque();
    const silence = silencieux && (poids.etat === 'ok' || poids.etat === 'absent');
    if (!silence) { poids = { etat: 'calcul', classes: poids.classes, tronque: poids.tronque }; if (onglet === 'prix' && surPoids) surPoids(); }
    let r;
    try { r = await lireLePoids(); } catch { r = { etat: 'erreur', classes: poids.classes, tronque: poids.tronque }; }
    if (!vivant) return;
    const lu = { etat: r.etat, classes: r.classes, tronque: Boolean(r.tronque) };
    if (silence && (lu.etat !== 'ok' && lu.etat !== 'absent')) return;
    if (silence && memesDonnees(lu, poids)) return;
    poids = lu;
    garderInstantane(ep);
    if (onglet === 'prix' && surPoids) surPoids();
  }
  async function chargerLesFournisseurs() {
    const n = ++numeroFourn;
    fourn = { ...fourn, erreur: null, chargement: true };
    majBarre(); if (onglet === 'fournisseurs') majContenu();
    try { const d = await lireLesFournisseurs(); if (!vivant || n !== numeroFourn) return; fourn = { donnees: d, erreur: null, chargement: false }; } catch (e) {
      if (!vivant || n !== numeroFourn) return;
      console.warn('Tableau de bord : fournisseurs illisibles', e?.code ?? e?.message);
      fourn = { donnees: fourn.donnees, erreur: e?.code === 'reconnexion' ? 'reconnexion' : 'lecture', chargement: false };
    }
    majBarre(); majFiltres(); majContenu();
  }
  function actualiser() {
    if (ctx.vues?.avis && !ctx.vues.avisIllisible) ctx.vues.avis = null; // l'avis de la page à vues (changement de vue, conversion) ne survit pas à « Actualiser »
    // Négociation (PR 899, mineur 5 et 6) : « Actualiser » relit aussi le cadre du fournisseur ouvert et la case « Économies obtenues ».
    if (onglet === 'fournisseurs') { oublierCadreFournisseur(); chargerLesFournisseurs(); chargerLesPrix(); } else if (onglet === 'prix' || onglet === 'lignes') chargerLesPrix(); else { etats.economies?.rafraichir?.(); charger(); }
  }
  /** Le cadre « À négocier » du fournisseur ouvert est relu à la prochaine ouverture (après « Actualiser » ou un retour sur l'onglet : un résultat a pu être noté entre-temps). */
  function oublierCadreFournisseur() {
    const e = etats.fournisseurs;
    if (e?.cadre) { e.cadre.cadre?.liberer?.(); e.cadre = null; }
  }
  function choisir(cle, force = false) {
    if (cle === onglet && !force) return;
    if (cle === 'fournisseurs') oublierCadreFournisseur();
    if (cle === 'dirigeant') etats.economies?.rafraichir?.();
    onglet = cle;
    if (ONGLETS_FACTURES.includes(cle)) lancerCharger(); // ces onglets lisent les factures : pas question d'attendre les prix
    if (cle !== 'prix') quitterFiltreAdresse();
    // Lectures à part, à la première ouverture seulement, chacune avec sa propre erreur : une panne des vues de prix ne touche pas les autres onglets.
    if ((cle === 'prix' || cle === 'lignes' || cle === 'fournisseurs') && !prixDemande) { prixDemande = true; chargerLesPrix(); }
    if (cle === 'prix') { poidsVoulu = true; if (!poidsDemande && prix.donnees) chargerLePoids(); }
    if (cle === 'fournisseurs' && !fournDemande) { fournDemande = true; chargerLesFournisseurs(); }
    majBarre(); majFiltres(); majContenu();
  }

  // ---- filtres du haut (par onglet)
  /** Les mots des factures : ceux d'avant, ou ceux de « plus de validation » quand l'interrupteur de l'espace est allumé (lu avec les factures). */
  const mots = () => motsFactures(donnees?.allume);
  function defsFiltres() {
    const chantiers = [...(donnees?.chantiers ?? []).map((x) => x.chantier), ...(onglet === 'prix' || onglet === 'lignes' ? (prix.donnees?.lignes ?? []).map((x) => x.chantier) : []), ...(onglet === 'fournisseurs' ? (fourn.donnees?.factures ?? []).map((x) => x.chantier) : []), 'Sans chantier'];
    return [
      { id: 'periode', libelle: 'Période', type: 'periode' },
      { id: 'chantier', libelle: 'Chantier', type: 'liste', options: valeursDistinctes(chantiers), estFavori: nomsFavoris(GENRE_CHANTIER, (donnees?.chantiers ?? []).map((x) => ({ nom: x.chantier, cle: x.chantier_id }))) },
      { id: 'statut', libelle: mots().filtreStatut, type: 'liste', options: valeursDistinctes(Object.values(mots().statuts)) },
      { id: 'fournisseur', libelle: 'Fournisseur', type: 'liste', options: valeursDistinctes((donnees?.factures ?? []).map(nomFournisseur)), estFavori: estFournisseurFavori },
    ].filter((d) => FILTRES_PAR_ONGLET[onglet].includes(d.id));
  }
  function majFiltres() {
    if (!pret) return;
    const defs = defsFiltres();
    const filtres = memoire[onglet];
    remplir(zoneFiltres, defs.length ? filtresBarre({ defs, valeurs: filtres, modifie: ecarteDuDefaut(filtres, onglet),
      surReinit: () => { memoire = reinitialiser(memoire, onglet); majFiltres(); majContenu(); },
      surChangement: (v) => { memoire = appliquerChangement(memoire, onglet, v); majFiltres(); majContenu(); } }) : '');
  }

  // ---- contenu de l'onglet
  function contenuFactures(filtres) {
    // AF2 : les parts des factures affectées à la main (aucune sans partage : alors exactement filtrerFactures, comme avant).
    const destinations = donnees.destinations ?? [];
    const { factures, parts } = filtrerFacturesParParts(donnees.factures, destinations, filtres);
    const toutePeriode = filtrerFacturesParParts(donnees.factures, destinations, { ...filtres, periode: undefined });
    const facturesToutePeriode = toutePeriode.factures;
    const chantiers = filtrerChantiers(donnees.chantiers, filtres);
    const filtre = Object.values(filtres).some(Boolean);
    const aDecider = donnees.factures.filter((x) => x.statut === 'a_valider').length;
    const voirADecider = () => { memoire = actionVoirADecider(memoire, mots().statuts.a_valider); choisir('liste'); };
    if (onglet === 'dirigeant') return rendreDirigeant(ctx, { factures, chantiers, aDecider, voirADecider, mots: mots() });
    if (onglet === 'pilotage') return rendrePilotage(ctx, { factures, facturesToutePeriode, parts, partsToutePeriode: toutePeriode.parts, chantiers, filtre, mots: mots(), allume: donnees.allume === true });
    const rappel = rappelAValider(donnees.factures, memoire.liste, destinations, mots().statuts.a_valider);
    const choisis = filtres.statut && filtres.statut.type === 'liste' ? filtres.statut.choix : [];
    const rappelActif = choisis.length === 1 && choisis[0] === mots().statuts.a_valider;
    const sur = (m) => { memoire = m; majFiltres(); majContenu(); };
    return h('div', {},
      rappel.total > 0 ? h('p', { class: 'ta-rappel', role: 'status', dataset: { role: 'rappel-a-valider' } },
        rappelActif ? null : h('button', { type: 'button', class: 'ta-fb-bouton', dataset: { action: 'n-a-valider' }, onclick: () => sur(actionNAValider(memoire, rappel.cachees, mots().statuts.a_valider)) }, mots().rappel(rappel.total)),
        rappel.cachees > 0 ? h('span', { class: 'ta-alerte' }, mots().horsPeriode(rappel.cachees)) : null,
        rappel.cachees > 0 ? h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'toutes-periodes' }, onclick: () => sur(actionToutesPeriodes(memoire)) }, 'Afficher toutes les périodes') : null) : null,
      rendreListe(ctx, { factures, filtre, mots: mots() }));
  }
  function contenu() {
    const filtres = memoire[onglet];
    const s = onglet === 'fournisseurs' ? fourn : onglet === 'prix' || onglet === 'lignes' ? prix : { donnees, erreur, chargement: enCours };
    const nom = onglet === 'fournisseurs' ? 'fournisseurs' : onglet === 'prix' ? 'prix' : onglet === 'lignes' ? 'lignes' : 'factures';
    const relire = () => (onglet === 'fournisseurs' ? chargerLesFournisseurs() : onglet === 'prix' || onglet === 'lignes' ? chargerLesPrix() : charger());
    ctx.exporter(null);
    if (s.erreur === 'reconnexion' && !s.donnees) return carteAcces('reconnexion', () => relire());
    if (s.erreur && !s.donnees) return blocErreur(TEXTE_ERREUR[nom], relire);
    if (!s.donnees) return chargement(onglet === 'lignes' ? 'Chargement des lignes d’achat…' : onglet === 'prix' ? 'Chargement des prix…' : onglet === 'fournisseurs' ? 'Chargement des fournisseurs…' : 'Chargement des tableaux…');
    const avis = [];
    // PERF1 · P1 (cohérence entre les écrans) : sur l'onglet des prix, la phrase de la relecture ratée est un texte d'aide sous le titre et la phrase, comme partout (onglet-prix.js).
    ctx.relecture = s.erreur && s === prix && relectureRatee ? texteRelectureImpossible(luA) : null;
    if (s.erreur && s === prix && relectureRatee && onglet !== 'prix') avis.push(h('p', { class: 'aide', role: 'status', dataset: { role: 'relecture-impossible' } }, ctx.relecture));
    else if (s.erreur && !(s === prix && relectureRatee)) avis.push(alerte('L’actualisation a échoué : les chiffres affichés datent de la lecture précédente.'));
    if (s.donnees.message) avis.push(h('p', { class: 'ta-alerte', role: 'status', dataset: { role: 'plafond' } }, s.donnees.message));
    // Fournisseurs lit aussi les lignes de prix : si cette lecture a touché le plafond, on le dit aussi (une seule fois si c'est le même message).
    if (onglet === 'fournisseurs' && prix.donnees && prix.donnees.message && prix.donnees.message !== s.donnees.message) avis.push(h('p', { class: 'ta-alerte', role: 'status', dataset: { role: 'plafond-prix' } }, prix.donnees.message));
    // Un onglet de prix ou de fournisseurs a besoin des factures ou des prix pour ses filtres : ils se relisent à part (erreur à part).
    const corpsOnglet = onglet === 'prix' ? rendrePrix(ctx, prix.donnees, filtres)
      : onglet === 'lignes' ? rendreLignes(ctx, prix.donnees, filtres)
        : onglet === 'fournisseurs' ? rendreFournisseurs(ctx, fourn.donnees, prix, filtres)
          : contenuFactures(filtres);
    return h('div', {}, ...avis, corpsOnglet);
  }
  function majContenu() {
    if (!pret) return;
    ctx.libererGraphiques();
    remplir(zoneContenu, contenu());
  }

  // Thème clair ou sombre : les couleurs des graphiques sont relues dans les variables CSS à chaque dessin ; on redessine quand le thème change.
  const observateur = new MutationObserver(() => { if (donnees || prix.donnees || fourn.donnees) majContenu(); });
  observateur.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // Thème « comme le système » : pas d'attribut data-theme, mais le réglage de l'appareil peut changer.
  const systemeSombre = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const surSysteme = () => { if (donnees || prix.donnees || fourn.donnees) majContenu(); };
  systemeSombre?.addEventListener?.('change', surSysteme);

  void chargerFavoris();
  if (instantane?.valeur?.prix) void demarrerDepuisInstantane(instantane.valeur); else demarrer();
  return () => {
    vivant = false;
    rendrePremierNombre(null); // écran quitté avant la fin : le menu recompte lui-même
    observateur.disconnect();
    systemeSombre?.removeEventListener?.('change', surSysteme);
    document.removeEventListener('keydown', surTouche);
    document.body.classList.remove('ta-plein-actif');
    ctx.libererGraphiques();
    for (const f of aLiberer.splice(0)) { try { f(); } catch { /* un onglet qui ne se libère pas n'empêche pas les autres */ } }
  };
}
