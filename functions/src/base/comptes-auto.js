// 180 (23/12/2026) : LA PASSE DE L'ÉTOILE « AUTOMATIQUE » DU CARNET DES COMPTES. La base pose le compte retenu sur les factures arrivées après le réglage, jamais là où une personne a répondu, jamais
// sur une facture rejetée ni avant ses contrôles : tout est jugé par la base (valider_comptes_auto). Voie du robot des règles, appelée par la routine de lecture (toutes les 2 minutes).
// AUCUN appel à une IA, aucun service extérieur. Ne fait jamais échouer la routine : sans la migration 180, ou en cas d'erreur, rien (le passage suivant réessaie). Journal : des nombres seulement.
export const COMPTES_AUTO_PAR_PASSAGE = 100;
export const SQL_COMPTES_AUTO_INSTALLE = "select coalesce(has_function_privilege(to_regprocedure('public.valider_comptes_auto(integer)'), 'execute'), false) as installe";
export const SQL_COMPTES_AUTO = 'select public.valider_comptes_auto($1::integer) as r';

export async function passerComptesAuto({ acces, config, robot, journal = () => {}, maintenant = Date.now }) {
  const debut = maintenant();
  try {
    const r = await acces.dansTransaction(config, robot, false, async (cx) => {
      if (!(await cx.interroger(SQL_COMPTES_AUTO_INSTALLE)).rows[0]?.installe) return null;
      return (await cx.interroger(SQL_COMPTES_AUTO, [COMPTES_AUTO_PAR_PASSAGE])).rows[0]?.r ?? null;
    });
    const cases = Number(r?.cases) || 0;
    const erreurs = Number(r?.erreurs) || 0;
    if (cases > 0) journal({ action: 'comptes_auto', statut: 'ok', code: 'comptes_poses', nombre: cases, dureeMs: maintenant() - debut });
    if (erreurs > 0) journal({ action: 'comptes_auto', statut: 'erreur', code: 'factures_passees', nombre: erreurs });
  } catch (e) {
    journal({ action: 'comptes_auto', statut: 'erreur', code: `base:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` });
  }
}
