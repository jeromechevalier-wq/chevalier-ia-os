// Crée, dans le projet Google d'une maison, l'alerte e-mail « limite du jour des factures lues par l'IA atteinte » (décision de Jérôme, 11/12/2026).
//
//   node scripts/maison/alerte-limite-lecture.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>) : essai à blanc, lit l'existant et dit ce qui serait fait
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail, réutilisé s'il existe à la même adresse ; puis la politique)
//
// Même moyen que l'alerte « écriture refusée » (alerte-refus.js, dont il réutilise les fonctions) : le serveur n'envoie aucun courrier ; il écrit UNE ligne de journal par jour
// (functions/src/base/lecture-courrier.js) et Cloud Monitoring envoie l'e-mail. Jamais de suppression ni de modification d'une alerte en place.
// Dépôt public : aucun projet, aucune adresse ici ; tout arrive par les arguments ou le fichier privé.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { MESSAGE_ALERTE_LIMITE, LECTURES_IA_PAR_JOUR } from '../../functions/src/base/lecture-limite.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, nomNormalise } from './alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireArguments, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './alerte-refus.js';

export const nomAlerte = (espace) => `${nomPourNommer(espace)} - achats - limite de lecture du jour atteinte`;
export const filtreAlerte = () => `jsonPayload.message="${MESSAGE_ALERTE_LIMITE}"`;
const DOCUMENTATION = `La limite du jour des factures lues par l'IA est atteinte (${LECTURES_IA_PAR_JOUR}, sauf réglage de la maison). Les factures suivantes attendent, aucune n'est perdue ; la lecture reprend toute seule demain. Rien à faire, sauf pour un gros import prévu : champ \`lectures_ia_par_jour\` de la fiche reglages_maison/maison.`;

export function politiqueAttendue({ espace, canal }) {
  return {
    displayName: nomAlerte(espace),
    documentation: { content: DOCUMENTATION, mimeType: 'text/markdown' },
    conditions: [{ displayName: nomAlerte(espace), conditionMatchedLog: { filter: filtreAlerte() } }],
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
    const corps = { type: 'email', displayName: `${nomPourNommer(espace)} - achats - e-mail des alertes`, labels: { email_address: adresse }, enabled: true };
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
