// « Tous les articles » en tableau à déplier : logique PURE (aucune lecture, aucun écran, aucune écriture). Tout se calcule à partir de la liste déjà construite (construireListe).
//  - un article interne avec AU MOINS DEUX articles fournisseurs, validés OU suggérés par l'IA (dessin validé du 06/12/2026 : « une suggestion est affichée DANS le groupe de l'article interne visé, comme
//    un article validé, avec un signe non validé ; elle compte dans les prix ») = une ligne parent, ses articles dessous ; un article interne PROPOSÉ (aucun article validé) est donc aussi un parent ;
//  - tout le reste (non rapproché, « Sans équivalent », suggestion seule de son article interne) = une ligne simple.
// Un article VALIDÉ s'affiche avec son prix RAMENÉ à l'unité de l'article interne : le filtre « Prix », le tri et « le moins cher » portent sur ce même prix.
// Les totaux viennent de regrouperParAssociation / poidsAssociation ; le coût des hausses vient de achatscommun/cout-hausses-liste.js.
import { anneeDeCout, estCout } from '../achatscommun/cout-hausses-liste.js';
import { correspondSaisie } from '../crm/recherche-texte.js';
import { CRITERES_ARTICLES_VIDES, filtrerArticles, poidsAssociation, prixRamene, regrouperParAssociation, rangPoids } from './logique.js';
import { normaliser } from './formats.js';
import { comparerPrix, estLienValide } from './association.js';
import { trierAvecNegociation } from './vue-negociations.js';
import { STATUTS_FOURNISSEUR } from '../achatscommun/statuts-fournisseurs.js';

const estValide = (x) => x.etat === 'valide' && !!x.reference && estLienValide(x, x.reference.id);
/** Suggestion de l'IA en attente de validation, vers un article interne connu. */
export const estSuggere = (x) => x.etat === 'suggere' && !!x.reference && !!x.rapprochement;
/** Membre d'un article interne dans l'arbre : un article validé ou une suggestion (qui compte dans les prix, l'outil avertit sans bloquer). */
const estMembre = (x) => estValide(x) || estSuggere(x);

/** Le prix qu'on LIT sur la ligne : ramené à l'unité de l'article interne pour un article validé ou suggéré, facturé pour les autres. */
export const prixAffiche = (x) => (estMembre(x) ? prixRamene(x.stats.dernierPrix, x.rapprochement.coefficient) : x.stats.dernierPrix);
/** La même liste avec le prix affiché à la place du prix facturé : pour filtrer et trier sur ce que la personne voit. */
export const surPrixAffiche = (liste) => liste.map((x) => ({ ...x, stats: { ...x.stats, dernierPrix: prixAffiche(x) } }));

/** « le moins cher » d'un article interne, sur les prix affichés (même règle d'égalité que la fiche) ; des prix égaux ne désignent personne. */
export function moinsChersDe(g) {
  const c = comparerPrix(g.articles, Object.fromEntries(g.articles.map((x) => [x.article.id, { coche: true, coefficient: String(x.rapprochement.coefficient) }])));
  return new Set(c && !c.egal ? c.moinsChers : []);
}

/**
 * Map identifiant d'article interne → le groupe ENTIER (au moins 2 articles, validés ou suggérés), avec ses totaux. `nbValides` / `nbSuggeres` : les deux sortes de membres ;
 * `nb` : tous les membres (les prix, l'acheté et « N fournisseurs » les comptent tous ; la pastille « Article interne · N » ne compte que les validés, règle A58).
 * `valideSeul` (vue « Rapprochés ») : les totaux (prix, acheté, nombre, fournisseurs, classe) ne portent que sur les articles VALIDÉS, comme avant l'arrivée des suggestions dans
 * l'arbre ; `articles` garde tous les membres (les suggestions restent dessous, grisées). `moinsCherSuggere` : le moins cher du groupe entier n'est qu'une suggestion (liste « Articles »).
 */
