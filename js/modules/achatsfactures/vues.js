// Vues de la liste des Factures (spec vues, listes et onglets, PR P2) : LA définition des 4 vues fournies, à un seul endroit. Logique PURE (testée par node, tests/achatsfactures-vues.test.js) :
// aucun écran, aucun réseau. La page « facture-dev » les lit ; le menu et le chiffre du menu les liront à l'étape suivante (P3).
// Les critères d'une vue sont un petit objet DÉDIÉ { statuts, malgreAlerte } ; les filtres que la personne AJOUTE gardent la forme de CRITERES_VIDES (logique.js).
import { MOTS_FILTRES_SANS_VALIDATION, TEXTES_SANS_VALIDATION, motEtatFacture } from '../achatscommun/mots-sans-validation.js';
import { CRITERES_VIDES, LIBELLE_STATUT, MOT_REJETEE, STATUTS, CRITERES_TRI, BULLES_FACTURE, estTest, pastillesFiltres, dateFr, estEnCours } from './logique.js';
import {
  construirePhrase, BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER,
} from '../achatscommun/vues-communes.js';

export { BULLE_LISTE_INCOMPLETE, BULLE_VUE_ILLISIBLE, MOTS_EFFACER };

export const TYPE_LISTE_FACTURES = 'facture';
export const NOM_TYPE_FACTURE = Object.freeze({ un: 'facture', plusieurs: 'factures' });

const vue = (v) => Object.freeze({ ...v, criteres: Object.freeze({ ...v.criteres, statuts: Object.freeze([...v.criteres.statuts]) }), compteur: v.compteur ? Object.freeze({ ...v.compteur }) : null });

/** Textes d'une vue sans aucune ligne quand la base a des factures (la base entière vide a son propre texte : TEXTE_BASE_VIDE). */
export const TEXTES_VIDE_VUE = Object.freeze({
  'a-controler': 'Tout est rangé : aucune facture en cours.',
  toutes: 'Aucune facture.',
  rejetees: 'Aucune facture rejetée.',
  'acceptees-malgre-alerte': 'Aucune facture acceptée malgré une alerte.',
});
export const TEXTE_BASE_VIDE = 'Aucune facture pour l’instant. Elles arrivent par e-mail.';

/**
 * Les 3 vues fournies, dans l'ordre du bouton « Vue ▾ » (liste des factures, décision du 20/12/2026). `tri: null` = le tri de la personne ; `compteur` : seulement une vue « à traiter » (D9).
 * « Factures en cours » garde l'identifiant `a-controler`, son adresse (`liste/a-examiner`) et sa clé de compteur : les liens, favoris et onglets enregistrés continuent de l'ouvrir.
 * Son critère `enCours` se lit sur l'avancement de chaque facture (logique.js, estEnCours) ; sans la vue 135 de la base : « à valider », comme avant.
 */
export const VUES_FACTURES = Object.freeze([
  vue({ id: 'toutes', nom: 'Toutes les factures', libelleMenu: 'Factures', typeListe: TYPE_LISTE_FACTURES, origine: 'fournie',
    criteres: { statuts: [], malgreAlerte: null }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.toutes }),
  vue({ id: 'a-controler', nom: 'Factures en cours', libelleMenu: 'Factures en cours', typeListe: TYPE_LISTE_FACTURES, origine: 'fournie',
    criteres: { statuts: [], malgreAlerte: null, enCours: true }, tri: null, compteur: { cle: 'achats.factures-a-examiner' }, texteVide: TEXTES_VIDE_VUE['a-controler'] }),
  vue({ id: 'rejetees', nom: 'Rejetées', libelleMenu: null, typeListe: TYPE_LISTE_FACTURES, origine: 'fournie',
    criteres: { statuts: ['refusee'], malgreAlerte: null }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE.rejetees }),
]);
/**
 * Vues RETIRÉES des vues fournies (20/12/2026) mais toujours lisibles : une adresse, un favori ou une vue personnelle qui les nomme continue de s'ouvrir, sans erreur.
 * Elles ne sont plus proposées dans « Vue ▾ » ; « acceptée malgré une alerte » reste un filtre de la fenêtre « Filtres ».
 */
