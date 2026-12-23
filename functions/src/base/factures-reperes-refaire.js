// Module Achats (factures), B6a (22/12/2026) : « REFAIRE LES CADRES » de TOUTE facture déjà rangée. Priorité du propriétaire : « Je veux pouvoir améliorer les factures existantes dans
// ma base. Je veux pas de verrou qui m'empêche de faire ça. » La cause réparée : le rattrapage ne savait reprendre qu'une facture sans aucun cadre.
// UNE porte, commune à l'écran (route /action, action `achats_refaire_cadres_factures`), à l'assistant (deux outils, base/assistant-achats.js) et au lanceur sans écran
// (outils/base/refaire-cadres-lot.mjs) : elle recalcule PAR LE CODE SEUL (aucune IA, aucun coût, aucun secret d'IA lu) les cadres jaunes d'une facture, quel que soit son état
// (à traiter, agence choisie, rejetée, archivée, de test) et qu'elle ait déjà des cadres ou non, pour une facture, une liste, un fournisseur entier ou l'espace entier.
// Toujours : la comparaison des cadres ACTIFS de la base avec ceux que le code poserait aujourd'hui (clé = nature + position de la ligne) :
//   gagné (le code en rend un, la base n'en a pas), identique (même page, mêmes x, y, largeur, hauteur arrondis à 6 décimales), déplacé (même clé, autre cadre : « même rangée » si même page
//   et écart de hauteur plus petit que la moitié de la hauteur du cadre d'avant, sinon « autre rangée »), perdu (la base en a un que le code ne rend plus). Le cadre du numéro de la facture
//   (nature « facture ») est compté à part (`numero`), ceux de la date et des totaux aussi (`champs`). Les éco-contributions n'ont jamais de cadre de ligne : retirées des deux côtés.
// Niveaux (liste fermée) : `essai` (défaut : transactions en LECTURE SEULE, rien d'écrit, aucune ligne de journal) ; `ajouter` (défaut de toute écriture : seuls les cadres GAGNÉS sont posés,
// aucun cadre existant n'est archivé, déplacés et perdus sont seulement comptés, « gardes ») ; `deplacer` (gagnés + déplacés : la base archive l'ancien cadre de la même ligne) ; `tout` (la
// liste entière, les perdus archivés, SEULEMENT si la liste du jour a au moins un cadre autre que ceux de l'en-tête : numéro, date, totaux). `deplacer` et `tout` exigent les nombres de l'essai (`attendu`) :
// différents dans la transaction d'écriture = « essai_perime », rien d'écrit.
// `lignes_seulement: true` (23/12/2026) : SEULS les cadres des LIGNES du tableau (nature « ligne ») sont comparés et posés ; numéro, date, totaux, bons et chantiers ne sont ni comptés, ni posés, ni
// déplacés, ni retirés. Refusé avec `tout`, qui refait la liste entière (il archiverait les autres cadres).
// Le numéro cherché dans le PDF (23/12/2026) est celui EN VIGUEUR : corrigé par une personne ou par l'assistant, c'est le numéro corrigé, jamais celui lu à l'origine (qui pouvait être un numéro de
// client). Introuvable ou douteux dans le PDF : aucun cadre du numéro, jamais un repli sur le numéro lu.
// Écriture : la personne est contrôlée d'abord (porte, assistant : administrateurs seuls, COMPTES_BASE ; lanceur : --qui), puis la lecture des factures écrit sous SA voie (`robot_lecture`,
// « par où » robot:lecture, la seule avec l'écran que la base laisse poser des cadres) AU NOM DE LA PERSONNE (voieEcriture : la base range son e-mail dans `qui` de chaque ligne de
// journal, cadres et facture, et dans `archive_par`), dans UNE transaction : verrou de la facture (le même que la fonction de la base), lignes et cadres actifs inchangés depuis la
// lecture, UN appel de `factures_noter_reperes`, UNE ligne de journal métier avec `lance_par` (l'e-mail), « par où » elle a demandé (`demandee_par_ou`) et le lot. Aucune migration.
// Rien ne se lance tout seul : ni à l'installation, ni par une routine, ni par un déclencheur. Aucun outil d'écran (décision du propriétaire).
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/ (pas de dossier base/, pas de base de données).
import { createHash, randomBytes } from 'node:crypto';
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { lirePdf } from './lecture-factures/pdf.js';
import { repererFacture, NUMERO_A_VERIFIER, RAISONS_ENTETE, NATURES_CHAMPS } from './lecture-factures/reperes.js';
import { noterReperesFacture, SQL_AUTRES_NUMEROS, facturesReperesInstalles, sansCadresDEntete, estNatureEntete, NATURE_FACTURE, SQL_REPERES, SQL_LIGNES_POUR_REPERES, naturesConnues, natureRangeable, demanderNatures } from './factures-reperes.js';
import { SQL_MOTEUR, SQL_FACTURE_ET_SCAN } from './factures-reperes-rattrapage.js';
import { MOTIF_ECO } from './lecture-factures/eco-contribution.js';
import { emailDans } from '../securite/reglages-maison.js';
import { lirePortee, lireSuite, choisirPage, refaireLot, PAGE_REFAIRE_MAX, PAGE_REFAIRE_ASSISTANT, BUDGET_REFAIRE_MS, MESSAGE_PORTEE_VIDE } from './factures-reperes-refaire-lot.js';
import { lireFichierFacture } from './reserve-factures.js';

