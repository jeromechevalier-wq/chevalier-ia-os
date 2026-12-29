// Relecture Fable (25/11/2026, bloquant B1) : les comptes de service écrits dans le manifeste de déploiement doivent rester EXACTEMENT ceux d'avant le chantier 0.
// Le raccourci « nom@ » cassait le déploiement (firebase-tools ne le complète pas pour l'accès aux secrets ni pour Cloud Scheduler) : les deux index.js
// calculent maintenant l'adresse complète avec compteDeService (securite/maison.js), à partir de GCLOUD_PROJECT, que firebase-tools pose à la découverte.
// Valeurs attendues : relevées sur origin/main (aa07c176) en chargeant les deux index.js avec GCLOUD_PROJECT=chevalier-ia-os puis chevalier-ia-app.
// « <ResetValue> » : aucun compte déclaré (compte par défaut du projet), comme avant.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MANIFESTE = fileURLToPath(new URL('./_manifeste-comptes.js', import.meta.url));
const lire = (index, projet) => JSON.parse(execFileSync(process.execPath, [MANIFESTE, fileURLToPath(new URL(index, import.meta.url))], {
  env: { PATH: process.env.PATH, GCLOUD_PROJECT: projet }, encoding: 'utf8',
}));

const AVANT_OS = Object.freeze({
  rentabiliteCopieNuit: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 25/12/2026 (rentabilité L3-B : copie de nuit du logiciel de chantier), compte déjà existant
  achatsLireFacturesCourrier: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 03/12/2026 (Courrier PR 7b : lecture planifiée des factures), compte déjà existant
  achatsControlesNuit: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 24/12/2026 (statut des contrôles A1b : contrôle de nuit), compte déjà existant
  achatsCarnetsPassage: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 22/12/2026 (machine à calculer les hausses PR 2a : passage du jour des carnets), compte déjà existant
  achatsRelireAFond: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 14/12/2026 (relecture à fond RF-2, éteinte tant que RELECTURE_FOND_VERSION n est pas posée)
  automatisationsAdmin: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  courrierReleve: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 07/12/2026 (Courrier PR 5 : relève des boîtes), compte déjà existant
  pontTresorerieRoutine: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 11/12/2026 (Trésorerie PR 2 : pont des Achats), compte déjà existant
  pontTresorerieGeneration: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 12/12/2026 (Trésorerie PR 5 : création des lignes des dépenses qui reviennent), compte déjà existant
  pontTresorerieControle: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 11/12/2026 (Trésorerie PR 2 : contrôle de nuit), compte déjà existant
  tresorerieCopieControle: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 12/12/2026 (Trésorerie PR 8 : contrôle de la copie de nuit), compte déjà existant
  tresorerieCourrielLundi: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 12/12/2026 (Trésorerie PR 9 : e-mail du lundi), compte déjà existant
  echeancesCourrielHebdo: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 26/12/2026 (Échéances E4 : rappel par e-mail, interrupteur éteint), compte déjà existant
  sauvegardeClientSuite: "sauvegarde-client@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 29/12/2026 (sauvegarde du client : reprises d'un envoi), même compte
  sauvegardeClientMensuelle: "sauvegarde-client@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 29/12/2026 (sauvegarde du client C2, éteinte sans ses secrets), compte réservé à la sauvegarde (à créer avant la mise en ligne)
  sauvegardeClientAccord: "sauvegarde-client@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 29/12/2026 (sauvegarde du client C2), compte réservé à la sauvegarde
  tresorerieSauvegardeDrive: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 15/12/2026 (Trésorerie T1b : copie de nuit vers le dossier Drive), compte déjà existant
  automatisationsDecider: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  automatisationsInterneHoraire: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  automatisationsRenommer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  baseAccorderAcces: "base-acces@chevalier-ia-os.iam.gserviceaccount.com",
  basePorte: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 26/11/2026 (porte de la base), compte déjà existant
  comptageMensuel: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // porte du rapport mensuel, compte déjà existant
  consoleBatiments: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (registre des bâtiments), compte déjà existant (seul lecteur de l'immeuble)
  consoleConformite: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (tableau de conformité), compte déjà existant (seul lecteur de l'immeuble)
  consoleConformiteRobot: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (porte du robot mensuel), compte déjà existant (seul lecteur de l'immeuble)
  consoleEtat: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  consoleReleve: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (relevé horaire des versions), compte déjà existant (seul lecteur de l'immeuble)
  consoleVersions: "automatisations-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (versions des bâtiments), compte déjà existant (seul lecteur de l'immeuble)
  deploiementVerifier: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  depotdocument: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisArchiver: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisBase: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (Devis 0.2.0), compte déjà existant
  visitesBase: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée pour le module Visites (PR 1), compte déjà existant
  visitesPdf: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée pour le PDF des Visites (PR B), compte déjà existant
  crmsqlBase: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 18/12/2026 (répertoire cœur, C2), compte déjà existant
  devisChangerStatut: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisChoisirAffaire: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisEnregistrerEnvoi: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisFinaliser: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisMarquerTest: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisModifierDestinataires: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisNouvelleVersion: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisPdf: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisPdfAuto: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisPdfLien: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisPreparerEmail: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisPreparerEmailEtat: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  devisSupprimer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  documentDeposer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  documentLien: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  documentRenommer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  documentSupprimer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  mcp: "mcp-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  modeTestSupprimer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  pilotageEnregistrerReglages: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  pilotageLire: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  porte: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  rdvConnexionSms: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  rdvEnvoiPlanifie: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  rdvEnvoyer: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  rdvEtat: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  rdvReponseSms: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  reseauxsociauxBuffer: "<ResetValue>",
  reseauxsociauxMesuresHebdo: "<ResetValue>",
  reseauxsociauxReleverMesures: "<ResetValue>",
  tableaudebord: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  tamponVersion: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 28/11/2026 (tampon de version horaire), compte déjà existant
  tableaudebordSaisir: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com",
  veille: "<ResetValue>",
  villageOr: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 27/11/2026 (or du village), compte déjà existant
  achatsCadresScansReception: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 23/12/2026 (T56 : cadres des scans à la réception), compte déjà existant
  achatsLireBlCourrier: "porte-serveur@chevalier-ia-os.iam.gserviceaccount.com", // ajoutée le 21/12/2026 (rapprochement des BL, PR A : lecture planifiée du numéro des BL scannés), compte déjà existant
});
const AVANT_APP = Object.freeze({
  automatisationsCopieHoraire: "<ResetValue>",
  automatisationsDecider: "<ResetValue>",
  automatisationsRafraichir: "<ResetValue>",
  automatisationsRenommer: "<ResetValue>",
  deploiementVerifier: "<ResetValue>",
  devisArchiver: "<ResetValue>",
  devisChangerStatut: "<ResetValue>",
  devisChoisirAffaire: "<ResetValue>",
  devisEnregistrerEnvoi: "<ResetValue>",
  devisFinaliser: "<ResetValue>",
  devisMarquerTest: "<ResetValue>",
  devisModifierDestinataires: "<ResetValue>",
  devisNouvelleVersion: "<ResetValue>",
  devisPdf: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  devisPdfAuto: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  devisPdfLien: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  devisPreparerEmail: "<ResetValue>",
  devisPreparerEmailEtat: "<ResetValue>",
  devisSupprimer: "<ResetValue>",
  documentDeposer: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  documentLien: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  documentRenommer: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  documentSupprimer: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  espaceReglages: "espace-reglages@chevalier-ia-app.iam.gserviceaccount.com",
  mcpclients: "mcp-clients@chevalier-ia-app.iam.gserviceaccount.com",
  modeTestSupprimer: "<ResetValue>",
  porte: "devis-pdf@chevalier-ia-app.iam.gserviceaccount.com",
  rdvConnexionSms: "<ResetValue>",
  rdvEnvoiPlanifie: "<ResetValue>",
  rdvEnvoyer: "<ResetValue>",
  rdvEtat: "<ResetValue>",
  rdvReponseSms: "<ResetValue>",
  tamponVersion: "<ResetValue>", // ajoutée le 28/11/2026 (tampon de version horaire), même réglage que rdvEnvoiPlanifie
  villageOr: "<ResetValue>", // ajoutée le 27/11/2026 (or du village), même réglage que les fonctions de devis
});

describe('B1 comptes de service du manifeste : identiques à ceux d\'avant le chantier 0', () => {
  test('B1 CRM de Jérôme (GCLOUD_PROJECT=chevalier-ia-os) : chaque fonction, le même compte caractère pour caractère', () => {
    assert.deepEqual(lire('../functions/src/index.js', 'chevalier-ia-os'), AVANT_OS);
  });
  test('B1 plateforme (GCLOUD_PROJECT=chevalier-ia-app) : chaque fonction, le même compte caractère pour caractère', () => {
    assert.deepEqual(lire('../functions-plateforme/src/index.js', 'chevalier-ia-app'), AVANT_APP);
  });
  test('B1 un autre projet reçoit ses propres comptes (rien de chevalier-ia-os ni de chevalier-ia-app)', () => {
    const autre = lire('../functions/src/index.js', 'maison-essai');
    assert.equal(autre.mcp, 'mcp-serveur@maison-essai.iam.gserviceaccount.com');
    assert.ok(!JSON.stringify(autre).includes('chevalier-ia-'));
  });
});
