// Contrôle des écarts entre functions/ (Jérôme) et functions-plateforme/ (clients) : règle du 26/10/2026.
// Toute fonction exportée par l'un des deux index doit figurer dans une des listes ci-dessous, avec sa raison.
// Une nouvelle fonction ajoutée d'un seul côté fait ÉCHOUER ce test : la brancher des deux côtés, ou la déclarer ici (avec raison et ligne dans .github/A-FAIRE.md).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const exports_ = (source) => new Set([...source.matchAll(/^export const ([A-Za-z_]\w*)\s*=\s*(.*)$/gm)]
  .filter(([, , reste]) => /^(onCall|onRequest|onSchedule|onDocument\w+|appel\w+|\w+\s*\?\s*(onCall|onRequest|onSchedule))/.test(reste.trim()))
  .map(([, nom]) => nom));

const jerome = exports_(lire('functions/src/index.js'));
const clients = exports_(lire('functions-plateforme/src/index.js'));

/** Branchées des DEUX côtés (même nom). */
const PARTAGEES = [
  'porte', 'automatisationsDecider', 'automatisationsRenommer', 'deploiementVerifier',
  'devisFinaliser', 'devisChangerStatut', 'devisNouvelleVersion', 'devisArchiver', 'devisSupprimer', 'devisEnregistrerEnvoi',
  'devisModifierDestinataires', 'devisChoisirAffaire', 'modeTestSupprimer', 'devisMarquerTest',
  'devisPreparerEmail', 'devisPreparerEmailEtat', 'devisPdf', 'devisPdfLien', 'devisPdfAuto',
  'documentDeposer', 'documentLien', 'documentRenommer', 'documentSupprimer',
  'villageOr', // or du village (27/11/2026) : même cœur des deux côtés (coeur/village-or.js) ; la source « facture validée » n'existe que dans une maison qui a la base des achats
  'rdvEtat', 'rdvEnvoyer', 'rdvEnvoiPlanifie', 'rdvReponseSms', 'rdvConnexionSms', // module Rendez-vous (14/11/2026) : l'envoi des SMS par ClickSend (demandé par l'écran, filet toutes les 15 minutes, réponses reçues), même code des deux côtés
  'tamponVersion', // tampon de version horaire (28/11/2026, Console phase 2) : chaque bâtiment note sa version dans reglages_maison/version, même code des deux côtés (coeur/tampon-version.js)
];

