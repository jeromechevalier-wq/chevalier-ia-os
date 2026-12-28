// LES COMPTES PROPOSÉS PAR L'ASSISTANT LUI-MÊME (spec du 28/12/2026) : il lit les désignations sans compte connu et les comptes avec leur phrase d'aide, choisit, puis DÉPOSE ses réponses
// dans les tables de la migration 232. Aucun appel à un service d'IA, aucune clé lue, coût zéro, aucune migration. Le dépôt naît À L'ESSAI : rien n'est montré. La mise en service, le retrait,
// l'arrêt et l'échantillon restent ceux de la passe (suggestions-comptes.js), réservés au propriétaire.
// LES DROITS : la voie d'un assistant seulement (ni navigateur, ni n8n, ni robot) ; lire : tout profil ; déposer : un profil d'écriture. Le compte est déjà contrôlé autorisé dans l'espace par
// l'appelant (assistant-achats.js). Protections : pas de nouveau dépôt pendant une passe payante en cours ; les comptes autres que le propriétaire ouvrent 3 dépôts par jour au plus ; seul
// l'auteur d'un dépôt lui ajoute un lot.
// UN LOT = UNE TRANSACTION (tout ou rien). La désignation et sa clé viennent TOUJOURS de la base : l'assistant ne rend qu'un identifiant court. AUCUNE DÉSIGNATION dans un journal.
import { createHash } from 'node:crypto';
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { MESSAGES as MESSAGES_PASSE, MODELE_ASSISTANT, VOIES_PERMISES } from './suggestions-comptes.js';

export const ACTION_DEPOT_COMPTES = 'depot_comptes';
export const PAGE_DEPOT = 200;
export const LOT_MAX = 200;
export const DEPOTS_PAR_JOUR_AUTRES = 3;
const RANGER_MAX = 50;                 // la base refuse plus de 50 réponses par appel
const BAIL_DEPOT_S = 600;              // chaque lot redonne 10 minutes
const PLAFOND_SYMBOLIQUE_EUR = 0.01;   // la base exige un plafond d'au moins un centime ; rien n'est jamais dépensé
const RESERVE_SYMBOLIQUE_EUR = 0.000001;   // « réserver » sert à renouveler le bail ; la réserve est rendue par « ranger » dans la même transaction

export const MESSAGES = Object.freeze({
  ...MESSAGES_PASSE,
  passe_payante_en_cours: 'Une passe payante est en cours : attends sa fin avant de déposer.',
  trop_de_depots: 'Trois dépôts ont déjà été ouverts aujourd\'hui : reprends demain, ou demande au propriétaire.',
  passe_d_un_autre: 'Ce dépôt a été ouvert par une autre personne, ou ce n\'est pas un dépôt de l\'assistant.',
  aucune_reponse_connue: 'Aucun de ces identifiants n\'est à répartir : relis la liste (lire_comptes_a_proposer_achat). Rien n\'a été écrit.',
});
const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[0-9a-f]{12}$/;
const CLES = Object.freeze(['action', 'etape', 'page', 'passe_id', 'reponses', 'terminer', 'confirmation']);
const CLES_REPONSE = Object.freeze(['id', 'numero', 'surete']);
const REFUS_DE_LA_BASE = Object.freeze({
  passe_en_cours: 409, passe_finie: 409, passe_inconnue: 404, trop_de_passes: 409, aucun_compte_proposable: 409, voie_refusee: 403, personne_obligatoire: 403,
});

