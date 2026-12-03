// Barre commune des écrans de liste (règle de Jérôme, 05/11/2026, docs/consignes-ui.md) :
// ligne du haut = titre + compteur à gauche, actions à droite ; ligne du bas = recherche avec loupe, Filtres, filtres enregistrés,
// boutons de vue (avec « Archives » dedans), puis le tri. Les écrans reçoivent des ÉLÉMENTS déjà construits : le composant ne connaît ni les critères ni les listes.
import { h, icone, ouvrirMenu, iconeInfo } from '../../os/ui.js';

/**
 * Champ de recherche avec loupe. `libelleAria` (nom lu par les lecteurs d'écran) peut différer du `placeholder`.
 * Renvoie { element, champ } : `champ` sert à remettre la valeur à jour (Tout effacer).
 */
export function champRecherche({ placeholder, libelleAria = placeholder, valeur = '', surSaisie }) {
  const champ = h('input', { class: 'champ', type: 'search', 'aria-label': libelleAria, placeholder, autocomplete: 'off', value: valeur, oninput: (e) => surSaisie(e.target.value) });
  return { champ, element: h('div', { class: 'champ-avec-icone' }, icone('search', { taille: 16 }), champ) };
}

/** Ligne du haut : `titre` (chaîne ou élément), `compteur`, `retour` (flèche « ‹ … » avant le titre), `actions` (boutons à droite). */
export function enteteListe({ titre, compteur = null, retour = null, actions = [] }) {
  return h('header', { class: 'page-tete' },
    h('div', {}, retour, typeof titre === 'string' ? h('h1', {}, titre) : titre, compteur),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null);
}

/** Groupe de boutons de vue : `vues` = [[id, libellé, icône]], `courante` = id actif. Même structure que les anciennes bascules (data-vue, aria-pressed). */
export function basculeVues({ vues, courante, surChangement }) {
  return h('div', { class: 'bascule-vues', role: 'group', 'aria-label': 'Vue' }, vues.map(([id, libelle, ic]) => h('button', {
    type: 'button', class: `bascule-vue${courante === id ? ' actif' : ''}`, 'aria-pressed': String(courante === id), dataset: { vue: id },
    onclick: () => surChangement(id),
  }, icone(ic, { taille: 16 }), h('span', {}, libelle))));
}

/**
 * Ligne du bas. `recherche` = options de `champRecherche` ; `elements` = { filtres, signet?, vues?, pastilles?, choixFiltre? } (éléments DOM) ; `tri` (élément) à droite ; `apres` : éléments en fin de barre.
 * `choixFiltre` : la liste « Filtre : <nom> ▾ » des filtres enregistrés (29/11/2026), posée juste avant « Trier par », dans le même groupe (`.barre-choix`).
 * Renvoie { element, champ }. Structure gardée : .barre-affaires > .barre-filtres > .barre-filtres-ligne (+ .pastilles-actives) ; le bouton « Filtres » reste le premier bouton de la ligne.
 */
export function barreListe({ recherche, elements = {}, tri = null, apres = [] }) {
  const { champ, element: boite } = champRecherche(recherche);
  const { filtres, signet = null, vues = null, pastilles = null, choixFiltre = null } = elements;
  const element = h('div', { class: 'barre-affaires' },
    h('div', { class: 'barre-filtres' }, h('div', { class: 'barre-filtres-ligne' }, boite, filtres, signet, vues), pastilles),
    choixFiltre ? groupeChoixEtTri(choixFiltre, tri) : tri, apres);
  return { element, champ };
}

/** Liste « Filtre : <nom> ▾ » et « Trier par » côte à côte (règle 5 des vues table, 29/11/2026) ; sur téléphone, sous la recherche, en pleine largeur. */
export function groupeChoixEtTri(choixFiltre, tri = null) {
  return h('div', { class: 'barre-choix' }, choixFiltre, tri);
}

