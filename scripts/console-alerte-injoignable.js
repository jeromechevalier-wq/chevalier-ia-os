// Crée, dans le projet Google du CRM de Jérôme, les trois alertes e-mail du relevé horaire de la Console (Cloud Monitoring) :
//  - A61 (29/11/2026) : « os - console - bâtiment injoignable » et « os - console - bâtiment de nouveau joignable » (alertes sur les journaux).
//    Elles se déclenchent sur les lignes écrites par `consoleReleve` AU CHANGEMENT d'état seulement (functions/src/console/alerte-releve.js) :
//    un e-mail quand un bâtiment devient injoignable, un e-mail quand il redevient joignable, rien tant que rien ne change.
//  - A68 (29/11/2026) : « os - console - relevé absent depuis 3 h » (alerte d'absence) : un compteur du journal (métrique basée sur les journaux, API Logging v2)
//    compte les lignes « console releve termine » écrites à la fin de chaque relevé ; quand il n'y en a plus depuis 3 heures, un e-mail.
//    Le compteur se crée avant l'alerte (même --oui). Les séries de chaque révision de la fonction sont additionnées : un redéploiement ne déclenche pas l'alerte.
// À la fin (essai à blanc ou --oui), un bilan en français : canal réutilisé ou créé, compteur et chaque alerte créés / déjà présents / à créer ; adresse masquée.
//
//   node scripts/console-alerte-injoignable.js --projet <projet du CRM> --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>
//        (ou --courriel <adresse>) : essai à blanc, lit l'existant (lecture seule) et dit ce qui serait fait, SANS aucune valeur
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail : un canal e-mail actif à la même adresse est réutilisé ; puis le compteur ; puis les politiques)
//
// Même moyen et même déroulé que l'alerte des refus des maisons (scripts/maison/alerte-refus.js, dont il réutilise les fonctions) : API REST de Monitoring v3,
// jeton `gcloud auth print-access-token` (compte de Jérôme sur le Mac), prérequis vérifiés (API Monitoring et API Logging actives, jamais activées en douce).
// Jamais de suppression ni de mise à jour : une politique (ou un compteur) en place différente du modèle est signalée, à corriger à la main. Deux politiques au même nom : refus.
// Dépôt public : aucun projet, aucune adresse, aucun identifiant ici ; tout arrive par les arguments ou le fichier privé.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOTIF_PROJET } from '../functions/src/console/registre.js';
import { MESSAGES_ALERTE_RELEVE, MESSAGE_RELEVE_TERMINE } from '../functions/src/console/alerte-releve.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, serrer, nomNormalise } from './maison/alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './maison/alerte-refus.js';

export const NOM_CANAL = 'os - console - e-mail des alertes';
/** Les deux alertes sur les journaux (A61) : nom (objet de l'e-mail), texte de la ligne de journal, explication en tête de l'e-mail. */
export const ALERTES = Object.freeze([
  Object.freeze({
    transition: 'injoignable',
    nom: 'os - console - bâtiment injoignable',
    documentation: "Un bâtiment relevé par la Console (le CRM, l'immeuble ou une maison : voir « sorte ») ne répond plus au relevé horaire, alors qu'il répondait au relevé précédent. Ouvrir Console > Versions pour voir lequel. Pas d'autre e-mail tant qu'il reste injoignable ; un e-mail partira quand il répondra de nouveau.",
  }),
  Object.freeze({
    transition: 'joignable',
    nom: 'os - console - bâtiment de nouveau joignable',
    documentation: 'Un bâtiment signalé injoignable par la Console (voir « sorte ») répond de nouveau au relevé horaire. Rien à faire.',
  }),
]);

/** A68 : l'alerte d'absence (aucun relevé terminé depuis 3 heures), à part des deux alertes sur les journaux. */
export const ALERTE_ABSENCE = Object.freeze({
  transition: 'absent',
  nom: 'os - console - relevé absent depuis 3 h',
  documentation: "Le relevé horaire de la Console (fonction `consoleReleve` du projet du CRM) n'est allé au bout aucune fois depuis 3 heures : fonction en panne, plus planifiée, ou panne générale du relevé. Regarder les journaux de `consoleReleve` à l'heure de l'e-mail. Les alertes « bâtiment injoignable » ne partent pas tant que le relevé ne tourne pas.",
});
/** Les trois alertes que le script crée, dans l'ordre. */
export const TOUTES_LES_ALERTES = Object.freeze([...ALERTES, ALERTE_ABSENCE]);

