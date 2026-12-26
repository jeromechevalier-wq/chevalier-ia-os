// Le catalogue de « /assistant » : À PART de celui de /mcp, et il ne contient QUE des lectures. Aucun import de base/, partage/ ni coeur/.
import { qui_suis_je } from './qui-suis-je.js';

export const ACTIONS = Object.freeze([qui_suis_je]);

/** Toutes les actions de cette adresse lisent seulement : la marque est posée ICI, aucune action ne peut s'en donner une autre. */
export const ANNOTATIONS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

/** Une action n'existe que si son module d'écran est visible par la personne (`modules`) ; sans module (qui_suis_je), toujours. */
export const actionsPermises = (actions, modules) => actions.filter((a) => a.module === null || modules.includes(a.module));
