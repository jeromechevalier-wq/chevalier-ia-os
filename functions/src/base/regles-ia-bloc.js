// L'ORDRE EN BLOC « Traitée » (moteur de règles, PR R1, migration 104) : les anciennes factures déjà acceptées passent en « Traitée » en une fois, sur ordre explicite de Jérôme.
// Cette PR CONSTRUIT la porte, elle ne la lance pas (script : outils/base/scripts/104-ordre-en-bloc.mjs). Trois actions d'un service d'écran (ni n8n, ni robot, ni assistant) :
//  - `regles_bloc_essayer` { acceptee_avant: 'AAAA-MM-JJ' (date passée) OU toutes_restantes: true, fournisseur_id?: uuid } : l'ESSAI, dans une transaction en LECTURE SEULE (rien ne peut
//      s'écrire) : rend { nombre, empreinte } (et { acceptees, a_valider, sans_agence } pour « toutes restantes ») ;
//  - `regles_bloc_marquer` { acceptee_avant | toutes_restantes, fournisseur_id?, empreinte } : l'ordre, avec l'empreinte de l'essai (obligatoire ; différente = le résultat a changé :
//      refus « L'essai ne correspond plus ») ; une ligne `poser` de marques_traitee_ia par facture, un lot commun ;
//  - `regles_bloc_annuler` { lot_id } : une ligne `annuler` par facture du lot (annulable en entier).
// DEUX filtres FERMÉS, exclusifs (un seul à la fois, sinon refus « filtres_exclusifs ») :
//  - `acceptee_avant: 'AAAA-MM-JJ'` (migration 104) : les factures acceptées avant cette date, sans cases ;
//  - `toutes_restantes: true` (migration 109, décision de Jérôme du 16/12/2026, fin du test d'une migration de client) : TOUTES les factures non refusées, hors test, pas déjà
//      « Traitée », même sans BL ni chantier, MAIS seulement si son agence est choisie (décision du 16/12) ; les factures sans agence sont exclues et comptées
//      à part : l'essai rend aussi { acceptees, a_valider, sans_agence }. L'empreinte porte sur la liste entière : une facture arrivée entre l'essai et l'ordre
//      fait refuser l'ordre. Sans la migration 109 : refus « restantes_non_installe » (l'ancien filtre marche toujours).
//  `fournisseur_id` (facultatif) va avec l'un ou l'autre.
// Filtre par date (dans la base) : facture acceptée avant la date, hors factures de test, sans ligne de cases, sans marque `poser` en vigueur, fournisseur lu par fournisseur_facture_ia.
// JÉRÔME SEUL, vérifié EN PREMIER dans chaque action (avant même la forme de la demande) : voie de l'écran ET e-mail (remis par la porte, jamais lu dans le corps) dans
// `comptesTitulaires` (comptes_jerome_seul de la fiche de la maison) OU `comptesJerome` (COMPTES_BASE). Refus à toute autre personne, à n8n, à un assistant.
// Pas de mécanisme « à blanc » ici : l'essai est sa propre action, en lecture seule.
// Le journal du serveur ne reçoit ni e-mail ni identifiant : { action, statut, code, dureeMs } seulement.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (la base d'un espace n'y existe pas).
import { ErreurPorte } from './porte-requetes.js';
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';

export const PREFIXE_REGLES_BLOC = 'regles_bloc_';
export const ACTION_ESSAYER = 'regles_bloc_essayer';
export const ACTION_MARQUER = 'regles_bloc_marquer';
export const ACTION_ANNULER = 'regles_bloc_annuler';
export const ACTIONS_REGLES_BLOC = Object.freeze([ACTION_ESSAYER, ACTION_MARQUER, ACTION_ANNULER]);
const CLES = Object.freeze({
  [ACTION_ESSAYER]: Object.freeze(['action', 'acceptee_avant', 'toutes_restantes', 'fournisseur_id']),
  [ACTION_MARQUER]: Object.freeze(['action', 'acceptee_avant', 'toutes_restantes', 'fournisseur_id', 'empreinte']),
  [ACTION_ANNULER]: Object.freeze(['action', 'lot_id']),
});
export const MESSAGES_BLOC = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  reserve_jerome: 'Cet ordre est réservé au responsable de l\'application.',
  demande_invalide: 'Demande invalide.',
  filtre_invalide: 'Le filtre doit avoir une date passée, ou « toutes les factures restantes » (et, si tu veux, un fournisseur).',
  filtres_exclusifs: 'Un seul filtre à la fois : une date (acceptée avant) OU toutes les factures restantes.',
  essai_obligatoire: 'Fais d\'abord l\'essai, puis lance l\'ordre avec son empreinte.',
  essai_perime: 'L\'essai ne correspond plus : refais-le.',
  non_installe: 'L\'état des factures n\'est pas encore installé dans cette base.',
  restantes_non_installe: 'L\'ordre « toutes les factures restantes » n\'est pas encore installé dans cette base.',
  echec: 'L\'ordre n\'a pas pu être enregistré. Réessaie.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_BLOC[code]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SQL_INSTALLE = "select to_regprocedure('public.marquer_traitee_ia_bloc(date, uuid, text)') is not null as installe";
