// Écran « Échéancier » de la Trésorerie (#/tresorerie/tableau) : le tableau par mois. Tout est calculé par le serveur (functions/src/base/tresorerie-onglets.js) : l'écran ne fait aucun calcul
// de vue, de nombre, de rond ni de report ; il choisit des classes à partir de `etat`, `etiquette` et `report`, et filtre par appartenance (`boutons` de chaque ligne), jamais par une règle à lui.
// On ne tape jamais dans le tableau : les écritures se font dans les fenêtres « Modifier une facture » (clic sur une ligne) et « + Ajouter ▾ » (fenetres.js), qui appellent les portes du
// serveur ; le tableau est ensuite relu en entier. Le bouton « ⬇ <nom du fichier>.xlsx » (export-excel.js) et Ctrl+P (feuille d'impression de css/tresorerie.css) ne changent aucune donnée.
// PR C (16/12/2026, dessin validé « écran complet ») : la barre des listes de l'appli (js/modules/crm/barre-liste.js) : un titre « <vue> ▾ » qui ouvre la liste des 9 vues (montant et rond de
// couleur rendus par le serveur), « Mes vues » et « Enregistrer comme nouvelle vue… » (préférences par personne, code commun), une phrase sous le titre (« 5 lignes · 12 300,00 € ») ; dessous,
// la recherche « Rechercher une ligne » et « Filtres » ; à droite, « ⬇ <nom du fichier>.xlsx » et UN bouton jaune « + Ajouter ▾ ». Plus de titre « Trésorerie » ni de boutons dans le titre,
// plus de rangée de 8 boutons, plus d'onglet PRÉVISION (la page « Solde à venir » a sa propre adresse), plus d'Urgent / Cotisations / TVA (la marque ⚠ « urgent » reste sur les lignes).
// Look « façon Excel » (16/12/2026, version A « Excel intégré ») : la feuille, les onglets des mois et la barre d'état (Retirées, copie de secours, nombre de lignes, totaux) forment UNE fenêtre
// claire comme Excel. Numéros de ligne comme Excel, colonne figée, « ÉTAT » et « RÉGLÉ LE » réunis à l'écran (deux colonnes à l'impression), « – » seul (ⓘ au survol), légende des couleurs.
// Chantier A14 (16/12/2026) : un bouton ▾ dans CHAQUE en-tête ouvre la fenêtre commune (js/os/feuille-excel.js : tri, fourchette, recherche, cases, OK) ; la vue choisit d'abord les lignes, la
// recherche puis les filtres de colonne s'ajoutent ensuite. Pastilles « Fourn. / client : Société A ✕ » sous la recherche (regroupées en « N filtres ▾ » quand elles ne tiennent plus sur la
// ligne), totaux de la barre d'état sur les lignes affichées. Vue, mois, recherche, filtres et tri restent le temps de la session (etat.js), jamais sur le disque.
// PR D2 (16/12/2026, dessin « écran complet ») : « Colonnes » (bouton commun des listes à vues, choix gardé PAR PERSONNE par la porte, la colonne des noms jamais cachable ; l'export Excel,
// fait par le serveur, garde toutes les colonnes ; l'impression montre ce qu'on voit) et le menu de tri de la barre (menu commun `selecteurTri`, le MÊME tri que le ▾ de chaque colonne).
import { h, icone, iconeInfo, ouvrirMenu, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien, remplacerAdresse, segments } from '../../os/router.js';
import { requeteDeEtat } from './adresse-etat.js';
import { verifierAcces } from '../../os/acces-base.js';
import {
  CLASSE_ECRAN_SEULEMENT, CLASSE_IMPRESSION_SEULEMENT, colonnesFiltrees, feuilleExcel, fenetreFiltreColonne, filtreColonneActif, filtrerEtTrier, numerosDeLignes, placerSousTitre, texteFiltreColonne,
  titreFiltrable,
} from '../../os/feuille-excel.js';
import { boutonFiltres as boutonFiltresCommun, boutonVue, barreListe, enteteListe, selecteurTri } from '../crm/barre-liste.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { estIdDeVuePerso } from '../achatscommun/preferences-listes.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import {
  ROUTE_TABLEAU, BULLES, BULLE_MONTANT_VUE, BULLE_VUE_ILLISIBLE, COLONNES_FILTRE, LEGENDE, OPTIONS_TRI, critereDuTri, texteTrie, triDuCritere, MOT_ETAT, TEXTES, TOTAUX_AFFICHES, TOUT_EFFACER, VUES_TABLEAU, VUE_DELEGATION, VUE_DEPART, bulleManquante, cleNom, TEXTES_ECART, bulleEcartPaye, phraseEcartPaye,
  dateCourte, entreesVues, etatEtReglement, etatVueValide, etiquetteEcheance, eurosTotal, filtrerRecherche, libelleMoyen, libelleOnglet, mentionEtat, messageErreur, montantCase, nomVue, sousTitre,
  nbFacturesAffichees, texteFiltresGroupes, texteNbLignes, texteRetardImpression, texteVide, totauxAffiches, vueTableau, TEXTES_MEME, phraseMemePayee, bulleMemePayee,
} from './logique.js';
import { TEXTES_AILLEURS, phraseAilleurs, rechercheAilleurs } from './recherche-mois.js';
import { surTresorerieAjoutee } from './creations.js';
import { boutonAjouter, boutonReporter, ouvrirDoublons, ouvrirFenetreModifier, ouvrirRetirees, TEXTES_AJOUTER, TEXTE_ATTENTE_BASE } from './fenetres.js';
import { TEXTES_DOUBLONS, etatBandeauDoublons } from './logique-doublons.js';
import { boutonFichierExcel, surveillerImpression } from './export-excel.js';
import { TEXTES_EXCEL, titreImpression, texteCopie } from './logique-excel.js';
import { TEXTES_FENETRES } from './logique-fenetres.js';

const DEF_COLONNE = Object.fromEntries(COLONNES_FILTRE.map((d) => [d.id, d]));
/** Les colonnes de l'Échéancier pour les préférences par personne (« Colonnes » et « Mes vues ») : ÉTAT est la colonne réunie (« État + Réglé le »). La première, le nom, ne se cache jamais. */
const COLONNES_PREFERENCES = COLONNES_FILTRE.map(({ id, libelle }) => ({ id, libelle }));
/** Une seule « vue fournie » pour le choix des colonnes : un seul choix de colonnes par personne, quelle que soit la vue (« Colonnes mémorisé par personne »). */
const VUE_COLONNES = Object.freeze({ id: 'echeancier' });
// « + Ajouter ▾ » et ses textes vivent dans fenetres.js (le même bouton sur « Solde à venir ») ; ré-exportés ici pour les tests d'avant.
export { TEXTES_AJOUTER, TEXTE_ATTENTE_BASE };
/**
 * Largeur de chaque colonne de la feuille (colgroup). 16/12/2026 : colonnes resserrées pour que tout tienne sans défilement en travers sur un portable (dessin 3 : ≈ 926 px avec les numéros) ;
 * la 1re colonne (FOURN. / CLIENT) a une largeur FIXE, plus étroite qu'avant : un nom long passe sur 2 lignes puis est coupé avec « … », le nom entier au survol.
 * `etatRegle` : ÉTAT et RÉGLÉ LE réunis (écran) ; `etat` et `regleLe` : les deux colonnes séparées (impression seulement).
 */
// Les pourcentages des colonnes montrées à l'écran font 100 % : la place en plus d'un grand écran va à ces colonnes, jamais à la colonne des noms (largeur fixe) ni aux numéros.
const LARGEURS = Object.freeze({ nom: '170px', numero: '14%', note: '15.5%', date: '9.5%', montant: '13%', echeance: '19%', etatRegle: '18%', etat: '14%', regleLe: '8%', par: '11%' });
/** Largeur minimale lisible de chaque colonne, en pixels : au-dessous, le cadre défile en travers (la colonne des noms et les numéros restent figés à gauche). */
const MINIMUMS = Object.freeze({ nom: 170, numero: 120, note: 90, date: 76, montant: 104, echeance: 150, etatRegle: 140, etat: 110, regleLe: 76, par: 76 });
/** 199 : quand l'onglet montre une alerte « montant payé différent de la facture », la colonne du montant s'élargit pour que la phrase se lise (dessin du 24/12). Sans alerte : rien ne change. */
const MINIMUM_MONTANT_AVEC_ECART = 188;   // au-delà, la somme des minimums dépasse la feuille d'un écran de 1280 et elle défile en travers
// Avec un écart, la colonne MONTANT est large : les voisines cèdent un peu pour que la « Note » tienne sans défilement en travers à 1280.
const MINIMUMS_AVEC_ECART = Object.freeze({ ...MINIMUMS, numero: 90, note: 60, echeance: 136 });
const LARGEURS_AVEC_ECART = Object.freeze({ ...LARGEURS, numero: '11%', note: '11%', date: '9%', montant: '27%', echeance: '15%', etatRegle: '17%', par: '10%' });   // toujours 100 % avec « PAR » : la feuille ne s'élargit pas
/** Marge gardée sous la fenêtre de la feuille (pixels) quand sa hauteur est calculée pour que les onglets et la barre d'état restent visibles. Hauteur minimale du cadre : quelques lignes. */
const MARGE_BAS = 16;
/** PR D2 : le premier dessin attend les colonnes choisies au plus ce temps (millisecondes) ; au-delà, colonnes par défaut puis redessin quand elles arrivent. */
const ATTENTE_PREFERENCES = 400;
const HAUTEUR_MIN_CADRE = 220;

