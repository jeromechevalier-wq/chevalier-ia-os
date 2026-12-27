// Les anciennes adresses de l'écran « Négociations (ancien écran) » (N5, 11/12/2026) ne cassent jamais : `tableauachats/negociations/decision/<id>` ouvre la fiche du fournisseur de cette décision,
// la ligne de l'article mise en évidence ; une décision introuvable ouvre la liste des négociations avec un avis. Ces deux petits relais passent de l'adresse à l'écran qui s'ouvre ensuite
// (un module Achats n'en importe pas un autre : ce fichier est commun). Logique pure + un seul geste sur le DOM, testée par node (tests/negociations-retrait.test.js).
export const AVIS_DECISION_INTROUVABLE = 'Cette négociation n’a pas été retrouvée : voici la liste des négociations.';
/** La ligne de la fiche reste en évidence 20 s (le temps que la fiche se lise et se dessine). */
export const DELAI_EVIDENCE_MS = 20000;

let decision = null; // { id, avant }
let avis = null;

/** Demande la mise en évidence de la ligne d'une décision sur la prochaine fiche de fournisseur dessinée. */
export function demanderEvidence(id, maintenant = Date.now()) { decision = id ? { id: String(id), avant: maintenant + DELAI_EVIDENCE_MS } : null; }
/** La décision dont la ligne attend d'être mise en évidence (null : aucune, ou demande trop vieille) : l'écran ouvre d'abord son onglet. */
export const evidenceDemandee = (maintenant = Date.now()) => (decision && maintenant <= decision.avant ? decision.id : null);
/** Met la ligne demandée en évidence dans `racine` (data-decision, ligne « en cours » ou « nouvelle hausse »), la fait défiler, et oublie la demande. Rend vrai si la ligne a été trouvée. */
export function appliquerEvidence(racine, maintenant = Date.now()) {
  if (!decision || !racine?.querySelector) return false;
  if (maintenant > decision.avant) { decision = null; return false; }
  const ligne = [...racine.querySelectorAll('[data-role="ligne-en-cours"][data-decision], [data-role="negociation-terminee"][data-decision]')].find((l) => l.dataset.decision === decision.id);
  if (!ligne) return false;
  decision = null;
  ligne.dataset.evidence = '1';
  ligne.setAttribute('aria-current', 'true');
  try { ligne.scrollIntoView({ block: 'center' }); } catch { /* pas de défilement possible : la ligne reste en évidence */ }
  return true;
}
/** Oublie la demande (la fiche demandée n'a pas pu s'ouvrir). */
export const oublierEvidence = () => { decision = null; };

// Parcours « hausse → message » (27/12/2026) : après « Ouvrir la négociation » (liste « Prix en hausse », fiche d'un article), l'écran du fournisseur ouvre sa fenêtre « Contacter », cet article seul coché.
let contacter = null; // { fournisseur, decision, avant }
/** Demande la fenêtre « Contacter » à la prochaine arrivée sur l'écran de ce fournisseur. Gardée en mémoire seulement : recharger la page l'oublie. */
export function demanderContacter(fournisseurId, decisionId, maintenant = Date.now()) {
  contacter = fournisseurId && decisionId ? { fournisseur: String(fournisseurId), decision: String(decisionId), avant: maintenant + DELAI_EVIDENCE_MS } : null;
}
/** La décision à contacter chez ce fournisseur (null : aucune, ou trop vieille). La demande ne sert qu'UNE fois. */
export function prendreContacter(fournisseurId, maintenant = Date.now()) {
  if (!contacter || contacter.fournisseur !== String(fournisseurId)) return null;
  const { decision, avant } = contacter;
  contacter = null;
  return maintenant <= avant ? decision : null;
}

/** Pose l'avis que la liste des négociations montrera à sa prochaine ouverture (une seule fois). */
export const poserAvisListe = (texte) => { avis = texte || null; };
export function prendreAvisListe() { const t = avis; avis = null; return t; }