export const ACTION_REFAIRE_CADRES = 'achats_refaire_cadres_factures';
/** Le préfixe est le nom ENTIER de l'action : aucune autre action, table ni fonction n'est capturée. */
export const PREFIXE_REFAIRE_CADRES = ACTION_REFAIRE_CADRES;
export const NIVEAUX_REFAIRE = Object.freeze(['essai', 'ajouter', 'deplacer', 'tout']);
// L11 (22/12/2026) : « bon_entier » (le bloc d'un bon, migration 153) en plus. CAD (22/12/2026) : la date et les totaux de la facture (migration 154) en plus.
export const NATURES_CADRES = Object.freeze(['ligne', 'bl', 'bon_entier', 'chantier', 'facture', ...NATURES_CHAMPS]);
/** La voie d'ÉCRITURE (et des lectures d'une facture) : celle de la lecture des factures. Jamais une voie d'entrée HTTP. */
export const ROBOT_REFAIRE = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
/**
 * La voie d'ÉCRITURE d'un geste (refaire, défaire) : la voie de la lecture des factures (rôle robot_lecture, « par où » robot:lecture : la garde de la base, 127 et 134, n'accepte que
 * celle-ci ou l'écran) AU NOM de la personne qui a lancé (22/12/2026, premier usage réel : le journal disait « robot:lecture » et l'e-mail de --qui n'était rangé nulle part). Comme
 * les autres portes : `qui` = la personne (app.utilisateur, recopié par la base dans `qui` du journal et dans `archive_par`), `par_ou` = la voie. La colonne `par_ou` ne connaît que
 * les voies de la base : le CANAL de la demande (écran, assistant, script) est rangé dans le détail du journal métier (`demandee_par_ou`). Refus (TypeError) si `qui` n'est pas un e-mail.
 */
export function voieEcriture(qui) {
  const e = typeof qui === 'string' ? qui.trim().toLowerCase() : '';
  if (e.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new TypeError('voieEcriture : qui doit être l\'e-mail de la personne qui lance');
  return Object.freeze({ voie: ROBOT_REFAIRE.voie, utilisateur: e });
}
/** « Par où » la personne a demandé (rangé dans le journal métier, `demandee_par_ou` ; la colonne `par_ou` de la base, elle, note la voie robot:lecture). */
export const PAR_OU_DEMANDE = Object.freeze({ navigateur: 'ecran', assistant_claude: 'assistant:claude', assistant_chatgpt: 'assistant:chatgpt', script: 'script' });
const VOIES_ASSISTANT = Object.freeze(['assistant_claude', 'assistant_chatgpt']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);

export const MESSAGES_REFAIRE = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  reserve: 'Réservé à l\'administrateur.',
  demande_invalide: 'Demande invalide.',
  profil_insuffisant: 'Ton assistant est connecté en lecture seule : refaire les cadres demande l\'accès en écriture.',
  confirmation_obligatoire: 'Demande d\'abord OUI à la personne, après lui avoir annoncé les nombres de l\'essai.',
  une_facture: 'Déplacer ou retirer des cadres se fait UNE facture à la fois, avec les nombres de son essai.',
  lignes_sans_tout: 'Lignes seulement ne va pas avec le niveau « tout », qui refait tous les cadres de la facture.',
  attendu_obligatoire: 'Déplacer ou retirer des cadres demande les nombres de l\'essai de cette facture.',
  porte_non_branchee: 'La base n\'est pas encore branchée.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  moteur_n8n: 'La lecture des factures de cet espace n\'est pas faite par notre code : aucun cadre.',
  table_absente: 'Les cadres ne sont pas installés dans cet espace.',
  vide: MESSAGE_PORTEE_VIDE,
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_REFAIRE[code] ?? MESSAGES_REFAIRE.demande_invalide);
const CLES_DEMANDE = Object.freeze(['action', 'facture_id', 'ids', 'fournisseur_id', 'tout_l_espace', 'suite', 'niveau', 'attendu', 'confirmation', 'lot', 'lignes_seulement']);
/** L'identifiant d'un LOT : « par où », l'heure du départ, 8 caractères au hasard. Porté par chaque ligne de journal du lot et par le rapport : un lot se relit sans deviner par l'heure. */
const RE_LOT = /^[a-z_:]{1,24}:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:[0-9a-f]{8}$/;
export function nouveauLot(parOu, maintenant = Date.now) {
  return `${parOu}:${new Date(maintenant()).toISOString()}:${randomBytes(4).toString('hex')}`;
}
export const lotValide = (lot) => typeof lot === 'string' && RE_LOT.test(lot);
const RE_EMPREINTE = /^[0-9a-f]{16}$/;

/** Les cadres ACTIFS d'une facture, avec la position de leur ligne (lecture seule). `ligne_active` = faux : la ligne a été remplacée (la base archive ces cadres à toute écriture). */
export const SQL_CADRES_ACTIFS = 'select r.id::text as id, r.nature, l."position"::int as "position", r.page::int as page, r.x::float8 as x, r.y::float8 as y, '
  + 'r.largeur::float8 as largeur, r.hauteur::float8 as hauteur, (l.archive_le is null) as ligne_active '
  + 'from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = $1::uuid and r.archive_le is null order by r.nature, l."position", r.id';
/** Le mot d'état de la facture, pour le rapport SEULEMENT (jamais une condition). */
export const SQL_ETAT = 'select f.statut::text as statut, (f.archivee_le is not null) as archivee from public.factures f where f.id = $1::uuid';
/** Le verrou de la facture : la MÊME clé que factures_noter_reperes (127) : deux lancements sur la même facture passent l'un après l'autre, le second voit les cadres du premier. */
export const SQL_VERROU = "select pg_advisory_xact_lock(hashtextextended('factures_reperes:' || $1::text, 0))";
export const SQL_JOURNAL = 'select public.journaliser_modification(\'factures\', $1::uuid, \'modification\', $2, null, $3::jsonb, $4::jsonb)';
/** Des cadres d'une facture par leurs identifiants, ARCHIVÉS ou non (pour DÉFAIRE un lot : reposer une copie des cadres que le lot a archivés). */
export const SQL_CADRES_PAR_IDS = 'select r.id::text as id, r.nature, l."position"::int as "position", r.page::int as page, r.x::float8 as x, r.y::float8 as y, '
  + 'r.largeur::float8 as largeur, r.hauteur::float8 as hauteur, (l.archive_le is null) as ligne_active, (r.archive_le is not null) as archive '
  + 'from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = $1::uuid and r.id = any($2::uuid[]) order by r.id';

/**
 * C2a, cause 8 (22/12/2026), comptage SEULEMENT : combien d'AUTRES factures du même fournisseur (même SIREN, ou même fiche fournisseur) portent le même numéro rangé. Un numéro de client ou de
 * bon rangé à la place du numéro de facture se répète d'une facture à l'autre. Lecture seule ; aucun cadre n'est retiré pour autant (raison « numero_a_verifier » du rapport).
 */
