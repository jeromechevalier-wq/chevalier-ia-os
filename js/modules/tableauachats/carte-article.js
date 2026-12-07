// Module Achats « Tableau de bord 2 », onglet « Prix et hausses » (07/12/2026, dessin validé) : ce que la carte d'un article gagne autour de sa décision :
// « Contacter le fournisseur » (le MÊME encart que la fiche du fournisseur, avec ce seul article) et, en bas, « Ouvrir la facture » et « Fiche du fournisseur ».
// Aucune écriture ni lecture ici : les gestes (les portes) viennent de hausses.js, le seul fichier du module qui écrit.
import { h, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { creerEncartNegociation } from '../achatscommun/negociation-fournisseur-encart.js';
import { TEXTES_SUIVI } from '../achatscommun/negociation-fournisseur-suivi.js';
import { TEXTES_CONTACT } from '../achatscommun/a-negocier.js';
import { adresseFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { nomArticle } from './negociations-logique.js';

export const TEXTES_CARTE = Object.freeze({
  marquerDAbord: 'Marque d’abord l’article « À négocier ».',
  dejaChanger: 'Déjà « À négocier » : « changer » permet de revenir sur la décision.',
  dejaNoter: 'Déjà « À négocier » : « Noter le résultat » permet de clore.',
  acceptSansHausse: '« Accepter » n’est possible que sur un prix en hausse.',
  pasLue: 'La négociation n’est pas encore lue.',
  sansNote: 'Aucune note de suivi n’a été écrite pour cette négociation.',
  sansFacture: 'Aucun achat de cet article n’a été retrouvé : pas de facture à ouvrir.',
  negociationNonLue: 'La négociation n’a pas pu être lue : sa facture d’origine est inconnue.',
  sansFournisseur: 'Le fournisseur de cet article n’a pas de fiche reliée.',
});

/** Le bouton grisé d'un article « À décider » (la raison est écrite dessous par l'appelant). */
export const contacterGrise = () => h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: true, title: TEXTES_CARTE.marquerDAbord, dataset: { action: 'contacter-groupe' } }, TEXTES_CONTACT.bouton);

/** La négociation d'UN article sous la forme que lit l'encart commun. Sans négociation lue : le bouton est grisé et dit pourquoi. */
function lectureDe(neg, decisionId) {
  const id = neg?.decision_id ?? decisionId;
  return {
    modele: { aNegocier: [{ id, nom: neg ? nomArticle(neg) : '' }] },
    lignes: new Map(neg ? [[id, neg]] : []),
    discussions: { lecture: neg?.discussion ? 'ok' : neg?.manque_discussion ?? 'panne', lignes: neg?.discussion ? [neg.discussion] : [] },
    raisonSansLigne: TEXTES_CARTE.pasLue,
    nom: neg?.fournisseur ?? '',
  };
}

// L'encart survit aux redessins de la carte et de la liste (texte modifié, note en cours) : gardé par jeu de données lu, puis par article et décision.
const encarts = new WeakMap();
export function encartDeCarte(donnees, { articleId, decisionId, neg, gestes, apresEcriture, avant, apres }) {
  let parCle = encarts.get(donnees);
  if (!parCle) encarts.set(donnees, (parCle = new Map()));
  const cle = `${articleId}|${neg?.decision_id ?? decisionId ?? ''}`;
  let e = parCle.get(cle);
  if (!e) {
    e = {};
    e.encart = creerEncartNegociation({ gestes, unSeul: true, apresEcriture: () => e.apres() });
    parCle.set(cle, e);
  }
  e.apres = apresEcriture;
  return e.encart.dessiner(lectureDe(neg, decisionId), { avant, apres });
}

/**
 * Les deux liens du bas. Négociation ouverte : la facture d'origine de la négociation. Sinon (« À décider » compris) : la facture du dernier prix (`dernierAchat`, une ligne d'achat).
 * Une donnée manquante reste dite : « Facture : – ⓘ ».
 */
export function piedCarte({ ouverte, neg, dernierAchat, fournisseurId }) {
  let factureId = null;
  let raison = TEXTES_CARTE.sansFacture;
  if (ouverte) {
    factureId = neg?.discussion?.facture_origine_id ?? null;
    raison = neg?.discussion ? TEXTES_SUIVI.sansFacture : TEXTES_CARTE.negociationNonLue;
  } else factureId = dernierAchat?.facture_id ?? null;
  const fournisseur = fournisseurId ?? neg?.fournisseur_id ?? null;
  return h('p', { class: 'ta-hausse-ligne ta-carte-pied', dataset: { role: 'carte-pied' } },
    factureId ? h('a', { class: 'ta-lien', href: lien(`achatsfactures/examiner/${factureId}`), dataset: { role: 'ouvrir-facture' } }, TEXTES_SUIVI.ouvrirFacture)
      : h('span', { class: 'ta-sous', dataset: { role: 'facture-absente' } }, 'Facture : ', valeurManquante(raison, 'Facture')),
    fournisseur ? h('a', { class: 'ta-lien', href: lien(adresseFournisseur(fournisseur)), dataset: { role: 'fiche-fournisseur' } }, 'Fiche du fournisseur')
      : h('span', { class: 'ta-sous', dataset: { role: 'fiche-absente' } }, 'Fiche du fournisseur : ', valeurManquante(TEXTES_CARTE.sansFournisseur, 'Fiche du fournisseur')));
}
