// Crée, dans le projet Google du CRM de Jérôme, les deux alertes e-mail du relevé horaire de la Console (A61, 29/11/2026) :
// « os - console - bâtiment injoignable » et « os - console - bâtiment de nouveau joignable » (Cloud Monitoring, alertes sur les journaux).
// Elles se déclenchent sur les lignes écrites par `consoleReleve` AU CHANGEMENT d'état seulement (functions/src/console/alerte-releve.js) :
// un e-mail quand un bâtiment devient injoignable, un e-mail quand il redevient joignable, rien tant que rien ne change.
//
//   node scripts/console-alerte-injoignable.js --projet <projet du CRM> --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>
//        (ou --courriel <adresse>) : essai à blanc, lit l'existant (lecture seule) et dit ce qui serait fait, SANS aucune valeur
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail : un canal e-mail actif à la même adresse est réutilisé ; puis les deux politiques)
//
// Même moyen et même déroulé que l'alerte des refus des maisons (scripts/maison/alerte-refus.js, dont il réutilise les fonctions) : API REST de Monitoring v3,
// jeton `gcloud auth print-access-token` (compte de Jérôme sur le Mac), prérequis vérifié (API Monitoring active, jamais activée en douce).
// Jamais de suppression ni de mise à jour : une politique en place différente du modèle est signalée, à corriger à la main. Deux politiques au même nom : refus.
// Dépôt public : aucun projet, aucune adresse, aucun identifiant ici ; tout arrive par les arguments ou le fichier privé.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOTIF_PROJET } from '../functions/src/console/registre.js';
import { MESSAGES_ALERTE_RELEVE } from '../functions/src/console/alerte-releve.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, serrer, nomNormalise } from './maison/alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './maison/alerte-refus.js';

export const NOM_CANAL = 'os - console - e-mail des alertes';
/** Les deux alertes : nom (objet de l'e-mail), texte de la ligne de journal, explication en tête de l'e-mail. */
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

/** Filtre des journaux d'une alerte : la ligne exacte écrite par consoleReleve au changement d'état. */
export const filtreAlerte = (transition) => `jsonPayload.message="${MESSAGES_ALERTE_RELEVE[transition]}"`;

/** Corps du canal e-mail attendu. */
export const canalAttendu = (adresse) => ({ type: 'email', displayName: NOM_CANAL, labels: { email_address: adresse }, enabled: true });

/** Corps complet d'une politique attendue. `canal` : nom complet du canal (projects/…/notificationChannels/…). */
export function politiqueAttendue(alerte, canal) {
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

/**
 * Ce qu'il faut faire, calculé sans rien écrire. Rend { canal: { etat, existant? }, politiques: [{ alerte, etat: 'a_creer' | 'identique' | 'differente' }] },
 * ou lance une erreur sans valeur (doublon, canal désactivé, même filtre sous un autre nom).
 */
export function planifier({ adresse, canaux, politiques }) {
  const memeAdresse = (c) => c?.type === 'email' && typeof c?.labels?.email_address === 'string' && c.labels.email_address.toLowerCase() === adresse.toLowerCase();
  const candidats = canaux.filter(memeAdresse);
  const actif = candidats.find((c) => c.enabled !== false) ?? null;
  if (!actif && candidats.length) {
    throw new Error("un canal e-mail à cette adresse existe mais il est désactivé : rien n'a été écrit. Le réactiver à la main dans la console (ou le dire à Jérôme), puis relancer.");
  }
  const plan = { canal: actif ? { etat: 'en_place', existant: actif } : { etat: 'a_creer' }, politiques: [] };
  for (const alerte of ALERTES) {
    const memeNom = politiques.filter((p) => nomNormalise(p?.displayName) === nomNormalise(alerte.nom));
    if (memeNom.length > 1) throw new Error(`deux politiques au même nom (${alerte.transition}) : rien n'a été écrit. En garder une seule à la main dans la console, puis relancer.`);
    const filtreDe = (p) => (Array.isArray(p?.conditions) ? p.conditions.map((c) => serrer(c?.conditionMatchedLog?.filter)) : []);
    const existante = memeNom[0] ?? null;
    if (!existante) {
      if (politiques.some((p) => filtreDe(p).includes(serrer(filtreAlerte(alerte.transition))))) {
        throw new Error(`une alerte avec le même filtre (${alerte.transition}) existe sous un autre nom : rien n'a été écrit. La renommer à la main dans la console, puis relancer.`);
      }
      plan.politiques.push({ alerte, etat: 'a_creer' });
      continue;
    }
    const conforme = existante.enabled === true && filtreDe(existante).length === 1 && filtreDe(existante)[0] === serrer(filtreAlerte(alerte.transition))
      && (Array.isArray(existante.notificationChannels) ? existante.notificationChannels : []).length > 0;
    plan.politiques.push({ alerte, etat: conforme ? 'identique' : 'differente' });
  }
  return plan;
}

/** Lignes d'affichage du plan, SANS aucune valeur. */
export function lignesPlan(plan) {
  const l = [`canal e-mail : ${plan.canal.etat === 'en_place' ? 'déjà en place' : 'à créer'}`];
  for (const p of plan.politiques) {
    const etat = p.etat === 'a_creer' ? 'à créer' : p.etat === 'identique' ? 'déjà en place' : 'déjà en place, différente du modèle (désactivée, autre filtre ou sans canal) : à corriger à la main';
    l.push(`alerte « ${p.alerte.transition} » : ${etat}`);
  }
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

  const api = await requete({ methode: 'GET', url: `${SERVICE_USAGE}/projects/${projet}/services/monitoring.googleapis.com`, jeton, projet });
  if (api.statut !== 200) throw echec("vérification de l'API Monitoring", api.statut);
  if (api.json?.state !== 'ENABLED') {
    throw new Error("l'API Monitoring n'est pas active dans ce projet : rien n'a été écrit. L'activer d'abord (accord de Jérôme), puis relancer.");
  }
  const canaux = await listerTout({ requete, jeton, projet, chemin: 'notificationChannels', cle: 'notificationChannels' });
  const politiques = await listerTout({ requete, jeton, projet, chemin: 'alertPolicies', cle: 'alertPolicies' });
  const plan = planifier({ adresse, canaux, politiques });
  for (const ligne of lignesPlan(plan)) afficher(ligne);

  const aCreer = plan.politiques.filter((p) => p.etat === 'a_creer');
  if (!aCreer.length) { afficher('Rien à créer.'); return 'rien'; }
  if (!a.oui) { afficher("Essai à blanc : rien n'a été écrit. Ajoute --oui pour écrire."); return 'essai'; }

  let canal = plan.canal.existant?.name ?? null;
  if (!canal) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/notificationChannels`, corps: canalAttendu(adresse), jeton, projet });
    if (r.statut !== 200) throw echec('création du canal e-mail', r.statut);
    if (typeof r.json?.name !== 'string' || !r.json.name) throw new Error("création du canal e-mail : Google n'a pas rendu le nom du canal. Rien d'autre n'a été écrit ; relancer l'essai à blanc pour voir si le canal existe.");
    canal = r.json.name;
    afficher('Fait : canal e-mail créé.');
  }
  for (const p of aCreer) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/alertPolicies`, corps: politiqueAttendue(p.alerte, canal), jeton, projet });
    if (r.statut !== 200) throw echec(`création de l'alerte « ${p.alerte.transition} »`, r.statut);
    afficher(`Fait : alerte « ${p.alerte.transition} » créée.`);
  }
  afficher(MESSAGE_ATTENTE);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