export const SQL_MEME_NUMERO = 'select count(*)::int as n from public.factures f join public.factures x on x.id = $1::uuid where f.id <> x.id and f.numero_normalise is not null '
  + 'and f.numero_normalise = x.numero_normalise and (f.fournisseur_siren = x.fournisseur_siren or f.fournisseur_id = x.fournisseur_id)';
/** Lit ce nombre sous un point de reprise (comme `autresNumerosDuFichier`) : une lecture en panne ne casse jamais la transaction ; elle rend null, rapporté « meme_numero: lecture_en_panne » dans la ligne de l'essai (jamais confondu avec 0). */
async function memeNumeroAilleurs(cx, factureId) {
  let point = false;
  try {
    await cx.interroger('savepoint meme_numero');
    point = true;
    const n = Number((await cx.interroger(SQL_MEME_NUMERO, [factureId]))?.rows?.[0]?.n);
    await cx.interroger('release savepoint meme_numero');
    return Number.isFinite(n) ? n : null;
  } catch {
    if (point) { try { await cx.interroger('rollback to savepoint meme_numero'); await cx.interroger('release savepoint meme_numero'); } catch { /* rien de plus */ } }
    return null;
  }
}
/** Le numéro CORRIGÉ en vigueur (une ligne), ou aucune ligne si le numéro lu fait foi (jamais corrigé, ou remis à la valeur lue). La règle de priorité est celle de la base (074), la même que la vue `factures`. */
export const SQL_NUMERO_CORRIGE = 'select e.valeur as numero from public.corrections_entete_en_vigueur($1::uuid) e where e.champ = \'numero\'';
/** Rend le numéro corrigé (texte, vide s'il a été vidé), ou null s'il n'y a pas de correction en vigueur. Une lecture en panne LÈVE : poser un cadre sans le savoir pourrait entourer le mauvais numéro. */
export async function numeroCorrige(cx, factureId) {
  const x = (await cx.interroger(SQL_NUMERO_CORRIGE, [factureId])).rows[0];
  return x ? String(x.numero ?? '').trim() : null;
}
/** L'extraction telle que la règle de repérage doit la voir : le numéro corrigé à la place du numéro lu. Copie ; sans correction, le même objet. */
export const avecNumeroCorrige = (extraction, corrige) => (corrige === null ? extraction : { ...extraction, numero: corrige });

/** Les causes nommées de « numéro à vérifier » (liste fermée) : le mot voisin du numéro dans le PDF, le même numéro sur une autre facture du même fournisseur. */
export const CAUSES_NUMERO_A_VERIFIER = Object.freeze(['mot_voisin', 'meme_numero']);

const RE_ECO = new RegExp(MOTIF_ECO, 'i');
const r6 = (v) => Math.round(Number(v) * 1e6) / 1e6;
const cleCadre = (c) => `${c.nature}|${Number(c.position)}`;
const empreinteLignes = (lignes) => JSON.stringify(lignes.map((l) => [l.position, l.reference_fournisseur ?? null, l.designation ?? null, l.quantite ?? null, l.montant_ht ?? null, l.ajoutee_a_la_main === true]));
const empreinteActifs = (actifs) => JSON.stringify(actifs.map((c) => c.id).sort());

/** Deux cadres à la même place (ce que compare la base, 127:158, une fois arrondis à 6 décimales). */
export function memePlace(a, b) {
  return Number(a.page) === Number(b.page) && ['x', 'y', 'largeur', 'hauteur'].every((k) => r6(a[k]) === r6(b[k]));
}

/**
 * Classe les cadres (fonction pure) : `actifs` (ceux de la base) et `nouveaux` (ceux du code d'aujourd'hui), mêmes natures des deux côtés. Clé = nature + position ; pour une même clé
 * dans `nouveaux`, le dernier compte (comme la fonction de la base). Rend les LISTES { gagnes, identiques, deplaces_meme_rangee, deplaces_autre_rangee, perdus } (cadres du code, sauf
 * `perdus` : cadres de la base).
 */
export function classerCadres(actifs, nouveaux) {
  const A = new Map((Array.isArray(actifs) ? actifs : []).map((c) => [cleCadre(c), c]));
  const N = new Map((Array.isArray(nouveaux) ? nouveaux : []).map((c) => [cleCadre(c), c]));
  const sortie = { gagnes: [], identiques: [], deplaces_meme_rangee: [], deplaces_autre_rangee: [], perdus: [] };
  for (const [k, c] of N) {
    const a = A.get(k);
    if (!a) sortie.gagnes.push(c);
    else if (memePlace(a, c)) sortie.identiques.push(c);
    else if (Number(a.page) === Number(c.page) && Math.abs(Number(c.y) - Number(a.y)) < Number(a.hauteur) / 2) sortie.deplaces_meme_rangee.push(c);
    else sortie.deplaces_autre_rangee.push(c);
  }
  for (const [k, a] of A) if (!N.has(k)) sortie.perdus.push(a);
  return sortie;
}
/** Les cinq NOMBRES de la comparaison (fonction pure, critère A3). */
export function comparerCadres(actifs, nouveaux) {
  return Object.fromEntries(Object.entries(classerCadres(actifs, nouveaux)).map(([k, v]) => [k, v.length]));
}
/** Le mot du cadre du numéro de la facture, ou d'un champ d'en-tête (`champs`) : gagne | identique | deplace | perdu | aucun. */
export function motNumero(classes) {
  if (classes.gagnes.length) return 'gagne';
  if (classes.deplaces_meme_rangee.length || classes.deplaces_autre_rangee.length) return 'deplace';
  if (classes.identiques.length) return 'identique';
  if (classes.perdus.length) return 'perdu';
  return 'aucun';
}
/** Compte des cadres par nature (les neuf natures de `NATURES_CADRES`, toujours). */
export function parNature(cadres) {
  const o = Object.fromEntries(NATURES_CADRES.map((n) => [n, 0]));
  for (const c of cadres ?? []) if (Object.hasOwn(o, c.nature)) o[c.nature] += 1;
  return o;
}
const ETATS = Object.freeze({ a_valider: 'a_traiter', acceptee: 'agence_choisie', refusee: 'rejetee' });
const motEtat = (e) => (e?.archivee ? 'archivee' : ETATS[e?.statut] ?? 'inconnu');

/** Un arrêt DANS une transaction (tout est annulé) : rendu comme un mot de la ligne, jamais comme une erreur du lot. */
class ArretFacture extends Error { constructor(mot, plus = {}) { super(mot); this.mot = mot; this.plus = plus; } }

