// Données de « l'application Factures » (27/11/2026) : ce que lisent le volet « Fournisseurs, Chantiers, Articles » et le tableau de bord des factures.
// LECTURES : seulement par le client de la base (tables nommées, colonnes nommées, tri obligatoire) ; aucune table nouvelle : ce sont celles que lisent déjà les écrans Achats.
// ÉCRITURES : seulement par la couche des actions métier (`creer_agence`, `creer_chantier`, `modifier_chantier` ; PR A18 : `modifier_fournisseur`, `modifier_agence`, `ajouter_agence`,
// `creer_article_reference`, `renommer_reference`, par la porte derrière une base Cloud SQL) ; les gestes sur un IBAN passent par le code commun des Achats
// (achatscommun/gestes-iban.js : « L'IBAN est exact », « L'IBAN est faux », « Le fournisseur a changé d'IBAN », PR A15-2), le même que l'écran Fournisseurs.
// Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés. Aucun appel réseau n'est écrit ici. Un module Achats n'importe pas un autre module : les lectures sont refaites ici.
import { creerDonnees, TABLE_AGENCES, TABLE_CHANTIERS } from './donnees.js';
import { corpsCreationAgence } from './agences.js';
import { COLONNES_AGENCES_EXAMINER, COLONNES_FOURNISSEURS, TABLE_FOURNISSEURS } from './donnees-examiner.js';
import { champsChantierModifies, corpsCreationChantier, preparerModeEmploi, OBJET_DU_VOLET, champsFournisseurModifies, champsAgenceModifies, corpsAjoutAgence, nomRange } from './logique-appli.js';
import { estBaseSupabase } from '../achatscommun/ibans-faux.js';
import { creerGestesIban } from '../achatscommun/gestes-iban.js';
import { lireEssais } from '../achatscommun/essai.js';

