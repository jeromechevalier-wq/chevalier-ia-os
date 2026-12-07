// Textes de la fenêtre « Nos contrôles anti-arnaque » (07/12/2026, dessin validé) : courts, vocabulaire comptable, sans exemples.
// Chaque phrase dit ce que fait controles.js (et la base : un n° déjà accepté ne peut pas être accepté une seconde fois).

export const EN_TETE = [
  'Orange ou rouge : acceptation possible, avec motif (sauf n° déjà accepté).',
  'Gris : non contrôlé (motif parfois demandé).',
  'Doute sur un IBAN : appeler le fournisseur à un numéro déjà connu.',
];

export const EXPLICATIONS = {
  totaux: { quoi: 'HT + TVA = TTC (tolérance 0,02 €).', rouge: 'écart.' },
  siret: { quoi: 'Annuaire officiel : existence, activité, dénomination.', orange: 'SIREN seul, ou dénomination différente ou non comparée.', rouge: 'numéro absent, invalide ou inconnu ; entreprise fermée.' },
  destinataire: { quoi: 'SIRET ou SIREN ; à défaut, nom et adresse.', orange: 'pas de numéro, nom ou adresse concordant.', rouge: 'autre numéro, ou nom et adresse différents.' },
  doublon: { quoi: 'Même fournisseur et même n° ; sans n°, même TTC et même date.', orange: 'doublon possible.', rouge: 'n° déjà accepté.' },
  iban: { quoi: 'Format et clé. Titulaire non vérifié.', orange: 'IBAN étranger.', rouge: 'IBAN invalide.' },
  'iban-historique': { quoi: 'Comparaison avec les IBAN vérifiés et les factures acceptées.', orange: 'premier IBAN, nouvel IBAN non vérifié, ou ancien IBAN.', rouge: 'IBAN changé, suspect ou faux.' },
  'iban-partage': { quoi: 'Même IBAN chez un autre fournisseur.', orange: 'sur une facture en attente ou refusée, ou ancienne vérification.', rouge: 'sur une facture acceptée, vérifié ou déclaré faux.' },
  lignes: { quoi: 'Somme des lignes = total HT.', orange: 'écart.' },
};

/** Ordre et titres des contrôles, pour la fenêtre qui les liste tous. */
export const ACTIFS = [
  { id: 'totaux', titre: 'Totaux' },
  { id: 'siret', titre: 'SIRET du fournisseur' },
  { id: 'destinataire', titre: 'Destinataire' },
  { id: 'doublon', titre: 'Doublon' },
  { id: 'iban', titre: 'IBAN' },
  { id: 'iban-historique', titre: 'IBAN et historique du fournisseur' },
  { id: 'iban-partage', titre: 'IBAN partagé' },
  { id: 'lignes', titre: 'Lignes' },
];