const fige = (c) => (c ? { page: Number(c.page), x: r6(c.x), y: r6(c.y), largeur: r6(c.largeur), hauteur: r6(c.hauteur) } : null);
/**
 * Le DÉTAIL de la comparaison, cadre par cadre (fonction pure) : pour chaque cadre gagné, déplacé ou perdu, sa nature, la position de sa ligne, sa classe, le cadre d'avant et le cadre
 * proposé (page et fractions de page ; aucun texte de la facture). Les identiques n'y sont pas. `vivants` : les cadres actifs comparés ; `classes` : { hors, numero, champs? } de classerCadres.
 */
export function detailCadres(vivants, classes) {
  const A = new Map((vivants ?? []).map((c) => [cleCadre(c), c]));
  const sortie = [];
  for (const g of [classes.hors, classes.numero, ...(classes.champs ? [classes.champs] : [])]) {
    for (const [classe, liste] of [['gagne', g.gagnes], ['deplace_meme_rangee', g.deplaces_meme_rangee], ['deplace_autre_rangee', g.deplaces_autre_rangee]]) {
      for (const c of liste) sortie.push({ nature: c.nature, position: Number(c.position), classe, avant: fige(A.get(cleCadre(c))), apres: fige(c) });
    }
    for (const a of g.perdus) sortie.push({ nature: a.nature, position: Number(a.position), classe: 'perdu', avant: fige(a), apres: null });
  }
  return sortie.sort((p, q) => p.nature.localeCompare(q.nature) || p.position - q.position || p.classe.localeCompare(q.classe));
}
/** L'empreinte du détail (16 caractères) : l'essai la donne, l'écriture la recalcule ; différente = « essai_perime », rien d'écrit. */
export const empreinteDetail = (detail) => createHash('sha256').update(JSON.stringify(detail)).digest('hex').slice(0, 16);
const differences = (a, b) => { const B = new Set(b); return a.filter((x) => !B.has(x)).sort(); };

/**
 * Refait les cadres d'UNE facture. Ne contrôle PAS la personne : l'appelant (service ou lanceur) l'a fait avant.
 * { acces, config, stockage, factureId, niveau, attendu { gagnes?, deplaces, perdus, empreinte? }, qui, parOu, lot, avecDetail, lignesSeulement (jamais avec `tout`), lirePositions, reperer }
 * Rend une ligne : { lecture (mot), etat, avant, gagnes, identiques, deplaces_meme_rangee, deplaces_autre_rangee, perdus, numero, champs { date, total_ht, total_tva, total_ttc }, lignes_seulement?, numero_corrige?, champs_a_verifier?, empreinte?, detail?, gardes?, raison?,
 *   et, une fois écrite : notes, archives, apres, lot, poses (identifiants des cadres posés), archives_ids (identifiants des cadres archivés) }.
 * Une exception = erreur inattendue (base injoignable…).
 */
