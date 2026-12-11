// Code partagé des modules Achats (négociation des hausses, partie 1, 01/12/2026) : les MOTS des négociations, écrits une seule fois pour l'écran (PR B) et
// pour l'assistant (functions/src/base/assistant-achats.js, par la copie functions/partage/achats-negociations.js de scripts/preparer-fonctions.js).
// Fichier PUR : aucun import, aucun réseau, aucun écran (règle de la copie : la liste des imports permis est vide). Testé par tests/achatscommun-negociations.test.js.
// Contenu : les libellés des états (vocabulaire décidé par Jérôme : « À négocier », « Négociée », « Terminée », « Refusée ») et les textes des données
// manquantes (règle du 01/12/2026 : jamais une case vide ni une ligne cachée, on dit pourquoi). Les montants absents du surcoût gardent les raisons de
// calcul-surcout.js (mêmes mots que Prix et hausses) : ce fichier les importe (seul import permis, voir scripts/preparer-fonctions.js), il ne les recopie pas.
import { RAISONS_SURCOUT } from './calcul-surcout.js';

/** Les états d'une négociation (colonne `etat` de v_negociations, migration 048), dans l'ordre de l'écran. */
export const ETATS_NEGOCIATION = Object.freeze(['a_negocier', 'negociee', 'terminee', 'refusee']);
/** Les états « en cours » (filtre de départ de l'écran et de l'assistant). */
export const ETATS_EN_COURS = Object.freeze(['a_negocier', 'negociee']);
export const LIBELLES_ETAT = Object.freeze({ a_negocier: 'À négocier', negociee: 'Négociée', terminee: 'Terminée', refusee: 'Refusée', contestee: 'Contestée', avoir_obtenu: 'Avoir obtenu' });
// Négociation des hausses, partie 2 (02/12/2026) : les CONTESTATIONS (une facture plus chère que le prix négocié). Les mêmes mots dans Factures, Négociations, l'export et l'assistant.
/** Les états d'une contestation (colonne `etat` de v_contestations, migration 051) : trois seulement, jamais « Terminée ». */
export const ETATS_CONTESTATION = Object.freeze(['contestee', 'avoir_obtenu', 'refusee']);
export const LIBELLES_ETAT_CONTESTATION = Object.freeze({ contestee: LIBELLES_ETAT.contestee, avoir_obtenu: LIBELLES_ETAT.avoir_obtenu, refusee: LIBELLES_ETAT.refusee });
/** Les six états du filtre « État » de l'écran Négociations (dessin v3b 5a), dans l'ordre : les trois « en cours », puis les trois fermés. « Refusée » : négociation ou contestation. */
export const ETATS_ECRAN = Object.freeze(['a_negocier', 'contestee', 'negociee', 'terminee', 'refusee', 'avoir_obtenu']);
/** Les états « en cours » de l'écran (filtre de départ) : À négocier, Contestée, Négociée. */
export const ETATS_ECRAN_EN_COURS = Object.freeze(['a_negocier', 'contestee', 'negociee']);
/** Les résultats qu'une personne peut noter sur une contestation (liste fermée de la base, liste_resultats_contestation()). */
export const RESULTATS_CONTESTATION = Object.freeze(['avoir_obtenu', 'refuse']);
export const LIBELLES_RESULTAT_CONTESTATION = Object.freeze({ avoir_obtenu: 'Avoir ou facture corrigée obtenu', refuse: 'Refusé : le fournisseur maintient son prix' });
/** Les résultats qu'une personne peut noter (liste fermée de la base, liste_resultats_decision()). */
export const RESULTATS = Object.freeze(['obtenu', 'refuse']);
export const LIBELLES_RESULTAT = Object.freeze({ obtenu: 'J’ai obtenu un prix', refuse: 'Refusé' });
/** ANCIENNE règle, seulement pour l'écran « Négociations (ancien écran) », appelé à disparaître (colonne `en_retard` de la base). Partout ailleurs : `inactiviteNegociation`. */
export const JOURS_RETARD = 14;

