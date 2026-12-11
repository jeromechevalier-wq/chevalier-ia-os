// Module Trésorerie, PR 3 : le SERVICE de la porte (route /action/<nom> de porte-base.js), en LECTURE SEULE. Modèle : base/courrier-actions.js.
// Une seule action, `tresorerie_lire_tableau` (liste fermée écrite nom par nom ; les PR suivantes ajoutent leurs actions d'écriture à ce même service).
// Qui l'appelle : seulement la porte, voie `navigateur` (écran, jeton Firebase vérifié). Toute autre voie (n8n, assistants, robots) est refusée ICI et par la porte, avant la base.
// Deux barrières : (1) le SERVEUR vérifie la PERSONNE (comptes_tresorerie ou comptes_jerome_seul, avant de lire la configuration) ; (2) la BASE vérifie le rôle, la voie ET sa propre liste
// (`tresorerie_acces_ouvert()`, dans la même transaction) : faux = refus, jamais un tableau vide (sinon une personne absente de la liste verrait « Aucune facture »).
// Les règles du tableau (quelle ligne dans quel onglet, états, étiquettes, boutons, totaux) sont dans base/tresorerie-onglets.js : ici, seulement le droit, la lecture et la traduction des pannes.
// Le journal du serveur ne reçoit JAMAIS un montant, un nom de société, un e-mail ni un numéro de facture : { action, statut, code, dureeMs }.
import { creerAccesBase, refusEssaiABlancImpossible } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { emailDans } from '../securite/reglages-maison.js';
import { construireTableau, MoisHorsPlage, moisValide, VUES } from './tresorerie-onglets.js';

export const PREFIXE_TRESORERIE = 'tresorerie_';
export const ACTIONS_TRESORERIE = Object.freeze(['tresorerie_lire_tableau']);
export const VOIES_TRESORERIE = Object.freeze(['navigateur']);
export const LIGNES_MAX = 20_000;

export const MESSAGES_TRESORERIE = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  tresorerie_droit_refuse: 'Cet écran est réservé aux personnes autorisées.',
  porte_non_branchee: 'La base n\'est pas encore branchée.',
  demande_invalide: 'Demande invalide.',
  action_inconnue: 'Action inconnue.',
  trop_de_lignes: 'Le tableau est trop gros pour s\'afficher en entier.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  non_installe: 'La trésorerie n\'est pas encore installée dans la base de cette maison.',
  erreur_base: 'La base a un souci, réessaie dans un instant.',
});
const refus = (statut, code) => new ErreurPorte(statut, code, MESSAGES_TRESORERIE[code]);
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);

const CLES_PERMISES = Object.freeze(['action', 'mois', 'vue']);

// Les requêtes (valeurs jamais mises dans le texte ; colonnes NOMMÉES, jamais `*`). Dates et montants lus en TEXTE : jamais un objet Date (décalage d'un jour selon le fuseau),
// jamais un nombre à virgule (les montants deviennent des centimes entiers ci-dessous).
export const SQL_ACCES = 'select public.tresorerie_acces_ouvert() as ouvert';
export const SQL_AUJOURDHUI = 'select public.tresorerie_aujourdhui()::text as aujourdhui';
export const SQL_ECHEANCES = 'select echeance_id::text as echeance_id, ligne_id::text as ligne_id, societe_id::text as societe_id, origine, nom, sens, famille, numero, '
  + 'date_piece::text as date_piece, montant_signe::text as montant_signe, avoir, date_lue::text as date_lue, date_saisie::text as date_saisie, date_echeance::text as date_echeance, '
  + 'regle_le::text as regle_le, moyen, delegation, delegation_payee_le::text as delegation_payee_le, urgent, a_confirmer, rang::int as rang, nb_parts::int as nb_parts '
  + `from public.tresorerie_v_echeances limit ${LIGNES_MAX + 1}`;

/** « 123.45 » (texte de la base) → 12345 (centimes entiers), sans aucun calcul en virgule flottante. Autre forme = null (la ligne reste, sans montant). */
export function enCentimes(texte) {
  if (typeof texte !== 'string') return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(texte.trim());
  if (!m) return null;
  const decimales = (m[3] ?? '').padEnd(3, '0');
  let centimes = BigInt(m[2]) * 100n + BigInt(decimales.slice(0, 2));
  if (decimales[2] >= '5') centimes += 1n;
  const n = Number(centimes);
  if (!Number.isSafeInteger(n)) return null;
  return m[1] === '-' && n !== 0 ? -n : n;
}

