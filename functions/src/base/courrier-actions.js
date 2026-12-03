// Le service des ACTIONS du Courrier (module Courrier V1, PR 3, 03/12/2026) : trier une pièce, ajouter une règle, retirer une règle. Modèle : base/achats-base.js.
// Trois actions, liste FERMÉE (ACTIONS_COURRIER) : aucune action d'étiquette (D32 : les étiquettes de départ sont posées par la base, aucune porte ne les change), aucun appel à une IA.
// Qui l'appelle : seulement la porte (route POST /action/<nom> de porte-base.js), voie `navigateur` (écran, jeton Firebase vérifié par la porte). Toute autre voie est refusée ICI,
// avant de lire la configuration et d'ouvrir la base : n8n (le pont avec le client ne trie rien), les trois voies d'assistant (aucune écriture du Courrier par un assistant :
// leurs outils MCP sont en lecture seule), le robot du Courrier (rôle `robot_courrier` : il propose, il ne trie pas). Un test par voie (tests/courrier-tri-regles.test.js).
// Même transaction que la porte (creerAccesBase) : begin → set local role porte → espace du SECRET (jamais de la demande), app.utilisateur = la personne, app.par_ou → travail → commit.
// Verrous (pg_advisory_xact_lock, libérés au commit) : un par PIÈCE (tri ET recalcul de sa proposition : deux tris au même instant se suivent, jamais un tri jugé contre une proposition
// en cours de recalcul, critère 3.19) et un par ESPACE pour les règles (numéro donné sous verrou, unicité du texte parmi les règles actives, critère 3.6). Ordre fixe quand une action
// prend les deux : l'espace d'abord, puis les pièces par identifiant croissant (jamais d'interblocage).
// Où vit la règle (D29) : le choix de la proposition et la forme comparée sont dans courrier-regles.js (écrits une seule fois, partagés avec le dépôt) ; la base garde ce qu'elle
// garantit seule (ajout seul, clés étrangères, bornes des textes, justesse cohérente, proposition figée, justesse jugée contre la dernière proposition).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { etiquettesActives, SQL_REGLES_ACTIVES, SQL_ETIQUETTES } from './courrier-base.js';
import { MESSAGES_COURRIER, choisirProposition, cleVerrouRegles, formeComparee, justesse, texteDeRegle } from './courrier-regles.js';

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
  courrier_trier: Object.freeze({ cles: Object.freeze({ piece_id: 'uuid', etiquette: 'code', tri_vu: 'uuid?' }), obligatoires: Object.freeze(['piece_id', 'etiquette']) }),
  courrier_ajouter_regle: Object.freeze({ cles: Object.freeze({ debut_objet: 'texte', etiquette: 'code' }), obligatoires: Object.freeze(['debut_objet', 'etiquette']) }),
  courrier_retirer_regle: Object.freeze({ cles: Object.freeze({ regle_id: 'uuid' }), obligatoires: Object.freeze(['regle_id']) }),
});
export const ACTIONS_COURRIER = Object.freeze(Object.keys(DEFINITIONS));

function valeurPermise(sorte, v) {
  if (sorte === 'uuid') return typeof v === 'string' && UUID.test(v);
  if (sorte === 'uuid?') return v === undefined || v === null || (typeof v === 'string' && UUID.test(v));
  if (sorte === 'code') return typeof v === 'string' && CODE_ETIQUETTE.test(v);
  if (sorte === 'texte') return typeof v === 'string' && v.length <= 1000;   // la borne de 80 caractères est jugée APRÈS le retrait des espaces (critère 3.22)
  return false;
}

// Les requêtes (valeurs toujours en paramètres ; rôle `porte` : lecture et ajout seulement).
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_PIECE = 'select p.id, p.courriel_id, p.raison_non_gardee from public.courrier_pieces p where p.id = $1';
const SQL_DERNIER_TRI = 'select t.id from public.courrier_tris t where t.piece_id = $1 order by t.ordre desc limit 1';
const SQL_DERNIERE_PROPOSITION = 'select x.id, x.proposition, x.regle_id from public.courrier_propositions x where x.piece_id = $1 order by x.ordre desc limit 1';
const SQL_TRI = 'insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values ($1, $2, $3, $4, $5, $6, $7) returning id';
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
    return new ErreurPorte(400, 'refus_base', MESSAGE_REFUS_BASE);
  }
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
 * Rend `{ executer(appelant, demande), actions }` ; `appelant` = { voie, email }. Succès : `{ ok: true, ... }` ; refus : lève ErreurPorte.
 */
