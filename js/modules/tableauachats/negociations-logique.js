// Module Achats « Tableau de bord 2 », écran « Négociations » (négociation des hausses, partie 1, 01/12/2026, dessins v3b validés par Jérôme) : LOGIQUE PURE de l'écran.
// Aucun réseau, aucun écran : testée par node (tests/tableauachats-negociations.test.js). Les chiffres viennent de la base (v_negociations, migration 048) ; ici on ne fait
// que filtrer, trier, mettre en mots, arrondir (comme Prix et hausses : arrondiSurcout) et fabriquer le fichier d'export.
// Règles de Jérôme : un seul tableau, les lignes fermées restent avec leur état (filtre État réglé au départ sur « en cours », pas de bouton Archives) ; tri de départ « En jeu
// au dernier prix », du plus gros au plus petit, une ligne sans montant va en bas et dit pourquoi ; trois lignes au plus par cellule de texte (on n'enlève jamais le texte :
// l'export et la base gardent tout) ; les fournisseurs sont des lettres A, B, C… (légende) ; une donnée manquante est dite, jamais une case vide ni une ligne cachée.
import { formater, nombre } from '../achatscommun/formats-prix.js';
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { eurosCalcul, moisLibelle } from '../achatscommun/calcul-surcout.js';
import { ETATS_DISCUSSION, ETATS_DISCUSSION_EN_COURS, ETATS_DISCUSSION_A_TRAITER, ETATS_NEGOCIATION, LIBELLES_ETAT_DISCUSSION, MOTS, TEXTES_MANQUANTS, etatDepuisNegociation, raisonEnJeu } from '../achatscommun/negociations.js';
import { enDiscussion, discussionDeNegociation, numeroFacture, factureDe, noteSuiviVisible, RAISONS_ETAT } from '../achatscommun/a-negocier.js';
import { jjmm, parQui } from './hausses-logique.js';
import { prixReferenceActuel } from '../achatscommun/a-negocier.js';
import { phraseBulle } from '../achatscommun/donnee-manquante.js';

export const TITRE = 'Négociations';
export const EXPLICATION = 'Toutes tes négociations de prix : à négocier, en discussion, accord obtenu, refusée ou terminée. Une négociation naît du bouton « À négocier » d’une facture plus chère que le prix de référence, ou d’une carte de Prix et hausses.';
export const ROUTE_NEGOCIATIONS = 'tableauachats/negociations';
export const ROUTE_HAUSSES = 'tableauachats/tableau/hausses';
/** Le texte des lignes de plus de 3 lignes (affichage seulement : le texte entier reste dans la base et l'export). */
export const LIGNES_AFFICHEES = 3;

