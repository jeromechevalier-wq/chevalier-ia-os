// Crée, dans le projet Google d'une maison, l'alerte e-mail « le rappel des Échéances de la semaine a échoué » (27/12/2026).
// À LANCER seulement avec l'accord de Jérôme (elle écrit dans le projet Google d'une maison) ; l'essai à blanc, lui, ne fait que lire.
//
//   node scripts/maison/alerte-courriel-echeances.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <fichier privé hors du dépôt, première ligne = l'adresse>) : essai à blanc, lit l'existant et dit ce qui serait fait
//   ... la même commande avec --oui : crée ce qui manque (canal e-mail, réutilisé s'il existe à la même adresse ; puis la politique)
//
// Même déroulé que l'alerte de l'e-mail du lundi (alerte-courriel-tresorerie.js) : le serveur écrit UNE ligne de journal à message fixe quand l'envoi échoue
// (functions/src/base/echeances-courriel.js) et Cloud Monitoring envoie l'e-mail. Dépôt public : aucun projet, aucune adresse ici.
import { fileURLToPath } from 'node:url';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { MESSAGE_ALERTE_ECHEANCES } from '../../functions/src/base/echeances-courriel.js';
import { LIMITE_ENVOI, FERMETURE_AUTO } from './alerte-refus-modele.js';
import { creerAlerteJournal } from './alerte-courriel-tresorerie.js';

export const nomAlerte = (espace) => `${nomPourNommer(espace)} - echeances - rappel de la semaine en echec`;
export const filtreEchec = () => `jsonPayload.message="${MESSAGE_ALERTE_ECHEANCES}"`;
const DOCUMENTATION = "Le rappel par e-mail des Échéances de cette semaine a échoué (le code est dans la ligne de journal : lecture impossible, serveur d'envoi injoignable ou qui refuse, trace non écrite). Il peut ne pas être parti, ou être parti à une partie seulement des adresses. Il n'est pas renvoyé tout seul : ouvrir la liste « À traiter » des Échéances.";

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

export async function principal(args, options) {
  return creerAlerteJournal({ nomAlerte, politiqueAttendue, sujet: 'echeances' }, args, options);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
