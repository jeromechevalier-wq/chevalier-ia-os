// Module Réseaux sociaux (squelette, 11/11/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : données et libellés du journal.
// Tout ce qui dessine (reseauxsociaux/aujourdhui, posts, idees, inspirations, relations, import, les réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Chez Jérôme, les tables sont à la racine de la base (reseauxsociaux_posts, _imports, _idees, _inspirations, _exemples) ; chez un client, sous clients/<client>/.
// Le module n'exige aucun autre module (il marche quand Affaires est éteint). Mode d'emploi pour créer un module : docs/creer-un-module.md.
import { declarerLibellesJournal } from '../../os/journal.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';
import { LIBELLES_JOURNAL } from './libelles-journal.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // les posts s'écrivent dans Buffer
// « + Nouveau » (spec « bouton unique », 25/12/2026).
export const creationsDuModule = [
  { id: 'idee', libelle: 'Idée', icone: 'sparkles', action: E.action((m) => m.creerIdee()) },
  { id: 'inspiration', libelle: 'Source d’inspiration', icone: 'bookmark', action: E.action((m) => m.creerSource()) },
  { id: 'relation', libelle: 'Relation LinkedIn', icone: 'user-plus', action: E.action((m) => m.creerRelation()) },
];

export function demarrer({ compte, cheminBase = '' } = {}) {
  declarerLibellesJournal(LIBELLES_JOURNAL);
  D.demarrer(compte, cheminBase);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  D.arreter();
}

/** Remet à zéro les filtres mémorisés de chaque écran (déconnexion ou changement de compte). Appelée par la coque (main.js, espace.js). */
export async function oublierFiltres() {
  try { await (await E.charger()).oublierFiltres(); } catch (e) { console.warn(e); }
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
