// Registre des outils MCP. Chaque outil déclare les profils autorisés ; le serveur n'expose et n'exécute que ceux du profil
// du jeton (deuxième niveau de protection, après le filtre « tools.include » côté Hermes).
//  lecture : lecture ; ecriture : + écriture ; agent-devis : liste blanche de 21 outils (devis, e-mail) ; assistant-devis : ces 21 + 3 (modifier les lignes, annuler, nouvelle version) ; complet : + suppression et restauration.
import { qui_suis_je } from './identite.js';
import { OUTILS_LECTURE } from './lecture.js';
import { OUTILS_ECRITURE } from './ecriture.js';
import { OUTILS_SUPPRESSION } from './suppression.js';
import { avecGarantie } from './garantie.js';
import { OUTILS_PROPOSITIONS_LECTURE, OUTILS_PROPOSITIONS_ECRITURE } from './propositions.js';
import { OUTILS_RESEAUX_LECTURE, OUTILS_RESEAUX_ECRITURE } from './reseauxsociaux.js';
import { OUTILS_PILOTAGE } from './pilotage.js';

export const OUTILS = [qui_suis_je, ...OUTILS_LECTURE, ...OUTILS_PROPOSITIONS_LECTURE, ...OUTILS_RESEAUX_LECTURE, ...OUTILS_PILOTAGE, ...OUTILS_ECRITURE, ...OUTILS_PROPOSITIONS_ECRITURE, ...OUTILS_RESEAUX_ECRITURE, ...OUTILS_SUPPRESSION].map(avecGarantie); // la règle « aucun e-mail ne part tout seul » est ajoutée aux outils des devis

/** Écritures qui ne sont pas annulables par restaurer_depuis_audit. */
export const OUTILS_NON_ANNULABLES = Object.freeze(['valider_proposition', 'refuser_proposition']);

/** Outils destructifs qui ne s'appellent pas supprimer_* : la restauration, annuler_derniere_modification_devis (même logique) et modifier_lignes_devis (peut retirer des lignes et des sections). */
const OUTILS_DESTRUCTIFS = Object.freeze(['restaurer_depuis_audit', 'modifier_lignes_devis', 'annuler_derniere_modification_devis', 'defaire_article_interne_achat']); // C5-2 : défaire un article interne n'est pas annulable

export const outilsAutorises = (profil, outils = OUTILS) => outils.filter((o) => o.profils.includes(profil));

/**
 * Annotations MCP (Claude et ChatGPT les lisent pour classer les outils sans les bloquer par défaut) :
 *  - lecture (ouverte au profil lecture) : readOnlyHint ;
 *  - supprimer_*, restaurer_depuis_audit, annuler_derniere_modification_devis (même logique) et modifier_lignes_devis (il peut retirer des lignes) : destructiveHint ;
 *  - autres écritures : ni lecture seule ni destructrices, jamais idempotentes ;
 *    sauf valider_proposition et refuser_proposition, les décisions de la file « À valider » : elles NE passent PAS par le journal d'audit
 *    (décision atomique dans coeur/propositions.js), donc restaurer_depuis_audit ne les annule pas (OUTILS_NON_ANNULABLES) ; rappelées, elles refusent
 *    (déjà décidée), d'où idempotentHint faux, et elles ne détruisent rien (la proposition reste lisible), d'où destructiveHint faux.
 *    Toutes les autres écritures sont annulables par restaurer_depuis_audit, sauf preparer_email (opération devisPreparerEmail : refusée par restaurer.js pour un devis finalisé, et le brouillon d'e-mail créé resterait).
 * Aucun outil ne sort du CRM : openWorldHint toujours faux.
 */
export function annotationsDe(outil) {
  const lecture = outil.lectureSeule ?? outil.profils.includes('lecture'); // lectureSeule : vrai = lecture NON ouverte au profil lecture (Tableau de bord, super admin) ; faux = ouvert à ce profil mais laisse une trace ; le filtre par profil reste `profils`
  const destructif = /^supprimer_/.test(outil.nom) || OUTILS_DESTRUCTIFS.includes(outil.nom);
  return { readOnlyHint: lecture, destructiveHint: !lecture && destructif, idempotentHint: lecture, openWorldHint: false };
}
