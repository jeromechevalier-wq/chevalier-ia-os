// Relais (PR « pastilles par fournisseur », 06/12/2026) : la règle d'état d'un article est écrite UNE SEULE FOIS, dans achatscommun/etat-articles.js (la fiche de l'article la lit aussi).
export * from '../achatscommun/etat-articles.js';
// Les mots d'avant, gardés pour Prix et hausses (mots-hausses.js) : un export nommé passe avant le `export *`.
export { MOTS_ETATS, CLASSES_ETATS, etatLigne, detailEtats } from './mots-hausses.js';
