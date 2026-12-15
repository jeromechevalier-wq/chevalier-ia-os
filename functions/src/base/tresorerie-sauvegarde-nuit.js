// Module Trésorerie, T1b : la COPIE DE NUIT vers un dossier Google Drive du propriétaire (solution temporaire décidée le 15/12/2026). Chaque nuit vers 4 h 45 (fonction planifiée
// `tresorerieSauvegardeDrive` de index.js), la sauvegarde COMPLÈTE (T1a : tableau, Prévision, lignes retirées, historique, sociétés, dépenses qui reviennent, soldes) est lue sous l'identité du
// robot de lecture (migration 085, UN seul état de la base), fabriquée UNE fois, puis déposée dans 1 à 3 cases de la rotation (tresorerie-sauvegarde-rotation.js) par le seul fichier qui parle
// à Drive (tresorerie-sauvegarde-drive.js). Le résultat est noté par `tresorerie_noter_copie` (085) : l'écran, le titre du tableau et le contrôle des 36 heures le lisent déjà.
// Règles : rien n'est jamais effacé (une case ratée garde le fichier d'avant) ; un échec = UNE ligne notée + UNE ligne d'alerte au message fixe MESSAGE_ALERTE_COPIE_ECHEC ; le journal passe par
// `ligneDeJournalCopie` (liste blanche : codes et nombres, jamais un identifiant Drive, un nom de fichier, un montant, un nom ni un texte de Google). Pas d'appel à `tresorerie_prendre_remise` :
// cette borne limite un robot EXTÉRIEUR qui vient chercher le fichier, pas une fonction interne.
// Le réglage (secret `<ESPACE>_TRESORERIE_SAUVEGARDE_DRIVE`, lu à l'exécution, jamais dans le dépôt) : { dossier, fichiers: { nuit_1 … mois_12 } }. Absent : « pas branchée » (rien noté).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { lireDonneesSauvegarde, fabriquerExcelDepuis, CODES_ECHEC_COPIE, lireDerniereCopie } from './tresorerie-base.js';
import { SQL_ENTRER_COPIE, SQL_NOTER_COPIE, MESSAGE_ALERTE_COPIE_ECHEC, ROBOT, CODES_SILENCE } from './tresorerie-copie.js';
import { FORME_ID_DRIVE as FORME_ID } from './tresorerie-sauvegarde-drive.js';
import { casesDuJour, casesAttendues, nomFichier } from './tresorerie-sauvegarde-rotation.js';

export const MESSAGE_SAUVEGARDE = 'tresorerie copie de nuit drive';
/** Le délai de la fonction planifiée (index.js) : 3 cases × 3 essais × 60 s + pauses tiennent dedans ; le dépôt ne tente plus d'essai trop près de la fin. */
export const DELAI_FONCTION_SECONDES = 600;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Le nom du secret du réglage : `<ESPACE>_TRESORERIE_SAUVEGARDE_DRIVE` (espace en majuscules, sans tirets, comme `nomSecretEnvoi`). */
export const nomSecretSauvegarde = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_TRESORERIE_SAUVEGARDE_DRIVE`;

/**
 * Le réglage lu dans le secret → { dossier, fichiers } validé, ou null s'il est mal formé : identifiants `^[A-Za-z0-9_-]{10,200}$`, EXACTEMENT les 35 cases de `casesAttendues()`, jamais deux
 * cases avec le même identifiant, le dossier n'est jamais un des fichiers.
 */
export function lireReglageSauvegarde(texte) {
  let r;
  try { r = typeof texte === 'string' ? JSON.parse(texte) : texte; } catch { return null; }
  if (!objetSimple(r) || Object.keys(r).some((k) => k !== 'dossier' && k !== 'fichiers')) return null;
  if (!FORME_ID.test(typeof r.dossier === 'string' ? r.dossier : '') || !objetSimple(r.fichiers)) return null;
  const attendues = casesAttendues();
  const cles = Object.keys(r.fichiers);
  if (cles.length !== attendues.length || attendues.some((c) => !Object.hasOwn(r.fichiers, c))) return null;
  const ids = attendues.map((c) => r.fichiers[c]);
  if (ids.some((id) => typeof id !== 'string' || !FORME_ID.test(id))) return null;
  if (new Set(ids).size !== ids.length || ids.includes(r.dossier)) return null;
  return { dossier: r.dossier, fichiers: Object.freeze(Object.fromEntries(attendues.map((c) => [c, r.fichiers[c]]))) };
}

/** L'adresse du dossier, fabriquée par le serveur depuis le réglage (jamais reçue d'une requête). */
export const lienDossier = (dossier) => (FORME_ID.test(String(dossier ?? '')) ? `https://drive.google.com/drive/folders/${dossier}` : null);

