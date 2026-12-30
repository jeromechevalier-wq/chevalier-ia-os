// AM3e (19/12/2026) : le SCHÉMA de l'Échéancier de la Trésorerie dans l'adresse du navigateur (noms de paramètres, valeurs permises, défauts du logiciel). Même mécanique que les Factures
// (js/modules/achatsfactures/adresse-schema.js, outil commun js/os/etat-adresse.js). Logique PURE. Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
// Seuls les réglages que l'écran propose déjà : la vue (« <vue> ▾ »), le mois (onglet), le tri, la recherche et les filtres de colonne. Hors adresse : « Mes vues », colonnes choisies, défilement,
// fenêtres (Ajouter, Modifier, Retirées, Doublons) et réglages par société.
// Un filtre de colonne : `<colonne>` = valeurs GARDÉES, `<colonne>_sauf` = valeurs ÉCARTÉES (« sauf »), plus la fourchette (`montant_min` / `montant_max`, `date_du` / `date_au`, `echeance_du` /
// `echeance_au`, `regle_du` / `regle_au` pour « Réglé le »). La case des lignes vides (« (sans nom) ») s'écrit `_vide`.
import { COLONNES_FILTRE, OPTIONS_TRI, CRITERE_CLASSEUR, VUES_TABLEAU, VUE_DELEGATION, VUE_DEPART, ALIAS_VUES } from './logique.js';

export const VALEUR_VIDE = '_vide';
/** Un mois d'onglet « AAAA-MM » (mois 01 à 12). */
export const moisValable = (t) => typeof t === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(t);

/** Le paramètre de chaque colonne (l'état de la colonne « ÉTAT + RÉGLÉ LE » s'appelle `etat`). */
export const PARAM_COLONNE = Object.freeze({ nom: 'nom', numero: 'numero', note: 'note', date: 'date', montant: 'montant', echeance: 'echeance', etatRegle: 'etat', par: 'par' });
/** Les paramètres de fourchette de chaque colonne qui en a une : { de, a }. */
export const PARAMS_FOURCHETTE = Object.freeze({ montant: ['montant_min', 'montant_max'], date: ['date_du', 'date_au'], echeance: ['echeance_du', 'echeance_au'], etatRegle: ['regle_du', 'regle_au'] });

const TRIS = OPTIONS_TRI.map((o) => o.id);
const VUES = [...VUES_TABLEAU.map((v) => v.id), VUE_DELEGATION.id];

/** Le schéma de l'Échéancier, dans l'ordre d'écriture de l'adresse. */
export const SCHEMA_TRESORERIE = Object.freeze([
  { cle: 'vue', param: 'vue', type: 'choix', choix: VUES, equivalents: { ...ALIAS_VUES }, defaut: VUE_DEPART },
  { cle: 'mois', param: 'mois', type: 'texte', max: 7, defaut: '' }, // vide = le mois courant (celui que le serveur choisit)
  { cle: 'tri', param: 'tri', type: 'choix', choix: TRIS, defaut: CRITERE_CLASSEUR, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: 'asc', ecrireSiNonStandard: true },
  ...COLONNES_FILTRE.flatMap((d) => {
    const p = PARAM_COLONNE[d.id];
    const f = PARAMS_FOURCHETTE[d.id];
    const genre = d.genre === 'texte' ? d.enPlus?.genre : d.genre;
    return [
      { cle: `${d.id}.inclus`, param: p, type: 'liste', defaut: [] },
      { cle: `${d.id}.exclus`, param: `${p}_sauf`, type: 'liste', defaut: [] },
      ...(f && genre === 'montant' ? [{ cle: `${d.id}.de`, param: f[0], type: 'montant', defaut: '' }, { cle: `${d.id}.a`, param: f[1], type: 'montant', defaut: '' }] : []),
      ...(f && genre === 'date' ? [{ cle: `${d.id}.de`, param: f[0], type: 'date', defaut: '' }, { cle: `${d.id}.a`, param: f[1], type: 'date', defaut: '' }] : []),
    ];
  }),
  { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
]);
