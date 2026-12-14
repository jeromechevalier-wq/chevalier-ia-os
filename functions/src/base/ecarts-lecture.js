// La MESURE DES ÉCARTS DE LA LECTURE DE L'IA (PR R-A, migration 091) : trois portes, communes à l'écran et aux assistants (serveur MCP), jamais à n8n ni aux robots :
//  - `ecarts_enregistrer` : écrire un écart (un module qui n'a pas déjà son historique de corrections) ; si le « pourquoi » est « Autre », sa première ligne de cause part dans la MÊME transaction ;
//  - `ecarts_changer_cause` : changer le « pourquoi » d'un écart (« L'IA s'est trompée » ou « Autre » + précision) : une ligne de plus, jamais d'écrasement ;
//  - `ecarts_lire` : lire le TAUX d'erreur ou la LISTE des écarts. Réservé à Jérôme.
// La règle métier est ICI, écrite une fois ; la base ne fait que ranger (tables en ajout seul) et ajoute ses propres cadenas (voie, personne, listes fermées). Modèle : regles-ia.js.
//
// Droits (décisions de Jérôme du 14/12/2026 ; deux « Décisions prises seul » à confirmer au matin, voir la PR) :
//  - LIRE : le compte de Jérôme SEUL (comptesJerome), à l'écran ET par un assistant, tous profils ; l'e-mail est contrôlé ICI à chaque appel (jamais en cachant seulement l'outil) ;
//    un assistant d'un autre compte, un éditeur ou un lecteur d'un client, un jeton de bot : refusés. Même code partout, seul l'accès est restreint (règle du 09/11, pas la règle « réservé »
//    du 18/10). n8n : JAMAIS (refus avant d'ouvrir la base) ;
//  - ENREGISTRER un écart et CHANGER le « pourquoi » : l'écran (toute personne autorisée) et un assistant de profil `ecriture` ou `complet` ; n8n et les robots : JAMAIS.
//    Le serveur ne sait pas qu'une personne est en lecture seule (les rôles éditeur et lecteur ne vivent que dans le navigateur) : seul le profil `lecture` d'un assistant est refusé ici.
//  - Aucun appelant réel de `ecarts_enregistrer` en R-A : les factures d'achat ont déjà leur historique (type_a_son_historique) ; il est testé avec un type fictif.
// Sans les tables installées (migration 091 pas encore jouée) : rien ne plante, la réponse dit « non installé ».
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { calculerTaux, periodeParDefaut, SEUIL_MIN_LECTURES, PERIODE_MAX_MOIS } from './ecarts-lecture-taux.js';
import { DECLARATIONS, SQL_NUMERATEUR, SQL_NUMERATEUR_PAR_ENTITE } from './ecarts-lecture-declarations.js';

export const ACTION_ENREGISTRER = 'ecarts_enregistrer';
export const ACTION_CHANGER_CAUSE = 'ecarts_changer_cause';
export const ACTION_LIRE = 'ecarts_lire';
export const PREFIXE_ECARTS = 'ecarts_';
export const ACTIONS_ECARTS = Object.freeze([ACTION_ENREGISTRER, ACTION_CHANGER_CAUSE, ACTION_LIRE]);
export const CAUSES = Object.freeze(['ia_trompee', 'autre']);
export const SOURCES = Object.freeze(['ecarts_lecture', 'factures_corrections']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
export const LIMITE_LISTE = 200;
export const LIMITE_VALEUR = 4000;
export const LIMITE_PRECISION = 200;

export const MESSAGES = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  demande_invalide: 'Demande invalide.',
  module_non_declare: 'Ce type de lecture n\'est pas déclaré.',
  type_a_son_historique: 'Ce type de lecture a déjà son historique de corrections : ses écarts sont lus à partir de lui, ils ne s\'enregistrent pas ici.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas d\'écrire.',
  ecart_introuvable: 'Cet écart n\'existe pas.',
  a_change: 'Le « pourquoi » a changé entre-temps : recharge avant de le modifier.',
  non_installe: 'La mesure des écarts de lecture n\'est pas encore installée dans cette base.',
  echec: 'L\'écriture n\'a pas pu être faite. Réessaie.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  aucun_ecart: 'Aucune correction sur cette période.',
  // Les textes « donnée manquante » : affichés après « – ⓘ » (aucun prénom, aucune valeur lue dedans).
  valeur_lue_inconnue: 'Valeur lue non gardée pour cette correction.',
  pas_assez_de_donnees: `Pas assez de données : moins de ${SEUIL_MIN_LECTURES} lectures sur la période.`,
  pas_de_total: 'Pas de total de lectures : ce type de lecture n\'en déclare pas.',
  entite_inconnue: 'Fournisseur non reconnu sur ce document.',
  date_de_lecture_inconnue: 'Date de lecture inconnue : l\'écart est listé mais pas compté.',
  version_inconnue: 'Version de la lecture non gardée.',
  mode_lecture_inconnu: 'Mode de lecture non gardé.',
  ligne_ajoutee: 'Ligne ajoutée à la main : rien n\'avait été lu.',
});
const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);
/** Une donnée manquante : jamais une case vide, toujours une raison et le texte à afficher après « – ⓘ ». */
const manquant = (raison) => ({ valeur: null, raison, message: MESSAGES[raison] });

