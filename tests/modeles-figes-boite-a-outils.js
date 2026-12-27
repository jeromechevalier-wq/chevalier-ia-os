// MODÈLES FIGÉS de la boîte à outils (PR 1B, 27/12/2026). Les tests C1.2 comparent chaque brique à son modèle d'origine.
// Visites et Échéances appellent maintenant la brique : leur ancien code n'existe plus dans js/. Il est gardé ICI, recopié tel quel de l'origine
// (commit d3604abbe), pour que la comparaison reste une vraie comparaison, et non la brique comparée à elle-même.
// Seul changement : ce que le module trouvait autour de lui (h, icone, l'adresse de son fichier) arrive en paramètre.
// Ce fichier ne sert qu'aux tests (formats-communs.test.js et outils-ecran.test.js). On ne le « met pas à jour » : changer ce que rend une brique est une décision écrite.

/** `dateFr` de js/modules/visites/logique.js. */
export const dateFr = (j) => (/^\d{4}-\d{2}-\d{2}/.test(j ?? '') ? `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}` : '');

/** `messageRefus` de js/modules/visites/donnees.js. */
export const messageRefus = (e) => (e?.details?.code && e.message ? e.message.replace(/\s*\[\d{3}\]$/, '') : 'La demande n’a pas abouti. Vérifie ta connexion et réessaie.');

/** La formule `UUID` de js/modules/visites/ecrans.js. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `chargement` et `carteErreur` de js/modules/visites/commun.js, avec le vrai h() et le vrai icone() de js/os/ui.js. */
export function ecranVisites(h, icone) {
  const chargement = () => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…'));

  /** Lecture en échec : le message (celui du serveur s'il en a écrit un) et « Réessayer ». */
  function carteErreur(e, message, relancer) {
    return h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } },
      h('p', {}, e?.details?.code ? messageRefus(e) : message),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: relancer }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
  }
  return { chargement, carteErreur };
}

/** `ajouterFeuille()` de js/modules/visites/ecrans.js. `adresse` : celle du fichier du module (son `import.meta.url`). */
export const feuilleVisites = (adresse) => function ajouterFeuille() {
  if (document.querySelector('link[data-visites]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/visites.css', adresse).href;
  l.dataset.visites = '1';
  document.head.append(l);
};

/** `ajouterFeuille()` de js/modules/echeances/ecrans.js (deux feuilles, dont une à repère nommé). `adresse` : celle du fichier du module. */
export const feuilleEcheances = (adresse) => function ajouterFeuille() {
  // La fiche d'une échéance est la fiche commune (classes af-… et ff-… dans css/achatsfactures-appli.css), chargée ici aussi.
  if (!document.querySelector('link[data-echeances-fiche]')) {
    const f = document.createElement('link');
    f.rel = 'stylesheet';
    f.href = new URL('../../../css/achatsfactures-appli.css', adresse).href;
    f.dataset.echeancesFiche = '1';
    document.head.append(f);
  }
  if (document.querySelector('link[data-echeances]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/echeances.css', adresse).href;
  l.dataset.echeances = '1';
  document.head.append(l);
};

// ---- PR 1C : modèles d'écrans passés à leur tour sur la brique (recopiés tels quels de l'origine, commit 829139a10).

/** L'attente en forme « page » de js/modules/crm/affaires.js. */
export const chargementPage = (h) => h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }));

/** `ajouterFeuille(nom)` de js/modules/reseauxsociaux/ecrans.js : repère commun, la valeur porte le nom de la feuille. */
export const feuilleReseaux = (adresse) => function ajouterFeuille(nom) {
  if (document.querySelector(`link[data-reseauxsociaux="${nom}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../../css/${nom}.css`, adresse).href;
  l.dataset.reseauxsociaux = nom;
  document.head.append(l);
};

/** `ajouterFeuille()` de js/modules/courrier/ecrans.js : deux feuilles sous un même repère. */
export const feuilleCourrier = (adresse) => function ajouterFeuille() {
  if (document.querySelector('link[data-courrier]')) return;
  for (const nom of ['achatsfournisseurs', 'courrier']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, adresse).href;
    l.dataset.courrier = nom;
    document.head.append(l);
  }
};

/** `ajouterFeuilleHistorique()` de js/os/historique-gabarit.js : le repère et sa valeur ne sont pas le nom de la feuille. */
export const feuilleHistorique = (adresse) => function ajouterFeuilleHistorique() {
  if (document.querySelector('link[data-feuille-historique]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../css/historique-gabarit.css', adresse).href;
  l.dataset.feuilleHistorique = 'historique';
  document.head.append(l);
};