// ------------------------------------------------------------------ Sans nouvelles depuis (règle validée le 07/12/2026)
// Pour une négociation ouverte (« À négocier » ou « En discussion ») : le nombre de jours depuis la PLUS RÉCENTE de la décision, d'un contact ou d'une note de suivi (une note remet
// à zéro ; une note d'appel est une note de suivi). UN seul seuil, UNE seule couleur, partout : à relancer À PARTIR DE 7 jours (décision de Jérôme du 11/12/2026 : 6 jours : pas
// encore ; 7 : oui ; contacté le 11/12 → à relancer le 18/12). Un contact ANNULÉ (migration 079) ne compte pas. Jamais calculé sur des données partielles : une date illisible rend null.
export const JOURS_SANS_NOUVELLES = 7;
export const BULLE_SANS_NOUVELLES_ILLISIBLE = 'Pas disponible pour l’instant : les dates des négociations (décision, contacts, notes) n’ont pas pu être lues.';
export const BULLE_SANS_NEGOCIATION_OUVERTE = 'Aucune négociation en cours chez ce fournisseur.';
const MOTS_NOUVELLE = Object.freeze({ decision: 'dernière décision', contact: 'dernier contact', note: 'dernière note' });
const RANG_NOUVELLE = Object.freeze({ decision: 0, contact: 1, note: 2 });

