// Code partagé des modules Achats (PR A15-1, 29/11/2026) : LE lecteur des IBAN déclarés faux (migration 019) et du type du retrait d'une vérification d'IBAN.
// Un seul lecteur pour Factures et Fournisseurs (décision A20 du 28/11/2026 : grand socle commun) : le repli « table absente » est une sécurité, écrite une seule fois.
// Aucun réseau : la connexion à la base est donnée par l'appelant. Imports : la règle pure des contrôles et le réglage de la maison (11/12/2026, historique des IBAN).
import { historiqueDepuisFactures, instantMiseEnService, jourEnVigueur, normaliserIban } from '../achatsfactures/controles.js';
import { miseEnServiceEcranBrut } from '../../os/comptes-maison.js';

export const TABLE_IBANS_FAUX = 'ibans_faux';
export const COLONNES_IBANS_FAUX = ['id', 'fournisseur_id', 'siren', 'iban', 'reponse', 'declare_par', 'declare_le'];
export const COLONNE_TYPE_RETRAIT = 'motif_revocation_type';

/** Vrai si la connexion est une base Supabase : la table `ibans_faux` et la colonne `motif_revocation_type` n'y existent pas (jamais demandées). */
export const estBaseSupabase = (c) => typeof c?.estSupabase === 'function' && c.estSupabase() === true;

/** Colonnes des vérifications d'IBAN à demander à CETTE base : la liste donnée, plus le type du retrait sauf chez Supabase. */
export const avecTypeRetrait = (c, colonnes) => (estBaseSupabase(c) ? colonnes : [...colonnes, COLONNE_TYPE_RETRAIT]);

/** Vrai seulement si l'erreur dit « cette base n'a pas (encore) la table » : 404 `relation_inconnue` (019 pas installée) ou 403 `lecture_refusee` (porte plus ancienne). */
export function tableIbansFauxAbsente(e) {
  return (e?.statut === 404 && e?.codeServeur === 'relation_inconnue') || (e?.statut === 403 && e?.codeServeur === 'lecture_refusee');
}

/**
 * IBAN déclarés faux. Supabase : [] sans rien demander. Table absente (voir `tableIbansFauxAbsente`) : [].
 * Toute autre erreur (accès refusé, 403 sans code, réseau, 404 d'une autre sorte…) ou lecture incomplète : null.
 * null = les contrôles d'IBAN ne passent jamais au vert (un IBAN faux ne doit jamais redevenir vert à cause d'une panne).
 * `iban` (A80, page Examiner) : seulement les déclarations de CET IBAN (normalisé), jamais coupées par le plafond de lecture de toute la table.
 */
export async function lireIbansFaux(c, iban = null) {
  if (estBaseSupabase(c)) return [];
  try {
    const r = await c.lire(TABLE_IBANS_FAUX, { colonnes: COLONNES_IBANS_FAUX, ...(iban ? { filtres: [['iban', 'eq', iban]] } : {}), tri: [{ col: 'declare_le', asc: false }, 'id'] });
    return r.tronque ? null : r.lignes;
  } catch (e) {
    return tableIbansFauxAbsente(e) ? [] : null;
  }
}

// ---------- IBAN connu par l'historique (11/12/2026) ----------
// LE lecteur de l'historique des IBAN d'un espace, par des VUES seulement (jamais la table des scans) :
//  - `factures` : les factures arrivées avant la mise en service (candidates) et les factures ACCEPTÉES (toutes dates : « IBAN différent des factures acceptées » passe devant) ;
//  - `v_factures_ibans_arrivee` (migration 080) : pour chaque facture et chaque IBAN, l'heure d'arrivée du premier scan qui le porte (horloge de la base).
// La règle est pure : historiqueDepuisFactures (achatsfactures/controles.js), la même pour les écrans et pour l'assistant (serveur MCP).
// Le jour de mise en service est un réglage de la MAISON (champ `achats_mise_en_service` de la fiche d'écran, écrit par l'administrateur seulement) ;
// absent, mal écrit ou dans le futur : rien ne change (null). Sans la vue 080 (base pas encore installée) : null aussi.
export const VUE_FACTURES_HISTORIQUE = 'factures';
export const COLONNES_FACTURES_HISTORIQUE = ['id', 'statut', 'created_at', 'date_facture', 'iban_normalise', 'fournisseur_siren'];
export const VUE_ARRIVEES_HISTORIQUE = 'v_factures_ibans_arrivee';
export const COLONNES_ARRIVEES_HISTORIQUE = ['facture_id', 'iban_normalise', 'premiere_arrivee_le'];
/** Plafond du mode « une facture » (couple SIREN, IBAN) : au-delà, on ne conclut pas (comme avant). */
export const PLAFOND_COUPLE = 200;

/**
 * L'historique de l'espace : { jour, cles } (voir historiqueDepuisFactures), ou null = comportement d'avant (toutes les alertes restent) : pas de date en vigueur,
 * base Supabase, vue illisible (080 pas installée, panne), lecture coupée par le plafond de pages. Jamais plus vert à cause d'une panne. Ne lève jamais d'erreur.
 * `siren` ET `iban` donnés (écran d'une facture) : seulement les factures de CE fournisseur (lectures courtes) ; sinon tout l'espace (listes).
 */
export async function lireHistoriqueIban(c, brut = miseEnServiceEcranBrut(), { siren = null, iban = null, maintenant = Date.now() } = {}) {
  const jour = jourEnVigueur(brut, maintenant);
  if (!jour || !c || estBaseSupabase(c)) return null;
  try {
    const avant = instantMiseEnService(jour);
    const i = normaliserIban(iban);
    const couple = !!siren && !!i;
    const [factures, acceptees] = await Promise.all([
      c.lire(VUE_FACTURES_HISTORIQUE, { colonnes: COLONNES_FACTURES_HISTORIQUE,
        filtres: [['created_at', 'lt', avant], ...(couple ? [['fournisseur_siren', 'eq', siren], ['iban_normalise', 'eq', i]] : [])], tri: ['id'] }),
      c.lire(VUE_FACTURES_HISTORIQUE, { colonnes: ['id', 'statut', 'fournisseur_siren', 'iban_normalise'],
        filtres: [['statut', 'eq', 'acceptee'], ...(couple ? [['fournisseur_siren', 'eq', siren]] : [])], tri: ['id'] }),
    ]);
    if (factures.tronque || acceptees.tronque || (couple && factures.lignes.length > PLAFOND_COUPLE)) return null;
    if (couple && !factures.lignes.length) return historiqueDepuisFactures([], [], [], jour, maintenant);
    const ids = factures.lignes.map((f) => f.id);
    const arrivees = await c.lire(VUE_ARRIVEES_HISTORIQUE, { colonnes: COLONNES_ARRIVEES_HISTORIQUE, filtres: couple ? [['facture_id', 'in', ids]] : [], tri: ['facture_id', 'iban_normalise'] });
    if (arrivees.tronque) return null;
    return historiqueDepuisFactures(factures.lignes, arrivees.lignes, acceptees.lignes, jour, maintenant);
  } catch (e) {
    console.warn('Achats : historique des IBAN illisible', e?.code ?? e?.message);
    return null;
  }
}
