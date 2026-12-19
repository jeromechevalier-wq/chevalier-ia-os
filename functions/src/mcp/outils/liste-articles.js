// MCP1-C (19/12/2026) : la déclaration de la liste « articles de fournisseurs » pour le module commun parametres-liste.js (la règle des listes, docs/plan-mcp.md).
// Fichier sans import de base/, partage/ ni coeur/ (mcp/ est copié chez les clients) : les constantes de l'écran des Articles sont RECOPIÉES et un test
// (tests/mcp-achats-liste-articles.test.js, C13) vérifie qu'elles sont égales à celles de js/modules/achatsarticles/logique.js.
// Période et montant : « non applicable » (décision prise seule, dite dans la PR) : le service ne lit le dernier prix et sa date que pour les articles de la PAGE rendue
// (le lire pour tous demanderait une lecture de lignes par morceaux de dix articles). Aucun réglage date_du, date_au, montant_min ni montant_max sur cet outil.
import { creerParametresListe } from './parametres-liste.js';

/** Les tris de l'écran des Articles que le serveur sait tenir pour TOUS les articles (CRITERES_TRI_ARTICLES de logique.js), et le sens pris quand on choisit la colonne.
 *  Hors de cette liste, volontairement : « lignes » (nombre de lignes d'achat), « prix » (dernier prix) et « surcout » : ils demandent de lire les lignes d'achat de chaque article. */
export const TRIS_ARTICLES_OUTIL = Object.freeze(['designation', 'fournisseur', 'achete', 'poids', 'etat']);
/** Les tris de l'écran que l'assistant ne tient pas : refusés avec leur raison (CRITERES_TRI_ARTICLES = TRIS_ARTICLES_OUTIL + ceux-ci, vérifié par un test). */
export const TRIS_ECRAN_NON_TENUS = Object.freeze(['lignes', 'prix', 'surcout']);
export const SENS_NATUREL_ARTICLES = Object.freeze({ designation: 'asc', fournisseur: 'asc', achete: 'desc', poids: 'asc', etat: 'asc' });
/** Les champs de la réponse d'aujourd'hui (la raison d'une valeur absente, « raison… », suit toujours son champ). */
export const CHAMPS_ARTICLES = Object.freeze(['designation', 'nomCourt', 'reference', 'unite', 'fournisseurId', 'fournisseur', 'fournisseurNomCourt', 'etat', 'nature', 'natureRaison',
  'poids', 'depensePeriode', 'nbFacturesPeriode', 'dernierPrix', 'dernierPrixLe', 'articleInterne', 'contenu', 'prixRamene', 'suggestion', 'refus']);
/** Le champ de raison qui accompagne un champ quand sa valeur manque (jamais un champ qui disparaît : « donnée manquante : on le dit »). */
export const RAISONS_DES_CHAMPS = Object.freeze({ poids: ['raisonPoids'], depensePeriode: ['raisonDepensePeriode'], nbFacturesPeriode: ['raisonPoids'], dernierPrix: ['raisonDernierPrix'], dernierPrixLe: ['raisonDernierPrix'], contenu: ['raisonContenu'], prixRamene: ['raisonPrixRamene'] });
/** Les champs qui demandent la lecture des lignes d'achat (dernier prix) : sans eux, cette lecture est évitée. */
export const CHAMPS_AVEC_PRIX = Object.freeze(['dernierPrix', 'dernierPrixLe', 'prixRamene']);
export const EXEMPLE_ARTICLES = '{ "etat": "a_rapprocher", "tri": "achete", "sens": "desc", "limite": 20 }';
/** La liste de l'écran des Articles, sans requête (l'écran n'a pas d'adresse pour les filtres) : dite telle quelle dans la réponse. */
export const ADRESSE_ECRAN_ARTICLES = '#/achatsarticles/liste';
export const ETAT_ADRESSE_ARTICLES = 'liste seule : l\'écran des Articles n\'a pas d\'adresse pour les filtres ni le tri ; ouvre la liste puis applique-les à la main';

export const PARAMETRES_ARTICLES = creerParametresListe({
  tris: TRIS_ARTICLES_OUTIL, sensNaturel: SENS_NATUREL_ARTICLES,
  champsAutorises: CHAMPS_ARTICLES, champsParDefaut: CHAMPS_ARTICLES, limiteDefaut: 50, limiteMax: 100, exemple: EXEMPLE_ARTICLES,
  specifiques: ['etat', 'nature', 'poids', 'texte', 'fournisseur', 'articleInterneId', 'avecRefus'],
});

/** Garde les champs demandés, `articleFournisseurId` toujours, et la raison de chaque champ demandé ; `champs` null : l'article tel quel. Pure. */
export function garderChampsArticle(article, champs) {
  if (!champs) return article;
  const gardes = new Set(['articleFournisseurId', ...champs, ...champs.flatMap((c) => RAISONS_DES_CHAMPS[c] ?? [])]);
  return Object.fromEntries(Object.entries(article).filter(([k]) => gardes.has(k)));
}
