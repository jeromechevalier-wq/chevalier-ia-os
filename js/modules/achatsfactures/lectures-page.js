// PERF1 · P5 (16/12/2026) : le « plan de lectures » de la page d'une facture (Examiner). Fichier PUR, partagé par l'écran ET par le serveur (action de lecture `page_facture`
// de la porte, functions/src/base/page-facture.js ; copié tel quel par scripts/preparer-fonctions.js, comme les compteurs du menu). Il ne décide RIEN de métier : il dit
// seulement QUELLES lectures la page fait, tour par tour, d'après ce qui a déjà été lu. Les valeurs dérivées (SIREN affiché, n° de TVA de l'UE, voisines, candidats
// « même contenu », dépassements, petits bandeaux) sont calculées avec les MÊMES fonctions que l'écran, importées, jamais réécrites ; les tables et colonnes viennent des
// mêmes constantes (logique.js et voisins), jamais recopiées.
// Un écart entre ce plan et la page ne peut jamais afficher une donnée fausse : une lecture que le plan n'a pas faite (ou faite autrement) est simplement relue par la page
// (réserve de lectures, page-rapide.js) ; elle coûte une requête. Le test T-PLAN (tests/achatsfactures-donnees.test.js) vérifie qu'il n'y en a aucune.
import {
  TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES, COLONNES_LIGNES_CONTENU, PAQUET_LIGNES, VUE_IBANS_RECONNUS, COLONNES_VUE_RECONNUS, PAQUET_ORIGINES_IBAN, COLONNES_ORIGINES_IBAN,
  VUE_POINTS_ACQUITTES, COLONNES_POINTS_ACQUITTES, VUE_BONS_DEJA, COLONNES_BONS_DEJA,
  COLONNES_FACTURE_EXAMINER, COLONNES_LIEES, COLONNES_CHANTIERS_EXAMINER, COLONNES_CHANTIER_NOM, COLONNES_AGENCES_EXAMINER, TABLE_FOURNISSEURS, COLONNES_FOURNISSEURS, TABLE_LIGNES_FACTURE,
  COLONNES_LIGNE, VUE_REPRISE, COLONNES_REPRISE, TABLE_REPERES, COLONNES_REPERES, TRI_REPERES, COLONNES_LIGNES_ARTICLES, VUE_ARTICLES_NATURE, COLONNES_ARTICLES_NATURE, TABLE_RAPPROCHEMENTS, COLONNES_RAPPROCHEMENTS,
  TABLE_ARTICLES_REFERENCE, COLONNES_ARTICLES_REFERENCE, VUE_LIENS_ARTICLES, COLONNES_LIENS_ARTICLES, VUE_ETAT_IA, COLONNES_ETAT_IA, VUE_REJETS, COLONNES_REJET, VUE_COMPTAGE, VUE_AGENCE_POSEE, COLONNES_AGENCE_POSEE, COLONNES_COMPTAGE,
  VUE_AGENCE_LUE, COLONNES_AGENCE_LUE, VUE_A_RECLAMER, TABLE_MEME_REFUS,
  VUE_SUPPRIMES, COLONNES_SUPPRIMES, TRI_SUPPRIMES,
} from './logique.js';
import { TABLE_FOURNISSEURS_ESSAI, COLONNES_ESSAI, VUE_FACTURES_TEST, COLONNES_FACTURES_TEST } from '../achatscommun/base-supabase.js';
import { sirenDe, tvaUeDe, cleNomFournisseur, candidatsContenu, cleDoublon, numeroNormalise, numerosDe, numerosSansSiren, peutAvoirRefusMeme, saisieSansNumero, sansNumeroNiRib, preuveNomSeul, aUnIbanAComparer } from './controles.js';
import { LIMITE_HISTORIQUE } from './pastilles.js';
import { factureAffichee, VUE_ETAT, COLONNES_ETAT, VUE_LIGNES_DETAIL, COLONNES_LIGNES_DETAIL, VUE_HISTORIQUE, COLONNES_HISTORIQUE, VUE_VIGUEUR, COLONNES_VIGUEUR, VUE_DOUBLONS, COLONNES_DOUBLONS,
  TRI_HISTORIQUE_FACTURE as TRI_CORRECTIONS } from './corrections-donnees.js';
import { VUE_HISTORIQUE_FACTURE, VUE_HISTORIQUE_TOTAL, COLONNES_HISTORIQUE_FACTURE, COLONNES_HISTORIQUE_TOTAL, TRI_HISTORIQUE_FACTURE } from './historique-facture-logique.js';
import { VUE_ENDROITS, VUE_LIGNES as VUE_LIGNES_AFFECTEES, COLONNES_ENDROITS, COLONNES_LIGNES_AFFECTEES, TRI_ENDROITS, TRI_LIGNES_AFFECTEES, VUE_PROPOSITIONS, COLONNES_PROPOSITIONS, TRI_PROPOSITIONS,
  VUE_PROPOSITION_FACTURE, COLONNES_PROPOSITION_FACTURE, TRI_PROPOSITION_FACTURE, VUE_LIENS_FACTURE, COLONNES_LIENS_FACTURE } from './affectation-donnees.js';
