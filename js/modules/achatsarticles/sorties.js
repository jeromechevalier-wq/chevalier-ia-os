// La sortie des articles décochés d'un groupe (fenêtre « Association » ET sous-onglet « Rapprochement » : une seule copie, rang 4 des onglets à deux niveaux). Écritures par les actions métier seulement (actions.js).
// Chaque article qui sort passe par l'action qui lui convient (un lien validé est dissocié, une suggestion de l'IA est refusée), l'un après l'autre. A43 b : groupe défait (`defaite`) avec au moins
// 2 liens validés d'une même référence : UN appel defaire_groupe pour eux (la base les dissocie ensemble ou pas du tout), puis les suggestions refusées une par une. Base Supabase (defaire_groupe inconnu) : la série d'avant.
import { defaireGroupe, dissocierRapprochement, refuserSuggestion } from './actions.js';
import { erreurEtatChange, estDefaireGroupeIndisponible, executerEnSerie, planDefaireGroupe } from './logique.js';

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
