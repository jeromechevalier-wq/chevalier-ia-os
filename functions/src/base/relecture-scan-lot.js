// C3d (23/12/2026) : le LOT qui relit une fois, avec la consigne de leur fournisseur, des SCANS déjà rangés. Toute la logique du lanceur sans écran (outils/base/relire-scans-lot.mjs, qui ne fait
// que lire les arguments, ouvrir les connexions et écrire le rapport). La relecture d'UNE facture est `relireParCode` (relecture-facture.js) avec l'objet `ia`, que SEUL ce fichier fabrique.
// Trois modes : « compter » (défaut : aucun appel, aucune écriture), « essai » (payant : seules les lignes de coût sont écrites), « pour_de_bon » (gratuit : il écrit
// la lecture RANGÉE par l'essai, celle que le juge a vue, sans rappeler l'IA, qui ne rend pas deux fois exactement la même réponse). Ces lectures sont des données de facture : hors du dépôt.
// Garde-fous : 50 factures au plus par lancement ; plafond TOTAL de 2 € pour tout le workflow (tous les lancements, essais compris), relu dans la base avant CHAQUE facture : le relever demande une
// autre PR, après un accord écrit ; arrêt après 3 erreurs d'appel d'affilée, 3 « totaux_differents » d'affilée, et à la PREMIÈRE erreur inattendue. Aucune valeur de facture dans le rapport.
// Limite connue : le plafond est relu avant chaque facture, jamais entre ses deux appels : la dernière facture peut le dépasser de quelques centimes (marge de 0,10 € gardée pour elle).
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/ (aucun service, aucune route).
import { ErreurPorte } from './porte-requetes.js';
import { UTILISATEUR_ROBOT_LECTURE } from './porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { ErreurIaTransitoire } from './lecture-factures/moteur.js';
import { ajouterCout } from './historique-facture.js';
import { jugerRecul } from './lot-fournisseur.js';
import { APPELS_MAX_SCAN } from './relecture-facture.js';
import { lireIds, COUT_INCONNU_EUR, ERREURS_APPEL_MAX, STRUCTURELLES_MAX, PHRASE_IDENTITE_ILLISIBLE, PHRASE_CLE_ABSENTE } from './relecture-identite-lot.js';

export { lireIds, COUT_INCONNU_EUR };
export const WORKFLOW_SCAN = 'relecture-scan-regle';
export const LOT_SCANS_MAX = 50;
/** Le plafond TOTAL du workflow dans la base : tous les lancements, essais compris. */
export const PLAFOND_TOTAL_SCANS_EUR = 2;
/** La marge gardée pour UNE facture : le lot s'arrête quand le total dépasse le plafond moins cette marge. */
export const MARGE_FACTURE_EUR = 0.1;
/**
 * PORTÉE « TOUS LES FOURNISSEURS » (23/12/2026 ; accord écrit du propriétaire du même jour : relire les lignes de tous les scans non rejetés, 20 € d'IA au plus pour les lignes et les cadres).
 * Même lot, mêmes gardes, avec ses propres bornes. Trois « totaux_differents » d'affilée ne disent rien quand les fournisseurs sont mélangés (un nom lu autrement suffit) : dix.
 */
export const LOT_TOUS_MAX = 1000;
export const PLAFOND_TOTAL_TOUS_EUR = 5;
export const STRUCTURELLES_TOUS_MAX = 10;
export const plafondMaxScans = (tous) => (tous === true ? PLAFOND_TOTAL_TOUS_EUR : PLAFOND_TOTAL_SCANS_EUR);
/** Les factures candidates (rôle de lecture) : un fichier, non rejetée, non archivée, lue par l'IA. Le tri PDF texte / scan se fait ensuite, sans rien payer. Ordre stable qui mélange les fournisseurs. */
export const SQL_SCANS_CANDIDATS = "select f.id::text as id from public.factures f where f.fichier_path is not null and f.statut::text <> 'refusee' and f.archivee_le is null "
  + "and f.extraction ->> 'lecture' = 'ia' order by md5(f.id::text), f.id";
/** « 2/4 » : une facture sur quatre, à partir de la deuxième (plusieurs lancements côte à côte, sans facture commune). Rend la liste, ou null si la part est mal écrite. */
export function partDe(ids, part) {
  if (part === undefined) return ids;
  const m = /^([1-9])\/([1-9])$/.exec(String(part));
  if (!m || Number(m[1]) > Number(m[2])) return null;
  return ids.filter((_, i) => i % Number(m[2]) === Number(m[1]) - 1);
}
export const MODES_SCANS = Object.freeze(['compter', 'essai', 'pour_de_bon']);
export const RAISON_STRUCTURELLE_SCANS = 'totaux_differents';
export const ROBOT_SCANS = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });

