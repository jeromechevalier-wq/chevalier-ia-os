// Colonne « Surcoût sur un an » de la liste « Articles » : logique PURE (aucune lecture, aucun écran).
// Aucun calcul nouveau : les mêmes règles et les mêmes garde-fous que la fenêtre « Groupe » et la fiche d'un article (règle « une même information s'affiche pareil partout »).
//  - Une ligne ARTICLE : comme la colonne « En trop par an » de la fiche : 0 € pour un article au prix du moins cher (ou si tous les prix sont égaux), sinon `surcout_an` de sa carte
//    (v_hausses_cartes) à condition que la base compare le MÊME groupe, le MÊME moins cher et la MÊME période que la comparaison de prix ; sinon « – ⓘ » avec la raison de la fiche.
//  - Une ligne GROUPE (vue « Rapprochés ») : le total du groupe de bilanSurcoutGroupe (celui de la fenêtre et de la fiche) ; somme incomplète : « au moins ≈ X € » et un ⓘ qui nomme
//    les fournisseurs sans chiffre ; aucun chiffre du tout : « – ⓘ ».
//  - Rien ne disparaît : une ligne sans chiffre garde sa place et dit pourquoi. Le tri met toujours les valeurs absentes en dernier.
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { eurosCalcul, RAISONS_SURCOUT } from '../achatscommun/calcul-surcout.js';
import { bilanSurcoutGroupe, comparerPrix, estLienValide, RAISONS_GROUPE } from './association.js';
import { BULLES_FICHE_ARTICLE } from './fiche-article-logique.js';

