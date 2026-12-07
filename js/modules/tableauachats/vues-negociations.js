// Vues de la liste des Négociations (spec vues, listes et onglets, PR P7) : LA définition des 4 vues fournies, à un seul endroit. Logique PURE (testée par node, tests/negociations-vues.test.js) :
// aucun écran, aucun réseau. Les vues suivent les CINQ états de l'écran (À négocier, En discussion, Accord obtenu, Refusée, Terminée) et le chiffre du menu (À négocier + En discussion).
// Modèle : js/modules/achatsfactures/vues.js. Les filtres que la personne AJOUTE gardent la forme de CRITERES_VIDES (negociations-logique.js).
import { CRITERES_VIDES, CRITERES_TRI, pastillesFiltres } from './negociations-logique.js';
import { ETATS_DISCUSSION, ETATS_DISCUSSION_A_TRAITER, ETATS_DISCUSSION_EN_COURS, LIBELLES_ETAT_DISCUSSION } from '../achatscommun/negociations.js';
import { construirePhrase, BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER } from '../achatscommun/vues-communes.js';
import { CLE_COMPTEUR_NEGOCIATIONS } from '../achatscommun/periode-base.js';

export { BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER };

export const TYPE_LISTE_NEGOCIATIONS = 'negociation';
export const NOM_TYPE_NEGOCIATION = Object.freeze({ un: 'négociation', plusieurs: 'négociations' });

/** Les mots d'une liste d'états : virgules, puis « ou » avant le dernier. */
const jointure = (mots) => (mots.length <= 1 ? mots.join('') : `${mots.slice(0, -1).join(', ')} ou ${mots[mots.length - 1]}`);

const vue = (v) => Object.freeze({ ...v, criteres: Object.freeze({ ...v.criteres, etats: Object.freeze([...v.criteres.etats]) }), compteur: v.compteur ? Object.freeze({ ...v.compteur }) : null });

/** Texte d'une vue sans aucune ligne quand la base a des négociations (la base entièrement vide a son propre texte : TEXTE_BASE_VIDE). */
export const TEXTES_VIDE_VUE = Object.freeze({
  'a-traiter': 'Rien à traiter : aucune négociation n’attend de réponse.',
  'en-cours': 'Aucune négociation en cours.',
  toutes: 'Aucune négociation pour l’instant.',
  fermees: 'Aucune négociation fermée.',
});
export const TEXTE_BASE_VIDE = 'Aucune négociation pour l’instant.';

/** Les 4 vues fournies, dans l'ordre du bouton « Vue ▾ ». `tri: null` = le tri de la personne ; `compteur` : seulement la vue « à traiter » (D9). */
export const VUES_NEGOCIATIONS = Object.freeze([
  vue({ id: 'a-traiter', nom: 'À traiter', libelleMenu: 'Négociations', typeListe: TYPE_LISTE_NEGOCIATIONS, origine: 'fournie', criteres: { etats: [...ETATS_DISCUSSION_A_TRAITER] }, tri: null, compteur: { cle: CLE_COMPTEUR_NEGOCIATIONS }, texteVide: TEXTES_VIDE_VUE['a-traiter'] }),
  vue({ id: 'en-cours', nom: 'En cours', libelleMenu: null, typeListe: TYPE_LISTE_NEGOCIATIONS, origine: 'fournie', criteres: { etats: [...ETATS_DISCUSSION_EN_COURS] }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE['en-cours'] }),
  vue({ id: 'toutes', nom: 'Toutes', libelleMenu: null, typeListe: TYPE_LISTE_NEGOCIATIONS, origine: 'fournie', criteres: { etats: [] }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.toutes }),
  vue({ id: 'fermees', nom: 'Fermées', libelleMenu: null, typeListe: TYPE_LISTE_NEGOCIATIONS, origine: 'fournie', criteres: { etats: ['refusee', 'terminee'] }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.fermees }),
]);
export const VUE_PAR_DEFAUT = 'a-traiter';

/** La vue d'un identifiant, ou null. */
export const vueParId = (id) => VUES_NEGOCIATIONS.find((v) => v.id === id) ?? null;

/** Les négociations d'une vue (nouvelle liste ; la liste reçue n'est pas modifiée). Une vue qui cite un état inconnu rend la liste vide, jamais d'exception. */
export function appliquerVue(lignes, v) {
  const liste = Array.isArray(lignes) ? lignes : [];
  const etats = v?.criteres?.etats;
  if (!Array.isArray(etats)) return [];
  if (etats.some((e) => !ETATS_DISCUSSION.includes(e))) return [];
  if (etats.length === 0) return [...liste];
  return liste.filter((l) => etats.includes(l?.etat_discussion));
}

const CLES_CRITERES = ['etats'];
/** M9 : la vue peut-elle s'afficher ? Faux (jamais d'exception) pour un identifiant vide, une clé inconnue ou un état inconnu. */
export function vueLisible(v) {
  try {
    if (!v || typeof v !== 'object' || typeof v.id !== 'string' || v.id.trim() === '') return false;
    const c = v.criteres;
    if (!c || typeof c !== 'object' || Object.keys(c).some((k) => !CLES_CRITERES.includes(k))) return false;
    return Array.isArray(c.etats) && c.etats.every((e) => ETATS_DISCUSSION.includes(e));
  } catch { return false; }
}

