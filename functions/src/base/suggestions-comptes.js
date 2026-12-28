// LA PASSE QUI PROPOSE LES COMPTES, par le serveur (migration 232). UNE porte, `suggestions_comptes`, sept étapes : `compter` (gratuit, rien n'est écrit ni demandé), `etat` (le bilan
// d'une passe), `lancer` (une passe naît À L'ESSAI : rien n'est montré), `continuer` (la vague suivante), `arreter`, `mettre_en_service` (les réponses deviennent des propositions),
// `retirer` (plus rien n'est lu ; rien n'est effacé). Rien n'est jamais validé ici : valider reste la coche d'une personne à l'écran.
// LES DROITS (différents de `suggestions_articles`) :
//  - PAS D'ÉCRAN : la voie du navigateur est refusée pour TOUTES les étapes ; n8n, les robots et la routine aussi, avant la base. Seul un assistant nommé (serveur MCP) passe.
//  - `compter` et `etat` : lecture, tous les profils. L'ÉCHANTILLON à relire de `etat` (des désignations) : le propriétaire seulement.
//  - `lancer`, `continuer`, `arreter`, `mettre_en_service`, `retirer` : LE PROPRIÉTAIRE, PAR SON IDENTITÉ, contrôlée ICI à chaque appel (jamais seulement dans l'outil MCP), AVANT tout
//    autre contrôle ; puis un profil d'écriture. Le profil `complet` d'un autre compte ne suffit pas. `lancer`, `mettre_en_service` et `retirer` demandent en plus le mot OUI.
// LA MÉCANIQUE (patron de `suggestions_articles`) : une passe est tenue par un BAIL de 150 s, renouvelé à chaque tour ; une vague dure 25 s au plus et fait PLUSIEURS TOURS de 10 demandes
// en parallèle ; AUCUNE connexion à la base n'est tenue pendant un appel au service d'IA (transactions courtes : réserver, ranger) ; liste fermée de clés.
// UNE DÉSIGNATION PAR DEMANDE (suggestions-comptes-client.js). Une même désignation n'est demandée qu'une fois par passe (la base : suggestions_comptes_a_demander).
// L'ARGENT : plafond par passe (2 € par défaut, bornes 0,10 à 50 €) ; chaque demande est RÉSERVÉE avant l'appel (la plus chère déjà répondue, sinon 0,001 €) ; un appel parti compte
// toujours ; plafond atteint : la passe s'arrête. Le coût réel vient de la réponse du service (dollars), converti par conversion.js. Il est gardé dans la passe et ses réponses
// (pas de ligne dans le journal des coûts des lectures : une ligne par désignation le noierait).
// La clé (secret d'IA des achats de l'espace) est lue À L'EXÉCUTION, jamais gardée ni journalisée. AUCUNE DÉSIGNATION dans un journal ni dans un message d'erreur.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (« absent chez les clients »).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { dollarsEnEuros } from './lecture-factures/conversion.js';
import { nomSecretLecture } from './lecture-courrier.js';
import { PLAFOND_PASSE_EUR, PLAFOND_MIN_EUR, PLAFOND_MAX_EUR } from './suggestions-articles.js';
import { creerClientComptes, estRefusDeConfiguration, MODELE_COMPTES, DELAI_APPEL_MS, DESIGNATION_MAX } from './suggestions-comptes-client.js';

export const ACTION_SUGGESTIONS_COMPTES = 'suggestions_comptes';
export const ETAPES_LECTURE = Object.freeze(['compter', 'etat']);
export const ETAPES_ECRITURE = Object.freeze(['lancer', 'continuer', 'arreter', 'mettre_en_service', 'retirer']);
export const ETAPES_AVEC_OUI = Object.freeze(['lancer', 'mettre_en_service', 'retirer']);
export const ETAPES = Object.freeze([...ETAPES_LECTURE, ...ETAPES_ECRITURE]);
export const VOIES_PERMISES = Object.freeze(['assistant_claude', 'assistant_chatgpt']);
/** Le modèle d'un dépôt fait par l'assistant lui-même (suggestions-comptes-depot.js) : jamais continué par le modèle payant. */
export const MODELE_ASSISTANT = 'claude-code-assistant';
export const BAIL_S = 150;
export const VAGUE_MS = 25_000;
export const TOUR_FIN_ATTENDUE_S = 30;
export const DEMANDES_PAR_TOUR = 10;
export const DEMANDES_PAR_VAGUE = 200;
export const RESERVE_MIN_EUR = 0.001;
export const ECHANTILLON_MAX = 50;
/** Coût prévu INDICATIF d'une désignation, en euros : constante de l'essai du 23/12/2026 (il dépend de la longueur de la liste des comptes : à remesurer si elle change). */
export const COUT_INDICATIF_PAR_DESIGNATION_EUR = 0.000051;
export const COUT_INDICATIF_DATE = '2026-12-23';