const GENRE_DE_VOIE = Object.freeze({ navigateur: 'ecran', assistant: 'assistant', assistant_claude: 'assistant', assistant_chatgpt: 'assistant', n8n: 'n8n' });
const SQL_INSTALLE = 'select to_regclass(\'public.ecarts_lecture\') is not null as installe';
const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
const SQL_AJOUT_ECART = 'insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, sous_objet_id, champ, valeur_lue_brute, valeur_humaine, entite_id, lu_le, version_lecture) '
  + 'values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id';
const SQL_AJOUT_CAUSE = 'insert into public.ecarts_causes (source_ecart, ecart_id, cause, precision_cause) values ($1, $2, $3, $4)';
const SQL_CAUSE_COURANTE = 'select v.cause, v.precision_cause from public.v_ecarts_lecture v where v.source_ecart = $1 and v.ecart_id = $2 limit 1';
const COLONNES_LISTE = 'v.ecart_id, v.source_ecart, v.type_lecture, v.objet_type, v.objet_id, v.sous_objet_id, v.champ, v.valeur_lue_brute, v.valeur_lue_connue, v.valeur_humaine, v.entite_id, v.entite_libelle, '
  + 'v.lu_le, v.numero_lecture, v.mode_lecture, v.version_lecture, v.corrige_par, v.corrige_le, v.par_ou, v.genre, v.motif_type, v.en_vigueur, v.cause, v.precision_cause, v.cause_automatique, '
  + 'v.facture_de_test, v.compte_dans_taux, v.raison_non_comptee';
/** La liste : période sur la date de lecture (à défaut celle de la correction : un écart sans date de lecture reste listé), filtres facultatifs, le plus récent d'abord. */
const SQL_LISTE = `select ${COLONNES_LISTE} from public.v_ecarts_lecture v
 where v.type_lecture = $1 and coalesce(v.lu_le, v.corrige_le) >= $2 and coalesce(v.lu_le, v.corrige_le) < $3
   and ($4::text is null or v.champ = $4) and ($5::text is null or v.entite_id = $5)
   and ($6::text = 'toutes' or ($6::text = 'ia_trompee' and v.cause = 'ia_trompee') or ($6::text = 'autre' and v.cause <> 'ia_trompee'))
 order by coalesce(v.lu_le, v.corrige_le) desc, v.ecart_id limit $7`;

const dateIso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROLE = /[\u0000-\u001f\u007f]/;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Un identifiant ou un nom court : 1 à 80 caractères, sans espace de bord ni caractère de contrôle (le caractère nul compris). */
const cleValide = (c, max = 80) => typeof c === 'string' && c.length >= 1 && c.length <= max && c === c.trim() && !CONTROLE.test(c);
/** Une valeur lue ou corrigée : gardée TELLE QUELLE (espaces, retours à la ligne), seul le caractère nul est interdit ; 4 000 caractères au plus ; absente = null. */
const valeurValide = (v) => v === undefined || v === null || (typeof v === 'string' && v.length <= LIMITE_VALEUR && !v.includes('\u0000'));
const precisionValide = (p) => typeof p === 'string' && p.length >= 1 && p.length <= LIMITE_PRECISION && p === p.trim() && !CONTROLE.test(p);

