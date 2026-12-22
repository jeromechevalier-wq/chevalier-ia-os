// Le RÉGLAGE DE L'IA (moteur de règles « étoile IA », PR R0, migration 088) : les deux portes `regles_lire` et `regles_regler`, communes à l'écran, à l'assistant (serveur MCP) et à n8n.
// Un réglage = pour un fournisseur et une case (agence, chantier, BL) : `auto` (l'IA valide seule), `manuel` (une personne valide ce que l'IA propose) ou `sans_ia`. Sans ligne : `manuel`.
// La règle métier est ICI, écrite une fois ; la base ne fait que ranger (table reglages_ia, ajout seul) et ajoute ses propres cadenas (déclencheur : écran ou assistant seulement, jamais `auto`
// par un assistant). Ce fichier n'écrit rien d'autre : aucune validation automatique en R0.
//
// Droits (décisions de Jérôme du 13/12/2026, définitives) :
//  - LIRE : l'écran, les assistants (tous profils) et n8n. n8n n'a AUCUN droit sur la table : sa lecture passe par la voie du serveur `robot_regles` (rôle `porte`, lecture seule) ;
//  - ÉCRIRE : l'écran (une personne) ; passer en `auto` : l'écran SEULEMENT, par une personne, jamais par un assistant ; un assistant (profil `ecriture` ou `complet`) peut seulement BAISSER
//    (auto → manuel → sans_ia) et seulement si le module déclare cette voie ; n8n : JAMAIS (refus ici, avant d'ouvrir la base) ;
//  - chaque module DÉCLARE ses voies dans DECLARATIONS ; un module non déclaré (le Courrier, écran seulement et non branché) est refusé, en lecture comme en écriture.
// Lecture seule d'une PERSONNE (repli V1, « Décision prise seul ») : la liste des comptes de la maison (comptes_autorises) est une liste d'adresses SANS rôle ; les rôles éditeur / lecteur ne vivent
// que dans le navigateur. Le serveur ne peut donc pas savoir qu'une personne est en lecture seule : seul le profil `lecture` d'un assistant est refusé ici. L'écran (R2) grise l'étoile pour elle.
// Sans la table installée (migration 088 pas encore jouée) : rien ne plante, `regles_lire` répond « non installé » et `regles_regler` refuse.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (la base d'un espace n'y existe pas).
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_REGLES } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';

export const ACTION_LIRE = 'regles_lire';
export const ACTION_REGLER = 'regles_regler';
/**
 * A10 (22/12/2026) : l'EXPORT des trois tables du moteur (reglages_ia, propositions_ia, validations_ia) pour la « Sauvegarde complète des achats » (règle : chaque module exporte
 * ses données). ÉCRAN SEULEMENT (une personne de la maison) : un assistant et n8n sont refusés avant la base. Lecture seule (transaction en lecture), au plus PLAFOND_EXPORT lignes
 * par table (au-delà : `tronque`, l'écran le dit). Les tables propositions_ia et validations_ia restent fermées à la lecture directe du navigateur : seule cette porte les rend.
 * Une table absente (migration 088 ou 104 pas jouée) : liste vide, `installe` faux si aucune des trois n'existe.
 */
export const ACTION_EXPORTER = 'regles_exporter';
export const PLAFOND_EXPORT = 20000;
export const MODES = Object.freeze(['auto', 'manuel', 'sans_ia']);
export const MODE_PAR_DEFAUT = 'manuel';
/** Le rang d'un mode : auto (2) > manuel (1) > sans_ia (0). « Baisser » = prendre un rang plus petit. */
const RANG = Object.freeze({ auto: 2, manuel: 1, sans_ia: 0 });
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);

/**
 * Les modules qui branchent le moteur, et ce que chacun permet. `voies` : écran = 'tout' (une personne peut régler dans tous les sens, `auto` compris) ;
 * assistant = 'baisser' (jamais vers `auto`, seulement vers un rang plus bas) ou 'jamais' ; n8n = toujours 'jamais' (verrouillé par un test : jamais autre chose).
 * Le moteur ne contourne JAMAIS un refus propre à un module : un module qui n'est pas ici (le Courrier) est refusé.
 */
export const DECLARATIONS = Object.freeze({
  achatsfactures: Object.freeze({
    cases: Object.freeze(['agence', 'chantier', 'bl']),
    cibles: Object.freeze(['fournisseur']),
    voies: Object.freeze({ ecran: 'tout', assistant: 'baisser', n8n: 'jamais' }),
  }),
});