export const MESSAGES = Object.freeze({
  voie_refusee: 'Accès refusé.',
  reserve_jerome: 'Réservé au compte du propriétaire de la maison.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas cette étape.',
  demande_invalide: 'Demande invalide.',
  confirmation_obligatoire: 'Il faut le mot OUI, écrit par la personne dans la discussion.',
  non_installe: 'Les suggestions de comptes ne sont pas encore installées dans cette base.',
  ia_non_reglee: 'L\'IA n\'est pas encore réglée pour cet espace : la clé manque.',
  cle_illisible: 'Le lancement n\'est pas encore réglé sur ce serveur.',
  aucun_compte_proposable: 'Aucun compte n\'a de phrase d\'aide : rien ne peut être proposé.',
  passe_en_cours: 'Une passe ou un tour est déjà en cours : attends sa fin.',
  passe_finie: 'Cette passe est terminée : lance-en une nouvelle.',
  passe_inconnue: 'Cette passe n\'existe pas.',
  passe_retiree: 'Une passe retirée ne revient pas : lance-en une nouvelle.',
  passe_de_l_assistant: 'Ce dépôt a été fait par l\'assistant : il ne se continue pas avec le modèle payant.',
  plafond_invalide: 'Le plafond de la passe doit être d\'au moins un centime.',
  trop_de_passes: 'Dix passes ont déjà été lancées aujourd\'hui : reprends demain.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  echec: 'La demande n\'a pas pu être faite. Réessaie.',
});
const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLES = Object.freeze(['action', 'etape', 'passe_id', 'echantillon', 'confirmation']);
const REFUS_DE_LA_BASE = Object.freeze({
  passe_en_cours: 409, passe_finie: 409, passe_inconnue: 404, passe_retiree: 409, trop_de_passes: 409, aucun_compte_proposable: 409, plafond_invalide: 400, voie_refusee: 403, personne_obligatoire: 403,
});

const SQL_INSTALLE = 'select to_regclass(\'public.suggestions_comptes_passes\') is not null and to_regprocedure(\'public.suggestions_comptes_compter()\') is not null as installe';
const SQL_COMPTER = 'select public.suggestions_comptes_compter() as r';
const SQL_ETAT = 'select public.suggestions_comptes_etat($1::uuid) as r';
const SQL_ECHANTILLON = 'select designation, numero, surete::float8 as surete from public.suggestions_comptes_echantillon($1::uuid, $2::int)';
const SQL_PROPOSABLES = 'select numero, aide_ia from public.suggestions_comptes_proposables()';
const SQL_LANCER = 'select public.suggestions_comptes_lancer($1, $2::numeric, $3::int, $4) as id';
const SQL_A_DEMANDER = 'select cle_d, designation from public.suggestions_comptes_a_demander($1::uuid, $2::int)';
const SQL_RESERVER = 'select public.suggestions_comptes_reserver($1::uuid, $2::int, $3::numeric, $4::int, $5::int, $6) as r';
const SQL_RANGER = 'select public.suggestions_comptes_ranger($1::uuid, $2::jsonb, $3::numeric, $4::numeric, $5) as r';
const SQL_CONCLURE = 'select public.suggestions_comptes_conclure($1::uuid, $2) as n';
const SQL_FINIR = 'select public.suggestions_comptes_finir($1::uuid, $2, $3) as r';
const SQL_METTRE_EN_SERVICE = 'select public.suggestions_comptes_mettre_en_service($1::uuid, $2) as r';
const SQL_RETIRER = 'select public.suggestions_comptes_retirer($1::uuid, $2) as r';

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration, ouvrirConnexion : comme la porte ; lireSecret(nom) : la clé du service d'IA, lue à l'exécution ;
 *  - comptesProprietaire : la liste (ou une fonction asynchrone qui la rend) des comptes du propriétaire ; vide ou illisible = personne ;
 *  - creerClient({ cle }) : le client (les tests injectent un faux : JAMAIS le vrai service) ; modele ;
 *  - lirePlafond() : async → plafond d'une passe en euros, ou null ; borné ici entre 0,10 et 50 €, 2 € si absent ou invalide ;
 *  - journal({ action, etape, statut, code, dureeMs }) : jamais de donnée.
 * Rend `{ actions, executer(appelant, demande) }` ; `appelant` = { voie, email, profil, avantEcriture? }.
 */
