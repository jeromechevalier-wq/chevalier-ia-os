// Module Achats « Tableau de bord 2 », écran « Négociations » (négociation des hausses, partie 1, 01/12/2026, dessins v3b validés par Jérôme) : LOGIQUE PURE de l'écran.
// Aucun réseau, aucun écran : testée par node (tests/tableauachats-negociations.test.js). Les chiffres viennent de la base (v_negociations, migration 048) ; ici on ne fait
// que filtrer, trier, mettre en mots, arrondir (comme Prix et hausses : arrondiSurcout) et fabriquer le fichier d'export.
// Règles de Jérôme : un seul tableau, les lignes fermées restent avec leur état (filtre État réglé au départ sur « en cours », pas de bouton Archives) ; tri de départ « En jeu
// au dernier prix », du plus gros au plus petit, une ligne sans montant va en bas et dit pourquoi ; trois lignes au plus par cellule de texte (on n'enlève jamais le texte :
// l'export et la base gardent tout) ; les fournisseurs sont des lettres A, B, C… (légende) ; une donnée manquante est dite, jamais une case vide ni une ligne cachée.
import { formater, nombre } from '../achatscommun/formats-prix.js';
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { eurosCalcul, moisLibelle } from '../achatscommun/calcul-surcout.js';
import { ETATS_ECRAN, ETATS_ECRAN_EN_COURS, ETATS_NEGOCIATION, LIBELLES_ETAT, TEXTES_MANQUANTS, raisonEnJeu } from '../achatscommun/negociations.js';
import { enContestation, pastilleTableau, sousPastilleTableau, textePrixObtenuContestation, numeroFacture, TEXTES_CONTESTATION } from '../achatscommun/contestations.js';
import { jjmm, parQui } from './hausses-logique.js';

export const TITRE = 'Négociations';
export const EXPLICATION = 'Toutes tes négociations de prix et tes contestations de factures : à faire, obtenues, refusées ou terminées. Une négociation naît du bouton « Prévoir une négociation » de Prix et hausses ; une contestation, du bouton « Contester » d’une facture plus chère que le prix négocié.';
export const ROUTE_NEGOCIATIONS = 'tableauachats/negociations';
export const ROUTE_HAUSSES = 'tableauachats/tableau/hausses';
export const TYPE_NEGOCIATION = 'negociation';
export const TYPE_CONTESTATION = 'contestation';
/** Les deux types de ligne du tableau (partie 2, 02/12/2026) : une négociation (v_negociations) ou une contestation (v_contestations). */
export const TYPES = Object.freeze([Object.freeze({ id: TYPE_NEGOCIATION, libelle: 'Négociation' }), Object.freeze({ id: TYPE_CONTESTATION, libelle: 'Contestation' })]);
export const libelleType = (l) => TYPES.find((t) => t.id === l?.type)?.libelle ?? TYPES[0].libelle;
export const estContestation = (l) => l?.type === TYPE_CONTESTATION;
/** Le texte des lignes de plus de 3 lignes (affichage seulement : le texte entier reste dans la base et l'export). */
export const LIGNES_AFFICHEES = 3;

/** Les textes de l'écran (cas vides, erreur, chargement). */
export const TEXTES = Object.freeze({
  chargement: 'Lecture des négociations…',
  vide: 'Aucune négociation pour l’instant.',
  videAide: `Pour en commencer une : menu « Hausses de prix », puis sur la carte d’un article en hausse, clique « Prévoir une négociation ». ${TEXTES_CONTESTATION.naissance}`,
  contestationsIllisibles: TEXTES_CONTESTATION.contestationsIllisibles,
  noterContestation: TEXTES_CONTESTATION.noterResultat,
  videBouton: 'Ouvrir les hausses de prix',
  rienEnCours: 'Aucune négociation en cours.',
  rechercheVide: 'Aucune négociation ne correspond à ta recherche.',
  erreur: 'Impossible de lire les négociations.',
  erreurAide: 'Vérifie ta connexion, puis réessaie.',
  lettresIllisibles: 'Les dépenses des fournisseurs n’ont pas pu être lues : les lettres sont rangées par ordre alphabétique, pas par dépense.',
  rienAExporter: 'Rien à exporter',
  voirTout: 'voir tout',
  reduire: 'réduire',
  noter: 'Noter le résultat de la négociation',
});

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Une ligne brute de v_negociations rendue sûre : les nombres sont des nombres (ou null), les textes des textes (ou null). */
export function enNegociation(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    type: TYPE_NEGOCIATION, cle: texte(x.decision_id),
    decision_id: texte(x.decision_id), article_fournisseur_id: texte(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur) ?? '',
    designation: texte(x.designation), reference_fournisseur: texte(x.reference_fournisseur), unite_prix: texte(x.unite_prix),
    decide_par: texte(x.decide_par), decide_le: texte(x.decide_le), decision_archivee_le: texte(x.decision_archivee_le),
    resultat_id: texte(x.resultat_id), resultat: texte(x.resultat), prix_obtenu: nombre(x.prix_obtenu), date_fin: jourSeul(x.date_fin), note: texte(x.note), saisi_par: texte(x.saisi_par), saisi_le: texte(x.saisi_le),
    etat: ETATS_NEGOCIATION.includes(x.etat) ? x.etat : 'a_negocier', terminee_sans_resultat: x.terminee_sans_resultat === true, fin_le: jourSeul(x.fin_le), depuis: jourSeul(x.depuis),
    jours_depuis: nombre(x.jours_depuis), en_retard: x.en_retard === true,
    prix_avant: nombre(x.prix_avant), date_avant: jourSeul(x.date_avant), prix_moyen_avant: nombre(x.prix_moyen_avant), mois_couverts_avant: nombre(x.mois_couverts_avant),
    quantite_periode: nombre(x.quantite_periode), mois_couverts: nombre(x.mois_couverts), quantite_an: nombre(x.quantite_an),
    surcout_an: nombre(x.surcout_an), surcout_an_moyen: nombre(x.surcout_an_moyen), economies_an: nombre(x.economies_an), economies_an_moyen: nombre(x.economies_an_moyen),
    en_jeu_an: nombre(x.en_jeu_an), en_jeu_an_moyen: nombre(x.en_jeu_an_moyen), genre_en_jeu: x.genre_en_jeu === 'economies' || x.genre_en_jeu === 'surcout' ? x.genre_en_jeu : null,
    reference_decision_id: texte(x.reference_decision_id),
  };
}

