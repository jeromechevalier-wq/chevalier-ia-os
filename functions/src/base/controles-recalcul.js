// A1b (statut des contrôles des factures, brief « STATUT-CONTROLES-FACTURES » §3.3) : le statut rangé par 138 reste à jour. Trois entrées, un seul calcul (celui de l'écran,
// calculerParDefaut de controles-factures.js) :
//  1. APRÈS UNE ÉCRITURE DE L'ÉCRAN (porte-base.js, brancherApresEcriture ; branché sur la seule fonction basePorte) : s'il reste une demande dans la file, le serveur la traite
//     dans une 2e transaction, voie « routine », AVANT de répondre (rien ne continue après la réponse : ni verrou ni transaction). Pour que l'écriture n'attende pas :
//     rien au-delà de SEUIL_APRES_ECRITURE factures (la demande reste pour l'ouverture), au plus un calcul par PAUSE_MS (un lot ne paie pas à chaque fois), on passe son tour
//     si un autre calcule, et un échec met le calcul en pause (doublée à chaque échec, PAUSE_MAX_MS au plus). L'échec est avalé : la réponse de l'écriture ne change pas.
//  2. À L'OUVERTURE : action `recalculer_controles` de la porte (écran seulement, tout membre de l'espace, lecteur compris : elle ne choisit rien). La liste des Factures le demande à son ouverture (A2a), sans lire le statut.
//  3. LA NUIT : `controleDeNuit` recalcule à blanc, COMPARE au statut rangé et SIGNALE (journal en erreur, des nombres seulement). Il ne range aucun statut et ne vide pas la file :
//     réparer en silence cacherait un événement oublié. Pas d'e-mail : l'envoi du serveur est réservé à celui du lundi de la Trésorerie (tresorerie-courriel-envoi.js).
// Une facture est ÉCRITE si sa pastille, son état, sa clé ou la version des règles change (LIMITE_ECRITURES par passage) ; une demande n'est close que si tout ce qu'elle touche
// est à jour. Une lecture en échec arrête le calcul (jamais un statut d'après des données partielles) : la demande reste. Base sans 138, module Achats éteint : rien, sans erreur.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { clientServeur } from './compteurs-menu.js';
import {
  calculerParDefaut, surveillerLectures, empreinteIdentite, MESSAGE_ACCES_REFUSE, MESSAGE_SOUCI, MESSAGE_PAS_BRANCHEE, MESSAGE_LECTURE_PARTIELLE, MESSAGE_IDENTITE,
  SQL_VERROU_CALCUL, SQL_NOTER_EMPREINTE, SQL_PRENDRE, SQL_ECRIRE, SQL_CLORE, SQL_RETIRER, DEMANDES_MAX,
} from './controles-factures.js';
import { lignesDeStatut, enPaquets, VERSION_REGLE, identiteDestinataire, IDENTITE_ILLISIBLE, ErreurLecturePartielle }
  from '../../partage/modules/achatsfactures/statut-controles.js';
import { cleNomFournisseur, numerosDe, numerosSansSiren } from '../../partage/modules/achatsfactures/controles.js';
import { cleFournisseurControles } from '../../partage/modules/achatsfactures/pastilles.js';
import { MARQUE_LECTURE_DIFFEREE } from '../../partage/modules/achatsfactures/logique.js';

export const ACTION_RECALCULER = 'recalculer_controles';
/** Au plus ce nombre de factures écrites (ou retirées) par passage ; le reste attend le passage suivant. */
export const LIMITE_ECRITURES = 200;
/** Le temps que l'ouverture attend au plus son tour quand un autre calcule. */
export const BUDGET_MS = 2000;
/** Au-delà de ce nombre de factures dans la base, une écriture ne calcule pas : la personne n'attend pas un calcul complet. */
export const SEUIL_APRES_ECRITURE = 300;
/** Au plus un calcul d'après écriture par période, par base et par processus. */
export const PAUSE_MS = 30_000;
/** Après un échec : première pause, doublée à chaque nouvel échec, sans dépasser PAUSE_MAX_MS. */
export const PAUSE_ECHEC_MS = 60_000;
export const PAUSE_MAX_MS = 3_600_000;
/** Une instance figée au milieu d'un calcul rend son verrou : la base coupe la transaction inactive. */
export const INACTIVITE_CALCUL_MS = 5000;
export const ANCIENNE_DEMANDE_MS = 24 * 3600 * 1000;
export const MODULE_ACHATS = 'achatsfactures';
export const MESSAGE_ALERTE_NUIT = 'Achats : le statut des contrôles des factures demande une vérification.';

