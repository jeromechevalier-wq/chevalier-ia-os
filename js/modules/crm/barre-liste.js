// Barre commune des écrans de liste (règle de Jérôme, 05/11/2026, docs/consignes-ui.md) :
// ligne du haut = titre + compteur à gauche, actions à droite ; ligne du bas = recherche avec loupe, Filtres, filtres enregistrés,
// boutons de vue (avec « Archives » dedans), puis le tri. Les écrans reçoivent des ÉLÉMENTS déjà construits : le composant ne connaît ni les critères ni les listes.
import { h, icone, ouvrirMenu, iconeInfo, dialogue, remplir } from '../../os/ui.js';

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

/** Groupe de boutons de vue : `vues` = [[id, libellé, icône]] (icône facultative : sans elle, le mot seul, ex. « Jour · Semaine · Mois » de la Trésorerie), `courante` = id actif. Même structure que les anciennes bascules (data-vue, aria-pressed). */
export function basculeVues({ vues, courante, surChangement }) {
  return h('div', { class: 'bascule-vues', role: 'group', 'aria-label': 'Vue' }, vues.map(([id, libelle, ic]) => h('button', {
    type: 'button', class: `bascule-vue${courante === id ? ' actif' : ''}`, 'aria-pressed': String(courante === id), dataset: { vue: id },
    onclick: () => surChangement(id),
  }, ic ? icone(ic, { taille: 16 }) : null, h('span', {}, libelle))));
}

/**
 * Ligne du bas. `recherche` = options de `champRecherche` ; `elements` = { filtres, colonnes?, signet?, vues?, pastilles?, choixFiltre? } (éléments DOM) ; `tri` (élément) à droite ; `apres` : éléments en fin de barre.
 * `colonnes` : le bouton « Colonnes » des listes à vues (`boutonColonnes`, PR P8), posé juste après « Filtres ».
 * `choixFiltre` : la liste « Filtre : <nom> ▾ » des filtres enregistrés (29/11/2026), posée juste avant « Trier par », dans le même groupe (`.barre-choix`).
 * Renvoie { element, champ }. Structure gardée : .barre-affaires > .barre-filtres > .barre-filtres-ligne (+ .pastilles-actives) ; le bouton « Filtres » reste le premier bouton de la ligne.
 */
export function barreListe({ recherche, elements = {}, tri = null, apres = [] }) {
  const { champ, element: boite } = champRecherche(recherche);
  const { filtres, colonnes = null, signet = null, vues = null, pastilles = null, choixFiltre = null } = elements;
  const element = h('div', { class: 'barre-affaires' },
    h('div', { class: 'barre-filtres' }, h('div', { class: 'barre-filtres-ligne' }, boite, filtres, colonnes, signet, vues), pastilles),
    choixFiltre ? groupeChoixEtTri(choixFiltre, tri) : tri, apres);
  return { element, champ };
}

/** Liste « Filtre : <nom> ▾ » et « Trier par » côte à côte (règle 5 des vues table, 29/11/2026) ; sur téléphone, sous la recherche, en pleine largeur. */
export function groupeChoixEtTri(choixFiltre, tri = null) {
  return h('div', { class: 'barre-choix' }, choixFiltre, tri);
}

/**
 * Bouton « <nom de la vue> ▾ » : il sert de TITRE de l'écran (dans un `h1`) et ouvre la liste des vues (spec vues, listes et onglets, 5.1). Aucune liste ne le fabrique à la main.
 * `groupes` : [{ titre, vues: [{ id, nom, lisible, raison, retirable, nombre }] }] (un groupe sans vue n'est pas montré ; `nombre` facultatif : le chiffre écrit à droite du nom ; une fonction qui rend ce tableau est aussi acceptée, lue à chaque ouverture du menu) ; `courante` : id de la vue affichée (une coche devant) ; `surChoix(id)`.
 * Une vue illisible est grisée, non cliquable, avec un ⓘ dont la bulle est `raison` (écrite par l'écran) ; elle n'est jamais retirée de la liste.
 * PR P8 : `surEnregistrer` (facultatif) ajoute au pied du menu « + Enregistrer comme nouvelle vue… » ; une vue `retirable` (une vue de la personne, groupe « Mes vues ») porte une
 * petite corbeille qui appelle `surRetirer(id)`. Sans ces deux fonctions, le menu est celui d'avant.
 */
