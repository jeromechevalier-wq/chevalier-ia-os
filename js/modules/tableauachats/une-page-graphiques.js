// Tableau de bord des achats « une page » : les OPTIONS des graphiques ECharts (la librairie de l'appli, chargée à la demande par achatscommun/graphique.js ; aucune autre librairie).
// LOGIQUE PURE : chaque fonction rend une donnée pour `setOption` (aucune chaîne exécutée), testée par node. Des barres partout, triées par l'appelant ; pas de camembert.
// Couleurs (règle du propriétaire, 23/12/2026) : la couleur d'accent de l'appli (jaune) et ses nuances, du gris pour l'année d'avant ; JAMAIS de rouge. Un budget à 90 % ou plus
// est d'un jaune nettement plus foncé ; « encore à contrôler » est hachuré.

/** Une couleur « #rgb », « #rrggbb » ou « rgb(…) » assombrie (`part` de noir, 0 à 1) ; une autre écriture est rendue telle quelle. */
export function foncer(couleur, part = 0.42) {
  const c = String(couleur ?? '').trim();
  let rvb = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) { const x = hex[1].length === 3 ? [...hex[1]].map((k) => k + k).join('') : hex[1]; rvb = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); }
  const fn = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c);
  if (fn) rvb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  if (!rvb) return c;
  return `#${rvb.map((v) => Math.round(v * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
}

/** Les couleurs des graphiques à partir de celles du thème (tableauachats/composants.js, lireCouleurs). */
export function palette(c) {
  return { jaune: c.accent, fonce: foncer(c.accent), gris: c.texte2, texte: c.texte, texte2: c.texte2, bordure: c.bordure, panneau: c.panneau, police: c.police || 'sans-serif' }; // un canvas n'hérite pas de la police de la page : on la lui donne
}

const hachures = (p) => ({ symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [3, 4], rotation: -Math.PI / 4, color: p.panneau });
/** Le style d'un morceau de barre : plein (jaune), fonce (jaune foncé : 90 % du budget ou plus), clair, gris (un an avant), hachure (encore à contrôler), vide (cadre en pointillés). */
export function styleDe(sorte, p) {
  if (sorte === 'fonce') return { color: p.fonce };
  if (sorte === 'clair') return { color: p.jaune, opacity: 0.45 };
  if (sorte === 'gris') return { color: p.gris, opacity: 0.45 };
  if (sorte === 'hachure') return { color: p.jaune, decal: hachures(p) };
  if (sorte === 'hachure-fonce') return { color: p.fonce, decal: hachures(p) };
  if (sorte === 'vide') return { color: 'transparent', borderColor: p.gris, borderWidth: 1, borderType: 'dashed' };
  return { color: p.jaune };
}

/** Hauteur d'une rangée de barres horizontales (les rangées HTML du détail s'alignent dessus). */
export const HAUTEUR_RANGEE = 44;
export const HAUTEUR_RANGEE_CASE = 34;
export const hauteurBarres = (n, rangee = HAUTEUR_RANGEE) => Math.max(1, n) * rangee;

/**
 * Barres horizontales, une rangée par ligne, la première en haut. `lignes` : [{ nom, morceaux: [{ valeur, sorte }], texte }] ; les morceaux d'une ligne s'empilent ;
 * `texte` s'écrit au bout de la barre. `noms` : les noms sont écrits par le graphique (cases de la page) ; faux : l'écran les écrit lui-même, en liens (détail).
 * `max` : la valeur du bout de l'axe (défaut : la plus grande somme) ; `repere` : { valeur } trace un trait vertical (90 % du budget) : les textes s'alignent alors à DROITE,
 * hors de la zone des barres (un second axe), pour que le trait ne soit jamais coupé par une étiquette. `epaisseur` : l'épaisseur des barres (défaut : 58 % de la rangée).
 */
export function optionBarres({ lignes, couleurs, noms = true, max = null, repere = null, largeurNoms = 150, largeurTexte = 96, epaisseur = '58%' }) {
  const p = couleurs;
  const nb = Math.max(1, ...lignes.map((l) => l.morceaux.length));
  const sommes = lignes.map((l) => l.morceaux.reduce((t, m) => t + Math.max(0, Number(m.valeur) || 0), 0));
  const bout = max ?? Math.max(1, ...sommes);
  const series = Array.from({ length: nb }, (_, i) => ({
    type: 'bar', stack: 'total', barWidth: epaisseur, silent: true, animationDuration: 300,
    data: lignes.map((l) => { const m = l.morceaux[i]; return m ? { value: Math.max(0, Number(m.valeur) || 0), itemStyle: { ...styleDe(m.sorte, p), borderRadius: 4 } } : { value: 0 }; }),
    ...(i === nb - 1 && !repere ? { label: { show: true, position: 'right', color: p.texte, fontSize: 13, fontWeight: 500, formatter: (x) => lignes[x.dataIndex]?.texte ?? '' } } : {}),
    ...(i === 0 && repere ? { markLine: { silent: true, symbol: 'none', animation: false, lineStyle: { color: p.texte, width: 2, type: 'solid', opacity: 0.55 }, label: { show: false }, data: [{ xAxis: repere.valeur }] } } : {}),
  }));
  return {
    animationDuration: 300, textStyle: { fontFamily: p.police },
    grid: { left: noms ? largeurNoms : 0, right: largeurTexte, top: 0, bottom: 0, containLabel: false },
    xAxis: { type: 'value', min: 0, max: bout, show: false },
    yAxis: [{ type: 'category', inverse: true, data: lignes.map((l) => l.nom), axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { show: noms, color: p.texte, fontSize: 13, width: largeurNoms - 12, overflow: 'truncate', margin: 10 } },
    ...(repere ? [{ type: 'category', inverse: true, position: 'right', data: lignes.map((l) => l.texte ?? ''), axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { show: true, interval: 0, color: p.texte, fontSize: 13, fontWeight: 500, width: Math.max(1, largeurTexte - 14), overflow: 'truncate', margin: 10 } }] : [])],
    tooltip: { show: false },
    series,
  };
}

/** Abréviation d'un mois pour l'axe : la première lettre (« N »), comme le dessin ; le nom complet est dans la bulle. */
const initiale = (texte) => String(texte ?? '').charAt(0).toUpperCase();
/**
 * « Achats par mois » : 12 mois complets ; par mois, une barre grise (un an avant, absente sans historique) et une barre jaune (contrôles passés) surmontée de la part
 * encore à contrôler, hachurée. Le dernier mois (celui de la case) est en jaune vif, les autres en jaune clair. `serie` : [{ mois, total, aControler, avant }], `nomsMois` :
 * le nom de chaque mois (« nov. »), `euros` : la mise en forme d'un montant (bulle).
 */
export function optionMois({ serie, nomsMois, couleurs, euros = (n) => `${Math.round(n)} €` }) {
  const p = couleurs;
  const dernier = serie.length - 1;
  const passe = (s) => Math.max(0, s.total - Math.max(0, s.aControler));
  const historique = serie.some((s) => s.avant !== null);
  return {
    animationDuration: 300, textStyle: { fontFamily: p.police },
    grid: { left: 4, right: 4, top: 8, bottom: 22, containLabel: false },
    xAxis: { type: 'category', data: serie.map((s, i) => initiale(nomsMois[i])), axisLine: { lineStyle: { color: p.bordure } }, axisTick: { show: false },
      axisLabel: { color: p.texte2, fontSize: 12, interval: 0, formatter: (v, i) => (i === dernier ? `{fort|${v}}` : v), rich: { fort: { color: p.texte, fontWeight: 500, fontSize: 12 } } } },
    yAxis: { type: 'value', show: false, min: 0 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true, backgroundColor: p.panneau, borderColor: p.bordure, textStyle: { color: p.texte, fontSize: 13 },
      formatter: (params) => {
        const i = params?.[0]?.dataIndex ?? 0; const s = serie[i];
        return [`${nomsMois[i]} : ${euros(s.total)}`, s.aControler > 0 ? `dont ${euros(s.aControler)} encore à contrôler` : null, s.avant === null ? 'Un an avant : pas encore d’historique' : `Un an avant : ${euros(s.avant)}`]
          .filter(Boolean).join('<br>');
      } },
    series: [
      ...(historique ? [{ name: 'Un an avant', type: 'bar', barGap: '12%', barMaxWidth: 22, data: serie.map((s, i) => ({ value: s.avant === null ? null : Math.max(0, s.avant), itemStyle: { ...styleDe('gris', p), opacity: i === dernier ? 0.75 : 0.45, borderRadius: [4, 4, 0, 0] } })) }] : []),
      { name: 'Contrôles passés', type: 'bar', stack: 'annee', barMaxWidth: 22, data: serie.map((s, i) => ({ value: passe(s), itemStyle: { ...styleDe(i === dernier ? 'plein' : 'clair', p), borderRadius: s.aControler > 0 ? 0 : [4, 4, 0, 0] } })) },
      { name: 'Encore à contrôler', type: 'bar', stack: 'annee', barMaxWidth: 22, data: serie.map((s) => ({ value: Math.max(0, s.aControler), itemStyle: { ...styleDe('hachure', p), borderRadius: [4, 4, 0, 0] } })) },
    ],
  };
}
