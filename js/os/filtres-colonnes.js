// Filtres par colonne d'une « vue table » (règles de Jérôme du 29/11/2026, A39) : chaque colonne se filtre selon son type, dans la fenêtre « Filtres »,
// un groupe par colonne, dans l'ordre des colonnes. Ce fichier donne les types de groupes qui n'existaient pas encore et l'entonnoir des en-têtes :
//  - « contient » (texte) : un champ ; la colonne garde les lignes dont le texte contient ce qui est tapé ;
//  - « montant » : « de … à … » (deux champs en euros) ;
//  - « date » : « du … au … » (deux champs de date) ;
//  - « oui/non » : Tous / Oui / Non.
// Les valeurs (3 ou moins : cases en ligne ; plus de 3 : js/os/liste-a-cases.js) restent dans chaque fenêtre. Chaque groupe porte `data-groupe` (sa clé) et `data-type`.
// Utilisé par la fenêtre commune (js/modules/crm/filtres.js) et par les fenêtres propres aux modules Achats (qui n'importent pas le CRM). Aucun appel réseau ici.
import { h, icone } from './ui.js';
import { menuPeriodes } from './periodes.js';

/** Types de groupes ajoutés le 29/11/2026 (A39). */
export const TYPES_GROUPES_COLONNE = Object.freeze(['contient', 'montant', 'date', 'ouinon']);

let numero = 0;

const cadre = (cle, type, libelle, ...enfants) => h('fieldset', { class: `groupe-cases groupe-colonne groupe-${type}`, dataset: { groupe: cle, type } },
  h('legend', { class: 'etiquette' }, libelle), ...enfants);

/** Groupe « contient » : un champ texte. `surChange(texte)` à chaque frappe. */
export function groupeContient({ cle, libelle, valeur = '', surChange = () => {}, cleChamp = cle }) {
  const champ = h('input', { type: 'text', class: 'champ', value: valeur, placeholder: 'Contient…', autocomplete: 'off', 'aria-label': `${libelle} : contient`, dataset: { cle: cleChamp },
    oninput: (e) => surChange(e.target.value) });
  return cadre(cle, 'contient', libelle, h('div', { class: 'filtre-contient' }, champ));
}

/** Petit texte gris sous un groupe « de … à … » / « du … au … » dont les bornes sont inversées (relecture Fable du 29/11/2026). */
export const TEXTE_BORNES_INVERSEES = Object.freeze({ montant: '« De » doit être plus petit que « À »', date: '« Du » doit être avant « Au »' });