/** Seulement chez Jérôme : raison par ligne. « normal » = voulu ; « ÉCART » = à brancher chez les clients (voir docs/audit-ecarts-fonctions.md). */
const RESERVEES_JEROME = {
  comptageMensuel: 'ÉCART connu (rapport mensuel) : nombres d\'un mois lus dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  sauvegardeClientMensuelle: 'ÉCART connu (sauvegarde du client, C2) : sauvegarde mensuelle d\'une maison qui a sa base Cloud SQL vers le Drive du client, éteinte sans ses secrets ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  sauvegardeClientSuite: 'ÉCART connu (sauvegarde du client, C2) : les reprises d\'un envoi et le contrôle des 12 heures de la même sauvegarde, même raison que `sauvegardeClientMensuelle` (voir .github/A-FAIRE.md)',
  sauvegardeClientAccord: 'ÉCART connu (sauvegarde du client, C2) : l\'accord « Autoriser » de la même sauvegarde, même raison que `sauvegardeClientMensuelle` (voir .github/A-FAIRE.md)',
  mcp: 'normal : le MCP de Jérôme ; chez les clients c\'est `mcpclients` (même code de functions/src/mcp, un lien par client)',
  automatisationsInterneHoraire: 'normal : copie horaire des workflows de Jérôme ; chez les clients c\'est `automatisationsCopieHoraire`',
  automatisationsAdmin: 'normal : écran Automatisations de Jérôme (tous les propriétaires) ; chez les clients c\'est `automatisationsRafraichir`',
  tableaudebord: 'ÉCART connu : porte des indicateurs de maintenance (scripts de surveillance de Jérôme) ; module Maintenance non branché chez les clients',
  tableaudebordSaisir: 'ÉCART connu : saisie d\'une échéance ou d\'une valeur du module Maintenance, absente chez les clients',
  veille: 'ÉCART connu : ajout de lien et résumé du module Veille (passe par n8n), absent chez les clients',
  reseauxsociauxBuffer: 'ÉCART connu : lecture Buffer, clé personnelle de Jérôme, absente chez les clients (une clé par client demanderait un secret par client)',
  reseauxsociauxMesuresHebdo: 'ÉCART connu : relevé hebdomadaire (lundi 06:00) des chiffres des posts LinkedIn de Jérôme dans `reseauxsociaux_mesures`, même raison que `reseauxsociauxBuffer` (clé Buffer personnelle)',
  depotdocument: 'ÉCART connu (17/11/2026) : lien d\'envoi temporaire d\'un fichier par l\'assistant (outil `demander_lien_depot`), d\'abord chez Jérôme ; chez les clients il faudrait le brancher dans functions-plateforme/ avec une adresse par client (voir .github/A-FAIRE.md)',
  basePorteTest: 'normal : porte de la base de TEST du serveur de test du premier client (PR 2 du 06/12/2026, spec « environnement-test »), seulement dans le projet d\'une maison qui a sa propre base ; la plateforme des clients n\'a ni site de test ni Cloud SQL (déclarée seulement si SERVEUR_TEST_ACTIF=oui)',
  consoleEtat: 'normal : outil d\'exploitation de Jérôme, réservé par décision du 16/11/2026 (module Console, docs/console.md)',
  consoleVersions: 'normal : outil d\'exploitation de Jérôme (versions des bâtiments, Console phase 2 du 28/11/2026), réservé par décision du 16/11/2026 (module Console, docs/console.md)',
  consoleBatiments: 'normal : outil d\'exploitation de Jérôme (registre privé des bâtiments, appartements et relevés, Console phase 2 du 28/11/2026), réservé par décision du 16/11/2026 (module Console, docs/console.md)',
  consoleReleve: 'normal : relevé horaire de la Console (copie des versions des bâtiments dans la base de Jérôme, 28/11/2026) ; déployé aussi dans les maisons, il n\'y écrit rien sans immeuble relié (docs/console.md)',
  consoleConformite: 'normal : outil d\'exploitation de Jérôme (tableau de conformité et porte du robot mensuel, 28/11/2026), réservé par décision du 16/11/2026 (module Console, docs/console.md)',
  consoleConformiteRobot: 'normal : outil d\'exploitation de Jérôme (tableau de conformité et porte du robot mensuel, 28/11/2026), réservé par décision du 16/11/2026 (module Console, docs/console.md) ; déployée aussi dans les maisons, elle y est inerte (projet lié vide : 404)',
  pilotageLire: 'ÉCART connu (23/11/2026) : tableaux du module Pilotage lus dans le Postgres du client ; le module est d\'abord essayé chez Jérôme. Avant de l\'ouvrir aux clients : version plateforme, secret par client `SUPABASE_INDICATEURS_<client>` (modèle `nomDuSecret` de coeur/sms-direct.js), contrôle d\'appartenance à l\'espace côté serveur sans jamais croire un `cheminBase` envoyé par le navigateur, et règle de `firestore.plateforme.rules` interdisant l\'écriture directe de `pilotage_parametres`',
  pilotageEnregistrerReglages: 'ÉCART connu (23/11/2026) : enregistrement du réglage des tableaux (Jérôme seul), même raison et mêmes conditions que `pilotageLire`',
  basePorte: 'ÉCART connu (26/11/2026) : porte des écrans Achats et de n8n vers la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  achatsLireFacturesCourrier: 'ÉCART connu (Courrier PR 7b, 03/12/2026) : lecture planifiée (toutes les 2 minutes) des factures venues de Courrier ou de « + Facture », dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  achatsRelireAFond: 'ÉCART connu (Achats, relecture à fond RF-2, 14/12/2026) : relecture complète des factures « À valider » par lots de 10, dans la base Cloud SQL d\'une maison, ÉTEINTE tant que la variable RELECTURE_FOND_VERSION n\'est pas posée ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  courrierReleve: 'ÉCART connu (Courrier PR 5, 07/12/2026) : relève des boîtes de l\'assistant vers la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL',
  pontTresorerieRoutine: 'ÉCART connu (Trésorerie PR 2, 11/12/2026) : pont des Achats vers la Trésorerie (toutes les 5 minutes) dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  pontTresorerieGeneration: 'ÉCART connu (Trésorerie PR 5, 12/12/2026) : création à l\'avance des lignes des dépenses qui reviennent, dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  pontTresorerieControle: 'ÉCART connu (Trésorerie PR 2, 11/12/2026) : contrôle de nuit du pont des Achats vers la Trésorerie, dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  retourLogicielChantier: 'ÉCART connu (rentabilité L5-B, 29/12/2026) : retour de la page de connexion d\'un logiciel de chantier relié, pour l\'envoi des achats depuis la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  rentabiliteCopieNuit: 'ÉCART connu (rentabilité L3-B, 25/12/2026) : copie de nuit d\'un logiciel de chantier dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  achatsControlesNuit: 'ÉCART connu (statut des contrôles des factures, A1b, 24/12/2026) : contrôle de nuit (3 h 43) du statut rangé, dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  achatsCarnetsPassage: 'ÉCART connu (machine à calculer les hausses PR 2a, 22/12/2026) : passage du jour des carnets du coût des hausses (0 h 40), dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  tresorerieCopieControle: 'ÉCART connu (Trésorerie PR 8, 12/12/2026) : contrôle de la copie de nuit de la Trésorerie (trois fois par jour), dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  tresorerieCourrielLundi: 'ÉCART connu (Trésorerie PR 9, 12/12/2026) : e-mail du lundi de la Trésorerie, lu dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  echeancesCourrielHebdo: 'ÉCART connu (Échéances E4) : e-mail de rappel lu dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  tresorerieSauvegardeDrive: 'ÉCART connu (Trésorerie T1b, 15/12/2026) : copie de nuit de la Trésorerie vers un dossier Google Drive, lue dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  devisBase: 'ÉCART connu (Devis 0.2.0) : catalogue du Devis dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  visitesPdf: 'ÉCART connu (module Visites, PR B) : PDF d\'un compte rendu lu dans la base Cloud SQL ; absent chez les clients de la plateforme (voir .github/A-FAIRE.md)',
  visitesBase: 'ÉCART connu (module Visites, PR 1) : demandes et visites dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  crmsqlBase: 'ÉCART connu (répertoire cœur, C2) : fiches des personnes et des organisations dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  baseAccorderAcces: 'normal (24/11/2026) : donne ou retire à UN compte l\'accès à la base d\'un espace, Jérôme seul ; avant d\'ouvrir aux clients : conditions de .github/A-FAIRE.md',
  reseauxsociauxReleverMesures: 'ÉCART connu : même relevé lancé à la main par Jérôme, absent chez les clients pour la même raison',
  achatsCadresScansReception: 'ÉCART connu (T56, 23/12/2026) : cadres jaunes des factures scannées posés à la réception (toutes les 2 minutes), dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
  achatsLireBlCourrier: 'ÉCART connu (rapprochement des BL, PR A, 21/12/2026) : lecture planifiée (toutes les 2 minutes) du numéro des BL scannés, dans la base Cloud SQL d\'une maison ; la plateforme des clients n\'a pas de Cloud SQL (voir .github/A-FAIRE.md)',
};

