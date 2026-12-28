// Le catalogue de « /assistant » : À PART de celui de /mcp, et il ne contient QUE des lectures. Aucun import de base/, partage/ ni coeur/.
import { qui_suis_je } from './qui-suis-je.js';
import { lister_factures_achat, lire_facture_achat, obtenir_fichier } from './factures.js';
import { hausses_prix, lister_negociations } from './prix.js';
import { lister_articles_achat, lire_article_achat } from './articles.js';
import { tableau_de_bord_achats, depenses_achats } from './synthese.js';
import { lister_fournisseurs, lire_fournisseur } from './fournisseurs.js';
import { chercher } from './chercher.js';
import { lister_chantiers, lire_chantier } from './chantiers.js';
import { lister_bons_livraison } from './bons.js';

export const ACTIONS = Object.freeze([qui_suis_je, lister_factures_achat, lire_facture_achat, obtenir_fichier, hausses_prix, lister_negociations, lister_articles_achat, chercher, lister_chantiers, lire_chantier, lister_bons_livraison, tableau_de_bord_achats, depenses_achats, lister_fournisseurs, lire_fournisseur, lire_article_achat]);

/** Toutes les actions de cette adresse lisent seulement : la marque est posée ICI, aucune action ne peut s'en donner une autre. */
export const ANNOTATIONS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

/** Une action n'existe que si son module d'écran (ou l'un d'eux) est visible par la personne (`modules`) ; sans module (qui_suis_je), toujours. */
export const actionsPermises = (actions, modules) => actions.filter((a) => a.module === null || [a.module].flat().some((m) => modules.includes(m)));
