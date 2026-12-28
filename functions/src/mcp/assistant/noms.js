// Désigner une chose par son nom, son numéro ou son code : la recherche des Achats (majuscules, accents et points ignorés) puis UNE règle :
// une trouvée, on répond ; plusieurs, 5 candidats au plus et le total ; aucune, les noms proches. N'importe que les erreurs.
import { ErreurAssistant } from './erreurs.js';

export const CANDIDATS_MAX = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const estReference = (t) => UUID.test(String(t));
export const compacter = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function saisieValable(saisie) {
  const t = String(saisie ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 80) throw new ErreurAssistant('Donne 2 à 80 caractères (un nom, un numéro ou un code).', 'saisie');
  return t;
}

/** Ce qui ressemble quand rien ne correspond : la même recherche sur les premières lettres. */
async function proches(lire, email, saisie, type) {
  if (saisie.length <= 3) return [];
  return ((await lire.chercher(email, saisie.slice(0, 3)))[type]?.resultats ?? []).slice(0, CANDIDATS_MAX);
}

const LIBELLES = Object.freeze({ fournisseurs: 'fournisseur', factures: 'facture', chantiers: 'chantier' });

/** La réponse « plusieurs » ou « aucune » (jamais autre chose à côté des candidats). */
export const hesitation = (type, trouves, total, voisins) => (trouves.length
  ? { resume: `Plusieurs ${LIBELLES[type]}s correspondent (${total}) : précise lequel.`, donnees: { candidats: trouves.slice(0, CANDIDATS_MAX), total } }
  : { resume: `Aucun résultat pour ce ${LIBELLES[type]}.${voisins.length ? ' Voici ce qui y ressemble.' : ''}`, donnees: { candidats_proches: voisins, total: 0 } });

// Dans les candidats : ce qui appartient à un module éteint pour la personne ne sort pas.
const CHAMP_DU_MODULE = Object.freeze({ fournisseurs: ['achatsfournisseurs', 'siren'], chantiers: ['achatschantiers', 'client'] });
const sansChampEteint = (liste, type, modules) => {
  const [module, champ] = CHAMP_DU_MODULE[type];
  return modules.includes(module) ? liste : liste.map(({ [champ]: _, ...reste }) => reste);
};

/** `type` : fournisseurs ou chantiers. Rend { trouve } ou { reponse }. `modules` : les modules visibles par la personne. */
export async function designer(lire, email, type, brut, modules = []) {
  const saisie = saisieValable(brut);
  const r = await lire.chercher(email, saisie);
  if (r.erreurs?.includes(type)) throw new ErreurAssistant('La recherche n’a pas abouti : réessaie dans un instant.', 'recherche');
  const { resultats, total } = r[type];
  const exacts = resultats.filter((x) => [x.nom, x.nomCourt, x.code].some((n) => n && compacter(n) === compacter(saisie)));
  if (exacts.length === 1) return { trouve: exacts[0] };
  if (total === 1) return { trouve: resultats[0] };
  const voisins = total ? [] : await proches(lire, email, saisie, type);
  return { reponse: hesitation(type, sansChampEteint(resultats, type, modules), total, sansChampEteint(voisins, type, modules)) };
}

/** Les factures dont le NUMÉRO correspond (un même numéro exact passe devant), éventuellement d'un seul fournisseur. */
export async function facturesDeNumero(lire, email, numero, fournisseur = null) {
  const saisie = saisieValable(numero);
  const r = await lire.chercher(email, saisie, { fournisseur });
  if (r.erreurs?.includes('factures')) throw new ErreurAssistant('La recherche n’a pas abouti : réessaie dans un instant.', 'recherche');
  const cle = compacter(saisie);
  const trouves = r.factures.duNumero;
  const exactes = trouves.filter((f) => compacter(f.numero) === cle);
  return {
    trouves: exactes.length ? exactes : trouves,
    incomplet: r.factures.total > r.factures.resultats.length || r.partiels?.includes('factures') === true,
    voisins: async () => proches(lire, email, saisie, 'factures'),
  };
}

/** UNE facture : par sa référence (rendue par une autre action) ou son numéro. Rend { id } ou { reponse }. */
export async function designerFacture(lire, email, facture, fournisseur) {
  if (estReference(facture)) return { id: facture };
  const { trouves, incomplet, voisins } = await facturesDeNumero(lire, email, facture, fournisseur);
  if (trouves.length === 1 && !incomplet) return { id: trouves[0].id };
  const r = hesitation('factures', trouves, trouves.length, trouves.length ? [] : await voisins());
  return { reponse: incomplet ? { ...r, alertes: ['Recherche incomplète : précise le numéro ou le fournisseur.'] } : r };
}

/** Des candidats (ou une réponse « plusieurs / aucun ») dont le `nom` sort sous `cle`, rangée avec les textes lus. */
export const candidatsSous = (liste, cle) => liste.map(({ nom, ...x }) => (nom === undefined ? x : { ...x, [cle]: nom }));
export const reponseSous = (reponse, cle) => ({
  ...reponse,
  donnees: Object.fromEntries(Object.entries(reponse.donnees).map(([k, v]) => [k, Array.isArray(v) ? candidatsSous(v, cle) : v])),
});
