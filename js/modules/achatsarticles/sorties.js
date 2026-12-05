// La sortie des articles décochés d'un groupe (fenêtre « Association » ET sous-onglet « Rapprochement » : une seule copie, rang 4 des onglets à deux niveaux). Écritures par les actions métier seulement (actions.js).
// Chaque article qui sort passe par l'action qui lui convient (un lien validé est dissocié, une suggestion de l'IA est refusée), l'un après l'autre. A43 b : groupe défait (`defaite`) avec au moins
// 2 liens validés d'une même référence : UN appel defaire_groupe pour eux (la base les dissocie ensemble ou pas du tout), puis les suggestions refusées une par une. Base Supabase (defaire_groupe inconnu) : la série d'avant.
import { annulerRefusSuggestion, defaireGroupe, dissocierRapprochement, refuserSuggestion, validerRapprochement } from './actions.js';
import {
  erreurEtatChange, estDefaireGroupeIndisponible, executerEnSerie, messageAnnulationDissociationImpossible, messageAnnulationGroupe, messageErreur, messageRefusAnnule, planDefaireGroupe,
  MESSAGE_DISSOCIATION_ANNULEE, TEXTE_ANNULATION_DISSOCIATION_CHANGE,
} from './logique.js';
import { messageAnnulationPartielle } from './association.js';
import { ecritRepris, ecritValides } from './relecture.js';

/** Les écritures de la sortie : { faits, echecs, nonTentes }, comme executerEnSerie (jamais d'exception). `items` : [{ action: 'dissocier' | 'refuser', x }], `defaite` : le groupe est défait. */
export async function sortirArticles(items, defaite) {
  const unParUn = (s) => (s.action === 'dissocier' ? dissocierRapprochement(s.x.article.id) : refuserSuggestion(s.x.article.id));
  const groupe = planDefaireGroupe(items, defaite);
  if (!groupe) return executerEnSerie(items, unParUn, erreurEtatChange);
  try {
    await defaireGroupe(groupe.referenceId, groupe.dissocies.map((s) => s.x.article.id));
  } catch (erreur) {
    if (estDefaireGroupeIndisponible(erreur)) return executerEnSerie(items, unParUn, erreurEtatChange);
    // Refus ou panne : AUCUN lien du groupe n'est sorti (une seule transaction). La liste a changé : on refuse quand même les suggestions ; sinon on s'arrête.
    const echec = { element: groupe.dissocies[0], erreur };
    if (!erreurEtatChange(erreur)) return { faits: [], echecs: [echec], nonTentes: [...groupe.dissocies.slice(1), ...groupe.reste] };
    const suite = await executerEnSerie(groupe.reste, unParUn, erreurEtatChange);
    return { faits: suite.faits, echecs: [echec, ...suite.echecs], nonTentes: suite.nonTentes };
  }
  const suite = await executerEnSerie(groupe.reste, unParUn, erreurEtatChange);
  return { faits: [...groupe.dissocies, ...suite.faits], echecs: suite.echecs, nonTentes: suite.nonTentes };
}

/**
 * Ce que la sortie a réellement fait, rangé pour les bandeaux « Annuler » (8 s) et pour l'état confirmé : UNE copie pour la liste ET le sous-onglet « Rapprochement » (rang 4).
 * Rend { dissocies, refuses, sortis } : `dissocies` et `refuses` sont les lignes { id, referenceId, coefficient } à remettre par « Annuler » ; `sortis` alimente ecritSortis (relecture.js).
 */
export function resultatDeSortie(faits) {
  const enLigne = (s) => ({ id: s.x.article.id, referenceId: s.x.rapprochement?.article_reference_id ?? '', coefficient: Number(s.x.rapprochement?.coefficient ?? 0) });
  return {
    dissocies: faits.filter((s) => s.action === 'dissocier' && s.x.rapprochement).map(enLigne),
    refuses: faits.filter((s) => s.action === 'refuser' && s.x.rapprochement).map(enLigne),
    sortis: faits.map((s) => ({ id: s.x.article.id, action: s.action, referenceId: s.x.rapprochement?.article_reference_id ?? null, coefficient: s.x.rapprochement ? Number(s.x.rapprochement.coefficient) : null })),
  };
}

/**
 * « Annuler » d'un refus : la suggestion lue juste avant le refus revient (même article interne, même coefficient). Toutes sont essayées même si l'une échoue.
 * Rend { texte, erreur, aReessayer, ecrit } : `ecrit` (ecritRepris) est ce que le serveur a confirmé (null s'il n'est rien revenu) ; `aReessayer` : les lignes dont l'échec n'est pas « l'état a changé ».
 */
export async function remettreRefus(items) {
  const r = await executerEnSerie(items, (i) => annulerRefusSuggestion(i.id, i.referenceId, i.coefficient), () => true);
  const revenus = r.faits.map((i) => ({ article_fournisseur_id: i.id, article_reference_id: i.referenceId, coefficient: i.coefficient }));
  const ecrit = revenus.length > 0 ? ecritRepris(revenus) : null;
  if (r.echecs.length === 0) return { texte: messageRefusAnnule(items.length), erreur: false, aReessayer: [], ecrit };
  return { texte: messageAnnulationGroupe(r), erreur: true, aReessayer: r.echecs.filter((e) => !erreurEtatChange(e.erreur)).map((e) => e.element), ecrit };
}

/**
 * « Annuler » de « Sorti du groupe. » : revalide les MÊMES liens, sauf si l'un des articles a un nouveau rapprochement entre-temps (relu juste avant : rien n'est écrasé). `relireLignes(ids)` rend les lignes
 * à jour. Rend { texte, erreur, ecrit, erreurBrute } (jamais d'exception ; `erreurBrute` : l'erreur du serveur, pour décider d'une relecture).
 */
export async function remettreDissocie(items, relireLignes) {
  let fraiches;
  try { fraiches = await relireLignes(items.map((i) => i.id)); } catch (e) { return { texte: messageAnnulationDissociationImpossible(e), erreur: true, ecrit: null, erreurBrute: e }; }
  if (fraiches.some((x) => x.rapprochement)) return { texte: TEXTE_ANNULATION_DISSOCIATION_CHANGE, erreur: true, ecrit: null };
  try {
    const r = await executerEnSerie(items, (i) => validerRapprochement(i.id, i.referenceId, i.coefficient));
    const ecrit = r.faits.length > 0 ? ecritValides(r.faits.map((i) => ({ id: i.id, referenceId: i.referenceId, coefficient: i.coefficient }))) : null;
    if (r.echecs.length === 0) return { texte: MESSAGE_DISSOCIATION_ANNULEE, erreur: false, ecrit };
    return { texte: messageAnnulationPartielle(r.faits.length, items.length, messageErreur(r.echecs[0].erreur)), erreur: true, ecrit, erreurBrute: r.echecs[0].erreur };
  } catch (e) { return { texte: messageAnnulationDissociationImpossible(e), erreur: true, ecrit: null, erreurBrute: e }; }
}
