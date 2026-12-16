// Données de « l'application Factures » (27/11/2026) : ce que lisent le volet « Fournisseurs, Chantiers, Articles » et le tableau de bord des factures.
// LECTURES : seulement par le client de la base (tables nommées, colonnes nommées, tri obligatoire) ; aucune table nouvelle : ce sont celles que lisent déjà les écrans Achats.
// ÉCRITURES : seulement par la couche des actions métier (`creer_agence`, `creer_chantier`, `modifier_chantier` ; PR A18 : `modifier_fournisseur`, `modifier_agence`, `ajouter_agence`,
// `creer_article_reference`, `renommer_reference`, par la porte derrière une base Cloud SQL) 
// (l'IBAN n'est plus qu'une information lue sur les factures : plus de geste, 12/12/2026).
// Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés. Aucun appel réseau n'est écrit ici. Un module Achats n'importe pas un autre module : les lectures sont refaites ici.
import { creerDonnees, TABLE_CHANTIERS } from './donnees.js';
import { corpsCreationAgence } from './agences.js';
import { COLONNES_FOURNISSEURS, TABLE_FOURNISSEURS } from './donnees-examiner.js';
import { champsChantierModifies, corpsCreationChantier, OBJET_DU_VOLET, nomRange } from './logique-appli.js';
// A53 (29/11/2026) : la lecture des fournisseurs, le mode d'emploi, les gestes IBAN et les écritures de la fiche fournisseur sont DÉPLACÉS dans achatscommun (la même fiche sur
// l'écran Fournisseurs) ; ce fichier s'en sert sans rien changer (mêmes tables, mêmes colonnes, mêmes actions).
import { creerDonneesFiche, COLONNES_EMAILS, TABLE_MODE_OBJETS, TABLE_MODE_CHAMPS, COLONNES_MODE_OBJETS, COLONNES_MODE_CHAMPS } from '../achatscommun/fiche-fournisseur-donnees.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { creerGestesFournisseur } from '../achatscommun/nouveau-fournisseur.js';

