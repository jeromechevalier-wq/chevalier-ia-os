// RELIRE PAR LE CODE TOUTE FACTURE, EN LOT (brief B6b, migration 140) : la porte commune à l'écran (route /action, préfixe `achats_relire_code_`), à l'assistant (dans le processus
// du serveur MCP, `executerAssistant`) et au lanceur sans écran (outils/base/relire-par-code-lot.mjs). Le cœur (une facture) est `relireParCode` de relecture-facture.js.
// Gratuit : aucun appel à une IA (le client d'IA reste une porte fermée). Rien d'automatique : seulement sur ordre. Essai par défaut (lecture seule, rien d'écrit ni journalisé).
// Trois actions :
//  - `achats_relire_code_essayer` { factures: [uuid] | fournisseur_id: uuid | tout_l_espace: true, suite? } : l'ESSAI, 25 factures au plus par appel, curseur `suite` ;
//  - `achats_relire_code_lancer` (mêmes clés) : la relecture pour de bon, une facture après l'autre ; arrêt à la première erreur inattendue ;
//  - `achats_relire_code_lire` { facture_id } (20 fiches au plus) ou { a_reprendre: true, suite? } (50 au plus) : les fiches d'enquête (vues v_relectures_code*, sous la porte).
//    Par défaut un RÉSUMÉ par fiche (quand, qui, par où, résultat, raisons, signalements, nombres de lignes) ; { facture_id, journal_id } : le détail complet d'UNE fiche.
// LANCER est lié à l'essai : `attendu` = le nombre de factures à relire annoncé par l'essai (`a_relire`) ; obligatoire pour l'assistant ; s'il a changé, refus « essai_perime ».
// DROITS, à CHAQUE appel, avant tout le reste (avant la forme de la demande et la base) : écran = voie de l'écran + e-mail dans COMPTES_BASE ; assistant = voie d'un assistant NOMMÉ
// (assistant_claude ou assistant_chatgpt) + e-mail dans COMPTES_BASE + profil (lecture pour essayer et lire, écriture pour lancer) + le mot OUI pour lancer. Refusés : n8n, l'assistant
// sans nom, les robots, un éditeur ou un lecteur d'un espace, l'assistant d'un client.
// RIEN sur les négociations dans les réponses ni le rapport (réponse 2 du propriétaire) : la trace est dans la fiche d'enquête seulement. Jamais un numéro, un nom ni un montant dans le rapport.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché (RESERVEES_JEROME, .github/A-FAIRE.md).
import { ErreurPorte } from './porte-requetes.js';
import { creerAccesBase, ConfigurationAbsente, PAR_OU, UTILISATEUR_ROBOT_LECTURE, UTILISATEUR_ROUTINE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { lireFacture as lireFactureMoteur } from './lecture-factures/moteur.js';
import { identiteDestinataire } from '../../partage/achats-identite.js';
import { avecIbansConnus } from './ibans-regles-lecture.js';
import { relireParCode, relectureCodeInstallee, RESULTATS_CODE, RAISONS_CODE, SIGNALEMENTS_CODE } from './relecture-facture.js';
import { versionRegles as versionReglesLecture } from './version-regles-lecture.js';
import { nouveauLot } from './factures-reperes-refaire.js';

export const PREFIXE_RELIRE_CODE = 'achats_relire_code_';
export const ACTION_RELIRE_CODE_ESSAYER = 'achats_relire_code_essayer';
export const ACTION_RELIRE_CODE_LANCER = 'achats_relire_code_lancer';
export const ACTION_RELIRE_CODE_LIRE = 'achats_relire_code_lire';
export const ACTIONS_RELIRE_CODE = Object.freeze([ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER, ACTION_RELIRE_CODE_LIRE]);
export const PAR_APPEL_MAX = 25;
export const FICHES_FACTURE_MAX = 20;
export const FICHES_A_REPRENDRE_MAX = 50;
export const LOT_CODE_MAX = 5000;
export const ROBOT_RELECTURE_CODE = Object.freeze({ voie: 'robot_lecture', utilisateur: UTILISATEUR_ROBOT_LECTURE });
export const ROUTINE_RELECTURE_CODE = Object.freeze({ voie: 'routine', utilisateur: UTILISATEUR_ROUTINE });
export const PAR_OU_LOT = 'lot';

const VOIES_ASSISTANT = Object.freeze(['assistant_claude', 'assistant_chatgpt']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
const PROFILS_LECTURE = Object.freeze(['lecture', 'ecriture', 'complet']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLES_PORTEE = Object.freeze(['action', 'factures', 'fournisseur_id', 'tout_l_espace', 'suite']);
const CLES = Object.freeze({
  // B6c : `detail: true` avec UNE facture : l'essai rend en plus la fiche d'enquête PRÉVUE (rien n'est écrit ni journalisé). Mêmes droits que l'essai et que la lecture des fiches.
  [ACTION_RELIRE_CODE_ESSAYER]: Object.freeze([...CLES_PORTEE, 'detail']),
  [ACTION_RELIRE_CODE_LANCER]: Object.freeze([...CLES_PORTEE, 'attendu']),
  [ACTION_RELIRE_CODE_LIRE]: Object.freeze(['action', 'facture_id', 'journal_id', 'a_reprendre', 'suite']),
});
const CLES_ASSISTANT = Object.freeze({ ...CLES, [ACTION_RELIRE_CODE_LANCER]: Object.freeze([...CLES_PORTEE, 'attendu', 'confirmation']) });

export const MESSAGES_RELIRE_CODE = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  reserve_jerome: 'Cette relecture est réservée au responsable de l\'application.',
  demande_invalide: 'Demande invalide.',
  portee_invalide: 'Donne UNE portée : une liste de factures (25 au plus), un fournisseur, ou tout l\'espace.',
  profil_insuffisant: 'Ton assistant est connecté en lecture seule : la relecture pour de bon demande l\'accès en écriture.',
  confirmation_obligatoire: 'Demande d\'abord OUI à la personne, après lui avoir annoncé le résultat de l\'essai.',
  attendu_obligatoire: 'Donne le nombre de factures à relire annoncé par l\'essai (attendu).',
  essai_perime: 'Le nombre de factures à relire a changé depuis l\'essai : refais l\'essai.',
  non_installe: 'La relecture par le code de toute facture n\'est pas encore installée dans cette base.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  echec: 'La relecture n\'a pas pu se faire. Réessaie.',
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_RELIRE_CODE[code]);

// La portée, lue sous la porte (voie de l'appelant ou routine), triée par identifiant : le curseur `suite` est le dernier identifiant rendu.
export const SQL_PORTEE = 'select i.id from public.factures_identite i where ($1::uuid is null or i.fournisseur_id = $1::uuid) and ($2::uuid is null or i.id > $2::uuid) order by i.id limit $3';
const SQL_EXISTE = 'select i.id from public.factures_identite i where i.id = any($1::uuid[])';
const COLONNES_FICHE = 'v.journal_id, v.facture_id, v.quand, v.qui, v.par_ou, v.version_regles, v.regle_fournisseur, v.resultat, v.raisons, v.scan_avant, v.scan_apres, '
  + 'v.entete_avant, v.entete_apres, v.lignes_avant, v.lignes_apres, v.lecture_du_jour, v.lignes_gardees, v.signalements, v.lot';
// Le RÉSUMÉ d'une fiche (par défaut : 20 fiches × toutes les lignes × 3 photos serait trop gros, relecture Fable du 22/12) ; le détail complet pour UNE fiche.
const COLONNES_RESUME = 'v.journal_id, v.facture_id, v.quand, v.qui, v.par_ou, v.version_regles, v.resultat, v.raisons, v.signalements, v.lot, v.scan_avant, v.scan_apres, '
  + 'case when jsonb_typeof(v.lignes_avant) = \'array\' then jsonb_array_length(v.lignes_avant) end as nb_lignes_avant, '
  + 'case when jsonb_typeof(v.lignes_apres) = \'array\' then jsonb_array_length(v.lignes_apres) end as nb_lignes_apres';
export const SQL_FICHES_FACTURE = `select ${COLONNES_RESUME} from public.v_relectures_code v where v.facture_id = $1 order by v.quand desc, v.journal_id desc limit ${FICHES_FACTURE_MAX}`;
export const SQL_FICHE_DETAIL = `select ${COLONNES_FICHE} from public.v_relectures_code v where v.facture_id = $1 and v.journal_id = $2`;
export const SQL_FICHES_A_REPRENDRE = `select ${COLONNES_RESUME} from public.v_relectures_code_a_reprendre v where ($1::uuid is null or v.facture_id > $1::uuid) order by v.facture_id limit ${FICHES_A_REPRENDRE_MAX + 1}`;

/** Le fichier des ids du lanceur (un par ligne ; lignes vides ignorées) → { ids } (doublons retirés, ordre gardé) ou { erreur } (rien n'est lancé). */
export function lireIdsCode(texte) {
  const lignes = String(texte ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fausses = lignes.filter((l) => !UUID.test(l));
  if (fausses.length) return { erreur: `${fausses.length} ligne(s) ne sont pas des identifiants de facture : rien n'a été lu.` };
  const ids = [...new Set(lignes.map((l) => l.toLowerCase()))];
  if (ids.length > LOT_CODE_MAX) return { erreur: `${ids.length} factures : ${LOT_CODE_MAX} au plus par lancement. Rien n'a été lu.` };
  return { ids };
}

/**
 * B6c : le lanceur peut-il écrire la fiche PRÉVUE d'une facture dans ce dossier (--detail) ? Rend null (oui, ou --detail absent), ou la phrase du refus (rien n'est lancé).
 * Jamais dans le dépôt (public) : la fiche porte le contenu de la facture. UNE facture, donnée par --ids ; jamais pour de bon.
 */
export function raisonRefusDetail({ dossier, demande = dossier !== undefined, racine, pourDeBon = false, ids = null, sep = '/' }) {
  if (!demande) return null;
  if (typeof dossier !== 'string' || !dossier.trim() || dossier.startsWith('--')) return 'Donne --detail <dossier hors du dépôt>.';
  if (pourDeBon) return '--detail ne sert qu\'en essai (sans --pour-de-bon).';
  if (!Array.isArray(ids) || ids.length !== 1) return '--detail demande --ids avec UNE seule facture.';
  const absolu = resoudre(dossier, sep); const r = resoudre(racine, sep);
  if (absolu === r || absolu.startsWith(`${r}${sep}`)) return 'La fiche prévue ne s\'écrit jamais dans le dépôt (public) : choisis un dossier ailleurs.';
  return null;
}
/** Un chemin absolu sans « . » ni « .. » (le lanceur donne des chemins déjà résolus ; ceci ne lit pas le disque). */
function resoudre(chemin, sep) {
  const morceaux = [];
  for (const m of String(chemin ?? '').split(sep)) { if (m === '' || m === '.') continue; if (m === '..') morceaux.pop(); else morceaux.push(m); }
  return `${sep}${morceaux.join(sep)}`;
}

/** Les totaux vides du rapport : par mot de résultat, par raison, par signalement ; lignes et liens. Rien sur les négociations. */
export function totauxVides() {
  return {
    factures: 0,
    resultats: Object.fromEntries(RESULTATS_CODE.map((m) => [m, 0])),
    raisons: Object.fromEntries(RAISONS_CODE.map((r) => [r, 0])),
    signalements: Object.fromEntries(SIGNALEMENTS_CODE.map((s) => [s, 0])),
    refus: {},
    lignes_sans_article: 0, liens_reportes: 0, lignes_reliees: 0, articles_crees: 0, liens_a_refaire: 0, scans_ajoutes: 0, fiches: 0, regroupements_suivis: 0, valeurs_gardees_a_part: 0, valeurs_non_imprimees: 0, valeurs_perdues: 0,
  };
}
/** Les quantités et les prix que des lignes relues n'ont plus (port, lignes offertes), selon leur sort (valeursRetirees de relecture-facture.js). */
const CLE_VALEUR = Object.freeze({ gardee_a_part: 'valeurs_gardees_a_part', non_imprimee: 'valeurs_non_imprimees', perdue: 'valeurs_perdues' });
const MOT_SORT = Object.freeze({ gardee_a_part: 'gardé à part', non_imprimee: 'pas imprimé', perdue: 'PERDU' });
const MOT_CHAMP = Object.freeze({ quantite: 'quantité', prix_unitaire_ht: 'prix' });
/** Ajoute le bilan d'UNE facture aux totaux. */
export function compter(totaux, r) {
  totaux.factures += 1;
  for (const m of r.mots ?? []) if (Object.hasOwn(totaux.resultats, m)) totaux.resultats[m] += 1;
  for (const x of r.raisons ?? []) if (Object.hasOwn(totaux.raisons, x)) totaux.raisons[x] += 1;
  for (const s of r.signalements ?? []) if (Object.hasOwn(totaux.signalements, s)) totaux.signalements[s] += 1;
  totaux.lignes_sans_article += Number(r.liens?.sans_article ?? 0);
  totaux.liens_reportes += Number(r.liens?.reportes ?? 0);
  totaux.lignes_reliees += Number(r.liens?.reliees ?? 0);
  totaux.articles_crees += Number(r.liens?.articles_crees ?? 0);
  totaux.regroupements_suivis += Number(r.liens?.regroupements_suivis ?? 0);   // A18 (150)
  for (const v of r.valeurs_retirees ?? []) { const k = CLE_VALEUR[v.sort]; if (k) totaux[k] += 1; }
  if (r.liens_a_refaire) totaux.liens_a_refaire += 1;
  if (r.ecrit) totaux.scans_ajoutes += 1;
  if (r.fiche) totaux.fiches += 1;
  return totaux;
}
/** Ce qui sort d'UNE facture vers l'écran, l'assistant ou le rapport : identifiant, mots, raisons, signalements, comptages. Jamais un numéro, un nom ni un montant. */
export const bilanCourt = (r) => ({ factureId: r.factureId, resultat: r.resultat, raisons: r.raisons, signalements: r.signalements, ecrit: Boolean(r.ecrit), fiche: Boolean(r.fiche),
  lignes: r.lignes, liens: r.liens, ...(r.liens_a_refaire ? { liens_a_refaire: true, liens_erreur: r.liens_erreur ?? 'echec' } : {}),
  // B6c (141) : les lignes gardées par le mélange (position et raison seulement) ; une ligne touchée introuvable : la précision et la position en cause.
  ...(r.valeurs_retirees?.length ? { valeurs_retirees: r.valeurs_retirees } : {}),
  ...(Array.isArray(r.lignes_gardees) ? { lignes_gardees: r.lignes_gardees } : {}), ...(r.precision !== undefined ? { precision: r.precision, position: r.position ?? null } : {}) });

/**
 * LE LOT : une facture après l'autre. `relireUne(factureId)` rend le bilan de relireParCode ou lève. Une ErreurPorte (refus attendu : facture introuvable, changée pendant la relecture)
 * est comptée et le lot continue ; toute autre erreur l'ARRÊTE (les factures restantes sont « non relues »). Une facture dont les liens et les carnets n'ont pas pu être refaits
 * (liens_a_refaire : la marque est sur sa fiche) ARRÊTE aussi le lot après elle (règle du propriétaire : arrêt au premier recul ; relecture Fable du croisement 137 × 140).
 * Rend { essai, arret: 'fin' | 'vide' | 'erreur' | 'liens_a_refaire', factures: [bilanCourt | { factureId, refus }], totaux, non_relues }.
 */
export async function relireLotParCode({ ids, relireUne, essai = true, journal = () => {} }) {
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string' && UUID.test(x)) || new Set(ids).size !== ids.length) throw new TypeError('relireLotParCode : ids invalides');
  const sortie = { essai, arret: 'fin', factures: [], totaux: totauxVides(), non_relues: 0 };
  if (!ids.length) { sortie.arret = 'vide'; return sortie; }
  for (const [n, factureId] of ids.entries()) {
    try {
      const r = await relireUne(factureId);
      compter(sortie.totaux, r);
      sortie.factures.push(bilanCourt(r));
      journal(`${factureId} : ${r.resultat}${r.raisons?.length ? ` (${r.raisons.join(', ')})` : ''}${r.signalements?.length ? ` [${r.signalements.join(', ')}]` : ''}`);
      if (r.liens_a_refaire) {
        sortie.arret = 'liens_a_refaire';
        sortie.non_relues = ids.length - n - 1;
        journal(`${factureId} : liens et carnets pas refaits (${r.liens_erreur ?? 'echec'}), le lot s'arrête (${ids.length - n - 1} facture(s) non relue(s)) ; la relecture suivante de cette facture les refera.`);
        return sortie;
      }
    } catch (e) {
      if (e instanceof ErreurPorte) {
        sortie.totaux.refus[e.code] = (sortie.totaux.refus[e.code] ?? 0) + 1;
        sortie.factures.push({ factureId, refus: e.code });
        journal(`${factureId} : refus ${e.code}`);
        continue;
      }
      sortie.arret = 'erreur';
      sortie.non_relues = ids.length - n;
      journal(`${factureId} : erreur inattendue, le lot s'arrête (${ids.length - n} facture(s) non relue(s)).`);
      return sortie;
    }
  }
  return sortie;
}

/** Le texte du rapport (fichier hors du dépôt) : les totaux puis une ligne par facture (identifiant, mots, raisons, signalements). */
export function texteRapportCode(rapport, { versionRegles = 'inconnue' } = {}) {
  const t = rapport.totaux;
  const non0 = (o) => Object.entries(o).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ') || 'aucun';
  const lignes = [
    `Relecture par le code — ${rapport.essai ? 'ESSAI (rien n\'a été écrit)' : 'POUR DE BON'} — fin : ${rapport.arret} — version des règles : ${versionRegles}`,
    `Factures : ${t.factures} relue(s)${rapport.non_relues ? `, ${rapport.non_relues} non relue(s)` : ''}`,
    `Résultats : ${non0(t.resultats)}`,
    `Raisons : ${non0(t.raisons)}`,
    `Signalements : ${non0(t.signalements)}`,
    `Refus : ${non0(t.refus)}`,
    `Lignes sans article : ${t.lignes_sans_article} ; liens reportés : ${t.liens_reportes} ; lignes reliées : ${t.lignes_reliees} ; articles créés : ${t.articles_crees} ; liens à refaire : ${t.liens_a_refaire} ; regroupements suivis : ${t.regroupements_suivis ?? 0}`,
    `Quantités et prix retirés des lignes : ${t.valeurs_gardees_a_part ?? 0} gardé(s) à part ; ${t.valeurs_non_imprimees ?? 0} pas imprimé(s) ; ${t.valeurs_perdues ?? 0} perdu(s)`,
    `Scans ajoutés : ${t.scans_ajoutes} ; fiches d'enquête : ${t.fiches}`,
    '',
    ...rapport.factures.map((f) => (f.refus ? `${f.factureId}\trefus\t${f.refus}` : `${f.factureId}\t${f.resultat}\t${(f.raisons ?? []).join(',')}\t${(f.signalements ?? []).join(',')}${f.liens_erreur ? `\tliens pas refaits : ${f.liens_erreur}` : ''}`
      + `${f.valeurs_retirees?.length ? `\tretirés des lignes : ${f.valeurs_retirees.map((v) => `${MOT_CHAMP[v.champ]} ligne ${v.position} (${MOT_SORT[v.sort]})`).join(', ')}` : ''}`
      + `${f.lignes_gardees?.length ? `\tlignes gardées : ${f.lignes_gardees.map((g) => `${g.position} (${g.raison})`).join(', ')}` : ''}${f.precision ? `\tligne touchée introuvable : ${f.precision}${f.position ? `, position ${f.position}` : ''}` : ''}`)),
  ];
  return `${lignes.join('\n')}\n`;
}

/**
 * Fabrique le service. `comptesJerome` (COMPTES_BASE, tableau ou fonction asynchrone) ; `lireIdentite` (l'identité de l'espace, pour ne jamais la prendre pour un fournisseur) ;
 * `stockage` (les PDF) ; `lireFacture` (le moteur, injectable pour les tests) ; `versionRegles` (fonction asynchrone).
 * Rend { actions, prefixe, ecranSeulement: true, executer, executerAssistant, relireUne }.
 */
export function creerServiceRelectureCode({ lireConfiguration, ouvrirConnexion, stockage, lireIdentite = null, comptesJerome = [], lireFacture = lireFactureMoteur,
  versionRegles = versionReglesLecture, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const email = (appelant) => (typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();
  async function estJerome(e) {
    if (!e.includes('@')) return false;
    try { return (await emailDans(comptesJerome, e, 'normalisee')) === true; } catch { return false; }   // liste illisible = personne
  }
  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  async function identiteEspace() {
    if (typeof lireIdentite !== 'function') return null;
    try {
      const { fiche, ancien } = await lireIdentite();
      const i = identiteDestinataire(fiche, ancien);
      return i ? { siren: i.siren ?? null, siret: i.siret ?? null, noms: [...(i.noms ?? []), ...(i.alias ?? [])] } : null;
    } catch { return null; }
  }
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01' || e?.code === '42883') return refus(503, 'non_installe');
    return refus(500, 'echec');
  }
  /** La portée fermée : UNE des trois (liste, fournisseur, tout l'espace) ; `suite` seulement avec fournisseur ou tout l'espace. */
  function portee(d) {
    const avec = ['factures', 'fournisseur_id', 'tout_l_espace'].filter((k) => d[k] !== undefined);
    if (avec.length !== 1) throw refus(400, 'portee_invalide');
    if (d.suite !== undefined && (d.factures !== undefined || typeof d.suite !== 'string' || !UUID.test(d.suite))) throw refus(400, 'portee_invalide');
    if (d.factures !== undefined) {
      if (!Array.isArray(d.factures) || !d.factures.length || d.factures.length > PAR_APPEL_MAX || !d.factures.every((x) => typeof x === 'string' && UUID.test(x))) throw refus(400, 'portee_invalide');
      return { ids: [...new Set(d.factures.map((x) => x.toLowerCase()))] };
    }
    if (d.fournisseur_id !== undefined && (typeof d.fournisseur_id !== 'string' || !UUID.test(d.fournisseur_id))) throw refus(400, 'portee_invalide');
    if (d.tout_l_espace !== undefined && d.tout_l_espace !== true) throw refus(400, 'portee_invalide');
    return { fournisseur: d.fournisseur_id ?? null, suite: d.suite ?? null };
  }
  /** Les identifiants à relire (25 au plus) et le curseur suivant, lus sous la porte (voie de l'appelant). Une liste donnée : seulement celles qui existent dans CET espace. */
  async function idsDe(config, appelant, p) {
    return acces.dansTransaction(config, appelant, true, async (cx) => {
      if (p.ids) {
        const existent = new Set((await cx.interroger(SQL_EXISTE, [p.ids])).rows.map((r) => String(r.id)));
        return { ids: p.ids, inconnues: p.ids.filter((x) => !existent.has(x)), suite: null };
      }
      const rows = (await cx.interroger(SQL_PORTEE, [p.fournisseur, p.suite, PAR_APPEL_MAX + 1])).rows.map((r) => String(r.id));
      const ids = rows.slice(0, PAR_APPEL_MAX);
      return { ids, inconnues: [], suite: rows.length > PAR_APPEL_MAX ? ids[ids.length - 1] : null };
    });
  }
  /** UNE facture (le cœur), pour l'écran, l'assistant et le lanceur. */
  async function relireUne({ config, factureId, qui, parOu, ecrire, lot = null, espace, version, detail = false }) {
    return relireParCode({ lireFacture, acces, robot: ROBOT_RELECTURE_CODE, routine: ROUTINE_RELECTURE_CODE, config, factureId, qui, parOu, stockage, espace,
      versionRegles: version, ecrire, lot, maintenant, detail: detail === true && !ecrire });
  }
  async function faireRelire(appelant, d, ecrire, parOu, qui) {
    const p = portee(d);
    // B6c : l'essai détaillé : `detail: true`, UNE facture donnée par son identifiant, jamais pour de bon.
    if (d.detail !== undefined && (d.detail !== true || ecrire || !p.ids || p.ids.length !== 1)) throw refus(400, 'demande_invalide');
    let fichePrevue;
    const config = await configuration();
    if (!(await relectureCodeInstallee(acces, config, appelant))) throw refus(503, 'non_installe');
    const { ids, inconnues, suite } = await idsDe(config, appelant, p);
    // Les IBAN connus dans la base : demandés seulement pour un fournisseur reconnu par « IBAN et phrase » (ibans-regles-lecture.js).
    const espace = avecIbansConnus(await identiteEspace(), { acces, config, robot: ROBOT_RELECTURE_CODE });
    const version = await versionRegles();
    const lot = ecrire ? nouveauLot(parOu, maintenant) : null;   // même forme que la PR 1303 (« par où », heure, 8 caractères au hasard)
    const a = ids.filter((x) => !inconnues.includes(x));
    if (ecrire && d.attendu !== undefined && d.attendu !== a.length) throw refus(409, 'essai_perime');
    const r = await relireLotParCode({ ids: a, essai: !ecrire, relireUne: async (factureId) => {
      const une = await relireUne({ config, factureId, qui, parOu, ecrire, lot, espace, version, detail: d.detail === true });
      if (d.detail === true) fichePrevue = une.fiche_prevue;
      return une;
    } });
    for (const x of inconnues) { r.factures.push({ factureId: x, refus: 'fiche_introuvable' }); r.totaux.refus.fiche_introuvable = (r.totaux.refus.fiche_introuvable ?? 0) + 1; }
    return { essai: !ecrire, a_relire: a.length, arret: r.arret, versionRegles: version, factures: r.factures, totaux: r.totaux, nonRelues: r.non_relues, suite, ...(lot ? { lot } : {}),
      ...(fichePrevue ? { fiche_prevue: fichePrevue } : {}) };
  }
  async function faireLire(appelant, d) {
    const parFacture = d.facture_id !== undefined;
    if (parFacture === (d.a_reprendre !== undefined)) throw refus(400, 'demande_invalide');
    if (parFacture && (typeof d.facture_id !== 'string' || !UUID.test(d.facture_id) || d.suite !== undefined)) throw refus(400, 'demande_invalide');
    if (d.journal_id !== undefined && (!parFacture || !/^[1-9][0-9]{0,17}$/.test(String(d.journal_id)))) throw refus(400, 'demande_invalide');
    if (!parFacture && (d.a_reprendre !== true || (d.suite !== undefined && (typeof d.suite !== 'string' || !UUID.test(d.suite))))) throw refus(400, 'demande_invalide');
    const config = await configuration();
    if (!(await relectureCodeInstallee(acces, config, appelant))) throw refus(503, 'non_installe');
    return acces.dansTransaction(config, appelant, true, async (cx) => {
      if (parFacture && d.journal_id !== undefined) return { fiches: (await cx.interroger(SQL_FICHE_DETAIL, [d.facture_id, String(d.journal_id)])).rows, detail: true, suite: null };
      if (parFacture) return { fiches: (await cx.interroger(SQL_FICHES_FACTURE, [d.facture_id])).rows, detail: false, suite: null };
      const rows = (await cx.interroger(SQL_FICHES_A_REPRENDRE, [d.suite ?? null])).rows;
      const fiches = rows.slice(0, FICHES_A_REPRENDRE_MAX);
      return { fiches, detail: false, suite: rows.length > FICHES_A_REPRENDRE_MAX ? String(fiches[fiches.length - 1].facture_id) : null };
    });
  }

  /** L'écran (route /action) : voie de l'écran + COMPTES_BASE, EN PREMIER ; puis la forme de la demande. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'relire_code', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (appelant?.voie !== 'navigateur') throw refus(403, 'voie_refusee');
      const qui = email(appelant);
      if (!(await estJerome(qui))) throw refus(403, 'reserve_jerome');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');   // l'essai est sa propre action
      if (!Object.hasOwn(CLES, d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (d.attendu !== undefined && (!Number.isInteger(d.attendu) || d.attendu < 0)) throw refus(400, 'demande_invalide');
      const appel = { voie: 'navigateur', utilisateur: qui };
      const r = d.action === ACTION_RELIRE_CODE_LIRE ? await faireLire(appel, d) : await faireRelire(appel, d, d.action === ACTION_RELIRE_CODE_LANCER, PAR_OU.navigateur, qui);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  /** L'assistant (serveur MCP, dans ce processus) : voie d'un assistant NOMMÉ + COMPTES_BASE + profil, EN PREMIER ; OUI pour lancer. */
  async function executerAssistant(appelant, demande) {
    const debut = maintenant();
    const d = demande && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const parOu = typeof appelant?.voie === 'string' && Object.hasOwn(PAR_OU, appelant.voie) ? PAR_OU[appelant.voie] : '-';
    const noter = (statut, code) => journal({ action: typeof d.action === 'string' ? d.action : 'relire_code', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut, par_ou: parOu });
    try {
      if (!VOIES_ASSISTANT.includes(appelant?.voie)) throw refus(403, 'voie_refusee');
      const qui = email(appelant);
      if (!(await estJerome(qui))) throw refus(403, 'reserve_jerome');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      if (!Object.hasOwn(CLES_ASSISTANT, d.action)) throw refus(400, 'demande_invalide');
      const ecriture = d.action === ACTION_RELIRE_CODE_LANCER;
      if (!(ecriture ? PROFILS_ECRITURE : PROFILS_LECTURE).includes(appelant?.profil)) throw refus(403, 'profil_insuffisant');
      if (Object.keys(d).some((k) => !CLES_ASSISTANT[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (ecriture && d.confirmation !== 'OUI') throw refus(400, 'confirmation_obligatoire');
      if (ecriture && (!Number.isInteger(d.attendu) || d.attendu < 0)) throw refus(400, 'attendu_obligatoire');
      if (ecriture && typeof appelant?.avantEcriture === 'function') await appelant.avantEcriture();
      const { confirmation, ...sansOui } = d;
      const appel = { voie: appelant.voie, utilisateur: qui };
      const r = d.action === ACTION_RELIRE_CODE_LIRE ? await faireLire(appel, sansOui) : await faireRelire(appel, sansOui, ecriture, parOu, qui);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_RELIRE_CODE, prefixe: PREFIXE_RELIRE_CODE, ecranSeulement: true, executer, executerAssistant, relireUne, acces };
}
