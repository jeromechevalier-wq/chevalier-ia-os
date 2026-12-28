// Navigateur « ‹ N sur M › » de l'écran d'une facture (Courrier V1, PR 8, critères 8.9 et 8.17 ; 03/12/2026) : il parcourt les factures « à valider »,
// DANS L'ORDRE DE LA LISTE des factures (le tri mémorisé de la liste, le même que celui de l'écran Factures), à partir de la liste des factures à valider.
// Une facture qui n'est pas « à valider » (déjà décidée) n'a pas de navigateur. Rien n'est écrit ici.
import { naviguer } from '../../os/router.js';
import { lirePreference } from '../../os/ui.js';
import { trier, lireTri, estEnCours, TRI_DEFAUT } from './logique.js';

export const CLE_TRI_FACTURES = 'tri.achatsfactures';

/** Identifiants des factures à valider, dans l'ordre de la liste. Le tri « Contrôles » demande les pastilles de la liste (non lues ici) : on retombe sur l'ordre par défaut. */
export function idsAValider(liste, texteTri = '') {
  const tri = lireTri(texteTri);
  const retenu = tri.critere === 'controles' ? { ...TRI_DEFAUT } : tri;
  const aValider = (liste ?? []).filter((f) => f.statut === 'a_valider');
  return trier(aValider, retenu).map((f) => f.id);
}

/**
 * Le navigateur autour de `id` : { position, total, precedent(), suivant(), ids } ; null si la facture n'est pas dans la liste des factures à valider. `aller(id)` ouvre une facture.
 * `ids` (spec 10, PR 10c) : la liste dans son ordre, gardée pour ouvrir la facture suivante après un rejet (rejet-logique.js, `factureApresRejet`).
 */
export function navigationAutour(ids, id, aller) {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return { position: i + 1, total: ids.length, precedent: () => aller(ids[i - 1]), suivant: () => aller(ids[i + 1]), ids: Object.freeze([...ids]) };
}

/** Lit la liste (la même lecture que l'écran Factures) puis rend le navigateur ; null si rien à montrer. Une lecture en échec ne bloque jamais la page : pas de navigateur. */
export async function lireNavigationFactures(id, { donnees, aller = (cible) => naviguer(`achatsfactures/examiner/${encodeURIComponent(cible)}`) }) {
  try {
    const tri = lirePreference(CLE_TRI_FACTURES, '');
    // La vue 204 n'est lue que si l'ordre en dépend : sinon la page d'une facture garde une seule lecture d'avancement.
    const { critere } = lireTri(tri);
    const lue = await donnees().chargerFactures({ ordreSeul: true, etape: critere === 'avetape', avecBl: critere === 'avbl' });
    const n = navigationAutour(idsAValider(lue.liste, tri), id, aller);
    // `finies` : « à valider » mais plus rien à faire dessus : « ‹ n sur N › » les parcourt toujours, un rejet ne les ouvre pas.
    return n && { ...n, finies: new Set(lue.liste.filter((f) => !estEnCours(f)).map((f) => f.id)) };
  } catch (e) {
    console.warn('Navigateur des factures : liste illisible', e?.code ?? e?.message);
    return null;
  }
}
