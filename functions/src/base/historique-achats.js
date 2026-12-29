// H2 (18/12/2026) : la porte de LECTURE `historique_achats` : l'écran « Historique » des Achats (gabarit commun js/os/historique-gabarit.js). Tout ce que des personnes (et le logiciel) ont fait
// sur les factures pendant une période : les décisions, les corrections, les affectations à un chantier ou à une catégorie. Écran seulement (jamais n8n, jamais un assistant, aucun outil MCP).
// Source : les TROIS journaux métier en ajout seul qui existent déjà (`factures_decisions`, `factures_corrections` lue par la vue `v_corrections_facture`, `affectations_achats`) : aucune vue,
// aucune table, aucune fonction neuves (la migration 124 ne pose que des index). 143 (garde-fou G4) : une QUATRIÈME source, les changements d'agence d'une facture validée,
// lus dans le journal général (`journal_modifications`, table `factures`, action `modification`, apres.quoi = « changement d'agence » ; lu par l'index existant journal_modifications_cible_idx de 001).
// Acquitter 2 (142) : une CINQUIÈME source, les points des contrôles acquittés ou dont l'acquittement est annulé (vue `v_factures_points_acquittes_journal`) ; base sans 142 : la branche
// n'entre pas dans la requête (regardé dans le catalogue, avant toute lecture). 29/12/2026 : une SIXIÈME source, les suppressions et remises de factures et de bons de livraison
// (`achats_suppressions`, migration 206 ; même règle : base sans 206, pas de branche). Elle remplace la fenêtre « Supprimés » de la liste des factures. Les lectures de l'IA et l'arrivée des factures restent dans le bloc « Historique » de la fiche (décision 6).
// Calcul simple, DEUX lectures du MÊME état (`repeatable read`, lecture seule) : (1) la page : les journaux filtrés par la période en heure de Paris, recoupés et triés, `limite + 1` lignes
// au plus ; (2) l'état « défaisable » de ce qui est sur la page, calculé sur TOUT l'historique des factures de la page (jamais sur la seule page : une décision d'hier peut avoir une suite aujourd'hui).
// Garde-fous (verrouillés par tests/historique-achats-porte.test.js) :
//  1. voie : l'écran seulement (service d'écran à préfixe, comme `page_facture`) : n8n, robots et assistants sont refusés par la porte AVANT la base, et refaits ici ;
//  2. demande : `{ action, du, au, avant, limite }` et rien d'autre (92 jours d'écart au plus : historique-commun.js) ;
//  3. rôle `porte`, espace posé par le SERVEUR depuis son secret (jamais lu dans la demande) : la sécurité par ligne de la base ne rend jamais la ligne d'un autre espace ;
//  4. le curseur de page (`<microsecondes>|<journal>|<rang>`) est fabriqué en SQL, jamais en JavaScript (la base garde la microseconde, le pilote la milliseconde) ;
//  5. journal du serveur : { evenement, action, statut, code, dureeMs } ; jamais un nom, un montant, un numéro, une phrase de motif ni un e-mail.
// Réservé à la maison qui a la base (RESERVEES_JEROME) : rien dans functions-plateforme/ (.github/A-FAIRE.md).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte, VUE_CHANTIERS_EN_VIGUEUR } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { comptageInstalle } from './compter-facture.js';
import { enCentimes } from './tresorerie-base.js';
import { LIMITE_DEFAUT, LIGNES_MAX_HISTORIQUE, periodeValide, limiteValide, limiteEffective, curseurValide, FORME_CURSEUR_ACHATS, bornesParis } from './historique-commun.js';

export const ACTION_HISTORIQUE_ACHATS = 'historique_achats';
/**
 * Le préfixe déclaré est le nom ENTIER de l'action, JAMAIS `historique_` : la porte refuse en lecture directe tout nom qui commence par le préfixe d'un service d'écran (ou par `v_` + ce préfixe,
 * porte-base.js `estNomEcran`) ; `v_historique_facture` et `v_historique_facture_total` (le bloc « Historique » de la fiche, migration 105) doivent rester lisibles (test H2-28).
 */
