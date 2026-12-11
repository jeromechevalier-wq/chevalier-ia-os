// Données de la fiche d'un fournisseur des Achats (A53, 29/11/2026) : DÉPLACÉES telles quelles de js/modules/achatsfactures/donnees-appli.js (qui s'en sert, sans rien changer),
// pour que l'écran Fournisseurs lise et modifie LA MÊME fiche que le volet de l'application Factures.
// LECTURES : seulement par le client de la base (tables nommées, colonnes nommées, tri obligatoire) ; aucune table nouvelle : ce sont celles que lisent déjà les écrans Achats.
// ÉCRITURES : seulement par la couche des actions métier (`modifier_fournisseur`, `modifier_agence`, `ajouter_agence`, PR A18) ; les gestes sur un IBAN par le code commun
// (gestes-iban.js). Aucune porte nouvelle, aucun appel réseau écrit ici. Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés.
import { estBaseSupabase, avecTypeRetrait, lireIbansFaux } from './ibans-faux.js';
import { creerGestesIban } from './gestes-iban.js';
import { lireIbansSaisis } from './ibans-saisis.js';
import { lireEssais } from './essai.js';
import { attendreNomsCourts, invaliderNomsCourts } from './noms-courts.js';
import { lireSurcoutUnFournisseur, lireSurcoutMois, lireDetailFournisseur } from './surcout-fournisseurs-donnees.js';
import { lireNegociationFournisseur } from './negociation-fournisseur-donnees.js';
import { creerGestesNegociation } from './negociation-fournisseur-gestes.js';
import { lireFacturesDuFournisseur } from './factures-fournisseur.js';
import { lireHistoriqueIban } from './ibans-faux.js';
import { champsFournisseurModifies, champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi } from './fiche-fournisseur-logique.js';

