// Rapprochement des bons de livraison, lot 1 (23/12/2026) : les lectures et les gestes de l'étape « Bons de livraison ». LECTURES par les vues de la migration 157, déjà ouvertes au
// navigateur ; ÉCRITURES par les portes existantes (une personne, contrôlée par la base). Base sans 157 : { absente: true }, sans erreur (le bouton reste « à venir »).
import { vueAbsente } from '../achatscommun/periode-base.js';
import { lireSupprimes } from './donnees.js';

export const VUE_COMPTE_BL = 'v_bl_facture';
export const VUE_RAPPROCHEMENT = 'v_bl_rapprochement';
export const VUE_BL_RECUS = 'v_bl_recus';
/** 179 : le type de chaque BL scanné ({ bl_recu_id, type_bon: 'livraison' | 'retour' | null }). */
export const VUE_TYPES_BL = 'v_bl_types';
const PAQUET_TYPES = 80;
/** 222 : une rangée par ligne de la facture (numéro de bon en vigueur, « fait »). Base sans 222 : l'étape reste celle d'avant. */
export const VUE_BL_ENDROITS = 'v_bl_endroits';
export const COLONNES_BL_ENDROITS = ['facture_id', 'rangee', 'ligne_id', 'position', 'montant_ht', 'bon_lu', 'choix', 'numero', 'origine', 'ordre_vu', 'pose_par', 'fait'];
/** 227 : une ligne quand « Pas de BL » se pose seul. */
export const VUE_BL_AUTO = 'v_bl_auto';
/** 225 : « Pas de BL » d'après l'habitude (les lignes sans numéro lu) et la mémoire (Réglages). Base sans 225 : la liste sans proposition. */
export const VUE_BL_HABITUDES = 'v_bl_habitudes_facture';
export const VUE_PAS_DE_BL_RETENUS = 'v_carnet_pas_de_bl';
export const COLONNES_BL_HABITUDES = ['facture_id', 'ligne_id', 'designation', 'etat', 'cle', 'lien_id', 'mode_ia', 'validations_de_suite'];
export const COLONNES_PAS_DE_BL_RETENUS = ['id', 'fournisseur_id', 'fournisseur_nom', 'code', 'designation', 'mode_ia', 'valides', 'autres', 'cree_le'];
export const COLONNES_COMPTE_BL = ['facture_id', 'cites', 'recus', 'raison', 'raison_texte'];
export const COLONNES_RAPPROCHEMENT = ['sens', 'facture_id', 'bon_numero', 'bl_recu_id', 'bon_cite', 'fournisseur_bl', 'date_bon', 'recu_le', 'ordre_vu', 'geste_vu', 'numero_bl', 'raison', 'raison_texte',
  'alerte', 'alerte_texte', 'autre_facture_id', 'autre_facture_numero'];
export const COLONNES_BL_RECU = ['bl_recu_id', 'nom_fichier', 'type_mime', 'fichier_path', 'numero', 'fournisseur', 'date_bon', 'raison_texte', 'ordre_vu'];

// 180 (T57) : ce qui est écrit au stylo sur un BL, et le chantier proposé par la base.
export const VUE_ECRITURES_BL = 'v_bl_ecritures_main';
export const COLONNES_ECRITURES_BL = ['bl_recu_id', 'rang', 'texte', 'ligne_reference', 'ligne_designation', 'chantier_propose_id', 'raison'];
const PAR_LOT = 50;

