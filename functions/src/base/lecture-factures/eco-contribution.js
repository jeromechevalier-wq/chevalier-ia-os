// Module PUR (aucun import) : reconnaître une éco-contribution à sa désignation LUE. Décision du propriétaire : une éco-contribution n'a jamais de cadre jaune.
// UN seul motif, valable en JavaScript (drapeau i) ET en Postgres (~*) : jamais de \b. Il sert au garde-fou du rattrapage (factures-reperes-lot.js), à la pose des repères
// (factures-reperes.js) et, recopié à l'identique (test statique), à l'écran (js/modules/achatsfactures/reperes-facture.js).
// Accepté en DÉBUT de désignation, mot entier : éco-contribution, éco-participation, écotaxe (accent ou non, accent décomposé ou cassé, espace, tiret ou rien), « éco-part » (avec ou sans point), DEEE, D3E.
// Accepté aussi depuis le 22/12/2026 (décision du propriétaire, question 11 des fournisseurs suivants : « taxe activité polluante éco contrib / DEEE » = éco-contribution) : une désignation qui
// COMMENCE par « taxe activité polluante » suivi TOUT DE SUITE du mot « éco ». Étroit exprès : une « taxe » tout court n'est pas une éco-contribution (les « Taxes environnementales » restent ce qu'elles sont).
// Refusé : la mention plus loin dans la désignation, et tout mot qui commence seulement pareil.
export const MOTIF_ECO = String.raw`^\s*(?:(?:e\u0301?|[éÉ\uFFFD])co(?:\s|-)*(?:contributions?|participations?|taxes?|part\.?)|d(?:eee|3e)|taxe\s+activit(?:e\u0301?|[éÉ\uFFFD])\s+polluante\s+(?:e\u0301?|[éÉ\uFFFD])co)(?![0-9A-Za-zÀ-ÿ])`;
const ECO = new RegExp(MOTIF_ECO, 'i');
export const estEcoContribution = (designation) => typeof designation === 'string' && ECO.test(designation);
