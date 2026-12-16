// Écran « Trésorerie » : le tableau par mois, en LECTURE SEULE (PR 3). Tout est calculé par le serveur (functions/src/base/tresorerie-onglets.js) : l'écran ne fait aucune somme, aucun
// report, aucune étiquette de retard ; il choisit des classes à partir de `etat`, `etiquette` et `report`, et filtre par appartenance (`boutons` de chaque ligne), jamais par une règle à lui.
// On ne tape jamais dans le tableau : les écritures se font dans les fenêtres « Modifier une facture » et « + Facture » (fenetres.js, PR 4), qui appellent les portes du serveur ; le tableau
// est ensuite relu en entier. « Excel » (export-excel.js) et « Imprimer » (feuille de style d'impression de css/tresorerie.css) ne changent aucune donnée. L'onglet « PRÉVISION » (PR 6) est un onglet comme les mois : il montre
// la zone de ecran-prevision.js à la place du tableau.
// Look « façon Excel » (16/12/2026, dessins validés par Jérôme, version A « Excel intégré ») : la barre « Filtrer » (les 8 boutons devenus plats et compacts), la feuille, les onglets des mois et
// la barre d'état (Retirées, nombre de lignes, totaux) forment UNE fenêtre claire comme Excel ; les boutons d'action restent au-dessus. Le bandeau rouge des retards disparaît : l'information est
// écrite en rouge sur le bouton « ⚠ En retard ». Numéros de ligne comme Excel (filtre : les numéros d'origine sautent, en bleu ; vues « En retard » et « Sans date » : leur propre numérotation),
// colonne figée visible, « ÉTAT » et « RÉGLÉ LE » réunis à l'écran (deux colonnes à l'impression), « – » seul (ⓘ au survol), légende des couleurs, colonne « RÉGLÉ PAR ».
// Chantier A14 (16/12/2026, dessins « filtres et tri ») : un bouton ▾ dans CHAQUE en-tête ouvre la fenêtre commune (js/os/feuille-excel.js : tri, fourchette, recherche, cases, OK) ; le gros bouton
// choisit d'abord les lignes, les filtres de colonne s'ajoutent ensuite (les chiffres des gros boutons ne bougent pas). Pastilles « Fourn. / client : Société A ✕ » au bout de la rangée des gros
// boutons (regroupées en « N filtres ▾ » quand elles ne tiennent plus), ligne de compte « N factures affichées sur M · total », totaux de la barre d'état sur les lignes affichées. Filtres et tri
// restent d'un onglet à l'autre et repartent de zéro au rechargement. L'impression et l'export Excel ne changent pas (l'impression garde les totaux de l'onglet entier).
import { h, icone, iconeInfo, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import {
  CLASSE_ECRAN_SEULEMENT, CLASSE_IMPRESSION_SEULEMENT, colonnesFiltrees, feuilleExcel, fenetreFiltreColonne, filtreColonneActif, filtrerEtTrier, numerosDeLignes, placerSousTitre, texteFiltreColonne,
  titreFiltrable,
} from '../../os/feuille-excel.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import {
  BOUTONS, BOUTONS_FAMILLES, BOUTONS_VUES, BULLES, COLONNES_FILTRE, LEGENDE, MOT_ETAT, TEXTES, TITRES_VUES, TITRE_DELEGATION, TOTAUX_AFFICHES, TOUT_EFFACER, bulleManquante, cleNom,
  dateCourte, etatEtReglement, etiquetteEcheance, eurosTotal, libelleMoyen, libelleOnglet, mentionEtat, messageErreur, montantCase, texteCompte, texteFiltresGroupes, texteNbLignes,
  texteRetardImpression, texteVide, totalSigne, totauxAffiches,
} from './logique.js';
import { ouvrirDoublons, ouvrirFenetreAjouter, ouvrirFenetreModifier, ouvrirRetirees } from './fenetres.js';
import { TEXTES_DOUBLONS, etatBandeauDoublons } from './logique-doublons.js';
import { creerPrevision } from './ecran-prevision.js';
import { boutonExcel, imprimer, surveillerImpression } from './export-excel.js';
import { TEXTES_EXCEL, titreImpression, texteCopie } from './logique-excel.js';
import { TEXTES_PREVISION } from './logique-prevision.js';
import { TEXTES_FENETRES } from './logique-fenetres.js';
import { ROUTE_SOCIETES, ROUTE_REPETITIONS } from './logique-societes.js';

const VUE_DU_BOUTON = Object.freeze({ en_retard: 'en_retard', sans_date: 'sans_date' });
const vueDe = (bouton) => VUE_DU_BOUTON[bouton] ?? 'mois';
const DEF_COLONNE = Object.fromEntries(COLONNES_FILTRE.map((d) => [d.id, d]));
/**
 * Largeur de chaque colonne de la feuille (colgroup). 16/12/2026 : colonnes resserrées pour que tout tienne sans défilement en travers sur un portable (dessin 3 : ≈ 926 px avec les numéros) ;
 * la 1re colonne (FOURN. / CLIENT) a une largeur FIXE, plus étroite qu'avant : un nom long passe sur 2 lignes puis est coupé avec « … », le nom entier au survol.
 * `etatRegle` : ÉTAT et RÉGLÉ LE réunis (écran) ; `etat` et `regleLe` : les deux colonnes séparées (impression seulement).
 */