export const LOGGING = 'https://logging.googleapis.com/v2';
/** Nom du compteur du journal (métrique basée sur les journaux) ; son type dans Monitoring : logging.googleapis.com/user/<nom>. */
export const NOM_METRIQUE = 'os_console_releve_termine';
export const TYPE_METRIQUE = `logging.googleapis.com/user/${NOM_METRIQUE}`;
/** 3 heures sans ligne « relevé terminé » : le relevé tourne au quart de chaque heure, donc deux relevés manqués de suite au moins. */
export const DUREE_ABSENCE = '10800s';
/** Filtre du compteur : la ligne exacte écrite à la fin de chaque relevé (functions/src/console/releve.js), rangée en jsonPayload ou, par prudence, en textPayload. */
export const filtreMetrique = () => `(jsonPayload.message="${MESSAGE_RELEVE_TERMINE}" OR textPayload="${MESSAGE_RELEVE_TERMINE}")`;
/** Corps du compteur attendu (API Logging v2 ; compteur par défaut : DELTA, INT64). */
export const metriqueAttendue = () => ({
  name: NOM_METRIQUE,
  description: "Console : relevés horaires allés au bout (A68). Lu par l'alerte « os - console - relevé absent depuis 3 h ».",
  filter: filtreMetrique(),
});
/** Filtre de la condition d'absence (Monitoring) : le type du compteur et la ressource des fonctions de 2e génération (Cloud Run). */
export const filtreAbsence = () => `metric.type="${TYPE_METRIQUE}" AND resource.type="cloud_run_revision"`;
/** Ancien filtre d'absence (sans ressource), encore accepté comme identique. */
const FILTRE_ABSENCE_SANS_RESSOURCE = `metric.type="${TYPE_METRIQUE}"`;

/** Filtre des journaux d'une alerte : la ligne exacte écrite par consoleReleve au changement d'état. */
export const filtreAlerte = (transition) => `jsonPayload.message="${MESSAGES_ALERTE_RELEVE[transition]}"`;

/** Filtre de la condition d'une politique attendue. */
const filtreAttendu = (alerte) => (alerte.transition === ALERTE_ABSENCE.transition ? filtreAbsence() : filtreAlerte(alerte.transition));

/** Corps du canal e-mail attendu. */
export const canalAttendu = (adresse) => ({ type: 'email', displayName: NOM_CANAL, labels: { email_address: adresse }, enabled: true });

/** Corps complet d'une politique attendue. `canal` : nom complet du canal (projects/…/notificationChannels/…). */
export function politiqueAttendue(alerte, canal) {
  if (alerte.transition === ALERTE_ABSENCE.transition) {
    return {
      displayName: alerte.nom,
      documentation: { content: alerte.documentation, mimeType: 'text/markdown' },
      // Toutes les séries (une par révision de la fonction) additionnées en une seule : un redéploiement ne fait pas croire à une absence.
      conditions: [{
        displayName: alerte.nom,
        conditionAbsent: {
          filter: filtreAbsence(), duration: DUREE_ABSENCE, trigger: { count: 1 },
          aggregations: [{ alignmentPeriod: '3600s', perSeriesAligner: 'ALIGN_SUM', crossSeriesReducer: 'REDUCE_SUM' }],
        },
      }],
      // Pas de limite d'envoi ici (Monitoring ne l'accepte que sur les alertes de journaux) ; pas de fermeture automatique : le défaut de Google (7 jours) est gardé.
      alertStrategy: {},
      combiner: 'OR',
      enabled: true,
      notificationChannels: canal ? [canal] : [],
    };
  }
  return {
    displayName: alerte.nom,
    documentation: { content: alerte.documentation, mimeType: 'text/markdown' },
    conditions: [{ displayName: alerte.nom, conditionMatchedLog: { filter: filtreAlerte(alerte.transition), labelExtractors: { sorte: 'EXTRACT(jsonPayload.sorte)' } } }],
    alertStrategy: { notificationRateLimit: { period: LIMITE_ENVOI }, autoClose: FERMETURE_AUTO },
    combiner: 'OR',
    enabled: true,
    notificationChannels: canal ? [canal] : [],
  };
}