/**
 * Une ligne brute de v_contestations rendue ligne du MÊME tableau (partie 2) : `type` contestation, `cle` unique, `contestation` = la contestation entière (fenêtre du
 * résultat), et les champs communs que le filtre, le tri et la recherche lisent (état, fournisseur, article, depuis, note ; « prix avant » = le prix facturé).
 * Elle n'a ni prix obtenu ni montant « sur un an » (une contestation porte sur UNE facture) : ces cases le disent.
 */
export function enLigneContestation(x) {
  const c = enContestation(x);
  if (!c || !c.contestation_id) return null;
  return {
    type: TYPE_CONTESTATION, cle: `contestation:${c.contestation_id}`, contestation: c, decision_id: null,
    article_fournisseur_id: c.article_fournisseur_id, fournisseur_id: c.fournisseur_id, fournisseur: c.fournisseur, designation: c.designation, reference_fournisseur: c.reference_fournisseur,
    unite_prix: c.unite_prix, numero: c.numero, date_facture: c.date_facture, etat: c.etat, depuis: c.depuis, jours_depuis: c.jours_depuis, en_retard: false,
    note: c.note, saisi_par: c.saisi_par, saisi_le: c.saisi_le, resultat: c.resultat, prix_avant: c.prix_facture, date_avant: c.date_facture, prix_moyen_avant: null, mois_couverts_avant: null,
    prix_obtenu: null, date_fin: null, mois_couverts: null, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null, terminee_sans_resultat: false, decision_archivee_le: null,
  };
}

/** Le nom d'un article pour l'écran : la désignation, sinon la référence du fournisseur (jamais une case vide). */
export const nomArticle = (l) => l.designation ?? l.reference_fournisseur ?? 'Article sans nom';

/**
 * La négociation en cours d'un article, pour sa carte de Prix et hausses : la ligne dont la décision n'est pas remplacée (decision_archivee_le vide), la plus récente.
 * `decisionId` (facultatif) : la décision que la carte connaît ; une ligne d'une autre décision est ignorée (la carte n'est plus à jour). Rend null s'il n'y en a pas.
 */
export function negociationDe(lignes, articleId, decisionId = null) {
  const retenues = (lignes ?? []).filter((l) => l && l.article_fournisseur_id === articleId && !l.decision_archivee_le && (!decisionId || l.decision_id === decisionId));
  retenues.sort((a, b) => String(b.decide_le ?? '').localeCompare(String(a.decide_le ?? '')));
  return retenues[0] ?? null;
}

// ------------------------------------------------------------------ Les mots
/** « 6 jours », « 1 jour », « aujourd’hui » (nombre de jours depuis le début, lu dans la base). */
export const texteJours = (n) => (n === null ? '' : n <= 0 ? 'aujourd’hui' : n === 1 ? '1 jour' : `${n} jours`);

/** Le libellé du prix moyen avec la VRAIE période (règle de Jérôme, Q38) : « prix moyen sur 12 mois » ; sans les mois : « prix moyen ». */
export const libelleMoyenCourt = (mois) => (mois !== null && mois !== undefined ? `prix moyen sur ${moisLibelle(mois)}` : 'prix moyen');
/** Les mois couverts de la liste (le même nombre sur toutes les lignes) : le premier trouvé, sinon null. */
export const moisDeLaListe = (lignes) => { for (const l of lignes ?? []) { if (l.mois_couverts !== null && l.mois_couverts !== undefined) return l.mois_couverts; } for (const l of lignes ?? []) { if (l.mois_couverts_avant !== null && l.mois_couverts_avant !== undefined) return l.mois_couverts_avant; } return null; };