export const LIBELLE_ENREGISTRER_VUE = 'Enregistrer comme nouvelle vue…';
/**
 * Le rond d'une vue (option `rond: { couleur, nombre, texte }`, PR C) : un rond plein de couleur (« rouge », « orange » ou « gris », variables du thème : lisible en clair et en sombre) avec le
 * NOMBRE dedans ; `texte` est ce qui est lu (« 3 à traiter ») : la couleur n'est jamais seule à porter le sens. Rien sans rond.
 */
export function rondDeVue(rond) {
  if (!rond || !['rouge', 'orange', 'gris'].includes(rond.couleur)) return null;
  return h('span', { class: `menu-vue-rond menu-vue-rond--${rond.couleur}`, dataset: { role: 'rond', couleur: rond.couleur } },
    h('span', { 'aria-hidden': 'true' }, String(rond.nombre)), h('span', { class: 'sr-only' }, ` ${rond.texte ?? rond.nombre}`));
}
export function boutonVue({ nom, groupes = [], courante = null, surChoix, surEnregistrer = null, surRetirer = null }) {
  const bouton = h('button', { type: 'button', class: 'bouton-vue', 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { action: 'ouvrir-vues' },
    onclick: () => {
      const items = [];
      let fermer = () => {};
      const corbeille = (v) => (v.retirable && surRetirer ? h('button', { type: 'button', class: 'bouton-icone menu-vue-retirer', role: 'menuitem', 'aria-label': `Retirer la vue : ${v.nom}`, title: 'Retirer cette vue', dataset: { action: 'retirer-vue', vue: v.id },
        onclick: () => { fermer(); surRetirer(v.id); } }, icone('trash-2', { taille: 14 })) : null);
      for (const g of (typeof groupes === 'function' ? groupes() : groupes).filter((x) => x.vues?.length)) {
        items.push({ texte: g.titre });
        // Relecture Fable de la PR C : dès qu'une vue du groupe porte un rond ou un ⓘ, TOUTES ses vues prennent deux cases de largeur fixe (rond, ⓘ), vides au besoin, pour que les montants
        // restent alignés en colonne. Un groupe sans rond ni ⓘ (les Achats) garde l'entrée d'avant.
        const riche = g.vues.some((v) => v.lisible !== false && !(v.retirable && surRetirer) && (v.rond || v.info));
        for (const v of g.vues) {
          if (v.lisible === false) {
            items.push({ noeud: h('div', { class: 'menu-vue-illisible', ...(v.retirable ? { role: 'none' } : {}), dataset: { vue: v.id } },
              h('button', { type: 'button', class: 'menu-pop-entree', disabled: true, 'aria-disabled': 'true' }, v.nom), iconeInfo(v.raison, v.nom), corbeille(v)) });
          } else if (v.retirable && surRetirer) {
            items.push({ noeud: h('div', { class: 'menu-vue-perso', role: 'none', dataset: { vue: v.id } },
              h('button', { type: 'button', class: 'menu-pop-entree', role: 'menuitem', onclick: () => { fermer(); surChoix(v.id); } }, v.id === courante ? icone('check', { taille: 16 }) : null, v.nom), corbeille(v)) });
          } else if (riche) {
            // PR C (Trésorerie, 16/12/2026) : une vue peut porter un ROND plein avec son nombre (« 3 à traiter ») et un ⓘ ; sans ces deux options dans le groupe, l'entrée est celle d'avant
            // (Achats inchangés).
            items.push({ noeud: h('div', { class: 'menu-vue-riche', role: 'none', dataset: { vue: v.id } },
              h('button', { type: 'button', class: 'menu-pop-entree', role: 'menuitem', onclick: () => { fermer(); surChoix(v.id); } },
                v.id === courante ? icone('check', { taille: 16 }) : null, h('span', { class: 'menu-vue-nom' }, v.nom),
                v.nombre !== undefined && v.nombre !== null ? h('span', { class: 'menu-pop-nombre' }, String(v.nombre)) : null,
                h('span', { class: 'menu-vue-case-rond', dataset: { role: 'case-rond' } }, rondDeVue(v.rond))),
              h('span', { class: 'menu-vue-case-info', dataset: { role: 'case-info' } }, v.info ? iconeInfo(v.info, v.nom) : null)) });
          } else {
            items.push({ libelle: v.nom, nombre: v.nombre, icone: v.id === courante ? 'check' : null, action: () => surChoix(v.id) });
          }
        }
      }
      if (surEnregistrer) {
        items.push({ separateur: true }, { noeud: h('button', { type: 'button', class: 'menu-pop-entree', role: 'menuitem', dataset: { action: 'enregistrer-vue' }, onclick: () => { fermer(); surEnregistrer(); } }, icone('plus', { taille: 16 }), LIBELLE_ENREGISTRER_VUE) });
      }
      fermer = ouvrirMenu(bouton, items, { id: 'menu-vues' });
      // Le menu s'aligne sur le bord gauche du titre (le menu commun s'aligne sur le bord droit de son bouton).
      const menu = document.getElementById('menu-vues');
      if (menu) menu.style.left = `${Math.max(8, Math.min(bouton.getBoundingClientRect().left, window.innerWidth - menu.offsetWidth - 8))}px`;
    } }, h('span', { class: 'bouton-vue-nom' }, nom), h('span', { class: 'bouton-vue-fleche', 'aria-hidden': 'true' }, '▾'));
  return h('h1', { class: 'titre-vue' }, bouton);
}