/** Les textes de l'écran (cas vides, erreur, chargement). */
export const TEXTES = Object.freeze({
  chargement: 'Lecture des négociations…',
  vide: 'Aucune négociation pour l’instant.',
  videAide: 'Pour en commencer une : menu « Hausses de prix », puis sur la carte d’un article en hausse, clique « À négocier ». Une négociation naît aussi du bouton « À négocier » d’une facture plus chère que le prix de référence.',
  videBouton: 'Ouvrir les hausses de prix',
  rienEnCours: 'Aucune négociation en cours.',
  decisionDepuisCarte: 'Ligne ouverte depuis Prix et hausses.',
  decisionIntrouvable: 'Cette négociation est introuvable : elle a peut-être été archivée. Voici la table normale.',
  rechercheVide: 'Aucune négociation ne correspond à ta recherche.',
  erreur: 'Impossible de lire les négociations.',
  erreurAide: 'Vérifie ta connexion, puis réessaie.',
  lettresIllisibles: 'Les dépenses des fournisseurs n’ont pas pu être lues : les lettres sont rangées par ordre alphabétique, pas par dépense.',
  rienAExporter: 'Rien à exporter',
  voirTout: 'voir tout',
  reduire: 'réduire',
  noter: 'Noter le résultat',
  contacter: 'Contacter le fournisseur',
  changer: 'changer',
  lectureDiscussions: 'Les états des négociations n’ont pas pu être lus.',
});

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Une ligne brute de v_negociations rendue sûre : les nombres sont des nombres (ou null), les textes des textes (ou null). */
export function enNegociation(x) {
  if (!x || typeof x !== 'object') return null;
  return {
    cle: texte(x.decision_id),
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
 * La ligne de l'écran : la ligne de v_negociations (`n`, de enNegociation) JOINTE par decision_id à sa ligne de v_discussions (`d`, de enDiscussion, ou null). Les CINQ états viennent de
 * v_discussions, jamais de v_negociations.etat (les deux divergent pour un refus remplacé) ; `etat` garde l'état de v_negociations, que lisent les raisons de « En jeu » (même règle que
 * la base et l'assistant). Sans ligne dans v_discussions (base sans 052, panne, ou décision née entre les deux lectures) : l'état se déduit exactement de v_negociations
 * (etatDepuisNegociation) et les cases nouvelles disent pourquoi elles manquent (`manque_discussion` : 'absente' | 'panne').
 * `lecture` : 'ok' | 'absente' | 'panne' (la lecture de v_discussions).
 */
export function joindreDiscussion(n, d, lecture = 'ok') {
  if (!n) return null;
  return {
    ...n, discussion: d ?? null, etat_discussion: d ? d.etat : etatDepuisNegociation(n), manque_discussion: d ? null : (lecture === 'absente' ? 'absente' : 'panne'),
    facture_origine_id: d?.facture_origine_id ?? null, facture_origine_numero: d?.facture_origine_numero ?? null, facture_origine_date: d?.facture_origine_date ?? null,
    prix_facture_origine: d?.prix_facture_origine ?? null, quantite_origine: d?.quantite_origine ?? null, ecart_demande: d?.ecart_demande ?? null,
    prix_reference_garde: d?.prix_reference_garde ?? null, somme_remboursee: d?.somme_remboursee ?? null, contacte_le: d?.contacte_le ?? null, contacte_par: d?.contacte_par ?? null,
    note_suivi: d?.note_suivi ?? null, note_suivi_le: d?.note_suivi_le ?? null, note_suivi_par: d?.note_suivi_par ?? null,
  };
}
/** Les lignes de l'écran : v_negociations jointes à v_discussions (`discussions` : lignes brutes ; `lecture` : 'ok' | 'absente' | 'panne'). Une ligne de v_discussions sans ligne de v_negociations est ignorée. */
export function lignesEcran(negociationsBrutes, discussionsBrutes, lecture = 'ok') {
  const parDecision = new Map((discussionsBrutes ?? []).map(enDiscussion).filter(Boolean).filter((d) => d.decision_id).map((d) => [d.decision_id, d]));
  return (negociationsBrutes ?? []).map(enNegociation).filter(Boolean).map((n) => joindreDiscussion(n, parDecision.get(n.decision_id) ?? null, lecture));
}

/** La négociation de la ligne telle que la fenêtre « Résultat » la lit (enDiscussion) : voir a-negocier.js (discussionDeNegociation). */
export const discussionDeLigne = discussionDeNegociation;

/** R1 (C3) : le lien de « Voir dans les négociations » porte l'identifiant de la DÉCISION (jamais un nom d'article : %, # et espaces n'y changent rien). */
export const lienNegociationDecision = (id) => `tableauachats/negociations/decision/${encodeURIComponent(String(id ?? ''))}`;
export const decisionDuLien = (segs) => (segs?.[1] === 'decision' ? String((segs ?? []).slice(2).join('/')).trim() : '');

/** Le nom d'un article pour l'écran : la désignation, sinon la référence du fournisseur (jamais une case vide). */
export const nomArticle = (l) => l.designation ?? l.reference_fournisseur ?? 'Article fournisseur sans nom';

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
/**
 * La pastille d'état d'une ligne : { classe, libelle } ; les MOTS seuls (« À négocier », « En discussion », « Accord obtenu », « Refusée », « Terminée »), sans symbole (dessin validé).
 * Couleurs : orange « À négocier » et « Refusée », bleue « En discussion » (classe commune des Achats), verte « Accord obtenu », grise « Terminée ». Le prix convenu a sa colonne.
 */
const CLASSES_PASTILLE_ETAT = Object.freeze({ a_negocier: 'ta-hausse-negocier', en_discussion: 'ct-pastille-discussion', accord: 'ta-hausse-acceptee', refusee: 'ta-hausse-negocier', terminee: 'ta-hausse-terminee' });
export function pastilleEtat(l) {
  const etat = ETATS_DISCUSSION.includes(l.etat_discussion) ? l.etat_discussion : 'a_negocier';
  return { classe: CLASSES_PASTILLE_ETAT[etat], libelle: LIBELLES_ETAT_DISCUSSION[etat] };
}
/** La ligne sous la pastille d'état : « contacté le 05/12 » (en discussion), « le 02/12 » (accord, refusée), « plus de 14 jours sans résultat » (en retard : 14 jours depuis la mise « À négocier », même après le contact), « fin le 30/11 » (terminée). */
export function sousPastille(l) {
  const e = l.etat_discussion;
  if (e === 'a_negocier' || e === 'en_discussion') {
    const contact = e === 'en_discussion' ? jjmm(l.contacte_le) : '';
    if (l.en_retard) return { texte: contact ? `contacté le ${contact} · ${TEXTES_MANQUANTS.enRetard}` : TEXTES_MANQUANTS.enRetard, retard: true };
    return contact ? { texte: `contacté le ${contact}`, retard: false } : null;
  }
  if (e === 'terminee') return l.terminee_sans_resultat ? { texte: TEXTES_MANQUANTS.termineeSansResultat, retard: false } : l.fin_le ? { texte: `fin le ${jjmm(l.fin_le)}`, retard: false } : null;
  const quand = jjmm(l.saisi_le);
  return quand ? { texte: `le ${quand}`, retard: false } : null;
}
/** La ligne est en retard (trait orange) : « À négocier » ou « En discussion » depuis plus de 14 jours (l'état de v_negociations les regroupe). */
export const estEnRetard = (l) => l.en_retard === true && ETATS_DISCUSSION_A_TRAITER.includes(l.etat_discussion);
/** L'action de la ligne (dessin validé) : 'contacter' (bouton jaune, avec un lien « Noter le résultat »), 'noter', 'changer', ou 'remplacee' (« – » ⓘ : une décision plus récente l'a remplacée). */
export function actionDe(l) {
  switch (l.etat_discussion) {
    case 'a_negocier': return { principale: 'contacter', noter: true };
    case 'en_discussion': return { principale: 'noter', noter: false };
    case 'accord': case 'refusee': return { principale: 'changer', noter: false };
    default: return { principale: 'remplacee', noter: false };
  }
}
/** « Noter le résultat » existe sur « À négocier » (lien discret) et « En discussion » : la bulle de « pas encore de résultat » cite ce bouton. */
export const aBoutonNoter = (l) => ETATS_DISCUSSION_A_TRAITER.includes(l.etat_discussion);
export const texteBoutonNoter = () => TEXTES.noter;
/**
 * Sous la pastille « Terminée » : quand le prix avant la négociation était au-dessus du prix convenu, « Le prix convenu a pris fin le 30/11. Prix avant la négociation : 105,00 €. »
 * (la vue 048 ne porte pas le dernier prix payé aujourd'hui : c'est le prix de la décision, copié). Sinon null.
 */
export function phraseFinNegociation(l) {
  if (l.etat_discussion !== 'terminee' || l.etat !== 'terminee' || l.terminee_sans_resultat || l.prix_obtenu === null || l.prix_avant === null || !(l.prix_avant > l.prix_obtenu)) return null;
  const fin = jjmm(l.fin_le ?? l.date_fin);
  return fin ? `Le prix convenu a pris fin le ${fin}. Prix avant la négociation : ${prix(l.prix_avant)}.` : null;
}

/** « Prix avant » : le dernier prix (daté) et le prix moyen (avec sa vraie période). Un prix moyen inconnu le dit (jamais une case vide). */
export function textesPrixAvant(l) {
  return {
    dernier: l.prix_avant !== null ? prix(l.prix_avant) : 'dernier prix inconnu',
    quand: l.date_avant ? `le ${jjmm(l.date_avant)}` : '',
    moyen: l.prix_moyen_avant !== null ? prix(l.prix_moyen_avant) : null,
    libelleMoyen: l.prix_moyen_avant !== null ? (l.mois_couverts_avant !== null && l.mois_couverts_avant !== undefined ? `moy. ${moisLibelle(l.mois_couverts_avant)}` : 'moy.') : '',
    moyenManque: l.prix_moyen_avant === null ? 'prix moyen inconnu' : '',
  };
}
/** « Prix obtenu » : un montant et sa suite (« sans date de fin », « jusqu’au 31/03/2027 », « du 02/10 au 30/11 »), ou la raison (« pas encore de résultat », « refusée : le prix reste 104,00 € »). */
export function textesPrixObtenu(l) {
  // L'état est celui de la DISCUSSION (cinq états) : une négociation refusée puis remplacée est « terminée » dans v_discussions alors que v_negociations la dit encore « refusée ».
  const e = l.etat_discussion ?? l.etat;
  if (e === 'a_negocier') return { montant: null, raison: TEXTES_MANQUANTS.pasEncoreDeResultat };
  if (l.terminee_sans_resultat) return { montant: null, raison: TEXTES_MANQUANTS.termineeSansResultat };
  if (e === 'refusee') return { montant: null, raison: `refusée : le prix reste ${l.prix_avant !== null ? prix(l.prix_avant) : 'le même'}` };
  const montant = l.prix_obtenu !== null ? prix(l.prix_obtenu) : null;
  if (montant === null && e === 'terminee' && l.resultat === 'refuse') return { montant: null, raison: 'refus remplacé par une décision plus récente' };
  if (montant === null) return { montant: null, raison: TEXTES_MANQUANTS.pasEncoreDeResultat };
  if (e === 'terminee') {
    const debut = jjmm(l.saisi_le), fin = jjmm(l.fin_le ?? l.date_fin);
    return { montant, suite: debut && fin ? `du ${debut} au ${fin}` : fin ? `fin le ${fin}` : '' };
  }
  return { montant, suite: l.date_fin ? `accord valable jusqu’au ${formater(l.date_fin, 'date')}` : 'sans date limite' };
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
  pasEncoreDeResultat: 'Pas encore de résultat : aucun prix convenu n’est noté pour l’instant.',
  termineeSansResultat: 'Terminée sans résultat : aucun prix convenu n’a été noté.',
  prixMoyenInconnu: 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.',
  dernierPrixInconnu: 'Dernier prix inconnu : aucun achat de cet article n’a été retrouvé.',
  prixFactureInconnu: 'Prix facturé inconnu : il n’a pas pu être lu sur la facture.',
  // Les cases nouvelles (PR 3a) : une phrase vraie pour chaque cas ; sans v_discussions, la raison est celle de RAISONS_ETAT (pasInstalle ou panne).
  prixReferenceVide: 'Remplacée par une décision plus récente : regarde la ligne en cours.',
  // R7 : la colonne montre le prix de référence ACTUEL ; vide, c'est que rien n'a encore été accepté ni convenu pour l'article.
  prixReferenceActuelVide: 'Pas encore de prix de référence : aucun prix n’a été accepté ni convenu pour cet article.',
  sommeVide: 'Aucune somme remboursée notée.',
  remplacee: 'Une décision plus récente a remplacé cette négociation.',
  dateInconnue: 'Date inconnue : la date de la décision n’est pas enregistrée.',
});
/** Une raison de la base (« pas assez de données… ») écrite comme une phrase de bulle : la fonction commune des Achats (achatscommun/donnee-manquante.js), réexportée ici. */
export { phraseBulle };
/** « Pas encore de résultat » : la bulle cite le vrai nom du bouton de la ligne (négociation ou contestation) ; aucune mention de bouton quand la ligne n'en a pas. */
export const bullePasEncoreDeResultat = (l) => (aBoutonNoter(l) ? `Pas encore de résultat : note-le avec le bouton « ${texteBoutonNoter(l)} ».` : BULLES_NEGOCIATION.pasEncoreDeResultat);
/** « facture FA-1042 du 01/12 » : la facture d'origine, écrite sous le nom de l'article. */
export const texteFacture = (l) => `facture ${factureDe(l)}`;
/** La bulle d'une case NOUVELLE sans valeur : sans ligne dans v_discussions, la raison de la lecture (pas installé, panne) ; sinon `bulle`. */
/** Les raisons propres à la TABLE (celle de l'écran d'une facture finit par « Tu peux quand même accepter le nouveau prix », bouton qui n'existe pas ici). */
export const RAISONS_TABLE = Object.freeze({
  pasInstalle: 'Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison.',
  panne: RAISONS_ETAT.panne,
});
export const bulleCaseNouvelle = (l, bulle) => (l.manque_discussion === 'absente' ? RAISONS_TABLE.pasInstalle : l.manque_discussion === 'panne' ? RAISONS_TABLE.panne : bulle);
/**
 * « Prix obtenu » sans montant : la bulle si la valeur MANQUE (pas encore de résultat, terminée sans résultat), ou null quand la case porte une information à garder telle quelle
 * (cas 4 tranché par Jérôme : « refusée : le prix reste 100,00 € », « avoir 40,00 € » ne sont pas des données manquantes).
 */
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
 * « 0 € (le prix convenu n’est pas plus bas que le prix moyen d’avant) » : la case écrit « 0 € » (une valeur connue), suivi d'un ⓘ dont la bulle porte la parenthèse.
 * Rend { texte, bulle } pour ce cas, sinon null.
 */
export const BULLE_ZERO_EN_JEU = 'Le prix convenu n’est pas plus bas que le prix moyen d’avant.';
export function zeroEnJeu(l, moyen = false) {
  return enJeuDe(l, moyen).raison === TEXTES_MANQUANTS.economiesMoyenZero ? { texte: `0${NBSP}€`, bulle: BULLE_ZERO_EN_JEU } : null;
}

// ------------------------------------------------------------------ Les filtres (fenêtre « Filtres » et pastilles sous la barre)
/** Les critères au départ : seul l'état est posé, sur « en cours » (À négocier, En discussion, Accord obtenu). `etats` vide = tous les états. */
export const CRITERES_VIDES = Object.freeze({
  recherche: '', article: '', fournisseurs: [], etats: [], depuisDu: '', depuisAu: '', avantDe: '', avantA: '', obtenuDe: '', obtenuA: '', jeuDe: '', jeuA: '', jeuMoyenDe: '', jeuMoyenA: '',
});
export const criteresDeDepart = () => ({ ...CRITERES_VIDES, fournisseurs: [], etats: [...ETATS_DISCUSSION_EN_COURS] });
const memeListe = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
export const etatsEnCours = (etats) => memeListe(etats ?? [], ETATS_DISCUSSION_EN_COURS);
/** Les états choisis, remis dans l'ordre de l'écran (les trois « en cours », puis les deux fermés). */
export const etatsDansLOrdre = (etats) => ETATS_DISCUSSION.filter((e) => (etats ?? []).includes(e));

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
    if (q && !sansAccents(`${nomArticle(l)} ${l.reference_fournisseur ?? ''} ${l.fournisseur} ${lettre}${l.facture_origine_id ? ` facture ${numeroFacture(l.facture_origine_numero)}` : ''}`).includes(q)) return false;
    if (a && !sansAccents(`${nomArticle(l)} ${l.reference_fournisseur ?? ''}`).includes(a)) return false;
    if (c.fournisseurs.length && !c.fournisseurs.includes(l.fournisseur_id)) return false;
    if (c.etats.length && !c.etats.includes(l.etat_discussion)) return false;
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
  return [c.article.trim() !== '', c.fournisseurs.length > 0, c.etats.length > 0, Boolean(c.depuisDu || c.depuisAu), Boolean(c.avantDe || c.avantA), Boolean(c.obtenuDe || c.obtenuA),
    Boolean(c.jeuDe || c.jeuA), Boolean(c.jeuMoyenDe || c.jeuMoyenA)].filter(Boolean).length;
}
/** Vrai quand quelque chose est posé (recherche comprise) : « Voir toutes les lignes » a un sens. */
export const criteresPoses = (criteres) => nombreFiltres(criteres) > 0 || String(criteres?.recherche ?? '').trim() !== '';