/** Le jour de Paris (AAAA-MM-JJ) d'un jour, d'un horodatage ou d'une Date ; null si illisible. */
function jourDeParisDe(v) {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return Number.isNaN(Date.parse(v)) ? null : v;
  if (!(v instanceof Date) && !(typeof v === 'string' && v.trim())) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/**
 * 079 : les lignes du journal SANS les contacts annulés, sans lire aucune colonne nouvelle (l'écran marche pareil avec une base qui n'a pas 079 : elle n'a aucune ligne
 * `contact_annule`). Pour chaque `contact_annule`, le contact le plus récent de la même décision, le même jour de Paris, est retiré (l'annulation n'est possible que le jour
 * même, sur le dernier contact), ainsi que la ligne `contact_annule` elle-même. Les lignes sans `decision_id` gardent la décision de l'appelant (une seule décision).
 * Rend une NOUVELLE liste (l'entrée n'est pas touchée) ; une entrée qui n'est pas une liste est rendue telle quelle.
 */
export function sansContactsAnnules(evenements) {
  if (!Array.isArray(evenements)) return evenements;
  const annulations = evenements.filter((e) => e?.type === 'contact_annule');
  if (!annulations.length) return evenements.slice();
  const retires = new Set(annulations);
  const instant = (e) => { const t = Date.parse(e?.ecrit_le); return Number.isNaN(t) ? -Infinity : t; };
  // Les plus anciennes annulations d'abord : chacune retire le plus récent contact encore là, de sa décision, de son jour (et jamais un contact écrit après elle).
  for (const a of [...annulations].sort((x, y) => instant(x) - instant(y))) {
    const jour = jourDeParisDe(a.ecrit_le);
    const candidats = evenements.filter((e) => e?.type === 'contact' && !retires.has(e) && (e.decision_id ?? null) === (a.decision_id ?? null)
      && jour && jourDeParisDe(e.ecrit_le) === jour && instant(e) <= instant(a));
    if (!candidats.length) continue;
    retires.add(candidats.reduce((x, y) => (instant(y) > instant(x) ? y : x)));
  }
  return evenements.filter((e) => !retires.has(e));
}

/**
 * `decideLe` : la date de la décision ; `evenements` : les lignes du journal de CETTE décision { type: contact | suivi | resultat | contact_annule, ecrit_le } (un résultat ne
 * compte pas ; un contact annulé non plus, voir sansContactsAnnules), ou null quand le journal n'a pas pu être lu. Rend { jours, le (AAAA-MM-JJ), quoi: decision | contact | note,
 * aRelancer } ou null (donnée illisible).
 */
export function inactiviteNegociation({ decideLe, evenements } = {}, maintenant = new Date()) {
  const aujourdhui = jourDeParisDe(maintenant);
  const decision = jourDeParisDe(decideLe);
  if (!aujourdhui || !decision || !Array.isArray(evenements)) return null;
  let derniere = { le: decision, quoi: 'decision' };
  for (const e of sansContactsAnnules(evenements)) {
    const quoi = e?.type === 'contact' ? 'contact' : e?.type === 'suivi' ? 'note' : null;
    if (!quoi) continue;
    const le = jourDeParisDe(e.ecrit_le);
    if (!le) return null;
    if (le > derniere.le || (le === derniere.le && RANG_NOUVELLE[quoi] > RANG_NOUVELLE[derniere.quoi])) derniere = { le, quoi };
  }
  const jours = Math.max(0, Math.round((Date.parse(aujourdhui) - Date.parse(derniere.le)) / 86_400_000));
  return { jours, ...derniere, aRelancer: jours >= JOURS_SANS_NOUVELLES };
}

/** L'inactivité d'un fournisseur : la plus ancienne de ses négociations ouvertes ; null s'il n'y en a aucune ou si l'une d'elles est illisible. */
export const plusAncienneInactivite = (liste) => (liste?.length && liste.every(Boolean) ? liste.reduce((a, b) => (b.jours > a.jours ? b : a)) : null);

/** « 5 jours » ; à partir du seuil : « ⚠ 9 jours · à relancer » (des mots, pas seulement la couleur). */
export const texteSansNouvelles = (i) => { const t = `${i.jours} jour${i.jours > 1 ? 's' : ''}`; return i.aRelancer ? `⚠ ${t} · à relancer` : t; };
/** « dernière note le 31/10 ». */
export const detailSansNouvelles = (i) => `${MOTS_NOUVELLE[i.quoi]} le ${i.le.slice(8, 10)}/${i.le.slice(5, 7)}`;

// « À négocier », une seule notion (PR 3a, 03/12/2026, spec v2 validée par le propriétaire) : les CINQ états d'une ligne (colonne `etat` de v_discussions, migration 052), dans l'ordre
// de l'écran. Les mots ci-dessus (ETATS_NEGOCIATION, LIBELLES_ETAT…) restent pour l'assistant d'aujourd'hui ; l'écran et l'export lisent ceux-ci.
export const ETATS_DISCUSSION = Object.freeze(['a_negocier', 'en_discussion', 'accord', 'refusee', 'terminee']);
/** Les états « en cours » (affichés au départ) : « Accord obtenu » en fait partie, comme l'ancienne « Négociée ». */
export const ETATS_DISCUSSION_EN_COURS = Object.freeze(['a_negocier', 'en_discussion', 'accord']);
/** Les états « à traiter » (le nombre jaune du menu) : le fournisseur n'a pas encore donné de réponse notée. */
export const ETATS_DISCUSSION_A_TRAITER = Object.freeze(['a_negocier', 'en_discussion']);
/** Un seul mot à l'écran pour une négociation finie (décision du 06/12/2026) : les valeurs de la base (accord, refusee, terminee) ne changent pas, seul l'affichage. */
/** Sans le détail du résultat, corriger enverrait une somme remboursée vide et l'effacerait : la correction n'est pas proposée. */
export const CORRECTION_IMPOSSIBLE = 'Correction impossible pour l’instant : le détail de ce résultat n’a pas pu être lu (la somme remboursée serait effacée). Recharge la page.';
export const NEGOCIATION_TERMINEE = 'Terminé';
export const LIBELLES_ETAT_DISCUSSION = Object.freeze({ a_negocier: 'À négocier', en_discussion: 'En négociation', accord: NEGOCIATION_TERMINEE, refusee: NEGOCIATION_TERMINEE, terminee: NEGOCIATION_TERMINEE });
/** Là où les trois fins doivent rester distinctes (cases du filtre « État » de la table des négociations et son export) : le même mot, avec une précision. */
export const LIBELLES_FILTRE_ETAT = Object.freeze({ ...LIBELLES_ETAT_DISCUSSION, refusee: `${NEGOCIATION_TERMINEE} (sans nouveau prix)`, terminee: `${NEGOCIATION_TERMINEE} (remplacé)` });
export const libelleEtatDiscussion = (etat) => LIBELLES_ETAT_DISCUSSION[etat] ?? (etat ? String(etat) : '');
/** Le résultat noté (colonne `resultat` : obtenu | refuse) en mots. */
export const LIBELLES_RESULTAT_DISCUSSION = Object.freeze({ obtenu: 'Accord obtenu', refuse: 'Le fournisseur refuse' });
/** Les trois mots des prix, écrits une seule fois. */
export const MOTS = Object.freeze({ prixConvenu: 'Prix convenu', sommeRemboursee: 'Somme remboursée', prixReference: 'Prix de référence' });
/**
 * L'état à cinq mots d'une ligne de v_negociations SANS v_discussions (base sans 052) : décision archivée → terminée ; refusée non archivée → refusée ; négociée → accord ;
 * sinon à négocier. Sans 052 personne ne peut être « en discussion » : cette déduction est exacte, pas une approximation.
 */
export function etatDepuisNegociation(ligne) {
  if (!ligne || typeof ligne !== 'object') return 'a_negocier';
  if (ligne.decision_archivee_le || ligne.etat === 'terminee') return 'terminee';
  if (ligne.etat === 'refusee') return 'refusee';
  if (ligne.etat === 'negociee') return 'accord';
  return 'a_negocier';
}

/** Les textes des données manquantes (une phrase courte, sans prénom). */
export const TEXTES_MANQUANTS = Object.freeze({
  pasEncoreDeResultat: 'pas encore de résultat',
  termineeSansResultat: 'terminée sans résultat',
  enRetard: `plus de ${JOURS_RETARD} jours sans résultat`,
  economiesSansAchat: 'pas d’achat sur la période : pas assez de données pour le calculer',
  economiesSansPrixMoyen: 'pas assez de données pour le calculer (prix moyen inconnu)',
  economiesMoyenZero: '0 € (le prix convenu n’est pas plus bas que le prix moyen d’avant)',
  moisInconnus: 'pas assez de données pour le calculer (aucun article interne comparé pour l’instant)',
  // Le surcoût d'une ligne « à négocier » ou « refusée » qui n'en a pas (règle du 01/12/2026 : jamais un montant vide sans raison).
  nonRapproche: 'pas assez de données pour le calculer (article pas rapproché d’un article interne : rien à comparer)',
  decisionRemplacee: 'décision remplacée : le surcoût n’est plus compté',
  // Une contestation porte sur UNE facture : elle n'a pas de montant « sur un an » (dessin v3b 2b).
  contestationPasSurUnAn: 'contestation : pas sur un an',
  // Un accord dont le prix convenu n'est pas plus bas que le prix en hausse qui a ouvert la ligne : rien n'est compté (jamais d'économie négative).
  pasDEconomie: 'pas d’économie : le prix convenu n’est pas plus bas',
});

/** Le libellé d'un état (texte de la base sinon, jamais une case vide). */
export const libelleEtat = (etat) => LIBELLES_ETAT[etat] ?? (etat ? String(etat) : '');

const nombre = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const arrondi4 = (n) => Math.round(n * 10000) / 10000;
/** Vrai pour un accord (v_negociations « negociee ») dont le prix convenu n'est pas plus bas que le prix d'avant (4 décimales) : la base ne rend alors aucune économie. */
export const estPasDEconomie = (l) => Boolean(l) && l.etat === 'negociee' && nombre(l.prix_obtenu) !== null && nombre(l.prix_avant) !== null && arrondi4(nombre(l.prix_obtenu)) >= arrondi4(nombre(l.prix_avant));
const jourMois = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : null);