export const PREFIXE_HISTORIQUE_ACHATS = 'historique_achats';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide : une période de 92 jours au plus (dates « Du » et « Au »), un curseur et une limite de 1 à 200.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_TROP_DE_LIGNES = 'Trop de lignes à lire pour dire ce qui se défait : réduis la période.';
const CLES_PERMISES = Object.freeze(['action', 'du', 'au', 'avant', 'limite']);

export const SQL_AUJOURDHUI_ACHATS = "select (now() at time zone 'Europe/Paris')::date::text as aujourdhui";

// Les colonnes communes aux cinq journaux (même ordre, mêmes types : `union all`). Une colonne qu'un journal n'a pas y est `null`.
// [nom, type, expression pour décisions, expression pour corrections, expression pour affectations, expression pour les changements d'agence, expression pour les acquittements] ; `x` est l'alias de la table.
const COLONNES = Object.freeze([
  ['cle', 'text', "'decision:' || x.id::text", "'correction:' || x.id::text", "'affectation:' || x.id::text", "'agence:' || x.id::text", "'acquittement:' || x.id::text"],
  ['quand', 'timestamptz', 'x.decide_le', 'coalesce(x.corrige_le, x.cree_le)', 'x.cree_le', 'x.quand', 'x.cree_le'],
  ['source', 'text', "'decision'", "'correction'", "'affectation'", "'agence'", "'acquittement'"],
  ['rang', 'bigint', 'x.rang', 'x.rang', 'x.ordre', 'x.id', 'x.rang'],
  ['facture_id', 'uuid', 'x.facture_id', 'x.facture_id', 'x.facture_id', 'x.enregistrement_id', 'x.facture_id'],
  ['qui', 'text', 'x.decide_par', 'x.cree_par', 'x.cree_par', 'x.qui', 'x.cree_par'],
  ['par_ou', 'text', 'x.par_ou', 'x.par_ou', 'x.par_ou', 'x.par_ou', 'x.par_ou'],
  ['action', 'text', 'x.decision', 'x.genre', "'affecter'", "'changer_agence'", "case x.geste when 'annuler' then 'annuler_acquittement' else 'acquitter_point' end"],
  ['motif_type', 'text', 'x.motif_type', null, null, null, null],
  // Un seul champ « motif » (même règle que la vue journal_decisions, 113) : le refus dit motif_refus, l'agence choisie malgré une alerte motif_acceptation, les deux autres `motif`.
  ['motif', 'text', "case x.decision when 'refuser' then x.motif_refus when 'accepter' then x.motif_acceptation else x.motif end", null, null, null, null],
  ['malgre_alerte', 'boolean', 'x.acceptee_malgre_alerte', null, null, null, null],
  ['original_id', 'uuid', 'x.original_id', null, null, null, null],
  ['champ', 'text', null, 'x.champ', null, "'agence'", null],
  ['ligne_id', 'uuid', null, 'x.ligne_id', 'x.ligne_id', null, null],
  ['lot_id', 'uuid', null, 'x.lot_id', null, null, null],
  ['valeur_lue', 'text', null, 'x.valeur_lue', null, "x.avant ->> 'agence'", null],
  ['valeur', 'text', null, 'x.valeur', null, "x.apres ->> 'agence'", null],
  ['question', 'text', null, null, 'x.question', null, null],
  ['tache_nom', 'text', null, null, "to_jsonb(x) ->> 'tache_nom'", null, null], // 245 : lu par to_jsonb, la colonne manque sur une base sans 245
  ['niveau', 'text', null, null, 'x.niveau', null, null],
  ['bon_numero', 'text', null, null, 'x.bon_numero', null, null],
  ['ligne_position', 'integer', null, null, 'x.ligne_position', null, null],
  ['reponse', 'text', null, null, 'x.reponse', null, null],
  ['chantier_id', 'uuid', null, null, 'x.chantier_id', null, null],
  ['categorie', 'text', null, null, 'x.categorie', null, null],
  ['parts', 'jsonb', null, null, 'x.parts', null, null],
  ['origine', 'text', null, null, 'x.origine', null, null],
  // Acquitter 2 : le point (contrôle), son constat et la raison de la personne ; propres au journal des acquittements.
  ['controle', 'text', null, null, null, null, 'x.controle'],
  ['etat_constate', 'text', null, null, null, null, 'x.etat_constate'],
  ['constat', 'text', null, null, null, null, 'x.constat'],
  ['raison_acquittement', 'text', null, null, null, null, 'x.raison'],
  // 206 : la pièce supprimée ou remise (ses valeurs viennent de la trace : la vue `factures` cache une facture supprimée).
  ['piece', 'text'], ['bl_recu_id', 'uuid'], ['piece_fournisseur', 'text'], ['piece_numero', 'text'], ['piece_montant', 'text'], ['piece_type', 'text'], ['piece_fichier', 'text'], ['encore_supprimee', 'boolean'],
]);
const JOURNAUX = Object.freeze([
  { index: 2, table: 'public.factures_decisions', date: 'x.decide_le', source: 'decision', rang: 'x.rang', filtreSupplementaire: '' },
  { index: 3, table: 'public.factures_corrections', date: 'coalesce(x.corrige_le, x.cree_le)', source: 'correction', rang: 'x.rang', filtreSupplementaire: ' and x.archive_le is null' },
  { index: 4, table: 'public.affectations_achats', date: 'x.cree_le', source: 'affectation', rang: 'x.ordre', filtreSupplementaire: '' },
  // 143 (corriger sans rouvrir, garde-fou G4) : les changements d'agence d'une facture validée, écrits au journal général (action « modification », apres.quoi). Aucun index neuf (le journal général ne doit pas être bloqué par une création d'index).
  // Une base sans 143 n'a aucune de ces lignes : la branche ne rend rien.
  { index: 5, table: 'public.journal_modifications', date: 'x.quand', source: 'agence', rang: 'x.id',
    filtreSupplementaire: " and x.table_nom = 'factures' and x.action = 'modification' and x.apres ->> 'quoi' = 'changement d''agence'" },
]);
/** Le journal des acquittements (142) : ajouté aux quatre autres seulement si la base a la vue. */
export const VUE_JOURNAL_ACQUITTEMENTS = 'v_factures_points_acquittes_journal';
const JOURNAL_ACQUITTEMENTS = Object.freeze({ index: 6, table: `public.${VUE_JOURNAL_ACQUITTEMENTS}`, date: 'x.cree_le', source: 'acquittement', rang: 'x.rang', filtreSupplementaire: '' });
/** « Cette ligne est la suppression EN COURS de la pièce » : la même règle que la vue `v_achats_supprimes` (aucun geste plus récent sur la pièce). */
const aucunGesteApres = (cle) => `not exists (select 1 from public.achats_suppressions r where r.espace_id = x.espace_id and r.${cle} = x.${cle} and r.ordre > x.ordre)`;
/** La trace des suppressions (206) : ajoutée seulement si la base a la table. Ses colonnes sont nommées ici (les autres valent `null`). */
export const TABLE_SUPPRESSIONS = 'achats_suppressions';
const JOURNAL_SUPPRESSIONS = Object.freeze({ table: `public.${TABLE_SUPPRESSIONS}`, date: 'x.cree_le', source: 'suppression', rang: 'x.ordre', filtreSupplementaire: '', colonnes: Object.freeze({
  cle: "'suppression:' || x.id::text", quand: 'x.cree_le', source: "'suppression'", rang: 'x.ordre', facture_id: 'x.facture_id', qui: 'x.cree_par', par_ou: "to_jsonb(x) ->> 'par_ou'", action: 'x.geste', motif: 'x.raison',
  piece: "case when x.facture_id is null then 'bl' else 'facture' end", bl_recu_id: 'x.bl_recu_id', piece_fournisseur: 'x.fournisseur', piece_numero: 'x.numero', piece_montant: 'x.montant_ttc', piece_type: 'x.type_document', piece_fichier: 'x.nom_fichier',
  encore_supprimee: `x.geste = 'supprimer' and ${aucunGesteApres('facture_id')} and ${aucunGesteApres('bl_recu_id')}`,
}) });
/** Une branche : le journal, filtré par la période en heure de Paris (bornes indexables) et par le curseur, trié, limité à `limite + 1` ($6). */
function brancheSql(j) {
  const colonnes = COLONNES.map((c) => `(${(j.colonnes ? j.colonnes[c[0]] : c[j.index]) ?? 'null'})::${c[1]} as ${c[0]}`).join(', ');
  // Le filtre du curseur ne fait que finir le tri (les bornes de la période passent par l'index) ; jamais reconverti en date : `to_timestamp` d'un nombre à virgule perd des microsecondes.
  const curseur = `($3::bigint is null or ((extract(epoch from ${j.date}) * 1000000)::bigint, '${j.source}'::text collate "C", ${j.rang}) < ($3::bigint, $4::text collate "C", $5::bigint))`;
  return `(select ${colonnes} from ${j.table} x where ${bornesParis(j.date)}${j.filtreSupplementaire} and ${curseur} order by ${j.date} desc, ${j.rang} desc limit $6::int)`;
}
// Lecture 1 : la page. L'ensemble est retrié (`quand desc, source desc, rang desc` : un ordre total, même pour les gestes du même instant) et recoupé à `limite + 1` ; PUIS seulement
// les jointures de lecture (la vue `factures` : fournisseur, numéro, montant ; le chantier ; le numéro de l'original d'un doublon ; la position de la ligne) sur ces 201 lignes au plus.
const sqlHistorique = (journaux) => `with page as (select * from (${journaux.map(brancheSql).join(' union all ')}) u order by u.quand desc, u.source collate "C" desc, u.rang desc limit $6::int) `
  + "select p.cle, p.source, to_char(p.quand at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI') as quand, (extract(epoch from p.quand) * 1000000)::bigint::text as quand_us, p.rang::text as rang, "
  + 'p.facture_id::text as facture_id, p.qui, p.par_ou, p.action, p.motif_type, p.motif, p.malgre_alerte, p.original_id::text as original_id, p.champ, p.ligne_id::text as ligne_id, p.lot_id::text as lot_id, '
  + 'p.valeur_lue, p.valeur, p.question, p.tache_nom, p.niveau, p.bon_numero, coalesce(p.ligne_position, l."position") as ligne_position, p.reponse, p.chantier_id::text as chantier_id, p.categorie, p.parts, p.origine, '
  + 'p.controle, p.etat_constate, p.constat, p.raison_acquittement, '
  + 'p.piece, p.bl_recu_id::text as bl_recu_id, p.piece_fournisseur, p.piece_numero, p.piece_montant, p.piece_type, p.piece_fichier, p.encore_supprimee, '
  + 'f.fournisseur, f.numero, f.montant_ttc::text as montant_ttc, f.type_document, (f.id is not null) as facture_trouvee, c.nom as chantier, o.numero as original_numero '
  + 'from page p left join public.factures f on f.id = p.facture_id left join public.chantiers c on c.id = p.chantier_id '
  + 'left join public.factures o on o.id = p.original_id left join public.lignes_facture_lues l on l.id = p.ligne_id '
  + 'order by p.quand desc, p.source collate "C" desc, p.rang desc';
