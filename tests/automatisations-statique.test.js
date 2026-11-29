// Contrôles sans réseau ni émulateur du module Automatisations (chantier 14) : lecture seule vers n8n, aucun secret, cohérence entre
// le registre, les règles Firestore, les fonctions et la configuration de déploiement.
import './_fiche-essai.js'; // chantier 0 : fiche reglages_maison des essais (comptes d'avant), branchée en mémoire sur le serveur
import assert from 'node:assert/strict';
import { compteDeService } from '../functions/src/securite/maison.js';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleDeclare, IDS_MODULES, modulesActifsDuClient } from '../js/os/registre.js';
import { MOTIF_IDENTIFIANT_CLIENT, LONGUEUR_MAX_ETIQUETTE_N8N, LONGUEUR_MAX_IDENTIFIANT_AUTOMATISATIONS, PREFIXE_ETIQUETTE } from '../functions-plateforme/src/etiquettes.js';
import { MODULE_AUTOMATISATIONS, moduleActif } from '../functions-plateforme/src/appels.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const SRC = join(RACINE, 'functions-plateforme', 'src');
const fichiers = readdirSync(SRC).filter((f) => f.endsWith('.js'));
/** Code sans commentaires (// et /* *​/) ni textes entre guillemets : pour chercher des appels réels, pas des mots dans une explication. */
const code = (f) => lire(`functions-plateforme/src/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('Lecture seule vers n8n : seulement des requêtes GET', () => {
  test('le seul fichier qui parle à n8n est n8n.js, et il n\'emploie que le verbe GET', () => {
    for (const f of fichiers) {
      const c = code(f);
      const parle = /\bfetch\s*\(|fetchImpl\s*\(|https?\.request|XMLHttpRequest|axios|node-fetch|\bgot\s*\(|undici|\.request\s*\(/.test(c);
      assert.equal(parle, f === 'n8n.js', `${f} ${parle ? 'parle' : 'ne parle pas'} au réseau`);
    }
    const n8n = code('n8n.js');
    const verbes = [...n8n.matchAll(/method\s*:\s*['"`]([A-Za-z]+)['"`]/g)].map((m) => m[1]);
    assert.deepEqual(verbes, ['GET'], 'un seul appel réseau, en GET');
    assert.equal((n8n.match(/\bfetchImpl\s*\(/g) || []).length, 1, 'un seul point de sortie vers n8n');
  });
  test('aucun autre verbe HTTP nulle part dans le code des fonctions (POST, PUT, PATCH, DELETE, HEAD, OPTIONS)', () => {
    for (const f of fichiers) assert.ok(!/['"`](POST|PUT|PATCH|DELETE|HEAD|OPTIONS)['"`]|\.(post|put|patch|delete)\s*\(\s*['"`/]/i.test(code(f).replace(/\.delete\(\)/g, '')), f);
  });
  test('le code ne construit jamais de chemin de lancement ou de modification de n8n', () => {
    const n8n = code('n8n.js');
    assert.ok(!/\/run|\/activate|\/deactivate|\/retry|\/stop|\/transfer|\/credentials|\/users|\/variables/.test(n8n));
    const chemins = [...n8n.matchAll(/(?:lire|parcourir)\(\s*[`'"](\/[a-z/${}A-Z.]*)/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, ':id'));
    assert.deepEqual([...new Set(chemins)].sort(), ['/executions', '/executions/${encodeURIComponent', '/workflows']); // lecture de la liste des exécutions, d'une exécution, des workflows
  });
  test('l\'adresse de n8n est celle de la fiche de la maison (chantier 0, 25/11/2026 : https://hôte vérifié par reglages-maison.js) ; index.js n\'en passe pas d\'autre', () => {
    assert.ok(!/https?:\/\//.test(code('n8n.js').replace(/\/\/.*$/gm, '')), 'aucune adresse écrite dans n8n.js');
    assert.match(code('n8n.js'), /if \(!u\) throw new ErreurN8n\('injoignable'/, 'adresse absente : refus (n8n injoignable), jamais une adresse par défaut');
    assert.deepEqual(code('index.js').match(/\burl\s*:[^,}]*/g).map((x) => x.trim()), ["url: () => texteDe('n8n_url')"]);
  });
});

describe('Aucun secret dans le dépôt', () => {
  test('la clé n8n n\'est lue qu\'au moment d\'un appel (securite/cle-n8n.js, nom de l\'espace, 29/11/2026), jamais liée au déploiement, jamais écrite ni affichée', () => {
    const index = code('index.js');
    assert.ok(!/defineSecret/.test(index), 'plus aucune liaison au déploiement dans l\'immeuble');
    assert.match(index, /const lecteur = \(\) => creerLecteurN8nDiffere\(\{ lireCle: lireCleN8n, creer: \(cle\) => creerLecteurN8n\(\{ cle, url: \(\) => texteDe\('n8n_url'\) \}\), erreurCleAbsente: \(\) => new ErreurN8n\('refuse', TEXTE_CLE_ABSENTE\) \}\)/);
    // Un seul lecteur de la clé, partagé par les automatisations et la porte des workflows (lireSecret, au moment d'un appel).
    assert.equal((index.match(/creerLecteurCleApiN8n\(/g) || []).length, 1);
    assert.match(index, /creerGestionnairePortePlateforme\(\{ lireSecret: lireCleN8n \}\)/);
    for (const f of fichiers) assert.ok(!/console\.|logger\.\w+\([^)]*\bcle\b/.test(code(f)), `${f} n'affiche pas la clé`);
    assert.ok(!/process\.env/.test(code('n8n.js')));
  });
  test('aucun fichier de cette étape ne contient de clé, de jeton ou de clé privée', () => {
    const liste = [];
    const marcher = (d) => { for (const n of readdirSync(d)) { if (n === 'node_modules' || (n === 'serveur' && d.endsWith('functions-plateforme'))) continue; /* « serveur » : copie générée de functions/src, ignorée par git (MCP des clients) */ const c = join(d, n); statSync(c).isDirectory() ? marcher(c) : liste.push(c); } };
    marcher(join(RACINE, 'functions-plateforme'));
    for (const f of ['tests/_faux-n8n.js', 'docs/automatisations-n8n.md', 'docs/journal-chantier-14.md']) liste.push(join(RACINE, f));
    for (const c of liste) {
      if (c.endsWith('package-lock.json')) continue;
      let t; try { t = readFileSync(c, 'utf8'); } catch { continue; }
      assert.ok(!/-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20,}|github_pat_|AIza[0-9A-Za-z_-]{35}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(t), c);
    }
  });
});

describe('Cohérence : registre, règles, fonctions, déploiement', () => {
  test('le module « automatisations » du registre est celui que les fonctions cherchent, visible aussi chez Jérôme (plus réservé aux clients)', () => {
    assert.equal(MODULE_AUTOMATISATIONS, 'automatisations');
    const m = moduleDeclare('automatisations');
    assert.notEqual(m.reserveAuxClients, true);
    assert.ok(IDS_MODULES.includes('automatisations'));
    assert.ok(!IDS_MODULES.includes('journal'), 'l\'ancien identifiant n\'est plus un module : seulement un alias');
    assert.deepEqual(m.dependances, []);
    assert.deepEqual(m.outilsMcp, ['lister_propositions', 'lire_proposition', 'lister_automatisations', 'valider_proposition', 'refuser_proposition']);
    assert.deepEqual(m.ecrans.map((e) => e.route), ['automatisations/historique', 'automatisations/a-valider']);
  });
  test('les fonctions et l\'application lisent le champ « modules » de la même façon (nouvelle clé, ancienne clé « journal », conflits)', () => {
    const cas = [
      undefined, null, 'x', [], {}, { affaires: true },
      { automatisations: true }, { automatisations: false }, { automatisations: 'true' }, { automatisations: 1 }, { automatisations: null },
      { journal: true }, { journal: false }, { journal: 'true' }, { journal: null },
      { journal: true, automatisations: true }, { journal: true, automatisations: false }, { journal: false, automatisations: true },
      { journal: true, automatisations: null }, { journal: true, automatisations: 'oui' },
    ];
    for (const modules of cas) {
      const dansApp = modulesActifsDuClient({ modules }).actifs.includes('automatisations');
      assert.equal(moduleActif(modules), dansApp, JSON.stringify(modules));
    }
  });
  test('les collections du module sont exactement celles que les règles ferment à l\'écriture', () => {
    const m = moduleDeclare('automatisations');
    const regles = lire('firestore.plateforme.rules');
    const liste = regles.match(/collection in \[([^\]]*)\]/)[1].match(/'([a-z_]+)'/g).map((x) => x.replace(/'/g, ''));
    assert.deepEqual([...liste].sort(), [...m.collections].sort());
    assert.match(regles, /!collectionDuRdv\(collection\) && !collectionDuJournal\(collection\) && !collectionDuTableauDeBord\(collection\) && !collectionSansSuppression\(collection\) && !collectionDesDevis\(collection\) && roleDe\(client\) == 'editeur'/); // + les devis et leur compteur (24/10/2026, devis-regles.test.js) ; + le bordereau du module Devis (24/10/2026) : jamais supprimé
  });
  test('les fonctions n\'écrivent que dans les collections déclarées (et le signalement du serveur)', () => {
    const m = moduleDeclare('automatisations');
    const chemins = new Set();
    for (const f of fichiers.filter((x) => x !== 'espace.js')) for (const x of code(f).matchAll(/\$\{(?:racine|client)\}\/([a-z_]+)|clients\/\$\{client\}\/([a-z_]+)|`clients\/\$\{client\}\/([a-z_]+)/g)) chemins.add(x[1] || x[2] || x[3]);
    for (const c of chemins) assert.ok([...m.collections, 'membres'].includes(c), `collection inattendue : ${c}`);
  });
  test('étiquette n8n : 24 caractères au plus, donc identifiant de client de 17 caractères au plus pour ce module', () => {
    assert.equal(LONGUEUR_MAX_ETIQUETTE_N8N, 24);
    assert.equal(PREFIXE_ETIQUETTE, 'client-');
    assert.equal(LONGUEUR_MAX_IDENTIFIANT_AUTOMATISATIONS, 17);
    assert.equal(`${PREFIXE_ETIQUETTE}${'a'.repeat(17)}`.length, 24);
    assert.ok(MOTIF_IDENTIFIANT_CLIENT.test('a'.repeat(40)), 'les identifiants de clients vont jusqu\'à 40');
  });
  test('les fonctions sont dans leur propre dossier, versions figées, Node 22, région de Paris', () => {
    const p = JSON.parse(lire('functions-plateforme/package.json'));
    assert.equal(p.engines.node, '22');
    for (const v of Object.values(p.dependencies)) assert.match(v, /^\d+\.\d+\.\d+$/);
    assert.deepEqual(Object.keys(p.dependencies).sort(), ['@google-cloud/secret-manager', '@modelcontextprotocol/sdk', '@sparticuz/chromium', 'firebase-admin', 'firebase-functions', 'puppeteer-core', 'zod']); // + Chromium pour le PDF des devis (puppeteer-core, @sparticuz/chromium : mêmes versions que chez Jérôme) ; + le MCP des clients (mcpclients) ; secret-manager : l'adresse et le secret du webhook « Préparer l'e-mail », lus à l'exécution
    assert.equal((code('index.js').match(/region:\s*REGION/g) || []).length, 15); // + le tampon de version horaire (tamponVersion, 28/11/2026, Console phase 2) ; + la fonction planifiée et l'adresse des réponses par SMS du module Rendez-vous (rdvEnvoiPlanifie, rdvReponseSms) ; + la porte des workflows (31/10/2026) ; + deux jeux d'options de l'onglet « Documents » (dépôt, lien et suppression) ; trois du PDF des devis (devisPdf, devisPdfLien, devisPdfAuto) + trois du journal + mcpclients + espaceReglages + les options communes des quatre fonctions de devis
    assert.match(code('index.js'), /REGION = 'europe-west9'/);
    assert.match(code('index.js'), /schedule: '0 \* \* \* \*'/);
  });
  test('seule la copie et le renommage touchent à Firestore pour écrire ; l\'écran n\'écrit jamais lui-même', () => {
    for (const f of readdirSync(join(RACINE, 'js/modules/automatisations'))) {
      const t = lire(`js/modules/automatisations/${f}`).replace(/\/\/.*$/gm, '');
      assert.ok(!/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\b/.test(t), `${f} écrit dans Firestore`);
    }
  });
});

describe('Les fonctions se chargent comme Firebase les chargera', () => {
  test('trente-deux fonctions (dont les cinq du module Rendez-vous (état du branchement, envoi de SMS, filet planifié toutes les 15 minutes, réponses par SMS, saisie de la connexion réservée à Jérôme),  les quatre des fichiers de l\'onglet « Documents »,  les trois du PDF des devis, les neuf opérations de devis (dont « marquer comme test »), les deux de « Préparer l\'e-mail » et la vérification du déploiement), région de Paris, planifiée toutes les heures, clé n8n lue à l\'appel (aucune liaison au déploiement, 29/11/2026), aucun secret pour « renommer »', async () => {
    process.env.GCLOUD_PROJECT ??= 'demo-chevalier-ia-os';
    const m = await import('../functions-plateforme/src/index.js');
    assert.deepEqual(Object.keys(m).sort(), ['automatisationsCopieHoraire', 'automatisationsDecider', 'automatisationsRafraichir', 'automatisationsRenommer', 'deploiementVerifier', 'devisArchiver', 'devisChangerStatut', 'devisChoisirAffaire', 'devisEnregistrerEnvoi', 'devisFinaliser', 'devisMarquerTest', 'devisModifierDestinataires', 'devisNouvelleVersion', 'devisPdf', 'devisPdfAuto', 'devisPdfLien', 'devisPreparerEmail', 'devisPreparerEmailEtat', 'devisSupprimer', 'documentDeposer', 'documentLien', 'documentRenommer', 'documentSupprimer', 'espaceReglages', 'mcpclients', 'modeTestSupprimer', 'porte', 'rdvConnexionSms', 'rdvEnvoiPlanifie', 'rdvEnvoyer', 'rdvEtat', 'rdvReponseSms', 'tamponVersion', 'villageOr']); // + tamponVersion (28/11/2026) : tampon de version horaire
    for (const f of Object.values(m)) assert.deepEqual(f.__endpoint.region, ['europe-west9']);
    assert.equal(m.automatisationsCopieHoraire.__endpoint.scheduleTrigger.schedule, '0 * * * *');
    assert.equal(m.automatisationsCopieHoraire.__endpoint.secretEnvironmentVariables, undefined); // clé lue à l'appel (cle-n8n.js)
    assert.equal(m.automatisationsRafraichir.__endpoint.secretEnvironmentVariables, undefined);
    assert.equal(m.automatisationsRenommer.__endpoint.secretEnvironmentVariables, undefined);
    // La porte des workflows des clients (31/10/2026) : HTTPS public côté Google (la vraie porte est la clé), clé n8n lue à l'appel (29/11/2026), compte des PDF.
    const po = m.porte.__endpoint;
    assert.ok(po.httpsTrigger, 'fonction HTTPS');
    assert.equal(po.secretEnvironmentVariables, undefined);
    assert.equal(po.serviceAccountEmail, compteDeService('devis-pdf')); // chantier 0 : « devis-pdf@ », complété avec le projet au déploiement
    assert.equal(po.maxInstances, 3);
    // Mon espace (2.10.0) : compte dédié (à créer avant le déploiement), 5 instances au plus, aucun secret
    const e = m.espaceReglages.__endpoint;
    assert.equal(e.serviceAccountEmail, compteDeService('espace-reglages'));
    assert.equal(e.maxInstances, 5);
    assert.equal(e.secretEnvironmentVariables, undefined);
    assert.ok(e.callableTrigger, 'fonction appelable');
    // Devis (24/10/2026) : fonctions appelables, aucun secret LIÉ au déploiement (« Préparer l'e-mail » lit les siens à l'exécution dans Secret Manager ; le POST vers n8n est dans serveur/, hors de ce dossier), aucun compte de service nouveau (le compte par défaut suffit)
    for (const nom of ['automatisationsDecider', 'devisFinaliser', 'devisChangerStatut', 'devisNouvelleVersion', 'devisArchiver', 'devisSupprimer', 'devisEnregistrerEnvoi', 'devisModifierDestinataires', 'devisMarquerTest', 'devisChoisirAffaire', 'modeTestSupprimer', 'devisPreparerEmail', 'devisPreparerEmailEtat']) {
      const d = m[nom].__endpoint;
      assert.ok(d.callableTrigger, `${nom} : fonction appelable`);
      assert.equal(d.secretEnvironmentVariables, undefined, `${nom} : aucun secret`);
      assert.ok(d.serviceAccountEmail === undefined || d.serviceAccountEmail?.constructor?.name === 'ResetValue', `${nom} : aucun compte de service nouveau à créer avant le déploiement (compte par défaut)`);
      assert.equal(d.maxInstances, 5, nom);
    }
    // PDF des devis chez les clients : compte de service dédié (à créer avant le déploiement : docs/pdf-clients.md), AUCUN secret déclaré, 2 instances au plus pour la fabrication.
    for (const nom of ['devisPdf', 'devisPdfLien', 'devisPdfAuto']) {
      const d = m[nom].__endpoint;
      assert.equal(d.serviceAccountEmail, compteDeService('devis-pdf'), nom);
      assert.equal(d.secretEnvironmentVariables, undefined, `${nom} : aucun secret`);
    }
    assert.ok(m.devisPdf.__endpoint.callableTrigger && m.devisPdfLien.__endpoint.callableTrigger, 'devisPdf et devisPdfLien : fonctions appelables');
    // Onglet « Documents » (28/10/2026) : même compte que les PDF, aucun secret ; le dépôt (fichier en base64) a plus de mémoire et de temps, 2 instances au plus.
    for (const nom of ['documentDeposer', 'documentLien', 'documentRenommer', 'documentSupprimer']) {
      const d = m[nom].__endpoint;
      assert.ok(d.callableTrigger, `${nom} : fonction appelable`);
      assert.equal(d.serviceAccountEmail, compteDeService('devis-pdf'), nom);
      assert.equal(d.secretEnvironmentVariables, undefined, `${nom} : aucun secret`);
    }
    assert.equal(m.documentDeposer.__endpoint.availableMemoryMb, 1024);
    assert.equal(m.documentDeposer.__endpoint.timeoutSeconds, 300);
    assert.equal(m.documentDeposer.__endpoint.maxInstances, 2);
    assert.equal(m.devisPdfAuto.__endpoint.eventTrigger.eventFilterPathPatterns.document, 'clients/{client}/devis_devis/{devisId}');
    assert.equal(m.devisPdfAuto.__endpoint.maxInstances, 2);
    // Déploiement (25/10/2026) : fonction appelable, AUCUN secret déclaré (un secret absent ferait échouer le déploiement de toutes les fonctions), compte par défaut.
    const dep = m.deploiementVerifier.__endpoint;
    assert.ok(dep.callableTrigger, 'deploiementVerifier : fonction appelable');
    assert.equal(dep.secretEnvironmentVariables, undefined, 'deploiementVerifier : aucun secret');
    assert.ok(dep.serviceAccountEmail === undefined || dep.serviceAccountEmail?.constructor?.name === 'ResetValue', 'deploiementVerifier : compte par défaut');
  });
  test('Mon espace (2.10.0) ne change AUCUNE règle de sécurité : un navigateur n\'écrit toujours ni la marque, ni les membres, ni la fiche du client, ni Storage', () => {
    const f = lire('firestore.plateforme.rules');
    assert.match(f, /match \/marques\/\{client\} \{\s*allow get: if resource\.data\.get\('actif', false\) == true;\s*allow list, write: if false;/);
    assert.match(f, /match \/clients\/\{client\}\/membres\/\{email\} \{[^}]*allow write: if false;/);
    assert.match(f, /match \/clients\/\{client\} \{[^}]*allow list, write: if false;/);
    assert.match(lire('storage.plateforme.rules'), /match \/marques\/\{client\}\/\{fichier=\*\*\} \{\s*allow get: if true;\s*allow list, write: if false;/);
    const index = code('index.js');
    assert.doesNotMatch(index.slice(index.indexOf('export const espaceReglages'), index.indexOf('const OPTIONS_DEVIS')), /secrets:/);
  });
});
