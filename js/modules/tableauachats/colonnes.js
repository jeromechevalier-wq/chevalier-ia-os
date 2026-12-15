// Module Achats « Tableau de bord 2 » : noms des vues et des colonnes lues, et conversion des lignes lues en données sûres. LOGIQUE PURE (aucun réseau, aucun import de la couche d'accès), testée par node.
import { nombre } from './formats.js';

// PR « pastilles par fournisseur » (06/12/2026) : la lecture de l'état des hausses vit dans le commun (la fiche de l'article la lit aussi) ; relais, rien ne change pour les écrans.
export { VUE_HAUSSES, COLONNES_HAUSSES, enEtatHausse } from '../achatscommun/hausses-etat-lecture.js';
export const VUE_FACTURES = 'v_td_factures';
export const VUE_CHANTIERS = 'v_td_chantiers';
/** AF2 (migration 103) : une rangée par endroit d'une facture ; le tableau de bord ne lit que celles des factures affectées à la main (filtre affectee = vrai). */
export const VUE_FACTURES_CHANTIERS = 'v_td_factures_chantiers';
export const VUE_PRIX_LIGNES = 'v_td_prix_lignes';
export const VUE_PRIX_ARTICLES = 'v_td_prix_evolution';
export const VUE_PRIX_PONTS = 'v_td_prix_ponts';
export const VUE_FOURN_FICHES = 'v_td_fournisseurs_fiches';
export const VUE_FOURN_AGENCES = 'v_td_fournisseurs_agences';
export const VUE_FOURN_FACTURES = 'v_td_fournisseurs_factures';
export const VUE_DECISIONS_HAUSSES = 'v_decisions_hausses';
// 044 (plan C8) : les hausses à décider (Poids € A, sans décision à jour : compteur du menu et pastille « À décider ») et, par article, les volumes de la période,
// le moins cher de son groupe et le surcoût sur un an (phrase sous la carte), calculés par la base.
export const VUE_A_TRAITER = 'v_hausses_a_traiter';
export const VUE_CARTES_HAUSSES = 'v_hausses_cartes';
// A87 (30/11/2026) : les pastilles de « Prix et hausses » (mêmes que l'écran Articles). « Poids € » : la vue de la base (migration 035), lue à part, jamais bloquante.
export const VUE_POIDS = 'v_td_articles_poids';
// A87 : l'état de rapprochement de chaque article (validé, suggestion de l'IA à valider), avec la règle de l'écran Articles (etatsRapprochements). Seule source des
// suggestions de l'IA (les vues v_td_prix_* ne connaissent que les rapprochements validés et les ponts) ; table déjà ouverte au navigateur par la porte (LECTURES_NAVIGATEUR), trois colonnes.
export const TABLE_RAPPROCHEMENTS = 'rapprochements_articles';