export function groupesDe(liste, { valideSeul = false } = {}) {
  return new Map(regrouperParAssociation(liste.filter(estMembre)).filter((l) => l.nb >= 2).flatMap((l) => {
    const nbValides = l.articles.filter(estValide).length;
    const base = valideSeul ? l.articles.filter(estValide) : l.articles;
    if (base.length === 0) return [];
    const t = regrouperParAssociation(base)[0];
    const g = {
      ...t, articles: l.articles, ...poidsAssociation(base), nbValides, nbSuggeres: l.nb - nbValides, valideSeul,
      // Les fournisseurs comme on les AFFICHE (nom court sinon vrai nom), comptés une fois chacun sur le vrai nom.
      fournisseursAffiches: [...new Map(base.map((x) => [x.fournisseur, x.fournisseurAffiche ?? x.fournisseur])).values()].sort((a, b) => normaliser(a).localeCompare(normaliser(b), 'fr')),
    };
    g.moinsCherSuggere = !valideSeul && nbValides < l.nb && l.articles.some((x) => estSuggere(x) && moinsChersDe({ articles: l.articles }).has(x.article.id));
    return [[l.referenceId, g]];
  }));
}

/** « 2 fournisseurs » ; deux articles du même fournisseur : « 1 fournisseur · 2 articles ». */
export const texteFournisseursGroupe = (g) => (g.fournisseursAffiches.length > 1 ? `${g.fournisseursAffiches.length} fournisseurs` : `1 fournisseur · ${g.nb} article${g.nb > 1 ? 's' : ''}`);

/** Le nom d'une ligne simple : l'article « Sans équivalent » porte le nom de son article interne. */
export const sansEquivalent = (x, groupes) => estValide(x) && !groupes.has(x.reference.id);
export const nomSimple = (x, groupes) => (sansEquivalent(x, groupes) ? x.reference.nom : x.designationAffichee ?? x.article.designation);

/**
 * Les lignes de premier niveau, triées. `passants` : les articles qui passent la recherche et les filtres. `associations` : en « Rapprochés » seulement, les lignes de
 * lignesAssociations (mêmes règles de filtre qu'avant : nom et références de l'article interne, prix ramenés, total acheté, « Article interne / Sans équivalent ») ; null ailleurs.
 * Un groupe est montré si au moins un de ses articles passe ; il garde alors TOUS ses articles (`horsFiltre` : ceux qui ne passent pas, grisés à l'écran) et ses totaux entiers.
 * `entier: false` (adresse d'un seul article) : seule la ligne demandée est sous son article interne.
 * Rend [{ type: 'groupe', id, groupe, enfants, horsFiltre } | { type: 'article', id, x, nom }].
 */
export function construireArbre({ liste, passants, associations = null, entier = true, tri, statuts, valeurCoutArticle = () => null, valeurCoutGroupe = () => null, valeurAvoirArticle = () => null, valeurRecentArticle = () => null }) {
  const groupes = groupesDe(liste, { valideSeul: !!associations });
  const retenues = associations ? new Set(associations.map((l) => l.referenceId)) : null;
  const passe = new Set(passants.map((x) => x.article.id));
  const trouves = new Set();
  const noeuds = [];
  for (const x of liste) {
    const ref = x.reference?.id;
    if (!passe.has(x.article.id) || (retenues && !(estValide(x) && retenues.has(ref)))) continue;
    if (estMembre(x) && groupes.has(ref)) trouves.add(ref);
    else noeuds.push({ type: 'article', id: x.article.id, x, nom: nomSimple(x, groupes) });
  }
  for (const id of trouves) {
    const g = groupes.get(id);
    const membres = entier ? g.articles : g.articles.filter((x) => passe.has(x.article.id));
    const parId = new Map(membres.map((x) => [x.article.id, x]));
    const tries = trierAvecNegociation(surPrixAffiche(membres), tri, statuts, valeurCoutArticle, valeurAvoirArticle, valeurRecentArticle).map((x) => parId.get(x.article.id));
    // Les suggestions forment UN bloc sous les articles validés (un seul trait en pointillés au-dessus, dessin du 06/12/2026), chaque sorte dans l'ordre du tri.
    const enfants = [...tries.filter((x) => !estSuggere(x)), ...tries.filter(estSuggere)];
    noeuds.push({ type: 'groupe', id, groupe: g, nom: g.nom, enfants, horsFiltre: new Set(membres.filter((x) => !passe.has(x.article.id)).map((x) => x.article.id)) });
  }
  // « Rapprochés » : la colonne « Rapprochement » trie sur le nombre d'articles, comme avant.
  return trierNoeuds(noeuds, tri, { statuts, valeurCoutArticle, valeurCoutGroupe, valeurAvoirArticle, valeurRecentArticle, parTaille: !!associations });
}

