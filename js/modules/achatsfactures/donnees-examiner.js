// Données de la page « Examiner » du module Achats « Factures » (PR 8b). Les LECTURES passent seulement par le client de la base (js/os/supabase.js : tables nommées, colonnes nommées, tri obligatoire, plafond de pages) ;
// les ÉCRITURES qui comptent (valider, refuser, créer une agence, archiver, rouvrir, relier, ajouter une facture) seulement par la couche des actions (js/os/actions-metier.js : porte de la base,
// une porte par action depuis la PR A1 du 29/11/2026, ou webhook avec un ticket neuf pour une base Supabase ; la base garde les règles : rien n'est recopié ici). Le lien du PDF vient du client (`lienPdf` : adresse signée, jamais écrite en dur). Aucun appel réseau n'est écrit ici.
// Écart avec l'appli d'origine : elle lisait avec des jointures (`chantiers(nom)`, `fournisseurs(...)` dans les agences) ; le client ne lit qu'une table à la fois : les jointures sont refaites ici (même résultat).
import { LIMITE_HISTORIQUE, LIMITE_IBAN_AILLEURS } from './pastilles.js';
import { attendreNomsCourts } from '../achatscommun/noms-courts.js';
import { colonnesIbans, lireIbansFaux, TABLE_IBANS, TABLE_FACTURES, TABLE_CHANTIERS, TABLE_AGENCES } from './donnees.js';
import { corpsCreationAgence } from './agences.js';
import { marquerAttenteLecture } from './logique.js';
import { corpsCreationChantier } from './logique-appli.js';
import { lireEssais, lireFacturesTest } from '../achatscommun/essai.js';
import { corpsLiaison, corpsRouverture, construireCorps, corpsChangementChantier } from './decision.js';
import { estBaseSupabase } from '../achatscommun/ibans-faux.js';
import { lireHistoriqueIban } from '../achatscommun/ibans-faux.js';
import { lireDepassementsFacture, lireDiscussionsArticles, lireDiscussionsFacture, lireNegociationsDecisions, geste, noterSuivi as noterSuiviGeste } from '../achatscommun/a-negocier-donnees.js';
import { lireLettresFournisseurs } from '../achatscommun/negociation-fournisseur-donnees.js';
import { lireEtatCorrection, lireCorrections, factureAffichee } from './corrections-donnees.js';

export const COLONNES_FACTURE_EXAMINER = ['id', 'chantier_id', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'statut', 'motif_refus', 'date_decision', 'decide_par',
  'fichier_path', 'created_at', 'extraction', 'extraction_erreur', 'alertes_a_la_decision', 'acceptee_malgre_alerte', 'motif_acceptation', 'fournisseur_siren', 'numero_normalise',
  'iban_normalise', 'etablissement_id', 'type_document', 'lignes_etat', 'lignes_somme_ht', 'archivee_le', 'archivee_par'];
