// Relevé horaire de la Console (28/11/2026, phase 2, PR 2) : copie, dans la base du CRM de Jérôme, de la version tamponnée de chaque bâtiment.
// Appelé UNIQUEMENT par la fonction planifiée `consoleReleve` (functions/src/index.js), jamais au chargement du module.
// Bâtiments relevés : le CRM (« os »), l'immeuble (« immeuble ») et chaque maison du registre qui a un projet à lire (`lecture_projet`).
// Pour chacun : lecture de reglages_maison/version DANS le bâtiment (lecture seule, 10 s au plus, toutes en même temps), puis écriture
// dans la base du CRM SEULEMENT : reglages_maison/registre_console/releves/{cle} { version, structure_code, structure_base, version_depuis, modules, dernier_contact_ok, dernier_essai, motif }
// et, si la version, la structure ou une version de module a changé depuis le relevé précédent (ou au premier relevé), une ligne dans .../releves/{cle}/historique
// { version, de_version, structure_code, de_structure, modules, de_modules, le }. `modules` (versions des modules, 28/11/2026) est REMPLACÉ en entier, jamais fusionné. Jamais de suppression. Exception écrite à « lecture seule d'abord » (docs/console.md) : n'écrit que dans la base de Jérôme.
// Un bâtiment illisible (droit absent, hors ligne, délai dépassé) : seulement dernier_essai et motif « injoignable » ; dernier_contact_ok ne bouge pas ; aucune erreur.
// Déployé aussi dans les maisons (même dossier functions/) : sans immeuble relié (dbApp() rend null), la fonction sort SANS RIEN ÉCRIRE.
// Journal : une ligne, des nombres seulement ; jamais une clé de maison, un nom, un projet ni le message d'une erreur (il peut contenir un identifiant de projet).
// Alerte (A61, 29/11/2026) : au CHANGEMENT seulement, `alerter` reçoit { transition: 'injoignable' | 'joignable', sorte } (console/alerte-releve.js : une ligne de journal
// sur laquelle une alerte de Cloud Monitoring envoie l'e-mail à Jérôme). État gardé dans le relevé lui-même : `alerte_injoignable` (vrai quand l'alerte « injoignable » est partie).
//  - joignable -> injoignable (le relevé précédent avait un contact réussi et un autre motif que « injoignable ») : une alerte, `alerte_injoignable` = vrai ;
//  - injoignable deux heures de suite : rien (le motif était déjà « injoignable ») ; un bâtiment jamais joint (droit pas encore donné) : rien ;
//  - retour (contact réussi, avec ou sans tampon) alors que `alerte_injoignable` est vrai : une alerte, `alerte_injoignable` = faux.
// A68 (29/11/2026) : à la fin de chaque relevé qui a parcouru les bâtiments (registre lu), une ligne « console releve termine » (champ fixe releve: 'termine', sans clé ni nombre) ; une alerte d'absence
// de Cloud Monitoring écrit à Jérôme quand il n'y en a plus depuis 3 heures. Pas de ligne « termine » sans immeuble relié (une maison) ni après une panne générale.
// L'alerte ne fait jamais échouer le relevé : une panne (ou plus de `delaiMs`) donne une ligne de journal « alerte_echec » et le relevé continue (pas de nouvel essai à l'heure suivante).
import { COLLECTION_VERSION, DOCUMENT_VERSION, modulesValides, memesModules } from '../coeur/tampon-version.js';
import { COLLECTION_REGISTRE, DOCUMENT_REGISTRE, SOUS_COLLECTION_RELEVES, SOUS_COLLECTION_HISTORIQUE_RELEVES, validerRegistre, lireRegistreBrut } from './registre.js';
import { sorteDe } from './alerte-releve.js';

export const DELAI_LECTURE_MS = 10_000;
export const MOTIFS_RELEVE = Object.freeze({ injoignable: 'injoignable', sans_tampon: 'sans_tampon' });

const texte40 = (v) => (typeof v === 'string' && v.length >= 1 && v.length <= 40 ? v : null);
const entier = (v) => (Number.isInteger(v) ? v : null);
/** Un horodatage Firestore (objet avec toDate) est recopié tel quel ; tout le reste devient null. */
const horodatageOuNull = (v) => (v && typeof v.toDate === 'function' ? v : null);

/** Une ligne de journal : statut et nombres, jamais de nom. */
export function ligneDeJournalReleve({ statut, batiments, injoignables, nom }) {
  return JSON.stringify({
    severity: statut === 'erreur' || statut === 'alerte_echec' ? 'WARNING' : 'INFO', message: `console releve ${statut}`,
    ...(Number.isInteger(batiments) ? { batiments } : {}), ...(Number.isInteger(injoignables) ? { injoignables } : {}), ...(nom ? { nom } : {}),
    // A68 (relecture Fable) : un champ fixe en plus du message, pour que Google range la ligne en jsonPayload (une ligne au seul `message` peut finir en textPayload).
    ...(statut === 'termine' ? { releve: 'termine' } : {}),
  });
}

