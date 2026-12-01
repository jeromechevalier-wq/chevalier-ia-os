// Code partagé des modules Achats (C12, 01/12/2026, règle de Jérôme « cohérence entre les écrans ») : la LETTRE d'un article dans son groupe (A, B, C…), la MÊME
// sur la carte de Prix et hausses, sa phrase, la bulle « ⓘ voir le calcul », le détail des achats, l'export et la fenêtre « Groupe » des Articles (lettre ET couleur).
// Règle décidée par Jérôme (Q10, « par poids ») : A = l'article où l'on dépense le plus. Dépense calculée par l'écran sur la période de l'espace (fenetrePeriode()),
// sur les lignes NON filtrées (ni filtre Période ni Chantier), sur TOUT le groupe : la lettre ne bouge pas avec les filtres, et elle est connue avant le premier
// affichage (sans attendre la base). À égalité : nom du fournisseur en tri français, puis identifiant de l'article (comme tableauachats/prix.js, groupesPrix).
// Les articles hors groupe d'une fenêtre (suggestions, nouveaux) viennent APRÈS, rangés par la même règle. Pas pour l'assistant (il nomme les fournisseurs) :
// ce fichier n'est jamais copié vers le serveur. LOGIQUE PURE : aucune base, aucun écran.

/** Lettre d'un article selon son rang : A, B, C… (après Z : AA, AB…). Déplacée de courbe-prix.js, qui la réexporte. */
export const lettreArticle = (i) => (i < 26 ? String.fromCharCode(65 + i) : `${lettreArticle(Math.floor(i / 26) - 1)}${lettreArticle(i % 26)}`)

const montant = (v) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0 }
const jour = (v) => String(v ?? '').slice(0, 10)

/**
 * Les lettres d'un groupe. `articles` : [{ article_fournisseur_id, fournisseur, horsGroupe? }] (horsGroupe : suggestion ou article ajouté dans la fenêtre).
 * `lignes` : les lignes d'achat NON filtrées [{ article_fournisseur_id, montant_ht, date_prix }]. `fenetre` (facultatif) : { du, au } (AAAA-MM-JJ), la période de
 * l'espace ; sans fenêtre, toutes les lignes données comptent. Rend une Map : identifiant → { lettre, rang, depense } (rang 0 = A).
 */
export function lettresDuGroupe(articles, lignes, fenetre = null) {
  const depense = new Map()
  for (const l of lignes ?? []) {
    if (fenetre && (jour(l.date_prix) < fenetre.du || jour(l.date_prix) > fenetre.au)) continue
    depense.set(l.article_fournisseur_id, (depense.get(l.article_fournisseur_id) ?? 0) + montant(l.montant_ht))
  }
  const vus = new Set()
  const uniques = (articles ?? []).filter((a) => a && a.article_fournisseur_id && !vus.has(a.article_fournisseur_id) && vus.add(a.article_fournisseur_id))
  const ranger = (liste) => liste
    .map((a) => ({ id: a.article_fournisseur_id, fournisseur: String(a.fournisseur ?? ''), depense: Math.round((depense.get(a.article_fournisseur_id) ?? 0) * 100) / 100 }))
    .sort((x, y) => y.depense - x.depense || x.fournisseur.localeCompare(y.fournisseur, 'fr') || x.id.localeCompare(y.id))
  const ordre = [...ranger(uniques.filter((a) => !a.horsGroupe)), ...ranger(uniques.filter((a) => a.horsGroupe))]
  return new Map(ordre.map((a, rang) => [a.id, { lettre: lettreArticle(rang), rang, depense: a.depense }]))
}