/**
 * Bouton « Filtres » commun à toutes les listes et à l'historique des fiches : icône entonnoir, texte « Filtres », pastille de compte
 * quand des filtres sont posés. `majCompte(n)` met la pastille à jour ; `petit` donne la version compacte (titre d'un bloc).
 */
export function boutonFiltres({ auClic, petit = false }) {
  const element = h('button', { type: 'button', class: `bouton bouton-secondaire${petit ? ' bouton-petit' : ''}`, 'data-action': 'filtres', 'aria-haspopup': 'dialog', onclick: auClic });
  function majCompte(n = 0) {
    remplir(element, icone('funnel', { taille: 16 }), 'Filtres', n ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
  }
  majCompte(0);
  return { element, majCompte };
}

/**
 * Bouton « Colonnes » d'une liste à vues (spec 5.7, PR P8), posé dans la barre juste après « Filtres ». `auClic` ouvre la fenêtre (`fenetreColonnes`).
 * Renvoie { element, bouton, majInfo(texte) } : `majInfo` montre (ou retire, avec un texte vide) le ⓘ posé à côté du bouton (M8 : préférences illisibles = colonnes par défaut + ⓘ).
 */
export function boutonColonnes({ auClic }) {
  const zoneInfo = h('span', { class: 'bouton-colonnes-info', dataset: { role: 'colonnes-info' } });
  const bouton = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'aria-haspopup': 'dialog', dataset: { action: 'colonnes' }, onclick: () => auClic() }, icone('columns-3', { taille: 16 }), 'Colonnes');
  return { element: h('span', { class: 'bouton-colonnes' }, bouton, zoneInfo), bouton, majInfo: (texte) => remplir(zoneInfo, texte ? iconeInfo(texte, 'Colonnes') : null) };
}

/**
 * Menu « Trier par : <critère> » et bouton flèche qui inverse le sens : le même sur Affaires, Projets, Personnes, Organisations et l'Échéancier de la Trésorerie (déplacé de crm/composants.js,
 * qui le ré-exporte, par la PR Trésorerie D2 : la Trésorerie ne tire pas le module Affaires).
 * `options` : [{ id, libelle, sens?, sansSens? }] ; `sens` : le sens donné quand on choisit ce critère (croissant sinon) ; `sansSens` (PR D2, facultatif) : ce critère n'a pas de sens (ex. « Ordre du
 * classeur ») : la flèche est grisée. `surChangement({ critere, sens })` est appelé quand on choisit un critère ou quand on inverse.
 * Renvoie { element, maj(options, valeur, sens) } : `maj` remet le menu à l'état réel (après un clic de colonne, par exemple).
 */