/** L'état montré par l'écran et l'e-mail : { lien } (null = pas branchée ou réglage illisible). Ne lève jamais ; ne rend jamais un identifiant de fichier. */
export async function etatSauvegarde({ lireSecret, espace }) {
  try {
    const r = lireReglageSauvegarde(await lireSecret(nomSecretSauvegarde(espace)));
    return { lien: r ? lienDossier(r.dossier) : null };
  } catch {
    return { lien: null };
  }
}

/** Un secret ABSENT (Secret Manager répond NOT_FOUND) : « pas branchée ». Toute autre erreur de lecture est une panne du réglage. */
const secretAbsent = (e) => e?.code === 5 || /NOT_FOUND/.test(String(e?.message ?? ''));
/** Le droit de lire le secret manque (PERMISSION_DENIED) : Secret Manager répond ainsi aussi pour un secret qui n'existe pas encore quand le droit est donné secret par secret. Traité comme « pas branchée » (WARNING, rien noté). */
const secretInterdit = (e) => e?.code === 7 || /PERMISSION_DENIED/.test(String(e?.message ?? ''));

/**
 * Fabrique le service. Tout est injecté : lireConfiguration (lève ConfigurationAbsente), ouvrirConnexion(config), lireSecret(nom), lireModulesActifs(), obtenirJeton(), deposer(args),
 * fetch, maintenant (ms), journal(evenement). Rend `{ passage() }`, qui rend un petit bilan { motif, code?, cases? } et n'échoue jamais.
 */
