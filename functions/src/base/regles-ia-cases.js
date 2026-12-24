// La VALIDATION des cases d'une facture (moteur de règles « étoile IA », PR R1, migration 104) : une porte par action, LE MÊME code pour l'écran (route /action de la porte, service
// d'écran à préfixe `regles_cases_`) et, plus tard, pour l'assistant : `validerCases` et `fiabilite` sont exportés et PRÊTS pour l'assistant, mais aucun outil de l'assistant ne les
// appelle encore (pas branché dans cette PR). n8n : jamais (refus avant la base).
// UNE vérité par case (relecture du 15/12/2026) : le chantier choisi s'écrit comme la réponse « Où » de toute la facture (affecter_facture, AF1) ; l'agence se choisit en acceptant
// la facture (refus « agence_par_acceptation » ici) ; validations_ia ne garde que « l'IA avait-elle raison ? » (et « Aucun BL »).
//  - `regles_cases_valider_case` { facture_id, case_code, valeur, valeur_affichee, proposition_attendue, pause_attendue } et `regles_cases_valider_cases` { facture_id, cases: [...] } :
//    la porte reçoit ce que l'écran MONTRAIT ; une seule différence avec la base = refus « a changé » (« Cette facture vient de changer : recharge la page. ») et rien n'est écrit
//    (fonction valider_cases_ia, une transaction, tout ou rien). Proposition gardée = ia_validee ; autre valeur = personne. Une case en pause n'est jamais avalée : sa raison
//    est comparée comme le reste.
//  - `regles_cases_fiabilite` { module, case_code, fournisseur_id } : « N suggestions validées sur les M dernières » (20 et 5) ; seules les suggestions jugées par une personne comptent.
// La règle métier est dans la base (valider_cases_ia), écrite une fois ; ce fichier contrôle la forme et la voie AVANT d'ouvrir la base.
// Sans les tables (migration 104 pas encore jouée) : rien ne plante, la validation est refusée (« pas encore installée ») et la fiabilité rend 0 sur 0.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (la base d'un espace n'y existe pas).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { DECLARATIONS } from './regles-ia.js';

export const PREFIXE_REGLES_CASES = 'regles_cases_';
export const ACTION_VALIDER_CASE = 'regles_cases_valider_case';
export const ACTION_VALIDER_CASES = 'regles_cases_valider_cases';
export const ACTION_FIABILITE = 'regles_cases_fiabilite';
export const ACTIONS_REGLES_CASES = Object.freeze([ACTION_VALIDER_CASE, ACTION_VALIDER_CASES, ACTION_FIABILITE]);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);

export const MESSAGES_CASES = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  demande_invalide: 'Demande invalide.',
  module_non_declare: 'Ce module n\'a pas de réglage de l\'IA.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas de valider une case.',
  a_change: 'Cette facture vient de changer : recharge la page.',
  facture_introuvable: 'Facture introuvable.',
  facture_deja_decidee: 'Cette facture est déjà décidée : rouvre-la pour changer ses cases.',
  facture_rejetee: 'Cette facture est rejetée : ses cases ne se changent plus.',
  facture_archivee: 'La facture est encore marquée archivée (ancien archivage) : la mise à jour de la base n\'est pas faite.',
  agence_par_acceptation: 'L\'agence se choisit sur la fiche de la facture.',
  // 145 (« d'abord les contrôles, ensuite les assignations ») : la même phrase que le refus d'affecter (achats-base.js, REFUS_AFFECTATION).
  // Vraie dans les deux cas du refus (un point des contrôles reste à vérifier, OU tout est vert et il manque seulement l'agence). Phrase définitive : à choisir avec le propriétaire.
  controles_d_abord: 'D’abord les contrôles : des points sont à vérifier dans l’étape « Contrôles ».', // PR B2 : la phrase unique (décision du 22/12, 10 h 07), sans le nombre (la base ne le dit pas)
  case_non_attendue: 'Cette case n\'est pas attendue pour cette facture.',
  valeur_invalide: 'Cette valeur n\'existe pas pour cette case.',
  chantier_ferme: 'Ce chantier est terminé, suspendu ou archivé.',
  non_installe: 'La validation des cases n\'est pas encore installée dans cette base.',
  echec: 'La validation n\'a pas pu être enregistrée. Réessaie.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_CASES[code]);

