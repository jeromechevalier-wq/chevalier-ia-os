// Code partagé des modules Achats (plan C8, migration 044) : LIRE et RÉGLER la période de comparaison des prix de l'espace. Lecture : vue v_reglages_achats (toujours une
// ligne, 24 sans réglage) ; écriture : action de la porte `regler_periode_achats` (navigateur seulement : n8n et les assistants sont refusés par la porte, et la base
// refait le contrôle). Sans la vue (base en 043, Supabase) ou en cas d'échec : 12 mois (relecture Fable B6), jamais d'erreur levée à la lecture.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
const acces = () => import('../../os/acces-base.js');
import { PERIODE_SANS_REGLAGE, periodeValide, poserPeriodeAchats } from './periode.js';
import { nombre } from './formats-prix.js';

export const VUE_REGLAGES_ACHATS = 'v_reglages_achats';

/**
 * Lit la période de l'espace et la retient pour la session (periodeAchats()). Rend { mois, lue } : `lue` = faux si la vue manque ou la lecture a échoué (12 mois).
 * `c` : client de la base (les tests le remplacent).
 */
export async function lirePeriodeAchats(c = null) {
  try {
    if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(VUE_REGLAGES_ACHATS, { colonnes: ['periode_mois'], tri: ['periode_mois'], pagesMax: 1 });
    const m = nombre(r.lignes?.[0]?.periode_mois);
    if (periodeValide(m)) return { mois: poserPeriodeAchats(m), lue: true };
  } catch (e) {
    console.warn('Achats : période des prix illisible (12 mois)', e?.code ?? e?.message);
  }
  return { mois: poserPeriodeAchats(PERIODE_SANS_REGLAGE), lue: false };
}

/** Règle la période (12 ou 24) par la porte, puis la retient. Lève l'erreur de la porte (message lisible). */
export async function reglerPeriodeAchats(mois) {
  if (!periodeValide(mois)) throw new Error('Période inconnue : 12 ou 24 mois.');
  const a = await acces();
  await a.connexionPrete();
  await a.actionsBase().appelerActionMetier('regler_periode_achats', { periode_mois: mois });
  return poserPeriodeAchats(mois);
}