export const MESSAGES = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  module_non_declare: 'Ce module n\'a pas de réglage de l\'IA.',
  demande_invalide: 'Demande invalide.',
  cible_inconnue: 'Cette cible n\'existe pas.',
  a_change: 'Le réglage a changé entre-temps : recharge avant de le modifier.',
  auto_ecran_seulement: 'Passer en automatique se fait à l\'écran, par une personne.',
  assistant_baisse_seulement: 'Un assistant peut seulement baisser un réglage (automatique, puis à valider, puis sans IA), et seulement si le module le permet.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas de changer un réglage.',
  non_installe: 'Les réglages de l\'IA ne sont pas encore installés dans cette base.',
  echec: 'Le réglage n\'a pas pu être enregistré. Réessaie.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
});
const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);

/** Le genre d'une voie : ecran, assistant ou n8n ; toute autre voie du serveur (robots, routine) ne règle ni ne lit par ici. */
const GENRE_DE_VOIE = Object.freeze({ navigateur: 'ecran', assistant: 'assistant', assistant_claude: 'assistant', assistant_chatgpt: 'assistant', n8n: 'n8n' });
const SQL_INSTALLE = 'select to_regclass(\'public.reglages_ia\') is not null as installe';
const SQL_COURANTS = 'select distinct on (r.case_code, r.cible_cle) r.case_code, r.cible_cle, r.mode, r.cree_par, r.par_ou, r.cree_le from public.reglages_ia r '
  + 'where r.module = $1 and r.cible_type = $2 order by r.case_code, r.cible_cle, r.ordre desc limit 5000';
const SQL_COURANTS_CLE = 'select distinct on (r.case_code) r.case_code, r.cible_cle, r.mode, r.cree_par, r.par_ou, r.cree_le from public.reglages_ia r '
  + 'where r.module = $1 and r.cible_type = $2 and r.cible_cle = $3 order by r.case_code, r.ordre desc';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_COURANT = 'select r.mode from public.reglages_ia r where r.module = $1 and r.case_code = $2 and r.cible_type = $3 and r.cible_cle = $4 order by r.ordre desc limit 1';
const SQL_FOURNISSEUR = 'select 1 as existe from public.fournisseurs f where f.id::text = $1 limit 1';
const SQL_AJOUT = 'insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ($1, $2, $3, $4, $5)';
const CIBLES_EXISTE = Object.freeze({ fournisseur: SQL_FOURNISSEUR });
const SQL_TABLES_EXPORT = 'select to_regclass(\'public.reglages_ia\') is not null as reglages, to_regclass(\'public.propositions_ia\') is not null as propositions, '
  + 'to_regclass(\'public.validations_ia\') is not null as validations';
/** Les colonnes exportées (jamais `select *` : une colonne ajoutée plus tard ne sort pas sans être relue). */
export const SQL_EXPORT = Object.freeze({
  reglages: `select r.ordre, r.module, r.case_code, r.cible_type, r.cible_cle, r.mode, r.cree_par, r.par_ou, r.cree_le from public.reglages_ia r order by r.ordre limit ${PLAFOND_EXPORT + 1}`,
  propositions: 'select p.id, p.ordre, p.module, p.case_code, p.objet_type, p.objet_cle, p.valeur_proposee, p.mode_lu, p.declencheur, p.pause_raison, p.cree_par, p.par_ou, p.cree_le '
    + `from public.propositions_ia p order by p.ordre limit ${PLAFOND_EXPORT + 1}`,
  validations: 'select v.ordre, v.proposition_id, v.valeur_retenue, v.origine, v.juste, v.valide_par, v.valide_le, v.par_ou '
    + `from public.validations_ia v order by v.ordre limit ${PLAFOND_EXPORT + 1}`,
});

const dateIso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const cleValide = (c) => typeof c === 'string' && c.length >= 1 && c.length <= 80 && c === c.trim() && !/[\u0000-\u001f\u007f]/.test(c);

