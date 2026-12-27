// Robots d'un espace qui n'a pas le service (26/12/2026) : la copie horaire des automatisations et le relevé Buffer tournent dans toutes les maisons. Sans le service,
// ils écrivent UNE ligne d'information et s'arrêtent. Au moindre doute (fiche illisible, module allumé), ils tournent comme avant : une vraie panne reste une erreur.
// Sans Firebase ni réseau : tout est injecté (tests/robots-service-absent.test.js).

/** 'allume' | 'eteint' | 'inconnu', d'après `lireReglage` (lireReglageDevisEcran). Champ `modules` absent = tous les modules (maison d'origine) = allumé. */
export async function etatModule(id, { lireReglage, modulesActifs }) {
  try {
    const r = await lireReglage();
    if (r.etat === 'absent') return 'allume';
    if (r.etat !== 'present') return 'inconnu';
    return modulesActifs(r.brut).includes(id) ? 'allume' : 'eteint';
  } catch { return 'inconnu'; }
}

/**
 * Vrai si la copie horaire n'a rien à copier : AUCUNE adresse n8n dans la fiche de la maison ET module Automatisations éteint. Le module seul ne suffit pas
 * (une maison peut avoir son n8n sans l'écran). Adresse illisible : faux (la copie tourne et dit la panne).
 */
export async function sansN8n({ lireAdresse, lireModule }) {
  let adresse;
  try { adresse = await lireAdresse(); } catch { return false; }
  return !adresse && (await lireModule()) === 'eteint';
}
