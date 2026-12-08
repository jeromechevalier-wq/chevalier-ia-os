// Aucun tableau coupé à droite (07/12/2026) : une seule règle pour TOUS les tableaux de l'application, quel que soit l'écran ou la largeur du panneau.
//  1. les nombres et les dates restent toujours sur une ligne (classe `case-nombre`) ;
//  2. si le tableau dépasse de sa boîte : mode serré (`tableau-serre` : marges réduites, titres et textes à la ligne) ;
//  3. s'il dépasse encore : les textes d'un seul bloc (adresse e-mail, référence) se coupent (`tableau-tres-serre`) ;
//  4. et si cela ne suffit toujours pas : la boîte défile (`tableau-deborde`) avec une barre toujours visible, et sa hauteur tient dans l'écran pour que la barre ne soit pas au bas d'une longue liste.
// Les styles sont à la fin de css/os.css. Aucune colonne n'est retirée.
export const BOITES = '.zone-tableau, .ta-defile, .cs-defile, .console-conformite-cadre, .journal-copie';
// Un nombre, un montant, un pourcentage ou une date, avec au besoin une courte unité (« 12 sacs », « 1 234,56 € », « +5,2 % », « 02/12/2026 »).
const NOMBRE = /^[+\-−–]?\s?\d[\d\s  .,/:]*(\s?(€|%|k€|j|h|m|m²|m2|m³|ml|kg|g|t|l|u|U)\.?(\s?(HT|TTC))?|\s[\p{L}²³]{1,6}\.?)?$/u;

export const estNombre = (texte) => {
  const t = String(texte ?? '').trim();
  return t.length > 0 && t.length <= 24 && NOMBRE.test(t);
};

function ajuster(boite) {
  if (!boite.clientWidth) return; // cachée : reprise quand elle prend une largeur
  const { scrollLeft, scrollTop } = boite;
  for (const cellule of boite.querySelectorAll('td')) cellule.classList.toggle('case-nombre', estNombre(cellule.textContent));
  boite.classList.remove('tableau-serre', 'tableau-tres-serre', 'tableau-deborde');
  const depasse = () => boite.scrollWidth > boite.clientWidth + 1;
  if (!depasse()) return;
  boite.classList.add('tableau-serre');
  if (!depasse()) return;
  boite.classList.add('tableau-tres-serre');
  if (!depasse()) return;
  boite.classList.remove('tableau-tres-serre');
  boite.classList.add('tableau-deborde');
  boite.scrollLeft = scrollLeft;
  boite.scrollTop = scrollTop;
}

/** Surveille la page : tout tableau dessiné, modifié ou redimensionné est ajusté. À appeler une fois. */
export function surveillerTableaux(racine = document.body) {
  const aFaire = new Set();
  const largeurs = new WeakMap();
  let prevu = false;
  const demander = (boite) => {
    aFaire.add(boite);
    if (prevu) return;
    prevu = true;
    requestAnimationFrame(() => {
      prevu = false;
      for (const b of aFaire) if (b.isConnected) ajuster(b);
      aFaire.clear();
    });
  };
  const tailles = new ResizeObserver((entrees) => {
    for (const { target, contentRect } of entrees) {
      const l = Math.round(contentRect.width);
      if (largeurs.get(target) === l) continue; // seule la largeur compte : nos classes changent la hauteur
      largeurs.set(target, l);
      demander(target);
    }
  });
  const prendre = (boite) => { tailles.observe(boite); demander(boite); };
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const dedans = el?.closest(BOITES);
      if (dedans) prendre(dedans);
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches(BOITES)) prendre(n);
        n.querySelectorAll(BOITES).forEach(prendre);
      }
    }
  }).observe(racine, { childList: true, subtree: true, characterData: true });
  racine.querySelectorAll(BOITES).forEach(prendre);
}
