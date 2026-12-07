// « Tous les articles » en tableau à déplier : logique PURE (aucune lecture, aucun écran, aucune écriture). Tout se calcule à partir de la liste déjà construite (construireListe).
//  - un article interne avec AU MOINS DEUX articles fournisseurs VALIDÉS = une ligne parent, ses articles dessous ;
//  - tout le reste (non rapproché, suggestion de l'IA, « Sans équivalent ») = une ligne simple. Une suggestion n'est jamais rangée sous un parent.
// Aucun calcul de prix ici : les totaux viennent de regrouperParAssociation / poidsAssociation, le surcoût et « le moins cher » de surcout-liste.js.
import { CRITERES_ARTICLES_VIDES, filtrerArticles, poidsAssociation, regrouperParAssociation } from './logique.js';
import { normaliser } from './formats.js';
import { estLienValide } from './association.js';
import { trierAvecNegociation } from './vue-negociations.js';
import { STATUTS_FOURNISSEUR } from '../achatscommun/statuts-fournisseurs.js';

const estValide = (x) => x.etat === 'valide' && !!x.reference && estLienValide(x, x.reference.id);

/** Map identifiant d'article interne → le groupe ENTIER (au moins 2 articles validés), avec ses totaux et le nombre de suggestions en attente. */
export function groupesDe(liste) {
  const suggeres = new Map();
  for (const x of liste) if (x.etat === 'suggere' && x.reference) suggeres.set(x.reference.id, (suggeres.get(x.reference.id) ?? 0) + 1);
  return new Map(regrouperParAssociation(liste.filter(estValide)).filter((l) => l.nb >= 2).map((l) => [l.referenceId, {
    ...l, ...poidsAssociation(l.articles), nbSuggeres: suggeres.get(l.referenceId) ?? 0,
    // Les fournisseurs comme on les AFFICHE (nom court sinon vrai nom), comptés une fois chacun sur le vrai nom.
    fournisseursAffiches: [...new Map(l.articles.map((x) => [x.fournisseur, x.fournisseurAffiche ?? x.fournisseur])).values()].sort((a, b) => normaliser(a).localeCompare(normaliser(b), 'fr')),
  }]));
}

/** « 2 fournisseurs » ; deux articles du même fournisseur : « 1 fournisseur · 2 articles ». */
export const texteFournisseursGroupe = (g) => (g.fournisseursAffiches.length > 1 ? `${g.fournisseursAffiches.length} fournisseurs` : `1 fournisseur · ${g.nb} articles`);

/** Le nom d'une ligne simple : l'article « Sans équivalent » porte le nom de son article interne. */
export const sansEquivalent = (x, groupes) => estValide(x) && !groupes.has(x.reference.id);
export const nomSimple = (x, groupes) => (sansEquivalent(x, groupes) ? x.reference.nom : x.designationAffichee ?? x.article.designation);

/**
 * Les lignes de premier niveau, triées. `passants` : les articles qui passent la recherche et les filtres. `associations` : en « Rapprochés » seulement, les lignes de
 * lignesAssociations (mêmes règles de filtre qu'avant : nom et références de l'article interne, prix ramenés, total acheté, « Article interne / Sans équivalent ») ; null ailleurs.
 * Un groupe est montré si au moins un de ses articles passe ; ses totaux restent ceux du groupe entier ; ses articles sont triés entre eux.
 * Rend [{ type: 'groupe', id, groupe, enfants } | { type: 'article', id, x, nom }].
 */
export function construireArbre({ liste, passants, associations = null, tri, statuts, valeurSurcoutArticle = () => null, valeurSurcoutGroupe = () => null }) {
  const groupes = groupesDe(liste);
  const retenues = associations ? new Set(associations.map((l) => l.referenceId)) : null;
  const passe = new Set(passants.map((x) => x.article.id));
  const enfants = new Map();
  const noeuds = [];
  for (const x of liste) {
    const ref = x.reference?.id;
    const groupe = estValide(x) && groupes.has(ref);
    if (retenues ? !(estValide(x) && retenues.has(ref) && passe.has(x.article.id)) : !passe.has(x.article.id)) continue;
    if (!groupe) noeuds.push({ type: 'article', id: x.article.id, x, nom: nomSimple(x, groupes) });
    else if (enfants.has(ref)) enfants.get(ref).push(x);
    else enfants.set(ref, [x]);
  }
  for (const [id, membres] of enfants) noeuds.push({ type: 'groupe', id, groupe: groupes.get(id), nom: groupes.get(id).nom, enfants: trierAvecNegociation(membres, tri, statuts, valeurSurcoutArticle) });
  return trierNoeuds(noeuds, tri, { statuts, valeurSurcoutArticle, valeurSurcoutGroupe });
}

const RANG_ETAT = { valide: 0, a_rapprocher: 1, suggere: 2 };
function valeurDe(n, critere, { statuts, valeurSurcoutArticle, valeurSurcoutGroupe }) {
  const g = n.type === 'groupe' ? n.groupe : null;
  const x = n.x;
  const lus = (g ? g.articles : [x]).map((a) => (statuts instanceof Map ? statuts.get(String(a.article.id)) ?? null : null));
  switch (critere) {
    case 'fournisseur': return normaliser(g ? g.fournisseursAffiches[0] ?? '' : x.fournisseurAffiche ?? x.fournisseur);
    case 'prix': return g ? g.prixMin : x.stats.dernierPrix;
    case 'achete': { const v = g ? g.achete : x.poids?.achete; return Number.isFinite(v) ? v : 0; }
    case 'surcout': return g ? valeurSurcoutGroupe(g) : valeurSurcoutArticle(x);
    case 'lignes': return (g ? g.articles : [x]).reduce((t, a) => t + a.stats.nbLignes, 0);
    case 'etat': return g ? RANG_ETAT.valide : RANG_ETAT[x.etat];
    case 'statut': { const r = lus.filter(Boolean).map((l) => STATUTS_FOURNISSEUR.indexOf(l.statut)); return r.length ? Math.min(...r) : null; }
    case 'nouvelles': { const j = lus.map((l) => l?.inactivite?.jours).filter(Number.isFinite); return j.length ? Math.max(...j) : null; }
    default: return normaliser(n.nom);
  }
}

/** Tri du premier niveau : une valeur absente est toujours en dernier ; à égalité, le nom puis l'identifiant. */
export function trierNoeuds(noeuds, tri, outils) {
  const s = tri.sens === 'asc' ? 1 : -1;
  const texte = (a, b) => String(a).localeCompare(String(b), 'fr');
  const departage = (a, b) => texte(normaliser(a.nom), normaliser(b.nom)) || texte(a.id, b.id);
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
  if (criteres.fournisseurs?.length) return true;
  const nom = normaliser(noeud.groupe.nom);
  return [criteres.recherche, criteres.article].some((t) => {
    const mots = normaliser(t ?? '').split(/\s+/).filter(Boolean);
    return mots.length > 0 && !mots.every((m) => nom.includes(m)) && filtrerArticles(noeud.enfants, { ...CRITERES_ARTICLES_VIDES, [t === criteres.recherche ? 'recherche' : 'article']: t }).length > 0;
  });
}