export function creerServiceSuggestionsComptes({
  lireConfiguration, ouvrirConnexion, lireSecret, comptesProprietaire = [], creerClient = ({ cle }) => creerClientComptes({ cle }), modele = MODELE_COMPTES, lirePlafond = null,
  maintenant = Date.now, journal = () => {}, vagueMs = VAGUE_MS, delaiAppelMs = DELAI_APPEL_MS,
}) {
  if (typeof lireSecret !== 'function') throw new TypeError('creerServiceSuggestionsComptes : lireSecret est obligatoire');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const qui = (appelant) => (typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();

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
    if (e?.code === '42P01' || e?.code === '42883' || e?.code === '42501' || e?.code === '42703') return refus(409, 'non_installe');
    if (e?.code === 'P0001' && Object.hasOwn(REFUS_DE_LA_BASE, e.detail)) {
      const code = e.detail === 'personne_obligatoire' ? 'voie_refusee' : e.detail;
      return refus(REFUS_DE_LA_BASE[e.detail], code);
    }
    if (e?.code === '23505') return refus(409, 'passe_en_cours');
    return refus(500, 'echec');
  }
  /** Le propriétaire, par son identité. Liste illisible = personne : refus. */
  async function exigerProprietaire(appelant) {
    const email = qui(appelant);
    if (!email.includes('@')) throw refus(403, 'reserve_jerome');
    let ok = false;
    try { ok = await emailDans(comptesProprietaire, email, 'normalisee'); } catch { ok = false; }
    if (ok !== true) throw refus(403, 'reserve_jerome');
    return email;
  }
  async function cleIA(config) {
    let cle;
    try { cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); } catch { throw refus(409, 'cle_illisible'); }
    if (!cle) throw refus(409, 'ia_non_reglee');
    return cle;
  }
  async function plafondDeLaPasse() {
    try {
      const v = typeof lirePlafond === 'function' ? Number(await lirePlafond()) : NaN;
      return Number.isFinite(v) && v >= PLAFOND_MIN_EUR && v <= PLAFOND_MAX_EUR ? v : PLAFOND_PASSE_EUR;
    } catch { return PLAFOND_PASSE_EUR; }
  }
  const transaction = (config, appelant, email, lectureSeule, travail) => acces.dansTransaction(config, { voie: appelant.voie, utilisateur: email }, lectureSeule, async (cx) => {
    if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(409, 'non_installe');
    return travail(cx);
  });
  const lireEtat = async (cx, passeId) => (await cx.interroger(SQL_ETAT, [passeId ?? null])).rows[0]?.r ?? {};

  // ————— Lectures —————
  async function compter(appelant, email) {
    const config = await configuration();
    const r = await transaction(config, appelant, email, true, async (cx) => (await cx.interroger(SQL_COMPTER)).rows[0]?.r ?? {});
    const designations = Number(r.designations ?? 0);
    return {
      totaux: r,
      cout_prevu_indicatif_eur: Math.round(designations * COUT_INDICATIF_PAR_DESIGNATION_EUR * 10_000) / 10_000,
      cout_prevu_base: { par_designation_eur: COUT_INDICATIF_PAR_DESIGNATION_EUR, mesure_le: COUT_INDICATIF_DATE, note: 'Indicatif : il dépend de la longueur de la liste des comptes.' },
      plafond_eur: await plafondDeLaPasse(),
    };
  }
  async function etat(appelant, email, passeId, avecEchantillon) {
    const config = await configuration();
    return transaction(config, appelant, email, true, async (cx) => {
      const r = await lireEtat(cx, passeId);
      if (passeId && !r.passe) throw refus(404, 'passe_inconnue');
      if (!avecEchantillon || !r.passe) return r;
      const lignes = (await cx.interroger(SQL_ECHANTILLON, [r.passe.id, ECHANTILLON_MAX])).rows.slice(0, ECHANTILLON_MAX);
      return { ...r, echantillon: lignes.map((l) => ({ designation: String(l.designation ?? '').slice(0, DESIGNATION_MAX), compte: l.numero, surete: Number(l.surete) })) };
    });
  }

  // ————— La vague : plusieurs tours de 10 demandes, aucune connexion tenue pendant un appel —————
  async function jouerVague(config, appelant, email, passeId, cle) {
    const debut = maintenant();
    const client = creerClient({ cle });
    const prepare = await transaction(config, appelant, email, true, async (cx) => ({
      comptes: (await cx.interroger(SQL_PROPOSABLES)).rows.map((c) => ({ numero: c.numero, aide_ia: c.aide_ia })),
      file: (await cx.interroger(SQL_A_DEMANDER, [passeId, DEMANDES_PAR_VAGUE])).rows,
    }));
    const bilan = { demandes: 0, rangees: 0, echecs: 0, inattendues: 0, tours: 0 };
    let arret = null;
    const file = [...prepare.file];
    if (prepare.comptes.length === 0) arret = 'erreur';
    while (!arret && file.length > 0 && maintenant() - debut + delaiAppelMs + 3_000 <= vagueMs) {
      const reserve = await transaction(config, appelant, email, false, async (cx) => (await cx.interroger(SQL_RESERVER, [passeId, Math.min(DEMANDES_PAR_TOUR, file.length), RESERVE_MIN_EUR, BAIL_S, TOUR_FIN_ATTENDUE_S, email])).rows[0]?.r ?? {});
      if (reserve.fin) { arret = reserve.fin; break; }
      const n = Number(reserve.n ?? 0);
      const unite = Number(reserve.reserve_unite ?? RESERVE_MIN_EUR);
      const tour = file.splice(0, n);
      // Hors de toute transaction : UNE demande par désignation.
      const reponses = await Promise.all(tour.map(async (d) => {
        try {
          const r = await client.demander({ designation: d.designation, comptes: prepare.comptes, modele, delaiMs: delaiAppelMs });
          const cout = dollarsEnEuros(r.cout_dollars);
          return { cle: d.cle_d, designation: String(d.designation ?? '').slice(0, DESIGNATION_MAX), numero: r.numero, surete: r.surete, issue: r.issue, ...(cout === null ? {} : { cout_eur: cout }) };
        } catch (e) {
          return estRefusDeConfiguration(e) ? { refus: true } : { cle: d.cle_d, echec: true };
        }
      }));
      const refuse = reponses.some((r) => r.refus);
      const aRanger = reponses.filter((r) => !r.refus);
      const range = await transaction(config, appelant, email, false, async (cx) => {
        const r = (await cx.interroger(SQL_RANGER, [passeId, JSON.stringify(aRanger), unite, n * unite, email])).rows[0]?.r ?? {};
        if (refuse) await cx.interroger(SQL_FINIR, [passeId, 'erreur', email]);
        return r;
      });
      bilan.tours += 1; bilan.demandes += tour.length;
      bilan.rangees += Number(range.rangees ?? 0); bilan.echecs += Number(range.echecs ?? 0); bilan.inattendues += Number(range.inattendues ?? 0);
      if (refuse) arret = 'ia_refusee';
    }
    // Fin de vague : ranger ce qui est complet pour chaque article ; s'il ne reste rien à demander, la passe est terminée.
    const fin = await transaction(config, appelant, email, false, async (cx) => {
      const articles = Number((await cx.interroger(SQL_CONCLURE, [passeId, email])).rows[0]?.n ?? 0);
      let e = await lireEtat(cx, passeId);
      if (e.passe?.marche === 'en_cours' && !arret && (await cx.interroger(SQL_A_DEMANDER, [passeId, 1])).rows.length === 0) {
        await cx.interroger(SQL_FINIR, [passeId, 'terminee', email]);
        e = await lireEtat(cx, passeId);
      }
      return { articles, etat: e };
    });
    return {
      ...fin.etat, vague: { ...bilan, articles_ranges: fin.articles },
      ...(arret === 'ia_refusee' ? { arret: 'ia_refusee', message: 'Le service d\'IA a refusé la demande (clé, crédit ou modèle) : la passe est arrêtée.' } : {}),
      ...(arret === 'plafond' ? { arret: 'plafond', message: 'Le plafond d\'argent de la passe est atteint : elle est arrêtée.' } : {}),
      ...(arret === 'abandonnee' ? { arret: 'abandonnee', message: 'Cette passe a été laissée trop longtemps : elle est close. Lance-en une nouvelle.' } : {}),
    };
  }

  // ————— Écritures (le propriétaire) —————
  async function lancer(appelant, email, avantEcriture) {
    const config = await configuration();
    const cle = await cleIA(config);   // avant toute écriture : une passe ne naît jamais sans clé
    const plafond = await plafondDeLaPasse();
    await avantEcriture();
    const id = await transaction(config, appelant, email, false, async (cx) => (await cx.interroger(SQL_LANCER, [modele, plafond, BAIL_S, email])).rows[0]?.id ?? null);
    if (!id) return { rien_a_demander: true, message: 'Rien à demander : aucun article sans compte connu.' };
    return jouerVague(config, appelant, email, id, cle);
  }
  async function continuer(appelant, email, passeId, avantEcriture) {
    const config = await configuration();
    const avant = await transaction(config, appelant, email, true, (cx) => lireEtat(cx, passeId));
    if (avant.passe?.modele === MODELE_ASSISTANT) throw refus(409, 'passe_de_l_assistant');
    const cle = await cleIA(config);
    await avantEcriture();
    return jouerVague(config, appelant, email, passeId, cle);
  }
  async function geste(appelant, email, sql, valeurs, avantEcriture) {
    const config = await configuration();
    await avantEcriture();
    return transaction(config, appelant, email, false, async (cx) => {
      await cx.interroger(sql, valeurs);
      return lireEtat(cx, valeurs[0]);
    });
  }

  /** `demande` = { action: 'suggestions_comptes', etape, passe_id?, echantillon?, confirmation? }. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: ACTION_SUGGESTIONS_COMPTES, etape: ETAPES.includes(d.etape) ? d.etape : undefined, statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!VOIES_PERMISES.includes(appelant?.voie)) throw refus(403, 'voie_refusee');   // navigateur, n8n, robots, routine : refus avant tout, pour toutes les étapes
      const ecriture = ETAPES_ECRITURE.includes(d.etape);
      const reserve = ecriture || d.echantillon === true;
      // EN PREMIER pour ce qui est réservé : rien n'est dit de la demande à qui n'est pas le propriétaire.
      const email = reserve ? await exigerProprietaire(appelant) : qui(appelant);
      if (!email.includes('@')) throw refus(403, 'voie_refusee');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (d.action !== ACTION_SUGGESTIONS_COMPTES || !ETAPES.includes(d.etape) || Object.keys(d).some((k) => !CLES.includes(k))) throw refus(400, 'demande_invalide');
      if (!(ecriture ? PROFILS_ECRITURE : PROFILS_LECTURE).includes(appelant?.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
      if (d.passe_id !== undefined && (typeof d.passe_id !== 'string' || !UUID.test(d.passe_id))) throw refus(400, 'demande_invalide');
      if (d.echantillon !== undefined && (typeof d.echantillon !== 'boolean' || d.etape !== 'etat')) throw refus(400, 'demande_invalide');
      if (['continuer', 'arreter', 'mettre_en_service', 'retirer'].includes(d.etape) && d.passe_id === undefined) throw refus(400, 'demande_invalide');
      if ((d.etape === 'lancer' || d.etape === 'compter') && d.passe_id !== undefined) throw refus(400, 'demande_invalide');
      if (d.confirmation !== undefined && !ETAPES_AVEC_OUI.includes(d.etape)) throw refus(400, 'demande_invalide');
      if (ETAPES_AVEC_OUI.includes(d.etape) && d.confirmation !== 'OUI') throw refus(400, 'confirmation_obligatoire');
      const avantEcriture = typeof appelant?.avantEcriture === 'function' ? appelant.avantEcriture : async () => {};
      let r;
      if (d.etape === 'compter') r = await compter(appelant, email);
      else if (d.etape === 'etat') r = await etat(appelant, email, d.passe_id, d.echantillon === true);
      else if (d.etape === 'lancer') r = await lancer(appelant, email, avantEcriture);
      else if (d.etape === 'continuer') r = await continuer(appelant, email, d.passe_id, avantEcriture);
      else if (d.etape === 'arreter') r = await geste(appelant, email, SQL_FINIR, [d.passe_id, 'arretee', email], avantEcriture);
      else if (d.etape === 'mettre_en_service') r = await geste(appelant, email, SQL_METTRE_EN_SERVICE, [d.passe_id, email], avantEcriture);
      else r = await geste(appelant, email, SQL_RETIRER, [d.passe_id, email], avantEcriture);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: Object.freeze([ACTION_SUGGESTIONS_COMPTES]), executer };
}
