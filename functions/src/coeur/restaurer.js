// Restauration d'une opération d'après l'audit (plan-mcp.md 5.2) : on rejoue les lignes À L'ENVERS.
//  - création annulée = suppression du document ;
//  - modification annulée = remise de la copie « avant » ;
//  - suppression annulée = recréation avec le MÊME identifiant (les liens personneId, affaireId… restent valides).
//    Exception (mode test, PR 3) : un devis de test finalisé supprimé (numéro TEST-…) n'est jamais recréé ; sa copie « avant » reste lisible dans le journal. Les DEV- (D18bis) et les brouillons se restaurent.
// Un document qui a changé depuis l'opération (état actuel ≠ état « après » gardé dans l'audit) n'est pas touché, sauf `forcer`.
// La restauration passe par le même moteur que toute écriture : elle laisse sa propre trace (action « restaurer ») et peut elle-même
// être restaurée. Si une copie manque réellement (écriture échouée, copie perdue), message clair, et la sauvegarde prend le relais.
import { COLLECTIONS as C } from './donnees.js';
import { egal, sansId } from './canonique.js';
import { ErreurEcriture, executerEcritures } from './ecriture.js';
import { recalculerMontantsAffaires } from './devis.js';
import { estNumeroTest } from '../../partage/devis.js';
import { OUTILS_SUPPRESSION_TESTS } from './mode-test.js';

/** Opérations de devis qui figent le devis (fonctions du serveur, voir coeur/devis.js) : jamais restaurées. */
const OUTILS_DEVIS_FIGES = ['devisFinaliser', 'devisChangerStatut'];
/** Opérations de devis qui touchent un devis déjà finalisé SANS le figer : archiver, historique des envois (statut inchangé). Elles se défont même si le devis n'est plus un brouillon. */
const OUTILS_DEVIS_SUR_FINALISE = ['devisArchiver', 'devisEnregistrerEnvoi', 'devisSupprimer', 'devisChoisirAffaire'];
/** Opérations qui recalculent le montant de l'affaire : leurs lignes « affaire » ne sont jamais remises d'après une copie, le montant se recalcule APRÈS l'écriture (suppression d'un devis ; choix d'une affaire, qui se défait en revenant « sans affaire »). */
const OUTILS_DEVIS_RECALCUL_APRES = ['devisSupprimer', 'devisChoisirAffaire'];
/** Identité d'une maison (reglages_maison/public : nom et logo ; reglages_maison/identite : identité légale, 30/11/2026) : collection et outil écrits par l'écran
 *  (js/os/identite-maison.js, OUTIL_JOURNAL_IDENTITE ; js/os/identite-legale.js). Jamais restaurés d'après le journal. */
export const COLLECTION_IDENTITE_MAISON = 'reglages_maison';
export const OUTIL_IDENTITE_MAISON = 'mon_espace_maison';
const VOIE_DE_SECOURS ='Pour corriger un devis finalisé, créer la version suivante (nouvelle_version_devis, ou depuis l’écran).';

/** Ce qu'il faudrait faire pour défaire une ligne : 'supprimer' | 'remplacer' | 'recreer' | 'rien' | 'conflit'. */
function decider(courant, ligne) {
  if (egal(courant, ligne.apres)) return ligne.avant ? (courant ? 'remplacer' : 'recreer') : 'supprimer';
  if (egal(courant, ligne.avant)) return 'rien'; // déjà dans l'état d'avant (écriture jamais arrivée, ou déjà défaite)
  return 'conflit';
}

const RAISONS = {
  conflit: 'Le document a changé depuis cette opération (restaurer avec forcer: true l’écraserait).',
  rien: 'Déjà dans l’état d’avant.',
};

/** `reserver(operations)` : appelé juste avant d'écrire (plafonds du jeton) ; une restauration qui supprime compte comme suppression. */
/** `outil` : le nom écrit dans le journal (restaurer_depuis_audit par défaut ; annuler_derniere_modification_devis pour l'annulation d'un brouillon). */
/** Outils dont l'opération ne se défait que par un super admin (09/11/2026) : sinon la restauration contournerait la réservation de l'outil. */
export const OUTILS_RESERVES_SUPER_ADMINS = Object.freeze(['modifier_reglages_devis']);