export const VUES_RETIREES = Object.freeze([
  vue({ id: 'acceptees-malgre-alerte', nom: 'Acceptées malgré alerte', libelleMenu: null, typeListe: TYPE_LISTE_FACTURES, origine: 'retiree',
    criteres: { statuts: ['acceptee'], malgreAlerte: true }, tri: null, compteur: null, texteVide: TEXTES_VIDE_VUE['acceptees-malgre-alerte'] }),
]);
/**
 * La règle D'AVANT de « Factures en cours » : les factures « à valider ». Gardée à UN seul endroit pour ce qui la lit encore : le repli du chiffre du menu quand la base
 * n'a pas la vue 135, la pile « Valider à la suite » et l'ancienne page (toutes deux en sommeil). Ce n'est pas une vue proposée ni une adresse.
 */
export const VUE_A_VALIDER = vue({ id: 'a-valider', nom: 'À valider', libelleMenu: null, typeListe: TYPE_LISTE_FACTURES, origine: 'interne',
  criteres: { statuts: ['a_valider'], malgreAlerte: null }, tri: null, compteur: null, texteVide: '' });
export const VUE_PAR_DEFAUT = 'a-controler';

/** La vue d'un identifiant (fournie, ou retirée mais encore lisible), ou null. */
export const vueParId = (id) => VUES_FACTURES.find((v) => v.id === id) ?? VUES_RETIREES.find((v) => v.id === id) ?? null;

/** Les factures d'une vue (nouvelle liste ; la liste reçue n'est pas modifiée). Une facture de test compte comme les autres. */
export function appliquerVue(factures, v) {
  const c = v.criteres;
  return factures.filter((f) => {
    if (c.statuts.length && !c.statuts.includes(f.statut)) return false;
    if (c.malgreAlerte === true && f.acceptee_malgre_alerte !== true) return false;
    if (c.enCours === true && !estEnCours(f)) return false;
    return true;
  });
}

// `archivees` : clé de l'ancienne vue « Archivées » (retirée le 18/12/2026) ; une vue personnelle qui la porte encore reste lisible si elle vaut false, illisible si elle vaut true (elle ne montrerait plus rien de ce qu'elle disait).
const CLES_CRITERES = ['statuts', 'archivees', 'malgreAlerte', 'enCours'];
/** M9 : la vue peut-elle s'afficher ? Faux (jamais d'exception) pour un identifiant vide, une clé inconnue ou un statut inconnu. */
export function vueLisible(v) {
  try {
    if (!v || typeof v !== 'object' || typeof v.id !== 'string' || v.id.trim() === '') return false;
    const c = v.criteres;
    if (!c || typeof c !== 'object' || Object.keys(c).some((k) => !CLES_CRITERES.includes(k))) return false;
    if (!Array.isArray(c.statuts) || c.statuts.some((s) => !STATUTS.some((x) => x.id === s))) return false;
    if (c.archivees !== undefined && c.archivees !== false) return false;
    if (c.enCours !== undefined && c.enCours !== null && c.enCours !== true) return false;
    return c.malgreAlerte === null || c.malgreAlerte === true || c.malgreAlerte === undefined;
  } catch { return false; }
}

/** Les critères d'une vue en toutes lettres : « Statut = À valider ». */
export function texteCriteres(c, { allume = false } = {}) {
  const morceaux = [];
  if (c.enCours === true) morceaux.push('en cours (une étape sous 100 %)');
  if (c.statuts?.length === 1 && c.statuts[0] === 'refusee') morceaux.push(MOT_REJETEE.toLowerCase() + 's');
  else if (c.statuts?.length) morceaux.push(allume ? `${TEXTES_SANS_VALIDATION.etat} = ${c.statuts.map(motEtatFacture).join(' ou ')}` : `Statut = ${c.statuts.map((s) => LIBELLE_STATUT[s] ?? s).join(' ou ')}`);
  if (c.malgreAlerte === true) morceaux.push('« malgré alerte » = oui');
  return morceaux.join(', ') || 'toutes les factures';
}

/** M1 à M5 (cases sans information du tableau de la page facture-dev). M2 et M4 seulement pour une facture « à valider » ; sinon BULLE_SANS_CHANTIER_DECIDEE / BULLES_FACTURE.nonLu. */
export const BULLES_CASES = Object.freeze({
  fournisseur: 'Fournisseur non reconnu sur cette facture : ouvre-la pour le choisir.',
  chantier: 'Pas encore de chantier : il se choisit au moment d’accepter la facture.',
  numero: 'Numéro non lu sur le document : ouvre la facture pour le vérifier.',
  decision: 'Pas encore décidée : la facture est à valider.',
  controles: 'Les contrôles automatiques n’ont pas pu être lus : ouvre la facture pour les voir.',
});
export const BULLE_SANS_CHANTIER_DECIDEE = 'Aucun chantier sur cette facture.';
export const MOT_CONTROLES_INCONNUS = 'inconnu';