/** Les quatre journaux d'avant (base sans 142), et les cinq. */
export const SQL_HISTORIQUE_ACHATS = sqlHistorique(JOURNAUX);
export const SQL_HISTORIQUE_ACHATS_142 = sqlHistorique([...JOURNAUX, JOURNAL_ACQUITTEMENTS]);
export const sqlHistoriquePour = (cat) => {
  const acquittements = !!cat?.relations?.get?.(VUE_JOURNAL_ACQUITTEMENTS);
  let sql = acquittements ? SQL_HISTORIQUE_ACHATS_142 : SQL_HISTORIQUE_ACHATS;
  if (cat?.relations?.get?.(TABLE_SUPPRESSIONS)) sql = sqlHistorique([...JOURNAUX, ...(acquittements ? [JOURNAL_ACQUITTEMENTS] : []), JOURNAL_SUPPRESSIONS]);
  // 221 : le nom en vigueur du chantier (celui du logiciel de chantier pour un chantier relié), quand la base a la vue.
  return cat?.relations?.has?.(VUE_CHANTIERS_EN_VIGUEUR) ? sql.replace('left join public.chantiers c ', `left join public.${VUE_CHANTIERS_EN_VIGUEUR} c `) : sql;
};
// Lecture 2 : tout l'historique des factures de la page (décisions ; corrections par la vue de l'historique lisible, qui dit `en_vigueur`).
export const SQL_DECISIONS_DES_FACTURES = 'select id::text as id, facture_id::text as facture_id, decision, rang::text as rang from public.factures_decisions '
  + `where facture_id = any($1::uuid[]) order by facture_id, rang desc limit ${LIGNES_MAX_HISTORIQUE + 1}`;