export const COLONNES_CHANTIERS_VOLET = ['id', 'nom', 'code', 'client', 'statut', 'archive', 'adresse'];
export const TABLE_ARTICLES = 'articles_fournisseur';
export const COLONNES_ARTICLES = ['id', 'fournisseur_id', 'reference', 'designation', 'unite'];
/** PR A18 : les articles de référence (mêmes colonnes que le module Articles). */
export const TABLE_REFERENCES = 'articles_reference';
export const COLONNES_REFERENCES = ['id', 'nom', 'unite_reference', 'actif'];
/** PR A18 (migration 021) : l'e-mail saisi d'un fournisseur (achatscommun/fiche-fournisseur-donnees.js). */
export { COLONNES_EMAILS };
export const LIMITE_NOM_REFERENCE = 200;
export const LIMITE_UNITE_REFERENCE = 40;
/** Mode d'emploi de la base (migration 013) : achatscommun/fiche-fournisseur-donnees.js. */
export { TABLE_MODE_OBJETS, TABLE_MODE_CHAMPS, COLONNES_MODE_OBJETS, COLONNES_MODE_CHAMPS };
export const MOTIF_MIN = 3;
export const MOTIF_MAX = 500;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesAppli({ client, actions }) {
  const factures = creerDonnees({ client, actions });
  // A53 : la fiche fournisseur commune, branchée sur les lectures de l'application Factures (les mêmes qu'avant).
  const fiche = creerDonneesFiche({ client, actions, chargerFactures: factures.chargerFactures, objetsModeEmploi: Object.values(OBJET_DU_VOLET) });
  const { lireFournisseurs, lireFacturesFournisseur, lireModeEmploi, lireSurcoutFournisseur, lireSurcoutMois, lireDetailSurcout, lireNegociation, gestesNegociation, peutModifierFiches, enregistrerFournisseur, enregistrerEssai, lireEffetVend, enregistrerVend, enregistrerAgence, ajouterAgence } = fiche;

  /** Chantiers non archivés, par nom. Lecture coupée par le plafond : erreur (jamais une liste tronquée présentée comme complète). */
  async function lireChantiers() {
    const r = await valeur(client).lire(TABLE_CHANTIERS, { colonnes: COLONNES_CHANTIERS_VOLET, tri: ['nom', 'id'] });
    if (r.tronque) throw new Error(r.message || 'Liste des chantiers incomplète.');
    return r.lignes.filter((x) => x.archive !== true);
  }

  /** Articles des fournisseurs, avec le nom de leur fournisseur (lu à part : le client ne lit qu'une table à la fois). */
  async function lireArticles() {
    const c = valeur(client);
    const [ar, fo] = await Promise.all([
      c.lire(TABLE_ARTICLES, { colonnes: COLONNES_ARTICLES, tri: ['designation', 'id'] }),
      c.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEURS, tri: ['id'] }),
    ]);
    if (ar.tronque) throw new Error(ar.message || 'Liste des articles incomplète.');
    const nomDe = new Map(fo.lignes.map((x) => [x.id, x.nom]));
    return ar.lignes.map((a) => ({ ...a, fournisseur: nomDe.get(a.fournisseur_id) ?? null }));
  }

  /** Crée un fournisseur et sa première agence (action `creer_agence`, la même que la page Examiner). Réponse `{ ok, agence_id }`. */
  const creerFournisseur = (champs) => valeur(actions).appelerActionMetier('creer_agence', corpsCreationAgence(champs));

  /** Crée un chantier (action `creer_chantier`, la même que le module Chantiers) ; le code vide est attribué par la base. Réponse `{ ok, chantier_id }`. */
  const creerChantier = (champs) => valeur(actions).appelerActionMetier('creer_chantier', corpsCreationChantier(champs));

  /** A49 : « + Fournisseur » avant toute facture (creer_fournisseur, annuaire officiel) ; porte seulement (Supabase : bouton grisé). */
  const gestesFournisseur = () => creerGestesFournisseur({ actions: () => valeur(actions), supabase: estBaseSupabase(valeur(client)) });

  /** Modifie les champs de texte d'un chantier (action `modifier_chantier`) : seulement ce qui a changé. Renvoie false si rien n'a changé (rien n'est envoyé). */
  async function enregistrerChantier(origine, champs) {
    const modifies = champsChantierModifies(origine, champs);
    if (Object.keys(modifies).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_chantier', { id: origine.id, champs: modifies });
    return true;
  }

  // ———————————— PR A18 : articles de référence (les fiches fournisseur et agence : achatscommun/fiche-fournisseur-donnees.js, A53)
  /** Articles de référence, par nom. Lecture coupée par le plafond : erreur (jamais une liste tronquée présentée comme complète). */
  async function lireReferences() {
    const r = await valeur(client).lire(TABLE_REFERENCES, { colonnes: COLONNES_REFERENCES, tri: ['nom', 'id'] });
    if (r.tronque) throw new Error(r.message || 'Liste des articles internes incomplète.');
    return r.lignes;
  }
  /** Les mêmes actions que le module Articles (corps identiques) : webhook chez Supabase, porte ailleurs. Réponse `{ ok, article_reference_id }`. */
  const creerReference = (nom, unite) => valeur(actions).appelerActionMetier('creer_article_reference', { nom: nomRange(nom), unite_reference: String(unite ?? '').trim() });
  /** C2 : la liste fermée des unités d'un article interne (fonction liste_unites de la base, lecture seule ; menu de « + Article »). */
  const lireUnites = () => valeur(client).appeler('liste_unites', {});
  const renommerReference = (id, nom) => valeur(actions).appelerActionMetier('renommer_reference', { article_reference_id: id, nom: nomRange(nom) });

  return {
    lireFournisseurs, lireFacturesFournisseur, lireChantiers, lireArticles, lireModeEmploi, lireSurcoutFournisseur, lireSurcoutMois, lireDetailSurcout, lireNegociation, gestesNegociation, creerFournisseur, creerChantier, gestesFournisseur, enregistrerChantier, chargerFactures: factures.chargerFactures,
    peutModifierFiches, enregistrerFournisseur, enregistrerEssai, lireEffetVend, enregistrerVend, enregistrerAgence, ajouterAgence, lireReferences, creerReference, renommerReference, lireUnites,
  };
}
