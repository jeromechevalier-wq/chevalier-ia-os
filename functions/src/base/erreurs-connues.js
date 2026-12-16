// Le REGISTRE DES ERREURS CONNUES de la lecture IA (PR R-B2, base : migration 092 ; R-C1 : migration 107 ; R-C1 bis : migration 116) : SEPT portes `erreurs_*`, communes à l'écran et aux assistants (serveur MCP),
// jamais à n8n ni aux robots :
//  - `erreurs_lire` (liste, fiche ou alerte) ; `erreurs_creer` ; `erreurs_rattacher` (rattacher ou retirer un écart) ; `erreurs_noter_correctif` ; `erreurs_classer_sans_suite` (« Ignorée ») ;
//    `erreurs_rouvrir` ; `erreurs_prendre_en_compte` (R-C1 : « on le sait, pas de correctif pour l'instant » ; ne change pas le statut, éteint l'alerte tant qu'elle est en vigueur : jusqu'au prochain correctif, réouverture ou classement, OU (migration 116) jusqu'à ce que 5 nouveaux
//    cas rattachés soient lus après elle : elle se « rallume » alors toute seule, calculé par la base, rien n'est écrit).
// Alerte : les erreurs revenues (code `reapparue`) SANS prise en compte en vigueur ; sans la migration 107 (ou après son retour arrière) : toutes les revenues, comme avant. Aucun e-mail.
// Sans 116 (ou après son retour arrière) : les réponses sont celles d'avant, texte pour texte, et aucune requête de 116 n'est envoyée ; l'alerte ne change pas de code (c'est la vue de la base qui change).
// Sans 107, le service le sait AVANT de lancer ses requêtes (SQL_INSTALLE) : il garde les requêtes d'avant (jamais une colonne absente : tout le registre tomberait), et
// `erreurs_prendre_en_compte` répond 503 `non_installe` avant d'écrire.
// La règle métier est ICI, écrite une fois ; la base ajoute ses cadenas (voie, personne, machine à états, listes fermées, verrou par erreur). Modèle : ecarts-lecture.js.
//
// Droits (décision prise seul, à confirmer : tout le registre est réservé au compte de Jérôme, créer et rattacher compris) : l'adresse est contrôlée ICI à chaque appel, AVANT la validation
// des clés, AVANT la configuration, AVANT la base (un compte non réservé reçoit toujours 403 `voie_refusee`, jamais 400). Même code partout, seul l'accès est restreint (règle du 09/11).
// Le serveur ne distingue pas éditeur et lecteur d'une maison (rôles dans le navigateur seulement) : seul le profil `lecture` d'un assistant est refusé pour écrire. n8n et les robots : JAMAIS.
// Verrous : chaque écriture prend le verrou de l'ERREUR d'abord (même clé que la base), puis celui de l'écart (rattachement) : toujours dans cet ordre, UN seul rattachement par transaction
// (deux transactions en ordre inverse pourraient sinon s'interbloquer). Le rattrapage `erreurs_constater_reapparition` ne s'appelle que par l'écran ou un assistant, avec une personne.
// Limite connue fermée ici : une date de correctif aussitôt démentie par un écart déjà lu à un jour strictement postérieur gonflerait `nb_recidives` ; refusée (409 `erreur_date_deja_dementie`).
// Sans les tables installées (092 pas encore jouée) : rien ne plante, la lecture dit « non installé », l'écriture répond 503.
// Le dossier `base/` n'existe pas chez les clients (functions-plateforme) : ce service n'y est pas branché.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { DECLARATIONS } from './ecarts-lecture-declarations.js';
import { construireCycles } from './erreurs-connues-cycles.js';
import {
  MESSAGES, STATUTS, LISTE_STATUTS, SQL_INSTALLE, SQL_VERROU, SQL_ID_PAR_NUMERO, SQL_ETAT_TOUS, SQL_ETAT_PAR_NUMERO, SQL_ETAT_PAR_ID, SQL_ALERTE, SQL_GESTES, SQL_CAS, SQL_CAS_APRES, SQL_DATE_PRECEDENTE,
  SQL_RATTACHEMENT_COURANT, SQL_AJOUT_ERREUR, SQL_AJOUT_GESTE, SQL_AJOUT_RATTACHEMENT, SQL_CONSTATER,
  SQL_ETAT_TOUS_SUIVI, SQL_ETAT_PAR_NUMERO_SUIVI, SQL_ETAT_PAR_ID_SUIVI, SQL_ALERTE_SUIVI, SQL_ALERTE_DETAIL, SQL_ALERTE_DETAIL_SUIVI,
  SQL_ETAT_TOUS_RALLUMAGE, SQL_ETAT_PAR_NUMERO_RALLUMAGE, SQL_ETAT_PAR_ID_RALLUMAGE,
} from './erreurs-connues-sql.js';

