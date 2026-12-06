// Module Achats (commun) : la jointure des négociations (v_negociations) et des discussions (v_discussions) en lignes prêtes à lire, et la négociation en cours d'un article.
// LOGIQUE PURE, DÉPLACÉE telle quelle de tableauachats/negociations-logique.js (PR « pastilles par fournisseur », 06/12/2026) pour que la fiche de l'article (module achatsarticles)
// lise la même règle d'état que Prix et hausses sans importer tableauachats. tableauachats/negociations-logique.js réexporte ces noms : rien ne change pour ses écrans.
import { nombre } from './formats-prix.js';
import { ETATS_NEGOCIATION, etatDepuisNegociation } from './negociations.js';
import { enDiscussion } from './a-negocier.js';

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
export const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** Une ligne brute de v_negociations rendue sûre : les nombres sont des nombres (ou null), les textes des textes (ou null). */
export function enNegociation(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    cle: texte(x.decision_id),
    decision_id: texte(x.decision_id), article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '',
    designation: texte(x.designation), reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix),
    decide_par: texte(x.decide_par), decide_le: texte(x.decide_le), decision_archivee_le: texte(x.decision_archivee_le),
    resultat_id: texte(x.resultat_id), resultat: texte(x.resultat), prix_obtenu: nombre(x.prix_obtenu), date_fin: jourSeul(x.date_fin), note: texte(x.note), saisi_par: texte(x.saisi_par), saisi_le: texte(x.saisi_le),
    etat: ETATS_NEGOCIATION.includes(x.etat) ? x.etat : 'a_negocier', terminee_sans_resultat: x.terminee_sans_resultat === true, fin_le: jourSeul(x.fin_le), depuis: jourSeul(x.depuis),
    jours_depuis: nombre(x.jours_depuis), en_retard: x.en_retard === true,
    prix_avant: nombre(x.prix_avant), date_avant: jourSeul(x.date_avant), prix_moyen_avant: nombre(x.prix_moyen_avant), mois_couverts_avant: nombre(x.mois_couverts_avant),
    quantite_periode: nombre(x.quantite_periode), mois_couverts: nombre(x.mois_couverts), quantite_an: nombre(x.quantite_an),
    surcout_an: nombre(x.surcout_an), surcout_an_moyen: nombre(x.surcout_an_moyen), economies_an: nombre(x.economies_an), economies_an_moyen: nombre(x.economies_an_moyen),
    en_jeu_an: nombre(x.en_jeu_an), en_jeu_an_moyen: nombre(x.en_jeu_an_moyen), genre_en_jeu: x.genre_en_jeu === 'economies' || x.genre_en_jeu === 'surcout' ? x.genre_en_jeu : null,
    reference_decision_id: texte(x.reference_decision_id),
  };
}

/**
 * La ligne de l'écran : la ligne de v_negociations (`n`, de enNegociation) JOINTE par decision_id à sa ligne de v_discussions (`d`, de enDiscussion, ou null). Les CINQ états viennent de
 * v_discussions, jamais de v_negociations.etat (les deux divergent pour un refus remplacé) ; `etat` garde l'état de v_negociations, que lisent les raisons de « En jeu » (même règle que
 * la base et l'assistant). Sans ligne dans v_discussions (base sans 052, panne, ou décision née entre les deux lectures) : l'état se déduit exactement de v_negociations
 * (etatDepuisNegociation) et les cases nouvelles disent pourquoi elles manquent (`manque_discussion` : 'absente' | 'panne').
 * `lecture` : 'ok' | 'absente' | 'panne' (la lecture de v_discussions).
 */
export function joindreDiscussion(n, d, lecture = 'ok') {
  if (!n) return null;
  return {
    ...n, discussion: d ?? null, etat_discussion: d ? d.etat : etatDepuisNegociation(n), manque_discussion: d ? null : (lecture === 'absente' ? 'absente' : 'panne'),
    facture_origine_id: d?.facture_origine_id ?? null, facture_origine_numero: d?.facture_origine_numero ?? null, facture_origine_date: d?.facture_origine_date ?? null,
    prix_facture_origine: d?.prix_facture_origine ?? null, quantite_origine: d?.quantite_origine ?? null, ecart_demande: d?.ecart_demande ?? null,
    prix_reference_garde: d?.prix_reference_garde ?? null, somme_remboursee: d?.somme_remboursee ?? null, contacte_le: d?.contacte_le ?? null, contacte_par: d?.contacte_par ?? null,
    note_suivi: d?.note_suivi ?? null, note_suivi_le: d?.note_suivi_le ?? null, note_suivi_par: d?.note_suivi_par ?? null,
  };
}
/** Les lignes de l'écran : v_negociations jointes à v_discussions (`discussions` : lignes brutes ; `lecture` : 'ok' | 'absente' | 'panne'). Une ligne de v_discussions sans ligne de v_negociations est ignorée. */
export function lignesEcran(negociationsBrutes, discussionsBrutes, lecture = 'ok') {
  const parDecision = new Map((discussionsBrutes ?? []).map(enDiscussion).filter(Boolean).filter((d) => d.decision_id).map((d) => [d.decision_id, d]));
  return (negociationsBrutes ?? []).map(enNegociation).filter(Boolean).map((n) => joindreDiscussion(n, parDecision.get(n.decision_id) ?? null, lecture));
}

/**
 * La négociation en cours d'un article, pour sa carte de Prix et hausses : la ligne dont la décision n'est pas remplacée (decision_archivee_le vide), la plus récente.
 * `decisionId` (facultatif) : la décision que la carte connaît ; une ligne d'une autre décision est ignorée (la carte n'est plus à jour). Rend null s'il n'y en a pas.
 */
export function negociationDe(lignes, articleId, decisionId = null) {
  const retenues = (lignes ?? []).filter((l) => l && l.article_fournisseur_id === articleId && !l.decision_archivee_le && (!decisionId || l.decision_id === decisionId));
  retenues.sort((a, b) => String(b.decide_le ?? '').localeCompare(String(a.decide_le ?? '')));
  return retenues[0] ?? null;
}