/** Lit les arguments ; rend { projet, courriel, courrielFichier, oui } ou lance une erreur en français (sans valeur). */
export function lireArguments(args) {
  const r = { oui: false };
  const AVEC_VALEUR = { '--projet': 'projet', '--courriel': 'courriel', '--courriel-fichier': 'courrielFichier' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--oui') r.oui = true;
    else if (AVEC_VALEUR[a]) r[AVEC_VALEUR[a]] = args[++i] ?? '';
    else throw new Error('argument inconnu');
  }
  if (!MOTIF_PROJET.test(r.projet || '')) throw new Error('--projet manquant ou invalide (identifiant du projet Google du CRM)');
  if (!r.courriel && !r.courrielFichier) throw new Error('--courriel ou --courriel-fichier manquant (adresse qui reçoit les alertes)');
  if (r.courriel && r.courrielFichier) throw new Error('--courriel et --courriel-fichier : un seul des deux');
  return r;
}

/** État du compteur lu : 'a_creer' (absent), 'identique' ou 'differente' (autre filtre : à corriger à la main, jamais modifié par le script). */
export function etatMetrique(metrique) {
  if (!metrique) return 'a_creer';
  return serrer(metrique.filter) === serrer(filtreMetrique()) ? 'identique' : 'differente';
}

/**
 * Ce qu'il faut faire, calculé sans rien écrire. Rend { canal: { etat, existant? }, metrique: { etat }, politiques: [{ alerte, etat: 'a_creer' | 'identique' | 'differente' }] },
 * ou lance une erreur sans valeur (doublon, canal désactivé, même filtre sous un autre nom). `metrique` : le compteur lu, ou null s'il n'existe pas.
 */
export function planifier({ adresse, canaux, politiques, metrique = null }) {
  const memeAdresse = (c) => c?.type === 'email' && typeof c?.labels?.email_address === 'string' && c.labels.email_address.toLowerCase() === adresse.toLowerCase();
  const candidats = canaux.filter(memeAdresse);
  const actif = candidats.find((c) => c.enabled !== false) ?? null;
  if (!actif && candidats.length) {
    throw new Error("un canal e-mail à cette adresse existe mais il est désactivé : rien n'a été écrit. Le réactiver à la main dans la console (ou le dire à Jérôme), puis relancer.");
  }
  const plan = { canal: actif ? { etat: 'en_place', existant: actif } : { etat: 'a_creer' }, metrique: { etat: etatMetrique(metrique) }, politiques: [] };
  for (const alerte of TOUTES_LES_ALERTES) {
    const memeNom = politiques.filter((p) => nomNormalise(p?.displayName) === nomNormalise(alerte.nom));
    if (memeNom.length > 1) throw new Error(`deux politiques au même nom (${alerte.transition}) : rien n'a été écrit. En garder une seule à la main dans la console, puis relancer.`);
    const filtreDe = (p) => (Array.isArray(p?.conditions) ? p.conditions.map((c) => serrer(c?.conditionMatchedLog?.filter ?? c?.conditionAbsent?.filter)) : []);
    const existante = memeNom[0] ?? null;
    if (!existante) {
      if (politiques.some((p) => filtreDe(p).includes(serrer(filtreAttendu(alerte))))) {
        throw new Error(`une alerte avec le même filtre (${alerte.transition}) existe sous un autre nom : rien n'a été écrit. La renommer à la main dans la console, puis relancer.`);
      }
      plan.politiques.push({ alerte, etat: 'a_creer' });
      continue;
    }
    const filtresAcceptes = [serrer(filtreAttendu(alerte)), ...(alerte.transition === ALERTE_ABSENCE.transition ? [serrer(FILTRE_ABSENCE_SANS_RESSOURCE)] : [])];
    const bonFiltre = existante.enabled === true && filtreDe(existante).length === 1 && filtresAcceptes.includes(filtreDe(existante)[0]);
    const canauxDe = Array.isArray(existante.notificationChannels) ? existante.notificationChannels : [];
    // « identique » seulement si l'alerte écrit au canal actif de l'adresse lue ; sinon « autre canal » (aucun canal actif à l'adresse, ou pas branchée dessus).
    const surLeBonCanal = Boolean(actif?.name) && canauxDe.includes(actif.name);
    plan.politiques.push({ alerte, etat: !bonFiltre ? 'differente' : surLeBonCanal ? 'identique' : 'autre_canal' });
  }
  return plan;
}

