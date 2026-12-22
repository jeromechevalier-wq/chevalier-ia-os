// Le sous-onglet d'UNE FACTURE dans l'onglet d'une chose parente (fournisseur, chantier…) : la facture occupe TOUTE la page (la page Examiner montée telle quelle, sans flèche de retour : la croix
// du sous-onglet fait « fermer la facture »). UN seul code, partagé par l'onglet du fournisseur (onglet-fournisseur.js) et celui du chantier (route achatsfactures/chantier/<id>/<facture>) :
// seul le module Factures peut monter la page Examiner (un module Achats n'en importe pas un autre). Aucune lecture ni écriture nouvelle.
import { rendreExaminer } from './examiner.js';
import { titreSousFacture } from './onglets-liens.js';
import { memoirePdfDuPoste } from './memoire-pdf-onglet.js';

/**
 * Monte la page Examiner de `factureId` dans `conteneur`. `poste` : le contexte de l'onglet donné par la coque (ou null : l'écran marche sans, le sous-onglet garde son titre provisoire) ;
 * `surAgenceCreee` : crochet facultatif (fournisseur sans fiche : « Créer la fiche » depuis la page Examiner) ; `surFactureLue(f)` : crochet facultatif appelé quand la facture est lue (la route du chantier en tire le nom du chantier pour l'onglet du haut). Renvoie la fonction d'arrêt de la page.
 */
export function monterFactureSous(conteneur, { factureId, poste = null, surAgenceCreee = null, surFactureLue = null } = {}) {
  return rendreExaminer(conteneur, String(factureId), {
    sansRetour: true,
    surRendu: ({ etat: e, f }) => {
      if (e !== 'ok' || !f) return;
      try { poste?.nommerSous?.(titreSousFacture(f)); } catch (err) { console.warn('Onglet : titre de la facture non changé', err?.message); }
      try { surFactureLue?.(f); } catch (err) { console.warn('Onglet : facture lue, crochet en erreur', err?.message); }
    },
    surAgenceCreee,
    // PERF1 · P5 : la croix du sous-onglet annule la suite du chargement de la facture (rien ne continue en fond pour un sous-onglet fermé).
    memoirePdf: memoirePdfDuPoste(poste), // A16 : page, zoom et position du PDF gardés dans l'onglet (une vue par facture)
    sousOuvert: () => { try { const cs = poste?.cleSous; return !cs || typeof poste.sousOuverts !== 'function' || poste.sousOuverts().some((x) => x?.cle === cs); } catch { return true; } },
  });
}