/**
 * Lit reglages_maison/version d'un bâtiment, `delaiMs` au plus. `ouvrir` : () => base (peut lever).
 * Rend { ok: true, fiche: données | null } ou { ok: false } (illisible ou trop lent) ; ne lève jamais.
 */
export async function lireFicheVersion(ouvrir, delaiMs = DELAI_LECTURE_MS) {
  let minuterie;
  try {
    const lecture = (async () => {
      const db = await ouvrir();
      if (!db) throw new Error('base absente');
      const f = await db.collection(COLLECTION_VERSION).doc(DOCUMENT_VERSION).get();
      return { ok: true, fiche: f.exists ? (f.data() ?? null) : null };
    })();
    const delai = new Promise((resoudre) => { minuterie = setTimeout(() => resoudre({ ok: false }), delaiMs); });
    return await Promise.race([lecture.catch(() => ({ ok: false })), delai]);
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(minuterie);
  }
}

/** Référence du relevé d'un bâtiment dans la base du CRM. */
export const refReleve = (dbOs, cle) => dbOs.collection(COLLECTION_REGISTRE).doc(DOCUMENT_REGISTRE).collection(SOUS_COLLECTION_RELEVES).doc(cle);

/**
 * Écrit le relevé d'UN bâtiment dans la base du CRM (transaction). `lecture` : résultat de lireFicheVersion.
 * Rend { resultat, transition } : resultat = 'injoignable', 'sans_tampon', 'change' (fiche et historique) ou 'vu' (fiche seulement) ;
 * transition = 'injoignable' (vient de le devenir), 'joignable' (revient après une alerte « injoignable ») ou null.
 */
export async function ecrireReleveEtTransition({ dbOs, cle, lecture, horodatage }) {
  const ref = refReleve(dbOs, cle);
  return dbOs.runTransaction(async (tx) => {
    const instantane = await tx.get(ref);
    const avant = instantane.exists ? (instantane.data() ?? {}) : null;
    if (!lecture?.ok) {
      // Joignable au relevé précédent : un contact réussi déjà noté et un motif autre que « injoignable ». Jamais joint, ou déjà injoignable : pas d'alerte.
      const devient = Boolean(avant) && avant.motif !== MOTIFS_RELEVE.injoignable && avant.dernier_contact_ok != null;
      tx.set(ref, { dernier_essai: horodatage(), motif: MOTIFS_RELEVE.injoignable, ...(devient ? { alerte_injoignable: true } : {}) }, { merge: true });
      return { resultat: 'injoignable', transition: devient ? 'injoignable' : null };
    }
    // Contact réussi : si l'alerte « injoignable » était partie, celle du retour part et l'état est remis à faux.
    const retour = avant?.alerte_injoignable === true;
    const etatRetour = retour ? { alerte_injoignable: false } : {};
    const transition = retour ? 'joignable' : null;
    const f = lecture.fiche;
    const version = texte40(f?.version);
    if (!version) {
      tx.set(ref, { dernier_essai: horodatage(), dernier_contact_ok: horodatage(), motif: MOTIFS_RELEVE.sans_tampon, ...etatRetour }, { merge: true });
      return { resultat: 'sans_tampon', transition };
    }
    const structure_code = entier(f.structure_code);
    const estObjet = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
    // Bâtiment pas encore tamponné avec ses modules : null (jamais un objet vide qui ferait croire « aucun module »).
    const modules = estObjet(f.modules) ? modulesValides(f.modules) : null;
    const donnees = {
      version, structure_code, structure_base: entier(f.structure_base), version_depuis: horodatageOuNull(f.version_depuis), modules,
      dernier_contact_ok: horodatage(), dernier_essai: horodatage(), motif: null, ...etatRetour,
    };
    // update (relevé existant) remplace `modules` en entier ; set sans fusion pour un premier relevé (rien à garder).
    if (avant) tx.update(ref, donnees); else tx.set(ref, donnees);
    const deVersion = typeof avant?.version === 'string' ? avant.version : null;
    const deStructure = Number.isInteger(avant?.structure_code) ? avant.structure_code : null;
    const deModules = estObjet(avant?.modules) ? modulesValides(avant.modules) : null;
    const memes = modules === null ? deModules === null : memesModules(deModules, modules);
    if (deVersion === version && deStructure === structure_code && memes) return { resultat: 'vu', transition };
    tx.set(ref.collection(SOUS_COLLECTION_HISTORIQUE_RELEVES).doc(), { version, de_version: deVersion, structure_code, de_structure: deStructure, modules, de_modules: deModules, le: horodatage() });
    return { resultat: 'change', transition };
  });
}