const NBSP = ' ';
const prix = (v) => formater(v, 'prix');
/** La pastille d'état d'une ligne : { classe, libelle }. Les couleurs sont celles des pastilles de la carte (vert « Prix accepté », orange « À négocier », gris « Terminé »). */
export function pastilleEtat(l) {
  if (estContestation(l)) return pastilleTableau(l.contestation);
  switch (l.etat) {
    case 'negociee': return { classe: 'ta-hausse-acceptee', libelle: `🤝 ${LIBELLES_ETAT.negociee}${l.prix_obtenu !== null ? ` à ${prix(l.prix_obtenu)}` : ''}` };
    case 'refusee': return { classe: 'ta-hausse-negocier', libelle: `✗ ${LIBELLES_ETAT.refusee}` };
    case 'terminee': return { classe: 'ta-hausse-terminee', libelle: `${LIBELLES_ETAT.terminee}${l.prix_obtenu !== null ? ` · ${prix(l.prix_obtenu)}` : ''}` };
    default: return { classe: 'ta-hausse-negocier', libelle: `☎ ${LIBELLES_ETAT.a_negocier}` };
  }
}
/** La ligne sous la pastille d'état : « le 02/12 » (négociée, refusée), « plus de 14 jours sans résultat » (à négocier en retard), « fin le 30/11 » (terminée). */
export function sousPastille(l) {
  if (estContestation(l)) { const t = sousPastilleTableau(l.contestation); return t ? { texte: t, retard: false } : null; }
  if (l.etat === 'a_negocier') return l.en_retard ? { texte: TEXTES_MANQUANTS.enRetard, retard: true } : null;
  if (l.etat === 'terminee') return l.terminee_sans_resultat ? { texte: TEXTES_MANQUANTS.termineeSansResultat, retard: false } : l.fin_le ? { texte: `fin le ${jjmm(l.fin_le)}`, retard: false } : null;
  const quand = jjmm(l.saisi_le);
  return quand ? { texte: `le ${quand}`, retard: false } : null;
}
/** Le bouton « Noter le résultat de la négociation » : seulement sous « À négocier » (les lignes Négociée, Terminée et Refusée n'en ont pas, dessin v3b). */
export const aBoutonNoter = (l) => l.etat === 'a_negocier' || (estContestation(l) && l.etat === 'contestee');
/** Le texte du bouton : « Noter le résultat de la négociation » ou « … de la contestation ». */
export const texteBoutonNoter = (l) => (estContestation(l) ? TEXTES.noterContestation : TEXTES.noter);
/** « changer » : une ligne « Terminée » garde un accès à « Noter le résultat de la négociation » (comme la carte, par « changer »). */
export const aLienChanger = (l) => !estContestation(l) && l.etat === 'terminee';
/**
 * Sous la pastille « Terminée » : quand le prix avant la négociation était au-dessus du prix négocié, « Le prix négocié a pris fin le 30/11. Prix avant la négociation : 105,00 €. »
 * (la vue 048 ne porte pas le dernier prix payé aujourd'hui : c'est le prix de la décision, copié). Sinon null.
 */
export function phraseFinNegociation(l) {
  if (l.etat !== 'terminee' || l.terminee_sans_resultat || l.prix_obtenu === null || l.prix_avant === null || !(l.prix_avant > l.prix_obtenu)) return null;
  const fin = jjmm(l.fin_le ?? l.date_fin);
  return fin ? `Le prix négocié a pris fin le ${fin}. Prix avant la négociation : ${prix(l.prix_avant)}.` : null;
}

/** « Prix avant » : le dernier prix (daté) et le prix moyen (avec sa vraie période). Un prix moyen inconnu le dit (jamais une case vide). */
export function textesPrixAvant(l) {
  return {
    dernier: l.prix_avant !== null ? prix(l.prix_avant) : 'dernier prix inconnu',
    quand: l.date_avant ? `le ${jjmm(l.date_avant)}` : '',
    moyen: l.prix_moyen_avant !== null ? prix(l.prix_moyen_avant) : null,
    libelleMoyen: l.prix_moyen_avant !== null ? (l.mois_couverts_avant !== null && l.mois_couverts_avant !== undefined ? `moyen ${moisLibelle(l.mois_couverts_avant)}` : 'moyen') : '',
    moyenManque: l.prix_moyen_avant === null ? 'prix moyen inconnu' : '',
  };
}
/** « Prix obtenu » : un montant et sa suite (« sans date de fin », « jusqu’au 31/03/2027 », « du 02/10 au 30/11 »), ou la raison (« pas encore de résultat », « refusée : le prix reste 104,00 € »). */
export function textesPrixObtenu(l) {
  if (estContestation(l)) return { montant: null, raison: textePrixObtenuContestation(l.contestation) };
  if (l.etat === 'a_negocier') return { montant: null, raison: TEXTES_MANQUANTS.pasEncoreDeResultat };
  if (l.terminee_sans_resultat) return { montant: null, raison: TEXTES_MANQUANTS.termineeSansResultat };
  if (l.etat === 'refusee') return { montant: null, raison: `refusée : le prix reste ${l.prix_avant !== null ? prix(l.prix_avant) : 'le même'}` };
  const montant = l.prix_obtenu !== null ? prix(l.prix_obtenu) : null;
  if (montant === null) return { montant: null, raison: TEXTES_MANQUANTS.pasEncoreDeResultat };
  if (l.etat === 'terminee') {
    const debut = jjmm(l.saisi_le), fin = jjmm(l.fin_le ?? l.date_fin);
    return { montant, suite: debut && fin ? `du ${debut} au ${fin}` : fin ? `fin le ${fin}` : '' };
  }
  return { montant, suite: l.date_fin ? `jusqu’au ${formater(l.date_fin, 'date')}` : 'sans date de fin' };
}
/**
 * « En jeu sur un an » d'une ligne, pour la colonne au dernier prix (moyen = faux) ou au prix moyen (moyen = vrai) : { nombre, montant, genre, raison }. Le montant est arrondi comme
 * Prix et hausses (arrondiSurcout : « ≈ 1 200 € ») ; genre : « economies » (vert) ou « surcout » (orange) ; sans montant, `raison` dit pourquoi (mêmes mots que la base, la carte et l'assistant).
 * `nombre` sert au tri (null = en bas).
 */
