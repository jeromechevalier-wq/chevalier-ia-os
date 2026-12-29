// Données du module « Rentabilité chantier » : les LECTURES passent seulement par le client de la base (js/os/acces-base.js : vues nommées, colonnes nommées, tri obligatoire), les deux GESTES
// (changer le vendu, créer un chantier, changer de mode) seulement par la couche des actions (js/os/actions-metier.js). Aucun appel réseau n'est écrit ici ; `client` et `actions` sont donnés (les tests donnent un faux réseau).
// Tout vient de la migration 187 : la marge, son pourcentage, les achats et le nombre de factures sont ceux de la base, jamais recalculés.

export const VUE_CHIFFRES = 'v_rentabilite_chantiers';
export const COLONNES_CHIFFRES = ['chantier_id', 'code', 'chantier', 'client', 'statut_fr', 'archive', 'mode', 'vendu_ht', 'achats_ht', 'nb_factures_comptees', 'main_oeuvre_ht', 'heures', 'marge_ht', 'marge_pct', 'marge_etat'];
/** La liste : les mêmes, plus `statut` (les onglets « En cours » et « Terminés »). */
export const COLONNES_LISTE = [...COLONNES_CHIFFRES, 'statut'];
export const VUE_VENDU = 'v_chantiers_vendu';
export const COLONNES_VENDU = ['chantier_id', 'vendu_ht', 'vendu_depuis_le', 'vendu_origine'];
export const VUE_HISTORIQUE = 'v_chantiers_vendus_historique';
export const COLONNES_HISTORIQUE = ['ordre', 'depuis_le', 'montant_ht', 'origine', 'en_cours'];
/** Une FONCTION de la base (pas une vue) : les factures d'UN chantier avec leurs catégories. */
export const FONCTION_FACTURES = 'rentabilite_factures_chantier';
/** Migration 210 (L6) : les mêmes factures, avec en plus le total HT de la facture. Absente ou fermée : on relit par l'ancienne fonction. */
export const FONCTION_PARTS = 'rentabilite_parts_chantier';
/** Une FONCTION de la base : le mode en service, « autonome » ou « relie » (aucune ligne = autonome). */
export const FONCTION_MODE = 'rentabilite_mode';
/** Migration 207 (L3) : heures reçues par chantier relié, chantiers à relier, derniers états des chantiers du logiciel relié. */
export const VUE_HEURES = 'v_rentabilite_heures';
export const COLONNES_HEURES = ['chantier_id', 'heures', 'main_oeuvre_ht', 'heures_cout_zero', 'dernier_jour'];
export const VUE_A_RELIER = 'v_chantiers_a_relier';
export const COLONNES_A_RELIER = ['cote', 'chantier_ref', 'chantier_id', 'code', 'nom', 'client', 'statut'];
export const VUE_CHANTIERS_TIERS = 'v_chantiers_tiers';
export const COLONNES_CHANTIERS_TIERS = ['chantier_ref', 'etat', 'nom', 'client', 'chantier_id', 'chantier_code', 'chantier_nom'];

/** Migration 224 : la source des achats en vigueur d'un chantier (une rangée seulement quand ce sont ceux du logiciel de chantier) et ses achats. */
export const VUE_ACHATS_VIGUEUR = 'v_achats_chantier_en_vigueur';
export const COLONNES_ACHATS_VIGUEUR = ['chantier_id', 'source', 'achats_ht', 'nb_achats', 'sous_traitance_ht', 'nos_factures_ht', 'nos_factures_nb', 'nos_factures_depuis'];
export const VUE_ACHATS_TIERS = 'v_achats_tiers_chantier';
export const COLONNES_ACHATS_TIERS = ['chantier_id', 'achat_ref', 'date_validation', 'categorie', 'designation', 'quantite', 'prix_unitaire', 'total_ht'];

/** Migration 208 (L2) : les salariés et leur taux, les heures saisies case par case, et leur somme par chantier et personne. */
export const VUE_OUVRIERS = 'v_ouvriers';
export const COLONNES_OUVRIERS = ['personne_id', 'nom', 'taux_ht', 'taux_depuis_le', 'taux_avant_ht', 'taux_avant_jusqu_au', 'nb_taux'];
export const VUE_MODE_EN_COURS = 'v_rentabilite_depuis';
export const VUE_HEURES_SAISIES = 'v_heures_saisies';
export const COLONNES_HEURES_SAISIES = ['jour', 'chantier_id', 'personne_id', 'personne', 'heures', 'taux_ht', 'cout_ht', 'compte'];
export const VUE_HEURES_PERSONNES = 'v_heures_saisies_personnes';
export const COLONNES_HEURES_PERSONNES = ['chantier_id', 'personne_id', 'personne', 'heures', 'cout_ht', 'premier_jour', 'dernier_jour'];

/**
 * La base n'a pas encore la migration 187, ou le serveur ne l'ouvre pas encore (404, `relation_inconnue`, `lecture_refusee`).
 * Même règle que les modules Achats, recopiée ici car un module n'en importe pas un autre.
 */
