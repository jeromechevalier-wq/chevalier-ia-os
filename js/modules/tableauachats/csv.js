// Module Achats « Tableau de bord 2 » : fabrication des fichiers CSV (Excel français). LOGIQUE PURE (aucun réseau, aucun écran), testée par node.
// Séparateur « ; », UTF-8 avec BOM, dates JJ/MM/AAAA, virgule décimale. Chaque fichier ne contient que ce que la personne voit déjà : aucun IBAN, aucune adresse e-mail.
import { formater } from './formats.js';
import { prixCsv, sansPerteCsv } from '../achatscommun/formats-prix.js';
import { nomFournisseur } from './filtrage.js';
import { jourParis, prenomDe } from './hausses-logique.js';
import { construireCsv } from '../achatscommun/csv.js';
import { numeroFacture } from '../achatscommun/a-negocier.js';

// C12 (01/12/2026) : les aides pures (BOM, séparateur, nombres, protection des formules, construction du fichier) sont dans achatscommun/csv.js, réexportées ici.
export { BOM, SEPARATEUR, FIN_DE_LIGNE, nombreCsv, protegerFormule, echapper, formaterCellule, construireCsv } from '../achatscommun/csv.js';
export const TEXTE_RIEN_A_EXPORTER = 'Rien à exporter';

