// Logique PURE de l'écran « Factures » du module Achats (25/11/2026, PR 8a) : formats, recherche, filtres, tri, regroupement par statut, compteurs, totaux, pastilles de carte,
// vues. Aucun import, aucun réseau, aucun écran : tout est testé dans tests/achatsfactures-logique.test.js.
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { pourcentDeSommes } from '../achatscommun/vues-communes.js';

// ---------------------------------------------------------------- factures de test (A64, 30/11/2026)
// Mêmes mots et même règle que le filtre « Tests » des fiches du mode test (js/modules/crm/logique.js) : recopiés, car un module Achats n'importe aucun autre module
// (verrou A5) ; tests/achatsfactures-test.test.js vérifie qu'ils restent identiques.
// ---------------------------------------------------------------- avancement d'une facture (liste des factures, 20/12/2026)
// LA règle d'arrondi des pourcentages « Chantiers » et « Catégories », à UN seul endroit, pour la fiche (affectation-logique.js : pourcentageChantiers, pourcentageCategories,
// sur les rangées de v_affectation_lignes) ET pour la liste (sommes par facture de la vue v_factures_avancement, migration 135). Les montants sont comptés en CENTIMES entiers :
// la somme faite par l'écran (rangée par rangée) et celle faite par la base donnent ainsi exactement le même nombre. (Rangé ici, et non dans un fichier à part, pour ne pas
// ajouter un fichier au démarrage : ce fichier est déjà chargé par le menu et copié vers le serveur.)
export const VUE_AVANCEMENT = 'v_factures_avancement';
export const COLONNES_AVANCEMENT = ['facture_id', 'rangees', 'chantiers_reste', 'chantiers_montants', 'chantiers_total_ht', 'chantiers_fait_ht',
  'lignes', 'categories_morceaux', 'categories_reste', 'categories_montants', 'categories_total_ht', 'categories_fait_ht'];
export const TRI_AVANCEMENT = ['facture_id'];
// Une seule colonne « Chantier » (25/12/2026, migration 204) : la LISTE lit la vue qui reprend toutes les colonnes de 135 et ajoute les sommes du rond « 3 · Chantier ».
// Le chiffre du menu continue de lire 135.
export const VUE_AVANCEMENT_ETAPE = 'v_factures_avancement_etape';
export const COLONNES_ETAPE = ['etape_morceaux', 'etape_reste', 'etape_montants', 'etape_total_ht', 'etape_fait_ht'];

/**
 * LA règle de lecture de l'avancement, la MÊME pour le chiffre du menu (écran et serveur, compteur-menu.js) et pour la liste (donnees.js). Trois issues, nommées ici :
 *   - `lue` : les rangées de la vue ;
 *   - `absente` : vue ABSENTE ou FERMÉE par la porte (404 `relation_inconnue` : 135 pas installée, ou 404 d'une base Supabase qui ne l'a jamais ; 403 `lecture_refusee` :
 *     porte plus ancienne). Menu et liste reviennent à la règle d'avant (« à valider »), sans message. Même test que `vueAbsente` des autres écrans Achats
 *     (achatscommun/periode-base.js), recopié ici (ce fichier n'importe rien) ;
 *   - `panne` : toute autre erreur (délai dépassé, droit, réseau, panne) ou une lecture coupée. Le menu ne montre AUCUN chiffre (l'erreur est levée par compteur-menu.js) ;
 *     la liste RESTE affichée (décision du 21/12/2026, « la liste reste ouverte ») : l’avancement dit « – ⓘ » (raison `panne`), et « Factures en cours »
 *     montre toutes les factures non rejetées (rien de mesurable : en cours). Jamais un repli silencieux sur « à valider », qui donnerait un autre nombre.
 */
export const ETATS_AVANCEMENT = Object.freeze({ lue: 'lue', absente: 'absente', panne: 'panne' });
export const avancementAbsent = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee'));

/** Lit l'avancement de toutes les factures : { etat: 'lue', lignes } | { etat: 'absente' } | { etat: 'panne', erreur }. Ne lève jamais. */
export const lireAvancement = (client) => lireVueAvancement(client, VUE_AVANCEMENT, COLONNES_AVANCEMENT);

/**
 * La lecture de la LISTE : la vue 204 (une seule lecture). Vue 204 absente ou fermée : la vue 135, comme avant, et `etape: false` (la colonne « Chantier » dit
 * « – ⓘ » « pas encore disponible sur cette base »). Panne : `panne`, sans seconde lecture. Ne lève jamais.
 */
export async function lireAvancementListe(client) {
  const r = await lireVueAvancement(client, VUE_AVANCEMENT_ETAPE, [...COLONNES_AVANCEMENT, ...COLONNES_ETAPE]);
  if (r.etat !== ETATS_AVANCEMENT.absente) return { ...r, etape: r.etat === ETATS_AVANCEMENT.lue };
  return { ...(await lireAvancement(client)), etape: false };
}

/** Colonne « BL » (222) : les sommes des bons de livraison par facture. Base sans 222 : `absente`. */
export const VUE_AVANCEMENT_BL = 'v_bl_factures_avancement';
export const COLONNES_AVANCEMENT_BL = Object.freeze(['facture_id', 'morceaux', 'reste', 'montants', 'total_ht', 'fait_ht']);
export const lireAvancementBl = (client) => lireVueAvancement(client, VUE_AVANCEMENT_BL, [...COLONNES_AVANCEMENT_BL], ['facture_id']);

async function lireVueAvancement(client, vue, colonnes, tri = [...TRI_AVANCEMENT]) {
  let a;
  try { a = await client.lire(vue, { colonnes, filtres: [], tri }); } catch (e) {
    return avancementAbsent(e) ? { etat: ETATS_AVANCEMENT.absente } : { etat: ETATS_AVANCEMENT.panne, erreur: e };
  }
  if (a?.tronque || !Array.isArray(a?.lignes)) return { etat: ETATS_AVANCEMENT.panne, erreur: new Error('Lecture de l\u2019avancement des factures incomplète.') };
  return { etat: ETATS_AVANCEMENT.lue, lignes: a.lignes };
}

const vide = (v) => v === null || v === undefined || v === '';
/** Un montant (nombre ou texte de la base) en centimes entiers ; null s'il est vide. */
export const centimes = (v) => (vide(v) ? null : Math.round(Number(v) * 100));
const entier = (v) => (vide(v) ? 0 : Number(v));

// LA règle du pourcentage d'un rond (montant fait / montant total) : partagée avec le tableau de bord.
export { pourcentDeSommes };

/** Le pourcentage « Chantiers » d'une rangée de v_factures_avancement : même résultat que `pourcentageChantiers` sur les rangées de la facture. */
export const chantiersDeSommes = (s) => pourcentDeSommes({
  nombre: entier(s.rangees), reste: entier(s.chantiers_reste), montants: entier(s.chantiers_montants), total: centimes(s.chantiers_total_ht) ?? 0, fait: centimes(s.chantiers_fait_ht) ?? 0,
});

/** Le pourcentage « Catégories » d'une rangée de v_factures_avancement : même résultat que `pourcentageCategories` (raisons `sans_ligne` et `sans_montant` comprises). */
export function categoriesDeSommes(s) {
  if (!(entier(s.lignes) > 0)) return { pct: null, complet: false, raison: 'sans_ligne' };
  const r = pourcentDeSommes({
    nombre: entier(s.categories_morceaux), reste: entier(s.categories_reste), montants: entier(s.categories_montants), total: centimes(s.categories_total_ht) ?? 0, fait: centimes(s.categories_fait_ht) ?? 0,
  });
  return r.pct === null ? { ...r, raison: 'sans_montant' } : r;
}

/** Le rond « 3 · Chantier » d'une rangée de v_factures_avancement_etape : même résultat que `pourcentageEtape` sur les rangées de la facture (raison `sans_montant` comprise). */
export function etapeDeSommes(s) {
  const r = pourcentDeSommes({
    nombre: entier(s.etape_morceaux), reste: entier(s.etape_reste), montants: entier(s.etape_montants), total: centimes(s.etape_total_ht) ?? 0, fait: centimes(s.etape_fait_ht) ?? 0,
  });
  return r.pct === null ? { ...r, raison: 'sans_montant' } : r;
}

/** Statut de la base d'une facture rejetée (le mot affiché est « Rejetée » ; le statut en base ne change pas). */
export const estRejetee = (f) => f?.statut === 'refusee';

/** Les raisons d'une case sans nombre : `bons` (les bons reçus ne sont pas encore suivis), `sans_montant`, `sans_ligne`, `non_lu` (la base n'a pas rendu cette facture). */
const BL_A_VENIR = Object.freeze({ pct: null, complet: false, raison: 'bons' });
const NON_LU = Object.freeze({ pct: null, complet: false, raison: 'non_lu' });
const HORS_BL = Object.freeze({ pct: null, complet: false, raison: 'hors_bl' });
/** Lecture de l'avancement en panne (`lireAvancement` → `panne`) : « – ⓘ » avec la bulle « Avancement indisponible pour l'instant ». */
const EN_PANNE = Object.freeze({ pct: null, complet: false, raison: 'panne' });