const texteOuNull = (v) => (typeof v === 'string' && v !== '' ? v : null);
/** Une ligne de la vue → la forme que lisent les règles (dates en texte, montant en centimes). */
export function ligneBrute(r) {
  return {
    echeance_id: r.echeance_id, ligne_id: r.ligne_id, societe_id: texteOuNull(r.societe_id), origine: texteOuNull(r.origine), nom: texteOuNull(r.nom), sens: r.sens ?? null, famille: r.famille ?? 'normal',
    numero: texteOuNull(r.numero), date_piece: texteOuNull(r.date_piece), montant_signe: enCentimes(r.montant_signe), avoir: r.avoir === true,
    date_lue: texteOuNull(r.date_lue), date_saisie: texteOuNull(r.date_saisie), date_echeance: texteOuNull(r.date_echeance),
    regle_le: texteOuNull(r.regle_le), moyen: texteOuNull(r.moyen), delegation: r.delegation === true, delegation_payee_le: texteOuNull(r.delegation_payee_le),
    urgent: r.urgent === true, a_confirmer: r.a_confirmer === true, rang: Number(r.rang) || 1, nb_parts: Number(r.nb_parts) || 1,
  };
}

/** Les pannes de la base, traduites (jamais le texte de `pg`, qui peut citer une valeur). */
export function traduireErreurTresorerie(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === '42P01' || code === '42883') return refus(503, 'non_installe');   // table, vue ou fonction absente : la migration n'est pas installée
  if (code === '42501') return refus(403, 'tresorerie_droit_refuse');
  return refus(500, 'erreur_base');
}

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } ;
 *  - comptesTresorerie, comptesTitulaires : les deux listes de personnes (fonctions asynchrones `comptesDe(...)`, ou des tableaux dans les essais) ; fiche illisible = liste vide = refus ;
 *  - maintenant, journal(evenement) : { evenement, action, statut, code, dureeMs } seulement.
 * Rend `{ executer(appelant, demande), actions, prefixe, ecranSeulement: true }` ; `appelant` = { voie, email } reçu de la porte (jamais lu dans le corps).
 */
export function creerServiceTresorerie({ lireConfiguration, ouvrirConnexion, comptesTresorerie, comptesTitulaires, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = ACTIONS_TRESORERIE.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ evenement: 'tresorerie_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action, clés : contrôlées AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_TRESORERIE.includes(appelant?.voie)) refuser(refus(403, 'voie_refusee'));
    if (!action) refuser(refus(404, 'action_inconnue'));
    if (appelant.aBlanc === true) refuser(refusEssaiABlancImpossible());   // aucun essai à blanc pour cette action
    if (!objetSimple(demande) || Object.keys(d).some((k) => !CLES_PERMISES.includes(k))) refuser(refus(400, 'demande_invalide'));
    // 2. La personne : sa liste (serveur), avant la configuration de la base. Fiche illisible = liste vide = refus.
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui || !qui.includes('@')) refuser(refus(403, 'tresorerie_droit_refuse'));
    const autorise = (await emailDans(comptesTresorerie, qui, 'minuscules')) || (await emailDans(comptesTitulaires, qui, 'minuscules'));
    if (!autorise) refuser(refus(403, 'tresorerie_droit_refuse'));
    // 3. La demande : mois 'AAAA-MM' et vue connue.
    if (d.mois !== undefined && d.mois !== null && !moisValide(d.mois)) refuser(refus(400, 'demande_invalide'));
    if (d.vue !== undefined && d.vue !== null && !VUES.includes(d.vue)) refuser(refus(400, 'demande_invalide'));

    let config;
    try { config = await lireConfiguration(); } catch { refuser(refus(503, 'porte_non_branchee')); }

    // 4. UNE transaction en lecture seule (rôle de la porte, voie de l'écran).
    let lu;
    try {
      lu = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui }, true, async (cx) => {
        // La base ferme aussi : une personne autorisée par le serveur mais absente de sa liste est REFUSÉE (jamais un tableau vide).
        if ((await cx.interroger(SQL_ACCES)).rows[0]?.ouvert !== true) throw refus(403, 'tresorerie_droit_refuse');
        const aujourdhui = (await cx.interroger(SQL_AUJOURDHUI)).rows[0]?.aujourdhui;
        const rows = (await cx.interroger(SQL_ECHEANCES)).rows;
        return { aujourdhui, rows };
      });
    } catch (e) {
      refuser(traduireErreurTresorerie(e));
    }
    if (typeof lu.aujourdhui !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lu.aujourdhui)) refuser(refus(500, 'erreur_base'));
    if (lu.rows.length > LIGNES_MAX) refuser(refus(500, 'trop_de_lignes'));   // jamais une coupe silencieuse

    let tableau;
    try {
      tableau = construireTableau(lu.rows.map(ligneBrute), { aujourdhui: lu.aujourdhui, mois: d.mois ?? null, vue: d.vue ?? 'mois' });
    } catch (e) {
      refuser(e instanceof MoisHorsPlage ? refus(400, 'demande_invalide') : refus(500, 'erreur_base'));
    }
    noter('ok');
    return tableau;
  }

  return { executer, actions: ACTIONS_TRESORERIE, prefixe: PREFIXE_TRESORERIE, ecranSeulement: true };
}
