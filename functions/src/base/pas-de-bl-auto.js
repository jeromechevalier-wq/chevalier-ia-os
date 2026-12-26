// 227 (26/12/2026) : LA PASSE DE « PAS DE BL » POSÉ SEUL. La base choisit « Pas de BL » sur les lignes dont l'article a l'étoile « automatique », sur les factures arrivées après le réglage, seulement là où
// personne n'a jamais répondu : tout est jugé par la base (valider_pas_de_bl_auto). Voie du robot des règles, appelée par la routine de lecture (toutes les 2 minutes).
// AUCUN appel à une IA, aucun service extérieur. Ne fait jamais échouer la routine : sans la migration 227, ou en cas d'erreur, rien (le passage suivant réessaie). Journal : des nombres seulement.
export const PAS_DE_BL_AUTO_PAR_PASSAGE = 100;
export const SQL_PAS_DE_BL_AUTO_INSTALLE = "select coalesce(has_function_privilege(to_regprocedure('public.valider_pas_de_bl_auto(integer)'), 'execute'), false) as installe";
export const SQL_PAS_DE_BL_AUTO = 'select public.valider_pas_de_bl_auto($1::integer) as r';

export async function passerPasDeBlAuto({ acces, config, robot, journal = () => {}, maintenant = Date.now }) {
  const debut = maintenant();
  try {
    const r = await acces.dansTransaction(config, robot, false, async (cx) => {
      if (!(await cx.interroger(SQL_PAS_DE_BL_AUTO_INSTALLE)).rows[0]?.installe) return null;
      return (await cx.interroger(SQL_PAS_DE_BL_AUTO, [PAS_DE_BL_AUTO_PAR_PASSAGE])).rows[0]?.r ?? null;
    });
    const cases = Number(r?.cases) || 0;
    const erreurs = Number(r?.erreurs) || 0;
    if (cases > 0) journal({ action: 'pas_de_bl_auto', statut: 'ok', code: 'pas_de_bl_poses', nombre: cases, dureeMs: maintenant() - debut });
    if (erreurs > 0) journal({ action: 'pas_de_bl_auto', statut: 'erreur', code: 'factures_passees', nombre: erreurs });
    if (r?.limite === true) journal({ action: 'pas_de_bl_auto', statut: 'ok', code: 'limite_de_temps', nombre: Number(r.factures) || 0, dureeMs: maintenant() - debut });
  } catch (e) {
    journal({ action: 'pas_de_bl_auto', statut: 'erreur', code: `base:${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}` });
  }
}