/** Comme ecrireReleveEtTransition, mais rend seulement le résultat ('injoignable', 'sans_tampon', 'change' ou 'vu'). */
export async function ecrireReleve(args) {
  return (await ecrireReleveEtTransition(args)).resultat;
}

/** Envoie une alerte, `delaiMs` au plus ; rend true si elle est partie, false sinon (panne ou délai). Ne lève jamais. */
async function envoyerAlerte(alerter, alerte, delaiMs) {
  let minuterie;
  try {
    const envoi = Promise.resolve().then(() => alerter(alerte)).then(() => true, () => false);
    const delai = new Promise((resoudre) => { minuterie = setTimeout(() => resoudre(false), delaiMs); });
    return await Promise.race([envoi, delai]);
  } catch {
    return false;
  } finally {
    clearTimeout(minuterie);
  }
}

/**
 * Le relevé complet. `dbOs` : () => base du CRM ; `dbApp` : async () => base de l'immeuble ou null ; `ouvrirBase` : (projet) => base d'une maison (application nommée) ;
 * `projetCourant` : identifiant du projet courant (une maison ne peut pas pointer vers lui) ; `projetImmeuble` : projet de l'immeuble lié s'il est connu (idem) ;
 * `horodatage` : () => horodatage serveur ; `alerter` : async ({ transition, sorte }) => void, appelé seulement au changement d'état (une panne ne fait jamais échouer le relevé).
 * Rend { statut: 'sans_immeuble' | 'ok' | 'erreur', resultats: { [cle]: résultat } } ('erreur' aussi quand une écriture a échoué, comme le journal) ; ne lève jamais.
 */
export async function releverBatiments({ dbOs, dbApp, ouvrirBase, projetCourant = null, projetImmeuble = null, horodatage, delaiMs = DELAI_LECTURE_MS, journal = () => {}, alerter = async () => {} }) {
  const noter = (e) => { try { journal(e); } catch { /* le journal ne fait jamais échouer le relevé */ } };
  try {
    const app = await dbApp();
    if (!app) { noter({ statut: 'sans_immeuble' }); return { statut: 'sans_immeuble', resultats: {} }; }
    const os = dbOs();
    let registre = validerRegistre(null);
    // A68 (relecture Fable) : registre illisible = relevé incomplet, donc pas de ligne « termine » (l'alerte d'absence finira par écrire). Registre vide mais lisible : normal.
    let registreLu = true;
    try { registre = validerRegistre(await lireRegistreBrut(os), { projetCourant, projetImmeuble }); } catch { registreLu = false; /* registre illisible : seulement le CRM et l'immeuble */ }
    const cibles = [['os', () => os], ['immeuble', () => app],
      ...registre.batiments.filter((b) => b.lecture_projet).map((b) => [b.cle, () => ouvrirBase(b.lecture_projet)])];
    const lectures = await Promise.all(cibles.map(async ([cle, ouvrir]) => [cle, await lireFicheVersion(ouvrir, delaiMs)]));
    const resultats = {};
    for (const [cle, lecture] of lectures) {
      let ecrit;
      try { ecrit = await ecrireReleveEtTransition({ dbOs: os, cle, lecture, horodatage }); } catch { resultats[cle] = 'erreur'; continue; }
      resultats[cle] = ecrit.resultat;
      // Alerte APRÈS l'écriture réussie (l'état est gardé) ; une panne d'envoi est notée et le relevé continue avec le bâtiment suivant.
      if (ecrit.transition && !(await envoyerAlerte(alerter, { transition: ecrit.transition, sorte: sorteDe(cle) }, delaiMs))) noter({ statut: 'alerte_echec' });
    }
    const valeurs = Object.values(resultats);
    // Même statut dans le journal et dans la valeur rendue : « erreur » dès qu'une écriture a échoué (relecture Fable de la PR 771).
    const statut = valeurs.includes('erreur') ? 'erreur' : 'ok';
    noter({ statut, batiments: valeurs.length, injoignables: valeurs.filter((v) => v === 'injoignable').length });
    // A68 : « relevé terminé » (console/alerte-releve.js, MESSAGE_RELEVE_TERMINE), à chaque relevé allé au bout, même avec un bâtiment injoignable ou une écriture échouée ;
    // pas si le registre n'a pas pu être lu (les maisons n'ont pas été relevées).
    if (registreLu) noter({ statut: 'termine' });
    return { statut, resultats };
  } catch (e) {
    noter({ statut: 'erreur', nom: String(e?.name ?? 'Error').slice(0, 40) });
    return { statut: 'erreur', resultats: {} };
  }
}