const ROBOT = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
export const SQL_DELAI_VERROU = "select set_config('lock_timeout', $1, true)";
export const SQL_ATTENTE = 'select exists (select 1 from public.factures_controles_a_refaire where archive_le is null) as oui, (select count(*)::int from (select 1 from public.factures_identite limit $1) f) as factures';
export const SQL_ESSAI_VERROU = "select pg_try_advisory_xact_lock(hashtextextended('factures_controles_calcul:' || $1, 0)) as pris";
export const SQL_DELAI_INACTIVE = "select set_config('idle_in_transaction_session_timeout', $1, true)";
export const SQL_DEMANDES = 'select id, numero, portee, cle, facture_id, demande_le from public.factures_controles_a_refaire where archive_le is null order by numero';
export const SQL_RANGEES = 'select facture_id, cle, etat, nb_anomalies, nb_a_verifier, pastille, version_regle from public.factures_controles where archive_le is null';

/** Le même JSON quel que soit l'ordre des clés (jsonb les range à sa façon). */
const canonique = (v) => (Array.isArray(v) ? `[${v.map(canonique).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonique(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));

export const statutDiffere = (rangee, ligne) => !rangee || rangee.version_regle !== ligne.version_regle || rangee.etat !== ligne.etat || rangee.cle !== ligne.cle
  || rangee.nb_anomalies !== ligne.nb_anomalies || rangee.nb_a_verifier !== ligne.nb_a_verifier || canonique(rangee.pastille) !== canonique(ligne.pastille);

const ajouter = (map, cle, id) => { if (cle) (map.get(cle) ?? map.set(cle, new Set()).get(cle)).add(id); };

/**
 * Les factures que touche chaque demande (fonction pure) : « toutes » ; « fournisseur » : sa clé ; « facture » : la facture, son groupe (ancienne clé du statut rangé et clé
 * d'aujourd'hui ; sans SIREN sur la facture, aussi les voisines de même nom), les factures sans SIREN qui portent un de ses numéros, et celles dont la pastille la cite.
 */
export function ciblesDesDemandes({ liste, lignes, rangees }) {
  const facture = new Map((liste ?? []).map((f) => [f.id, f]));
  const rangee = new Map((rangees ?? []).map((r) => [r.facture_id, r]));
  const parCle = new Map();
  const sansSiren = new Map();
  const citees = new Map();
  const clesDe = (f) => {
    const nom = f.fournisseur_siren ? '' : cleNomFournisseur(f.fournisseur);
    return [cleFournisseurControles(f), ...(nom ? [`n:${nom}`] : [])];
  };
  for (const f of facture.values()) {
    for (const c of clesDe(f)) ajouter(parCle, c, f.id);
    for (const n of numerosSansSiren(f)) ajouter(sansSiren, n, f.id);
  }
  for (const r of rangee.values()) ajouter(parCle, r.cle, r.facture_id);
  for (const l of [...rangee.values(), ...(lignes ?? [])]) for (const p of l.pastille?.points ?? []) ajouter(citees, p.autre, l.facture_id);
  const toutes = new Set([...(lignes ?? []).map((l) => l.facture_id), ...rangee.keys()]);
  return (demande) => {
    if (demande.portee === 'toutes') return toutes;
    if (demande.portee === 'fournisseur') {
      const cibles = new Set(parCle.get(demande.cle) ?? []);
      for (const id of [...cibles]) {
        const nom = cleNomFournisseur(facture.get(id)?.fournisseur);
        if (nom) for (const x of parCle.get(`n:${nom}`) ?? []) cibles.add(x);
      }
      return cibles;
    }
    const id = demande.facture_id;
    const cibles = new Set([id]);
    const f = facture.get(id);
    const cles = new Set([...(f ? clesDe(f) : []), ...(rangee.has(id) ? [rangee.get(id).cle] : [])]);
    for (const c of cles) for (const x of parCle.get(c) ?? []) cibles.add(x);
    if (f) for (const n of numerosDe(f)) for (const x of sansSiren.get(n) ?? []) cibles.add(x);
    // Les factures sans SIREN de même nom : « fournisseur reconnu au seul nom » dépend d'une facture qui, elle, a un SIREN.
    const nom = f ? cleNomFournisseur(f.fournisseur) : '';
    if (nom) for (const x of parCle.get(`n:${nom}`) ?? []) cibles.add(x);
    for (const x of citees.get(id) ?? []) cibles.add(x);
    return cibles;
  };
}

/** Ce qu'il faut faire pour une facture : ranger sa ligne, retirer le statut d'une facture décidée, ou rien. Une facture absente de la liste n'est jamais retirée par déduction. */
function gesteDe(id, { facture, ligne, rangee }) {
  const l = ligne.get(id);
  if (l) return statutDiffere(rangee.get(id), l) ? 'ranger' : null;
  return rangee.has(id) && facture.has(id) && facture.get(id).statut !== 'a_valider' ? 'retirer' : null;
}
const index = ({ liste, lignes, rangees }) => ({
  facture: new Map((liste ?? []).map((f) => [f.id, f])),
  ligne: new Map((lignes ?? []).map((l) => [l.facture_id, l])),
  rangee: new Map((rangees ?? []).map((r) => [r.facture_id, r])),
});

/**
 * Le plan d'un passage (fonction pure) : { aRanger: [lignes], aRetirer: [ids], closes: [ids de demandes], traitees, restantes }. Les demandes les plus anciennes d'abord ;
 * au plus `limite` factures changées ; la place qui reste rafraîchit la date de calcul des factures touchées mais inchangées.
 */
export function planifierRecalcul({ demandes, liste, lignes, rangees, limite = LIMITE_ECRITURES }) {
  const cibles = ciblesDesDemandes({ liste, lignes, rangees });
  const i = index({ liste, lignes, rangees });
  const changes = new Map();
  const touchees = new Set();
  const parDemande = [...(demandes ?? [])].sort((a, b) => Number(a.numero) - Number(b.numero)).map((d) => {
    const besoins = [];
    for (const id of cibles(d)) {
      touchees.add(id);
      const g = gesteDe(id, i);
      if (g) { besoins.push(id); changes.set(id, g); }
    }
    return { id: d.id, besoins };
  });
  const retenus = new Set([...changes.keys()].slice(0, limite));
  const inchangees = [...touchees].filter((id) => i.ligne.has(id) && !changes.has(id)).slice(0, limite - retenus.size);
  return {
    aRanger: [...[...retenus].filter((id) => changes.get(id) === 'ranger'), ...inchangees].map((id) => i.ligne.get(id)),
    aRetirer: [...retenus].filter((id) => changes.get(id) === 'retirer'),
    closes: parDemande.filter((d) => d.besoins.every((id) => retenus.has(id))).map((d) => d.id),
    traitees: retenus.size,
    restantes: changes.size - retenus.size,
  };
}

/**
 * La comparaison de la nuit (fonction pure) : ce qu'aucune demande en attente n'explique. { controlees, ecarts, manquants, en_trop, en_attente, demandes_anciennes }.
 * Les factures en lecture différée sont laissées de côté : leur pastille dépend de l'heure.
 */
export function comparerStatuts({ demandes, liste, lignes, rangees, maintenant }) {
  const cibles = ciblesDesDemandes({ liste, lignes, rangees });
  const i = index({ liste, lignes, rangees });
  const attente = new Set();
  for (const d of demandes ?? []) for (const id of cibles(d)) attente.add(id);
  const n = { controlees: (lignes ?? []).length, ecarts: 0, manquants: 0, en_trop: 0, en_attente: 0,
    demandes_anciennes: (demandes ?? []).filter((d) => maintenant - new Date(d.demande_le).getTime() > ANCIENNE_DEMANDE_MS).length };
  for (const id of new Set([...i.ligne.keys(), ...i.rangee.keys()])) {
    const g = gesteDe(id, i);
    if (attente.has(id)) { if (g) n.en_attente += 1; continue; }
    if (!g || i.facture.get(id)?.extraction_erreur === MARQUE_LECTURE_DIFFEREE) continue;
    if (g === 'retirer') n.en_trop += 1; else if (i.rangee.has(id)) n.ecarts += 1; else n.manquants += 1;
  }
  return n;
}

const NOMBRES = Object.freeze(['traitees', 'restantes', 'controlees', 'ecarts', 'manquants', 'en_trop', 'en_attente', 'demandes_anciennes', 'dureeMs']);
const CODES = Object.freeze(['action', 'motif', 'code']);
/** Une ligne du journal du serveur, en liste blanche : nombres et codes simples seulement. */
export function ligneDeJournalRecalcul(entree) {
  const erreur = entree?.severity === 'ERROR';
  const ligne = { severity: erreur ? 'ERROR' : 'INFO', message: erreur ? MESSAGE_ALERTE_NUIT : 'statut des contrôles des factures' };
  for (const c of CODES) if (typeof entree?.[c] === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(entree[c])) ligne[c] = entree[c];
  for (const c of NOMBRES) if (Number.isSafeInteger(entree?.[c]) && entree[c] >= 0) ligne[c] = entree[c];
  return JSON.stringify(ligne);
}

const installe = (cat) => Boolean(cat?.relations?.get('factures_controles_etat'));
const ZERO = Object.freeze({ traitees: 0, restantes: 0 });

/**
 * Le service. Injecté : lireConfiguration, ouvrirConnexion, lireIdentite (lireIdentiteAchats), lireModulesActifs (lève si la fiche est illisible : on continue), maintenant,
 * journal, calculer (remplacé seulement dans les tests), budgetMs, limite, seuil, pauseMs.
 * Rend le service d'écran (`executer`, action `recalculer_controles`), `apresEcriture({ config, dansTransaction, appelant })` et `controleDeNuit()`.
 */
export function creerServiceRecalculControles({ lireConfiguration, ouvrirConnexion, lireIdentite, lireModulesActifs = null, maintenant = () => Date.now(), journal = () => {},
  calculer = calculerParDefaut, budgetMs = BUDGET_MS, limite = LIMITE_ECRITURES, seuil = SEUIL_APRES_ECRITURE, pauseMs = PAUSE_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const enCours = new Set(); // base et espace : un calcul d'après écriture à la fois dans ce processus
  const pauses = new Map(); // base et espace → { jusqua, echecs }

  async function moduleEteint() {
    if (!lireModulesActifs) return false;
    try {
      const modules = await lireModulesActifs();
      return Array.isArray(modules) && !modules.includes(MODULE_ACHATS);
    } catch { return false; }
  }

  /** L'identité attendue ; une lecture en échec ou incomplète = null : aucun statut n'est rangé d'après une identité partielle. */
  async function identiteSure() {
    try {
      const { fiche = null, ancien = null, incomplet = false } = (await lireIdentite?.()) ?? {};
      if (incomplet) return null;
      return { identite: identiteDestinataire(fiche, ancien) ?? null };
    } catch { return null; }
  }

  /** La liste et ses pastilles, en mode strict : une lecture avalée en panne arrête tout. */
  async function calculerStrict(cx, cat, identite) {
    const brut = clientServeur(cx, cat);
    const { client, pannes } = surveillerLectures(brut);
    let calcul;
    try { calcul = await calculer(client, identite ?? null); } finally { await brut.fermer(); }
    if (pannes.size) throw new ErreurLecturePartielle([...pannes].sort().join(', '));
    return { liste: calcul.liste, lignes: lignesDeStatut(calcul.liste, calcul.pastilles, VERSION_REGLE) };
  }

  /** Traite la file, dans UNE transaction d'écriture. `raison` : apres_ecriture (passe son tour si un autre calcule) ou ouverture (attend son tour). null : rien n'a été tenté. */
  async function recalculer(config, dansTransaction, raison) {
    if (await moduleEteint()) return null;
    const sure = await identiteSure();
    if (!sure) throw new ErreurPorte(503, 'identite_illisible', MESSAGE_IDENTITE);
    return dansTransaction(config, ROBOT, false, async (cx, cat) => {
      if (!installe(cat)) return { ...ZERO };
      await cx.interroger(SQL_DELAI_INACTIVE, [String(INACTIVITE_CALCUL_MS)]);
      if (raison === 'apres_ecriture') {
        if ((await cx.interroger(SQL_ESSAI_VERROU, [config.espace])).rows[0]?.pris !== true) return null;
      } else {
        // Attendre son tour, mais pas plus que le budget : la demande reste sinon pour le passage suivant.
        await cx.interroger(SQL_DELAI_VERROU, [String(budgetMs)]);
        await cx.interroger(SQL_VERROU_CALCUL, [config.espace]);
      }
      await cx.interroger(SQL_NOTER_EMPREINTE, [empreinteIdentite(sure.identite), VERSION_REGLE]);
      const demandes = (await cx.interroger(SQL_PRENDRE, [DEMANDES_MAX])).rows[0]?.r?.demandes ?? [];
      if (!demandes.length) return { ...ZERO };
      const calcul = await calculerStrict(cx, cat, sure.identite);
      const rangees = (await cx.interroger(SQL_RANGEES, [])).rows;
      const plan = planifierRecalcul({ demandes, ...calcul, rangees, limite });
      for (const paquet of enPaquets(plan.aRanger)) await cx.interroger(SQL_ECRIRE, [JSON.stringify(paquet), raison]);
      for (const paquet of enPaquets(plan.aRetirer)) await cx.interroger(SQL_RETIRER, [paquet]);
      if (plan.closes.length) await cx.interroger(SQL_CLORE, [plan.closes]);
      return { traitees: plan.traitees, restantes: plan.restantes };
    }, null, { sansSuite: true });
  }

  /**
   * La suite d'une écriture de l'écran, finie avant la réponse. Jamais pour n8n, un robot, une routine ou un assistant (leurs demandes restent dans la file). Ne lève jamais.
   */
  async function apresEcriture({ config, dansTransaction, appelant }) {
    if (appelant?.voie !== 'navigateur') return;
    const cle = `${config.instance}/${config.base}/${config.espace}`;
    const pause = pauses.get(cle);
    if (enCours.has(cle) || (pause && maintenant() < pause.jusqua)) return;
    enCours.add(cle);
    const debut = maintenant();
    const noter = (motif, extra = {}) => journal({ action: 'apres_ecriture', motif, dureeMs: maintenant() - debut, ...extra });
    try {
      const vu = await dansTransaction(config, ROBOT, true, async (cx, cat) => (installe(cat) ? (await cx.interroger(SQL_ATTENTE, [seuil + 1])).rows[0] : null));
      if (vu?.oui !== true) return;
      if (vu.factures > seuil) {
        pauses.set(cle, { jusqua: maintenant() + pauseMs, echecs: 0 });
        noter('differe');
        return;
      }
      const bilan = await recalculer(config, dansTransaction, 'apres_ecriture');
      if (!bilan) return;
      pauses.set(cle, { jusqua: maintenant() + pauseMs, echecs: 0 });
      noter('ok', bilan);
    } catch (e) {
      const echecs = (pause?.echecs ?? 0) + 1;
      pauses.set(cle, { jusqua: maintenant() + Math.min(PAUSE_ECHEC_MS * 2 ** (echecs - 1), PAUSE_MAX_MS), echecs });
      noter('echec', { code: String(e?.code ?? 'inconnu') });
    } finally { enCours.delete(cle); }
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (motif, extra = {}) => journal({ action: ACTION_RECALCULER, motif, dureeMs: maintenant() - debut, ...extra });
    const refuser = (e) => { noter('refus', { code: e.code }); throw e; };
    if (appelant?.voie !== 'navigateur' || typeof appelant.email !== 'string' || !appelant.email.includes('@')) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!demande || typeof demande !== 'object' || Array.isArray(demande) || Object.keys(demande).some((k) => k !== 'action')) refuser(new ErreurPorte(400, 'demande_invalide', 'Demande invalide : rien d’autre que l’action.'));
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }
    try {
      const bilan = (await recalculer(config, acces.dansTransaction, 'ouverture')) ?? { ...ZERO };
      noter('ok', bilan);
      return bilan;
    } catch (e) {
      if (e instanceof ErreurPorte) refuser(e);
      if (e instanceof ErreurLecturePartielle) refuser(new ErreurPorte(503, 'lecture_partielle', MESSAGE_LECTURE_PARTIELLE));
      refuser(new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
  }

  /** Ne lève jamais. Une ligne de journal par passage (ERREUR s'il y a un écart, une demande de plus de 24 h ou une panne) ; rien du tout sans base, sans 138 ou module éteint. */
  async function controleDeNuit() {
    const debut = maintenant();
    const sortie = (motif, severity = 'INFO', nombres = {}) => {
      journal({ severity, action: 'controle_de_nuit', motif, ...nombres, dureeMs: maintenant() - debut });
      return { motif, ...nombres };
    };
    if (await moduleEteint()) return { motif: 'module_absent' };
    let config;
    try { config = await lireConfiguration(); } catch (e) {
      return e instanceof ConfigurationAbsente ? { motif: 'pas_branchee' } : sortie('configuration_illisible', 'ERROR');
    }
    try {
      if (!(await acces.dansTransaction(config, ROBOT, true, async (cx, cat) => installe(cat)))) return { motif: 'pas_installe' };
      const sure = await identiteSure();
      if (!sure) return sortie('identite_illisible', 'ERROR');
      // L'identité de l'entreprise (ou la version des règles) a changé : une demande « toutes », que la prochaine écriture ou ouverture traitera.
      await acces.dansTransaction(config, ROBOT, false, async (cx) => { await cx.interroger(SQL_NOTER_EMPREINTE, [empreinteIdentite(sure.identite), VERSION_REGLE]); }, null, { sansSuite: true });
      const nombres = await acces.dansTransaction(config, ROBOT, true, async (cx, cat) => {
        const demandes = (await cx.interroger(SQL_DEMANDES, [])).rows;
        const rangees = (await cx.interroger(SQL_RANGEES, [])).rows;
        return comparerStatuts({ demandes, rangees, ...(await calculerStrict(cx, cat, sure.identite)), maintenant: maintenant() });
      }, null, { repeatableRead: true });
      const alerte = nombres.ecarts + nombres.manquants + nombres.en_trop + nombres.demandes_anciennes > 0;
      return sortie(alerte ? 'ecart' : 'ok', alerte ? 'ERROR' : 'INFO', nombres);
    } catch (e) {
      return sortie(e instanceof ErreurLecturePartielle ? 'lecture_partielle' : e instanceof ErreurConnexionBase ? 'base_injoignable' : 'panne', 'ERROR', { code: String(e?.code ?? 'inconnu') });
    }
  }

  return { prefixe: ACTION_RECALCULER, ecranSeulement: true, executer, actions: Object.freeze([ACTION_RECALCULER]), apresEcriture, controleDeNuit };
}
