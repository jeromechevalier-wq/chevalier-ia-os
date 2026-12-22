// Module Achats (factures), PR 12c-1 : le RATTRAPAGE des repères des factures lues AVANT la migration 127 (action `achats_rattraper_reperes_factures`, administrateur seul, écriture, écran seulement).
// Elle relit le PDF de CETTE facture par le code seul (aucune IA, aucun coût : le PDF ne quitte jamais le serveur), compare avec les lignes que la base a gardées (valeur LUE), puis range les cadres par
// `factures_noter_reperes` (un seul appel). Le chemin du PDF vient de la base (dernier scan lu), jamais de la demande. Aucune ligne, aucun scan, aucun montant n'est créé ou modifié.
// `essai` (par défaut) : rien n'est écrit, la réponse dit combien de repères seraient rangés. `refaire` : archive d'abord les repères actifs de la facture puis range les nouveaux.
// `reperes` = les cadres VRAIMENT rangés (sans les éco-contributions) ; `lignes_attendues` = les lignes lues hors éco-contributions ; `lignes_reperees` = celles qui ont leur cadre.
// La réponse ne contient que des NOMBRES et un mot d'état : jamais un nom, un libellé, une référence ni un montant. Maison dont le moteur de lecture est n8n : aucun repère (12c.18).
// Jamais lancé sur une base réelle sans l'accord du propriétaire ; réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { lirePdf } from './lecture-factures/pdf.js';
import { repererFacture } from './lecture-factures/reperes.js';
import { noterReperesFacture, autresNumerosDuFichier, facturesReperesInstalles, sansCadresDEntete, SQL_LIGNES_POUR_REPERES, naturesConnues, natureRangeable } from './factures-reperes.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { lireFichierFacture } from './reserve-factures.js';

