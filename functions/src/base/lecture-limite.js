// La LIMITE du jour des factures lues par l'IA (décision de Jérôme, 11/12/2026) : au plus 200 par jour (heure de Paris) et par espace. Fichier SANS dépendance :
// importé par base/lecture-courrier.js et par scripts/maison/alerte-limite-lecture.js (création de l'alerte e-mail chez Google).
// Une autre limite se règle par maison dans la fiche reglages_maison/maison, champ `lectures_ia_par_jour` (SDK d'administration seul : jamais le client).
export const LECTURES_IA_PAR_JOUR = 200;
/** Au-delà, la valeur de la fiche est ignorée (faute de frappe) : la limite normale s'applique. */
export const LIMITE_REGLABLE_MAX = 5000;
/** Le texte exact de la ligne de journal écrite UNE fois par jour : l'alerte de Cloud Monitoring filtre dessus et envoie l'e-mail (même moyen que console/alerte-releve.js). */
export const MESSAGE_ALERTE_LIMITE = 'lecture factures alerte limite du jour';

export const limiteValide = (v) => Number.isInteger(v) && v >= 0 && v <= LIMITE_REGLABLE_MAX;

/** « AAAA-MM-JJ » à Paris. */
export const jourDeParis = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