/** Tout ce que ce workflow a déjà coûté dans cette base ($1 : ce que compte un coût inconnu). Le rôle de lecture lit seulement `workflow` et `cout_eur` (089). */
export const SQL_DEPENSE_SCANS = `select coalesce(sum(coalesce(cout_eur, $1::numeric)), 0)::float8 as total from public.couts_ia where workflow = '${WORKFLOW_SCAN}'`;
/** Le coût moyen RÉEL d'un appel de ce workflow (vide tant qu'aucun coût n'est connu : jamais un nombre inventé). */
export const SQL_MOYENNE_SCANS = `select avg(cout_eur)::float8 as moyenne from public.couts_ia where workflow = '${WORKFLOW_SCAN}'`;
// SANS `lecture_ref`, dans tous les cas : l'historique affiche 0 € pour un scan « relecture:facture » (vue de 151), un coût relié à ce scan disparaîtrait de l'écran.
export const SQL_COUT_SCAN = 'insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) '
  + `values (null, $1, null, '${WORKFLOW_SCAN}', $2, 'manuel', null, $3, $4, $5, $6, $7, $8, $9, 'openrouter', $10)`;

export const TITRE_ESSAI_SCANS = '# Relecture des scans : ESSAI (rien n\'a été écrit sur les factures)';
const TITRES = Object.freeze({ compter: '# Relecture des scans : COMPTER (aucun appel, aucune écriture)', essai: TITRE_ESSAI_SCANS, pour_de_bon: '# Relecture des scans : POUR DE BON' });
export const PHRASE_ESSAI_SCANS = 'Le pour de bon écrit les lectures de cet essai, rangées à côté du rapport : il ne rappelle pas l\'IA. Garde le rapport et son dossier « .lectures » ensemble.';
export const PHRASE_REEMPLOI = 'Réemploi : des lectures déjà payées par un essai d\'avant, repassées par les règles d\'aujourd\'hui. Aucun appel à l\'IA.';
export const PHRASE_VIDE_SCANS = 'Aucune facture à relire : 0 facture.';
export const PHRASE_SANS_ESSAI_SCANS = 'Une facture demandée n\'a pas de lecture gardée (une empreinte) dans le rapport de l\'essai : rien n\'a été lu.';
export const PHRASE_PAS_INSTALLEE = 'La migration 140 n\'est pas installée dans cette base : rien n\'a été lu.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMPREINTE = /^[0-9a-f]{64}$/;
const arrondi = (n) => Math.round(n * 10_000) / 10_000;
/** Un montant lu dans la base : un nombre fini, sinon une erreur (jamais « 0 € » par défaut : le plafond ne tiendrait plus). */
const montantLu = (v) => { if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) throw new Error('dépense illisible'); return Number(v); };

/**
 * Range UN appel payé avec sa facture, dans sa propre transaction (un doublon ne fait jamais perdre un autre appel), sous la voie du robot de lecture. Un appel déjà noté (23505) est ignoré ;
 * tout autre échec remonte (le lot s'arrête).
 */
export async function noterCoutScan({ acces, config, robot, factureId, appel: a, rang, debut }) {
  const valeurs = [factureId, a.etape, a.modele ?? null, a.jetons_entree ?? null, a.jetons_sortie ?? null, `${nomPourNommer(String(config.espace)) ?? config.espace} - achats`,
    a.cout_eur ?? null, a.taux_usd_eur ?? null, a.date_taux ?? null, a.id ?? `${factureId}/scan-regle/${debut}/${rang}-${a.etape}`];
  await acces.dansTransaction(config, robot, false, (cx) => ajouterCout(cx, config, { sqlSansLien: SQL_COUT_SCAN, valeurs, lien: null })).catch((e) => { if (e?.code !== '23505') throw e; });
}

