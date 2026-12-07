// Vues de la liste « Prix et hausses » (spec vues, listes et onglets, PR P9) : LA définition des 3 vues fournies (À décider, À négocier, Tous les prix), à un seul endroit. Logique PURE
// (testée par node, tests/hausses-vues.test.js) : aucun écran, aucun réseau. Modèle : vues-negociations.js. Les règles d'état sont celles du code (R9) : « À décider » = hausses.js / hausses-logique.js,
// « À négocier » et « En discussion » = l'ÉTAT de la négociation (etat-articles.js) ; rien n'est recalculé autrement ici.
import { CLE_COMPTEUR_HAUSSES } from './compteur-hausses.js';
import { aTraiter } from './hausses-logique.js';
import { MOTS_ETATS, CLASSES_ETATS, ORDRE_ETATS, etatsDesArticles, etatLigne, detailEtats, TITRE_COLONNE_ETAT } from './etat-articles.js';
import { TEXTES as TEXTES_NEGOCIATIONS } from './negociations-logique.js';
import { FILTRES_ETAT } from './prix.js';
import { construirePhrase, BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER } from '../achatscommun/vues-communes.js';

export { BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER };

export const TYPE_LISTE_HAUSSES = 'hausse';
export const TEXTE_BASE_VIDE = 'Aucun achat sur cette sélection.';

/** Texte d'une vue sans aucune ligne (la base sans achat a le sien : TEXTE_BASE_VIDE, aussi celui de « Tous les prix »). */
export const TEXTES_VIDE_VUE = Object.freeze({
  'a-traiter': 'Rien à décider : aucune hausse n’attend de décision.',
  negociations: TEXTES_NEGOCIATIONS.rienEnCours,
  'a-negocier': 'Aucune hausse à négocier.',
  'en-discussion': 'Aucune hausse en discussion.',
  tous: TEXTE_BASE_VIDE,
});

/** Les étapes que réunit la vue « Négociations », la plus urgente d'abord. */
const ETAPES_NEGOCIATION = Object.freeze(['a_negocier', 'en_discussion']);

const vue = (v) => Object.freeze({ ...v, criteres: Object.freeze({ ...v.criteres }), compteur: v.compteur ? Object.freeze({ ...v.compteur }) : null });

/** Les 5 vues fournies (06/12/2026 : « En discussion » n'est plus une pastille mais une vue ; « Négociations » = « À négocier » + « En discussion »), dans l'ordre du bouton « Vue ▾ ». `tri: null` = le tri de la personne ; `compteur` : seulement « À décider » (D9), la clé du chiffre du menu « Hausses de prix ». */
export const VUES_HAUSSES = Object.freeze([
  vue({ id: 'a-traiter', nom: MOTS_ETATS.a_traiter, libelleMenu: 'Hausses de prix', typeListe: TYPE_LISTE_HAUSSES, origine: 'fournie', criteres: { etat: 'a_traiter', texte: 'hausses à décider (Poids € A, sans décision à jour)' }, tri: null, compteur: { cle: CLE_COMPTEUR_HAUSSES }, texteVide: TEXTES_VIDE_VUE['a-traiter'] }),
  // `libelleMenu: null` : l'entrée « Négociations » du menu ouvre la liste des fournisseurs, pas cette vue.
  vue({ id: 'negociations', nom: 'Négociations', libelleMenu: null, typeListe: TYPE_LISTE_HAUSSES, origine: 'fournie', criteres: { etats: ETAPES_NEGOCIATION, texte: 'négociations à traiter (fournisseur pas encore contacté, ou contacté et réponse attendue)' }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.negociations,
    // Colonnes par défaut de cette vue : « État » en fait partie (l'étape de chaque ligne) et reste masquable.
    colonnes: Object.freeze(['nom', 'depense', 'prix_min', 'prix_max', 'ecart_pct', 'variation_pct', 'etat_rang']) }),
  vue({ id: 'a-negocier', nom: MOTS_ETATS.a_negocier, libelleMenu: null, typeListe: TYPE_LISTE_HAUSSES, origine: 'fournie', criteres: { etat: 'a_negocier', texte: 'hausses à négocier (fournisseur pas encore contacté)' }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE['a-negocier'] }),
  vue({ id: 'en-discussion', nom: MOTS_ETATS.en_discussion, libelleMenu: null, typeListe: TYPE_LISTE_HAUSSES, origine: 'fournie', criteres: { etat: 'en_discussion', texte: 'hausses en discussion (fournisseur contacté, réponse attendue)' }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE['en-discussion'] }),
  vue({ id: 'tous', nom: 'Tous les prix', libelleMenu: null, typeListe: TYPE_LISTE_HAUSSES, origine: 'fournie', criteres: { etat: null, texte: 'tous les prix' }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.tous }),
]);
/** Le menu « Hausses de prix » (D6) ouvre cette vue. */
export const VUE_PAR_DEFAUT = 'a-traiter';
/** Le bouton « Prix et hausses » du Tableau de bord, sans adresse de vue : la liste complète d'aujourd'hui. */
export const VUE_DE_L_ONGLET = 'tous';

