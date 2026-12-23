// Données de la fiche d'un fournisseur des Achats (A53, 29/11/2026) : DÉPLACÉES telles quelles de js/modules/achatsfactures/donnees-appli.js (qui s'en sert, sans rien changer),
// pour que l'écran Fournisseurs lise et modifie LA MÊME fiche que le volet de l'application Factures.
// LECTURES : seulement par le client de la base (tables nommées, colonnes nommées, tri obligatoire) ; aucune table nouvelle : ce sont celles que lisent déjà les écrans Achats.
// ÉCRITURES : seulement par la couche des actions métier (`modifier_fournisseur`, `modifier_agence`, `ajouter_agence`, PR A18) . L'IBAN est une simple information (12/12/2026) : lu sur les factures, jamais écrit. Aucune porte nouvelle, aucun appel réseau écrit ici. Le fichier ne connaît pas la coque : `client` et `actions` lui sont donnés.
import { estBaseSupabase } from './base-supabase.js';
import { lireEssais } from './essai.js';
import { attendreNomsCourts, invaliderNomsCourts } from './noms-courts.js';
import { lireCoutFournisseur, lireDetailCout } from './cout-hausses-fiche-donnees.js';
import { lireNegociationFournisseur } from './negociation-fournisseur-donnees.js';
import { creerGestesNegociation } from './negociation-fournisseur-gestes.js';
import { lireFacturesDuFournisseur } from './factures-fournisseur.js';
import { champsFournisseurModifies, champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi } from './fiche-fournisseur-logique.js';

/** Les tables et colonnes de la fiche : les MÊMES que js/modules/achatsfactures/donnees-examiner.js et donnees.js (verrou : tests/achats-fiche-fournisseur.test.js). */
export const TABLE_FOURNISSEURS_FICHE = 'fournisseurs';
export const COLONNES_FOURNISSEURS_FICHE = ['id', 'siren', 'nom', 'statut'];
export const TABLE_AGENCES_FICHE = 'etablissements_fournisseur';
export const COLONNES_AGENCES_FICHE = ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'];
/** PR A18 (migration 021) : l'e-mail saisi d'un fournisseur, lu À PART (colonne absente avant 021, et chez Supabase) : un échec ne casse jamais la liste. */
export const COLONNES_EMAILS = ['id', 'email'];
/** Migration 110 (spec 13, PR 13a) : par fournisseur, ce que changerait « Ce fournisseur vend » (confirmation de la fiche). Nom posé ici dès 13a (ouverte à l'écran par la porte) ;
 *  lue par la PR 13b (lecture À PART, de secours, comme les e-mails). Colonnes : fournisseur_id, articles_listes, articles_ranges, articles_retires_par_reglage. */
export const VUE_EFFET_VEND = 'v_fournisseurs_effet_vend';
export const COLONNES_EFFET_VEND = ['fournisseur_id', 'articles_listes', 'articles_ranges', 'articles_retires_par_reglage'];
/** PR LF-b : « ce que vend le fournisseur » (colonne de 090, écrite par 110), lu À PART comme les e-mails : un échec ne casse jamais la liste (COLONNES_FOURNISSEURS_FICHE reste verrouillée). */
export const COLONNES_VEND = ['id', 'vend'];
/** Migration 149 : le code postal des agences, lu À PART comme les e-mails (colonne absente avant 149) : un échec ne casse jamais la liste (COLONNES_AGENCES_FICHE reste verrouillée). */
export const COLONNES_CODES_POSTAUX = ['id', 'code_postal'];
/** Mode d'emploi de la base (migration 013) : lu par la porte comme les autres tables (liste LECTURES_NAVIGATEUR). */
export const TABLE_MODE_OBJETS = 'mode_emploi_objets';
export const TABLE_MODE_CHAMPS = 'mode_emploi_champs';
export const COLONNES_MODE_OBJETS = ['objet', 'creer', 'phrase_sans_creer'];
export const COLONNES_MODE_CHAMPS = ['objet', 'champ', 'modifiable', 'phrase_cadenas', 'archive_le'];

const valeur = (x) => (typeof x === 'function' ? x() : x);

/**
 * `client`, `actions` : comme donnees-appli.js. La lecture suivante est DONNÉE par l'écran (celle qu'il a déjà) : `chargerFactures()` ({ liste, complete }).
 * `objetsModeEmploi` : les tables dont on lit le mode d'emploi.
 */