/** L'objet `ia` de relireParCode pour un mode du lot. */
export function iaPourScan({ mode, client = null, modele, modeleSecours, delais = null, avecAcceptees = false, tousFournisseurs = false, bonsSeulement = false, reemploi = false, empreinteAttendue = null, lectureEssai = null }) {
  const portee = { avecAcceptees, ...(tousFournisseurs ? { tousFournisseurs: true } : {}), ...(tousFournisseurs && bonsSeulement ? { bonsSeulement: true } : {}) };
  if (mode === 'compter') return { compter: true, ...portee };
  if (mode === 'essai' && reemploi) return { ...portee, reemploi: true, empreinteAttendue, lectureEssai, jugerRecul };   // aucun client : aucun appel possible
  if (mode === 'pour_de_bon') return { ...portee, empreinteAttendue, lectureEssai, jugerRecul };
  return { client, modele, modeleSecours, delais, robot: ROBOT_SCANS, ...portee, noterCout: noterCoutScan, jugerRecul };
}

/** Les factures LUES par un essai, avec leur empreinte : Map(id → empreinte). Un autre texte qu'un rapport d'essai, ou une facture écrite deux fois : Map vide. */
export function empreintesEssai(texte) {
  const t = String(texte ?? '');
  const lues = new Map();
  if (!t.startsWith(TITRE_ESSAI_SCANS)) return lues;
  const vues = new Set();
  for (const l of t.split(/\r?\n/)) {
    const cases = l.split('|').map((c) => c.trim());
    const id = (cases[1] ?? '').toLowerCase();
    if (!UUID.test(id)) continue;
    if (vues.has(id)) return new Map();
    vues.add(id);
    const empreinte = cases.find((c) => EMPREINTE.test(c));
    if (empreinte) lues.set(id, empreinte);
  }
  return lues;
}
/** Les factures d'un rapport qui n'ont plus rien à faire dans un NOUVEL essai : toutes, sauf celles pas lues, en erreur ou refusées. Un fichier qui n'est pas un essai : liste vide. */
export function dejaVuesEssai(texte) {
  if (!String(texte ?? '').startsWith(TITRE_ESSAI_SCANS)) return [];
  return lignesDuRapport(texte).filter((c) => !['non_lue', 'erreur_appel', 'erreur_inattendue', 'refusee'].includes(c[2])).map((c) => c[1].toLowerCase());
}
/** Les factures d'un essai où le pour de bon ÉCRIRAIT quelque chose : les autres (identiques, gardées) ne sont pas payées une seconde fois. */
export function aEcrireEssai(texte) {
  if (!String(texte ?? '').startsWith(TITRE_ESSAI_SCANS)) return [];
  return lignesDuRapport(texte).filter((c) => /lignes_remplacees|completee|type_change/.test(c[2])).map((c) => c[1].toLowerCase());
}
const lignesDuRapport = (texte) => String(texte).split(/\r?\n/).map((l) => l.split('|').map((c) => c.trim())).filter((c) => UUID.test(c[1] ?? ''));
/** Le pour de bon ne porte que sur des factures lues par l'essai (la liste peut être plus courte, jamais plus longue). */
export const essaiCouvreScans = (empreintes, ids) => empreintes instanceof Map && ids.every((id) => EMPREINTE.test(empreintes.get(String(id).toLowerCase()) ?? ''));

/** Les arguments du lanceur qui engagent de l'argent ou une écriture. Rend { mode } ou { erreur } (rien n'est ouvert). */
export function modeDemande({ essai = false, pourDeBon = false, confirmer, apresEssai, plafondEur, tous = false, reprendre } = {}) {
  const plafondMax = plafondMaxScans(tous);
  if (essai && pourDeBon) return { erreur: '--essai et --pour-de-bon ne vont pas ensemble.' };
  if (reprendre !== undefined && (!essai || !tous || !reprendre)) return { erreur: '--reprendre <rapport d\'un essai payé> ne va qu\'avec --essai et --tous-fournisseurs.' };
  if (pourDeBon && (!confirmer || !apresEssai)) return { erreur: '--pour-de-bon exige --confirmer <nom exact de la base> et --apres-essai <rapport de l\'essai>.' };
  if (!pourDeBon && (confirmer !== undefined || apresEssai !== undefined)) return { erreur: '--confirmer et --apres-essai ne servent qu\'avec --pour-de-bon.' };
  if (plafondEur !== undefined && !(Number(plafondEur) > 0 && Number(plafondEur) <= plafondMax)) return { erreur: `--plafond-eur : un montant entre 0 et ${plafondMax} € (il peut seulement baisser le plafond total).` };
  return { mode: pourDeBon ? 'pour_de_bon' : essai ? 'essai' : 'compter' };
}

