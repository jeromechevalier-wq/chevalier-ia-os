// La mémoire des catégories (24/12/2026, migration 190) : LECTURE par deux vues ouvertes au navigateur, ÉCRITURE de l'étoile et de « Supprimer » par deux actions de la porte (une personne, à
// l'écran). Choisir une catégorie reste `affecter_facture` : c'est la base qui retient l'habitude. Base sans 190, vue fermée ou panne : l'étape « Chantier » est celle d'avant, sans erreur.
import { vueAbsente } from '../achatscommun/periode-base.js';

export const VUE_CATEGORIES_FACTURE = 'v_categories_facture';
export const VUE_CATEGORIES_RETENUES = 'v_carnet_categories';
export const VUE_CATEGORIES_AUTO = 'v_categories_auto';
export const COLONNES_CATEGORIES_FACTURE = ['facture_id', 'endroit', 'bon_numero', 'ligne_id', 'position', 'designation', 'etat', 'categorie', 'categorie_sans_clic', 'raison', 'cle', 'lien_id', 'lien_categorie', 'mode_ia',
  'validations_de_suite', 'retenable'];
export const COLONNES_CATEGORIES_RETENUES = ['id', 'fournisseur_id', 'fournisseur_nom', 'code', 'designation', 'categorie', 'mode_ia', 'valides', 'autres', 'cree_le'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesCategories({ client, actions }) {
  const agir = (action, corps) => valeur(actions).appelerActionMetier(action, corps);
  return {
    /** La catégorie de chaque endroit de CETTE facture (toute la facture, bons, lignes) et le lien de chaque ligne ; null : base sans 190 ou panne. Ne lève jamais. */
    async lireCategoriesFacture(factureId) {
      try {
        const r = await valeur(client).lire(VUE_CATEGORIES_FACTURE, { colonnes: COLONNES_CATEGORIES_FACTURE, filtres: [['facture_id', 'eq', factureId]], tri: ['position', 'endroit'] });
        return r.tronque || !Array.isArray(r.lignes) ? null : r.lignes;
      } catch (err) {
        if (!vueAbsente(err)) console.warn('Facture : catégories habituelles illisibles', err?.code ?? err?.message);
        return null;
      }
    },
    /** Vrai quand la base porte l'automatique des catégories (197) ; sinon, ou en panne, faux. Ne lève jamais. */
    async lireAutomatique() {
      try {
        const r = await valeur(client).lire(VUE_CATEGORIES_AUTO, { colonnes: ['installee'] });
        return r.lignes?.[0]?.installee === true;
      } catch (err) {
        if (!vueAbsente(err)) console.warn('Facture : automatique des catégories illisible', err?.code ?? err?.message);
        return false;
      }
    },
    reglerModeCategorie: (id, mode, modeVu) => agir('regler_mode_categorie', { id, mode, mode_vu: modeVu }),
    supprimerLienCategorie: (id) => agir('supprimer_lien_categorie', { id }),
    /** Réglages : les catégories retenues ; null : base sans la migration. Une panne lève. */
    async lireCategoriesRetenues() {
      try {
        const r = await valeur(client).lire(VUE_CATEGORIES_RETENUES, { colonnes: COLONNES_CATEGORIES_RETENUES, tri: ['fournisseur_nom', 'designation', 'id'] });
        if (r.tronque || !Array.isArray(r.lignes)) throw new Error(r.message || 'lecture coupée');
        return r.lignes;
      } catch (err) { if (vueAbsente(err)) return null; throw err; }
    },
  };
}