export function creerServiceSauvegardeDrive({ lireConfiguration, ouvrirConnexion, lireSecret, lireModulesActifs, obtenirJeton, deposer, fetch = globalThis.fetch, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });

  async function passage() {
    const debut = maintenant();
    const limite = debut + DELAI_FONCTION_SECONDES * 1000;   // le budget de la fonction : le dépôt ne réessaie plus trop près de la fin
    const dire = (motif, severity = 'INFO', plus = {}) => {
      journal({ severity, message: `${MESSAGE_SAUVEGARDE} : ${motif}`, evenement: 'tresorerie_sauvegarde_drive', action: 'sauvegarde_drive', motif, dureeMs: maintenant() - debut, ...plus });
      return { motif, ...plus };
    };
    const alerter = (motif, code, statut = undefined) => journal({ severity: 'ERROR', message: MESSAGE_ALERTE_COPIE_ECHEC, evenement: 'tresorerie_sauvegarde_drive', action: 'sauvegarde_drive', motif, code, statut, dureeMs: maintenant() - debut });
    /** UNE ligne notée dans le journal des copies (085), sous l'identité du robot. Rend 'note', 'pas_installe' (085 absente) ou 'non_note' (panne : l'appelant alerte). */
    const noter = async (config, reussie, code) => {
      try {
        await acces.dansTransaction(config, ROBOT, false, async (cx) => { await cx.interroger(SQL_NOTER_COPIE, [reussie, code]); });
        return 'note';
      } catch (e) {
        return CODES_SILENCE.has(e?.code) ? 'pas_installe' : 'non_note';
      }
    };
    /** Un échec : noté (une ligne) PUIS UNE ligne d'alerte au message fixe (elle dit si la ligne n'a pas pu être notée). */
    const echouer = async (config, motif, code) => {
      const c = CODES_ECHEC_COPIE.includes(code) ? code : 'autre';
      const n = await noter(config, false, c);
      alerter(motif, c, n === 'note' ? undefined : n);
      return { motif: 'echec', code: c };
    };

    // a. La base, le module, le réglage.
    let config;
    try { config = await lireConfiguration(); } catch (e) { return e instanceof ConfigurationAbsente ? dire('pas_de_base') : dire('configuration_illisible', 'WARNING'); }
    let modules;
    try { modules = await lireModulesActifs(); } catch { alerter('modules_illisibles', 'autre'); return { motif: 'modules_illisibles' }; }
    if (!Array.isArray(modules) || !modules.includes('tresorerie')) return dire('module_eteint');
    let texteReglage;
    try { texteReglage = await lireSecret(nomSecretSauvegarde(config.espace)); } catch (e) {
      if (secretAbsent(e)) return dire('pas_branchee');
      if (secretInterdit(e)) return dire('reglage_illisible', 'WARNING');
      return echouer(config, 'reglage_illisible', 'autre');
    }
    const reglage = lireReglageSauvegarde(texteReglage);
    if (!reglage) return echouer(config, 'reglage', 'autre');

    // b. La lecture : UN seul état de la base (lecture seule, « repeatable read »), identité du robot de lecture (085).
    let lu;
    try {
      lu = await acces.dansTransaction(config, ROBOT, true, async (cx) => {
        try { await cx.interroger(SQL_ENTRER_COPIE); } catch (e) { if (CODES_SILENCE.has(e?.code)) e.sans085 = true; throw e; }
        return lireDonneesSauvegarde(cx);
      }, null, { repeatableRead: true });
    } catch (e) {
      // Le silence (085 pas installée) seulement si c'est l'entrée du robot qui manque ; toute autre table ou fonction absente est un échec annoncé.
      if (e instanceof ConfigurationAbsente || e?.sans085 === true) return dire('pas_installe');
      if (e instanceof ErreurPorte && e.code === 'sauvegarde_pas_installee') return echouer(config, 'pas_installee', 'autre');
      return echouer(config, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'lecture', 'autre');
    }
    // Une prévision absente (la vue ne répond pas) : jamais un fichier à moitié vide qui aurait l'air d'une copie réussie.
    if (!lu || lu.resume === null || lu.resume === undefined) return echouer(config, 'lecture', 'autre');

    // c. Les cases du jour, d'après la date donnée par la base.
    const cases = casesDuJour(lu.aujourdhui);
    if (!cases) return echouer(config, 'date', 'autre');

    // d. Le fichier, fabriqué UNE fois (au-delà de 12 Mo : refusé, jamais tronqué).
    let fichier;
    try {
      fichier = fabriquerExcelDepuis(lu, { complet: true, journalerErreur: (nom) => journal({ severity: 'WARNING', evenement: 'tresorerie_sauvegarde_drive', action: 'sauvegarde_drive', motif: 'fabrication', code: String(nom ?? 'Error').slice(0, 40) }) });
    } catch (e) {
      return echouer(config, 'fabrication', e instanceof ErreurPorte && e.code === 'trop_de_lignes' ? 'fichier_refuse' : 'autre');
    }

    // e. Le MÊME fichier dans chaque case du jour ; un échec n'arrête pas les cases suivantes.
    const codes = [];
    for (const cas of cases) {
      let r;
      try {
        r = await deposer({ jeton: obtenirJeton, idFichier: reglage.fichiers[cas], idDossier: reglage.dossier, nom: nomFichier(lu.aujourdhui, cas), octets: fichier.octets, fetch, limite, maintenant });
      } catch {
        r = { ok: false, code: 'autre' };
      }
      codes.push(r?.ok === true ? 'ok' : (CODES_ECHEC_COPIE.includes(r?.code) ? r.code : 'autre'));
    }

    // f. UNE ligne notée : réussie si toutes les cases ont réussi ; sinon le code du premier échec, et l'alerte.
    const premier = codes.find((c) => c !== 'ok');
    if (premier) {
      const r = await echouer(config, 'depot', premier);
      return { ...r, cases: cases.length, reussies: codes.filter((c) => c === 'ok').length };
    }
    const n = await noter(config, true, 'ok');
    // Les fichiers sont déposés mais la réussite n'a pas pu être notée : une alerte (sinon le contrôle des 36 heures alerterait plus tard, sans dire pourquoi).
    if (n === 'non_note') { alerter('noter_impossible', 'autre', n); return { motif: 'noter_impossible', numero: cases.length }; }
    return dire('ok', 'INFO', { numero: cases.length });
  }

  return { passage };
}
