// Tableau de bord des achats « une page » (décisions du 23/12/2026, dessin « maquette de Fable ») : il REMPLACE l'ancien tableau de bord à six onglets.
// Une page, sans onglets ni filtre : cinq cases, chacune écrit sa période en toutes lettres. Chaque case se creuse au clic (chiffre → détail en barres → l'écran existant,
// déjà filtré), avec un chemin pour remonter. LECTURE SEULE. Graphiques : ECharts (achatscommun/graphique.js), des barres partout ; aucun rouge.
// Adresses : tableauachats/tableau (la page) et tableauachats/tableau/detail/<case> (le détail d'une case).
// Un chiffre qui ne se calcule pas aujourd'hui est dit « bientôt » ou « – » avec sa raison : jamais inventé (le taux des comptes, par exemple).
import { h, icone, remplir, vider, iconeInfo, valeurManquante } from '../../os/ui.js';
import { lien, adresseAvecRequete } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { enteteListe } from '../crm/barre-liste.js';
import { TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { MOTS_COUT_HAUSSES } from '../achatscommun/cout-hausses-mots.js';
import { formater } from './formats.js';
import { aujourdhui as aujourdhuiParis } from './filtrage.js';
import { lireCouleurs, graphique } from './composants.js';
import { cleBaseTableau } from './donnees.js';
import { carteAcces, chargement, blocErreur } from './ecran.js';
import { lireTableauDeBord } from './une-page-donnees.js';
import {
  CASES, ROUTE_TABLEAU, routeDetail, SEUIL_BUDGET, MOIS_ABREGES, calculerAControler, calculerAchats, calculerBudgets, calculerRangement, calculerHausses,
  nomMois, jourEnClair, finDeMois, adresseFactures, adresseChantier, adressePrixEnHausse,
} from './une-page-logique.js';
import { palette, optionBarres, optionMois, hauteurBarres, HAUTEUR_RANGEE, HAUTEUR_RANGEE_CASE } from './une-page-graphiques.js';

export const TITRE = 'Tableau de bord des achats';
export const EXPLICATION = 'Ce qui attend, tes achats, le coût des hausses et tes budgets. Clique une case pour voir le détail, puis les factures.';
export const TEXTE_ERREUR = 'Les chiffres n’ont pas pu être lus. Réessaie dans un instant.';
export const ROUTE_NEGOCIATIONS = 'achatsfournisseurs/liste/negociations';
const AIDE = 'Le tableau de bord de tes achats, lu dans la base.';
/** Les chiffres lus sont gardés ce temps-là : creuser une case puis remonter ne relit pas la base (« Actualiser » relit toujours). */
export const DUREE_MEMOIRE_MS = 60000;
let memoire = null; // { cle, donnees, quand }
/** Arrêt du module (déconnexion, changement d'espace) : rien n'est gardé. */
export function oublierTableauDeBord() { memoire = null; }

const euros = (n) => formater(n, 'euros0');
const entier = (n) => formater(n, 'entier');
const s = (n, un, plusieurs) => (n === 1 ? un : plusieurs);
const jours = (n) => `${entier(n)} ${s(n, 'jour', 'jours')}`;
const ins = (texte) => String(texte).replace(/ /g, '\u00a0');

function ajouterFeuille() {
  for (const [nom, marque] of [['tableauachats', 'tableauachats'], ['tableauachats-une-page', 'tableauachatsUnePage']]) {
    if (document.querySelector(`link[data-${nom}]`)) continue;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset[marque] = '1';
    document.head.append(l);
  }
}

const pastille = (texte, sorte = '') => h('span', { class: `tdb-pastille${sorte ? ` tdb-pastille-${sorte}` : ''}` }, ins(texte));
const href = (adresse) => adresseAvecRequete(adresse.chemin, adresse.requete);

/** Les couleurs du thème et la police de la page (un graphique en canvas ne l'hérite pas). */
const couleursPage = () => ({ ...lireCouleurs(), police: getComputedStyle(document.body).fontFamily });

/**
 * Monte la page (ou le détail d'une case) dans `conteneur` et rend la fonction d'arrêt. `caseId` : null = la page ; l'identifiant d'une case = son détail.
 * `lire`, `verifier`, `aujourdhui` et `chargerEcharts` se remplacent dans les tests.
 */
export function rendreTableauDeBord(conteneur, { caseId = null, lire = lireTableauDeBord, verifier = verifierAcces, aujourdhui = aujourdhuiParis, chargerEcharts } = {}) {
  ajouterFeuille();
  const page = h('div', { class: 'page page-tableauachats page-tdb', dataset: { module: 'achats', role: 'tableau-de-bord', case: caseId ?? '' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let donnees = null;
  let occupe = false;
  const graphiques = [];
  const liberer = () => { for (const g of graphiques.splice(0)) g.dispose(); };
  const dessiner = (option, hauteur, titre) => graphique(graphiques, option, hauteur, titre, chargerEcharts ? { charger: chargerEcharts } : {});

  const boutonActualiser = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'actualiser' }, occupe: false, onclick: () => { void charger(true); } }, icone('refresh-cw', { taille: 16 }), 'Actualiser');
  const entete = enteteListe({ titre: h('div', { class: 'titre-avec-aide' }, h('h1', {}, TITRE), iconeInfo(EXPLICATION, 'tableau de bord')), actions: [boutonActualiser] });
  const corps = h('div', { class: 'tdb-corps' });
  const bulle = h('div', { class: 'tdb-bulle', role: 'presentation', hidden: true });
  page.append(entete, corps, bulle);

  // ---- la bulle d'une case : au survol elle suit la souris, au clavier elle se pose sous la case. Son texte est aussi dans la case, pour les lecteurs d'écran et les assistants.
  function montrerBulle(cible, x, y) {
    const lignes = (cible?.dataset?.bulle ?? '').split('|').filter(Boolean);
    if (!lignes.length) { bulle.hidden = true; return; }
    remplir(bulle, lignes.map((l, i) => h('div', { class: i === 0 ? 'tdb-bulle-titre' : '' }, l)));
    bulle.hidden = false;
    bulle.style.left = `${Math.max(8, Math.min(x + 16, window.innerWidth - 336))}px`;
    bulle.style.top = `${Math.max(8, Math.min(y + 18, window.innerHeight - bulle.offsetHeight - 8))}px`;
  }
  const surSouris = (e) => {
    const cible = e.target instanceof Element ? e.target.closest('[data-bulle]') : null;
    // Sur un graphique qui a sa propre bulle (les mois) ou sur un ⓘ, celle de la case se tait.
    if (!cible || (e.target instanceof Element && e.target.closest('[data-bulle-propre], .bouton-info'))) { bulle.hidden = true; return; }
    montrerBulle(cible, e.clientX, e.clientY);
  };
  const surFocus = (e) => {
    const cible = e.target instanceof Element ? e.target.closest('[data-bulle]') : null;
    if (!cible || !cible.matches(':focus-visible')) return;
    const r = cible.getBoundingClientRect();
    montrerBulle(cible, r.left, r.bottom - 10);
  };
  const cacherBulle = () => { bulle.hidden = true; };
  page.addEventListener('mousemove', surSouris);
  page.addEventListener('mouseleave', cacherBulle);
  page.addEventListener('focusin', surFocus);
  page.addEventListener('focusout', cacherBulle);

  // ---- lectures
  async function charger(forcer = false) {
    if (occupe) return;
    occupe = true; boutonActualiser.disabled = true;
    const cle = cleBaseTableau();
    const garde = !forcer && memoire && memoire.cle === cle && cle !== null && Date.now() - memoire.quand < DUREE_MEMOIRE_MS ? memoire.donnees : null;
    if (garde) { donnees = garde; afficher(); } else if (!donnees) remplir(corps, chargement(TEXTE_CHARGEMENT));
    let etat = 'illisible';
    try { etat = (await verifier(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { memoire = null; donnees = null; liberer(); occupe = false; boutonActualiser.disabled = false; remplir(corps, h('p', { class: 'aide' }, AIDE), carteAcces(etat, () => charger(true))); return; }
    if (!garde) {
      if (!donnees) remplir(corps, chargement('Chargement du tableau de bord…'));
      try {
        const d = await lire();
        if (!vivant) return;
        donnees = d;
        if (cle !== null) memoire = { cle, donnees: d, quand: Date.now() };
        afficher();
      } catch (e) {
        if (!vivant) return;
        console.warn('Tableau de bord : lecture impossible', e?.code ?? e?.message);
        liberer();
        if (e?.code === 'reconnexion') { memoire = null; donnees = null; remplir(corps, carteAcces('reconnexion', () => charger(true))); }
        else if (donnees) { afficher(h('p', { class: 'ta-alerte', role: 'status', dataset: { role: 'actualisation-ratee' } }, 'L’actualisation a échoué : les chiffres affichés datent de la lecture précédente.')); }
        else remplir(corps, blocErreur(TEXTE_ERREUR, () => charger(true)));
      }
    }
    occupe = false; boutonActualiser.disabled = false;
  }

  // ---- les chiffres des cinq cases, calculés une fois par affichage
  function calculs() {
    const jour = aujourdhui();
    const achats = calculerAchats(donnees.factures, jour);
    return {
      jour, achats,
      aControler: calculerAControler(donnees.factures),
      budgets: calculerBudgets(donnees.chantiers, donnees.sansChantier ?? null),
      rangees: calculerRangement(donnees.factures, achats.mois, { avancement: donnees.avancement, bons: donnees.bons, comptes: donnees.comptes }),
      hausses: calculerHausses({ couts: donnees.couts, parMois: donnees.coutsMois, aDecider: donnees.aDecider, negociations: donnees.negociations, noms: donnees.noms, vraisNoms: donnees.vraisNoms, anneeDepart: donnees.anneeDepart, anneeCourante: donnees.anneeCourante }),
    };
  }

  /** Une case de la page : un lien vers son détail. `chiffre` : le gros nombre (nœuds) ; `dessin` : le graphique ; `lignesBulle` : la bulle (première ligne en gras). */
  function caseDe(id, { chiffre = null, dessin = null, bas = null, lignesBulle = [], libelle }) {
    const def = CASES.find((c) => c.id === id);
    const idTexte = `tdb-texte-${id}`;
    return h('a', { class: 'tdb-case', href: lien(routeDetail(id)), 'aria-label': libelle, 'aria-describedby': idTexte, dataset: { role: 'tdb-case', case: id, bulle: lignesBulle.join('|') } },
      h('h2', { class: 'tdb-case-titre' }, h('span', {}, def.titre), h('span', { class: 'tdb-chevron', 'aria-hidden': 'true' }, '›')),
      chiffre ? h('div', { class: 'tdb-chiffre', dataset: { role: 'tdb-chiffre' } }, chiffre) : h('div', { class: 'tdb-sans-chiffre' }),
      dessin, bas,
      h('span', { class: 'sr-only', id: idTexte, dataset: { role: 'tdb-texte' } }, lignesBulle.join('. ')));
  }
  const petit = (texte) => h('small', {}, ` ${ins(texte)}`);
  const vide = (texte) => h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tdb-vide' } }, texte);
  const barresCase = (lignes, titre, options = {}) => dessiner(optionBarres({ lignes, couleurs: palette(couleursPage()), ...options }), hauteurBarres(lignes.length, HAUTEUR_RANGEE_CASE), titre);

  // ---- 1. À contrôler
  const bulleAControler = (a) => (a.sur === 0 ? ['Aucune facture reçue pour l’instant']
    : [a.nb === 0 ? 'Aucune facture n’attend un contrôle' : `${entier(a.nb)} ${s(a.nb, 'facture reçue attend', 'factures reçues attendent')} un contrôle`,
      `Sur ${entier(a.sur)} ${s(a.sur, 'facture reçue', 'factures reçues')} en tout (hors rejetées)`,
      a.nb > 0 ? `${euros(a.montant)} HT` : null,
      a.plusAncienneJours !== null ? `La plus ancienne attend depuis ${jours(a.plusAncienneJours)}` : null].filter(Boolean));
  function caseAControler(c) {
    const a = c.aControler;
    const top = a.parFournisseur.slice(0, 3);
    return caseDe('a-controler', {
      libelle: `À contrôler : ${a.nb} sur ${a.sur} factures. Voir le détail`,
      chiffre: a.sur === 0 ? null : [String(entier(a.nb)), petit(`sur ${entier(a.sur)} ${s(a.sur, 'facture', 'factures')}`), a.nb > 0 ? pastille(euros(a.montant), 'accent') : null],
      dessin: a.sur === 0 ? vide('Aucune facture pour l’instant.') : a.nb === 0 ? vide('Rien n’attend : tout est contrôlé.')
        : barresCase(top.map((x) => ({ nom: x.nom, morceaux: [{ valeur: x.nb, sorte: 'plein' }], texte: entier(x.nb) })), 'Factures à contrôler par fournisseur', { largeurTexte: 44 }),
      lignesBulle: bulleAControler(a),
    });
  }

  // ---- 2. Hausses de prix
  const RAISONS_COUT = { absente: MOTS_COUT_HAUSSES.pas_installe, panne: MOTS_COUT_HAUSSES.lecture_impossible, trop: MOTS_COUT_HAUSSES.lecture_impossible, sans_carnet: 'Le coût des hausses n’est pas encore calculé.' };
  const depuisHausses = (x) => `depuis le ${jourEnClair(x.depart, { annee: true })}`;
  function bulleHausses(x) {
    const n = x.negociations;
    return [
      x.total === null ? RAISONS_COUT[x.raison] ?? MOTS_COUT_HAUSSES.lecture_impossible : `Payé en plus ${depuisHausses(x)} (hausses moins baisses) : ${euros(x.total)}`,
      x.total !== null && x.cetteAnnee !== null ? `Dont ${euros(x.cetteAnnee)} en ${x.anneeCourante}` : null,
      x.total !== null && x.nonCalcules > 0 ? `${entier(x.nonCalcules)} ${s(x.nonCalcules, 'article non calculé', 'articles non calculés')}` : null,
      x.aDecider === null ? null : x.aDecider === 0 ? 'Aucune hausse à décider' : `${entier(x.aDecider)} ${s(x.aDecider, 'hausse à décider', 'hausses à décider')}`,
      n === null ? null : n.nb === 0 ? 'Aucune négociation en cours' : `${entier(n.nb)} ${s(n.nb, 'négociation en cours', 'négociations en cours')}${n.plusAncienneJours !== null ? `, la plus ancienne depuis ${jours(n.plusAncienneJours)}` : ''}`,
    ].filter(Boolean);
  }
  const lignesHausses = (x) => x.parFournisseur.filter((f) => f.montant > 0).map((f) => ({ nom: f.nom, morceaux: [{ valeur: f.montant, sorte: 'plein' }], texte: euros(f.montant), adresse: adressePrixEnHausse({ fournisseur: f.vraiNom || f.nom }) }));
  /** « à décider » et « en négociation » : seule, une pastille suit le gros chiffre ; à deux, elles passent ENSEMBLE sous le chiffre (jamais une pastille seule à la ligne). */
  function pastillesHausses(x) {
    const p = [x.aDecider !== null && x.aDecider > 0 ? pastille(`${entier(x.aDecider)} à décider`, 'accent') : null,
      x.negociations && x.negociations.nb > 0 ? h('span', { class: 'tdb-pastille', dataset: { role: 'tdb-negociations' } }, ins(`${entier(x.negociations.nb)} en négociation`)) : null].filter(Boolean);
    return p.length === 2 ? h('span', { class: 'tdb-pastilles' }, p) : p[0] ?? null;
  }
  function caseHausses(c) {
    const x = c.hausses;
    const lignes = lignesHausses(x).slice(0, 3);
    return caseDe('hausses', {
      libelle: `Hausses de prix : ${x.total === null ? 'coût pas disponible' : euros(x.total)}. Voir le détail`,
      chiffre: [x.total === null ? '–' : ins(euros(x.total)), pastillesHausses(x)],
      dessin: x.total === null ? vide(RAISONS_COUT[x.raison] ?? MOTS_COUT_HAUSSES.lecture_impossible) : lignes.length === 0 ? vide('Aucune hausse payée sur cette période.')
        : barresCase(lignes, 'Coût des hausses par fournisseur', { largeurTexte: 76 }),
      lignesBulle: bulleHausses(x),
    });
  }

  // ---- 3. Budgets des chantiers
  function ligneBudget(l, grand, bout) {
    if (l.pct === null) return { nom: l.nom, morceaux: [{ valeur: bout, sorte: 'vide' }], texte: grand ? `${euros(l.depense)} · budget à saisir` : '?', adresse: adresseChantier(l.id) };
    const haut = l.pct >= SEUIL_BUDGET;
    return { nom: l.nom, morceaux: [{ valeur: l.pct, sorte: haut ? 'fonce' : 'plein' }, { valeur: l.pctAttente, sorte: haut ? 'hachure-fonce' : 'hachure' }],
      texte: grand ? `${l.pct} % · ${euros(l.depense)} sur ${euros(l.budget)}` : `${l.pct} %`, adresse: adresseChantier(l.id) };
  }
  const boutBudgets = (lignes) => Math.min(200, Math.max(100, ...lignes.map((l) => (l.pct ?? 0) + (l.pctAttente ?? 0))));
  function bulleBudgets(b) {
    return [
      'Budget d’achats, sans la main-d’œuvre',
      b.lignes.length === 0 ? 'Aucun chantier en cours' : `${entier(b.nbPlus90)} ${s(b.nbPlus90, 'chantier', 'chantiers')} à ${SEUIL_BUDGET} % ou plus, sur ${entier(b.nbAvecBudget)} avec un budget`,
      b.lignes.length ? 'Hachuré : factures encore à contrôler' : null,
      b.lignes.length ? `Trait : ${SEUIL_BUDGET} % du budget` : null,
      b.nbSansBudget > 0 ? `${entier(b.nbSansBudget)} ${s(b.nbSansBudget, 'chantier sans budget saisi', 'chantiers sans budget saisi')}` : null,
      b.sansChantier && b.sansChantier.nb > 0 ? `${euros(b.sansChantier.montant)} d’achats sans chantier (${entier(b.sansChantier.nb)} ${s(b.sansChantier.nb, 'facture', 'factures')})` : null,
    ].filter(Boolean);
  }
  function caseBudgets(c) {
    const b = c.budgets;
    const top = b.lignes.slice(0, 4);
    const bout = boutBudgets(top);
    return caseDe('budgets', {
      libelle: `Budgets des chantiers : ${b.nbPlus90} à ${SEUIL_BUDGET} % ou plus. Voir le détail`,
      chiffre: b.lignes.length === 0 ? null : [String(entier(b.nbPlus90)), petit(`à ${SEUIL_BUDGET} % ou plus`), b.nbSansBudget > 0 ? pastille(`${entier(b.nbSansBudget)} sans budget`) : null],
      dessin: b.lignes.length === 0 ? vide('Aucun chantier en cours.')
        : barresCase(top.map((l) => ligneBudget(l, false, bout)), 'Part du budget d’achats dépensée par chantier', { max: bout, repere: { valeur: SEUIL_BUDGET }, largeurTexte: 52 }),
      lignesBulle: bulleBudgets(b),
    });
  }

  // ---- 4. Achats HT (dernier mois complet)
  const moisCourt = (m) => MOIS_ABREGES[Number(m.slice(5, 7)) - 1];
  const fleche = (v) => (v > 0 ? `▲ ${v} %` : v < 0 ? `▼ ${Math.abs(v)} %` : '= 0 %');
  const libelleCumul = (cu, annee) => `${moisCourt(cu.du) === moisCourt(cu.au) ? nomMois(cu.au, { annee: false, majuscule: true }) : `${moisCourt(cu.du).replace(/^./, (x) => x.toUpperCase())} à ${moisCourt(cu.au)}`} ${annee}`;
  function bulleAchats(a) {
    if (a.aucuneFacture) return ['Aucune facture reçue pour l’instant'];
    return [
      `${nomMois(a.mois, { majuscule: true })} : ${euros(a.total)} HT`,
      a.historique ? `${nomMois(a.moisCompare, { majuscule: true })} : ${euros(a.anPasse)}` : 'Un an avant : pas encore d’historique',
      a.aControler > 0 ? `Dont ${euros(a.aControler)} encore à contrôler (hachuré)` : null,
      a.arriveesApres > 0 ? `${entier(a.arriveesApres)} ${s(a.arriveesApres, 'facture', 'factures')} de ${nomMois(a.mois, { annee: false })} ${s(a.arriveesApres, 'arrivée', 'arrivées')} après le ${jourEnClair(a.arreteAu)}` : null,
      `${libelleCumul(a.cumul, a.cumul.au.slice(0, 4))} : ${euros(a.cumul.total)}${a.cumul.avant !== null ? ` (un an avant : ${euros(a.cumul.avant)})` : ''}`,
      'Toutes les factures non rejetées ; les avoirs comptent en moins',
    ].filter(Boolean);
  }
  const puce = (classe, texte) => h('span', {}, h('i', { class: `tdb-puce ${classe}`, 'aria-hidden': 'true' }), texte);
  function caseAchats(c) {
    const a = c.achats;
    const zone = a.aucuneFacture ? vide('Aucune facture pour l’instant.')
      : h('div', { dataset: { bullePropre: '1' } }, dessiner(optionMois({ serie: a.serie, nomsMois: a.serie.map((x) => `${moisCourt(x.mois)} ${x.mois.slice(0, 4)}`), couleurs: palette(couleursPage()), euros }), 170, 'Achats par mois, douze derniers mois complets'));
    return caseDe('achats', {
      libelle: `Achats hors taxes de ${nomMois(a.mois)} : ${euros(a.total)}. Voir le détail`,
      chiffre: a.aucuneFacture ? null : [ins(euros(a.total)), !a.historique ? h('small', { dataset: { role: 'tdb-sans-historique' } }, ` ${ins('pas encore d’historique')}`)
        : a.variation !== null ? pastille(fleche(a.variation)) : h('small', { dataset: { role: 'tdb-un-an-avant' } }, ` ${ins(`un an avant : ${euros(a.anPasse)}`)}`)],
      dessin: zone,
      bas: a.aucuneFacture ? null : h('div', { class: 'tdb-legende' }, puce('tdb-puce-jaune', '12 derniers mois'), a.serie.some((x) => x.avant !== null) ? puce('tdb-puce-gris', 'un an avant') : null, puce('tdb-puce-hachure', 'à contrôler')),
      lignesBulle: bulleAchats(a),
    });
  }

  // ---- 5. Factures rangées (dernier mois complet)
  const RAISON_RANGEMENT = 'pas disponible pour l’instant';
  const HAUTEUR_TAUX = 16;
  function bulleRangees(r) {
    const mois = nomMois(r.mois);
    const c = r.chantier, b = r.bons, k = r.compte;
    return [
      `Les factures de ${mois} : part rangée sur un chantier, part reliée à ses bons de livraison${k.etat === 'eteint' ? '' : ', part avec son compte'}`,
      c.etat === 'indisponible' ? `Chantier : ${RAISON_RANGEMENT}` : c.etat === 'vide' ? `Chantier : aucune facture à ranger en ${mois}`
        : c.restantes.nb === 0 ? 'Chantier : toutes les factures sont rangées' : `${entier(c.restantes.nb)} ${s(c.restantes.nb, 'facture à ranger', 'factures à ranger')} sur un chantier : ${euros(c.restantes.montant)}`,
      b.etat === 'indisponible' ? `Bon de livraison : ${RAISON_RANGEMENT}` : b.etat === 'vide' ? `Bon de livraison : aucune facture de ${mois} ne cite un bon`
        : b.restantes.nb === 0 ? 'Bon de livraison : tous les bons cités sont reliés' : `${entier(b.restantes.bons)} ${s(b.restantes.bons, 'bon à relier', 'bons à relier')} (${entier(b.restantes.nb)} ${s(b.restantes.nb, 'facture', 'factures')}) : ${euros(b.restantes.montant)}`,
      k.etat === 'eteint' ? null : k.etat === 'indisponible' ? `Compte : ${RAISON_RANGEMENT}` : k.etat === 'vide' ? `Compte : aucune facture à ranger en ${mois}`
        : k.restantes.nb === 0 ? 'Compte : toutes les factures ont leur compte' : `${entier(k.restantes.nb)} ${s(k.restantes.nb, 'facture', 'factures')} sans compte choisi : ${euros(k.restantes.montant)}`,
    ].filter(Boolean);
  }
  /** Un taux, comme le dessin : le nom et le pourcentage en gros sur une ligne, la barre dessous ; sans pourcentage : « – » et la raison écrite sous la barre. */
  function blocTaux(nom, t, raison, titre, manque = null) {
    const ok = t.etat === 'ok';
    const morceaux = ok ? [{ valeur: t.pct, sorte: 'plein' }, { valeur: 100 - t.pct, sorte: 'gris' }] : [{ valeur: 100, sorte: 'vide' }];
    return h('div', { class: `tdb-taux${ok ? '' : ' tdb-taux-absent'}`, dataset: { role: 'tdb-taux' } },
      h('div', { class: 'tdb-taux-tete' }, h('span', {}, nom), h('b', {}, ok ? ins(`${t.pct} %`) : manque ? valeurManquante(manque, nom) : '–')),
      dessiner(optionBarres({ lignes: [{ nom, morceaux, texte: '' }], couleurs: palette(couleursPage()), noms: false, max: 100, largeurTexte: 0, epaisseur: HAUTEUR_TAUX - 2 }), HAUTEUR_TAUX, titre),
      !ok && raison ? h('small', { class: 'tdb-taux-raison', dataset: { role: 'tdb-taux-raison' } }, raison) : null);
  }
  const raisonChantier = (t, mois) => (t.etat === 'indisponible' ? RAISON_RANGEMENT : t.etat === 'vide' ? `aucune facture à ranger en ${mois}` : null);
  const raisonBons = (t, mois) => (t.etat === 'indisponible' ? RAISON_RANGEMENT : t.etat === 'vide' ? `aucune facture de ${mois} ne cite un bon` : null);
  const RAISON_COMPTE = 'Pas disponible pour l’instant : les comptes des factures n’ont pas pu être lus. Actualise la page.';
  /** Les trois taux, alignés de la même façon : chantier, bon de livraison, et « Compte » (absent si l'espace n'a pas les comptes ; lecture en panne : « – » et ⓘ). */
  const blocsTaux = (r, noms) => h('div', { class: 'tdb-taux-liste' },
    blocTaux(noms[0], r.chantier, raisonChantier(r.chantier, nomMois(r.mois)), 'Part des factures rangées sur un chantier'),
    blocTaux(noms[1], r.bons, raisonBons(r.bons, nomMois(r.mois)), 'Part des factures reliées à leurs bons de livraison'),
    r.compte.etat === 'eteint' ? null : blocTaux('Compte', r.compte, r.compte.etat === 'vide' ? `aucune facture à ranger en ${nomMois(r.mois)}` : null, 'Part des factures qui ont leur compte',
      r.compte.etat === 'indisponible' ? RAISON_COMPTE : null));
  function caseRangees(c) {
    const r = c.rangees;
    return caseDe('rangees', {
      libelle: `Factures rangées de ${nomMois(r.mois)}. Voir le détail`,
      dessin: r.nbFactures === 0 ? vide(`Aucune facture en ${nomMois(r.mois)}.`) : blocsTaux(r, ['Chantier', 'Bon de livraison']),
      lignesBulle: bulleRangees(r),
    });
  }

  // ---- la page
  const bandeau = (nom, texte) => h('div', { class: 'tdb-periode', dataset: { role: 'tdb-periode' } }, h('b', {}, nom), h('span', {}, texte));
  function rendrePage(c) {
    return h('div', { dataset: { role: 'tdb-page' } },
      bandeau('Aujourd’hui', jourEnClair(c.jour, { annee: true })),
      h('div', { class: 'tdb-grille tdb-grille-3' }, caseAControler(c), caseHausses(c), caseBudgets(c)),
      bandeau(nomMois(c.achats.mois, { majuscule: true }), `dernier mois complet · arrêté au ${jourEnClair(c.achats.arreteAu)}`),
      h('div', { class: 'tdb-grille tdb-grille-2' }, caseAchats(c), caseRangees(c)));
  }

  // ---- le détail d'une case : des barres triées ; chaque rangée ouvre l'écran existant, déjà filtré
  /** Les rangées (liens) posées sur UN graphique en barres : le nom à gauche (texte de la page), la barre et son chiffre dans le graphique. */
  function rangees(lignes, titre, options = {}) {
    const hauteur = hauteurBarres(lignes.length);
    return h('div', { class: 'tdb-rangees', style: { height: `${hauteur}px` }, dataset: { role: 'tdb-rangees' } },
      h('div', { class: 'tdb-rangees-dessin' }, dessiner(optionBarres({ lignes, couleurs: palette(couleursPage()), noms: false, largeurTexte: 250, ...options }), hauteur, titre)),
      lignes.map((l) => h(l.adresse ? 'a' : 'div', { class: `tdb-rangee${l.adresse ? '' : ' tdb-rangee-fixe'}`, style: { height: `${HAUTEUR_RANGEE}px` }, ...(l.adresse ? { href: href(l.adresse), title: l.titreLien ?? `Ouvrir : ${l.nom}` } : {}), dataset: { role: 'tdb-rangee' } },
        h('span', { class: 'tdb-rangee-nom' }, l.nom), h('span', { class: 'sr-only' }, ` : ${l.texte}`))));
  }
  const phrase = (...enfants) => h('p', { class: 'tdb-phrase', dataset: { role: 'tdb-phrase' } }, ...enfants);
  const lienVers = (adresse, texte, action) => h('a', { class: 'ct-lien', href: typeof adresse === 'string' ? lien(adresse) : href(adresse), dataset: { action } }, texte);
  const sousTitre = (texte) => h('h3', { class: 'tdb-sous-titre' }, texte);

  function detailAControler(c) {
    const a = c.aControler;
    if (a.sur === 0) return [vide('Aucune facture pour l’instant.')];
    if (a.nb === 0) return [vide('Rien n’attend : tout est contrôlé.')];
    const lignes = a.parFournisseur.map((x) => ({ nom: x.nom, morceaux: [{ valeur: x.nb, sorte: 'plein' }], texte: `${entier(x.nb)} ${s(x.nb, 'facture', 'factures')} · ${euros(x.montant)}`, adresse: adresseFactures({ statut: 'a_valider', fournisseur: x.nom }) }));
    return [
      phrase(`${entier(a.nb)} ${s(a.nb, 'facture attend', 'factures attendent')} un contrôle, sur ${entier(a.sur)} reçues (hors rejetées) : ${euros(a.montant)} HT.`,
        a.plusAncienneJours !== null ? ` La plus ancienne attend depuis ${jours(a.plusAncienneJours)}. ` : ' ', lienVers(adresseFactures({ statut: 'a_valider' }), 'Voir toutes ces factures', 'voir-a-controler')),
      sousTitre('Par fournisseur'),
      rangees(lignes, 'Factures à contrôler par fournisseur'),
    ];
  }
  function detailHausses(c) {
    const x = c.hausses;
    const n = x.negociations;
    const liens = phrase(
      x.aDecider !== null && x.aDecider > 0 ? lienVers(adressePrixEnHausse(), `${entier(x.aDecider)} ${s(x.aDecider, 'hausse à décider', 'hausses à décider')}`, 'voir-hausses') : x.aDecider === 0 ? 'Aucune hausse à décider.' : null,
      x.aDecider !== null && n ? ' · ' : null,
      n ? (n.nb > 0 ? lienVers(ROUTE_NEGOCIATIONS, `${entier(n.nb)} ${s(n.nb, 'négociation en cours', 'négociations en cours')}${n.plusAncienneJours !== null ? `, la plus ancienne depuis ${jours(n.plusAncienneJours)}` : ''}`, 'voir-negociations') : 'Aucune négociation en cours.') : null);
    if (x.total === null) return [vide(RAISONS_COUT[x.raison] ?? MOTS_COUT_HAUSSES.lecture_impossible), liens];
    const lignes = lignesHausses(x);
    return [
      phrase(`Payé en plus ${depuisHausses(x)} (hausses moins baisses) : ${euros(x.total)}.`, x.cetteAnnee !== null ? ` Dont ${euros(x.cetteAnnee)} en ${x.anneeCourante}.` : '',
        x.nonCalcules > 0 ? ` ${entier(x.nonCalcules)} ${s(x.nonCalcules, 'article non calculé', 'articles non calculés')}.` : ''),
      liens,
      sousTitre('Par fournisseur'),
      lignes.length ? rangees(lignes, 'Coût des hausses par fournisseur') : vide('Aucune hausse payée sur cette période.'),
      h('p', { class: 'aide' }, 'La liste « Prix en hausse » compare d’abord au prix négocié : ses montants ne s’additionnent pas avec celui-ci.'),
    ];
  }
  function detailBudgets(c) {
    const b = c.budgets;
    const bout = boutBudgets(b.lignes);
    const sc = b.sansChantier;
    return [
      phrase('Budget d’achats de chaque chantier en cours, sans la main-d’œuvre. Hachuré : factures encore à contrôler. Trait : ', `${SEUIL_BUDGET} %`, ' du budget.'),
      b.lignes.length ? rangees(b.lignes.map((l) => ligneBudget(l, true, bout)), 'Part du budget d’achats dépensée par chantier', { max: bout, repere: { valeur: SEUIL_BUDGET } }) : vide('Aucun chantier en cours.'),
      sc && sc.nb > 0 ? phrase(`${euros(sc.montant)} d’achats sans chantier (${entier(sc.nb)} ${s(sc.nb, 'facture', 'factures')}) : ils ne comptent dans aucun budget. `, lienVers(adresseFactures({ chantiersFaits: 'a_faire' }), 'Voir les factures à ranger', 'voir-sans-chantier')) : null,
    ];
  }
  function detailAchats(c) {
    const a = c.achats;
    if (a.aucuneFacture) return [vide('Aucune facture pour l’instant.')];
    const cu = a.cumul;
    const annee = Number(cu.au.slice(0, 4));
    const cumul = [{ nom: libelleCumul(cu, annee), morceaux: [{ valeur: cu.total, sorte: 'plein' }], texte: euros(cu.total) },
      ...(cu.avant !== null ? [{ nom: libelleCumul(cu, annee - 1), morceaux: [{ valeur: cu.avant, sorte: 'gris' }], texte: euros(cu.avant) }] : [])];
    const periode = { du: a.mois, au: finDeMois(a.mois) };
    const lignes = a.parFournisseur.filter((x) => x.montant > 0).map((x) => ({ nom: x.nom, morceaux: [{ valeur: x.montant, sorte: 'plein' }], texte: euros(x.montant), adresse: adresseFactures({ fournisseur: x.nom, ...periode }) }));
    return [
      phrase(`${nomMois(a.mois, { majuscule: true })}, arrêté au ${jourEnClair(a.arreteAu)} : ${euros(a.total)} HT`, a.historique ? ` (${nomMois(a.moisCompare)} : ${euros(a.anPasse)}).` : ' (un an avant : pas encore d’historique).',
        a.aControler > 0 ? ` Dont ${euros(a.aControler)} encore à contrôler.` : '', a.arriveesApres > 0 ? ` ${entier(a.arriveesApres)} ${s(a.arriveesApres, 'facture arrivée', 'factures arrivées')} après le ${jourEnClair(a.arreteAu)}.` : ''),
      sousTitre('Cumul de l’année'),
      rangees(cumul, 'Cumul de l’année, comparé aux mêmes mois un an avant'),
      cu.avant === null ? h('p', { class: 'aide', dataset: { role: 'tdb-sans-historique' } }, 'Pas encore d’historique pour comparer avec les mêmes mois un an avant.') : null,
      sousTitre(`${nomMois(a.mois, { majuscule: true })}, par fournisseur`),
      lignes.length ? rangees(lignes, `Achats de ${nomMois(a.mois)} par fournisseur`) : vide(`Aucun achat en ${nomMois(a.mois)}.`),
      phrase(lienVers(adresseFactures(periode), `Voir toutes les factures de ${nomMois(a.mois)}`, 'voir-factures-mois')),
    ];
  }
  function detailRangees(c) {
    const r = c.rangees;
    const periode = { du: r.mois, au: finDeMois(r.mois) };
    const ch = r.chantier, b = r.bons, k = r.compte;
    const lignes = [
      ch.etat === 'ok' && ch.restantes.nb > 0 ? { nom: 'À ranger sur un chantier', morceaux: [{ valeur: ch.restantes.montant, sorte: 'plein' }], texte: `${entier(ch.restantes.nb)} ${s(ch.restantes.nb, 'facture', 'factures')} · ${euros(ch.restantes.montant)}`, adresse: adresseFactures({ chantiersFaits: 'a_faire', ...periode }) } : null,
      b.etat === 'ok' && b.restantes.nb > 0 ? { nom: 'Bon de livraison à relier', morceaux: [{ valeur: b.restantes.montant, sorte: 'plein' }], texte: `${entier(b.restantes.bons)} ${s(b.restantes.bons, 'bon', 'bons')} · ${euros(b.restantes.montant)}`, adresse: adresseFactures(periode), titreLien: `Ouvrir les factures de ${nomMois(r.mois)}` } : null,
      k.etat === 'ok' && k.restantes.nb > 0 ? { nom: 'Compte à choisir', morceaux: [{ valeur: k.restantes.montant, sorte: 'plein' }], texte: `${entier(k.restantes.nb)} ${s(k.restantes.nb, 'facture', 'factures')} · ${euros(k.restantes.montant)}`, adresse: adresseFactures(periode), titreLien: `Ouvrir les factures de ${nomMois(r.mois)}` } : null,
    ].filter(Boolean).sort((x, y) => y.morceaux[0].valeur - x.morceaux[0].valeur);
    return [
      phrase(`Les factures de ${nomMois(r.mois)} (${entier(r.nbFactures)}).`),
      r.nbFactures === 0 ? vide(`Aucune facture en ${nomMois(r.mois)}.`) : blocsTaux(r, ['Rangées sur un chantier', 'Reliées à leurs bons de livraison']),
      lignes.length ? sousTitre('Ce qui reste à faire') : null,
      lignes.length ? rangees(lignes, 'Ce qui reste à ranger') : null,
    ];
  }
  const DETAILS = { 'a-controler': detailAControler, hausses: detailHausses, budgets: detailBudgets, achats: detailAchats, rangees: detailRangees };
  function rendreDetail(c) {
    const def = CASES.find((x) => x.id === caseId);
    const periode = caseId === 'achats' || caseId === 'rangees' ? `${nomMois(c.achats.mois, { majuscule: true })} · dernier mois complet` : caseId === 'hausses' ? `Depuis le ${jourEnClair(c.hausses.depart, { annee: true })}` : `Aujourd’hui, ${jourEnClair(c.jour, { annee: true })}`;
    return h('div', { dataset: { role: 'tdb-detail', case: caseId } },
      h('nav', { class: 'tdb-fil', 'aria-label': 'Chemin' }, h('a', { class: 'ct-lien', href: lien(ROUTE_TABLEAU), dataset: { action: 'remonter' } }, 'Tableau de bord'), h('span', { 'aria-hidden': 'true' }, ' › '), h('span', { 'aria-current': 'page' }, def.titre)),
      h('section', { class: 'tdb-plein', 'aria-label': def.titre },
        h('div', { class: 'tdb-periode' }, h('b', {}, def.titre), h('span', {}, periode)),
        ...DETAILS[caseId](c).filter(Boolean)));
  }

  function afficher(avis = null) {
    liberer();
    bulle.hidden = true;
    const c = calculs();
    remplir(corps, avis, donnees.message ? h('p', { class: 'ta-alerte', role: 'status', dataset: { role: 'plafond' } }, donnees.message) : null, caseId ? rendreDetail(c) : rendrePage(c));
  }

  // Thème clair ou sombre : les couleurs des graphiques sont relues à chaque dessin ; on redessine quand le thème change.
  const redessiner = () => { if (vivant && donnees && !occupe) afficher(); };
  const observateur = new MutationObserver(redessiner);
  observateur.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const systemeSombre = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  systemeSombre?.addEventListener?.('change', redessiner);

  void charger();
  return () => {
    vivant = false;
    observateur.disconnect();
    systemeSombre?.removeEventListener?.('change', redessiner);
    liberer();
  };
}
