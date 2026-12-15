// Crée, dans le projet Google d'une maison, l'alerte e-mail « copie de nuit de la Trésorerie en échec ou absente depuis plus de 36 heures » (PR 8 de la Trésorerie, 12/12/2026).
// À LANCER seulement avec l'accord de Jérôme (elle écrit dans le projet Google d'une maison) ; l'essai à blanc, lui, ne fait que lire.
//
//   node scripts/maison/alerte-copie-tresorerie.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>) : essai à blanc, lit l'existant et dit ce qui serait fait
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail, réutilisé s'il existe à la même adresse ; puis la politique)
//
// Même moyen que l'alerte « écriture refusée » (alerte-refus.js, dont il réutilise les fonctions) : le serveur n'envoie aucun courrier ; il écrit UNE ligne de journal par événement
// (functions/src/base/tresorerie-copie.js : un échec noté par le robot de copie, le contrôle des 36 heures qui tourne trois fois par jour, un contrôle impossible, ou trop de remises du fichier dans la journée) et Cloud Monitoring envoie l'e-mail. Jamais de suppression ni de modification d'une alerte en place.
// Dépôt public : aucun projet, aucune adresse ici ; tout arrive par les arguments ou le fichier privé.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { MESSAGE_ALERTE_COPIE_ECHEC, MESSAGE_ALERTE_COPIE_ABSENTE, MESSAGE_ALERTE_COPIE_CONTROLE, MESSAGE_ALERTE_COPIE_LIMITE } from '../../functions/src/base/tresorerie-copie.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, nomNormalise } from './alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireArguments, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './alerte-refus.js';

export const nomAlerte = (espace) => `${nomPourNommer(espace)} - tresorerie - copie de nuit en echec ou absente`;
export const filtreEchec = () => `jsonPayload.message="${MESSAGE_ALERTE_COPIE_ECHEC}"`;
export const filtreAbsente = () => `jsonPayload.message="${MESSAGE_ALERTE_COPIE_ABSENTE}"`;
export const filtreControle = () => `jsonPayload.message="${MESSAGE_ALERTE_COPIE_CONTROLE}"`;
export const filtreLimite = () => `jsonPayload.message="${MESSAGE_ALERTE_COPIE_LIMITE}"`;
const DOCUMENTATION = "La copie de nuit du fichier Excel de la trésorerie a échoué (la cause est dans la ligne de journal : accès refusé, dossier introuvable, plus de place, connexion, fichier refusé), ou aucune copie n'a réussi depuis plus de 36 heures, ou le contrôle ne peut pas se faire, ou le fichier a été remis au robot trop de fois dans la journée (borne de sécurité : à vérifier tout de suite). Le fichier reste téléchargeable à la main (Réglages > Trésorerie > Sauvegarde). Rien n'est perdu : la copie suivante repart d'un état à jour.";

export function politiqueAttendue({ espace, canal }) {
  return {
    displayName: nomAlerte(espace),
    documentation: { content: DOCUMENTATION, mimeType: 'text/markdown' },
    conditions: [
      { displayName: `${nomAlerte(espace)} (echec)`, conditionMatchedLog: { filter: filtreEchec() } },
      { displayName: `${nomAlerte(espace)} (absente)`, conditionMatchedLog: { filter: filtreAbsente() } },
      { displayName: `${nomAlerte(espace)} (controle impossible)`, conditionMatchedLog: { filter: filtreControle() } },
      { displayName: `${nomAlerte(espace)} (trop de remises)`, conditionMatchedLog: { filter: filtreLimite() } },
    ],
    alertStrategy: { notificationRateLimit: { period: LIMITE_ENVOI }, autoClose: FERMETURE_AUTO },
    combiner: 'OR',
    enabled: true,
    notificationChannels: canal ? [canal] : [],
  };
}

/** Rend 'essai', 'rien' ou 'ecrit' ; lance une erreur en français, sans valeur. Réseau, disque et jeton se remplacent dans les tests. */
export async function principal(args, {
  lireJeton = lireJetonGcloud, requete = requeteParDefaut, lireFichier = (chemin) => readFileSync(chemin, 'utf8'), afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  if (a.mettreAJour) throw new Error('--mettre-a-jour n\'existe pas pour cette alerte');
  const adresse = lireAdresse(a, lireFichier);
  const { projet, espace } = a;
  const jeton = lireJeton();
  if (!jeton) throw new Error('aucun jeton : rien n\'a été lu ni écrit');
  const api = await requete({ methode: 'GET', url: `${SERVICE_USAGE}/projects/${projet}/services/monitoring.googleapis.com`, jeton, projet });
  if (api.statut !== 200) throw echec("vérification de l'API Monitoring", api.statut);
  if (api.json?.state !== 'ENABLED') throw new Error("l'API Monitoring n'est pas active dans ce projet : rien n'a été écrit. L'activer d'abord (accord de Jérôme), puis relancer.");
  const politiques = await listerTout({ requete, jeton, projet, chemin: 'alertPolicies', cle: 'alertPolicies' });
  if (politiques.some((p) => nomNormalise(p?.displayName) === nomNormalise(nomAlerte(espace)))) { afficher('Rien à faire : l\'alerte existe déjà.'); return 'rien'; }
  const canaux = await listerTout({ requete, jeton, projet, chemin: 'notificationChannels', cle: 'notificationChannels' });
  let canal = canaux.find((c) => c?.type === 'email' && c.enabled !== false && String(c.labels?.email_address ?? '').toLowerCase() === adresse.toLowerCase())?.name ?? null;
  afficher(`canal e-mail : ${canal ? 'déjà en place' : 'à créer'} ; alerte « ${nomAlerte(espace)} » : à créer`);
  if (!a.oui) { afficher("Essai à blanc : rien n'a été écrit. Ajoute --oui pour écrire."); return 'essai'; }
  if (!canal) {
    const corps = { type: 'email', displayName: `${nomPourNommer(espace)} - tresorerie - e-mail des alertes`, labels: { email_address: adresse }, enabled: true };
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/notificationChannels`, corps, jeton, projet });
    if (r.statut !== 200 || !r.json?.name) throw echec('création du canal e-mail', r.statut);
    canal = r.json.name;
  }
  const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/alertPolicies`, corps: politiqueAttendue({ espace, canal }), jeton, projet });
  if (r.statut !== 200) throw echec('création de la politique', r.statut);
  afficher('Fait : alerte créée.');
  afficher(MESSAGE_ATTENTE);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
