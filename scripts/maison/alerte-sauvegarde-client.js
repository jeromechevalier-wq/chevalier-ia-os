// Crée, dans le projet Google d'une maison, l'alerte e-mail de la sauvegarde mensuelle du client (spec « sauvegardes et restauration », C2) : échec, plus de 35 jours
// sans réussite, Drive du client rempli à 80 %, sauvegarde non envoyée faute de place (90 %), ou e-mail au client non parti. Une politique par cas : une alerte sur journal n'accepte qu'UNE condition.
// L'adresse donnée ici est la SEULE à recevoir ces alertes (l'e-mail mensuel au client part de la fonction, pas d'ici). À LANCER seulement avec l'accord de Jérôme (elle écrit dans le projet Google d'une maison) ; l'essai à blanc ne fait que lire.
//
//   node scripts/maison/alerte-sauvegarde-client.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <fichier privé hors du dépôt>) : essai à blanc ; la même commande avec --oui : crée ce qui manque.
//
// Même moyen que alerte-copie-tresorerie.js. Dépôt public : aucun projet, aucune adresse ici.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { MESSAGE_ALERTE_ECHEC, MESSAGE_ALERTE_RETARD, MESSAGE_ALERTE_PLEIN, MESSAGE_ALERTE_PAS_ENVOYEE, MESSAGE_ALERTE_COURRIEL, CHAMPS_PLACE } from '../../functions/src/sauvegarde-client/depot.js';
import { LIMITE_ENVOI, FERMETURE_AUTO, nomNormalise } from './alerte-refus-modele.js';
import { MONITORING, SERVICE_USAGE, MESSAGE_ATTENTE, lireArguments, lireAdresse, lireJetonGcloud, requeteParDefaut, listerTout, echec } from './alerte-refus.js';

export const nomAlerte = (espace) => `${nomPourNommer(espace)} - sauvegarde du client`;
const filtre = (message) => `jsonPayload.message="${message}"`;
const DOCUMENTATION = "La sauvegarde mensuelle du client dans son Google Drive a échoué (la cause est dans la ligne de journal : accord retiré, Drive plein, accès refusé, réglage), ou aucune n'a réussi depuis plus de 35 jours, ou son Drive est rempli à 80 % ou plus. Rien n'est effacé : ce qui est déjà dans le Drive y reste.";
// Les ${log.extracted_label.…} sont remplis par Google avec les champs de la ligne de journal (guillemets doubles ou simples : rien n'est remplacé ici).
const DOCUMENTATION_ECHEC = DOCUMENTATION + '\n\nCette fois : motif ${log.extracted_label.motif}, cause ${log.extracted_label.code} ${log.extracted_label.coupure}. « coupee » : envoi coupé (douze_heures : pas fini au bout de 12 heures ; sans_progres : deux reprises de suite sans un fichier de plus). Nouvel essai la nuit suivante.';
const DOCUMENTATION_COURRIEL = "L'e-mail mensuel de la sauvegarde n'est pas parti vers le client. Vérifier la boîte d'envoi de l'espace (Réglages > Mon espace) et le droit de lire son secret. Nouvel essai chaque jour si rien n'est parti.";

export const SUJET_PAS_ENVOYEE = 'Sauvegarde du client non envoyée : pas assez de place dans son Drive';
export const E_MAIL_PAS_ENVOYEE = [
  'La sauvegarde du client n\'est pas partie : après l\'envoi, son Google Drive aurait été rempli à ${log.extracted_label.rempli_apres} (limite : 90 %).',
  '',
  '- Place prise : ${log.extracted_label.place_prise} sur ${log.extracted_label.place_totale}',
  '- Place libre : ${log.extracted_label.place_libre}',
  '- La sauvegarde aurait pris : ${log.extracted_label.sauvegarde}',
  '- À libérer au moins : ${log.extracted_label.a_liberer}',
  '',
  'Nouvel essai tout seul chaque nuit.',
].join('\n');

const extraire = (champs) => ({ labelExtractors: Object.fromEntries(champs.map((c) => [c, `EXTRACT(jsonPayload.${c})`])) });

export function politiquesAttendues({ espace, canal }) {
  const politique = (cas, message, documentation, extra = {}) => ({
    displayName: `${nomAlerte(espace)} (${cas})`,
    documentation: { mimeType: 'text/markdown', ...documentation },
    conditions: [{ displayName: `${nomAlerte(espace)} (${cas})`, conditionMatchedLog: { filter: filtre(message), ...extra } }],
    alertStrategy: { notificationRateLimit: { period: LIMITE_ENVOI }, autoClose: FERMETURE_AUTO },
    combiner: 'OR',
    enabled: true,
    notificationChannels: canal ? [canal] : [],
  });
  return [
    politique('echec', MESSAGE_ALERTE_ECHEC, { content: DOCUMENTATION_ECHEC }, extraire(['motif', 'code', 'coupure'])),
    politique('retard', MESSAGE_ALERTE_RETARD, { content: DOCUMENTATION }),
    politique('drive plein', MESSAGE_ALERTE_PLEIN, { content: DOCUMENTATION }),
    politique('pas envoyee', MESSAGE_ALERTE_PAS_ENVOYEE, { subject: SUJET_PAS_ENVOYEE, content: E_MAIL_PAS_ENVOYEE }, extraire(CHAMPS_PLACE)),
    politique('e-mail client', MESSAGE_ALERTE_COURRIEL, { content: DOCUMENTATION_COURRIEL }),
  ];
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
  const existe = (nom) => politiques.some((p) => nomNormalise(p?.displayName) === nomNormalise(nom));
  const manquantes = politiquesAttendues({ espace, canal: null }).map((p) => p.displayName).filter((nom) => !existe(nom));
  if (!manquantes.length) { afficher('Rien à faire : les alertes existent déjà.'); return 'rien'; }
  const canaux = await listerTout({ requete, jeton, projet, chemin: 'notificationChannels', cle: 'notificationChannels' });
  let canal = canaux.find((c) => c?.type === 'email' && c.enabled !== false && String(c.labels?.email_address ?? '').toLowerCase() === adresse.toLowerCase())?.name ?? null;
  afficher(`canal e-mail : ${canal ? 'déjà en place' : 'à créer'} ; alertes à créer : ${manquantes.join(', ')}`);
  if (!a.oui) { afficher("Essai à blanc : rien n'a été écrit. Ajoute --oui pour écrire."); return 'essai'; }
  if (!canal) {
    const corps = { type: 'email', displayName: `${nomPourNommer(espace)} - sauvegarde - e-mail des alertes`, labels: { email_address: adresse }, enabled: true };
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/notificationChannels`, corps, jeton, projet });
    if (r.statut !== 200 || !r.json?.name) throw echec('création du canal e-mail', r.statut);
    canal = r.json.name;
  }
  for (const corps of politiquesAttendues({ espace, canal }).filter((p) => manquantes.includes(p.displayName))) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/alertPolicies`, corps, jeton, projet });
    if (r.statut !== 200) throw echec('création de la politique', r.statut);
  }
  afficher('Fait : alertes créées.');
  afficher(MESSAGE_ATTENTE);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
