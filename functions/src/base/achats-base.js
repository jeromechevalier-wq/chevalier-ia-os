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
//  2. actions : liste fermée (ACTIONS_ACHATSBASE) ; ajouter une action = UNE ligne de DEFINITIONS + ses tests (A15, A17, A18 s'y ajouteront) ;
//  3. demande : clés permises seulement, identifiant uuid contrôlé AVANT d'ouvrir la base ;
//  4. la RÈGLE reste dans la base (fonctions SQL de 005 : facture « à valider », déjà archivée, pas archivée, introuvable) : ce fichier n'en recopie aucune ;
//     le SQL est fabriqué par porte-requetes.js (sqlRpc : nom contrôlé par le catalogue, valeurs en paramètres) ;
//  5. erreurs traduites par le code `detail` de la base (carte fermée DETAILS_REFUS), jamais le texte de `pg` ;
//  6. journal : action, statut, code, durée ; jamais d'e-mail, d'identifiant, de valeur ni de message de `pg`.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge). Absent chez les clients (pas de Cloud SQL), comme basePorte.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_N8N } from './porte-base.js';
import { ErreurPorte, sqlRpc } from './porte-requetes.js';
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

/** Voies acceptées (le rôle Postgres de chacune est dans ROLES de porte-base.js). */
export const VOIES_ACHATSBASE = Object.freeze(['navigateur', 'n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
export const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
export const estVoieAssistant = (voie) => VOIES_ASSISTANT.includes(voie);

/**
 * Une ligne par action : la fonction SQL appelée (005) et les clés permises dans la demande (en plus de `action`).
 * La personne (p_qui) est AJOUTÉE ici par le service, jamais lue dans la demande ; p_qui_id reste vide (null par défaut dans la base).
 */
const DEFINITIONS = Object.freeze({
  archiver_facture: Object.freeze({ fonction: 'archiver_facture', cles: Object.freeze(['facture_id']) }),
  desarchiver_facture: Object.freeze({ fonction: 'desarchiver_facture', cles: Object.freeze(['facture_id']) }),
});
export const ACTIONS_ACHATSBASE = Object.freeze(Object.keys(DEFINITIONS));

/** Refus de la base (P0001, champ `detail`) → [statut HTTP, message]. Carte FERMÉE : un autre détail donne MESSAGE_REFUS_BASE. */
export const DETAILS_REFUS = Object.freeze({
  archivage_facture_non_decidee: [409, MESSAGE_A_VALIDER],
  archivage_deja_fait: [409, MESSAGE_DEJA_ARCHIVEE],
  facture_non_archivee: [409, MESSAGE_PAS_ARCHIVEE],
  facture_introuvable: [404, MESSAGE_INTROUVABLE], // une facture d'un autre espace est invisible (sécurité par ligne) : introuvable aussi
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

/** Erreur de la base → ErreurPorte (statut, code, message écrit ICI). Jamais le texte de `pg`. */
export function traduireErreurAchats(e) {
  if (e instanceof ErreurPorte) {
    if (e.code === 'fonction_inconnue') return new ErreurPorte(503, 'pas_installe', MESSAGE_REFUS_BASE); // fonction absente du catalogue (base pas à jour ou droits)
    return new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE);
  }
  if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (detail === 'acces_base_refuse') return new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE, 'acces_base_refuse');
    if (Object.hasOwn(DETAILS_REFUS, detail)) { const [statut, message] = DETAILS_REFUS[detail]; return new ErreurPorte(statut, detail, message); }
    return new ErreurPorte(400, 'refus_base', MESSAGE_REFUS_BASE);
  }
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
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !def.cles.includes(k))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (typeof d.facture_id !== 'string' || !UUID.test(d.facture_id)) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));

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
    try {
      await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, false, async (cx, cat) => {
        const r = sqlRpc(def.fonction, { p_facture_id: d.facture_id, p_qui: qui }, cat);
        await cx.interroger(r.sql, r.valeurs);
      });
    } catch (e) {
      refuser(traduireErreurAchats(e));
    }
    noter('ok');
    return { ok: true };
  }

  return { executer, actions: ACTIONS_ACHATSBASE };
}
