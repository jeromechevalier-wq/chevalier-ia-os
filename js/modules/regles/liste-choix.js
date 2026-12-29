// La liste de choix unique (23/12/2026) : LE gabarit d'une case à choisir, le même partout. Décision du propriétaire : aucun écran ne refait la sienne ; la fiche facture est la première
// branchée (« Agence », « Chantiers », « Catégories »). Une case nouvelle donne le nom de la case, sa liste et qui propose ; le gabarit fait le reste :
//  - `etatDeChoix(…)` : l'état d'une case parmi quatre. « a_choisir » (rien n'est proposé), « propose » (en pointillés, rien n'est enregistré), « valide » (bord gris fin, une personne),
//    « auto » (bord plein, fond gris : l'IA l'a validée seule). Le choix enregistré passe toujours avant la proposition ; en « sans IA », la proposition n'est pas montrée ;
//  - `caseChoix(…)` : la case (un bouton) et, à côté d'une proposition, la coche verte ; `sousCase(…)` : le petit texte gris dessous (« à valider », « validée par toi »…) ;
//    `etoile` donnée (./etoile-lien.js) : la rangée « case, coche, étoile » ; sans coche, la case s'allonge jusqu'à l'étoile (maquette validée le 23/12/2026) ;
//  - `ouvrirListe(…)` : la liste ouverte sous la case, la recherche en haut (pas de loupe), une seule liste ouverte à la fois dans la page.
// Couleur (27/12/2026) : le tour d'une case est orange seulement quand il y a à faire (à choisir ou proposé, et ce compte peut agir), de la même couleur que son étoile ; gris sinon.
// L'étoile et les trois réglages (automatique, moi-même, sans IA) : ./etoile.js (`creerReglageIA`, variante `case` pour le titre d'une case). Aucun texte ici : ./textes.js ou l'écran.
// Les classes `etape-case*` et `etape-menu*` gardent leur nom d'origine (étape « Chantiers », AF3b) ; leurs règles sont dans css/achatscommun.css.
import { h, icone } from '../../os/ui.js';
import { etiquetteEtat } from './etoile.js';
import { TEXTES_LISTE, AUTEUR_AUTO } from './textes.js';
import { parQui } from '../achatscommun/qui-quand.js';

/** L'état d'une case → le style de la case (classe `etape-case-<style>`). */
const STYLES = Object.freeze({ a_choisir: 'afaire', propose: 'proposee', valide: 'ici', auto: 'auto' });
/** Les styles qui attendent un geste. */
const A_FAIRE = Object.freeze(['afaire', 'proposee']);

/**
 * L'état d'une case. `valeur` : le choix ENREGISTRÉ (null : aucun) ; `auteur` : qui l'a posé (l'adresse d'une personne, ou l'auteur du moteur) ; `proposition` : ce que l'IA propose
 * (null : rien) ; `mode` : le réglage de l'IA (auto | manuel | sans_ia ; null : pas encore lu ou illisible, comme « je valide moi-même »).
 */
export function etatDeChoix({ valeur = null, auteur = null, proposition = null, mode = null } = {}) {
  if (valeur) return auteur === AUTEUR_AUTO ? 'auto' : 'valide';
  return proposition && mode !== 'sans_ia' ? 'propose' : 'a_choisir';
}

/** Le petit texte sous la case. `moi` : l'adresse de la personne connectée. Un auteur sans adresse : « l'ancien circuit » (jamais un nom inventé). « À choisir » : rien. */
export function sousCase(etat, { auteur = null, moi = '' } = {}) {
  if (etat === 'propose') return etiquetteEtat('a_valider');
  if (etat === 'auto') return etiquetteEtat('auto');
  if (etat !== 'valide') return null;
  const qui = typeof auteur === 'string' ? auteur.trim() : '';
  return qui.includes('@') ? etiquetteEtat('personne', { qui: parQui(qui, moi) }) : etiquetteEtat('ancien');
}

/** La coche verte d'une proposition : elle enregistre cette valeur, celle-là seulement. */
export const cocheValider = ({ valeur, desactive = false, enCours = false, onclick }) => h('button', { type: 'button', class: 'coche-valider', title: TEXTES_LISTE.valider, 'aria-label': TEXTES_LISTE.validerValeur(valeur),
  disabled: desactive || enCours, 'aria-busy': enCours ? 'true' : null, dataset: { action: 'valider-case' }, onclick }, icone('check', { taille: 18 }));