/** Bulle de la case Chantier sans valeur : le choix se fait à l'acceptation (M2) seulement tant que la facture est à valider. */
export const bulleChantier = (f) => (f.controlesDAbord ? TEXTES_SANS_VALIDATION.sansChantier : f.statut === 'a_valider' ? BULLES_CASES.chantier : BULLE_SANS_CHANTIER_DECIDEE);
/** Bulle de la case « Décidée le/par » sans date : M4 pour une facture à valider ; une facture décidée sans date de décision est un cas anormal : « Non lu sur la facture. ». */
export const bulleDecision = (f) => (f.comptage ? (f.statut === 'a_valider' ? TEXTES_SANS_VALIDATION.pasPasses : f.comptage.illisible ? TEXTES_SANS_VALIDATION.dateInconnue : BULLES_FACTURE.nonLu) : f.statut === 'a_valider' ? BULLES_CASES.decision : BULLES_FACTURE.nonLu);

/** Un filtre ajouté en toutes lettres : le libellé des pastilles où « : » devient « = » (Fournisseur, Chantier, Statut, Contrôles, Tests) ; les autres gardent leurs mots. */
export const texteFiltreAjoute = (p) => (/^(Fournisseur|Chantier|Statut|État|Contrôles|Tests|BL|Chantiers|Catégories) : /.test(p.libelle) ? p.libelle.replace(' : ', ' = ') : p.libelle);
/** Les filtres ajoutés (forme de CRITERES_VIDES) en liste [{ texte, cle, valeur }] : chacun se retire avec `retirerCritere`. */
export const filtresAjoutesEnListe = (filtresAjoutes, { allume = false } = {}) => pastillesFiltres({ ...CRITERES_VIDES, ...filtresAjoutes, recherche: '' }, dateFr, allume ? MOTS_FILTRES_SANS_VALIDATION : undefined).map((p) => ({ texte: texteFiltreAjoute(p), cle: p.cle, valeur: p.valeur }));

/**
 * La phrase sous le titre. `affichees` : factures après vue, filtres ajoutés et recherche ; `lignesVue` : factures de la vue avant filtres ajoutés et recherche ;
 * `tri` : { critere, sens } ; `filtresAjoutes` : forme de CRITERES_VIDES ; `baseVide` : aucune facture en base (lecture entière). Voir `construirePhrase` (achatscommun/vues-communes.js).
 */
export function phraseFactures({ vue: v, affichees, lignesVue, tri, filtresAjoutes, recherche, complete, baseVide, allume = false }) {
  const critere = CRITERES_TRI.find((c) => c.id === tri.critere)?.libelle ?? tri.critere;
  return construirePhrase({
    nom: NOM_TYPE_FACTURE, nombre: affichees.length, nombreTest: affichees.filter(estTest).length,
    tri: { libelle: allume ? { statut: TEXTES_SANS_VALIDATION.etat, decision: TEXTES_SANS_VALIDATION.passesLe }[tri.critere] ?? critere : critere, sens: tri.sens },
    texteVue: texteCriteres(v.criteres, { allume }), filtres: filtresAjoutesEnListe(filtresAjoutes, { allume }), recherche, complete, lignesVue, baseVide,
    texteVideVue: v.texteVide, texteBaseVide: TEXTE_BASE_VIDE,
  });
}

// ── P3 : le menu et le chiffre du menu lisent cette définition (spec vues, listes et onglets, 4.2 et 4.3) ──

/** Les anciennes adresses du menu (sans « # ») et la vue que chacune ouvre : ce sont les adresses CANONIQUES de ces deux vues quand la page à vues est LA liste (P6). */
export const ANCIENNES_ADRESSES = Object.freeze({ 'liste/a-examiner': 'a-controler', liste: 'toutes' });

/**
 * Interrupteur de la page à vues (spec vues-listes-onglets, D5 : « l'ancienne page reste pendant l'essai de la nouvelle »). Faux : `liste` et `liste/<filtre>` ouvrent l'ANCIENNE page
 * (Kanban compris, son code reste en sommeil dans ecran.js) et la page à vues n'est joignable que par `dev/<vue>` ; vrai : la page à vues est LA liste (adresses canoniques `liste…`).
 * Retour arrière en une ligne. Passer à vrai seulement après l'essai de la page par le propriétaire, et aligner alors les tests de l'inventaire de la PR (modèle : PILE_FACTURES_ACTIVE, logique-appli.js).
 */