const date = (v) => (v ? formater(v, 'date') : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const prix = (v) => prixCsv(num(v));
const exact = (v) => sansPerteCsv(num(v));
/** C3-2b : le contenu d'un coefficient (1 ÷ coefficient, 4 décimales) : la MÊME règle que contenuAffiche (achatsarticles/contenu.js ; un test compare les deux). */
export const contenuCsv = (c) => { if (!(typeof c === 'number' && Number.isFinite(c) && c > 0)) return null; const v = 1 / c; return v >= 1 ? Math.round(v * 10000) / 10000 : Number(v.toPrecision(4)); };

/** Descriptions des fichiers : { nom, entetes, lignes } (un fichier par tableau affiché). */
export const fichierFactures = (factures) => ({
  nom: 'factures',
  entetes: ['Date', 'Fournisseur', 'Numéro', 'Chantier', 'Statut', 'Montant HT', 'Alertes'],
  lignes: factures.map((f) => [date(f.date_ref), nomFournisseur(f), f.numero ?? '', f.chantier ?? '', f.statut_fr ?? '', num(f.montant_ht), num(f.nb_alertes)]),
});
export const fichierChantiers = (chantiers) => ({
  nom: 'chantiers',
  entetes: ['Chantier', 'Client', 'Budget HT', 'Compté HT', 'En attente HT', '% du budget'],
  lignes: chantiers.map((c) => [c.chantier, c.client ?? '', num(c.budget_ht), num(c.accepte_ht), num(c.en_attente_ht), num(c.pct_budget_consomme)]),
});
export const fichierArticles = (articles) => ({
  nom: 'prix-articles',
  entetes: ['Fournisseur', 'Référence', 'Désignation', 'Dépense HT', 'Premier prix', 'Dernier prix', 'Variation %', 'Achats'],
  lignes: articles.map((a) => [a.fournisseur, a.reference_fournisseur, a.designation, num(a.depense), prix(a.prix_premier), prix(a.prix_dernier), num(a.variation_pct), num(a.nb_achats)]),
});
export const fichierLignesAchat = (lignes) => ({
  nom: 'lignes-achat',
  entetes: ['Date', 'Fournisseur', 'Agence', 'Chantier', 'Désignation', 'Quantité', 'Prix payé', 'Montant HT', 'Rapprochement'],
  lignes: lignes.map((l) => [date(l.date_prix), l.fournisseur, l.agence, l.chantier, l.designation, num(l.quantite), prix(l.prix_net), num(l.montant_ht), l.rapprochement]),
});
export const fichierFournisseurs = (lignes) => ({
  nom: 'fournisseurs',
  entetes: ['Fournisseur', 'SIREN', 'Agences', 'Factures', 'Total HT', 'Lignes d’achat', 'Dernière facture', 'Part %'],
  lignes: lignes.map((l) => [l.nom, l.siren, l.nb_agences === null ? null : num(l.nb_agences), num(l.nb_factures), num(l.total_ht), num(l.nb_lignes), date(l.derniere_facture), num(l.part_pct)]),
});

/** 043 (idée 13) : les décisions sur les hausses, TOUT l'historique (une décision remplacée reste, avec sa date d'archivage). Libellés de l'écran. */
export const LIBELLES_DECISION_CSV = Object.freeze({ acceptee: 'Hausse acceptée', a_negocier: 'À négocier', changer_fournisseur: 'Changer de fournisseur' });
/** Jour de Paris (un horodatage UTC de 23 h 30 le 30/11 est le 01/12 à Paris). */
const quand = (v) => { const j = jourParis(v); return j ? formater(j, 'date') : ''; };
/** Décisions des hausses. Comme les 6 fichiers des onglets : AUCUNE adresse e-mail dans le fichier ; une personne s'écrit par son prénom (prenomDe). */
const prenomOuVide = (email) => (String(email ?? '').trim() ? prenomDe(email) : '');
export const fichierDecisionsHausses = (decisions) => ({
  nom: 'decisions-hausses',
  entetes: ['Décidé le', 'Fournisseur', 'Référence', 'Désignation', 'Décision', 'Prix décidé', 'Date du prix', 'Article interne', 'Unité', 'Coefficient', 'Contenu (en unité de référence)', 'Par', 'Par où', 'Remplacée le', 'Remplacée par',
    'Facture d’origine', 'Date de la facture', 'Prix de référence gardé', 'Prix facturé sur la facture d’origine', 'Quantité', 'Écart demandé', 'Contacté le', 'Contacté par', 'Note de suivi', 'Note de suivi écrite le', 'Note de suivi écrite par'],
  lignes: decisions.map((d) => [quand(d.decide_le), d.fournisseur ?? '', d.reference_fournisseur ?? '', d.designation ?? '', LIBELLES_DECISION_CSV[d.decision] ?? d.decision ?? '',
    prix(d.prix_decision), date(d.date_prix_decision), d.libelle_reference ?? '', d.unite_reference ?? '', exact(d.coefficient_decision), exact(contenuCsv(d.coefficient_decision)), prenomOuVide(d.decide_par), d.par_ou ?? '',
    quand(d.archive_le), prenomOuVide(d.archive_par),
    d.discussion?.facture_origine_id ? numeroFacture(d.discussion?.facture_origine_numero) : '', date(d.discussion?.facture_origine_date), prix(d.discussion?.prix_reference_garde), prix(d.discussion?.prix_facture_origine), num(d.discussion?.quantite_origine),
    num(d.discussion?.ecart_demande), quand(d.discussion?.contacte_le), prenomOuVide(d.discussion?.contacte_par),
    d.discussion?.note_suivi ?? '', quand(d.discussion?.note_suivi_le), prenomOuVide(d.discussion?.note_suivi_par)]), // la sauvegarde garde TOUT : la note de suivi aussi quand un résultat existe
});

/** Négociation des hausses (048) : TOUT l'historique des résultats notés (un résultat remplacé reste, avec sa date d'archivage). Aucune adresse e-mail (prénoms comme les décisions). */
export const LIBELLES_RESULTAT_CSV = Object.freeze({ obtenu: 'Négociation terminée', refuse: 'Négociation terminée (sans nouveau prix)' });
export const fichierResultatsDecisions = (resultats) => ({
  nom: 'resultats-negociations',
  entetes: ['Noté le', 'Fournisseur', 'Référence', 'Désignation', 'Résultat', 'Prix convenu', 'Accord valable jusqu’au', 'Note', 'Dernier prix facturé', 'Date du dernier prix facturé', 'Prix moyen sur 12 mois', 'Mois couverts', 'Par', 'Par où', 'Remplacé le', 'Remplacé par', 'Somme remboursée'],
  lignes: resultats.map((r) => [quand(r.saisi_le), r.fournisseur ?? '', r.reference_fournisseur ?? '', r.designation ?? '', LIBELLES_RESULTAT_CSV[r.resultat] ?? r.resultat ?? '',
    prix(r.prix_obtenu), date(r.date_fin), r.note ?? '', prix(r.prix_avant), date(r.date_avant), prix(r.prix_moyen_avant), num(r.mois_couverts_avant), prenomOuVide(r.saisi_par), r.par_ou ?? '',
    quand(r.archive_le), prenomOuVide(r.archive_par), num(r.somme_remboursee)]),
});

/** Négociation des hausses, partie 2 (051) : toutes les contestations (une par facture et par article), avec leur résultat en cours. Aucune adresse e-mail (prénoms comme les décisions). */
export const LIBELLES_ETAT_CONTESTATION_CSV = Object.freeze({ contestee: 'Contestée', avoir_obtenu: 'Avoir obtenu', refusee: 'Refusée' });
export const fichierContestations = (contestations) => ({
  nom: 'contestations',
  entetes: ['Contestée le', 'Fournisseur', 'Référence', 'Désignation', 'Facture', 'Date de la facture', 'Prix négocié', 'Négocié le', 'Prix facturé', 'Quantité', 'Écart en %', 'Montant demandé', 'Par',
    'État', 'Montant obtenu', 'Note', 'Résultat noté le', 'Résultat noté par'],
  lignes: contestations.map((c) => [quand(c.conteste_le), c.fournisseur ?? '', c.reference_fournisseur ?? '', c.designation ?? '', c.numero ?? '', date(c.date_facture), prix(c.prix_negocie), date(c.negocie_le),
    prix(c.prix_facture), num(c.quantite), num(c.ecart_pct), num(c.montant_demande), prenomOuVide(c.conteste_par), LIBELLES_ETAT_CONTESTATION_CSV[c.etat] ?? c.etat ?? '', num(c.montant_obtenu), c.note ?? '',
    quand(c.saisi_le), prenomOuVide(c.saisi_par)]),
});
/** TOUT l'historique des résultats des contestations (un résultat remplacé reste, avec sa date d'archivage). */
export const LIBELLES_RESULTAT_CONTESTATION_CSV = Object.freeze({ avoir_obtenu: 'Avoir ou facture corrigée obtenu', refuse: 'Refusé' });
export const fichierResultatsContestations = (resultats) => ({
  nom: 'resultats-contestations',
  entetes: ['Noté le', 'Fournisseur', 'Référence', 'Désignation', 'Résultat', 'Montant obtenu', 'Montant demandé', 'Note', 'Par', 'Par où', 'Remplacé le', 'Remplacé par'],
  lignes: resultats.map((r) => [quand(r.saisi_le), r.fournisseur ?? '', r.reference_fournisseur ?? '', r.designation ?? '', LIBELLES_RESULTAT_CONTESTATION_CSV[r.resultat] ?? r.resultat ?? '',
    num(r.montant_obtenu), num(r.montant_demande), r.note ?? '', prenomOuVide(r.saisi_par), r.par_ou ?? '', quand(r.archive_le), prenomOuVide(r.archive_par)]),
});

export const nomFichier = (nom, jour) => `tableau-achats-${nom}-${jour}.csv`;
export const csvDe = (fichier) => construireCsv(fichier.entetes, fichier.lignes);