/** Vrai s'il reste quelque chose à créer (compteur ou alerte ; le canal ne se crée qu'avec une alerte). */
export const aEcrire = (plan) => plan.metrique.etat === 'a_creer' || plan.politiques.some((p) => p.etat === 'a_creer');

/** L'adresse masquée pour l'affichage : première lettre avant et après « @ », le reste en étoiles (jamais l'adresse en clair). */
export function masquerAdresse(adresse) {
  const [local = '', domaine = ''] = String(adresse ?? '').split('@');
  return `${local.slice(0, 1) || '?'}***@${domaine.slice(0, 1) || '?'}***`;
}

export const RAPPEL_DEPLOIEMENT = "Rappel : aucun e-mail ne part avant le déploiement de la fonction `consoleReleve` (c'est elle qui écrit les lignes du journal que ces alertes surveillent).";

/**
 * Le bilan en français, SANS aucune valeur (adresse masquée, ni projet ni identifiant). `mode` : 'essai' (rien écrit) ou 'oui' (ce qui manquait vient d'être créé).
 * Une ligne par élément : canal e-mail, compteur du journal, puis chaque alerte avec son nom ; puis le rappel du déploiement.
 */
export function lignesBilan(plan, { mode, adresse }) {
  const oui = mode === 'oui';
  const reste = aEcrire(plan);
  const l = [oui ? 'Bilan (--oui) :' : "Bilan (essai à blanc : rien n'a été écrit) :"];
  const canalUtile = plan.canal.etat === 'en_place' || plan.politiques.some((p) => p.etat === 'a_creer');
  const etatCanal = plan.canal.etat === 'en_place' ? 'déjà présent, réutilisé' : !canalUtile ? 'aucun canal actif à cette adresse (rien à créer pour lui ici)' : oui ? 'créé' : 'à créer';
  l.push(`- canal e-mail (${masquerAdresse(adresse)}) : ${etatCanal}`);
  const etat = (e, feminin) => {
    const deja = feminin ? 'déjà présente' : 'déjà présent';
    if (e === 'a_creer') return oui ? (feminin ? 'créée' : 'créé') : 'à créer';
    if (e === 'identique') return deja;
    if (e === 'autre_canal') return `${deja}, mais pas sur le canal e-mail actif de cette adresse : à corriger à la main dans la console`;
    return `${deja}, ${feminin ? 'différente' : 'différent'} du modèle (désactivée, autre filtre ou sans canal) : à corriger à la main dans la console`;
  };
  l.push(`- compteur du journal « relevé terminé » : ${etat(plan.metrique.etat, false)}`);
  for (const p of plan.politiques) l.push(`- alerte « ${p.alerte.nom} » : ${etat(p.etat, true)}`);
  const aCorriger = plan.metrique.etat === 'differente' || plan.politiques.some((p) => p.etat === 'differente' || p.etat === 'autre_canal');
  if (plan.politiques.some((p) => p.etat === 'autre_canal')) l.push('Alertes en place sur un autre canal : à corriger à la main dans la console (rien ne sera envoyé à cette adresse).');
  if (!reste) l.push(aCorriger ? 'Rien à créer, mais des éléments sont à corriger à la main (voir ci-dessus).' : 'Rien à créer : tout est déjà en place.');
  else if (oui) l.push('Tout ce qui manquait a été créé.');
  else l.push('Pour écrire : relancer la même commande avec --oui.');
  l.push(RAPPEL_DEPLOIEMENT);
  return l;
}