/** Quelle colonne est filtrée (entonnoir en couleur) : les ids des colonnes de COLONNES. */
export function colonneFiltree(criteres, id) {
  const c = { ...CRITERES_VIDES, ...(criteres ?? {}) };
  switch (id) {
    case 'article': return c.article.trim() !== '';
    case 'fournisseur': return c.fournisseurs.length > 0;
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
    const noms = ETATS_DISCUSSION.filter((e) => c.etats.includes(e)).map((e) => LIBELLES_ETAT_DISCUSSION[e]);
    sortie.push({ cle: 'etats', libelle: etatsEnCours(c.etats) ? `État : en cours (${noms.join(', ')})` : `État : ${noms.join(', ')}` });
  }
  if (c.article.trim()) sortie.push({ cle: 'article', libelle: `Article fournisseur : contient « ${c.article.trim()} »` });
  if (c.fournisseurs.length) sortie.push({ cle: 'fournisseurs', libelle: `Fournisseur : ${c.fournisseurs.map((id) => lettres.get(id)?.lettre ?? '?').sort().join(', ')}` });
  if (c.depuisDu || c.depuisAu) sortie.push({ cle: 'depuis', libelle: `Depuis : ${intervalleDates(c.depuisDu, c.depuisAu)}` });
  if (c.avantDe || c.avantA) sortie.push({ cle: 'avant', libelle: `Prix facturé : ${intervalle(c.avantDe, c.avantA, ' €')}` });
  if (c.obtenuDe || c.obtenuA) sortie.push({ cle: 'obtenu', libelle: `Prix convenu : ${intervalle(c.obtenuDe, c.obtenuA, ' €')}` });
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
    case 'depuis': return { ...c, depuisDu: '', depuisAu: '' };
    case 'avant': return { ...c, avantDe: '', avantA: '' };
    case 'obtenu': return { ...c, obtenuDe: '', obtenuA: '' };
    case 'jeu': return { ...c, jeuDe: '', jeuA: '' };
    case 'jeuMoyen': return { ...c, jeuMoyenDe: '', jeuMoyenA: '' };
    default: return c;
  }
}