/** Nombre lu dans un champ de montant (« 100 », « 100,50 », « 1 000 ») ou null. */
const nombreSaisi = (v) => {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Vrai quand les deux bornes sont remplies et que « de » est après « à » (dates AAAA-MM-JJ comparées comme textes ; montants comme nombres). */
export function bornesInversees(type, de, a) {
  if (type === 'date') return typeof de === 'string' && typeof a === 'string' && de !== '' && a !== '' && de > a;
  const x = nombreSaisi(de);
  const y = nombreSaisi(a);
  return x !== null && y !== null && x > y;
}

/**
 * Groupe « de … à … » (`type: 'montant'`, en euros) ou « du … au … » (`type: 'date'`, AAAA-MM-JJ). Les deux bornes sont facultatives.
 * `surChange({ de, a })` à chaque changement ; `cles` : `data-cle` des deux champs (par défaut `<cle>De` et `<cle>A`).
 */
export function groupeIntervalle({ type, cle, libelle, de = '', a = '', surChange = () => {}, cles = null, texte = false }) {
  const date = type === 'date';
  // `texte` (dates seulement) : champs « jj/mm/aaaa » au lieu du champ date du navigateur ; les valeurs rendues restent AAAA-MM-JJ (une saisie impossible vaut « vide »).
  const enTexte = date && texte;
  const montrer = (v) => (enTexte && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : v);
  const lire = (v) => {
    if (!enTexte) return v;
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(v);
    if (!m) return '';
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const d = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : '';
  };
  const cleDe = cles?.de ?? `${cle}De`;
  const cleA = cles?.a ?? `${cle}A`;
  let valeurs = { de, a };
  const attributs = enTexte ? { type: 'text', placeholder: 'jj/mm/aaaa', inputmode: 'numeric', autocomplete: 'off' } : date ? { type: 'date' } : { type: 'number', step: '0.01', inputmode: 'decimal' };
  const champDe = h('input', { ...attributs, class: 'champ', value: montrer(de), 'aria-label': `${libelle} : ${date ? 'du' : 'de'}`, dataset: { cle: cleDe } });
  const champA = h('input', { ...attributs, class: 'champ', value: montrer(a), 'aria-label': `${libelle} : ${date ? 'au' : 'à'}`, dataset: { cle: cleA } });
  const avertissement = h('p', { class: 'aide filtre-bornes-inversees', role: 'status', dataset: { role: 'bornes-inversees' }, hidden: true }, TEXTE_BORNES_INVERSEES[date ? 'date' : 'montant']);
  const bornes = () => {
    avertissement.hidden = !bornesInversees(type, valeurs.de, valeurs.a);
    if (!date || enTexte) return;
    champA.min = valeurs.de || ''; champDe.max = valeurs.a || '';
  };
  // Dates seulement : un menu de périodes toutes faites (Aujourd'hui, Mois courant…) remplit les deux champs. Modifier une date à la main repasse sur « Personnalisé » (si elle ne tombe pas pile sur une période).
  let menu = null;
  const changer = () => { valeurs = { de: lire(champDe.value), a: lire(champA.value) }; bornes(); menu?.majDepuisChamps(valeurs.de, valeurs.a); surChange({ ...valeurs }); };
  if (date) {
    menu = menuPeriodes({ libelle, de, a, ecrire: (du, au) => {
      // Les deux min/max sont levés avant d'écrire : une ancienne borne ne doit pas faire refuser la nouvelle valeur.
      champDe.max = ''; champA.min = ''; champDe.value = montrer(du); champA.value = montrer(au); changer();
    } });
  }
  champDe.addEventListener('change', changer);
  champA.addEventListener('change', changer);
  if (!date) { champDe.addEventListener('input', changer); champA.addEventListener('input', changer); }
  bornes();
  const unite = date ? null : h('span', { class: 'filtre-unite', 'aria-hidden': 'true' }, '€');
  return cadre(cle, type, libelle, menu?.element ?? null, h('div', { class: 'filtre-intervalle' },
    h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette-borne' }, date ? 'Du' : 'De'), h('span', { class: 'filtre-borne' }, champDe, unite)),
    h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette-borne' }, date ? 'Au' : 'À'), h('span', { class: 'filtre-borne' }, champA, unite ? unite.cloneNode(true) : null))),
    avertissement);
}

/** Groupe « Tous / Oui / Non » : `valeur` vaut '' (tous), 'oui' ou 'non'. `surChange(valeur)` au choix. */
export function groupeOuiNon({ cle, libelle, valeur = '', surChange = () => {}, cleChamp = cle, choix: choixDonnes = null }) {
  const nom = `ouinon-${++numero}`;
  const choix = choixDonnes ?? [['', 'Tous'], ['oui', 'Oui'], ['non', 'Non']]; // `choix` : d'autres mots, ou une valeur de plus ([valeur, texte], '' = tout)
  return cadre(cle, 'ouinon', libelle, h('div', { class: 'cases filtre-ouinon', role: 'radiogroup', 'aria-label': libelle },
    choix.map(([v, texte]) => h('label', { class: 'case' },
      h('input', { type: 'radio', name: nom, value: v, checked: (valeur || '') === v, dataset: { cle: cleChamp, valeur: v || 'tous' }, onchange: (e) => { if (e.target.checked) surChange(v); } }),
      texte))));
}

/**
 * Amène en vue le groupe `groupe` (sa `data-groupe`) dans le corps de la fenêtre : une liste déroulante à cases s'ouvre ; un groupe « contient », « de … à … »,
 * « du … au … » ou « oui/non » reçoit le focus sur son premier champ. Les autres groupes sont seulement amenés en vue (comportement d'avant, inchangé).
 */
export function amenerGroupe(corps, groupe) {
  const cible = [...corps.querySelectorAll('[data-groupe]')].find((el) => el.dataset.groupe === groupe);
  if (!cible) return;
  cible.scrollIntoView({ block: 'nearest' });
  const bouton = cible.querySelector('.liste-a-cases-bouton');
  if (bouton && bouton.getAttribute('aria-expanded') !== 'true') bouton.click();
  if (TYPES_GROUPES_COLONNE.includes(cible.dataset.type)) (cible.querySelector('input:checked') ?? cible.querySelector('input'))?.focus();
}

/**
 * Entonnoir d'un en-tête de colonne : ouvre la fenêtre « Filtres » sur le groupe de la colonne (`auClic(colonne)`). En couleur quand la colonne est filtrée.
 * C'est un bouton à part du bouton de tri (cliquer l'entonnoir ne trie pas).
 */
export function entonnoirColonne({ colonne, libelle, filtree = false, auClic }) {
  const texte = filtree ? `Filtrer la colonne ${libelle} (filtre posé)` : `Filtrer la colonne ${libelle}`;
  return h('button', {
    type: 'button', class: `bouton-icone entonnoir-colonne${filtree ? ' est-filtree' : ''}`, dataset: { action: 'filtrer-colonne', colonne, filtree: filtree ? 'oui' : 'non' },
    'aria-label': texte, title: texte,
    onclick: (e) => { e.stopPropagation(); auClic(colonne); },
    onkeydown: (e) => e.stopPropagation(),
  }, icone('funnel', { taille: 14 }));
}