/** Le texte COURT d'une case sans montant (3 lignes au plus dans la colonne étroite) ; la phrase entière s'ouvre dans la ligne « voir tout ». */
export const TEXTE_NON_RAPPROCHE_COURT = 'article pas rapproché : rien à comparer';
export const raisonCourte = (raison) => (raison === TEXTES_MANQUANTS.nonRapproche ? TEXTE_NON_RAPPROCHE_COURT : raison);
export function enJeuDe(l, moyen = false) {
  if (estContestation(l)) return { nombre: null, montant: null, genre: null, raison: TEXTES_MANQUANTS.contestationPasSurUnAn, court: TEXTES_MANQUANTS.contestationPasSurUnAn };
  const n = moyen ? l.en_jeu_an_moyen : l.en_jeu_an;
  const genre = l.genre_en_jeu;
  if (n !== null && n > 0 && genre) {
    const arrondi = arrondiSurcout(n);
    if (arrondi > 0) return { nombre: n, montant: `≈${NBSP}${eurosCalcul(arrondi)}`, genre, raison: null };
    return { nombre: n, montant: null, genre, raison: 'moins de 1 €', court: 'moins de 1 €' };
  }
  const raison = raisonEnJeu(l, moyen);
  if (n === 0 && !raison) return { nombre: 0, montant: `0 ${'€'}`, genre, raison: null };
  const entiere = raison ?? 'pas assez de données pour le calculer';
  return { nombre: n !== null && n >= 0 ? n : null, montant: null, genre: null, raison: entiere, court: raisonCourte(entiere) };
}