// ------------------------------------------------------------------ Le tri
/** Les colonnes du tableau (id = tri et groupe de la fenêtre « Filtres »). Les deux « En jeu » ont chacune leur en-tête (plus de sur-titre, retouche du 03/12/2026). */
export const COLONNES = Object.freeze([
  Object.freeze({ id: 'article', libelle: 'Article fournisseur' }), Object.freeze({ id: 'fournisseur', libelle: 'Fourn.' }),
  Object.freeze({ id: 'prix_reference', libelle: 'Prix de réf.', droite: true, sansTri: true, sansFiltre: true }), Object.freeze({ id: 'prix_avant', libelle: 'Prix facturé', droite: true }),
  Object.freeze({ id: 'prix_obtenu', libelle: MOTS.prixConvenu, droite: true }), Object.freeze({ id: 'somme_remboursee', libelle: MOTS.sommeRemboursee, droite: true, sansTri: true, sansFiltre: true }),
  Object.freeze({ id: 'en_jeu', libelle: 'En jeu / an (dernier prix)', titre: 'En jeu / an', sous: 'dernier prix', droite: true }), Object.freeze({ id: 'en_jeu_moyen', libelle: 'En jeu / an (prix moyen)', titre: 'En jeu / an', sous: 'prix moyen', droite: true }),
  Object.freeze({ id: 'depuis', libelle: 'Depuis' }), Object.freeze({ id: 'etat', libelle: 'État' }), Object.freeze({ id: 'action', libelle: 'Action', sansTri: true, sansFiltre: true }),
]);
/** Les critères du menu « Trier par » (le critère de départ d'abord) : id, libellé, sens de départ. */
export const CRITERES_TRI = Object.freeze([
  Object.freeze({ id: 'en_jeu', libelle: 'En jeu au dernier prix', sens: 'desc' }), Object.freeze({ id: 'en_jeu_moyen', libelle: 'En jeu au prix moyen', sens: 'desc' }),
  Object.freeze({ id: 'depuis', libelle: 'Depuis', sens: 'asc' }), Object.freeze({ id: 'article', libelle: 'Article fournisseur', sens: 'asc' }), Object.freeze({ id: 'fournisseur', libelle: 'Fournisseur', sens: 'asc' }),
  Object.freeze({ id: 'etat', libelle: 'État', sens: 'asc' }), Object.freeze({ id: 'prix_avant', libelle: 'Prix facturé', sens: 'desc' }), Object.freeze({ id: 'prix_obtenu', libelle: 'Prix convenu', sens: 'asc' }),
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

const ORDRE_ETAT = Object.freeze(Object.fromEntries(ETATS_DISCUSSION.map((e, i) => [e, i])));
/** La valeur triée d'une ligne pour un critère ; null = « sans valeur » (la ligne va TOUJOURS en bas, quel que soit le sens). */
function valeurTri(l, critere, lettres) {
  switch (critere) {
    case 'en_jeu': return enJeuDe(l, false).nombre;
    case 'en_jeu_moyen': return enJeuDe(l, true).nombre;
    case 'depuis': return l.depuis;
    case 'article': return sansAccents(nomArticle(l));
    case 'fournisseur': return lettres.get(l.fournisseur_id)?.lettre ?? 'ZZZ';
    case 'etat': return ORDRE_ETAT[l.etat_discussion] ?? 9;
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
/** « 5 à traiter · 7 en cours » : à traiter = « À négocier » + « En discussion » (le MÊME nombre que le nombre jaune du menu, v_negociations_a_traiter) ; en cours = à négocier, en discussion ou accord obtenu (la liste entière, avant filtres). */
export function compteursListe(lignes) {
  const aTraiter = (lignes ?? []).filter((l) => ETATS_DISCUSSION_A_TRAITER.includes(l.etat_discussion)).length;
  const enCours = (lignes ?? []).filter((l) => ETATS_DISCUSSION_EN_COURS.includes(l.etat_discussion)).length;
  return { aTraiter, enCours };
}
export const texteCompteur = ({ aTraiter, enCours }) => `${aTraiter} à traiter · ${enCours} en cours`;
/** Quand le filtre État ne montre que des états fermés (Terminée, Refusée) : « 3 lignes fermées » sous le titre (dessin v3b, page 11) ; sinon null (le compteur habituel). */
export function texteLignesFermees(criteres, nombre) {
  const e = criteres?.etats ?? [];
  if (!e.length || !e.every((x) => !ETATS_DISCUSSION_EN_COURS.includes(x))) return null;
  return `${nombre} ${nombre === 1 ? 'ligne fermée' : 'lignes fermées'}`;
}
/** Écran « rien en cours » : « 3 lignes terminées ou refusées sont cachées par le filtre État. » */
export const texteFermeesCachees = (n) => (n === 1 ? '1 ligne fermée (terminée ou refusée) est cachée par le filtre État.' : `${n} lignes fermées (terminées ou refusées) sont cachées par le filtre État.`);
/** Titre de la légende des fournisseurs (dessin v3b) ; sans dépenses lues, l'ordre alphabétique est dit. */
export const titreLegende = (surPeriodeTexte, secours) => (secours ? 'Les fournisseurs de cette liste, par ordre alphabétique :' : `Les fournisseurs de cette liste, classés par dépense ${surPeriodeTexte} :`);
/** Sous le tableau : « 6 lignes · 2 autres cachées par le filtre État ». Les lignes cachées par un autre filtre sont dites aussi (« cachées par les filtres »). */
export function textePied(total, affichees, criteres, ligneSeule = false) {
  const n = affichees;
  const base = `${n} ${n === 1 ? 'ligne' : 'lignes'}`;
  if (ligneSeule) return base; // D3 : ligne ouverte depuis Prix et hausses, les autres ne sont pas cachées par un filtre État : on ne le dit pas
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
  const personne = (v) => (v ? parQui(v, '').replace(/^par /, '') : '');
  const remarque = (l) => [enJeuDe(l, false).raison && enJeuDe(l, false).nombre === null ? `Dernier prix : ${enJeuDe(l, false).raison}` : '', enJeuDe(l, true).raison && enJeuDe(l, true).nombre === null ? `Prix moyen : ${enJeuDe(l, true).raison}` : '',
    l.manque_discussion ? 'Facture d’origine, prix de référence et somme remboursée : pas disponibles pour l’instant' : prixReferenceActuel(l).montant === null ? (l.etat_discussion === 'terminee' ? 'Prix de référence : remplacée par une décision plus récente' : 'Prix de référence : pas encore de prix de référence (aucun prix accepté ni convenu)') : ''].filter(Boolean).join(' ; ');
  return {
    nom: 'negociations',
    // Les colonnes nouvelles sont aux places des six colonnes « contestation » d'avant (« Type » est retirée) ; « Quantité », « Contacté le » et « Contacté par » sont à la fin.
    entetes: ['Article fournisseur', 'Référence', 'Fournisseur (lettre)', 'Fournisseur', 'État', 'Depuis', 'Résultat noté le', 'Noté par', 'Dernier prix facturé', 'Date du dernier prix facturé', 'Prix moyen sur 12 mois', 'Mois couverts',
      'Prix convenu', 'Accord valable jusqu’au', 'Note', 'En jeu sur un an : au dernier prix', 'En jeu sur un an : au prix moyen', 'En jeu : nature', 'Remarque',
      'Facture d’origine', 'Date de la facture', 'Prix de référence', 'Prix facturé sur la facture d’origine', 'Écart demandé', 'Somme remboursée', 'Quantité', 'Contacté le', 'Contacté par', 'Prix de référence avant la négociation', 'Note de suivi'],
    lignes: (lignes ?? []).map((l) => [nomArticle(l), l.reference_fournisseur ?? '', lettres.get(l.fournisseur_id)?.lettre ?? '', l.fournisseur, LIBELLES_ETAT_DISCUSSION[l.etat_discussion] ?? l.etat_discussion, date(l.depuis),
      date(jourSeul(l.saisi_le)), personne(l.saisi_par), num(l.prix_avant), date(l.date_avant), num(l.prix_moyen_avant), num(l.mois_couverts_avant ?? l.mois_couverts),
      num(l.prix_obtenu), date(l.date_fin), l.note ?? '', num(l.en_jeu_an), num(l.en_jeu_an_moyen), l.genre_en_jeu === 'economies' ? 'économies' : l.genre_en_jeu === 'surcout' ? 'surcoût' : '',
      remarque(l),
      l.facture_origine_id ? numeroFacture(l.facture_origine_numero) : '', date(l.facture_origine_date), num(prixReferenceActuel(l).montant), num(l.prix_facture_origine), num(l.ecart_demande), num(l.somme_remboursee),
      num(l.quantite_origine), date(jourSeul(l.contacte_le)), personne(l.contacte_par), num(l.prix_reference_garde), noteSuiviVisible(l) ?? '']),
    jour,
  };
}
