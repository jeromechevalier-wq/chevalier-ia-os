// L'ORDRE EN BLOC « Traitée » (moteur de règles, PR R1, migration 104) : les anciennes factures déjà acceptées passent en « Traitée » en une fois, sur ordre explicite de Jérôme.
// Cette PR CONSTRUIT la porte, elle ne la lance pas. Deux actions d'un service d'écran (mécanisme générique des services d'écran de la porte : ni n8n, ni robot, ni assistant) :
//  - `regles_bloc_marquer` { acceptee_avant: 'AAAA-MM-JJ' (date passée, obligatoire), fournisseur_id?: uuid, empreinte?: texte }
//      ESSAI À BLANC d'abord (mécanisme existant : `actionsABlanc`, transaction annulée, réponse `a_blanc: true`) : rend { nombre, empreinte } sans rien écrire ;
//      puis l'ordre réel avec la MÊME empreinte : une ligne `poser` de marques_traitee_ia par facture, un lot commun ; empreinte absente : refus (« Fais d'abord l'essai à blanc ») ;
//      empreinte différente (le résultat a changé) : refus « L'essai à blanc ne correspond plus ».
//  - `regles_bloc_annuler` { lot_id } : une ligne `annuler` par facture du lot (annulable en entier).
// Toujours (dans la base, marquer_traitee_ia_bloc) : facture acceptée avant la date, hors factures de test, sans ligne de cases, sans marque `poser` en vigueur.
// JÉRÔME SEUL : voie de l'écran ET e-mail (remis par la porte, jamais lu dans le corps) dans `comptesTitulaires` (liste comptes_jerome_seul de la fiche de la maison) OU
// `comptesJerome` (COMPTES_BASE), vérifié AVANT d'ouvrir la base. Refus à toute autre personne, à n8n, à un assistant (la porte refuse déjà toute voie autre que l'écran).
// Le journal du serveur ne reçoit ni e-mail ni identifiant : { action, statut, code, dureeMs } seulement.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (la base d'un espace n'y existe pas).
import { ErreurPorte } from './porte-requetes.js';
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';

export const PREFIXE_REGLES_BLOC = 'regles_bloc_';
export const ACTION_MARQUER = 'regles_bloc_marquer';
export const ACTION_ANNULER = 'regles_bloc_annuler';
export const ACTIONS_REGLES_BLOC = Object.freeze([ACTION_MARQUER, ACTION_ANNULER]);
const CLES = Object.freeze({
  [ACTION_MARQUER]: Object.freeze(['action', 'acceptee_avant', 'fournisseur_id', 'empreinte']),
  [ACTION_ANNULER]: Object.freeze(['action', 'lot_id']),
});
export const MESSAGES_BLOC = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  reserve_jerome: 'Cet ordre est réservé au responsable de l\'application.',
  demande_invalide: 'Demande invalide.',
  filtre_invalide: 'Le filtre doit avoir une date passée (et, si tu veux, un fournisseur).',
  essai_obligatoire: 'Fais d\'abord l\'essai à blanc, puis lance l\'ordre avec son empreinte.',
  essai_perime: 'L\'essai à blanc ne correspond plus : refais-le.',
  non_installe: 'L\'état des factures n\'est pas encore installé dans cette base.',
  echec: 'L\'ordre n\'a pas pu être enregistré. Réessaie.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_BLOC[code]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SQL_INSTALLE = "select to_regprocedure('public.marquer_traitee_ia_bloc(date, uuid, text)') is not null as installe";
const SQL_MARQUER = 'select public.marquer_traitee_ia_bloc($1::date, $2::uuid, $3) as r';
const SQL_ANNULER = 'select public.annuler_traitee_ia_bloc($1::uuid) as r';