/** Les tables et colonnes de la fiche : les MÊMES que js/modules/achatsfactures/donnees-examiner.js et donnees.js (verrou : tests/achats-fiche-fournisseur.test.js). */
export const TABLE_FOURNISSEURS_FICHE = 'fournisseurs';
export const COLONNES_FOURNISSEURS_FICHE = ['id', 'siren', 'nom', 'statut'];
export const TABLE_AGENCES_FICHE = 'etablissements_fournisseur';
export const COLONNES_AGENCES_FICHE = ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'];
/** PR A18 (migration 021) : l'e-mail saisi d'un fournisseur, lu À PART (colonne absente avant 021, et chez Supabase) : un échec ne casse jamais la liste. */
export const COLONNES_EMAILS = ['id', 'email'];
/** Mode d'emploi de la base (migration 013) : lu par la porte comme les autres tables (liste LECTURES_NAVIGATEUR). */
export const TABLE_MODE_OBJETS = 'mode_emploi_objets';
export const TABLE_MODE_CHAMPS = 'mode_emploi_champs';
export const COLONNES_MODE_OBJETS = ['objet', 'creer', 'phrase_sans_creer'];
export const COLONNES_MODE_CHAMPS = ['objet', 'champ', 'modifiable', 'phrase_cadenas', 'archive_le'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/**
 * `client`, `actions` : comme donnees-appli.js. Les trois lectures suivantes sont DONNÉES par l'écran (celles qu'il a déjà) : `chargerIbansConfirmes()` (null si illisible),
 * `chargerFactures()` ({ liste, complete }), `chargerIbansFaux()` ([] sans table, null si illisible). `objetsModeEmploi` : les tables dont on lit le mode d'emploi.
 * A48 (028) : `chargerIbansSaisis()` (facultatif ; par défaut LE lecteur commun ibans-saisis.js) : [] chez Supabase et sans 028, null si illisible (aucun montré).
 */
export function creerDonneesFiche({ client, actions, chargerIbansConfirmes, chargerFactures, chargerIbansFaux, chargerIbansSaisis = () => lireIbansSaisis(valeur(client)), objetsModeEmploi = ['fournisseurs'] }) {
  /**
   * Tout ce qu'il faut pour les fournisseurs : la table des fournisseurs (obligatoire : une erreur est levée), puis leurs agences, les vérifications d'IBAN, les IBAN déclarés
   * faux et les factures (facultatifs : un échec donne null, et la fiche dit « non lu » au lieu d'inventer). Une lecture coupée par le plafond est traitée comme un échec.
   */
  async function lireFournisseurs() {
    const c = valeur(client);
    const fo = await c.lire(TABLE_FOURNISSEURS_FICHE, { colonnes: COLONNES_FOURNISSEURS_FICHE, tri: ['id'] });
    if (fo.tronque) throw new Error(fo.message || 'Liste des fournisseurs incomplète.');
    const [ag, ib, fa, fx, em, sa, es, nc, hi] = await Promise.allSettled([
      c.lire(TABLE_AGENCES_FICHE, { colonnes: COLONNES_AGENCES_FICHE, tri: ['id'] }),
      chargerIbansConfirmes(),
      chargerFactures(),
      chargerIbansFaux(),
      lireEmails(c),
      chargerIbansSaisis(), // A48 (028)
      lireEssais(c), // A41 : la case « fournisseur d'essai » (027) ; null = colonne absente ou illisible (aucune case montrée)
      attendreNomsCourts(c), // 062 : le dictionnaire des noms courts (jamais d'exception ; vide après un délai court : vrais noms)
      lireHistoriqueIban(c), // 11/12/2026 : IBAN connus par l'historique (null : pas de mise en service réglée, ou illisible ; jamais d'exception)
    ]);
    const emails = em.status === 'fulfilled' ? em.value : null; // null : base sans 021, Supabase, ou lecture en échec (la fiche garde l'e-mail de la dernière facture)
    return {
      fournisseurs: emails ? fo.lignes.map((x) => ({ ...x, email: emails.get(x.id) ?? null })) : fo.lignes,
      emailsLus: emails !== null,
      agences: ag.status === 'fulfilled' && !ag.value.tronque ? ag.value.lignes : [],
      agencesLues: ag.status === 'fulfilled' && !ag.value.tronque, // faux : lecture en échec ou coupée (la fiche dit « n'ont pas pu être lues », jamais « aucune agence »)
      ibans: ib.status === 'fulfilled' ? ib.value : null,
      factures: fa.status === 'fulfilled' && fa.value.complete ? fa.value.liste : null,
      faux: fx.status === 'fulfilled' ? fx.value : null, // [] chez Supabase (pas de table) ; null = illisible
      saisis: sa.status === 'fulfilled' && Array.isArray(sa.value) ? sa.value : [], // A48 : illisibles = aucun montré (un IBAN saisi n'est jamais vérifié d'office)
      essais: es.status === 'fulfilled' ? es.value : null,
      nomsCourts: nc.status === 'fulfilled' ? nc.value : null,
      historique: hi.status === 'fulfilled' ? hi.value : null,
    };
  }

  /** Les e-mails saisis (Map id → e-mail), ou null : jamais demandés à une base Supabase (pas de colonne) ; colonne inconnue (021 pas installée), refus ou lecture coupée → null. */
  async function lireEmails(c) {
    if (estBaseSupabase(c)) return null;
    try {
      const r = await c.lire(TABLE_FOURNISSEURS_FICHE, { colonnes: COLONNES_EMAILS, tri: ['id'] });
      if (r.tronque) return null;
      return new Map(r.lignes.filter((x) => typeof x.email === 'string' && x.email.trim()).map((x) => [x.id, x.email.trim()]));
    } catch { return null; }
  }

  /**
   * Le mode d'emploi de la base, pour les tables `objetsModeEmploi` seulement. TOUT échec (table absente dans l'ancienne base, migrations pas appliquées, porte pas republiée qui répond 403
   * « lecture refusée », réseau) donne null, sans message : l'écran reste alors exactement comme avant. Une lecture coupée par le plafond aussi (jamais un mode d'emploi partiel).
   * `{ essai: true }` : rend { mode, definitif } ; `definitif` est faux après une panne passagère (réseau, lecture coupée) : l'écran pourra réessayer.
   */
  async function lireModeEmploi({ essai = false } = {}) {
    const rendre = (mode, definitif) => (essai ? { mode, definitif } : mode);
    try {
      const c = valeur(client);
      const objets = [...objetsModeEmploi];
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

  /** Les gestes sur un IBAN (code commun des Achats) : une base Supabase garde ses webhooks, les autres passent par la porte. */
  const gestesIban = () => creerGestesIban({ actions: () => valeur(actions), supabase: estBaseSupabase(valeur(client)) });

  // ———————————— PR A18 : fiches fournisseur et agence
  /** La fiche fournisseur se modifie-t-elle avec cette base ? Non chez Supabase (pas de fonction ni de colonne) : « Modifier » est grisé avec sa bulle. */
  const peutModifierFiches = () => !estBaseSupabase(valeur(client));

  /** `modifier_fournisseur` : seulement ce qui a changé (nom, e-mail ; e-mail vidé = null). Renvoie false si rien n'a changé (rien n'est envoyé). */
  async function enregistrerFournisseur(origine, saisie) {
    const champs = champsFournisseurModifies(origine, saisie);
    if (Object.keys(champs).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_fournisseur', { id: origine.id, champs });
    if (Object.hasOwn(champs, 'nom_court')) invaliderNomsCourts(valeur(client)); // 062 : le dictionnaire se relit, les écrans ouverts se redessinent
    return true;
  }
  /** A41 : la case « fournisseur d'essai » (porte `modifier_fournisseur`, champ `essai` ; le serveur la réserve au compte titulaire). Renvoie false si rien n'a changé. */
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

  // Idée 33 (PR B) : le bloc « Payé en trop, mois par mois » de la fiche. Lectures seules, par le client de la base (vues de la migration 049, déjà dans la liste de la porte) ;
  // une lecture en échec rend null (le bloc dit « pas disponible pour l'instant » avec « Réessayer »), jamais une erreur qui casserait la fiche. Le détail de l'ⓘ n'est lu qu'au clic.
  const lireSurcoutFournisseur = (id) => lireSurcoutUnFournisseur(id, valeur(client));
  const lireSurcoutMoisFournisseur = (id) => lireSurcoutMois(id, valeur(client));
  const lireDetailSurcout = (id) => lireDetailFournisseur(id, valeur(client));

  // Négociation des hausses (PR B2) : le cadre « À négocier chez ce fournisseur ». Lectures seules (vues de la migration 048 et 047, déjà dans la liste de la porte) ; une lecture qui échoue LÈVE
  // une erreur : le cadre dit « Les négociations n'ont pas pu être lues » avec « Réessayer ».
  const lireNegociation = (id) => lireNegociationFournisseur(id, valeur(client));
  const gestesNegociation = creerGestesNegociation({ client, actions }); // contact, suivi et résultat du cadre (PR 2a)

  /** Les factures du bloc « Factures de ce fournisseur » (factures-fournisseur.js). */
  const lireFacturesFournisseur = (id) => lireFacturesDuFournisseur(valeur(client), id);

  return { lireFournisseurs, lireFacturesFournisseur, lireModeEmploi, gestesIban, lireSurcoutFournisseur, lireSurcoutMois: lireSurcoutMoisFournisseur, lireDetailSurcout, lireNegociation, gestesNegociation, peutModifierFiches, enregistrerFournisseur, enregistrerEssai, enregistrerAgence, ajouterAgence };
}

// ———————————— Écran Fournisseurs (A53) : les trois lectures que la fiche attend, pour un écran qui n'a pas celles de l'application Factures.
// Mêmes tables, mêmes colonnes utiles et même tri que js/modules/achatsfactures/donnees.js (verrou : tests/achats-fiche-fournisseur.test.js). Seulement à l'ouverture d'une fiche.
export const TABLE_IBANS_FICHE = 'ibans_confirmes';
export const COLONNES_IBANS_FICHE = ['id', 'fournisseur_id', 'siren', 'iban', 'facture_id', 'moyen_verification', 'confirme_par', 'confirme_le', 'revoque_le', 'motif_revocation'];
export const TABLE_FACTURES_FICHE = 'factures';
/** Ce que la fiche lit des factures : le SIREN, l'IBAN, les dates, le statut, l'agence (les montants et le reste ne servent pas à la fiche). */
export const COLONNES_FACTURES_FICHE = ['id', 'fournisseur_siren', 'iban_normalise', 'statut', 'date_facture', 'created_at', 'etablissement_id'];
/** Comme l'écran Factures : au-delà, la liste est dite incomplète (la fiche dit « — » au lieu d'un nombre faux). */
export const MAXIMUM_FACTURES_FICHE = 10000;

/** Les trois lectures de la fiche, pour l'écran Fournisseurs. Mêmes réponses que celles de l'écran Factures (null ou { complete: false } en cas d'échec ou de liste coupée). */
export function lecturesFiche(client) {
  async function chargerIbansConfirmes() {
    try {
      const c = valeur(client);
      const r = await c.lire(TABLE_IBANS_FICHE, { colonnes: avecTypeRetrait(c, COLONNES_IBANS_FICHE), tri: [{ col: 'confirme_le', asc: false }, 'id'] });
      return r.tronque ? null : r.lignes;
    } catch { return null; }
  }
  /** Les factures, puis l'analyse (`extraction`) de celles à valider : l'adresse lue sous chaque agence en vient (A46). Analyse illisible : les factures restent, sans adresse. */
  async function chargerFactures() {
    const c = valeur(client);
    const lue = await c.lire(TABLE_FACTURES_FICHE, { colonnes: COLONNES_FACTURES_FICHE, tri: [{ col: 'created_at', asc: false }, 'id'] });
    const complete = !lue.tronque && lue.lignes.length < MAXIMUM_FACTURES_FICHE;
    const liste = lue.lignes.map((f) => ({ ...f, extraction: null }));
    try {
      const a = await c.lire(TABLE_FACTURES_FICHE, { colonnes: ['id', 'extraction'], filtres: [['statut', 'eq', 'a_valider']], tri: ['id'] });
      if (a.tronque) throw new Error('Lecture des analyses incomplète');
      const par = new Map(a.lignes.map((l) => [l.id, l.extraction]));
      return { liste: liste.map((f) => (par.has(f.id) ? { ...f, extraction: par.get(f.id) } : f)), complete };
    } catch {
      return { liste, complete };
    }
  }
  const chargerIbansFaux = () => lireIbansFaux(valeur(client));
  /** A48 (028) : les IBAN saisis à la main, par LE lecteur commun (mêmes réponses que dans l'application Factures). */
  const chargerIbansSaisis = () => lireIbansSaisis(valeur(client));
  return { chargerIbansConfirmes, chargerFactures, chargerIbansFaux, chargerIbansSaisis };
}