const SQL_ESSAYER = 'select public.essayer_traitee_ia_bloc($1::date, $2::uuid) as r';
const SQL_MARQUER = 'select public.marquer_traitee_ia_bloc($1::date, $2::uuid, $3) as r';
const SQL_ANNULER = 'select public.annuler_traitee_ia_bloc($1::uuid) as r';
// 109 : l'ordre « toutes les factures restantes ».
// Installée = la fonction existe, porte peut l'appeler (109-revenir retire ce droit) et le cadenas a sa branche (un rejeu de 104 seule la retire).
const SQL_INSTALLE_RESTANTES = "select case when to_regprocedure('public.marquer_traitee_ia_bloc_restantes(uuid, text)') is null then false "
  + "else has_function_privilege('public.marquer_traitee_ia_bloc_restantes(uuid, text)', 'execute') "
  + "and position('app.bloc_restantes' in pg_get_functiondef('public.marques_traitee_ia_garde()'::regprocedure)) > 0 end as installe";
const SQL_ESSAYER_RESTANTES = 'select public.essayer_traitee_ia_bloc_restantes($1::uuid) as r';
const SQL_MARQUER_RESTANTES = 'select public.marquer_traitee_ia_bloc_restantes($1::uuid, $2) as r';

/** Une date réelle (AAAA-MM-JJ) : refuse le 31/02. La date « passée » est contrôlée par la base (heure de Paris). */
function dateValide(v) {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Fabrique le service. `comptesTitulaires` (comptes_jerome_seul, fonction asynchrone ou tableau), `comptesJerome` (COMPTES_BASE).
 * Rend `{ actions, prefixe, ecranSeulement: true, executer(appelant, demande), essayer, marquer, annuler }` ; `appelant` = { voie, email } remis par la porte.
 */
export function creerServiceReglesBloc({ lireConfiguration, ouvrirConnexion, comptesTitulaires = [], comptesJerome = [], maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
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
  // 109 : un refus du cadenas pendant l'ordre « toutes restantes » = la base a changé entre la liste et l'écriture (refais l'essai).
  const PERIME_RESTANTES = new Set(['marque_facture_refusee', 'marque_deja_traitee', 'marque_facture_test', 'marque_deja_posee', 'marque_sans_agence']);
  function enRefus(e, restantes = false) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (restantes && (e?.code === '42501' || (e?.code === 'P0001' && ['marque_facture_non_acceptee', 'marque_facture_avec_cases'].includes(e.detail)))) return refus(503, 'restantes_non_installe');
    if (restantes && e?.code === 'P0001' && PERIME_RESTANTES.has(e.detail)) return refus(409, 'essai_perime');
    if (e?.code === '42P01' || e?.code === '42883') return refus(503, 'non_installe');
    if (e?.code === 'P0001') {
      const d = typeof e.detail === 'string' ? e.detail : '';
      if (d === 'essai_perime') return refus(409, 'essai_perime');
      if (d === 'essai_obligatoire') return refus(400, 'essai_obligatoire');
      if (d === 'filtre_invalide') return refus(400, 'filtre_invalide');
      if (d === 'marque_voie_refusee') return refus(403, 'voie_refusee');
    }
    if (e?.code === '23514' || e?.code === '22P02' || e?.code === '22007' || e?.code === '22008') return refus(400, 'demande_invalide');
    return refus(500, 'echec');
  }
  /** Le filtre FERMÉ : la date OU « toutes restantes » (un seul des deux, obligatoire), le fournisseur (facultatif) ; rien d'autre (contrôlé dans executer). */
  function filtre(d) {
    const avecDate = d.acceptee_avant !== undefined;
    const avecRestantes = d.toutes_restantes !== undefined;
    if (avecDate && avecRestantes) throw refus(400, 'filtres_exclusifs');
    if (avecRestantes) { if (d.toutes_restantes !== true) throw refus(400, 'filtre_invalide'); } else if (!dateValide(d.acceptee_avant)) throw refus(400, 'filtre_invalide');
    const four = d.fournisseur_id === undefined || d.fournisseur_id === null ? null : d.fournisseur_id;
    if (four !== null && (typeof four !== 'string' || !UUID.test(four))) throw refus(400, 'filtre_invalide');
    return { restantes: avecRestantes, date: avecRestantes ? null : d.acceptee_avant, four };
  }
  const installe = async (cx, restantes = false) => {
    if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
    if (restantes && !(await cx.interroger(SQL_INSTALLE_RESTANTES)).rows[0]?.installe) throw refus(503, 'restantes_non_installe');
  };

  /** L'ESSAI : transaction en lecture seule (3e argument `true`) : rien ne peut s'écrire. */
  async function essayer(appelant, d = {}) {
    const utilisateur = await exigerJerome(appelant);
    const { restantes, date, four } = filtre(d);
    const config = await configuration();
    return acces.dansTransaction(config, { voie: 'navigateur', utilisateur }, true, async (cx) => {
      await installe(cx, restantes);
      if (restantes) {
        const r = (await cx.interroger(SQL_ESSAYER_RESTANTES, [four])).rows[0]?.r ?? {};
        return { nombre: Number(r.nombre ?? 0), acceptees: Number(r.acceptees ?? 0), a_valider: Number(r.a_valider ?? 0), sans_agence: Number(r.sans_agence ?? 0), empreinte: r.empreinte ?? null };
      }
      const r = (await cx.interroger(SQL_ESSAYER, [date, four])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), empreinte: r.empreinte ?? null };
    });
  }

  /** L'ORDRE : l'empreinte de l'essai est obligatoire. */
  async function marquer(appelant, d = {}) {
    const utilisateur = await exigerJerome(appelant);
    const { restantes, date, four } = filtre(d);
    const empreinte = d.empreinte === undefined || d.empreinte === null ? null : d.empreinte;
    if (empreinte === null) throw refus(400, 'essai_obligatoire');
    if (typeof empreinte !== 'string' || !/^[0-9a-f]{32}$/.test(empreinte)) throw refus(400, 'demande_invalide');
    const config = await configuration();
    return acces.dansTransaction(config, { voie: 'navigateur', utilisateur }, false, async (cx) => {
      await installe(cx, restantes);
      const r = (await cx.interroger(restantes ? SQL_MARQUER_RESTANTES : SQL_MARQUER, restantes ? [four, empreinte] : [date, four, empreinte])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), empreinte: r.empreinte ?? null, lot_id: r.lot_id ?? null };
    });
  }

  async function annuler(appelant, d = {}) {
    const utilisateur = await exigerJerome(appelant);
    if (typeof d.lot_id !== 'string' || !UUID.test(d.lot_id)) throw refus(400, 'demande_invalide');
    const config = await configuration();
    return acces.dansTransaction(config, { voie: 'navigateur', utilisateur }, false, async (cx) => {
      await installe(cx);
      const r = (await cx.interroger(SQL_ANNULER, [d.lot_id])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), lot_id: d.lot_id };
    });
  }

  const ACTIONS = Object.freeze({ [ACTION_ESSAYER]: essayer, [ACTION_MARQUER]: marquer, [ACTION_ANNULER]: annuler });
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'regles_bloc', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      await exigerJerome(appelant);   // EN PREMIER : rien n'est dit de la demande à qui n'est pas Jérôme
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (!Object.hasOwn(CLES, d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, d.action === ACTION_ANNULER ? 'demande_invalide' : 'filtre_invalide');
      const r = await ACTIONS[d.action](appelant, d);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e, d.toutes_restantes === true && d.acceptee_avant === undefined);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_REGLES_BLOC, prefixe: PREFIXE_REGLES_BLOC, ecranSeulement: true, executer, essayer, marquer, annuler };
}
