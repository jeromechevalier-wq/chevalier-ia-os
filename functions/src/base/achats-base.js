// Service des Achats d'une maison (PR A6, 28/11/2026) : les ACTIONS des Achats qui écrivent dans la base Cloud SQL passent par CE service, une porte par action
// (règle de Jérôme du 28/11/2026 : « n8n = seulement le pont ; une porte par action, commune à l'écran, au MCP (ChatGPT, Claude) et à n8n ; la règle métier est
// derrière la porte, écrite une seule fois ; la base note qui a agi et par où »). Modèle : base/devis-base.js.
// Qui l'appelle :
//  - la porte (basePorte, route POST /action/<nom> de porte-base.js) : voie `navigateur` (écran, jeton Firebase vérifié par la porte) ou `n8n` (clé X-Porte-Cle) ;
//  - le serveur MCP d'une maison (base/assistant-achats.js), DANS SON PROPRE PROCESSUS : voies `assistant`, `assistant_claude`, `assistant_chatgpt`
//    (choisies d'après l'acteur du jeton OAuth vérifié, mcp/voie-assistant.js), jamais par HTTP.
// Même transaction que la porte (creerAccesBase de porte-base.js) : begin → set local role de la voie (ROLES) → espace du SECRET, app.utilisateur = la personne,
// app.par_ou = PAR_OU de la voie → travail → commit. L'espace ne vient JAMAIS de la demande.
// Qui : l'e-mail VÉRIFIÉ (navigateur et assistants) ; UTILISATEUR_N8N (« n8n ») pour n8n. Ce « qui » est aussi passé en p_qui de la fonction SQL : jamais une valeur
// venue de la demande (toute clé autre que celles de l'action est refusée).
// Garde-fous (chacun verrouillé par un test : tests/base-porte-action.test.js, tests/mcp-achats-decision.test.js, et outils/base/tester-porte.mjs contre un vrai PostgreSQL) :
//  1. voies : liste fermée (VOIES_ACHATSBASE) ; voies d'assistant : e-mail parmi les comptes autorisés de la maison (estCompteAutorise injecté), FERMÉ par défaut,
//     contrôlé avant de lire la configuration et avant d'ouvrir la base ;
//  2. actions : liste fermée (ACTIONS_ACHATSBASE) ; ajouter une action = UNE ligne de DEFINITIONS + ses tests (A18 : fiches fournisseur et agence, articles de référence) ;
//     une action « personne » (les trois gestes IBAN de A15-1) est refusée à n8n AVANT la base : la base exige un e-mail (est_personne_valide) ;
//  3. demande : clés permises seulement, chaque valeur contrôlée (uuid, texte de 3 à 500 caractères) AVANT d'ouvrir la base ;
//  4. la RÈGLE reste dans la base (fonctions SQL de 005 : facture « à valider », déjà archivée, pas archivée, introuvable) : ce fichier n'en recopie aucune ;
//     le SQL est fabriqué par porte-requetes.js (sqlRpc : nom contrôlé par le catalogue, valeurs en paramètres) ;
//  5. erreurs traduites par le code `detail` de la base (carte fermée DETAILS_REFUS), jamais le texte de `pg` ;
//  6. journal : action, statut, code, durée ; jamais d'e-mail, d'identifiant, de valeur ni de message de `pg`.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge). Absent chez les clients (pas de Cloud SQL), comme basePorte.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_N8N } from './porte-base.js';
import { ErreurPorte, sqlRpc, resultatRpc } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACTION_INCONNUE = 'Action inconnue.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';
export const MESSAGE_ACCES_BASE = 'Accès refusé par la base.';
export const MESSAGE_A_VALIDER = 'Une facture « à valider » ne s\'archive pas : accepte-la ou refuse-la d\'abord.';
export const MESSAGE_DEJA_ARCHIVEE = 'Cette facture est déjà archivée.';
export const MESSAGE_PAS_ARCHIVEE = 'Cette facture n\'est pas archivée.';
export const MESSAGE_INTROUVABLE = 'Facture introuvable.';
export const MESSAGE_PERSONNE = 'Ce geste demande une personne.';
// A17 (migration 020) : une clé métier sous cadenas (SIRET d'une agence déjà rempli, article du fournisseur, SIREN connu). La colonne (hint de la base) n'est jamais montrée.
export const MESSAGE_CLE_FIGEE = 'Ce champ ne change plus après sa création.';
// Les gestes IBAN (A15-1) : mots du lexique IBAN de docs/consignes-ui.md (IBAN vérifié, IBAN faux… ; jamais « confirmer », « révoquer »).
export const MESSAGES_IBAN = Object.freeze({
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  iban_invalide: [409, 'Cet IBAN n\'est pas valide (il a peut-être été mal lu).'],
  moyen_verification_obligatoire: [400, 'Dis qui tu as appelé, et à quel numéro (de 3 à 500 caractères).'],
  reponse_obligatoire: [400, 'Dis pourquoi cet IBAN est faux (de 3 à 500 caractères).'],
  motif_revocation_obligatoire: [400, 'Dis ce que le fournisseur t\'a dit (de 3 à 500 caractères).'],
  fournisseur_introuvable: [404, 'Fournisseur introuvable.'],
  fournisseur_sans_siren: [409, 'Ce fournisseur n\'a pas de SIREN connu : son IBAN ne peut pas être vérifié.'],
  facture_refusee: [409, 'Une facture refusée ne sert pas à vérifier un IBAN.'],
  facture_iban_different: [409, 'Cette facture ne porte pas cet IBAN.'],
  facture_fournisseur_different: [409, 'Cette facture n\'est pas celle de ce fournisseur.'],
  iban_deja_confirme_ailleurs: [409, 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose.'],
  iban_declare_faux: [409, 'Cet IBAN a été déclaré faux : il ne peut pas être vérifié.'],
  iban_confirme_introuvable: [404, 'Cet IBAN vérifié est introuvable.'],
  iban_deja_revoque: [409, 'Cet IBAN n\'est déjà plus vérifié.'],
  iban_confirme_fige: [409, 'Cet IBAN vérifié ne se modifie pas.'],
  type_revocation_inconnu: [400, MESSAGE_DEMANDE_INVALIDE],
});
// A18 (021) : modifier un fournisseur ou une agence, ajouter une agence, créer ou renommer un article de référence.
export const MESSAGE_NOM_PRIS = 'Ce nom est déjà pris par un autre article de référence.';
export const MESSAGE_SANS_SIREN_AGENCE = 'Ce fournisseur n\'a pas de SIREN connu : ajoute l\'agence sans SIRET.';
export const MESSAGES_FICHES = Object.freeze({
  champ_non_modifiable: [409, MESSAGE_CLE_FIGEE],
  champs_invalides: [400, MESSAGE_DEMANDE_INVALIDE],
  nom_obligatoire: [400, 'Le nom est obligatoire.'],
  nom_trop_long: [400, 'Le nom est trop long (200 caractères au maximum).'],
  texte_trop_long: [400, 'Un texte est trop long (200 caractères au maximum).'],
  email_invalide: [400, 'Cette adresse e-mail n\'est pas valide.'],
  agence_introuvable: [404, 'Agence introuvable.'],
  agence_inactive: [409, 'Cette agence n\'est plus active.'],
  agence_en_double: [409, 'Cette agence existe déjà.'],
  agence_non_identifiable: [400, 'Sans SIRET, indique le nom de l\'agence.'],
  siret_invalide: [400, 'Le SIRET doit avoir 14 chiffres.'],
  siret_siren_different: [400, 'Le SIRET doit commencer par le SIREN du fournisseur.'],
  nom_deja_pris: [409, MESSAGE_NOM_PRIS],
  reference_introuvable: [404, 'Article de référence introuvable.'],
});

/** Voies acceptées (le rôle Postgres de chacune est dans ROLES de porte-base.js). */
export const VOIES_ACHATSBASE = Object.freeze(['navigateur', 'n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
export const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
export const estVoieAssistant = (voie) => VOIES_ASSISTANT.includes(voie);

/**
 * Une ligne par action : la fonction SQL appelée (005, 019), les clés de la demande (en plus de `action`) avec leur sorte, et les arguments de la fonction.
 * Sortes : 'uuid' (obligatoire), 'uuid?' (facultatif : absent ou null), 'iban' (texte de 1 à 64 caractères : la base le normalise et le contrôle),
 * 'texte' (3 à 500 caractères après les espaces du bord : la base refait le contrôle). `personne: true` : refusée à n8n avant la base.
 * La personne (p_qui) est AJOUTÉE ici par le service, jamais lue dans la demande ; p_qui_id reste vide (null par défaut dans la base).
 */
const DEFINITIONS = Object.freeze({
  archiver_facture: Object.freeze({ fonction: 'archiver_facture', cles: Object.freeze({ facture_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id }) }),
  desarchiver_facture: Object.freeze({ fonction: 'desarchiver_facture', cles: Object.freeze({ facture_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id }) }),
  // « L'IBAN est exact » : la réponse à « Qui as-tu appelé, et à quel numéro ? » devient le moyen de vérification (005).
  iban_exact: Object.freeze({
    fonction: 'confirmer_iban', personne: true,
    cles: Object.freeze({ fournisseur_id: 'uuid', iban: 'iban', facture_id: 'uuid', reponse: 'texte' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_iban: d.iban, p_facture_id: d.facture_id, p_moyen: d.reponse }),
  }),
  // « L'IBAN est faux » : la réponse à « Pourquoi cet IBAN est-il faux ? » (019) ; facture facultative.
  iban_faux: Object.freeze({
    fonction: 'declarer_iban_faux', personne: true,
    cles: Object.freeze({ fournisseur_id: 'uuid', iban: 'iban', facture_id: 'uuid?', reponse: 'texte' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_iban: d.iban, p_facture_id: d.facture_id ?? null, p_reponse: d.reponse }),
  }),
  // « Le fournisseur a changé d'IBAN » : la vérification active `id` est retirée avec le type iban_change (019).
  iban_change: Object.freeze({
    fonction: 'revoquer_iban_type', personne: true,
    cles: Object.freeze({ id: 'uuid', motif: 'texte' }),
    args: (d) => ({ p_id: d.id, p_motif: d.motif, p_type: 'iban_change' }),
  }),
  // A18 (021) : modifier un fournisseur (nom, e-mail) et ses agences (nom, ville, SIRET encore vide), ajouter une agence à un fournisseur connu.
  // `champs` : seulement ce qui a changé ; la base dit quels champs sont permis (champ_non_modifiable sinon).
  modifier_fournisseur: Object.freeze({
    fonction: 'modifier_fournisseur', cles: Object.freeze({ id: 'uuid', champs: 'champs' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
  }),
  modifier_agence: Object.freeze({
    fonction: 'modifier_agence', cles: Object.freeze({ id: 'uuid', champs: 'champs' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
  }),
  ajouter_agence: Object.freeze({
    fonction: 'ajouter_agence', rend: 'agence_id',
    cles: Object.freeze({ fournisseur_id: 'uuid', siret: 'court?', nom_agence: 'court?', ville: 'court?' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_siret: d.siret ?? null, p_nom_agence: d.nom_agence ?? null, p_ville: d.ville ?? null }),
  }),
  // A18 : les articles de référence quittent le chemin n8n pour une base Cloud SQL (fonctions de 005, inchangées). Même réponse que le webhook d'avant.
  creer_article_reference: Object.freeze({
    fonction: 'creer_article_reference', rend: 'article_reference_id', doublon: 'nom_deja_pris',
    cles: Object.freeze({ nom: 'court', unite_reference: 'court' }), args: (d) => ({ p_nom: d.nom, p_unite_reference: d.unite_reference }),
  }),
  renommer_reference: Object.freeze({
    fonction: 'renommer_reference', doublon: 'nom_deja_pris',
    cles: Object.freeze({ id: 'uuid', nom: 'court' }), args: (d) => ({ p_id: d.id, p_nom: d.nom }),
  }),
});
/** `champs` (modifier_fournisseur, modifier_agence) : un objet simple, 1 à 5 clés, valeurs texte (300 caractères au plus) ou null. La base refait le contrôle (champs permis, longueurs). */
const champsPermis = (v) => objetSimple(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= 5
  && Object.entries(v).every(([k, x]) => /^[a-z][a-z_]{0,39}$/.test(k) && (x === null || (typeof x === 'string' && x.length <= 300)));
const valeurPermise = (sorte, v) => {
  if (sorte === 'uuid') return typeof v === 'string' && UUID.test(v);
  if (sorte === 'uuid?') return v === undefined || v === null || (typeof v === 'string' && UUID.test(v));
  if (sorte === 'iban') return typeof v === 'string' && v.trim().length >= 1 && v.length <= 64;
  if (sorte === 'texte') return typeof v === 'string' && v.trim().length >= 3 && v.trim().length <= 500;
  if (sorte === 'court') return typeof v === 'string' && v.trim().length >= 1 && v.length <= 200;
  if (sorte === 'court?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 200);
  if (sorte === 'champs') return champsPermis(v);
  return false;
};
export const ACTIONS_ACHATSBASE = Object.freeze(Object.keys(DEFINITIONS));

/** Refus de la base (P0001, champ `detail`) → [statut HTTP, message]. Carte FERMÉE : un autre détail donne MESSAGE_REFUS_BASE. */
export const DETAILS_REFUS = Object.freeze({
  archivage_facture_non_decidee: [409, MESSAGE_A_VALIDER],
  archivage_deja_fait: [409, MESSAGE_DEJA_ARCHIVEE],
  facture_non_archivee: [409, MESSAGE_PAS_ARCHIVEE],
  facture_introuvable: [404, MESSAGE_INTROUVABLE], // une facture d'un autre espace est invisible (sécurité par ligne) : introuvable aussi
  cle_metier_figee: [409, MESSAGE_CLE_FIGEE],
  ...Object.fromEntries(Object.entries(MESSAGES_IBAN).filter(([k]) => k !== 'facture_introuvable')),
  ...MESSAGES_FICHES,
});
/** Refus propres à une action (même code, autre phrase) : un fournisseur sans SIREN ne veut pas dire la même chose pour un IBAN et pour une agence. */
const DETAILS_PAR_ACTION = Object.freeze({
  ajouter_agence: Object.freeze({ fournisseur_sans_siren: [409, MESSAGE_SANS_SIREN_AGENCE] }),
  modifier_agence: Object.freeze({ fournisseur_sans_siren: [409, MESSAGE_SANS_SIREN_AGENCE] }),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const CHAMPS_JOURNAL = ['action', 'statut', 'code', 'dureeMs'];

/** Une ligne du journal du serveur : liste blanche de champs (comme ligneDeJournalDevisBase), valeurs courtes. */
export function ligneDeJournalAchatsBase(entree) {
  const ligne = { severity: entree?.statut === 'erreur' ? 'ERROR' : 'INFO', message: 'achatsbase' };
  for (const c of CHAMPS_JOURNAL) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/**
 * Erreur de la base → ErreurPorte (statut, code, message écrit ICI). Jamais le texte de `pg`. `action` (facultatif) : une phrase propre à l'action
 * (DETAILS_PAR_ACTION), et le doublon d'un index unique (23505, sans `detail`) traduit par le code `doublon` de l'action (ex. nom d'article de référence déjà pris).
 */
export function traduireErreurAchats(e, action = null) {
  if (e instanceof ErreurPorte) {
    if (e.code === 'fonction_inconnue') return new ErreurPorte(503, 'pas_installe', MESSAGE_REFUS_BASE); // fonction absente du catalogue (base pas à jour ou droits)
    return new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE);
  }
  if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
  const code = typeof e?.code === 'string' ? e.code : '';
  const propres = action && Object.hasOwn(DETAILS_PAR_ACTION, action) ? DETAILS_PAR_ACTION[action] : {};
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (detail === 'acces_base_refuse') return new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE, 'acces_base_refuse');
    if (Object.hasOwn(propres, detail)) { const [statut, message] = propres[detail]; return new ErreurPorte(statut, detail, message); }
    if (Object.hasOwn(DETAILS_REFUS, detail)) { const [statut, message] = DETAILS_REFUS[detail]; return new ErreurPorte(statut, detail, message); }
    return new ErreurPorte(400, 'refus_base', MESSAGE_REFUS_BASE);
  }
  const doublon = action && Object.hasOwn(DEFINITIONS, action) ? DEFINITIONS[action].doublon : null;
  if (code === '23505' && doublon && Object.hasOwn(DETAILS_REFUS, doublon)) { const [statut, message] = DETAILS_REFUS[doublon]; return new ErreurPorte(statut, doublon, message); }
  if (code === '42501') return new ErreurPorte(403, 'acces_base', MESSAGE_ACCES_BASE);
  return new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI);
}

/**
 * Fabrique le service. Tout est injecté (testable avec un faux `pg`) :
 *  - lireConfiguration : async → configuration de la porte (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } (base/cloudsql.js) ;
 *  - estCompteAutorise(email) : async → vrai si l'e-mail (minuscules) est un compte autorisé de la maison (voies d'assistant ; absent = refus, fermé par défaut) ;
 *  - maintenant : horloge (ms) ; journal(evenement) : { action, statut, code, dureeMs } seulement.
 * Rend `{ executer(appelant, demande), actions }` ; `appelant` = { voie, email, avantEcriture } (email : vérifié par l'appelant ; avantEcriture : async, facultatif,
 * appelé APRÈS les contrôles de la demande et AVANT d'ouvrir la base : plafonds du jeton de l'assistant). `demande` = { action, ...clés de l'action }.
 * Succès : `{ ok: true }`. Refus : lève ErreurPorte (statut, code, message ; la porte la rend telle quelle, le MCP la traduit).
 */
export function creerServiceAchatsBase({ lireConfiguration, ouvrirConnexion, estCompteAutorise = null, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && Object.hasOwn(DEFINITIONS, d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action et demande : contrôlées AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_ACHATSBASE.includes(appelant?.voie)) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', MESSAGE_ACTION_INCONNUE));
    const def = DEFINITIONS[action];
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !Object.hasOwn(def.cles, k))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (Object.entries(def.cles).some(([k, sorte]) => !valeurPermise(sorte, d[k]))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    // Les gestes d'une personne (IBAN) : jamais par n8n (la base exige un e-mail dans confirme_par, revoque_par, declare_par).
    if (def.personne && appelant.voie === 'n8n') refuser(new ErreurPorte(403, 'personne_obligatoire', MESSAGE_PERSONNE));

    // 2. Qui : jamais lu dans la demande.
    let qui;
    if (appelant.voie === 'n8n') qui = UTILISATEUR_N8N;
    else {
      qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
      if (!qui || !qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    }
    // Voies d'assistant : compte autorisé de la maison exigé ICI aussi (fermé par défaut : sans estCompteAutorise, ou s'il lève, c'est non).
    if (estVoieAssistant(appelant.voie)) {
      let autorise = false;
      try { autorise = typeof estCompteAutorise === 'function' && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
      if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    }

    // 3. Plafonds de l'assistant (un refus de la demande ne consomme rien) ; une erreur du plafond remonte telle quelle.
    if (typeof appelant.avantEcriture === 'function') {
      try { await appelant.avantEcriture(); } catch (e) { noter('refus', 'limite'); throw e; }
    }

    let config;
    try { config = await lireConfiguration(); } catch (e) {
      refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE));
    }

    // 4. UNE transaction : la base applique sa règle et écrit qui (app.utilisateur, p_qui) et par où (app.par_ou).
    let rendu = null;
    try {
      rendu = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, false, async (cx, cat) => {
        const r = sqlRpc(def.fonction, { ...def.args(d), p_qui: qui }, cat);
        const res = await cx.interroger(r.sql, r.valeurs);
        return def.rend ? resultatRpc(r.forme, res?.rows ?? []) : null;
      });
    } catch (e) {
      refuser(traduireErreurAchats(e, action));
    }
    noter('ok');
    // `rend` (A18) : l'identifiant créé, sous le même nom que la réponse du webhook d'avant (ex. article_reference_id) ; seulement s'il a la forme d'un uuid.
    return def.rend && typeof rendu === 'string' && UUID.test(rendu) ? { ok: true, [def.rend]: rendu } : { ok: true };
  }

  return { executer, actions: ACTIONS_ACHATSBASE };
}