export const SQL_CORRECTIONS_DES_FACTURES = 'select correction_id::text as correction_id, facture_id::text as facture_id, ligne_id::text as ligne_id, champ, genre, en_vigueur, lot_id::text as lot_id, rang::text as rang '
  + `from public.v_corrections_facture where facture_id = any($1::uuid[]) order by facture_id, rang desc limit ${LIGNES_MAX_HISTORIQUE + 1}`;

// 145 (« plus de validation ») : parmi les décisions « accepter », celles qui viennent du comptage (`factures_compter` écrit une ligne au journal général : apres.quoi = « comptage », apres.decision_id).
export const SQL_COMPTAGES_DES_FACTURES = "select apres ->> 'decision_id' as decision_id from public.journal_modifications where enregistrement_id = any($1::uuid[]) "
  + `and table_nom = 'factures' and action = 'modification' and apres ->> 'quoi' = 'comptage' limit ${LIGNES_MAX_HISTORIQUE + 1}`;

/** La demande de l'écran → ses valeurs ; lève `ErreurPorte` 400 `demande_invalide` (avant toute lecture de configuration et toute base). */
export function validerHistoriqueAchats(d) {
  const refuse = () => new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE);
  if (d === null || typeof d !== 'object' || Array.isArray(d) || Object.keys(d).some((k) => !CLES_PERMISES.includes(k))) throw refuse();
  if (!periodeValide(d.du, d.au) || !curseurValide(d.avant, FORME_CURSEUR_ACHATS) || !limiteValide(d.limite)) throw refuse();
  return { du: d.du, au: d.au, avant: d.avant ?? null, limite: limiteEffective(d.limite) };
}
/** Le curseur reçu → ses trois morceaux (`quand_us`, `source`, `rang`) pour la requête ; trois null sans curseur. */
export function morceauxDuCurseur(avant) {
  if (typeof avant !== 'string') return [null, null, null];
  const [us, source, rang] = avant.split('|');
  return [us, source, rang];
}

