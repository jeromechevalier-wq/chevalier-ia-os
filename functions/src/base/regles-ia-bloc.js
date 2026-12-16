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
//      « Traitée », même sans BL ni chantier, MAIS seulement si son agence est connue (décision du 16/12) ; les factures sans agence sont exclues et comptées
//      à part : l'essai rend aussi { acceptees, a_valider, sans_agence }. L'empreinte porte sur la liste entière : une facture arrivée entre l'essai et l'ordre
//      fait refuser l'ordre. Sans la migration 109 : refus « restantes_non_installe » (l'ancien filtre marche toujours).
//  `fournisseur_id` (facultatif) va avec l'un ou l'autre.
// Filtre par date (dans la base) : facture acceptée avant la date, hors factures de test, sans ligne de cases, sans marque `poser` en vigueur, fournisseur lu par fournisseur_facture_ia.
// JÉRÔME SEUL, vérifié EN PREMIER dans chaque action (avant même la forme de la demande) : voie de l'écran ET e-mail (remis par la porte, jamais lu dans le corps) dans
// `comptesTitulaires` (comptes_jerome_seul de la fiche de la maison) OU `comptesJerome` (COMPTES_BASE). Refus à toute autre personne, à n8n, à un assistant.
// Pas de mécanisme « à blanc » ici : l'essai est sa propre action, en lecture seule.
// Le journal du serveur ne reçoit ni e-mail ni identifiant : { action, statut, code, dureeMs } seulement.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (la base d'un espace n'y existe pas).
// PAR L'ASSISTANT (migration 112, décision de Jérôme du 16/12/2026 : pas d'écran, l'ordre se fait en discutant avec l'assistant) : `executerAssistant(appelant, demande)`, appelé DANS LE
// PROCESSUS du serveur MCP (base/assistant-achats.js), jamais par la route HTTP de la porte (`executer` reste « écran seulement », comme `essayer`, `marquer`, `annuler`). Contrôles, dans
// cet ordre, AVANT la forme de la demande et avant la base : voie `assistant_claude` ou `assistant_chatgpt` (l'assistant générique, n8n, les robots, l'écran : refusés) ; e-mail dans
// `comptesJerome` SEUL (COMPTES_BASE ; jamais `comptesTitulaires`) ; profil d'écriture pour lancer et annuler ; le mot OUI de la personne et le nombre annoncé pour lancer, le mot OUI pour
// annuler. Le nombre réellement marqué est comparé au nombre annoncé DANS la transaction d'écriture (différent : tout est annulé). Un verrou de transaction empêche deux ordres en même
// temps. La base note la personne et « par où » (assistant:claude, assistant:chatgpt). Sans 112 (ou cadenas remis par un rejeu de 104 ou 109) : « pas encore installé ».
import { ErreurPorte } from './porte-requetes.js';
import { creerAccesBase, ConfigurationAbsente, PAR_OU } from './porte-base.js';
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
  // 112 : l'ordre par l'assistant.
  profil_insuffisant: 'Ton assistant est connecté en lecture seule : cet ordre demande l\'accès en écriture.',
  confirmation_obligatoire: 'Demande d\'abord OUI à la personne, après lui avoir annoncé le nombre de factures.',
  nombre_different: 'Le nombre annoncé ne correspond pas à l\'essai : refais l\'essai et annonce le bon nombre. Rien n\'a été écrit.',
  assistant_non_installe: 'L\'ordre en bloc par l\'assistant n\'est pas encore installé dans cette base.',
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
// 112 : l'ordre par l'assistant. Installée = le cadenas accepte assistant:claude ET porte peut appeler les deux lectures (112-revenir retire l'un et l'autre).
export const SQL_INSTALLE_ASSISTANT = "select case when to_regprocedure('public.compter_exclues_bloc_restantes_ia(uuid)') is null or to_regprocedure('public.lots_traitee_ia_bloc(integer)') is null then false "
  + "else has_function_privilege('public.compter_exclues_bloc_restantes_ia(uuid)', 'execute') and has_function_privilege('public.lots_traitee_ia_bloc(integer)', 'execute') "
  + "and position('assistant:claude' in pg_get_functiondef('public.marques_traitee_ia_garde()'::regprocedure)) > 0 end as installe";
