// Écran Articles : ce que chaque écriture réussie change dans les données lues (A45, 29/11/2026, même méthode que l'écran Examiner, A30).
// Après une écriture RÉUSSIE, la relecture peut encore rendre l'état d'avant (le service qui écrit a répondu « ok » avant que la lecture voie le changement) :
// l'écran montre tout de suite ce que le serveur a confirmé (`corriger`), relit jusqu'à 3 fois (DELAIS_RELECTURE_MS) tant que la lecture ne le montre pas (`attendu`),
// puis garde l'état confirmé (jamais l'ancien). Logique pure, sans écran ni réseau, pour être testée.
//
// Forme des données : celle de donnees.js > lireDonnees ({ articles, references, rapprochements, lignes, refusees, refuseesIndisponibles, tronque }).

/** Délais (ms) avant chaque nouvelle relecture quand la lecture ne montre pas encore l'écriture confirmée. */
export const DELAIS_RELECTURE_MS = [300, 700, 1500];

const sansArticles = (liste, ids) => (liste ?? []).filter((r) => !ids.includes(r.article_fournisseur_id));
const memeCoef = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-12;
const nomCompare = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Articles validés (« Enregistrer » de la fenêtre Association, « Annuler » d'une dissociation).
 * @param {{ id: string, referenceId: string, coefficient: number }[]} valides
 * @param {{ id: string, nom?: string, unite_reference?: string } | null} reference  article interne créé ou renommé (son nom doit se lire), sinon null
 */
export function ecritValides(valides, reference = null) {
  const ids = valides.map((v) => v.id);
  return {
    attendu: (d) => valides.every((v) => (d.rapprochements ?? []).some((r) => r.article_fournisseur_id === v.id && r.article_reference_id === v.referenceId && !!r.valide_le && memeCoef(r.coefficient, v.coefficient)))
      && (!reference || (d.references ?? []).some((r) => r.id === reference.id && (!reference.nom || nomCompare(r.nom) === nomCompare(reference.nom)))),
    corriger: (d) => {
      const avant = new Map((d.rapprochements ?? []).map((r) => [r.article_fournisseur_id, r]));
      let references = d.references ?? [];
      if (reference) {
        references = references.some((r) => r.id === reference.id)
          ? references.map((r) => (r.id === reference.id && reference.nom ? { ...r, nom: reference.nom } : r))
          : [...references, { id: reference.id, nom: reference.nom ?? '', unite_reference: reference.unite_reference ?? '', actif: true }];
      }
      const nouveaux = valides.map((v) => {
        const a = avant.get(v.id);
        const garde = a && a.valide_le && a.article_reference_id === v.referenceId;
        return { article_fournisseur_id: v.id, article_reference_id: v.referenceId, coefficient: v.coefficient,
          valide_le: garde ? a.valide_le : new Date().toISOString(), valide_par: garde ? a.valide_par ?? null : null, suggere_par_ia: a?.suggere_par_ia ?? false };
      });
      return { ...d, references, rapprochements: [...sansArticles(d.rapprochements, ids), ...nouveaux], refusees: sansArticles(d.refusees, ids) };
    },
  };
}

/**
 * Articles sortis d'une association : un lien validé dissocié (l'article redevient libre), une suggestion de l'IA refusée (elle passe « Refusé »).
 * @param {{ id: string, action: 'dissocier' | 'refuser', referenceId?: string | null, coefficient?: number | null }[]} sortis
 */
export function ecritSortis(sortis) {
  const ids = sortis.map((s) => s.id);
  return {
    // La table des refus peut être illisible (lecture de secours) : seul le rapprochement disparu est attendu.
    attendu: (d) => !(d.rapprochements ?? []).some((r) => ids.includes(r.article_fournisseur_id)),
    corriger: (d) => {
      const refuses = d.refuseesIndisponibles ? [] : sortis.filter((s) => s.action === 'refuser' && !(d.refusees ?? []).some((r) => r.article_fournisseur_id === s.id))
        .map((s) => ({ article_fournisseur_id: s.id, refuse_par: null, refuse_le: new Date().toISOString(), article_reference_id: s.referenceId ?? null, coefficient: s.coefficient ?? null }));
      return { ...d, rapprochements: sansArticles(d.rapprochements, ids), refusees: [...(d.refusees ?? []), ...refuses] };
    },
  };
}

/**
 * Suggestions reprises (« Reprendre » d'une ligne refusée, « Annuler » d'un refus) : même article interne, même coefficient (ceux gardés avec le refus).
 * @param {{ article_fournisseur_id: string, article_reference_id: string | null, coefficient: number | null }[]} refus  les refus tels qu'ils étaient lus avant l'écriture
 */
export function ecritRepris(refus) {
  const avecReference = refus.filter((s) => s.article_reference_id);
  const ids = refus.map((s) => s.article_fournisseur_id);
  return {
    attendu: (d) => avecReference.every((s) => (d.rapprochements ?? []).some((r) => r.article_fournisseur_id === s.article_fournisseur_id)),
    corriger: (d) => ({
      ...d,
      refusees: sansArticles(d.refusees, ids),
      rapprochements: [...sansArticles(d.rapprochements, avecReference.map((s) => s.article_fournisseur_id)),
        ...avecReference.map((s) => ({ article_fournisseur_id: s.article_fournisseur_id, article_reference_id: s.article_reference_id, coefficient: Number(s.coefficient ?? 1), valide_le: null, valide_par: null, suggere_par_ia: true }))],
    }),
  };
}

/** Plusieurs écritures d'un même geste (valider PUIS faire sortir) : toutes attendues, appliquées dans l'ordre. Les `null` sont ignorés ; rien = null. */
export function ecritsEnchaines(...ecrits) {
  const liste = ecrits.filter(Boolean);
  if (liste.length === 0) return null;
  if (liste.length === 1) return liste[0];
  return { attendu: (d) => liste.every((e) => e.attendu(d)), corriger: (d) => liste.reduce((acc, e) => e.corriger(acc), d) };
}

/**
 * Relit après une écriture réussie : `lire()` tant que la lecture ne montre pas l'écriture (au plus DELAIS_RELECTURE_MS.length relectures de plus),
 * puis applique `corriger` si elle ne la montre toujours pas. `encore()` faux (écran quitté, lecture plus récente lancée) : on s'arrête et on rend null.
 * Une erreur de lecture remonte (l'appelant garde l'état confirmé déjà affiché).
 */
export async function relireJusquaVoir(lire, ecrit, { encore = () => true, attendre = (ms) => new Promise((ok) => { setTimeout(ok, ms); }), delais = DELAIS_RELECTURE_MS } = {}) {
  let d = await lire();
  for (const ms of ecrit ? delais : []) {
    if (!encore()) return null;
    if (ecrit.attendu(d)) break;
    await attendre(ms);
    if (!encore()) return null;
    d = await lire();
  }
  if (!encore()) return null;
  return ecrit && !ecrit.attendu(d) ? ecrit.corriger(d) : d;
}