// Les pourcentages des colonnes montrées à l'écran font 100 % : la place en plus d'un grand écran va à ces colonnes, jamais à la colonne des noms (largeur fixe) ni aux numéros.
const LARGEURS = Object.freeze({ nom: '170px', numero: '18%', date: '11%', montant: '14%', echeance: '22%', etatRegle: '22%', etat: '14%', regleLe: '8%', par: '13%' });
/** Largeur minimale lisible de chaque colonne, en pixels : au-dessous, le cadre défile en travers (la colonne des noms et les numéros restent figés à gauche). */
const MINIMUMS = Object.freeze({ nom: 170, numero: 120, date: 76, montant: 104, echeance: 150, etatRegle: 140, etat: 110, regleLe: 76, par: 76 });
/** Marge gardée sous la fenêtre de la feuille (pixels) quand sa hauteur est calculée pour que les onglets et la barre d'état restent visibles. Hauteur minimale du cadre : quelques lignes. */
const MARGE_BAS = 16;
const HAUTEUR_MIN_CADRE = 220;

/** Un mot qui garde TOUJOURS la largeur de sa version en gras (css/tresorerie.css, `.tresorerie-mot-fixe::after`) : un bouton ou un onglet choisi ne s'élargit jamais. */
const motFixe = (texte) => h('span', { class: 'tresorerie-mot-fixe', dataset: { texte } }, texte);
const signeUrgent = () => h('span', { class: 'tresorerie-urgent', dataset: { role: 'urgent' } }, icone('triangle-alert', { taille: 14 }), h('span', { class: 'sr-only' }, TEXTES.urgent));

/**
 * Monte l'écran dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
/** Le survol des boutons « Modifier une facture » et « + Facture » tant que l'accès à la base n'est pas confirmé. */
export const TEXTE_ATTENTE_BASE = 'En attente de la connexion à la base';

