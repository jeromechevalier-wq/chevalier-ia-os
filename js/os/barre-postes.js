// Barre des onglets de travail (spec vues-listes-onglets, P5) : DOM seulement. Elle reçoit la liste des postes et des rappels, et ne décide rien (la logique est dans postes-coque.js).
// Tout en haut de la zone de contenu, sur UNE seule ligne ; les onglets qui ne tiennent pas vont dans « ▾ N autres ».
// Chaque onglet est un vrai lien (clic droit, Ctrl-clic, signet) suivi d'un bouton « fermer » : un bouton dans un lien serait invalide.
// UNE barre par famille (06/12/2026) : elle reçoit seulement les onglets de la famille affichée ; à droite, « Tout fermer » (hors de la ligne, jamais replié dans « ▾ N autres »).
// ONGLETS PRINCIPAUX (16/12/2026, décision de Jérôme) : à gauche, avant les onglets de travail, un onglet fixe par liste de la famille (« Factures », « Fournisseurs »…), sans croix,
// dans un conteneur FRÈRE (`data-role="onglets-principaux"`), jamais dans `[data-role="barre-postes"]` : ils ne sont pas des onglets de travail, ne se ferment pas, n'entrent jamais dans « ▾ N autres ».
// Les titres sont du texte brut (jamais interprétés). N'emploie ni la classe `onglet` ni `data-onglet` : ils sont pris par js/os/onglets.js (barre d'onglets d'un module).
import { h, icone, ouvrirMenu } from './ui.js';
import { nomAffiche } from './postes.js';
import { repartir } from './postes-coque.js';

/**
 * @param {{ surFermer: (cle:string)=>void, surToutFermer?: ()=>void, surChoixCache: (poste:object)=>void }} rappels
 * @returns {{ element: HTMLElement, maj: (postes:object[], cleActive:string|null, principaux?:{ id:string, titre:string, adresse:string, surligne:boolean }[])=>void, recalculer: ()=>void, arreter: ()=>void }}
 */
export function creerBarrePostes({ surFermer, surToutFermer = () => {}, surChoixCache }) {
  const liste = h('div', { class: 'barre-postes', role: 'tablist', 'aria-label': 'Onglets de travail', dataset: { role: 'barre-postes' } });
  const autres = h('button', { type: 'button', class: 'barre-postes-autres', hidden: true, 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { role: 'postes-autres' } });
  // « Tout fermer » : ferme tous les onglets de la famille affichée, sans confirmation (comme la ✕ d'un onglet). Masqué quand il n'y a aucun onglet.
  const toutFermer = h('button', { type: 'button', class: 'barre-postes-tout-fermer', hidden: true, 'aria-label': 'Fermer tous les onglets de cette famille', dataset: { role: 'tout-fermer-postes' }, onclick: () => surToutFermer() }, 'Tout fermer');
  const principauxCadre = h('div', { class: 'barre-principaux', role: 'tablist', 'aria-label': 'Listes', hidden: true, dataset: { role: 'onglets-principaux' } });
  const element = h('div', { class: 'barre-postes-cadre', dataset: { role: 'barre-postes-cadre' } }, principauxCadre, liste, autres, toutFermer);
  let postes = [];
  let principaux = [];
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
    // Chaque onglet de travail porte sa ✕ (plus d'onglet « Accueil » sans croix ; les seuls onglets sans croix sont les onglets principaux, à part, à gauche).
    const croix = h('button', { type: 'button', class: 'poste-fermer', 'aria-label': `Fermer l’onglet ${p.titre}`, dataset: { role: 'fermer-poste', poste: p.cle }, onclick: () => surFermer(p.cle) }, icone('x', { taille: 12 }));
    return h('div', { class: `poste-cadre${actif ? ' actif' : ''}`, role: 'presentation', dataset: { cadre: p.cle } }, lienPoste, croix);
  }

  // Un onglet principal : un vrai lien (clic droit, Ctrl-clic, signet), icône « liste » puis le nom (texte brut), sans croix ; surligné comme l'onglet de travail actif.
  function fabriquerPrincipal(o) {
    const titre = String(o.titre ?? '').trim() || 'Liste';
    return h('a', {
      class: `onglet-principal${o.surligne ? ' actif' : ''}`, role: 'tab', 'aria-selected': o.surligne ? 'true' : 'false', href: o.adresse, title: titre, dataset: { principal: o.id },
    }, icone('list', { taille: 14 }), h('span', { class: 'principal-nom' }, titre));
  }

  function dessiner() {
    principauxCadre.replaceChildren(...principaux.map(fabriquerPrincipal));
    principauxCadre.hidden = principaux.length === 0;
    principauxCadre.classList.toggle('avec-suite', postes.length > 0);
    noeuds.clear();
    const enfants = postes.map((p) => { const n = fabriquer(p); noeuds.set(p.cle, n); return n; });
    liste.replaceChildren(...enfants);
    toutFermer.hidden = postes.length === 0;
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
    // « Tout fermer » garde sa place à droite, hors de la ligne des onglets (sa largeur et sa marge sont retirées de la place des onglets) ; les onglets principaux, à gauche, aussi : ils restent toujours visibles.
    const reserve = (toutFermer.hidden ? 0 : toutFermer.getBoundingClientRect().width + 12) // + un petit écart (sa marge gauche est « auto »)
      + (principauxCadre.hidden ? 0 : principauxCadre.getBoundingClientRect().width);
    const iActif = postes.findIndex((p) => p.cle === cleActive);
    const { caches: c } = repartir(largeurs, iActif, Math.max(0, dispo - reserve), largeurBouton);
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
    maj(listePostes, cle, listePrincipaux = []) { postes = listePostes; cleActive = cle; principaux = Array.isArray(listePrincipaux) ? listePrincipaux : []; dessiner(); },
    recalculer: repartirLigne,
    arreter() { observateur?.disconnect(); observateur = null; fermerMenu?.(); },
  };
}
