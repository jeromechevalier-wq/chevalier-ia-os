// Périodes toutes faites pour les filtres « Du / Au » (demande du propriétaire, 08/12/2026) : un menu qui remplit les deux dates d'un coup.
// Ordre : Personnalisé, Aujourd'hui, Hier, Semaine courante, Semaine précédente, Mois courant, Mois précédent, 12 derniers mois, Année courante.
// Semaine = lundi à dimanche. Toutes les dates sont calculées en HEURE LOCALE (jamais par `toISOString`, qui décale d'un jour) et écrites AAAA-MM-JJ.
// Pas d'« Exercice comptable » : le début d'exercice n'est pas connu. Aucun appel réseau, aucune valeur enregistrée : le menu ne fait que remplir les champs.
import { h } from './ui.js';

export const PERSONNALISE = 'personnalise';

/** Choix du menu, dans l'ordre d'affichage. */
export const PERIODES = Object.freeze([
  Object.freeze({ cle: PERSONNALISE, libelle: 'Personnalisé' }),
  Object.freeze({ cle: 'aujourdhui', libelle: 'Aujourd’hui' }),
  Object.freeze({ cle: 'hier', libelle: 'Hier' }),
  Object.freeze({ cle: 'semaine', libelle: 'Semaine courante' }),
  Object.freeze({ cle: 'semaine_precedente', libelle: 'Semaine précédente' }),
  Object.freeze({ cle: 'mois', libelle: 'Mois courant' }),
  Object.freeze({ cle: 'mois_precedent', libelle: 'Mois précédent' }),
  Object.freeze({ cle: 'douze_mois', libelle: '12 derniers mois' }),
  Object.freeze({ cle: 'annee', libelle: 'Année courante' }),
]);

const deux = (n) => String(n).padStart(2, '0');
/** Date locale → « AAAA-MM-JJ ». */
export const jourTexte = (d) => `${String(d.getFullYear()).padStart(4, '0')}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
/** Midi local : à l'abri des changements d'heure pour les additions de jours. */
const jour = (annee, mois, j) => new Date(annee, mois, j, 12, 0, 0, 0);
const derniereJourDuMois = (annee, mois) => new Date(annee, mois + 1, 0).getDate();

/**
 * Plage `{ du, au }` (AAAA-MM-JJ) d'une période pour le jour `maintenant` (date locale). `null` pour « Personnalisé » ou une clé inconnue.
 * « 12 derniers mois » = 12 mois glissants : de la veille-d'il-y-a-un-an (lendemain du même quantième l'an passé) à aujourd'hui, bornes comprises.
 */
export function calculerPeriode(cle, maintenant = new Date()) {
  const a = maintenant.getFullYear();
  const m = maintenant.getMonth();
  const j = maintenant.getDate();
  const auj = jour(a, m, j);
  const plage = (d, f) => ({ du: jourTexte(d), au: jourTexte(f) });
  const lundi = jour(a, m, j - ((auj.getDay() + 6) % 7)); // dimanche (0) → 6 jours en arrière
  switch (cle) {
    case 'aujourdhui': return plage(auj, auj);
    case 'hier': { const d = jour(a, m, j - 1); return plage(d, d); }
    case 'semaine': return plage(lundi, jour(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() + 6));
    case 'semaine_precedente': return plage(jour(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() - 7), jour(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() - 1));
    case 'mois': return plage(jour(a, m, 1), jour(a, m, derniereJourDuMois(a, m)));
    case 'mois_precedent': { const p = new Date(a, m - 1, 1); return plage(jour(p.getFullYear(), p.getMonth(), 1), jour(p.getFullYear(), p.getMonth(), derniereJourDuMois(p.getFullYear(), p.getMonth()))); }
    case 'douze_mois': {
      // Même quantième l'an dernier (le 29 février devient le 28 si l'année passée n'est pas bissextile), plus un jour.
      const quantieme = Math.min(j, derniereJourDuMois(a - 1, m));
      return plage(jour(a - 1, m, quantieme + 1), auj);
    }
    case 'annee': return plage(jour(a, 0, 1), jour(a, 11, 31));
    default: return null;
  }
}

/** Clé de la période qui correspond exactement à ces deux dates, sinon « personnalisé » (dates vides comprises). */
export function periodeCorrespondante(du, au, maintenant = new Date()) {
  if (!du || !au) return PERSONNALISE;
  for (const p of PERIODES) {
    if (p.cle === PERSONNALISE) continue;
    const x = calculerPeriode(p.cle, maintenant);
    if (x && x.du === du && x.au === au) return p.cle;
  }
  return PERSONNALISE;
}

/**
 * Menu déroulant « Période » à poser au-dessus de deux champs date. `lire()` rend `{ de, a }` (valeurs courantes des champs), `ecrire(de, a)` les remplit
 * et prévient l'écran (comme si l'utilisateur les avait tapées). Rend `{ element, majDepuisChamps() }` : à appeler quand un champ est modifié à la main
 * (le menu repasse alors sur « Personnalisé »). Choisir « Personnalisé » ne touche pas aux dates.
 */
export function menuPeriodes({ libelle = 'Période', de = '', a = '', ecrire, maintenant = () => new Date(), exclure = [] }) {
  // `exclure` (H2, 18/12/2026) : des périodes que ce menu ne propose pas (écrans Historique : « 12 derniers mois » et « Année courante » dépassent 92 jours). Les autres écrans gardent le menu complet.
  const choix = h('select', { class: 'champ champ-periode', 'aria-label': `${libelle} : période toute faite`, dataset: { role: 'periode-prete' } },
    PERIODES.filter((p) => !exclure.includes(p.cle)).map((p) => h('option', { value: p.cle }, p.libelle)));
  choix.value = periodeCorrespondante(de, a, maintenant());
  choix.addEventListener('change', () => {
    const x = calculerPeriode(choix.value, maintenant());
    if (x) ecrire(x.du, x.au);
  });
  return {
    element: h('label', { class: 'bloc-champ periode-prete' }, h('span', { class: 'etiquette-borne' }, 'Période'), choix),
    /** Après une saisie à la main (ou un vidage) : « Personnalisé », sauf si les dates tombent pile sur une période. */
    majDepuisChamps: (du, au) => { choix.value = periodeCorrespondante(du, au, maintenant()); },
    choix,
  };
}