export { MESSAGES, STATUTS };
export const ACTION_LIRE = 'erreurs_lire';
export const ACTION_CREER = 'erreurs_creer';
export const ACTION_RATTACHER = 'erreurs_rattacher';
export const ACTION_NOTER_CORRECTIF = 'erreurs_noter_correctif';
export const ACTION_CLASSER = 'erreurs_classer_sans_suite';
export const ACTION_ROUVRIR = 'erreurs_rouvrir';
export const ACTION_PRENDRE_EN_COMPTE = 'erreurs_prendre_en_compte';
export const PREFIXE_ERREURS = 'erreurs_';
export const ACTIONS_ERREURS = Object.freeze([ACTION_LIRE, ACTION_CREER, ACTION_RATTACHER, ACTION_NOTER_CORRECTIF, ACTION_CLASSER, ACTION_ROUVRIR, ACTION_PRENDRE_EN_COMPTE]);
const SOURCES = Object.freeze(['ecarts_lecture', 'factures_corrections']);
const TYPES_CORRECTIF = Object.freeze(['code', 'regle_livre', 'autre']);
const PROFILS_ECRITURE = Object.freeze(['ecriture', 'complet']);
export const LIMITE_LISTE = 200;
export const LIMITE_CAS = 200;

const refus = (statut, code, message = MESSAGES[code]) => new ErreurPorte(statut, code, message);
/** Une donnée manquante : jamais une case vide, toujours une raison et le texte à afficher après « – ⓘ ». */
const manquant = (raison) => ({ valeur: null, raison, message: MESSAGES[raison] });

