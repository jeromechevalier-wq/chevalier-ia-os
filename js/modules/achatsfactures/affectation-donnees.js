// AF3b (16/12/2026) : les lectures et l'écriture de l'étape « Chantiers » de la fiche d'une facture. LECTURES seulement par le client de la base (deux vues de la migration 100,
// ouvertes au navigateur par la porte) ; ÉCRITURE seulement par l'action existante `affecter_facture` (une personne, par la porte). Aucune règle d'héritage ici : la vue
// 'v_affectation_lignes' dit ce que chaque ligne reçoit ; 'v_affectation_endroits' dit ce qui est posé (toute la facture, chaque bon, chaque ligne) et l'ordre à renvoyer.
// Base sans 100 (vue inconnue, pas ouverte, 404) : { absente: true }, sans erreur : la fiche reste celle d'avant. Une vraie panne lève une erreur (l'écran dit « Réessayer »).
import { creerDonneesComptes } from './comptes-donnees.js';
import { creerDonneesCategories } from './categories-donnees.js';
import { vueAbsente } from '../achatscommun/periode-base.js';

export const VUE_ENDROITS = 'v_affectation_endroits';
export const VUE_LIGNES = 'v_affectation_lignes';
export const COLONNES_ENDROITS = ['facture_id', 'question', 'niveau', 'bon_numero', 'ligne_id', 'ligne_position', 'ordre', 'reponse', 'chantier_id', 'categorie', 'parts', 'origine', 'cree_par', 'endroit_existe'];
export const COLONNES_LIGNES_AFFECTEES = ['facture_id', 'rangee', 'ligne_id', 'position', 'montant_ht', 'quantite', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht', 'ou_vient_de', 'ou_ordre', 'partage_a_revoir', 'categorie', 'categorie_vient_de', 'categorie_utile'];

/** PERF1 · P5 : les tris des deux lectures (exportés : le plan de la page d'une facture les lit aussi). */
export const TRI_ENDROITS = ['niveau', 'bon_numero', 'ligne_id'];
export const TRI_LIGNES_AFFECTEES = ['rangee', 'position', 'ligne_id'];

// AF5a (20/12/2026, migration 136) : le chantier lu sur chaque bon et le chantier que la base propose. Base sans 136, vue fermée ou panne : AUCUNE proposition, sans erreur
// (l'étape reste celle d'avant). Réglages › Achats › « Noms de chantiers lus » : la vue des écritures retenues et l'action « Supprimer » (archive).
export const VUE_PROPOSITIONS = 'v_chantiers_lus_bons';
export const COLONNES_PROPOSITIONS = ['facture_id', 'bon_numero', 'chantier_lu', 'chantier_propose_id', 'source', 'raison'];
export const TRI_PROPOSITIONS = ['bon_numero'];
// 166 (23/12/2026) : le nom de chantier lu en tête d'une facture SANS bon, et le chantier proposé sur « Toute la facture ». Base sans 166 : rien, sans erreur.
export const VUE_PROPOSITION_FACTURE = 'v_chantiers_lus_factures';
export const COLONNES_PROPOSITION_FACTURE = ['facture_id', 'chantier_lu', 'chantier_propose_id', 'source', 'raison'];
export const TRI_PROPOSITION_FACTURE = ['facture_id'];
export const VUE_NOMS_LUS = 'v_noms_chantiers_lus';
export const COLONNES_NOMS_LUS = ['id', 'ecrit', 'chantier_id', 'chantier_nom', 'chantier_ferme', 'retenu_le', 'nb_proposes'];
// L10 (22/12/2026, migration 158) : la même table, fournisseur par fournisseur. Base sans 158 : l'ancienne vue, sans fournisseur.
export const VUE_NOMS_LUS_FOURNISSEURS = 'v_noms_chantiers_lus_fournisseurs';
// 177 (23/12/2026) : tous les liens « texte lu → choix » (chantiers et agences), leur étoile et leurs deux compteurs. Base sans 177 : la vue de 158, puis celle de 136.
export const VUE_CHOIX_RETENUS = 'v_choix_ia_retenus';
export const COLONNES_CHOIX_RETENUS = ['id', 'case_code', 'ecrit', 'choix_id', 'choix_nom', 'choix_ferme', 'mode_ia', 'retenu_le', 'nb_proposes', 'nb_valides', 'nb_autres', 'fournisseur_id', 'fournisseur_nom'];
export const COLONNES_NOMS_LUS_FOURNISSEURS = [...COLONNES_NOMS_LUS, 'fournisseur_id', 'fournisseur_nom'];

// 178 (23/12/2026) : pour UNE facture, chaque texte lu (agence, chantier en tête, chantier d'un bon), son lien, son étoile et ses validations de suite. Base sans 178, vue fermée ou panne :
// null, sans erreur ; l'écran garde alors le réglage par fournisseur.
export const VUE_LIENS_FACTURE = 'v_liens_ia_facture';
export const COLONNES_LIENS_FACTURE = ['facture_id', 'case_code', 'endroit', 'texte_lu', 'lien_id', 'choix_id', 'mode_ia', 'validations_de_suite', 'retenable'];
/** Les liens d'une case (`agence` ou `chantier`) de cette facture ; null : pas de vue. Ne lève jamais. */
export async function lireLiensFacture(client, factureId, caseCode) {
  try {
    const r = await client.lire(VUE_LIENS_FACTURE, { colonnes: COLONNES_LIENS_FACTURE, filtres: [['facture_id', 'eq', factureId], ['case_code', 'eq', caseCode]], tri: ['endroit'] });
    return r.tronque || !Array.isArray(r.lignes) ? null : r.lignes;
  } catch (err) {
    if (!vueAbsente(err)) console.warn('Facture : liens des textes lus illisibles', err?.code ?? err?.message);
    return null;
  }
}

// 245 : la tâche d'une facture (case « Tâche », seulement avec un logiciel de chantier relié).
export const VUE_TACHES_POSEES = 'v_affectation_taches';
export const COLONNES_TACHES_POSEES = ['facture_id', 'niveau', 'bon_numero', 'ligne_id', 'ordre', 'reponse', 'tache_ref', 'tache_nom', 'tache_chantier_id', 'cree_par'];
export const VUE_TACHES = 'v_taches_tiers';
export const COLONNES_TACHES = ['chantier_id', 'tache_ref', 'nom', 'statut_origine'];
export const VUE_PAS_RELIES = 'v_chantiers_a_relier';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/**
 * A10 (22/12/2026) : ce qui a été LU sur chaque bon (le texte tel quel et, sans proposition, la raison donnée par la base : inconnu, ambigu, ferme, depot), pour le montrer en petit
 * gris sous le bon. Rien n'est comparé ici : c'est la base (v_chantiers_lus_bons) qui décide quoi proposer.
 */
export function lusParBon(rangees) {
  const m = new Map();
  for (const r of rangees ?? []) {
    const numero = String(r?.bon_numero ?? '').trim();
    const texte = typeof r?.chantier_lu === 'string' ? r.chantier_lu.trim() : '';
    if (numero && texte && !m.has(numero)) m.set(numero, { texte, raison: r.chantier_propose_id ? null : (r.raison ?? null) });
  }
  return m;
}

/** 166 : ce qui a été lu en tête de la facture : { texte, raison, chantierId } ou null. Rien n'est comparé ici : c'est la base (v_chantiers_lus_factures) qui décide quoi proposer. */
export function luSurLaFacture(rangees) {
  const r = (rangees ?? [])[0];
  const texte = typeof r?.chantier_lu === 'string' ? r.chantier_lu.trim() : '';
  if (!texte) return null;
  return { texte, raison: r.chantier_propose_id ? null : (r.raison ?? null), chantierId: r.chantier_propose_id ? String(r.chantier_propose_id) : null };
}

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesAffectation({ client, actions }) {
  /** Ce qui est posé et ce que chaque ligne reçoit, pour UNE facture (les deux questions : « Où » et « Quoi »). { absente: true } si la base n'a pas ces vues. */
  async function lirePropositions(c, factureId, vue = VUE_PROPOSITIONS, colonnes = COLONNES_PROPOSITIONS, tri = TRI_PROPOSITIONS) {
    try {
      const r = await c.lire(vue, { colonnes, filtres: [['facture_id', 'eq', factureId]], tri: [...tri] });
      return r.tronque ? [] : r.lignes ?? [];
    } catch (err) {
      if (!vueAbsente(err)) console.warn('Facture : propositions de chantier illisibles', err?.code ?? err?.message);
      return [];
    }
  }
  async function lireAffectation(factureId) {
    const c = valeur(client);
    try {
      const [e, l, propositions, propositionFacture, liens] = await Promise.all([
        c.lire(VUE_ENDROITS, { colonnes: COLONNES_ENDROITS, filtres: [['facture_id', 'eq', factureId]], tri: [...TRI_ENDROITS] }),
        c.lire(VUE_LIGNES, { colonnes: COLONNES_LIGNES_AFFECTEES, filtres: [['facture_id', 'eq', factureId]], tri: [...TRI_LIGNES_AFFECTEES] }),
        lirePropositions(c, factureId),
        lirePropositions(c, factureId, VUE_PROPOSITION_FACTURE, COLONNES_PROPOSITION_FACTURE, TRI_PROPOSITION_FACTURE),
        lireLiensFacture(c, factureId, 'chantier'),
      ]);
      if (e.tronque || l.tronque) throw new Error(e.message || l.message || 'lecture coupée');
      return { absente: false, endroits: e.lignes ?? [], lignes: l.lignes ?? [], propositions, propositionFacture, liens };
    } catch (err) {
      if (vueAbsente(err)) return { absente: true, endroits: [], lignes: [], propositions: [], propositionFacture: [], liens: null };
      throw err;
    }
  }
  /**
   * 245 : les tâches posées sur la facture, celles des chantiers donnés et les chantiers pas reliés. null : AUCUNE trace à l'écran (mode autonome, ou base sans 245) ;
   * { panne: true } : la lecture a échoué. Ne lève jamais.
   */
  async function lireTaches(factureId, chantiers) {
    const c = valeur(client);
    let mode;
    try { mode = await c.appeler('rentabilite_mode', {}); } catch (err) { console.warn('Facture : mode illisible', err?.code ?? err?.message); return null; }
    if (mode !== 'relie') return null;
    try {
      const [p, t, s] = await Promise.all([
        c.lire(VUE_TACHES_POSEES, { colonnes: COLONNES_TACHES_POSEES, filtres: [['facture_id', 'eq', factureId]], tri: ['niveau', 'bon_numero', 'ligne_id'] }),
        chantiers.length ? c.lire(VUE_TACHES, { colonnes: COLONNES_TACHES, filtres: [['chantier_id', 'in', chantiers]], tri: ['chantier_id', 'tache_ref'] }) : { lignes: [] },
        c.lire(VUE_PAS_RELIES, { colonnes: ['cote', 'chantier_id'], filtres: [['cote', 'eq', 'ici']], tri: ['chantier_id'] }),
      ]);
      if (p.tronque || t.tronque || s.tronque) return { panne: true };
      return { poses: p.lignes ?? [], taches: t.lignes ?? [], sansLien: s.lignes ?? [] };
    } catch (err) {
      if (vueAbsente(err)) return null;
      console.warn('Facture : tâches illisibles', err?.code ?? err?.message);
      return { panne: true };
    }
  }
  const affecterTache = (corps) => valeur(actions).appelerActionMetier('affecter_tache', corps);
  /** Un geste « Où » (toute la facture ou un bon) : l'action existante de la porte. Lève ErreurAction (code, phrase de la porte) si la base refuse. */
  const affecter = (corps) => valeur(actions).appelerActionMetier('affecter_facture', corps);
  /**
   * Réglages : les écritures retenues en vigueur. `parFournisseur` : la base dit le fournisseur de chacune (158) ; sinon repli sur la vue de 136, sans fournisseur.
   * { absente: true } si la base n'a aucune des deux vues. Une panne lève une erreur : jamais un repli.
   */
  async function lireNomsLus() {
    try {
      const r = await valeur(client).lire(VUE_CHOIX_RETENUS, { colonnes: COLONNES_CHOIX_RETENUS, tri: ['ecrit', 'fournisseur_nom', 'id'] });
      if (r.tronque) throw new Error(r.message || 'lecture coupée');
      return { absente: false, parFournisseur: true, avecCompteurs: true, noms: r.lignes ?? [] };
    } catch (err) {
      if (!vueAbsente(err)) throw err;
    }
    for (const [vue, colonnes, tri, parFournisseur] of [
      [VUE_NOMS_LUS_FOURNISSEURS, COLONNES_NOMS_LUS_FOURNISSEURS, ['ecrit', 'fournisseur_nom', 'id'], true],
      [VUE_NOMS_LUS, COLONNES_NOMS_LUS, ['ecrit', 'id'], false],
    ]) {
      try {
        const r = await valeur(client).lire(vue, { colonnes, tri });
        if (r.tronque) throw new Error(r.message || 'lecture coupée');
        return { absente: false, parFournisseur, noms: r.lignes ?? [] };
      } catch (err) {
        if (!vueAbsente(err)) throw err;
      }
    }
    return { absente: true, parFournisseur: false, noms: [] };
  }
  /** Réglages : « Supprimer » une écriture retenue (la base l'archive). Lève ErreurAction si la porte refuse. */
  const retirerNomLu = (id) => valeur(actions).appelerActionMetier('retirer_nom_chantier_lu', { id });
  /** 177 : l'étoile d'un lien (`modeVu` : le réglage affiché). Lève ErreurAction si la porte refuse. */
  const reglerModeLien = (id, mode, modeVu) => valeur(actions).appelerActionMetier('regler_mode_choix_ia', { id, mode, mode_vu: modeVu });
  // 220 : les personnes écrites sur les bons. null : rien à montrer (base ou porte sans 220, compte sans « Chantier ») ; { panne: true } : la lecture a échoué. Ne lève jamais.
  async function lirePersonnes(factureId) {
    const a = valeur(actions);
    if (typeof a?.lirePersonnesLues !== 'function') return null;
    try { return await a.lirePersonnesLues('personnes_lues_facture', { facture_id: factureId }); } catch (err) {
      console.warn('Facture : personnes lues illisibles', err?.code ?? err?.message);
      return { panne: true };
    }
  }
  /** Réglages : les liens « texte → personne ». null : aucun à montrer ; une panne lève. */
  async function lirePersonnesRetenues() {
    const a = valeur(actions);
    if (typeof a?.lirePersonnesLues !== 'function') return null;
    return a.lirePersonnesLues('personnes_lues_retenues', {});
  }
  const direPersonne = (corps) => valeur(actions).appelerActionMetier('dire_personne_lue', corps);
  return { lirePersonnes, lirePersonnesRetenues, direPersonne, lireAffectation, lireTaches, affecterTache, affecter, lireNomsLus, retirerNomLu, reglerModeLien, comptes: creerDonneesComptes({ client, actions }) /* 181 */, categories: creerDonneesCategories({ client, actions }) /* 190 */ };
}