export const COLONNES_CHANTIERS_VOLET = ['id', 'nom', 'code', 'client', 'statut', 'archive', 'adresse'];
export const TABLE_ARTICLES = 'articles_fournisseur';
export const COLONNES_ARTICLES = ['id', 'fournisseur_id', 'reference', 'designation', 'unite'];
/** PR A18 : les articles de référence (mêmes colonnes que le module Articles). */
export const TABLE_REFERENCES = 'articles_reference';
export const COLONNES_REFERENCES = ['id', 'nom', 'unite_reference', 'actif'];
/** PR A18 (migration 021) : l'e-mail saisi d'un fournisseur, lu À PART (colonne absente avant 021, et chez Supabase) : un échec ne casse jamais la liste. */
export const COLONNES_EMAILS = ['id', 'email'];
export const LIMITE_NOM_REFERENCE = 200;
export const LIMITE_UNITE_REFERENCE = 40;
/** Mode d'emploi de la base (migration 013) : lu par la porte comme les autres tables (liste LECTURES_NAVIGATEUR). */
export const TABLE_MODE_OBJETS = 'mode_emploi_objets';
export const TABLE_MODE_CHAMPS = 'mode_emploi_champs';
export const COLONNES_MODE_OBJETS = ['objet', 'creer', 'phrase_sans_creer'];
export const COLONNES_MODE_CHAMPS = ['objet', 'champ', 'modifiable', 'phrase_cadenas', 'archive_le'];
export const MOTIF_MIN = 3;
export const MOTIF_MAX = 500;

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object | (() => object), actions: object | (() => object) }} dep */
export function creerDonneesAppli({ client, actions }) {
  const factures = creerDonnees({ client, actions });

  /**
   * Tout ce qu'il faut pour les fournisseurs : la table des fournisseurs (obligatoire : une erreur est levée), puis leurs agences, les vérifications d'IBAN, les IBAN déclarés
   * faux et les factures (facultatifs : un échec donne null, et la fiche dit « non lu » au lieu d'inventer). Une lecture coupée par le plafond est traitée comme un échec.
   */
  async function lireFournisseurs() {
    const c = valeur(client);
    const fo = await c.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_FOURNISSEURS, tri: ['id'] });
    if (fo.tronque) throw new Error(fo.message || 'Liste des fournisseurs incomplète.');
    const [ag, ib, fa, fx, em, es] = await Promise.allSettled([
      c.lire(TABLE_AGENCES, { colonnes: COLONNES_AGENCES_EXAMINER, tri: ['id'] }),
      factures.chargerIbansConfirmes(),
      factures.chargerFactures(),
      factures.chargerIbansFaux(),
      lireEmails(c),
      lireEssais(c), // A41 : la case « fournisseur d'essai » (027) ; null = colonne absente ou illisible (aucune case montrée)
    ]);
    const emails = em.status === 'fulfilled' ? em.value : null; // null : base sans 021, Supabase, ou lecture en échec (la fiche garde l'e-mail de la dernière facture)
    return {
      fournisseurs: emails ? fo.lignes.map((x) => ({ ...x, email: emails.get(x.id) ?? null })) : fo.lignes,
      emailsLus: emails !== null,
      agences: ag.status === 'fulfilled' && !ag.value.tronque ? ag.value.lignes : [],
      ibans: ib.status === 'fulfilled' ? ib.value : null,
      factures: fa.status === 'fulfilled' && fa.value.complete ? fa.value.liste : null,
      faux: fx.status === 'fulfilled' ? fx.value : null, // [] chez Supabase (pas de table) ; null = illisible
      essais: es.status === 'fulfilled' ? es.value : null,
    };
  }

  /** Les e-mails saisis (Map id → e-mail), ou null : jamais demandés à une base Supabase (pas de colonne) ; colonne inconnue (021 pas installée), refus ou lecture coupée → null. */
  async function lireEmails(c) {
    if (estBaseSupabase(c)) return null;
    try {
      const r = await c.lire(TABLE_FOURNISSEURS, { colonnes: COLONNES_EMAILS, tri: ['id'] });
      if (r.tronque) return null;
      return new Map(r.lignes.filter((x) => typeof x.email === 'string' && x.email.trim()).map((x) => [x.id, x.email.trim()]));
    } catch { return null; }
  }

  /**
   * Le mode d'emploi de la base, pour les tables du volet seulement. TOUT échec (table absente dans l'ancienne base, migrations pas appliquées, porte pas republiée qui répond 403
   * « lecture refusée », réseau) donne null, sans message : l'écran reste alors exactement comme avant. Une lecture coupée par le plafond aussi (jamais un mode d'emploi partiel).
   * `{ essai: true }` : rend { mode, definitif } ; `definitif` est faux après une panne passagère (réseau, lecture coupée) : l'écran pourra réessayer.
   */
  async function lireModeEmploi({ essai = false } = {}) {
    const rendre = (mode, definitif) => (essai ? { mode, definitif } : mode);
    try {
      const c = valeur(client);
      const objets = Object.values(OBJET_DU_VOLET);
      const filtre = [['objet', 'in', objets]];
      const [o, ch] = await Promise.all([
        c.lire(TABLE_MODE_OBJETS, { colonnes: COLONNES_MODE_OBJETS, filtres: filtre, tri: ['objet'] }),
        c.lire(TABLE_MODE_CHAMPS, { colonnes: COLONNES_MODE_CHAMPS, filtres: filtre, tri: ['objet', 'champ'] }),
      ]);
      if (o.tronque || ch.tronque) return rendre(null, false);
      return rendre(preparerModeEmploi(o.lignes, ch.lignes), true);
    } catch (e) {
      // 403 (porte pas republiée), 404 / 400 (table ou colonne inconnue : ancienne base, migrations pas appliquées) : définitif ; le reste (réseau, 401…) : passager.
      const statut = e?.statut ?? e?.status ?? null;
      return rendre(null, [400, 403, 404].includes(statut)); // 401 (badge périmé), 408, 429 : passagers
    }
  }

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

  /** Les gestes sur un IBAN (code commun des Achats) : une base Supabase garde ses webhooks, les autres passent par la porte. */
  const gestesIban = () => creerGestesIban({ actions: () => valeur(actions), supabase: estBaseSupabase(valeur(client)) });

  /** Modifie les champs de texte d'un chantier (action `modifier_chantier`) : seulement ce qui a changé. Renvoie false si rien n'a changé (rien n'est envoyé). */
  async function enregistrerChantier(origine, champs) {
    const modifies = champsChantierModifies(origine, champs);
    if (Object.keys(modifies).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_chantier', { id: origine.id, champs: modifies });
    return true;
  }

  // ———————————— PR A18 : fiches fournisseur et agence, articles de référence
  /** La fiche fournisseur se modifie-t-elle avec cette base ? Non chez Supabase (pas de fonction ni de colonne) : « Modifier » est grisé avec sa bulle. */
  const peutModifierFiches = () => !estBaseSupabase(valeur(client));

  /** `modifier_fournisseur` : seulement ce qui a changé (nom, e-mail ; e-mail vidé = null). Renvoie false si rien n'a changé (rien n'est envoyé). */
  async function enregistrerFournisseur(origine, saisie) {
    const champs = champsFournisseurModifies(origine, saisie);
    if (Object.keys(champs).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_fournisseur', { id: origine.id, champs });
    return true;
  }
  /** A41 : la case « fournisseur d'essai » (porte `modifier_fournisseur`, champ `essai` ; le serveur la réserve au compte titulaire). */
  async function enregistrerEssai(origine, essai) {
    if (origine.essai === essai) return false;
    await valeur(actions).appelerActionMetier('modifier_fournisseur', { id: origine.id, champs: { essai: essai === true } });
    return true;
  }
  /** `modifier_agence` : seulement ce qui a changé (nom de l'agence, ville ; SIRET seulement s'il était vide). Renvoie false si rien n'a changé. */
  async function enregistrerAgence(origine, saisie) {
    const champs = champsAgenceModifies(origine, saisie);
    if (Object.keys(champs).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_agence', { id: origine.id, champs });
    return true;
  }
  /** `ajouter_agence` : une agence de plus pour un fournisseur connu. Réponse `{ ok, agence_id }`. */
  const ajouterAgence = (fournisseurId, saisie) => valeur(actions).appelerActionMetier('ajouter_agence', corpsAjoutAgence(fournisseurId, saisie));

  /** Articles de référence, par nom. Lecture coupée par le plafond : erreur (jamais une liste tronquée présentée comme complète). */
  async function lireReferences() {
    const r = await valeur(client).lire(TABLE_REFERENCES, { colonnes: COLONNES_REFERENCES, tri: ['nom', 'id'] });
    if (r.tronque) throw new Error(r.message || 'Liste des articles de référence incomplète.');
    return r.lignes;
  }
  /** Les mêmes actions que le module Articles (corps identiques) : webhook chez Supabase, porte ailleurs. Réponse `{ ok, article_reference_id }`. */
  const creerReference = (nom, unite) => valeur(actions).appelerActionMetier('creer_article_reference', { nom: nomRange(nom), unite_reference: String(unite ?? '').trim() });
  const renommerReference = (id, nom) => valeur(actions).appelerActionMetier('renommer_reference', { article_reference_id: id, nom: nomRange(nom) });

  return {
    lireFournisseurs, lireChantiers, lireArticles, lireModeEmploi, creerFournisseur, creerChantier, gestesIban, enregistrerChantier, chargerFactures: factures.chargerFactures,
    peutModifierFiches, enregistrerFournisseur, enregistrerEssai, enregistrerAgence, ajouterAgence, lireReferences, creerReference, renommerReference,
  };
}
