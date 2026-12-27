// Crée, dans le projet Google d'une maison, l'alerte e-mail « l'e-mail du lundi de la Trésorerie n'a pas pu partir » (PR 9 de la Trésorerie, 12/12/2026).
// À LANCER seulement avec l'accord de Jérôme (elle écrit dans le projet Google d'une maison) ; l'essai à blanc, lui, ne fait que lire.
//
//   node scripts/maison/alerte-courriel-tresorerie.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>) : essai à blanc, lit l'existant et dit ce qui serait fait
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail, réutilisé s'il existe à la même adresse ; puis la politique)
//
// Même moyen que l'alerte de la copie de nuit : le serveur écrit UNE ligne de journal à message fixe quand l'envoi échoue (functions/src/base/tresorerie-courriel.js) et Cloud Monitoring envoie l'e-mail.
// Dépôt public : aucun projet, aucune adresse ici ; tout arrive par les arguments ou le fichier privé.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { MESSAGE_ALERTE_COURRIEL } from '../../functions/src/base/tresorerie-courriel.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, nomNormalise } from './alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireArguments, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './alerte-refus.js';

export const nomAlerte = (espace) => `${nomPourNommer(espace)} - tresorerie - e-mail du lundi en echec`;
export const filtreEchec = () => `jsonPayload.message="${MESSAGE_ALERTE_COURRIEL}"`;
const DOCUMENTATION = "L'e-mail du lundi de la trésorerie n'a pas pu partir (la cause est dans la ligne de journal : réglage d'envoi absent ou incomplet, serveur d'envoi injoignable ou qui refuse, lecture de la trésorerie impossible). Rien n'a été envoyé cette semaine.";

export function politiqueAttendue({ espace, canal }) {
  return {
    displayName: nomAlerte(espace),
    documentation: { content: DOCUMENTATION, mimeType: 'text/markdown' },
    conditions: [
      { displayName: `${nomAlerte(espace)} (echec)`, conditionMatchedLog: { filter: filtreEchec() } },
    ],
    alertStrategy: { notificationRateLimit: { period: LIMITE_ENVOI }, autoClose: FERMETURE_AUTO },
    combiner: 'OR',
    enabled: true,
    notificationChannels: canal ? [canal] : [],
  };
}

/** Rend 'essai', 'rien' ou 'ecrit' ; lance une erreur en français, sans valeur. Réseau, disque et jeton se remplacent dans les tests. */
export async function principal(args, options) {
  return creerAlerteJournal({ nomAlerte, politiqueAttendue, sujet: 'tresorerie' }, args, options);
}

/** Le déroulé commun aux alertes d'un e-mail en échec (celle-ci et alerte-courriel-echeances.js). `sujet` : le milieu du nom d'un canal créé. */
export async function creerAlerteJournal({ nomAlerte, politiqueAttendue, sujet }, args, {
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
    const corps = { type: 'email', displayName: `${nomPourNommer(espace)} - ${sujet} - e-mail des alertes`, labels: { email_address: adresse }, enabled: true };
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