const SQL_INSTALLE = 'select to_regclass(\'public.suggestions_comptes_passes\') is not null and to_regprocedure(\'public.suggestions_comptes_compter()\') is not null as installe';
const SQL_A_REPARTIR = 'select cle_d, min(designation) as designation from public.suggestions_comptes_articles() where not couvert and not repondu group by cle_d order by cle_d';
const SQL_PROPOSABLES = 'select numero, aide_ia from public.suggestions_comptes_proposables()';
const SQL_DEPOT_OUVERT = 'select id from public.suggestions_comptes_passes where espace_id = public.espace_courant() and marche = \'en_cours\' and modele = $1 and lancee_par = $2 and bail_expire_le > now()';
const SQL_DEJA_RANGEES = 'select cle from public.suggestions_comptes_reponses where espace_id = public.espace_courant() and passe_id = $1::uuid and niveau = \'designation\'';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended(\'suggestions_comptes|\' || public.espace_courant(), 0))';
const SQL_PAYANTE_EN_COURS = 'select 1 from public.suggestions_comptes_passes where espace_id = public.espace_courant() and marche = \'en_cours\' and modele <> $1 and bail_expire_le > now()';
const SQL_DEPOTS_DU_JOUR = 'select lancee_par from public.suggestions_comptes_passes where espace_id = public.espace_courant() and modele = $1 and (cree_le at time zone \'Europe/Paris\')::date = (now() at time zone \'Europe/Paris\')::date';
const SQL_LANCER = 'select public.suggestions_comptes_lancer($1, $2::numeric, $3::int, $4) as id';
const SQL_PASSE = 'select lancee_par, modele, marche, bail_expire_le > now() as tenue from public.suggestions_comptes_passes where id = $1::uuid and espace_id = public.espace_courant()';
const SQL_RESERVER = 'select public.suggestions_comptes_reserver($1::uuid, $2::int, $3::numeric, $4::int, $5::int, $6) as r';
const SQL_RANGER = 'select public.suggestions_comptes_ranger($1::uuid, $2::jsonb, $3::numeric, $4::numeric, $5) as r';
const SQL_CONCLURE = 'select public.suggestions_comptes_conclure($1::uuid, $2) as n';
const SQL_FINIR = 'select public.suggestions_comptes_finir($1::uuid, $2, $3) as r';
const SQL_ETAT = 'select public.suggestions_comptes_etat($1::uuid) as r';

/** L'identifiant court d'une désignation : tiré de sa clé, stable d'un appel à l'autre. */
export const identifiantDesignation = (cle) => createHash('sha256').update(String(cle)).digest('hex').slice(0, 12);

const reponseValide = (r) => r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).every((k) => CLES_REPONSE.includes(k))
  && typeof r.id === 'string' && ID.test(r.id) && (r.numero === undefined || (typeof r.numero === 'string' && r.numero.length <= 20))
  && typeof r.surete === 'number' && r.surete >= 0 && r.surete <= 1;

/**
 * Fabrique le service (tout est injecté, comme la passe) : lireConfiguration, ouvrirConnexion ; comptesProprietaire (liste ou fonction ; illisible = personne) ;
 * journal({ action, etape, statut, code, dureeMs }) : jamais de donnée. Rend `{ executer(appelant, demande) }` ; `appelant` = { voie, email, profil, avantEcriture? }.
 */
