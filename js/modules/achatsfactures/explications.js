// Textes de la fenêtre « Nos contrôles anti-arnaque » (07/12/2026, dessin validé) : courts, vocabulaire comptable, sans exemples.
// Chaque phrase dit ce que fait controles.js (et la base : un n° déjà accepté ne peut pas être accepté une seconde fois).

export const EN_TETE = [
  'Orange ou rouge : acceptation possible, avec motif (sauf n° déjà accepté).',
  'Gris : non contrôlé (motif parfois demandé), ou simple information pour l’IBAN.',
  'Doute sur un IBAN : appeler le fournisseur à un numéro déjà connu.',
];

export const EXPLICATIONS = {
  totaux: { quoi: 'HT + TVA = TTC (tolérance 0,02 €).', rouge: 'écart.' },
  siret: { quoi: 'Numéro lu sur la facture : présent et valide (aucune recherche dans l’annuaire). Fournisseur d’un autre pays de l’UE : son n° de TVA lui sert d’identifiant (gris, pas de SIRET).', orange: 'SIREN seul (lu dans les mentions légales ou déduit du n° de TVA), ou numéro relu sur l’image.', rouge: 'numéro absent ou invalide.' },
  // B7 (22/12/2026) : textes à confirmer par le propriétaire.
  destinataire: { quoi: 'SIRET ou SIREN (écrit, ou tiré du n° de TVA) ; à défaut, le nom de l’entreprise suffit, ou un autre nom de l’entreprise déclaré dans les réglages.', orange: 'adresse seule, ou même nom avec une autre forme juridique.', rouge: 'autre numéro, ou nom et adresse différents.' },
  doublon: { quoi: 'Même fournisseur et même n° ; sans n°, même TTC et même date.', orange: 'doublon possible.', rouge: 'n° déjà accepté.' },
  doublon_contenu: { quoi: 'Même fournisseur, même total et mêmes lignes de produits (références et quantités), même avec un autre n° ou une autre date. Information : rien n’est bloqué.', orange: 'même total et la plupart des lignes identiques (2 au moins).', rouge: 'presque toutes les lignes identiques et même total HT.' },
  iban: { quoi: 'IBAN connu dès 2 factures acceptées du même fournisseur : pas d’alerte. Information, jamais bloquant. Un IBAN nouveau se reconnaît d’un clic (« Je reconnais ce nouvel IBAN ») : la ligne passe au vert pour toutes les factures de ce fournisseur au même IBAN, et « Ne plus reconnaître cet IBAN » défait ce choix.', orange: 'IBAN différent de celui que ce fournisseur utilisait.' },
  lignes: { quoi: 'Somme des lignes = total HT.', orange: 'écart.' },
};

/** Ordre et titres des contrôles, pour la fenêtre qui les liste tous. */
export const ACTIFS = [
  { id: 'totaux', titre: 'Totaux' },
  { id: 'siret', titre: 'SIRET du fournisseur' },
  { id: 'destinataire', titre: 'Destinataire' },
  { id: 'doublon', titre: 'Doublon' },
  { id: 'doublon_contenu', titre: 'Doublon probable (même contenu)' },
  { id: 'iban', titre: 'IBAN' },
  { id: 'lignes', titre: 'Lignes' },
];