/**
 * LE LOT : une facture après l'autre.
 *  - relire({ factureId, mode, client, identite, empreinteAttendue, lectureEssai }) : relit UNE facture (relireParCode avec `iaPourScan`) ; rend son bilan, ou lève ;
 *  - rangerLecture(id, lecture) (essai) et lireLecture(id) (pour de bon, null si absente) : les lectures de l'essai, hors du dépôt ;
 *  - installee() : la migration 140 est-elle là ; depense() et moyenne() : SQL_DEPENSE_SCANS et SQL_MOYENNE_SCANS ; identiteEspace() : { siren, siret, noms } ou null ; clientPour() : le client d'IA ;
 *  - reemploi (essai seulement) : GRATUIT, les lectures déjà payées d'un essai d'avant (`empreintes`, `lireLecture`) repassent par les gardes d'aujourd'hui ; aucun client, aucun appel, le plafond ne sert pas ;
 *  - empreintes : Map de l'essai (pour de bon, ou réemploi) ; journal(ligne) : une ligne pour le terminal (identifiants, mots, nombres).
 * Rend { mode, avec_acceptees, arret, phrase, lignes, totaux, depense_eur (ce lancement), total_eur (tout le workflow), plafond_eur, estimation }.
 */
export async function relireScansLot({ ids, mode = 'compter', relire, installee, depense, moyenne = async () => null, identiteEspace, clientPour, tous = false, plafondEur = plafondMaxScans(tous), empreintes = null,
  avecAcceptees = false, reemploi = false, rangerLecture = null, lireLecture = null, auFil = () => {}, journal = () => {}, estErreurAppel = (e) => e instanceof ErreurIaTransitoire }) {
  if (!MODES_SCANS.includes(mode)) throw new TypeError('relireScansLot : mode inconnu');
  const lotMax = tous === true ? LOT_TOUS_MAX : LOT_SCANS_MAX;
  const structurellesMax = tous === true ? STRUCTURELLES_TOUS_MAX : STRUCTURELLES_MAX;
  if (!Array.isArray(ids) || ids.length > lotMax || !ids.every((x) => typeof x === 'string' && UUID.test(x)) || new Set(ids).size !== ids.length) throw new TypeError(`relireScansLot : ids invalides (${lotMax} au plus)`);
  if (!(Number(plafondEur) > 0) || Number(plafondEur) > plafondMaxScans(tous)) throw new TypeError(`relireScansLot : plafond invalide (entre 0 et ${plafondMaxScans(tous)} €)`);
  if ((mode === 'essai' && typeof rangerLecture !== 'function') || ((mode === 'pour_de_bon' || reemploi) && typeof lireLecture !== 'function')) throw new TypeError('relireScansLot : où ranger ou lire les lectures de l\'essai ?');
  if (reemploi && (mode !== 'essai' || tous !== true)) throw new TypeError('relireScansLot : le réemploi est un essai, tous fournisseurs');
  const reprend = mode === 'pour_de_bon' || reemploi;
  const t = { lues: 0, ecrites: 0, a_ecrire: 0, gardees: 0, identiques: 0, sans_appel: 0, relisibles: 0, refusees: 0, non_lues: 0, erreurs: 0, appels: 0 };
  let appelsPrevus = 0;
  const rapport = { mode, avec_acceptees: avecAcceptees === true, ...(tous === true ? { tous: true } : {}), ...(reemploi ? { reemploi: true } : {}), arret: 'fin', phrase: null, lignes: [], totaux: t, depense_eur: 0, total_eur: null, plafond_eur: Number(plafondEur), estimation: null };
  const fin = (arret, phrase = null, restantes = []) => {
    rapport.arret = arret;
    rapport.phrase = phrase;
    for (const id of restantes) rapport.lignes.push({ id, resultat: 'non_lue', raisons: [] });
    t.non_lues += restantes.length;
    if (phrase) journal(phrase);
    journal(`Fin (${arret}) : ${phraseTotaux(rapport)}`);
    return rapport;
  };
  if (!ids.length) return fin('vide', PHRASE_VIDE_SCANS);
  if (reprend && !essaiCouvreScans(empreintes, ids)) return fin('sans_essai', PHRASE_SANS_ESSAI_SCANS, ids);
  if ((await installee()) !== true) return fin('pas_installee', PHRASE_PAS_INSTALLEE, ids);
  const identite = await Promise.resolve().then(identiteEspace).catch(() => null);
  if (!identite?.siren) return fin('identite_espace_illisible', PHRASE_IDENTITE_ILLISIBLE, ids);
  let client = null;
  if (mode === 'essai' && !reemploi) {
    client = await Promise.resolve().then(clientPour).catch(() => null);
    if (!client) return fin('cle_absente', PHRASE_CLE_ABSENTE, ids);
  }
  const lireTotal = async () => { const v = montantLu(await depense()); rapport.total_eur = arrondi(v); return v; };
  let depart;
  try { depart = await lireTotal(); } catch { return fin('depense_illisible', 'La dépense déjà faite est illisible dans la base : rien n\'a été lu.', ids); }
  if (mode === 'essai') journal(PHRASE_ESSAI_SCANS);

  let appelsDAffilee = 0;
  let structurellesDAffilee = 0;
  for (const [n, factureId] of ids.entries()) {
    let avant = depart;
    if (mode !== 'compter') {
      try { avant = await lireTotal(); } catch { return fin('depense_illisible', 'La dépense déjà faite est illisible dans la base : le lot s\'arrête.', ids.slice(n)); }
      rapport.depense_eur = arrondi(avant - depart);
      if (mode === 'essai' && !reemploi && avant > Number(plafondEur) - MARGE_FACTURE_EUR) return fin('plafond', `Plafond total de ${plafondEur} € atteint (essais et lancements précédents compris) : ${ids.length - n} facture(s) non lue(s).`, ids.slice(n));
    }
    const ligne = { id: factureId, resultat: null, raisons: [], cout_eur: null };
    let arret = null;
    try {
      const lectureEssai = reprend ? await lireLecture(factureId) : null;
      if (reprend && !lectureEssai) throw new ErreurPorte(409, 'lecture_essai_absente', 'La lecture de l\'essai n\'est pas rangée : refais l\'essai.');
      const r = await relire({ factureId, mode, client, identite, empreinteAttendue: empreintes?.get(factureId.toLowerCase()) ?? null, lectureEssai });
      if (r.lecture_essai) await rangerLecture(factureId, r.lecture_essai);   // avant la ligne du rapport : une empreinte écrite a toujours sa lecture
      if (r.sans_appel) {
        ligne.resultat = 'sans_appel';
        ligne.raisons = [r.sans_appel];
        t.sans_appel += 1;
      } else if (r.relisible) {
        ligne.resultat = 'relisible';
        t.relisibles += 1;
        appelsPrevus += tous === true && !r.regle ? 1 : APPELS_MAX_SCAN;   // sans consigne de fournisseur, le moteur ne fait qu'un appel
      } else {
        Object.assign(ligne, { resultat: r.resultat, raisons: [...(r.raisons ?? [])], lignes: r.lignes, liens: r.liens_articles ?? null, appels: r.appels ?? 0, empreinte: r.empreinte ?? null, cadres_a_perdre: r.cadres_a_perdre ?? null });
        t.lues += 1;
        t.appels += ligne.appels;
        if (r.ecrit) t.ecrites += 1; else if (r.resultat === 'gardee') t.gardees += 1; else if (r.resultat === 'identique') t.identiques += 1; else t.a_ecrire += 1;
        appelsDAffilee = 0;
        structurellesDAffilee = ligne.raisons.includes(RAISON_STRUCTURELLE_SCANS) ? structurellesDAffilee + 1 : 0;
        if (r.liens_a_refaire) arret = ['liens_a_refaire', 'Les liens d\'article et les carnets de cette facture n\'ont pas été refaits : le lot s\'arrête (la relecture par le code de cette facture les refera).'];
      }
    } catch (e) {
      if (estErreurAppel(e)) {
        ligne.resultat = 'erreur_appel';
        t.erreurs += 1;
        appelsDAffilee += 1;
        structurellesDAffilee = 0;
      } else if (e instanceof ErreurPorte && e.statut < 500) {
        // Un refus attendu (facture introuvable, changée pendant la relecture) : une ligne du rapport, le lot continue.
        ligne.resultat = 'refusee';
        ligne.raisons = [String(e.code)];
        t.refusees += 1;
      } else {
        ligne.resultat = 'erreur_inattendue';
        t.erreurs += 1;
        arret = ['erreur_inattendue', `Erreur inattendue (${String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30)}) : le lot s'arrête.`];
      }
    }
    if (mode !== 'compter') {
      try { const apres = await lireTotal(); ligne.cout_eur = Math.max(0, arrondi(apres - avant)); rapport.depense_eur = arrondi(apres - depart); } catch { /* coût vide ; la facture suivante relit la dépense et s'arrête si elle est encore illisible */ }
    }
    rapport.lignes.push(ligne);
    auFil({ ...rapport, arret: 'en_cours' });   // un long lancement coupé en route ne perd pas ce qu'il a payé
    journal(`${factureId} : ${ligne.resultat}${ligne.raisons.length ? ` (${ligne.raisons.join(', ')})` : ''}`);
    const reste = ids.slice(n + 1);
    if (arret) return fin(...arret, reste);
    if (appelsDAffilee >= ERREURS_APPEL_MAX) return fin('erreurs_appel', `${ERREURS_APPEL_MAX} erreurs d'appel à l'IA d'affilée : le lot s'arrête.`, reste);
    if (structurellesDAffilee >= structurellesMax) return fin('refus_structurels', `${structurellesMax} refus « ${RAISON_STRUCTURELLE_SCANS} » d'affilée : le lot s'arrête.`, reste);
  }
  if (mode === 'compter') {
    const m = await moyenne();
    const prevus = appelsPrevus;
    rapport.estimation = { appels_prevus: prevus, cout_eur: m === null || m === undefined || !Number.isFinite(Number(m)) ? null : arrondi(prevus * Number(m)) };
  }
  return fin('fin');
}

