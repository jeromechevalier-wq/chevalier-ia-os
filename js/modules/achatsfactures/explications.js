// Textes de la fenêtre « Nos contrôles anti-arnaque » (07/12/2026, dessin validé) : courts, vocabulaire comptable, sans exemples.
// Chaque phrase dit ce que fait controles.js. Contrôles 1 (22/12/2026, « obligatoire ou non ») : en-tête réécrit, ligne « Numéro et date » ajoutée ; ni « motif » ni « bloquant ».

export const EN_TETE = [
  'Vert : tout va bien.',
  'Orange ou rouge : à regarder. Rien n’est bloqué.',
  'Gris : contrôle non fait, ou information pas obligatoire.',
  'Obligatoire : numéro et date, total de la facture, SIREN du fournisseur, destinataire, agence du fournisseur, lignes. Tant qu’il en manque un, la facture n’est pas verte dans la liste.',
  'Doute sur un IBAN : appeler le fournisseur à un numéro déjà connu.',
];

export const EXPLICATIONS = {
  totaux: { quoi: 'Total hors taxe + TVA = total à payer (tolérance 0,02 €).', rouge: 'le compte n’est pas juste.' },
  siret: { quoi: 'Numéro lu sur la facture : présent et valide (aucune recherche dans l’annuaire). Fournisseur d’un autre pays de l’UE : son n° de TVA lui sert d’identifiant (gris, pas de SIRET).', orange: 'numéro relu sur l’image, ou doute sur les numéros.', rouge: 'numéro absent ou invalide.' },
  // B7 (22/12/2026) : textes à confirmer par le propriétaire.
  destinataire: { quoi: 'SIRET ou SIREN (écrit, ou tiré du n° de TVA) ; à défaut, le nom de l’entreprise suffit, ou un autre nom de l’entreprise déclaré dans les réglages.', orange: 'adresse seule, ou même nom avec une autre forme juridique.', rouge: 'autre numéro, ou nom et adresse différents.' },
  numero_date: { quoi: 'Le numéro et la date de la facture sont lus.', orange: 'l’un des deux manque.' },
  agence: { quoi: 'L’agence du fournisseur est choisie, ou proposée d’après la facture.', orange: 'aucune agence choisie.' },
  doublon: { quoi: 'Même fournisseur et même n° ; sans n°, même TTC et même date.', orange: 'doublon possible.', rouge: 'n° déjà porté par une facture qui compte.' },
  doublon_contenu: { quoi: 'Même fournisseur, même total et mêmes lignes de produits (références et quantités), même avec un autre n° ou une autre date. Information : rien n’est bloqué.', orange: 'même total et la plupart des lignes identiques (2 au moins).', rouge: 'presque toutes les lignes identiques et même total HT.' },
  bons_deja_factures: { quoi: 'Un bon de livraison validé sur cette facture n’est validé sur aucune autre.', orange: 'le même bon est sur une autre facture : facturé deux fois ? Une explication est demandée pour acquitter ce point.' },
  iban: { quoi: 'IBAN connu dès 2 factures du même fournisseur qui comptent : pas d’alerte. Information pas obligatoire. Un IBAN nouveau se reconnaît d’un clic (« Je reconnais ce nouvel IBAN ») : la ligne passe au vert pour toutes les factures de ce fournisseur au même IBAN, et « Ne plus reconnaître cet IBAN » défait ce choix.', orange: 'IBAN différent de celui que ce fournisseur utilisait.' },
  lignes: { quoi: 'L’addition des lignes recopiées par l’IA donne le total hors taxe écrit en bas.', orange: 'l’IA a oublié ou mal lu des lignes, ou la facture contient une erreur.' },
};

/** Ordre et titres des contrôles, pour la fenêtre qui les liste tous. */
export const ACTIFS = [
  { id: 'totaux', titre: 'Total de la facture' },
  { id: 'siret', titre: 'SIRET du fournisseur' },
  { id: 'destinataire', titre: 'Destinataire' },
  { id: 'numero_date', titre: 'Numéro et date' },
  { id: 'agence', titre: 'Agence du fournisseur' },
  { id: 'doublon', titre: 'Doublon' },
  { id: 'doublon_contenu', titre: 'Doublon probable (même contenu)' },
  { id: 'bons_deja_factures', titre: 'Bons de livraison' },
  { id: 'iban', titre: 'IBAN' },
  { id: 'lignes', titre: 'Lignes de la facture' },
];
