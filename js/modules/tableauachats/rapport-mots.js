// Rapport des achats par catégorie (195, spec validée le 24/12/2026) : les MOTS, écrits une fois pour l'écran et pour l'assistant. Fichier PUR (aucun réseau, aucun écran),
// copié pour le serveur par scripts/preparer-fonctions.js (functions/partage/achats-rapport-mots.js).
import { CATEGORIES_AFFECTATION } from '../achatscommun/categories-achats.js';
import { formater } from '../achatscommun/formats-prix.js';
import { nomMois, jourEnClair } from './une-page-logique.js';

export const TITRE = 'Rapport des achats';
export const EXPLICATION = 'Ce que tu as acheté, mois par mois, rangé par catégorie de dépense. Montants hors taxes.';
export const LIGNE_AUCUN = 'aucun_chantier';
export const LIGNE_A_CHOISIR = 'a_choisir';
export const MOT_AUCUN = 'Aucun chantier, sans catégorie';
export const MOT_A_CHOISIR = 'Catégorie à choisir';
export const MOT_TOTAL = 'Total';
export const AIDE_AUCUN = 'Un achat rangé sur “Aucun chantier” n’a pas besoin de catégorie. Si tu lui en donnes une, il compte dans cette catégorie.';
/** Les dix lignes du tableau, toujours dans cet ordre. */
export const LIGNES_RAPPORT = Object.freeze([
  ...CATEGORIES_AFFECTATION.map((c) => Object.freeze({ code: c.code, mot: c.mot })),
  Object.freeze({ code: LIGNE_AUCUN, mot: MOT_AUCUN }),
  Object.freeze({ code: LIGNE_A_CHOISIR, mot: MOT_A_CHOISIR }),
]);
export const PHRASE_EXCLUSIONS = 'Les avoirs comptent en moins. Les factures rejetées et les factures de test ne sont pas comptées.';
export const PHRASE_MOIS_FACTURE = 'Un achat compte dans le mois de la date de sa facture.';
export const TEXTE_PANNE = 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.';
export const TEXTE_NON_INSTALLE = 'Les catégories ne sont pas encore installées dans cette base.';

/** « de novembre », « d’octobre ». */
export const deMois = (mois, { annee = false } = {}) => { const n = nomMois(mois, { annee }); return /^[aoeiuy]/i.test(n) ? `d’${n}` : `de ${n}`; };
export const phraseArrete = (arreteAu) => `Dernier mois terminé, arrêté au ${jourEnClair(arreteAu, { annee: true })}.`;
export const phraseMoisEnCours = (mois) => `${nomMois(mois, { majuscule: true })} n’est pas terminé : des factures vont encore arriver.`;
export const phraseAucuneFacture = (mois) => `Aucune facture datée ${deMois(mois, { annee: true })}.`;
/** Un montant en euros entiers ; jamais « -0 € » (entre -0,50 et 0, on écrit « 0 € »). */
export const euros0 = (n) => formater(Math.abs(n) < 0.5 ? 0 : n, 'euros0');
/** La part du total du mois encore à contrôler : { avant, montant, apres } (le montant est sur fond jaune à l'écran). */
export const phraseAControler = (mois, montant) => ({ avant: `Dans le total ${deMois(mois)} : `, montant: `${euros0(montant)} de factures encore à contrôler`, apres: '.' });
export const phraseSansMontant = (mois, n) => (n === 1
  ? `1 facture ${deMois(mois)} n’a pas de montant hors taxes : elle n’est pas comptée.`
  : `${n} factures ${deMois(mois)} n’ont pas de montant hors taxes : elles ne sont pas comptées.`);

// La liste ouverte par la ligne jaune (203, dessin « liste incomplète », partie « après »).
export const COLONNES_A_CHOISIR = Object.freeze(['Date', 'Fournisseur', 'Montant HT', 'À choisir']);
export const MOT_SANS_DATE = 'sans date';
export const MOT_TOTAL_A_CHOISIR = 'Total (le même que dans le rapport)';
export const RAISONS_A_CHOISIR = Object.freeze({
  sans_ligne: 'Aucune ligne lue sur la facture',
  ecart: 'Les lignes sont rangées, mais il reste un écart avec le total',
  sans_date: 'Comptée au jour où elle est arrivée',
});
export const MOT_RETOUR = 'Revenir au rapport';
export const TEXTE_LISTE_NON_INSTALLEE = 'Cette liste n’est pas encore installée dans cette base.';
export const LIEN_REPLI = 'Voir les factures du mois dont les catégories restent à faire';
export const SUITE_REPLI = '(cette liste peut en oublier)';
export const pastilleAChoisir = (mois) => `${MOT_A_CHOISIR} · ${nomMois(mois, { majuscule: true })}`;
export const phraseRienAChoisir = (mois) => `Aucune catégorie à choisir pour ${nomMois(mois)}.`;