/** Les totaux en une phrase : des mots et des nombres, jamais une valeur de facture. */
function phraseTotaux(r) {
  const t = r.totaux;
  const argent = `déjà dépensé en tout ${r.total_eur ?? 'inconnu'}${r.total_eur === null ? '' : ' €'}, reste ${r.total_eur === null ? 'inconnu' : `${Math.max(0, arrondi(r.plafond_eur - r.total_eur))} €`} sous le plafond total de ${r.plafond_eur} €`;
  if (r.mode === 'compter') {
    const e = r.estimation;
    return `${t.relisibles} relisible(s), ${t.sans_appel} sans appel, ${t.refusees} refusée(s), ${t.non_lues} non lue(s), ${t.erreurs} erreur(s) ; `
      + `${e ? `${e.appels_prevus} appel(s) prévu(s) pour un passage, ${e.cout_eur === null ? 'coût inconnu' : `environ ${e.cout_eur} €`} ; ` : ''}${argent}.`;
  }
  return `${t.ecrites} écrite(s), ${t.a_ecrire} à écrire (essai), ${t.identiques} identique(s), ${t.gardees} gardée(s), ${t.sans_appel} sans appel, ${t.refusees} refusée(s), ${t.non_lues} non lue(s), ${t.erreurs} erreur(s) ; `
    + `${t.appels} appel(s), ${r.depense_eur} € pour ce lancement ; ${argent} (coût inconnu compté ${COUT_INCONNU_EUR} €).`;
}

