// Code partagé des modules Achats : formats d'affichage des prix et des montants (français). LOGIQUE PURE : aucune dépendance au navigateur.
// Déplacé depuis tableauachats/formats.js (D16, 30/11/2026) pour servir aussi à la courbe des prix de la fenêtre « Groupe » des Articles ; tableauachats/formats.js le réexporte.
const NBSP = ' '; // espace insécable avant « € » et « % »
const euros0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const euros2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const entier = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const decimal1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const prixFin = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const decimal2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Une valeur de la base devient un nombre, ou `null` si elle est vide ou illisible (jamais 0 inventé). */
export function nombre(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Dans un FICHIER, un prix non nul qui s'écrirait « 0,00 » garde 4 décimales (la même règle que le format « prix » à l'écran). */
export const prixCsv = (n) => (typeof n === 'number' && n !== 0 && Math.abs(n) < 0.005 ? { nombre: n, decimales: 4 } : n);
/** Coefficient ou contenu dans un fichier : 2 décimales, ou autant qu'il en faut pour ne pas changer la valeur (6 au plus). */
export const sansPerteCsv = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return n;
  let d = 2;
  while (d < 6 && Math.abs(n - Number(n.toFixed(d))) > 1e-12) d += 1;
  return d === 2 ? n : { nombre: n, decimales: d };
};

/** Les abréviations des mois, les mêmes partout (format `mois_court`, axes des graphiques) : « janv. », « févr. », « sept. »… jamais un nom coupé à 3 lettres. */
export const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** Date « AAAA-MM-JJ » (sans fuseau) : le jour reste celui écrit, jamais décalé. */
function jourEcrit(v) {
  const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return x ? { a: x[1], m: Number(x[2]), j: x[3] } : null;
}

export function formater(v, f = 'texte') {
  if (f === 'texte') return v === null || v === undefined ? '' : String(v);
  if (f === 'date' || f === 'mois_court' || f === 'mois_annee') {
    const d = jourEcrit(v);
    if (!d) return v === null || v === undefined ? '' : String(v);
    if (f === 'date') return `${d.j}/${String(d.m).padStart(2, '0')}/${d.a}`;
    if (f === 'mois_court') return `${MOIS_COURTS[d.m - 1]} ${d.a.slice(2)}`;
    return `${MOIS_LONGS[d.m - 1]} ${d.a}`;
  }
  const n = nombre(v);
  if (n === null) return '';
  switch (f) {
    case 'euros0': return euros0.format(n);
    case 'euros2': return euros2.format(n);
    case 'euros_abrege': {
      const a = Math.abs(n);
      if (a >= 1_000_000) return `${decimal1.format(n / 1_000_000)}${NBSP}M€`;
      if (a >= 1_000) return `${decimal1.format(n / 1_000)}${NBSP}k€`;
      return `${entier.format(n)}${NBSP}€`;
    }
    case 'pourcent0': return `${entier.format(n)}${NBSP}%`;
    case 'pourcent1': return `${decimal1.format(n)}${NBSP}%`;
    // 131 : « pourcent2 » : deux décimales fixes, pour une hausse de quelques centièmes de pour cent (« +0,01 % »).
    case 'pourcent2': return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}${NBSP}%`;
    case 'entier': return entier.format(n);
    case 'decimal2': return decimal2.format(n);
    // Décision de Jérôme (30/11/2026) : dans les écrans Achats, un prix s'écrit avec 2 décimales (plus de « 3,534 € »). Seul un prix non nul qui s'écrirait
    // « 0,00 € » (moins d'un demi-centime : 0,002 € la vis) garde jusqu'à 4 décimales.
    case 'prix': return n !== 0 && Math.abs(n) < 0.005 ? prixFin.format(n) : euros2.format(n);
    // 131 : « prix4 » : jusqu'à 4 décimales (2 au moins), pour la phrase d'une hausse de quelques millièmes (« 0,34 € » puis « 0,3401 € »).
    case 'prix4': return prixFin.format(n);
    case 'jours': return `${decimal1.format(n)}${NBSP}${Math.abs(n) <= 1 ? 'jour' : 'jours'}`;
    default: return String(v);
  }
}

/** Variation en % entre deux périodes ; `null` si la période précédente est à 0 ou vide (jamais d'infini). */
export function variation(actuel, precedent) {
  if (actuel === null || precedent === null || actuel === undefined || precedent === undefined || precedent === 0) return null;
  return ((actuel - precedent) / Math.abs(precedent)) * 100;
}