/**
 * Pourquoi « En jeu sur un an » manque (ou vaut 0) pour une ligne de v_negociations : un texte, ou null si les deux montants sont là.
 * `moyen` : vrai pour le montant au prix moyen. Une négociation terminée n'est plus comptée ; une négociée sans économies dit pourquoi ;
 * pour le surcoût (à négocier, refusée) sans montant : une décision remplacée le dit, un article pas rapproché le dit, sinon les raisons de calcul-surcout.js
 * (mêmes mots que Prix et hausses : C1, C3, C4).
 */
export function raisonEnJeu(ligne, moyen = false) {
  if (!ligne || typeof ligne !== 'object') return null;
  const montant = nombre(moyen ? ligne.en_jeu_an_moyen : ligne.en_jeu_an);
  if (ligne.etat === 'terminee') {
    if (ligne.terminee_sans_resultat === true) return TEXTES_MANQUANTS.termineeSansResultat;
    const fin = jourMois(ligne.fin_le);
    return fin ? `plus comptées depuis le ${fin}` : 'plus comptées';
  }
  if (ligne.etat === 'a_negocier' || ligne.etat === 'refusee') {
    if (montant !== null) return null;
    if (ligne.etat === 'refusee' && ligne.decision_archivee_le) return TEXTES_MANQUANTS.decisionRemplacee;
    if (!ligne.reference_decision_id) return TEXTES_MANQUANTS.nonRapproche;
    if (!moyen) return RAISONS_SURCOUT.C1.texte;
    return nombre(ligne.prix_moyen_avant) === null ? RAISONS_SURCOUT.C4.texte : RAISONS_SURCOUT.C3.texte;
  }
  if (ligne.etat !== 'negociee') return null;
  if (montant === null && estPasDEconomie(ligne)) return TEXTES_MANQUANTS.pasDEconomie;
  if (nombre(ligne.mois_couverts) === null) return TEXTES_MANQUANTS.moisInconnus;
  if (!(nombre(ligne.quantite_periode) > 0)) return TEXTES_MANQUANTS.economiesSansAchat;
  if (moyen && nombre(ligne.prix_moyen_avant) === null) return TEXTES_MANQUANTS.economiesSansPrixMoyen;
  if (moyen && montant === 0) return TEXTES_MANQUANTS.economiesMoyenZero;
  return montant === null ? TEXTES_MANQUANTS.economiesSansAchat : null;
}
