// L'état de l'accès à la base pour l'écran Courrier (connexion non réglée, badge à renouveler, réglages illisibles) : même texte et mêmes boutons que les modules Achats
// (texte commun de achatscommun/etat.js : ce dossier n'est pas un module, aucun module n'en exige un autre).
import { h, icone, remplir } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { texteAcces } from '../achatscommun/etat.js';

const ICONES = { 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };

/** Dessine l'état (autre que « connecte ») dans `zone` ; `relancer(forcer)` relit l'accès. */
export function dessinerAcces(zone, etat, relancer) {
  const alerte = etat !== 'non-regle';
  const bouton = (libelle, forcer) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  remplir(zone, h('section', { class: 'carte-section', role: alerte ? 'alert' : 'status', dataset: { role: 'courrier-acces', etat } },
    h('p', { class: alerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES[etat] ?? 'triangle-alert', { taille: 18 })), h('span', {}, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-petit bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer', false) : null));
}

/** Zone « chargement » et zone « erreur de chargement » (texte de §9 + Réessayer), communes à la liste et à l'écran de tri. */
export const zoneChargement = (texte) => h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, texte));
export function zoneErreur(texte, relancer, libelle) {
  return h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } },
    h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), ' ', texte),
    h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'reessayer' }, onclick: relancer }, icone('refresh-cw', { taille: 16 }), libelle));
}