export const SQL_EXCLUES = 'select public.compter_exclues_bloc_restantes_ia($1::uuid) as r';
export const SQL_LOTS = 'select l.lot_id, l.motif, l.pose_le, l.pose_par, l.par_ou, l.factures, l.en_vigueur from public.lots_traitee_ia_bloc($1::integer) l';
/** Deux ordres en même temps (l'assistant qui réessaie après un délai dépassé) : le second attend la fin du premier, puis relit la liste (empreinte différente : refusé). Même forme que 104. */
export const SQL_VERROU_BLOC = "select pg_advisory_xact_lock(hashtextextended('marques_traitee_ia_bloc|' || coalesce(public.espace_courant(), ''), 0))";
const VOIES_ASSISTANT_BLOC = Object.freeze(['assistant_claude', 'assistant_chatgpt']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);
const LOTS_LISTES = 5;
/** Les clés fermées de l'assistant : celles de l'écran, plus le OUI de la personne (et le nombre annoncé pour lancer). */
const CLES_ASSISTANT = Object.freeze({
  [ACTION_ESSAYER]: CLES[ACTION_ESSAYER],
  [ACTION_MARQUER]: Object.freeze([...CLES[ACTION_MARQUER], 'confirmation', 'nombre_annonce']),
  [ACTION_ANNULER]: Object.freeze([...CLES[ACTION_ANNULER], 'confirmation']),
});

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
  function enRefus(e, restantes = false, assistant = false) {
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
      if (d === 'marque_voie_refusee') return assistant ? refus(503, 'assistant_non_installe') : refus(403, 'voie_refusee');   // 112 : le cadenas « écran seul » remis par un rejeu
      if (d === 'marque_deja_posee') return refus(409, 'essai_perime');   // filtre par date : une facture marquée entre la liste et l'écriture (refais l'essai)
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
  const installeAssistant = async (cx) => {
    if (!(await cx.interroger(SQL_INSTALLE_ASSISTANT)).rows[0]?.installe) throw refus(503, 'assistant_non_installe');
  };
  const installe = async (cx, restantes = false) => {
    if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
    if (restantes && !(await cx.interroger(SQL_INSTALLE_RESTANTES)).rows[0]?.installe) throw refus(503, 'restantes_non_installe');
  };

  /** L'ESSAI : transaction en lecture seule (3e argument `true`) : rien ne peut s'écrire. `voie` = celle de l'appelant déjà contrôlé ; `assistant` : en plus, les exclues et les lots (112). */
  async function faireEssai(voie, utilisateur, d, assistant = false) {
    const { restantes, date, four } = filtre(d);
    const config = await configuration();
    return acces.dansTransaction(config, { voie, utilisateur }, true, async (cx) => {
      await installe(cx, restantes);
      if (assistant) await installeAssistant(cx);
      let r;
      if (restantes) {
        const x = (await cx.interroger(SQL_ESSAYER_RESTANTES, [four])).rows[0]?.r ?? {};
        r = { nombre: Number(x.nombre ?? 0), acceptees: Number(x.acceptees ?? 0), a_valider: Number(x.a_valider ?? 0), sans_agence: Number(x.sans_agence ?? 0), empreinte: x.empreinte ?? null };
      } else {
        const x = (await cx.interroger(SQL_ESSAYER, [date, four])).rows[0]?.r ?? {};
        r = { nombre: Number(x.nombre ?? 0), empreinte: x.empreinte ?? null };
      }
      if (!assistant) return r;
      if (restantes) {
        const x = (await cx.interroger(SQL_EXCLUES, [four])).rows[0]?.r ?? {};
        r.exclues = { refusees: Number(x.refusees ?? 0), test: Number(x.test ?? 0), deja_traitees: Number(x.deja_traitees ?? 0) };
      }
      r.lots = (await cx.interroger(SQL_LOTS, [LOTS_LISTES])).rows.map((l) => ({
        lot_id: l.lot_id ?? null, motif: l.motif ?? null, pose_le: l.pose_le instanceof Date ? l.pose_le.toISOString() : (l.pose_le ?? null), pose_par: l.pose_par ?? null,
        par_ou: l.par_ou ?? null, factures: Number(l.factures ?? 0), en_vigueur: Number(l.en_vigueur ?? 0),
      }));
      return r;
    });
  }

  /** L'ORDRE : l'empreinte de l'essai est obligatoire ; verrou de transaction pour toutes les voies. `assistant` : { nombreAnnonce, avantEcriture } (nombre comparé dans la transaction, 112 exigée). */
  async function faireMarquer(voie, utilisateur, d, assistant = null) {
    const { restantes, date, four } = filtre(d);
    const empreinte = d.empreinte === undefined || d.empreinte === null ? null : d.empreinte;
    if (empreinte === null) throw refus(400, 'essai_obligatoire');
    if (typeof empreinte !== 'string' || !/^[0-9a-f]{32}$/.test(empreinte)) throw refus(400, 'demande_invalide');
    if (assistant) await assistant.avantEcriture();   // plafonds du jeton : après TOUS les contrôles, avant d'ouvrir la base (un refus ne consomme rien)
    const config = await configuration();
    return acces.dansTransaction(config, { voie, utilisateur }, false, async (cx) => {
      await installe(cx, restantes);
      if (assistant) await installeAssistant(cx);
      await cx.interroger(SQL_VERROU_BLOC);   // toutes les voies (écran, script, assistant) : deux ordres ne s'écrivent jamais en même temps
      const r = (await cx.interroger(restantes ? SQL_MARQUER_RESTANTES : SQL_MARQUER, restantes ? [four, empreinte] : [date, four, empreinte])).rows[0]?.r ?? {};
      const nombre = Number(r.nombre ?? 0);
      if (assistant && nombre !== assistant.nombreAnnonce) throw refus(409, 'nombre_different');   // levé DANS la transaction : retour en arrière, rien d'écrit
      return { nombre, empreinte: r.empreinte ?? null, lot_id: r.lot_id ?? null };
    });
  }

  async function faireAnnuler(voie, utilisateur, d, assistant = null) {
    if (typeof d.lot_id !== 'string' || !UUID.test(d.lot_id)) throw refus(400, 'demande_invalide');
    if (assistant) await assistant.avantEcriture();
    const config = await configuration();
    return acces.dansTransaction(config, { voie, utilisateur }, false, async (cx) => {
      await installe(cx);
      if (assistant) await installeAssistant(cx);
      await cx.interroger(SQL_VERROU_BLOC);   // toutes les voies
      const r = (await cx.interroger(SQL_ANNULER, [d.lot_id])).rows[0]?.r ?? {};
      return { nombre: Number(r.nombre ?? 0), lot_id: d.lot_id };
    });
  }

  // L'écran : Jérôme d'abord (voie de l'écran), puis la même action. Signatures et comportement d'avant (les tests de R1 et OB appellent ces trois fonctions directement).
  async function essayer(appelant, d = {}) { return faireEssai('navigateur', await exigerJerome(appelant), d); }
  async function marquer(appelant, d = {}) { return faireMarquer('navigateur', await exigerJerome(appelant), d); }
  async function annuler(appelant, d = {}) { return faireAnnuler('navigateur', await exigerJerome(appelant), d); }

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

  /** 112 : l'assistant. Voie d'un assistant NOMMÉ, puis l'identité de Jérôme (COMPTES_BASE seul), AVANT la forme de la demande. Rend l'e-mail en minuscules. */
  async function exigerJeromeAssistant(appelant) {
    if (!VOIES_ASSISTANT_BLOC.includes(appelant?.voie)) throw refus(403, 'voie_refusee');
    const email = qui(appelant);
    if (!email.includes('@')) throw refus(403, 'reserve_jerome');
    let ok = false;
    try { ok = await emailDans(comptesJerome, email, 'normalisee'); } catch { ok = false; }   // liste illisible = personne : refus
    if (ok !== true) throw refus(403, 'reserve_jerome');
    return email;
  }
  /**
   * L'ordre par l'assistant (serveur MCP, dans ce processus) : `appelant` = { voie, email, profil, avantEcriture? } ; `demande` = { action, …clés de l'écran, confirmation?, nombre_annonce? }.
   * `avantEcriture` (plafonds du jeton) n'est appelé que pour lancer et annuler, après tous les contrôles et avant d'ouvrir la base ; jamais pour l'essai.
   */
  async function executerAssistant(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const parOu = typeof appelant?.voie === 'string' && Object.hasOwn(PAR_OU, appelant.voie) ? PAR_OU[appelant.voie] : '-';
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'regles_bloc', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut, par_ou: parOu });
    try {
      const utilisateur = await exigerJeromeAssistant(appelant);   // EN PREMIER : rien n'est dit de la demande à qui n'est pas Jérôme
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (!Object.hasOwn(CLES_ASSISTANT, d.action)) throw refus(400, 'demande_invalide');
      const ecriture = d.action !== ACTION_ESSAYER;
      if (!(ecriture ? PROFILS_ECRITURE : PROFILS_LECTURE).includes(appelant?.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
      if (Object.keys(d).some((k) => !CLES_ASSISTANT[d.action].includes(k))) throw refus(400, d.action === ACTION_ANNULER ? 'demande_invalide' : 'filtre_invalide');
      if (ecriture && d.confirmation !== 'OUI') throw refus(400, 'confirmation_obligatoire');
      if (d.action === ACTION_MARQUER && !(Number.isInteger(d.nombre_annonce) && d.nombre_annonce >= 1)) throw refus(400, 'demande_invalide');
      const avantEcriture = typeof appelant?.avantEcriture === 'function' ? appelant.avantEcriture : async () => {};
      const voie = appelant.voie;
      let r;
      if (d.action === ACTION_ESSAYER) r = await faireEssai(voie, utilisateur, d, true);
      else if (d.action === ACTION_MARQUER) r = { ...(await faireMarquer(voie, utilisateur, d, { nombreAnnonce: d.nombre_annonce, avantEcriture })), par_ou: parOu };
      else r = await faireAnnuler(voie, utilisateur, d, { avantEcriture });
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e, d.toutes_restantes === true && d.acceptee_avant === undefined, true);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_REGLES_BLOC, prefixe: PREFIXE_REGLES_BLOC, ecranSeulement: true, executer, executerAssistant, essayer, marquer, annuler };
}
