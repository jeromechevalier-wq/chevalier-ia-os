// Module Achats (commun) : la jointure des négociations (v_negociations) et des discussions (v_discussions) en lignes prêtes à lire, et la négociation en cours d'un article.
// LOGIQUE PURE, DÉPLACÉE telle quelle de tableauachats/negociations-logique.js (PR « pastilles par fournisseur », 06/12/2026) pour que la fiche de l'article (module achatsarticles)
// lise la même règle d'état que Prix et hausses sans importer tableauachats. tableauachats/negociations-logique.js réexporte ces noms : rien ne change pour ses écrans.
import { nombre, formater, prixCsv } from './formats-prix.js';
import { ETATS_NEGOCIATION, etatDepuisNegociation, LIBELLES_FILTRE_ETAT, TEXTES_MANQUANTS, raisonEnJeu } from './negociations.js';
import { enDiscussion, numeroFacture, noteSuiviVisible, prixReferenceActuel } from './a-negocier.js';
import { arrondiSurcout } from './ecarts.js';
import { eurosCalcul } from './calcul-surcout.js';
import { parQui, jourParis } from './qui-quand.js';

const texte = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v));
export const jourSeul = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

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

/**
 * La négociation en cours d'un article, pour sa carte de Prix et hausses : la ligne dont la décision n'est pas remplacée (decision_archivee_le vide), la plus récente.
 * `decisionId` (facultatif) : la décision que la carte connaît ; une ligne d'une autre décision est ignorée (la carte n'est plus à jour). Rend null s'il n'y en a pas.
 */
export function negociationDe(lignes, articleId, decisionId = null) {
  const retenues = (lignes ?? []).filter((l) => l && l.article_fournisseur_id === articleId && !l.decision_archivee_le && (!decisionId || l.decision_id === decisionId));
  retenues.sort((a, b) => String(b.decide_le ?? '').localeCompare(String(a.decide_le ?? '')));
  return retenues[0] ?? null;
}

const NBSP = ' ';

// ------------------------------------------------------------------ Export « détail par article » (déplacé de tableauachats/negociations-logique.js, N4, 11/12/2026 : l'écran des fournisseurs s'en sert et l'ancien écran pourra être retiré, N5)
/** Le nom d'un article pour l'écran : la désignation, sinon la référence du fournisseur (jamais une case vide). */
export const nomArticle = (l) => l.designation ?? l.reference_fournisseur ?? 'Article fournisseur sans nom';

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

