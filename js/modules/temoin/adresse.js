// Module témoin : recherche, filtres et tri de la liste dans l'adresse. Logique pure.
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';
import { FILTRES_VIDES, TRI_DEPART, COLONNES, ETATS } from './logique.js';

export const SCHEMA_TEMOIN = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: COLONNES.map((c) => c.id), defaut: TRI_DEPART.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_DEPART.sens, ecrireSiNonStandard: true },
  { cle: 'nom', param: 'nom', type: 'texte', defaut: '' },
  { cle: 'du', param: 'du', type: 'date', defaut: '' },
  { cle: 'au', param: 'au', type: 'date', defaut: '' },
  { cle: 'etat', param: 'etat', type: 'choix', choix: Object.keys(ETATS), defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);

export const requeteDeEtat = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_TEMOIN);
export function etatDeRequete(requete) {
  const { valeurs } = requeteVersValeurs(requete, SCHEMA_TEMOIN);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { filtres, tri: { critere: tri, sens }, recherche };
}