// pilotage_parametres : le réglage des tableaux (qui voit quelle tuile) ne s'écrit que par pilotageEnregistrerReglages (Jérôme) ; son journal ne garde d'ailleurs aucune valeur, donc rien à restaurer.
export const COLLECTIONS_RESERVEES_SUPER_ADMINS = Object.freeze([C.devisParametres, 'pilotage_parametres']); // seul modifier_reglages_devis écrit la première côté serveur

/** Marge : une version absente de l'opération ne la laisse passer que si elle est antérieure de plus de 2 minutes (égalité, quasi-simultané et date illisible = refus). */
const MARGE_CREATION_MS = 120_000;
/** Date en millisecondes : `Date` (mémoire) ou Timestamp Firestore (`toMillis`) ; NaN si illisible. */
const millisDe = (d) => (d instanceof Date ? d.getTime() : typeof d?.toMillis === 'function' ? d.toMillis() : NaN);

export async function restaurerOperation({ donnees, ctx, operationId, apercu = true, forcer = false, reserver = null, outil = 'restaurer_depuis_audit', superAdmin = false }) {
  let lignesAudit = (await donnees.liste(C.audit, { champ: 'operationId', valeur: operationId }))
    .filter((l) => l.statut !== 'echec')
    .sort((a, b) => (b.ordre ?? 0) - (a.ordre ?? 0));
  if (!lignesAudit.length) {
    throw new ErreurEcriture('introuvable', 'Aucune écriture réussie pour cette opération (identifiant inconnu, ou toutes ont échoué).');
  }
  // Identité d'une maison (Réglages > Mon espace) : nom et logo (27/11/2026 ; la copie du journal est PARTIELLE : ancien nom, « ancien logo » en texte, jamais l'image ;
  // la remettre remplacerait tout le document, mode_crm et connexion_neutre effacés) ; identité légale, SIREN et adresse (30/11/2026 ; le document exige sa propre ligne
  // de journal, que la restauration n'écrit pas). Tout reglages_maison : refusé, même avec forcer, même pour un super admin.
  if (lignesAudit.some((l) => l.collection === COLLECTION_IDENTITE_MAISON || l.outil === OUTIL_IDENTITE_MAISON)) {
    throw new ErreurEcriture('restauration_refusee', 'Cette opération a changé l’identité de l’espace (nom, logo, SIREN ou adresse) : elle ne se défait pas avec le journal. À refaire depuis Réglages > Mon espace. Rien n\'a été restauré.');
  }
  // Par outil ET par collection : une restauration écrit ses lignes sous son propre nom (restaurer_depuis_audit) sur la même collection ; « restaurer la restauration » contournerait sinon la réservation.
  if (!superAdmin && lignesAudit.some((l) => OUTILS_RESERVES_SUPER_ADMINS.includes(l.outil) || COLLECTIONS_RESERVEES_SUPER_ADMINS.includes(l.collection))) {
    throw new ErreurEcriture('restauration_refusee', 'Cette opération a été faite par un outil réservé aux super admins : elle ne se défait pas avec ce compte. Rien n\'a été restauré.');
  }
  // Une transition de devis réécrit aussi le montant de l'affaire (`montantDevis*`) : défaire cette ligne avec une copie entière de l'affaire effacerait ce qui a changé depuis (titre, étape, documents).
  // Exception : la suppression d'un devis (devisSupprimer) et le choix d'une affaire (devisChoisirAffaire) ; seules ses lignes « devis » sont restaurées, le montant de l'affaire est recalculé APRÈS l'écriture (hors transaction), jamais rétabli d'après une copie.
  const supprimeDevis = lignesAudit.some((l) => OUTILS_DEVIS_RECALCUL_APRES.includes(l.outil));
  const affairesARecalculer = supprimeDevis ? [...new Set(lignesAudit.filter((l) => l.collection === C.affaires).map((l) => l.docId))] : [];
  if (!supprimeDevis && lignesAudit.some((l) => /^devis/.test(l.outil ?? '') && l.collection === C.affaires)) {
    throw new ErreurEcriture('restauration_refusee', 'Cette opération a changé un devis et recalculé le montant de l’affaire : elle ne se défait pas avec le journal. Pour revenir en arrière, crée une nouvelle version du devis (nouvelle_version_devis) ou change son statut : le montant est recalculé.');
  }
  // Une finalisation (numéro consommé, prix figés) ou un changement de statut d'un devis ne se défait pas d'après le journal : créer la version suivante (nouvelle_version_devis).
  if (lignesAudit.some((l) => OUTILS_DEVIS_FIGES.includes(l.outil))) {
    throw new ErreurEcriture('restauration_refusee', `Cette opération a finalisé ou changé le statut d’un devis : elle ne se défait pas avec le journal (le numéro serait perdu). ${VOIE_DE_SECOURS}`);
  }
  if (supprimeDevis) lignesAudit = lignesAudit.filter((l) => l.collection === C.devis); // l'affaire n'est jamais remise d'après une copie : son montant se recalcule
  const copies = await Promise.all(lignesAudit.map((l) => donnees.document(C.auditAvant, l.id)));
  const perimees = lignesAudit.filter((_, i) => !copies[i]);
  if (perimees.length) {
    throw new ErreurEcriture('copie_expiree', `Les copies « avant » de cette opération manquent : ${perimees.length} ligne(s) sur ${lignesAudit.length}. Utiliser une sauvegarde (copie Google ou export JSON).`, { perimees: perimees.length });
  }
  const courants = await Promise.all(lignesAudit.map((l) => donnees.document(l.collection, l.docId)));
  // Même avec `forcer` : un devis qui n'est plus un brouillon (finalisé à l'écran après sa création par l'assistant, par exemple) ne se supprime ni ne se remet en brouillon par le journal.
  const figee = lignesAudit.find((l, i) => l.collection === C.devis && courants[i] && courants[i].statut !== 'brouillon' && !OUTILS_DEVIS_SUR_FINALISE.includes(l.outil));
  // Mode test : le marquage d'un devis finalisé se défait par l'outil inverse (aperçu et code), pas par une nouvelle version.
  const voieMarquage = 'Pour revenir en arrière, utiliser l’outil inverse (demarquer_test ou marquer_test), avec son aperçu et son code (sauf un devis TEST- finalisé, qui reste un test).';
  if (figee) throw new ErreurEcriture('restauration_refusee', 'Un devis de cette opération n’est plus un brouillon : il ne se restaure pas avec le journal, même avec forcer. ' + (['marquerTest', 'demarquerTest'].includes(figee.outil) ? voieMarquage : VOIE_DE_SECOURS));
  // Archivage / envoi défaits « de force » sur un devis dont le statut a changé depuis (signé, refusé…) : on remettrait l'ancien statut, ce qui contourne la règle des statuts.
  const statutChange = lignesAudit.find((l, i) => l.collection === C.devis && courants[i] && OUTILS_DEVIS_SUR_FINALISE.includes(l.outil) && copies[i]?.apres && courants[i].statut !== copies[i].apres.statut);
  if (statutChange) throw new ErreurEcriture('restauration_refusee', 'Le statut de ce devis a changé depuis cette opération : elle ne se défait plus avec le journal, même avec forcer. ' + VOIE_DE_SECOURS);
  // Choix d'une affaire : si une version de la même racine est apparue DEPUIS (nouvelle version), la défaire laisserait la racine à moitié rattachée : refusé, même avec forcer.
  const racinesChoix = new Set(lignesAudit.map((l, i) => (l.outil === 'devisChoisirAffaire' && l.collection === C.devis ? (copies[i]?.avant?.racineId ?? l.docId) : null)).filter(Boolean));
  if (racinesChoix.size) {
    // Seules comptent les versions créées APRÈS l'opération (créées moins de 2 minutes avant la date du journal, ou après : `ctx.maintenant` est fixé au début de la demande, avant la transaction) : une version absente de l'opération mais plus ancienne (un brouillon déjà posé sur l'affaire, par exemple) ne bloque pas. Date illisible : dans le doute, on refuse.
    const dansOperation = new Set(lignesAudit.filter((l) => l.collection === C.devis).map((l) => l.docId));
    const dateOperation = lignesAudit.map((l) => millisDe(l.date)).reduce((a, b) => (Number.isNaN(a) || Number.isNaN(b) ? NaN : Math.max(a, b)), -Infinity);
    for (const racine of racinesChoix) {
      const depuis = (await donnees.liste(C.devis, { champ: 'racineId', valeur: racine })).find((v) => !dansOperation.has(v.id) && !(millisDe(v.creeLe) < dateOperation - MARGE_CREATION_MS));
      if (depuis) throw new ErreurEcriture('restauration_refusee', 'Une version de ce devis a été créée depuis le choix de l’affaire : l’opération ne se défait plus avec le journal, même avec forcer.');
    }
  }
  // Un devis supprimé puis déjà rétabli (puis peut-être changé de statut) ne se « restaure » pas une seconde fois, même avec forcer.
  const dejaRetabli = lignesAudit.find((l, i) => l.outil === 'devisSupprimer' && l.collection === C.devis && courants[i]);
  if (dejaRetabli) throw new ErreurEcriture('restauration_refusee', 'Ce devis supprimé existe déjà (il a été rétabli) : il ne se restaure pas une seconde fois, même avec forcer. ' + VOIE_DE_SECOURS);
  // Recréer un devis supprimé : refusé si sa racine a déjà un brouillon ou un devis de même version (deux devis finalisés au même numéro sinon).
  for (let i = 0; i < lignesAudit.length; i += 1) {
    const l = lignesAudit[i];
    const avant = copies[i]?.avant;
    if (l.collection !== C.devis || courants[i] || !avant) continue;
    if (['devisSupprimer', ...OUTILS_SUPPRESSION_TESTS].includes(l.outil) && estNumeroTest(avant.numero)) throw new ErreurEcriture('restauration_refusee', 'Ce devis de test (numéro TEST-…) a été supprimé : un test supprimé reste supprimé ; sa copie « avant » reste lisible dans le journal (lire_audit).');
    const freres = await donnees.liste(C.devis, { champ: 'racineId', valeur: avant.racineId ?? l.docId });
    const conflit = freres.find((v) => v.id !== l.docId && (v.statut === 'brouillon' || (v.version ?? 1) === (avant.version ?? 1)));
    if (conflit) throw new ErreurEcriture('restauration_refusee', 'Ce devis ne peut pas être recréé : une autre version brouillon ou de même version existe déjà pour ce numéro. ' + VOIE_DE_SECOURS);
  }
  const lignes = lignesAudit.map((l, i) => {
    const copie = copies[i];
    const courant = sansId(courants[i]);
    const ligne = { collection: l.collection, id: l.docId, avant: copie.avant ?? null, apres: copie.apres ?? null };
    const decision = decider(courant, ligne);
    return { ...ligne, decision, courant };
  });

  const resume = lignes.map((l) => ({ collection: l.collection, docId: l.id, action: l.decision, ...(RAISONS[l.decision] ? { raison: RAISONS[l.decision] } : {}) }));
  const conflits = lignes.filter((l) => l.decision === 'conflit').length;
  if (apercu) return { operationId, apercu: true, lignes: resume, conflits, aDefaire: lignes.filter((l) => !['rien', 'conflit'].includes(l.decision)).length };

  if (conflits && !forcer) {
    throw new ErreurEcriture('restauration_refusee', `${conflits} document(s) ont changé depuis cette opération : rien n’a été restauré. Relire l’aperçu, ou restaurer avec forcer: true.`, { conflits, lignes: resume });
  }
  // Ce qui a été lu ci-dessus est exigé à l'écriture : un enregistrement fait entre-temps (écran, finalisation) n'est pas écrasé. Avec `forcer`, seuls les devis restent protégés (la règle des statuts ne se force pas).
  const operations = lignes
    .filter((l) => l.decision !== 'rien')
    .map((l) => ({ type: 'remplacer', collection: l.collection, id: l.id, donnees: l.avant, ...(!forcer || l.collection === C.devis ? { exigerAvant: l.courant } : {}) }));
  if (!operations.length) return { operationId, restauree: true, rienAFaire: true, ecritures: [] };
  await reserver?.(operations);
  const resultat = await executerEcritures({ donnees, ctx, outil, parametres: { operationId, forcer }, operations });
  // Devis supprimé puis rétabli : il compte de nouveau (s'il est signé, par exemple) ; le montant de l'affaire est recalculé d'après les devis, comme après toute transition.
  if (supprimeDevis && affairesARecalculer.length) await recalculerMontantsAffaires({ donnees, ctx, appliquer: true, affaireIds: affairesARecalculer });
  return { operationId, restauree: true, operationRestauration: resultat.operationId, ecritures: resultat.ecritures, ...(resultat.auditIncomplet ? { auditIncomplet: true, avertissement: resultat.avertissement } : {}) };
}