/** Une date réelle (AAAA-MM-JJ) : refuse le 31/02. La date « passée » est contrôlée par la base (heure de Paris). */
function dateValide(v) {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Fabrique le service. `comptesTitulaires` (comptes_jerome_seul, fonction asynchrone ou tableau), `comptesJerome` (COMPTES_BASE), `comptesEssaiABlanc` (comme la porte).
 * Rend `{ actions, prefixe, ecranSeulement: true, actionsABlanc, executer(appelant, demande) }` ; `appelant` = { voie, email, aBlanc? } remis par la porte.
 */
export function creerServiceReglesBloc({ lireConfiguration, ouvrirConnexion, comptesTitulaires = [], comptesJerome = [], comptesEssaiABlanc = [], maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc });
  const qui = (appelant) => (typeof appelant?.email === 'string' ? appelant.email : typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : '').trim().toLowerCase();

  /** Voie de l'écran ET titulaire ou compte de Jérôme ; une liste illisible = vide (jamais d'erreur qui ouvre). */
  async function exigerJerome(appelant) {
    if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
    const email = qui(appelant);
    if (!email.includes('@')) throw refus(403, 'reserve_jerome');
    const dans = async (liste) => { try { return await emailDans(liste, email, 'normalisee'); } catch { return false; } };
    if (!((await dans(comptesTitulaires)) || (await dans(comptesJerome)))) throw refus(403, 'reserve_jerome');
    return email;
  }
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
    if (e?.code === 'P0001') {
      const d = typeof e.detail === 'string' ? e.detail : '';
      if (d === 'essai_perime') return refus(409, 'essai_perime');
      if (d === 'filtre_invalide') return refus(400, 'filtre_invalide');
      if (d === 'marque_voie_refusee') return refus(403, 'voie_refusee');
    }
    if (e?.code === '23514' || e?.code === '22P02' || e?.code === '22007' || e?.code === '22008') return refus(400, 'demande_invalide');
    return refus(500, 'echec');
  }

  async function marquer(appelant, d) {
    // Filtre FERMÉ : la date (obligatoire), le fournisseur (facultatif), l'empreinte de l'essai ; rien d'autre (contrôlé dans executer).
    if (!dateValide(d.acceptee_avant)) throw refus(400, 'filtre_invalide');
    const four = d.fournisseur_id === undefined || d.fournisseur_id === null ? null : d.fournisseur_id;
    if (four !== null && (typeof four !== 'string' || !UUID.test(four))) throw refus(400, 'filtre_invalide');
    const aBlanc = appelant?.aBlanc === true;
    const empreinte = d.empreinte === undefined || d.empreinte === null ? null : d.empreinte;
    if (empreinte !== null && (typeof empreinte !== 'string' || !/^[0-9a-f]{32}$/.test(empreinte))) throw refus(400, 'demande_invalide');
    if (!aBlanc && empreinte === null) throw refus(400, 'essai_obligatoire');
    const utilisateur = await exigerJerome(appelant);
    const config = await configuration();
    return acces.dansTransaction(config, { voie: 'navigateur', utilisateur, ...(aBlanc ? { aBlanc: true } : {}) }, false, async (cx) => {
      if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
      // À blanc : on ne fait QUE compter (empreinte nulle côté base), dans une transaction annulée ; l'ordre réel exige l'empreinte de l'essai.
      const r = (await cx.interroger(SQL_MARQUER, [d.acceptee_avant, four, aBlanc ? null : empreinte])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), empreinte: r.empreinte ?? null, lot_id: aBlanc ? null : (r.lot_id ?? null), ...(aBlanc ? { a_blanc: true } : {}) };
    });
  }

  async function annuler(appelant, d) {
    if (typeof d.lot_id !== 'string' || !UUID.test(d.lot_id)) throw refus(400, 'demande_invalide');
    const utilisateur = await exigerJerome(appelant);
    const config = await configuration();
    return acces.dansTransaction(config, { voie: 'navigateur', utilisateur }, false, async (cx) => {
      if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
      const r = (await cx.interroger(SQL_ANNULER, [d.lot_id])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), lot_id: d.lot_id };
    });
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'regles_bloc', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!Object.hasOwn(CLES, d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, d.action === ACTION_MARQUER ? 'filtre_invalide' : 'demande_invalide');
      if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
      if (d.action === ACTION_ANNULER && appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      const r = d.action === ACTION_MARQUER ? await marquer(appelant, d) : await annuler(appelant, d);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_REGLES_BLOC, prefixe: PREFIXE_REGLES_BLOC, ecranSeulement: true, actionsABlanc: Object.freeze([ACTION_MARQUER]), executer };
}