/**
 * L’avancement d’une facture : { bl, chantiers, categories, etape }, chacune { pct, complet, raison? }, comme les trois ronds de la fiche (le rond « Bons de livraison »
 * de la fiche est « – ⓘ » aujourd'hui : la colonne « BL » aussi). `sommes` : la rangée de v_factures_avancement de la facture, ou rien (facture absente de la lecture).
 */
export function avancementDeSommes(sommes, { etape = false } = {}) {
  if (!sommes) return { bl: BL_A_VENIR, chantiers: NON_LU, categories: NON_LU, ...(etape ? { etape: NON_LU } : {}) };
  const ch = chantiersDeSommes(sommes);
  return { bl: BL_A_VENIR, chantiers: ch.pct === null ? { ...ch, raison: 'sans_montant' } : ch, categories: categoriesDeSommes(sommes), ...(etape ? { etape: etapeDeSommes(sommes) } : {}) };
}

/**
 * Pose `avancement` sur chaque facture. `etape` : les rangées viennent de la vue 204 (la clé `etape` existe alors ; sinon la colonne « Chantier » dit « pas encore disponible »).
 * `rangees` : les rangées lues de la vue ; null (vue absente) : les factures restent telles quelles (règle d'avant) ;
 * ETATS_AVANCEMENT.panne : « – ⓘ » (raison `panne`) dans les colonnes d’avancement de chaque facture, qui reste donc « en cours » si elle n'est pas rejetée.
 */
export function poserAvancement(factures, rangees, { etape = false, bl = null } = {}) {
  const posees = poserSansBl(factures, rangees, etape);
  if (!Array.isArray(rangees) && rangees !== ETATS_AVANCEMENT.panne) return posees;
  return poserBl(posees, bl);
}

/**
 * La colonne « BL » (222). `bl` : les rangées de v_bl_factures_avancement, ETATS_AVANCEMENT.panne, ou null (base sans 222 : « – ⓘ » comme avant).
 * La vue contient aussi les factures archivées et de test : elles n'ont pas de nombre, comme leur rond. `horsEnCours` : « BL » ne décide pas (encore) qu'une facture est « en cours »,
 * pour que la liste et le chiffre du menu (qui ne lit pas cette vue) restent d'accord.
 */
function poserBl(factures, bl) {
  if (bl !== ETATS_AVANCEMENT.panne && !Array.isArray(bl)) return factures;
  const parFacture = new Map(Array.isArray(bl) ? bl.map((s) => [String(s.facture_id), s]) : []);
  const de = (f) => {
    if (bl === ETATS_AVANCEMENT.panne) return EN_PANNE;
    if (f.test === true || f.archivee_le) return HORS_BL;
    const s = parFacture.get(String(f.id));
    if (!s) return NON_LU;
    const r = pourcentDeSommes({ nombre: entier(s.morceaux), reste: entier(s.reste), montants: entier(s.montants), total: centimes(s.total_ht) ?? 0, fait: centimes(s.fait_ht) ?? 0 });
    return r.pct === null ? { pct: null, complet: false, raison: 'sans_montant' } : r;
  };
  return factures.map((f) => ({ ...f, avancement: { ...f.avancement, bl: { ...de(f), horsEnCours: true } } }));
}

function poserSansBl(factures, rangees, etape) {
  if (rangees === ETATS_AVANCEMENT.panne) return factures.map((f) => ({ ...f, avancement: { bl: BL_A_VENIR, chantiers: EN_PANNE, categories: EN_PANNE, etape: EN_PANNE } }));
  if (!Array.isArray(rangees)) return factures;
  const parFacture = new Map(rangees.map((s) => [String(s.facture_id), s]));
  return factures.map((f) => ({ ...f, avancement: avancementDeSommes(parFacture.get(String(f.id)), { etape }) }));
}

export const COLONNES_AVANCEMENT_LISTE = Object.freeze(['bl', 'chantiers', 'categories']);
const MESURABLES = ['bl', 'chantiers', 'categories'];

/**
 * « Facture en cours » (vue fournie, chiffre du menu) : pas rejetée, et au moins une colonne MESURABLE sous 100 % ; une colonne « – » ne compte pas ;
 * une facture dont rien n'est mesurable est EN COURS. Base sans la vue 135 (`avancement` absent) : la règle d'avant, « à valider ».
 */
export function estEnCours(f) {
  if (!f || estRejetee(f)) return false;
  if (f.controlesDAbord === true) return true; // « plus de validation » allumé : une facture qui ne compte pas encore a toujours du travail devant elle, même déjà rangée à 100 %
  const a = f.avancement;
  if (!a) return f.statut === 'a_valider';
  const mesures = MESURABLES.filter((c) => !a[c]?.horsEnCours).map((c) => a[c]?.pct).filter((p) => p !== null && p !== undefined);
  return mesures.length === 0 || mesures.some((p) => p < 100);
}

/** Une facture qui ne compte pas encore, mais déjà rangée à 100 % : la seule que l'interrupteur « plus de validation » fait revenir dans « Factures en cours » (compteur-menu.js). */
export const rangeeSansCompter = (f) => f?.statut === 'a_valider' && !estEnCours(f);

/** Le nombre d'une colonne pour le tri et l'export : le pourcentage, ou null (« – », facture rejetée). */
export const nombreAvancement = (f, colonne) => (estRejetee(f) ? null : f?.avancement?.[colonne]?.pct ?? null);

/** Le texte de la pastille : « 0 % », « 50 % », « 100 % ✓ ». */
export const textePourcent = ({ pct, complet }) => (complet ? `${pct} % ✓` : `${pct} %`);

/** Filtre d'une colonne d'avancement : '' (tout), `a_faire` (sous 100 %), `fini` (100 %), `sans` (« – » : pas de nombre). */
export const CHOIX_FILTRE_AVANCEMENT = Object.freeze([['', 'Tous'], ['a_faire', 'Sous 100 %'], ['fini', '100 %'], ['sans', 'Sans nombre (–)']]);
export function avancementCorrespond(f, colonne, choix) {
  if (!choix) return true;
  const p = nombreAvancement(f, colonne);
  if (choix === 'sans') return p === null;
  if (choix === 'fini') return p === 100;
  return choix === 'a_faire' ? p !== null && p < 100 : true;
}


export const estTest = (f) => f?.test === true;
export const OPTIONS_FILTRE_TESTS = Object.freeze([
  { valeur: 'inclure', libelle: 'Tout' },
  { valeur: 'exclure', libelle: 'Sans les tests' },
  { valeur: 'seulement', libelle: 'Seulement les tests' },
]);
export const testsCorrespond = (mode, f) => (mode === 'exclure' ? !estTest(f) : mode === 'seulement' ? estTest(f) : true);
export const libelleFiltreTests = (mode) => OPTIONS_FILTRE_TESTS.find((o) => o.valeur === mode)?.libelle ?? '';
// Recopiée de la logique de l'appli d'origine (liste-factures, factures, types) : les règles et les messages ne changent pas.

// ---------------------------------------------------------------- formats

/** Minuscules, sans accents ni ligatures courantes : « Électro » et « electro » se valent. */
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

export const estAvoir = (f) => f?.type_document === 'avoir';

/** Les montants de la base sont toujours positifs : le signe vient du seul type du document (un avoir se déduit). Jamais inversé deux fois. */
export const montantSigne = (n, f) => (n === null || n === undefined ? null : estAvoir(f) ? -Math.abs(n) : n);

export const euros = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
/**
 * Règle du 02/12/2026 (« – » suivi d'un ⓘ, docs/consignes-ui.md) : le texte de la bulle des cases sans valeur des écrans Factures. Les fonctions de format (euros, dateFr,
 * dateHeureFr, champOuTiret) rendent toujours « — » quand la valeur manque ; c'est l'écran qui montre « – ⓘ » à la place (achatscommun/donnee-manquante.js).
 */
export const BULLES_FACTURE = Object.freeze({
  nonLu: 'Non lu sur la facture.',
  recue: 'Date de réception inconnue : elle n’est pas enregistrée.',
  delai: 'Aucune facture validée ce mois : pas de délai à calculer.',
});

