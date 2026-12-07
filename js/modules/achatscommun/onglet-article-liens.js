// Lien vers l'onglet de travail d'un article interne (gabarit « onglets à deux niveaux », 05/12/2026, rang 3 sur 4) : LOGIQUE PURE, sans écran. Un article interne a UN onglet père (la clé ne dépend pas
// de l'écran d'arrivée) ; la fiche (sous-onglet fixe) et chaque article lu (la ligne d'un fournisseur) sont montés par le module Articles, chaque facture ouverte dans l'onglet par le module Factures.
// Les adresses sont écrites ICI, à un seul endroit côté modules (un module Achats n'en importe pas un autre), et lues à UN seul endroit côté coque : js/os/postes-coque.js, POSTES_DE_CHOSE (ligne `article`).
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ».
import { cleDeChose } from '../../os/postes.js';
import { adresseRapprochementDeArticle } from './onglet-rapprochement-liens.js';

export const TYPE_POSTE_ARTICLE = 'article';
export const TITRE_ARTICLE_PAR_DEFAUT = 'Article interne';
export const TITRE_ARTICLE_LU_PAR_DEFAUT = 'Article fournisseur';

const encoder = (id) => encodeURIComponent(String(id));
const vide = (v) => v === null || v === undefined || v === '';

/** L'adresse (sans « # ») de la FICHE d'un article interne (sous-onglet fixe). */
export const adresseArticle = (articleId) => `achatsarticles/article/${encoder(articleId)}`;

/** L'adresse (sans « # ») d'un article LU (la ligne d'un fournisseur) ouvert dans l'onglet de l'article interne : `lu/<article interne>/<article du fournisseur>`. */
export const adresseLueDeArticle = (articleId, articleFournisseurId) => `achatsarticles/lu/${encoder(articleId)}/${encoder(articleFournisseurId)}`;

/** L'adresse (sans « # ») d'une facture ouverte DANS l'onglet d'un article interne (sous-onglet, monté par le module Factures : page Examiner). */
export const adresseFactureDeArticle = (articleId, factureId) => `achatsfactures/article/${encoder(articleId)}/${encoder(factureId)}`;

/**
 * Le poste de l'onglet d'un article interne : { cle, type, titre, adresse }. Titre = le nom nettoyé, sinon « Article » (jamais vide ; texte brut, jamais interprété). Sans identifiant : null.
 * `cible` : null (la fiche), { lu: <article du fournisseur> }, { facture: <facture> } ou { rapprochement: <jeton> } (le sous-onglet « Rapprochement » d'un article qui existe déjà).
 */
export function posteDeArticle(id, nom, cible = null) {
  if (vide(id)) return null;
  const titre = typeof nom === 'string' && nom.trim() ? nom.trim() : TITRE_ARTICLE_PAR_DEFAUT;
  let adresse = adresseArticle(id);
  if (cible && !vide(cible.lu)) adresse = adresseLueDeArticle(id, cible.lu);
  else if (cible && !vide(cible.facture)) adresse = adresseFactureDeArticle(id, cible.facture);
  else if (cible && !vide(cible.rapprochement)) adresse = adresseRapprochementDeArticle(id, cible.rapprochement);
  return { cle: cleDeChose(TYPE_POSTE_ARTICLE, String(id)), type: TYPE_POSTE_ARTICLE, titre, adresse };
}

export const TYPE_POSTE_ARTICLE_SEUL = 'article-seul';
/** L'adresse (sans « # ») de la fiche d'un article du fournisseur jamais rapproché. */
export const adresseArticleSeul = (articleFournisseurId) => `achatsarticles/seul/${encoder(articleFournisseurId)}`;

/** Le poste de l'onglet d'un article seul (07/12/2026) ; `cible` : null (la fiche) ou { facture: <facture> }. Sans identifiant : null. */
export function posteDeArticleSeul(id, nom, cible = null) {
  if (vide(id)) return null;
  const titre = typeof nom === 'string' && nom.trim() ? nom.trim() : TITRE_ARTICLE_LU_PAR_DEFAUT;
  const adresse = cible && !vide(cible.facture) ? `achatsfactures/article-seul/${encoder(id)}/${encoder(cible.facture)}` : adresseArticleSeul(id);
  return { cle: cleDeChose(TYPE_POSTE_ARTICLE_SEUL, String(id)), type: TYPE_POSTE_ARTICLE_SEUL, titre, adresse };
}

/** Le titre du sous-onglet d'un article lu : « A · désignation » (la lettre du fournisseur, puis la désignation ; sans lettre, la désignation seule ; jamais vide). */
export function titreSousLu(lettre, designation) {
  const d = typeof designation === 'string' ? designation.trim() : '';
  const l = typeof lettre === 'string' ? lettre.trim() : '';
  if (!d) return l ? `${l} · ${TITRE_ARTICLE_LU_PAR_DEFAUT}` : TITRE_ARTICLE_LU_PAR_DEFAUT;
  return l ? `${l} · ${d}` : d;
}