import { VUE_COMPTE_BL, COLONNES_COMPTE_BL, VUE_RAPPROCHEMENT, COLONNES_RAPPROCHEMENT, VUE_BL_ENDROITS, COLONNES_BL_ENDROITS, VUE_TYPES_BL, lecturesTypes, VUE_ECRITURES_BL, lecturesEcritures, VUE_BL_HABITUDES, COLONNES_BL_HABITUDES } from './bl-donnees.js';
import { LECTURES_NOMS_COURTS, FILTRES_NOMS_COURTS } from '../achatscommun/noms-courts.js';
import { enDepassement } from '../achatscommun/contestations.js';
import { VUE_LIGNES_PRIX_REFERENCE, COLONNES_LIGNES_PRIX_REFERENCE, VUE_CONTESTATIONS as VUE_SUIVIS_CORRECTION } from '../achatscommun/contestations-donnees.js';
import { enDiscussion, petitsBandeaux, bandeauxFacture } from '../achatscommun/a-negocier.js';
import { VUE_DISCUSSIONS, COLONNES_DISCUSSIONS, VUE_DISCUSSIONS_SUIVI, COLONNES_SUIVI, COLONNES_DECISIONS_ECRAN, avecSuivis, suivisDeLignes } from '../achatscommun/a-negocier-donnees.js';
import { COLONNES_SUIVIS_CORRECTION, TRI_SUIVIS_CORRECTION } from '../achatscommun/correction-suivis.js';
import { VUE_NEGOCIATIONS, VUE_FACTURES_FOURNISSEURS, COLONNES_FACTURES_LETTRES, TRI_FACTURES_LETTRES } from '../achatscommun/negociations-donnees.js';

/** Le nom de l'action de lecture de la porte (route POST /action/page_facture). */
export const ACTION_PAGE_FACTURE = 'page_facture';
/** Au plus ce nombre de tours (la plus longue chaîne : facture → lignes → natures → rapprochements → articles internes ; et facture → dépassements → négociations → … → lettres). */
export const TOURS_MAX = 5;

// ---------------------------------------------------------------- voisines (venues de donnees-examiner.js, utilisées par l'écran ET par le plan)
/** N° de TVA de l'UE d'une analyse, null s'il n'y en a pas ou si l'analyse est illisible. */
const tvaUeSure = (e) => { try { return tvaUeDe({ fournisseur: e?.fournisseur }) ?? null; } catch { return null; } };
/** Fournisseur de l'UE : les factures lues (même nom) gardées pour « Doublon » et « IBAN » (sans SIREN, même nom exact, même n° de TVA ou sans n° lu). */
export const voisinesMemeTvaUe = (lignes, tva, nom) => lignes.filter((a) => !a.fournisseur_siren && cleNomFournisseur(a.fournisseur) === cleNomFournisseur(nom) && [tva, null].includes(tvaUeSure(a.extraction)))
  .map(({ extraction: e, ...a }) => (tvaUeSure(e) ? { ...a, tva_ue: tva } : a));
/** « Même contenu » d'un fournisseur sans SIREN : les factures lues de même nom exact (majuscules et espaces mis à part), elles aussi sans SIREN. */
export const voisinesMemeNom = (lignes, nom) => { const cle = cleNomFournisseur(nom); return lignes.filter((a) => !a.fournisseur_siren && cleNomFournisseur(a.fournisseur) === cle); };

/**
 * Contrôles 0 (22/12/2026) : la lecture CIBLÉE du contrôle « Doublon », faite seulement quand le fournisseur a 500 factures ou plus (la lecture « voisines » est alors coupée) :
 * les factures du même fournisseur (même SIREN ; fournisseur de l'UE : même nom) qui portent la même clé (`cleDoublon` : même n° normalisé, sinon même TTC et même date), 500 au plus.
 * Descripteur `{ table, colonnes, filtres, tri, tailleLot, pagesMax }`, ou null (rien à comparer, ou fournisseur inconnu : le contrôle ne lit rien). Partagé par le plan, l'écran et le
 * serveur (`page_facture`) : la réserve de lectures reconnaît la même requête. L'index unique (espace, SIREN, n° normalisé) de la base la rend rapide : aucune migration.
 */
