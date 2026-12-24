// Rapprochement des bons de livraison, lot 1 (23/12/2026) : les lectures et les gestes de l'étape « Bons de livraison ». LECTURES par les vues de la migration 157, déjà ouvertes au
// navigateur ; ÉCRITURES par les portes existantes (une personne, contrôlée par la base). Base sans 157 : { absente: true }, sans erreur (le bouton reste « à venir »).
import { vueAbsente } from '../achatscommun/periode-base.js';

export const VUE_COMPTE_BL = 'v_bl_facture';
export const VUE_RAPPROCHEMENT = 'v_bl_rapprochement';
export const VUE_BL_RECUS = 'v_bl_recus';
export const COLONNES_COMPTE_BL = ['facture_id', 'cites', 'recus', 'raison', 'raison_texte'];
export const COLONNES_RAPPROCHEMENT = ['sens', 'facture_id', 'bon_numero', 'bl_recu_id', 'bon_cite', 'fournisseur_bl', 'date_bon', 'recu_le', 'ordre_vu', 'geste_vu', 'numero_bl', 'raison', 'raison_texte',
  'alerte', 'alerte_texte', 'autre_facture_id', 'autre_facture_numero'];
export const COLONNES_BL_RECU = ['bl_recu_id', 'nom_fichier', 'type_mime', 'fichier_path', 'numero', 'fournisseur', 'date_bon', 'raison_texte', 'ordre_vu'];

// 180 (T57) : ce qui est écrit au stylo sur un BL, et le chantier proposé par la base.
export const VUE_ECRITURES_BL = 'v_bl_ecritures_main';
export const COLONNES_ECRITURES_BL = ['bl_recu_id', 'rang', 'texte', 'ligne_reference', 'ligne_designation', 'chantier_propose_id', 'raison'];
const PAR_LOT = 50;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/**
 * `clientPage` : le client de la page de la facture (page-rapide.js : appel unique, retour immédiat), pour les bons de CETTE facture seulement ; absent : `client`. Les lectures faites au clic
 * (« Chercher… », « Voir le BL ») passent toujours par `client` : jamais une réponse gardée.
 * @param {{ client: object | (() => object), clientPage?: object | (() => object), actions: object | (() => object) }} dep
 */
export function creerDonneesBl({ client, clientPage = client, actions }) {
  async function lireTout(vue, options, source = client) {
    const r = await valeur(source).lire(vue, options);
    if (r.tronque) throw new Error(r.message || 'lecture coupée');
    return r.lignes ?? [];
  }
  /** Pose `ecritures` (dans l'ordre du bon) sur chaque rangée qui a un BL. Un indice seulement : base sans 180, ou lecture en échec, l'étape reste celle d'avant. */
  async function avecEcritures(rangees) {
    const ids = [...new Set(rangees.map((r) => r.bl_recu_id).filter(Boolean))];
    if (!ids.length) return rangees;
    const parBl = new Map();
    try {
      for (let i = 0; i < ids.length; i += PAR_LOT) {
        const lues = await lireTout(VUE_ECRITURES_BL, { colonnes: COLONNES_ECRITURES_BL, filtres: [['bl_recu_id', 'in', ids.slice(i, i + PAR_LOT)]], tri: ['bl_recu_id', 'rang'] });
        for (const e of lues) parBl.set(e.bl_recu_id, [...(parBl.get(e.bl_recu_id) ?? []), e]);
      }
    } catch (err) {
      if (!vueAbsente(err)) console.warn('Facture : écriture à la main illisible', err?.code ?? err?.message);
      return rangees;
    }
    return rangees.map((r) => (parBl.has(r.bl_recu_id) ? { ...r, ecritures: parBl.get(r.bl_recu_id) } : r));
  }
  /** Les bons d'UNE facture : { absente, compte (null : facture rejetée, archivée ou de test), rangees }. */
  async function lireBons(factureId) {
    const filtres = [['facture_id', 'eq', factureId]];
    try {
      const [compte, rangees] = await Promise.all([
        lireTout(VUE_COMPTE_BL, { colonnes: COLONNES_COMPTE_BL, filtres, tri: ['facture_id'] }, clientPage),
        lireTout(VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres, tri: ['bon_numero'] }, clientPage),
      ]);
      return { absente: false, compte: compte[0] ?? null, rangees: await avecEcritures(rangees) };
    } catch (err) {
      if (vueAbsente(err)) return { absente: true, compte: null, rangees: [] };
      throw err;
    }
  }
  /** Les BL reçus qui ne sont sur aucune facture. La base relit tous les bons : lent sur un gros espace, donc lu seulement au clic sur « Chercher… ». */
  const lireSansFacture = () => lireTout(VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres: [['sens', 'eq', 'recu_sans_cite']], tri: ['recu_le', 'bl_recu_id'] });
  /** Un BL reçu (son fichier, ce qui a été lu), ou null. */
  const lireBl = async (id) => (await avecEcritures(await lireTout(VUE_BL_RECUS, { colonnes: COLONNES_BL_RECU, filtres: [['bl_recu_id', 'eq', id]], tri: ['bl_recu_id'] })))[0] ?? null;
  const geste = (nom) => (corps) => valeur(actions).appelerActionMetier(nom, corps);
  return { lireBons, lireSansFacture, lireBl, valider: geste('valider_lien_bl'), refuser: geste('refuser_lien_bl'), reprendre: geste('reprendre_lien_bl'), defaire: geste('defaire_lien_bl'), corrigerNumero: geste('corriger_numero_bl') };
}