// Colonnes lues (jamais d'étoile) : ni adresse e-mail, ni IBAN, ni chemin de fichier. `archivee_le` ne sert qu'au filtre ci-dessous.
export const COLONNES_FACTURES = ['facture_id', 'fournisseur', 'numero', 'chantier_id', 'chantier', 'sans_chantier', 'client', 'type_document', 'statut', 'statut_fr', 'montant_ht', 'date_ref', 'mois', 'created_at', 'date_decision', 'nb_alertes', 'acceptee_malgre_alerte', 'jours_attente', 'date_future', 'fournisseur_affiche', 'siret_agence', 'archivee_le'];
export const COLONNES_DESTINATIONS = ['facture_id', 'ou', 'chantier_id', 'chantier', 'sans_chantier', 'client', 'statut', 'mois', 'date_ref', 'montant_ht', 'affectee'];
export const COLONNES_CHANTIERS = ['chantier_id', 'chantier', 'client', 'statut', 'statut_fr', 'archive', 'budget_ht', 'budget_renseigne', 'accepte_ht', 'en_attente_ht', 'reste_ht', 'pct_budget_consomme', 'niveau'];
export const COLONNES_PRIX_LIGNES = ['ligne_id', 'facture_id', 'numero', 'date_prix', 'fournisseur', 'etablissement_id', 'nom_agence', 'ville', 'chantier_id', 'chantier', 'article_fournisseur_id', 'reference_fournisseur', 'designation', 'unite', 'unite_normalisee', 'quantite', 'montant_ht', 'prix_net', 'article_reference_id', 'libelle_reference', 'unite_reference', 'coefficient', 'prix_unite_reference', 'rapproche', 'origine_rapprochement'];
export const COLONNES_PRIX_ARTICLES = ['article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'reference_fournisseur', 'designation', 'unite', 'article_reference_id', 'libelle_reference', 'unite_reference', 'coefficient', 'rapproche', 'origine_rapprochement'];
export const COLONNES_PRIX_PONTS = ['article_source_id', 'article_cible_id', 'fournisseur', 'designation', 'reference_cible', 'motif', 'origine', 'cible_rapprochee', 'source_rapprochee', 'applique', 'libelle_reference'];
export const COLONNES_FOURN_FICHES = ['fournisseur_id', 'fournisseur', 'siren', 'nb_agences'];
export const COLONNES_FOURN_AGENCES = ['etablissement_id', 'fournisseur_id', 'nom_agence', 'ville', 'siret'];
export const COLONNES_POIDS = ['article_fournisseur_id', 'poids'];
export const COLONNES_RAPPROCHEMENTS = ['article_fournisseur_id', 'article_reference_id', 'valide_le'];
export const COLONNES_FOURN_FACTURES = ['facture_id', 'numero', 'date_ref', 'fournisseur_id', 'fournisseur', 'siren', 'etablissement_id', 'chantier', 'type_document', 'montant_ht', 'nb_lignes'];
// 044 : une colonne suffit pour le compteur du menu et la pastille « À décider ».
export const COLONNES_A_TRAITER = ['article_fournisseur_id'];
export const COLONNES_CARTES_HAUSSES = ['article_fournisseur_id', 'periode_mois', 'prix_dernier', 'date_dernier', 'montant_periode', 'nb_achats_periode', 'article_moins_cher_id',
  'fournisseur_moins_cher', 'prix_moins_cher', 'date_moins_cher', 'ecart_moins_cher_pct', 'surcout_an'];
// L'export « Décisions sur les hausses » (tout l'historique, archives comprises).
export const COLONNES_DECISIONS_HAUSSES = ['id', 'article_fournisseur_id', 'fournisseur', 'reference_fournisseur', 'designation', 'decision', 'prix_decision', 'date_prix_decision',
  'libelle_reference', 'unite_reference', 'coefficient_decision', 'decide_par', 'decide_le', 'par_ou', 'remplace_id', 'archive_le', 'archive_par'];

/**
 * Une facture REFUSÉE puis ARCHIVÉE ne compte dans aucun montant et ne doit plus apparaître (liste, graphiques, totaux) ; une facture ACCEPTÉE archivée reste.
 * La vue expose `archivee_le` mais ne filtre rien. L'appli d'origine filtrait côté base (« ou ») ; la couche d'accès de l'OS n'a pas de filtre « ou » : le même filtre est fait ici, à la lecture.
 */
export const factureVisible = (f) => f.archivee_le === null || f.archivee_le === undefined || f.statut !== 'refusee';

const texte = (v) => (v === null || v === undefined ? null : String(v));
const origine = (v) => (v === 'valide' || v === 'automatique' ? v : null);

export function enLignePrix(x) {
  return {
    ligne_id: String(x.ligne_id), facture_id: String(x.facture_id), numero: texte(x.numero), date_prix: String(x.date_prix ?? ''), fournisseur: texte(x.fournisseur),
    etablissement_id: texte(x.etablissement_id), nom_agence: texte(x.nom_agence), ville: texte(x.ville), chantier_id: texte(x.chantier_id), chantier: texte(x.chantier),
    article_fournisseur_id: texte(x.article_fournisseur_id), reference_fournisseur: texte(x.reference_fournisseur), designation: texte(x.designation), unite: texte(x.unite), unite_normalisee: texte(x.unite_normalisee),
    quantite: nombre(x.quantite) ?? 0, montant_ht: nombre(x.montant_ht) ?? 0, prix_net: nombre(x.prix_net),
    article_reference_id: texte(x.article_reference_id), libelle_reference: texte(x.libelle_reference), unite_reference: texte(x.unite_reference),
    coefficient: nombre(x.coefficient), prix_unite_reference: nombre(x.prix_unite_reference), rapproche: x.rapproche === true, origine_rapprochement: origine(x.origine_rapprochement),
  };
}
export const enAttributs = (x) => ({
  article_fournisseur_id: String(x.article_fournisseur_id), fournisseur_id: texte(x.fournisseur_id), fournisseur: texte(x.fournisseur), reference_fournisseur: texte(x.reference_fournisseur), designation: texte(x.designation), unite: texte(x.unite),
  article_reference_id: texte(x.article_reference_id), libelle_reference: texte(x.libelle_reference), unite_reference: texte(x.unite_reference), coefficient: nombre(x.coefficient),
  rapproche: x.rapproche === true, origine_rapprochement: origine(x.origine_rapprochement),
});
/** 043 : une ligne de v_decisions_hausses (export), en données sûres. */
export const enDecisionHausse = (x) => Object.fromEntries(COLONNES_DECISIONS_HAUSSES.map((c) => [c, ['prix_decision', 'coefficient_decision'].includes(c) ? nombre(x[c]) : texte(x[c])]));
/** 044 : une ligne de v_hausses_cartes, en données sûres. */
export const enCarteHausse = (x) => ({
  article_fournisseur_id: String(x.article_fournisseur_id), periode_mois: nombre(x.periode_mois), prix_dernier: nombre(x.prix_dernier), date_dernier: texte(x.date_dernier),
  montant_periode: nombre(x.montant_periode) ?? 0, nb_achats_periode: nombre(x.nb_achats_periode) ?? 0, article_moins_cher_id: texte(x.article_moins_cher_id),
  fournisseur_moins_cher: texte(x.fournisseur_moins_cher), prix_moins_cher: nombre(x.prix_moins_cher), date_moins_cher: texte(x.date_moins_cher),
  ecart_moins_cher_pct: nombre(x.ecart_moins_cher_pct), surcout_an: nombre(x.surcout_an),
});
export const enPont = (x) => ({
  article_source_id: String(x.article_source_id), article_cible_id: String(x.article_cible_id), fournisseur: texte(x.fournisseur), designation: texte(x.designation), reference_cible: texte(x.reference_cible),
  motif: texte(x.motif), origine: texte(x.origine), cible_rapprochee: x.cible_rapprochee === true, source_rapprochee: x.source_rapprochee === true, applique: x.applique === true, libelle_reference: texte(x.libelle_reference),
});
/** AF2 : une rangée « destination » (part d'une facture affectée à la main) ; montant vide gardé vide. */
export const enDestination = (x) => ({ ...x, montant_ht: nombre(x.montant_ht), sans_chantier: x.sans_chantier === true, chantier: x.chantier ?? '', affectee: x.affectee === true });

export const enFactureTableau = (x) => ({
  ...x, montant_ht: nombre(x.montant_ht), nb_alertes: nombre(x.nb_alertes) ?? 0, jours_attente: nombre(x.jours_attente),
  acceptee_malgre_alerte: x.acceptee_malgre_alerte === null || x.acceptee_malgre_alerte === undefined ? null : x.acceptee_malgre_alerte === true,
  sans_chantier: x.sans_chantier === true, date_future: x.date_future === true, chantier: x.chantier ?? '',
});

/** A87 : une ligne de rapprochements_articles lue (validé si valide_le). */
export const enEtatRapprochement = (x) => ({ article_fournisseur_id: String(x.article_fournisseur_id), article_reference_id: texte(x.article_reference_id), etat: x.valide_le ? 'valide' : 'suggere' });
/**
 * A87 (relecture Fable B1) : Map article → 'valide' | 'suggere', avec la règle de l'écran Articles (achatsarticles/logique.js, construireListe) : un rapprochement relie
 * AU MOINS DEUX articles ; une suggestion non validée dont la référence a moins de 2 lignes de rapprochement n'est pas une suggestion : l'article redevient
 * « À rapprocher » (absent de la Map). Un rapprochement validé reste, même seul pour sa référence.
 */
export function etatsRapprochements(lignes) {
  const r = lignes.map(enEtatRapprochement);
  const nb = new Map();
  for (const x of r) nb.set(x.article_reference_id, (nb.get(x.article_reference_id) ?? 0) + 1);
  return new Map(r.filter((x) => x.etat === 'valide' || (nb.get(x.article_reference_id) ?? 0) >= 2).map((x) => [x.article_fournisseur_id, x.etat]));
}
/** A87 : classe « Poids € » d'un article (A, B ou C ; une valeur inconnue devient C, comme l'écran Articles). */
export const enPoids = (x) => ({ article_fournisseur_id: String(x.article_fournisseur_id), classe: ['A', 'B', 'C'].includes(x.poids) ? x.poids : 'C' });
/**
 * A87 : la lecture du « Poids € » a échoué parce que la vue N'EXISTE PAS (ou n'est pas ouverte) pour cette base (404, relation inconnue, porte plus ancienne),
 * et non par une panne passagère (délai dépassé, base occupée, réseau) : même règle que l'écran Articles.
 */
export function poidsAbsentDeLaBase(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.statut === 404) return true;
  return e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee';
}

/**
 * AF2 (migration 103) : les parts des factures affectées à la main (v_td_factures_chantiers, affectee = vrai : aucune tant que personne n'a partagé ; tri total). Repli : vue absente
 * ou fermée par la porte (base sans 103, même règle que poidsAbsentDeLaBase) : aucune part, les calculs d'avant, sans message. Une vraie panne lève (message d'aujourd'hui).
 */
export async function lireDestinations(base) {
  try {
    const r = await base.lire(VUE_FACTURES_CHANTIERS, { colonnes: COLONNES_DESTINATIONS, filtres: [['affectee', 'eq', 'true']],
      tri: [{ col: 'date_ref', asc: false }, 'facture_id', 'ou', 'chantier_id'] });
    return { lignes: r.lignes.filter((x) => x.affectee === true).map(enDestination), tronque: r.tronque, message: r.message };
  } catch (e) {
    if (poidsAbsentDeLaBase(e)) return { lignes: [], tronque: false, message: '' };
    throw e;
  }
}

/** Message commun des lectures qui ont atteint le plafond de pages (jamais une liste coupée présentée comme complète). */
export const messages = (...reponses) => [...new Set(reponses.map((r) => r.message).filter(Boolean))].join(' ');