export function lectureMemeCleDoublon(f, fid = f?.id, { cleVide = false, numero = null } = {}) {
  const cle0 = cleDoublon(f ?? {});
  // `numero` (CO-21, relecture Fable) : un AUTRE numéro de la facture (son numéro affiché normalisé, quand il diffère de sa clé) : même lecture, sur ce numéro-là.
  const cle = numero && cle0?.numero ? { numero } : cle0;
  if (!cle || (cleVide && !cle.numero)) return null;
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  const tva = siren ? null : tvaUeDe(f.extraction);
  let base;
  if (siren) base = { colonnes: COLONNES_LIEES, filtres: [['fournisseur_siren', 'eq', siren]] };
  else if (tva && cleNomFournisseur(f.fournisseur)) base = { colonnes: [...COLONNES_LIEES, 'extraction'], filtres: [['fournisseur', 'ilike', String(f.fournisseur)]] };
  else return null;
  // `cleVide` (relecture Fable, constat 1) : les factures du fournisseur dont la colonne `numero_normalise` (clé d'identité) est VIDE ; le contrôle compare alors leur numéro
  // affiché (`numeroDeVoisine`) : elles sont gardées en code par `memesDoublonLues`. Cas réel : numéro non lu puis corrigé vers un numéro déjà pris (074, l'identité garde sa clé vide).
  const parCle = cleVide ? [['numero_normalise', 'is', null]] : cle.numero ? [['numero_normalise', 'eq', cle.numero]] : [['montant_ttc', 'eq', String(cle.ttc)], ['date_facture', 'eq', String(cle.date)]];
  return { table: TABLE_FACTURES, colonnes: base.colonnes, filtres: [...base.filtres, ...parCle, ['id', 'neq', String(fid)]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1, ...(cleVide ? { cleVide: true } : {}) };
}
/** Les numéros de la facture comparés par le « Doublon » (CO-21) : sa clé, puis son numéro affiché normalisé s'il diffère (`numerosDe`). */
const numerosLus = (f) => { const x = f?.extraction_erreur ? null : f?.extraction; return numerosDe(f ?? {}, x); };
/**
 * Les lectures ciblées du « Doublon », dans cet ordre : une par numéro de la facture (sa clé, puis son numéro affiché s'il diffère : CO-21), sinon même TTC et même date ;
 * puis, quand la clé est un numéro, la lecture « clé vide » (marquée `cleVide`). Liste vide : rien à lire.
 * Limite (CO-21) : une voisine dont seul le numéro AFFICHÉ correspond (sa clé est un autre numéro, non vide) n'est pas atteinte par un filtre sur `numero_normalise` : elle n'est vue
 * que dans la liste et par la lecture des 500 dernières factures du fournisseur (`docs/modules-achats.md`).
 */
export function lecturesDoublon(f, fid = f?.id) {
  const cle = cleDoublon(f ?? {});
  if (!cle) return [];
  const autres = cle.numero ? numerosLus(f).filter((n) => n !== cle.numero) : [];
  return [lectureMemeCleDoublon(f, fid), ...autres.map((n) => lectureMemeCleDoublon(f, fid, { numero: n })), lectureMemeCleDoublon(f, fid, { cleVide: true })].filter(Boolean);
}
/**
 * Les lignes lues par `lecturesDoublon`, prêtes pour l'option `memesDoublon` : `lignes` (même numéro : toutes les lectures sans `cleVide`, réunies) puis `vides` (clé vide, gardées si leur
 * numéro affiché normalisé vaut un des numéros de la facture, CO-21), sans doublon d'identifiant ;
 * fournisseur de l'UE : mêmes règles que `voisinesMemeTvaUe`. Une des deux lectures absente (échec) ou de 500 lignes ou plus : null (contrôle non fait, jamais vert).
 */
export function memesDoublonLues(lignes, f, vides = []) {
  if (!Array.isArray(lignes) || lignes.length >= LIMITE_HISTORIQUE || !Array.isArray(vides) || vides.length >= LIMITE_HISTORIQUE) return null;
  const cle = cleDoublon(f);
  const numeros = cle?.numero ? numerosLus(f) : [];
  const vus = new Set();
  const toutes = [...lignes, ...vides.filter((a) => !a.numero_normalise && numeros.includes(numeroNormalise(a.numero)))].filter((a) => (vus.has(a.id) ? false : (vus.add(a.id), true)));
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  return siren ? toutes : voisinesMemeTvaUe(toutes, tvaUeDe(f.extraction), f.fournisseur);
}

/**
 * FOU1 (22/12/2026) : facture sans SIREN ni n° de TVA de l'UE : une lecture par numéro (`numerosSansSiren` : 2 au plus) parmi TOUTES les factures de l'espace, 500 au plus. Liste vide :
 * rien à lire. Une facture dont la clé `numero_normalise` est vide n'est pas cherchée (docs/modules-achats.md). Les mêmes requêtes pour le plan et la page.
 */
export const lecturesMemeNumero = (f, fid = f?.id) => numerosSansSiren(f).map((n) => (
  { table: TABLE_FACTURES, colonnes: COLONNES_LIEES, filtres: [['numero_normalise', 'eq', n], ['id', 'neq', String(fid)]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 }));

/**
 * « Fournisseur reconnu au seul nom » quand la lecture « même nom » est coupée (500 factures ou plus) : deux lectures bornées la remplacent, les mêmes pour le plan et pour la fiche.
 * D'abord les factures acceptées de ce nom qui ont un SIREN (500 suffisent pour trouver une preuve), puis celles de ce nom qui portent un AUTRE SIREN que la preuve.
 * `neq` écarte aussi les SIREN vides (`neq ''` : tous les SIREN renseignés).
 */
const lectureNom = (f, fid, filtres) => ({ table: TABLE_FACTURES, colonnes: COLONNES_LIEES, filtres: [['fournisseur', 'ilike', String(f.fournisseur)], ...filtres, ['id', 'neq', String(fid)]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 });
export const lectureNomPreuves = (f, fid = f?.id) => lectureNom(f, fid, [['statut', 'eq', 'acceptee'], ['fournisseur_siren', 'neq', '']]);
export const lectureNomAutres = (f, siren, fid = f?.id) => lectureNom(f, fid, [['fournisseur_siren', 'neq', siren]]);

// ---------------------------------------------------------------- le plan
const paquets = (liste, taille) => { const r = []; for (let i = 0; i < liste.length; i += taille) r.push(liste.slice(i, i + taille)); return r; };
const propres = (ids) => [...new Set((ids ?? []).filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];

/** Les options d'un descripteur, telles que `lire` les reçoit (sans le nom interne). */
export function optionsDe(d) {
  const o = { colonnes: [...d.colonnes], filtres: (d.filtres ?? []).map((f) => [...f]), tri: (d.tri ?? []).map((t) => (typeof t === 'string' ? t : { ...t })) };
  if (d.tailleLot !== undefined) o.tailleLot = d.tailleLot;
  if (d.pagesMax !== undefined) o.pagesMax = d.pagesMax;
  return o;
}

/**
 * Les lectures du tour suivant : descripteurs `{ nom, table, colonnes, filtres, tri, tailleLot?, pagesMax? }`, d'après `resultats` (Map nom → { lignes } si la lecture a réussi,
 * { echec: true } si elle a échoué, a été omise ou est coupée). Liste vide = fini. `nom` est un nom interne, unique, stable (deux noms peuvent porter la même lecture : la page la
 * fait alors deux fois). Une lecture dont une lecture préalable a échoué n'est jamais demandée (la page ne la ferait pas non plus).
 */
export function etapeSuivante(factureId, resultats) {
  const id = String(factureId);
  const R = resultats instanceof Map ? resultats : new Map();
  const toutes = [];
  const ajouter = (nom, table, opts) => { toutes.push({ nom, table, ...opts }); };
  const lu = (nom) => R.has(nom);
  const ok = (nom) => { const r = R.get(nom); return r && !r.echec && Array.isArray(r.lignes) ? r.lignes : null; };

  // Tour 1 : la facture et l'état de ses corrections (lireFacture).
  ajouter('facture', TABLE_FACTURES, { colonnes: COLONNES_FACTURE_EXAMINER, filtres: [['id', 'eq', id]], tri: ['id'] });
  ajouter('etat', VUE_ETAT, { colonnes: COLONNES_ETAT, filtres: [['facture_id', 'eq', id]], tri: ['facture_id'] });
  if (!lu('facture') || !lu('etat')) return aFaire(toutes, R);
  const ligne = ok('facture')?.[0];
  if (!ligne) return aFaire(toutes, R); // facture introuvable ou illisible : la page s'arrête là
  const lignesEtat = ok('etat');
  const fiche = lignesEtat ? lignesEtat.find((x) => String(x.facture_id) === id && 'siren_saisi_a_la_main' in x) ?? null : null;
  const correction = { disponible: lignesEtat === null ? 'panne' : fiche ? 'ok' : 'absente', fiche };
  const f = factureAffichee(ligne, correction);
  const fid = f.id;
  const parFacture = [['facture_id', 'eq', fid]];

  // Tour 2 : tout ce qui se lit dès que la facture est là.
  if (f.chantier_id) ajouter('chantier', TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIER_NOM, filtres: [['id', 'eq', f.chantier_id]], tri: ['id'] });
  ajouter('historique', VUE_HISTORIQUE_FACTURE, { colonnes: COLONNES_HISTORIQUE_FACTURE, filtres: parFacture, tri: TRI_HISTORIQUE_FACTURE });
  ajouter('affectation_endroits', VUE_ENDROITS, { colonnes: COLONNES_ENDROITS, filtres: [['facture_id', 'eq', fid]], tri: TRI_ENDROITS });
  ajouter('affectation_lignes', VUE_LIGNES_AFFECTEES, { colonnes: COLONNES_LIGNES_AFFECTEES, filtres: parFacture, tri: TRI_LIGNES_AFFECTEES });
  ajouter('affectation_propositions', VUE_PROPOSITIONS, { colonnes: COLONNES_PROPOSITIONS, filtres: parFacture, tri: TRI_PROPOSITIONS }); // AF5a (136) : le chantier lu sur chaque bon
  ajouter('affectation_proposition_facture', VUE_PROPOSITION_FACTURE, { colonnes: COLONNES_PROPOSITION_FACTURE, filtres: parFacture, tri: TRI_PROPOSITION_FACTURE }); // 166 : le chantier lu en tête d'une facture sans bon
  // 178 : l'étoile de chaque texte lu (chantiers ; agence sauf facture rejetée) : mêmes lectures que lireLiensFacture.
  const liensDe = (caseCode) => ({ colonnes: COLONNES_LIENS_FACTURE, filtres: [['facture_id', 'eq', fid], ['case_code', 'eq', caseCode]], tri: ['endroit'] });
  ajouter('liens_ia_chantier', VUE_LIENS_FACTURE, liensDe('chantier'));
  if (f.statut !== 'refusee') ajouter('liens_ia_agence', VUE_LIENS_FACTURE, liensDe('agence'));
  ajouter('depassements', VUE_LIGNES_PRIX_REFERENCE, { colonnes: COLONNES_LIGNES_PRIX_REFERENCE, filtres: parFacture, tri: ['position', 'ligne_id'] });
  const parOrigine = [['facture_origine_id', 'eq', String(fid)]];
  ajouter('discussions_facture', VUE_DISCUSSIONS, { colonnes: COLONNES_DISCUSSIONS, filtres: parOrigine, tri: ['decision_id'] });
  ajouter('suivis_facture', VUE_DISCUSSIONS_SUIVI, { colonnes: COLONNES_SUIVI, filtres: parOrigine, tri: ['decision_id'] });
  ajouter('lignes', TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNE, filtres: parFacture, tri: ['position'] });
  // PR 12c-2 : les repères actifs de la facture (cadres du PDF) : une seule lecture, quel que soit leur nombre ; table absente (base arrêtée avant 127) : lecture omise, la page le tient pour « aucun repère ».
  ajouter('reperes', TABLE_REPERES, { colonnes: COLONNES_REPERES, filtres: [['facture_id', 'eq', fid], ['archive_le', 'is', null]], tri: TRI_REPERES });
  const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
  const tva = tvaUeDe(f.extraction);
  const nomCle = cleNomFournisseur(f.fournisseur);
  const lot = { tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 };
  if (siren) ajouter('voisines', TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['fournisseur_siren', 'eq', siren], ['id', 'neq', fid]], tri: ['id'], ...lot });
  else if (tva && nomCle) ajouter('voisines', TABLE_FACTURES, { colonnes: [...COLONNES_LIEES, 'extraction'], filtres: [['fournisseur', 'ilike', String(f.fournisseur)], ['id', 'neq', fid]], tri: ['id'], ...lot });
  ajouter('chantiers', TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS_EXAMINER, tri: ['id'] });
  ajouter('agences', TABLE_AGENCES, { colonnes: COLONNES_AGENCES_EXAMINER, tri: ['id'] });
  ajouter('fiches', TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEURS, tri: ['id'] });
  ajouter('essais', TABLE_FOURNISSEURS_ESSAI, { colonnes: COLONNES_ESSAI, tri: ['id'] });
  ajouter('test_facture', VUE_FACTURES_TEST, { colonnes: COLONNES_FACTURES_TEST, filtres: parFacture, tri: ['facture_id'] });
  if (f.statut === 'a_valider') ajouter('reprise', VUE_REPRISE, { colonnes: COLONNES_REPRISE, filtres: parFacture, tri: ['facture_id'] });
  // Spec 10, PR 10d : l'état calculé (étiquette d'état de la fiche, C8) et, pour une facture rejetée seulement, son rejet (bandeau « Rejetée », C9).
  ajouter('etat_ia', VUE_ETAT_IA, { colonnes: COLONNES_ETAT_IA, filtres: parFacture, tri: ['facture_id'] });
  if (f.statut === 'refusee') ajouter('rejet', VUE_REJETS, { colonnes: COLONNES_REJET, filtres: parFacture, tri: ['facture_id'] });
  // A4 : « Cette facture compte … depuis le … » (vue 145) ; une facture rejetée n'a pas de phrase (la vue ne la porte pas).
  else ajouter('comptage', VUE_COMPTAGE, { colonnes: COLONNES_COMPTAGE, filtres: parFacture, tri: ['facture_id'] });
  // 198 (R9d) : le « Oui » en vigueur (lireMemeConfirmee, donnees-examiner.js), pour une facture pas encore comptée.
  if (f.statut !== 'acceptee') ajouter('meme_confirmee', 'v_factures_meme_confirmees', { colonnes: ['manuelle_id', 'autre_id', 'confirme_le', 'a_defaire', 'date_facture', 'montant_ht', 'montant_ttc'], filtres: [['autre_id', 'eq', fid]], tri: ['manuelle_id'] });
  if (f.statut !== 'refusee') ajouter('agence_posee', VUE_AGENCE_POSEE, { colonnes: COLONNES_AGENCE_POSEE, filtres: parFacture, tri: ['facture_id'] }); // 175 : qui a posé l'agence
  if (f.statut === 'a_valider') ajouter('agence_lue', VUE_AGENCE_LUE, { colonnes: COLONNES_AGENCE_LUE, filtres: parFacture, tri: ['facture_id'] }); // 177 : l'agence que la mémoire propose
  ajouter('points_acquittes', VUE_POINTS_ACQUITTES, { colonnes: COLONNES_POINTS_ACQUITTES, filtres: parFacture, tri: ['id'] }); // Acquitter 2 (142)
  if (aUnIbanAComparer(f)) ajouter('ibans_acquittes', VUE_POINTS_ACQUITTES, { colonnes: ['id', 'facture_id', 'controle'], filtres: [['controle', 'eq', 'iban']], tri: ['id'] }); // 29/12/2026
  ajouter('bons_deja', VUE_BONS_DEJA, { colonnes: COLONNES_BONS_DEJA, filtres: parFacture, tri: ['facture_id', 'bon_numero', 'bl_recu_id'] }); // 179
  LECTURES_NOMS_COURTS.forEach((x, i) => ajouter(`noms_courts_${i}`, x.table, { colonnes: x.colonnes, filtres: FILTRES_NOMS_COURTS, tri: ['id'] }));
  if (correction.disponible === 'ok') {
    ajouter('corr_lignes', VUE_LIGNES_DETAIL, { colonnes: COLONNES_LIGNES_DETAIL, filtres: parFacture, tri: ['position'] });
    ajouter('corr_historique', VUE_HISTORIQUE, { colonnes: COLONNES_HISTORIQUE, filtres: parFacture, tri: TRI_CORRECTIONS });
    ajouter('corr_vigueur', VUE_VIGUEUR, { colonnes: COLONNES_VIGUEUR, filtres: parFacture, tri: ['ligne_id', 'champ'] });
    ajouter('corr_doublons', VUE_DOUBLONS, { colonnes: COLONNES_DOUBLONS, filtres: parFacture, tri: ['autre_facture_id'] });
    ajouter('corr_suivis_lignes', VUE_SUIVIS_CORRECTION, { colonnes: COLONNES_SUIVIS_CORRECTION, filtres: parFacture, tri: TRI_SUIVIS_CORRECTION });
    ajouter('corr_discussions', VUE_DISCUSSIONS, { colonnes: COLONNES_DISCUSSIONS, filtres: parOrigine, tri: ['decision_id'] });
    ajouter('corr_suivis', VUE_DISCUSSIONS_SUIVI, { colonnes: COLONNES_SUIVI, filtres: parOrigine, tri: ['decision_id'] });
  }
  ajouter('natures_lignes', TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNES_ARTICLES, filtres: parFacture, tri: ['position'] });
  const cleIban = siren ? ['fournisseur_siren', 'eq', siren] : tva ? ['fournisseur_tva_ue', 'eq', tva] : null;
  if (cleIban) ajouter('ibans', VUE_IBANS_RECONNUS, { colonnes: COLONNES_VUE_RECONNUS, filtres: [cleIban], tri: ['id'] });
  if (!siren && !tva && nomCle) ajouter('voisines_nom', TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['fournisseur', 'ilike', String(f.fournisseur)], ['id', 'neq', fid]], tri: ['id'], ...lot });

  // A4 (196) : saisie sans PDF, ses voisines de même TTC et même date ; et, pour une facture sans numéro, les « Non, ce sont deux factures » (lireFacture).
  if (!f.extraction_erreur && (!f.extraction || f.extraction.numero_saisi_a_la_main)) {
    ajouter('sans_pdf', VUE_A_RECLAMER, { colonnes: ['facture_id'], filtres: [['a_reclamer', 'eq', true], ['facture_id', 'eq', fid]], tri: ['facture_id'] });
    if (f.statut === 'a_valider' && ok('sans_pdf')?.length && saisieSansNumero({ ...f, sans_pdf: true }) && f.montant_ttc != null && f.date_facture) ajouter('memes_saisies', TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['montant_ttc', 'eq', f.montant_ttc], ['date_facture', 'eq', f.date_facture], ['id', 'neq', fid]], tri: ['id'], ...lot });
  }
  if (f.statut === 'a_valider' && peutAvoirRefusMeme(f)) for (const colonne of ['manuelle_id', 'autre_id']) ajouter(`refus_${colonne}`, TABLE_MEME_REFUS, { colonnes: ['manuelle_id', 'autre_id'], filtres: [[colonne, 'eq', fid]], tri: ['manuelle_id', 'autre_id'] });
  lecturesMemeNumero(f, fid).forEach(({ table, ...l }, i) => ajouter(`meme_numero_${i}`, table, l)); // FOU1 : « Doublon » d'une facture sans SIREN
  // 206 : les pièces supprimées (la page y lit si « Supprimer », tout en bas, est proposé : lireSupprimes, donnees.js).
  ajouter('supprimes', VUE_SUPPRIMES, { colonnes: COLONNES_SUPPRIMES, tri: TRI_SUPPRIMES });
  // 157 : l'étape « Bons de livraison » (lireBons, bl-donnees.js), en dernier : si le serveur manque de temps, c'est elle qui est omise, jamais la facture.
  ajouter('bl_compte', VUE_COMPTE_BL, { colonnes: COLONNES_COMPTE_BL, filtres: parFacture, tri: ['facture_id'] });
  ajouter('bl_rapprochement', VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres: parFacture, tri: ['bon_numero'] });
  ajouter('bl_endroits', VUE_BL_ENDROITS, { colonnes: COLONNES_BL_ENDROITS, filtres: parFacture, tri: ['position'] });
  ajouter('bl_habitudes', VUE_BL_HABITUDES, { colonnes: COLONNES_BL_HABITUDES, filtres: parFacture, tri: ['ligne_id'] }); // 225

  // L'historique : le total seulement après les événements lus.
  if (ok('historique')) ajouter('historique_total', VUE_HISTORIQUE_TOTAL, { colonnes: COLONNES_HISTORIQUE_TOTAL, filtres: parFacture, tri: ['facture_id'] });

  // L'étiquette « Article » des lignes (lireNaturesLignes) : natures, puis rapprochements, puis noms des articles internes ; la raison des lignes non reliées.
  const lignesArticles = ok('natures_lignes');
  if (lignesArticles) {
    const lignes = lignesArticles.filter((x) => x.id);
    const articles = [...new Set(lignes.map((x) => x.article_fournisseur_id).filter(Boolean))];
    if (articles.length) ajouter('natures', VUE_ARTICLES_NATURE, { colonnes: COLONNES_ARTICLES_NATURE, filtres: [['article_fournisseur_id', 'in', articles]], tri: ['article_fournisseur_id'] });
    const naturesLues = !articles.length || ok('natures');
    if (naturesLues && articles.length) ajouter('rapprochements', TABLE_RAPPROCHEMENTS, { colonnes: COLONNES_RAPPROCHEMENTS, filtres: [['article_fournisseur_id', 'in', articles]], tri: ['article_fournisseur_id'] });
    const liens = ok('rapprochements');
    if (liens) {
      const refs = [...new Set(liens.filter((x) => x.article_fournisseur_id).map((x) => x.article_reference_id).filter(Boolean))];
      if (refs.length) ajouter('articles_reference', TABLE_ARTICLES_REFERENCE, { colonnes: COLONNES_ARTICLES_REFERENCE, filtres: [['id', 'in', refs]], tri: ['id'] });
    }
    if (naturesLues && lignes.some((x) => !x.article_fournisseur_id)) ajouter('liens_articles', VUE_LIENS_ARTICLES, { colonnes: COLONNES_LIENS_ARTICLES, filtres: parFacture, tri: ['facture_id'] });
  }

  // Les voisines (contrôles « Doublon », « IBAN connu », « Même contenu ») et les factures de test parmi elles.
  const testsTous = (nom) => ajouter(nom, VUE_FACTURES_TEST, { colonnes: COLONNES_FACTURES_TEST, tri: ['facture_id'] });
  const marquer = (voisines, nom) => {
    const t = ok(nom);
    if (!t) return voisines;
    const ids = new Set(t.filter((x) => x.facture_id).map((x) => x.facture_id));
    return voisines.map((a) => (ids.has(a.id) ? { ...a, test: true } : a));
  };
  let voisinesLues; // undefined : pas encore connu ; null : liste incomplète ou en échec
  let memeEnEchec = false;
  if (siren || (tva && nomCle)) {
    if (lu('voisines')) {
      const v = ok('voisines');
      if (!v) { voisinesLues = null; memeEnEchec = true; } else if (v.length >= LIMITE_HISTORIQUE) voisinesLues = null;
      else voisinesLues = siren ? v : voisinesMemeTvaUe(v, tva, f.fournisseur);
    }
  } else voisinesLues = [];
  // Contrôles 0 : « voisines » coupée (fournisseur de 500 factures ou plus) : la lecture ciblée du « Doublon » (même numéro, sinon même TTC et même date). Une lecture coupée
  // (`tronque`) arrive ici comme un échec (jouerPlan l'omet) : la lecture ciblée part aussi ; si c'était une vraie panne, la page ne s'en sert pas (entrée de réserve perdue, sans effet).
  if (voisinesLues === null) {
    lecturesDoublon(f, fid).forEach((l, i) => ajouter(l.cleVide ? 'voisines_doublon_vides' : i === 0 ? 'voisines_doublon' : `voisines_doublon_${i}`, l.table, { colonnes: l.colonnes, filtres: l.filtres, tri: l.tri, tailleLot: l.tailleLot, pagesMax: l.pagesMax }));
  }
  let voisinesContenu;
  let testsDemandes = false; // la page lit cette liste UNE fois pour « IBAN connu » et « Même contenu » (examiner.js, `lireTestsTous`)
  if (Array.isArray(voisinesLues) && voisinesLues.some((a) => a.statut === 'acceptee')) {
    testsDemandes = true;
    testsTous('tests_voisines');
    voisinesLues = lu('tests_voisines') ? marquer(voisinesLues, 'tests_voisines') : undefined;
  }
  if (siren || tva) voisinesContenu = voisinesLues === undefined && !memeEnEchec ? undefined : memeEnEchec ? null : voisinesLues;
  else if (!nomCle) voisinesContenu = [];
  else if (lu('voisines_nom')) {
    const v = ok('voisines_nom');
    voisinesContenu = !v || v.length >= LIMITE_HISTORIQUE ? null : voisinesMemeNom(v, f.fournisseur);
    // Fournisseur reconnu au seul nom (donnees-examiner.js, lireContenuFiche) : les factures de test parmi celles qui ont un SIREN.
    if (voisinesContenu && !testsDemandes && sansNumeroNiRib(f, f.extraction) && v.some((a) => a.fournisseur_siren && a.statut === 'acceptee')) { testsDemandes = true; testsTous('tests_contenu'); }
    // Lecture coupée (500 ou plus) : les deux lectures bornées (lireContenuFiche).
    if (!voisinesContenu && sansNumeroNiRib(f, f.extraction)) {
      const { table, ...preuves } = lectureNomPreuves(f, fid);
      ajouter('nom_preuves', table, preuves);
      if (ok('nom_preuves')?.length) {
        testsDemandes = true;
        testsTous('tests_contenu');
        const tests = ok('tests_contenu');
        const p = tests && preuveNomSeul(ok('nom_preuves'), f.fournisseur, new Set(tests.map((x) => x.facture_id)));
        if (p) { const { table: t, ...autres } = lectureNomAutres(f, p.fournisseur_siren, fid); ajouter('nom_autres', t, autres); }
      }
    }
  }
  if (Array.isArray(voisinesContenu)) {
    const avant = candidatsContenu(f, voisinesContenu);
    if (avant.length) {
      paquets(avant.map((a) => a.id), PAQUET_LIGNES).forEach((ids, i) => ajouter(`contenu_${i}`, TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNES_CONTENU, filtres: [['facture_id', 'in', ids]], tri: ['facture_id', 'position'] }));
      if (!testsDemandes) testsTous('tests_contenu');
    }
  }

  // Les IBAN reconnus : leurs factures d'origine (statut), puis les factures de test.
  const reconnus = ok('ibans');
  if (reconnus && reconnus.length) {
    const ids = [...new Set(reconnus.map((l) => l.facture_id).filter(Boolean))];
    const noms = paquets(ids, PAQUET_ORIGINES_IBAN).map((paquet, i) => {
      ajouter(`origines_${i}`, TABLE_FACTURES, { colonnes: COLONNES_ORIGINES_IBAN, filtres: [['id', 'in', paquet]], tri: ['id'] });
      return `origines_${i}`;
    });
    if (noms.every((n) => ok(n))) testsTous('tests_ibans');
  }

  // Le contrôle du prix (lirePrix) : dépassements → négociations de leurs articles → négociations de la facture → lettres des fournisseurs.
  planPrix(fid, ajouter, ok, lu);

  // 179 et 180 : le type et l'écriture à la main de chaque BL cité par l'étape « Bons de livraison », en dernier de leur tour (comme elle) ; lus par la page seulement si les deux
  // lectures des bons ont réussi.
  const rangees = ok('bl_compte') && ok('bl_rapprochement');
  if (rangees) {
    lecturesTypes(rangees).forEach((l, i) => ajouter(`bl_types_${i}`, VUE_TYPES_BL, l));
    lecturesEcritures(rangees).forEach((l, i) => ajouter(`bl_ecritures_${i}`, VUE_ECRITURES_BL, l));
  }
  return aFaire(toutes, R);
}