const NBSP = '\u00a0';
export const TEXTE_INFO_SURCOUT = 'Ce que l’article coûte en trop sur un an : l’écart entre son prix et celui du moins cher de l’article interne, multiplié par la quantité achetée. Pour un article interne : la somme de ses articles. Le moins cher de l’article interne : 0 €.';
export const TEXTE_SURCOUT_EN_LECTURE = 'Surcoût en cours de lecture';
export const TEXTE_SURCOUT_PANNE = 'Les surcoûts n’ont pas pu être lus.';
const majuscule = (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
export const BULLES_SURCOUT = Object.freeze({
  'non-lu': 'Surcoût non lu : réessaie.',
  trop: 'Surcoût non affiché : la liste est trop longue pour être lue en entier. Aucun total partiel n’est montré.',
  'non-groupe': 'Pas de comparaison : cet article n’est pas rapproché d’un autre article. Rapproche-le pour voir ce qu’il coûte en trop.',
  suggestion: 'Surcoût pas encore calculé : la base ne compare que les articles validés. Valide la suggestion pour le voir.',
  // Le moins cher du groupe est une suggestion : le surcoût des articles validés, calculé par la base contre un autre prix, dirait le contraire de la ligne (« le moins cher · à valider »).
  moinsCherSuggere: 'Surcoût pas encore calculé : le moins cher de cet article interne est une suggestion de l’IA, que la base ne compare pas encore. Valide la suggestion pour le voir.',
  seul: 'Pas de comparaison : cet article interne n’a qu’un article validé, rien à comparer.',
  comparaison: BULLES_FICHE_ARTICLE.conclusion, // la même phrase que la fiche
  article: BULLES_FICHE_ARTICLE.surcout, // la même phrase que la colonne « En trop par an » de la fiche
  G2: majuscule(RAISONS_GROUPE.G2.court),
  G3: majuscule(RAISONS_GROUPE.G3.court),
  G4: majuscule(RAISONS_GROUPE.G4.court),
});
const ETAT_VIDE = { aEnvoyer: [], sortants: [], coefficientsChanges: [] };
const manque = (bulle) => ({ etat: 'manque', bulle });
const montant = (m, extra = {}) => ({ etat: 'montant', montant: m, partiel: false, ...extra });

/**
 * Calcule les cases de la colonne pour toute la liste. `liste` : la liste construite (construireListe) ; `lus` : undefined (en lecture) | 'panne' | 'trop' | Map (id → carte lue par
 * lireTousSurcoutsArticles) ; `periode` : la période de l'espace en mois. Rend { article(x), groupe(l) } : chacun une case
 * { etat: 'lecture' | 'non-lu' | 'trop' } | { etat: 'manque', bulle } | { etat: 'montant', montant (exact), partiel, bulle (si partiel) }.
 */
export function calculerSurcouts(liste, lus, periode) {
  if (!(lus instanceof Map)) {
    const etat = lus === undefined ? 'lecture' : lus === 'trop' ? 'trop' : 'non-lu';
    return { article: () => ({ etat }), groupe: () => ({ etat }) };
  }
  const parRef = new Map();
  for (const x of liste ?? []) {
    const refId = x.reference?.id;
    if (!refId || !estLienValide(x, refId)) continue;
    if (!parRef.has(refId)) parRef.set(refId, []);
    parRef.get(refId).push(x);
  }
  // Les articles interne dont le MOINS CHER (prix ramenés, validés ET suggestions, comme la ligne parent) est une suggestion : leur surcoût n'est pas calculé (jamais un chiffre qui contredit « le moins cher · à valider »).
  const moinsCherSuggere = new Set();
  const tous = new Map();
  for (const x of liste ?? []) {
    const refId = x.reference?.id;
    if (!refId || !(estLienValide(x, refId) || (x.etat === 'suggere' && x.rapprochement))) continue;
    if (!tous.has(refId)) tous.set(refId, []);
    tous.get(refId).push(x);
  }
  for (const [refId, membres] of tous) {
    if (!membres.some((x) => x.etat === 'suggere')) continue;
    const c = comparerPrix(membres, Object.fromEntries(membres.map((x) => [x.article.id, { coche: true, coefficient: String(x.rapprochement.coefficient) }])));
    if (c && !c.egal && membres.some((x) => x.etat === 'suggere' && c.moinsChers.includes(x.article.id))) moinsCherSuggere.add(refId);
  }
  const groupes = new Map();
  for (const [refId, membres] of parRef) {
    const saisies = Object.fromEntries(membres.map((x) => [x.article.id, { coche: true, coefficient: String(x.rapprochement.coefficient) }]));
    // Comme la fiche : le dernier prix de la CARTE quand il est lu, sinon le dernier prix connu de la liste (comparerPrix).
    const derniersNets = new Map(membres.map((x) => { const p = Number(lus.get(String(x.article.id))?.prix_dernier); return [x.article.id, Number.isFinite(p) && p > 0 ? p : null]; }));
    const comparaison = comparerPrix(membres, saisies, derniersNets);
    const bilan = comparaison ? bilanSurcoutGroupe({ comparaison, cartes: lus, etat: ETAT_VIDE, xs: membres, saisies, refId, periode }) : null;
    groupes.set(refId, { membres, comparaison, bilan });
  }
  const sansComparaison = (g) => manque(g.membres.length < 2 ? BULLES_SURCOUT.seul : BULLES_SURCOUT.comparaison);
  function article(x) {
    const refId = x?.reference?.id;
    if (x?.etat === 'suggere' && refId && x.rapprochement) return manque(BULLES_SURCOUT.suggestion);
    if (x?.etat !== 'valide' || !refId || !groupes.has(refId)) return manque(BULLES_SURCOUT['non-groupe']);
    if (moinsCherSuggere.has(refId)) return manque(BULLES_SURCOUT.moinsCherSuggere);
    const g = groupes.get(refId);
    const c = g.comparaison;
    if (!c) return sansComparaison(g);
    const id = x.article.id;
    if (c.egal || c.moinsChers.includes(id)) return montant(0); // au prix du moins cher (ou tous au même prix) : rien en trop
    if (!c.ids.includes(id)) return manque(BULLES_SURCOUT.article);
    const k = lus.get(String(id));
    // Les garde-fous de la fiche : même groupe, même moins cher, même période.
    if (k && k.article_moins_cher_id === c.idMin && k.article_reference_id === refId && k.periode_mois === periode && Number.isFinite(k.surcout_an)) return montant(Math.max(0, k.surcout_an));
    return manque(BULLES_SURCOUT.article);
  }
  function groupe(l) {
    const g = groupes.get(l?.referenceId);
    // Un article interne proposé par l'IA (aucun article validé) : la base n'a rien à comparer encore.
    if (!g) return manque(l?.nbValides === 0 ? BULLES_SURCOUT.suggestion : BULLES_SURCOUT.seul);
    // Vue « Rapprochés » (`valideSeul`) : strictement comme avant, les validés seulement.
    if (!l.valideSeul && moinsCherSuggere.has(l.referenceId)) return manque(BULLES_SURCOUT.moinsCherSuggere);
    if (!g.comparaison) return sansComparaison(g);
    const b = g.bilan;
    // Une suggestion plus chère que le moins cher validé : son surcoût n'est pas encore compté, le total est donc « au moins » ce montant.
    const suggestionsDuGroupe = l.valideSeul ? [] : (tous.get(l.referenceId) ?? []).filter((x) => x.etat === 'suggere');
    if (b.raison === null || b.raison === 'G5') {
      const plusChers = g.comparaison.ids.filter((id) => !g.comparaison.moinsChers.includes(id));
      const retenus = new Set(b.retenus ?? []);
      const sans = g.comparaison.egal ? [] : plusChers.filter((id) => !retenus.has(String(id)));
      if (sans.length === 0 && suggestionsDuGroupe.length === 0) return montant(b.total ?? 0);
      if (sans.length === 0) return montant(b.total ?? 0, { partiel: true, bulle: `Total incomplet : le surcoût ${suggestionsDuGroupe.length > 1 ? 'des suggestions' : 'de la suggestion'} de l’IA n’est pas encore compté (la base ne compare que les articles validés). Le vrai surcoût est au moins ce montant.` });
      const noms = sans.map((id) => g.membres.find((x) => x.article.id === id)?.fournisseur).filter(Boolean);
      return montant(b.total ?? 0, { partiel: true, bulle: `Total incomplet : ${RAISONS_GROUPE.G4.court}${noms.length ? ` pour ${noms.join(', ')}` : ''}. Le vrai surcoût est au moins ce montant.` });
    }
    return manque(BULLES_SURCOUT[b.raison] ?? BULLES_SURCOUT.G4);
  }
  return { article, groupe };
}

/** La valeur de tri d'une case : le montant (partiel compris), ou null (absent : toujours en dernier). */
export const valeurTriSurcout = (c) => (c?.etat === 'montant' ? c.montant : null);

/** Texte affiché d'un montant : « 0 € » pour zéro, « moins de 1 € » sous 0,50 € (mot de l'écran Fournisseurs), sinon « ≈ 250 € » arrondi comme la fiche, « au moins ≈ 250 € » si partiel. */
export function texteMontantSurcout(m, partiel = false) {
  if (m === 0) return eurosCalcul(0);
  const a = arrondiSurcout(m);
  if (a === 0) return `${partiel ? 'au moins ' : ''}${RAISONS_SURCOUT.C2b.texte}`;
  return `${partiel ? 'au moins ' : ''}≈${NBSP}${eurosCalcul(a)}`;
}

/** Une case pour le fichier exporté : { valeur: nombre exact au centime ou null, remarque }. */
export function celluleExportSurcout(c) {
  if (c?.etat === 'montant') return { valeur: Math.round(c.montant * 100) / 100, remarque: c.partiel ? c.bulle : '' };
  if (c?.etat === 'manque') return { valeur: null, remarque: c.bulle };
  return { valeur: null, remarque: BULLES_SURCOUT[c?.etat] ?? 'Surcoût en cours de lecture' };
}
