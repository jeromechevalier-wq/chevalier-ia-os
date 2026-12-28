// Le service de LECTURE de la seconde adresse « /assistant » (26/12/2026). Il est neuf exprès : il ne reçoit ni le service des Achats, ni n8n, ni l'ajout de facture, ni les gestes.
// Sa seule façon d'atteindre la base est `transaction`, où « lecture seule » est écrit EN DUR (aucun paramètre ne l'enlève) : la base refuse toute écriture faite dedans.
// Liste de vues à part (LECTURES_ASSISTANT_V2) : toute vue de plus passe par sa propre PR « porte ouverte ». Jamais les achats ligne par ligne de tous les articles.
// Journal : action, statut, code seulement.
// PR 2 (A4, A5, A3, A30, A35, chercher) : les fonctions de lecture des Achats et la recherche, branchées sur CETTE transaction (mêmes chiffres qu'à l'écran).
import { creerLecturesAchats, ErreurAchats } from './assistant-achats.js';
import { creerServiceRechercheAchats, facturesDuNumero, ACTION_RECHERCHE } from './recherche-achats.js';
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { analyserRequete, sqlLecture, LIMITE_MAX, ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { ErreurAssistant } from '../mcp/assistant/erreurs.js';
import { creerLecturesChantiersEtBons } from './assistant-lecture-chantiers.js';
import { creerLecturesSynthese } from './assistant-lecture-synthese.js';

/**
 * Les vues que « /assistant » peut lire : toutes déjà ouvertes à l'ÉCRAN (LECTURES_NAVIGATEUR) ; la plupart aussi à l'assistant d'avant (LECTURES_ASSISTANT).
 * Jamais les achats ligne par ligne de tous les articles.
 * Ce qui est lu en dehors de cette liste, dans la même transaction « lecture seule » : HORS_LISTE_ASSISTANT, plus bas.
 */
export const LECTURES_ASSISTANT_V2 = Object.freeze([
  // référentiel et factures
  'factures', 'chantiers', 'etablissements_fournisseur', 'fournisseurs', 'lignes_facture', 'lignes_facture_detail', 'v_factures_test', 'factures_etat_ia', 'factures_cases_ia',
  'factures_agence_trouvee', 'factures_rejets', 'factures_meme_confirmes', 'factures_meme_refus', 'v_factures_meme_confirmees', 'v_factures_a_reclamer', 'v_factures_saisie_ecarts',
  'v_factures_comptage', 'v_factures_corrections_etat', 'v_corrections_facture', 'v_ibans_reconnus', 'v_historique_facture', 'v_historique_facture_total', 'v_lignes_prix_reference',
  'v_affectation_endroits', 'v_affectation_lignes', 'v_chantiers_lus_bons', 'v_chantiers_lus_factures', 'v_achats_supprimes',
  // hausses et négociations
  'v_reglages_achats', 'v_hausses_etat', 'v_hausses_passage', 'v_hausses_a_verifier', 'v_hausses_cartes', 'v_hausses_calcul_surcout', 'v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois',
  'v_negociations', 'v_negociations_totaux', 'v_discussions', 'v_discussions_suivi', 'v_journal_negociation', 'v_contacts_fournisseur', 'v_contacts_fournisseur_agence',
  'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_enjeux_hausses',
  // articles
  'articles_fournisseur', 'articles_reference', 'rapprochements_articles', 'v_articles_nature', 'v_articles_rejetes_seulement', 'v_td_articles_poids', 'v_refus_rapprochements',
  'v_suggestions_ia_raisons',
  // PR 3 « porte ouverte » (lectures de la PR 4 : A1, A2, A18, A23, A24, A36, A42, A43), ouvertes à l'écran mais pas à l'assistant d'avant : par facture, par chantier,
  // par fournisseur ou par bon de livraison, jamais par ligne d'achat (v_td_prix_lignes, v_td_prix_evolution et v_comptes_montants restent fermées).
  // tableau de bord, dépenses et chantiers
  'v_td_factures', 'v_td_factures_chantiers', 'v_td_chantiers', 'v_chantiers_statut', 'v_factures_avancement', 'v_factures_points_acquittes', 'v_hausses_a_traiter',
  // fournisseurs
  'v_td_fournisseurs_fiches', 'v_td_fournisseurs_agences', 'v_td_fournisseurs_factures',
  // bons de livraison
  'v_bl_facture', 'v_bl_rapprochement', 'v_bl_recus', 'v_bl_types', 'v_bl_ecritures_main',
  'v_bl_factures_avancement', // la colonne « BL » : des sommes par facture (tableau de bord)
]);
/**
 * Ce que la fiche et les listes lisent EN DEHORS de la liste ci-dessus, par les requêtes SELECT écrites dans les lectures partagées avec « /mcp » :
 * les points acquittés, les bons déjà facturés, l'interrupteur de validation, la question « même facture ? » et les unités des articles.
 */
export const HORS_LISTE_ASSISTANT = Object.freeze({
  vues: Object.freeze(['v_factures_points_acquittes', 'v_bons_deja_factures']),
  // rapport_categories_achat : « dépenses par catégorie » (PR 4), la fonction de l'écran « Rapports », déjà ouverte à l'assistant d'avant.
  fonctions: Object.freeze(['sans_validation_actif', 'facture_meme_a_trancher', 'facture_meme_confirmee', 'liste_unites', 'rapport_categories_achat']),
});
/** Colonnes qui ne sortent JAMAIS de ces vues : un chemin de fichier et les e-mails des personnes. */
export const COLONNES_INTERDITES = Object.freeze({
  v_bl_recus: Object.freeze(['fichier_path', 'lu_par']),
  v_td_factures: Object.freeze(['decide_par']),
  v_hausses_a_traiter: Object.freeze(['decide_par']),
  v_factures_points_acquittes: Object.freeze(['cree_par']),
});
/** Sans la vue (ou sans réglage), la base compare sur 12 mois (même règle que l'écran). */
export const PERIODE_SANS_REGLAGE = 12;
export const MESSAGE_PAS_BRANCHEE = 'La base n’est pas encore branchée dans cet espace.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_ACCES_REFUSE = 'Ce compte n’a pas accès à la base de cet espace.';

/** Lecteur d'UNE transaction : seulement LECTURES_ASSISTANT_V2, colonnes nommées, tri obligatoire (requêtes fabriquées par porte-requetes.js, jamais à la main). */
export function lecteur(cx, catalogue) {
  const lire = async (vue, { colonnes, filtres = [], tri, limite = LIMITE_MAX, decalage = 0 }) => {
    if (!LECTURES_ASSISTANT_V2.includes(vue)) throw new ErreurAssistant('Cette lecture n’est pas ouverte à l’assistant : à voir à l’écran.', 'lecture_refusee');
    if (!colonnes?.length || !tri?.length) throw new ErreurAssistant(MESSAGE_SOUCI, 'lecture_mal_formee');
    const interdites = COLONNES_INTERDITES[vue] ?? [];
    if ([...colonnes, ...filtres.map(([c]) => c), ...tri.map((t) => t.split('.')[0])].some((c) => interdites.includes(c))) throw new ErreurAssistant(MESSAGE_SOUCI, 'colonne_interdite');
    const paires = [['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(limite)], ['offset', String(decalage)], ...filtres];
    const requete = sqlLecture(vue, analyserRequete(paires, catalogue, vue));
    return (await cx.interroger(requete.sql, requete.valeurs)).rows;
  };
  lire.aColonne = (vue, colonne) => catalogue?.relations?.get(vue)?.has(colonne) === true;
  return lire;
}

/**
 * `lireConfiguration` : async → configuration de la porte (lève ConfigurationAbsente) ; `ouvrirConnexion(config)` : base/cloudsql.js ;
 * `estCompteAutorise(email)` : comptes_autorises, revérifié AVANT d'ouvrir la base (fermé par défaut) ; `lireIdentite` : l'identité attendue sur une facture (contrôles).
 */
export function creerServiceLectureAssistant({ lireConfiguration, ouvrirConnexion, estCompteAutorise, lireIdentite, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  /** LA seule primitive vers la base : `travail(cx, catalogue, config, vuesPermises)` dans une transaction « lecture seule ». */
  async function transaction(email, action, travail, options = {}) {
    const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
    let permis = false;
    try { permis = !!e && (await estCompteAutorise(e)) === true; } catch { permis = false; }
    if (!permis) throw new ErreurAssistant(MESSAGE_ACCES_REFUSE, 'acces_refuse');
    let config;
    try { config = await lireConfiguration(); } catch (err) {
      throw new ErreurAssistant(MESSAGE_PAS_BRANCHEE, err instanceof ConfigurationAbsente ? 'pas_branchee' : 'secret');
    }
    try {
      return await acces.dansTransaction(config, { voie: 'assistant', utilisateur: e }, true, (cx, cat) => travail(cx, cat, config, LECTURES_ASSISTANT_V2), null, options);
    } catch (err) {
      if (err instanceof ErreurAssistant || err instanceof ErreurAchats) throw err;
      journal({ action, statut: 'erreur', code: err instanceof ErreurConnexionBase ? 'base_injoignable' : (typeof err?.code === 'string' ? err.code.slice(0, 20) : 'erreur') });
      throw new ErreurAssistant(MESSAGE_SOUCI, 'base');
    }
  }

  const achats = creerLecturesAchats({ transactionLecture: transaction, estCompteAutorise, lireIdentite, maintenant, journal });
  const recherche = creerServiceRechercheAchats({ lireConfiguration, ouvrirConnexion, estCompteAutorise, maintenant, journal, transactionLecture: transaction });

  const chantiersEtBons = creerLecturesChantiersEtBons({ transaction, lecteur });
  const synthese = creerLecturesSynthese({ transaction, lecteur, journal });

  /** Seules NOS phrases sortent : un refus des lectures garde la sienne, le reste devient un message général. */
  const traduire = (fonction) => async (...args) => {
    try { return await fonction(...args); } catch (err) {
      if (err instanceof ErreurAssistant) throw err;
      if (err instanceof ErreurAchats || err instanceof ErreurPorte || err?.name === 'ErreurParametre') throw new ErreurAssistant(err.message, typeof err.code === 'string' ? err.code.slice(0, 40) : 'refus');
      throw err;
    }
  };

  return Object.freeze({
    /** La période de comparaison des prix de l'espace, en mois. */
    periodeComparaison: traduire((email) => transaction(email, 'periode_comparaison', async (cx, cat, config, vues) => {
      const lire = lecteur(cx, cat);
      if (!lire.aColonne('v_reglages_achats', 'periode_mois')) return PERIODE_SANS_REGLAGE;
      const mois = Number((await lire('v_reglages_achats', { colonnes: ['periode_mois'], tri: ['periode_mois'], limite: 1 }))[0]?.periode_mois);
      return Number.isInteger(mois) && mois > 0 ? mois : PERIODE_SANS_REGLAGE;
    })),
    /** Avec `filtre`, la réponse porte aussi `factures.duNumero` : les factures dont le numéro (et le fournisseur donné) correspondent. */
    chercher: traduire(async (email, saisie, filtre) => {
      const r = await recherche.executer({ voie: 'assistant', email }, { action: ACTION_RECHERCHE, saisie, tout: true });
      return filtre ? { ...r, factures: { ...r.factures, duNumero: facturesDuNumero(r.factures.resultats, saisie, filtre.fournisseur) } } : r;
    }),
    factures: traduire((demande, enPlus) => achats.listerFactures(demande, enPlus)),
    facture: traduire((demande) => achats.lireFacture(demande)),
    affectation: traduire((demande) => achats.lireAffectation(demande)),
    supprimes: traduire((demande) => achats.listerSupprimes(demande)),
    hausses: traduire((demande, enPlus) => achats.listerHausses(demande, enPlus)),
    surcoutFournisseurs: traduire((demande) => achats.listerSurcoutFournisseurs(demande)),
    coutHausses: traduire((demande) => achats.listerCoutHaussesFournisseurs(demande)),
    negociations: traduire((demande) => achats.listerNegociations(demande)),
    contacts: traduire((demande) => achats.listerContactsFournisseur(demande)),
    articles: traduire((demande) => achats.listerArticlesAchat(demande)),
    chantiers: traduire(chantiersEtBons.chantiers),
    chantier: traduire(chantiersEtBons.chantier),
    bons: traduire(chantiersEtBons.bons),
    // PR 4, seconde partie (la fiche, puis sa courbe). Les notes d'un article interne ne sont pas lues ici (leur table n'est pas dans la liste).
    articleInterne: traduire(async (demande) => {
      const fiche = await achats.lireArticleInterneAchat({ ...demande, sansNotes: true });
      // La courbe est en plus : en panne, la fiche sort quand même.
      const courbe = await synthese.courbeArticle(demande.email, demande.articleInterneId, { maintenant: new Date(maintenant()) }).catch(() => null);
      return { ...fiche, courbe };
    }),
    tableau: traduire(synthese.tableau),
    fournisseurs: traduire(synthese.fournisseurs),
    fournisseur: traduire(synthese.fournisseur),
    depensesFournisseurs: traduire(synthese.depensesFournisseurs),
    depensesMois: traduire(synthese.depensesMois),
    depensesCategories: traduire(synthese.depensesCategories),
  });
}
