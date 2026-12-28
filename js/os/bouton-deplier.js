// Le bouton « Déplier ▾ / Replier ▴ » (décision du propriétaire du 27/12/2026) : LE même partout où une ligne montre ou cache ce qu'elle contient. Les deux mots sont écrits ici seulement.
// Même largeur ouvert ou fermé (rien ne glisse), mot et flèche sur une ligne, `aria-expanded`, nom lu « Déplier : <quoi> ». Style : `.bouton-deplier` (css/os.css).
// L'écran garde l'état : il rend le bouton à neuf avec `ouvert`, et remet le focus lui-même s'il redessine tout.
import { h } from './ui.js';

export function boutonDeplier({ ouvert, quoi, desactive = false, dataset = {}, surClic }) {
  const mot = ouvert ? 'Replier' : 'Déplier';
  return h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit bouton-deplier', 'aria-expanded': String(Boolean(ouvert)), 'aria-label': `${mot} : ${quoi}`, disabled: desactive, dataset, onclick: surClic },
    mot, ' ', h('span', { class: 'bouton-deplier-fleche', 'aria-hidden': 'true' }, ouvert ? '▴' : '▾'));
}
