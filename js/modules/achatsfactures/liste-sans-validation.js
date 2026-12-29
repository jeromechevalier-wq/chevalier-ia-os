// Liste des factures, « plus de validation » (PR B3, 23/12/2026 ; dessin page 08) : ce que montrent les colonnes quand l'interrupteur de l'espace est ALLUMÉ. Fonctions pures.
import { TEXTES_SANS_VALIDATION } from '../achatscommun/mots-sans-validation.js';
import { PHRASES_PAS_ENCORE } from './pastilles.js';

/**
 * La pastille de la colonne « Contrôles » : coche verte pour une facture qui compte, tiret gris pour une rejetée ; une facture « à traiter » dont tout est vert attend son agence
 * (« Agence à valider », 29/12/2026 : `niveau` reste `ok`, les contrôles sont passés, seul l'affichage et le tri changent) ; les autres gardent la leur.
 */
export function pastilleSansValidation(f, pastille) {
  if (f.statut === 'acceptee') return { niveau: 'ok', rouge: false, texte: TEXTES_SANS_VALIDATION.controlesPasses };
  if (f.statut === 'refusee') return { niveau: 'neutre', rouge: false, texte: 'Facture rejetée : rien à contrôler' };
  if (f.statut === 'a_valider' && pastille?.niveau === 'ok') return { ...pastille, agenceAValider: true, mots: TEXTES_SANS_VALIDATION.agenceAValider, texte: TEXTES_SANS_VALIDATION.agenceAValiderBulle };
  return pastille;
}

/** Pourquoi cette facture ne se range pas encore, d'après sa pastille : la MÊME phrase que sur la fiche (pastilles.js, PHRASES_PAS_ENCORE). */
export function phraseControlesDAbordListe(p) {
  const n = Array.isArray(p?.points) ? p.points.length : 0;
  if (n > 0) return PHRASES_PAS_ENCORE.points(n);
  if (p?.nonFacture) return PHRASES_PAS_ENCORE.non_facture;
  if (p?.nonFait === 'pas_lue') return PHRASES_PAS_ENCORE.pas_lue;
  // Tout est vert mais la facture ne compte pas encore : son agence reste à enregistrer sur la fiche.
  return p?.niveau === 'ok' ? TEXTES_SANS_VALIDATION.agenceAEnregistrer : PHRASES_PAS_ENCORE.controle_non_fait;
}