/** La chaîne du contrôle du prix (ajoute ses lectures au fur et à mesure). Rend vrai quand elle est finie. */
function planPrix(fid, ajouter, ok, lu) {
  if (!lu('depassements')) return false;
  const depassements = (ok('depassements') ?? []).map(enDepassement).filter(Boolean);
  let discussions = [];
  if (depassements.length) {
    const ids = propres(depassements.map((x) => x.article_fournisseur_id));
    if (ids.length) {
      const filtres = [['article_fournisseur_id', 'in', ids]];
      ajouter('discussions_articles', VUE_DISCUSSIONS, { colonnes: COLONNES_DISCUSSIONS, filtres, tri: ['decision_id'] });
      ajouter('suivis_articles', VUE_DISCUSSIONS_SUIVI, { colonnes: COLONNES_SUIVI, filtres, tri: ['decision_id'] });
      if (!lu('discussions_articles') || !lu('suivis_articles')) return false;
      const l = ok('discussions_articles');
      discussions = l ? avecSuivis(l, suivisDeLignes(ok('suivis_articles') ?? [])).map(enDiscussion).filter(Boolean) : [];
    }
  }
  if (!lu('discussions_facture') || !lu('suivis_facture')) return false;
  const lf = ok('discussions_facture');
  let negociations = [];
  if (lf) {
    const discussionsFacture = avecSuivis(lf, suivisDeLignes(ok('suivis_facture') ?? [])).map(enDiscussion).filter(Boolean);
    const petits = petitsBandeaux(discussionsFacture, bandeauxFacture(depassements, discussions, fid), []);
    const decisions = propres(petits.map((x) => x.discussion.decision_id));
    if (decisions.length) {
      ajouter('negociations', VUE_NEGOCIATIONS, { colonnes: COLONNES_DECISIONS_ECRAN, filtres: [['decision_id', 'in', decisions]], tri: ['decision_id'] });
      if (!lu('negociations')) return false;
      negociations = ok('negociations') ?? [];
    }
  }
  const presents = [...depassements, ...negociations].filter((x) => x.fournisseur_id);
  if (presents.length) ajouter('lettres', VUE_FACTURES_FOURNISSEURS, { colonnes: COLONNES_FACTURES_LETTRES, tri: TRI_FACTURES_LETTRES });
  return true;
}

