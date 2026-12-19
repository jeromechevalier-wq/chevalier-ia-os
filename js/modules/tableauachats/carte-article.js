// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (07/12/2026, dessin validé) : ce que la carte d'un article gagne autour de sa décision :
// le lien « Voir la négociation → » et, en bas, « Ouvrir la facture » et « Fiche du fournisseur ».
// Aucune écriture ni lecture ici : les gestes (les portes) viennent de hausses.js, le seul fichier du module qui écrit.
import { h, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { TEXTES_SUIVI } from '../achatscommun/negociation-fournisseur-suivi.js';
import { adresseFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';

export const TEXTES_CARTE = Object.freeze({
  dejaChanger: 'Déjà « À négocier » : « changer » permet de revenir sur la décision.',
  acceptSansHausse: '« Accepter » n’est possible que sur un prix en hausse.',
  sansFacture: 'Aucun achat de cet article n’a été retrouvé : pas de facture à ouvrir.',
  sansFournisseur: 'Le fournisseur de cet article n’a pas de fiche reliée.',
});

/** Le lien de la fiche vers l'écran Négociations (lot 2 de la simplification de la fiche, 19/12/2026) : c'est là que l'on contacte et que l'on note le résultat. */
export const LIEN_NEGOCIATIONS = 'achatsfournisseurs/liste/negociations';
export const TEXTE_VOIR_NEGOCIATION = 'Voir la négociation →';

/**
 * Les deux liens du bas. La facture d'origine de la négociation ouverte, sinon (pas de négociation ouverte, ou sans facture d'origine) la facture du dernier prix
 * (`dernierAchat`, une ligne d'achat). « Facture : – ⓘ » seulement quand il n'y a ni l'une ni l'autre.
 */
export function piedCarte({ ouverte, neg, dernierAchat, fournisseurId }) {
  const factureId = (ouverte ? neg?.discussion?.facture_origine_id : null) ?? dernierAchat?.facture_id ?? null;
  const fournisseur = fournisseurId ?? neg?.fournisseur_id ?? null;
  return h('p', { class: 'ta-hausse-ligne ta-carte-pied', dataset: { role: 'carte-pied' } },
    factureId ? h('a', { class: 'ta-lien', href: lien(`achatsfactures/examiner/${factureId}`), dataset: { role: 'ouvrir-facture' } }, TEXTES_SUIVI.ouvrirFacture)
      : h('span', { class: 'ta-sous', dataset: { role: 'facture-absente' } }, 'Facture : ', valeurManquante(TEXTES_CARTE.sansFacture, 'Facture')),
    fournisseur ? h('a', { class: 'ta-lien', href: lien(adresseFournisseur(fournisseur)), dataset: { role: 'fiche-fournisseur' } }, 'Fiche du fournisseur')
      : h('span', { class: 'ta-sous', dataset: { role: 'fiche-absente' } }, 'Fiche du fournisseur : ', valeurManquante(TEXTES_CARTE.sansFournisseur, 'Fiche du fournisseur')));
}