export const LISTE_FACTURES_A_VUES = true;

const ADRESSE_CANONIQUE = Object.freeze(Object.fromEntries(Object.entries(ANCIENNES_ADRESSES).map(([adresse, id]) => [id, adresse])));
/**
 * L'adresse (sans « # ») d'une vue. `aVues` faux : la page facture-dev (`achatsfactures/dev/<id>`, comme avant) ; vrai : l'adresse canonique de la page à vues
 * (`a-controler` = `liste/a-examiner`, `toutes` = `liste`, toute autre vue = `liste/<id>`). Une seule table : ANCIENNES_ADRESSES, lue à l'envers.
 */
export const adresseDeVue = (id, aVues = LISTE_FACTURES_A_VUES) => (aVues ? `achatsfactures/${ADRESSE_CANONIQUE[id] ?? `liste/${id}`}` : `achatsfactures/dev/${id}`);

/**
 * La vue que nomme une adresse de la page à vues (`segs` : segments après « achatsfactures », famille `dev` ou `liste`) : { vue, canonique, inconnue }.
 * `canonique` : l'adresse est déjà celle que `adresseDeVue` donnerait (sinon l'écran la remplace sans entrée d'historique) ; `inconnue` : la vue nommée n'existe pas (la vue par défaut
 * de la famille est alors ouverte et l'écran le dit). `liste/a-controler` et `liste/toutes` (alias) et `dev…` sont servies ; faux (jamais d'exception) pour une autre famille : vue par défaut.
 */
export function vueDeSegments(segs, aVues = LISTE_FACTURES_A_VUES) {
  const famille = Array.isArray(segs) ? segs[0] : null;
  const id = Array.isArray(segs) ? segs[1] : undefined;
  const defaut = famille === 'liste' ? 'toutes' : VUE_PAR_DEFAUT;
  if (id === undefined || id === '') {
    // `dev` seul garde son adresse quand la page à vues n'est pas LA liste (comme avant) ; `liste` seul est l'adresse canonique de « Toutes ».
    return { vue: defaut, canonique: famille === 'liste' ? true : !aVues, inconnue: false };
  }
  if (famille === 'liste' && Object.prototype.hasOwnProperty.call(ANCIENNES_ADRESSES, `liste/${id}`)) {
    return { vue: ANCIENNES_ADRESSES[`liste/${id}`], canonique: segs.length === 2, inconnue: false };
  }
  if (!vueParId(id) || typeof id !== 'string') return { vue: defaut, canonique: false, inconnue: true };
  const adresse = adresseDeVue(id, aVues);
  return { vue: id, canonique: adresse === `achatsfactures/${segs.join('/')}`, inconnue: false };
}

/** L'identifiant de vue d'une route sans préfixe (« achatsfactures/… »), ou null : la page facture-dev (`dev`, `dev/<id>`) et les anciennes adresses de la liste. */
export function vueDeAdresse(route) {
  if (typeof route !== 'string') return null;
  const morceaux = route.split('/');
  if (morceaux[0] !== 'achatsfactures') return null;
  const reste = morceaux.slice(1).join('/');
  if (reste === 'dev') return VUE_PAR_DEFAUT;
  if (morceaux[1] === 'dev' && morceaux.length === 3) return vueParId(morceaux[2]) ? morceaux[2] : null;
  return Object.prototype.hasOwnProperty.call(ANCIENNES_ADRESSES, reste) ? ANCIENNES_ADRESSES[reste] : null;
}

/** La vue qui porte cette clé de compteur du menu, ou null. */
export const vueDuCompteur = (cle) => VUES_FACTURES.find((v) => v.compteur?.cle === cle) ?? null;

/**
 * Les critères d'une vue en filtres de lecture de la base : [[colonne, opérateur, valeur]…]. null quand la base ne sait pas filtrer cette vue
 * (« malgré alerte ») : le compteur du menu n'existe que pour une vue « à traiter » (D9).
 */
export function filtresBaseDeLaVue(v) {
  const c = v?.criteres;
  if (!c || c.malgreAlerte || c.enCours) return null;
  const filtres = [];
  if (c.statuts.length === 1) filtres.push(['statut', 'eq', c.statuts[0]]);
  else if (c.statuts.length > 1) filtres.push(['statut', 'in', [...c.statuts]]);
  return filtres;
}