// ---------------------------------------------------------------- facture venue du Courrier : « Lecture en cours » ou « Pas lue » (décision du propriétaire, 07/12/2026)
// Une pièce triée « Facture » dans Courrier est d'abord rangée VIDE (scan `courriel:courrier`, extraction_erreur « lecture non branchée »), puis lue par l'IA côté serveur (quelques minutes ;
// la routine passe toutes les 2 minutes). Le même chemin sert à « + Facture » par notre moteur. Tant que la lecture n'a rien rendu, la vue `factures` montre ce scan d'origine : c'est lui qui porte la marque ci-dessous. Dès que la
// lecture écrit son scan `lecture:courrier` (lu ou en erreur), il devient le scan affiché et la marque disparaît : l'écran n'a RIEN à lire de plus et rien ne change pour une facture
// lue ou ajoutée par un autre chemin. « En cours » ne dure jamais pour toujours : après DELAI_LECTURE_DIFFEREE_MS, ou si la facture est déjà décidée (le serveur ne lit plus
// une facture décidée), l'écran dit « Pas lue ».
export const MARQUE_LECTURE_DIFFEREE = 'lecture non branchée';
/** 8 h : le serveur essaie au plus 3 fois (attentes de 8 minutes, 1 heure puis 6 heures), puis écrit un scan en erreur. NON MESURÉ avec le vrai service. */
export const DELAI_LECTURE_DIFFEREE_MS = 8 * 60 * 60 * 1000;
/** Passé 15 minutes, on ne promet plus « une à deux minutes » : l'essai suivant peut attendre des heures. */
export const DELAI_LECTURE_RETARDEE_MS = 15 * 60 * 1000;
export const TEXTES_LECTURE_DIFFEREE = Object.freeze({
  enCours: 'Lecture en cours',
  pasLue: 'Pas lue',
  bulleEnCours: 'Lecture en cours : le contenu de cette facture arrive en une à deux minutes (un peu plus si beaucoup de factures arrivent ensemble).',
  bulleRetardee: 'Lecture en cours, mais retardée : la lecture sera retentée toute seule dans les prochaines heures.',
  phraseRetardee: 'Lecture en cours, mais retardée : la lecture sera retentée toute seule dans les prochaines heures. Tu peux aussi regarder le PDF.',
  bullePasLue: 'Pas lue : la lecture automatique de cette facture n’a pas abouti. Regarde le PDF et complète-la à la main.',
  bullePasLueDecidee: 'Pas lue : cette facture a été décidée avant d’être lue, elle ne sera plus lue. Le PDF reste consultable.',
  phraseEnCours: 'Lecture en cours : les informations de cette facture arrivent dans une à deux minutes.',
  phrasePasLue: 'Cette facture n’a pas été lue : la lecture automatique n’a pas abouti. Regarde le PDF et complète-la à la main.',
  enAttente: 'En attente',
});
/** Pourquoi une facture attend, hors limite du jour : la clé de lecture manque dans l'espace, ou on est sur le site de test (aucune lecture n'y tourne). */
export const PHRASES_ATTENTE = Object.freeze({
  cle_absente: 'La lecture attend : elle n’est pas réglée dans cet espace.',
  site_de_test: 'La lecture ne tourne pas sur le site de test.',
});
/** La limite du jour des lectures par l'IA est atteinte (11/12/2026) : pourquoi la facture attend. */
export const texteLimiteDuJour = (limite) => `En attente : la limite du jour est atteinte (${limite} factures lues par l’IA). Sa lecture reprend toute seule demain.`;
export const texteBandeauLimite = (limite, nombre) => `Limite du jour atteinte (${limite} factures lues par l’IA) : ${nombre > 1 ? `${nombre} factures attendent, leur lecture reprend` : '1 facture attend, sa lecture reprend'} toute seule demain.`;

// 194 : une saisie à la main qui a reçu son PDF (`pdf_rattache`) se lit même décidée (elle compte déjà).
const attendSaLecture = (f) => f?.extraction_erreur === MARQUE_LECTURE_DIFFEREE && (f.statut === 'a_valider' || f.pdf_rattache === true);

/**
 * Dit pourquoi des factures attendent : demande au serveur (`actions.etatLecture`) SEULEMENT s'il y en a, et pose `lecture_attente` sur elles ({ limite } si la limite du jour est atteinte,
 * { limite: null } si elles sont simplement dans la file). Serveur ancien, panne ou autre base : les factures restent telles quelles. Rend { liste, limite: { limite, nombre } | null }.
 */
export async function marquerAttenteLecture(liste, actions) {
  const rien = { liste, limite: null };
  if (!liste.some(attendSaLecture)) return rien;
  let etat = null;
  try { etat = await (typeof actions === 'function' ? actions() : actions)?.etatLecture?.(); } catch { return rien; }
  // Site de test : aucune lecture n'y tourne, toutes les factures qui attendent le disent.
  if (etat?.site_de_test === true) {
    const nombre = liste.filter(attendSaLecture).length;
    return { liste: liste.map((f) => (attendSaLecture(f) ? { ...f, lecture_attente: { limite: null, raison: 'site_de_test' } } : f)), limite: { raison: 'site_de_test', nombre } };
  }
  if (!Array.isArray(etat?.en_attente)) return rien;
  const attendues = new Set(etat.en_attente);
  const limite = etat.limite_atteinte === true ? etat.limite : null;
  const raison = etat.raison === 'cle_absente' ? etat.raison : null;
  let nombre = 0;
  const marquees = liste.map((f) => {
    if (!attendSaLecture(f) || !attendues.has(f.id)) return f;
    nombre += 1;
    return { ...f, lecture_attente: { limite, ...(raison ? { raison } : {}) } };
  });
  if (raison) return { liste: marquees, limite: nombre ? { raison, nombre } : null };
  return { liste: marquees, limite: limite !== null && nombre ? { limite, nombre } : null };
}

/**
 * L'état de lecture d'une facture venue du Courrier : null (pas concernée : lue, ou arrivée par un autre chemin), sinon { etat: 'en_cours' | 'pas_lue', libelle, bulle, phrase }.
 * Seule la marque du scan d'origine dit « venue du Courrier et pas encore lue » ; sans date d'arrivée on ne peut pas borner l'attente : « Pas lue », jamais « en cours » sans fin.
 */
export function lecturePasFinie(f, maintenant = Date.now()) {
  if (!f || f.extraction_erreur !== MARQUE_LECTURE_DIFFEREE) return null;
  const T = TEXTES_LECTURE_DIFFEREE;
  const decidee = f.statut !== 'a_valider' && f.pdf_rattache !== true;
  const attente = decidee ? null : f.lecture_attente;
  if (attente?.raison) { const t = PHRASES_ATTENTE[attente.raison]; return { etat: 'en_attente', libelle: T.enAttente, bulle: t, phrase: t }; }
  if (attente && attente.limite !== null) { const t = texteLimiteDuJour(attente.limite); return { etat: 'en_attente', libelle: T.enAttente, bulle: t, phrase: t }; }
  const arrivee = Date.parse(f.created_at ?? '');
  // Le serveur dit qu'elle est encore dans la file : jamais « Pas lue », même arrivée depuis longtemps (gros import).
  const enCours = !decidee && (!!attente || (Number.isFinite(arrivee) && maintenant - arrivee < DELAI_LECTURE_DIFFEREE_MS));
  // 194 : un PDF joint après coup : la date d'arrivée de la facture ne dit rien de l'attente de sa lecture ; le serveur la dit dans la file, on ne la dit pas « retardée ».
  if (enCours && !(f.pdf_rattache === true && attente) && !(maintenant - arrivee < DELAI_LECTURE_RETARDEE_MS)) return { etat: 'en_cours', libelle: T.enCours, bulle: T.bulleRetardee, phrase: T.phraseRetardee };
  return enCours
    ? { etat: 'en_cours', libelle: T.enCours, bulle: T.bulleEnCours, phrase: T.phraseEnCours }
    : { etat: 'pas_lue', libelle: T.pasLue, bulle: decidee ? T.bullePasLueDecidee : T.bullePasLue, phrase: T.phrasePasLue };
}

/** La lecture du PDF a ÉCHOUÉ (pas seulement « pas finie » : la marque de lecture différée reste une attente). */
export const lectureEnEchec = (f) => Boolean(f?.extraction_erreur) && f.extraction_erreur !== MARQUE_LECTURE_DIFFEREE;

// ---------------------------------------------------------------- hors du total HT (le même texte que functions/src/base/lecture-factures/completer-papier.js, gardé égal par un test)

/**
 * 23/12/2026 : ce que le papier imprime HORS du total HT (taxe après la TVA, débours sans TVA). Les comptes sont justes si TTC = HT + TVA + X, si les lignes font HT + X, et si X est le montant d'une ligne
 * qui le dit : un taux de TVA à 0, ou le mot taxe, débours, redevance, timbre… Sans une telle ligne : null (un total HT mal lu donnerait les deux mêmes égalités). Rend { montant, designation } ou null.
 */
