// Filtres enregistrés : logique pure (règle 5 des vues table, Jérôme, 29/11/2026, docs/consignes-ui.md « Sortes de vues »).
// Les filtres vivent toujours au même endroit et dans le même format : crm_parametres/filtres = { version: 2, items: [{ id, nom, liste, criteres, ordre }] }.
// Seul ajout, FACULTATIF : `proprietaire` (adresse e-mail de la personne qui a créé le filtre). Un filtre est à la personne seule ;
// un filtre sans `proprietaire` (tous ceux d'avant le 29/11/2026) reste lisible par tous : aucune migration de données.
import { normaliser } from './logique.js';

/** Liste d'un filtre : absente = « affaires » (les tout premiers filtres n'avaient pas ce champ). */
export const listeDuFiltre = (f) => f?.liste || 'affaires';

/** Vrai si `f` est visible par la personne `email` : un filtre sans propriétaire (ancien) est visible par tous. */
export const estAMoi = (f, email) => !f?.proprietaire || (!!email && String(f.proprietaire).toLowerCase() === String(email).toLowerCase());

/** Les filtres de cette liste que la personne voit, dans l'ordre enregistré. */
export function filtresVisibles(filtres = [], liste, email) {
  return (filtres || []).filter((f) => f && listeDuFiltre(f) === liste && estAMoi(f, email));
}

/** Forme stable d'un jeu de critères (clés triées, tableaux triés) : sert à reconnaître le filtre en cours. */
function stable(v) {
  if (Array.isArray(v)) return [...v].map(stable).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
  return v;
}
export const memesCriteres = (a, b) => JSON.stringify(stable(a ?? {})) === JSON.stringify(stable(b ?? {}));

/** Le filtre visible dont les critères (complétés) sont exactement ceux en cours, ou null. */
export function filtreEnCours(visibles, criteres, completer = (c) => c) {
  const courant = completer(criteres);
  return visibles.find((f) => memesCriteres(completer(f.criteres || {}), courant)) || null;
}

/**
 * Texte de la liste « Filtre : <nom> ▾ ». `aDesFiltres` : vrai si un critère autre que la recherche est posé.
 * Un filtre enregistré reconnu : son nom ; aucun critère : « aucun » ; des critères qui ne sont pas un filtre enregistré : « non enregistré ».
 */
export function libelleChoix(enCours, aDesFiltres) {
  if (enCours) return `Filtre : ${enCours.nom}`;
  return aDesFiltres ? 'Filtre : non enregistré' : 'Filtre : aucun';
}

/** Contrôle d'un nom : vide ou déjà pris (sans casse ni accents) parmi les filtres visibles de la liste. `idExclu` : le filtre qu'on renomme. */
export function erreurNom(nom, visibles, idExclu = null) {
  const n = String(nom ?? '').replace(/\s+/g, ' ').trim();
  if (!n) return 'Le nom du filtre est obligatoire.';
  if (visibles.some((f) => f.id !== idExclu && normaliser(f.nom) === normaliser(n))) return 'Un filtre porte déjà ce nom.';
  return null;
}

/** Nouveau filtre : { id, nom, liste, criteres, ordre } + `proprietaire` si l'adresse est connue. */
export function nouveauFiltre({ nom, liste, criteres, filtres = [], email = '', suffixe = '' }) {
  const n = String(nom).replace(/\s+/g, ' ').trim();
  const id = `${normaliser(n).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'filtre'}_${suffixe}`;
  return { id, nom: n, liste, criteres, ordre: filtres.length + 1, ...(email ? { proprietaire: email } : {}) };
}

/** Tous les filtres (ceux des autres compris) après renommage, mise à jour des critères ou suppression d'UN filtre. Les autres ne bougent pas. */
export const renommerFiltre = (filtres, id, nom) => filtres.map((f) => (f.id === id ? { ...f, nom: String(nom).replace(/\s+/g, ' ').trim() } : f));
export const majCriteresFiltre = (filtres, id, criteres) => filtres.map((f) => (f.id === id ? { ...f, criteres } : f));
export const supprimerFiltre = (filtres, id) => filtres.filter((f) => f.id !== id);

/** « Annuler » après un retrait (filtre ou autre liste des Réglages) : remet `retire` à la place `index` dans la liste d'AUJOURD'HUI, sans perdre ce qui a changé depuis. Déjà là : liste inchangée. */
export function remettreALaPlace(liste, retire, index) {
  const cle = (x) => x?.id ?? x;
  if (liste.some((x) => cle(x) === cle(retire))) return liste;
  const nouvelle = [...liste];
  nouvelle.splice(Math.min(Math.max(index, 0), nouvelle.length), 0, retire);
  return nouvelle;
}

/** Message de confirmation de la suppression (règle du 29/11 : ce qui va se passer, puis « Tu confirmes ? » ; jamais de mention d'un bouton). */
export const messageSuppression = (nom) => `Le filtre « ${nom} » sera retiré de ta liste de filtres. Tes fiches ne changent pas. Tu confirmes\u00a0?`;

/** Raison affichée quand « Enregistrer ce filtre » est grisé. */
export const RAISON_SANS_CRITERE = 'Choisis au moins un critère pour pouvoir enregistrer un filtre.';