export async function refaireCadresFacture({ acces, config, stockage, factureId, niveau = 'essai', attendu = null, qui, parOu, lot = null, avecDetail = true, lignesSeulement = false,
  lirePositions = (octets) => lirePdf(octets, { positions: true }), reperer = repererFacture }) {
  if (!NIVEAUX_REFAIRE.includes(niveau)) throw new TypeError('refaireCadresFacture : niveau inconnu');
  if (lignesSeulement && niveau === 'tout') throw new TypeError('refaireCadresFacture : lignesSeulement ne va pas avec le niveau tout');
  // 1. Lecture seule, voie de la lecture des factures.
  let avant;
  try {
    avant = await acces.dansTransaction(config, ROBOT_REFAIRE, true, async (cx) => {
      if (!(await facturesReperesInstalles(cx))) return { lecture: 'table_absente' };
      const scan = (await cx.interroger(SQL_FACTURE_ET_SCAN, [factureId])).rows[0];
      if (!scan) return { lecture: 'introuvable' };
      const etat = motEtat((await cx.interroger(SQL_ETAT, [factureId])).rows[0]);
      const actifs = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
      if (!scan.fichier_path || !scan.extraction || typeof scan.extraction !== 'object') return { lecture: 'sans_scan', etat, actifs };
      const lignes = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [factureId])).rows;
      // Les natures que la base connaît (133 : le numéro ; 153 : le bon entier ; 154 : la date et les totaux), lues une fois : une nature inconnue ne serait pas rangée, elle n'est ni comptée ni comparée.
      const connues = [...((await naturesConnues(cx)) ?? [])];
      // Les numéros des autres factures du même fichier, lus SANS rattrapage : une panne ou un délai ne se remplace jamais par « aucun » (la règle poserait des cadres faux) ;
      // la facture n'est pas touchée et sort « non traitée », avec sa raison.
      let autresNumeros;
      try {
        autresNumeros = ((await cx.interroger(SQL_AUTRES_NUMEROS, [scan.fichier_path, factureId]))?.rows ?? []).map((x) => x?.numero).filter((x) => typeof x === 'string' && x.trim()).slice(0, 200);
      } catch { throw new ArretFacture('non_traitee', { raison: 'autres_numeros', etat, actifs }); }
      let corrige;
      try { corrige = await numeroCorrige(cx, factureId); } catch { throw new ArretFacture('non_traitee', { raison: 'numero_corrige', etat, actifs }); }
      const memeNumero = await memeNumeroAilleurs(cx, factureId);
      return { scan, etat, actifs, lignes, connues, autresNumeros, corrige, memeNumero };
    });
  } catch (e) {
    if (!(e instanceof ArretFacture)) throw e;
    avant = { lecture: e.mot, raison: e.plus.raison, etat: e.plus.etat, actifs: e.plus.actifs };
  }
  const base = { etat: avant.etat ?? 'inconnu', avant: parNature((avant.actifs ?? []).filter((c) => c.ligne_active !== false)) };
  if (avant.lecture) return { ...base, lecture: avant.lecture, ...(avant.raison ? { raison: avant.raison } : {}) };
  const lignes = avant.lignes.filter((l) => !l.ajoutee_a_la_main);
  if (!lignes.length) return { ...base, lecture: 'sans_lignes' };
  const eco = new Set(lignes.filter((l) => typeof l.designation === 'string' && RE_ECO.test(l.designation)).map((l) => Number(l.position)));
  const pasEco = (c) => !(c.nature === 'ligne' && eco.has(Number(c.position)));

  // 2. Hors transaction : le PDF lu avec ses positions, puis la règle de repérage (le code seul).
  let pages = null;
  let f = null;
  try { f = stockage && typeof stockage.lire === 'function' ? await lireFichierFacture(stockage, config.bucket, avant.scan.fichier_path) : null; } catch (e) {
    return { ...base, lecture: 'non_traitee', raison: e.code, message: e.message };   // réserve refusée ou en panne : la facture n'est pas touchée, et ce n'est pas « sans PDF »
  }
  try {
    if (f) {
      const lu = await lirePositions(new Uint8Array(f.contenu));
      pages = Array.isArray(lu?.pages_positionnees) && lu.pages_positionnees.length === lu.pages ? lu.pages_positionnees : null;
      // Un PDF scanné (aucun mot placé sur aucune page) n'a pas de positions : comme un PDF illisible, rien n'est touché.
      if (pages && !pages.some((page) => Array.isArray(page) && page.some((rang) => (Array.isArray(rang) ? rang.length > 0 : Boolean(rang))))) pages = null;
    }
  } catch { pages = null; }
  if (!pages) return { ...base, lecture: 'pdf_sans_positions' };   // rien d'écrit, RIEN d'archivé : les cadres d'avant (même posés par l'IA) restent
  let liste;
  const diagnostic = {};
  try {
    liste = reperer({ pages, lignes, bons: avant.scan.extraction?.bons ?? [], extraction: avecNumeroCorrige(avant.scan.extraction, avant.corrige), autresNumeros: avant.autresNumeros ?? [], diagnostic });
    if (!Array.isArray(liste)) liste = [];
  } catch { return { ...base, lecture: 'regle_en_panne' }; }   // une règle qui plante ne retire jamais un cadre

  // 3. La comparaison. Ce que le code rangerait VRAIMENT : sans éco-contribution, sans une nature que la base ne connaît pas (le numéro sans 133, le bon entier sans 153, la date et les totaux sans 154).
  const connues = new Set(avant.connues ?? []);
  // `lignesSeulement` : les autres natures sont hors de la comparaison des DEUX côtés ; ni gagnées, ni déplacées, ni perdues.
  const voulue = (c) => !lignesSeulement || c.nature === 'ligne';
  const rangeables = liste.filter((c) => NATURES_CADRES.includes(c?.nature) && voulue(c) && pasEco(c) && natureRangeable(c.nature, connues));
  const comparer = (actifs) => {
    const vivants = actifs.filter((c) => c.ligne_active !== false && voulue(c) && pasEco(c));
    const hors = classerCadres(sansCadresDEntete(vivants), sansCadresDEntete(rangeables));
    const numero = classerCadres(vivants.filter((c) => c.nature === NATURE_FACTURE), rangeables.filter((c) => c.nature === NATURE_FACTURE));
    // CAD : la date et les totaux, à part comme le numéro : jamais dans les nombres des lignes et des bons.
    const estChamp = (c) => estNatureEntete(c.nature) && c.nature !== NATURE_FACTURE;
    const champs = classerCadres(vivants.filter(estChamp), rangeables.filter(estChamp));
    return { hors, numero, champs, vivants };
  };
  const motsDesChamps = (champs) => Object.fromEntries(NATURES_CHAMPS.map((nature) => [nature, motNumero(Object.fromEntries(Object.entries(champs).map(([k, v]) => [k, v.filter((c) => c.nature === nature)])))]));
  const nombres = ({ hors, numero, champs }) => ({
    gagnes: hors.gagnes.length, identiques: hors.identiques.length, deplaces_meme_rangee: hors.deplaces_meme_rangee.length,
    deplaces_autre_rangee: hors.deplaces_autre_rangee.length, perdus: hors.perdus.length, numero: motNumero(numero), champs: motsDesChamps(champs),
  });
  const classes = comparer(avant.actifs);
  const detail = detailCadres(classes.vivants, classes);
  // « Numéro à vérifier » (C2a) : une raison nommée du rapport, jamais une condition de l'écriture.
  const aVerifier = lignesSeulement ? [] : [...(diagnostic.numero === NUMERO_A_VERIFIER ? ['mot_voisin'] : []), ...(avant.memeNumero > 0 ? ['meme_numero'] : [])];
  // CAD : la raison nommée de chaque champ d'en-tête que le code n'a pas su entourer (liste fermée `RAISONS_ENTETE`) ; pour le rapport seulement, rien n'est gardé en base.
  const champsAVerifier = lignesSeulement ? {} : Object.fromEntries(NATURES_CHAMPS.filter((k) => RAISONS_ENTETE.includes(diagnostic.entete?.[k])).map((k) => [k, diagnostic.entete[k]]));
  // Lecture « même numéro » en panne (null) : nommée à part, jamais confondue avec 0.
  const chiffres = { ...base, ...(lignesSeulement ? { lignes_seulement: true } : {}), ...(avant.corrige === null ? {} : { numero_corrige: true }), ...nombres(classes), empreinte: empreinteDetail(detail), ...(avecDetail ? { detail } : {}), ...(aVerifier.length ? { numero_a_verifier: aVerifier } : {}),
    ...(Object.keys(champsAVerifier).length ? { champs_a_verifier: champsAVerifier } : {}),
    ...(avant.memeNumero === null ? { meme_numero: 'lecture_en_panne' } : {}) };
  const deplaces = (c) => [...c.hors.deplaces_meme_rangee, ...c.hors.deplaces_autre_rangee, ...c.numero.deplaces_meme_rangee, ...c.numero.deplaces_autre_rangee,
    ...c.champs.deplaces_meme_rangee, ...c.champs.deplaces_autre_rangee];
  const aEnvoyer = (c) => {
    if (niveau === 'tout') return rangeables;
    const gagnes = [...c.hors.gagnes, ...c.numero.gagnes, ...c.champs.gagnes];
    return niveau === 'deplacer' ? [...gagnes, ...deplaces(c)] : gagnes;
  };
  const rienAFaire = (c) => (niveau === 'tout'
    ? !c.hors.gagnes.length && !c.hors.perdus.length && !c.numero.gagnes.length && !c.numero.perdus.length && !c.champs.gagnes.length && !c.champs.perdus.length && !deplaces(c).length
    : !aEnvoyer(c).length);
  // À l'essai, `a_ecrire` dit si le niveau « ajouter » poserait quelque chose.
  if (niveau === 'essai') return { ...chiffres, lecture: 'essai', a_ecrire: aEnvoyer(classes).length > 0 };
  const gardes = niveau === 'ajouter' ? { gardes: { deplaces: chiffres.deplaces_meme_rangee + chiffres.deplaces_autre_rangee, perdus: chiffres.perdus } } : {};
  if (niveau === 'tout' && !sansCadresDEntete(rangeables).length) return { ...chiffres, ...gardes, lecture: 'rien_de_sur' };   // rien d'archivé
  if (rienAFaire(classes)) return { ...chiffres, ...gardes, lecture: 'rien_a_faire' };

  // 4. L'écriture : UNE transaction, voie de la lecture des factures au nom de la personne, la facture verrouillée et revérifiée.
  const voie = voieEcriture(qui);
  try {
    const ecrit = await acces.dansTransaction(config, voie, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [factureId]);
      const lignesApres = (await cx.interroger(SQL_LIGNES_POUR_REPERES, [factureId])).rows.filter((l) => !l.ajoutee_a_la_main);
      if (empreinteLignes(lignesApres) !== empreinteLignes(lignes)) throw new ArretFacture('facture_changee');
      if ((await numeroCorrige(cx, factureId)) !== avant.corrige) throw new ArretFacture('facture_changee');   // numéro corrigé (ou remis) depuis la lecture
      const actifsApres = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
      if (empreinteActifs(actifsApres) !== empreinteActifs(avant.actifs)) throw new ArretFacture('essai_perime');
      const c = comparer(actifsApres);
      if (attendu) {
        const x = nombres(c);
        const memes = x.deplaces_meme_rangee + x.deplaces_autre_rangee === Number(attendu.deplaces) && x.perdus === Number(attendu.perdus)
          && (attendu.gagnes === undefined || attendu.gagnes === null || x.gagnes === Number(attendu.gagnes))
          && (attendu.empreinte === undefined || attendu.empreinte === null || empreinteDetail(detailCadres(c.vivants, c)) === attendu.empreinte);
        if (!memes) throw new ArretFacture('essai_perime');
      }
      const r = await noterReperesFacture(cx, factureId, aEnvoyer(c), { remplacer: niveau === 'tout', strict: true });
      const rangs = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
      const apres = parNature(rangs.filter((x) => x.ligne_active !== false));
      // L'historique : les identifiants des cadres POSÉS et ARCHIVÉS par cet appel (différence des cadres actifs avant / après, dans la même transaction, sous le verrou) et le lot.
      // Avec le journal automatique de la table des cadres (ligne complète de chaque cadre posé ou archivé), l'avant / après se retrouve sans deviner par l'heure.
      const poses = differences(rangs.map((x) => x.id), actifsApres.map((x) => x.id));
      const archivesIds = differences(actifsApres.map((x) => x.id), rangs.map((x) => x.id));
      const n = nombres(c);
      await cx.interroger(SQL_JOURNAL, [factureId, voie.utilisateur,
        JSON.stringify({ cadres: chiffres.avant, actifs_ids: actifsApres.map((x) => x.id).sort() }),
        JSON.stringify({ quoi: 'cadres refaits', lance_par: voie.utilisateur, demandee_par_ou: parOu, niveau, ...(lignesSeulement ? { lignes_seulement: true } : {}), lot, gagnes: n.gagnes, deplaces: n.deplaces_meme_rangee + n.deplaces_autre_rangee,
          perdus: n.perdus, identiques: n.identiques, numero: n.numero, champs: n.champs, notes: r.notes, archives: r.archives, cadres: apres, poses, archives_ids: archivesIds })]);
      return { notes: r.notes, archives: r.archives, apres, lot, poses, archives_ids: archivesIds };
    });
    return { ...chiffres, ...gardes, lecture: 'rangee', ...ecrit };
  } catch (e) {
    if (e instanceof ArretFacture) return { ...chiffres, ...gardes, lecture: e.mot };
    throw e;
  }
}

