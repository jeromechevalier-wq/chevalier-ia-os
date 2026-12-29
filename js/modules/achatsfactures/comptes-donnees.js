// Les comptes des factures (23/12/2026, migration 181) : LECTURE par quatre vues ouvertes au navigateur, ÉCRITURE par trois actions de la porte (une personne, à l'écran). Aucune règle ici.
// Base sans la migration, ou liste des comptes vide : `absente` / `comptes` vide, sans erreur : l'étape « Comptes » reste grise. AUCUN appel à une IA.
import { vueAbsente } from '../achatscommun/negociations-donnees.js';
import { bornesPeriode } from './comptes-logique.js';

export const VUE_COMPTES_FACTURE = 'v_comptes_facture';
export const VUE_COMPTES = 'v_comptes_comptables';
export const VUE_CARNET = 'v_carnet_comptes';
export const VUE_MONTANTS = 'v_comptes_montants';
export const VUE_REVENIR = 'v_comptes_revenir'; // 248 : endroit par endroit, y a-t-il quelque chose à oublier ?
export const COLONNES_COMPTES_FACTURE = ['facture_id', 'endroit', 'ligne_id', 'position', 'designation', 'montant_ht', 'categorie', 'etat', 'compte_id', 'confirme', 'source', 'raison', 'reponse', 'ordre', 'origine',
  'choisi_par', 'lien_id', 'lien_compte_id', 'mode_ia', 'validations_de_suite', 'retenable'];
export const COLONNES_COMPTES = ['id', 'numero', 'libelle', 'utile', 'archive'];
export const COLONNES_CARNET = ['id', 'fournisseur_id', 'fournisseur_nom', 'code', 'designation', 'compte_numero', 'compte_libelle', 'compte_archive', 'mode_ia', 'valides', 'autres', 'cree_le'];
export const COLONNES_MONTANTS = ['facture_id', 'numero', 'date_facture', 'mois', 'type_document', 'fournisseur', 'ou', 'chantier_id', 'chantier_nom', 'categorie', 'compte_id', 'compte_numero', 'compte_libelle',
  'etat_compte', 'montant_ht', 'test', 'position', 'ligne_id'];

const valeur = (x) => (typeof x === 'function' ? x() : x);
async function lireTout(client, vue, options) {
  const r = await valeur(client).lire(vue, options);
  if (r.tronque || !Array.isArray(r.lignes)) throw new Error(r.message || 'lecture coupée');
  return r.lignes;
}
/** 248, lue À PART : vue absente ou illisible → null (la liste des comptes reste celle d'avant, « À choisir » compris, sans message). Sinon les endroits à oublier. */
async function lireRevenir(client, factureId) {
  try {
    const lignes = await lireTout(client, VUE_REVENIR, { colonnes: ['endroit', 'revenir'], filtres: [['facture_id', 'eq', factureId]], tri: ['endroit'] });
    return lignes.filter((r) => r.revenir === true).map((r) => r.endroit);
  } catch (e) {
    if (!vueAbsente(e)) console.warn('Facture : « Revenir à la proposition » illisible', e?.code ?? e?.message);
    return null;
  }
}
const ABSENTE = Object.freeze({ absente: true, comptes: [], rangees: [] });

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesComptes({ client, actions }) {
  const agir = (action, corps) => valeur(actions).appelerActionMetier(action, corps);
  return {
    /** Les comptes de l'espace, et le compte de chaque endroit de CETTE facture. Lève si une lecture échoue (une vue absente n'est pas un échec). */
    async lireComptesFacture(factureId) {
      try {
        const comptes = await lireTout(client, VUE_COMPTES, { colonnes: COLONNES_COMPTES, tri: ['numero'] });
        if (!comptes.some((c) => !c.archive)) return { ...ABSENTE, absente: false };
        const rangees = await lireTout(client, VUE_COMPTES_FACTURE, { colonnes: COLONNES_COMPTES_FACTURE, filtres: [['facture_id', 'eq', factureId]], tri: ['position', 'endroit'] });
        return { absente: false, comptes, rangees, revenir: await lireRevenir(client, factureId) };
      } catch (e) { if (vueAbsente(e)) return ABSENTE; throw e; }
    },
    affecterCompte: (corps) => agir('affecter_compte', corps),
    reglerModeCompte: (id, mode, modeVu) => agir('regler_mode_compte', { id, mode, mode_vu: modeVu }),
    supprimerLien: (id) => agir('supprimer_lien_compte', { id }),
    /** Le carnet des Réglages ; null : base sans la migration, ou aucun compte chargé. */
    async lireCarnet() {
      try {
        const comptes = await lireTout(client, VUE_COMPTES, { colonnes: ['id', 'archive'], tri: ['numero'] });
        return comptes.length ? await lireTout(client, VUE_CARNET, { colonnes: COLONNES_CARNET, tri: ['fournisseur_nom', 'designation', 'id'] }) : null;
      } catch (e) { if (vueAbsente(e)) return null; throw e; }
    },
    /** Les montants d'un mois, ou d'une année mois par mois (chaque lecture reste petite). */
    async lireMontants(annee, mois = null) {
      const lus = [];
      for (const m of mois ? [mois] : Array.from({ length: 12 }, (_, i) => i + 1)) {
        const { du, avant } = bornesPeriode(annee, m);
        lus.push(...await lireTout(client, VUE_MONTANTS, { colonnes: COLONNES_MONTANTS, filtres: [['date_facture', 'gte', du], ['date_facture', 'lt', avant]], tri: ['date_facture', 'facture_id', 'position', 'ligne_id', 'chantier_id'] }));
      }
      return lus;
    },
  };
}
