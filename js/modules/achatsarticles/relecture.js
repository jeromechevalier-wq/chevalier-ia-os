// Écran Articles : ce que chaque écriture réussie change dans les données lues (A45, 29/11/2026, même méthode que l'écran Examiner, A30).
// Après une écriture RÉUSSIE, la relecture peut encore rendre l'état d'avant (le service qui écrit a répondu « ok » avant que la lecture voie le changement) :
// l'écran montre tout de suite ce que le serveur a confirmé (`corriger`), relit jusqu'à 3 fois (DELAIS_RELECTURE_MS) tant que la lecture ne le montre pas (`attendu`),
// puis garde l'état confirmé (jamais l'ancien). Logique pure, sans écran ni réseau, pour être testée.
//
// Forme des données : celle de donnees.js > lireDonnees ({ articles, references, rapprochements, lignes, refus, tronque } ; 040 : les refus en cours de nouveau lus,
// par paire, pour la pastille « Refusé par … »).

/** Délais (ms) avant chaque nouvelle relecture quand la lecture ne montre pas encore l'écriture confirmée. */
export const DELAIS_RELECTURE_MS = [300, 700, 1500];

const sansArticles = (liste, ids) => (liste ?? []).filter((r) => !ids.includes(r.article_fournisseur_id));
const memeCoef = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-12;
const nomCompare = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
/** 040 : les refus en cours sans ces paires (la base archive le refus d'une paire validée, oubliée ou dont le refus est annulé). */
const sansPaires = (refus, paires) => (refus ?? []).filter((r) => !paires.some((p) => p.id === r.article_fournisseur_id && p.referenceId === r.article_reference_id));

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
      // 040 : valider une paire refusée efface ce refus (déclencheur de la base) : la pastille « Refusé par … » part tout de suite.
      return { ...d, references, rapprochements: [...sansArticles(d.rapprochements, ids), ...nouveaux], refus: sansPaires(d.refus, valides) };
    },
  };
}

/**
 * A75 : « Sans équivalent » réussi : attendu = le rapprochement VALIDÉ de l'article vers l'article interne rendu par la porte, et cet article interne lu.
 * Le NOM de l'article interne n'est pas comparé (la porte ne rend que son identifiant et la base a pu ajouter « (fournisseur) ») : la désignation
 * ne sert que de nom provisoire dans `corriger`, jusqu'à la relecture suivante.
 */
export function ecritSansEquivalent(id, referenceId, designation, unite) {
  const base = ecritValides([{ id, referenceId, coefficient: 1 }], { id: referenceId, unite_reference: unite ?? '' })
  return {
    attendu: base.attendu,
    corriger: (d) => {
      const c = base.corriger(d)
      // Article interne absent de la lecture : nom provisoire = la désignation (ecritValides l'a ajouté sans nom).
      return { ...c, references: (c.references ?? []).map((r) => (r.id === referenceId && !r.nom ? { ...r, nom: nomCompare(designation) ? String(designation).replace(/\s+/g, ' ').trim() : '' } : r)) }
    },
  }
}

/**
 * Articles sortis d'une association : un lien validé dissocié, une suggestion de l'IA refusée : dans les deux cas l'article redevient libre (A57 : plus d'état « Refusé ») ;
 * 040 : un refus est retenu par la base, la relecture le montre (pastille « Refusé par … »).
 * @param {{ id: string, action: 'dissocier' | 'refuser', referenceId?: string | null, coefficient?: number | null }[]} sortis
 */
export function ecritSortis(sortis) {
  const ids = sortis.map((s) => s.id);
  return {
    attendu: (d) => !(d.rapprochements ?? []).some((r) => ids.includes(r.article_fournisseur_id)),
    corriger: (d) => ({ ...d, rapprochements: sansArticles(d.rapprochements, ids) }),
  };
}

/**
 * Suggestions revenues (« Annuler » juste après un refus, A57) : la suggestion lue juste avant le refus revient, même article interne, même coefficient,
 * suggérée par l'IA (jamais validée).
 * @param {{ article_fournisseur_id: string, article_reference_id: string | null, coefficient: number | null }[]} refus  les suggestions telles qu'elles étaient lues avant le refus
 */
export function ecritRepris(refus) {
  const avecReference = refus.filter((s) => s.article_reference_id);
  return {
    attendu: (d) => avecReference.every((s) => (d.rapprochements ?? []).some((r) => r.article_fournisseur_id === s.article_fournisseur_id)),
    corriger: (d) => ({
      ...d,
      rapprochements: [...sansArticles(d.rapprochements, avecReference.map((s) => s.article_fournisseur_id)),
        ...avecReference.map((s) => ({ article_fournisseur_id: s.article_fournisseur_id, article_reference_id: s.article_reference_id, coefficient: Number(s.coefficient ?? 1), valide_le: null, valide_par: null, suggere_par_ia: true }))],
      // 040 : l'annulation archive aussi le refus de la paire.
      refus: sansPaires(d.refus, avecReference.map((s) => ({ id: s.article_fournisseur_id, referenceId: s.article_reference_id }))),
    }),
  };
}

/** 040 : « Autoriser l’IA à le reproposer » réussi : la paire n'a plus de refus en cours. */
export function ecritRefusOublie(id, referenceId) {
  const paire = [{ id, referenceId }];
  return {
    attendu: (d) => !(d.refus ?? []).some((r) => r.article_fournisseur_id === id && r.article_reference_id === referenceId),
    corriger: (d) => ({ ...d, refus: sansPaires(d.refus, paire) }),
  };
}

/**
 * LF-c : étiquette « Article » retirée au crayon de la liste : l'article (et ses lignes) quitte la liste ; il compte parmi les lignes qui ne sont pas des articles.
 * Un article qui a une ligne de rapprochement (validée, « sans équivalent » ou suggestion de l'IA) a sa case grisée : `rapprochements` n'est donc pas touché.
 */
export function ecritHorsListe(id) {
  return {
    attendu: (d) => !(d.articles ?? []).some((a) => a.id === id),
    corriger: (d) => (!(d.articles ?? []).some((a) => a.id === id) ? d : {
      ...d, articles: d.articles.filter((a) => a.id !== id), lignes: (d.lignes ?? []).filter((l) => l.article_fournisseur_id !== id), horsArticles: (d.horsArticles ?? 0) + 1,
    }),
  };
}

/**
 * LF-c : « Annuler » juste après le retrait (ou étiquette posée sur un article rapproché) : l'article revient dans la liste avec ses lignes, telles qu'elles étaient lues avant.
 * @param {object} article  l'article tel qu'il était lu (donnees.articles)
 * @param {object[]} lignes  ses lignes telles qu'elles étaient lues (donnees.lignes)
 */
export function ecritDansListe(article, lignes = []) {
  const id = article.id;
  const sansEtiquette = (d) => d.pasArticles instanceof Map && d.pasArticles.has(id);
  return {
    attendu: (d) => (d.articles ?? []).some((a) => a.id === id) && !sansEtiquette(d),
    corriger: (d) => {
      const pasArticles = sansEtiquette(d) ? new Map([...d.pasArticles].filter(([k]) => k !== id)) : d.pasArticles;
      if ((d.articles ?? []).some((a) => a.id === id)) return { ...d, pasArticles };
      return { ...d, pasArticles, articles: [...(d.articles ?? []), article], lignes: [...(d.lignes ?? []), ...lignes], horsArticles: Math.max(0, (d.horsArticles ?? 0) - 1) };
    },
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