/**
 * DÉFAIRE ce qu'un lot a écrit sur UNE facture (le lanceur, `--defaire <rapport du lot>`). `poses` et `archivesIds` : les identifiants que le lot a rangés (journal et rapport).
 * CE QUE FAIT L'ÉCRITURE, EN VRAI (mode « remplacer » de la base) : elle ARCHIVE TOUS les cadres actifs de la facture, puis REPOSE ceux d'avant le lot : une copie (nouvel identifiant)
 * de chaque cadre actif que le lot n'a pas posé, et une copie des cadres que le lot a archivés (un cadre archivé ne se désarchive pas : son historique reste). Les places reviennent
 * comme avant le lot ; les identifiants des cadres reposés changent. Refus, rien d'écrit : un cadre posé par le lot n'est plus actif (quelqu'un est passé après : « deja_change ») ; un
 * cadre à reposer est introuvable ou n'est plus archivé (« facture_changee »). Un cadre archivé dont la ligne a été remplacée ne se repose pas (`sans_ligne`).
 * `ecrire` faux = ESSAI (lecture seule, rien d'écrit) : il annonce les MÊMES nombres que l'écriture (22/12/2026 : l'essai disait « à archiver 1 · à reposer 0 » quand l'écriture en
 * archivait 28 et en reposait 27). `a_archiver` = tous les cadres actifs de la facture ; `a_reposer` = ceux qui seront reposés ; `dont_poses_du_lot`, `dont_archives_du_lot`,
 * `recrees_a_l_identique` les détaillent. À l'écriture, des nombres différents de l'essai = « facture_changee » (raison « compte_different »), rien d'écrit.
 * Rend { lecture: essai_defaire | defaite | deja_change | facture_changee | rien_a_faire, a_archiver, a_reposer, dont_poses_du_lot, dont_archives_du_lot, recrees_a_l_identique, sans_ligne,
 *   notes?, archives?, poses?, archives_ids? }.
 */
