// BOÎTE À OUTILS, partie écran (27/12/2026) : les petits morceaux d'écran que chaque module recopiait. N'importe que ui.js et formats-communs.js.
// Chaque fonction rend exactement ce que rend son modèle (mêmes classes, mêmes attributs data-, mêmes phrases) : tests/outils-ecran.test.js compare les deux.
// Le test anti-copie (tests/pas-de-copie.test.js) interdit d'en écrire une copie de plus.
import { h, icone } from './ui.js';
import { messageRefus } from './formats-communs.js';

/** `data-mon-repere` s'écrit `dataset.monRepere`. */
const cleDeRepere = (repere) => repere.replace(/-([a-z0-9])/g, (_, lettre) => lettre.toUpperCase());

/**
 * Charge une fois la feuille `css/<nom>.css` : la balise porte le repère `data-<nom>="1"`, et un second appel ne fait rien.
 * `repere` : pour les feuilles dont le repère n'est pas leur nom (par exemple `echeances-fiche` pour la feuille `achatsfactures-appli`).
 * `valeur` : quand plusieurs feuilles partagent un repère, c'est lui qui les distingue : la balise porte `data-<repere>="<valeur>"` et c'est ce couple qu'on cherche.
 * Modèle : `ajouterFeuille()` de visites/ecrans.js. L'adresse part d'ici (js/os/) : deux dossiers à remonter, là où un module en remonte trois.
 */
export function chargerFeuille(nom, { repere = nom, valeur } = {}) {
  if (document.querySelector(valeur === undefined ? `link[data-${repere}]` : `link[data-${repere}="${valeur}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../css/${nom}.css`, import.meta.url).href;
  l.dataset[cleDeRepere(repere)] = valeur ?? '1';
  document.head.append(l);
}

/**
 * Le rond de chargement. Forme « bloc » (par défaut) : le rond et son texte, « Chargement… » si rien n'est donné. Forme « page » : le rond seul ;
 * un `texte` donné y est écrit pour les lecteurs d'écran seulement (invisible).
 * Modèles : `chargement()` de visites/commun.js (bloc) et l'attente de crm/affaires.js (page).
 */
export function chargement({ forme = 'bloc', texte } = {}) {
  if (forme === 'page') return h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), texte ? h('span', { class: 'sr-only' }, texte) : null);
  return h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte ?? 'Chargement…'));
}

/** Lecture en échec : le message (celui du serveur s'il en a écrit un, sinon `message`) et « Réessayer ». Modèle : `carteErreur` de visites/commun.js. */
export function carteErreur(e, message, relancer) {
  return h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } },
    h('p', {}, e?.details?.code ? messageRefus(e) : message),
    h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: relancer }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
}

/**
 * La carte « il n'y a rien » : une phrase, et au besoin un bouton (`action`, un élément déjà fabriqué). `etat` nomme le cas dans `data-etat`
 * (« vide » par défaut ; « sans-resultat », « vide-periode »… selon l'écran). Modèle : `vide()` de visites/ecran-liste.js.
 */
export function etatVide(phrase, { action = null, etat = 'vide' } = {}) {
  return h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat } }, h('p', {}, phrase), action);
}