/** Les BL de ces rangées, sans doublon, par paquets. */
function parPaquets(rangees, taille) {
  const ids = [...new Set(rangees.map((r) => r.bl_recu_id).filter(Boolean))];
  const paquets = [];
  for (let i = 0; i < ids.length; i += taille) paquets.push(ids.slice(i, i + taille));
  return paquets;
}
/** 179 : les lectures du type des BL de ces rangées (80 BL par lecture) ; aucune s'il n'y a pas de BL. Les mêmes pour la page et pour son plan de lectures (lectures-page.js). */
export const lecturesTypes = (rangees) => parPaquets(rangees, PAQUET_TYPES).map((ids) => ({ colonnes: ['bl_recu_id', 'type_bon'], filtres: [['bl_recu_id', 'in', ids]], tri: ['bl_recu_id'] }));
/** 180 : les lectures de l'écriture à la main des BL de ces rangées (50 BL par lecture) : comme `lecturesTypes`, les mêmes pour la page et pour son plan. */
export const lecturesEcritures = (rangees) => parPaquets(rangees, PAR_LOT).map((ids) => ({ colonnes: COLONNES_ECRITURES_BL, filtres: [['bl_recu_id', 'in', ids]], tri: ['bl_recu_id', 'rang'] }));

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
  /** Ajoute `type_bl` à chaque rangée. Base sans 179, ou lecture en échec : type inconnu (null), jamais une erreur : la règle prudente du lot 1 s'applique. */
  async function avecTypes(rangees, source = client) {
    const lots = lecturesTypes(rangees);
    if (!lots.length) return rangees;
    const types = new Map();
    try {
      for (const lot of lots) for (const t of await lireTout(VUE_TYPES_BL, lot, source)) types.set(t.bl_recu_id, t.type_bon ?? null);
    } catch (e) { if (!vueAbsente(e)) console.warn('Facture : type des BL illisible', e?.code ?? e?.message); }
    return rangees.map((r) => (r.bl_recu_id ? { ...r, type_bl: types.get(r.bl_recu_id) ?? null } : r));
  }
  /** Pose `ecritures` (dans l'ordre du bon) sur chaque rangée qui a un BL. Un indice seulement : base sans 180, ou lecture en échec, l'étape reste celle d'avant. */
  async function avecEcritures(rangees, source = client) {
    const lots = lecturesEcritures(rangees);
    if (!lots.length) return rangees;
    const parBl = new Map();
    try {
      for (const lot of lots) for (const e of await lireTout(VUE_ECRITURES_BL, lot, source)) parBl.set(e.bl_recu_id, [...(parBl.get(e.bl_recu_id) ?? []), e]);
    } catch (err) {
      if (!vueAbsente(err)) console.warn('Facture : écriture à la main illisible', err?.code ?? err?.message);
      return rangees;
    }
    return rangees.map((r) => (parBl.has(r.bl_recu_id) ? { ...r, ecritures: parBl.get(r.bl_recu_id) } : r));
  }
  /** 222 : les lignes de la facture, ou null (base sans 222). Une panne est une erreur, comme pour les bons. */
  async function lireEndroits(filtres) {
    try {
      const l = await lireTout(VUE_BL_ENDROITS, { colonnes: COLONNES_BL_ENDROITS, filtres, tri: ['position'] }, clientPage);
      return l.length ? l : null;
    } catch (e) { if (vueAbsente(e)) return null; throw e; }
  }
  /** 225 : les habitudes des lignes de la facture, ou null (base sans 225, ou panne). Ne lève jamais : la liste « BL » marche sans elles. */
  async function lireHabitudes(filtres) {
    try { return await lireTout(VUE_BL_HABITUDES, { colonnes: COLONNES_BL_HABITUDES, filtres, tri: ['ligne_id'] }, clientPage); } catch (e) {
      if (!vueAbsente(e)) console.warn('Facture : « Pas de BL » habituels illisibles', e?.code ?? e?.message);
      return null;
    }
  }
  /** Vrai quand la base pose « Pas de BL » seule (227) ; sinon, ou en panne, faux. Ne lève jamais. */
  async function lirePasDeBlAutomatique() {
    try { return (await lireTout(VUE_BL_AUTO, { colonnes: ['espace_id', 'installee'], tri: ['espace_id'] }, clientPage))[0]?.installee === true; } catch (e) {
      if (!vueAbsente(e)) console.warn('Facture : automatique de « Pas de BL » illisible', e?.code ?? e?.message);
      return false;
    }
  }
  /** Réglages : les « Pas de BL » retenus ; null : base sans la migration. Une panne lève. */
  async function lirePasDeBlRetenus() {
    try { return await lireTout(VUE_PAS_DE_BL_RETENUS, { colonnes: COLONNES_PAS_DE_BL_RETENUS, tri: ['fournisseur_nom', 'designation', 'id'] }); } catch (e) { if (vueAbsente(e)) return null; throw e; }
  }
  /** Les BL reçus sans facture, avec le SIREN lu sur chacun (la liste d'une ligne les range par fournisseur). Lu seulement à l'ouverture d'une liste. */
  async function lireRecusPourListe() {
    const recus = await lireTout(VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres: [['sens', 'eq', 'recu_sans_cite']], tri: ['recu_le', 'bl_recu_id'] });
    const sirens = new Map();
    try {
      for (const ids of parPaquets(recus, PAQUET_TYPES)) for (const b of await lireTout(VUE_BL_RECUS, { colonnes: ['bl_recu_id', 'siren'], filtres: [['bl_recu_id', 'in', ids]], tri: ['bl_recu_id'] })) sirens.set(b.bl_recu_id, b.siren ?? null);
    } catch (e) { console.warn('Facture : SIREN des BL illisible', e?.code ?? e?.message); }
    return recus.map((r) => ({ ...r, siren: sirens.get(r.bl_recu_id) ?? null }));
  }
  /** Les bons d'UNE facture : { absente, compte (null : facture rejetée, archivée ou de test), rangees, endroits? (222) }. */
  async function lireBons(factureId) {
    const filtres = [['facture_id', 'eq', factureId]];
    try {
      const [compte, rangees, endroits, habitudes] = await Promise.all([
        lireTout(VUE_COMPTE_BL, { colonnes: COLONNES_COMPTE_BL, filtres, tri: ['facture_id'] }, clientPage),
        lireTout(VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres, tri: ['bon_numero'] }, clientPage),
        lireEndroits(filtres),
        lireHabitudes(filtres),
      ]);
      return { absente: false, compte: compte[0] ?? null, rangees: await avecEcritures(await avecTypes(rangees, clientPage), clientPage), ...(endroits ? { endroits } : {}), ...(endroits && habitudes?.length ? { habitudes } : {}) };
    } catch (err) {
      if (vueAbsente(err)) return { absente: true, compte: null, rangees: [] };
      throw err;
    }
  }
  /** Les BL reçus qui ne sont sur aucune facture. La base relit tous les bons : lent sur un gros espace, donc lu seulement au clic sur « Chercher… ». */
  const lireSansFacture = async () => avecTypes(await lireTout(VUE_RAPPROCHEMENT, { colonnes: COLONNES_RAPPROCHEMENT, filtres: [['sens', 'eq', 'recu_sans_cite']], tri: ['recu_le', 'bl_recu_id'] }));
  /** Un BL reçu (son fichier, ce qui a été lu), ou null. */
  const lireBl = async (id) => (await avecEcritures(await avecTypes(await lireTout(VUE_BL_RECUS, { colonnes: COLONNES_BL_RECU, filtres: [['bl_recu_id', 'eq', id]], tri: ['bl_recu_id'] }))))[0] ?? null;
  const geste = (nom) => (corps) => valeur(actions).appelerActionMetier(nom, corps);
  /** 206 : « Supprimer » un BL est proposé seulement si la base le sait (lu à l'ouverture d'un BL, jamais avec la page). */
  const suppressionPossible = async () => {
    try { return (await lireSupprimes(valeur(client))) !== null; } catch (e) { console.warn('Facture : pièces supprimées illisibles', e?.code ?? e?.message); return false; }
  };
  const supprimer = (id, corps = {}) => valeur(actions).appelerActionMetier('supprimer_bl', { bl_recu_id: id, ...corps });
  const remettre = (id) => valeur(actions).appelerActionMetier('remettre_bl', { bl_recu_id: id });
  return { lirePasDeBlAutomatique, lirePasDeBlRetenus, reglerModePasDeBl: (id, mode, modeVu) => geste('regler_mode_pas_de_bl')({ id, mode, mode_vu: modeVu }), supprimerPasDeBl: (id) => geste('supprimer_lien_pas_de_bl')({ id }), lireRecusPourListe, choisir: geste('choisir_bl'), choisirBon: geste('choisir_bl_bon'), suppressionPossible, supprimer, remettre, lireBons, lireSansFacture, lireBl, valider: geste('valider_lien_bl'), refuser: geste('refuser_lien_bl'), reprendre: geste('reprendre_lien_bl'), defaire: geste('defaire_lien_bl'), corrigerNumero: geste('corriger_numero_bl') };
}
