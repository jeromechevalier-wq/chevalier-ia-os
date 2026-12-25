// Module Échéances : recherche, filtres et tri de la liste dans l'adresse (la vue est dans le chemin). Logique pure.
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';
import { FILTRES_VIDES, TRI_DEPART, COLONNES } from './logique.js';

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
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);

export const requeteDeEtat = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_ECHEANCES);

export function etatDeRequete(requete) {
  const { valeurs, reconnus } = requeteVersValeurs(requete, SCHEMA_ECHEANCES);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { reconnus, filtres, tri: { critere: tri, sens }, recherche };
}
