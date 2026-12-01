// Modèle de l'alerte « écriture refusée » de la base d'une maison (Cloud Monitoring, alerte sur les journaux de Cloud SQL).
// Fichier PUR : aucun appel réseau, aucune lecture de disque. Importé par scripts/maison/alerte-refus.js (création ou renommage de l'alerte)
// et, plus tard, par le robot mensuel de conformité (vérification de l'alerte, partie B du brief).
//
// Seule dépendance : functions/src/securite/nom-espace.js (fichier sans aucune dépendance), pour nommer l'alerte avec le nom sans tirets de
// l'espace (décision de Jérôme du 28/11/2026 : « <espace> - base - écriture refusée »).
//
// Dépôt public : aucun identifiant de projet, aucune adresse, aucun nom d'instance ni de canal ici ; tout arrive en argument.
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';

/** Nom de l'alerte créée à la main dans la maison d'essai le 28/11/2026 : elle est renommée (jamais dupliquée). */
export const ANCIEN_NOM_POLITIQUE = 'Base Achats : écriture refusée par une règle du carnet';
export const NOM_CONDITION = "Refus d'une règle du carnet";
export const LIMITE_ENVOI = '300s';
export const FERMETURE_AUTO = '1800s';
export const DOCUMENTATION = "Une règle de la base a refusé une écriture. Rien n'a été écrit. Regarder les journaux de Cloud SQL de ce projet à l'heure de l'e-mail.";

/**
 * Les motifs qui déclenchent l'alerte : un seul endroit à changer.
 * `operateur` : ':' (contient) ou '=~' (expression régulière) ; `marque` : le morceau qui doit exister dans outils/base/migrations/*.sql
 * (null pour un message de PostgreSQL lui-même).
 */
export const MOTIFS_REFUS = Object.freeze([
  Object.freeze({ operateur: '=~', texte: 'violates check constraint .*_liste', marque: '_liste' }),
  Object.freeze({ operateur: ':', texte: 'est un reflet', marque: 'est un reflet' }),
  Object.freeze({ operateur: ':', texte: 'Chemin inconnu', marque: 'Chemin inconnu' }),
  Object.freeze({ operateur: ':', texte: 'ne change pas', marque: 'ne change pas' }),
  Object.freeze({ operateur: ':', texte: 'permission denied', marque: null }),
]);

/** Nom de l'alerte d'un espace : « <nom sans tirets> - base - écriture refusée » ; null si l'identifiant est invalide. */
export function nomPolitique(espace) {
  const nom = nomPourNommer(espace);
  return nom ? `${nom} - base - écriture refusée` : null;
}

/** Nom affiché du canal e-mail (sans l'adresse). */
export function nomCanal(espace) {
  const nom = nomPourNommer(espace);
  return nom ? `${nom} - base - e-mail des alertes` : 'base - e-mail des alertes';
}

/** Le filtre des journaux : les erreurs de la base qui ne viennent pas de l'utilisateur `postgres` et qui disent l'un des motifs. */
export function filtreRefus(projet) {
  const motifs = MOTIFS_REFUS.map((m) => `textPayload${m.operateur}"${m.texte}"`).join(' OR ');
  return `resource.type="cloudsql_database" AND logName="projects/${projet}/logs/cloudsql.googleapis.com%2Fpostgres.log" AND textPayload:"ERROR:" AND NOT textPayload:"user=postgres" AND (${motifs})`;
}

/** Corps du canal e-mail attendu (API REST de Monitoring v3). */
export function canalAttendu({ adresse, espace } = {}) {
  return { type: 'email', displayName: nomCanal(espace), labels: { email_address: adresse }, enabled: true };
}

/** Corps complet de la politique d'alerte attendue. `canal` : nom complet du canal (projects/…/notificationChannels/…). */
export function politiqueAttendue({ projet, espace, canal }) {
  return {
    displayName: nomPolitique(espace),
    documentation: { content: DOCUMENTATION, mimeType: 'text/markdown' },
    conditions: [{ displayName: NOM_CONDITION, conditionMatchedLog: { filter: filtreRefus(projet) } }],
    alertStrategy: { notificationRateLimit: { period: LIMITE_ENVOI }, autoClose: FERMETURE_AUTO },
    combiner: 'OR',
    enabled: true,
    notificationChannels: canal ? [canal] : [],
  };
}

export const serrer = (t) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim() : '');

/** Nom comparable : forme NFC (un accent écrit en deux caractères devient un seul), sans espace au bord. */
export const nomNormalise = (t) => (typeof t === 'string' ? t.normalize('NFC').trim() : '');

/** Vrai si la politique porte une condition sur les journaux dont le filtre (espaces resserrés) est celui de filtreRefus(projet). */
export function memeFiltre(politique, projet) {
  const conditions = Array.isArray(politique?.conditions) ? politique.conditions : [];
  return conditions.some((c) => typeof c?.conditionMatchedLog?.filter === 'string' && serrer(c.conditionMatchedLog.filter) === serrer(filtreRefus(projet)));
}

/** Champ de la politique (masque de mise à jour) qui corrige chaque différence de comparerPolitique. */
export const CHAMP_DE_DIFFERENCE = Object.freeze({
  'nom différent': 'displayName',
  'filtre différent': 'conditions',
  'désactivée': 'enabled',
  'canal absent': 'notificationChannels',
  "limite d'envoi différente": 'alertStrategy',
  'fermeture automatique différente': 'alertStrategy',
});

/**
 * Différences entre une politique lue chez Google et la politique attendue, SANS aucune valeur (seulement des libellés).
 * Le canal n'est comparé que si l'attendue en porte un ; un canal en plus n'est pas une différence ici (c'est au robot d'en juger).
 */
export function comparerPolitique(existante, attendue) {
  const e = existante && typeof existante === 'object' ? existante : {};
  const differences = [];
  if (e.displayName !== attendue.displayName) differences.push('nom différent');
  const conditions = Array.isArray(e.conditions) ? e.conditions : [];
  const filtre = conditions.length === 1 ? conditions[0]?.conditionMatchedLog?.filter : undefined;
  if (serrer(filtre) !== serrer(attendue.conditions[0].conditionMatchedLog.filter)) differences.push('filtre différent');
  if (e.enabled !== true) differences.push('désactivée');
  const canaux = Array.isArray(e.notificationChannels) ? e.notificationChannels : [];
  if (attendue.notificationChannels.some((c) => !canaux.includes(c))) differences.push('canal absent');
  if (e.alertStrategy?.notificationRateLimit?.period !== attendue.alertStrategy.notificationRateLimit.period) differences.push("limite d'envoi différente");
  if (e.alertStrategy?.autoClose !== attendue.alertStrategy.autoClose) differences.push('fermeture automatique différente');
  return differences;
}