/** Seulement chez les clients : raison par ligne. */
const RESERVEES_CLIENTS = {
  mcpclients: 'normal : un MCP par client (lien /mcp/<client>), équivalent de `mcp` chez Jérôme',
  automatisationsCopieHoraire: 'normal : copie horaire des workflows de chaque client, équivalent de `automatisationsInterneHoraire`',
  automatisationsRafraichir: 'normal : rafraîchissement demandé par un client, équivalent de `automatisationsAdmin`',
  espaceReglages: 'normal : réglages de l\'espace d\'un client (Mon espace), n\'existe pas pour la racine de Jérôme',
};

describe('écarts functions/ et functions-plateforme/', () => {
  test('1 la lecture des deux index trouve bien des fonctions (le test ne tourne pas à vide)', () => {
    assert.ok(jerome.size >= 25, `functions/src/index.js : ${jerome.size} fonctions trouvées`);
    assert.ok(clients.size >= 25, `functions-plateforme/src/index.js : ${clients.size} fonctions trouvées`);
  });

  test('2 chaque fonction partagée existe des deux côtés', () => {
    for (const nom of PARTAGEES) {
      assert.ok(jerome.has(nom), `${nom} manque dans functions/src/index.js`);
      assert.ok(clients.has(nom), `${nom} manque dans functions-plateforme/src/index.js (branchement oublié ?)`);
    }
  });

  test('3 toute fonction de Jérôme est partagée ou déclarée réservée avec sa raison', () => {
    for (const nom of jerome) {
      assert.ok(PARTAGEES.includes(nom) || nom in RESERVEES_JEROME,
        `${nom} existe chez Jérôme seulement : la brancher dans functions-plateforme/ dans la même PR, ou la déclarer dans RESERVEES_JEROME avec la raison et une ligne dans .github/A-FAIRE.md`);
    }
  });

  test('4 toute fonction des clients est partagée ou déclarée réservée avec sa raison', () => {
    for (const nom of clients) {
      assert.ok(PARTAGEES.includes(nom) || nom in RESERVEES_CLIENTS,
        `${nom} existe chez les clients seulement : la déclarer dans RESERVEES_CLIENTS avec la raison`);
    }
  });

  test('5 les listes ne contiennent pas de nom périmé ni en double', () => {
    for (const nom of Object.keys(RESERVEES_JEROME)) assert.ok(jerome.has(nom) && !clients.has(nom), `${nom} : plus réservé à Jérôme, retirer la ligne`);
    for (const nom of Object.keys(RESERVEES_CLIENTS)) assert.ok(clients.has(nom) && !jerome.has(nom), `${nom} : plus réservé aux clients, retirer la ligne`);
    assert.equal(new Set(PARTAGEES).size, PARTAGEES.length);
  });
});