/** La vue d'un identifiant, ou null. */
export const vueParId = (id) => VUES_HAUSSES.find((v) => v.id === id) ?? null;
const enVue = (v) => (typeof v === 'string' ? vueParId(v) : (v && typeof v === 'object' && typeof v.id === 'string' ? vueParId(v.id) : null));

/**
 * Les articles de la vue : sous-ensemble (nouveau `Set`) de `ids`. `lectures` : { aTraiter (les articles de v_hausses_a_traiter, ou null), hausses (v_hausses_etat, ou null), negociations }.
 * Une vue inconnue rend un ensemble vide, jamais d'exception.
 */
export function idsDeLaVue(v, ids, lectures = {}) {
  try {
    const vv = enVue(v);
    const liste = [...(ids ?? [])];
    if (!vv) return new Set();
    if (vv.id === 'tous') return new Set(liste);
    if (vv.id === 'a-traiter') { const t = aTraiter(lectures?.aTraiter ?? null, lectures?.hausses ?? null, lectures?.negociations ?? null); return new Set(liste.filter((id) => t.has(id))); }
    const etats = etatsDesArticles(liste, lectures?.hausses ?? null, lectures?.negociations ?? null);
    const cibles = vv.criteres.etats ?? [vv.criteres.etat]; // « À négocier » = 'a_negocier', « En discussion » = 'en_discussion', « Négociations » = les deux
    return new Set(liste.filter((id) => cibles.includes(etats.get(id))));
  } catch { return new Set(); }
}

/** Les vues dont les lignes dépendent de l'état d'une négociation (lu dans v_hausses_etat et dans les négociations). */
export const vueDEtatDeNegociation = (id) => id === 'negociations' || id === 'a-negocier' || id === 'en-discussion';

/**
 * La case « État » d'une ligne dans une vue. Comme `etatLigne`, sauf dans « Négociations » : la pastille montre l'étape de négociation la plus urgente de la ligne, même si un autre de ses
 * articles est plus urgent (« À décider ») ; la bulle détaille tout.
 */
export function etatLigneDeLaVue(vueId, ids, hausses, negociations) {
  const e = etatLigne(ids, hausses, negociations);
  const cle = e && vueId === 'negociations' ? ETAPES_NEGOCIATION.find((k) => e.comptes[k] > 0) : null;
  if (!cle || cle === e.cle) return e;
  const plus = Object.values(e.comptes).reduce((t, n) => t + n, 0) - e.comptes[cle];
  return { ...e, cle, rang: ORDRE_ETATS.indexOf(cle), libelle: `${MOTS_ETATS[cle]}${plus ? ` +${plus}` : ''}`, classe: CLASSES_ETATS[cle], plus, bulle: plus ? detailEtats(e.comptes) : '' };
}

/** M9 : la vue peut-elle s'afficher ? « À décider » a besoin de v_hausses_a_traiter, « Négociations », « À négocier » et « En discussion » de v_hausses_etat. Jamais d'exception. */
export function vueLisible(v, donnees) {
  try {
    const vv = enVue(v);
    if (!vv) return false;
    if (vv.id === 'a-traiter') return Boolean(donnees?.aTraiter);
    if (vueDEtatDeNegociation(vv.id)) return Array.isArray(donnees?.hausses);
    return true;
  } catch { return false; }
}

/** Les critères d'une vue en toutes lettres. */
export const texteCriteres = (v) => enVue(v)?.criteres.texte ?? '';

// ── Le tri : les 7 colonnes de l'onglet (même liste que COLONNES d'onglet-prix.js ; un test lit le texte de l'écran et vérifie les paires cle / titre) ──
export const TRIS_HAUSSES = Object.freeze([
  Object.freeze({ cle: 'nom', titre: 'Article interne' }), Object.freeze({ cle: 'depense', titre: 'Dépense' }), Object.freeze({ cle: 'prix_min', titre: 'Moins cher' }),
  Object.freeze({ cle: 'prix_max', titre: 'Plus cher' }), Object.freeze({ cle: 'ecart_pct', titre: 'Écart' }), Object.freeze({ cle: 'variation_pct', titre: 'Var.' }),
  Object.freeze({ cle: 'etat_rang', titre: TITRE_COLONNE_ETAT }),
]);

/** Les filtres AJOUTÉS en liste [{ texte, cle, valeur }], dans l'ordre Fournisseur, Poids €, état, Hausses seulement, En discussion (chacun se retire par sa clé). Texte brut. */
export function filtresAjoutesEnListe(f = {}) {
  const liste = [];
  const fournisseurs = Array.isArray(f.fournisseurs) ? f.fournisseurs : [];
  const poids = Array.isArray(f.poids) ? f.poids : [];
  if (fournisseurs.length) liste.push({ texte: `Fournisseur = ${fournisseurs.join(', ')}`, cle: 'fournisseur', valeur: null });
  if (poids.length) liste.push({ texte: `Poids € = ${poids.join(', ')}`, cle: 'poids', valeur: null });
  const mot = FILTRES_ETAT.find((e) => e.id === f.etat)?.libelle;
  if (mot) liste.push({ texte: mot, cle: 'etat', valeur: f.etat });
  if (f.hausses === true) liste.push({ texte: 'Hausses seulement', cle: 'hausses', valeur: null });
  if (f.discussion === true) liste.push({ texte: 'En discussion', cle: 'discussion', valeur: null });
  return liste;
}