const GENRE_DE_VOIE = Object.freeze({ navigateur: 'ecran', assistant: 'assistant', assistant_claude: 'assistant', assistant_chatgpt: 'assistant', n8n: 'n8n' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROLE = /[\u0000-\u001f\u007f]/;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const texteValide = (t, max) => typeof t === 'string' && t.length >= 1 && t.length <= max && t === t.trim() && !CONTROLE.test(t);
const numeroValide = (n) => Number.isInteger(n) && n >= 1 && n <= 2147483647;
const dateIso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
/** Le jour de Paris (AAAA-MM-JJ) d'un instant. */
const jourDeParis = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
/** « jj/mm » (jour de Paris) d'un instant. */
const jourMoisParis = (v) => new Date(v).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });
/** Une date `AAAA-MM-JJ` qui existe vraiment (le 31 février est refusé). */
const jourValide = (t) => {
  if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const aCaractereNul = (v) => (typeof v === 'string' ? v.includes('\u0000') : false);

function declaration(type, declarations) {
  const d = typeof type === 'string' && Object.hasOwn(declarations, type) ? declarations[type] : null;
  if (!d) throw refus(404, 'module_non_declare');
  return d;
}

/**
 * Fabrique le service. Tout est injecté : lireConfiguration, ouvrirConnexion (comme la porte) ; comptesJerome : liste d'adresses (tableau ou fonction asynchrone) ;
 * maintenant, journal({action, statut, code, dureeMs}) : jamais une donnée ; declarations : par défaut celles du dépôt (les tests en injectent une fictive).
 * Rend `{ actions, prefixe, ecranSeulement: true, executer(appelant, demande), lire, creer, rattacher, noterCorrectif, classerSansSuite, rouvrir, prendreEnCompte }` ; `appelant` = { voie, utilisateur (ou email), profil? }.
 */
export function creerServiceErreurs({ lireConfiguration, ouvrirConnexion, comptesJerome = [], maintenant = Date.now, journal = () => {}, declarations = DECLARATIONS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  const genre = (appelant) => (typeof appelant?.voie === 'string' && Object.hasOwn(GENRE_DE_VOIE, appelant.voie) ? GENRE_DE_VOIE[appelant.voie] : null);
  const qui = (appelant) => (typeof appelant?.utilisateur === 'string' ? appelant.utilisateur : typeof appelant?.email === 'string' ? appelant.email : '').trim().toLowerCase();
  async function estJerome(email) {
    let liste;
    try { liste = typeof comptesJerome === 'function' ? await comptesJerome() : comptesJerome; } catch { return false; }   // liste illisible = personne : refus
    return Array.isArray(liste) && email.includes('@') && liste.some((a) => typeof a === 'string' && a.trim().toLowerCase() === email);
  }
  /** L'identité, AVANT tout : voie connue, jamais n8n, e-mail dans la liste réservée. Rend l'e-mail en minuscules. */
  async function controlerIdentite(appelant) {
    const g = genre(appelant);
    if (!g || g === 'n8n') throw refus(403, 'voie_refusee');
    const utilisateur = qui(appelant);
    if (!(await estJerome(utilisateur))) throw refus(403, 'voie_refusee');
    return { g, utilisateur };
  }
  async function controler(appelant, ecriture) {
    const { g, utilisateur } = await controlerIdentite(appelant);
    if (ecriture && g === 'assistant' && !PROFILS_ECRITURE.includes(appelant.profil)) throw refus(403, 'profil_insuffisant');   // sans profil connu : fermé
    if (appelant?.aBlanc === true) throw refus(400, 'demande_invalide');
    return utilisateur;
  }
  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw e instanceof ConfigurationAbsente ? refus(503, 'porte_non_branchee') : refus(503, 'base_injoignable');
    }
  }
  const nonInstalle = (e) => e?.code === '42P01' || e?.code === '42501';   // table absente, OU droits retirés (retour arrière 092-revenir.sql)
  const DETAILS_409 = ['erreur_classee', 'erreur_date_anterieure', 'erreur_deja_classee', 'erreur_rien_a_rouvrir', 'erreur_reapparition_injustifiee',
    'erreur_rien_a_prendre_en_compte', 'erreur_deja_prise_en_compte', 'rattachement_type_champ_different', 'rattachement_entite_differente', 'rattachement_rien_a_retirer', 'rattachement_ia_refuse', 'rattachement_deja'];
  /** Les erreurs de la base, en refus lisibles (jamais le texte de `pg`). */
  function enRefus(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof ConfigurationAbsente) return refus(503, 'porte_non_branchee');
    if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
    if (nonInstalle(e)) return refus(503, 'non_installe');
    if (e?.code === 'P0001') {
      const d = typeof e.detail === 'string' ? e.detail : '';
      if (d === 'erreur_voie_refusee' || d === 'erreur_personne_obligatoire') return refus(403, 'voie_refusee');
      if (d === 'rattachement_ecart_introuvable') return refus(404, d);
      if (DETAILS_409.includes(d)) return refus(409, d === 'rattachement_deja' ? 'conflit' : d);
      if (d.startsWith('erreur_') || d.startsWith('rattachement_')) return refus(400, 'demande_invalide');
    }
    if (e?.code === '23505' || e?.code === '40P01' || e?.code === '40001') return refus(409, 'conflit');
    if (e?.code === '23514' || e?.code === '22021' || e?.code === '22P05') return refus(400, 'demande_invalide');
    return refus(500, 'echec');
  }

  // ------------------------------------------------------------------ présentation
  const statutDe = (code) => STATUTS[code] ?? STATUTS.ouverte;
  const alerteDe = (numeros) => {
    const liste = [...numeros].sort((a, b) => a - b);
    const n = liste.length;
    const noms = liste.map((x) => `E${x}`).join(', ');
    const message = n === 0 ? MESSAGES.alerte_aucune : n === 1 ? `1 erreur corrigée est revenue : ${noms}.` : `${n} erreurs corrigées sont revenues : ${noms}.`;
    return { nombre: n, numeros: liste, message };
  };
  /** Le fournisseur visé : `entite: null` se lit « Tous les fournisseurs » (pas une donnée manquante) ; sinon { id, libelle } avec le NOM COURT (null si introuvable). */
  const entiteDe = (r, noms) => (r.entite_id ? { entite: { id: r.entite_id, libelle: noms.get(r.entite_id) ?? null } } : { entite: null, entite_texte: MESSAGES.tous_les_fournisseurs });
  function resume(r, noms, d) {
    const nbRec = Number(r.nb_recidives ?? 0);
    return {
      numero: r.numero, libelle: r.libelle, type_lecture: r.type_lecture, champ: r.champ, libelle_champ: d?.libelles_champs?.[r.champ] ?? r.champ,
      ...entiteDe(r, noms), detectee_le: r.detectee_le, statut: statutDe(r.statut), cycle_courant: Number(r.cycle_courant ?? 1),
      nb_cas: Number(r.nb_cas ?? 0), nb_cas_apres_correctif: Number(r.nb_cas_apres_correctif ?? 0), nb_recidives: nbRec,
      derniere_reapparition_le: r.derniere_reapparition_le ? dateIso(r.derniere_reapparition_le)
        : r.statut === 'reapparue' && nbRec === 0 ? manquant('reapparition_non_tracee') : null,
      premiere_lecture_apres_correctif: r.premiere_lecture_apres_correctif ? dateIso(r.premiere_lecture_apres_correctif) : null,
      correctif: r.correctif_ordre ? { type: r.correctif_type, ref: r.correctif_ref ?? null, description: r.correctif_description, note_par: r.correctif_note_par ?? null, note_le: dateIso(r.correctif_note_le) } : manquant('correctif_non_note'),
      mis_en_ligne_le: !r.correctif_ordre ? manquant('correctif_non_note') : r.mis_en_ligne_le ? r.mis_en_ligne_le : manquant('mise_en_ligne_inconnue'),
      classee_le: r.classee_le ? dateIso(r.classee_le) : null,
      // R-C1 : la prise en compte EN VIGUEUR (null sans 107 ou sans prise en compte). Le statut ne change pas : une erreur revenue et prise en compte reste « Revenue ».
      prise_en_compte_le: r.prise_en_compte_le ? dateIso(r.prise_en_compte_le) : null,
      ...(r.prise_en_compte_le ? { prise_en_compte: { le: dateIso(r.prise_en_compte_le), par: r.prise_en_compte_par ?? null, description: r.prise_en_compte_phrase ?? null,
        texte: `Prise en compte le ${jourMoisParis(r.prise_en_compte_le)} : pas de correctif pour l'instant.`, ...nouveauxCas(r) } } : {}),
      ...rallumee(r),
    };
  }
  /** R-C1 bis (116) : le seuil est LU dans la ligne (jamais écrit ici) ; sans 116, ou sans prise en compte non périmée par un geste, `seuil` est absent : rien de plus. */
  const avecSeuil = (r) => r.seuil !== undefined && r.seuil !== null;
  /** Prise en compte EN VIGUEUR avec 116 : combien de nouveaux cas lus depuis, et à combien l'alerte se rallume. */
  function nouveauxCas(r) {
    if (!avecSeuil(r) || r.rallumee === true) return {};   // une ligne qui se contredit (base à moitié en 116) : on ne dit rien de plus que 107
    const n = Number(r.nb_cas_depuis ?? 0);
    const seuil = Number(r.seuil);
    const texte = n === 0 ? `Aucun nouveau cas lu depuis. L'alerte se rallume à ${seuil} nouveaux cas.`
      : n === 1 ? `1 nouveau cas lu depuis : l'alerte se rallume à ${seuil}.` : `${n} nouveaux cas lus depuis : l'alerte se rallume à ${seuil}.`;
    return { nouveaux_cas: n, seuil, texte_nouveaux_cas: texte };
  }
  /** Prise en compte RALLUMÉE (116) : elle n'est plus en vigueur (`prise_en_compte_le` reste nul) ; on dit pourquoi. */
  function rallumee(r) {
    // `prise_en_compte_le` présent : la vue de suivi dit « en vigueur » (base à moitié en 116, par exemple 107 rejouée sans 116) ; elle fait foi, rien n'est dit de rallumé.
    if (!avecSeuil(r) || r.rallumee !== true || !r.rallumage_prise_en_compte_le || r.prise_en_compte_le) return {};
    const n = Number(r.nb_cas_depuis ?? 0);
    const seuil = Number(r.seuil);
    return { rallumee: { prise_en_compte_le: dateIso(r.rallumage_prise_en_compte_le), par: r.rallumage_par ?? null, description: r.rallumage_phrase ?? null, nouveaux_cas: n, seuil,
      texte: `Rallumée : ${n} nouveaux cas lus depuis la prise en compte du ${jourMoisParis(r.rallumage_prise_en_compte_le)} (seuil : ${seuil}).` } };
  }
  /**
   * Les requêtes d'état : sans 107 (les requêtes d'avant, texte pour texte), avec 107 (jointure sur la vue de suivi), avec 107 et 116 (plus la vue du rallumage).
   * L'alerte est la même avec ou sans 116 : elle lit v_erreurs_connues_suivi, que 116 redéfinit dans la base.
   */
  const sqlEtat = ({ suivi, rallumage }) => (rallumage
    ? { tous: SQL_ETAT_TOUS_RALLUMAGE, parNumero: SQL_ETAT_PAR_NUMERO_RALLUMAGE, parId: SQL_ETAT_PAR_ID_RALLUMAGE, alerte: SQL_ALERTE_SUIVI, alerteDetail: SQL_ALERTE_DETAIL_SUIVI }
    : suivi
      ? { tous: SQL_ETAT_TOUS_SUIVI, parNumero: SQL_ETAT_PAR_NUMERO_SUIVI, parId: SQL_ETAT_PAR_ID_SUIVI, alerte: SQL_ALERTE_SUIVI, alerteDetail: SQL_ALERTE_DETAIL_SUIVI }
      : { tous: SQL_ETAT_TOUS, parNumero: SQL_ETAT_PAR_NUMERO, parId: SQL_ETAT_PAR_ID, alerte: SQL_ALERTE, alerteDetail: SQL_ALERTE_DETAIL });
  /** Une seule lecture par transaction : le registre est-il installé, et les migrations 107 et 116 ? (116 ne compte que si 107 est là.) */
  async function installation(cx) {
    const r = (await cx.interroger(SQL_INSTALLE)).rows[0];
    const suivi = r?.suivi_installe === true;
    return { installe: r?.installe === true, suivi, rallumage: suivi && r?.rallumage_installe === true };
  }
  async function nomsEntites(cx, d) {
    const noms = new Map();
    if (typeof d?.noms_entites === 'string') for (const x of (await cx.interroger(d.noms_entites)).rows) noms.set(x.entite_id, x.libelle);
    return noms;
  }
  const NOMS_VIDES = new Map();

  // ------------------------------------------------------------------ lecture
  async function lire(appelant, args = {}) {
    await controler(appelant, false);
    const vue = args.vue === undefined ? 'liste' : args.vue;
    if (vue === 'alerte' && Object.keys(args).some((k) => k !== 'vue')) throw refus(400, 'demande_invalide');   // la vue légère de la pastille : aucune autre clé
    const statut = args.statut === undefined ? 'toutes' : args.statut;
    const limite = args.limite === undefined ? LIMITE_LISTE : args.limite;
    if (!['liste', 'fiche', 'alerte'].includes(vue) || (statut !== 'toutes' && !LISTE_STATUTS.includes(statut)) || !(Number.isInteger(limite) && limite >= 1 && limite <= LIMITE_LISTE)
      || !(args.numero === undefined || numeroValide(args.numero)) || !(args.type_lecture === undefined || typeof args.type_lecture === 'string')
      || !(args.champ === undefined || typeof args.champ === 'string')) throw refus(400, 'demande_invalide');
    if (vue === 'liste' && args.numero !== undefined) throw refus(400, 'demande_invalide');                          // jamais un argument ignoré en silence
    if (vue === 'fiche' && (args.numero === undefined || args.statut !== undefined || args.type_lecture !== undefined || args.champ !== undefined || args.limite !== undefined)) throw refus(400, 'demande_invalide');
    if (args.type_lecture !== undefined) declaration(args.type_lecture, declarations);
    if (args.type_lecture !== undefined && args.champ !== undefined && !declarations[args.type_lecture].champs.includes(args.champ)) throw refus(400, 'demande_invalide');
    const utilisateur = qui(appelant);
    const config = await configuration();
    const base = { vue };
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, true, async (cx) => {
        const inst = await installation(cx);
        if (!inst.installe) return { ...base, installe: false, message: MESSAGES.non_installe };
        const q = sqlEtat(inst);
        if (vue === 'alerte') {
          const rows = (await cx.interroger(q.alerteDetail)).rows;
          return { ...base, installe: true, alerte: { ...alerteDe(rows.map((x) => x.numero)),
            erreurs: rows.map((x) => ({ numero: x.numero, libelle: x.libelle, mis_en_ligne_le: x.mis_en_ligne_le ?? null, nb_cas_apres_correctif: Number(x.nb_cas_apres_correctif ?? 0) })) } };
        }
        if (vue === 'liste') {
          const toutes = (await cx.interroger(q.tous)).rows;
          // MÊME condition que SQL_ALERTE_SUIVI : une revenue SANS prise en compte en vigueur (sans 107, `prise_en_compte_le` est absent : toutes les revenues).
          const alerte = alerteDe(toutes.filter((r) => r.statut === 'reapparue' && !r.prise_en_compte_le).map((r) => r.numero));
          const gardees = toutes.filter((r) => (statut === 'toutes' || r.statut === statut) && (args.type_lecture === undefined || r.type_lecture === args.type_lecture) && (args.champ === undefined || r.champ === args.champ))
            .sort((a, b) => (b.statut === 'reapparue') - (a.statut === 'reapparue') || b.numero - a.numero);
          const coupees = gardees.slice(0, limite);
          const nomsParType = new Map();
          for (const t of new Set(coupees.map((r) => r.type_lecture))) nomsParType.set(t, Object.hasOwn(declarations, t) ? await nomsEntites(cx, declarations[t]) : NOMS_VIDES);
          return {
            ...base, installe: true, alerte, statut, erreurs: coupees.map((r) => resume(r, nomsParType.get(r.type_lecture) ?? NOMS_VIDES, declarations[r.type_lecture])),
            tronquee: gardees.length > limite, ...(gardees.length ? {} : { message: MESSAGES.aucune_erreur }),
          };
        }
        const r = (await cx.interroger(q.parNumero, [args.numero])).rows[0];
        if (!r) throw refus(404, 'erreur_introuvable');
        const d = Object.hasOwn(declarations, r.type_lecture) ? declarations[r.type_lecture] : null;
        const noms = await nomsEntites(cx, d);
        const gestes = (await cx.interroger(SQL_GESTES, [r.erreur_id])).rows;
        const cas = (await cx.interroger(SQL_CAS, [r.erreur_id])).rows;
        const alerte = alerteDe((await cx.interroger(q.alerte)).rows.map((x) => x.numero));
        const cycles = construireCycles({ detectee_le: r.detectee_le, gestes, cas });
        return {
          ...base, installe: true, alerte, erreur: resume(r, noms, d), cycles,
          gestes: gestes.map((g) => ({ geste: g.geste, cycle: g.cycle, par: g.par ?? null, quand: dateIso(g.quand), voie: g.voie ?? null, correctif_type: g.correctif_type ?? null, correctif_ref: g.correctif_ref ?? null,
            mis_en_ligne_le: g.mis_en_ligne_le ?? null, description: g.description ?? null })),
          ecarts: cas.map((c) => ({
            ecart_id: c.ecart_id, source_ecart: c.source_ecart, objet_id: c.ecart_present ? c.objet_id : null, champ: c.champ ?? null,
            lu_jour: c.ecart_present ? (c.lu_jour ?? manquant('date_de_lecture_inconnue')) : manquant('ecart_introuvable'),
            cause: c.cause ?? null, en_vigueur: c.en_vigueur === true, compte_dans_taux: c.compte_dans_taux === true, raison_non_comptee: c.raison_non_comptee ?? null, est_retour: c.est_retour === true,
          })),
          ecarts_tronques: Number(r.nb_cas ?? 0) > LIMITE_CAS,
          ...(cas.length ? {} : { message: MESSAGES.aucun_ecart }),
        };
      });
    } catch (e) {
      if (nonInstalle(e)) return { ...base, installe: false, message: MESSAGES.non_installe };
      throw enRefus(e);
    }
  }

  // ------------------------------------------------------------------ écritures
  /**
   * Le squelette commun des écritures sur UNE erreur : UNE transaction ; l'id par numéro ; le verrou de l'erreur (même clé que la base) AVANT de lire l'état ; le geste ; le rattrapage de la trace ;
   * l'état relu. `geste(cx, ctx)` rend { resultat? } et peut renvoyer `{ inchange: true }` (rien d'écrit). `avecAlerte` : joint l'alerte à la réponse.
   */
  async function surErreur(appelant, args, geste, { avecAlerte = false, exigeSuivi = false } = {}) {
    const utilisateur = await controler(appelant, true);
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        const inst = await installation(cx);
        if (!inst.installe) throw refus(503, 'non_installe');
        if (exigeSuivi && !inst.suivi) throw refus(503, 'non_installe', MESSAGES.prise_en_compte_non_installee);   // AVANT toute lecture et toute écriture
        const q = sqlEtat(inst);
        const id = (await cx.interroger(SQL_ID_PAR_NUMERO, [args.numero])).rows[0]?.erreur_id;
        if (!id) throw refus(404, 'erreur_introuvable');
        await cx.interroger(SQL_VERROU, [`erreurs_connues|${config.espace}|${id.toLowerCase()}`]);
        const avant = (await cx.interroger(q.parId, [id])).rows[0];
        const sortie = (await geste(cx, { id, avant, config, q })) ?? {};
        if (!sortie.inchange) await cx.interroger(SQL_CONSTATER, [id]);   // rattrape la trace d'une réapparition (facture de test démarquée, écart repassé de « Autre »…)
        const apres = (await cx.interroger(q.parId, [id])).rows[0];
        const d = Object.hasOwn(declarations, apres.type_lecture) ? declarations[apres.type_lecture] : null;
        const noms = await nomsEntites(cx, d);
        const alerte = avecAlerte ? alerteDe((await cx.interroger(q.alerte)).rows.map((x) => x.numero)) : null;
        const { inchange, ...reste } = sortie;
        return {
          numero: apres.numero, ...reste, ...(inchange ? { inchange: true } : {}), erreur: resume(apres, noms, d), statut: statutDe(apres.statut),
          reapparition_constatee: Number(apres.nb_recidives ?? 0) > Number(avant?.nb_recidives ?? 0), ...(alerte ? { alerte } : {}),
        };
      });
    } catch (e) { throw enRefus(e); }
  }

  /** Les champs communs d'un texte optionnel (description) : 1 à 300 caractères, sans espace de bord ni caractère de contrôle. */
  const descriptionOk = (v, obligatoire = false) => (v === undefined || v === null ? !obligatoire : texteValide(v, 300));

  async function creer(appelant, args = {}) {
    const utilisateur = await controler(appelant, true);
    const d = declaration(args.type_lecture, declarations);
    if (typeof args.champ !== 'string' || !d.champs.includes(args.champ) || !texteValide(args.libelle, 200)
      || !(args.entite_id === undefined || args.entite_id === null || texteValide(args.entite_id, 80))
      || !(args.detectee_le === undefined || args.detectee_le === null || jourValide(args.detectee_le))) throw refus(400, 'demande_invalide');
    if (args.detectee_le && (args.detectee_le > jourDeParis(maintenant()) || args.detectee_le < '2020-01-01')) throw refus(400, 'demande_invalide');
    const config = await configuration();
    try {
      return await acces.dansTransaction(config, { voie: appelant.voie, utilisateur }, false, async (cx) => {
        if (!(await cx.interroger(SQL_INSTALLE)).rows[0]?.installe) throw refus(503, 'non_installe');
        const r = (await cx.interroger(SQL_AJOUT_ERREUR, [args.type_lecture, args.champ, args.libelle, args.entite_id ?? null, args.detectee_le ?? null])).rows[0];
        return { numero: r.numero, erreur_id: r.erreur_id, statut: STATUTS.ouverte };
      });
    } catch (e) { throw enRefus(e); }
  }

  async function rattacher(appelant, args = {}) {
    await controler(appelant, true);
    const retirer = args.retirer === undefined ? false : args.retirer;
    if (!numeroValide(args.numero) || !SOURCES.includes(args.source_ecart) || typeof args.ecart_id !== 'string' || !UUID.test(args.ecart_id) || typeof retirer !== 'boolean') throw refus(400, 'demande_invalide');
    const ecart = args.ecart_id.toLowerCase();
    return surErreur(appelant, args, async (cx, { id, config }) => {
      // Le verrou de l'ÉCART vient APRÈS celui de l'erreur (toujours cet ordre) ; la base le reprend ensuite (verrou ré-entrant).
      await cx.interroger(SQL_VERROU, [`erreurs_connues_ecart|${config.espace}|${args.source_ecart}|${ecart}`]);
      const courant = (await cx.interroger(SQL_RATTACHEMENT_COURANT, [args.source_ecart, ecart])).rows[0];
      const ici = Boolean(courant) && courant.retire !== true && String(courant.erreur_id).toLowerCase() === id.toLowerCase();
      const ref = { source_ecart: args.source_ecart, ecart_id: ecart };
      if (retirer) {
        if (!ici) throw refus(409, 'rattachement_rien_a_retirer');
        await cx.interroger(SQL_AJOUT_RATTACHEMENT, [id, args.source_ecart, ecart, true]);
        return { ...ref, retire: true };
      }
      if (ici) return { ...ref, rattache: true, inchange: true };
      await cx.interroger(SQL_AJOUT_RATTACHEMENT, [id, args.source_ecart, ecart, false]);
      return { ...ref, rattache: true };
    }, { avecAlerte: true });
  }

  async function noterCorrectif(appelant, args = {}) {
    await controler(appelant, true);
    if (!numeroValide(args.numero) || !TYPES_CORRECTIF.includes(args.correctif_type) || !(args.correctif_ref === undefined || args.correctif_ref === null || texteValide(args.correctif_ref, 80))
      || !descriptionOk(args.description, true) || !(args.mis_en_ligne_le === undefined || args.mis_en_ligne_le === null || jourValide(args.mis_en_ligne_le))) throw refus(400, 'demande_invalide');
    const jour = args.mis_en_ligne_le ?? null;
    if (jour && (jour > jourDeParis(maintenant()) || jour < '2020-01-01')) throw refus(400, 'demande_invalide');
    return surErreur(appelant, args, async (cx, { id, avant, q }) => {
      if (avant?.statut === 'classee_sans_suite') throw refus(409, 'erreur_classee');
      await cx.interroger(SQL_CONSTATER, [id]);                                // d'abord la trace de ce qui est déjà arrivé : la réapparition appartient à l'ancien correctif
      const courant = (await cx.interroger(q.parId, [id])).rows[0];
      if (jour) {
        const precedente = (await cx.interroger(SQL_DATE_PRECEDENTE, [id, courant.cycle_courant])).rows[0]?.precedente ?? null;
        if (precedente && jour < precedente) throw refus(409, 'erreur_date_anterieure');
        // La limite fermée (aligné sur la base) : refusé seulement si un écart qui compte a été lu à un jour STRICTEMENT postérieur : il redeviendrait aussitôt un retour (fausse récidive).
        if (precedente && (await cx.interroger(SQL_CAS_APRES, [id, jour])).rows.length) throw refus(409, 'erreur_date_deja_dementie');
      }
      await cx.interroger(SQL_AJOUT_GESTE, [id, 'correctif_note', args.correctif_type, args.correctif_ref ?? null, args.description, jour]);
      return jour && jour < avant.detectee_le ? { avertissement: MESSAGES.avertissement_date_avant_detection } : {};
    }, { avecAlerte: true });
  }

  async function classerSansSuite(appelant, args = {}) {
    await controler(appelant, true);
    if (!numeroValide(args.numero) || !descriptionOk(args.description)) throw refus(400, 'demande_invalide');
    return surErreur(appelant, args, async (cx, { id, avant }) => {
      if (avant?.statut === 'classee_sans_suite') return { inchange: true };
      await cx.interroger(SQL_CONSTATER, [id]);   // d'abord la trace d'une réapparition en retard : après le geste, le statut n'est plus « réapparue » et elle serait perdue
      await cx.interroger(SQL_AJOUT_GESTE, [id, 'classee_sans_suite', null, null, args.description ?? null, null]);
      return {};
    });
  }

  async function rouvrir(appelant, args = {}) {
    await controler(appelant, true);
    if (!numeroValide(args.numero) || !descriptionOk(args.description)) throw refus(400, 'demande_invalide');
    return surErreur(appelant, args, async (cx, { id, avant }) => {
      if (avant?.statut !== 'classee_sans_suite' && !avant?.correctif_ordre) throw refus(409, 'erreur_rien_a_rouvrir');
      await cx.interroger(SQL_CONSTATER, [id]);   // idem : la trace avant que le correctif ne soit retiré
      await cx.interroger(SQL_AJOUT_GESTE, [id, 'rouverte', null, null, args.description ?? null, null]);
      return {};
    });
  }

  /**
   * `erreurs_prendre_en_compte` (R-C1) : « on le sait, pas de correctif pour l'instant ». Refusé sur une erreur ignorée (classée) ou corrigée ; déjà en vigueur : `inchange` (lu AVANT d'écrire).
   * La trace d'un retour en retard est rattrapée AVANT le geste (même ordre que les autres gestes) ; l'alerte n'en dépend pas (définition « en vigueur » de la migration 107, et de 116 :
   * une prise en compte rallumée par 5 nouveaux cas n'est plus en vigueur, `prise_en_compte_le` est nul et le geste s'écrit de nouveau).
   */
  async function prendreEnCompte(appelant, args = {}) {
    await controler(appelant, true);
    if (!numeroValide(args.numero) || !descriptionOk(args.description)) throw refus(400, 'demande_invalide');
    return surErreur(appelant, args, async (cx, { id, avant }) => {
      if (avant?.statut === 'classee_sans_suite') throw refus(409, 'erreur_classee');
      if (avant?.statut === 'corrigee') throw refus(409, 'erreur_rien_a_prendre_en_compte');
      if (avant?.prise_en_compte_le) return { inchange: true };
      await cx.interroger(SQL_CONSTATER, [id]);
      await cx.interroger(SQL_AJOUT_GESTE, [id, 'pris_en_compte', null, null, args.description ?? null, null]);
      return {};
    }, { avecAlerte: true, exigeSuivi: true });
  }

  const CLES = Object.freeze({
    [ACTION_LIRE]: Object.freeze(['action', 'vue', 'numero', 'statut', 'type_lecture', 'champ', 'limite']),
    [ACTION_CREER]: Object.freeze(['action', 'type_lecture', 'champ', 'libelle', 'entite_id', 'detectee_le']),
    [ACTION_RATTACHER]: Object.freeze(['action', 'numero', 'source_ecart', 'ecart_id', 'retirer']),
    [ACTION_NOTER_CORRECTIF]: Object.freeze(['action', 'numero', 'correctif_type', 'correctif_ref', 'description', 'mis_en_ligne_le']),
    [ACTION_CLASSER]: Object.freeze(['action', 'numero', 'description']),
    [ACTION_ROUVRIR]: Object.freeze(['action', 'numero', 'description']),
    [ACTION_PRENDRE_EN_COMPTE]: Object.freeze(['action', 'numero', 'description']),
  });
  const METHODE = Object.freeze({ [ACTION_LIRE]: lire, [ACTION_CREER]: creer, [ACTION_RATTACHER]: rattacher, [ACTION_NOTER_CORRECTIF]: noterCorrectif, [ACTION_CLASSER]: classerSansSuite, [ACTION_ROUVRIR]: rouvrir,
    [ACTION_PRENDRE_EN_COMPTE]: prendreEnCompte });

  /**
   * Route /action de la porte : { action, … }. ORDRE : (1) voie connue, jamais n8n, (2) identité Jérôme, (3) demande simple et clés connues, (4) profil d'un assistant pour une écriture,
   * (5) essai à blanc et caractère nul, (6) configuration et base. Le journal ne garde aucune donnée.
   */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const noter = (statut, code) => journal({ action: ACTIONS_ERREURS.includes(d.action) ? d.action : 'erreurs', statut, ...(code ? { code } : {}), dureeMs: maintenant() - debut });
    try {
      await controlerIdentite(appelant);
      if (!objetSimple(demande) || !ACTIONS_ERREURS.includes(d.action) || Object.keys(d).some((k) => !CLES[d.action].includes(k))) throw refus(400, 'demande_invalide');
      if (Object.values(d).some(aCaractereNul)) throw refus(400, 'demande_invalide');
      const { action, ...args } = d;
      const r = await METHODE[action](appelant, args);
      noter('ok');
      return { ok: true, ...r };
    } catch (e) {
      const erreur = e instanceof ErreurPorte ? e : enRefus(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  return { actions: ACTIONS_ERREURS, prefixe: PREFIXE_ERREURS, ecranSeulement: true, executer, lire, creer, rattacher, noterCorrectif, classerSansSuite, rouvrir, prendreEnCompte };
}
