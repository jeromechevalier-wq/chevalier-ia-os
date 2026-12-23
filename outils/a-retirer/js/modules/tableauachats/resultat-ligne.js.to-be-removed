// Module Achats « Tableau de bord 2 » (« À négocier », PR 3a, 03/12/2026) : ouvre la fenêtre « Résultat » COMMUNE (achatscommun/fenetre-resultat.js, la même que sur l'écran d'une facture)
// pour une ligne de l'écran (table des négociations ou carte de Prix et hausses). Aucune écriture ici : `ecrire` est la porte noter_resultat_decision (hausses.js).
import { fenetreResultat } from '../achatscommun/fenetre-resultat.js';
import { alarmeDeNegociation, lignePrixAvant } from '../achatscommun/a-negocier.js';
import { CORRECTION_IMPOSSIBLE } from '../achatscommun/negociations.js';
import { discussionDeLigne } from './negociations-logique.js';

/** `l` : la ligne de l'écran ; `libelleMoyen` : « prix moyen sur 12 mois » (la vraie période) ; `ecrire(corps)` : la porte noter_resultat_decision ; `ecrireSuivi(corps)` : la porte noter_suivi_decision (la note seule). Rend { ok: true } après un enregistrement réussi, sinon null. */
export function ouvrirResultatLigne(l, { ecrire, ecrireSuivi = null, libelleMoyen = 'prix moyen' }) {
  // Un résultat à corriger sans son détail (v_discussions non lue) : la fenêtre le dit et n'enregistre pas.
  const detailsErreur = !l.discussion && (l.resultat === 'obtenu' || l.resultat === 'refuse') ? CORRECTION_IMPOSSIBLE : '';
  return fenetreResultat({ detailsErreur, discussion: discussionDeLigne(l), alarme: alarmeDeNegociation(l), details: l, factureId: l.facture_origine_id ?? '', complement: lignePrixAvant(l, libelleMoyen), ecrire, ecrireSuivi });
}