/** Le rapport en texte (fichier HORS du dépôt) : identifiants, mots d'état, nombres, empreintes, coûts. Jamais un numéro, un nom, un libellé ni un montant de facture. */
export function texteRapportScans(r, { le = new Date().toISOString(), versionRegles = 'inconnue' } = {}) {
  const l = [`${TITRES[r.mode]} — ${le}`, ''];
  if (r.mode === 'essai') l.push(PHRASE_ESSAI_SCANS, '');
  if (r.reemploi) l.push(PHRASE_REEMPLOI, '');
  l.push(`Version des règles : ${versionRegles}. ${r.tous ? 'Portée : tous les fournisseurs, toutes les factures non rejetées' : `Factures qui comptent : ${r.avec_acceptees ? 'OUI (--avec-acceptees donné)' : 'non'}`}.`, `Arrêt : ${r.arret}${r.phrase ? ` — ${r.phrase}` : ''}`, '',
    '| facture | résultat | raisons | lignes avant | lignes après | lignes avec article avant | liens gardés | appels | empreinte | coût (€) | cadres jaunes qui seraient perdus |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const x of r.lignes) l.push(`| ${[x.id, x.resultat, x.raisons.join(', '), x.lignes?.avant, x.lignes?.apres, x.liens?.avant, x.liens?.reportes, x.appels, x.empreinte, x.cout_eur, x.cadres_a_perdre].map((v) => v ?? '').join(' | ')} |`);
  l.push('', `Totaux : ${phraseTotaux(r)}`);
  return `${l.join('\n')}\n`;
}
