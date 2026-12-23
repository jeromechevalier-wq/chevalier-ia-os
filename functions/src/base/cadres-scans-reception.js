// T56 (23/12/2026, décision du propriétaire) : les CADRES JAUNES D'UN SCAN SE POSENT SEULS À LA RÉCEPTION, sans clic, comme pour un PDF à texte. Une routine (index.js, toutes les 2 minutes), À PART de la
// lecture des factures : la facture est déjà reçue et lue quand elle passe ici ; rien de ce qui suit ne peut la perdre, la retarder ni la modifier (elle ne reçoit que des cadres).
// UNE facture = `encadrerScan` (cadres-scans-lot.js, le même code que la commande du Mac) : l'OCR du serveur, gratuit, puis UN appel au modèle de vision s'il manque des lignes ; le code choisit ; ajouts seulement.
// ARGENT : le plafond de l'espace (reperes-plafond-ia.js : `reperes_ia_plafond_eur`, 1 € par défaut) est PAR MOIS (mois civil, heure de Paris ; décision du propriétaire, 23/12/2026). Il borne toute la dépense
// d'IA des cadres du mois (workflow `reperes-factures`, commande du Mac comprise), relue avant chaque appel. Plafond atteint : les cadres de l'OCR sont rangés, la facture ATTEND, et reprend seule le mois
// suivant, ou dès que le plafond est relevé. Un fichier déjà payé ne l'est jamais une seconde fois, même un autre mois.
// JAMAIS DEUX APPELS pour la même pièce : cadres-scans-marques.js. Un appel à l'issue inconnue (délai, coupure) n'est jamais refait ici ; une personne le rattrape par `cadres-scans-lot.mjs --ids`.
// Un refus net de l'IA n'a rien coûté. GÉNÉRAL (clé, crédit, trop de demandes) : plus d'appel dans ce passage, la facture attend une heure et reprend seule. PROPRE À LA FACTURE (400, ou l'IA a servi
// une autre facture entre-temps) : les autres continuent ; elle est reprise après 1 h, 6 h, 24 h et 24 h, puis abandonnée et nommée au journal. Une facture déjà refusée passe toujours après les autres.
// L'EXISTANT n'est jamais payé d'office : seulement les factures lues depuis CADRES_RECEPTION_DEPUIS, et depuis moins de 60 jours. Les autres : la commande du Mac.
// Ce qui est fini ou attend est noté par facture dans la réserve de fichiers (et en mémoire) : une facture n'est pas rouverte toutes les 2 minutes. Rien de propre à un espace.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { creerClientIA } from './lecture-factures/client-ia.js';
import { DELAI_RANGEES_SCAN_MS, pagesParOCR } from './lecture-factures/ocr.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { nomSecretLecture } from './lecture-courrier.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ROBOT_REFAIRE, nouveauLot } from './factures-reperes-refaire.js';
import { SQL_REPERES_LOT, genreDuFichier } from './factures-reperes-lot.js';
import { lirePlafondCentimes } from './reperes-plafond-ia.js';
import { encadrerScan, raisonPasPret, noterCoutCadres, ROUTINE, COUT_PRUDENT_EUR, PAR_OU_RECEPTION } from './cadres-scans-lot.js';
import { creerMarquesAppels, lireMarque, ecrireMarque, DOSSIER_MARQUES, APPEL_EN_COURS_MS } from './cadres-scans-marques.js';

/** Les factures lues avant cette date ne sont jamais reprises d'office. */
export const CADRES_RECEPTION_DEPUIS = '2026-12-24T00:00:00+01:00';
export const CANDIDATES_MAX = 200;
/** Plus aucune facture n'est commencée après ce temps (fonction de 540 s : 300 + 10 + OCR 90 et sa page en cours + IA 75, avec de la marge). */
export const BUDGET_PASSAGE_MS = 300_000;
export const BUDGET_OCR_RECEPTION_MS = 90_000;
/** Attente avant de reprendre après un refus de l'IA, une clé absente ou une panne ; au plus tant de reprises pour une panne propre à la facture. */
export const ATTENTE_MS = 60 * 60_000;
export const ESSAIS_PANNE_MAX = 5;
/** Attentes après les refus propres à une facture ; au refus suivant, elle est abandonnée. Longues : un 400 peut aussi venir d'un réglage, à réparer entre-temps. */
export const ATTENTES_REFUS_MS = Object.freeze([1, 6, 24, 24].map((h) => h * 3_600_000));
/** Tant de fichiers différents refusés de suite dans un passage, sans aucun servi : c'est sans doute général, on arrête d'appeler. */
export const REFUS_DE_SUITE_MAX = 3;
/** Les arrêts levés dès que le plafond laisse de la place. */
const ARRETS_PLAFOND = Object.freeze(['plafond', 'plafond_illisible', 'depense_illisible']);
/** Les pannes sans appel payé, qui peuvent passer toutes seules. */
const PANNES = Object.freeze(['fichier_en_panne', 'ocr_en_panne', 'facture_changee', 'rejetee', 'erreur']);
const CODES_PAS_INSTALLE = new Set(['42P01', '42704', '22023', '42501', '3F000', '42883']);

