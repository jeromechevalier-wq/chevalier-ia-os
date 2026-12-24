// Le service des ACTIONS du Courrier (module Courrier V1, PR 3, 03/12/2026) : trier une pièce, ajouter une règle, retirer une règle. Modèle : base/achats-base.js.
// (PR 4, 03/12/2026 : cinq actions, voir plus bas.) Trois actions de la PR 3, liste FERMÉE (ACTIONS_COURRIER) : aucune action d'étiquette (D32 : les étiquettes de départ sont posées par la base, aucune porte ne les change), aucun appel à une IA.
// Qui l'appelle : seulement la porte (route POST /action/<nom> de porte-base.js), voie `navigateur` (écran, jeton Firebase vérifié par la porte). Toute autre voie est refusée ICI,
// avant de lire la configuration et d'ouvrir la base : n8n (le pont avec le client ne trie rien), les trois voies d'assistant (aucune écriture du Courrier par un assistant :
// leurs outils MCP sont en lecture seule), le robot du Courrier (rôle `robot_courrier` : il propose, il ne trie pas). Un test par voie (tests/courrier-tri-regles.test.js).
// Même transaction que la porte (creerAccesBase) : begin → set local role porte → espace du SECRET (jamais de la demande), app.utilisateur = la personne, app.par_ou → travail → commit.
// Verrous (pg_advisory_xact_lock, libérés au commit) : un par PIÈCE (tri ET recalcul de sa proposition : deux tris au même instant se suivent, jamais un tri jugé contre une proposition
// en cours de recalcul, critère 3.19) et un par ESPACE pour les règles (numéro donné sous verrou, unicité du texte parmi les règles actives, critère 3.6). Ordre fixe quand une action
// prend les deux : l'espace d'abord, puis les pièces par identifiant croissant (jamais d'interblocage).
// Où vit la règle (D29) : le choix de la proposition et la forme comparée sont dans courrier-regles.js (écrits une seule fois, partagés avec le dépôt) ; la base garde ce qu'elle
// garantit seule (ajout seul, clés étrangères, bornes des textes, justesse cohérente, proposition figée, justesse jugée contre la dernière proposition).
import { creerAccesBase, ConfigurationAbsente, exigerEssaiABlanc, comptesEssaiABlancPropres, refusEssaiABlancImpossible, UTILISATEUR_ROBOT_COURRIER } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { etiquettesActives, SQL_REGLES_ACTIVES, SQL_ETIQUETTES } from './courrier-base.js';
import { recevoirPieceCourrier, reponseAchatsValide, ETIQUETTE_BL } from './achats-pont-courrier.js';
import { MESSAGES_COURRIER, choisirProposition, cleVerrouRegles, formeComparee, justesse, motifDeTri, texteDeRegle, PLAFOND_AUTO_PAR_JOUR } from './courrier-regles.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACTION_INCONNUE = 'Action inconnue.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';

/** Seule voie ouverte : l'écran. Chaque autre voie est refusée avec son propre test. */
export const VOIES_COURRIER = Object.freeze(['navigateur']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);
const CODE_ETIQUETTE = /^[a-z][a-z0-9_]{0,40}$/;

/** Les clés permises de chaque action et la forme de chacune (rien d'autre n'est accepté, jamais une identité ni un espace venus de la demande). */
const DEFINITIONS = Object.freeze({
  courrier_trier: Object.freeze({ cles: Object.freeze({ piece_id: 'uuid', etiquette: 'code', tri_vu: 'uuid?', motif: 'motif?' }), obligatoires: Object.freeze(['piece_id', 'etiquette']) }),
  courrier_ajouter_regle: Object.freeze({ cles: Object.freeze({ debut_objet: 'texte', etiquette: 'code' }), obligatoires: Object.freeze(['debut_objet', 'etiquette']) }),
  courrier_retirer_regle: Object.freeze({ cles: Object.freeze({ regle_id: 'uuid' }), obligatoires: Object.freeze(['regle_id']) }),
  // PR 4 : refaire le rangement d'un tri dont le rangement a échoué, et l'export du module (lecture seule, aucun paramètre).
  courrier_reessayer_rangement: Object.freeze({ cles: Object.freeze({ tri_id: 'uuid' }), obligatoires: Object.freeze(['tri_id']) }),
  courrier_exporter: Object.freeze({ cles: Object.freeze({}), obligatoires: Object.freeze([]) }),
});
export const ACTIONS_COURRIER = Object.freeze(Object.keys(DEFINITIONS));
/**
 * Essai à blanc (04/12/2026, porte-base.js) : liste FERMÉE, écrite nom par nom, des actions qui tiennent en UNE transaction (la recopie du fichier du pont vers Achats est coupée
 * à blanc). Une action nouvelle n'est JAMAIS faisable à blanc par défaut : il faut la ranger ici ou dans la liste « refusée » (un test vérifie que toute action est dans l'une des deux).
 */