const texteOuNull = (v) => (typeof v === 'string' && v !== '' ? v : null);
const plusGrand = (a, b) => (BigInt(a) > BigInt(b) ? 1 : BigInt(a) < BigInt(b) ? -1 : 0);
const meme = (a, b) => (a ?? null) === (b ?? null);

/**
 * LA règle « défaisable » des Achats, écrite UNE fois (l'écran ne calcule rien ; la base revérifie au clic, par les portes qui existent) :
 *  - `refuser` (facture rejetée) : défaisable = la DERNIÈRE décision de la facture ; défait = une décision `rejet_annule` ou `rouverte` plus récente existe ; sinon `pas_ici` ;
 *  - `correction` (genre « correction ») : défaisable = en vigueur ; non en vigueur : défaite si la suivante sur le même champ et la même ligne est un `retour_lue`, `remplacee` si c'est une
 *    autre correction (« remettre la valeur lue » remet la valeur LUE, jamais celle d'avant la correction) ;
 *  - tout le reste : `pas_ici`.
 * `decisions` : { id, facture_id, decision, rang } ; `corrections` : { correction_id, facture_id, ligne_id, champ, genre, en_vigueur, lot_id, rang }. Rend une Map clé (`decision:<id>`, `correction:<id>`)
 * → { defait, defaisable, raison, geste }.
 */
