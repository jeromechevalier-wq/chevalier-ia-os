// Les CYCLES d'une erreur connue (PR R-B2) : une fonction PURE (aucune base, aucune écriture), construite à partir du journal des gestes et des cas rattachés.
// Un cycle = la période entre la détection (ou un retour, code « reapparue ») et le retour suivant : cycle 1 depuis `detectee_le`, cycle k depuis le (k-1)e geste « reapparue ». La base compte le nombre de
// cycles (nb_recidives) mais ne compte RIEN par cycle : ce comptage se fait ici, une seule fois, pour tous les écrans.
// Dates : des TEXTES `AAAA-MM-JJ` (comparaison de chaînes ISO) ; le comptage d'un cycle ne regarde que les cas qui comptent dans le taux (la définition vient de la vue, jamais redite ici).
import { MESSAGES } from './erreurs-connues-sql.js';

const manquant = (raison) => ({ valeur: null, raison, message: MESSAGES[raison] });

/**
 * @param {{ detectee_le: string, gestes: Array<{geste: string, cycle: number, jour?: string, quand?: Date|string, correctif_type?: string, correctif_ref?: string|null, description?: string|null, mis_en_ligne_le?: string|null}>,
 *           cas: Array<{ lu_jour: string|null, lu_le?: Date|string|null, compte_dans_taux: boolean }> }} entree  gestes DANS L'ORDRE du journal
 * @returns une ligne par cycle (1 + nombre de gestes `reapparue`) : cycle, debut_le, correctif (le DERNIER du cycle, ou « donnée manquante »), mis_en_ligne_le (texte ou « donnée manquante »),
 *          retire (vrai si une réouverture suit ce correctif), reapparue_le (le geste qui ouvre le cycle suivant ; null pour le dernier), nb_cas_reapparus (nombre ou « donnée manquante »),
 *          pris_en_compte_le (R-C1 : le jour de la dernière prise en compte du cycle, ou null).
 */
export function construireCycles({ detectee_le: detectee, gestes = [], cas = [] }) {
  const reapparues = gestes.filter((g) => g.geste === 'reapparue');
  const nb = 1 + reapparues.length;
  const lignes = [];
  for (let k = 1; k <= nb; k += 1) {
    const dansCycle = gestes.map((g, i) => ({ g, i })).filter(({ g }) => g.cycle === k);
    const notes = dansCycle.filter(({ g }) => g.geste === 'correctif_note');
    const note = notes.length ? notes.at(-1) : null;   // une seconde note du même cycle REMPLACE la première (le journal garde les deux)
    const retire = note !== null && dansCycle.some(({ g, i }) => g.geste === 'rouverte' && i > note.i);
    const ouvre = k > 1 ? reapparues[k - 2] : null;     // le geste qui ouvre ce cycle
    const ferme = k < nb ? reapparues[k - 1] : null;    // le geste qui l'ouvre au suivant
    const prises = dansCycle.filter(({ g }) => g.geste === 'pris_en_compte');   // R-C1 : la dernière prise en compte du cycle, pour la frise (le statut n'en dépend pas)
    lignes.push({
      cycle: k,
      debut_le: k === 1 ? detectee : (ouvre?.jour ?? null),
      correctif: note ? { type: note.g.correctif_type ?? null, ref: note.g.correctif_ref ?? null, description: note.g.description ?? null } : manquant(k === 1 ? 'correctif_non_note' : 'correctif_non_note_cycle'),
      mis_en_ligne_le: note ? (note.g.mis_en_ligne_le ?? manquant('cycle_sans_date')) : manquant('cycle_sans_correctif'),
      retire,
      reapparue_le: ferme?.jour ?? null,
      pris_en_compte_le: prises.length ? (prises.at(-1).g.jour ?? null) : null,
      nb_cas_reapparus: null,
      _debut: note?.g.mis_en_ligne_le ?? null,
      _note: note ? note.g.quand ?? null : null,
      _sansNote: note === null,
    });
  }
  // Le comptage, MÊME règle que la vue des cas : un écart qui compte est un retour s'il est lu APRÈS le jour de mise en ligne, ou CE jour-là mais après la note du correctif (lu_le >= note_le).
  // Fenêtres sans recouvrement : avant le jour de mise en ligne du cycle suivant. Un cycle sans date (ou sans correctif) ne compte rien.
  const retenus = cas.filter((c) => c.compte_dans_taux === true && typeof c.lu_jour === 'string' && c.lu_jour.length > 0);
  const instant = (v) => { const t = new Date(v ?? NaN).getTime(); return Number.isNaN(t) ? null : t; };
  lignes.forEach((l, i) => {
    if (l._debut === null) { l.nb_cas_reapparus = manquant(l._sansNote ? 'cycle_sans_correctif' : 'cycle_sans_date'); return; }
    const suivant = lignes[i + 1]?._debut ?? null;
    const noteLe = instant(l._note);
    l.nb_cas_reapparus = retenus.filter((c) => {
      if (suivant !== null && c.lu_jour >= suivant) return false;
      if (c.lu_jour > l._debut) return true;
      if (c.lu_jour < l._debut) return false;
      const lu = instant(c.lu_le);
      return lu !== null && noteLe !== null && lu >= noteLe;
    }).length;
  });
  return lignes.map(({ _debut, _note, _sansNote, ...l }) => l);
}
