// La page d'une facture en UN appel (PERF1 · P5, 16/12/2026) : l'action de LECTURE `page_facture` de la porte (route POST /action/page_facture), pour l'écran seulement.
// Avant : la page Examiner faisait une quarantaine de lectures /rest/v1, trois à la fois (file du navigateur), en une quinzaine de vagues.
// Le serveur joue le « plan de lectures » de la page (js/modules/achatsfactures/lectures-page.js, copié TEL QUEL dans functions/partage/modules/ par scripts/preparer-fonctions.js :
// UNE règle, lue par l'écran ET par le serveur, jamais recopiée à la main) et rend les lignes de chaque lecture ; l'écran les range dans sa « réserve » et les lit sans réseau.
// Garde-fous (verrouillés par tests/compteurs-menu-porte.test.js, partie P5) :
//  1. voie : l'écran seulement (service d'écran à préfixe : n8n, robots et assistants sont refusés AVANT la base) ; refait ici (voie `navigateur`, e-mail présent) ;
//  2. demande : `{ action, facture_id }` et rien d'autre ; `facture_id` : un identifiant (uuid), comme les actions des Achats ;
//  3. UNE transaction en lecture seule, `repeatable read` (toutes les lectures voient le même état), voie et rôle de l'écran, espace posé par le SERVEUR : les MÊMES droits que les
//     lectures directes de l'écran (tables de LECTURES_NAVIGATEUR seulement, requêtes fabriquées par porte-requetes.js : clientServeur de compteurs-menu.js) ;
//  4. une lecture en échec (vue absente, panne, refus) ou coupée (`tronque`) est OMISE (un point de reprise par lecture) : l'écran la refait lui-même et reçoit sa vraie erreur ;
//  5. au plus LECTURES_MAX lectures, et BUDGET_MS pour tout l'appel : au-delà, les lectures pas encore parties sont omises et la réponse part (jamais un refus de tout l'appel) ;
//  6. journal : action, statut, code, durée, nombres de lectures rendues et omises ; jamais une valeur, un nom, un e-mail ni un identifiant de facture.
// Réservé à la maison qui a la base (basePorte, RESERVEES_JEROME) : rien dans functions-plateforme/ (.github/A-FAIRE.md) ; l'écran revient alors tout seul aux lectures d'avant.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { clientServeur } from './compteurs-menu.js';
import { jouerPlan as jouerPlanPartage, etapeSuivante, ACTION_PAGE_FACTURE } from '../../partage/modules/achatsfactures/lectures-page.js';

export { ACTION_PAGE_FACTURE };
export const PREFIXE_PAGE = 'page_';
/** Au plus ce nombre de lectures rendues par appel (une facture riche en fait une quarantaine). */
export const LECTURES_MAX = 60;
/** Budget de temps de tout l'appel, côté serveur (décision de l'architecte du 16/12/2026) : passé ce délai, les lectures pas encore parties sont omises. */
export const BUDGET_MS = 3000;

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide : il faut l’identifiant de la facture, et rien d’autre.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Le plan joué jusqu'au bout avec `clientDeLecture.lire(table, options)` (la fonction PURE du fichier partagé, redonnée ici) : utilisée par le service ET par les faux réseaux
 * des tests (qui importent la même fonction depuis js/modules/achatsfactures/lectures-page.js, sans dépendre de la copie de functions/partage/).
 */
export const jouerPlan = (clientDeLecture, factureId, options = {}) => jouerPlanPartage(clientDeLecture, factureId, options);

/**
 * Le client de lecture d'UN appel : chaque lecture passe seule (une à la fois sur la connexion), entourée d'un point de reprise (une lecture en échec n'abîme pas la transaction
 * pour les suivantes), et seulement tant que le budget de temps n'est pas dépassé (sinon : omise, sans requête).
 */
function clientProtege(cx, catalogue, { budgetDepasse, noterCode }) {
  const client = clientServeur(cx, catalogue);
  let file = Promise.resolve();
  const lire = (table, options) => {
    const p = file.then(async () => {
      if (budgetDepasse()) throw new ErreurPorte(503, 'budget_depasse', 'Lecture omise : budget de temps dépassé.');
      await cx.interroger('savepoint lecture_page');
      try {
        const r = await client.lire(table, options);
        await cx.interroger('release savepoint lecture_page');
        return r;
      } catch (e) {
        noterCode(e?.code);
        await cx.interroger('rollback to savepoint lecture_page');
        throw e;
      }
    });
    file = p.catch(() => {});
    return p;
  };
  return { lire, fermer: async () => { await file; await client.fermer(); } };
}

/**
 * Le service, branché dans la route /action de la porte comme un service d'écran (préfixe `page_`). `executer(appelant, demande)` : appelant = { voie, email },
 * demande = { action, facture_id }. Rend { lectures: [{ table, options, lignes }] } (la porte ajoute `ok: true`). Facture introuvable : réponse normale (la lecture de la
 * facture rend 0 ligne, l'écran dit « introuvable » comme aujourd'hui).
 * Dépendances : `lireConfiguration`, `ouvrirConnexion` (les mêmes que la porte). `etape` : le plan (remplacé seulement dans les tests).
 */
export function creerServicePageFacture({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {}, etape = etapeSuivante, lecturesMax = LECTURES_MAX, budgetMs = BUDGET_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code, nombres = {}) => journal({ action: ACTION_PAGE_FACTURE, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut, ...nombres });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    if (Object.keys(d).some((k) => !['action', 'facture_id'].includes(k)) || typeof d.facture_id !== 'string' || !UUID.test(d.facture_id)) {
      refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    }
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }

    const codes = new Map();
    const noterCode = (c) => { const k = String(c ?? 'erreur').slice(0, 40); codes.set(k, (codes.get(k) ?? 0) + 1); };
    const budgetDepasse = () => maintenant() - debut > budgetMs;
    let joue;
    try {
      joue = await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, async (cx, cat) => {
        const client = clientProtege(cx, cat, { budgetDepasse, noterCode });
        try {
          return await jouerPlanPartage(client, d.facture_id, { lecturesMax, etape, continuer: () => !budgetDepasse() });
        } finally { await client.fermer(); }
      }, null, { repeatableRead: true });
    } catch (e) {
      refuser(e instanceof ErreurPorte ? e : new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
    // Un événement par sorte d'erreur rencontrée (le code seulement : jamais la table lue ni une valeur).
    for (const [code, nombre] of codes) journal({ action: ACTION_PAGE_FACTURE, statut: 'erreur', code: `lecture_${code}`.slice(0, 40), dureeMs: maintenant() - debut, nombre });
    noter('ok', null, { rendues: joue.rendues, omises: joue.omises });
    return { lectures: joue.lectures };
  }

  return { prefixe: PREFIXE_PAGE, ecranSeulement: true, executer, actions: Object.freeze([ACTION_PAGE_FACTURE]) };
}