/** Les critères d'une vue en toutes lettres : « État = À négocier ou En discussion », « tous les états ». */
export function texteCriteres(c) {
  const etats = Array.isArray(c?.etats) ? c.etats : [];
  if (etats.length === 0) return 'tous les états';
  return `État = ${jointure([...new Set(etats.map((e) => LIBELLES_ETAT_DISCUSSION[e] ?? String(e)))])}`;
}

/** Un filtre ajouté en toutes lettres : le « : » devient « = » pour Fournisseur, Prix facturé, Prix convenu, Surcoût sur un an (deux) et État ; les autres gardent leurs mots. */
export const texteFiltreAjoute = (p) => (/^(Fournisseur|Prix facturé|Prix convenu|Surcoût sur un an au dernier prix|Surcoût sur un an au prix moyen|État) : /.test(p.libelle) ? p.libelle.replace(' : ', ' = ') : p.libelle);
/** Les filtres ajoutés (forme de CRITERES_VIDES) en liste [{ texte, cle, valeur }] : chacun se retire avec `retirerCritere`. Les fournisseurs sont écrits en LETTRES (`lettres` : Map fournisseur → { lettre }). */
export const filtresAjoutesEnListe = (filtresAjoutes, lettres = new Map()) => pastillesFiltres({ ...CRITERES_VIDES, ...filtresAjoutes, recherche: '' }, lettres).map((p) => ({ texte: texteFiltreAjoute(p), cle: p.cle, valeur: p.valeur }));

/**
 * La phrase sous le titre. `affichees` : négociations après vue, filtres ajoutés et recherche ; `lignesVue` : nombre de négociations de la vue avant filtres ajoutés et recherche ;
 * `tri` : { critere, sens } ; `filtresAjoutes` : forme de CRITERES_VIDES ; `baseVide` : aucune négociation en base (lecture entière). Une lecture coupée lève déjà une erreur (`complete` vaut toujours true).
 * Les négociations n'ont pas de « test » : jamais de « dont N de test ».
 */
export function phraseNegociations({ vue: v, affichees, lignesVue, tri, filtresAjoutes, lettres = new Map(), recherche, baseVide }) {
  return construirePhrase({
    nom: NOM_TYPE_NEGOCIATION, nombre: Array.isArray(affichees) ? affichees.length : Number(affichees) || 0, nombreTest: 0,
    tri: { libelle: CRITERES_TRI.find((c) => c.id === tri.critere)?.libelle ?? tri.critere, sens: tri.sens },
    texteVue: texteCriteres(v.criteres), filtres: filtresAjoutesEnListe(filtresAjoutes, lettres), recherche, complete: true, lignesVue, baseVide,
    texteVideVue: v.texteVide, texteBaseVide: TEXTE_BASE_VIDE,
  });
}

// ── Adresses et interrupteur (même mécanique que Factures, vues.js) ──

/**
 * Interrupteur de la page à vues (spec vues-listes-onglets, D5 : « l'ancienne page reste pendant l'essai de la nouvelle »). Faux : `negociations` ouvre l'ANCIENNE page et la page à vues n'est
 * joignable que par `negociations/dev/<vue>` ; vrai : la page à vues est LA page (adresses canoniques). Retour arrière en une ligne. Passer à vrai seulement après l'essai par le
 * propriétaire, et aligner alors les tests de l'inventaire de la PR.
 */
export const NEGOCIATIONS_A_VUES = true;

/** L'adresse (sans « # ») d'une vue. `aVues` faux : `tableauachats/negociations/dev/<id>` ; vrai : l'adresse canonique (`a-traiter` = `tableauachats/negociations`, les autres `…/negociations/<id>`). */
export const adresseDeVue = (id, aVues = NEGOCIATIONS_A_VUES) => (aVues ? (id === VUE_PAR_DEFAUT ? 'tableauachats/negociations' : `tableauachats/negociations/${id}`) : `tableauachats/negociations/dev/${id}`);

/**
 * La vue que nomme une adresse (`segs` : segments après « tableauachats », famille `negociations`) : { vue, canonique, inconnue }. `dev` et `dev/<vue>` sont toujours servis ; `<vue>` et l'alias `a-traiter`
 * sont servis quand l'interrupteur est vrai ; `decision/<id>` n'est PAS une vue (l'appelant le traite avant). Jamais d'exception ; un segment en plus que prévu : vue inconnue.
 */
export function vueDeSegments(segs, aVues = NEGOCIATIONS_A_VUES) {
  const liste = Array.isArray(segs) ? segs : [];
  if (liste[0] !== 'negociations') return { vue: VUE_PAR_DEFAUT, canonique: false, inconnue: false };
  const apres = liste.slice(1);
  const dev = apres[0] === 'dev';
  const rest = dev ? apres.slice(1) : apres;
  if (rest.length === 0 || (rest.length === 1 && rest[0] === '')) return { vue: VUE_PAR_DEFAUT, canonique: dev ? !aVues : aVues, inconnue: false }; // `negociations` seul, ou `dev` seul
  const id = rest[0];
  if (rest.length > 1 || typeof id !== 'string' || !vueParId(id)) return { vue: VUE_PAR_DEFAUT, canonique: false, inconnue: true };
  return { vue: id, canonique: adresseDeVue(id, aVues) === `tableauachats/${liste.join('/')}`, inconnue: false };
}
