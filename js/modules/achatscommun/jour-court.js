// Code partagé des modules Achats (négociation : date de référence) : une date tapée au clavier, « JJ/MM/AA », sans calendrier. LOGIQUE PURE, testée par node.
// `lireJourSaisi` (js/os/lecture-ia-logique.js) n'accepte que l'année à 4 chiffres et sert ailleurs : il ne change pas.
import { dateCourte } from './cout-hausses-mots.js';

/** « 12/06/26 », « 1/6/26 » ou « 01/06/2026 » → « 2026-06-12 »… ; null si la case est vide ; undefined si la date n'existe pas ou ne se lit pas. Deux chiffres : 20AA. */
export function lireJourCourt(texte) {
  const t = String(texte ?? '').trim();
  if (t === '') return null;
  const x = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t);
  if (!x) return undefined;
  const [jour, mois, annee] = [Number(x[1]), Number(x[2]), Number(x[3].length === 2 ? `20${x[3]}` : x[3])];
  if (annee < 2000) return undefined;
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  return d.getUTCFullYear() === annee && d.getUTCMonth() === mois - 1 && d.getUTCDate() === jour ? d.toISOString().slice(0, 10) : undefined;
}

/** « 2026-06-12 » → « 12/06/26 » (le jour écrit, jamais décalé) ; vide ou illisible : ''. */
export const jourCourt = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso ?? '')) ? dateCourte(iso) : '');