export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let fenetreColonne = null;   // la fenêtre ▾ ouverte : { id, element } (une seule à la fois)
  let listeFiltresOuverte = false;   // la liste « N filtres ▾ » (pastilles regroupées) est ouverte
  let pastillesRegroupees = false;   // les pastilles ne tiennent plus au bout de la rangée : « N filtres ▾ »
  let cleDefilement = null;   // l'onglet (vue et mois) dont le cadre garde son défilement d'un dessin à l'autre
  let defilementOnglets = 0;   // où la bande des onglets était défilée (gardé d'un dessin à l'autre)
  let doublons = { etat: 'rien' };   // T2 : le bandeau des doublons possibles (lu APRÈS le tableau, jamais bloquant)
  let numeroDoublons = 0;
  const prevision = creerPrevision({ donnees, ouvrirModifier: ({ echeanceId }) => ouvrirModifier({ echeanceId }) });
  const surPrevision = () => lireEtat().onglet === 'prevision';

  // Barre du titre (dessin 1) : le titre, la copie de secours, puis à droite les boutons : « Excel » (PR 7, le fichier fabriqué par le serveur) et « Imprimer » (la feuille de style d'impression).
  const entete = h('header', { class: 'page-tete tresorerie-tete' },
    h('h1', { class: 'tresorerie-titre' }, TEXTES.titre),
    h('p', { class: 'tresorerie-copie', dataset: { role: 'copie' } }, `Copie de secours : ${TEXTES_EXCEL.copieLecture}`),
    h('div', { class: 'tresorerie-outils', dataset: { role: 'outils' } },
      h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien(ROUTE_SOCIETES), dataset: { role: 'lien-societes' } }, icone('building-2', { taille: 16 }), 'Sociétés'),
      h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien(ROUTE_REPETITIONS), dataset: { role: 'lien-repetitions' } }, icone('refresh-cw', { taille: 16 }), 'Dépenses qui reviennent'),
      boutonExcel(),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'imprimer' }, onclick: () => { imprimer().catch((e) => console.warn('Impression impossible', e?.message)); } }, icone('printer', { taille: 16 }), TEXTES_EXCEL.imprimer),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: true, title: TEXTE_ATTENTE_BASE, dataset: { role: 'modifier-facture' }, onclick: () => ouvrirModifier({}) }, icone('pencil', { taille: 16 }), TEXTES_FENETRES.titreModifier),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', disabled: true, title: TEXTE_ATTENTE_BASE, dataset: { role: 'ajouter-facture' }, onclick: () => ouvrirAjouter() }, '+ Facture')));
  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  page.append(entete, corps);

  // ————— Ce qui s'affiche —————
  // Le gros bouton choisit d'abord les lignes (appartenance rendue par le serveur) ; les filtres de colonne et le tri s'appliquent ensuite, dans le navigateur.
  function lignesDeBase() {
    const { bouton } = lireEtat();
    if (reponse.vue === 'mois' && bouton !== 'tout') return reponse.lignes.filter((l) => l.boutons.includes(bouton));
    return reponse.lignes;
  }
  function lignesVisibles() {
    const { colonnes, tri } = lireEtat();
    return filtrerEtTrier(lignesDeBase(), COLONNES_FILTRE, { filtres: colonnes, tri });
  }
  const filtresColonnes = () => colonnesFiltrees(COLONNES_FILTRE, lireEtat().colonnes);

  // Le bandeau rouge des retards a disparu de l'écran (version A du 16/12) : l'information est sur le bouton « ⚠ En retard ». À l'impression (où la barre « Filtrer » n'est pas imprimée), elle
  // reste écrite au-dessus de la feuille.
  function dessinerRetardImpression() {
    const { nb, total } = reponse.bandeau;
    if (!nb) return null;
    return h('p', { class: 'tresorerie-retard-impression', dataset: { role: 'retard-impression' } }, texteRetardImpression(nb, total));
  }

  // T2 : bandeau neutre (pas une alerte) au-dessus de celui des retards ; rien si aucune paire ou si la migration 101 n'est pas installée ; « – ⓘ » si la recherche a échoué.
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

  // La barre des filtres collée en haut de la feuille (dessin validé le 16/12/2026) : les 8 boutons, de vrais boutons de même largeur (montant dessous), le choisi jaune et enfoncé avec ✓ ; un trait sépare les 3 vues des 5 familles ;
  // au bout, l'étiquette du filtre de colonne (« Réglé par : VIR ✕ »).
  function boutonFiltre(id) {
    const b = BOUTONS.find((x) => x.id === id);
    const { bouton } = lireEtat();
    const donneesBouton = reponse.boutons[b.id] ?? { nb: 0, total: 0 };
    const actif = bouton === b.id;
    const nombre = b.nombre ? ` (${donneesBouton.nb})` : '';
    const dessous = b.mode === 'complet' ? TEXTES.complet : eurosTotal(donneesBouton.total);
    const retard = b.id === 'en_retard' && donneesBouton.nb > 0;
    return h('button', {
      type: 'button', title: `${b.libelle}${nombre} : ${dessous}`, class: `tresorerie-filtre${actif ? ' actif' : ''}${b.id === 'en_retard' ? ' tresorerie-filtre-retard' : ''}${retard ? ' tresorerie-filtre-retard-oui' : ''}`, 'aria-pressed': String(actif), dataset: { bouton: b.id },
      onclick: () => choisirBouton(b.id),
    }, h('span', { class: 'tresorerie-filtre-libelle' },
      // Boutons FIXES (16/12/2026, demande : « les cases ne s'élargissent jamais ») : tous les boutons ont la MÊME largeur, fixe (css/tresorerie.css). Le mot peut se couper (« … »), le
      // NOMBRE jamais (« (3) » reste lisible) ; le ✓ du bouton choisi se loge sur la ligne du montant : choisir un bouton ne change ni sa largeur ni la place des autres.
      retard ? icone('triangle-alert', { taille: 12 }) : null, b.id === 'urgent' ? signeUrgent() : null,
      h('span', { class: 'tresorerie-mot-fixe', dataset: { texte: b.libelle } }, b.libelle),
      nombre ? h('span', { class: 'tresorerie-filtre-nombre', dataset: { role: 'nombre' } }, nombre) : null),   // « (3) » : l'espace de tête ne se voit pas (début de case), il reste dans le texte lu
    h('span', { class: 'tresorerie-filtre-total' },
      actif ? h('span', { class: 'tresorerie-filtre-coche', 'aria-hidden': 'true', dataset: { role: 'coche' } }, icone('check', { taille: 13 })) : null,
      h('span', { class: 'tresorerie-filtre-montant' }, dessous)));
  }

  function dessinerFiltres() {
    return h('div', { class: 'tresorerie-barre-filtrer', dataset: { role: 'barre-filtrer' } },
      h('div', { class: 'tresorerie-filtres', role: 'group', 'aria-label': 'Filtres', dataset: { role: 'filtres' } },
        ...BOUTONS_VUES.map(boutonFiltre), h('span', { class: 'tresorerie-filtres-trait', 'aria-hidden': 'true' }), ...BOUTONS_FAMILLES.map(boutonFiltre)),
      dessinerPastilles());
  }

  // Les pastilles des filtres de colonne, au bout de la rangée des gros boutons (version A du 16/12) : « Fourn. / client : Société A ✕ », « Réglé par : VIR ✕ », puis « Tout effacer » dès
  // 2 filtres. Quand elles ne tiennent plus sur la ligne, elles se regroupent en « N filtres ▾ » (une liste qui s'ouvre, avec les mêmes ✕) : la rangée ne passe jamais sur deux lignes.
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
  function celluleNom(l, precedente) {
    const meme = precedente && l.nom && cleNom(precedente.nom) === cleNom(l.nom);
    if (!l.nom) return h('td', { class: 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } }, valeurManquante(bulleManquante(l, 'nom'), TEXTES.colonnes.nom), l.urgent ? signeUrgent() : null);
    if (meme) return h('td', { class: 'tresorerie-nom tresorerie-nom-repete', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } });
    return h('td', { class: 'tresorerie-nom', dataset: { libelle: TEXTES.colonnes.nom, role: 'nom' } },
      h('button', { type: 'button', class: 'tresorerie-lien tresorerie-nom-texte', title: l.nom, dataset: { role: 'lien-societe' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ societeCle: l.nom }); } }, l.nom), l.urgent ? signeUrgent() : null);
  }

  function celluleNumero(l, precedente) {
    const nomRepete = precedente && l.nom && cleNom(precedente.nom) === cleNom(l.nom);
    const parts = l.nb_parts > 1 ? h('small', { class: 'tresorerie-parts', dataset: { role: 'parts' } }, `${l.rang} sur ${l.nb_parts}`) : null;
    return h('td', { dataset: { libelle: TEXTES.colonnes.numero, role: 'numero' } },
      nomRepete && l.urgent ? signeUrgent() : null,
      l.numero ? h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-facture' }, onclick: (ev) => { ev.stopPropagation(); ouvrirModifier({ echeanceId: l.echeance_id }); } }, l.numero) : valeurManquante(bulleManquante(l, 'numero'), TEXTES.colonnes.numero), parts);
  }

  function celluleMontant(l) {
    if (l.montant === null) return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, valeurManquante(bulleManquante(l, 'montant'), TEXTES.colonnes.montant));
    return h('td', { class: 'tresorerie-montant', dataset: { libelle: TEXTES.colonnes.montant, role: 'montant' } }, montantCase(l.montant),
      l.a_confirmer ? h('small', { class: 'tresorerie-a-confirmer', dataset: { role: 'a-confirmer' } }, 'montant à confirmer ', iconeInfo(BULLES.montantAConfirmer, 'Montant à confirmer')) : null);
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
      mention ? h('small', { class: 'tresorerie-mention', dataset: { role: 'mention-etat' } }, mention) : null);
  }
  function cellulesImpression(l) {
    const mention = mentionEtat(l);
    return [
      h('td', { class: CLASSE_IMPRESSION_SEULEMENT, dataset: { libelle: TEXTES.colonnes.etat, role: 'etat-imprime' } }, h('span', { class: 'tresorerie-mot' }, MOT_ETAT[l.etat] ?? ''),
        mention ? h('small', { class: 'tresorerie-mention' }, mention) : null),
      h('td', { class: CLASSE_IMPRESSION_SEULEMENT, dataset: { libelle: TEXTES.colonnes.regleLe, role: 'regle-le-imprime' } }, l.regle_le ? dateCourte(l.regle_le) : ''),
    ];
  }

  function dessinerLigne(l, precedente) {
    return h('tr', { class: `tresorerie-ligne tresorerie-clic tresorerie-etat-${l.etat}${l.report ? ' tresorerie-report' : ''}`, onclick: () => ouvrirModifier({ echeanceId: l.echeance_id }), dataset: { echeance: l.echeance_id, etat: l.etat, report: String(l.report) } },
      celluleNom(l, precedente), celluleNumero(l, precedente),
      h('td', { dataset: { libelle: TEXTES.colonnes.date, role: 'date' } }, l.date_piece ? dateCourte(l.date_piece) : valeurManquante(bulleManquante(l, 'date'), TEXTES.colonnes.date)),
      celluleMontant(l), celluleEcheance(l), celluleEtat(l), ...cellulesImpression(l),
      h('td', { dataset: { libelle: TEXTES.colonnes.par, role: 'par' } }, l.moyen ? libelleMoyen(l.moyen) : valeurManquante(BULLES.moyen, TEXTES.colonnes.par)));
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
    element.querySelector('[data-role="recherche-colonne"]')?.focus({ preventScroll: true });   // le clavier est dans la fenêtre (Échap la referme)
    placerFenetre();
  }

  function dessinerTableau(lignes) {
    const { bouton, tri } = lireEtat();
    const base = lignesDeBase();
    const nbFiltres = filtresColonnes().length;
    const titre = TITRES_VUES[reponse.vue] ?? (bouton === 'delegation' ? TITRE_DELEGATION : null);
    const filtreActif = bouton !== 'tout' || nbFiltres > 0;
    const vide = lignes.length ? null : h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texteVide(filtreActif && !(reponse.vue === 'mois' && !reponse.lignes.length))));
    // La ligne du titre de la vue garde TOUJOURS sa place (16/12/2026) : vide sur « Tout », pour que rien ne bouge d'un filtre à l'autre. A14 : c'est aussi la ligne de compte (« 1 facture
    // affichée sur 4 · -100,00 € ») dès qu'un filtre de colonne cache des lignes du gros bouton choisi.
    const compte = nbFiltres ? h('span', { class: 'tresorerie-compte', dataset: { role: 'compte-lignes' } }, `${titre ? ' · ' : ''}${texteCompte(lignes.length, base.length, totalSigne(lignes))}`) : null;
    const titreVue = titre ? h('h2', { class: 'tresorerie-titre-vue', dataset: { role: 'titre-vue' } }, titre, compte)
      : h('div', { class: 'tresorerie-titre-vue tresorerie-titre-vue--vide', 'aria-hidden': compte ? null : 'true', dataset: { role: 'titre-vue-reserve' } }, compte ?? '\u00a0');
    if (vide && !filtreActif) return [titreVue, zoneFeuille(null, vide)];   // un mois sans aucune facture : pas de tableau
    // Un filtre qui vide la liste garde l'en-tête (et ses ▾) : on peut toujours retirer le filtre.
    const ecran = (id) => ({ id, largeur: LARGEURS[id], min: MINIMUMS[id], th: enteteColonne(DEF_COLONNE[id]) });
    const colonnes = [ecran('nom'), ecran('numero'), ecran('date'), ecran('montant'), ecran('echeance'), { ...ecran('etatRegle'), impression: 'jamais' },
      { id: 'etat', libelle: TEXTES.colonnes.etat, largeur: LARGEURS.etat, min: MINIMUMS.etat, impression: 'seulement' },
      { id: 'regleLe', libelle: TEXTES.colonnes.regleLe, largeur: LARGEURS.regleLe, min: MINIMUMS.regleLe, impression: 'seulement' }, ecran('par')];
    // Une fois triée, le nom de la société est écrit sur CHAQUE ligne (sinon on ne saurait plus à qui est la ligne).
    const rangees = lignes.map((l, i) => dessinerLigne(l, i > 0 && !tri ? lignes[i - 1] : null));
    // Numéros comme Excel : un FILTRE garde le numéro d'origine de chaque ligne (les numéros sautent, en bleu) ; un TRI renumérote de 1 à N. Vues « En retard » et « Sans date » : leur
    // propre numérotation.
    const { numeros, filtre } = numerosDeLignes(reponse.lignes, lignes, { trie: Boolean(tri) });
    const feuille = feuilleExcel({
      colonnes, lignes: rangees, classe: 'tableau tableau-tresorerie', classeCadre: 'zone-tableau tresorerie-zone', numeros, numerosFiltres: filtre, infoAuSurvol: true,
    });
    return [titreVue, zoneFeuille(feuille.element, vide)];
  }
  /**
   * La zone de la feuille (16/12/2026 : « la hauteur du tableau passe son temps à varier ») : TOUJOURS la même hauteur (calculée par `ajusterHauteur`), quel que soit le nombre de lignes ;
   * la feuille défile à l'intérieur ; « Rien ici » se centre dans la place vide. Les onglets et la barre d'état restent donc toujours au même endroit.
   */
  function zoneFeuille(cadre, vide) {
    const classes = ['tresorerie-feuille-zone', cadre ? '' : 'tresorerie-feuille-zone--sans-feuille', cadre && vide ? 'tresorerie-feuille-zone--vide' : ''].filter(Boolean).join(' ');
    return h('div', { class: classes, dataset: { role: 'zone-feuille' } }, cadre, vide);
  }

  // La barre d'état tout en bas de la fenêtre, comme Excel : « Retirées » et le nombre de lignes à gauche, les totaux de l'onglet à droite (« Délégation » reste cliquable : c'est un filtre).
  function dessinerBarreEtat(lignes) {
    return h('div', { class: 'tresorerie-barre-etat', dataset: { role: 'barre-etat' } },
      h('div', { class: 'tresorerie-barre-etat-gauche' }, dessinerLienRetirees(), h('span', { class: 'tresorerie-nb-lignes', dataset: { role: 'nb-lignes' } }, texteNbLignes(lignes.length, reponse.lignes.length))),
      dessinerPied(lignes));
  }

  // A14 : à l'écran, les totaux sont ceux des lignes AFFICHÉES (gros bouton et filtres de colonne compris ; même règle que le serveur, logique.js) ; à l'impression (inchangée), ceux de l'onglet
  // entier, avec la mention « Totaux de l'onglet entier » quand un filtre cache des lignes.
  function dessinerPied(lignes) {
    const { totaux } = reponse;
    const { bouton } = lireEtat();
    const filtre = (reponse.vue === 'mois' && bouton !== 'tout') || filtresColonnes().length > 0;
    const affiches = filtre ? totauxAffiches(lignes) : totaux;
    const titreOnglet = reponse.vue === 'mois' ? TEXTES.totauxOnglet : 'Totaux de la liste';
    const titreEcran = filtre ? TOTAUX_AFFICHES : titreOnglet;
    const imprime = (role, mot, valeur) => (filtre ? h('span', { class: 'tresorerie-total tresorerie-impression-seulement', dataset: { role: `${role}-imprime` } }, mot, h('strong', {}, eurosTotal(valeur))) : null);
    return h('div', { class: 'tresorerie-pied', dataset: { role: 'pied' } },
      h('span', { class: `tresorerie-pied-titre${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'pied-titre' } }, `${titreEcran} :`),
      filtre ? h('span', { class: 'tresorerie-pied-titre tresorerie-impression-seulement' }, `${titreOnglet} :`) : null,
      // À l'impression, quand un filtre cache des lignes : la feuille dit que les totaux sont ceux de TOUT l'onglet.
      reponse.vue === 'mois' && filtre ? h('span', { class: 'tresorerie-pied-entier', dataset: { role: 'pied-entier' } }, `${TEXTES_EXCEL.totauxEntier} :`) : null,
      h('span', { class: `tresorerie-total${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'total-a-payer' } }, `${TEXTES.totalPayer} : `, h('strong', {}, eurosTotal(affiches.a_payer))),
      imprime('total-a-payer', `${TEXTES.totalPayer} : `, totaux.a_payer),
      h('span', { class: `tresorerie-total${filtre ? ' tresorerie-ecran-seulement' : ''}`, dataset: { role: 'total-a-recevoir' } }, `${TEXTES.totalRecevoir} : `, h('strong', {}, eurosTotal(affiches.a_recevoir))),
      imprime('total-a-recevoir', `${TEXTES.totalRecevoir} : `, totaux.a_recevoir),
      h('button', { type: 'button', class: `tresorerie-total tresorerie-total-delegation${bouton === 'delegation' ? ' actif' : ''}${filtre ? ' tresorerie-ecran-seulement' : ''}`, 'aria-pressed': String(bouton === 'delegation'), dataset: { role: 'total-delegation' }, onclick: () => choisirBouton(bouton === 'delegation' ? 'tout' : 'delegation') },   // un second clic décoche
        motFixe(`${TITRE_DELEGATION} :`), ' ', h('strong', {}, eurosTotal(affiches.delegation))),
      imprime('total-delegation', `${TITRE_DELEGATION} : `, totaux.delegation));
  }

  function dessinerLienRetirees() {
    return h('span', { class: 'tresorerie-retirees-lien' }, h('button', { type: 'button', class: 'tresorerie-lien', dataset: { role: 'lien-retirees' }, onclick: () => ouvrirRetirees({ donnees, surFait: rechargerApresEcriture }) }, TEXTES_FENETRES.retirees));
  }

  function dessinerOnglets() {
    const { bouton } = lireEtat();
    const dansUneVue = Boolean(VUE_DU_BOUTON[bouton]);
    const bande = h('div', { class: 'tresorerie-onglets', role: 'tablist', 'aria-label': 'Mois', dataset: { role: 'onglets' } },
      reponse.onglets.map((o) => {
        const actif = !dansUneVue && !surPrevision() && o.mois === reponse.mois;
        return h('button', { type: 'button', role: 'tab', class: `tresorerie-onglet${actif ? ' actif' : ''}${o.mois === reponse.mois_courant ? ' courant' : ''}`, 'aria-selected': String(actif), dataset: { mois: o.mois }, onclick: () => choisirMois(o.mois) }, motFixe(libelleOnglet(o.mois)));
      }),
      h('button', { type: 'button', role: 'tab', class: `tresorerie-onglet tresorerie-onglet-prevision${surPrevision() ? ' actif' : ''}`, 'aria-selected': String(surPrevision()), dataset: { role: 'onglet-prevision' }, onclick: () => choisirPrevision() }, motFixe(TEXTES_PREVISION.onglet)));
    // Les flèches ‹ › font défiler les onglets, comme les flèches des onglets de feuilles d'Excel (la bande défile seule, jamais la page).
    const fleche = (sens, nom) => h('button', { type: 'button', class: 'tresorerie-onglets-fleche', 'aria-label': nom, title: nom, dataset: { role: `onglets-${sens > 0 ? 'droite' : 'gauche'}` },
      onclick: () => bande.scrollBy({ left: sens * Math.max(120, bande.clientWidth * 0.6), behavior: 'smooth' }) }, icone(sens > 0 ? 'chevron-right' : 'chevron-left', { taille: 14 }));
    bande.addEventListener('scroll', () => { defilementOnglets = bande.scrollLeft; }, { passive: true });   // retenu pour le dessin suivant (flèches, molette, onglet centré)
    return h('div', { class: 'tresorerie-onglets-barre', dataset: { role: 'onglets-barre' } }, fleche(-1, 'Onglets précédents'), fleche(1, 'Onglets suivants'), bande);
  }

  /** Le titre qui n'existe qu'à l'impression (caché à l'écran) : le mois affiché, ou la vue « tous les mois », ou la Prévision ; et le filtre quand il y en a un. */
  function titrePourImpression() {
    const jour = { aujourdhui: reponse.aujourdhui };
    if (surPrevision()) return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression('Solde à venir', jour));
    const { bouton } = lireEtat();
    const quoi = TITRES_VUES[reponse.vue] ?? libelleOnglet(reponse.mois);
    const filtres = [reponse.vue === 'mois' && bouton !== 'tout' ? BOUTONS.find((b) => b.id === bouton)?.libelle : null, ...filtresColonnes().map(textePastille)];
    return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression(quoi, { ...jour, filtres }));
  }

  // Le titre dit la VRAIE date de la dernière copie de nuit (lue avec le tableau, même transaction que la section « Sauvegarde ») ; « – ⓘ » si elle n'a pas pu être lue ; « jamais faite » seulement si aucune copie n'a été tentée.
  function dessinerCopie() {
    const c = reponse?.copie;
    const p = entete.querySelector('[data-role="copie"]');
    if (!p) return;
    if (c === null || c === undefined) { p.replaceChildren('Copie de secours : ', valeurManquante(TEXTES_EXCEL.copieIllisible, 'Copie de secours')); return; }
    if (c.derniere) { p.replaceChildren(texteCopie(c.derniere.jour)); return; }
    if (c.nb_copies > 0) { p.replaceChildren(TEXTES_EXCEL.copieAucuneReussie, ' ', iconeInfo(TEXTES_EXCEL.copieAucuneReussieInfo, TEXTES_EXCEL.copieAucuneReussie)); return; }
    p.replaceChildren(texteCopie(null), ' ', iconeInfo(TEXTES.copieInfo, TEXTES.copie));
  }
  /** `defileGarde` : le défilement du cadre à reprendre (second dessin de `verifierPastilles`, dont le cadre neuf est revenu au coin). */
  function dessiner(defileGarde = null) {
    if (!vivant || !reponse) return;
    dessinerCopie();
    if (surPrevision()) { remplir(corps, titrePourImpression(), prevision.element, h('div', { class: 'tresorerie-fenetre tresorerie-fenetre--onglets feuille-excel-fenetre' }, dessinerOnglets())); centrerOnglet(); return; }   // l'onglet PRÉVISION remplace le tableau, ses boutons et ses totaux
    const lignes = lignesVisibles();
    // Le cadre est redessiné à chaque geste (filtre, liste « PAR ») : il garde l'endroit où il était défilé tant que le même onglet est affiché (un autre mois ou une autre vue repart du coin).
    const ancien = corps.querySelector('.feuille-excel-cadre');
    const cle = `${reponse.vue}|${reponse.mois}`;
    const defile = defileGarde ?? (ancien && cleDefilement === cle ? { gauche: ancien.scrollLeft, haut: ancien.scrollTop } : null);
    cleDefilement = cle;
    // Version A « Excel intégré » : une seule fenêtre (barre « Filtrer », feuille, onglets, barre d'état) ; au-dessus, les doublons possibles, la légende et le titre de la vue.
    const [titreVue, zone] = dessinerTableau(lignes);
    const fenetre = h('div', { class: 'tresorerie-fenetre feuille-excel-fenetre', dataset: { role: 'fenetre' } }, dessinerFiltres(), titreVue, zone, dessinerOnglets(), dessinerBarreEtat(lignes));
    remplir(corps, titrePourImpression(), dessinerBandeauDoublons(), dessinerLegende(), dessinerRetardImpression(), fenetre);
    if (verifierPastilles(defile)) return;   // les pastilles ne tenaient plus sur la ligne : redessiné, regroupées
    const cadre = corps.querySelector('.feuille-excel-cadre');
    ajusterHauteur();
    if (cadre && defile) { cadre.scrollLeft = defile.gauche; cadre.scrollTop = defile.haut; cadre.classList.toggle('feuille-excel-cadre--defile', cadre.scrollLeft > 0); }
    placerFenetre();
    centrerOnglet();
  }
  /**
   * Les pastilles tiennent-elles au bout de la rangée des gros boutons ? Si elles passent à la ligne (la barre grandirait et la feuille bougerait), elles se regroupent en « N filtres ▾ ».
   * Quand il n'y a plus de filtre, on repart des pastilles. Rend vrai si l'écran a été redessiné.
   */
  function verifierPastilles(defile = null) {
    if (!filtresColonnes().length) { pastillesRegroupees = false; listeFiltresOuverte = false; return false; }
    if (pastillesRegroupees) return false;
    const pastilles = corps.querySelector('.tresorerie-barre-filtrer > [data-role="pastilles"]');
    if (!pastilles) return false;
    const zone = pastilles.getBoundingClientRect();
    const deborde = [...pastilles.children].some((x) => { const b = x.getBoundingClientRect(); return b.left < zone.left - 0.5 || b.right > zone.right + 0.5; });
    if (!deborde) return false;
    pastillesRegroupees = true;
    dessiner(defile);
    return true;
  }
  /**
   * La hauteur du cadre de la feuille est calculée pour que TOUTE la fenêtre tienne à l'écran (page en haut) : la barre « Filtrer », la feuille, les onglets et la barre d'état restent visibles
   * sans faire défiler la page (c'est la feuille qui défile). Au-dessous d'une hauteur minimale (fenêtre du navigateur très basse), la page défile un peu, comme avant.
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
  /** Ferme la fenêtre ▾ ouverte (OK, tri, Échap, clic ailleurs, autre onglet, autre bouton, nouvelle lecture) : elle ne se rouvre jamais toute seule quand l'écran se redessine. */
  function fermerFenetre() {
    if (!fenetreColonne) { dessiner(); return; }
    fenetreColonne = null;
    dessiner();
  }
  /** Un clic hors de la fenêtre ▾ (et hors des boutons ▾, qui s'en occupent eux-mêmes) la referme ; pareil pour la liste « N filtres ▾ ». */
  // Un geste commencé DANS la fenêtre (sélection d'un texte tirée jusqu'au dehors, par exemple) ne la referme pas : on retient où le pointeur s'est posé.
  let cibleAppui = null;
  const noterAppui = (e) => { cibleAppui = e.target; };
  function clicAilleurs(e) {
    const depart = cibleAppui;
    cibleAppui = null;
    if (depart instanceof Node && depart !== e.target && (fenetreColonne?.element.contains(depart) || depart.closest?.('[data-role="liste-filtres"]'))) return;
    if (!(e.target instanceof Node)) return;
    if (fenetreColonne && !fenetreColonne.element.contains(e.target) && !e.target.closest?.('.feuille-excel-filtre')) { fenetreColonne = null; dessiner(); }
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
    if (id) corps.querySelector(`th[data-colonne="${id}"] .feuille-excel-filtre`)?.focus();
  }
  /** La fenêtre ▾ flotte sous son titre (position fixe : jamais coupée par le cadre qui défile) ; replacée à chaque dessin et quand la page ou le cadre défile. */
  function placerFenetre() {
    if (!fenetreColonne) return;
    placerSousTitre(fenetreColonne.element, fenetreColonne.element.closest('th'));
  }
  function centrerOnglet() {
    const actif = corps.querySelector('.tresorerie-onglet.actif');
    const bande = corps.querySelector('.tresorerie-onglets');
    if (!bande) return;
    // L'onglet courant est visible à l'ouverture (la bande défile seule, jamais la page). Dans une vue (« En retard », « À payer »…) aucun onglet n'est choisi : la bande neuve garde
    // l'endroit où était l'ancienne, sinon elle revenait au début et tous les onglets se décalaient (boutons fixes, F1) dès que la bande déborde.
    bande.scrollLeft = actif ? Math.max(0, actif.offsetLeft - (bande.clientWidth - actif.offsetWidth) / 2) : defilementOnglets;
    defilementOnglets = bande.scrollLeft;
  }

  // ————— Les fenêtres : une écriture réussie relit le tableau en entier (les totaux, les onglets et les étiquettes sont recalculés par le serveur) —————
  const rechargerApresEcriture = () => { if (!vivant) return; lire().then(() => lireDoublons()); if (surPrevision()) prevision.charger(); };
  const ouvrirModifier = ({ echeanceId = null, societeCle = null }) => ouvrirFenetreModifier({ donnees, echeanceId, societeCle, surFait: rechargerApresEcriture });
  const ouvrirAjouter = () => ouvrirFenetreAjouter({ donnees, surFait: rechargerApresEcriture });

  // ————— Les gestes —————
  function choisirBouton(id) {
    fenetreColonne = null;
    poserEtat({ bouton: id });
    if (vueDe(id) !== reponse.vue) lire(); else dessiner();
  }
  function choisirMois(mois) {
    fenetreColonne = null;
    poserEtat({ mois, bouton: 'tout', onglet: null });   // un onglet de mois revient à « Tout » de ce mois
    lire();
  }
  function choisirPrevision() {
    fenetreColonne = null;
    poserEtat({ onglet: 'prevision' });
    dessiner();
    prevision.charger();
  }

  // ————— La lecture —————
  async function lire(reprise = false) {
    const n = ++numero;
    const { mois, bouton } = lireEtat();
    if (!reponse) remplir(corps, zoneChargement(TEXTES.chargement));
    try {
      const rep = await donnees.lireTableau({ mois, vue: vueDe(bouton) });
      if (!vivant || n !== numero) return;
      reponse = rep;
      fenetreColonne = null;   // de nouvelles données : la fenêtre ▾ ne reste pas ouverte
      poserEtat({ mois: rep.mois });
    } catch (e) {
      if (!vivant || n !== numero) return;
      const m = messageErreur(e);
      if (m.code === 'demande_invalide' && !reprise) { poserEtat({ mois: null, bouton: 'tout' }); return lire(true); }   // un mois mémorisé dont l'onglet a disparu ne boucle pas : on repart du mois courant, une seule fois
      if (m.acces) { reponse = null; dessinerAcces(corps, 'reconnexion', demarrer); return; }   // jeton périmé ou accès refusé sans code à nous : l'écran d'accès, pas un message qui boucle
      reponse = null;
      remplir(corps, zoneErreur(m.texte, m.reessayer ? () => { reponse = null; demarrer(false); } : null, TEXTES.reessayer, m.code));
      return;
    }
    dessiner();
  }

  // « Modifier une facture » et « + Facture » lisent la base dès le clic : ils restent inactifs tant que l'accès n'est pas vérifié (un clic pendant le chargement donnait « Impossible de lire
  // les factures », constaté le 16/12/2026 sur un tableau vide, où l'en-tête s'affiche avant la connexion).
  function activerSaisie(oui) {
    for (const role of ['modifier-facture', 'ajouter-facture']) {
      const b = entete.querySelector(`[data-role="${role}"]`);
      if (!b) continue;
      b.disabled = !oui;
      if (oui) b.removeAttribute('title'); else b.title = TEXTE_ATTENTE_BASE;   // le survol dit pourquoi le bouton est grisé
    }
  }
  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(corps, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    activerSaisie(etat === 'connecte');
    if (etat !== 'connecte') { dessinerAcces(corps, etat, demarrer); return; }
    await lire();
    lireDoublons();   // T2 : après le tableau, sans le retarder
    if (vivant && reponse && surPrevision()) prevision.charger();   // on revient d'un autre écran avec l'onglet PRÉVISION ouvert : sa lecture part ici
  }

  // Fenêtre du navigateur agrandie ou réduite : les pastilles regroupées retentent de tenir sur la ligne (et inversement).
  function surRedimension() {
    if (!reponse || surPrevision() || !filtresColonnes().length) return;
    pastillesRegroupees = false;
    dessiner();
  }

  demarrer(false);
  const arreterImpression = surveillerImpression();   // Ctrl+P / menu du navigateur : même mise en page que le bouton « Imprimer »
  // La liste « PAR » ouverte suit son titre quand la page ou le cadre de la feuille défile (capture : le défilement d'un cadre ne remonte pas jusqu'au document).
  window.addEventListener('scroll', placerFenetre, true);
  window.addEventListener('resize', placerFenetre);
  window.addEventListener('resize', ajusterHauteur);
  window.addEventListener('resize', surRedimension);
  document.addEventListener('pointerdown', noterAppui, true);
  document.addEventListener('click', clicAilleurs, true);   // au « click » (et non au pointerdown) : le bouton cliqué reçoit quand même son clic après le redessin
  document.addEventListener('keydown', echapListe, true);
  // La barre du titre peut changer de hauteur après le premier dessin (polices chargées, boutons qui passent à la ligne) : la hauteur du cadre est recalculée.
  const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(() => ajusterHauteur()) : null;
  observateur?.observe(entete);
  document.fonts?.ready?.then(() => { if (vivant) ajusterHauteur(); });
  return () => { vivant = false; observateur?.disconnect(); prevision.arreter(); arreterImpression(); window.removeEventListener('scroll', placerFenetre, true); window.removeEventListener('resize', placerFenetre); window.removeEventListener('resize', ajusterHauteur); window.removeEventListener('resize', surRedimension); document.removeEventListener('click', clicAilleurs, true); document.removeEventListener('pointerdown', noterAppui, true); document.removeEventListener('keydown', echapListe, true); };
}

/** Adresse de l'écran (pour les liens de retour). */
export const lienTableau = () => lien('tresorerie/tableau');