function declaration(type, declarations) {
  const d = typeof type === 'string' && Object.hasOwn(declarations, type) ? declarations[type] : null;
  if (!d) throw refus(404, 'module_non_declare');
  return d;
}

/**
 * Fabrique le service. Tout est injecté :
 *  - lireConfiguration, ouvrirConnexion : comme la porte ; comptesJerome : liste d'adresses (tableau ou fonction asynchrone) autorisées à LIRE ;
 *  - maintenant, journal({action, statut, code, dureeMs}) : jamais une donnée (ni e-mail, ni valeur lue) ; declarations : par défaut celles du dépôt (les tests en injectent une fictive).
 * Rend `{ actions, prefixe, ecranSeulement: true, executer(appelant, demande), enregistrer, changerCause, lire }` ; `appelant` = { voie, utilisateur (ou email), profil? }.
 */
export function creerServiceEcarts({ lireConfiguration, ouvrirConnexion, comptesJerome = [], maintenant = Date.now, journal = () => {}, declarations = DECLARATIONS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  const genre = (appelant) => (typeof appelant?.voie === 'string' && Object.hasOwn(GENRE_DE_VOIE, appelant.voie) ? GENRE_DE_VOIE[appelant.voie] : null);
  const qui = (appelant) => (typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();
  async function estJerome(email) {
    let liste;
    try { liste = typeof comptesJerome === 'function' ? await comptesJerome() : comptesJerome; } catch { return false; }   // liste illisible = personne : refus
    return Array.isArray(liste) && email.includes('@') && liste.some((a) => typeof a === 'string' && a.trim().toLowerCase() === email);
  }
  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  /** Les erreurs de la base, en refus lisibles (jamais le texte de `pg`). */
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (e?.code === '42P01' || e?.code === '42501') return refus(503, 'non_installe');   // table absente, OU droits retirés (retour arrière 091-revenir.sql)
    if (e?.code === 'P0001') {
      const d = typeof e.detail === 'string' ? e.detail : '';
      if (d === 'ecart_voie_refusee' || d === 'ecart_personne_obligatoire') return refus(403, 'voie_refusee');
      if (d === 'ecart_introuvable') return refus(404, 'ecart_introuvable');
      if (d.startsWith('ecart_')) return refus(400, 'demande_invalide');
    }
    if (e?.code === '23514' || e?.code === '22021' || e?.code === '22P05') return refus(400, 'demande_invalide');
    return refus(500, 'echec');
  }
  /** Contrôles communs à l'écriture, AVANT d'ouvrir la base : voie connue, jamais n8n, profil d'un assistant, personne. */
  function controlerEcriture(appelant) {
    const g = genre(appelant);
    if (!g || g === 'n8n') throw refus(403, 'voie_refusee');
    const utilisateur = qui(appelant);
    if (!utilisateur.includes('@')) throw refus(403, 'voie_refusee');
    if (g === 'assistant' && !PROFILS_ECRITURE.includes(appelant.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
    return utilisateur;
  }
  const causeEtPrecision = (cause, precision) => {
    if (!CAUSES.includes(cause)) throw refus(400, 'demande_invalide');
    if (precision !== undefined && precision !== null) {
      if (cause !== 'autre' || !precisionValide(precision)) throw refus(400, 'demande_invalide');
    }
    return cause === 'autre' && typeof precision === 'string' ? precision : null;
  };

  /** `ecarts_enregistrer` : voir l'en-tête. `corrige_le` ne vient JAMAIS de l'appelant : la base pose `now()`. */
  async function enregistrer(appelant, args = {}) {
    const utilisateur = controlerEcriture(appelant);
    const d = declaration(args.type_lecture, declarations);
    if (d.historique === 'pont') throw refus(409, 'type_a_son_historique');
    const pourquoi = args.pourquoi === undefined ? 'ia_trompee' : args.pourquoi;
    const precision = causeEtPrecision(pourquoi, args.precision);
    const lu = new Date(args.lu_le ?? NaN);
    if (args.objet_type !== d.objet_type || !cleValide(args.objet_id) || !(args.sous_objet_id === undefined || args.sous_objet_id === null || cleValide(args.sous_objet_id))
      || typeof args.champ !== 'string' || !d.champs.includes(args.champ) || !valeurValide(args.valeur_lue_brute) || !valeurValide(args.valeur_humaine)
      || !(args.entite_id === undefined || args.entite_id === null || cleValide(args.entite_id)) || !(args.version_lecture === undefined || args.version_lecture === null || cleValide(args.version_lecture, 120))
      || typeof args.lu_le !== 'string' || Number.isNaN(lu.getTime())) throw refus(400, 'demande_invalide');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
        const id = (await cx.interroger(SQL_AJOUT_ECART, [args.type_lecture, args.objet_type, args.objet_id, args.sous_objet_id ?? null, args.champ, args.valeur_lue_brute ?? null,
          args.valeur_humaine ?? null, args.entite_id ?? null, lu.toISOString(), args.version_lecture ?? null])).rows[0]?.id;
        if (pourquoi === 'autre') await cx.interroger(SQL_AJOUT_CAUSE, ['ecarts_lecture', id, 'autre', precision]);
        return { ecart_id: id, cause: pourquoi, ...(precision ? { precision_cause: precision } : {}) };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** `ecarts_changer_cause` : une ligne de cause de plus (jamais d'écrasement). `cause_attendue` = la cause que l'appelant croit voir ; sinon 409 `a_change` + `cause_actuelle` (rien d'autre). */
  async function changerCause(appelant, args = {}) {
    const utilisateur = controlerEcriture(appelant);
    const precision = causeEtPrecision(args.cause, args.precision);
    if (!SOURCES.includes(args.source_ecart) || typeof args.ecart_id !== 'string' || !UUID.test(args.ecart_id) || !CAUSES.includes(args.cause_attendue)) throw refus(400, 'demande_invalide');
    const config = await configuration();
    const cle = `ecarts_causes|${config.espace}|${args.source_ecart}|${args.ecart_id}`;
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
        await cx.interroger(SQL_VERROU, [cle]);      // deux personnes au même instant : la seconde attend et voit le changement de la première (« a changé »)
        const actuelle = (await cx.interroger(SQL_CAUSE_COURANTE, [args.source_ecart, args.ecart_id])).rows[0];
        if (!actuelle) throw refus(404, 'ecart_introuvable');
        if (actuelle.cause !== args.cause_attendue) throw new ErreurPorte(409, 'a_change', MESSAGES.a_change, { cause_actuelle: actuelle.cause });   // rien d'autre que la cause : pas besoin du droit de lecture du tableau
        const memePrecision = (actuelle.precision_cause ?? null) === (precision ?? null);
        if (actuelle.cause === args.cause && memePrecision) return { source_ecart: args.source_ecart, ecart_id: args.ecart_id, cause: actuelle.cause, ...(precision ? { precision_cause: precision } : {}), inchange: true };
        await cx.interroger(SQL_AJOUT_CAUSE, [args.source_ecart, args.ecart_id, args.cause, precision]);
        return { source_ecart: args.source_ecart, ecart_id: args.ecart_id, cause: args.cause, ...(precision ? { precision_cause: precision } : {}), ancienne_cause: actuelle.cause };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** La période : par défaut les 3 derniers mois civils de Paris ; au plus 24 mois ; `du` < `au`. */
  function periode(args) {
    const parDefaut = periodeParDefaut(maintenant());
    const du = args.du === undefined ? parDefaut.du : dateIso(args.du);
    const au = args.au === undefined ? parDefaut.au : dateIso(args.au);
    if (!du || !au || typeof (args.du ?? '') !== 'string' || typeof (args.au ?? '') !== 'string' || new Date(du) >= new Date(au)) throw refus(400, 'demande_invalide');
    if (new Date(au).getTime() - new Date(du).getTime() > (PERIODE_MAX_MOIS * 31 + 1) * 86400000) throw refus(400, 'demande_invalide');
    return { du, au };
  }

  /** La ligne du taux d'un champ : un objet par champ DÉCLARÉ, même à zéro écart ; « donnée manquante » = { valeur: null, raison, message } à afficher après « – ⓘ ». */
  function ligneTaux(d, champ, nbEcarts, nbLus, aUnTotal) {
    const t = calculerTaux({ nb_ecarts: nbEcarts, nb_lus: aUnTotal ? nbLus : null });
    return {
      champ, libelle: d.libelles_champs?.[champ] ?? champ, nb_ecarts: t.nb_ecarts, nb_lus: t.nb_lus, niveau: t.niveau,
      taux_pct: t.taux_pct === null ? manquant(aUnTotal ? 'pas_assez_de_donnees' : 'pas_de_total') : t.taux_pct,
    };
  }
  const ligneListe = (d, v) => ({
    ecart_id: v.ecart_id, source_ecart: v.source_ecart, type_lecture: v.type_lecture, objet_type: v.objet_type, objet_id: v.objet_id, sous_objet_id: v.sous_objet_id ?? null,
    champ: v.champ, libelle_champ: d?.libelles_champs?.[v.champ] ?? v.champ,
    valeur_lue_connue: v.valeur_lue_connue !== false && v.genre !== 'ajout_ligne',
    valeur_lue: v.genre === 'ajout_ligne' ? manquant('ligne_ajoutee') : v.valeur_lue_connue === false ? manquant('valeur_lue_inconnue') : v.valeur_lue_brute,
    valeur_humaine: v.valeur_humaine ?? null,
    entite: v.entite_id ? { id: v.entite_id, libelle: v.entite_libelle ?? null } : manquant('entite_inconnue'),
    lu_le: v.lu_le ? dateIso(v.lu_le) : manquant('date_de_lecture_inconnue'), numero_lecture: v.numero_lecture ?? null,
    version_lecture: v.version_lecture ?? manquant('version_inconnue'), mode_lecture: v.mode_lecture ?? manquant('mode_lecture_inconnu'),
    corrige_par: v.corrige_par ?? null, corrige_le: dateIso(v.corrige_le), par_ou: v.par_ou ?? null, genre: v.genre, motif_type: v.motif_type ?? null, en_vigueur: v.en_vigueur === true,
    cause: v.cause, precision_cause: v.precision_cause ?? null, cause_automatique: v.cause_automatique === true,
    compte_dans_taux: v.compte_dans_taux === true, raison_non_comptee: v.raison_non_comptee ?? null,
    ...(d?.ouvrir ? { ouvrir: { ecran: d.ouvrir.ecran, parametre: d.ouvrir.parametre, valeur: v.objet_id, mise_en_evidence: v.champ } } : {}),
  });

  /** `ecarts_lire` : le compte de Jérôme SEUL, contrôlé ICI avant même de lire la configuration. */
  async function lire(appelant, args = {}) {
    const g = genre(appelant);
    if (!g || g === 'n8n') throw refus(403, 'voie_refusee');
    if (!(await estJerome(qui(appelant)))) throw refus(403, 'voie_refusee');
    const d = declaration(args.type_lecture, declarations);
    const vue = args.vue === undefined ? 'taux' : args.vue;
    const par = args.par === undefined ? 'champ' : args.par;
    const pourquoi = args.pourquoi === undefined ? 'ia_trompee' : args.pourquoi;
    if (!['taux', 'liste'].includes(vue) || !['champ', 'entite_champ'].includes(par) || !['ia_trompee', 'autre', 'toutes'].includes(pourquoi)
      || !(args.champ === undefined || (typeof args.champ === 'string' && d.champs.includes(args.champ))) || !(args.entite_id === undefined || cleValide(args.entite_id))
      || !(args.limite === undefined || (Number.isInteger(args.limite) && args.limite >= 1 && args.limite <= LIMITE_LISTE))) throw refus(400, 'demande_invalide');
    // Le taux « par champ » n'a aucun filtre de fournisseur : refuser plutôt que rendre, en silence, le taux de tous comme celui d'un seul.
    if (vue === 'taux' && par === 'champ' && args.entite_id !== undefined) throw refus(400, 'demande_invalide');
    const { du, au } = periode(args);
    const config = await configuration();
    const base = { type_lecture: args.type_lecture, vue, du, au };
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui(appelant) }, true, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) return { ...base, installe: false, message: MESSAGES.non_installe };
        if (vue === 'liste') {
          const lignes = (await cx.interroger(SQL_LISTE, [args.type_lecture, du, au, args.champ ?? null, args.entite_id ?? null, pourquoi, args.limite ?? LIMITE_LISTE])).rows;
          return { ...base, installe: true, pourquoi, ecarts: lignes.map((v) => ligneListe(d, v)), tronquee: lignes.length >= (args.limite ?? LIMITE_LISTE), ...(lignes.length ? {} : { message: MESSAGES.aucun_ecart }) };
        }
        const champs = args.champ === undefined ? d.champs : [args.champ];
        const parEntite = par === 'entite_champ';
        const ecarts = (await cx.interroger(parEntite ? SQL_NUMERATEUR_PAR_ENTITE : SQL_NUMERATEUR, [args.type_lecture, du, au])).rows;
        // Les dénominateurs : un par famille de champs (en-tête, lignes) ; un type sans fonction de dénominateur : « Pas de total de lectures ».
        const lus = {};
        for (const famille of new Set(champs.map((c) => d.lus?.de?.(c) ?? null))) {
          const def = famille && d.lus?.[famille];
          lus[famille ?? 'aucune'] = def ? (await cx.interroger(parEntite ? def.sqlParEntite : def.sql, [du, au])).rows : null;
        }
        const noms = new Map();
        if (parEntite && d.noms_entites) for (const r of (await cx.interroger(d.noms_entites)).rows) noms.set(r.entite_id, r.libelle);
        const cle = (e, c) => `${e ?? ''}\u0001${c}`;
        const nbEcarts = new Map(ecarts.map((r) => [cle(parEntite ? r.entite_id : null, r.champ), r.nb_ecarts]));
        const lignes = [];
        if (!parEntite) {
          for (const c of champs) {
            const famille = d.lus?.de?.(c) ?? null;
            const rows = lus[famille ?? 'aucune'];
            lignes.push(ligneTaux(d, c, nbEcarts.get(cle(null, c)) ?? 0, rows ? Number(rows[0]?.nb_lus ?? 0) : null, rows !== null));
          }
        } else {
          const entites = new Set([...ecarts.map((r) => r.entite_id ?? null), ...Object.values(lus).flatMap((rows) => (rows ?? []).map((r) => r.entite_id ?? null))]);
          for (const e of [...entites].sort((a, b) => String(a ?? '￿').localeCompare(String(b ?? '￿')))) {
            if (args.entite_id !== undefined && e !== args.entite_id) continue;
            for (const c of champs) {
              const famille = d.lus?.de?.(c) ?? null;
              const rows = lus[famille ?? 'aucune'];
              const nb = rows ? Number(rows.find((r) => (r.entite_id ?? null) === e)?.nb_lus ?? 0) : null;
              lignes.push({ entite: e === null ? manquant('entite_inconnue') : { id: e, libelle: noms.get(e) ?? null }, ...ligneTaux(d, c, nbEcarts.get(cle(e, c)) ?? 0, nb, rows !== null) });
            }
          }
        }
        return { ...base, installe: true, par, seuil_min_lectures: SEUIL_MIN_LECTURES, taux: lignes };
      });
    } catch (e) { throw enRefus(e); }
  }

  const CLES = Object.freeze({
    [ACTION_ENREGISTRER]: Object.freeze(['action', 'type_lecture', 'objet_type', 'objet_id', 'sous_objet_id', 'champ', 'valeur_lue_brute', 'valeur_humaine', 'entite_id', 'lu_le', 'version_lecture', 'pourquoi', 'precision']),
    [ACTION_CHANGER_CAUSE]: Object.freeze(['action', 'source_ecart', 'ecart_id', 'cause', 'precision', 'cause_attendue']),
    [ACTION_LIRE]: Object.freeze(['action', 'type_lecture', 'vue', 'du', 'au', 'par', 'champ', 'entite_id', 'pourquoi', 'limite']),
  });

  /** Route /action de la porte : { action, … }. La porte a déjà reconnu l'appelant (écran : jeton vérifié et compte autorisé). Une clé inconnue = 400 ; le journal ne garde aucune donnée. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: ACTIONS_ECARTS.includes(d.action) ? d.action : 'ecarts', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      if (!ACTIONS_ECARTS.includes(d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
      const r = d.action === ACTION_LIRE ? await lire(appelant, d) : d.action === ACTION_CHANGER_CAUSE ? await changerCause(appelant, d) : await enregistrer(appelant, d);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e : enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_ECARTS, prefixe: PREFIXE_ECARTS, ecranSeulement: true, executer, enregistrer, changerCause, lire };
}