export function creerServiceCourrierActions({ lireConfiguration, ouvrirConnexion, lireModulesActifs, maintenant = Date.now, journal = () => {} }) {
  if (typeof lireModulesActifs !== 'function') throw new TypeError('creerServiceCourrierActions : lireModulesActifs est obligatoire (les étiquettes actives en dépendent)');
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && Object.hasOwn(DEFINITIONS, d.action) ? d.action : null;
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
    // Le texte d'une règle : jugé ICI (espaces retirés AVANT les 2 caractères, 80 au plus, critère 3.22), avant d'ouvrir la base.
    let texte = null;
    if (action === 'courrier_ajouter_regle') {
      const t = texteDeRegle(d.debut_objet);
      if (t.erreur) refuser(refusTexte(400, t.erreur));
      texte = t.texte;
    }

    let config;
    try { config = await lireConfiguration(); } catch (e) {
      refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE));
    }
    // L'état des modules illisible : refus 503 AVANT d'ouvrir la base (aucun recalcul, aucune proposition effacée à tort).
    let modulesActifs;
    try { modulesActifs = await lireModulesActifs(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', MESSAGE_SOUCI)); }

    let rendu;
    try {
      rendu = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, false, async (cx) => {
        if (action === 'courrier_trier') return trier(cx, config.espace, d, modulesActifs);
        if (action === 'courrier_ajouter_regle') return ajouterRegle(cx, config.espace, texte, d.etiquette, modulesActifs);
        return retirerRegle(cx, config.espace, d.regle_id, modulesActifs);
      });
    } catch (e) {
      refuser(traduireErreurCourrier(e));
    }
    noter('ok');
    return { ok: true, ...rendu };
  }

  /** Trier UNE pièce (critères 3.9, 3.12, 3.19, 3.21 seconde moitié). Le verrou de la pièce est pris AVANT toute lecture. */
  async function trier(cx, espace, d, modulesActifs) {
    await cx.interroger(SQL_VERROU, [`courrier_piece:${espace}:${d.piece_id.toLowerCase()}`]);
    const piece = (await cx.interroger(SQL_PIECE, [d.piece_id])).rows[0];
    if (!piece) throw refusTexte(404, 'piece_introuvable');
    // « Dernier tri vu » : l'écran dit quel tri il avait sous les yeux (aucun, ou son identifiant) ; s'il n'est plus le dernier, quelqu'un a trié entre-temps : refus.
    const dernier = (await cx.interroger(SQL_DERNIER_TRI, [d.piece_id])).rows[0]?.id ?? null;
    const vu = d.tri_vu ? d.tri_vu.toLowerCase() : null;
    if ((dernier ? String(dernier).toLowerCase() : null) !== vu) throw refusTexte(409, 'deja_trie');
    // L'étiquette choisie : de la liste fermée de l'espace ET active (module cible allumé) ; sinon refus avec le texte de §9.
    const { etiquettes } = await lireReglesEtEtiquettes(cx, modulesActifs);
    const e = etiquettes.find((x) => x.code === d.etiquette);
    if (!e) throw refusTexte(400, 'etiquette_non_active');
    if (!e.active) throw refusTexte(400, 'etiquette_devenue_inactive');
    // Une pièce non gardée (trop lourde, type refusé, e-mail trop lourd ou illisible) n'a pas de fichier : seule l'étiquette « Sans suite » (module cible courrier) est possible.
    if (piece.raison_non_gardee && e.module_cible !== 'courrier') throw refusTexte(400, 'piece_non_gardee');
    const prop = (await cx.interroger(SQL_DERNIERE_PROPOSITION, [d.piece_id])).rows[0] ?? null;
    const proposee = prop?.proposition ?? null;
    const juste = justesse(d.etiquette, proposee);
    const r = await cx.interroger(SQL_TRI, [piece.courriel_id, d.piece_id, d.etiquette, prop?.id ?? null, proposee, prop?.regle_id ?? null, juste]);
    return { tri_id: r.rows[0].id, juste };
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

  return { executer, actions: ACTIONS_COURRIER };
}