export async function defaireCadresFacture({ acces, config, factureId, poses, archivesIds, ecrire = false, qui, parOu, lot, lotDefait }) {
  if (!Array.isArray(poses) || !Array.isArray(archivesIds)) throw new TypeError('defaireCadresFacture : identifiants absents');
  const voie = ecrire ? voieEcriture(qui) : ROBOT_REFAIRE;
  try {
    return await acces.dansTransaction(config, voie, !ecrire, async (cx) => {
      if (ecrire) await cx.interroger(SQL_VERROU, [factureId]);
      const actifs = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
      const ids = new Set(actifs.map((c) => c.id));
      if (poses.some((id) => !ids.has(id))) throw new ArretFacture('deja_change');
      const anciens = archivesIds.length ? (await cx.interroger(SQL_CADRES_PAR_IDS, [factureId, archivesIds])).rows : [];
      if (anciens.length !== archivesIds.length || anciens.some((c) => c.archive !== true)) throw new ArretFacture('facture_changee');
      // Un cadre archivé parce que SA LIGNE avait été remplacée ne se repose pas (la ligne n'existe plus) : compté à part.
      const reposables = anciens.filter((c) => c.ligne_active !== false);
      const aGarder = actifs.filter((c) => c.ligne_active !== false && !poses.includes(c.id));
      // Ce que la base rangera VRAIMENT (le même filtre que noterReperesFacture) : jamais un cadre de ligne d'éco-contribution, ni une nature que la base ne connaît pas.
      const forme = (c) => ({ nature: c.nature, position: Number(c.position), ...fige(c) });
      let aReposer = [...aGarder, ...reposables].map(forme);
      if (aReposer.some((c) => c.nature === 'ligne')) {
        const eco = new Set(((await cx.interroger(SQL_REPERES.positions_eco, [factureId, MOTIF_ECO]))?.rows ?? []).map((x) => Number(x.position)));
        aReposer = aReposer.filter((c) => !(c.nature === 'ligne' && eco.has(c.position)));
      }
      if (demanderNatures(aReposer)) { const sues = await naturesConnues(cx); aReposer = aReposer.filter((c) => natureRangeable(c.nature, sues)); }
      const nombresDefaire = { a_archiver: actifs.length, a_reposer: aReposer.length, dont_poses_du_lot: poses.length, dont_archives_du_lot: reposables.length,
        recrees_a_l_identique: aReposer.length - reposables.length, sans_ligne: anciens.length - reposables.length };
      if (!poses.length && !reposables.length) return { lecture: 'rien_a_faire', ...nombresDefaire, a_archiver: 0, a_reposer: 0, recrees_a_l_identique: 0 };
      if (!ecrire) return { lecture: 'essai_defaire', ...nombresDefaire };
      const r = await noterReperesFacture(cx, factureId, aReposer, { remplacer: true, strict: true });
      // L'écriture fait exactement ce que l'essai annonce, sinon rien (retour arrière de la transaction).
      if (r.archives !== nombresDefaire.a_archiver || r.notes !== nombresDefaire.a_reposer) throw new ArretFacture('facture_changee', { raison: 'compte_different' });
      const rangs = (await cx.interroger(SQL_CADRES_ACTIFS, [factureId])).rows;
      const nouveaux = differences(rangs.map((x) => x.id), actifs.map((x) => x.id));
      const archives = differences(actifs.map((x) => x.id), rangs.map((x) => x.id));
      await cx.interroger(SQL_JOURNAL, [factureId, voie.utilisateur,
        JSON.stringify({ cadres: parNature(actifs.filter((c) => c.ligne_active !== false)), actifs_ids: actifs.map((x) => x.id).sort() }),
        JSON.stringify({ quoi: 'cadres remis comme avant le lot', lance_par: voie.utilisateur, demandee_par_ou: parOu, lot, lot_defait: lotDefait, notes: r.notes, archives: r.archives,
          cadres: parNature(rangs.filter((x) => x.ligne_active !== false)), poses: nouveaux, archives_ids: archives })]);
      return { lecture: 'defaite', ...nombresDefaire, notes: r.notes, archives: r.archives, lot, poses: nouveaux, archives_ids: archives };
    });
  } catch (e) {
    // Refus : RIEN n'est écrit (la transaction est annulée) ; les nombres le disent.
    if (e instanceof ArretFacture) return { lecture: e.mot, ...(e.plus.raison ? { raison: e.plus.raison } : {}), a_archiver: 0, a_reposer: 0 };
    throw e;
  }
}

/**
 * Le service (porte et assistant). Tout est injecté : lireConfiguration, ouvrirConnexion, stockage ({ lire }), comptes (les administrateurs : COMPTES_BASE), maintenant, journal,
 * lirePositions, reperer (tests). Rend { prefixe, ecranSeulement: true, actions, executer(appelant, demande) [écran], executerAssistant(appelant, demande) [assistant, dans ce processus] }.
 * Demande : { action, facture_id | ids | fournisseur_id | tout_l_espace, suite?, niveau?, lignes_seulement? (true), attendu? { gagnes?, deplaces, perdus }, confirmation? (assistant) }.
 */