/** Les articles que le tableau retient (hors lignes grisées) : ce que l'export écrit. */
export const idsDansLeFiltre = (noeuds) => new Set(noeuds.flatMap((n) => (n.type === 'article' ? [n.x.article.id] : n.enfants.filter((x) => !n.horsFiltre.has(x.article.id)).map((x) => x.article.id))));

const RANG_ETAT = { valide: 0, a_rapprocher: 1, suggere: 2 };
function valeurDe(n, critere, { statuts, valeurCoutArticle = () => null, valeurCoutGroupe = () => null, valeurAvoirArticle = () => null, valeurRecentArticle = () => null, parTaille }) {
  const g = n.type === 'groupe' ? n.groupe : null;
  const x = n.x;
  const lus = (g ? g.articles : [x]).map((a) => (statuts instanceof Map ? statuts.get(String(a.article.id)) ?? null : null));
  if (estCout(critere)) return (g ? valeurCoutGroupe : valeurCoutArticle)(g ?? x, anneeDeCout(critere)) ?? null;
  switch (critere) {
    case 'fournisseur': return normaliser(g ? g.fournisseursAffiches[0] ?? '' : x.fournisseurAffiche ?? x.fournisseur);
    case 'prix': return g ? g.prixMin : prixAffiche(x);
    case 'achete': { const v = g ? g.achete : x.poids?.achete; return Number.isFinite(v) ? v : 0; }
    case 'poids': return rangPoids(g ? g.classe : x.poids?.classe);
    case 'lignes': return (g ? g.articles : [x]).reduce((t, a) => t + a.stats.nbLignes, 0);
    case 'etat': return parTaille ? (g ? g.nb : 1) : g ? (g.nbValides > 0 ? RANG_ETAT.valide : RANG_ETAT.suggere) : RANG_ETAT[x.etat];
    case 'statut': { const r = lus.filter(Boolean).map((l) => STATUTS_FOURNISSEUR.indexOf(l.statut)); return r.length ? Math.min(...r) : null; }
    case 'nouvelles': { const j = lus.map((l) => l?.inactivite?.jours).filter(Number.isFinite); return j.length ? Math.max(...j) : null; }
    // Comme « Sans nouvelles depuis » : un article interne se classe sur le plus grand de ses articles (aucune somme à l'écran).
    case 'recent': { const m = (g ? g.articles : [x]).map((a) => valeurRecentArticle(a)).filter(Number.isFinite); return m.length ? Math.max(...m) : null; }
    case 'avoir': { const m = (g ? g.articles : [x]).map((a) => valeurAvoirArticle(a)).filter(Number.isFinite); return m.length ? Math.max(...m) : null; }
    default: return normaliser(n.nom ?? '');
  }
}

/** Tri du premier niveau : une valeur absente est toujours en dernier ; à égalité, le nom puis l'identifiant. */
export function trierNoeuds(noeuds, tri, outils) {
  const s = tri.sens === 'asc' ? 1 : -1;
  const texte = (a, b) => String(a).localeCompare(String(b), 'fr');
  const departage = (a, b) => texte(normaliser(a.nom ?? ''), normaliser(b.nom ?? '')) || texte(a.id, b.id);
  return noeuds.map((n) => [n, valeurDe(n, tri.critere, outils)]).sort(([a, va], [b, vb]) => {
    const na = va === null || va === undefined, nb = vb === null || vb === undefined;
    if (na || nb) return na && nb ? departage(a, b) : na ? 1 : -1;
    return s * (typeof va === 'string' ? texte(va, vb) : va - vb) || departage(a, b);
  }).map(([n]) => n);
}

/**
 * Les groupes ouverts D'OFFICE : trouvés par un de leurs articles (recherche ou filtre « Article » dont les mots ne sont pas dans le nom de l'article interne), ou filtre « Fournisseur » posé.
 * Les autres filtres (dont le départ « Poids € ») ne déplient rien : la liste s'ouvre repliée.
 */
export function ouvertDOffice(noeud, criteres) {
  if (noeud.type !== 'groupe') return false;
  if (criteres.fournisseurs?.length || criteres.statuts?.length || criteres.aRelancer || criteres.favoris === 'oui') return true; // N5 : le filtre d'état de négociation déplie aussi les groupes
  return [criteres.recherche, criteres.article].some((t) => normaliser(t ?? '') !== '' && !correspondSaisie(t, [noeud.groupe.nom])
    && filtrerArticles(noeud.enfants, { ...CRITERES_ARTICLES_VIDES, [t === criteres.recherche ? 'recherche' : 'article']: t }).length > 0);
}