export function vueAbsenteDeLaBase(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.statut === 404) return true;
  return e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee';
}

/** La fonction des parts n'est pas là : base sans la migration 210, ou serveur qui ne l'ouvre pas encore (une panne ordinaire n'en est pas une). */
export const fonctionAbsente = (e) => vueAbsenteDeLaBase(e) || e?.codeServeur === 'fonction_inconnue' || e?.codeServeur === 'fonction_refusee';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonnees({ client, actions }) {
  const unChantier = (id) => [['chantier_id', 'eq', String(id)]];

  /** L'en-tête et les cartes : les chiffres et le vendu en cours, lus ensemble. `chiffres` null = chantier introuvable. */
  async function lireChiffres(id) {
    const [chiffres, vendu] = await Promise.all([
      valeur(client).lire(VUE_CHIFFRES, { colonnes: COLONNES_CHIFFRES, filtres: unChantier(id), tri: ['chantier_id'] }),
      valeur(client).lire(VUE_VENDU, { colonnes: COLONNES_VENDU, filtres: unChantier(id), tri: ['chantier_id'] }),
    ]);
    return { chiffres: chiffres.lignes[0] ?? null, vendu: vendu.lignes[0] ?? null };
  }

  /** Tous les chantiers (archivés compris), une seule lecture : `{ lignes, tronque, message }`. */
  const lireChantiers = () => valeur(client).lire(VUE_CHIFFRES, { colonnes: COLONNES_LISTE, tri: ['code', 'chantier_id'] });

  /** Les factures du chantier ; `sansTotal` sur la liste quand la base ne sait pas donner le total de chaque facture. */
  async function lireFactures(id) {
    const demander = async (fonction) => {
      const r = await valeur(client).appeler(fonction, { p_chantier: String(id) });
      if (!Array.isArray(r)) throw new Error('Réponse inattendue : les factures du chantier ne sont pas une liste.');
      return r;
    };
    try { return await demander(FONCTION_PARTS); } catch (e) {
      if (!fonctionAbsente(e)) throw e;
      return Object.assign(await demander(FONCTION_FACTURES), { sansTotal: true });
    }
  }

  /** Les montants vendus, le plus récent d'abord. */
  async function lireHistorique(id) {
    return (await valeur(client).lire(VUE_HISTORIQUE, { colonnes: COLONNES_HISTORIQUE, filtres: unChantier(id), tri: [{ col: 'ordre', asc: false }] })).lignes;
  }

  /** Change le vendu : `montant` est un nombre. Réponse `{ ok, id }`, ou `{ ok, inchange: true }`. Un refus est levé avec la phrase du serveur. */
  const changerVendu = (id, montant) => valeur(actions).appelerActionMetier('changer_vendu_chantier', { chantier_id: String(id), montant_ht: montant });

  /** « + Chantier » : la porte unique `creer_chantier` ; `corps` est celui de achatscommun/nouveau-chantier.js. Rend `{ chantier_id }`. */
  const creerChantier = (corps) => valeur(actions).appelerActionMetier('creer_chantier', corps);

  /** 223 : la date de départ du mode en service (« AAAA-MM-JJ »), ou null (aucune ligne, base sans 223, lecture en échec). Lecture seule. */
  async function lireDepuisLe() {
    try {
      const r = await valeur(client).lire(VUE_MODE_EN_COURS, { colonnes: ['mode', 'depuis_le'], tri: ['mode'] });
      return r.lignes[0]?.depuis_le ? String(r.lignes[0].depuis_le).slice(0, 10) : null;
    } catch (e) {
      if (!vueAbsenteDeLaBase(e)) console.warn('Rentabilité : date du mode non lue', e?.codeServeur ?? e?.code ?? e?.message);
      return null;
    }
  }

  async function lireMode() {
    const r = await valeur(client).appeler(FONCTION_MODE, {});
    if (r !== 'autonome' && r !== 'relie') throw new Error('Réponse inattendue : le mode n\'est pas connu.');
    return r;
  }

  /** Change de mode à partir d'une date (AAAA-MM-JJ). Le serveur refuse tout autre compte que l'administrateur. */
  const reglerMode = (depuisLe, mode = 'autonome') => valeur(actions).appelerActionMetier('regler_mode_rentabilite', { mode, depuis_le: depuisLe });

  /** Les heures reçues : un chantier (`id`) ou tous. Une rangée par chantier RELIÉ. */
  const lireHeures = async (id = null) => (await valeur(client).lire(VUE_HEURES, { colonnes: COLONNES_HEURES, ...(id === null ? {} : { filtres: unChantier(id) }), tri: ['chantier_id'] })).lignes;
  const lireARelier = async () => (await valeur(client).lire(VUE_A_RELIER, { colonnes: COLONNES_A_RELIER, tri: ['cote', 'nom', 'chantier_ref', 'chantier_id'] })).lignes;
  const lireChantiersTiers = async () => (await valeur(client).lire(VUE_CHANTIERS_TIERS, { colonnes: COLONNES_CHANTIERS_TIERS, tri: ['nom', 'chantier_ref'] })).lignes;

  /** Les chantiers dont les achats viennent du logiciel de chantier (`id` : un seul). Base sans la migration 224 : aucun, comme avant. Une panne ou une lecture refusée est levée : la source n'est alors PAS connue. */
  async function lireSourcesAchats(id = null) {
    try {
      return (await valeur(client).lire(VUE_ACHATS_VIGUEUR, { colonnes: COLONNES_ACHATS_VIGUEUR, ...(id === null ? {} : { filtres: unChantier(id) }), tri: ['chantier_id'] })).lignes.filter((l) => l.source === 'tiers');
    } catch (e) {
      if (e?.codeServeur !== 'lecture_refusee' && vueAbsenteDeLaBase(e)) return [];
      throw e;
    }
  }
  /** Les achats reçus d'un chantier, le plus récemment validé d'abord : `{ lignes, tronque, message }`. */
  const lireAchatsTiers = (id) => valeur(client).lire(VUE_ACHATS_TIERS, { colonnes: COLONNES_ACHATS_TIERS, filtres: unChantier(id), tri: [{ col: 'date_validation', asc: false }, 'achat_ref'] });

  // L'état et l'historique de connexion ne se lisent pas comme des tables : ce sont des actions `tiers_` (le secret ne sort jamais du serveur).
  const porte = (nom, corps = {}) => valeur(client).action(nom, corps);
  const lireEtatTiers = () => porte('tiers_etat');
  const lireEchanges = async ({ avant = null, problemes = false } = {}) => porte('tiers_historique', { ...(avant === null || avant === undefined ? {} : { avant }), ...(problemes ? { problemes: true } : {}) });
  const testerConnexion = () => porte('tiers_tester_connexion');
  const mettreAJourTiers = () => porte('tiers_mettre_a_jour');
  const relierChantier = (ref, chantierId) => porte('tiers_relier_chantier', { ref, chantier_id: chantierId });
  const creerEtRelier = (ref) => porte('tiers_relier_chantier', { ref, creer: true });
  const delierChantier = (ref) => porte('tiers_delier_chantier', { ref });

  // L2 : les heures saisies ici. Les deux gestes passent par la couche des actions.
  const lireOuvriers = async () => (await valeur(client).lire(VUE_OUVRIERS, { colonnes: COLONNES_OUVRIERS, tri: ['nom', 'personne_id'] })).lignes;
  /** Les cases du `debut` au `fin` compris. */
  async function lireSemaine(debut, fin) {
    const r = await valeur(client).lire(VUE_HEURES_SAISIES, { colonnes: COLONNES_HEURES_SAISIES, filtres: [['jour', 'gte', debut], ['jour', 'lte', fin]], tri: ['jour', 'chantier_id', 'personne_id'] });
    if (r.tronque) throw new Error(r.message || 'Lecture incomplète des heures.');
    return r.lignes;
  }
  /** TOUTES les cases, sans période (la sauvegarde) : `{ lignes, tronque, message }`. */
  const lireToutesLesHeures = () => valeur(client).lire(VUE_HEURES_SAISIES, { colonnes: COLONNES_HEURES_SAISIES, tri: ['jour', 'chantier_id', 'personne_id'] });
  const lirePersonnesDuChantier = async (id) => (await valeur(client).lire(VUE_HEURES_PERSONNES, { colonnes: COLONNES_HEURES_PERSONNES, filtres: unChantier(id), tri: ['personne', 'personne_id'] })).lignes;
  const lireJoursDePersonne = async (id, personne) => (await valeur(client).lire(VUE_HEURES_SAISIES, { colonnes: COLONNES_HEURES_SAISIES, filtres: [...unChantier(id), ['personne_id', 'eq', String(personne)]], tri: [{ col: 'jour', asc: false }] })).lignes;
  /** La migration 208 est-elle là ? Seule une vue ABSENTE répond non : une panne passagère ne change rien aux chiffres affichés. */
  async function heuresInstallees() {
    try { await lireOuvriers(); } catch (e) { return !vueAbsenteDeLaBase(e); }
    return true;
  }
  const poserTaux = (personneId, taux) => valeur(actions).appelerActionMetier('poser_taux_personne', { personne_id: String(personneId), taux_ht: taux });
  const enregistrerSemaine = (lundi, cases) => valeur(actions).appelerActionMetier('enregistrer_heures_semaine', { lundi, cases });

  return { heuresInstallees, lireOuvriers, lireSemaine, lireToutesLesHeures, lirePersonnesDuChantier, lireJoursDePersonne, poserTaux, enregistrerSemaine, lireChantiers, lireChiffres, lireFactures, lireHistorique, changerVendu, creerChantier, lireMode, lireDepuisLe, reglerMode,
    lireHeures, lireSourcesAchats, lireAchatsTiers, lireARelier, lireChantiersTiers, lireEtatTiers, lireEchanges, testerConnexion, mettreAJourTiers, relierChantier, creerEtRelier, delierChantier };
}