export function horsTotalHt({ ht, tva, ttc }, lignes) {
  if ([ht, tva, ttc].some((v) => v === null || v === undefined || v === '') || !Array.isArray(lignes) || !lignes.length) return null;
  const c = (v) => Math.round(Number(v) * 100);
  const x = c(ttc) - c(ht) - c(tva);
  const vues = lignes.filter((l) => l && l.montant_ht !== null && l.montant_ht !== undefined);
  if (!(x > 0) || vues.reduce((t, l) => t + c(l.montant_ht), 0) !== c(ht) + x) return null;
  // La TVA imprimée ne porte jamais sur X : si elle colle à un taux courant de (HT + X) et à aucun de HT seul, c'est le total HT qui est mal lu (un sous-total pris pour le total).
  const colle = (base) => [20, 10, 5.5, 2.1, 8.5].some((r) => Math.abs(c(tva) - (base * r) / 100) <= 2);
  if (c(tva) > 0 && colle(c(ht) + x) && !colle(c(ht))) return null;
  const mot = (d) => /\b(?:debours|taxes?|redevances?|contributions?|timbres?|consignes?|non soumis(?:es?)?|hors tva|sans tva)\b/.test(String(d ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
  const dites = vues.filter((l) => c(l.montant_ht) > 0 && (mot(l.designation) || (l.taux_tva !== null && l.taux_tva !== undefined && Number(l.taux_tva) === 0)));
  const seule = dites.find((l) => c(l.montant_ht) === x);
  if (!seule && dites.reduce((t, l) => t + c(l.montant_ht), 0) !== x) return null;
  return { montant: x / 100, designation: (seule ? [seule] : dites).map((l) => String(l.designation ?? '').trim()).filter(Boolean).join(' ; ').slice(0, 200) || null };
}

/**
 * Quantité × prix unitaire ne fait pas le total HT de la ligne (tolérance et remise : voir `ecartDeLigne`, corrections-logique.js, qui le met en phrase). Rend { q, p, total, remise, net } ou null.
 */
export function produitDifferent(l) {
  const sansValeur = (v) => v === null || v === undefined || v === '';
  if (!l || l.ligne_vide || sansValeur(l.quantite) || sansValeur(l.prix_unitaire_ht) || sansValeur(l.montant_ht)) return null;
  const [q, p, total] = [Number(l.quantite), Number(l.prix_unitaire_ht), Number(l.montant_ht)];
  if (![q, p, total].every(Number.isFinite)) return null;
  const remise = !sansValeur(l.remise_pct) && Number(l.remise_pct) > 0 && Number(l.remise_pct) <= 100 ? Number(l.remise_pct) : 0;
  const brut = q * p;
  const net = brut * (1 - remise / 100);
  const tolerance = Math.max(2, Math.abs(q) * 0.5); // en centimes : max(0,02 €, |quantité| × 0,005 €)
  const proche = (v) => Math.abs(Math.round(Math.abs(v) * 100) - Math.round(Math.abs(total) * 100)) <= tolerance;
  // Facture de situation : une quantité en « % » est un avancement, « 65 % × 1 000 € » font 650 €.
  const avancement = /^\s*%/.test(String(l.unite ?? '')) && (proche(brut / 100) || (remise && proche(net / 100)));
  return proche(brut) || (remise && proche(net)) || avancement ? null : { q, p, total, remise, net };
}

// ---------------------------------------------------------------- document qui n'est pas une facture (14/12/2026, A13)

/** Textes du cas « ce document ne semble pas être une facture » : une seule ligne grise, jamais une alerte rouge ou orange. L'humain a le dernier mot (accepter, refuser restent possibles). */
export const TEXTES_NON_FACTURE = Object.freeze({
  libelle: 'Document',
  phrase: 'Ce document ne semble pas être une facture (relevé, devis, bon de livraison…)',
  bulle: 'La lecture n’a trouvé ni numéro, ni montant, ni fournisseur sur ce document : ce peut être un relevé, un devis, un bon de livraison seul, un document administratif ou une publicité. Les contrôles d’une facture ne sont pas faits. Le document reste ici : refuse-le s’il n’est pas à traiter, ou complète les informations s’il s’agit bien d’une facture.',
});

const rempli = (v) => (typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined);

/** 23/12/2026 : le titre IMPRIMÉ du papier dit que ce n'est pas une facture (devis, proforma, commande client, bon) : la lecture l'a noté. Il peut porter un numéro, un total et des lignes. */
const titreDitNonFacture = (f) => Array.isArray(f?.extraction?.avertissements) && f.extraction.avertissements.includes('titre_non_facture');
/** Le ⓘ du contrôle « Document » : le titre lu, sinon le texte commun. */
export const bulleNonFacture = (f) => (titreDitNonFacture(f)
  ? `Le titre imprimé est « ${String(f.extraction.titre_document ?? '').slice(0, 120)} », pas « Facture ». Les contrôles d’une facture ne sont pas faits. Rejette ce document s’il n’est pas à payer, ou dis que c’est bien une facture.`
  : TEXTES_NON_FACTURE.bulle);

/**
 * « Ce document n'est clairement pas une facture » : la lecture est finie et sans erreur, et elle n'a trouvé NI numéro, NI montant (HT, TVA, TTC), NI fournisseur (nom, SIRET, SIREN, n° de TVA de l'UE) ;
 * aucune ligne n'est lue. Dans le doute, c'est une facture : au moindre indice (un avoir, une ligne, un chiffre corrigé à la main, des lignes illisibles) la réponse est non.
 * `lignes` : les lignes lues quand l'appelant les a (null = lecture des lignes en échec = doute) ; undefined = l'appelant ne les a pas (liste), seul `lignes_etat` joue.
 * Fonction pure, la seule définition : l'écran Examiner, la liste, la carte et l'assistant (`lire_facture_achat`) passent par `controlerFacture` ou par cette fonction.
 */
export function documentNonFacture(f, lignes) {
  if (!f || typeof f.extraction !== 'object' || f.extraction === null || f.extraction_erreur) return false;
  if (f.type_document === 'avoir') return false;
  if (titreDitNonFacture(f)) return true;
  if (f.lignes_etat === 'lues' || f.lignes_etat === 'somme_ecart') return false;
  if (lignes === null || (Array.isArray(lignes) && lignes.length > 0)) return false;
  const x = f.extraction;
  const fx = x.fournisseur && typeof x.fournisseur === 'object' ? x.fournisseur : { nom: x.fournisseur };
  const indices = [f.numero, x.numero, f.montant_ht, f.montant_tva, f.montant_ttc, x.montant_ht, x.montant_tva, x.montant_ttc, x.total_ht, x.total_tva, x.total_ttc,
    f.fournisseur, f.fournisseur_siren, fx.nom, fx.siret, fx.siren, fx.tva_ue];
  return !indices.some(rempli);
}

/** Euros d'une facture ou d'un avoir : un avoir s'affiche en négatif (−100,00 €). */
export const eurosFacture = (n, f) => euros(montantSigne(n, f));

const FUSEAU = 'Europe/Paris';

/** Date sans heure (AAAA-MM-JJ) écrite telle quelle, jamais convertie en fuseau (sinon décalage d'un jour). Un horodatage complet est converti en date de Paris. */
export const dateFr = (valeur) => {
  if (!valeur) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valeur).toLocaleDateString('fr-FR', { timeZone: FUSEAU });
};

/** Horodatage (stocké en UTC) affiché en heure de Paris : « 22/11/2026 à 14:32 ». */
export const dateHeureFr = (iso) => {
  if (!iso) return '—';
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}`;
};

/** Date du jour au format AAAA-MM-JJ, en heure de Paris (nom des fichiers exportés). */
export const dateJourFichier = (quand = new Date()) => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(quand).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
};

// ---------------------------------------------------------------- statuts et noms

export const STATUTS = Object.freeze([
  { id: 'a_valider', titre: 'À valider', couleur: 'var(--attention)' },
  { id: 'acceptee', titre: 'Comptées', couleur: 'var(--succes)' },
  { id: 'refusee', titre: 'Rejetées', couleur: 'var(--retard)' },
]);
export const LIBELLE_STATUT = Object.freeze({ a_valider: 'À valider', acceptee: 'Comptée', refusee: 'Rejetée' });

/**
 * « Plus de validation » (PR B3, 23/12/2026), interrupteur ALLUMÉ seulement : pose sur chaque facture `comptage` ({ le } : depuis quand elle compte ; `illisible` si la vue ne se lit pas)
 * et `controlesDAbord` (elle ne compte pas encore). Éteint : cette fonction n'est jamais appelée, aucune facture ne porte ces clés, et tout ce qui les lit garde la règle d'avant.
 * `rangees` : les rangées de `v_factures_comptage`, ou null (illisible).
 */
export function poserComptage(factures, rangees) {
  const le = Array.isArray(rangees) ? new Map(rangees.map((r) => [String(r.facture_id), r.comptee === true ? r.comptee_le ?? null : null])) : null;
  return factures.map((f) => ({ ...f, comptage: { le: f.statut === 'acceptee' ? le?.get(String(f.id)) ?? null : null, illisible: le === null }, controlesDAbord: f.statut === 'a_valider' }));
}
/** La date de la colonne et du filtre « Décidée le » ; allumé : « Contrôles passés le » (une facture rejetée ou qui ne compte pas encore n'en a pas). */
export const dateDecision = (f) => (f.comptage ? f.comptage.le : f.date_decision);
/** Le mot affiché pour une facture rejetée (liste des factures, 20/12/2026) ; le statut en base reste `refusee`. */
export const MOT_REJETEE = 'Rejetée';

export const SANS_FOURNISSEUR = 'Fournisseur inconnu';
export const SANS_CHANTIER = 'Chantier non affecté';

export const nomFournisseur = (f) => f.fournisseur?.trim() || SANS_FOURNISSEUR;
/**
 * Ce que les écrans AFFICHENT d'une facture : le nom court de sa fiche fournisseur, sinon le nom de la fiche, sinon le nom lu (`fiche_fournisseur` et `nom_court_fournisseur` sont posés par
 * `rattacher`). `nomFournisseur` reste le texte lu sur la facture (document, clés, contrôles, regroupements internes).
 */
export const nomFournisseurAffiche = (f) => f.nom_court_fournisseur?.trim() || f.fiche_fournisseur?.nom?.trim() || nomFournisseur(f);
/** L'infobulle des cellules : le nom lu sur la facture, seulement quand un autre nom est affiché. */
export const titreNomFournisseur = (f) => (f.fournisseur?.trim() && nomFournisseurAffiche(f) !== nomFournisseur(f) ? nomFournisseur(f) : null);
const sansEspaces = (t) => normaliser(t).replace(/\s+/g, ' ').trim();
/** Le nom lu sur la facture quand il DIFFÈRE du nom de sa fiche (casse, accents et espaces ignorés), sinon null : cadre « La facture ». */
export const nomLuDifferent = (f) => (f.fiche_fournisseur?.nom && f.fournisseur?.trim() && sansEspaces(f.fournisseur) !== sansEspaces(f.fiche_fournisseur.nom) ? f.fournisseur.trim() : null);
/** Nom du fournisseur dans le filtre « Fournisseur » (A38, 29/11/2026) : celui de sa FICHE (deux orthographes d'un même fournisseur = une seule ligne), le même que dans la liste ; sans fiche, le nom lu. */
export const nomFiltreFournisseur = (f) => nomFournisseurAffiche(f);
/** Le nom cité par les confirmations : celui qui est affiché, ou '' quand il n'y en a aucun. */
export const nomAConfirmer = (f) => (nomFournisseurAffiche(f) === SANS_FOURNISSEUR ? '' : nomFournisseurAffiche(f));
export const nomChantier = (f) => f.chantiers?.nom?.trim() || SANS_CHANTIER;

// ---------------------------------------------------------------- montants (en centimes : jamais d'addition de nombres à virgule)

/** Euros → centimes entiers (null ou valeur non finie = 0). */
export const enCentimes = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) : 0);

/** Montant TTC en centimes AVEC son signe : les montants de la base sont toujours positifs, un avoir se déduit (le signe vient du seul type du document). */
export const centimesSignes = (f) => (f.type_document === 'avoir' ? -Math.abs(enCentimes(f.montant_ttc)) : enCentimes(f.montant_ttc));

/** Totaux d'une colonne ou d'une liste : les avoirs sont SOUSTRAITS. */
export function totaux(factures) {
  return { nombre: factures.length, centimes: factures.reduce((s, f) => s + centimesSignes(f), 0) };
}
/** Centimes → « 1 541,40 € » (même format que `euros`). */
export const eurosDeCentimes = (c) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * A64 (règle de la PR 541 pour les têtes de colonnes) : les factures de test ne comptent pas dans la 1re ligne ; elles ont leur propre 2e ligne, seulement s'il y en a.
 * Renvoie { principal: totaux sans les tests, tests: totaux des tests ou null }.
 */
export function totauxAvecTests(factures) {
  const tests = factures.filter(estTest);
  return { principal: totaux(factures.filter((f) => !estTest(f))), tests: tests.length ? totaux(tests) : null };
}
/** 2e ligne d'une tête de colonne : { nombre: « 2 factures », montant: « 100,00 € » ou null à 0 € } ; l'écran met l'étiquette [TEST] entre les deux. */
export function texteTeteTests(t) {
  return { nombre: `${t.nombre} facture${t.nombre > 1 ? 's' : ''}`, montant: t.centimes ? eurosDeCentimes(t.centimes) : null };
}

/** Sous le nom d'une colonne : « 3 factures · 1 541,40 € » (le montant est omis à 0 €). */
export function texteTete(t) {
  const nb = `${t.nombre} facture${t.nombre > 1 ? 's' : ''}`;
  return t.centimes ? `${nb} · ${eurosDeCentimes(t.centimes)}` : nb;
}

// ---------------------------------------------------------------- filtres

// Vue table (A39, règles validées le 29/11/2026) : chaque colonne se filtre selon son type, dans la fenêtre « Filtres », un groupe par colonne, dans l'ordre des colonnes :
// Fournisseur et Nom du chantier (valeurs), N° (contient), Date (du … au …), Montant TTC (de … à …), Statut (valeurs), Décidée le (du … au …), Contrôles (Tous / Oui / Non).
export const CRITERES_VIDES = Object.freeze({
  recherche: '', fournisseurs: [], chantiers: [], du: '', au: '',
  numero: '', montantDe: '', montantA: '', statuts: [], decideeDu: '', decideeAu: '', controles: '',
  // Liste des factures (20/12/2026) : filtre des colonnes d’avancement ('' = tout, a_faire, fini, sans) et « acceptée malgré une alerte » ('' = tout, oui, non).
  avBl: '', avChantiers: '', avCategories: '', malgreAlerte: '',
  avEtape: '', // la colonne « Chantier » (25/12/2026) ; avChantiers et avCategories ne sont plus proposés mais restent valides (adresses, vues enregistrées, tableau de bord, rapport)
  tests: '', // A64 : filtre « Tests » (vide ou « inclure » = Tout ; « exclure » = Sans les tests ; « seulement » = Seulement les tests)
});
/** A64 : le filtre « Tests » est-il posé ? (« Tout » ne compte pas.) */
export const filtreTestsPose = (c) => c?.tests === 'exclure' || c?.tests === 'seulement';
/** Le groupe « Tests » : la vue des tests est lue ET il y a une facture de test, ou un choix est déjà posé (il doit rester retirable). */
export const proposerFiltreTests = (testsLus, factures, c) => testsLus && (filtreTestsPose(c) || (factures || []).some((f) => f.test === true));

const plein = (v) => typeof v === 'string' && v.trim() !== '';

/** Nombre de filtres actifs de la fenêtre « Filtres » (la recherche a son propre champ, elle ne compte pas). Un critère absent (ancienne forme) compte pour rien. */
export const nombreFiltres = (c) => (c.fournisseurs?.length ?? 0) + (c.chantiers?.length ?? 0) + (c.statuts?.length ?? 0)
  + [c.du, c.au, c.numero, c.decideeDu, c.decideeAu, c.controles, c.avBl, c.avEtape, c.avChantiers, c.avCategories, c.malgreAlerte].filter(plein).length
  + [c.montantDe, c.montantA].filter((v) => centimesSaisis(v) !== null).length
  + (filtreTestsPose(c) ? 1 : 0);
export const criteresActifs = (c) => nombreFiltres(c) > 0 || normaliser(c.recherche) !== '';

/** Montant saisi dans le filtre (« 100 », « 100,50 », « 1 000 ») → centimes, ou null s'il ne se lit pas. */
export function centimesSaisis(texte) {
  if (!plein(texte)) return null;
  const n = Number(String(texte).replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Jour (AAAA-MM-JJ) d'un horodatage, en heure de Paris : sert au filtre « Décidée le ». */
export const jourParis = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dateJourFichier(d);
};

/** Vrai quand la facture a au moins un point à vérifier d'après sa pastille des contrôles (rouge ou orange). « Non » garde donc aussi les pastilles grises
 * (contrôles non faits ou indisponibles) : son texte dit « aucun point signalé », jamais « rien à vérifier » (relecture Fable du 29/11/2026). */
export const aUnPointAVerifier = (p) => p?.niveau === 'danger';

/** Recherche : chaque mot saisi doit se trouver dans le fournisseur, le numéro ou le chantier (sans casse ni accents, sans exiger l'ordre). */
export function correspondRecherche(f, recherche) {
  return correspondSaisie(recherche, [f.fournisseur, f.fiche_fournisseur?.nom, f.nom_court_fournisseur, exact(f.numero), f.chantiers?.nom]);
}

/**
 * Les colonnes d'avancement de la liste : identifiant de colonne (tri, en-tête), clé du filtre, colonne de `f.avancement`, libellé (les mots des étapes de la fiche).
 * `libelleListe` : le nom dans les listes (fenêtre « Colonnes »), « (avancement) » la distingue de la colonne « Nom du chantier » ; `remplace` : l'ancienne colonne enregistrée.
 */
export const COLONNES_AVANCEMENT_FILTRE = Object.freeze([
  { id: 'avbl', cle: 'avBl', colonne: 'bl', libelle: 'BL' },
  { id: 'avetape', cle: 'avEtape', colonne: 'etape', libelle: 'Chantier', libelleListe: 'Chantier (avancement)', remplace: 'avchantiers' },
]);
/** Les anciennes colonnes « Chantiers » et « Catégories » : plus affichées ni proposées, mais leurs filtres et tris restent compris, avec leur règle. */
export const ANCIENS_FILTRES_AVANCEMENT = Object.freeze([
  { id: 'avchantiers', cle: 'avChantiers', colonne: 'chantiers', libelle: 'Chantiers' },
  { id: 'avcategories', cle: 'avCategories', colonne: 'categories', libelle: 'Catégories' },
]);
const TOUS_FILTRES_AVANCEMENT = [...COLONNES_AVANCEMENT_FILTRE, ...ANCIENS_FILTRES_AVANCEMENT];
const MOTS_FILTRE_AVANCEMENT = { a_faire: 'sous 100 %', fini: '100 %', sans: 'sans nombre' };

/** `contexte.pastilles` : pastille des contrôles de chaque facture (filtre « Contrôles ») ; sans elle, aucune facture n'a de point à vérifier. */
export function filtrer(factures, c, contexte = {}) {
  const de = centimesSaisis(c.montantDe);
  const a = centimesSaisis(c.montantA);
  return factures.filter((f) => {
    if (!correspondRecherche(f, c.recherche)) return false;
    if (c.fournisseurs?.length && !c.fournisseurs.includes(nomFiltreFournisseur(f))) return false;
    if (plein(c.numero) && !normaliser(f.numero ?? '').includes(normaliser(c.numero))) return false;
    if (c.du || c.au) {
      const d = f.date_facture; // AAAA-MM-JJ : la comparaison de textes suffit. Une facture sans date ne passe pas une période.
      if (!d || (c.du && d < c.du) || (c.au && d > c.au)) return false;
    }
    if (c.chantiers?.length && !c.chantiers.includes(nomChantier(f))) return false;
    if (de !== null || a !== null) {
      if (f.montant_ttc === null || f.montant_ttc === undefined) return false; // sans montant, la facture ne passe pas un filtre de montant
      const m = centimesSignes(f); // un avoir compte en négatif, comme dans la colonne
      if ((de !== null && m < de) || (a !== null && m > a)) return false;
    }
    if (c.statuts?.length && !c.statuts.includes(f.statut)) return false;
    if (plein(c.decideeDu) || plein(c.decideeAu)) {
      const j = jourParis(dateDecision(f));
      if (!j || (plein(c.decideeDu) && j < c.decideeDu) || (plein(c.decideeAu) && j > c.decideeAu)) return false;
    }
    if (c.controles === 'oui' || c.controles === 'non') {
      const point = aUnPointAVerifier(contexte.pastilles?.[f.id]);
      if (point !== (c.controles === 'oui')) return false;
    } else if (c.controles === 'acquitte' && !(contexte.pastilles?.[f.id]?.acquittes > 0)) return false;
    if (filtreTestsPose(c) && !testsCorrespond(c.tests, f)) return false;
    for (const col of TOUS_FILTRES_AVANCEMENT) if (plein(c[col.cle]) && !avancementCorrespond(f, col.colonne, c[col.cle])) return false;
    if ((c.malgreAlerte === 'oui' || c.malgreAlerte === 'non') && (f.statut === 'acceptee' && f.acceptee_malgre_alerte === true) !== (c.malgreAlerte === 'oui')) return false;
    return true;
  });
}

/** Les choix du filtre « Contrôles » (Acquitter 2, dessin page 15) : les valeurs « oui » et « non » d'avant (adresses et vues enregistrées), et « acquitte ». */
export const CHOIX_FILTRE_CONTROLES = Object.freeze([['', 'Tous'], ['oui', 'Un point à vérifier'], ['non', 'Aucun point'], ['acquitte', 'Avec un point acquitté']]);

/** Colonne du tableau → vrai quand un filtre est posé sur elle (l'entonnoir de l'en-tête est alors en couleur). */
export function colonneFiltree(c, colonne) {
  switch (colonne) {
    case 'fournisseur': return (c.fournisseurs?.length ?? 0) > 0;
    case 'numero': return plein(c.numero);
    case 'date': return plein(c.du) || plein(c.au);
    case 'chantier': return (c.chantiers?.length ?? 0) > 0;
    case 'montant': return centimesSaisis(c.montantDe) !== null || centimesSaisis(c.montantA) !== null;
    case 'statut': return (c.statuts?.length ?? 0) > 0;
    case 'decision': return plein(c.decideeDu) || plein(c.decideeAu);
    case 'controles': return ['oui', 'non', 'acquitte'].includes(c.controles);
    case 'avbl': case 'avetape': case 'avchantiers': case 'avcategories': return plein(c[TOUS_FILTRES_AVANCEMENT.find((x) => x.id === colonne).cle]);
    default: return false;
  }
}

/** Valeurs proposées dans la fenêtre « Filtres » : celles qui existent vraiment, triées sans accents. */
export function valeursDeFiltre(factures) {
  const tri = (a, b) => normaliser(a).localeCompare(normaliser(b), 'fr');
  return {
    fournisseurs: [...new Set(factures.map(nomFiltreFournisseur))].sort(tri),
    chantiers: [...new Set(factures.map(nomChantier))].sort(tri),
  };
}

const eurosSaisis = (texte) => eurosDeCentimes(centimesSaisis(texte));

/** Les mots des pastilles, interrupteur éteint. Allumé, la liste donne ceux de achatscommun/mots-sans-validation.js (ce fichier-ci reste sans import de ce côté : il est copié à plat côté serveur). */
const MOTS_FILTRES = Object.freeze({ etat: 'Statut', motEtat: (v) => LIBELLE_STATUT[v] ?? v, decidee: 'Décidée', malgreAlerte: 'Comptée malgré une alerte', sansMalgreAlerte: 'Comptée sans alerte' });

/** Pastilles des filtres actifs, sous la barre (la recherche n'en a pas : elle est visible dans son champ). Dans l'ordre des colonnes. */
export function pastillesFiltres(c, formaterDate, mots = MOTS_FILTRES) {
  return [
    ...(c.fournisseurs ?? []).map((v) => ({ cle: 'fournisseur', valeur: v, libelle: `Fournisseur : ${v}` })),
    ...(plein(c.numero) ? [{ cle: 'numero', valeur: c.numero, libelle: `N° contient « ${c.numero.trim()} »` }] : []),
    ...(c.du ? [{ cle: 'du', valeur: c.du, libelle: `Depuis le ${formaterDate(c.du)}` }] : []),
    ...(c.au ? [{ cle: 'au', valeur: c.au, libelle: `Jusqu’au ${formaterDate(c.au)}` }] : []),
    ...(c.chantiers ?? []).map((v) => ({ cle: 'chantier', valeur: v, libelle: `Nom du chantier : ${v}` })),
    ...(centimesSaisis(c.montantDe) !== null ? [{ cle: 'montantDe', valeur: c.montantDe, libelle: `Montant à partir de ${eurosSaisis(c.montantDe)}` }] : []),
    ...(centimesSaisis(c.montantA) !== null ? [{ cle: 'montantA', valeur: c.montantA, libelle: `Montant jusqu’à ${eurosSaisis(c.montantA)}` }] : []),
    ...(c.statuts ?? []).map((v) => ({ cle: 'statut', valeur: v, libelle: `${mots.etat} : ${mots.motEtat(v)}` })),
    ...(plein(c.decideeDu) ? [{ cle: 'decideeDu', valeur: c.decideeDu, libelle: `${mots.decidee} depuis le ${formaterDate(c.decideeDu)}` }] : []),
    ...(plein(c.decideeAu) ? [{ cle: 'decideeAu', valeur: c.decideeAu, libelle: `${mots.decidee} jusqu’au ${formaterDate(c.decideeAu)}` }] : []),
    ...(c.controles === 'oui' ? [{ cle: 'controles', valeur: 'oui', libelle: 'Contrôles : un point à vérifier' }] : []),
    ...(c.controles === 'non' ? [{ cle: 'controles', valeur: 'non', libelle: 'Contrôles : aucun point signalé' }] : []),
    ...(c.controles === 'acquitte' ? [{ cle: 'controles', valeur: 'acquitte', libelle: 'Contrôles : avec un point acquitté' }] : []),
    ...TOUS_FILTRES_AVANCEMENT.filter((x) => MOTS_FILTRE_AVANCEMENT[c[x.cle]]).map((x) => ({ cle: x.cle, valeur: c[x.cle], libelle: `${x.libelle} : ${MOTS_FILTRE_AVANCEMENT[c[x.cle]]}` })),
    ...(c.malgreAlerte === 'oui' ? [{ cle: 'malgreAlerte', valeur: 'oui', libelle: mots.malgreAlerte }] : []),
    ...(c.malgreAlerte === 'non' ? [{ cle: 'malgreAlerte', valeur: 'non', libelle: mots.sansMalgreAlerte }] : []),
    ...(filtreTestsPose(c) ? [{ cle: 'tests', valeur: c.tests, libelle: `Tests : ${libelleFiltreTests(c.tests)}` }] : []),
  ];
}
export function retirerCritere(c, p) {
  switch (p.cle) {
    case 'fournisseur': return { ...c, fournisseurs: c.fournisseurs.filter((v) => v !== p.valeur) };
    case 'chantier': return { ...c, chantiers: c.chantiers.filter((v) => v !== p.valeur) };
    case 'statut': return { ...c, statuts: (c.statuts ?? []).filter((v) => v !== p.valeur) };
    case 'du': case 'au': case 'numero': case 'montantDe': case 'montantA': case 'decideeDu': case 'decideeAu': case 'controles': case 'tests':
    case 'avBl': case 'avEtape': case 'avChantiers': case 'avCategories': case 'malgreAlerte': return { ...c, [p.cle]: '' };
    default: return c;
  }
}

// ---------------------------------------------------------------- tri

/** `sens` : sens pris quand on choisit le critère (Montant et dates : le plus grand / le plus récent d'abord). `menu: false` : critère de colonne seulement. */
export const CRITERES_TRI = Object.freeze([
  { id: 'date', libelle: 'Date de la facture', sens: 'desc' },
  { id: 'fournisseur', libelle: 'Fournisseur', sens: 'asc' },
  { id: 'montant', libelle: 'Montant', sens: 'desc' },
  { id: 'numero', libelle: 'Numéro', sens: 'asc' },
  { id: 'chantier', libelle: 'Nom du chantier', sens: 'asc', menu: false },
  { id: 'statut', libelle: 'Statut', sens: 'asc', menu: false },
  { id: 'avbl', libelle: 'BL', sens: 'asc', menu: false },
  { id: 'avetape', libelle: 'Chantier (avancement)', sens: 'asc', menu: false },
  { id: 'avchantiers', libelle: 'Chantiers (avancement)', sens: 'asc', menu: false },
  { id: 'avcategories', libelle: 'Catégories (avancement)', sens: 'asc', menu: false },
  { id: 'decision', libelle: 'Décidée le', sens: 'desc', menu: false },
  { id: 'controles', libelle: 'Contrôles', sens: 'asc', menu: false },
]);
export const TRI_DEFAUT = Object.freeze({ critere: 'date', sens: 'desc' });
const ORDRE_STATUT = { a_valider: 0, acceptee: 1, refusee: 2 };

/** Rang de la pastille des contrôles pour le tri (croissant = les anomalies d'abord) : anomalie, à vérifier, agence à valider (à faire), rien de spécial, tout va bien. */
const rangControles = (p) => (!p ? null : p.niveau === 'danger' ? (p.rouge ? 0 : 1) : p.agenceAValider ? 1.5 : p.niveau === 'ok' ? 3 : 2);

/** Valeur de tri d'un critère : texte (sans accents), nombre ou null (valeur absente, toujours rangée en dernier quel que soit le sens). */
function cleDeTri(f, critere, contexte) {
  switch (critere) {
    case 'fournisseur': return nomFournisseurAffiche(f) === SANS_FOURNISSEUR ? null : normaliser(nomFournisseurAffiche(f));
    case 'numero': return f.numero?.trim() ? normaliser(f.numero) : null;
    case 'chantier': return f.chantiers?.nom?.trim() ? normaliser(f.chantiers.nom) : null;
    case 'date': return f.date_facture;
    case 'decision': return dateDecision(f);
    case 'montant': return f.montant_ttc === null || f.montant_ttc === undefined ? null : centimesSignes(f);
    case 'statut': return ORDRE_STATUT[f.statut];
    case 'avbl': return nombreAvancement(f, 'bl');
    case 'avetape': return nombreAvancement(f, 'etape');
    case 'avchantiers': return nombreAvancement(f, 'chantiers');
    case 'avcategories': return nombreAvancement(f, 'categories');
    case 'controles': return rangControles(contexte.pastilles?.[f.id]);
    default: return null;
  }
}

/** Tri stable : à clé égale, l'ordre d'arrivée est gardé. Ne modifie pas la liste reçue. `contexte.pastilles` : pour trier la colonne « Contrôles ». */
export function trier(factures, tri, contexte = {}) {
  const signe = tri.sens === 'asc' ? 1 : -1;
  return factures
    .map((f, i) => ({ f, i, k: cleDeTri(f, tri.critere, contexte) }))
    .sort((a, b) => {
      if ((a.k === null || a.k === undefined) && (b.k === null || b.k === undefined)) return a.i - b.i;
      if (a.k === null || a.k === undefined) return 1;
      if (b.k === null || b.k === undefined) return -1;
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k).localeCompare(String(b.k), 'fr', { numeric: true });
      return c !== 0 ? c * signe : a.i - b.i;
    })
    .map((x) => x.f);
}

/** Clic sur un en-tête de colonne : même critère = on inverse le sens ; autre critère = son sens d'origine. */
export function triApresClicColonne(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere, sens: CRITERES_TRI.find((c) => c.id === critere)?.sens ?? 'asc' };
}

/** Relit un tri mémorisé « critere:sens » ; tout ce qui est inconnu ou abîmé redonne le tri par défaut. */
export function lireTri(texte) {
  const [critere, sens] = (texte ?? '').split(':');
  if (CRITERES_TRI.some((c) => c.id === critere) && (sens === 'asc' || sens === 'desc')) return { critere, sens };
  return { ...TRI_DEFAUT };
}
export const texteTri = (t) => `${t.critere}:${t.sens}`;

// ---------------------------------------------------------------- regroupement par statut (Kanban)

export function regrouper(factures) {
  const g = { a_valider: [], acceptee: [], refusee: [] };
  for (const f of factures) if (g[f.statut]) g[f.statut].push(f);
  return g;
}

// ---------------------------------------------------------------- pastilles de carte

/**
 * Repères visibles sur la carte, sans refaire les contrôles de l'écran Examiner (ils demandent le texte extrait et l'historique du fournisseur).
 * `documentAcquitte` (Acquitter 2) : une personne a dit « C'est bien une facture » : plus de repère « Pas une facture ? ».
 * À valider : lecture impossible, informations manquantes, totaux qui ne tombent pas juste (en centimes). Acceptée : « malgré alerte ».
 */
export function pastillesCarte(f, { documentAcquitte = false } = {}) {
  const p = [];
  if (f.statut === 'acceptee' && f.acceptee_malgre_alerte) p.push({ libelle: 'Comptée malgré alerte', ton: 'attention' });
  if (f.statut === 'a_valider') {
    if (lecturePasFinie(f)) { /* « Lecture en cours » / « Pas lue » : badge posé par l'écran (avec son ⓘ) */ }
    else if (f.extraction_erreur) p.push({ libelle: 'Lecture impossible', ton: 'retard' });
    else if (!documentAcquitte && documentNonFacture(f)) p.push({ libelle: 'Pas une facture ?', ton: 'neutre' }); // un seul repère gris, jamais « Informations manquantes » (même contrôle que l'Examiner)
    else {
      if (!f.fournisseur?.trim() || f.montant_ttc === null || f.montant_ttc === undefined) p.push({ libelle: 'Informations manquantes', ton: 'attention' });
      if (f.montant_ht !== null && f.montant_tva !== null && f.montant_ttc !== null && enCentimes(f.montant_ht) + enCentimes(f.montant_tva) + enCentimes(f.extraction?.hors_total_ht?.montant ?? 0) !== enCentimes(f.montant_ttc)) p.push({ libelle: 'Totaux à vérifier', ton: 'retard' });
    }
  }
  return p;
}

// 18/12/2026 : l'archivage d'une facture n'existe plus (ni bouton, ni vue « Archives », ni filtre) ; les colonnes archivee_le et archivee_par restent en base, vides, et plus rien ne les lit.

export const DUREE_ANNULATION = 8000;
export const DUREE_MESSAGE = 4000;
export const MESSAGE_ERREUR_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';
export const MESSAGE_REMIS = 'Remis en place';

/** Message d'état de la liste quand elle est incomplète ou que les analyses n'ont pas pu être lues (dit à l'écran, jamais en silence). */
export const MESSAGE_LISTE_INCOMPLETE = 'Liste incomplète : les totaux et la recherche ne portent pas sur toutes les factures.';
export const MESSAGE_PEUT_ETRE_ANCIENNE = 'La liste n’a pas pu être relue : elle n’est peut-être pas à jour. Recharge la page pour la rafraîchir.';
export const MESSAGE_ANALYSES_NON_LUES = 'Les contrôles automatiques n’ont pas pu être lus : ouvre chaque facture pour les voir.';

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : tables et colonnes lues par la page d'une facture
// À UN seul endroit, dans ce fichier PUR déjà chargé au démarrage (aucun fichier de plus) : lues par l'écran (donnees.js et donnees-examiner.js les réexportent telles
// quelles) ET par le serveur (lectures-page.js, plan de lectures de l'action `page_facture`, copié par
// scripts/preparer-fonctions.js). Changer une colonne ici la change pour l'écran et pour le serveur en même temps : jamais de copie à la main.
// ——— venues de donnees.js (liste des factures, IBAN reconnus)
export const TABLE_FACTURES = 'factures';
export const TABLE_CHANTIERS = 'chantiers';
export const TABLE_AGENCES = 'etablissements_fournisseur';
export const TABLE_LIGNES = 'lignes_facture';
/** « Même contenu » (13/12/2026) : ce qu'il faut lire des lignes des factures à comparer (référence, quantité, montant), jamais celles de tout l'historique. */
export const COLONNES_LIGNES_CONTENU = ['facture_id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'montant_ht', 'prix_unitaire_ht'];
/** Nombre d'identifiants de factures par requête pour compter les lignes (l'adresse de la requête reste courte). */
export const PAQUET_LIGNES = 80;
export const VUE_IBANS_RECONNUS = 'v_ibans_reconnus';
export const COLONNES_VUE_RECONNUS = ['id', 'fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'cree_le', 'cree_par', 'par_ou'];
/** Acquitter 2 (migration 142) : les points des contrôles acquittés EN VIGUEUR (un au plus par facture et par contrôle). Lue par la fiche et par la liste, jamais écrite d'ici. */
export const VUE_POINTS_ACQUITTES = 'v_factures_points_acquittes';
export const COLONNES_POINTS_ACQUITTES = ['id', 'facture_id', 'controle', 'etat_constate', 'constat', 'autre_facture_id', 'raison', 'cree_le', 'cree_par', 'par_ou'];
/** 179 : les bons liés dont le BL est aussi sur une autre facture (contrôle « Bons de livraison »). */
/** 121 : les factures saisies à la main et leur `a_reclamer` (encore sans PDF) : LA seule définition d'une « saisie sans PDF » (A4). */
export const VUE_A_RECLAMER = 'v_factures_a_reclamer';

/** 206 : la trace des pièces supprimées (vue, colonnes, tri) : lues par l'écran et par le plan de lectures de la page d'une facture. */
export const VUE_SUPPRIMES = 'v_achats_supprimes';
export const COLONNES_SUPPRIMES = Object.freeze(['objet_type', 'objet_id', 'supprime_le', 'supprime_par', 'raison', 'fournisseur', 'numero', 'date_piece', 'montant_ttc', 'nom_fichier', 'type_document']);
export const TRI_SUPPRIMES = Object.freeze([Object.freeze({ col: 'supprime_le', asc: false }), 'objet_id']);
/** 121 : les couples « Non, ce sont deux factures ». */
export const TABLE_MEME_REFUS = 'factures_meme_refus';
export const VUE_BONS_DEJA = 'v_bons_deja_factures';
export const COLONNES_BONS_DEJA = ['facture_id', 'bon_numero', 'bl_recu_id', 'autre_facture_id', 'autre_facture_numero'];
/** Les factures d'origine des IBAN reconnus : lues par paquets de ce nombre d'identifiants. */
export const PAQUET_ORIGINES_IBAN = 100;
export const COLONNES_ORIGINES_IBAN = ['id', 'statut'];

// ——— venues de donnees-examiner.js (page d'une facture)
export const COLONNES_FACTURE_EXAMINER = ['id', 'chantier_id', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'statut', 'motif_refus', 'date_decision', 'decide_par',
  'fichier_path', 'created_at', 'extraction', 'extraction_erreur', 'alertes_a_la_decision', 'acceptee_malgre_alerte', 'motif_acceptation', 'fournisseur_siren', 'numero_normalise',
  'iban_normalise', 'etablissement_id', 'type_document', 'lignes_etat', 'lignes_somme_ht'];
export const COLONNES_LIEES = ['id', 'statut', 'numero', 'numero_normalise', 'montant_ttc', 'montant_ht', 'type_document', 'date_facture', 'fournisseur', 'fournisseur_siren', 'iban_normalise', 'etablissement_id', 'date_decision'];
export const COLONNES_CHANTIERS_EXAMINER = ['id', 'nom', 'client', 'adresse', 'statut', 'code', 'archive'];
/** Le nom du chantier d'une facture (jointure refaite par l'écran). */
export const COLONNES_CHANTIER_NOM = ['id', 'nom'];
export const COLONNES_AGENCES_EXAMINER = ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'];
/** Le libellé d'une agence, partout le même : « Fournisseur · Agence · Ville ». */
export const libelleAgence = (a) => {
  const nom = a.fournisseur?.nom ?? 'Fournisseur inconnu';
  // A49 : une agence créée sans SIRET porte sa ville pour nom ; la ville ne s'écrit alors qu'une fois.
  const lieu = [a.nom_agence, a.ville].filter((x, i, t) => x && (i === 0 || String(x).toLowerCase() !== String(t[0] ?? '').toLowerCase())).join(' · ');
  return lieu ? `${nom} · ${lieu}` : nom;
};
export const TABLE_FOURNISSEURS = 'fournisseurs';
export const COLONNES_FOURNISSEURS = ['id', 'siren', 'nom', 'statut'];
export const TABLE_LIGNES_FACTURE = 'lignes_facture';
// Négociation des hausses, partie 2 (02/12/2026) : `id` = l'identifiant de la ligne, pour retrouver celles qui dépassent le prix de référence (prix en rouge).
export const COLONNES_LIGNE = ['id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva'];
// PR 12c-2 (19/12/2026) : les REPÈRES de la facture (migration 127) : où chaque ligne lue, chaque numéro de BL et la ligne du chantier sont écrits sur le PDF (page, cadre en fractions de la page).
// Lus AVEC la page (une lecture de plus au plan de lectures, jamais au clic) ; seulement les repères actifs ; `x`, `y`, `largeur`, `hauteur` reviennent en texte (numeric) : l'écran les convertit.
export const TABLE_REPERES = 'factures_reperes';
export const COLONNES_REPERES = ['ligne_id', 'nature', 'page', 'x', 'y', 'largeur', 'hauteur'];
export const TRI_REPERES = ['ligne_id', 'nature'];
export const VUE_REPRISE = 'v_reprise_reouverture';
export const COLONNES_REPRISE = ['facture_id', 'chantier_id', 'etablissement_id'];
// LF-a / LF-d : l'étiquette « Article » des lignes (natures, rapprochements, noms des articles internes, raison des lignes non reliées).
export const COLONNES_LIGNES_ARTICLES = ['id', 'article_fournisseur_id'];
export const VUE_ARTICLES_NATURE = 'v_articles_nature';
export const COLONNES_ARTICLES_NATURE = ['article_fournisseur_id', 'nature', 'origine', 'raison'];
export const TABLE_RAPPROCHEMENTS = 'rapprochements_articles';
export const COLONNES_RAPPROCHEMENTS = ['article_fournisseur_id', 'article_reference_id'];
export const TABLE_ARTICLES_REFERENCE = 'articles_reference';
export const COLONNES_ARTICLES_REFERENCE = ['id', 'nom'];
export const VUE_LIENS_ARTICLES = 'v_factures_liens_articles';
export const COLONNES_LIENS_ARTICLES = ['facture_id', 'lignes', 'lignes_reliees', 'lignes_non_reliees', 'raison'];
// Spec 10, PR 10d (C8, C9) : l'état calculé de la facture ouverte (vue `factures_etat_ia`, 104 et 109 : le mot est tiré par etatAffiche de etat-ia.js) et son rejet
// (vue `factures_rejets`, 113 : motif, phrase, original d'un doublon, date et auteur ; `original_de` : les factures rejetées comme doublon de celle-ci).
export const VUE_ETAT_IA = 'factures_etat_ia';
export const COLONNES_ETAT_IA = ['facture_id', 'statut', 'cases_attendues', 'cases_decidees', 'marquee_traitee'];
export const VUE_REJETS = 'factures_rejets';
export const COLONNES_REJET = ['facture_id', 'motif_type', 'motif_refus', 'original_id', 'original_numero', 'rejetee_le', 'rejetee_par'];
// A4 « fiche sans Rouvrir » (22/12/2026) : la vue du comptage (145) : la facture compte-t-elle dans les prix et les budgets, et depuis quand (`comptee_le` : la première décision « accepter »).
export const VUE_COMPTAGE = 'v_factures_comptage';
export const COLONNES_COMPTAGE = ['facture_id', 'comptee', 'comptee_le'];
// 175 (liste de choix unique, 23/12/2026) : qui a posé l'agence ACTUELLE de la facture, et quand (« validée par toi » sous la case « Agence »).
export const VUE_AGENCE_POSEE = 'v_agences_posees';
export const COLONNES_AGENCE_POSEE = ['facture_id', 'etablissement_id', 'pose_par', 'pose_le'];
// 177 (23/12/2026) : le texte lu qui désigne l'agence (le dépôt imprimé, sinon le SIRET) et l'agence que la mémoire propose.
export const VUE_AGENCE_LUE = 'v_agences_lues_factures';
export const COLONNES_AGENCE_LUE = ['facture_id', 'texte_lu', 'agence_proposee_id', 'raison'];
