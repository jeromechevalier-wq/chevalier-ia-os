// Module « Visites » : petits morceaux d'écran communs à la liste et au compte rendu.
import { h, icone } from '../../os/ui.js';
import { personneMaison } from '../../os/comptes-maison.js';
import { ETATS } from './logique.js';
import { messageRefus } from './donnees.js';

/** « Faite par » : le nom écrit dans l'espace, sinon l'e-mail. */
export const nomDe = (email) => personneMaison(email)?.nom || email || '';

export const pastilleEtat = (etat) => h('span', { class: `vis-etat vis-etat-${etat === 'relue' ? 'relue' : 'a-relire'}`, dataset: { role: 'etat', etat } }, ETATS[etat] ?? ETATS.a_relire);

export const chargement = () => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement…'));

/** Lecture en échec : le message (celui du serveur s'il en a écrit un) et « Réessayer ». */
export function carteErreur(e, message, relancer) {
  return h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } },
    h('p', { class: 'vis-texte-erreur' }, e?.details?.code ? messageRefus(e) : message),
    h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: relancer }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
}