/** La bulle de la flèche grisée d'un critère sans sens (« Ordre du classeur »). */
export const SANS_SENS = 'Pas de sens pour ce critère';
export function selecteurTri({ options, valeur, sens, surChangement }) {
  let etat = { critere: valeur, sens };
  let courantes = options;
  const menu = h('select', { class: 'champ champ-tri', 'aria-label': 'Trier par', onchange: (e) => {
    const c = courantes.find((o) => o.id === e.target.value);
    etat = { critere: e.target.value, sens: c?.sens || 'asc' };
    surChangement({ ...etat });
  } });
  const fleche = h('button', { type: 'button', class: 'bouton-icone bouton-tri-sens', 'data-action': 'inverser-tri',
    onclick: () => { etat = { critere: etat.critere, sens: etat.sens === 'asc' ? 'desc' : 'asc' }; maj(courantes, etat.critere, etat.sens); surChangement({ ...etat }); } });
  function maj(nouvelles, critere, sensActuel) {
    courantes = nouvelles;
    etat = { critere, sens: sensActuel };
    remplir(menu, courantes.map((o) => h('option', { value: o.id, selected: o.id === critere }, `Trier par : ${o.libelle}`)));
    menu.value = critere;
    const texte = sensActuel === 'asc' ? 'croissant' : 'décroissant';
    fleche.setAttribute('aria-label', `Sens du tri : ${texte}. Inverser le sens`);
    fleche.title = `Sens du tri : ${texte}`;
    fleche.dataset.sens = sensActuel;
    remplir(fleche, icone(sensActuel === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 16 }));
    const sansSens = Boolean(courantes.find((o) => o.id === critere)?.sansSens);
    fleche.disabled = sansSens;
    if (sansSens) { fleche.title = SANS_SENS; fleche.setAttribute('aria-label', SANS_SENS); }
  }
  maj(options, valeur, sens);
  return { element: h('div', { class: 'selecteur-tri' }, menu, fleche), maj };
}

/**
 * Fenêtre « Colonnes » : une case par colonne (cochée = affichée), deux flèches pour monter ou descendre une colonne, « Revenir aux colonnes par défaut » en bas.
 * `lignes` : [{ id, libelle, visible, fixe }] dans l'ordre montré (la première, `fixe`, est le nom de la chose : elle ne se décoche pas et ne bouge pas) ; `parDefaut()` rend les lignes de départ ;
 * `deplacer(lignes, id, sens)` rend la liste après un déplacement (logique pure donnée par l'écran) ; `avertir(idsVisibles)` (facultatif) rend une phrase d'avertissement, ou '' (ex. le tri
 * porte sur une colonne cachée) : elle suit les cases, sous la liste. Renvoie les identifiants des colonnes cochées, dans l'ordre, ou null si on ferme sans appliquer.
 */