/** Un mot qui garde TOUJOURS la largeur de sa version en gras (css/tresorerie.css, `.tresorerie-mot-fixe::after`) : un bouton ou un onglet choisi ne s'élargit jamais. */
const motFixe = (texte) => h('span', { class: 'tresorerie-mot-fixe', dataset: { texte } }, texte);
const signeUrgent = () => h('span', { class: 'tresorerie-urgent', dataset: { role: 'urgent' } }, icone('triangle-alert', { taille: 14 }), h('span', { class: 'sr-only' }, TEXTES.urgent));
/** La vue affichée (une des 8, ou « Délégation ») ; une vue inconnue (état d'une autre version) revient à « Tout ». */
const vueCourante = () => vueTableau(lireEtat().vue) ?? vueTableau(VUE_DEPART);

/**
 * Monte l'écran dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-liste page-tresorerie', dataset: { module: 'tresorerie', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let fenetreColonne = null;   // la fenêtre ▾ ouverte : { id, element } (une seule à la fois)
  let listeFiltresOuverte = false;   // la liste « N filtres ▾ » (pastilles regroupées) est ouverte
  let pastillesRegroupees = false;   // les pastilles ne tiennent plus sur leur ligne : « N filtres ▾ »
  let cleDefilement = null;   // l'onglet (vue et mois) dont le cadre garde son défilement d'un dessin à l'autre
  let defilementOnglets = 0;   // où la bande des onglets était défilée (gardé d'un dessin à l'autre ; PR A)
  let doublons = { etat: 'rien' };   // T2 : le bandeau des doublons possibles (lu APRÈS le tableau, jamais bloquant)
  let numeroDoublons = 0;
  // AM3e : l'état du tableau est écrit dans l'adresse quand le tableau est prêt, sans entrée d'historique ; la recherche attend 0,4 s après la dernière frappe (ou la sortie du champ, ou Entrée).
  const DELAI_RECHERCHE = 400;
  let minuterieAdresse = null;
  let rechercheVue = lireEtat().recherche ?? '';
  function ecrireAdresse() {
    if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; }
    if (!vivant || !reponse) return;
    const s = segments(); // jamais d'écriture par-dessus une autre adresse (autre écran, page « Solde à venir »…)
    if (s.length !== 2 || `${s[0]}/${s[1]}` !== ROUTE_TABLEAU) return;
    remplacerAdresse(ROUTE_TABLEAU, { requete: requeteDeEtat(lireEtat(), reponse.mois_courant ?? null) });
  }
  function synchroniserAdresse() {
    const r = lireEtat().recherche ?? '';
    if (r !== rechercheVue) {
      rechercheVue = r;
      if (minuterieAdresse !== null) clearTimeout(minuterieAdresse);
      minuterieAdresse = setTimeout(ecrireAdresse, DELAI_RECHERCHE);
    } else ecrireAdresse();
  }

  // « Mes vues » (code commun des listes à vues, migration 059 : table des préférences par personne, sans lien avec les Achats) : une vue enregistrée garde la vue fournie de départ, les filtres
  // de colonne et le tri, jamais la recherche ni le mois (une vue du mois suit le mois affiché). Lecture facultative : la liste ne l'attend pas et reste utilisable si elle échoue.
  // Les noms des vues fournies (refusés comme nom d'une de mes vues) : les noms génériques ET ceux du mois affiché (« À payer en décembre 26 »), remis à jour à chaque dessin (relecture Fable).
  const nomsFournis = VUES_TABLEAU.map((v) => nomVue(v.id, null));
  const majNomsFournis = (mois) => nomsFournis.splice(0, nomsFournis.length, ...new Set([...VUES_TABLEAU.map((v) => nomVue(v.id, null)), ...VUES_TABLEAU.map((v) => nomVue(v.id, mois))]));
  const prefs = creerPreferencesListe({
    typeListe: 'tresorerie', colonnes: COLONNES_PREFERENCES, etatValide: etatVueValide, nomsFournis, raisonIllisible: BULLE_VUE_ILLISIBLE,
    lireEtat: () => { const e = lireEtat(); return { typeListe: 'tresorerie', vue: e.vue, colonnes: e.colonnes, tri: e.tri, recherche: e.recherche }; },
    colonneTriee: () => lireEtat().tri?.colonne ?? null, vueFournie: () => VUE_COLONNES,
    colonnesFiltrees: () => colonnesFiltrees(COLONNES_FILTRE, lireEtat().colonnes).map((d) => d.id),
  });
  /** Les colonnes affichées, dans l'ordre choisi (« Colonnes ») ; la colonne des noms toujours en premier (figée). */
  const colonnesAffichees = () => ['nom', ...prefs.ids().filter((id) => id !== 'nom' && DEF_COLONNE[id])];

  // ————— La barre des listes (dessin « écran complet ») —————
  const zoneTitre = h('div', { class: 'zone-titre-vue tresorerie-zone-titre' });
  const phrase = h('p', { class: 'compteur-liste tresorerie-sous-titre', 'aria-live': 'polite', dataset: { role: 'sous-titre' } });
  const fichier = boutonFichierExcel();
  const ajouter = boutonAjouter({ donnees, surFait: () => rechargerApresEcriture() });   // le bouton commun (fenetres.js), au milieu d'un mois sans aucune ligne seulement
  const sansAjout = surTresorerieAjoutee(() => rechargerApresEcriture());
  const entete = enteteListe({ titre: zoneTitre, compteur: phrase, actions: [fichier.element] });   // on crée avec « + Nouveau », à gauche (25/12/2026)
  entete.classList.add('tresorerie-tete');
  const filtresBouton = boutonFiltresCommun({ auClic: () => ouvrirMenuFiltres() });   // le bouton « Filtres » commun (entonnoir, pastille de compte)
  const boutonFiltres = filtresBouton.element;
  boutonFiltres.setAttribute('aria-haspopup', 'menu');
  const zonePastilles = h('div', { class: 'tresorerie-zone-pastilles', dataset: { role: 'zone-pastilles' } });
  // Le menu de tri de la barre + flèche du sens (composant commun) : il écrit le même `tri` que le ▾ des colonnes ; il est remis à l'état réel à chaque dessin (un tri par un ▾ le met à jour).
  const choixTri = selecteurTri({ options: OPTIONS_TRI, valeur: critereDuTri(lireEtat().tri), sens: lireEtat().tri?.sens ?? 'asc',
    surChangement: (t) => { poserEtat({ tri: triDuCritere(t) }); fenetreColonne = null; dessiner(); } });
  const barre = barreListe({
    recherche: { placeholder: TEXTES_AJOUTER.recherche, libelleAria: TEXTES_AJOUTER.recherche, valeur: lireEtat().recherche ?? '', surSaisie: (v) => { poserEtat({ recherche: v }); fenetreColonne = null; preparerTous(); dessiner(); } },
    elements: { filtres: boutonFiltres, colonnes: prefs.bouton, pastilles: zonePastilles }, tri: choixTri.element,
  });
  barre.element.classList.add('tresorerie-barre');
  // « Trouvé ailleurs » : sa propre ligne, sous le champ, seulement quand un mot est tapé.
  const zoneAilleurs = h('div', { class: 'tresorerie-ailleurs', 'aria-live': 'polite', hidden: true, dataset: { role: 'ailleurs' } });
  barre.element.append(zoneAilleurs);
  barre.champ.addEventListener('blur', () => { if (minuterieAdresse !== null) ecrireAdresse(); });
  barre.champ.addEventListener('keydown', (e) => { if (e.key === 'Enter' && minuterieAdresse !== null) ecrireAdresse(); });
  barre.element.hidden = true;   // la barre attend la première lecture (pas de recherche sur un écran d'accès ou d'erreur)
  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  page.append(entete, barre.element, corps);

  // ————— Ce qui s'affiche —————
  // La vue choisit d'abord les lignes (appartenance rendue par le serveur) ; la recherche, puis les filtres de colonne et le tri s'appliquent ensuite, dans le navigateur.
  function lignesDeLaVue() {
    const v = vueCourante();
    if (reponse.vue === 'mois' && v.appartenance) return reponse.lignes.filter((l) => l.boutons.includes(v.appartenance));
    return reponse.lignes;
  }
  const lignesDeBase = () => filtrerRecherche(lignesDeLaVue(), lireEtat().recherche);
  function lignesVisibles() {
    const { colonnes, tri } = lireEtat();
    return filtrerEtTrier(lignesDeBase(), COLONNES_FILTRE, { filtres: colonnes, tri });
  }
  const filtresColonnes = () => colonnesFiltrees(COLONNES_FILTRE, lireEtat().colonnes);
  const rechercheActive = () => cleNom(lireEtat().recherche) !== '';
  /** Le mois du nom des deux vues du mois (« À payer en décembre 26 ») : celui affiché. */
  const moisAffiche = () => reponse?.mois ?? lireEtat().mois;

  // Le titre « <vue> ▾ » (bouton commun des listes à vues) : la liste des 9 vues avec leur montant et leur rond (rendus par le serveur), puis « Mes vues », puis « Enregistrer comme nouvelle vue… ».
  function groupesDeVues() {
    const vues = entreesVues(reponse?.vues, moisAffiche()).map((e) => ({ id: e.id, nom: e.nom, nombre: e.montant ?? '–', rond: e.rond, info: e.info }));
    return [{ titre: 'Vues', vues }, prefs.groupeMesVues()];
  }
  function majTitre() {
    const perso = prefs.active();
    const v = vueCourante();
    remplir(zoneTitre, boutonVue({ nom: perso?.nom ?? nomVue(v.id, moisAffiche()), groupes: groupesDeVues, courante: perso?.id ?? v.id, surChoix: choisirVue,
      surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }));
  }
  // La phrase sous le titre : « 5 factures · 12 300,00 € » ; « tous les mois · … » ; « 3 factures sur 5 · … » avec une recherche ou un filtre ; « Tout » : le nombre seul ; « Sans date » :
  // « … · dont à payer 100,00 € » ; montant inconnu : « – ⓘ ».
  function majSousTitre(affichees) {
    if (!reponse) { remplir(phrase); return; }
    const filtre = rechercheActive() || filtresColonnes().length > 0;
    const s = sousTitre({ vue: vueCourante().id, vues: reponse.vues, base: lignesDeLaVue(), affichees, filtre });
    // PR D2 : « · trié par Échéance ↑ » à la suite quand un tri est posé ; rien de plus avec l'ordre du classeur.
    const trie = texteTrie(lireEtat().tri);
    const suite = trie ? h('span', { dataset: { role: 'sous-titre-tri' } }, ` · ${trie}`) : null;
    if (s.montant === undefined) { remplir(phrase, s.debut, suite); return; }
    remplir(phrase, `${s.debut} · ${s.avant}`, s.montant === null ? valeurManquante(BULLE_MONTANT_VUE, 'Montant de la vue') : s.montant, suite);
  }

  // Le bandeau rouge des retards a disparu de l'écran (version A du 16/12) : la vue « À payer en retard » porte un rond rouge. À l'impression, l'information reste écrite au-dessus de la feuille.
  function dessinerRetardImpression() {
    const { nb, total } = reponse.bandeau;
    if (!nb) return null;
    return h('p', { class: 'tresorerie-retard-impression', dataset: { role: 'retard-impression' } }, texteRetardImpression(nb, total));
  }

  // T2 : bandeau neutre (pas une alerte) ; rien si aucune paire ou si la migration 101 n'est pas installée ; « – ⓘ » si la recherche a échoué.
  function dessinerBandeauDoublons() {
    if (doublons.etat === 'erreur') {
      return h('div', { class: 'tresorerie-bandeau tresorerie-bandeau--doublons', role: 'status', dataset: { role: 'bandeau-doublons', etat: 'erreur' } },
        icone('copy', { taille: 18 }), h('span', {}, `${TEXTES_DOUBLONS.libelleErreur} : `, valeurManquante(TEXTES_DOUBLONS.bulleErreur, TEXTES_DOUBLONS.libelleErreur)));
    }
    if (doublons.etat !== 'paires') return null;
    return h('div', { class: 'tresorerie-bandeau tresorerie-bandeau--doublons', role: 'status', dataset: { role: 'bandeau-doublons', etat: 'paires' } },
      icone('copy', { taille: 18 }), h('span', {}, doublons.texte),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'voir-doublons' }, onclick: () => ouvrirDoublons({ donnees, surFait: rechargerApresEcriture }) }, TEXTES_DOUBLONS.voir));
  }
  // Lue à l'ouverture de l'écran et après chaque écriture seulement (jamais à chaque changement de mois ou de vue : les paires ne dépendent pas du mois affiché).
  async function lireDoublons() {
    if (!vivant || !reponse || typeof donnees.lireDoublons !== 'function') return;
    const n = ++numeroDoublons;
    const tableau = numero;
    let suivant;
    try { suivant = etatBandeauDoublons({ reponse: await donnees.lireDoublons() }); } catch (e) { suivant = etatBandeauDoublons({ erreur: e }); }
    // Réponse ignorée : écran quitté, lecture des doublons plus récente, tableau relu entre-temps ou tableau absent (erreur, écran d'accès).
    if (!vivant || n !== numeroDoublons || tableau !== numero || !reponse) return;
    doublons = suivant;
    dessiner();
  }

  // « Filtres » (ligne de la recherche) : la pastille dit le nombre de filtres de colonne actifs ; le clic ouvre la liste des colonnes filtrables ; en choisir une ouvre SA fenêtre ▾ (celle d'A14),
  // sous son en-tête : il n'y a pas de seconde fenêtre de filtres.
  function majBoutonFiltres() {
    filtresBouton.majCompte(reponse ? filtresColonnes().length : 0);
    boutonFiltres.disabled = !reponse;   // pas de feuille (chargement, erreur, accès refusé) : rien à filtrer
  }
  function ouvrirMenuFiltres() {
    if (!reponse) return;
    const { colonnes } = lireEtat();
    ouvrirMenu(boutonFiltres, [{ texte: 'Filtrer la colonne' }, ...COLONNES_FILTRE.map((d) => ({ libelle: d.libelle, nomAccessible: filtreColonneActif(colonnes[d.id]) ? `${d.libelle} (filtre actif)` : null, icone: filtreColonneActif(colonnes[d.id]) ? 'funnel' : null, action: () => basculerFenetre(d.id) }))], { id: 'menu-filtres' });
  }

  // Les pastilles des filtres de colonne, sous la recherche (emplacement « pastilles » de la barre commune) : « Fourn. / client : Société A ✕ », « Réglé par : VIR ✕ », puis « Tout effacer » dès
  // 2 filtres. Quand elles ne tiennent plus sur leur ligne, elles se regroupent en « N filtres ▾ » (une liste qui s'ouvre, avec les mêmes ✕) : jamais deux lignes de pastilles.
  const textePastille = (d) => `${d.court} : ${texteFiltreColonne(d, lireEtat().colonnes[d.id], lignesDeBase())}`;
  function pastille(d) {
    const texte = textePastille(d);
    return h('button', { type: 'button', class: 'tresorerie-pastille-filtre', title: texte, 'aria-label': `${TEXTES.retirerFiltre} : ${texte}`, dataset: { role: `pastille-${d.id}`, colonne: d.id }, onclick: () => retirerFiltre(d.id) },
      h('span', { class: 'tresorerie-pastille-texte' }, texte), icone('x', { taille: 12 }));
  }
  const boutonToutEffacer = () => h('button', { type: 'button', class: 'tresorerie-lien tresorerie-tout-effacer', dataset: { role: 'tout-effacer' }, onclick: () => toutEffacer() }, TOUT_EFFACER);
  function dessinerPastilles() {
    const filtrees = filtresColonnes();
    if (!filtrees.length) return null;
    const effacer = filtrees.length >= 2 ? boutonToutEffacer() : null;
    if (!pastillesRegroupees) return h('div', { class: 'tresorerie-pastilles', dataset: { role: 'pastilles' } }, filtrees.map(pastille), effacer);
    const liste = listeFiltresOuverte ? h('div', { class: 'tresorerie-liste-filtres', role: 'dialog', 'aria-label': 'Filtres de colonne', dataset: { role: 'liste-filtres' } }, filtrees.map(pastille), effacer) : null;
    return h('div', { class: 'tresorerie-pastilles tresorerie-pastilles--regroupees', dataset: { role: 'pastilles' } },
      h('button', { type: 'button', class: 'tresorerie-pastille-filtre tresorerie-filtres-groupes', 'aria-expanded': String(listeFiltresOuverte), dataset: { role: 'filtres-groupes' }, onclick: () => { listeFiltresOuverte = !listeFiltresOuverte; dessiner(); } },
        texteFiltresGroupes(filtrees.length), icone('chevron-down', { taille: 12 })), liste);
  }
  function retirerFiltre(id) {
    const colonnes = { ...lireEtat().colonnes };
    delete colonnes[id];
    poserEtat({ colonnes });
    pastillesRegroupees = false;   // une pastille de moins : elles tiennent peut-être de nouveau sur la ligne
    if (!colonnesFiltrees(COLONNES_FILTRE, colonnes).length) listeFiltresOuverte = false;
    fenetreColonne = null;
    dessiner();
  }
  function toutEffacer() {
    poserEtat({ colonnes: {} });
    listeFiltresOuverte = false;
    fenetreColonne = null;
    dessiner();
  }

  // La légende des couleurs des lignes (au-dessus de la feuille) : le mot dit le sens, la pastille de couleur l'accompagne (jamais la couleur seule).
  function dessinerLegende() {
    return h('ul', { class: 'tresorerie-legende feuille-excel-fenetre', 'aria-label': 'Couleurs des lignes', dataset: { role: 'legende' } },
      LEGENDE.map((c) => h('li', { class: 'tresorerie-legende-element', dataset: { etat: c.etat } }, h('span', { class: `tresorerie-legende-pastille tresorerie-legende-${c.etat}`, 'aria-hidden': 'true' }), c.texte)));
  }

  // ————— Une ligne —————
  // 17/12/2026 (demande du fondateur) : un clic sur le nom ouvre la facture de la ligne, exactement comme le n° de facture et le reste de la ligne (avant : la société seule).
  function celluleNom(l, precedente) {
    const meme = precedente && l.nom && cleNom(precedente.nom) === cleNom(l.nom);
    if (!l.nom) return h('td', { class: 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } }, valeurManquante(bulleManquante(l, 'nom'), TEXTES.colonnes.nom), l.urgent ? signeUrgent() : null);
    // 17/12/2026 (décision du fondateur) : la société répétée (même nom que la ligne au-dessus) s'écrit en gris clair au lieu d'une case vide, pour savoir à qui est la ligne
    // après une recherche ou un filtre ; même bouton, même action, même signe urgent que le nom normal (la première ligne du bloc ne change pas).
    return h('td', { class: meme ? 'tresorerie-nom tresorerie-nom-repete' : 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } },
      h('button', { type: 'button', class: 'tresorerie-lien tresorerie-nom-texte', title: l.nom, dataset: { role: 'lien-societe' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ echeanceId: l.echeance_id }); } }, l.nom), l.urgent ? signeUrgent() : null);
  }

  function celluleNumero(l) {
    const parts = l.nb_parts > 1 ? h('small', { class: 'tresorerie-parts', dataset: { role: 'parts' } }, `${l.rang} sur ${l.nb_parts}`) : null;
    return h('td', { dataset: { libelle: TEXTES.colonnes.numero, role: 'numero' } },
      l.numero ? h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-facture' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ echeanceId: l.echeance_id }); } }, l.numero) : valeurManquante(bulleManquante(l, 'numero'), TEXTES.colonnes.numero), parts);
  }

  function celluleMontant(l) {
    if (l.montant === null) return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, valeurManquante(bulleManquante(l, 'montant'), TEXTES.colonnes.montant));
    return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, montantCase(l.montant),
      l.a_confirmer ? h('small', { class: 'tresorerie-a-confirmer', dataset: { role: 'a-confirmer' } }, 'montant à confirmer ', iconeInfo(BULLES.montantAConfirmer, 'Montant à confirmer')) : null,
      // 199 : payée, et la facture des Achats dit autre chose (jaune, jamais rouge). Sans écart : rien de plus dans la case.
      l.ecart_paye ? h('div', { class: 'tresorerie-ecart-zone' }, h('span', { class: 'tresorerie-ecart', dataset: { role: 'ecart-paye' } }, phraseEcartPaye(l.ecart_paye, l.montant)),
        h('span', { class: 'tresorerie-ecran-seulement' }, iconeInfo(bulleEcartPaye(l.ecart_paye, l.montant, l.regle_le), TEXTES_ECART.bulle, { roleTexte: 'bulle-ecart-paye' }))) : null);
  }

  function celluleEcheance(l) {
    if (!l.echeance) return h('td', { dataset: { libelle: TEXTES.colonnes.echeance, role: 'echeance' } }, valeurManquante(BULLES.echeance, TEXTES.colonnes.echeance));
    const e = etiquetteEcheance(l.etiquette);
    return h('td', { dataset: { libelle: TEXTES.colonnes.echeance, role: 'echeance' } },
      h('div', { class: 'tresorerie-echeance' }, h('span', {}, dateCourte(l.echeance)), l.date_a_verifier ? iconeInfo(BULLES.dateAVerifier, 'Date lue à vérifier', { roleTexte: 'bulle-date-a-verifier' }) : null,
        e ? h('span', { class: `tresorerie-etiquette tresorerie-etiquette-${e.genre}`, dataset: { role: 'etiquette', genre: e.genre } }, h('span', { 'aria-hidden': 'true' }, e.texte), h('span', { class: 'sr-only' }, e.lu)) : null));
  }

  // ÉTAT et RÉGLÉ LE réunis à l'écran (« PAYÉ le 12/11/26 », « IMPAYÉ ») ; à l'impression, les deux colonnes séparées (cases « impression seulement »).
  function celluleEtat(l) {
    const mention = mentionEtat(l);
    const { mot, date } = etatEtReglement(l);
    return h('td', { class: CLASSE_ECRAN_SEULEMENT, dataset: { libelle: TEXTES.colonnes.etat, role: 'etat' } }, h('span', { class: 'tresorerie-mot', dataset: { role: 'mot-etat' } }, mot),
      date ? h('span', { class: 'tresorerie-regle-le', dataset: { role: 'regle-le' } }, ` ${date}`) : null,
      mention ? h('small', { class: 'tresorerie-mention', dataset: { role: 'mention-etat' } }, mention) : null,
      zoneMeme(l));
  }
  // 200 : la même facture sur deux lignes, dont celle en trop est payée : l'alerte jaune des deux côtés, le bouton sur la ligne gardée. Sinon : rien de plus dans la case.
  function zoneMeme(l) {
    const m = l.meme_payee;
    if (!m) return null;
    return h('div', { class: 'tresorerie-meme-zone' },
      h('div', { class: 'tresorerie-meme-ligne' }, h('span', { class: 'tresorerie-ecart', dataset: { role: 'meme-payee' } }, phraseMemePayee(m)),
        iconeInfo(bulleMemePayee(m), TEXTES_MEME.bulle, { roleTexte: 'bulle-meme-payee' })),
      m.role === 'gardee' && m.report_possible && !m.deux_payees ? boutonReporter(l, { donnees, surFin: () => rechargerApresEcriture() }) : null);
  }
  function cellulesImpression(l) {
    const mention = mentionEtat(l);
    return [
      h('td', { class: CLASSE_IMPRESSION_SEULEMENT, dataset: { libelle: TEXTES.colonnes.etat, role: 'etat-imprime' } }, h('span', { class: 'tresorerie-mot' }, MOT_ETAT[l.etat] ?? ''),
        mention ? h('small', { class: 'tresorerie-mention' }, mention) : null),
      h('td', { class: CLASSE_IMPRESSION_SEULEMENT, dataset: { libelle: TEXTES.colonnes.regleLe, role: 'regle-le-imprime' } }, l.regle_le ? dateCourte(l.regle_le) : ''),
    ];
  }

  // PR D2 : les cases de chaque colonne, posées dans l'ordre des colonnes affichées (« Colonnes ») ; ÉTAT (colonne réunie) apporte aussi ses deux cases « impression seulement ».
  const CELLULES = {
    nom: celluleNom, numero: celluleNumero,
    // La note (migration 252) : une ligne, coupée par « … », le texte entier au survol ; sans note, la case reste vide.
    note: (l) => h('td', { class: 'tresorerie-note', title: l.note || null, dataset: { libelle: TEXTES.colonnes.note, role: 'note' } }, l.note ?? ''),
    date: (l) => h('td', { dataset: { libelle: TEXTES.colonnes.date, role: 'date' } }, l.date_piece ? dateCourte(l.date_piece) : valeurManquante(bulleManquante(l, 'date'), TEXTES.colonnes.date)),
    montant: celluleMontant, echeance: celluleEcheance, etatRegle: (l) => [celluleEtat(l), ...cellulesImpression(l)],
    par: (l) => h('td', { dataset: { libelle: TEXTES.colonnes.par, role: 'par' } }, l.moyen ? libelleMoyen(l.moyen) : valeurManquante(BULLES.moyen, TEXTES.colonnes.par)),
  };
  function dessinerLigne(l, precedente, ids) {
    return h('tr', { class: `tresorerie-ligne tresorerie-clic tresorerie-etat-${l.etat}${l.report ? ' tresorerie-report' : ''}`, onclick: () => ouvrirModifier({ echeanceId: l.echeance_id }), dataset: { echeance: l.echeance_id, etat: l.etat, report: String(l.report) } },
      ids.flatMap((id) => CELLULES[id](l, precedente)));
  }

  // Chaque en-tête : le bouton carré ▾ de la feuille commune (le même que celui de « RÉGLÉ PAR », qui garde son rôle « entonnoir ») ; entonnoir sur fond jaune et en-tête teinté quand la
  // colonne est filtrée ; flèche ↑ / ↓ près du titre quand elle est triée.
  function enteteColonne(d) {
    const { colonnes, tri } = lireEtat();
    const actif = filtreColonneActif(colonnes[d.id]);
    const ouvert = fenetreColonne?.id === d.id;
    const th = titreFiltrable({
      id: d.id, libelle: d.libelle, actif, ouvert, libelleAria: d.id === 'par' ? 'Filtrer par moyen de paiement (réglé par)' : `Filtrer ou trier la colonne ${d.libelle}`,
      role: d.id === 'par' ? 'entonnoir' : 'filtre-colonne', classe: `tresorerie-th-filtre${d.id === 'par' ? ' tresorerie-th-par' : ''}`, surClic: () => basculerFenetre(d.id),
      enPlus: ouvert ? fenetreColonne.element : null, tri: tri?.colonne === d.id ? tri.sens : null,
    });
    th.querySelector('.feuille-excel-filtre').classList.add('tresorerie-entonnoir');
    return th;
  }

  function basculerFenetre(id) {
    if (fenetreColonne?.id === id) { fermerFenetre(); return; }
    const d = DEF_COLONNE[id];
    const { colonnes, tri } = lireEtat();
    listeFiltresOuverte = false;
    const element = fenetreFiltreColonne({
      def: d, lignes: lignesDeBase(), filtre: colonnes[id] ?? null, tri,
      surAppliquer: (f) => { const c = { ...lireEtat().colonnes }; if (f) c[id] = f; else delete c[id]; poserEtat({ colonnes: c }); pastillesRegroupees = false; fermerFenetre(); },
      surTrier: ({ sens, critere }) => { poserEtat({ tri: { colonne: id, sens, critere } }); fermerFenetre(); },
      surEffacer: () => retirerFiltre(id),
    });
    fenetreColonne = { id, element };
    dessiner();
    placerFenetre();
    element.querySelector('[data-role="recherche-colonne"]')?.focus({ preventScroll: true });   // le clavier est dans la fenêtre (Échap la referme)
  }

  function dessinerTableau(lignes) {
    const { tri } = lireEtat();
    const filtreActif = vueCourante().id !== VUE_DEPART || filtresColonnes().length > 0 || rechercheActive();
    const vide = lignes.length ? null : h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texteVide(filtreActif && !(reponse.vue === 'mois' && !reponse.lignes.length))), filtreActif ? null : ajouter.element);   // D1 : un mois sans aucune facture n'accuse pas le filtre
    if (vide && !filtreActif) return zoneFeuille(null, vide);   // un mois sans aucune facture : pas de tableau
    // Un filtre qui vide la liste garde l'en-tête (et ses ▾) : on peut toujours retirer le filtre.
    const avecEcart = reponse.lignes.some((l) => l.ecart_paye);
    const ecran = (id) => ({ id, largeur: (avecEcart ? LARGEURS_AVEC_ECART : LARGEURS)[id], min: avecEcart ? (id === 'montant' ? MINIMUM_MONTANT_AVEC_ECART : MINIMUMS_AVEC_ECART[id]) : MINIMUMS[id], th: enteteColonne(DEF_COLONNE[id]) });
    // PR D2 : seulement les colonnes affichées, dans l'ordre choisi. Une colonne cachée l'est aussi à l'impression (ÉTAT cachée = ÉTAT et RÉGLÉ LE cachées) ; l'export Excel (serveur) les garde.
    const ids = colonnesAffichees();
    const colonnes = ids.flatMap((id) => (id !== 'etatRegle' ? [ecran(id)] : [{ ...ecran('etatRegle'), impression: 'jamais' },
      { id: 'etat', libelle: TEXTES.colonnes.etat, largeur: LARGEURS.etat, min: MINIMUMS.etat, impression: 'seulement' },
      { id: 'regleLe', libelle: TEXTES.colonnes.regleLe, largeur: LARGEURS.regleLe, min: MINIMUMS.regleLe, impression: 'seulement' }]));
    // Une fois triée, le nom de la société est écrit sur CHAQUE ligne (sinon on ne saurait plus à qui est la ligne).
    const rangees = lignes.map((l, i) => dessinerLigne(l, i > 0 && !tri ? lignes[i - 1] : null, ids));
    // Numéros comme Excel : un FILTRE (ou une recherche) garde le numéro d'origine de chaque ligne (les numéros sautent, en bleu) ; un TRI renumérote de 1 à N. Vues « tous les mois » : leur
    // propre numérotation.
    const { numeros, filtre } = numerosDeLignes(reponse.lignes, lignes, { trie: Boolean(tri) });
    const feuille = feuilleExcel({
      colonnes, lignes: rangees, classe: 'tableau tableau-tresorerie', classeCadre: 'zone-tableau tresorerie-zone', numeros, numerosFiltres: filtre, infoAuSurvol: true,
    });
    return zoneFeuille(feuille.element, vide);
  }
  /**
   * La zone de la feuille (16/12/2026 : « la hauteur du tableau passe son temps à varier ») : TOUJOURS la même hauteur (calculée par `ajusterHauteur`), quel que soit le nombre de lignes ;
   * la feuille défile à l'intérieur ; « Rien ici » se centre dans la place vide. Les onglets et la barre d'état restent donc toujours au même endroit.
   */
  function zoneFeuille(cadre, vide) {
    const classes = ['tresorerie-feuille-zone', cadre ? '' : 'tresorerie-feuille-zone--sans-feuille', cadre && vide ? 'tresorerie-feuille-zone--vide' : ''].filter(Boolean).join(' ');
    return h('div', { class: classes, dataset: { role: 'zone-feuille' } }, cadre, vide);
  }

  // La copie de secours (PR C : elle quitte le titre, retiré) : à gauche de la barre d'état, après « Retirées ». La VRAIE date de la dernière copie de nuit (lue avec le tableau) ; « – ⓘ » si elle
  // n'a pas pu être lue ; « jamais faite ⓘ » seulement si aucune copie n'a été tentée. Le texte se coupe avec « … » (complet au survol) : la barre d'état reste sur UNE ligne.
  function dessinerCopie() {
    const c = reponse?.copie;
    const texte = (t) => h('span', { class: 'tresorerie-copie-texte', title: t }, t);
    let contenu;
    if (c === null || c === undefined) contenu = [texte('Copie de secours :'), ' ', valeurManquante(TEXTES_EXCEL.copieIllisible, 'Copie de secours')];
    else if (c.derniere) contenu = [texte(texteCopie(c.derniere.jour))];
    else if (c.nb_copies > 0) contenu = [texte(TEXTES_EXCEL.copieAucuneReussie), iconeInfo(TEXTES_EXCEL.copieAucuneReussieInfo, TEXTES_EXCEL.copieAucuneReussie)];
    else contenu = [texte(texteCopie(null)), iconeInfo(TEXTES.copieInfo, TEXTES.copie)];
    return h('span', { class: 'tresorerie-copie', dataset: { role: 'copie' } }, ...contenu);
  }

  // La barre d'état tout en bas de la fenêtre, comme Excel : « Retirées », la copie de secours et le nombre de lignes à gauche, les totaux à droite (« Délégation » reste cliquable : c'est le seul
  // accès aux délégations).
  function dessinerBarreEtat(lignes) {
    return h('div', { class: 'tresorerie-barre-etat', dataset: { role: 'barre-etat' } },
      h('div', { class: 'tresorerie-barre-etat-gauche' }, dessinerLienRetirees(), dessinerCopie(),
        h('span', { class: 'tresorerie-nb-lignes', dataset: { role: 'nb-lignes' } }, texteNbLignes(nbFacturesAffichees(lignes), nbFacturesAffichees(reponse.lignes)))),
      dessinerPied(lignes));
  }

  // A14 : à l'écran, les totaux sont ceux des lignes AFFICHÉES (vue, recherche et filtres de colonne compris ; même règle que le serveur, logique.js) ; à l'impression (inchangée), ceux de
  // l'onglet entier, avec la mention « Totaux de l'onglet entier » quand un filtre cache des lignes.
  function dessinerPied(lignes) {
    const { totaux } = reponse;
    const v = vueCourante();
    const filtre = v.id !== VUE_DEPART || filtresColonnes().length > 0 || rechercheActive();
    const affiches = filtre ? totauxAffiches(lignes) : totaux;
    const titreOnglet = reponse.vue === 'mois' ? TEXTES.totauxOnglet : 'Totaux de la liste';
    const titreEcran = filtre ? TOTAUX_AFFICHES : titreOnglet;
    const imprime = (role, mot, valeur) => (filtre ? h('span', { class: 'tresorerie-total tresorerie-impression-seulement', dataset: { role: `${role}-imprime` } }, mot, h('strong', {}, eurosTotal(valeur))) : null);
    const delegation = v.id === VUE_DELEGATION.id;
    return h('div', { class: 'tresorerie-pied', dataset: { role: 'pied' } },
      h('span', { class: `tresorerie-pied-titre${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'pied-titre' } }, `${titreEcran} :`),
      filtre ? h('span', { class: 'tresorerie-pied-titre tresorerie-impression-seulement' }, `${titreOnglet} :`) : null,
      // À l'impression, quand un filtre cache des lignes : la feuille dit que les totaux sont ceux de TOUT l'onglet.
      reponse.vue === 'mois' && filtre ? h('span', { class: 'tresorerie-pied-entier', dataset: { role: 'pied-entier' } }, `${TEXTES_EXCEL.totauxEntier} :`) : null,
      h('span', { class: `tresorerie-total${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'total-a-payer' } }, `${TEXTES.totalPayer} : `, h('strong', {}, eurosTotal(affiches.a_payer))),
      imprime('total-a-payer', `${TEXTES.totalPayer} : `, totaux.a_payer),
      h('span', { class: `tresorerie-total${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'total-a-recevoir' } }, `${TEXTES.totalRecevoir} : `, h('strong', {}, eurosTotal(affiches.a_recevoir))),
      imprime('total-a-recevoir', `${TEXTES.totalRecevoir} : `, totaux.a_recevoir),
      h('button', { type: 'button', class: `tresorerie-total tresorerie-total-delegation${delegation ? ' actif' : ''}${filtre ? ' tresorerie-ecran-seulement' : ''}`, 'aria-pressed': String(delegation), dataset: { role: 'total-delegation' }, onclick: () => choisirVue(delegation ? VUE_DEPART : VUE_DELEGATION.id) },   // un second clic revient sur « Tout »
        motFixe(`${VUE_DELEGATION.libelle} :`), ' ', h('strong', {}, eurosTotal(affiches.delegation))),
      imprime('total-delegation', `${VUE_DELEGATION.libelle} : `, totaux.delegation));
  }

  function dessinerLienRetirees() {
    return h('span', { class: 'tresorerie-retirees-lien' }, h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-retirees' }, onclick: () => ouvrirRetirees({ donnees, surFait: rechargerApresEcriture }) }, TEXTES_FENETRES.retirees));
  }

  // Les onglets des mois : affichés dans « Tout », les deux vues du mois et « Délégation » ; CACHÉS dans les 5 vues « tous les mois » (décision Q2 du 16/12). La bande garde alors sa hauteur,
  // vide et sans texte (« tous les mois » est déjà sous le titre) : la feuille et la barre d'état ne bougent pas d'une vue à l'autre.
  function dessinerOnglets() {
    const cache = vueCourante().tousMois;
    const bande = h('div', { class: 'tresorerie-onglets', role: cache ? null : 'tablist', 'aria-label': cache ? null : 'Mois', dataset: { role: 'onglets' } },
      // Vue « tous les mois » : un onglet fantôme, invisible, garde la hauteur exacte de la bande (à 1 px près, sinon la feuille grandit).
      cache ? [h('span', { class: 'tresorerie-onglet tresorerie-onglet-fantome', 'aria-hidden': 'true' }, '\u00a0')] : reponse.onglets.map((o) => {
        const actif = o.mois === reponse.mois;
        return h('button', { type: 'button', role: 'tab', class: `tresorerie-onglet${actif ? ' actif' : ''}${o.mois === reponse.mois_courant ? ' courant' : ''}`, 'aria-selected': String(actif), dataset: { mois: o.mois }, onclick: () => choisirMois(o.mois) }, motFixe(libelleOnglet(o.mois)));
      }));
    // Les flèches ‹ › font défiler les onglets, comme les flèches des onglets de feuilles d'Excel (la bande défile seule, jamais la page). Vue « tous les mois » : gardées invisibles (même hauteur).
    const fleche = (sens, nom) => h('button', { type: 'button', class: 'tresorerie-onglets-fleche', 'aria-label': nom, title: nom, hidden: false, tabindex: cache ? '-1' : null, 'aria-hidden': cache ? 'true' : null, dataset: { role: `onglets-${sens > 0 ? 'droite' : 'gauche'}` },
      onclick: () => bande.scrollBy({ left: sens * Math.max(120, bande.clientWidth * 0.6), behavior: 'smooth' }) }, icone(sens > 0 ? 'chevron-right' : 'chevron-left', { taille: 14 }));
    if (!cache) bande.addEventListener('scroll', () => { defilementOnglets = bande.scrollLeft; }, { passive: true });   // retenu pour le dessin suivant (flèches, molette, onglet centré)
    return h('div', { class: `tresorerie-onglets-barre${cache ? ' tresorerie-onglets-barre--cachee' : ''}`, dataset: { role: 'onglets-barre', cache: String(cache) } }, fleche(-1, 'Onglets précédents'), fleche(1, 'Onglets suivants'), bande);
  }

  /** Le titre qui n'existe qu'à l'impression (caché à l'écran) : le mois affiché, ou la vue « tous les mois » ; et la vue, la recherche et les filtres quand il y en a. */
  function titrePourImpression() {
    const v = vueCourante();
    const quoi = v.tousMois ? `${nomVue(v.id, moisAffiche())} : tous les mois` : libelleOnglet(reponse.mois);
    const filtres = [!v.tousMois && v.id !== VUE_DEPART ? nomVue(v.id, moisAffiche()) : null, rechercheActive() ? `Recherche : « ${lireEtat().recherche.trim()} »` : null, ...filtresColonnes().map(textePastille)];
    return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression(quoi, { aujourdhui: reponse.aujourdhui, filtres }));
  }

  /** `defileGarde` : le défilement du cadre à reprendre (second dessin de `verifierPastilles`, dont le cadre neuf est revenu au coin ; D1). */
  function dessiner(defileGarde = null) {
    majNomsFournis(moisAffiche());
    majTitre();
    majBoutonFiltres();
    if (!vivant || !reponse) { majSousTitre([]); return; }
    barre.element.hidden = false;
    synchroniserAdresse();
    const { tri } = lireEtat();
    choixTri.maj(OPTIONS_TRI, critereDuTri(tri), tri?.sens ?? 'asc');   // un tri posé par un ▾ (ou une de « Mes vues ») met le menu de tri à jour
    fichier.majNom(reponse.aujourdhui);
    if (barre.champ.value !== (lireEtat().recherche ?? '')) barre.champ.value = lireEtat().recherche ?? '';
    const lignes = lignesVisibles();
    majSousTitre(lignes);
    // Pastilles et légende sur la même ligne, de hauteur fixe : un filtre qui apparaît ne fait jamais bouger la feuille (les pastilles se regroupent en « N filtres ▾ » si la place manque).
    remplir(zonePastilles, dessinerPastilles(), dessinerLegende());
    majAilleurs();
    // Le cadre est redessiné à chaque geste (filtre, recherche, liste « PAR ») : il garde l'endroit où il était défilé tant que la même vue et le même mois sont affichés.
    const ancien = corps.querySelector('.feuille-excel-cadre');
    const cle = `${reponse.vue}|${reponse.mois}`;
    const defile = defileGarde ?? (ancien && cleDefilement === cle ? { gauche: ancien.scrollLeft, haut: ancien.scrollTop } : null);
    cleDefilement = cle;
    // Version A « Excel intégré » : une seule fenêtre (feuille, onglets, barre d'état) ; au-dessus, les doublons possibles et la légende.
    const fenetre = h('div', { class: 'tresorerie-fenetre feuille-excel-fenetre', dataset: { role: 'fenetre' } }, dessinerTableau(lignes), dessinerOnglets(), dessinerBarreEtat(lignes));
    remplir(corps, titrePourImpression(), dessinerBandeauDoublons(), dessinerRetardImpression(), fenetre);
    if (verifierPastilles(defile)) return;   // les pastilles ne tenaient plus sur la ligne : redessiné, regroupées
    const cadre = corps.querySelector('.feuille-excel-cadre');
    ajusterHauteur();
    if (cadre && defile) { cadre.scrollLeft = defile.gauche; cadre.scrollTop = defile.haut; cadre.classList.toggle('feuille-excel-cadre--defile', cadre.scrollLeft > 0); }
    placerFenetre();
    centrerOnglet();
  }
  /**
   * Les pastilles tiennent-elles sur leur ligne ? Si elles passaient à la ligne (la barre grandirait et la feuille bougerait), elles se regroupent en « N filtres ▾ ».
   * Quand il n'y a plus de filtre, on repart des pastilles. Rend vrai si l'écran a été redessiné.
   */
  function verifierPastilles(defile = null) {
    if (!filtresColonnes().length) { pastillesRegroupees = false; listeFiltresOuverte = false; return false; }
    if (pastillesRegroupees) return false;
    const pastilles = zonePastilles.querySelector('[data-role="pastilles"]');
    if (!pastilles) return false;
    const zone = pastilles.getBoundingClientRect();
    const deborde = [...pastilles.children].some((x) => { const b = x.getBoundingClientRect(); return b.left < zone.left - 0.5 || b.right > zone.right + 0.5; });
    if (!deborde) return false;
    pastillesRegroupees = true;
    dessiner(defile);
    return true;
  }
  /**
   * La hauteur du cadre de la feuille est calculée pour que TOUTE la fenêtre tienne à l'écran (page en haut) : la feuille, les onglets et la barre d'état restent visibles sans faire défiler la
   * page (c'est la feuille qui défile). Au-dessous d'une hauteur minimale (fenêtre du navigateur très basse), la page défile un peu, comme avant.
   */
  function ajusterHauteur() {
    const zone = corps.querySelector('.tresorerie-fenetre [data-role="zone-feuille"]');
    const fenetre = zone?.closest('.tresorerie-fenetre');
    if (!zone || !fenetre) return;
    const z = zone.getBoundingClientRect();
    const haut = z.top + window.scrollY;
    const dessous = fenetre.getBoundingClientRect().bottom - z.bottom;
    const dispo = Math.floor(window.innerHeight - haut - dessous - MARGE_BAS);
    // La zone prend TOUTE la hauteur libre, même avec 0 ou 3 lignes (la feuille, blanche, remplit la place) : les onglets et la barre d'état ne bougent jamais.
    const poser = (px) => zone.style.setProperty('--tresorerie-hauteur-zone', `${Math.max(HAUTEUR_MIN_CADRE, px)}px`);
    poser(dispo);
    // Ce qui suit la fenêtre dans la page (la marge du bas de la page) ferait défiler la page de quelques pixels : on le retire de la zone, pour que la page elle-même ne défile jamais.
    const doc = document.scrollingElement ?? document.documentElement;
    const trop = doc.scrollHeight - doc.clientHeight;
    if (trop > 0) poser(dispo - trop);
  }
  /** Ferme la fenêtre ▾ ouverte (OK, tri, Échap, clic ailleurs, autre onglet, autre vue, nouvelle lecture) : elle ne se rouvre jamais toute seule quand l'écran se redessine. */
  function fermerFenetre() {
    if (!fenetreColonne) { dessiner(); return; }
    fenetreColonne = null;
    dessiner();
  }
  /** Un clic hors de la fenêtre ▾ (et hors des boutons ▾, qui s'en occupent eux-mêmes) la referme ; pareil pour la liste « N filtres ▾ ». */
  // Un geste commencé DANS la fenêtre (sélection d'un texte tirée jusqu'au dehors, par exemple) ne la referme pas : on retient où le pointeur s'est posé (D1).
  let cibleAppui = null;
  const noterAppui = (e) => { cibleAppui = e.target; };
  function clicAilleurs(e) {
    const depart = cibleAppui;
    cibleAppui = null;
    if (depart instanceof Node && depart !== e.target && (fenetreColonne?.element.contains(depart) || depart.closest?.('[data-role="liste-filtres"]'))) return;
    if (!(e.target instanceof Node)) return;
    if (fenetreColonne && !fenetreColonne.element.contains(e.target) && !e.target.closest?.('.feuille-excel-filtre, #menu-filtres')) { fenetreColonne = null; dessiner(); }
    if (listeFiltresOuverte && !e.target.closest?.('[data-role="liste-filtres"], [data-role="filtres-groupes"]')) { listeFiltresOuverte = false; dessiner(); }
  }
  /** Échap referme la fenêtre ▾ (ou la liste « N filtres ▾ »), où que soit le focus ; le clavier revient sur le bouton ▾ de la colonne. */
  function echapListe(e) {
    if (e.key !== 'Escape' || (!fenetreColonne && !listeFiltresOuverte)) return;
    e.stopPropagation();
    const id = fenetreColonne?.id;
    fenetreColonne = null;
    listeFiltresOuverte = false;
    dessiner();
    if (id) (corps.querySelector(`th[data-colonne="${id}"] .feuille-excel-filtre`) ?? boutonFiltres).focus();   // colonne cachée : le clavier revient sur « Filtres »
  }
  /** La fenêtre ▾ flotte sous son titre (position fixe : jamais coupée par le cadre qui défile) ; replacée à chaque dessin et quand la page ou le cadre défile. */
  // PR D2 : la colonne peut être cachée (« Colonnes ») tout en restant filtrable par « Filtres » : sa fenêtre n'a alors pas de titre où se poser ; elle flotte sous le bouton « Filtres ».
  function placerFenetre() {
    if (!fenetreColonne) return;
    const { element } = fenetreColonne;
    const titreColonne = element.closest('th');
    if (!titreColonne && !element.isConnected) corps.append(element);
    placerSousTitre(element, titreColonne ?? boutonFiltres);
  }
  function centrerOnglet() {
    const actif = corps.querySelector('.tresorerie-onglet.actif');
    const bande = corps.querySelector('.tresorerie-onglets');
    if (!bande) return;
    // Vue « tous les mois » : la bande est cachée (onglet fantôme) ; l'endroit retenu n'est pas écrasé, il reviendra avec les mois.
    if (bande.closest('.tresorerie-onglets-barre--cachee')) return;
    // L'onglet courant est visible à l'ouverture (la bande défile seule, jamais la page) ; sans onglet choisi, la bande neuve garde l'endroit où était l'ancienne (PR A, boutons fixes F1).
    bande.scrollLeft = actif ? Math.max(0, actif.offsetLeft - (bande.clientWidth - actif.offsetWidth) / 2) : defilementOnglets;
    defilementOnglets = bande.scrollLeft;
  }

  // ————— Les fenêtres : une écriture réussie relit le tableau en entier (les totaux, les vues, les onglets et les étiquettes sont recalculés par le serveur) —————
  const rechargerApresEcriture = () => { if (!vivant) return; lire().then(() => lireDoublons()); };
  const ouvrirModifier = ({ echeanceId = null, societeCle = null }) => ouvrirFenetreModifier({ donnees, echeanceId, societeCle, surFait: rechargerApresEcriture });

  // ————— La recherche signale les autres mois (30/12/2026) —————
  // UNE lecture de tous les mois au premier mot (anti-rebond), gardée en mémoire et relue après chaque lire() réussi ; l'écran compte avec la recherche et les filtres du tableau.
  let lectureTous = null;
  let tousPerimes = false;   // le tableau a été relu : les nombres gardés attendent la nouvelle lecture (aucune phrase « Rien… » avec eux)
  let tousEchec = false;
  let tousEnVol = false;
  let numeroTous = 0;
  let minuterieTous = null;
  const arreterMinuterieTous = () => { if (minuterieTous !== null) { clearTimeout(minuterieTous); minuterieTous = null; } };
  const veutTous = () => rechercheActive() && !vueCourante().tousMois;
  function preparerTous() {
    arreterMinuterieTous();
    if (!rechercheActive()) { tousEchec = false; return; }   // champ vidé : un nouveau mot retentera après un échec
    if (!reponse || !veutTous() || tousEnVol || tousEchec || lectureTous) return;
    minuterieTous = setTimeout(() => { minuterieTous = null; lireTous(); }, DELAI_RECHERCHE);
  }
  async function lireTous() {
    if (!vivant || !reponse) return;
    const n = ++numeroTous;
    tousEnVol = true;
    let recue = null;
    try { recue = await donnees.lireTousLesMois(); } catch (e) { console.warn('Recherche dans les autres mois : lecture impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numeroTous) return;   // réponse dépassée
    tousEnVol = false;
    lectureTous = Array.isArray(recue?.lignes) ? recue : null;
    tousEchec = lectureTous === null;
    tousPerimes = false;
    majAilleurs();
    ajusterHauteur();
  }
  /** Le tableau vient d'être relu (ou a échoué) : la lecture en cours ne compte plus. */
  function oublierTous(relire) {
    arreterMinuterieTous();
    numeroTous += 1;
    tousEnVol = false;
    tousEchec = false;
    if (relire && veutTous()) { tousPerimes = lectureTous !== null; lireTous(); } else { lectureTous = null; tousPerimes = false; }
  }
  const allerA = (entree) => (entree.cle === 'sans_date' ? choisirVue('sans_date') : choisirMois(entree.cle));
  const pastilleMois = (entree) => h('button', { type: 'button', class: 'tresorerie-mois-trouve', dataset: { role: 'mois-trouve', mois: entree.cle }, onclick: () => allerA(entree) }, `${entree.nom} (${entree.nombre})`);
  function majAilleurs() {
    const visible = Boolean(reponse) && veutTous() && !tousEchec;
    zoneAilleurs.hidden = !visible;
    const trouve = visible && lectureTous ? rechercheAilleurs({ lecture: lectureTous, vue: vueCourante().id, recherche: lireEtat().recherche, colonnes: lireEtat().colonnes, moisOuvert: reponse.mois }) : null;
    const ici = trouve ? lignesVisibles().length : 0;
    if (!trouve || (tousPerimes && ici === 0)) { remplir(zoneAilleurs); return; }
    const phraseTexte = h('span', { class: 'tresorerie-ailleurs-phrase', dataset: { role: 'phrase-ailleurs' } }, phraseAilleurs({ ici, autres: trouve.length, mois: reponse.mois }));
    const pastilles = trouve.map(pastilleMois);
    remplir(zoneAilleurs, phraseTexte, pastilles);
    // Une seule ligne : ce qui dépasse passe dans « + N mois ▾ ».
    const deborde = () => zoneAilleurs.scrollWidth > zoneAilleurs.clientWidth + 1;
    if (!deborde()) return;
    const reste = [];
    const plus = h('button', { type: 'button', class: 'tresorerie-mois-trouve', 'aria-haspopup': 'menu', dataset: { role: 'mois-trouve-plus' },
      onclick: () => ouvrirMenu(plus, reste.map((e) => ({ libelle: `${e.nom} (${e.nombre})`, action: () => allerA(e) })), { id: 'menu-mois-trouves', alignement: 'gauche' }) });
    zoneAilleurs.append(plus);
    for (let i = pastilles.length - 1; i >= 0 && deborde(); i -= 1) {
      pastilles[i].remove();
      reste.unshift(trouve[i]);
      remplir(plus, TEXTES_AILLEURS.plus(reste.length), icone('chevron-down', { taille: 12 }));
    }
  }

  // ————— Les gestes —————
  /** Une vue de la liste (ou de « Mes vues ») : si elle demande une autre lecture au serveur (autre `vue`), le tableau est relu ; sinon redessiné. La recherche et les filtres restent. */
  function choisirVue(id) {
    if (!reponse) return;   // pas de feuille : rien à choisir (relecture Fable)
    if (estIdDeVuePerso(id)) { ouvrirVuePerso(id); return; }
    const v = vueTableau(id);
    if (!v) return;
    prefs.activer(null);
    appliquerVue({ vue: v.id });
  }
  function appliquerVue(partie) {
    fenetreColonne = null;
    listeFiltresOuverte = false;
    const avant = vueCourante().serveur;
    poserEtat(partie);
    if (reponse && vueCourante().serveur === avant && reponse.vue === avant) dessiner(); else lire();
  }
  /** Une de « Mes vues » : sa vue fournie de départ, ses filtres de colonne et son tri ; la recherche est vidée ; le mois affiché ne change pas. */
  function ouvrirVuePerso(id) {
    const v = prefs.vuePerso(id);
    if (!v) return;
    prefs.activer(v);
    pastillesRegroupees = false;
    appliquerVue({ vue: v.etat.vue, colonnes: JSON.parse(JSON.stringify(v.etat.colonnes ?? {})), tri: v.etat.tri ? { ...v.etat.tri } : null, recherche: '' });
  }
  function choisirMois(mois) {
    fenetreColonne = null;
    poserEtat({ mois });   // la vue reste (« À payer en novembre 26 » suit le mois)
    lire();
  }

  // ————— La lecture —————
  /** `attente` (première lecture seulement) : les colonnes choisies, lues en même temps, attendues un court moment avant le premier dessin (une colonne cachée ne s'affiche pas un instant). */
  async function lire(reprise = false, attente = null) {
    const n = ++numero;
    const { mois } = lireEtat();
    const v = vueCourante();
    if (!reponse) remplir(corps, zoneChargement(TEXTES.chargement));
    try {
      // Le mois part aussi pour une vue « tous les mois » : ses lignes n'en dépendent pas, mais le montant des deux vues du mois (dans la liste) est celui du mois affiché.
      const rep = await donnees.lireTableau({ mois, vue: v.serveur });
      if (attente) await attente;
      if (!vivant || n !== numero) return;
      reponse = rep;
      fenetreColonne = null;   // de nouvelles données : la fenêtre ▾ ne reste pas ouverte
      poserEtat({ mois: rep.mois });
      oublierTous(true);
    } catch (e) {
      if (!vivant || n !== numero) return;
      oublierTous(false);
      const m = messageErreur(e);
      if (m.code === 'demande_invalide' && !reprise) { poserEtat({ mois: null, vue: VUE_DEPART }); return lire(true); }   // un mois mémorisé dont l'onglet a disparu ne boucle pas : on repart du mois courant, une seule fois
      reponse = null;
      barre.element.hidden = true;
      majSousTitre([]);
      if (m.acces) { dessinerAcces(corps, 'reconnexion', demarrer); return; }   // jeton périmé ou accès refusé sans code à nous : l'écran d'accès, pas un message qui boucle
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => { reponse = null; demarrer(false); } : null, TEXTES.reessayer, m.code));
      return;
    }
    dessiner();
  }

  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(corps, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    // « + Ajouter ▾ » lit la base dès le clic : inactif tant que l'accès n'est pas vérifié (D1 : un clic pendant le chargement donnait « Impossible de lire les factures »).
    ajouter.activer(etat === 'connecte');
    if (etat !== 'connecte') { reponse = null; barre.element.hidden = true; majSousTitre([]); dessinerAcces(corps, etat, demarrer); return; }
    // « Colonnes » et « Mes vues » : lecture facultative, lancée en même temps que le tableau ; le premier dessin l'attend au plus ATTENTE_PREFERENCES ms (ensuite, la liste ne l'attend pas).
    const preferences = prefs.charger();
    await lire(false, Promise.race([preferences, new Promise((fin) => { setTimeout(fin, ATTENTE_PREFERENCES); })]));
    lireDoublons();   // T2 : après le tableau, sans le retarder
  }

  // Fenêtre du navigateur agrandie ou réduite : les pastilles regroupées retentent de tenir sur la ligne (et inversement).
  function surRedimension() {
    majAilleurs();
    if (!reponse || !filtresColonnes().length) return;
    pastillesRegroupees = false;
    dessiner();
  }

  // « Mes vues » relue, enregistrée ou retirée : le titre se redessine (une vue retirée pendant qu'on la regardait laisse la vue fournie et ses filtres à l'écran). PR D2 : les colonnes
  // choisies (ou relues) redessinent la feuille.
  prefs.ecouter(() => { if (!vivant) return; if (reponse) dessiner(); else majTitre(); });
  majTitre();
  majBoutonFiltres();
  demarrer(false);
  const arreterImpression = surveillerImpression();   // Ctrl+P / menu du navigateur : la feuille d'impression (le bouton « Imprimer » est retiré, décision de Jérôme du 16/12)
  // La liste « PAR » ouverte suit son titre quand la page ou le cadre de la feuille défile (capture : le défilement d'un cadre ne remonte pas jusqu'au document).
  window.addEventListener('scroll', placerFenetre, true);
  window.addEventListener('resize', placerFenetre);
  window.addEventListener('resize', ajusterHauteur);
  window.addEventListener('resize', surRedimension);
  document.addEventListener('pointerdown', noterAppui, true);
  document.addEventListener('click', clicAilleurs, true);   // au « click » (et non au pointerdown) : le bouton cliqué reçoit quand même son clic après le redessin
  document.addEventListener('keydown', echapListe, true);
  // La barre du titre et la ligne des pastilles peuvent changer de hauteur après le premier dessin (polices chargées, pastilles) : la hauteur du cadre est recalculée.
  const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(() => ajusterHauteur()) : null;
  observateur?.observe(entete);
  observateur?.observe(barre.element);
  document.fonts?.ready?.then(() => { if (vivant) ajusterHauteur(); });
  return () => { vivant = false; arreterMinuterieTous(); sansAjout(); if (minuterieAdresse !== null) { clearTimeout(minuterieAdresse); minuterieAdresse = null; } observateur?.disconnect(); prefs.arreter(); arreterImpression(); window.removeEventListener('scroll', placerFenetre, true); window.removeEventListener('resize', placerFenetre); window.removeEventListener('resize', ajusterHauteur); window.removeEventListener('resize', surRedimension); document.removeEventListener('click', clicAilleurs, true); document.removeEventListener('pointerdown', noterAppui, true); document.removeEventListener('keydown', echapListe, true); };
}

/** Adresse de l'écran (pour les liens de retour). */
export const lienTableau = () => lien('tresorerie/tableau');
