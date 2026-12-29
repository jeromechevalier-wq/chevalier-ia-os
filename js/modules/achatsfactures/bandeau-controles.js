// Le bandeau d'une facture qui compte avec un contrôle allumé (29/12/2026, dessin validé par le propriétaire). Seulement la mise en forme : la règle (quand, quels points, quelle
// couleur) vient d'`alerteComptee` (pastilles.js), la même que le triangle de la liste. Les phrases des points sont posées en TEXTE (h()), jamais en HTML.
import { h, icone } from '../../os/ui.js';

export const titreBandeauControles = (n) => `Cette facture compte, mais ${n} contrôle${n > 1 ? 's sont allumés' : ' est allumé'}.`;

/** La zone du bandeau, toujours rendue (cachée sans alerte) pour être remplacée sur place après un acquittement. `rejeter` null : pas de bouton d'écriture. */
export function dessinerBandeauControles(alerte, { voir, rejeter = null, occupe = false, nomRejeter = '' } = {}) {
  const points = alerte?.points ?? [];
  return h('div', { hidden: !points.length, dataset: { role: 'zone-controle-allume' } }, points.length ? h('section', { class: 'bandeau-controles', role: 'status', dataset: { role: 'bandeau-controles', niveau: alerte.rouge ? 'rouge' : 'orange' } },
    icone('triangle-alert', { taille: 20 }),
    h('div', { class: 'bandeau-controles-texte' }, h('p', { class: 'bandeau-controles-titre' }, titreBandeauControles(points.length)),
      points.map((p) => h('p', { dataset: { role: 'point-allume' } }, p.message))),
    h('div', { class: 'groupe-boutons' },
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'voir-controle' }, onclick: () => voir() }, 'Voir le contrôle'),
      rejeter ? h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, occupe: false, exclusifs: 'decision', 'aria-label': nomRejeter, dataset: { action: 'rejeter-bandeau' }, onclick: () => rejeter() },
        icone('x', { taille: 16 }), 'Rejeter la facture') : null)) : null);
}
