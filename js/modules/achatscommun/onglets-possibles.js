// Les onglets à deux niveaux d'une chose parente (fournisseur, chantier…) ouvrent leurs FACTURES en sous-onglets : c'est le module Factures qui les monte (page Examiner). Sans le module Factures
// dans le menu, la liste garde l'ancienne façon de faire (repli : rien ne se perd). Un seul endroit pour cette règle côté modules Achats (un module Achats n'en importe pas un autre).
export const ongletsPossibles = () => typeof document !== 'undefined' && !!document.querySelector('.menu a.menu-entree[data-chemin^="achatsfactures/"]');

/** « Voir dans Prix et hausses » : seulement si l'espace a ce module dans son menu (rien ne mène à une page absente). */
export const prixEtHaussesPossible = () => typeof document !== 'undefined' && !!document.querySelector('.menu a.menu-entree[data-chemin^="tableauachats/"]');
