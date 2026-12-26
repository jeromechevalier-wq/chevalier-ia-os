// Données d'un chantier, partagées par les modules « Chantiers » et « Rentabilité chantier » (L6, 25/12/2026 ; nées dans le module Chantiers, 24/11/2026, PR 6) : les LECTURES passent seulement par le client de la base (js/os/supabase.js : tables ou vues nommées, colonnes nommées,
// tri obligatoire, plafond de pages dit à l'écran) ; les ACTIONS qui comptent (créer, modifier, archiver, désarchiver) seulement par la couche des actions (js/os/actions-metier.js :
// ticket neuf à usage unique, n8n garde les règles) ; les FAVORIS par les deux fonctions de la base (lister_favoris_os, basculer_favori_os). Aucun appel réseau n'est écrit ici.
// Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés (l'écran les prend dans js/os/acces-base.js ; les tests, un faux réseau).
import { corpsCreationChantier, champsModifies, indexerChiffres, COLONNES_CHIFFRES } from './chantiers-logique.js';
import { favorisDeReponse, GENRE_CHANTIER } from './favoris.js';

/** Favoris de chantier lus dans la réponse de la base : seulement le genre « chantier ». */
export const favorisDeChantiers = (reponse) => favorisDeReponse(reponse).filter((f) => f.genre === GENRE_CHANTIER);

/**
 * AF2 : la vue des parts (migration 103) est absente ou fermée par la porte (404, `relation_inconnue`, `lecture_refusee`) : repli sans message.
 * Même règle que tableauachats et achatsarticles, recopiée ici car un module Achats n'importe pas un autre module (test A5).
 */
export function vueAbsenteDeLaBase(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.statut === 404) return true;
  return e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee';
}

/** Le statut en vigueur posé sur les chantiers (jamais sur la table) : `statut` devient celui montré, `vient_de` et `archive_la_bas` disent d'où il vient. */
export function avecStatutEnVigueur(chantiers, statuts) {
  if (!statuts?.size) return chantiers;
  return chantiers.map((c) => {
    const s = statuts.get(String(c.id));
    if (!s) return c;
    // 221, 223 : les valeurs lues sont déjà les leurs, elles ne se changent pas ici.
    const n = { ...c, ...(s.nom_de_la_bas ? { nom_de_la_bas: true } : {}), ...(s.recu ? { recu: s.recu, a_jour_au: s.a_jour_au } : {}) };
    if (!s.statut) return n;
    return { ...n, statut: s.statut, vient_de: s.vient_de ?? null, archive_la_bas: s.archive_la_bas === true };
  });
}

/** Colonnes lues dans la table des chantiers (jamais d'étoile). */
export const COLONNES_CHANTIERS = ['id', 'nom', 'code', 'client', 'statut', 'archive', 'adresse', 'budget_ht', 'date_debut', 'date_fin_prevue', 'date_fin_reelle'];
export const TABLE_CHANTIERS = 'chantiers';
/** Vue de la base qui donne, par chantier : budget, accepté, en attente, reste et part du budget (les avoirs comptent en négatif). */
export const VUE_CHIFFRES = 'v_td_chantiers';

/**
 * Fiche d'un chantier (onglets à deux niveaux, rang 2) : les factures du chantier, lues dans la vue v_td_factures_chantiers (AF2, migration 103 : la MÊME que celle dont v_td_chantiers tire
 * « accepté » et « en attente » : une rangée par endroit d'une facture, donc la part d'une facture partagée sur ce chantier ; même formule, avoirs en négatif, factures de test écartées).
 * Sans facture partagée, elle rend exactement ce que rendait v_td_factures. Seulement les statuts « à valider » et « acceptée » (les refusées ne comptent pas dans le budget). Colonnes nommées, tri obligatoire.
 */
