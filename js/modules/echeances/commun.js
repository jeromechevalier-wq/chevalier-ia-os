// Module Échéances : petits morceaux d'écran communs.
import { h, icone, toast } from '../../os/ui.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { texteAcces } from '../achatscommun/etat.js';
import { lien } from '../../os/router.js';
import { aFaire } from './logique.js';
import { TEXTE_PAS_INSTALLE, estPasInstalle, messageRefus } from './donnees.js';

export function pastille(l) {
  const p = aFaire(l);
  return h('span', { class: `ech-pastille ech-${p.genre}`, dataset: { role: 'a-faire', genre: p.genre } }, p.texte);
}
export const marqueTest = (l) => (l?.test ? [' ', etiquetteTest()] : null);

export const chargement = (texte = 'Chargement…') => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte));
export const boutonReessayer = (surClic) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: surClic }, icone('refresh-cw', { taille: 16 }), 'Réessayer');

/** Lecture en échec : pas installé, ou le message demandé et « Réessayer ». */
export function carteErreur(e, message, relancer) {
  const absent = estPasInstalle(e);
  return h('div', { class: 'etat-vide carte-section', role: absent ? 'status' : 'alert', dataset: { etat: absent ? 'pas-installe' : 'erreur' } },
    h('p', {}, absent ? TEXTE_PAS_INSTALLE : message), absent ? null : boutonReessayer(relancer));
}
export function carteAcces(etat, relancer) {
  return h('section', { class: 'carte-section', role: 'status', dataset: { etat: 'acces', acces: etat } }, h('p', {}, texteAcces(etat)),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, 'Ouvrir la connexion à la base') : boutonReessayer(() => relancer(true)));
}

/** « … · Annuler » pendant 8 secondes. */
export function toastAnnuler(message, annuler, apres = () => {}) {
  toast(message, { duree: 8000, action: { libelle: 'Annuler', surClic: async () => {
    try { await annuler(); } catch (e) { toast(messageRefus(e), { type: 'erreur', duree: 8000 }); }
    apres();
  } } });
}
export const direErreur = (e) => toast(messageRefus(e), { type: 'erreur', duree: 8000 });

/** Un champ étiqueté avec, dessous, la place du message de refus. */
export function champ(libelle, contenu, { role = null } = {}) {
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: role ?? '' } });
  const element = h('div', { class: 'bloc-champ', dataset: { champ: role ?? '' } }, libelle ? h('span', { class: 'etiquette' }, libelle) : null, contenu, erreur);
  return { element, dire: (t) => { erreur.textContent = t ?? ''; erreur.hidden = !t; } };
}

/** Un interrupteur (même dessin que les Réglages). */
export function interrupteur({ actif, libelle, desactive = false, raison = null, surChangement }) {
  return h('button', { type: 'button', class: 'interrupteur', role: 'switch', 'aria-label': libelle, 'aria-checked': String(!!actif), disabled: desactive, title: raison,
    onclick: () => surChangement(!actif) }, h('span', { class: 'interrupteur-bouton' }));
}