export function creerDonneesFiche({ client, actions, chargerFactures, objetsModeEmploi = ['fournisseurs'] }) {
  /**
   * Tout ce qu'il faut pour les fournisseurs : la table des fournisseurs (obligatoire : une erreur est levée), puis leurs agences et les factures (facultatifs : un échec donne null, et la fiche dit « non lu » au lieu d'inventer). Une lecture coupée par le plafond est traitée comme un échec.
   */
  async function lireFournisseurs() {
    const c = valeur(client);
    const fo = await c.lire(TABLE_FOURNISSEURS_FICHE, { colonnes: COLONNES_FOURNISSEURS_FICHE, tri: ['id'] });
    if (fo.tronque) throw new Error(fo.message || 'Liste des fournisseurs incomplète.');
    const [ag, fa, em, es, nc, ve, cp] = await Promise.allSettled([
      c.lire(TABLE_AGENCES_FICHE, { colonnes: COLONNES_AGENCES_FICHE, tri: ['id'] }),
      chargerFactures(),
      lireEmails(c),
      lireEssais(c), // A41 : la case « fournisseur d'essai » (027) ; null = colonne absente ou illisible (aucune case montrée)
      attendreNomsCourts(c), // 062 : le dictionnaire des noms courts (jamais d'exception ; vide après un délai court : vrais noms)
      lireVends(c), // PR LF-b : « Ce fournisseur vend » ; null = colonne illisible (la ligne dit « – ⓘ »)
      lireCodesPostaux(c), // 149 : null = colonne absente ou illisible
    ]);
    const emails = em.status === 'fulfilled' ? em.value : null; // null : base sans 021, Supabase, ou lecture en échec (la fiche garde l'e-mail de la dernière facture)
    const codes = cp.status === 'fulfilled' ? cp.value : null;
    const agences = ag.status === 'fulfilled' && !ag.value.tronque ? ag.value.lignes : [];
    return {
      fournisseurs: emails ? fo.lignes.map((x) => ({ ...x, email: emails.get(x.id) ?? null })) : fo.lignes,
      emailsLus: emails !== null,
      agences: codes ? agences.map((a) => ({ ...a, code_postal: codes.get(a.id) ?? null })) : agences,
      codesPostauxLus: codes !== null,
      agencesLues: ag.status === 'fulfilled' && !ag.value.tronque, // faux : lecture en échec ou coupée (la fiche dit « n'ont pas pu être lues », jamais « aucune agence »)
      factures: fa.status === 'fulfilled' && fa.value.complete ? fa.value.liste : null,
      essais: es.status === 'fulfilled' ? es.value : null,
      nomsCourts: nc.status === 'fulfilled' ? nc.value : null,
      vends: ve.status === 'fulfilled' ? ve.value : null,
    };
  }

  /** PR LF-b : « ce que vend » chaque fournisseur (Map id → valeur ou null), ou null : jamais demandé à une base Supabase ; colonne inconnue, refus ou lecture coupée → null. */
  async function lireVends(c) {
    if (estBaseSupabase(c)) return null;
    try {
      const r = await c.lire(TABLE_FOURNISSEURS_FICHE, { colonnes: COLONNES_VEND, tri: ['id'] });
      if (r.tronque) return null;
      return new Map(r.lignes.map((x) => [x.id, typeof x.vend === 'string' && x.vend ? x.vend : null]));
    } catch { return null; }
  }

  /** 149 : le code postal de chaque agence (Map id → code ou null), ou null : base Supabase, colonne inconnue, refus ou lecture coupée. */
  async function lireCodesPostaux(c) {
    if (estBaseSupabase(c)) return null;
    try {
      const r = await c.lire(TABLE_AGENCES_FICHE, { colonnes: COLONNES_CODES_POSTAUX, tri: ['id'] });
      return r.tronque ? null : new Map(r.lignes.map((x) => [x.id, x.code_postal || null]));
    } catch { return null; }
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
  /**
   * PR LF-b : ce que changerait « Ce fournisseur vend » pour le fournisseur `id` (une ligne de v_fournisseurs_effet_vend, migration 110), lu À PART et de secours :
   * base Supabase, vue absente, refus, panne ou réponse vide → null (la fenêtre dit « – ⓘ » et laisse confirmer).
   */
  async function lireEffetVend(id) {
    const c = valeur(client);
    if (estBaseSupabase(c)) return null;
    try {
      const r = await c.lire(VUE_EFFET_VEND, { colonnes: COLONNES_EFFET_VEND, filtres: [['fournisseur_id', 'eq', id]], tri: ['fournisseur_id'] });
      return r.tronque ? null : (r.lignes.find((x) => String(x.fournisseur_id) === String(id)) ?? null);
    } catch { return null; }
  }
  /** PR LF-b : « Ce fournisseur vend » (porte `modifier_fournisseur`, champ `vend` : `materiaux`, `services`, `les_deux` ou null pour revenir à « inconnu »). Renvoie false si rien n'a changé. */
  async function enregistrerVend(origine, vend) {
    const v = vend ?? null;
    if ((origine.vend ?? null) === v) return false;
    await valeur(actions).appelerActionMetier('modifier_fournisseur', { id: origine.id, champs: { vend: v } });
    return true;
  }
  /** `modifier_agence` : seulement ce qui a changé (nom de l'agence, ville, code postal ; SIRET seulement s'il était vide). Renvoie false si rien n'a changé. */
  async function enregistrerAgence(origine, saisie) {
    const champs = champsAgenceModifies(origine, saisie);
    if (Object.keys(champs).length === 0) return false;
    await valeur(actions).appelerActionMetier('modifier_agence', { id: origine.id, champs });
    return true;
  }
  /**
   * `ajouter_agence` : une agence de plus pour un fournisseur connu. Réponse `{ ok, agence_id }`. Cette porte ne prend pas le code postal : s'il est saisi, il est posé juste après par
   * `modifier_agence`. Si ce second geste échoue, l'agence existe déjà : pas d'erreur (réessayer créerait un doublon), mais `codePostalNonEnregistre: true`, que la fiche dit.
   */
  async function ajouterAgence(fournisseurId, saisie) {
    const r = await valeur(actions).appelerActionMetier('ajouter_agence', corpsAjoutAgence(fournisseurId, saisie));
    const { code_postal: cp } = champsAgenceModifies({}, { code_postal: saisie.code_postal });
    if (!cp) return r;
    try {
      if (!r?.agence_id) throw new Error('agence_id absent');
      await valeur(actions).appelerActionMetier('modifier_agence', { id: r.agence_id, champs: { code_postal: cp } });
      return r;
    } catch (e) {
      console.warn('Fiche fournisseur : code postal de la nouvelle agence', e?.message);
      return { ...r, codePostalNonEnregistre: true };
    }
  }

  // « Coût de la hausse » (étapes 5 et 6 de la machine à calculer) : les carnets de la base (vues de la migration 137, déjà dans la liste de la porte), par le client de la base. `lireCout` ne lève
  // jamais d'erreur (une lecture ratée porte sa raison : le bloc le dit avec « Réessayer ») ; le détail de l'ⓘ n'est lu qu'au clic.
  const lireCout = (id) => lireCoutFournisseur(id, valeur(client));
  const lireDetailDuCout = (id, annee) => lireDetailCout({ fournisseurId: id, annee }, valeur(client));

  // Négociation des hausses (PR B2) : le cadre « À négocier chez ce fournisseur ». Lectures seules (vues de la migration 048 et 047, déjà dans la liste de la porte) ; une lecture qui échoue LÈVE
  // une erreur : le cadre dit « Les négociations n'ont pas pu être lues » avec « Réessayer ».
  const lireNegociation = (id, options) => lireNegociationFournisseur(id, valeur(client), options);
  const gestesNegociation = creerGestesNegociation({ client, actions }); // contact, suivi et résultat du cadre (PR 2a)

  /** Les factures du bloc « Factures de ce fournisseur » (factures-fournisseur.js). */
  const lireFacturesFournisseur = (id) => lireFacturesDuFournisseur(valeur(client), id);

  return { lireFournisseurs, lireFacturesFournisseur, lireModeEmploi, lireCout, lireDetailCout: lireDetailDuCout, lireNegociation, gestesNegociation, peutModifierFiches, enregistrerFournisseur, enregistrerEssai, lireEffetVend, enregistrerVend, enregistrerAgence, ajouterAgence };
}

// ———————————— Écran Fournisseurs (A53) : la lecture que la fiche attend, pour un écran qui n'a pas celles de l'application Factures.
// Mêmes tables, mêmes colonnes utiles et même tri que js/modules/achatsfactures/donnees.js (verrou : tests/achats-fiche-fournisseur.test.js). Seulement à l'ouverture d'une fiche.
export const TABLE_FACTURES_FICHE = 'factures';
/** Ce que la fiche lit des factures : le SIREN, l'IBAN, les dates, le statut, l'agence (les montants et le reste ne servent pas à la fiche). */
export const COLONNES_FACTURES_FICHE = ['id', 'fournisseur_siren', 'iban_normalise', 'statut', 'date_facture', 'created_at', 'etablissement_id'];
/** Comme l'écran Factures : au-delà, la liste est dite incomplète (la fiche dit « — » au lieu d'un nombre faux). */
export const MAXIMUM_FACTURES_FICHE = 10000;

/** La lecture de la fiche, pour l'écran Fournisseurs. Mêmes réponses que celles de l'écran Factures (null ou { complete: false } en cas d'échec ou de liste coupée). */
export function lecturesFiche(client) {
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
  return { chargerFactures };
}
