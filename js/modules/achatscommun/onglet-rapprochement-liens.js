// Lien vers l'onglet de travail d'un RAPPROCHEMENT d'articles (gabarit « onglets à deux niveaux », 05/12/2026, rang 4 sur 4) : LOGIQUE PURE, sans écran.
// « Rapprocher ces N articles » ouvre un onglet père : l'article interne cible quand il existe déjà (onglet de l'article, sous-onglet « Rapprochement » en plus de sa fiche), sinon un onglet « Nouvel article »
// (étiquette « à créer », sous-onglet fixe « Rapprochement »). Un seul onglet par rapprochement : la clé vient du jeton, qui ne dépend pas de l'écran d'arrivée.
// Les adresses sont écrites ICI, à un seul endroit côté modules (un module Achats n'en importe pas un autre), et lues à UN seul endroit côté coque : js/os/postes-coque.js, POSTES_DE_CHOSE.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ».
import { cleDeChose } from '../../os/postes.js';

export const TYPE_POSTE_A_CREER = 'article-a-creer';
export const TITRE_NOUVEL_ARTICLE = 'Nouvel article interne';
export const ETIQUETTE_A_CREER = 'à créer';
export const TITRE_SOUS_RAPPROCHEMENT = 'Rapprochement';

const encoder = (id) => encodeURIComponent(String(id));
const vide = (v) => v === null || v === undefined || v === '';

/**
 * Le jeton d'un rapprochement : les identifiants des articles des fournisseurs, triés et sans doublon, séparés par un point. Le même ensemble d'articles donne toujours le même jeton (un seul
 * onglet par rapprochement) ET le jeton se relit (une adresse ouverte à froid retrouve ses articles sans mémoire : décision prise seul, à la place d'une empreinte qu'on ne sait pas défaire).
 * Sans identifiant utilisable : chaîne vide.
 */
export function jetonDeRapprochement(ids) {
  const propres = [...new Set((Array.isArray(ids) ? ids : []).filter((i) => !vide(i)).map((i) => String(i)))].sort();
  return propres.join('.');
}
/** Les identifiants d'un jeton (liste vide si le jeton est vide). */
export const idsDeJeton = (jeton) => (vide(jeton) ? [] : String(jeton).split('.').filter((i) => i !== ''));

/** L'adresse (sans « # ») du rapprochement d'un NOUVEL article : `achatsarticles/rapprochement/<jeton>`. */
export const adresseRapprochement = (jeton) => `achatsarticles/rapprochement/${encoder(jeton)}`;
/** L'adresse (sans « # ») d'un rapprochement vers un article interne qui existe déjà : `achatsarticles/rapprochement/<article interne>/<jeton>` (sous-onglet de l'onglet de l'article). */
export const adresseRapprochementDeArticle = (articleId, jeton) => `achatsarticles/rapprochement/${encoder(articleId)}/${encoder(jeton)}`;

/** Le poste de l'onglet « Nouvel article » : { cle, type, titre, adresse }, ou null sans jeton. */
export function posteDeRapprochement(jeton) {
  if (vide(jeton)) return null;
  return { cle: cleDeChose(TYPE_POSTE_A_CREER, String(jeton)), type: TYPE_POSTE_A_CREER, titre: TITRE_NOUVEL_ARTICLE, adresse: adresseRapprochement(jeton) };
}
