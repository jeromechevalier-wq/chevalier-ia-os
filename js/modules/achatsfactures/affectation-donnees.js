// AF3b (16/12/2026) : les lectures et l'écriture de l'étape « Chantiers » de la fiche d'une facture. LECTURES seulement par le client de la base (deux vues de la migration 100,
// ouvertes au navigateur par la porte) ; ÉCRITURE seulement par l'action existante `affecter_facture` (une personne, par la porte). Aucune règle d'héritage ici : la vue
// 'v_affectation_lignes' dit ce que chaque ligne reçoit ; 'v_affectation_endroits' dit ce qui est posé (toute la facture, chaque bon, chaque ligne) et l'ordre à renvoyer.
// Base sans 100 (vue inconnue, pas ouverte, 404) : { absente: true }, sans erreur : la fiche reste celle d'avant. Une vraie panne lève une erreur (l'écran dit « Réessayer »).
import { vueAbsente } from '../achatscommun/periode-base.js';

export const VUE_ENDROITS = 'v_affectation_endroits';
export const VUE_LIGNES = 'v_affectation_lignes';
export const COLONNES_ENDROITS = ['facture_id', 'question', 'niveau', 'bon_numero', 'ligne_id', 'ligne_position', 'ordre', 'reponse', 'chantier_id', 'categorie', 'parts', 'origine', 'endroit_existe'];
export const COLONNES_LIGNES_AFFECTEES = ['facture_id', 'rangee', 'ligne_id', 'position', 'montant_ht', 'quantite', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht', 'ou_vient_de', 'ou_ordre', 'partage_a_revoir', 'categorie', 'categorie_vient_de', 'categorie_utile'];

/** PERF1 · P5 : les tris des deux lectures (exportés : le plan de la page d'une facture les lit aussi). */
export const TRI_ENDROITS = ['niveau', 'bon_numero', 'ligne_id'];
export const TRI_LIGNES_AFFECTEES = ['rangee', 'position', 'ligne_id'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesAffectation({ client, actions }) {
  /** Ce qui est posé et ce que chaque ligne reçoit, pour UNE facture (les deux questions : « Où » et « Quoi »). { absente: true } si la base n'a pas ces vues. */
  async function lireAffectation(factureId) {
    const c = valeur(client);
    try {
      const [e, l] = await Promise.all([
        c.lire(VUE_ENDROITS, { colonnes: COLONNES_ENDROITS, filtres: [['facture_id', 'eq', factureId]], tri: [...TRI_ENDROITS] }),
        c.lire(VUE_LIGNES, { colonnes: COLONNES_LIGNES_AFFECTEES, filtres: [['facture_id', 'eq', factureId]], tri: [...TRI_LIGNES_AFFECTEES] }),
      ]);
      if (e.tronque || l.tronque) throw new Error(e.message || l.message || 'lecture coupée');
      return { absente: false, endroits: e.lignes ?? [], lignes: l.lignes ?? [] };
    } catch (err) {
      if (vueAbsente(err)) return { absente: true, endroits: [], lignes: [] };
      throw err;
    }
  }
  /** Un geste « Où » (toute la facture ou un bon) : l'action existante de la porte. Lève ErreurAction (code, phrase de la porte) si la base refuse. */
  const affecter = (corps) => valeur(actions).appelerActionMetier('affecter_facture', corps);
  return { lireAffectation, affecter };
}