/** Le genre d'une voie : ecran, assistant ou n8n ; toute autre voie du serveur ne valide rien par ici. */
const GENRE_DE_VOIE = Object.freeze({ navigateur: 'ecran', assistant: 'assistant', assistant_claude: 'assistant', assistant_chatgpt: 'assistant', n8n: 'n8n' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLES_CASE = Object.freeze(['case_code', 'valeur', 'valeur_affichee', 'proposition_attendue', 'pause_attendue']);
const CLES = Object.freeze({
  [ACTION_VALIDER_CASE]: Object.freeze(['action', 'facture_id', ...CLES_CASE]),
  [ACTION_VALIDER_CASES]: Object.freeze(['action', 'facture_id', 'cases']),
  [ACTION_FIABILITE]: Object.freeze(['action', 'module', 'case_code', 'fournisseur_id']),
});
export const SQL_VALIDATION_INSTALLEE = "select to_regprocedure('public.valider_cases_ia(uuid, jsonb)') is not null as installe";
export const SQL_VALIDER = 'select public.valider_cases_ia($1::uuid, $2::jsonb) as r';
export const SQL_FIABILITE = 'select f.validees, f.jugees, g.validees as validees_5, g.jugees as jugees_5 '
  + 'from public.fiabilite_suggestions_ia($1, $2, $3::uuid, 20) f, public.fiabilite_suggestions_ia($1, $2, $3::uuid, 5) g';
/** Les refus de la base (detail) : [statut HTTP, code]. */
const REFUS_BASE = Object.freeze({
  a_change: [409, 'a_change'], facture_introuvable: [404, 'facture_introuvable'], facture_deja_decidee: [409, 'facture_deja_decidee'],
  case_non_attendue: [400, 'case_non_attendue'], valeur_invalide: [400, 'valeur_invalide'], chantier_ferme: [400, 'chantier_ferme'], demande_invalide: [400, 'demande_invalide'],
  validation_voie_refusee: [403, 'voie_refusee'], validation_personne_obligatoire: [403, 'voie_refusee'], proposition_voie_refusee: [403, 'voie_refusee'],
  facture_rejetee: [409, 'facture_rejetee'], agence_par_acceptation: [400, 'agence_par_acceptation'], facture_archivee: [409, 'facture_archivee'],
  controles_d_abord: [409, 'controles_d_abord'], // 145 : la règle d'ordre de la base (case « bl », et case « chantier » par affecter_facture)
  // Les refus de la porte d'AF1 (affecter_facture, 100), par laquelle passe le chantier :
  chantier_introuvable: [400, 'valeur_invalide'], chantier_termine: [400, 'chantier_ferme'], chantier_suspendu: [400, 'chantier_ferme'],
  chantier_archive: [400, 'chantier_ferme'], reponse_interdite: [400, 'valeur_invalide'], facture_refusee: [409, 'facture_rejetee'], voie_refusee: [403, 'voie_refusee'],
  personne_obligatoire: [403, 'voie_refusee'],
});
const valeurValide = (c) => typeof c === 'string' && c.length >= 1 && c.length <= 80 && c === c.trim() && !/[\u0000-\u001f\u007f]/.test(c);
/** Une valeur montrée par l'écran : un texte borné, ou null (rien). */
const montree = (v) => v === null || v === undefined || (typeof v === 'string' && v.length <= 300);

/**
 * Fabrique le service. `lireConfiguration`, `ouvrirConnexion` : comme la porte ; `journal({action, statut, code, dureeMs})` : jamais de donnée.
 * Rend `{ actions, prefixe, ecranSeulement: true, executer(appelant, demande), validerCases(appelant, args), fiabilite(appelant, args) }` ;
 * `appelant` = { voie, email (ou utilisateur), profil? }.
 */
export function creerServiceReglesCases({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {}, declarations = DECLARATIONS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const genre = (appelant) => (typeof appelant?.voie === 'string' && Object.hasOwn(GENRE_DE_VOIE, appelant.voie) ? GENRE_DE_VOIE[appelant.voie] : null);
  const qui = (appelant) => (typeof appelant?.email === 'string' ? appelant.email : typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : '').trim().toLowerCase();

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01' || e?.code === '42883') return refus(503, 'non_installe');
    if (e?.code === 'P0001' && typeof e.detail === 'string' && Object.hasOwn(REFUS_BASE, e.detail)) return refus(...REFUS_BASE[e.detail]);
    if (e?.code === '23514' || e?.code === '22P02') return refus(400, 'demande_invalide');
    if (e?.code === '42501') return refus(403, 'voie_refusee');
    return refus(500, 'echec');
  }

  /**
   * Valider une ou plusieurs cases : { facture_id, cases: [{ case_code, valeur, valeur_affichee, proposition_attendue, pause_attendue }] } (1 à 10 cases, une fois chacune).
   * Écran (une personne) et assistant (profil `ecriture` ou `complet`) ; n8n : jamais (refus avant la base). Tout ou rien. Rend { facture_id, validees, inchangees }.
   */
  async function validerCases(appelant, args = {}) {
    const g = genre(appelant);
    if (!g || g === 'n8n') throw refus(403, 'voie_refusee');
    if (g === 'assistant' && !PROFILS_ECRITURE.includes(appelant.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
    const casesPermises = declarations.achatsfactures?.cases ?? [];
    const cases = args?.cases;
    if (typeof args?.facture_id !== 'string' || !UUID.test(args.facture_id) || !Array.isArray(cases) || cases.length < 1 || cases.length > 10
      || new Set(cases.map((c) => c?.case_code)).size !== cases.length
      || cases.some((c) => !c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).some((k) => !CLES_CASE.includes(k))
        || !casesPermises.includes(c.case_code) || !valeurValide(c.valeur)
        || !montree(c.valeur_affichee) || !montree(c.proposition_attendue) || !montree(c.pause_attendue))) throw refus(400, 'demande_invalide');
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const propres = cases.map((c) => ({ case_code: c.case_code, valeur: c.valeur, valeur_affichee: c.valeur_affichee ?? null,
      proposition_attendue: c.proposition_attendue ?? null, pause_attendue: c.pause_attendue ?? null }));
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        if (!(await cx.interroger(SQL_VALIDATION_INSTALLEE)).rows[0]?.installe) throw refus(503, 'non_installe');
        const r = (await cx.interroger(SQL_VALIDER, [args.facture_id, JSON.stringify(propres)])).rows[0]?.r ?? {};
        return { facture_id: args.facture_id, validees: Number(r.validees ?? 0), inchangees: Number(r.inchangees ?? 0) };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** { module, case_code, fournisseur_id } → { validees, jugees, validees_5, jugees_5, installe } (0 sur 0 : aucune suggestion jugée). Écran et assistants (lecture seule). */
  async function fiabilite(appelant, args = {}) {
    const g = genre(appelant);
    if (!g || g === 'n8n') throw refus(403, 'voie_refusee');
    const d = typeof args?.module === 'string' && Object.hasOwn(declarations, args.module) ? declarations[args.module] : null;
    if (!d) throw refus(403, 'module_non_declare');
    if (!d.cases.includes(args.case_code) || typeof args.fournisseur_id !== 'string' || !UUID.test(args.fournisseur_id)) throw refus(400, 'demande_invalide');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui(appelant) }, true, async (cx) => {
        const base = { module: args.module, case_code: args.case_code, fournisseur_id: args.fournisseur_id };
        if (!(await cx.interroger(SQL_VALIDATION_INSTALLEE)).rows[0]?.installe) return { ...base, installe: false, validees: 0, jugees: 0, validees_5: 0, jugees_5: 0 };
        const l = (await cx.interroger(SQL_FIABILITE, [args.module, args.case_code, args.fournisseur_id])).rows[0] ?? {};
        return { ...base, installe: true, validees: Number(l.validees ?? 0), jugees: Number(l.jugees ?? 0), validees_5: Number(l.validees_5 ?? 0), jugees_5: Number(l.jugees_5 ?? 0) };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** Route /action de la porte (écran seulement : la porte refuse les autres voies avant d'appeler ce service). */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'regles_cases', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!Object.hasOwn(CLES, d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      let r;
      if (d.action === ACTION_FIABILITE) r = await fiabilite(appelant, d);
      else if (d.action === ACTION_VALIDER_CASES) r = await validerCases(appelant, d);
      else r = await validerCases(appelant, { facture_id: d.facture_id, cases: [Object.fromEntries(CLES_CASE.filter((k) => Object.hasOwn(d, k)).map((k) => [k, d[k]]))] });
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_REGLES_CASES, prefixe: PREFIXE_REGLES_CASES, ecranSeulement: true, executer, validerCases, fiabilite };
}
