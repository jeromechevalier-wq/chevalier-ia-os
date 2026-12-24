// Les IBAN reconnus par une personne : la partie SERVEUR (A2-2, 15/12/2026 ; migration 093). Deux morceaux, sans aucun écran ni appel à une IA :
//  1. `lireIbansReconnus(lire, f)` : les reconnaissances valables du fournisseur d'une facture, pour les contrôles de l'assistant (`lire_facture_achat`, `choisir_agence_facture_achat`) ;
//     la MÊME règle que l'écran (js/modules/achatsfactures/donnees.js) : clé = SIREN affiché, sinon n° de TVA de l'UE ; une reconnaissance dont la facture
//     d'origine est refusée ou de test est ignorée ; vue absente (093 pas installée) = liste vide, REGARDÉE dans le catalogue avant toute requête (jamais un try/catch autour
//     d'une requête : dans une transaction, une requête en erreur fait échouer toutes les suivantes) ;
//  2. `preparerReconnaissance(lire, d)` : l'étape `preparer` de l'action `reconnaitre_iban` (achats-base.js), jouée dans la MÊME transaction, AVANT la fonction de la base : elle lit
//     la facture, vérifie que l'IBAN est complet (clé modulo 97 comprise : la base ne la vérifie pas) et calcule la clé du fournisseur. Aucun IBAN ni SIREN ne vient de la demande.
//     La base refait ses propres contrôles (voie « écran », personne, facture refusée, de test, avoir, SIREN différent de celui affiché…) : rien n'est décidé seulement ici.
// Rien n'est écrit ici ; aucune écriture n'est possible par la lecture (transaction du service) et la table ibans_reconnus n'entre dans AUCUNE liste de lecture ou d'écriture générique
// de la porte (porte-base.js) : seule la vue v_ibans_reconnus est lue.
import { analyserRequete, sqlLecture } from './porte-requetes.js';
import {
  avecSirenAffiche, sirenDe, tvaUeDe, ibanValide, cleReconnaissance, reconnusValables, ibanReconnuDeLigne,
} from '../../partage/achats-controles.js';