export const ACTIONS_COURRIER_A_BLANC = Object.freeze(['courrier_trier', 'courrier_ajouter_regle', 'courrier_retirer_regle', 'courrier_reessayer_rangement', 'courrier_exporter']);
export const ACTIONS_COURRIER_REFUSEES_A_BLANC = Object.freeze([]);

function valeurPermise(sorte, v) {
  if (sorte === 'uuid') return typeof v === 'string' && UUID.test(v);
  if (sorte === 'uuid?') return v === undefined || v === null || (typeof v === 'string' && UUID.test(v));
  if (sorte === 'code') return typeof v === 'string' && CODE_ETIQUETTE.test(v);
  if (sorte === 'texte') return typeof v === 'string' && v.length <= 1000;   // la borne de 80 caractères est jugée APRÈS le retrait des espaces (critère 3.22)
  if (sorte === 'motif?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 2000);   // la borne de 500 caractères est jugée APRÈS le retrait des espaces (motifDeTri)
  return false;
}

// Les requêtes (valeurs toujours en paramètres ; rôle `porte` : lecture et ajout seulement).
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_PIECE = 'select p.id, p.courriel_id, p.raison_non_gardee from public.courrier_pieces p where p.id = $1';
// PR 4 : le fichier de la pièce (pour Achats), le dernier rangement réussi d'une pièce, l'écriture d'un rangement, le tri par identifiant.
const SQL_PIECE_FICHIER = 'select p.courriel_id, p.nom_fichier, p.type_mime, p.fichier_path, c.recu_le from public.courrier_pieces p join public.courrier_courriels c on c.id = p.courriel_id where p.id = $1';
const SQL_RANGEMENT_REUSSI = 'select t.etiquette from public.courrier_rangements r join public.courrier_tris t on t.id = r.tri_id where t.piece_id = $1 and r.erreur is null order by r.ordre desc limit 1';
const SQL_RANGEMENT_AJOUT = 'insert into public.courrier_rangements (tri_id, geste, cible_module, cible_id, texte, texte_court, lien_libelle, lien_cible, erreur) '
  + 'values ($1, \'range\', \'achats\', $2, $3, $4, $5, $6, $7)';
const SQL_TRI_PAR_ID = 'select t.id, t.piece_id, t.etiquette from public.courrier_tris t where t.id = $1';
// L'export (lecture seule) : une ligne de plus que la limite pour savoir si la liste a été coupée.
export const EXPORT_LIGNES_MAX = 5000;
const SQL_EXPORT_PIECES = 'select v.piece_id, v.courriel_id, v.recu_le, v.objet, v.nom_fichier, v.proposition, v.proposition_regle_numero, v.tri_id, v.tri_etiquette, v.tri_juste, v.tri_par, v.tri_le, '
  + 'v.rangement_cible_module, v.rangement_cible_id, v.rangement_texte_court, v.rangement_erreur from public.v_courrier v order by v.recu_le desc, v.piece_id limit $1';
const SQL_EXPORT_REGLES = 'select r.numero, r.debut_objet, r.etiquette, r.cree_le, r.cree_par from public.courrier_regles r order by r.numero limit $1';
const SQL_EXPORT_JOURNAL = 'select r.numero, j.geste, j.cree_le, j.cree_par from public.courrier_regles_journal j join public.courrier_regles r on r.id = j.regle_id order by j.ordre limit $1';
const SQL_EXPORT_SANS_PIECE = 'select c.id, c.recu_le, c.objet from public.courrier_courriels c where not exists (select 1 from public.courrier_pieces p where p.courriel_id = c.id) '
  + 'order by c.recu_le desc, c.id limit $1';
const SQL_DERNIER_TRI = 'select t.id from public.courrier_tris t where t.piece_id = $1 order by t.ordre desc limit 1';
const SQL_DERNIERE_PROPOSITION = 'select x.id, x.proposition, x.regle_id from public.courrier_propositions x where x.piece_id = $1 order by x.ordre desc limit 1';
const SQL_TRI = 'insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values ($1, $2, $3, $4, $5, $6, $7) returning id';
// 188 : seulement quand il y a un motif ; sans motif, la requête ne nomme pas la colonne (une base sans 188 et le classement automatique marchent comme avant).
const SQL_TRI_MOTIF = 'insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste, motif) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id';
const SQL_REGLE_DOUBLON = 'select r.id from public.courrier_regles r where r.debut_objet_compare = $1 '
  + 'and not exists (select 1 from public.courrier_regles_journal j where j.regle_id = r.id and j.geste = \'retiree\') limit 1';
const SQL_NUMERO = 'select coalesce(max(numero), 0) + 1 as numero from public.courrier_regles';
const SQL_REGLE_AJOUT = 'insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values ($1, $2, $3, $4) returning id';
const SQL_JOURNAL = 'insert into public.courrier_regles_journal (regle_id, geste) values ($1, $2)';
const SQL_REGLE = 'select r.id, exists (select 1 from public.courrier_regles_journal j where j.regle_id = r.id and j.geste = \'retiree\') as retiree from public.courrier_regles r where r.id = $1';
// Les pièces SANS tri (leur proposition se recalcule), dans l'ordre fixe des identifiants (ordre des verrous).
const SQL_PIECES_NON_TRIEES = 'select p.id as piece_id, p.courriel_id, p.raison_non_gardee, c.objet from public.courrier_pieces p '
  + 'join public.courrier_courriels c on c.id = p.courriel_id where not exists (select 1 from public.courrier_tris t where t.piece_id = p.id) order by p.id';
const SQL_A_UN_TRI = 'select 1 from public.courrier_tris t where t.piece_id = $1 limit 1';
const SQL_PROPOSITION = 'insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values ($1, $2, $3, $4)';

// Le classement automatique (migration 071) : sans elle, rien ne se classe seul.
const SQL_AUTO_INSTALLE = "select to_regprocedure('public.courrier_tri_automatique()') is not null as ok";
const SQL_VERROU_PARTAGE = 'select pg_advisory_xact_lock_shared(hashtextextended($1, 0))';
// L'expéditeur de la pièce a-t-il déjà été classé à la main (071) ? Sinon le robot ne touche à rien.
const SQL_AUTO_EXPEDITEUR = 'select 1 from public.courrier_pieces p join public.courrier_courriels c on c.id = p.courriel_id '
  + 'join public.v_courrier_adresses_autorisees a on a.adresse = public.courrier_adresse(c.expediteur_brut) where p.id = $1 limit 1';
// Les classements vers Achats réussis par le robot depuis minuit (heure de Paris). Compté sous le verrou du plafond, gardé jusqu'au commit.
const SQL_AUTO_DU_JOUR = "select count(*)::int as n from public.courrier_rangements r where r.cree_par = 'robot:courrier' and r.erreur is null "
  + "and r.cree_le >= date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'";
const APPELANT_AUTO = Object.freeze({ voie: 'courrier_auto', utilisateur: UTILISATEUR_ROBOT_COURRIER });

const refusTexte = (statut, code) => new ErreurPorte(statut, code, MESSAGES_COURRIER[code]);

/** Lit les règles actives et les étiquettes (avec leur état « active » d'après les modules allumés de la maison). */
async function lireReglesEtEtiquettes(cx, modulesActifs) {
  const regles = (await cx.interroger(SQL_REGLES_ACTIVES, [])).rows;
  const etiquettes = etiquettesActives((await cx.interroger(SQL_ETIQUETTES, [])).rows, modulesActifs);
  return { regles, etiquettes };
}

/**
 * Le recalcul des propositions des pièces non triées (critère 3.8) : après un ajout ou un retrait de règle, UNE nouvelle ligne par pièce non triée. Chaque pièce est verrouillée
 * (le même verrou que le tri) puis revérifiée : un tri arrivé entre-temps la fige, elle n'est pas touchée.
 */
async function recalculerPropositions(cx, espace, modulesActifs) {
  const { regles, etiquettes } = await lireReglesEtEtiquettes(cx, modulesActifs);
  const pieces = (await cx.interroger(SQL_PIECES_NON_TRIEES, [])).rows;
  let n = 0;
  for (const p of pieces) {
    await cx.interroger(SQL_VERROU, [`courrier_piece:${espace}:${p.piece_id}`]);
    if ((await cx.interroger(SQL_A_UN_TRI, [p.piece_id])).rows.length) continue;   // triée entre-temps : figée
    const r = choisirProposition({ regles, etiquettes, piece: { raison_non_gardee: p.raison_non_gardee }, objet: p.objet });
    await cx.interroger(SQL_PROPOSITION, [p.courriel_id, p.piece_id, r.etiquette, r.regle_id]);
    n += 1;
  }
  return n;
}

/** Les refus de la base, traduits par leur code `detail` (jamais le texte de `pg`). */
export function traduireErreurCourrier(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (detail === 'acces_base_refuse') return new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE, 'acces_base_refuse');
    // La proposition a bougé ou la pièce a été triée entre la lecture et l'écriture : le même texte que « déjà triée » (rechargement conseillé).
    if (detail === 'proposition_perimee' || detail === 'proposition_figee') return refusTexte(409, 'deja_trie');
    // PR 4 : gardes de la base du pont vers Achats (057). Ce sont des FILETS : le service contrôle d'abord (sous le verrou de la pièce) et rend lui-même le texte de §9 « Déjà rangée… » ; ici, seulement si deux appels
    // passaient malgré le verrou, la base refuse et on rend le texte « triée par quelqu'un d'autre » (recharge).
    if (detail === 'tri_perime') return refusTexte(409, 'deja_trie');
    if (detail === 'piece_rangee' || detail === 'deja_range') return refusTexte(409, 'deja_trie');
    if (detail === 'motif_hors_sans_suite') return refusTexte(400, 'motif_hors_sans_suite');   // 188 : filet, le service contrôle d'abord
    return new ErreurPorte(400, 'refus_base', MESSAGE_REFUS_BASE);
  }
  if (code === '23514' && e.constraint === 'courrier_tris_motif_liste') return refusTexte(400, 'motif_invalide');   // 188 : filet ; toute autre contrainte reste une erreur du serveur
  if (code === '23505') return new ErreurPorte(409, 'conflit_numero', MESSAGE_SOUCI);   // numéro déjà pris (deux ajouts qui se croisent malgré le verrou) : « réessaie », jamais « existe déjà »
  if (code === '23503') return new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE);
  if (code === '42501') return new ErreurPorte(403, 'acces_base', 'Accès refusé par la base.');
  return new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI);
}

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : comme la porte ;
 *  - lireModulesActifs : async → liste des identifiants de modules ALLUMÉS dans la maison (les étiquettes dont le module cible est éteint ne sont pas actives) ;
 *  - maintenant, journal(evenement) : { action, statut, code, dureeMs } seulement (jamais d'e-mail, d'identifiant, de texte tapé).
 *  - comptesEssaiABlanc : les comptes qui peuvent faire un essai à blanc (porte-base.js ; vide par défaut = personne).
 * Rend `{ executer(appelant, demande), actions, actionsABlanc }` ; `appelant` = { voie, email, aBlanc }. Succès : `{ ok: true, ... }` ; refus : lève ErreurPorte.
 * Essai à blanc (`appelant.aBlanc === true`, posé par la porte d'après un EN-TÊTE, jamais lu dans la demande) : chaque action tient en UNE transaction, annulée à la fin ; la recopie du
 * fichier d'une pièce vers le dossier des factures (pont vers Achats) n'est PAS faite (un fichier ne s'annule pas) ; la réponse porte `a_blanc: true`.
 */
export function creerServiceCourrierActions({ lireConfiguration, ouvrirConnexion, lireModulesActifs, stockage, comptesEssaiABlanc = [], maintenant = Date.now, journal = () => {}, plafondAuto = PLAFOND_AUTO_PAR_JOUR }) {
  if (typeof lireModulesActifs !== 'function') throw new TypeError('creerServiceCourrierActions : lireModulesActifs est obligatoire (les étiquettes actives en dépendent)');
  if (!stockage || typeof stockage.lire !== 'function' || typeof stockage.ecrire !== 'function') throw new TypeError('creerServiceCourrierActions : stockage est obligatoire (le pont vers Achats recopie le fichier)');
  const titulairesABlanc = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulairesABlanc });

  /**
   * Classer SEULE une pièce qui vient d'être déposée (appelé par le dépôt, courrier-base.js ; jamais par une route : hors de `executer`). La MÊME fonction que « Valider » (`trier`),
   * donc la même porte d'Achats. Rien n'est fait si la 071 manque, si la pièce a déjà un tri, ou si sa proposition n'est plus celle du dépôt (règle retirée ou changée entre-temps).
   * Verrous dans l'ordre des actions : l'espace (partagé : aucune règle ne change pendant ce temps), puis la pièce. Un rangement en échec garde le tri et sa raison (pièce « à valider »).
   */
  async function trierSeul(config, { piece_id: pieceId, etiquette, regle_id: regleId }, modulesActifs) {
    const debut = maintenant();
    const rendu = await acces.dansTransaction(config, APPELANT_AUTO, false, async (cx) => {
      if (!(await cx.interroger(SQL_AUTO_INSTALLE, [])).rows[0]?.ok) return null;
      await cx.interroger(SQL_VERROU_PARTAGE, [cleVerrouRegles(config.espace)]);
      await cx.interroger(SQL_VERROU, [`courrier_piece:${config.espace}:${pieceId}`]);
      if ((await cx.interroger(SQL_A_UN_TRI, [pieceId])).rows.length) return null;
      const prop = (await cx.interroger(SQL_DERNIERE_PROPOSITION, [pieceId])).rows[0];
      if (!prop || prop.regle_id !== regleId || prop.proposition !== etiquette) return null;
      if (!(await cx.interroger(SQL_AUTO_EXPEDITEUR, [pieceId])).rows.length) return null;   // la pièce reste à valider, l'écran dit pourquoi
      return trier(cx, config, { piece_id: pieceId, etiquette }, modulesActifs, false, () => retenueAuto(cx, config, pieceId));
    });
    if (rendu) {
      const echec = rendu.rangement?.ok === false;
      journal({ action: 'courrier_tri_automatique', statut: 'ok', ...(echec ? { code: `rangement_echec:${String(rendu.rangement.code).slice(0, 24)}` } : {}), regle_id: regleId, dureeMs: maintenant() - debut });
    }
    return rendu;
  }

  /** Pourquoi le robot ne range PAS dans Achats (la raison est écrite sur la pièce, qui reste à valider ; une personne peut « Réessayer »), ou null. */
  async function retenueAuto(cx, config, pieceId) {
    if ((await cx.interroger(SQL_PIECE_FICHIER, [pieceId])).rows[0]?.type_mime !== 'application/pdf') return 'auto_pas_pdf';
    await cx.interroger(SQL_VERROU, [`courrier_auto_plafond:${config.espace}`]);
    return Number((await cx.interroger(SQL_AUTO_DU_JOUR, [])).rows[0]?.n ?? 0) >= plafondAuto ? 'auto_plafond' : null;
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && Object.hasOwn(DEFINITIONS, d.action) ? d.action : null;
    const aBlanc = appelant?.aBlanc === true;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action et demande : contrôlées AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_COURRIER.includes(appelant?.voie)) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', MESSAGE_ACTION_INCONNUE));
    const def = DEFINITIONS[action];
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !Object.hasOwn(def.cles, k))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (Object.entries(def.cles).some(([k, sorte]) => !valeurPermise(sorte, d[k]))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    if (def.obligatoires.some((k) => d[k] === undefined || d[k] === null)) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui || !qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    // Essai à blanc : seulement une action de la liste fermée ; refus avant la configuration et la base.
    if (aBlanc && !ACTIONS_COURRIER_A_BLANC.includes(action)) refuser(refusEssaiABlancImpossible());
    // Le texte d'une règle : jugé ICI (espaces retirés AVANT les 2 caractères, 80 au plus, critère 3.22), avant d'ouvrir la base.
    let texte = null;
    if (action === 'courrier_ajouter_regle') {
      const t = texteDeRegle(d.debut_objet);
      if (t.erreur) refuser(refusTexte(400, t.erreur));
      texte = t.texte;
    }
    // Le motif d'un tri : jugé ICI aussi, avant d'ouvrir la base. Son texte n'est jamais écrit dans le journal.
    let motif = null;
    if (action === 'courrier_trier') {
      const m = motifDeTri(d.motif);
      if (m.erreur) refuser(refusTexte(400, m.erreur));
      motif = m.motif;
    }

    let config;
    try { config = await lireConfiguration(); } catch (e) {
      refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE));
    }
    // L'état des modules illisible : refus 503 AVANT d'ouvrir la base (aucun recalcul, aucune proposition effacée à tort).
    let modulesActifs;
    try { modulesActifs = await lireModulesActifs(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', MESSAGE_SOUCI)); }

    // Essai à blanc : les deux verrous (champ du secret ; voie de l'écran + compte de la liste), AVANT d'ouvrir la base. `dansTransaction` les refait.
    if (aBlanc) { try { exigerEssaiABlanc(config, { voie: appelant.voie, utilisateur: qui }, titulairesABlanc); } catch (e) { refuser(e); } }

    let rendu;
    try {
      rendu = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui, ...(aBlanc ? { aBlanc: true } : {}) }, action === 'courrier_exporter', async (cx) => {
        if (action === 'courrier_trier') return trier(cx, config, { ...d, motif }, modulesActifs, aBlanc);
        if (action === 'courrier_reessayer_rangement') return reessayer(cx, config, d, modulesActifs, aBlanc);
        if (action === 'courrier_exporter') return exporter(cx);
        if (action === 'courrier_ajouter_regle') return ajouterRegle(cx, config.espace, texte, d.etiquette, modulesActifs);
        return retirerRegle(cx, config.espace, d.regle_id, modulesActifs);
      });
    } catch (e) {
      refuser(traduireErreurCourrier(e));
    }
    // Un rangement raté n'est pas un échec de l'appel (le tri est gardé), mais le journal du serveur le dit, avec un code court.
    if (rendu?.rangement && rendu.rangement.ok === false) noter('ok', `rangement_echec:${String(rendu.rangement.code ?? 'inconnu').slice(0, 24)}`);
    else noter('ok', aBlanc ? 'a_blanc' : undefined);
    return aBlanc ? { ok: true, ...rendu, a_blanc: true } : { ok: true, ...rendu };
  }

  /** Trier UNE pièce (critères 3.9, 3.12, 3.19, 3.21 seconde moitié). Le verrou de la pièce est pris AVANT toute lecture. */
  async function trier(cx, config, d, modulesActifs, aBlanc = false, retenue = null) {
    const espace = config.espace;
    await cx.interroger(SQL_VERROU, [`courrier_piece:${espace}:${d.piece_id.toLowerCase()}`]);
    const piece = (await cx.interroger(SQL_PIECE, [d.piece_id])).rows[0];
    if (!piece) throw refusTexte(404, 'piece_introuvable');
    // D33 : une pièce DÉJÀ RANGÉE dans Achats ne se re-trie pas ici (la correction se fait dans Achats) ; le texte dépend de ce qu'elle est devenue (Facture ou BL).
    const rangee = (await cx.interroger(SQL_RANGEMENT_REUSSI, [d.piece_id])).rows[0];
    if (rangee) throw refusTexte(409, rangee.etiquette === ETIQUETTE_BL ? 'deja_rangee_bl' : 'deja_rangee_facture');
    // « Dernier tri vu » : l'écran dit quel tri il avait sous les yeux (aucun, ou son identifiant) ; s'il n'est plus le dernier, quelqu'un a trié entre-temps : refus.
    const dernier = (await cx.interroger(SQL_DERNIER_TRI, [d.piece_id])).rows[0]?.id ?? null;
    const vu = d.tri_vu ? d.tri_vu.toLowerCase() : null;
    if ((dernier ? String(dernier).toLowerCase() : null) !== vu) throw refusTexte(409, 'deja_trie');
    // L'étiquette choisie : de la liste fermée de l'espace ET active (module cible allumé) ; sinon refus avec le texte de §9.
    const { etiquettes } = await lireReglesEtEtiquettes(cx, modulesActifs);
    const e = etiquettes.find((x) => x.code === d.etiquette);
    if (!e) throw refusTexte(400, 'etiquette_non_active');
    if (!e.active) throw refusTexte(400, 'etiquette_devenue_inactive');
    // Le motif écrit par la personne : seulement pour une étiquette qui reste dans le Courrier (« Sans suite »).
    const motifTri = d.motif ?? null;
    if (motifTri && e.module_cible !== 'courrier') throw refusTexte(400, 'motif_hors_sans_suite');
    // Une pièce non gardée (trop lourde, type refusé, e-mail trop lourd ou illisible) n'a pas de fichier : seule l'étiquette « Sans suite » (module cible courrier) est possible.
    if (piece.raison_non_gardee && e.module_cible !== 'courrier') throw refusTexte(400, 'piece_non_gardee');
    const prop = (await cx.interroger(SQL_DERNIERE_PROPOSITION, [d.piece_id])).rows[0] ?? null;
    const proposee = prop?.proposition ?? null;
    const juste = justesse(d.etiquette, proposee);
    const valeurs = [piece.courriel_id, d.piece_id, d.etiquette, prop?.id ?? null, proposee, prop?.regle_id ?? null, juste];
    const r = motifTri ? await ajouterTriAvecMotif(cx, [...valeurs, motifTri]) : await cx.interroger(SQL_TRI, valeurs);
    const tri = { tri_id: r.rows[0].id, juste, ...(motifTri ? { motif: motifTri } : {}) };
    // Facture ou BL (module cible Achats) : la porte d'Achats range la pièce, sous un point de sauvegarde (un échec garde le tri). Aucune lecture automatique ici.
    if (e.module_cible === 'achats') {
      const motif = retenue ? await retenue() : null;   // classement automatique seulement
      if (motif) {
        await cx.interroger(SQL_RANGEMENT_AJOUT, [tri.tri_id, null, null, null, null, null, MESSAGES_COURRIER[motif]]);
        tri.rangement = { ok: false, erreur: MESSAGES_COURRIER[motif], code: motif };
      } else tri.rangement = await rangerDansAchats(cx, config, piece.id, tri.tri_id, d.etiquette, aBlanc);
    }
    return tri;
  }

  /**
   * L'ajout d'un tri AVEC motif. Base sans 188 (colonne inconnue, 42703) : refus dit en clair, rien n'est écrit. Jamais de second essai sans le motif : la phrase serait perdue sans
   * que la personne le sache. Seule la réponse de la base fait foi (le catalogue de la porte peut avoir 5 minutes de retard).
   */
  async function ajouterTriAvecMotif(cx, valeurs) {
    try { return await cx.interroger(SQL_TRI_MOTIF, valeurs); } catch (err) {
      throw err?.code === '42703' ? refusTexte(400, 'motif_pas_installe') : err;
    }
  }

  /** Appelle la porte d'Achats pour UN tri et écrit son rangement (réussi ou en erreur). Un échec d'Achats garde le tri ; une connexion perdue remonte (la transaction entière tombe). */
  async function rangerDansAchats(cx, config, pieceId, triId, etiquette, aBlanc = false) {
    await cx.interroger('savepoint courrier_rangement');
    try {
      const f = (await cx.interroger(SQL_PIECE_FICHIER, [pieceId])).rows[0];
      if (!f) throw refusTexte(404, 'piece_introuvable');
      const r = await recevoirPieceCourrier(cx, {
        stockage, bucket: config.bucket, etiquette, aBlanc,
        piece: { id: pieceId, courriel_id: f.courriel_id ?? null, nom_fichier: f.nom_fichier, type_mime: f.type_mime, fichier_path: f.fichier_path, recu_le: f.recu_le },
      });
      // Courrier ne montre que ce qu'Achats lui rend, et seulement une route interne (4.14) : sinon le rangement est refusé AVANT d'être écrit.
      if (!reponseAchatsValide(r)) throw refusTexte(502, 'rangement_echoue');
      await cx.interroger(SQL_RANGEMENT_AJOUT, [triId, r.id, r.texte, r.texte_court, r.lien_libelle ?? null, r.lien_cible ?? null, null]);
      await cx.interroger('release savepoint courrier_rangement');
      return { ok: true, cible_module: 'achats', id: r.id, fiche_id: r.fiche_id ?? null, texte: r.texte, texte_court: r.texte_court,
        lien_libelle: r.lien_libelle ?? null, lien_cible: r.lien_cible ?? null, action_suivante: r.action_suivante ?? null };
    } catch (err) {
      await cx.interroger('rollback to savepoint courrier_rangement');
      await cx.interroger('release savepoint courrier_rangement');
      // Le texte dit à l'écran : celui d'Achats s'il est simple (refus de type, fichier introuvable), sinon le texte général ; jamais le texte de `pg`.
      const texte = (err instanceof ErreurPorte ? String(err.message) : MESSAGES_COURRIER.rangement_echoue).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300).trim() || MESSAGES_COURRIER.rangement_echoue;
      // Un code COURT pour le journal du serveur (jamais le message, qui peut citer la base) : le code pg ou celui de la porte, 40 caractères au plus.
      const codeBrut = typeof err?.code === 'string' ? err.code : 'inconnu';
      const codeCourt = codeBrut.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40) || 'inconnu';
      await cx.interroger(SQL_RANGEMENT_AJOUT, [triId, null, null, null, null, null, texte]);
      return { ok: false, erreur: texte, code: codeCourt };
    }
  }

  /** Réessayer le rangement du DERNIER tri d'une pièce (critère 4.9 bis) : même verrou de pièce que le tri, refusé si ce n'est plus le dernier tri ou si le rangement a déjà réussi. */
  async function reessayer(cx, config, d, modulesActifs, aBlanc = false) {
    const espace = config.espace;
    const avant = (await cx.interroger(SQL_TRI_PAR_ID, [d.tri_id])).rows[0];
    if (!avant) throw refusTexte(404, 'piece_introuvable');
    await cx.interroger(SQL_VERROU, [`courrier_piece:${espace}:${String(avant.piece_id).toLowerCase()}`]);
    // Sous le verrou : on relit tout (un tri ou un rangement a pu passer pendant l'attente).
    const dernier = (await cx.interroger(SQL_DERNIER_TRI, [avant.piece_id])).rows[0]?.id ?? null;
    if (String(dernier ?? '').toLowerCase() !== String(d.tri_id).toLowerCase()) throw refusTexte(409, 'deja_trie');
    if ((await cx.interroger(SQL_RANGEMENT_REUSSI, [avant.piece_id])).rows[0]) throw refusTexte(409, 'deja_trie');
    const { etiquettes } = await lireReglesEtEtiquettes(cx, modulesActifs);
    const e = etiquettes.find((x) => x.code === avant.etiquette);
    if (!e || e.module_cible !== 'achats') throw refusTexte(400, 'etiquette_non_active');
    if (!e.active) throw refusTexte(400, 'etiquette_devenue_inactive');
    return { tri_id: d.tri_id, rangement: await rangerDansAchats(cx, config, avant.piece_id, d.tri_id, avant.etiquette, aBlanc) };
  }

  /**
   * L'export du module (critère 4.19) : lecture seule, une ligne par pièce (proposition, numéro de règle, étiquette proposée, dernier tri, juste / fausse / sans proposition, qui, quand,
   * rangement), TOUTES les règles (retirées comprises) et leur journal, et les e-mails sans pièce. TAILLE BORNÉE : au plus EXPORT_LIGNES_MAX (5 000) lignes par liste, les plus récentes
   * d'abord pour les pièces et les e-mails ; `coupe` dit quelles listes ont été coupées. Les textes d'e-mail sont rendus tels quels (c'est un export de données, pas un texte à
   * exécuter) mais l'objet est coupé à 200 caractères ; aucune adresse d'expéditeur.
   */
  async function exporter(cx) {
    const n = EXPORT_LIGNES_MAX + 1;
    const pieces = (await cx.interroger(SQL_EXPORT_PIECES, [n])).rows;
    const regles = (await cx.interroger(SQL_EXPORT_REGLES, [n])).rows;
    const journal = (await cx.interroger(SQL_EXPORT_JOURNAL, [n])).rows;
    const sansPiece = (await cx.interroger(SQL_EXPORT_SANS_PIECE, [n])).rows;
    const coupe = { pieces: pieces.length > EXPORT_LIGNES_MAX, regles: regles.length > EXPORT_LIGNES_MAX, journal_regles: journal.length > EXPORT_LIGNES_MAX, courriels_sans_piece: sansPiece.length > EXPORT_LIGNES_MAX };
    const objet = (v) => (typeof v === 'string' ? Array.from(v).slice(0, 200).join('') : null);
    const justesseTexte = (p) => (!p.tri_id ? null : p.tri_par === UTILISATEUR_ROBOT_COURRIER ? 'automatique' : p.tri_juste === true ? 'juste' : p.tri_juste === false ? 'fausse' : 'sans_proposition');
    return {
      limite_par_liste: EXPORT_LIGNES_MAX,
      coupe,
      pieces: pieces.slice(0, EXPORT_LIGNES_MAX).map((p) => ({
        piece_id: p.piece_id, courriel_id: p.courriel_id, recu_le: p.recu_le, objet: objet(p.objet), nom_fichier: p.nom_fichier ?? null,
        etiquette_proposee: p.proposition ?? null, regle_numero: p.proposition_regle_numero ?? null,
        dernier_tri: p.tri_etiquette ?? null, justesse: justesseTexte(p), tri_par: p.tri_par ?? null, tri_le: p.tri_le ?? null,
        rangement: p.rangement_erreur ? { etat: 'echec', erreur: p.rangement_erreur }
          : p.rangement_cible_module ? { etat: 'range', module: p.rangement_cible_module, id: p.rangement_cible_id ?? null, texte: p.rangement_texte_court ?? null } : null,
      })),
      regles: regles.slice(0, EXPORT_LIGNES_MAX).map((r) => ({ numero: r.numero, debut_objet: r.debut_objet, etiquette: r.etiquette, cree_le: r.cree_le, cree_par: r.cree_par })),
      journal_regles: journal.slice(0, EXPORT_LIGNES_MAX).map((j) => ({ numero: j.numero, geste: j.geste, le: j.cree_le, par: j.cree_par })),
      courriels_sans_piece: sansPiece.slice(0, EXPORT_LIGNES_MAX).map((c) => ({ courriel_id: c.id, recu_le: c.recu_le, objet: objet(c.objet) })),
    };
  }

  /** Ajouter une règle (critères 3.5, 3.6, 3.8, 3.22) : sous le verrou de l'espace, puis recalcul des propositions des pièces non triées. */
  async function ajouterRegle(cx, espace, texte, etiquette, modulesActifs) {
    await cx.interroger(SQL_VERROU, [cleVerrouRegles(espace)]);
    const { etiquettes } = await lireReglesEtEtiquettes(cx, modulesActifs);
    const e = etiquettes.find((x) => x.code === etiquette);
    if (!e || !e.active) throw refusTexte(400, 'etiquette_non_active');
    const comparee = formeComparee(texte);
    if ((await cx.interroger(SQL_REGLE_DOUBLON, [comparee])).rows.length) throw refusTexte(409, 'regle_existe');
    const numero = Number((await cx.interroger(SQL_NUMERO, [])).rows[0].numero);
    const id = (await cx.interroger(SQL_REGLE_AJOUT, [numero, texte, comparee, etiquette])).rows[0].id;
    await cx.interroger(SQL_JOURNAL, [id, 'ajoutee']);
    const recalculees = await recalculerPropositions(cx, espace, modulesActifs);
    return { regle_id: id, numero, propositions_recalculees: recalculees };
  }

  /** Retirer une règle (critères 3.7, 3.8) : une ligne `retiree` ; la règle reste dans la base ; les pièces non triées sont recalculées, les triées ne changent pas. */
  async function retirerRegle(cx, espace, regleId, modulesActifs) {
    await cx.interroger(SQL_VERROU, [cleVerrouRegles(espace)]);
    const r = (await cx.interroger(SQL_REGLE, [regleId])).rows[0];
    if (!r) throw refusTexte(404, 'regle_introuvable');
    if (r.retiree) throw refusTexte(409, 'regle_deja_retiree');
    await cx.interroger(SQL_JOURNAL, [regleId, 'retiree']);
    const recalculees = await recalculerPropositions(cx, espace, modulesActifs);
    return { propositions_recalculees: recalculees };
  }

  return { executer, trierSeul, actions: ACTIONS_COURRIER, actionsABlanc: ACTIONS_COURRIER_A_BLANC };
}
