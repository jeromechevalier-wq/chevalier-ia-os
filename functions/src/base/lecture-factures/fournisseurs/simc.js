// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR SIMC (matériaux de construction) : ne concerne AUCUNE autre facture.
// Décision du propriétaire (07/12/2026) : du code propre à un fournisseur est accepté s'il est clairement repéré, un fichier par fournisseur, dans ce dossier.
// Chaque fournisseur ajouté s'inscrit dans `index.js` ; ce fichier ne contient que ce qui a été constaté sur les factures de ce fournisseur (rien de deviné).
// Constats : (1) un « frais fixe » est écrit à part en pied de la dernière page, hors du tableau des lignes ; (2) la facture a plusieurs pages.
// Le SIREN n'est pas écrit ici (dépôt public, aucune donnée de fournisseur à recopier de mémoire) : la règle se choisit sur le NOM lu ; ajouter le SIREN dans `sirens` quand il est mesuré.
// ======================================================================================================
export default Object.freeze({
  id: 'simc',
  nom: 'SIMC',
  sirens: Object.freeze([]),
  motsNom: Object.freeze(['simc']),
  consigne: [
    'Consigne propre à ce fournisseur (SIMC) :',
    '- La facture compte plusieurs pages : lis TOUTES les pages, jusqu\'à la dernière, avant de répondre.',
    '- Un « frais fixe » est écrit à part, en pied de la dernière page, hors du tableau des lignes : mets-le dans "frais_pied" (montant HT et taux de TVA), sans le répéter dans "lignes" s\'il n\'y figure pas.',
  ].join('\n'),
});
