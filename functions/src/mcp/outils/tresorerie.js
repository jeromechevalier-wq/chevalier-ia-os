// Outils Trésorerie de l'assistant d'une maison (M1, 24/12/2026) : catalogue À PART (OUTILS_TRESORERIE), jamais dans OUTILS (le catalogue du CRM, figé par les tests).
// QUATRE outils, tous en LECTURE SEULE. Proposés seulement dans une maison dont le module Trésorerie est actif, aux seules personnes qui voient l'écran (mcp/gestionnaire.js et mcp/outils-maison.js),
// et recontrôlés par le service de la Trésorerie puis par la base.
// Ce fichier ne contient que les noms, les schémas, les descriptions et l'appel du service (`contexte.tresorerie()`, injecté depuis index.js) : AUCUN import de `base/` (le dossier mcp/ est copié chez
// les clients, où `base/` n'existe pas : là, `tresorerie()` rend null et chaque outil répond « pas branchée »). La voie vient du jeton vérifié, jamais des arguments.
import { z } from 'zod';
import { voieDeLAssistant } from '../voie-assistant.js';

export const PROFILS_LECTURE_TRESORERIE = Object.freeze(['lecture', 'ecriture', 'complet']);
export const MESSAGE_TRESORERIE_PAS_BRANCHEE = 'La Trésorerie n\'est pas branchée sur ce serveur.';
export const MESSAGE_TRESORERIE_SOUCI = 'La Trésorerie a un souci, réessaie dans un instant.';
const LECTURE_SEULE = 'Lecture seule : cet outil n\'écrit rien. Les chiffres sont ceux de l\'écran ; les montants sont en euros (texte à 2 décimales, « - » = à payer). Les salaires sont regroupés en une ligne « Salaires », sans aucun nom.';

/** Un appel : le service de l'écran, avec l'e-mail et la voie du jeton. Une erreur écrite par nous passe telle quelle ; toute autre devient une phrase fixe (le journal du serveur ne doit rien citer). */
async function lire(contexte, action) {
  const service = typeof contexte.tresorerie === 'function' ? contexte.tresorerie() : null;
  if (!service) throw new Error(MESSAGE_TRESORERIE_PAS_BRANCHEE);
  try {
    return await service.executer({ voie: voieDeLAssistant(contexte.acteur), email: contexte.email }, { ...(contexte.args ?? {}), action });
  } catch (e) {
    if (e?.name === 'ErreurPorte') throw e;
    throw new Error(MESSAGE_TRESORERIE_SOUCI);
  }
}

export const lire_echeancier_tresorerie = {
  nom: 'lire_echeancier_tresorerie',
  profils: [...PROFILS_LECTURE_TRESORERIE],
  stricte: true,
  description: `Lit l'Échéancier de la Trésorerie (l'écran du même nom) : les factures à payer et à encaisser d'un mois ou d'une vue, leurs états, les compteurs et les totaux. vue : tout, a_payer, a_recevoir (le mois demandé) ; a_encaisser_en_retard, en_retard, a_payer_7j, a_encaisser_7j, lettres_30j, sans_date (tous les mois). Les totaux et les compteurs sont ceux de la vue entière, même avec une recherche ; total_lignes compte les lignes trouvées, tronque dit qu'il en reste. Chaque ligne porte sa « note » (texte libre saisi à l'écran, null sinon). ${LECTURE_SEULE}`,
  schema: {
    mois: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu : AAAA-MM.').optional().describe('Mois AAAA-MM (défaut : le mois courant).'),
    vue: z.enum(['tout', 'a_payer', 'a_recevoir', 'a_encaisser_en_retard', 'en_retard', 'a_payer_7j', 'a_encaisser_7j', 'lettres_30j', 'sans_date']).optional().describe('Vue de la barre (défaut : tout).'),
    recherche: z.string().max(200).optional().describe('Texte cherché dans le nom, le numéro et la note, sans accents ni majuscules.'),
    limite: z.number().int().min(1).max(200).optional().describe('Lignes par page (1 à 200, défaut 100).'),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page (1 par défaut).'),
  },
  executer: (contexte) => lire(contexte, 'tresorerie_lire_tableau'),
};

export const lire_solde_a_venir_tresorerie = {
  nom: 'lire_solde_a_venir_tresorerie',
  profils: [...PROFILS_LECTURE_TRESORERIE],
  stricte: true,
  description: `Lit le « Solde à venir » de la Trésorerie : le solde tapé à l'écran, le solde calculé, ce qui reste à payer et à recevoir d'ici la fin du mois, semaine par semaine. null = aucun solde tapé à l'écran, ce n'est pas zéro. detail = true ajoute les lignes qui expliquent les chiffres. ${LECTURE_SEULE}`,
  schema: { detail: z.boolean().optional().describe('Ajouter les lignes et leurs rubriques (défaut : non).') },
  executer: (contexte) => lire(contexte, 'tresorerie_lire_prevision'),
};

export const lister_societes_tresorerie = {
  nom: 'lister_societes_tresorerie',
  profils: [...PROFILS_LECTURE_TRESORERIE],
  stricte: true,
  description: `Liste les Sociétés de la Trésorerie (l'écran du même nom) : nom, sens (client ou fournisseur), nombre de lignes et de dépenses récurrentes. ${LECTURE_SEULE}`,
  schema: {},
  executer: (contexte) => lire(contexte, 'tresorerie_lire_societes'),
};

export const lister_depenses_qui_reviennent_tresorerie = {
  nom: 'lister_depenses_qui_reviennent_tresorerie',
  profils: [...PROFILS_LECTURE_TRESORERIE],
  stricte: true,
  description: `Liste les « Dépenses récurrentes » de la Trésorerie : société, rythme, jour, montant, prochaine date, arrêtée ou non. ${LECTURE_SEULE}`,
  schema: {},
  executer: (contexte) => lire(contexte, 'tresorerie_lire_repetitions'),
};

export const OUTILS_TRESORERIE = [lire_echeancier_tresorerie, lire_solde_a_venir_tresorerie, lister_societes_tresorerie, lister_depenses_qui_reviennent_tresorerie];