/** Un module déclaré (sinon refus). */
function declaration(module, declarations = DECLARATIONS) {
  const d = typeof module === 'string' && Object.hasOwn(declarations, module) ? declarations[module] : null;
  if (!d) throw refus(403, 'module_non_declare');
  return d;
}
const lignePropre = (module, cibleType, cibleCle, caseCode, l, sansAuteur = false) => ({
  module, cible_type: cibleType, cible_cle: cibleCle, case_code: caseCode, mode: l ? l.mode : MODE_PAR_DEFAUT, par_defaut: !l,
  ...(l ? { ...(sansAuteur ? {} : { cree_par: l.cree_par }), par_ou: l.par_ou, cree_le: dateIso(l.cree_le) } : {}),
});

/**
 * Fabrique le service. `lireConfiguration`, `ouvrirConnexion` : comme la porte ; `journal({action, statut, code})` : jamais de donnée (ni e-mail, ni clé).
 * Rend `{ actions, executer(appelant, demande), lire(appelant, args), regler(appelant, args) }` ; `appelant` = { voie, utilisateur (ou email), profil? }.
 */
export function creerServiceRegles({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {}, declarations = DECLARATIONS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  const genre = (appelant) => (typeof appelant?.voie === 'string' && Object.hasOwn(GENRE_DE_VOIE, appelant.voie) ? GENRE_DE_VOIE[appelant.voie] : null);
  const qui = (appelant) => (typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  /** Les erreurs de la base, en refus lisibles (jamais le texte de `pg`). */
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01') return refus(503, 'non_installe');
    if (e?.code === 'P0001') {
      const d = typeof e.detail === 'string' ? e.detail : '';
      if (d === 'reglage_auto_ecran_seulement') return refus(403, 'auto_ecran_seulement');
      if (d === 'reglage_voie_refusee' || d === 'reglage_personne_obligatoire') return refus(403, 'voie_refusee');
    }
    if (e?.code === '23514') return refus(400, 'demande_invalide');
    return refus(500, 'echec');
  }

  /** `regles_lire` : { module, cible_type, cible_cle? }. Avec une clé : les cases du module, chacune avec son réglage courant (manuel si aucune ligne). Sans clé : les réglages écrits. */
  async function lire(appelant, args = {}) {
    const g = genre(appelant);
    if (!g) throw refus(403, 'voie_refusee');
    const d = declaration(args.module, declarations);
    if (typeof args.cible_type !== 'string' || !d.cibles.includes(args.cible_type)) throw refus(400, 'demande_invalide');
    const avecCle = args.cible_cle !== undefined && args.cible_cle !== null;
    if (avecCle && !cleValide(args.cible_cle)) throw refus(400, 'demande_invalide');
    const config = await configuration();
    // n8n n'a aucun droit sur la table : sa lecture passe par la voie du serveur `robot_regles` (rôle porte, transaction en lecture seule, la base lui refuse toute écriture de réglage).
    const sous = g === 'n8n' ? { voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES } : { voie: appelant.voie, utilisateur: qui(appelant) };
    try {
      return await acces.dansTransaction(config, sous, true, async (cx) => {
        const base = { module: args.module, cible_type: args.cible_type, defaut: MODE_PAR_DEFAUT };
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) return { ...base, installe: false, reglages: [], message: MESSAGES.non_installe };
        if (avecCle) {
          if ((await cx.interroger(CIBLES_EXISTE[args.cible_type], [args.cible_cle])).rows.length === 0) throw refus(404, 'cible_inconnue');
          const lignes = new Map((await cx.interroger(SQL_COURANTS_CLE, [args.module, args.cible_type, args.cible_cle])).rows.map((l) => [l.case_code, l]));
          return { ...base, installe: true, cible_cle: args.cible_cle, reglages: d.cases.map((c) => lignePropre(args.module, args.cible_type, args.cible_cle, c, lignes.get(c), g === 'n8n')) };
        }
        const r = (await cx.interroger(SQL_COURANTS, [args.module, args.cible_type])).rows;
        return { ...base, installe: true, reglages: r.map((l) => lignePropre(args.module, args.cible_type, l.cible_cle, l.case_code, l, g === 'n8n')), ...(r.length ? {} : { message: 'Aucun réglage écrit : tout est à valider par une personne.' }) };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** `regles_regler` : { module, cible_type, cible_cle, case_code, mode, mode_attendu }. Tous les refus qui ne demandent pas la base sont prononcés AVANT de l'ouvrir. */
  async function regler(appelant, args = {}) {
    const g = genre(appelant);
    if (!g) throw refus(403, 'voie_refusee');
    if (g === 'n8n') throw refus(403, 'voie_refusee');            // n8n n'écrit jamais : refus avant la base
    const d = declaration(args.module, declarations);
    if (typeof args.cible_type !== 'string' || !d.cibles.includes(args.cible_type) || !cleValide(args.cible_cle) || !d.cases.includes(args.case_code)
      || !MODES.includes(args.mode) || !MODES.includes(args.mode_attendu)) throw refus(400, 'demande_invalide');
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    if (g === 'assistant') {
      if (d.voies.assistant !== 'baisser') throw refus(403, 'assistant_baisse_seulement');
      if (!PROFILS_ECRITURE.includes(appelant.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé (jamais d'écriture par défaut)
      if (args.mode === 'auto') throw refus(403, 'auto_ecran_seulement');                        // jamais vers « automatique », quel que soit le profil, même chez un client
      if (!(RANG[args.mode] < RANG[args.mode_attendu])) throw refus(403, 'assistant_baisse_seulement');
    } else if (d.voies.ecran !== 'tout') {
      throw refus(403, 'voie_refusee');
    }
    const config = await configuration();
    const cle = `reglages_ia|${config.espace}|${args.module}|${args.case_code}|${args.cible_type}|${args.cible_cle}`;
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
        // Deux personnes au même instant : le verrou fait attendre la seconde, qui voit alors le réglage de la première (et « a changé »).
        await cx.interroger(SQL_VERROU, [cle]);
        if ((await cx.interroger(CIBLES_EXISTE[args.cible_type], [args.cible_cle])).rows.length === 0) throw refus(404, 'cible_inconnue');
        const actuel = (await cx.interroger(SQL_COURANT, [args.module, args.case_code, args.cible_type, args.cible_cle])).rows[0]?.mode ?? MODE_PAR_DEFAUT;
        if (actuel !== args.mode_attendu) throw refus(409, 'a_change');
        if (g === 'assistant' && !(RANG[args.mode] < RANG[actuel])) throw refus(403, 'assistant_baisse_seulement');
        if (args.mode === actuel) return { module: args.module, cible_type: args.cible_type, cible_cle: args.cible_cle, case_code: args.case_code, mode: actuel, inchange: true };
        await cx.interroger(SQL_AJOUT, [args.module, args.case_code, args.cible_type, args.cible_cle, args.mode]);
        return { module: args.module, cible_type: args.cible_type, cible_cle: args.cible_cle, case_code: args.case_code, mode: args.mode, ancien_mode: actuel };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** `regles_exporter` : {} → { installe, reglages, propositions, validations, tronque }. Écran seulement ; lecture seule. */
  async function exporter(appelant) {
    if (genre(appelant) !== 'ecran') throw refus(403, 'voie_refusee');
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, true, async (cx) => {
        const presentes = (await cx.interroger(SQL_TABLES_EXPORT)).rows[0] ?? {};
        const r = { installe: Boolean(presentes.reglages || presentes.propositions || presentes.validations), tronque: false };
        for (const t of ['reglages', 'propositions', 'validations']) {
          const lignes = presentes[t] ? (await cx.interroger(SQL_EXPORT[t])).rows : [];
          if (lignes.length > PLAFOND_EXPORT) { r.tronque = true; lignes.length = PLAFOND_EXPORT; }
          r[t] = lignes.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
        }
        return r;
      });
    } catch (e) { throw enRefus(e); }
  }

  const CLES = Object.freeze({
    [ACTION_EXPORTER]: Object.freeze(['action']),
    [ACTION_LIRE]: Object.freeze(['action', 'module', 'cible_type', 'cible_cle']),
    [ACTION_REGLER]: Object.freeze(['action', 'module', 'cible_type', 'cible_cle', 'case_code', 'mode', 'mode_attendu']),
  });

  /** Route /action de la porte : { action, module, cible_type, … }. La porte a déjà reconnu l'appelant (écran : jeton vérifié et compte autorisé ; n8n : sa clé). */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' ? demande : {};
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'regles', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!Object.hasOwn(CLES, d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      const r = d.action === ACTION_LIRE ? await lire(appelant, d) : d.action === ACTION_EXPORTER ? await exporter(appelant) : await regler(appelant, d);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e : enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: Object.freeze([ACTION_LIRE, ACTION_REGLER, ACTION_EXPORTER]), executer, lire, regler, exporter };
}

export { PROFILS_LECTURE, PROFILS_ECRITURE };