export const VUE_FACTURES_CHANTIER = 'v_td_factures_chantiers';
/** Repli (AF2, 15/12/2026) : base sans la migration 103 (vue absente ou pas encore ouverte par la porte) : la lecture d'avant, sans message d'erreur. */
export const REPLI_VUE_FACTURES_CHANTIER = 'v_td_factures';
export const COLONNES_FACTURES_CHANTIER = ['facture_id', 'numero', 'fournisseur_affiche', 'statut', 'montant_ht', 'date_facture', 'date_ref', 'mois'];
/** L6 : le total HT de la facture, demandé à la vue des parts seulement (le repli n'a pas la colonne : le total y est le montant). */
export const COLONNES_FACTURES_PARTS = [...COLONNES_FACTURES_CHANTIER, 'montant_facture_ht'];
/** L6 : le statut en vigueur d'un chantier (mode relié à un logiciel de chantier : celui du logiciel). Vue absente ou fermée : notre statut. */
export const VUE_STATUTS = 'v_chantiers_statut';
export const COLONNES_STATUTS = ['chantier_id', 'statut', 'statut_fr', 'vient_de', 'archive_la_bas'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** 221 : les chantiers dont le nom vient du logiciel de chantier. Base sans 221 : la vue manque, rien n'est grisé. */
export const VUE_NOMS_RECUS = 'v_chantiers_nom_recu';
/** 223 : tout ce qui vient de là-bas sur un chantier relié, et de quand date la lecture. Base sans 223 : la vue manque, seul le nom (221) est grisé. */
export const VUE_RECUS = 'v_chantiers_recus';
export const COLONNES_RECUS = ['chantier_id', 'nom', 'client', 'date_debut', 'date_fin', 'adresse', 'a_jour_au'];

/** La ligne de la vue → ce que l'écran en retient : la valeur du client, et quels champs viennent de là-bas. */
export const recuDe = (l) => ({
  // Une ligne = le chantier a été copié : ses valeurs sont les leurs, même vides. Adresse NULL = jamais lue.
  recu: { client: l.client ?? '', date_debut: true, date_fin_prevue: true, adresse: l.adresse !== null && l.adresse !== undefined },
  nom_de_la_bas: Boolean(l.nom),
  a_jour_au: l.a_jour_au ?? null,
});

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonnees({ client, actions }) {
  /** Tous les chantiers (archivés compris : l'écran sépare les vues). Renvoie { chantiers, tronque, message } ; le tri par nom puis identifiant rend les pages stables. */
  async function chargerChantiers() {
    const r = await valeur(client).lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS, tri: ['nom', 'id'] });
    return { chantiers: r.lignes, tronque: r.tronque, message: r.message };
  }

  /** Chiffres du budget par chantier (Map : identifiant -> ligne). */
  async function chargerChiffres() {
    const r = await valeur(client).lire(VUE_CHIFFRES, { colonnes: COLONNES_CHIFFRES, tri: ['chantier_id'] });
    return { chiffres: indexerChiffres(r.lignes), tronque: r.tronque, message: r.message };
  }

  /** Les factures « à valider » et « acceptée » d'un chantier (fiche). Renvoie { lignes, tronque, message } ; une lecture coupée par le plafond est dite incomplète par l'écran. */
  async function chargerFacturesChantier(chantierId) {
    const demande = {
      colonnes: COLONNES_FACTURES_CHANTIER,
      filtres: [['chantier_id', 'eq', String(chantierId)], ['statut', 'in', ['a_valider', 'acceptee']]],
      tri: [{ col: 'date_ref', asc: false }, 'facture_id'],
    };
    let r;
    try {
      r = await valeur(client).lire(VUE_FACTURES_CHANTIER, { ...demande, colonnes: COLONNES_FACTURES_PARTS });
    } catch (e) {
      if (!vueAbsenteDeLaBase(e)) throw e;
      r = await valeur(client).lire(REPLI_VUE_FACTURES_CHANTIER, demande);
      r = { ...r, lignes: r.lignes.map((l) => ({ ...l, montant_facture_ht: l.montant_ht })) };
    }
    return { lignes: r.lignes, tronque: r.tronque, message: r.message };
  }

  /** 223 (et 221 à défaut) : marque ce qui vient de là-bas. Ne lève jamais : sans cette lecture, la base refuse toujours le changement, avec sa phrase. */
  async function marquerRecus(statuts) {
    const noter = (l, plus) => statuts.set(String(l.chantier_id), { ...statuts.get(String(l.chantier_id)), ...plus });
    const dire = (e) => console.warn('Informations venues du logiciel de chantier : non lues', e?.codeServeur ?? e?.code ?? e?.message);
    try {
      const r = await valeur(client).lire(VUE_RECUS, { colonnes: COLONNES_RECUS, tri: ['chantier_id'] });
      for (const l of r.lignes) noter(l, recuDe(l));
      return statuts;
    } catch (e) {
      if (!vueAbsenteDeLaBase(e)) dire(e);
    }
    try {
      const r = await valeur(client).lire(VUE_NOMS_RECUS, { colonnes: ['chantier_id'], tri: ['chantier_id'] });
      for (const l of r.lignes) noter(l, { nom_de_la_bas: true });
    } catch (e) {
      if (!vueAbsenteDeLaBase(e)) dire(e);
    }
    return statuts;
  }

  /** L6 : les statuts en vigueur (Map : identifiant -> ligne) ; vue absente : Map vide (notre statut, sans message). */
  async function chargerStatuts() {
    return marquerRecus(await lireStatuts());
  }

  async function lireStatuts() {
    try {
      const r = await valeur(client).lire(VUE_STATUTS, { colonnes: COLONNES_STATUTS, tri: ['chantier_id'] });
      return new Map(r.lignes.map((l) => [String(l.chantier_id), l]));
    } catch (e) {
      if (vueAbsenteDeLaBase(e)) return new Map();
      throw e;
    }
  }

  /** Favoris de chantier de la personne connectée. */
  async function chargerFavoris() {
    return favorisDeChantiers(await valeur(client).appeler('lister_favoris_os', {}));
  }

  /** Met ou retire le favori ; renvoie l'état APRÈS (true = en favori). */
  async function basculerFavori(genre, cle) {
    const r = await valeur(client).appeler('basculer_favori_os', { p_genre: genre, p_cle: cle });
    return r === true;
  }

  /** Crée un chantier (le code vide est attribué par la base). Réponse `{ ok, chantier_id }`. */
  const creerChantier = (champs) => valeur(actions).appelerActionMetier('creer_chantier', corpsCreationChantier(champs));

  /** Modifie un chantier : seulement les champs changés. Archiver = `{ archive: true }`, désarchiver = `{ archive: false }`. */
  const modifierChantier = (id, champs) => valeur(actions).appelerActionMetier('modifier_chantier', { id, champs });

  /** Modification depuis la fenêtre : calcule ce qui a changé ; renvoie false (rien envoyé) s'il n'y a aucun changement. */
  async function enregistrerChantier(origine, champs) {
    const modifies = champsModifies(origine, champs);
    if (Object.keys(modifies).length === 0) return false;
    await modifierChantier(origine.id, modifies);
    return true;
  }

  const archiver = (id) => modifierChantier(id, { archive: true });
  const desarchiver = (id) => modifierChantier(id, { archive: false });

  return { chargerStatuts, chargerChantiers, chargerChiffres, chargerFacturesChantier, chargerFavoris, basculerFavori, creerChantier, modifierChantier, enregistrerChantier, archiver, desarchiver };
}