/**
 * Une case. `etat` (voir plus haut) ou `style` (« dessus » : reprise d'au-dessus, propre aux étapes) ; `texte` : la valeur (texte ou nœud) ; `role` et `cle` : ses repères (data-role, data-cle) ;
 * `surOuvrir(zone)` : ouvre la liste (`ouvrirListe`) ; `coche` : { valeur, onclick } sur une proposition que la personne peut valider. Rend la zone de la case (la liste s'y pose), ou la
 * zone et sa coche dans une rangée.
 * `aFaire` : ce compte peut-il agir ici ? (par défaut : la case n'est pas désactivée). La couleur vient de là et de l'état.
 */
export function caseChoix({ etat = null, style = STYLES[etat], texte, role, cle = null, roleTexte = null, desactive = false, enCours = false, nom = null, surOuvrir, coche = null, etoile = null, aFaire = !desactive }) {
  const zone = h('span', { class: 'etape-case-zone' });
  zone.append(h('button', { type: 'button', class: `etape-case etape-case-${style}${enCours ? ' en-cours' : ''}${aFaire && (A_FAIRE.includes(style) || coche?.toujours) ? ' a-faire' : ''}`, disabled: desactive, 'aria-haspopup': 'dialog',
    dataset: { role, style, ...(cle === null ? {} : { cle }) }, onclick: () => (listeOuverte(zone) ? fermerListe() : surOuvrir(zone)) },
  [style === 'dessus' ? h('span', { class: 'etape-fleche', 'aria-hidden': 'true' }, '↳ ') : null, nom ? h('span', { class: 'sr-only' }, `${nom} : `) : null,
    h('span', { class: 'etape-case-texte', dataset: roleTexte ? { role: roleTexte } : {} }, texte), h('span', { class: 'etape-chevron', 'aria-hidden': 'true' }, ' ▾')]));
  const laCoche = coche && (etat === 'propose' || coche.toujours) ? cocheValider({ desactive, valeur: coche.valeur, enCours: coche.enCours, onclick: coche.onclick }) : null;
  if (etoile && typeof texte === 'string') zone.querySelector('.etape-case-texte')?.setAttribute('title', texte); // un nom trop long se lit au survol
  if (etoile) return h('span', { class: 'case-ia' }, zone, laCoche, etoile);
  return laCoche ? h('span', { class: 'case-et-coche' }, zone, laCoche) : zone;
}

// ------------------------------------------------------------ la liste ouverte
let ouverte = null; // { zone, fermer } : UNE seule dans toute la page
export function fermerListe() { const o = ouverte; ouverte = null; o?.fermer(); }
/** La liste de cette zone (ou d'une zone contenue dans `element`) est ouverte. */
export const listeOuverte = (element) => Boolean(ouverte && element?.contains(ouverte.zone));

/** Une entrée de la liste (ou `{ separation: true }`). `signe` : un nœud devant le texte (l'étoile de chaque réglage), à la place du rond d'une entrée cochée. `choisir()` part après la fermeture de la liste. */
function entree(e) {
  if (e.titre) return h('p', { class: 'etape-menu-titre', dataset: e.role ? { role: e.role } : {} }, e.titre); // 220 : un titre de groupe, jamais choisissable
  if (e.separation) return h('hr', { class: 'etape-menu-separation', dataset: e.role ? { role: e.role } : {} });
  if (e.creer) return h('button', { type: 'button', class: 'etape-menu-entree etape-menu-creer', dataset: { role: e.role }, onclick: () => { fermerListe(); return e.choisir(); } }, `+ ${e.texte}`);
  return h('button', { type: 'button', role: 'option', class: `etape-menu-entree${e.ferme ? ' etape-menu-ferme' : ''}${e.signe ? ' etape-menu-avec-signe' : ''}`, disabled: Boolean(e.ferme), 'aria-disabled': e.ferme ? 'true' : null,
    'aria-selected': typeof e.coche === 'boolean' ? String(e.coche) : null, dataset: { role: e.role, ...(e.mode ? { mode: e.mode } : {}) }, onclick: e.ferme ? null : () => { fermerListe(); return e.choisir(); } },
  e.signe ?? null,
  h('span', { class: 'etape-menu-libelle' }, typeof e.coche === 'boolean' && !e.signe ? h('span', { class: `etape-radio${e.coche ? ' coche' : ''}`, 'aria-hidden': 'true' }) : null, e.texte,
    e.marque ? [' ', h('small', { class: 'etape-menu-marque', dataset: { role: e.roleMarque ?? 'marque-proposee' } }, e.marque)] : null),
  e.sousTitre ? h('small', { class: 'etape-menu-sous-titre' }, e.sousTitre) : null);
}