export async function fenetreColonnes({ lignes, parDefaut, deplacer, avertir = () => '' }) {
  let brouillon = lignes.map((l) => ({ ...l }));
  const liste = h('ol', { class: 'colonnes-liste', dataset: { role: 'colonnes-liste' } });
  const avis = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'colonnes-avis' } });
  const majAvis = () => { const t = avertir(brouillon.filter((l) => l.visible).map((l) => l.id)) || ''; avis.textContent = t; avis.hidden = !t; };
  const dessiner = (focus = null) => {
    majAvis();
    remplir(liste, brouillon.map((l, i) => h('li', { class: 'colonnes-ligne', dataset: { colonne: l.id } },
      h('label', { class: 'case' },
        h('input', { type: 'checkbox', checked: l.visible, disabled: l.fixe, dataset: { colonne: l.id },
          onchange: (e) => { brouillon = brouillon.map((x) => (x.id === l.id ? { ...x, visible: e.target.checked } : x)); majAvis(); } }),
        l.libelle, l.fixe ? h('span', { class: 'aide' }, ' (toujours affichée)') : null),
      l.fixe ? null : h('span', { class: 'colonnes-fleches' },
        h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Monter la colonne : ${l.libelle}`, title: 'Monter', disabled: i <= 1, dataset: { action: 'monter-colonne' }, onclick: () => { brouillon = deplacer(brouillon, l.id, -1); dessiner([l.id, 'monter-colonne']); } }, icone('arrow-up', { taille: 14 })),
        h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Descendre la colonne : ${l.libelle}`, title: 'Descendre', disabled: i === brouillon.length - 1, dataset: { action: 'descendre-colonne' }, onclick: () => { brouillon = deplacer(brouillon, l.id, 1); dessiner([l.id, 'descendre-colonne']); } }, icone('arrow-down', { taille: 14 }))))));
    if (focus) {
      const ligne = [...liste.children].find((li) => li.dataset.colonne === focus[0]);
      const voulu = ligne?.querySelector(`[data-action="${focus[1]}"]`);
      (voulu && !voulu.disabled ? voulu : ligne?.querySelector('button:not(:disabled)'))?.focus();
    }
  };
  dessiner();
  const corps = h('div', { class: 'pile' }, h('p', { class: 'aide' }, 'Coche les colonnes à afficher. Les flèches changent leur ordre. Une colonne cachée reste dans « Filtres » et dans l’export.'), liste, avis);
  const r = await dialogue({
    titre: 'Colonnes', classe: 'dialogue-formulaire dialogue-colonnes', contenu: corps,
    boutons: [{ libelle: 'Revenir aux colonnes par défaut', valeur: 'defaut', avantFermeture: () => { brouillon = parDefaut().map((l) => ({ ...l })); dessiner(); return false; } }, { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' }],
  });
  return r === 'appliquer' ? brouillon.filter((l) => l.visible).map((l) => l.id) : null;
}

/**
 * Fenêtre « Enregistrer comme nouvelle vue » : un nom, et le rappel de ce qui est gardé (`resume`, une phrase). `verifier(nom)` rend le message qui refuse le nom (ou null) ;
 * `enregistrer(nom)` (asynchrone) rend null si c'est fait, sinon le message d'erreur : il est dit DANS la fenêtre, qui reste ouverte (la liste derrière n'a pas changé).
 * Renvoie le nom saisi une fois enregistré, ou null si on ferme sans enregistrer.
 */
export async function fenetreNouvelleVue({ resume = '', verifier, enregistrer }) {
  let fait = null;
  let occupe = false;
  const champ = h('input', { class: 'champ', type: 'text', maxlength: '64', autocomplete: 'off', 'aria-label': 'Nom de la vue', dataset: { role: 'nom-vue' } });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'nom-vue' } });
  const dire = (message) => { erreur.textContent = message ?? ''; erreur.hidden = !message; };
  champ.addEventListener('input', () => dire(null));
  const valider = async () => {
    if (occupe) return false;
    const refus = verifier(champ.value);
    if (refus) { dire(refus); champ.focus(); return false; }
    occupe = true;
    let echec = null;
    try { echec = await enregistrer(champ.value); } catch { echec = 'La vue n’a pas pu être enregistrée.'; }
    occupe = false;
    if (echec) { dire(echec); return false; }
    fait = champ.value;
    return true;
  };
  champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); champ.closest('.dialogue')?.querySelector('.dialogue-pied .bouton-principal')?.click(); } });
  const r = await dialogue({
    titre: 'Enregistrer comme nouvelle vue', classe: 'dialogue-formulaire dialogue-nouvelle-vue',
    contenu: h('div', { class: 'pile' }, h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Nom de la vue'), champ), erreur, resume ? h('p', { class: 'aide', dataset: { role: 'resume-vue' } }, resume) : null),
    boutons: [{ libelle: 'Annuler', valeur: 'annuler' }, { libelle: 'Enregistrer', valeur: 'enregistrer', style: 'principal', avantFermeture: valider }],
    auMontage: () => champ.focus(),
  });
  return r === 'enregistrer' ? fait : null;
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
