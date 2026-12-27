// Module Achats (commun) : LIRE l'état (Prix et hausses) d'un petit ensemble d'articles, pour la fiche de l'article (une pastille par fournisseur, PR « pastilles par fournisseur », 06/12/2026).
// Lectures existantes, filtrées sur les articles de la fiche : v_hausses_etat (la décision et la hausse), puis v_negociations, puis (seulement s'il y a une négociation) v_discussions avec ses notes de suivi
// (v_discussions_suivi, lue en parallèle des discussions) : jusqu'à 4 requêtes, deux seulement dans le cas courant d'un article sans négociation.
// AUCUNE migration, aucune vue nouvelle, aucune écriture (132 : v_hausses_passage, le prix d'avant le dernier changement de prix, est lue avec v_hausses_etat). La règle d'état n'est pas ici (etat-articles.js), seulement la lecture.
// Contrat : { hausses: [] | null, negociations: [] | null }. Vue absente (base sans 043, 048 ou 052) = [] (jamais null : sinon un espace sans la migration afficherait « – ⓘ » partout). Lecture
// tronquée ou en panne = null. Une reconnexion à faire remonte (comme les autres lectures de la fiche) ; tout le reste est attrapé : cette fonction ne lève jamais d'autre erreur.
import { VUE_HAUSSES, COLONNES_HAUSSES, enEtatHausse, lireAvant, joindreAvant } from './hausses-etat-lecture.js';
import { lireAVerifier, marquerHausses } from './a-verifier.js';
import { lireNegociations, vueAbsente } from './negociations-donnees.js';
import { lireDiscussionsArticles } from './a-negocier-donnees.js';
import { lignesEcran } from './negociations-lignes.js';

const acces = () => import('../../os/acces-base.js');
const propres = (ids) => [...new Set((ids ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];

/** Les lignes de v_hausses_etat des articles donnés (en données sûres). Vue absente : []. Tronquée ou en panne : null. */
async function lireHausses(ids, c) {
  try {
    // 132 : le prix d'AVANT le dernier changement de prix (v_hausses_passage) est lu en même temps ; sans lui (vue absente), les états restent sans prix d'avant.
    const [r, avant, aVerifier] = await Promise.all([c.lire(VUE_HAUSSES, { colonnes: [...COLONNES_HAUSSES], filtres: [['article_fournisseur_id', 'in', ids]], tri: ['article_fournisseur_id'] }), lireAvant((v, o) => c.lire(v, o), ids), lireAVerifier((v, o) => c.lire(v, o), ids)]);
    if (!r || r.tronque) return null;
    return marquerHausses(joindreAvant((r.lignes ?? []).map(enEtatHausse), avant), aVerifier);
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    if (vueAbsente(e)) return [];
    console.warn('Fiche article : état des hausses illisible', e?.code ?? e?.message);
    return null;
  }
}

/** Les négociations des articles donnés, jointes à leurs états (v_negociations + v_discussions, par decision_id). Vue des négociations absente : []. Panne : null. Discussions illisibles : l'état se déduit de v_negociations. */
async function lireNegociationsJointes(ids, c) {
  try {
    const n = await lireNegociations({ articles: ids }, c); // vue absente : [] ; panne ou lecture tronquée : lève
    if (!n.length) return []; // aucune négociation : inutile de lire v_discussions ni v_discussions_suivi (une ligne de discussion sans négociation est ignorée par lignesEcran)
    let lignes = [];
    let lecture = 'ok';
    try {
      const d = await lireDiscussionsArticles(ids, c);
      lignes = d.lignes;
      lecture = d.absente ? 'absente' : 'ok';
    } catch (e) {
      if (e?.code === 'reconnexion') throw e;
      console.warn('Fiche article : états des négociations illisibles (v_discussions)', e?.code ?? e?.message);
      lecture = 'panne';
    }
    return lignesEcran(n, lignes, lecture);
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    console.warn('Fiche article : négociations illisibles', e?.code ?? e?.message);
    return null;
  }
}

/** `ids` : les articles de la fiche (identifiants d'articles du fournisseur). `client` : la couche d'accès (tests) ; sinon celle de la coque. */
export async function lireEtatsArticles(ids, client) {
  const liste = propres(ids);
  if (!liste.length) return { hausses: [], negociations: [] };
  let c = client;
  if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
  const hausses = await lireHausses(liste, c);
  const negociations = await lireNegociationsJointes(liste, c);
  return { hausses, negociations };
}
