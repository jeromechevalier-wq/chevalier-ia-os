// Écran « Trésorerie » : le tableau par mois, en LECTURE SEULE (PR 3). Tout est calculé par le serveur (functions/src/base/tresorerie-onglets.js) : l'écran ne fait aucune somme, aucun
// report, aucune étiquette de retard ; il choisit des classes à partir de `etat`, `etiquette` et `report`, et filtre par appartenance (`boutons` de chaque ligne), jamais par une règle à lui.
// On ne tape jamais dans le tableau : les écritures se font dans les fenêtres « Modifier une facture » et « + Facture » (fenetres.js, PR 4), qui appellent les portes du serveur ; le tableau
// est ensuite relu en entier. « Excel » (export-excel.js) et « Imprimer » (feuille de style d'impression de css/tresorerie.css) ne changent aucune donnée. L'onglet « PRÉVISION » (PR 6) est un onglet comme les mois : il montre
// la zone de ecran-prevision.js à la place du tableau.
// Look « façon Excel » (16/12/2026, dessins validés par Jérôme, version A « Excel intégré ») : la barre « Filtrer » (les 8 boutons devenus plats et compacts), la feuille, les onglets des mois et
// la barre d'état (Retirées, nombre de lignes, totaux) forment UNE fenêtre claire comme Excel ; les boutons d'action restent au-dessus. Le bandeau rouge des retards disparaît : l'information est
// écrite en rouge sur le bouton « ⚠ En retard ». Numéros de ligne comme Excel (filtre : les numéros d'origine sautent, en bleu ; vues « En retard » et « Sans date » : leur propre numérotation),
// colonne figée visible, « ÉTAT » et « RÉGLÉ LE » réunis à l'écran (deux colonnes à l'impression), « – » seul (ⓘ au survol), légende des couleurs, colonne « RÉGLÉ PAR ».
import { h, icone, iconeInfo, remplir, vider, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { listeACases } from '../../os/liste-a-cases.js';
import { CLASSE_ECRAN_SEULEMENT, CLASSE_IMPRESSION_SEULEMENT, feuilleExcel, numerosDeLignes, placerSousTitre, titreFiltrable } from '../../os/feuille-excel.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import {
  BOUTONS, BOUTONS_FAMILLES, BOUTONS_VUES, BULLES, LEGENDE, MOT_ETAT, MOYENS, TEXTES, TITRES_VUES, TITRE_DELEGATION, bulleManquante, cleNom, dateCourte, etatEtReglement,
  etiquetteEcheance, eurosTotal, libelleMoyen, libelleOnglet, mentionEtat, messageErreur, montantCase, texteNbLignes, texteRetardImpression, texteVide,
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
const moyenDe = (l) => l.moyen ?? 'non_renseigne';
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
export function rendreTableau(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie', dataset: { module: 'tresorerie', ecran: 'tableau' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let reponse = null;
  let fenetreMoyen = null;
  let cleDefilement = null;   // l'onglet (vue et mois) dont le cadre garde son défilement d'un dessin à l'autre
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
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { role: 'modifier-facture' }, onclick: () => ouvrirModifier({}) }, icone('pencil', { taille: 16 }), TEXTES_FENETRES.titreModifier),
      h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { role: 'ajouter-facture' }, onclick: () => ouvrirAjouter() }, '+ Facture')));
  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  page.append(entete, corps);

  // ————— Ce qui s'affiche —————
  function lignesVisibles() {
    const { bouton, moyens } = lireEtat();
    let lignes = reponse.lignes;
    if (reponse.vue === 'mois' && bouton !== 'tout') lignes = lignes.filter((l) => l.boutons.includes(bouton)); // appartenance rendue par le serveur
    if (moyens.length) lignes = lignes.filter((l) => moyens.includes(moyenDe(l)));
    return lignes;
  }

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
      dessinerPastilleMoyen());
  }

  function dessinerPastilleMoyen() {
    const { moyens } = lireEtat();
    if (!moyens.length) return null;
    const mots = moyens.map(libelleMoyen).join(', ');
    return h('div', { class: 'tresorerie-pastilles', dataset: { role: 'pastilles' } },
      // L'étiquette n'ajoute JAMAIS de ligne à la barre (16/12/2026) : trop longue, elle se coupe avec « … » ; le texte complet est dans la bulle de survol.
      h('button', { type: 'button', class: 'tresorerie-pastille-filtre', title: `${TEXTES.filtreMoyen} : ${mots}`, 'aria-label': `${TEXTES.retirerFiltre} : ${TEXTES.filtreMoyen} ${mots}`, dataset: { role: 'pastille-par' }, onclick: () => { poserEtat({ moyens: [] }); dessiner(); } },
        h('span', { class: 'tresorerie-pastille-texte' }, `${TEXTES.filtreMoyen} : ${mots}`), icone('x', { taille: 12 })));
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

  // L'en-tête « RÉGLÉ PAR » : le bouton carré ▾ des colonnes filtrables (feuille commune) ; entonnoir et en-tête teinté quand le filtre est actif.
  function enteteMoyen() {
    const { moyens } = lireEtat();
    const th = titreFiltrable({
      id: 'par', libelle: TEXTES.colonnes.par, actif: moyens.length > 0, ouvert: fenetreMoyen !== null, libelleAria: 'Filtrer par moyen de paiement (réglé par)', role: 'entonnoir',
      classe: 'tresorerie-th-par', surClic: () => basculerFenetreMoyen(), enPlus: fenetreMoyen,
    });
    th.querySelector('[data-role="entonnoir"]').classList.add('tresorerie-entonnoir');
    if (moyens.length) th.querySelector('[data-role="entonnoir"]').classList.add('actif');
    return th;
  }

  function basculerFenetreMoyen() {
    if (fenetreMoyen) { fenetreMoyen = null; dessiner(); return; }
    const liste = listeACases({
      libelle: 'Moyen de paiement', cle: 'moyen', options: MOYENS.map((m) => ({ valeur: m.valeur, libelle: m.libelle })), choisis: lireEtat().moyens,
      // 16/12/2026 (« tout le temps en haut ça affiche la combo, sans raison ») : la liste se referme dès qu'une valeur est cochée ; seule l'étiquette « Réglé par : VIR ✕ » reste.
      libelleTout: 'Tous', surChange: (valeurs) => { poserEtat({ moyens: valeurs }); fenetreMoyen = null; dessiner(); },
    });
    fenetreMoyen = h('div', { class: 'tresorerie-fenetre-moyen', dataset: { role: 'fenetre-moyen' } }, liste.element);
    dessiner();
    fenetreMoyen.querySelector('.liste-a-cases-bouton')?.click();
    fenetreMoyen.querySelector('input[type="checkbox"]')?.focus();   // le clavier est dans la liste (Échap la referme)
    placerFenetreMoyen();   // la liste a grandi en s'ouvrant : elle reste entière dans la fenêtre
  }

  function dessinerTableau(lignes) {
    const { bouton, moyens } = lireEtat();
    const titre = TITRES_VUES[reponse.vue] ?? (bouton === 'delegation' ? TITRE_DELEGATION : null);
    const filtreActif = bouton !== 'tout' || moyens.length > 0;
    const vide = lignes.length ? null : h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texteVide(filtreActif)));
    // La ligne du titre de la vue garde TOUJOURS sa place (16/12/2026) : vide sur « Tout », pour que rien ne bouge d'un filtre à l'autre.
    const titreVue = titre ? h('h2', { class: 'tresorerie-titre-vue', dataset: { role: 'titre-vue' } }, titre)
      : h('div', { class: 'tresorerie-titre-vue tresorerie-titre-vue--vide', 'aria-hidden': 'true', dataset: { role: 'titre-vue-reserve' } }, '\u00a0');
    if (vide && !filtreActif) return [titreVue, zoneFeuille(null, vide)];   // un mois sans aucune facture : pas de tableau
    // Un filtre qui vide la liste garde l'en-tête (et son entonnoir PAR) : on peut toujours retirer le filtre.
    const colonnes = [['nom', TEXTES.colonnes.nom], ['numero', TEXTES.colonnes.numero], ['date', TEXTES.colonnes.date], ['montant', TEXTES.colonnes.montant], ['echeance', TEXTES.colonnes.echeance],
      ['etatRegle', TEXTES.colonnes.etat, 'jamais'], ['etat', TEXTES.colonnes.etat, 'seulement'], ['regleLe', TEXTES.colonnes.regleLe, 'seulement']]
      .map(([id, libelle, impression]) => ({ id, libelle, largeur: LARGEURS[id], min: MINIMUMS[id], impression }));
    const rangees = lignes.map((l, i) => dessinerLigne(l, i > 0 ? lignes[i - 1] : null));
    // Numéros comme Excel : chaque ligne garde son numéro d'origine dans la liste lue (onglet du mois, ou vue « En retard » / « Sans date » numérotée pour elle-même) ; un filtre fait sauter les
    // numéros (en bleu). Aucun tri par colonne aujourd'hui (le jour où il arrive : `trie: true` renumérote de 1 à N, comme Excel).
    const { numeros, filtre } = numerosDeLignes(reponse.lignes, lignes);
    const feuille = feuilleExcel({
      colonnes: [...colonnes, { id: 'par', largeur: LARGEURS.par, min: MINIMUMS.par, th: enteteMoyen() }], lignes: rangees, classe: 'tableau tableau-tresorerie', classeCadre: 'zone-tableau tresorerie-zone',
      numeros, numerosFiltres: filtre, infoAuSurvol: true,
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
      dessinerPied());
  }

  function dessinerPied() {
    const { totaux } = reponse;
    const { bouton } = lireEtat();
    return h('div', { class: 'tresorerie-pied', dataset: { role: 'pied' } },
      h('span', { class: 'tresorerie-pied-titre' }, `${reponse.vue === 'mois' ? TEXTES.totauxOnglet : 'Totaux de la liste'} :`),
      // À l'impression, quand un filtre cache des lignes : la feuille dit que les totaux sont ceux de TOUT l'onglet (le filtre ne les change pas).
      reponse.vue === 'mois' && (bouton !== 'tout' || lireEtat().moyens.length) ? h('span', { class: 'tresorerie-pied-entier', dataset: { role: 'pied-entier' } }, `${TEXTES_EXCEL.totauxEntier} :`) : null,
      h('span', { class: 'tresorerie-total', dataset: { role: 'total-a-payer' } }, `${TEXTES.totalPayer} : `, h('strong', {}, eurosTotal(totaux.a_payer))),
      h('span', { class: 'tresorerie-total', dataset: { role: 'total-a-recevoir' } }, `${TEXTES.totalRecevoir} : `, h('strong', {}, eurosTotal(totaux.a_recevoir))),
      h('button', { type: 'button', class: `tresorerie-total tresorerie-total-delegation${bouton === 'delegation' ? ' actif' : ''}`, 'aria-pressed': String(bouton === 'delegation'), dataset: { role: 'total-delegation' }, onclick: () => choisirBouton(bouton === 'delegation' ? 'tout' : 'delegation') },   // un second clic décoche
        motFixe(`${TITRE_DELEGATION} :`), ' ', h('strong', {}, eurosTotal(totaux.delegation))));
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
    return h('div', { class: 'tresorerie-onglets-barre', dataset: { role: 'onglets-barre' } }, fleche(-1, 'Onglets précédents'), fleche(1, 'Onglets suivants'), bande);
  }

  /** Le titre qui n'existe qu'à l'impression (caché à l'écran) : le mois affiché, ou la vue « tous les mois », ou la Prévision ; et le filtre quand il y en a un. */
  function titrePourImpression() {
    const jour = { aujourdhui: reponse.aujourdhui };
    if (surPrevision()) return h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression('Prévision', jour));
    const { bouton, moyens } = lireEtat();
    const quoi = TITRES_VUES[reponse.vue] ?? libelleOnglet(reponse.mois);
    const filtres = [reponse.vue === 'mois' && bouton !== 'tout' ? BOUTONS.find((b) => b.id === bouton)?.libelle : null, moyens.length ? `${TEXTES.filtreMoyen} : ${moyens.map(libelleMoyen).join(', ')}` : null];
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
  function dessiner() {
    if (!vivant || !reponse) return;
    dessinerCopie();
    if (surPrevision()) { remplir(corps, titrePourImpression(), prevision.element, h('div', { class: 'tresorerie-fenetre tresorerie-fenetre--onglets feuille-excel-fenetre' }, dessinerOnglets())); centrerOnglet(); return; }   // l'onglet PRÉVISION remplace le tableau, ses boutons et ses totaux
    const lignes = lignesVisibles();
    // Le cadre est redessiné à chaque geste (filtre, liste « PAR ») : il garde l'endroit où il était défilé tant que le même onglet est affiché (un autre mois ou une autre vue repart du coin).
    const ancien = corps.querySelector('.feuille-excel-cadre');
    const cle = `${reponse.vue}|${reponse.mois}`;
    const defile = ancien && cleDefilement === cle ? { gauche: ancien.scrollLeft, haut: ancien.scrollTop } : null;
    cleDefilement = cle;
    // Version A « Excel intégré » : une seule fenêtre (barre « Filtrer », feuille, onglets, barre d'état) ; au-dessus, les doublons possibles, la légende et le titre de la vue.
    const [titreVue, zone] = dessinerTableau(lignes);
    const fenetre = h('div', { class: 'tresorerie-fenetre feuille-excel-fenetre', dataset: { role: 'fenetre' } }, dessinerFiltres(), titreVue, zone, dessinerOnglets(), dessinerBarreEtat(lignes));
    remplir(corps, titrePourImpression(), dessinerBandeauDoublons(), dessinerLegende(), dessinerRetardImpression(), fenetre);
    const cadre = corps.querySelector('.feuille-excel-cadre');
    ajusterHauteur();
    if (cadre && defile) { cadre.scrollLeft = defile.gauche; cadre.scrollTop = defile.haut; cadre.classList.toggle('feuille-excel-cadre--defile', cadre.scrollLeft > 0); }
    placerFenetreMoyen();
    centrerOnglet();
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
  /** Ferme la liste « PAR » (Échap, clic ailleurs, autre onglet, autre bouton, nouvelle lecture) : elle ne se rouvre jamais toute seule quand l'écran se redessine. */
  function fermerFenetreMoyen() {
    if (!fenetreMoyen) return;
    fenetreMoyen = null;
    dessiner();
  }
  /** Un clic hors de la liste « PAR » et hors de son bouton ▾ la referme. */
  function clicAilleurs(e) {
    if (!fenetreMoyen || !(e.target instanceof Node)) return;
    if (fenetreMoyen.contains(e.target) || e.target.closest?.('[data-role="entonnoir"]')) return;
    fermerFenetreMoyen();
  }
  /** Échap referme TOUTE la liste « PAR », où que soit le focus (écouté à la capture : la liste à cases arrête Échap pour elle seule). */
  function echapListe(e) {
    if (e.key !== 'Escape' || !fenetreMoyen) return;
    e.stopPropagation();
    fermerFenetreMoyen();
    corps.querySelector('[data-role="entonnoir"]')?.focus();
  }
  /** La liste « PAR » flotte sous son titre (position fixe : jamais coupée par le cadre qui défile) ; replacée à chaque dessin et quand la page ou le cadre défile. */
  function placerFenetreMoyen() {
    if (!fenetreMoyen) return;
    placerSousTitre(fenetreMoyen, fenetreMoyen.closest('th') ?? corps.querySelector('[data-role="entonnoir"]'));
  }
  function centrerOnglet() {
    const actif = corps.querySelector('.tresorerie-onglet.actif');
    const bande = corps.querySelector('.tresorerie-onglets');
    if (actif && bande) bande.scrollLeft = Math.max(0, actif.offsetLeft - (bande.clientWidth - actif.offsetWidth) / 2);   // l'onglet courant est visible à l'ouverture (la bande défile seule, jamais la page)
  }

  // ————— Les fenêtres : une écriture réussie relit le tableau en entier (les totaux, les onglets et les étiquettes sont recalculés par le serveur) —————
  const rechargerApresEcriture = () => { if (!vivant) return; lire().then(() => lireDoublons()); if (surPrevision()) prevision.charger(); };
  const ouvrirModifier = ({ echeanceId = null, societeCle = null }) => ouvrirFenetreModifier({ donnees, echeanceId, societeCle, surFait: rechargerApresEcriture });
  const ouvrirAjouter = () => ouvrirFenetreAjouter({ donnees, surFait: rechargerApresEcriture });

  // ————— Les gestes —————
  function choisirBouton(id) {
    fenetreMoyen = null;
    poserEtat({ bouton: id });
    if (vueDe(id) !== reponse.vue) lire(); else dessiner();
  }
  function choisirMois(mois) {
    fenetreMoyen = null;
    poserEtat({ mois, bouton: 'tout', onglet: null });   // un onglet de mois revient à « Tout » de ce mois
    lire();
  }
  function choisirPrevision() {
    fenetreMoyen = null;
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
      fenetreMoyen = null;   // de nouvelles données : la liste « PAR » ne reste pas ouverte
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

  async function demarrer(forcer = false) {
    const n = ++numero;
    remplir(corps, zoneChargement(TEXTES.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (etat !== 'connecte') { dessinerAcces(corps, etat, demarrer); return; }
    await lire();
    lireDoublons();   // T2 : après le tableau, sans le retarder
    if (vivant && reponse && surPrevision()) prevision.charger();   // on revient d'un autre écran avec l'onglet PRÉVISION ouvert : sa lecture part ici
  }

  demarrer(false);
  const arreterImpression = surveillerImpression();   // Ctrl+P / menu du navigateur : même mise en page que le bouton « Imprimer »
  // La liste « PAR » ouverte suit son titre quand la page ou le cadre de la feuille défile (capture : le défilement d'un cadre ne remonte pas jusqu'au document).
  window.addEventListener('scroll', placerFenetreMoyen, true);
  window.addEventListener('resize', placerFenetreMoyen);
  window.addEventListener('resize', ajusterHauteur);
  document.addEventListener('pointerdown', clicAilleurs, true);
  document.addEventListener('keydown', echapListe, true);
  // La barre du titre peut changer de hauteur après le premier dessin (polices chargées, boutons qui passent à la ligne) : la hauteur du cadre est recalculée.
  const observateur = typeof ResizeObserver === 'function' ? new ResizeObserver(() => ajusterHauteur()) : null;
  observateur?.observe(entete);
  document.fonts?.ready?.then(() => { if (vivant) ajusterHauteur(); });
  return () => { vivant = false; observateur?.disconnect(); prevision.arreter(); arreterImpression(); window.removeEventListener('scroll', placerFenetreMoyen, true); window.removeEventListener('resize', placerFenetreMoyen); window.removeEventListener('resize', ajusterHauteur); document.removeEventListener('pointerdown', clicAilleurs, true); document.removeEventListener('keydown', echapListe, true); };
}

/** Adresse de l'écran (pour les liens de retour). */
export const lienTableau = () => lien('tresorerie/tableau');