export const VUE_IBANS_RECONNUS = 'v_ibans_reconnus';
export const COLONNES_VUE_RECONNUS = Object.freeze(['id', 'fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'cree_le', 'cree_par', 'par_ou']);
const VUE_TEST = 'v_factures_test';
const VUE_ETAT = 'v_factures_corrections_etat';
const LIMITE = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Les refus de l'étape `preparer` : la même forme qu'un refus de la base (P0001 + `detail`), traduite par la carte des refus de achats-base.js (jamais un texte de `pg`). */
export class RefusPreparation extends Error {
  constructor(detail) { super(detail); this.name = 'RefusPreparation'; this.code = 'P0001'; this.detail = detail; }
}

const aVue = (catalogue, vue, colonne) => catalogue?.relations?.get(vue)?.has(colonne) === true;

/** Lecteur à usage unique de l'étape `preparer` : QUATRE relations seulement (la facture, son état de correction, les factures de test, la vue des IBAN reconnus), colonnes nommées, tri obligatoire, requêtes fabriquées par porte-requetes.js. */
export function lecteurPreparation(cx, catalogue) {
  const permises = new Set(['factures', VUE_ETAT, VUE_TEST, VUE_IBANS_RECONNUS]);
  const lire = async (table, { colonnes, filtres = [], tri, limite = 1 }) => {
    if (!permises.has(table)) throw new Error('Lecture refusée pour cette table.');
    const a = analyserRequete([['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(limite)], ['offset', '0'], ...filtres], catalogue, table);
    const l = sqlLecture(table, a);
    return (await cx.interroger(l.sql, l.valeurs)).rows;
  };
  lire.catalogue = catalogue;
  return lire;
}

/**
 * L'étape `preparer` de `reconnaitre_iban` : `d` = le corps de la demande ({ facture_id }). Rend les deux arguments que la fonction SQL attend en plus de `p_facture_id`.
 * Refus (RefusPreparation) : facture_introuvable, iban_non_reconnaissable (absent, masqué, partiel, clé fausse), fournisseur_non_identifie (ni SIREN ni TVA de l'UE).
 */
export async function preparerReconnaissance(lire, d) {
  const id = String(d?.facture_id ?? '');
  if (!UUID.test(id)) throw new RefusPreparation('facture_introuvable');
  const f = (await lire('factures', { colonnes: ['id', 'iban_normalise', 'fournisseur_siren', 'extraction'], filtres: [['id', `eq.${id}`]], tri: ['id'] }))[0];
  if (!f) throw new RefusPreparation('facture_introuvable');
  // L'IBAN que la base lira elle-même (`iban_normalise`) doit être COMPLET et de clé juste : un IBAN masqué, partiel ou à clé fausse ne se reconnaît pas.
  if (!ibanValide(f.iban_normalise)) throw new RefusPreparation('iban_non_reconnaissable');
  // Le SIREN AFFICHÉ (correction à la main comprise, M16), comme les trois lecteurs des contrôles ; sinon celui d'une TVA française ; sinon le n° de TVA d'un fournisseur de l'UE.
  const etat = aVue(lire.catalogue, VUE_ETAT, 'facture_id')
    ? (await lire(VUE_ETAT, { colonnes: ['facture_id', 'siren_saisi_a_la_main', 'fournisseur_siren_affiche', 'fournisseur_siret_affiche'], filtres: [['facture_id', `eq.${id}`]], tri: ['facture_id'] }))[0]
    : null;
  const affichee = avecSirenAffiche(f, etat);
  // M2 : le SIREN part tel que la base le compare (le SIREN affiché, lu sur le scan : 074) ; la TVA d'un fournisseur FRANÇAIS ne donne PAS de SIREN (la base le refuserait : M1 de la relecture).
  const siren = affichee.fournisseur_siren ?? sirenDe(affichee.extraction);
  const ue = siren ? null : tvaUeDe(affichee.extraction);
  if (!siren && (!ue || !/^[A-Z]{2}[A-Z0-9]{2,12}$/.test(ue))) throw new RefusPreparation('fournisseur_non_identifie');
  const arguments_ = siren ? { p_fournisseur_siren: siren, p_fournisseur_tva_ue: null } : { p_fournisseur_siren: null, p_fournisseur_tva_ue: ue };
  // I1 de la relecture de la PR 1143 : une reconnaissance ACTIVE de ce fournisseur et de cet IBAN, dont la facture d'origine est refusée, de test ou introuvable, est ignorée par les
  // contrôles mais la base répondrait « déjà reconnu » sans rien écrire. On la RETIRE d'abord (même transaction, par la même porte) : `retirer` rend les identifiants à retirer.
  const retirer = await reconnaissancesAbandonnees(lire, id, f.iban_normalise, siren, ue);
  return retirer.length ? { ...arguments_, retirer } : arguments_;
}

/** Les identifiants des reconnaissances actives (même clé, même IBAN) qui ne valent plus : facture d'origine refusée, de test ou introuvable, et autre que la facture demandée. */
async function reconnaissancesAbandonnees(lire, idFacture, iban, siren, ue) {
  if (!aVue(lire.catalogue, VUE_IBANS_RECONNUS, 'facture_id')) return [];
  const filtre = siren ? ['fournisseur_siren', `eq.${siren}`] : ['fournisseur_tva_ue', `eq.${ue}`];
  const lignes = (await lire(VUE_IBANS_RECONNUS, { colonnes: [...COLONNES_VUE_RECONNUS], filtres: [filtre, ['iban_normalise', `eq.${iban}`]], tri: ['id'], limite: 5 }))
    .filter((l) => l.facture_id !== idFacture && UUID.test(String(l.id ?? '')));
  if (!lignes.length) return [];
  const ids = [...new Set(lignes.map((l) => l.facture_id).filter((x) => UUID.test(String(x ?? ''))))];
  const origines = new Map();
  if (ids.length) {
    for (const o of await lire('factures', { colonnes: ['id', 'statut'], filtres: [['id', `in.(${ids.join(',')})`]], tri: ['id'], limite: 5 })) origines.set(o.id, { statut: o.statut, test: false });
    if (aVue(lire.catalogue, VUE_TEST, 'facture_id')) for (const t of await lire(VUE_TEST, { colonnes: ['facture_id'], filtres: [['facture_id', `in.(${ids.join(',')})`]], tri: ['facture_id'], limite: 5 })) if (origines.has(t.facture_id)) origines.get(t.facture_id).test = true;
  }
  const valables = new Set(reconnusValables(lignes, origines).map((l) => l.id));
  return lignes.filter((l) => !valables.has(l.id)).map((l) => l.id);
}

/**
 * Les reconnaissances valables du fournisseur de `f` (la facture, SIREN déjà corrigé à la main), dans la forme du contrôle. `lire` : le lecteur de l'assistant (lecteurAssistant).
 * [] sans clé, sans la vue (093 pas installée) ou sans reconnaissance. Appelée en DERNIER dans la transaction.
 */
export async function lireIbansReconnus(lire, f) {
  const cle = cleReconnaissance(f);
  if (!cle || typeof lire.aColonne !== 'function' || !lire.aColonne(VUE_IBANS_RECONNUS, 'facture_id')) return [];
  const filtre = cle.startsWith('tva:') ? ['fournisseur_tva_ue', `eq.${cle.slice(4)}`] : ['fournisseur_siren', `eq.${cle}`];
  const r = await lire(VUE_IBANS_RECONNUS, { colonnes: [...COLONNES_VUE_RECONNUS], filtres: [filtre], tri: ['id'], limite: LIMITE });
  if (!r.lignes.length || r.lignes.length >= LIMITE) return []; // aucune, ou trop pour être sûr (jamais une reconnaissance sur une lecture coupée)
  const ids = [...new Set(r.lignes.map((l) => l.facture_id).filter((x) => UUID.test(String(x ?? ''))))];
  if (!ids.length) return [];
  const origines = new Map((await lire('factures', { colonnes: ['id', 'statut'], filtres: [['id', `in.(${ids.join(',')})`]], tri: ['id'], limite: LIMITE })).lignes.map((x) => [x.id, { statut: x.statut, test: false }]));
  if (typeof lire.aColonne === 'function' && lire.aColonne(VUE_TEST, 'facture_id')) {
    const tests = (await lire(VUE_TEST, { colonnes: ['facture_id'], filtres: [['facture_id', `in.(${ids.join(',')})`]], tri: ['facture_id'], limite: LIMITE })).lignes;
    for (const t of tests) if (origines.has(t.facture_id)) origines.get(t.facture_id).test = true;
  }
  return reconnusValables(r.lignes, origines).map(ibanReconnuDeLigne);
}