/**
 * L'entrée « À choisir » (elle vide la case), la même et à la même place dans toutes les listes : sous la proposition, avant tout le reste ; absente pendant une recherche.
 * Une entrée marquée `fixe` (« Aucun chantier », « Stock ») la suit sans trait ; le reste est séparé par un trait.
 */
export function placerAChoisir(liste, choisir, { texte = TEXTES_LISTE.aChoisir, role = 'entree-a_choisir' } = {}) {
  const propose = liste[0]?.role === 'entree-proposee';
  const i = propose ? (liste[1]?.separation ? 2 : 1) : 0;
  const suite = liste.slice(i);
  const trait = { separation: true };
  return [...liste.slice(0, i), propose && i === 1 ? trait : null, { texte, role, fixe: true, choisir },
    suite.length && !suite[0].fixe && !suite[0].separation && !suite[0].creer ? trait : null, ...suite].filter(Boolean);
}

/**
 * Ouvre la liste sous la case. `libelle` : son nom lu à voix haute ; `recherche` : { texte, role } (null : pas de recherche, liste courte) ; `entrees(saisie)` : la liste pour cette saisie
 * (les vides sont retirés) ; `aChoisir()` : vide la case, par l'entrée « À choisir » (null : la case ne peut pas être vidée, pas d'entrée) ; `entreeVider` : { texte, role } d'une autre entrée à la même place (les comptes : « Revenir à la proposition ») ; `aucun` : la phrase quand la recherche ne trouve rien ; `tete` : un nœud au-dessus de la liste ; `pied` : un nœud sous la liste, qui reste pendant la recherche. Fermeture : Échap (le focus revient sur la
 * case), un clic ailleurs, un choix. Flèches bas et haut : d'une entrée à l'autre. Rend { relister } (la liste a changé : favoris arrivés après l'ouverture).
 */
export function ouvrirListe(zone, { libelle, recherche = null, entrees, aChoisir = null, entreeVider, aucun = '', tete = null, pied = null, classe = '' }) {
  fermerListe();
  const champ = recherche ? h('input', { type: 'search', class: 'champ etape-menu-chercher', placeholder: recherche.texte, 'aria-label': recherche.texte, dataset: { role: recherche.role } }) : null;
  const liste = h('div', { class: 'etape-menu-liste', role: 'listbox', 'aria-label': libelle });
  const relister = () => {
    const saisie = champ?.value ?? '';
    const lues = entrees(saisie).filter(Boolean);
    const choix = aChoisir && !saisie.trim() ? placerAChoisir(lues, aChoisir, entreeVider) : lues;
    const trouve = choix.some((e) => !e.separation && !e.titre && !e.creer);
    const creer = choix.filter((e) => e.creer);
    liste.replaceChildren(...choix.filter((e) => !e.creer).map(entree), ...(!trouve && saisie.trim() && aucun ? [h('p', { class: 'aide etape-menu-vide' }, aucun)] : []), ...creer.map(entree));
  };
  champ?.addEventListener('input', relister);
  relister();
  const menu = h('div', { class: `etape-menu${classe ? ` ${classe}` : ''}`, role: 'dialog', 'aria-label': libelle, dataset: { role: 'menu-case' } }, ...[tete, champ, liste, pied].filter(Boolean));

  const dehors = (e) => { if (!menu.isConnected || (!menu.contains(e.target) && !zone.contains(e.target))) fermerListe(); };
  const touche = (e) => {
    if (!menu.isConnected) { fermerListe(); return; } // la page a été redessinée sous la liste
    if (e.key === 'Escape') { fermerListe(); zone.querySelector('button')?.focus(); return; }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !menu.contains(document.activeElement)) return;
    const boutons = [...menu.querySelectorAll('.etape-menu-entree:not(:disabled)')];
    if (!boutons.length) return;
    e.preventDefault();
    const i = boutons.indexOf(document.activeElement);
    const suivant = e.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(boutons.length - 1, i + 1)) : (i <= 0 ? (champ ? -1 : 0) : i - 1);
    (suivant < 0 ? champ : boutons[suivant]).focus();
  };
  zone.append(menu);
  const bouton = zone.querySelector('.etape-case, .etoile-ia-bouton, [aria-haspopup]');
  bouton?.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', dehors, true);
  document.addEventListener('keydown', touche, true);
  ouverte = { zone, fermer: () => {
    menu.remove();
    bouton?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', dehors, true);
    document.removeEventListener('keydown', touche, true);
  } };
  (champ ?? menu.querySelector('.etape-menu-entree'))?.focus({ preventScroll: true });
  menu.scrollIntoView({ block: 'nearest' }); // la liste de la dernière case reste visible en entier
  return { relister: () => { if (menu.isConnected) relister(); } };
}