/**
 * Le déroulé complet ; réseau, disque et jeton se remplacent dans les tests.
 * Rend 'essai', 'rien' ou 'ecrit' ; lance une erreur en français (sans valeur) en cas de refus.
 */
export async function principal(args, {
  lireJeton = lireJetonGcloud,
  requete = requeteParDefaut,
  lireFichier = (chemin) => readFileSync(chemin, 'utf8'),
  afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  const adresse = lireAdresse(a, lireFichier);
  const { projet } = a;
  const jeton = lireJeton();
  if (!jeton) throw new Error('aucun jeton : rien n\'a été lu ni écrit');

  for (const [service, nomApi] of [['monitoring.googleapis.com', 'Monitoring'], ['logging.googleapis.com', 'Logging']]) {
    const api = await requete({ methode: 'GET', url: `${SERVICE_USAGE}/projects/${projet}/services/${service}`, jeton, projet });
    if (api.statut !== 200) throw echec(`vérification de l'API ${nomApi}`, api.statut);
    if (api.json?.state !== 'ENABLED') {
      throw new Error(`l'API ${nomApi} n'est pas active dans ce projet : rien n'a été écrit. L'activer d'abord (accord de Jérôme), puis relancer.`);
    }
  }
  const canaux = await listerTout({ requete, jeton, projet, chemin: 'notificationChannels', cle: 'notificationChannels' });
  const politiques = await listerTout({ requete, jeton, projet, chemin: 'alertPolicies', cle: 'alertPolicies' });
  const lu = await requete({ methode: 'GET', url: `${LOGGING}/projects/${projet}/metrics/${NOM_METRIQUE}`, jeton, projet });
  if (lu.statut !== 200 && lu.statut !== 404) throw echec('lecture du compteur du journal', lu.statut);
  const plan = planifier({ adresse, canaux, politiques, metrique: lu.statut === 200 ? lu.json : null });
  const bilan = (mode) => { for (const ligne of lignesBilan(plan, { mode, adresse })) afficher(ligne); };

  if (!aEcrire(plan)) { bilan(a.oui ? 'oui' : 'essai'); return 'rien'; }
  if (!a.oui) { bilan('essai'); return 'essai'; }

  const aCreer = plan.politiques.filter((p) => p.etat === 'a_creer');
  let canal = plan.canal.existant?.name ?? null;
  if (!canal && aCreer.length) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/notificationChannels`, corps: canalAttendu(adresse), jeton, projet });
    if (r.statut !== 200) throw echec('création du canal e-mail', r.statut);
    if (typeof r.json?.name !== 'string' || !r.json.name) throw new Error("création du canal e-mail : Google n'a pas rendu le nom du canal. Rien d'autre n'a été écrit ; relancer l'essai à blanc pour voir si le canal existe.");
    canal = r.json.name;
    afficher('Fait : canal e-mail créé.');
  }
  // Le compteur AVANT l'alerte d'absence qui le lit.
  if (plan.metrique.etat === 'a_creer') {
    const r = await requete({ methode: 'POST', url: `${LOGGING}/projects/${projet}/metrics`, corps: metriqueAttendue(), jeton, projet });
    if (r.statut !== 200) throw echec('création du compteur du journal', r.statut);
    afficher('Fait : compteur du journal « relevé terminé » créé.');
  }
  const compteurNeuf = plan.metrique.etat === 'a_creer';
  for (const p of aCreer) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/alertPolicies`, corps: politiqueAttendue(p.alerte, canal), jeton, projet });
    if (r.statut !== 200) {
      const erreur = echec(`création de l'alerte « ${p.alerte.transition} »`, r.statut);
      // Un compteur tout juste créé met un moment à être connu de Monitoring : l'alerte d'absence peut être refusée juste après.
      if (compteurNeuf && p.alerte.transition === ALERTE_ABSENCE.transition) erreur.message += ' Le compteur vient d\'être créé : relance le script dans une minute.';
      throw erreur;
    }
    afficher(`Fait : alerte « ${p.alerte.nom} » créée.`);
  }
  bilan('oui');
  afficher(MESSAGE_ATTENTE);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
