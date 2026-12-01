// Code partagé des modules Achats : un graphique ECharts chargé à la demande depuis le dépôt (aucun réseau extérieur). Déplacé depuis tableauachats/composants.js
// (D16, 30/11/2026) pour servir aussi à la courbe des prix de la fenêtre « Groupe » des Articles ; tableauachats/composants.js le réexporte.
import { h } from '../../os/ui.js';

const chargerEcharts = () => import('../../../assets/vendor/echarts/echarts.esm.min.js');

/**
 * Un graphique ECharts (chargé à la demande). `option` est une donnée passée à `setOption` ; aucune chaîne n'est jamais exécutée.
 * `registre` : liste où l'instance s'inscrit, pour que l'écran la libère avant de se redessiner. `charger` se remplace dans les tests.
 */
export function graphique(registre, option, hauteur, titre, { charger = chargerEcharts } = {}) {
  const racine = h('div', { class: 'ta-graphique', style: { height: `${hauteur}px` }, role: 'img', 'aria-label': titre, dataset: { role: 'graphique' } });
  let vivant = true;
  const entree = { dispose() { vivant = false; racine.dataset.libere = '1'; try { entree.instance?.dispose(); } catch { /* déjà libéré */ } entree.obs?.disconnect(); } };
  registre.push(entree);
  const erreur = () => { if (vivant) racine.replaceWith(h('p', { class: 'ta-tuile-vide', role: 'status' }, 'Cette tuile n’a pas pu être dessinée.')); };
  charger().then((echarts) => {
    if (!vivant || !racine.isConnected) return;
    try {
      const ch = echarts.init(racine, undefined, { renderer: 'canvas' });
      entree.instance = ch;
      ch.setOption(option, true);
      racine.dataset.pret = '1';
      entree.obs = new ResizeObserver(() => { try { ch.resize(); } catch { /* écran quitté */ } });
      entree.obs.observe(racine);
    } catch (e) { console.warn('Graphique impossible', e?.message); erreur(); }
  }).catch((e) => { console.warn('ECharts ne se charge pas', e?.message); erreur(); });
  return racine;
}