/**
 * Les factures à regarder ($1 = motif des éco-contributions, $2 = depuis, $3 = celles à ne pas regarder maintenant, $4 = combien) : lues par notre lecture depuis $2 et depuis moins de 60 jours,
 * avec un fichier, non rejetées, non archivées, et au moins une ligne lue à montant sans cadre (même règle que SQL_A_ENCADRER). La plus ancienne d'abord.
 */
export const SQL_RECUES_SANS_CADRE = 'select f.id::text as id from public.factures f join (select s.facture_id, min(s.cree_le) as lue_le from public.factures_scans s where s.source_nom = \'lecture:courrier\' and s.facture_id is not null '
  + 'group by s.facture_id) l on l.facture_id = f.id where l.lue_le >= $2::timestamptz and l.lue_le >= now() - interval \'60 days\' '
  + 'and f.fichier_path is not null and f.statut::text <> \'refusee\' and f.archivee_le is null and f.id <> all($3::uuid[]) and exists (select 1 from public.lignes_facture_detail d '
  + 'where d.facture_id = f.id and not d.ajoutee_a_la_main and d.valeur_lue_montant_ht <> 0 and (d.valeur_lue_designation is null or d.valeur_lue_designation !~* $1::text) '
  + 'and not exists (select 1 from public.factures_reperes r where r.ligne_id = d.id and r.nature = \'ligne\' and r.archive_le is null)) order by l.lue_le, f.id limit $4::int';
/**
 * La dépense du MOIS EN COURS de l'espace ($1 = le prix d'un appel au coût inconnu, $2 = l'instant) : mois civil, heure de Paris. La date se lit par la voie de la routine (le rôle de lecture n'a droit
 * qu'à `workflow` et `cout_eur`, 089) : aucun droit ajouté en base.
 */
export const SQL_DEPENSE_DU_MOIS = 'select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = \'reperes-factures\' '
  + 'and cree_le >= date_trunc(\'month\', $2::timestamptz at time zone \'Europe/Paris\') at time zone \'Europe/Paris\'';
/** La ligne de coût de la commande du Mac, déclenchée ici par la routine. */
export const SQL_COUT_RECEPTION = SQL_REPERES_LOT.cout_ia.replace("'manuel'", "'planifie'");

/**
 * Fabrique la routine. Tout est injecté : lireConfiguration, ouvrirConnexion, stockage ({ lire, ecrire }), lireSecret, donnees (coeur/donnees.js, pour le plafond), creerClient, lireOCR, trier.
 * `passage()` rend { vues, posees, cadres, appels, attendent, arret? } ou { rien, motif } ; elle ne lève jamais pour une facture.
 */