export const ACTION_RATTRAPER_REPERES_FACTURES = 'achats_rattraper_reperes_factures';
/** Le préfixe est le nom ENTIER de l'action (comme `historique_achats`) : aucune autre action de lecture n'est capturée. */
export const PREFIXE_RATTRAPAGE_REPERES = 'achats_rattraper_reperes_factures';
export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_RESERVE = 'Réservé à l\'administrateur.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_CHANGEE = 'La facture a changé pendant la lecture : recommence.';
const CLES = Object.freeze(['action', 'facture_id', 'essai', 'refaire']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const SQL_MOTEUR = 'select public.moteur_lecture_factures() as moteur';
// Exactement ce que l'écran lit : le fichier et l'analyse de la vue `factures` (jamais « le dernier scan »).
export const SQL_FACTURE_ET_SCAN = 'select f.fichier_path, f.extraction from public.factures f where f.id = $1::uuid';

const RE_ECO = new RegExp(MOTIF_ECO, 'i');
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const empreinte = (lignes) => JSON.stringify(lignes.map((l) => [l.position, l.reference_fournisseur ?? null, l.designation ?? null, l.quantite ?? null, l.montant_ht ?? null, l.ajoutee_a_la_main === true]));

/**
 * Fabrique le service. Tout est injecté : lireConfiguration, ouvrirConnexion, stockage ({ lire }), comptes (les administrateurs : COMPTES_BASE), maintenant, journal, lirePositions (par défaut `lirePdf(…, { positions: true })`).
 * Rend `{ prefixe, ecranSeulement: true, executer(appelant, demande), actions }` ; `appelant` = { voie, email } remis par la porte.
 */
export function creerServiceRattrapageReperesFactures({ lireConfiguration, ouvrirConnexion, stockage, comptes = [], maintenant = Date.now, journal = () => {}, lirePositions = (octets) => lirePdf(octets, { positions: true }) }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const administrateurs = (Array.isArray(comptes) ? comptes : []).map((c) => String(c ?? '').trim().toLowerCase()).filter(Boolean);

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code) => journal({ evenement: 'reperes_factures', action: ACTION_RATTRAPER_REPERES_FACTURES, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    // 1. Voie, personne et demande : contrôlées AVANT la configuration et la base (n8n et les assistants sont refusés ici, la porte les refuse déjà).
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    if (!administrateurs.includes(qui)) refuser(new ErreurPorte(403, 'rattrapage_reserve', MESSAGE_RESERVE));
    const d = objetSimple(demande) ? demande : {};
    if (!objetSimple(demande) || d.action !== ACTION_RATTRAPER_REPERES_FACTURES || Object.keys(d).some((k) => !CLES.includes(k)) || typeof d.facture_id !== 'string' || !UUID.test(d.facture_id)
      || (d.essai !== undefined && typeof d.essai !== 'boolean') || (d.refaire !== undefined && typeof d.refaire !== 'boolean') || appelant?.aBlanc === true) {
      refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    }
    const essai = d.essai !== false;
    const refaire = d.refaire === true;
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }
    const sortie = { ok: true, facture_id: d.facture_id, essai };
    const identite = { voie: 'navigateur', utilisateur: qui };
    const traduire = (e) => (e instanceof ErreurPorte ? e : new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    try {
      // 2. Avant la lecture du PDF : le moteur, la table, le dernier scan et les lignes (lecture seule).
      const avant = await acces.dansTransaction(config, identite, true, async (cx) => {
        if ((await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur !== 'notre_code') return { lecture: 'moteur_n8n' };
        if (!(await facturesReperesInstalles(cx))) return { lecture: 'table_absente' };
        const scan = (await cx.interroger(SQL_FACTURE_ET_SCAN, [d.facture_id])).rows[0];
        if (!scan?.fichier_path || !scan.extraction || typeof scan.extraction !== 'object') return { lecture: 'sans_scan' };
        const lignes = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [d.facture_id])).rows;
        // Les natures que la base connaît (133 : le numéro de la facture ; 153 : le bon entier ; 154 : la date et les totaux) : une nature inconnue ne sera pas rangée, elle n'est pas comptée non plus, même à l'essai.
        const connues = [...((await naturesConnues(cx)) ?? [])];
        // Les numéros des autres factures du même fichier (relevé de plusieurs factures) : en panne, [] et comportement d'avant.
        const autresNumeros = await autresNumerosDuFichier(cx, scan.fichier_path, d.facture_id);
        return { scan, lignes, connues, autresNumeros };
      });
      const rien = { lignes: 0, reperes: 0, lignes_attendues: 0, lignes_reperees: 0 };
      if (avant.lecture) { noter('ok', avant.lecture); return { ...sortie, ...rien, lecture: avant.lecture }; }
      const lignes = avant.lignes.filter((l) => !l.ajoutee_a_la_main);
      if (!lignes.length) { noter('ok', 'sans_lignes'); return { ...sortie, ...rien, lecture: 'sans_lignes' }; }
      // Les éco-contributions n'ont jamais de cadre : elles ne sont ni attendues ni comptées (même motif que l'écriture et que le garde-fou du lot).
      const eco = new Set(lignes.filter((l) => typeof l.designation === 'string' && RE_ECO.test(l.designation)).map((l) => Number(l.position)));
      const attendues = lignes.length - eco.size;
      // 3. Hors de toute transaction : le PDF, lu avec ses positions (par le code seul).
      let pages = null;
      const f = await lireFichierFacture(stockage, config.bucket, avant.scan.fichier_path);   // réserve refusée ou en panne : refus clair, jamais « sans positions »
      try {
        if (f) {
          const lu = await lirePositions(new Uint8Array(f.contenu));
          pages = Array.isArray(lu?.pages_positionnees) && lu.pages_positionnees.length === lu.pages ? lu.pages_positionnees : null;
        }
      } catch { pages = null; }
      if (!pages) { noter('ok', 'pdf_sans_positions'); return { ...sortie, lignes: lignes.length, reperes: 0, lignes_attendues: attendues, lignes_reperees: 0, lecture: 'pdf_sans_positions' }; }
      const liste = repererFacture({ pages, lignes, bons: avant.scan.extraction?.bons ?? [], extraction: avant.scan.extraction, autresNumeros: avant.autresNumeros ?? [] });
      // Ce qui sera VRAIMENT rangé : sans le cadre de ligne d'une éco-contribution, sans le cadre du numéro si la base ne le connaît pas. Les mêmes nombres à l'essai et à l'écriture.
      const connues = new Set(avant.connues);
      const rangeables = liste.filter((c) => !(c.nature === 'ligne' && eco.has(Number(c.position))) && natureRangeable(c.nature, connues));
      const compte = { lignes: lignes.length, reperes: rangeables.length, lignes_attendues: attendues, lignes_reperees: new Set(rangeables.filter((c) => c.nature === 'ligne').map((c) => Number(c.position))).size };
      if (essai) { noter('ok', 'essai'); return { ...sortie, ...compte, lecture: 'essai' }; }
      // 4. L'écriture : une transaction, la facture revérifiée (mêmes lignes qu'à la lecture), UN appel de la fonction de la base.
      const r = await acces.dansTransaction(config, identite, false, async (cx) => {
        const apres = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [d.facture_id])).rows;
        if (empreinte(apres.filter((l) => !l.ajoutee_a_la_main)) !== empreinte(lignes)) throw new ErreurPorte(409, 'facture_changee', MESSAGE_CHANGEE);
        // `refaire` n'archive que si la relecture d'aujourd'hui a bien rendu des repères (un PDF peu lisible ce jour-là ne doit pas effacer les cadres rangés).
        // Des cadres d'en-tête seuls (numéro, date, totaux) ne sont pas « des repères » : il n'archive pas les cadres rangés.
        return noterReperesFacture(cx, d.facture_id, liste, { remplacer: refaire && sansCadresDEntete(liste).length > 0, strict: true });
      });
      noter('ok', 'rangee');
      return { ...sortie, ...compte, notes: r.notes, archives: r.archives, lecture: 'rangee' };
    } catch (e) {
      const erreur = e instanceof ErreurPorte && e.code === 'voie_refusee' ? e : traduire(e);
      refuser(erreur);
    }
    return null;
  }

  return { prefixe: PREFIXE_RATTRAPAGE_REPERES, ecranSeulement: true, executer, actions: Object.freeze([ACTION_RATTRAPER_REPERES_FACTURES]) };
}