// ------------------------------------------------------------------ Donnée manquante : « – » suivi d'un ⓘ (règle de Jérôme du 02/12/2026, docs/consignes-ui.md)
/** Le texte de la bulle de chaque case sans valeur du tableau (la case montre « – » et le ⓘ commun ; jamais de phrase dans la case). */
export const BULLES_NEGOCIATION = Object.freeze({
  // Sans bouton sur la ligne (une négociée sans prix lu) : la bulle ne cite aucun bouton. Avec un bouton : `bullePasEncoreDeResultat` cite son VRAI nom.
  pasEncoreDeResultat: 'Pas encore de résultat : aucun prix obtenu n’est noté pour l’instant.',
  termineeSansResultat: 'Terminée sans résultat : aucun prix obtenu n’a été noté.',
  prixMoyenInconnu: 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.',
  dernierPrixInconnu: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  prixFactureInconnu: 'Prix facturé inconnu : il n’a pas pu être lu sur la facture.',
  prixNegocieInconnu: 'Prix négocié inconnu : aucun prix obtenu n’est enregistré pour cet article.',
  dateInconnue: 'Date inconnue : la date de la décision n’est pas enregistrée.',
});
/** Une raison de la base (« pas assez de données… ») écrite comme une phrase de bulle : majuscule au début, point à la fin ; les mots ne changent pas. */
export const phraseBulle = (raison) => { const t = String(raison ?? '').trim(); return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?…]$/.test(t) ? '' : '.'}` : ''; };
/**
 * « Prix obtenu » sans montant : la bulle si la valeur MANQUE (pas encore de résultat, terminée sans résultat), ou null quand la case porte une information à garder telle quelle
 * (cas 4 tranché par Jérôme : « refusée : le prix reste 100,00 € », « avoir 40,00 € » ne sont pas des données manquantes).
 */
/** « Pas encore de résultat » : la bulle cite le vrai nom du bouton de la ligne (négociation ou contestation) ; aucune mention de bouton quand la ligne n'en a pas. */
export const bullePasEncoreDeResultat = (l) => (aBoutonNoter(l) ? `Pas encore de résultat : note-le avec le bouton « ${texteBoutonNoter(l)} ».` : BULLES_NEGOCIATION.pasEncoreDeResultat);
export function bullePrixObtenu(l) {
  const o = textesPrixObtenu(l);
  if (o.montant) return null;
  if (o.raison === TEXTES_MANQUANTS.pasEncoreDeResultat) return bullePasEncoreDeResultat(l);
  if (o.raison === TEXTES_MANQUANTS.termineeSansResultat) return BULLES_NEGOCIATION.termineeSansResultat;
  return null;
}
/**
 * « En jeu » sans montant arrondi : la bulle (la raison ENTIÈRE, mêmes mots que la base et l'assistant) si le montant MANQUE, ou null quand la case porte une valeur connue à
 * garder telle quelle : « moins de 1 € », « 0 € » (voir `zeroEnJeu`), et « plus comptées depuis le 30/11 » d'une négociation terminée (une information, pas un manque,
 * comme « refusée : le prix reste… »). Une même cause dit le même texte complet dans toutes les cases de la ligne : « Terminée sans résultat : … » (Prix obtenu ET En jeu).
 */
export const estPlusComptee = (raison) => /^plus comptées/.test(String(raison ?? ''));
export function bulleEnJeu(l, moyen = false) {
  const e = enJeuDe(l, moyen);
  if (e.montant || e.raison === 'moins de 1 €' || e.raison === TEXTES_MANQUANTS.economiesMoyenZero || estPlusComptee(e.raison)) return null;
  if (e.raison === TEXTES_MANQUANTS.termineeSansResultat) return BULLES_NEGOCIATION.termineeSansResultat;
  return phraseBulle(e.raison);
}
/**
 * « 0 € (le prix obtenu n’est pas plus bas que le prix moyen d’avant) » : la case écrit « 0 € » (une valeur connue), suivi d'un ⓘ dont la bulle porte la parenthèse.
 * Rend { texte, bulle } pour ce cas, sinon null.
 */
export const BULLE_ZERO_EN_JEU = 'Le prix obtenu n’est pas plus bas que le prix moyen d’avant.';
export function zeroEnJeu(l, moyen = false) {
  return enJeuDe(l, moyen).raison === TEXTES_MANQUANTS.economiesMoyenZero ? { texte: `0${NBSP}€`, bulle: BULLE_ZERO_EN_JEU } : null;
}

// ------------------------------------------------------------------ Les filtres (fenêtre « Filtres » et pastilles sous la barre)
/** Les critères au départ : seul l'état est posé, sur « en cours » (À négocier, Contestée, Négociée). `etats` vide = tous les états. */
export const CRITERES_VIDES = Object.freeze({
  recherche: '', article: '', fournisseurs: [], types: [], etats: [], depuisDu: '', depuisAu: '', avantDe: '', avantA: '', obtenuDe: '', obtenuA: '', jeuDe: '', jeuA: '', jeuMoyenDe: '', jeuMoyenA: '',
});
export const criteresDeDepart = () => ({ ...CRITERES_VIDES, fournisseurs: [], types: [], etats: [...ETATS_ECRAN_EN_COURS] });
const memeListe = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
export const etatsEnCours = (etats) => memeListe(etats ?? [], ETATS_ECRAN_EN_COURS);
/** Les états choisis, remis dans l'ordre de l'écran (les trois « en cours », puis les trois fermés). */
export const etatsDansLOrdre = (etats) => ETATS_ECRAN.filter((e) => (etats ?? []).includes(e));

const nombreSaisi = (v) => { const s = String(v ?? '').trim().replace(/[\s  ]/g, '').replace(',', '.'); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const dansBornes = (v, de, a) => {
  const x = nombreSaisi(de), y = nombreSaisi(a);
  if (x === null && y === null) return true;
  if (v === null || v === undefined) return false;
  return (x === null || v >= x) && (y === null || v <= y);
};
const jourDansBornes = (j, du, au) => {
  if (!du && !au) return true;
  if (!j) return false;
  return (!du || j >= du) && (!au || j <= au);
};

/** Les lignes qui passent les critères (la recherche et chaque filtre de la fenêtre « Filtres »). `lettres` : Map fournisseur → { lettre } (pour la recherche par lettre). */
export function filtrerNegociations(lignes, criteres, lettres = new Map()) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  const q = sansAccents(c.recherche);
  const a = sansAccents(c.article);
  return (lignes ?? []).filter((l) => {
    const lettre = lettres.get(l.fournisseur_id)?.lettre ?? '';
    if (q && !sansAccents(`${nomArticle(l)} ${l.reference_fournisseur ?? ''} ${l.fournisseur} ${lettre}${estContestation(l) ? ` facture ${numeroFacture(l.numero)}` : ''}`).includes(q)) return false;
    if (a && !sansAccents(`${nomArticle(l)} ${l.reference_fournisseur ?? ''}`).includes(a)) return false;
    if (c.fournisseurs.length && !c.fournisseurs.includes(l.fournisseur_id)) return false;
    if (c.types.length && !c.types.includes(l.type ?? TYPE_NEGOCIATION)) return false;
    if (c.etats.length && !c.etats.includes(l.etat)) return false;
    if (!jourDansBornes(l.depuis, c.depuisDu, c.depuisAu)) return false;
    if (!dansBornes(l.prix_avant, c.avantDe, c.avantA)) return false;
    if (!dansBornes(l.prix_obtenu, c.obtenuDe, c.obtenuA)) return false;
    if (!dansBornes(l.en_jeu_an, c.jeuDe, c.jeuA)) return false;
    if (!dansBornes(l.en_jeu_an_moyen, c.jeuMoyenDe, c.jeuMoyenA)) return false;
    return true;
  });
}

/** Le nombre de filtres posés dans la fenêtre « Filtres » (la recherche a son propre champ : elle n'est pas comptée). Un groupe = un filtre. */
export function nombreFiltres(criteres) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  return [c.article.trim() !== '', c.fournisseurs.length > 0, c.types.length > 0, c.etats.length > 0, Boolean(c.depuisDu || c.depuisAu), Boolean(c.avantDe || c.avantA), Boolean(c.obtenuDe || c.obtenuA),
    Boolean(c.jeuDe || c.jeuA), Boolean(c.jeuMoyenDe || c.jeuMoyenA)].filter(Boolean).length;
}
/** Vrai quand quelque chose est posé (recherche comprise) : « Tout effacer » a un sens. */
export const criteresPoses = (criteres) => nombreFiltres(criteres) > 0 || String(criteres?.recherche ?? '').trim() !== '';

/** Quelle colonne est filtrée (entonnoir en couleur) : les ids des colonnes de COLONNES. */
export function colonneFiltree(criteres, id) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  switch (id) {
    case 'article': return c.article.trim() !== '';
    case 'fournisseur': return c.fournisseurs.length > 0;
    case 'type': return c.types.length > 0;
    case 'etat': return c.etats.length > 0;
    case 'depuis': return Boolean(c.depuisDu || c.depuisAu);
    case 'prix_avant': return Boolean(c.avantDe || c.avantA);
    case 'prix_obtenu': return Boolean(c.obtenuDe || c.obtenuA);
    case 'en_jeu': return Boolean(c.jeuDe || c.jeuA);
    case 'en_jeu_moyen': return Boolean(c.jeuMoyenDe || c.jeuMoyenA);
    default: return false;
  }
}

const intervalle = (de, a, unite) => {
  const f = (v) => `${String(v).trim()}${unite}`;
  if (de && a) return `de ${f(de)} à ${f(a)}`;
  return de ? `à partir de ${f(de)}` : `jusqu’à ${f(a)}`;
};
const intervalleDates = (du, au) => (du && au ? `du ${formater(du, 'date')} au ${formater(au, 'date')}` : du ? `à partir du ${formater(du, 'date')}` : `jusqu’au ${formater(au, 'date')}`);
/** Les pastilles sous la barre : une par filtre posé. { cle, libelle } ; `cle` sert à le retirer (retirerCritere). Le filtre État de départ est dit « en cours (À négocier, Négociée) ». */
export function pastillesFiltres(criteres, lettres = new Map()) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  const sortie = [];
  if (c.etats.length) {
    const noms = ETATS_ECRAN.filter((e) => c.etats.includes(e)).map((e) => LIBELLES_ETAT[e]);
    sortie.push({ cle: 'etats', libelle: etatsEnCours(c.etats) ? `État : en cours (${noms.join(', ')})` : `État : ${noms.join(', ')}` });
  }
  if (c.article.trim()) sortie.push({ cle: 'article', libelle: `Article : contient « ${c.article.trim()} »` });
  if (c.fournisseurs.length) sortie.push({ cle: 'fournisseurs', libelle: `Fournisseur : ${c.fournisseurs.map((id) => lettres.get(id)?.lettre ?? '?').sort().join(', ')}` });
  if (c.types.length) sortie.push({ cle: 'types', libelle: `Type : ${TYPES.filter((t) => c.types.includes(t.id)).map((t) => t.libelle).join(', ')}` });
  if (c.depuisDu || c.depuisAu) sortie.push({ cle: 'depuis', libelle: `Depuis : ${intervalleDates(c.depuisDu, c.depuisAu)}` });
  if (c.avantDe || c.avantA) sortie.push({ cle: 'avant', libelle: `Prix avant : ${intervalle(c.avantDe, c.avantA, ' €')}` });
  if (c.obtenuDe || c.obtenuA) sortie.push({ cle: 'obtenu', libelle: `Prix obtenu : ${intervalle(c.obtenuDe, c.obtenuA, ' €')}` });
  if (c.jeuDe || c.jeuA) sortie.push({ cle: 'jeu', libelle: `En jeu au dernier prix : ${intervalle(c.jeuDe, c.jeuA, ' €')}` });
  if (c.jeuMoyenDe || c.jeuMoyenA) sortie.push({ cle: 'jeuMoyen', libelle: `En jeu au prix moyen : ${intervalle(c.jeuMoyenDe, c.jeuMoyenA, ' €')}` });
  return sortie;
}
/** Retire le filtre d'une pastille (« État » retiré : tous les états). */
export function retirerCritere(criteres, cle) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  switch (cle) {
    case 'etats': return { ...c, etats: [] };
    case 'article': return { ...c, article: '' };
    case 'fournisseurs': return { ...c, fournisseurs: [] };
    case 'types': return { ...c, types: [] };
    case 'depuis': return { ...c, depuisDu: '', depuisAu: '' };
    case 'avant': return { ...c, avantDe: '', avantA: '' };
    case 'obtenu': return { ...c, obtenuDe: '', obtenuA: '' };
    case 'jeu': return { ...c, jeuDe: '', jeuA: '' };
    case 'jeuMoyen': return { ...c, jeuMoyenDe: '', jeuMoyenA: '' };
    default: return c;
  }
}

// ------------------------------------------------------------------ Le tri
/** Les colonnes du tableau (id = tri et groupe de la fenêtre « Filtres »). Les deux « En jeu » sont sous un même en-tête à deux étages. */
export const COLONNES = Object.freeze([
  Object.freeze({ id: 'article', libelle: 'Article' }), Object.freeze({ id: 'fournisseur', libelle: 'Fourn.' }), Object.freeze({ id: 'type', libelle: 'Type', sansTri: true }),
  Object.freeze({ id: 'etat', libelle: 'État' }), Object.freeze({ id: 'depuis', libelle: 'Depuis' }), Object.freeze({ id: 'prix_avant', libelle: 'Prix avant', droite: true }),
  Object.freeze({ id: 'prix_obtenu', libelle: 'Prix obtenu', droite: true }), Object.freeze({ id: 'en_jeu', libelle: 'Dernier prix', droite: true, groupe: 'En jeu sur un an' }),
  Object.freeze({ id: 'en_jeu_moyen', libelle: 'Prix moyen', droite: true, groupe: 'En jeu sur un an' }),
]);
/** Les critères du menu « Trier par » (le critère de départ d'abord) : id, libellé, sens de départ. */
export const CRITERES_TRI = Object.freeze([
  Object.freeze({ id: 'en_jeu', libelle: 'En jeu au dernier prix', sens: 'desc' }), Object.freeze({ id: 'en_jeu_moyen', libelle: 'En jeu au prix moyen', sens: 'desc' }),
  Object.freeze({ id: 'depuis', libelle: 'Depuis', sens: 'asc' }), Object.freeze({ id: 'article', libelle: 'Article', sens: 'asc' }), Object.freeze({ id: 'fournisseur', libelle: 'Fournisseur', sens: 'asc' }),
  Object.freeze({ id: 'etat', libelle: 'État', sens: 'asc' }), Object.freeze({ id: 'prix_avant', libelle: 'Prix avant', sens: 'desc' }), Object.freeze({ id: 'prix_obtenu', libelle: 'Prix obtenu', sens: 'asc' }),
]);
export const TRI_DEFAUT = Object.freeze({ critere: 'en_jeu', sens: 'desc' });
export const lireTri = (brut) => {
  const [critere, sens] = String(brut ?? '').split(':');
  return CRITERES_TRI.some((c) => c.id === critere) && (sens === 'asc' || sens === 'desc') ? { critere, sens } : { ...TRI_DEFAUT };
};
/** Le tri après un clic sur l'en-tête d'une colonne : même colonne = sens inverse, autre colonne = son sens de départ (les montants du plus gros au plus petit). */
export function triApresClic(tri, colonne) {
  if (tri.critere === colonne) return { critere: colonne, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere: colonne, sens: CRITERES_TRI.find((c) => c.id === colonne)?.sens ?? 'asc' };
}

const ORDRE_ETAT = Object.freeze(Object.fromEntries(ETATS_ECRAN.map((e, i) => [e, i])));
/** La valeur triée d'une ligne pour un critère ; null = « sans valeur » (la ligne va TOUJOURS en bas, quel que soit le sens). */
function valeurTri(l, critere, lettres) {
  switch (critere) {
    case 'en_jeu': return enJeuDe(l, false).nombre;
    case 'en_jeu_moyen': return enJeuDe(l, true).nombre;
    case 'depuis': return l.depuis;
    case 'article': return sansAccents(nomArticle(l));
    case 'fournisseur': return lettres.get(l.fournisseur_id)?.lettre ?? 'ZZZ';
    case 'etat': return ORDRE_ETAT[l.etat] ?? 9;
    case 'prix_avant': return l.prix_avant;
    case 'prix_obtenu': return l.prix_obtenu;
    default: return null;
  }
}
/** Trie sans modifier la liste. Une ligne sans valeur pour le critère va en bas (elle dit pourquoi dans sa cellule) ; à égalité : article, puis décision. */
export function trierNegociations(lignes, tri = TRI_DEFAUT, lettres = new Map()) {
  const sens = tri.sens === 'asc' ? 1 : -1;
  return [...(lignes ?? [])].sort((a, b) => {
    const x = valeurTri(a, tri.critere, lettres), y = valeurTri(b, tri.critere, lettres);
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    if (x !== null && y !== null && x !== y) return (x < y ? -1 : 1) * sens;
    return sansAccents(nomArticle(a)).localeCompare(sansAccents(nomArticle(b)), 'fr') || String(a.cle ?? a.decision_id).localeCompare(String(b.cle ?? b.decision_id));
  });
}

// ------------------------------------------------------------------ Compteurs et légende
/** « 5 à traiter · 7 en cours » : à traiter = « À négocier » + « Contestée » (le MÊME nombre que le nombre jaune du menu) ; en cours = à négocier, contestée ou négociée (la liste entière, avant filtres). */
export function compteursListe(lignes) {
  const aTraiter = (lignes ?? []).filter((l) => l.etat === 'a_negocier' || l.etat === 'contestee').length;
  const enCours = (lignes ?? []).filter((l) => ETATS_ECRAN_EN_COURS.includes(l.etat)).length;
  return { aTraiter, enCours };
}
export const texteCompteur = ({ aTraiter, enCours }) => `${aTraiter} à traiter · ${enCours} en cours`;
/** Quand le filtre État ne montre que des états fermés (Terminée, Refusée) : « 3 lignes fermées » sous le titre (dessin v3b, page 11) ; sinon null (le compteur habituel). */
export function texteLignesFermees(criteres, nombre) {
  const e = criteres?.etats ?? [];
  if (!e.length || !e.every((x) => !ETATS_ECRAN_EN_COURS.includes(x))) return null;
  return `${nombre} ${nombre === 1 ? 'ligne fermée' : 'lignes fermées'}`;
}
/** Écran « rien en cours » : « 3 lignes terminées ou refusées sont cachées par le filtre État. » */
export const texteFermeesCachees = (n) => (n === 1 ? '1 ligne fermée (terminée, refusée ou avoir obtenu) est cachée par le filtre État.' : `${n} lignes fermées (terminées, refusées ou avoir obtenu) sont cachées par le filtre État.`);
/** Titre de la légende des fournisseurs (dessin v3b) ; sans dépenses lues, l'ordre alphabétique est dit. */
export const titreLegende = (surPeriodeTexte, secours) => (secours ? 'Les fournisseurs de cette liste, par ordre alphabétique :' : `Les fournisseurs de cette liste, classés par dépense ${surPeriodeTexte} :`);
/** Sous le tableau : « 6 lignes · 2 autres cachées par le filtre État ». Les lignes cachées par un autre filtre sont dites aussi (« cachées par les filtres »). */
export function textePied(total, affichees, criteres) {
  const n = affichees;
  const base = `${n} ${n === 1 ? 'ligne' : 'lignes'}`;
  const cachees = total - affichees;
  if (cachees <= 0) return base;
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  const seulEtat = nombreFiltres(c) === 1 && c.etats.length > 0 && String(c.recherche).trim() === '';
  return `${base} · ${cachees} ${cachees === 1 ? 'autre cachée' : 'autres cachées'} par ${seulEtat ? 'le filtre État' : 'les filtres'}`;
}

/** La légende des fournisseurs des lignes données (« A  Établissements … 38 400 € HT ») : seulement ceux qui sont dans la liste, rangés par lettre. */
export function legendeFournisseurs(lignes, lettres) {
  const vus = new Map();
  for (const l of lignes ?? []) {
    if (!l.fournisseur_id || vus.has(l.fournisseur_id)) continue;
    const e = lettres.get(l.fournisseur_id);
    vus.set(l.fournisseur_id, { id: l.fournisseur_id, lettre: e?.lettre ?? '?', rang: e?.rang ?? 999, nom: l.fournisseur, depense: e?.depense ?? null });
  }
  return [...vus.values()].sort((a, b) => a.rang - b.rang || a.nom.localeCompare(b.nom, 'fr'));
}
/** La dépense d'une ligne de légende : « 38 400 € HT » (arrondie à l'euro), ou rien si la dépense n'est pas connue. */
export const texteDepense = (d) => (d === null || d === undefined ? '' : `${formater(Math.round(d), 'euros0')} HT`);
/** Les lettres quand la lecture des dépenses a échoué : par ordre alphabétique des fournisseurs de la liste (le texte de l'écran le dit). */
export function lettresSecours(lignes) {
  const noms = new Map();
  for (const l of lignes ?? []) if (l.fournisseur_id && !noms.has(l.fournisseur_id)) noms.set(l.fournisseur_id, l.fournisseur);
  const ordre = [...noms.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr') || a[0].localeCompare(b[0]));
  const lettre = (i) => (i < 26 ? String.fromCharCode(65 + i) : `${lettre(Math.floor(i / 26) - 1)}${lettre(i % 26)}`);
  return new Map(ordre.map(([id, nom], rang) => [id, { lettre: lettre(rang), rang, depense: null, nom }]));
}

// ------------------------------------------------------------------ Le texte long : 3 lignes au plus, « voir tout »
// « voir tout » ne dépend d'aucun nombre de caractères : l'écran MESURE chaque texte après l'avoir affiché (scrollHeight > clientHeight) et montre le lien seulement s'il est coupé.

// ------------------------------------------------------------------ L'export
/** Le fichier de l'export : les lignes AFFICHÉES, textes entiers (note complète), les deux montants en nombres, la lettre ET le nom du fournisseur. */
export function fichierNegociations(lignes, lettres = new Map(), jour = '') {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const date = (v) => (v ? formater(v, 'date') : '');
  const remarque = (l) => [enJeuDe(l, false).raison && enJeuDe(l, false).nombre === null ? `Dernier prix : ${enJeuDe(l, false).raison}` : '', enJeuDe(l, true).raison && enJeuDe(l, true).nombre === null ? `Prix moyen : ${enJeuDe(l, true).raison}` : ''].filter(Boolean).join(' ; ');
  return {
    nom: 'negociations',
    entetes: ['Article', 'Référence', 'Fournisseur (lettre)', 'Fournisseur', 'Type', 'État', 'Depuis', 'Résultat noté le', 'Noté par', 'Prix avant (dernier prix)', 'Date du prix avant', 'Prix moyen avant', 'Mois couverts',
      'Prix obtenu', 'Date de fin', 'Note', 'En jeu sur un an : au dernier prix', 'En jeu sur un an : au prix moyen', 'En jeu : nature', 'Remarque',
      'Facture contestée', 'Date de la facture', 'Prix négocié', 'Prix facturé', 'Montant demandé', 'Montant obtenu'],
    lignes: (lignes ?? []).map((l) => [nomArticle(l), l.reference_fournisseur ?? '', lettres.get(l.fournisseur_id)?.lettre ?? '', l.fournisseur, libelleType(l), LIBELLES_ETAT[l.etat] ?? l.etat, date(l.depuis),
      date(jourSeul(l.saisi_le)), l.saisi_par ? parQui(l.saisi_par, '').replace(/^par /, '') : '', num(l.prix_avant), date(l.date_avant), num(l.prix_moyen_avant), num(l.mois_couverts_avant ?? l.mois_couverts),
      num(l.prix_obtenu), date(l.date_fin), l.note ?? '', num(l.en_jeu_an), num(l.en_jeu_an_moyen), l.genre_en_jeu === 'economies' ? 'économies' : l.genre_en_jeu === 'surcout' ? 'surcoût' : '',
      estContestation(l) ? TEXTES_MANQUANTS.contestationPasSurUnAn : remarque(l),
      ...(estContestation(l) ? [numeroFacture(l.contestation.numero), date(l.contestation.date_facture), num(l.contestation.prix_negocie), num(l.contestation.prix_facture), num(l.contestation.montant_demande), num(l.contestation.montant_obtenu)] : ['', '', null, null, null, null])]),
    jour,
  };
}