export function creerServiceRefaireCadres({ lireConfiguration, ouvrirConnexion, stockage = null, comptes = [], maintenant = Date.now, journal = () => {}, lirePositions, reperer,
  budgetMs = BUDGET_REFAIRE_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const email = (appelant) => (typeof appelant?.email === 'string' ? appelant.email.trim().toLowerCase() : '');
  async function administrateur(appelant) {
    const e = email(appelant);
    if (!e.includes('@')) throw refus(403, 'reserve');
    let ok = false;
    try { ok = (await emailDans(comptes, e, 'normalisee')) === true; } catch { ok = false; }   // liste illisible = personne
    if (!ok) throw refus(403, 'reserve');
    return e;
  }
  /** La forme de la demande (APRÈS la personne). */
  function forme(d, assistant) {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.action !== ACTION_REFAIRE_CADRES) throw refus(400, 'demande_invalide');
    if (Object.keys(d).some((k) => !CLES_DEMANDE.includes(k)) || (!assistant && d.confirmation !== undefined)) throw refus(400, 'demande_invalide');
    const niveau = d.niveau === undefined ? 'essai' : d.niveau;
    if (!NIVEAUX_REFAIRE.includes(niveau)) throw refus(400, 'demande_invalide');
    if (d.lignes_seulement !== undefined && d.lignes_seulement !== true) throw refus(400, 'demande_invalide');
    if (d.lignes_seulement && niveau === 'tout') throw refus(400, 'lignes_sans_tout');
    const p = lirePortee(d);
    if (p.erreur) throw refus(400, 'demande_invalide');
    const s = lireSuite(d.suite);
    if (s.erreur) throw refus(400, 'demande_invalide');
    let attendu = null;
    if (niveau === 'deplacer' || niveau === 'tout') {
      if (p.portee.genre !== 'facture') throw refus(400, 'une_facture');
      const a = d.attendu;
      const entier = (v) => Number.isInteger(v) && v >= 0;
      if (!a || typeof a !== 'object' || Array.isArray(a) || !entier(a.deplaces) || !entier(a.perdus) || (a.gagnes !== undefined && !entier(a.gagnes))
        || (a.empreinte !== undefined && !(typeof a.empreinte === 'string' && RE_EMPREINTE.test(a.empreinte)))
        || Object.keys(a).some((k) => !['gagnes', 'deplaces', 'perdus', 'empreinte'].includes(k))) throw refus(400, 'attendu_obligatoire');
      attendu = { deplaces: a.deplaces, perdus: a.perdus, ...(a.gagnes === undefined ? {} : { gagnes: a.gagnes }), ...(a.empreinte === undefined ? {} : { empreinte: a.empreinte }) };
    } else if (d.attendu !== undefined) throw refus(400, 'demande_invalide');
    if (d.lot !== undefined && !lotValide(d.lot)) throw refus(400, 'demande_invalide');
    if (assistant && niveau !== 'essai' && d.confirmation !== 'OUI') throw refus(400, 'confirmation_obligatoire');
    return { niveau, portee: p.portee, suite: s.suite, texteSuite: d.suite ?? null, attendu, lot: d.lot ?? null, lignesSeulement: d.lignes_seulement === true };
  }
  async function configuration() {
    try { return await lireConfiguration(); } catch (e) { throw refus(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'base_injoignable'); }
  }
  const traduire = (e) => (e instanceof ErreurPorte ? e : refus(503, 'base_injoignable'));

  /** Le travail commun, une fois la personne et la demande contrôlées. `lecteur` = la voie de l'appelant (la sélection lit les fiches des fournisseurs, comme l'écran). */
  async function travailler({ lecteur, qui, parOu, f, taille = PAGE_REFAIRE_MAX }) {
    const config = await configuration();
    // Le lot : repris de l'appel précédent (pages suivantes du même lancement) ou nouveau. Rendu dans la réponse, rangé dans chaque ligne de journal.
    const lot = f.lot ?? nouveauLot(parOu, maintenant);
    let choisie;
    const r = await refaireLot({
      suiteDepart: f.texteSuite, budgetMs, maintenant,
      choisir: async () => acces.dansTransaction(config, lecteur, true, async (cx) => {
        if ((await cx.interroger(SQL_MOTEUR)).rows[0]?.moteur !== 'notre_code') { choisie = 'moteur_n8n'; return { ids: [], suite: null, reste: 0 }; }
        if (!(await facturesReperesInstalles(cx))) { choisie = 'table_absente'; return { ids: [], suite: null, reste: 0 }; }
        return choisirPage(cx, f.portee, f.suite, taille);
      }),
      // Le détail cadre par cadre (avant → proposé) : pour UNE facture seulement (la réponse d'une page entière resterait trop longue) ; l'empreinte, toujours.
      faire: (factureId) => refaireCadresFacture({ acces, config, stockage, factureId, niveau: f.niveau, attendu: f.attendu, qui, parOu, lot, avecDetail: f.portee.genre === 'facture', lignesSeulement: f.lignesSeulement,
        lirePositions, reperer }),
    });
    const arret = choisie ?? r.arret;
    return { ok: true, niveau: f.niveau, portee: f.portee.genre, ...(f.lignesSeulement ? { lignes_seulement: true } : {}), lot, arret, ...(MESSAGES_REFAIRE[arret] ? { message: MESSAGES_REFAIRE[arret] } : {}), ...(r.code ? { code: r.code } : {}),
      ...(r.coupe ? { coupe: r.coupe } : {}), lignes: r.lignes, totaux: r.totaux, suite: r.suite, reste: r.reste };
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code) => journal({ evenement: 'refaire_cadres', action: ACTION_REFAIRE_CADRES, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    try {
      // EN PREMIER : la voie et la personne, avant la forme de la demande, la configuration et la base.
      if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
      const qui = await administrateur(appelant);
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');   // pas d'essai à blanc de la porte : l'essai est le niveau « essai »
      const f = forme(demande, false);
      const r = await travailler({ lecteur: { voie: 'navigateur', utilisateur: qui }, qui, parOu: PAR_OU_DEMANDE.navigateur, f });
      noter('ok', r.arret);
      return r;
    } catch (e) {
      const erreur = traduire(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  async function executerAssistant(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code) => journal({ evenement: 'refaire_cadres', action: ACTION_REFAIRE_CADRES, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    try {
      if (!VOIES_ASSISTANT.includes(appelant?.voie)) throw refus(403, 'voie_refusee');   // l'assistant sans nom, n8n, les robots, l'écran : refusés
      const qui = await administrateur(appelant);
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      const niveauDemande = demande && typeof demande === 'object' && demande.niveau !== undefined ? demande.niveau : 'essai';
      if (!(niveauDemande === 'essai' ? PROFILS_LECTURE : PROFILS_ECRITURE).includes(appelant?.profil)) throw refus(403, 'profil_insuffisant');
      const f = forme(demande, true);
      if (f.niveau !== 'essai' && typeof appelant?.avantEcriture === 'function') await appelant.avantEcriture();   // plafonds du jeton : après tous les contrôles, avant la base
      const r = await travailler({ lecteur: { voie: appelant.voie, utilisateur: qui }, qui, parOu: PAR_OU_DEMANDE[appelant.voie], f, taille: PAGE_REFAIRE_ASSISTANT });
      noter('ok', r.arret);
      return r;
    } catch (e) {
      const erreur = traduire(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { prefixe: PREFIXE_REFAIRE_CADRES, ecranSeulement: true, actions: Object.freeze([ACTION_REFAIRE_CADRES]), executer, executerAssistant };
}