/** Les lettres quand la lecture des dépenses a échoué : par ordre alphabétique des fournisseurs de la liste (le texte de l'écran le dit). */
export function lettresSecours(lignes) {
  const noms = new Map();
  for (const l of lignes ?? []) if (l.fournisseur_id && !noms.has(l.fournisseur_id)) noms.set(l.fournisseur_id, l.fournisseur);
  const ordre = [...noms.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr') || a[0].localeCompare(b[0]));
  const lettre = (i) => (i < 26 ? String.fromCharCode(65 + i) : `${lettre(Math.floor(i / 26) - 1)}${lettre(i % 26)}`);
  return new Map(ordre.map(([id, nom], rang) => [id, { lettre: lettre(rang), rang, depense: null, nom }]));
}

/** Le fichier de l'export : les lignes AFFICHÉES, textes entiers (note complète), les deux montants en nombres, la lettre ET le nom du fournisseur. */
export function fichierNegociations(lignes, lettres = new Map(), jour = '') {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const prix = (v) => prixCsv(num(v));
  const date = (v) => (v ? formater(v, 'date') : '');
  // Un horodatage de la base est en temps universel : le fichier donne le jour de Paris (23 h 30 UTC le 2 est déjà le 3). Une valeur qui n'est pas une date reste vide.
  const jourDeParis = (v) => (jourSeul(v) ? date(jourParis(v)) : '');
  const personne = (v) => (v ? parQui(v, '').replace(/^par /, '') : '');
  const remarque = (l) => [enJeuDe(l, false).raison && enJeuDe(l, false).nombre === null ? `Dernier prix : ${enJeuDe(l, false).raison}` : '', enJeuDe(l, true).raison && enJeuDe(l, true).nombre === null ? `Prix moyen : ${enJeuDe(l, true).raison}` : '',
    l.manque_discussion ? 'Facture d’origine, prix de référence et somme remboursée : pas disponibles pour l’instant' : prixReferenceActuel(l).montant === null ? (l.etat_discussion === 'terminee' ? 'Prix de référence : remplacée par une décision plus récente' : 'Prix de référence : pas encore de prix de référence (aucun prix accepté ni convenu)') : ''].filter(Boolean).join(' ; ');
  return {
    nom: 'negociations',
    // Les colonnes nouvelles sont aux places des six colonnes « contestation » d'avant (« Type » est retirée) ; « Quantité », « Contacté le » et « Contacté par » sont à la fin.
    entetes: ['Article fournisseur', 'Référence', 'Fournisseur (lettre)', 'Fournisseur', 'État', 'Depuis', 'Résultat noté le', 'Noté par', 'Dernier prix facturé', 'Date du dernier prix facturé', 'Prix moyen sur 12 mois', 'Mois couverts',
      'Prix convenu', 'Accord valable jusqu’au', 'Note', 'Surcoût sur un an : au dernier prix', 'Surcoût sur un an : au prix moyen', 'Surcoût sur un an : nature', 'Remarque',
      'Facture d’origine', 'Date de la facture', 'Prix de référence', 'Prix facturé sur la facture d’origine', 'Écart demandé', 'Somme remboursée', 'Quantité', 'Contacté le', 'Contacté par', 'Prix de référence avant la négociation', 'Note de suivi'],
    lignes: (lignes ?? []).map((l) => [nomArticle(l), l.reference_fournisseur ?? '', lettres.get(l.fournisseur_id)?.lettre ?? '', l.fournisseur, LIBELLES_FILTRE_ETAT[l.etat_discussion] ?? l.etat_discussion, date(l.depuis),
      jourDeParis(l.saisi_le), personne(l.saisi_par), prix(l.prix_avant), date(l.date_avant), prix(l.prix_moyen_avant), num(l.mois_couverts_avant ?? l.mois_couverts),
      prix(l.prix_obtenu), date(l.date_fin), l.note ?? '', num(l.en_jeu_an), num(l.en_jeu_an_moyen), l.genre_en_jeu === 'economies' ? 'économies' : l.genre_en_jeu === 'surcout' ? 'surcoût' : '',
      remarque(l),
      l.facture_origine_id ? numeroFacture(l.facture_origine_numero) : '', date(l.facture_origine_date), prix(prixReferenceActuel(l).montant), prix(l.prix_facture_origine), num(l.ecart_demande), num(l.somme_remboursee),
      num(l.quantite_origine), jourDeParis(l.contacte_le), personne(l.contacte_par), prix(l.prix_reference_garde), noteSuiviVisible(l) ?? '']),
    jour,
  };
}

/**
 * N4 (D2) : l'export du détail par article du menu « Négociations » = TOUTES les colonnes de l'ancien export (aucune ne manque) + « Sans nouvelles depuis (jours) » (« État » y est déjà).
 * `joursDe(ligne)` : l'inactivité { jours } d'une négociation ouverte, ou null quand elle est fermée ou que ses dates ne se lisent pas (la case reste vide et « Remarque » le dit).
 */
export function fichierNegociationsDetail(lignes, lettres = new Map(), jour = '', joursDe = () => null) {
  const base = fichierNegociations(lignes, lettres, jour);
  const ouverte = (l) => l.etat_discussion === 'a_negocier' || l.etat_discussion === 'en_discussion';
  const iRemarque = base.entetes.indexOf('Remarque');
  return {
    ...base,
    nom: 'negociations-detail',
    entetes: [...base.entetes, 'Sans nouvelles depuis (jours)'],
    lignes: base.lignes.map((ligne, k) => {
      const l = lignes[k];
      const j = ouverte(l) ? joursDe(l) : null;
      const neuve = [...ligne, j ? String(j.jours) : ''];
      if (ouverte(l) && !j) neuve[iRemarque] = [ligne[iRemarque], 'Sans nouvelles depuis : pas disponible pour l’instant'].filter(Boolean).join(' ; ');
      return neuve;
    }),
  };
}