/**
 * Bouton « <nom de la vue> ▾ » : il sert de TITRE de l'écran (dans un `h1`) et ouvre la liste des vues (spec vues, listes et onglets, 5.1). Aucune liste ne le fabrique à la main.
 * `groupes` : [{ titre, vues: [{ id, nom, lisible, raison }] }] (un groupe sans vue n'est pas montré) ; `courante` : id de la vue affichée (une coche devant) ; `surChoix(id)`.
 * Une vue illisible est grisée, non cliquable, avec un ⓘ dont la bulle est `raison` (écrite par l'écran) ; elle n'est jamais retirée de la liste.
 */
export function boutonVue({ nom, groupes = [], courante = null, surChoix }) {
  const bouton = h('button', { type: 'button', class: 'bouton-vue', 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { action: 'ouvrir-vues' },
    onclick: () => {
      const items = [];
      for (const g of groupes.filter((x) => x.vues?.length)) {
        items.push({ texte: g.titre });
        for (const v of g.vues) {
          if (v.lisible === false) {
            items.push({ noeud: h('div', { class: 'menu-vue-illisible', dataset: { vue: v.id } },
              h('button', { type: 'button', class: 'menu-pop-entree', disabled: true, 'aria-disabled': 'true' }, v.nom), iconeInfo(v.raison, v.nom)) });
          } else {
            items.push({ libelle: v.nom, icone: v.id === courante ? 'check' : null, action: () => surChoix(v.id) });
          }
        }
      }
      ouvrirMenu(bouton, items, { id: 'menu-vues' });
      // Le menu s'aligne sur le bord gauche du titre (le menu commun s'aligne sur le bord droit de son bouton).
      const menu = document.getElementById('menu-vues');
      if (menu) menu.style.left = `${Math.max(8, Math.min(bouton.getBoundingClientRect().left, window.innerWidth - menu.offsetWidth - 8))}px`;
    } }, h('span', { class: 'bouton-vue-nom' }, nom), h('span', { class: 'bouton-vue-fleche', 'aria-hidden': 'true' }, '▾'));
  return h('h1', { class: 'titre-vue' }, bouton);
}

/**
 * La phrase sous le titre d'une liste, dessinée d'après sa description (achatscommun/vues-communes.js, `construirePhrase`) : chiffres et critères en gras, un « ✕ » par filtre ajouté,
 * un ⓘ pour « au moins N », une coche pour « 0 ✓ ». `surRetirer(filtre)` retire un filtre ajouté ; `surBouton(nom)` agit pour « Effacer la recherche » / « Enlever le filtre » / « Tout effacer ».
 */
export function phraseListe(phrase, { surRetirer = () => {}, surBouton = () => {}, motsBouton = {} } = {}) {
  const morceau = (p) => {
    if (p.info) return iconeInfo(p.info, 'Liste incomplète');
    const noeud = p.gras ? h('strong', {}, p.texte) : p.texte;
    if (!p.filtre) return noeud;
    return h('span', { class: 'phrase-filtre', dataset: { filtre: p.filtre.cle } }, noeud,
      h('button', { type: 'button', class: 'phrase-retrait', 'aria-label': `Retirer le filtre : ${p.filtre.texte}`, onclick: () => surRetirer(p.filtre) }, icone('x', { taille: 12 })));
  };
  const noeuds = [];
  for (const p of phrase.parties) {
    if (p.texte === ' ✓ · ') noeuds.push(' ', h('span', { class: 'phrase-coche', dataset: { role: 'coche-vide' } }, '✓'), ' · ');
    else noeuds.push(morceau(p));
  }
  return h('p', { class: 'phrase-liste', dataset: { role: 'phrase-liste' } }, noeuds,
    phrase.bouton ? [' ', h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'effacer-phrase' }, onclick: () => surBouton(phrase.bouton) }, motsBouton[phrase.bouton] ?? '')] : null);
}
