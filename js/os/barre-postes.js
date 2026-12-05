// Barre des onglets de travail (spec vues-listes-onglets, P5) : DOM seulement. Elle reçoit la liste des postes et des rappels, et ne décide rien (la logique est dans postes-coque.js).
// Tout en haut de la zone de contenu, sur UNE seule ligne ; les onglets qui ne tiennent pas vont dans « ▾ N autres ».
// Chaque onglet est un vrai lien (clic droit, Ctrl-clic, signet) suivi d'un bouton « fermer » : un bouton dans un lien serait invalide.
// Les titres sont du texte brut (jamais interprétés). N'emploie ni la classe `onglet` ni `data-onglet` : ils sont pris par js/os/onglets.js (barre d'onglets d'un module).
import { h, icone, ouvrirMenu } from './ui.js';
import { nomAffiche } from './postes.js';
import { repartir, croixVisible } from './postes-coque.js';

/**
 * @param {{ surFermer: (cle:string)=>void, surChoixCache: (poste:object)=>void }} rappels
 * @returns {{ element: HTMLElement, maj: (postes:object[], cleActive:string|null)=>void, recalculer: ()=>void, arreter: ()=>void }}
 */
export function creerBarrePostes({ surFermer, surChoixCache }) {
  const liste = h('div', { class: 'barre-postes', role: 'tablist', 'aria-label': 'Onglets de travail', dataset: { role: 'barre-postes' } });
  const autres = h('button', { type: 'button', class: 'barre-postes-autres', hidden: true, 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { role: 'postes-autres' } });
  const element = h('div', { class: 'barre-postes-cadre', dataset: { role: 'barre-postes-cadre' } }, liste, autres);
  let postes = [];
  let cleActive = null;
  let fermerMenu = null;
  let caches = [];

  const noeuds = new Map(); // clé -> conteneur d'un poste

  function fabriquer(p) {
    const actif = p.cle === cleActive;
    const lienPoste = h('a', {
      class: 'poste', role: 'tab', 'aria-selected': actif ? 'true' : 'false', href: p.adresse, title: p.titre, dataset: { poste: p.cle },
    }, nomAffiche(p.titre.trim() === '' ? 'Sans titre' : p.titre, p.type === 'recherche' ? 36 : undefined),
    // Deux niveaux : un petit texte à côté du nom (« fiche à créer »), texte brut ; absent pour un onglet ordinaire.
    p.etiquette ? h('span', { class: 'poste-etiquette', dataset: { role: 'poste-etiquette' } }, p.etiquette) : null);
    const croix = croixVisible(postes, p)
      ? h('button', { type: 'button', class: 'poste-fermer', 'aria-label': `Fermer l’onglet ${p.titre}`, dataset: { role: 'fermer-poste', poste: p.cle }, onclick: () => surFermer(p.cle) }, icone('x', { taille: 12 }))
      : null;
    return h('div', { class: `poste-cadre${actif ? ' actif' : ''}`, role: 'presentation', dataset: { cadre: p.cle } }, lienPoste, croix);
  }

  function dessiner() {
    noeuds.clear();
    const enfants = postes.map((p) => { const n = fabriquer(p); noeuds.set(p.cle, n); return n; });
    liste.replaceChildren(...enfants);
    repartirLigne();
  }

  // Mesure tous les postes (rien de caché), puis cache ceux qui ne tiennent pas dans la largeur : une seule ligne, le poste actif toujours visible.
  function repartirLigne() {
    for (const n of noeuds.values()) n.hidden = false;
    autres.hidden = true;
    caches = [];
    const style = getComputedStyle(element);
    const dispo = element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    if (!dispo || postes.length === 0) { majBouton(); return; } // barre non affichée (mode application) : rien à répartir
    const largeurs = postes.map((p) => noeuds.get(p.cle).getBoundingClientRect().width);
    autres.hidden = false; autres.textContent = '▾ 99 autres'; // largeur de réserve (deux chiffres) pour mesurer le bouton
    const largeurBouton = autres.getBoundingClientRect().width;
    autres.hidden = true;
    const iActif = postes.findIndex((p) => p.cle === cleActive);
    const { caches: c } = repartir(largeurs, iActif, dispo, largeurBouton);
    caches = c;
    postes.forEach((p, i) => { noeuds.get(p.cle).hidden = c.includes(i); });
    majBouton();
  }

  function majBouton() {
    autres.hidden = caches.length === 0;
    if (caches.length === 0) { fermerMenu?.(); return; }
    autres.textContent = `▾ ${caches.length} ${caches.length === 1 ? 'autre' : 'autres'}`;
    autres.setAttribute('aria-label', `${caches.length} ${caches.length === 1 ? 'autre onglet' : 'autres onglets'}`);
  }

  autres.addEventListener('click', () => {
    if (autres.getAttribute('aria-expanded') === 'true') { fermerMenu?.(); return; }
    const items = caches.map((i) => postes[i]).filter(Boolean).map((p) => ({ libelle: p.titre, action: () => surChoixCache(p) }));
    autres.setAttribute('aria-expanded', 'true');
    fermerMenu = ouvrirMenu(autres, items, { placement: 'bas', id: 'menu-postes-autres' });
  });

  // La barre suit la largeur de la zone : fenêtre, menu replié ou élargi.
  let observateur = null;
  if (typeof ResizeObserver !== 'undefined') {
    observateur = new ResizeObserver(() => repartirLigne());
    observateur.observe(element);
  }

  return {
    element,
    maj(listePostes, cle) { postes = listePostes; cleActive = cle; dessiner(); },
    recalculer: repartirLigne,
    arreter() { observateur?.disconnect(); observateur = null; fermerMenu?.(); },
  };
}