export function etatsAchats({ decisions = [], corrections = [] } = {}) {
  const etats = new Map();
  const parFacture = (liste) => { const m = new Map(); for (const x of liste) { if (!m.has(x.facture_id)) m.set(x.facture_id, []); m.get(x.facture_id).push(x); } return m; };
  for (const liste of parFacture(decisions).values()) {
    const triees = [...liste].sort((a, b) => plusGrand(b.rang, a.rang));   // la plus récente d'abord
    triees.forEach((d, i) => {
      const cle = `decision:${d.id}`;
      if (d.decision !== 'refuser') { etats.set(cle, { defait: false, defaisable: false, raison: 'pas_ici', geste: null }); return; }
      if (i === 0) { etats.set(cle, { defait: false, defaisable: true, raison: null, geste: 'annuler_rejet' }); return; }
      const defait = triees.slice(0, i).some((x) => x.decision === 'rejet_annule' || x.decision === 'rouverte');
      etats.set(cle, defait ? { defait: true, defaisable: false, raison: 'deja_defait', geste: null } : { defait: false, defaisable: false, raison: 'pas_ici', geste: null });
    });
  }
  for (const liste of parFacture(corrections).values()) {
    const croissantes = [...liste].sort((a, b) => plusGrand(a.rang, b.rang));
    croissantes.forEach((c, i) => {
      const cle = `correction:${c.correction_id}`;
      if (c.genre !== 'correction') { etats.set(cle, { defait: false, defaisable: false, raison: 'pas_ici', geste: null }); return; }
      if (c.en_vigueur === true) { etats.set(cle, { defait: false, defaisable: true, raison: null, geste: 'revenir_valeur_lue' }); return; }
      const suivante = croissantes.slice(i + 1).find((y) => y.champ === c.champ && meme(y.ligne_id, c.ligne_id));
      if (suivante?.genre === 'retour_lue') etats.set(cle, { defait: true, defaisable: false, raison: 'deja_defait', geste: null });
      else if (suivante) etats.set(cle, { defait: false, defaisable: false, raison: 'remplacee', geste: null });
      else etats.set(cle, { defait: false, defaisable: false, raison: 'pas_ici', geste: null });
    });
  }
  return etats;
}

/**
 * 206 : ce qu'une ligne de suppression ou de remise dit en plus. La pièce est décrite par la trace ; une suppression en cours se défait par « Remettre »
 * (portes `remettre_facture` / `remettre_bl`, la base revérifie au clic) ; une suppression déjà suivie d'une remise sort `defait`.
 */
function suppression(r) {
  const encore = r.encore_supprimee === true;
  const defait = r.action === 'supprimer' && !encore;
  return {
    fournisseur: texteOuNull(r.piece_fournisseur), numero: texteOuNull(r.piece_numero), montant: enCentimes(r.piece_montant), avoir: r.piece_type === 'avoir',
    piece: r.piece === 'bl' ? 'bl' : 'facture', bl_recu_id: texteOuNull(r.bl_recu_id), fichier: texteOuNull(r.piece_fichier),
    defait, defaisable: encore, raison: encore ? null : defait ? 'deja_defait' : 'pas_ici', geste: encore ? 'remettre' : null,
  };
}

/**
 * Ce que les lectures ont rendu → la réponse de la porte (fonction PURE, réutilisée telle quelle par le faux serveur des essais dans le navigateur).
 * `lu` : { aujourdhui, rows (lecture 1, `limite` + 1 lignes au plus), decisions, corrections (lecture 2) } ; `params` : { limite }. Aucun texte en français : l'écran écrit les phrases.
 */
