// Code partagé des modules Achats (négociation des hausses, partie 2, 02/12/2026) : QUI a fait un geste et QUAND, écrits de la même façon partout (« par toi le 04/12 »),
// et le prix envoyé à la porte. DÉPLACÉS tels quels de js/modules/tableauachats/hausses-logique.js (qui les redonne à l'identique : aucun appelant ne change), pour que la page
// d'une facture (module Factures) s'en serve sans importer le dossier d'un autre module. LOGIQUE PURE : aucune base, aucun écran.

const arrondi = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
/** Le prix envoyé à la porte (relecture Fable B3) : arrondi à 4 décimales ; la base compare avec une tolérance de 0,0001. */
export const prixEnvoye = (n) => arrondi(n, 4);
/** Même prix à 4 décimales près (0,0001 de tolérance, comme la base). */
export const memePrix = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(arrondi(a, 4) - arrondi(b, 4)) <= 0.0001 + 1e-9;

/** Jour de Paris d'un horodatage (AAAA-MM-JJ) ; une date sans heure reste telle quelle. */
export function jourParis(v) {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
}
/** « JJ/MM » d'un horodatage, à l'heure de Paris. */
export const jjmm = (v) => { const j = jourParis(v); return j ? `${j.slice(8, 10)}/${j.slice(5, 7)}` : ''; };
/** « JJ/MM/AA », même règle (ici et non dans cout-hausses-mots.js : ce fichier-là n'est pas chargé au démarrage). */
export const jjmmaa = (v) => { const j = jourParis(v); return j ? `${jjmm(v)}/${j.slice(2, 4)}` : ''; };

/** Prénom tiré d'une adresse : la partie avant « @ », coupée au premier point, tiret ou chiffre, avec une majuscule (« prenom.nom@… » → « Prenom »). */
export function prenomDe(email) {
  const e = String(email ?? '').trim().toLowerCase();
  const local = e.includes('@') ? e.slice(0, e.indexOf('@')) : '';
  const debut = local.split(/[._\-+0-9]/)[0];
  return debut ? debut.charAt(0).toUpperCase() + debut.slice(1) : 'quelqu’un';
}
/** « par toi » si c'est la personne connectée (sans tenir compte des majuscules), sinon « par <prénom> ». */
export function parQui(decidePar, moi) {
  const q = String(decidePar ?? '').trim().toLowerCase();
  if (moi && q && q === String(moi).trim().toLowerCase()) return 'par toi';
  return `par ${prenomDe(q)}`;
}
