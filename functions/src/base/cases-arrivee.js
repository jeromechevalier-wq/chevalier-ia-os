// Les CASES ATTENDUES d'une facture à son arrivée (moteur de règles, PR R1, migration 104) : chaque chemin d'arrivée côté serveur (ajout par l'écran ou l'assistant, pièce du Courrier)
// appelle la porte de la base `assurer_cases_facture` dans SA transaction, juste après avoir créé la facture. Fichier SANS import (appelé par des fichiers qui n'importent pas la porte).
// L'arrivée d'une facture n'échoue JAMAIS à cause du moteur : point de sauvegarde, et toute erreur (fonction absente, droit retiré par le retour arrière, voie refusée) est annulée
// jusqu'à ce point ; la passe de rattrapage de la routine de lecture posera les cases plus tard. Idempotent (la base ne pose rien sur une facture qui a déjà ses cases).
export const SQL_CASES_INSTALLEES = "select to_regprocedure('public.assurer_cases_facture(uuid, text)') is not null as installe";
export const SQL_ASSURER_CASES = 'select public.assurer_cases_facture($1::uuid, $2) as n';
export const SQL_RATTRAPER_CASES = 'select public.rattraper_cases_factures($1::integer) as n';
/** 178 (23/12/2026) : l'étoile « automatique » d'un texte lu : la base pose le choix du lien, sans clic, sur les factures arrivées après ce réglage. */
export const SQL_CHOIX_AUTO_INSTALLE = "select to_regprocedure('public.valider_choix_auto(integer)') is not null as installe";
export const SQL_VALIDER_CHOIX_AUTO = 'select public.valider_choix_auto($1::integer) as r';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POINT = 'r1_cases_facture';

/**
 * Pose les cases attendues d'une facture qui vient d'arriver, sans jamais faire échouer la transaction de l'appelant.
 * @param {{ interroger: (sql: string, valeurs?: unknown[]) => Promise<{ rows: object[] }> }} cx la connexion, DANS une transaction ouverte
 * @param {string} factureId
 * @param {'arrivee'|'rattrapage'} [declencheur]
 * @returns {Promise<{ pose: boolean, n?: number, raison?: string }>} jamais d'exception
 */
export async function assurerCasesFacture(cx, factureId, declencheur = 'arrivee') {
  if (typeof factureId !== 'string' || !UUID.test(factureId)) return { pose: false, raison: 'sans_facture' };
  try { await cx.interroger(`savepoint ${POINT}`); } catch { return { pose: false, raison: 'erreur' }; }
  try {
    if (!(await cx.interroger(SQL_CASES_INSTALLEES)).rows[0]?.installe) {
      await cx.interroger(`release savepoint ${POINT}`);
      return { pose: false, raison: 'non_installe' };
    }
    const n = Number((await cx.interroger(SQL_ASSURER_CASES, [factureId, declencheur])).rows[0]?.n ?? 0);
    await cx.interroger(`release savepoint ${POINT}`);
    return { pose: true, n };
  } catch {
    try { await cx.interroger(`rollback to savepoint ${POINT}`); await cx.interroger(`release savepoint ${POINT}`); } catch { /* la transaction de l'appelant dira elle-même son erreur */ }
    return { pose: false, raison: 'erreur' };
  }
}