export function creerRoutineCadresScans({ lireConfiguration, ouvrirConnexion, stockage, lireSecret, donnees = null, creerClient = ({ cle }) => creerClientIA({ cle, delaiMs: DELAI_RANGEES_SCAN_MS }),
  lireOCR = pagesParOCR, trier = genreDuFichier, maintenant = Date.now, journal = () => {}, depuis = CADRES_RECEPTION_DEPUIS, budgetMs = BUDGET_PASSAGE_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const etats = new Map();   // facture → { etat: 'fini' | 'attend', motif, apres (ms), n } : la copie en mémoire de la marque de la réserve
  let reussiteLe = 0;        // le dernier appel que l'IA a servi (toutes factures)
  const coutsDus = [];       // des coûts payés que la base n'a pas pris : rangés avant tout nouvel appel
  const nomMarque = (id) => `${DOSSIER_MARQUES}/factures/${id}`;

  async function noterCout(c) {
    const du = { ...c, sql: SQL_COUT_RECEPTION };   // l'identifiant est fixé par encadrerScan : rejoué, le même coût n'est jamais compté deux fois
    coutsDus.push(du);
    await noterCoutCadres(du);
    coutsDus.splice(coutsDus.indexOf(du), 1);
  }

  async function passage() {
    const debut = maintenant();
    const bilan = { vues: 0, posees: 0, cadres: 0, appels: 0, attendent: 0 };
    const dire = (statut, code, plus = {}) => journal({ action: 'cadres_scans', statut, code, dureeMs: maintenant() - debut, ...plus });
    const rien = (motif) => { dire('ok', 'rien_a_faire', { motif }); return { ...bilan, rien: true, motif }; };
    let config;
    try { config = await lireConfiguration(); } catch (e) { return rien(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible'); }
    const lire = (travail) => acces.dansTransaction(config, ROBOT_REFAIRE, true, travail);

    /** Le plafond DU MOIS laisse-t-il la place d'un appel ? null, ou le mot de l'arrêt. Relu à neuf (réglage et dépense) à chaque fois. */
    const plafond = async () => {
      const centimes = await lirePlafondCentimes(donnees);
      if (centimes === null) return 'plafond_illisible';
      let d;
      try { d = (await acces.dansTransaction(config, ROUTINE, true, async (cx) => (await cx.interroger(SQL_DEPENSE_DU_MOIS, [COUT_PRUDENT_EUR, new Date(maintenant()).toISOString()])).rows[0]?.total)); } catch { return 'depense_illisible'; }
      if (typeof d !== 'number' || !Number.isFinite(d) || d < 0) return 'depense_illisible';
      return (d + COUT_PRUDENT_EUR) * 100 > centimes + 1e-9 ? 'plafond' : null;
    };
    const attend = (e, place) => e.etat === 'fini' || (ARRETS_PLAFOND.includes(e.motif) ? !place : maintenant() < e.apres);

    let ids; let place;
    try {
      place = (await plafond()) === null;
      const exclues = [...etats].filter(([, e]) => attend(e, place)).map(([id]) => id);
      ids = (await lire(async (cx) => (await cx.interroger(SQL_RECUES_SANS_CADRE, [MOTIF_ECO, depuis, exclues, CANDIDATES_MAX])).rows)).map((x) => x.id);
      if (!ids.length) return rien('aucun_scan');
      if (await raisonPasPret({ acces, config })) return rien('pas_installe');
    } catch (e) {
      if (e instanceof ErreurConnexionBase) return rien('base_injoignable');
      if (CODES_PAS_INSTALLE.has(e?.code)) return rien('pas_installe');
      throw e;
    }

    let client;   // la clé n'est lue qu'au premier appel utile
    let refusIA = null; let refusDeSuite = 0;
    const permis = async () => {
      if (refusIA) return refusIA;
      for (const c of [...coutsDus]) { try { await noterCoutCadres(c); coutsDus.splice(coutsDus.indexOf(c), 1); } catch { return 'depense_illisible'; } }
      const non = await plafond();
      if (non) return non;
      if (client) return null;
      try { const cle = String((await lireSecret(nomSecretLecture(config.espace))) ?? '').trim(); client = cle ? creerClient({ cle }) : null; } catch { client = null; }
      if (!client) refusIA = 'cle_ia_absente';
      return refusIA;
    };
    const marques = creerMarquesAppels({ stockage, bucket: config.bucket, maintenant });
    const retenir = async (id, e) => {
      etats.set(id, e);
      try { await ecrireMarque(stockage, config.bucket, nomMarque(id), e); } catch { dire('erreur', 'marque_non_ecrite', { factureId: id }); }
    };

    const enAttente = [];   // déjà refusées par l'IA : regardées après toutes les autres, pour ne jamais leur barrer la route
    const file = [...ids];
    for (let i = 0; i < file.length || enAttente.length; i += 1) {
      if (maintenant() - debut > budgetMs) break;
      const seconde = i >= file.length;
      const id = seconde ? enAttente.shift() : file[i];
      let avant = etats.get(id) ?? null;
      if (!avant) {
        try { avant = await lireMarque(stockage, config.bucket, nomMarque(id)); } catch { avant = null; }   // illisible : revue ; l'appel payant, lui, a sa propre marque
        if (avant) etats.set(id, avant);
        if (avant && attend(avant, place)) continue;
      }
      if (!seconde && avant?.refuseLe) { enAttente.push(id); continue; }
      if (refusIA && avant) continue;   // ses cadres gratuits sont déjà posés, et l'IA ne répond plus dans ce passage : au prochain
      bilan.vues += 1;
      let r;
      try {
        r = await encadrerScan({ acces, config, stockage, factureId: id, mode: 'pour_de_bon', lot: nouveauLot(PAR_OU_RECEPTION, maintenant), parOu: PAR_OU_RECEPTION, permis, marques, garderOCR: true, noterCout,
          client: { completer: (d) => client.completer(d) }, source: `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`, lireOCR, trier, maintenant, budgetOcrMs: BUDGET_OCR_RECEPTION_MS });
      } catch (e) {
        r = { lecture: 'erreur', code: String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30) };
      }
      bilan.appels += r.appels ?? 0;
      if (r.appels && r.ia) { reussiteLe = maintenant(); refusDeSuite = 0; }
      if (r.poses?.length) { bilan.posees += 1; bilan.cadres += r.poses.length; }
      const n = Number(avant?.n) || 0;
      if (PANNES.includes(r.lecture)) {
        dire('erreur', `scan:${r.code ?? r.lecture}`, { factureId: id });
        await retenir(id, n + 1 >= ESSAIS_PANNE_MAX ? { etat: 'fini', motif: r.lecture, n: n + 1 } : { etat: 'attend', motif: r.lecture, apres: maintenant() + ATTENTE_MS, n: n + 1 });
        if (r.lecture === 'erreur') { bilan.arret = 'erreur'; break; }   // la base ou un coût qui ne se range pas : on n'insiste pas dans ce passage
      } else if (r.arret && r.arret !== 'appel_perdu') {
        const refusee = r.arret === 'ia_refusee' && r.appels > 0;   // réellement appelée, et refusée ; les autres n'ont fait que passer après un refus
        const propre = refusee && (r.statut_ia === 400 || reussiteLe > (avant?.refuseLe ?? debut - 1));
        refusDeSuite += refusee ? 1 : 0;
        if (refusee && (!propre || refusDeSuite >= REFUS_DE_SUITE_MAX)) refusIA = 'ia_refusee';   // plus aucun appel dans ce passage ; les nouvelles ont quand même leur OCR
        const refus = (Number(avant?.refus) || 0) + (propre ? 1 : 0);
        if (propre) dire('erreur', 'refus_propre', { factureId: id, motif: String(r.statut_ia) });
        if (refus > ATTENTES_REFUS_MS.length) { await retenir(id, { etat: 'fini', motif: 'ia_refusee', n, refus }); continue; }
        bilan.attendent += 1; if (!propre) bilan.arret = r.arret;
        const attente = propre ? ATTENTES_REFUS_MS[refus - 1] : r.arret === 'ia_refusee' && !refusee ? 0 : r.arret === 'appel_en_cours' ? APPEL_EN_COURS_MS : ATTENTE_MS;
        await retenir(id, { etat: 'attend', motif: r.arret, apres: maintenant() + attente, n, ...(refus ? { refus } : {}), ...(refusee ? { refuseLe: maintenant() } : avant?.refuseLe ? { refuseLe: avant.refuseLe } : {}) });
      } else {
        const motif = r.erreur_ia ? 'ia_en_panne' : r.arret ?? r.lecture;
        if (r.erreur_ia || r.arret) dire('erreur', motif, { factureId: id });   // à rattraper par une personne : la facture est nommée
        if (r.sans_cadre !== 0) await retenir(id, { etat: 'fini', motif, n });   // toutes ses lignes encadrées : la requête ne la rendra plus
      }
    }
    dire(bilan.arret ? 'alerte' : 'ok', 'passage', { lus: bilan.vues, ecrites: bilan.cadres, appels: bilan.appels, restants: bilan.attendent, arret: bilan.arret === 'plafond' ? 'plafond_du_mois' : bilan.arret });
    return bilan;
  }
  return { passage };
}
