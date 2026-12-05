// Module Rendez-vous (14/11/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : données, libellés du journal, « + » et recherche globale.
// Tout ce qui dessine (rdv/liste, rdv/archives, rdv/nouveau, la fiche, les réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Chez Jérôme, les tables sont à la racine de la base (rdv_rendezvous, rdv_participants, rdv_messages, rdv_parametres) ; chez un client, sous clients/<client>/.
// Le module n'exige aucun autre module (les participants sont des fiches Personnes du socle). Mode d'emploi pour créer un module : docs/creer-un-module.md.
import { naviguer } from '../../os/router.js';
import { declarerLibellesJournal } from '../../os/journal.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as L from '../crm/logique.js';
import * as D from './donnees.js';
import { LIBELLES_JOURNAL } from './libelles-journal.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Bouton « + » de la barre supérieure. */
export const actionsRapides = [{ id: 'rdv', libelle: 'Rendez-vous', icone: 'calendar-check', action: () => naviguer('rdv/nouveau') }];

export function demarrer({ compte, cheminBase = '' } = {}) {
  declarerLibellesJournal(LIBELLES_JOURNAL);
  D.demarrer(compte, cheminBase);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  document.querySelector('.menu-pop')?.remove();
  D.arreter();
}

/** Remet à zéro les filtres mémorisés (déconnexion ou changement de compte). Appelée par la coque (main.js, espace.js). */
export async function oublierFiltres() {
  try { (await import('./liste.js')).oublierFiltresRdv(); } catch (e) { console.warn(e); }
}

export const typesRecherche = ['Rendez-vous'];

/** Recherche globale : les rendez-vous non archivés (client, commune, objet). `tout` : la page « Résultats » (tous les résultats, type vide compris) ; sinon la liste déroulante du haut. */
export function rechercher(saisie, { tout = false } = {}) {
  const items = D.etat.rendezVous.filter((r) => !r.archive).map((r) => ({
    id: r.id, libelle: L.libelleAvecTest(r.client || 'Rendez-vous', r.test), sousTitre: r.commune || '', extra: [r.commune, r.objet].filter(Boolean), chemin: `rdv/liste/${r.id}`,
  }));
  const resultats = L.rechercherSuggestions(saisie, items, tout ? { max: Infinity } : {}).resultats;
  return { groupes: resultats.length || tout ? [{ titre: 'Rendez-vous', resultats }] : [] };
}
