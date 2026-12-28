// Module « Visites » : recherche, période, filtres et tri de la liste dans l'adresse. Logique pure.
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';
import { FILTRES_VIDES, TRI_DEPART, COLONNES, ETATS, PERIODES_VISITES } from './logique.js';

export const SCHEMA_VISITES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: COLONNES.map((c) => c.id), defaut: TRI_DEPART.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_DEPART.sens, ecrireSiNonStandard: true },
  { cle: 'periode', param: 'periode', type: 'choix', choix: [...Object.keys(PERIODES_VISITES), 'perso'], defaut: FILTRES_VIDES.periode },
  { cle: 'du', param: 'du', type: 'date', defaut: '' },
  { cle: 'au', param: 'au', type: 'date', defaut: '' },
  { cle: 'client', param: 'client', type: 'texte', defaut: '' },
  { cle: 'adresse', param: 'adresse', type: 'texte', defaut: '' },
  { cle: 'numero', param: 'numero', type: 'texte', defaut: '' },
  { cle: 'faitePar', param: 'par', type: 'liste', defaut: [] },
  { cle: 'photos', param: 'photos', type: 'choix', choix: ['oui', 'non'], defaut: '' },
  { cle: 'etat', param: 'etat', type: 'liste', autorises: Object.keys(ETATS), defaut: [] },
  { cle: 'recherche', param: 'q', type: 'texte', defaut: '' },
]);

export const requeteDeEtat = ({ filtres, tri, recherche }) => etatVersRequete({ ...FILTRES_VIDES, ...filtres, tri: tri.critere, sens: tri.sens, recherche }, SCHEMA_VISITES);
export function etatDeRequete(requete) {
  const { valeurs } = requeteVersValeurs(requete, SCHEMA_VISITES);
  const { tri, sens, recherche, ...filtres } = valeurs;
  return { filtres, tri: { critere: tri, sens }, recherche };
}