export function construireHistoriqueAchats(lu, { limite = LIMITE_DEFAUT } = {}) {
  if (typeof lu?.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) throw new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI);
  const rows = Array.isArray(lu.rows) ? lu.rows : [];
  const decisions = Array.isArray(lu.decisions) ? lu.decisions : [];
  const corrections = Array.isArray(lu.corrections) ? lu.corrections : [];
  if (decisions.length > LIGNES_MAX_HISTORIQUE || corrections.length > LIGNES_MAX_HISTORIQUE) throw new ErreurPorte(500, 'trop_de_lignes', MESSAGE_TROP_DE_LIGNES);   // jamais une coupe silencieuse
  const etats = etatsAchats({ decisions, corrections });
  const comptees = new Set((Array.isArray(lu.comptages) ? lu.comptages : []).map((c) => `decision:${c.decision_id}`)); // 145 : « Contrôles passés : la facture compte »
  const fini = rows.length <= limite;
  const entrees = rows.slice(0, limite).map((r) => {
    const etat = etats.get(r.cle) ?? { defait: false, defaisable: false, raison: 'pas_ici', geste: null };
    const nbParts = Array.isArray(r.parts) ? r.parts.length : null;
    const entree = {
      id: r.cle, quand: texteOuNull(r.quand), qui: texteOuNull(r.qui), par_ou: texteOuNull(r.par_ou), source: texteOuNull(r.source), action: r.action === 'accepter' && comptees.has(r.cle) ? 'compter' : texteOuNull(r.action),
      facture_id: texteOuNull(r.facture_id), fournisseur: texteOuNull(r.fournisseur), numero: texteOuNull(r.numero), montant: enCentimes(r.montant_ttc), avoir: r.type_document === 'avoir', facture_trouvee: r.facture_trouvee === true,
      champ: texteOuNull(r.champ), ligne_id: texteOuNull(r.ligne_id), ligne_position: Number.isInteger(r.ligne_position) ? r.ligne_position : null, lot_id: texteOuNull(r.lot_id),
      valeur_lue: texteOuNull(r.valeur_lue), valeur: texteOuNull(r.valeur), motif_type: texteOuNull(r.motif_type), motif: texteOuNull(r.motif), malgre_alerte: r.malgre_alerte === true,
      original_id: texteOuNull(r.original_id), original_numero: texteOuNull(r.original_numero),
      question: texteOuNull(r.question), niveau: texteOuNull(r.niveau), bon_numero: texteOuNull(r.bon_numero), reponse: texteOuNull(r.reponse), chantier: texteOuNull(r.chantier), categorie: texteOuNull(r.categorie),
      parts: nbParts, origine: texteOuNull(r.origine),
      ...(r.question === 'tache' ? { tache: texteOuNull(r.tache_nom) } : {}), // 245
      // Acquitter 2 (`raison` plus bas est celle de « défaisable » : la raison de la personne a son propre nom).
      controle: texteOuNull(r.controle), etat_constate: texteOuNull(r.etat_constate), constat: texteOuNull(r.constat), raison_acquittement: texteOuNull(r.raison_acquittement),
      defait: etat.defait, defaisable: etat.defaisable, raison: etat.raison, geste: etat.geste,
    };
    return r.source === 'suppression' ? { ...entree, ...suppression(r) } : entree;
  });
  const dernier = rows[limite - 1];
  return { ok: true, aujourdhui: lu.aujourdhui, entrees, curseur: fini || !dernier ? null : `${dernier.quand_us}|${dernier.source}|${dernier.rang}`, fini };
}

/**
 * Le service, branché dans la route /action de la porte comme un service d'écran (préfixe = le nom entier de l'action). `executer(appelant, demande)` : appelant = { voie, email }.
 * Dépendances : `lireConfiguration`, `ouvrirConnexion` (les mêmes que la porte), `maintenant`, `journal`.
 */
export function creerServiceHistoriqueAchats({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code) => journal({ evenement: 'historique_achats', action: ACTION_HISTORIQUE_ACHATS, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    let params;
    try { params = validerHistoriqueAchats(demande); } catch (e) { refuser(e instanceof ErreurPorte ? e : new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE)); }
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }

    let lu;
    try {
      lu = await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, async (cx, cat) => {
        const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI_ACHATS)).rows[0]?.aujourdhui;
        const [us, source, rang] = morceauxDuCurseur(params.avant);
        const rows = (await cx.interroger(sqlHistoriquePour(cat), [params.du, params.au, us, source, rang, params.limite + 1])).rows;
        const ids = [...new Set(rows.slice(0, params.limite).map((r) => r.facture_id).filter((x) => typeof x === 'string' && x !== ''))];
        const decisions = ids.length ? (await cx.interroger(SQL_DECISIONS_DES_FACTURES, [ids])).rows : [];
        const corrections = ids.length ? (await cx.interroger(SQL_CORRECTIONS_DES_FACTURES, [ids])).rows : [];
        const acceptees = rows.slice(0, params.limite).filter((r) => r.action === 'accepter').map((r) => r.facture_id);
        const comptages = acceptees.length && comptageInstalle(cat) ? (await cx.interroger(SQL_COMPTAGES_DES_FACTURES, [[...new Set(acceptees)]])).rows : [];
        return { aujourdhui, rows, decisions, corrections, comptages };
      }, null, { repeatableRead: true });
    } catch (e) {
      refuser(e instanceof ErreurPorte ? e : new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
    let reponse;
    try { reponse = construireHistoriqueAchats(lu, params); } catch (e) { refuser(e instanceof ErreurPorte ? e : new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI)); }
    noter('ok');
    return reponse;
  }

  return { prefixe: PREFIXE_HISTORIQUE_ACHATS, ecranSeulement: true, executer, actions: Object.freeze([ACTION_HISTORIQUE_ACHATS]) };
}
