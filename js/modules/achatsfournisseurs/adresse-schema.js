// AM3c (19/12/2026) : le SCHÉMA de la liste des Fournisseurs et de la vue « Négociations » dans l'adresse (noms de paramètres, valeurs permises, défauts du logiciel). Logique PURE ;
// seuls imports : ./logique.js, ./vues.js et l'outil commun js/os/etat-adresse.js. La vue (« Tous les fournisseurs » ou « Négociations ») reste dans le CHEMIN de l'adresse
// (achatsfournisseurs/liste ou achatsfournisseurs/liste/negociations) : pas de paramètre « vue ». Les défauts changent avec la vue (statuts cochés, tri de départ).
// Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
import { CRITERES_TRI_FOURNISSEURS, STATUTS_FOURNISSEUR, nombreSaisi } from './logique.js';
import { vueParId } from './vues.js';

const SENS_NATUREL = Object.freeze(Object.fromEntries(CRITERES_TRI_FOURNISSEURS.map((c) => [c.id, c.sens])));
/** Le tri de départ du LOGICIEL pour une vue (jamais la préférence de la personne). */
export const TRI_DEFAUT_FOURNISSEURS = Object.freeze({ critere: 'defaut', sens: 'asc' });
export const AFFICHAGES_NEGOCIATIONS = Object.freeze(['kanban', 'liste']);

/** Un nombre de l'écran (« 3 », « 1 000 », « 2,5 ») lu comme le font ses filtres (`nombreSaisi`) : en centièmes entiers, ou null. */
const centimesNombre = (texte) => { const n = nombreSaisi(String(texte ?? '')); return n === null ? null : Math.round(n * 100); };

/** Les statuts de négociation dans l'ordre de l'écran (celui de la fenêtre « Filtres »). */
export const statutsEnOrdre = (liste) => STATUTS_FOURNISSEUR.filter((s) => (liste ?? []).includes(s));

/** Le schéma pour une vue (`'tous'` ou `'negociations'`), dans l'ordre d'écriture de l'adresse. « affichage » (Kanban ou Liste) n'existe que dans « Négociations ». */
export function schemaFournisseurs(vueId = 'tous') {
  const vue = vueParId(vueId) ?? vueParId('tous');
  const triVue = vue.tri ?? TRI_DEFAUT_FOURNISSEURS;
  return Object.freeze([
    { cle: 'tri', param: 'tri', type: 'choix', choix: CRITERES_TRI_FOURNISSEURS.map((c) => c.id), defaut: triVue.critere, ecrireSiNonStandard: true },
    { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: triVue.sens, ecrireSiNonStandard: true, defautSelon: (v) => SENS_NATUREL[v.tri] },
    { cle: 'statuts', param: 'statut', type: 'liste', autorises: [...STATUTS_FOURNISSEUR], defaut: statutsEnOrdre(vue.statuts) },
    { cle: 'fournisseurs', param: 'fournisseur', type: 'liste', defaut: [] },
    { cle: 'favoris', param: 'favoris', type: 'choix', choix: ['oui'], defaut: '' },
    { cle: 'iban', param: 'iban', type: 'texte', max: 60, defaut: '' },
    { cle: 'facturesDe', param: 'factures_min', type: 'montant', centimes: centimesNombre, defaut: '' },
    { cle: 'facturesA', param: 'factures_max', type: 'montant', centimes: centimesNombre, defaut: '' },
    { cle: 'coutDe', param: 'cout_min', type: 'montant', centimes: centimesNombre, defaut: '' },
    { cle: 'coutA', param: 'cout_max', type: 'montant', centimes: centimesNombre, defaut: '' }, // coût des hausses depuis la date de départ par défaut ; les anciens « surcout_min » et « surcout_max » sont ignorés sans erreur
    { cle: 'recentDe', param: 'recent_min', type: 'montant', centimes: centimesNombre, defaut: '' }, // coût de la hausse récente (pas réglée)
    { cle: 'recentA', param: 'recent_max', type: 'montant', centimes: centimesNombre, defaut: '' },
    { cle: 'periodeDe', param: 'date_du', type: 'date', defaut: '' }, // période des factures comptées dans « Total dépensé »
    { cle: 'periodeA', param: 'date_au', type: 'date', defaut: '' },
    { cle: 'periodeToutes', param: 'periode', type: 'choix', choix: ['toutes'], defaut: '' }, // « Toutes les factures » (explicite) ; les 12 derniers mois = standard, jamais écrit
    ...(vue.id === 'negociations' ? [{ cle: 'affichage', param: 'affichage', type: 'choix', choix: [...AFFICHAGES_NEGOCIATIONS], defaut: 'kanban' }] : []),
    { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
  ]);
}

export const SCHEMA_FOURNISSEURS = schemaFournisseurs('tous');
export const SCHEMA_NEGOCIATIONS = schemaFournisseurs('negociations');