export function creerServiceDepotComptes({ lireConfiguration, ouvrirConnexion, comptesProprietaire = [], maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01' || e?.code === '42883' || e?.code === '42501' || e?.code === '42703') return refus(409, 'non_installe');
    if (e?.code === 'P0001' && Object.hasOwn(REFUS_DE_LA_BASE, e.detail)) {
      return refus(REFUS_DE_LA_BASE[e.detail], e.detail === 'personne_obligatoire' ? 'voie_refusee' : e.detail);
    }
    if (e?.code === '23505') return refus(409, 'passe_en_cours');
    return refus(500, 'echec');
  }
  /** La liste des comptes du propriétaire, lue UNE fois, avant la transaction (jamais sous le verrou). Illisible = personne. */
  const listeProprietaires = async () => {
    try { return (await (typeof comptesProprietaire === 'function' ? comptesProprietaire() : comptesProprietaire)) ?? []; } catch { return []; }
  };
  const estProprietaire = async (liste, email) => {
    try { return (await emailDans(liste, email, 'normalisee')) === true; } catch { return false; }
  };
  const transaction = (config, appelant, email, lectureSeule, travail) => acces.dansTransaction(config, { voie: appelant.voie, utilisateur: email }, lectureSeule, async (cx) => {
    if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(409, 'non_installe');
    return travail(cx);
  });
  const aRepartir = async (cx) => (await cx.interroger(SQL_A_REPARTIR)).rows.map((l) => ({ cle: l.cle_d, designation: String(l.designation ?? '').slice(0, 300), id: identifiantDesignation(l.cle_d) }));

  async function lire(appelant, email, page) {
    const config = await configuration();
    return transaction(config, appelant, email, true, async (cx) => {
      const comptes = (await cx.interroger(SQL_PROPOSABLES)).rows.map((c) => ({ numero: c.numero, aide: c.aide_ia }));
      const ouvert = (await cx.interroger(SQL_DEPOT_OUVERT, [MODELE_ASSISTANT, email])).rows[0]?.id ?? null;
      const deja = new Set(ouvert ? (await cx.interroger(SQL_DEJA_RANGEES, [ouvert])).rows.map((l) => l.cle) : []);
      const toutes = (await aRepartir(cx)).filter((d) => !deja.has(d.cle));
      const debut = (page - 1) * PAGE_DEPOT;
      return {
        comptes, total: toutes.length, page, pages: Math.max(1, Math.ceil(toutes.length / PAGE_DEPOT)),
        designations: toutes.slice(debut, debut + PAGE_DEPOT).map(({ id, designation }) => ({ id, designation })),
        ...(ouvert ? { depot_ouvert: ouvert } : {}),
      };
    });
  }

  async function ouvrirDepot(cx, email, proprietaires) {
    await cx.interroger(SQL_VERROU);
    if ((await cx.interroger(SQL_PAYANTE_EN_COURS, [MODELE_ASSISTANT])).rows.length > 0) throw refus(409, 'passe_payante_en_cours');
    if (!(await estProprietaire(proprietaires, email))) {
      let autres = 0;
      for (const l of (await cx.interroger(SQL_DEPOTS_DU_JOUR, [MODELE_ASSISTANT])).rows) if (!(await estProprietaire(proprietaires, l.lancee_par))) autres += 1;
      if (autres >= DEPOTS_PAR_JOUR_AUTRES) throw refus(409, 'trop_de_depots');
    }
    return (await cx.interroger(SQL_LANCER, [MODELE_ASSISTANT, PLAFOND_SYMBOLIQUE_EUR, BAIL_DEPOT_S, email])).rows[0]?.id ?? null;
  }

  /** « Réserver » un tour d'une demande : renouvelle le bail ; au bail expiré, la base clôt la passe (« abandonnee ») et rend { fin }. */
  const reserverPlace = async (cx, email, passeId) => (await cx.interroger(SQL_RESERVER, [passeId, 1, RESERVE_SYMBOLIQUE_EUR, BAIL_DEPOT_S, 5, email])).rows[0]?.r ?? {};

  async function ranger(cx, email, passeId, reponses) {
    const connues = new Map((await aRepartir(cx)).map((d) => [d.id, d]));
    const vues = new Set();
    const aRanger = [];
    let inconnues = 0;
    let doubles = 0;
    for (const r of reponses) {
      const d = connues.get(r.id);
      if (!d) { inconnues += 1; continue; }
      if (vues.has(r.id)) { doubles += 1; continue; }
      vues.add(r.id);
      const numero = (r.numero ?? '').trim();
      aRanger.push({ cle: d.cle, designation: d.designation, numero, surete: r.surete, issue: numero ? 'compte' : 'rien', cout_eur: 0 });
    }
    const bilan = { recues: reponses.length, rangees: 0, inattendues: 0, inconnues, doubles };
    if (aRanger.length === 0) return bilan;
    const reserve = await reserverPlace(cx, email, passeId);
    if (reserve.fin) throw refus(409, 'passe_finie');
    let aRendre = Number(reserve.reserve_unite ?? 0);
    for (let i = 0; i < aRanger.length; i += RANGER_MAX) {
      const r = (await cx.interroger(SQL_RANGER, [passeId, JSON.stringify(aRanger.slice(i, i + RANGER_MAX)), 0, aRendre, email])).rows[0]?.r ?? {};
      aRendre = 0;
      bilan.rangees += Number(r.rangees ?? 0);
      bilan.inattendues += Number(r.inattendues ?? 0);
    }
    return bilan;
  }

  async function deposer(appelant, email, d, avantEcriture) {
    const config = await configuration();
    const proprietaires = await listeProprietaires();
    await avantEcriture();
    return transaction(config, appelant, email, false, async (cx) => {
      const reponses = d.reponses ?? [];
      let passeId = d.passe_id;
      if (passeId === undefined) {
        passeId = await ouvrirDepot(cx, email, proprietaires);
        if (!passeId) return { rien_a_repartir: true, message: 'Rien à répartir : aucun article sans compte connu.' };
      } else {
        const p = (await cx.interroger(SQL_PASSE, [passeId])).rows[0];
        if (!p) throw refus(404, 'passe_inconnue');
        if (p.modele !== MODELE_ASSISTANT || String(p.lancee_par).toLowerCase() !== email) throw refus(403, 'passe_d_un_autre');
        if (p.marche !== 'en_cours') throw refus(409, 'passe_finie');
        // Dépôt trop vieux : la clôture est VALIDÉE (réponse ordinaire, pas un refus qui l'annulerait) ; rien de ce lot n'est rangé.
        if (p.tenue !== true) {
          await reserverPlace(cx, email, passeId);
          return { arret: 'abandonnee', passe_id: passeId, message: 'Ce dépôt a été laissé plus de 10 minutes : il est clos, ce lot n\'est pas rangé. Ce qui était déjà reporté reste. Ouvre un nouveau dépôt.' };
        }
      }
      const lot = await ranger(cx, email, passeId, reponses);
      // Un premier lot entièrement inconnu n'ouvre pas de dépôt vide : la transaction est annulée.
      if (d.passe_id === undefined && lot.rangees === 0) throw refus(400, 'aucune_reponse_connue');
      lot.articles_ranges = Number((await cx.interroger(SQL_CONCLURE, [passeId, email])).rows[0]?.n ?? 0);
      if (d.terminer === true) await cx.interroger(SQL_FINIR, [passeId, 'terminee', email]);
      return { ...((await cx.interroger(SQL_ETAT, [passeId])).rows[0]?.r ?? {}), passe_id: passeId, lot };
    });
  }

  /** `demande` = { action: 'depot_comptes', etape: 'lire', page? } ou { action, etape: 'deposer', reponses?, passe_id?, terminer?, confirmation? }. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: ACTION_DEPOT_COMPTES, etape: ['lire', 'deposer'].includes(d.etape) ? d.etape : undefined, statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!VOIES_PERMISES.includes(appelant?.voie)) throw refus(403, 'voie_refusee');
      const email = (typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();
      if (!email.includes('@')) throw refus(403, 'voie_refusee');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (d.action !== ACTION_DEPOT_COMPTES || !['lire', 'deposer'].includes(d.etape) || Object.keys(d).some((k) => !CLES.includes(k))) throw refus(400, 'demande_invalide');
      const ecriture = d.etape === 'deposer';
      if (!(ecriture ? PROFILS_ECRITURE : PROFILS_LECTURE).includes(appelant?.profil)) throw refus(403, 'profil_insuffisant');
      let r;
      if (!ecriture) {
        const page = d.page ?? 1;
        if (!Number.isInteger(page) || page < 1 || page > 1000 || ['passe_id', 'reponses', 'terminer', 'confirmation'].some((k) => d[k] !== undefined)) throw refus(400, 'demande_invalide');
        r = await lire(appelant, email, page);
      } else {
        if (d.page !== undefined) throw refus(400, 'demande_invalide');
        if (d.passe_id !== undefined && (typeof d.passe_id !== 'string' || !UUID.test(d.passe_id))) throw refus(400, 'demande_invalide');
        if (d.terminer !== undefined && typeof d.terminer !== 'boolean') throw refus(400, 'demande_invalide');
        if (d.reponses !== undefined && (!Array.isArray(d.reponses) || d.reponses.length > LOT_MAX || !d.reponses.every(reponseValide))) throw refus(400, 'demande_invalide');
        // Sans réponse, seul geste possible : finir un dépôt déjà ouvert.
        if (!(d.reponses?.length > 0) && !(d.passe_id !== undefined && d.terminer === true)) throw refus(400, 'demande_invalide');
        if (d.passe_id === undefined ? d.confirmation !== 'OUI' : d.confirmation !== undefined && d.confirmation !== 'OUI') throw refus(400, 'confirmation_obligatoire');
        r = await deposer(appelant, email, d, typeof appelant?.avantEcriture === 'function' ? appelant.avantEcriture : async () => {});
      }
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { executer };
}
