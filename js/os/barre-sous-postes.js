// Rangée des SOUS-ONGLETS d'un onglet de travail à deux niveaux (gabarit « onglets à deux niveaux », dessin validé le 05/12/2026) : DOM seulement, sous la barre du haut.
// Elle reçoit le poste actif (avec `fiche`, `sous`, `sousActif`) et ne décide rien : la logique est dans js/os/postes.js et js/os/postes-coque.js. Générique : aucun mot propre à un module.
// Le 1er sous-onglet est la fiche de la chose parente : toujours là, sans croix. Chaque élément ouvert a le sien, avec sa croix. Une croix ferme sans confirmation (décision de Jérôme).
// Chaque sous-onglet peut porter une petite icône à gauche (`icone`, nom d'une icône de js/os/ui.js). Tout tient sur UNE ligne : si la rangée est pleine, les noms des éléments sont coupés à 12 caractères suivis de « … » (même règle que la barre du haut, nom complet au survol ET entiers dans « ▾ N autres ») et ceux qui ne
// tiennent toujours pas vont dans « ▾ N autres » ; le sous-onglet actif reste toujours visible. Chaque sous-onglet est un vrai lien (signet, clic droit). Textes bruts, jamais interprétés.
// N'emploie ni la classe `onglet` ni `data-onglet` (js/os/onglets.js) ni les classes de la barre du haut.
import { h, icone, ouvrirMenu } from './ui.js';
import { nomAffiche } from './postes.js';
import { repartir } from './postes-coque.js';

export const CLE_FICHE = 'fiche'; // valeur de data-sous du sous-onglet « fiche » (jamais une clé d'élément : elles portent toutes un « : »)

/**
 * @param {{ surFermer: (cle:string, cleSous:string)=>void }} rappels
 * @returns {{ element: HTMLElement, maj: (poste:object|null)=>void, recalculer: ()=>void, arreter: ()=>void }}
 */
export function creerBarreSousPostes({ surFermer, surChoixSousCache = (s) => { if (location.hash !== s.adresse) location.hash = s.adresse; } }) {
  const liste = h('div', { class: 'barre-sous-postes', role: 'tablist', dataset: { role: 'barre-sous-postes' } });
  const autres = h('button', { type: 'button', class: 'barre-sous-postes-autres', hidden: true, 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { role: 'sous-postes-autres' } });
  const element = h('div', { class: 'barre-sous-postes-cadre', hidden: true, dataset: { role: 'barre-sous-postes-cadre' } }, liste, autres);
  let poste = null;
  let fermerMenu = null;
  let caches = [];
  let noeuds = []; // un nœud par sous-onglet, dans l'ordre : la fiche, puis les éléments

  // La fiche, puis les volets fixes (comme elle : sans croix, noms jamais coupés), puis les éléments ouverts.
  const elements = () => [{ cle: CLE_FICHE, titre: poste.fiche.titre, adresse: poste.fiche.adresse, icone: poste.fiche.icone, fiche: true }, ...(poste.volets ?? []).map((s) => ({ ...s, fiche: true, volet: true })), ...poste.sous.map((s) => ({ ...s, fiche: false }))];
  const estActif = (s) => (s.fiche && !s.volet ? poste.sousActif === null : poste.sousActif === s.cle);

  function fabriquer(s, abrege) {
    const actif = estActif(s);
    const complet = s.titre.trim() === '' ? 'Sans titre' : s.titre;
    const lienSous = h('a', {
      class: 'sous-poste', role: 'tab', 'aria-selected': actif ? 'true' : 'false', href: s.adresse, title: complet, dataset: { sous: s.cle },
    }, s.icone ? icone(s.icone, { taille: 14, classe: 'sous-poste-icone' }) : null, h('span', { class: 'sous-poste-texte' }, abrege && !s.fiche ? nomAffiche(complet) : complet));
    const croix = s.fiche ? null
      : h('button', { type: 'button', class: 'sous-poste-fermer', 'aria-label': `Fermer l’onglet ${complet}`, dataset: { role: 'fermer-sous-poste', sous: s.cle }, onclick: () => surFermer(poste.cle, s.cle) }, icone('x', { taille: 12 }));
    return h('div', { class: `sous-poste-cadre${actif ? ' actif' : ''}`, role: 'presentation', dataset: { cadreSous: s.cle } }, lienSous, croix);
  }

  function dessiner(abrege = false) {
    const items = elements();
    noeuds = items.map((s) => fabriquer(s, abrege));
    liste.replaceChildren(...noeuds);
    liste.setAttribute('aria-label', `Sous-onglets de ${poste.titre}`);
  }

  // Mesure toute la rangée (rien de caché) : si elle déborde, noms coupés à 12 caractères, puis ce qui ne tient toujours pas va dans « ▾ N autres » (le sous-onglet actif reste visible).
  function repartirLigne() {
    if (!poste) return;
    for (const n of noeuds) n.hidden = false;
    autres.hidden = true;
    caches = [];
    const dispo = disponible();
    if (!dispo) { majBouton(); return; } // barre non affichée (mode application) : rien à répartir
    let largeurs = noeuds.map((n) => n.getBoundingClientRect().width);
    if (largeurs.reduce((a, b) => a + b, 0) > dispo) {
      dessiner(true);
      largeurs = noeuds.map((n) => n.getBoundingClientRect().width);
    }
    autres.hidden = false; autres.textContent = '▾ 99 autres';
    const largeurBouton = autres.getBoundingClientRect().width;
    autres.hidden = true;
    const iActif = elements().findIndex(estActif);
    const { caches: c } = repartir(largeurs, iActif, dispo, largeurBouton);
    caches = c;
    noeuds.forEach((n, i) => { n.hidden = c.includes(i); });
    majBouton();
  }

  function disponible() {
    const style = getComputedStyle(element);
    return element.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
  }

  function majBouton() {
    autres.hidden = caches.length === 0;
    if (caches.length === 0) { fermerMenu?.(); return; }
    autres.textContent = `▾ ${caches.length} ${caches.length === 1 ? 'autre' : 'autres'}`;
    autres.setAttribute('aria-label', `${caches.length} ${caches.length === 1 ? 'autre sous-onglet' : 'autres sous-onglets'}`);
  }

  autres.addEventListener('click', () => {
    if (autres.getAttribute('aria-expanded') === 'true') { fermerMenu?.(); return; }
    const items = caches.map((i) => elements()[i]).filter(Boolean).map((s) => ({ libelle: s.titre.trim() === '' ? 'Sans titre' : s.titre, icone: s.icone, action: () => surChoixSousCache(s) }));
    autres.setAttribute('aria-expanded', 'true');
    fermerMenu = ouvrirMenu(autres, items, { placement: 'bas', id: 'menu-sous-postes-autres' });
  });

  let observateur = null;
  if (typeof ResizeObserver !== 'undefined') {
    observateur = new ResizeObserver(() => { if (poste) { dessiner(false); repartirLigne(); } });
    observateur.observe(element);
  }

  return {
    element,
    maj(nouveau) {
      poste = nouveau && nouveau.fiche ? nouveau : null;
      element.hidden = !poste;
      if (!poste) { liste.replaceChildren(); autres.hidden = true; caches = []; noeuds = []; fermerMenu?.(); return; }
      dessiner(false);
      repartirLigne();
    },
    recalculer() { if (poste) { dessiner(false); repartirLigne(); } },
    arreter() { observateur?.disconnect(); observateur = null; fermerMenu?.(); },
  };
}