/**
 * La phrase sous le titre. `articles` : articles de la vue dans les lignes affichées ; `groupes` : lignes affichées (groupes et articles sans groupe) ; `tri` { critere, sens } ; `filtresAjoutes` (forme de
 * l'état gardé) ; `lignesVue` : articles de la vue sur la sélection du haut avant recherche et filtres ; `complete` : lecture non plafonnée ; `baseVide` : aucun achat sur la sélection.
 * Jamais « dont N de test » ni « dont N en hausse ».
 */
export function phraseHausses({ vue: v, articles, groupes, tri, filtresAjoutes, recherche, lignesVue, complete = true, baseVide = false, filtreHaut = false }) {
  const n = Number(articles) || 0;
  const m = Number(groupes) || 0;
  const dans = n > 0 ? ` dans ${m} ${m > 1 ? 'articles internes' : 'article interne'}` : '';
  const nom = { un: `article fournisseur${dans}`, plusieurs: `articles fournisseurs${dans}` };
  const vv = enVue(v) ?? VUES_HAUSSES[0];
  // 06/12/2026 (« un filtre qui contredit la vue est expliqué ») : la période ou le chantier choisis en haut peuvent vider une vue qui, sur toute la période, a des lignes : jamais « 0 ✓ rien à décider ».
  if (filtreHaut && !baseVide && complete && n === 0 && (Number(lignesVue ?? n) || 0) === 0) {
    const parties = [{ texte: '0', gras: true }, { texte: ` article fournisseur dans la vue « ${vv.nom} » avec la période ou le chantier choisis en haut. Élargis-les : il y en a peut-être d’autres.` }];
    return { texte: parties.map((p) => p.texte).join(''), parties, coche: false, bouton: null };
  }
  return construirePhrase({
    nom, nombre: n, nombreTest: 0,
    tri: { libelle: TRIS_HAUSSES.find((t) => t.cle === tri?.critere)?.titre ?? String(tri?.critere ?? ''), sens: tri?.sens === 'asc' ? 'asc' : 'desc' },
    texteVue: vv.criteres.texte, filtres: filtresAjoutesEnListe(filtresAjoutes), recherche, complete, lignesVue: lignesVue ?? n, baseVide, texteVideVue: vv.texteVide, texteBaseVide: TEXTE_BASE_VIDE,
  });
}

// ── Adresses et interrupteur (même mécanique que Négociations) ──

/**
 * Interrupteur de la page à vues. Faux : `tableauachats/tableau/hausses` ouvre l'ANCIENNE page et la page à vues n'est joignable que par `…/hausses/dev/<vue>` ; vrai : la page à vues est LA page
 * (adresses canoniques). Retour arrière en une ligne. Passer à vrai seulement après l'essai par le propriétaire, et aligner alors les tests de l'inventaire de la PR.
 */
export const HAUSSES_A_VUES = true;
const BASE = 'tableauachats/tableau/hausses';

/** L'adresse (sans « # ») d'une vue. `aVues` faux : `…/hausses/dev/<id>` ; vrai : `a-traiter` = `tableauachats/tableau/hausses` (l'adresse du menu), les autres `…/hausses/<id>`. */
export const adresseDeVue = (id, aVues = HAUSSES_A_VUES) => (aVues ? (id === VUE_PAR_DEFAUT ? BASE : `${BASE}/${id}`) : `${BASE}/dev/${id}`);

/**
 * La vue que nomme une adresse (`segs` : les segments APRÈS `tableauachats/tableau/hausses`) : { vue, canonique, inconnue }. `dev` et `dev/<vue>` sont toujours servis ; `<vue>` et l'alias `a-traiter`
 * sont servis quand l'interrupteur est vrai. Jamais d'exception ; un segment en plus que prévu : vue inconnue.
 */
export function vueDeSegments(segs, aVues = HAUSSES_A_VUES) {
  const liste = Array.isArray(segs) ? segs : [];
  const dev = liste[0] === 'dev';
  const rest = dev ? liste.slice(1) : liste;
  if (rest.length === 0 || (rest.length === 1 && rest[0] === '')) return { vue: VUE_PAR_DEFAUT, canonique: dev ? !aVues : aVues, inconnue: false };
  const id = rest[0];
  if (rest.length > 1 || typeof id !== 'string' || !vueParId(id)) return { vue: VUE_PAR_DEFAUT, canonique: false, inconnue: true };
  return { vue: id, canonique: adresseDeVue(id, aVues) === `${BASE}/${liste.join('/')}`, inconnue: false };
}
