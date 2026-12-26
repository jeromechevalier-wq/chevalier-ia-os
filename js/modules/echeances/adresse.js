// Module Échéances : recherche, filtres et tri de la liste dans l'adresse (la vue est dans le chemin). Logique pure.
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';
import { FILTRES_VIDES, TRI_DEPART, COLONNES, FILTRES_MATERIEL_VIDES, TRI_MATERIEL, COLONNES_MATERIEL, TYPES_OBJETS } from './logique.js';
import { COLONNES_SALARIES, FILTRES_SALARIES_VIDES, TRI_SALARIES } from './salaries-logique.js';

export const SCHEMA_ECHEANCES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: COLONNES.map((c) => c.id), defaut: TRI_DEPART.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_DEPART.sens, ecrireSiNonStandard: true },
  { cle: 'echeance', param: 'echeance', type: 'texte', defaut: '' },
  { cle: 'famille', param: 'famille', type: 'liste', defaut: [] },
  { cle: 'concerne', param: 'concerne', type: 'texte', defaut: '' },
  { cle: 'dateDe', param: 'du', type: 'date', defaut: '' },
  { cle: 'dateA', param: 'au', type: 'date', defaut: '' },
  { cle: 'aFaire', param: 'afaire', type: 'liste', autorises: ['expire', 'bientot', 'rien'], defaut: [] },
  { cle: 'fichiers', param: 'fichiers', type: 'choix', choix: ['oui', 'non'], defaut: '' },
  { cle: 'tests', param: 'tests', type: 'choix', choix: ['sans', 'seulement'], defaut: '' },
  { cle: 'favoris', param: 'favoris', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);

export const requeteDeEtat = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_ECHEANCES);

export function etatDeRequete(requete) {
  const { valeurs, reconnus } = requeteVersValeurs(requete, SCHEMA_ECHEANCES);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { reconnus, filtres, tri: { critere: tri, sens }, recherche };
}

export const SCHEMA_MATERIEL = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: COLONNES_MATERIEL.map((c) => c.id), defaut: TRI_MATERIEL.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_MATERIEL.sens, ecrireSiNonStandard: true },
  { cle: 'nom', param: 'nom', type: 'texte', defaut: '' },
  { cle: 'type', param: 'type', type: 'liste', autorises: Object.keys(TYPES_OBJETS), defaut: [] },
  { cle: 'plaque', param: 'plaque', type: 'texte', defaut: '' },
  { cle: 'dateDe', param: 'du', type: 'date', defaut: '' },
  { cle: 'dateA', param: 'au', type: 'date', defaut: '' },
  { cle: 'aFaire', param: 'afaire', type: 'liste', autorises: ['expire', 'bientot', 'rien'], defaut: [] },
  { cle: 'favoris', param: 'favoris', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);
export const requeteDeMateriel = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_MATERIEL_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_MATERIEL);
export function etatDeMateriel(requete) {
  const { valeurs, reconnus } = requeteVersValeurs(requete, SCHEMA_MATERIEL);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { reconnus, filtres, tri: { critere: tri, sens }, recherche };
}

export const SCHEMA_SALARIES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: COLONNES_SALARIES.map((c) => c.id), defaut: TRI_SALARIES.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_SALARIES.sens, ecrireSiNonStandard: true },
  { cle: 'salarie', param: 'salarie', type: 'texte', defaut: '' },
  { cle: 'poste', param: 'poste', type: 'texte', defaut: '' },
  { cle: 'ajour', param: 'ajour', type: 'choix', choix: ['oui', 'non'], defaut: '' },
  { cle: 'manque', param: 'manque', type: 'texte', defaut: '' },
  { cle: 'renouveler', param: 'renouveler', type: 'texte', defaut: '' },
  { cle: 'favoris', param: 'favoris', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);
export const requeteDeSalaries = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_SALARIES_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_SALARIES);
export function etatDeSalaries(requete) {
  const { valeurs, reconnus } = requeteVersValeurs(requete, SCHEMA_SALARIES);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { reconnus, filtres, tri: { critere: tri, sens }, recherche };
}
