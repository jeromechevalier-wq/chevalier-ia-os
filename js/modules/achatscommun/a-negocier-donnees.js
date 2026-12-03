// Code partagé des modules Achats (« À négocier », PR 2, 03/12/2026) : LIRE l'état des négociations d'une facture (v_discussions, migration 052) et les gestes « À négocier » et
// « Noter le résultat » par la porte (une porte par action : la personne vient du jeton, jamais du corps). Lecture seule, colonnes nommées, tri obligatoire.
// Vue absente (base sans 052) : { lignes: [], absente: true }, SANS erreur (l'écran dit « – » suivi d'un ⓘ et reste utilisable) ; une panne ou une lecture tronquée lève une erreur.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
import { vueAbsente } from './negociations-donnees.js';
// Les lignes d'UNE facture au-dessus du prix de référence (vue de 051, lue toujours avec facture_id) : la lecture existe déjà, elle est seulement redonnée ici.
export { lireDepassementsFacture } from './contestations-donnees.js';

const acces = () => import('../../os/acces-base.js');
export const MESSAGE_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base de cette maison (la mise à jour « À négocier » n’est pas encore faite). Tu peux quand même accepter le nouveau prix.';
export const VUE_DISCUSSIONS = 'v_discussions';
export const COLONNES_DISCUSSIONS = Object.freeze(['decision_id', 'article_fournisseur_id', 'etat', 'decision_archivee_le', 'decide_par', 'decide_le', 'prix_decision', 'contacte_le', 'contacte_par',
  'facture_origine_id', 'facture_origine_numero', 'facture_origine_date', 'ligne_origine_id', 'prix_facture_origine', 'quantite_origine', 'ecart_demande', 'prix_reference_garde',
  'resultat_id', 'resultat', 'prix_obtenu', 'somme_remboursee']);

/** Les négociations des articles donnés (lignes brutes, y compris les remplacées : l'écran garde la dernière). Aucun article : rien lu. Vue absente : { lignes: [], absente: true }. */
export async function lireDiscussionsArticles(articles, client) {
  const ids = [...new Set((articles ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];
  if (!ids.length) return { lignes: [], absente: false };
  let c = client;
  if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
  let r;
  try { r = await c.lire(VUE_DISCUSSIONS, { colonnes: [...COLONNES_DISCUSSIONS], filtres: [['article_fournisseur_id', 'in', ids]], tri: ['decision_id'] }); } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations incomplète');
  return { lignes: r?.lignes ?? [], absente: false };
}

async function clientDe(client) {
  if (client) return client;
  const a = await acces(); await a.connexionPrete();
  return a.clientBase();
}
/** Les négociations NÉES d'une facture (lignes de v_discussions dont facture_origine_id est cette facture) : les petits bandeaux d'une facture qui ne sonne plus. Vue absente : { lignes: [], absente: true }. */
export async function lireDiscussionsFacture(factureId, client) {
  if (factureId === null || factureId === undefined || String(factureId).trim() === '') return { lignes: [], absente: false };
  const c = await clientDe(client);
  let r;
  try { r = await c.lire(VUE_DISCUSSIONS, { colonnes: [...COLONNES_DISCUSSIONS], filtres: [['facture_origine_id', 'eq', String(factureId)]], tri: ['decision_id'] }); } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations de la facture incomplète');
  return { lignes: r?.lignes ?? [], absente: false };
}
/** Colonnes de v_negociations (048, déjà ouverte à l'écran) lues ici : le nom de l'article, le fournisseur, l'unité, et la date de fin et la note du résultat noté. */
export const COLONNES_DECISIONS_ECRAN = Object.freeze(['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation', 'reference_fournisseur', 'unite_prix', 'date_fin', 'note']);
/** Les lignes de v_negociations des décisions données (même decision_id que v_discussions). Aucune décision : rien lu. Vue absente : { lignes: [], absente: true }. */
export async function lireNegociationsDecisions(decisions, client) {
  const ids = [...new Set((decisions ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];
  if (!ids.length) return { lignes: [], absente: false };
  const c = await clientDe(client);
  let r;
  try { r = await c.lire('v_negociations', { colonnes: [...COLONNES_DECISIONS_ECRAN], filtres: [['decision_id', 'in', ids]], tri: ['decision_id'] }); } catch (e) {
    if (vueAbsente(e)) return { lignes: [], absente: true };
    throw e;
  }
  if (r?.tronque) throw new Error('Lecture des négociations incomplète');
  return { lignes: r?.lignes ?? [], absente: false };
}

/** Les gestes de cet écran, par la porte. `actions` : la couche des actions métier (chargée à la demande sinon). */
export async function geste(nom, corps, actions) {
  let a = actions;
  if (!a) { const m = await acces(); await m.connexionPrete(); a = m.actionsBase(); }
  try {
    return await a.appelerActionMetier(nom, corps);
  } catch (e) {
    // Le serveur répond 503 `pas_installe` quand la migration 052 n'est pas faite ; la couche d'accès cache le texte d'une erreur 5xx : on le redit ici, vrai et utile.
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(MESSAGE_PAS_INSTALLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}