export const COLONNES_LIEES = ['id', 'statut', 'numero', 'numero_normalise', 'montant_ttc', 'date_facture', 'fournisseur', 'fournisseur_siren', 'iban_normalise', 'etablissement_id', 'date_decision'];
export const COLONNES_CHANTIERS_EXAMINER = ['id', 'nom', 'client', 'adresse', 'statut', 'code', 'archive'];
export const COLONNES_AGENCES_EXAMINER = ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'];
export const TABLE_FOURNISSEURS = 'fournisseurs';
export const COLONNES_FOURNISSEURS = ['id', 'siren', 'nom', 'statut'];
export const TABLE_LIGNES_FACTURE = 'lignes_facture';
// Négociation des hausses, partie 2 (02/12/2026) : `id` = l'identifiant de la ligne, pour retrouver celles qui dépassent le prix de référence (prix en rouge).
export const COLONNES_LIGNE = ['id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva'];
export const VUE_REPRISE = 'v_reprise_reouverture';
export const COLONNES_REPRISE = ['facture_id', 'chantier_id', 'etablissement_id'];
export const DOSSIER_PDF = 'factures';
export const SECONDES_LIEN_PDF = 600;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesExaminer({ client, actions }) {
  /** Une facture par son identifiant (null si introuvable), avec le nom de son chantier (jointure refaite ici). Lève une erreur si la lecture échoue. */
  async function lireFacture(id) {
    const c = valeur(client);
    // M16 : l'état des corrections part en même temps ; un SIREN ou un SIRET saisi à la main remplace la lecture (contrôles, IBAN, agence proposée).
    const etatCorrection = lireEtatCorrection(c, id);
    const r = await c.lire(TABLE_FACTURES, { colonnes: COLONNES_FACTURE_EXAMINER, filtres: [['id', 'eq', id]], tri: ['id'] });
    if (!r.lignes[0]) return null;
    const correction = await etatCorrection;
    const f = factureAffichee(r.lignes[0], correction);
    let chantiers = null;
    if (f.chantier_id) {
      try { const ch = await c.lire(TABLE_CHANTIERS, { colonnes: ['id', 'nom'], filtres: [['id', 'eq', f.chantier_id]], tri: ['id'] }); chantiers = ch.lignes[0] ? { nom: ch.lignes[0].nom } : null; } catch { chantiers = null; }
    }
    const { liste: [lue] } = await marquerAttenteLecture([{ ...f, archivee_le: f.archivee_le ?? null, chantiers }], actions);
    // Non énumérable : la facture garde la même forme qu'avant pour tous ses autres lecteurs.
    return Object.defineProperty(lue, 'etatCorrection', { value: correction, writable: true });
  }

  /** Autres factures du même fournisseur (même SIREN). Renvoie null si la liste est incomplète (limite atteinte) ; lève une erreur si la lecture échoue (l'appelant passe alors null aux contrôles). */
  async function listerMemeFournisseur(siren, sauf) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['fournisseur_siren', 'eq', siren], ['id', 'neq', sauf]], tri: ['id'], tailleLot: LIMITE_HISTORIQUE, pagesMax: 1 });
    return r.tronque || r.lignes.length >= LIMITE_HISTORIQUE ? null : r.lignes;
  }

  /** Factures d'AUTRES fournisseurs (SIREN différent) qui portent le même IBAN. Même règle : null si la limite est atteinte. */
  async function listerMemeIbanAilleurs(iban, siren, sauf) {
    const r = await valeur(client).lire(TABLE_FACTURES, { colonnes: COLONNES_LIEES, filtres: [['iban_normalise', 'eq', iban], ['fournisseur_siren', 'neq', siren], ['id', 'neq', sauf]], tri: ['id'], tailleLot: LIMITE_IBAN_AILLEURS, pagesMax: 1 });
    return r.tronque || r.lignes.length >= LIMITE_IBAN_AILLEURS ? null : r.lignes;
  }

  /** Tous les chantiers (le tri se fait côté écran). Une lecture coupée par le plafond est une erreur (jamais une liste tronquée présentée comme complète). */
  async function listerChantiers() {
    const r = await valeur(client).lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS_EXAMINER, tri: ['id'] });
    if (r.tronque) throw new Error(r.message);
    return r.lignes;
  }

  /** Toutes les agences (actives ou non), avec leur entreprise (jointure refaite ici). Lecture coupée par le plafond : erreur. */
  async function listerAgences() {
    const c = valeur(client);
    const [ag, fo] = await Promise.all([
      c.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES_EXAMINER, tri: ['id'] }),
      c.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEURS, tri: ['id'] }),
    ]);
    if (ag.tronque || fo.tronque) throw new Error(ag.message || fo.message);
    const parId = new Map(fo.lignes.map((x) => [x.id, x]));
    const liste = ag.lignes.map((a) => ({ ...a, fournisseur: parId.get(a.fournisseur_id) ?? null }));
    // Toutes les fiches (même sans agence), pour nommer la facture comme dans la liste : portées à part, la liste des agences garde sa forme.
    return Object.defineProperty(liste, 'fiches', { value: fo.lignes });
  }

  /** Les noms courts (062) : jamais d'exception, dictionnaire vide si illisibles ou trop lents. */
  const lireNomsCourts = () => attendreNomsCourts(valeur(client));

  /** Lignes d'une facture, dans l'ordre de la facture. Lève une erreur si la lecture échoue : l'écran dit « lecture impossible », jamais un faux « aucune ligne ». */
  async function listerLignes(factureId) {
    const r = await valeur(client).lire(TABLE_LIGNES_FACTURE, { colonnes: COLONNES_LIGNE, filtres: [['facture_id', 'eq', factureId]], tri: ['position'] });
    if (r.tronque) throw new Error(r.message);
    return r.lignes;
  }

  /** M16 : lignes détaillées, historique, doublons et suivis en cours d'une facture (voir corrections-donnees.js). Ne lève jamais. */
  const lireCorrectionsFacture = (f) => lireCorrections(valeur(client), f.id, f.etatCorrection ?? { disponible: 'absente', fiche: null });
  /** M16 : les gestes de la correction à la main, tous par la porte (la personne et le « par où » sont posés par le serveur). `lignes_semblables` ne fait que compter. */
  const corriger = (nom, corps) => valeur(actions).appelerActionMetier(nom, corps);
  const gestesDeCorrection = () => ({
    corrigerChamp: (factureId, champ, v) => corriger('corriger_champ', { facture_id: factureId, champ, valeur: v }),
    corrigerLigne: (ligneId, champ, v, memeCode = false) => corriger('corriger_ligne', { ligne_id: ligneId, champ, valeur: v, ...(memeCode ? { appliquer_meme_code: true } : {}) }),
    ajouterLigne: (factureId) => corriger('ajouter_ligne', { facture_id: factureId }),
    revenirChamp: (factureId, champ, ligneId = null) => corriger('revenir_valeur_lue', { facture_id: factureId, champ, ...(ligneId ? { ligne_id: ligneId } : {}) }),
    revenirLot: (factureId, lotId) => corriger('revenir_valeur_lue', { facture_id: factureId, lot_id: lotId }),
    lignesSemblables: (ligneId) => corriger('lignes_semblables', { ligne_id: ligneId }),
  });

  /** Agence et chantier d'avant la dernière réouverture (068), ou null (jamais rouverte). Lève une erreur si la vue est absente ou illisible : l'écran garde alors son comportement ordinaire. */
  async function lireReprise(factureId) {
    const r = await valeur(client).lire(VUE_REPRISE, { colonnes: COLONNES_REPRISE, filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] });
    return r.lignes[0] ?? null;
  }

  /** Confirmations d'IBAN (actives et révoquées). Lève une erreur si la lecture échoue ou est incomplète : les contrôles d'IBAN ne passent alors jamais au vert. */
  async function listerIbansConfirmes() {
    const c = valeur(client);
    const r = await c.lire(TABLE_IBANS, { colonnes: colonnesIbans(c), tri: [{ col: 'confirme_le', asc: false }, 'id'] });
    if (r.tronque) throw new Error(r.message);
    return r.lignes;
  }

  /** IBAN déclarés faux (019) : [] si la table n'existe pas dans cette base (Supabase, 019 pas installée) ; null si la lecture échoue (jamais de vert sur les IBAN).
   *  A80 : `iban` donné = seulement les déclarations de cet IBAN (la règle 041 et les contrôles de la facture n'ont besoin que de celles-là). */
  const listerIbansFaux = (iban = null) => lireIbansFaux(valeur(client), iban);

  /** A41 : les fournisseurs d'essai ({ ids, sirens }), ou null (aucun connu : contrôle SIRET normal). */
  const listerEssais = () => lireEssais(valeur(client));
  /** 11/12/2026 : ce couple (SIREN, IBAN) est-il connu par l'historique ? L'historique de CE couple seulement (achatscommun/ibans-faux.js), ou null (comme avant). */
  const lireHistorique = (siren, iban) => lireHistoriqueIban(valeur(client), undefined, { siren, iban });
  /** A64 : la facture est-elle une facture de test ? Map (vide si non) lue dans v_factures_test, ou null (036 pas installée, Supabase, échec : on ne sait pas). */
  const lireTestFacture = (id) => lireFacturesTest(valeur(client), id);

  /** Lien temporaire (10 minutes) vers le PDF, renvoyé par la couche d'accès (adresse signée par la base). Lève une erreur si le PDF est absent ou inaccessible. */
  const lienPdf = (chemin) => valeur(client).lienPdf(DOSSIER_PDF, chemin, SECONDES_LIEN_PDF);

  // ---------------------------------------------------------------- écritures (la base garde les règles ; le corps est fabriqué par la logique pure, jamais l'identité de la personne)
  /** Accepter ou refuser. Lève ErreurAction (message du serveur, `code`) si refus ; lève une Error claire si un choix ou le motif manque (rien n'est envoyé). */
  const decider = (factureId, decision, motif, alertes, choix) => valeur(actions).validerFacture(construireCorps(factureId, decision, motif, alertes, choix));
  const creerAgence = (champs) => valeur(actions).appelerActionMetier('creer_agence', corpsCreationAgence(champs));
  /** Crée un chantier depuis la page Examiner (action `creer_chantier`, la même que l'écran Chantiers et le volet : aucune porte nouvelle). Réponse `{ ok, chantier_id }`. */
  const creerChantier = (champs) => valeur(actions).appelerActionMetier('creer_chantier', corpsCreationChantier(champs));
  const archiver = (id) => valeur(actions).appelerActionMetier('archiver', { facture_id: id });
  const desarchiver = (id) => valeur(actions).appelerActionMetier('desarchiver', { facture_id: id });
  const rouvrir = (id, motif) => valeur(actions).appelerActionMetier('rouvrir', corpsRouverture(id, motif));
  const relier = (id, chantierId) => valeur(actions).appelerActionMetier('relier_chantier', corpsLiaison(id, chantierId));
  // A32 : changer le chantier d'une facture déjà reliée (porte seulement : une base Supabase ne l'a pas, l'écran grise le bouton).
  const changerChantier = (id, ancienId, nouveauId) => valeur(actions).appelerActionMetier('changer_chantier', corpsChangementChantier(id, ancienId, nouveauId));
  const estSupabase = () => estBaseSupabase(valeur(client));
  // « À négocier » (051 et 052) : les lignes de CETTE facture au-dessus du prix de référence ({ lignes, absente } ; une panne lève une erreur), l'état des négociations de leurs articles
  // (v_discussions, { lignes, absente }), les lettres des fournisseurs ({ lettres, fiables }), et les gestes (une porte par action ; la personne vient du jeton vérifié par la porte).
  const lireDepassements = (factureId) => lireDepassementsFacture(factureId, valeur(client));
  const lireDiscussions = (articles) => lireDiscussionsArticles(articles, valeur(client));
  const lireDiscussionsDeFacture = (id) => lireDiscussionsFacture(id, valeur(client));
  const lireNegociations = (decisions) => lireNegociationsDecisions(decisions, valeur(client));
  const lireLettres = (presents) => lireLettresFournisseurs(presents, valeur(client));
  const mettreANegocier = (corps) => geste('mettre_a_negocier_ligne', corps, valeur(actions));
  const accepterPrix = (corps) => geste('accepter_prix_ligne', corps, valeur(actions));
  const noterResultat = (corps) => geste('noter_resultat_decision', corps, valeur(actions));
  // La note seule (053) : sa propre phrase quand la base ne l'a pas (celle de `geste` parle d'accepter le nouveau prix : fausse ici).
  const noterSuivi = (corps) => noterSuiviGeste(corps, valeur(actions));

  return { lireFacture, listerMemeFournisseur, listerMemeIbanAilleurs, listerChantiers, listerAgences, lireNomsCourts, listerLignes, lireReprise, listerIbansConfirmes, listerIbansFaux, listerEssais, lireHistorique, lireTestFacture, lienPdf, decider, creerAgence, creerChantier, archiver, desarchiver, rouvrir, relier,
    changerChantier, estSupabase, lireCorrectionsFacture, gestesDeCorrection, lireDepassements, lireDiscussions, lireDiscussionsDeFacture, lireNegociations, lireLettres, mettreANegocier, accepterPrix, noterResultat, noterSuivi };
}