/** Seulement les lectures pas encore faites (nom absent des résultats). */
const aFaire = (toutes, R) => toutes.filter((d) => !R.has(d.nom));

/** Clé d'une lecture pour reconnaître deux descripteurs identiques (table + options telles quelles). */
export const cleSimple = (table, options) => JSON.stringify([table, options]);

/**
 * Joue le plan jusqu'au bout (liste vide, TOURS_MAX tours au plus) avec `client.lire(table, options)` → { lignes, tronque }. Deux descripteurs identiques : la requête n'est faite
 * qu'UNE fois, son résultat est rendu autant de fois que le plan le compte. Une lecture en échec (vue absente, panne, refus) ou coupée (`tronque`) est OMISE : la page la refait
 * elle-même. Rend { lectures: [{ table, options, lignes }], rendues, omises, facture: 'ok' | 'introuvable' | 'echec' }.
 * Options : `continuer()` (faux = aucun tour de plus ne part), `lecturesMax` (au-delà, les descripteurs suivants sont omis), `etape` (le plan : remplacé dans les tests).
 * Utilisée par le serveur (page-facture.js), par le chargement de fond de l'écran (page-rapide.js) et par les faux réseaux des tests.
 */
export async function jouerPlan(client, factureId, { continuer = () => true, lecturesMax = Infinity, etape = etapeSuivante, refus = null } = {}) {
  const resultats = new Map();
  const parCle = new Map();
  const sortie = [];
  let comptees = 0;
  let omises = 0;
  for (let tour = 0; tour < TOURS_MAX; tour += 1) {
    const descripteurs = etape(factureId, resultats);
    if (!descripteurs.length || !continuer()) break;
    const places = descripteurs.map((d) => {
      comptees += 1;
      if (comptees > lecturesMax) return null;
      const options = optionsDe(d);
      const cle = cleSimple(d.table, options);
      if (!parCle.has(cle)) {
        parCle.set(cle, Promise.resolve().then(() => client.lire(d.table, optionsDe(d))).then(
          (r) => (r && !r.tronque && Array.isArray(r.lignes) ? { lignes: r.lignes } : { echec: true }),
          (e) => ({ echec: true, refus: refus ? refus(e) : null }),
        ));
      }
      return { d, options, promesse: parCle.get(cle) };
    });
    const lus = await Promise.all(places.map((p) => (p ? p.promesse : Promise.resolve({ echec: true }))));
    places.forEach((p, i) => {
      const r = lus[i];
      const d = descripteurs[i];
      resultats.set(d.nom, r);
      if (!p || r.echec) {
        omises += 1;
        if (p && r.refus) sortie.push({ table: d.table, options: p.options, erreur: r.refus }); // `refus` (navigateur seulement) : un refus définitif est gardé pour l'instantané
        return;
      }
      sortie.push({ table: d.table, options: p.options, lignes: r.lignes });
    });
  }
  const f = resultats.get('facture');
  return { lectures: sortie, rendues: sortie.filter((l) => l.lignes).length, omises, facture: !f || f.echec ? 'echec' : f.lignes.length ? 'ok' : 'introuvable' };
}
