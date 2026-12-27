// PR 7b du Courrier : la lecture des factures venues de Courrier (functions/src/base/lecture-courrier.js, migration 058). Ce fichier prouve ce qui se joue SANS base : refus avant la base,
// planificateur, routine inerte, interrupteur réservé à Jérôme, et les corrections de la relecture de la PR 927 (PDF piégé, entités, devises). Les courses (7b.14, 7b.15), la lecture de bout en
// bout et l'écriture se prouvent contre un vrai PostgreSQL par outils/base/tester-lecture.mjs et outils/base/tests/60_lecture_courrier.sql. Aucun appel réseau, exemples inventés.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { creerServiceLecture, ligneDeJournalLecture, nomSecretLecture, ACTIONS_LECTURE, ESSAIS_MAX, LECTURES_PAR_PASSAGE, LECTURES_EN_PARALLELE } from '../functions/src/base/lecture-courrier.js';
import { completer, completerRemplacement, remplacable } from '../functions/src/base/relecture-facture.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { ROLES, PAR_OU, UTILISATEUR_ROBOT_LECTURE, ConfigurationAbsente, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { decoderEntites } from '../functions/src/base/lecture-factures/xml-sur.js';
import { analyserFichier, FORMATS } from '../functions/src/base/lecture-factures/format.js';
import { creerClientIA } from '../functions/src/base/lecture-factures/client-ia.js';
import { lireFacture, MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES, MOTEUR_PDF_TEXTE, MOTEUR_PDF_NATIF, TOLERANCE_EUROS, defautsLecture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { texteEuros } from '../functions/src/base/lecture-factures/conversion.js';
import { tableauCandidat } from '../outils/lecture-factures/banc.js';
import { LECTURES_IA_PAR_JOUR, MESSAGE_ALERTE_LIMITE } from '../functions/src/base/lecture-limite.js';
import { validerReglagesMaison } from '../functions/src/securite/reglages-maison.js';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import { principal as creerAlerte } from '../scripts/maison/alerte-limite-lecture.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

/** Une base qui ne doit JAMAIS être ouverte : toute lecture de configuration ou connexion fait échouer le test. */
const interdite = { touche: 0 };
const lireConfigurationInterdite = async () => { interdite.touche += 1; throw new Error('la configuration ne devait pas être lue'); };
const ouvrirInterdite = async () => { interdite.touche += 1; throw new Error('la base ne devait pas être ouverte'); };
const serviceInterdit = () => creerServiceLecture({ lireConfiguration: lireConfigurationInterdite, ouvrirConnexion: ouvrirInterdite, stockage: { lire: async () => null }, lireSecret: async () => 'x', modele: 'exemple/modele' });
const FICHE = '11111111-1111-4111-8111-111111111111';
const ACTION = 'achats_lancer_lecture_courrier';

describe('PR 7b : l\'action de l\'écran', () => {
  test('7b.13 l\'action est refusée à n8n, aux assistants et aux robots AVANT la base ; demande invalide refusée avant la base', async () => {
    const s = serviceInterdit();
    assert.deepEqual(s.actions, [ACTION]);
    assert.deepEqual(ACTIONS_LECTURE, [ACTION]);
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'routine', undefined]) {
      await assert.rejects(s.executer({ voie, email: 'jerome@exemple.test' }, { action: ACTION, fiche_id: FICHE }), (e) => e.statut === 403 && e.code === 'voie_refusee', `voie ${voie}`);
    }
    const ecran = { voie: 'navigateur', email: 'lea@exemple.test' };
    await assert.rejects(s.executer(ecran, { action: 'autre', fiche_id: FICHE }), (e) => e.statut === 404);
    await assert.rejects(s.executer(ecran, { action: ACTION }), (e) => e.statut === 400);
    await assert.rejects(s.executer(ecran, { action: ACTION, fiche_id: 'pas-un-uuid' }), (e) => e.statut === 400);
    await assert.rejects(s.executer(ecran, { action: ACTION, fiche_id: FICHE, espace: 'esp-b' }), (e) => e.statut === 400, 'jamais un espace venu de la demande');
    await assert.rejects(s.executer({ voie: 'navigateur', email: '' }, { action: ACTION, fiche_id: FICHE }), (e) => e.statut === 403);
    assert.equal(interdite.touche, 0, 'ni configuration lue ni base ouverte');
  });

  test('070 « relire » : réservée à l\'administrateur par l\'écran ; client éditeur, lecteur, bot et assistants refusés AVANT la base ; seul `true` est accepté', async () => {
    const s = creerServiceLecture({ lireConfiguration: lireConfigurationInterdite, ouvrirConnexion: ouvrirInterdite, stockage: { lire: async () => null }, lireSecret: async () => 'x', comptesRelecture: ['admin@exemple.test'] });
    const demande = { action: ACTION, fiche_id: FICHE, relire: true };
    for (const email of ['editeur@exemple.test', 'lecteur@exemple.test', 'bot@exemple.test']) {
      await assert.rejects(s.executer({ voie: 'navigateur', email }, demande), (e) => e.statut === 403 && e.code === 'relecture_reservee', email);
    }
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_lecture']) {
      await assert.rejects(s.executer({ voie, email: 'admin@exemple.test' }, demande), (e) => e.code === 'voie_refusee', voie);
    }
    await assert.rejects(serviceInterdit().executer({ voie: 'navigateur', email: 'admin@exemple.test' }, demande), (e) => e.code === 'relecture_reservee', 'liste vide = personne');
    for (const relire of [false, 'oui', 1]) await assert.rejects(s.executer({ voie: 'navigateur', email: 'admin@exemple.test' }, { ...demande, relire }), (e) => e.statut === 400);
    assert.equal(interdite.touche, 0);
    assert.match(lire('functions/src/index.js'), /comptesRelecture: COMPTES_BASE/);
  });

  test('070 un relevé déjà là n\'est jamais perdu : la relecture n\'envoie que ce qu\'elle a lu, posé par-dessus l\'ancienne analyse', () => {
    const ancienneAnalyse = { garde: 1, eco_unitaires: { 1: 0.5 }, prix_catalogue: { 1: 12 }, regle_fournisseur: 'ancienne' };
    const ajout = completer(ancienneAnalyse, { bons: [{ numero: '1' }], lignes_lues: [100], regle_fournisseur: null }, { le: 'L', scan: 'S' });
    assert.deepEqual(Object.keys(ajout).sort(), ['bons', 'lignes_lues', 'relecture']);
    assert.deepEqual({ ...ancienneAnalyse, ...ajout }, { ...ancienneAnalyse, bons: [{ numero: '1' }], lignes_lues: [100], relecture: { le: 'L', scan: 'S' } });
    assert.equal(completer({ bons: [{ numero: '1' }], lignes_lues: [100] }, { bons: [{ numero: '1' }], lignes_lues: [100] }, { le: 'L', scan: 'S' }), null, 'rien de plus');
  });

  test('072 les lignes ne se remplacent que si les anciennes ne font pas le HT, les nouvelles le font, et numéro, date, fournisseur, type et totaux concordent', () => {
    const affiche = { numero: 'F-1', date_facture: '2026-04-30', fournisseur: 'Fournisseur Inventé', montant_ht: '100.00', montant_tva: '20.00', montant_ttc: '120.00', type_document: 'facture', extraction: {} };
    const anciennes = [{ position: 1, montant_ht: '90.00' }];
    const nouvelle = (scan = {}, lignes = [{ montant_ht: 90 }, { montant_ht: 10 }]) => ({ scan: { ...affiche, montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: {}, ...scan }, lignes });
    assert.equal(remplacable(nouvelle(), affiche, anciennes), true);
    assert.equal(remplacable(nouvelle(), affiche, [{ montant_ht: '100.00' }]), false, 'les anciennes font déjà le HT');
    assert.equal(remplacable(nouvelle(), affiche, [{ montant_ht: '99.98' }]), false, 'dans la tolérance : rien à corriger');
    assert.equal(remplacable(nouvelle({}, [{ montant_ht: 95 }]), affiche, anciennes), false, 'les nouvelles ne font pas le HT');
    for (const [quoi, change] of Object.entries({ numero: { numero: 'F-2' }, date: { date_facture: '2026-05-01' }, fournisseur: { fournisseur: 'Autre' }, type: { type_document: 'avoir' },
      ht: { montant_ht: 99 }, tva: { montant_tva: 19 }, ttc: { montant_ttc: 119 } })) assert.equal(remplacable(nouvelle(change), affiche, anciennes), false, quoi);
    const avecSiren = { ...affiche, extraction: { fournisseur: { siren: '111111111' } } };
    assert.equal(remplacable(nouvelle({ fournisseur: 'Autre nom', extraction: { fournisseur: { siren: '111111111' } } }), avecSiren, anciennes), true, 'même SIREN');
    assert.equal(remplacable(nouvelle({ extraction: { fournisseur: { siren: '222222222' } } }), avecSiren, anciennes), false, 'SIREN différent');
    assert.deepEqual(completerRemplacement({ lignes_lues: [1] }, { le: 'L', scan: 'S', avant: 1, apres: 2 }),
      { bons: null, prix_catalogue: null, eco_unitaires: null, lignes_lues: [1], relecture: { le: 'L', scan: 'S', lignes_remplacees: { avant: 1, apres: 2 } } }, 'aucun ancien relevé par position ne survit');
  });

  test('7b.13 ce n\'est pas un outil MCP, et ni « Valider » (tri) ni la porte d\'Achats n\'appellent la lecture', () => {
    const dossiers = ['functions/src/mcp', 'functions/src/base/assistant-achats.js', 'functions/src/base/assistant-courrier.js'];
    const tous = [];
    const parcourir = (c) => { for (const e of readdirSync(c, { withFileTypes: true })) { const p = join(c, e.name); if (e.isDirectory()) parcourir(p); else if (e.name.endsWith('.js')) tous.push(p); } };
    for (const d of dossiers) { const chemin = fileURLToPath(new URL(d, racine)); try { if (d.endsWith('.js')) tous.push(chemin); else parcourir(chemin); } catch { /* dossier absent */ } }
    for (const f of tous) assert.ok(!/achats_lancer_lecture_courrier|lecture-courrier/.test(readFileSync(f, 'utf8')), `${f} : la lecture n'est pas un outil MCP`);
    for (const f of ['functions/src/base/courrier-actions.js', 'functions/src/base/achats-pont-courrier.js']) {
      const t = lire(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.ok(!/lecture-courrier|lecture-factures|creerServiceLecture|\.routine\(|traiter\(/.test(t), `${f} n'appelle jamais la lecture (7b.13)`);
    }
  });

  test('7b.11 la voie robot_lecture : rôle et « par où » écrits dans le code, jamais lus dans une requête ; aucune entrée HTTP ne la rend', () => {
    assert.equal(ROLES.robot_lecture, 'robot_lecture');
    assert.equal(PAR_OU.robot_lecture, 'robot:lecture');
    assert.equal(UTILISATEUR_ROBOT_LECTURE, 'robot:lecture');
    const porte = lire('functions/src/base/porte-base.js');
    const ident = porte.slice(porte.indexOf('async function identifier'), porte.indexOf('async function identifier') + 2500);
    assert.ok(!/robot_lecture|robot_courrier/.test(ident), 'identifier ne rend jamais une voie de robot');
    assert.ok(Object.isFrozen(ROLES) && Object.isFrozen(PAR_OU));
  });

  test('7b.11 la routine passe toutes les 2 minutes (07/12/2026 : « + Facture » passe par elle), un seul exemplaire, déclarée réservée à Jérôme ; au plus 30 scans dont 10 en même temps, 3 essais', () => {
    const index = lire('functions/src/index.js');
    const m = /export const achatsLireFacturesCourrier = onSchedule\(\s*\{([^}]*)\}/.exec(index);
    assert.ok(m, 'la fonction planifiée existe');
    assert.match(m[1], /schedule: '\*\/2 \* \* \* \*'/);
    assert.match(m[1], /maxInstances: 1/);
    assert.match(m[1], /concurrency: 1/);
    assert.match(lire('tests/ecarts-fonctions.test.js'), /achatsLireFacturesCourrier:/);
    assert.match(lire('.github/A-FAIRE.md'), /achatsLireFacturesCourrier|Courrier V1, PR 7b/);
    assert.match(m[1], /memory: '2GiB'/);
    assert.equal(LECTURES_PAR_PASSAGE, 30);
    assert.equal(LECTURES_EN_PARALLELE, 10);
    assert.equal(ESSAIS_MAX, 3);
    assert.ok(!/defineSecret|secrets:/.test(index.slice(index.indexOf('achatsLireFacturesCourrier') - 200, index.indexOf('achatsLireFacturesCourrier') + 600)), 'secret lu à l\'exécution, jamais defineSecret');
    assert.equal(nomSecretLecture('exemple1'), 'EXEMPLE1_OPENROUTER_ACHATS');
    assert.equal(nomSecretLecture('maison-exemple'), 'MAISONEXEMPLE_OPENROUTER_ACHATS');
  });
});

describe('PR 7b : routine inerte', () => {
  const sansErreur = async (options) => {
    const journal = [];
    const s = creerServiceLecture({ stockage: { lire: async () => null }, lireSecret: async () => 'x', modele: 'exemple/modele', journal: (e) => journal.push(e), ...options });
    const bilan = await s.routine();
    return { bilan, journal };
  };

  test('7b.16 sans base (configuration absente), tables ou rôle absents (migration pas appliquée), sans modèle : fin sans erreur, une ligne « lecture : rien à lire »', async () => {
    const a = await sansErreur({ lireConfiguration: async () => { throw new ConfigurationAbsente('absente'); }, ouvrirConnexion: ouvrirInterdite });
    assert.equal(a.bilan.rien, true); assert.equal(a.bilan.motif, 'pas_branchee');
    assert.equal(a.journal.length, 1); assert.equal(a.journal[0].message, 'lecture : rien à lire');
    const config = { espace: 'esp-a', bucket: 'b' };
    for (const code of ['42P01', '22023', '42704', '42501']) {
      const r = await sansErreur({ lireConfiguration: async () => config, ouvrirConnexion: async () => ({ interroger: async (sql) => { if (/set local role/.test(sql) || /from public/.test(sql)) { const e = new Error('absent'); e.code = code; throw e; } return { rows: [] }; }, liberer() {} }) });
      assert.equal(r.bilan.rien, true, code); assert.equal(r.bilan.motif, 'pas_installe'); assert.equal(r.journal.at(-1).message, 'lecture : rien à lire');
    }
    const m = await sansErreur({ lireConfiguration: async () => config, ouvrirConnexion: ouvrirInterdite, modele: '' });
    assert.equal(m.bilan.motif, 'modele_non_choisi');
  });

  test('7b.16 un scan à lire que rien ne vient perturber : une transaction par scan et par étape, rien en parallèle d\'un appel IA (voir tester-lecture.mjs) ; la ligne de journal ne porte aucune donnée', () => {
    const l = JSON.parse(ligneDeJournalLecture({ action: 'lecture_planifiee', statut: 'ok', message: 'lecture : rien à lire', motif: 'aucun_scan', fiche: 'secret', facture: 'x' }));
    assert.deepEqual(Object.keys(l).sort(), ['action', 'message', 'motif', 'severity', 'statut']);
  });

  test('un modèle principal vide refuse la lecture avec une erreur claire (arrêt d\'urgence)', async () => {
    await assert.rejects(lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'x'.repeat(60) }) }, modele: '', client: { completer: async () => { throw new Error('ne doit pas être appelé'); } } }), /Modèle de lecture non choisi/);
  });
});

describe('Lecture des factures sans n8n (26/12/2026, migration 217)', () => {
  const service = () => creerServiceAchatsBase({ lireConfiguration: lireConfigurationInterdite, ouvrirConnexion: ouvrirInterdite, estCompteAutorise: async () => true, comptesEssai: ['jerome@exemple.test'] });

  test('RN8N-3 le réglage du moteur n\'existe plus (même pour l\'administrateur) et reste interdit à n8n par /rpc', async () => {
    interdite.touche = 0;
    await assert.rejects(service().executer({ voie: 'navigateur', email: 'jerome@exemple.test' }, { action: 'regler_lecture_factures_moteur', moteur: 'notre_code' }), (e) => e.statut === 404 || e.statut === 400);
    assert.ok(RPC_INTERDITES_N8N.includes('regler_lecture_factures_moteur'));
    assert.equal(interdite.touche, 0);
  });

  test('RN8N-4 verrou : ni l\'adresse d\'ajout ni « n8n » comme moteur de lecture ne reviennent dans l\'écran ou le serveur ; le serveur ne lit plus le réglage', () => {
    const fautifs = [];
    const parcourir = (c) => { for (const e of readdirSync(c, { withFileTypes: true })) { const p = join(c, e.name); if (e.isDirectory()) parcourir(p); else if (e.name.endsWith('.js') && /ajoutFacture|moteur_lecture_factures|reglages_lecture_factures|moteur[^\n]{0,40}'n8n'|'n8n'[^\n]{0,40}moteur/.test(readFileSync(p, 'utf8'))) fautifs.push(p); } };
    parcourir(fileURLToPath(new URL('js', racine)));
    parcourir(fileURLToPath(new URL('functions/src', racine)));
    assert.deepEqual(fautifs, []);
  });
});

describe('Sans n8n : la facture attend, puis est lue (26/12/2026)', () => {
  const octets = pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR' });
  const BONNE = JSON.stringify({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }] });
  const SCAN_ATTENTE = { id: 's1', facture_id: FICHE, fichier_path: 'courrier/1', piece_jointe: 'x' };
  const ECRAN = { voie: 'navigateur', email: 'lea@exemple.test' };
  const monter = ({ secret, repondre = () => ({ texte: BONNE }) }) => {
    const reserves = []; const ecrits = []; const journal = []; const fichiers = new Map();
    const ouvrirConnexion = async () => ({ liberer() {}, async interroger(sql, v = []) {
      if (sql.includes('order by s.rang limit $1')) return { rows: [SCAN_ATTENTE] };
      if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
      if (sql.includes('as lue')) return { rows: [{ lue: false }] };
      if (sql.includes('statut_de_facture')) return { rows: [{ statut: 'a_valider' }] };
      if (sql.includes('s.facture_id = $1') || sql.includes('courriel:courrier')) return { rows: [SCAN_ATTENTE] };
      if (sql.includes("'commencee'")) reserves.push(v[0]);
      if (sql.includes("'lecture:courrier', $1")) ecrits.push(v[0]);
      return { rows: [] };
    } });
    const stockage = {
      lire: async (b, nom) => (nom.startsWith('lecture-factures/') ? (fichiers.has(nom) ? { contenu: fichiers.get(nom) } : null) : { contenu: Buffer.from(octets) }),
      ecrire: async (b, nom, contenu) => { fichiers.set(nom, contenu); },
    };
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => secret(), creerClient: () => ({ completer: async () => repondre() }),
      modele: 'exemple/m', journal: (e) => journal.push(e), delaiRepriseBaseMs: 1 });
    return { s, reserves, ecrits, journal };
  };

  test('RN8N-9 sans clé, la facture attend (aucun essai consommé) et l\'état dit « cle_absente » ; la clé posée, elle est lue', async () => {
    let cle = '';
    const m = monter({ secret: () => cle });
    await m.s.routine();
    assert.deepEqual([m.reserves.length, m.ecrits.length], [0, 0]);
    assert.ok(m.journal.some((e) => e.code === 'lecture_impossible' && e.motif === 'cle_absente'));
    assert.equal((await m.s.executer(ECRAN, { action: ACTION, etat: true })).raison, 'cle_absente');
    cle = 'x';
    assert.equal('raison' in (await m.s.executer(ECRAN, { action: ACTION, etat: true })), false);
    await m.s.routine();
    assert.deepEqual([m.reserves.length, m.ecrits.length], [1, 1]);
  });

  test('RN8N-10 un refus du service pendant la lecture demandée à l\'écran : 503 « lecture_refusee », aucune lecture écrite', async () => {
    for (const statut of [401, 402, 404]) {
      const m = monter({ secret: () => 'x', repondre: () => { throw Object.assign(new Error('refus'), { statut }); } });
      await assert.rejects(m.s.executer(ECRAN, { action: ACTION, fiche_id: FICHE }), (e) => e.statut === 503 && e.code === 'lecture_refusee', String(statut));
      assert.equal(m.ecrits.length, 0);
    }
  });
});

describe('PR 7b : corrections de la relecture de la PR 927', () => {
  const TEXTE = 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR';

  test('bombe : seules les pièces .xml de 2 Mo au plus sont recopiées (une pièce de 30 Mo une fois décompressée n\'est pas gardée)', async () => {
    const octets = pdf({ texte: TEXTE, joints: [{ nom: 'bombe.xml', contenu: '0'.repeat(30 * 1024 * 1024), compresse: true }, { nom: 'factur-x.xml', contenu: xmlFacturX('en16931') }, { nom: 'image.png', contenu: 'pas un xml' }] });
    assert.ok(octets.byteLength < 200_000, 'le PDF piégé est petit (compressé)');
    const lu = await lirePdf(octets);
    assert.deepEqual(lu.joints.map((j) => j.nom), ['factur-x.xml']);
    const r = await analyserFichier({ nom: 'f.pdf', octets });
    assert.equal(r.format, FORMATS.FACTURX);
  });

  test('temps borné : un PDF trop long à lire est abandonné (Promise.race), un PDF abîmé détruit sa tâche', async () => {
    const src = lire('functions/src/base/lecture-factures/pdf.js');
    assert.match(src, /Promise\.race/); assert.match(src, /PDF trop long à lire/); assert.match(src, /delaiMs/);
    await assert.rejects(lirePdf(new TextEncoder().encode('%PDF-1.7 abîmé')), (e) => e instanceof Error);
  });

  test('les entités standard et numériques sont décodées par nos soins ; une entité inconnue reste intacte', () => {
    assert.equal(decoderEntites('Dupont &amp; Fils &lt;SARL&gt; &quot;A&quot; l&apos;ouvrier &#233;t&#xE9;'), 'Dupont & Fils <SARL> "A" l\'ouvrier été');
    assert.equal(decoderEntites('&secret; &#0; &#99999999; &amp;amp;'), '&secret; &#0; &#99999999; &amp;');
    const xml = xmlFacturX('en16931').replace('Fournisseur Exemple SARL', 'Dupont &amp; Fils &#233;tablissements');
    assert.equal(lireFacturX(xml).entete.fournisseur, 'Dupont & Fils établissements');
  });

  test('un champ répété en deux devises : celui de la devise de la facture, sinon le premier', () => {
    const base = xmlFacturX('en16931');
    const xml = base.replace(/<ram:TaxTotalAmount[^>]*>[^<]*<\/ram:TaxTotalAmount>/, '<ram:TaxTotalAmount currencyID="USD">99</ram:TaxTotalAmount><ram:TaxTotalAmount currencyID="EUR">20</ram:TaxTotalAmount>');
    assert.notEqual(xml, base, 'le XML d\'essai a bien un TaxTotalAmount');
    assert.equal(lireFacturX(xml).entete.total_tva, 20);
    const sans = xml.replace('currencyID="EUR"', 'currencyID="GBP"');
    assert.equal(lireFacturX(sans).entete.total_tva, 99);
  });

  test('un XML joint douteux (DTD) ne fait pas refuser le PDF lisible : XML ignoré, PDF lu, avertissement', async () => {
    const piege = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY s SYSTEM "http://exemple.test/v">]><a>&s;</a>';
    const r = await analyserFichier({ nom: 'f.pdf', octets: pdf({ texte: TEXTE, joints: [{ nom: 'factur-x.xml', contenu: piege }] }) });
    assert.equal(r.format, FORMATS.PDF_TEXTE);
    assert.equal(r.xml_ignore.code, 'xml_piege');
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: TEXTE, joints: [{ nom: 'factur-x.xml', contenu: piege }] }) }, modele: 'exemple/m',
      client: { completer: async () => ({ texte: JSON.stringify({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', quantite: 1 }] }), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: 'g1' }) } });
    assert.equal(lu.ok, true);
    assert.deepEqual(lu.avertissements, ['xml_ignore:xml_piege']);
  });

  test('le client IA demande data_collection = deny, rend l\'identifiant et le modèle de l\'appel ; le coût en euros dit « moins de 0,0001 € » et « connu pour N sur M »', async () => {
    let corps = null;
    const client = creerClientIA({ cle: 'cle-fausse', fetchImpl: async (u, o) => { corps = JSON.parse(o.body); return { ok: true, json: async () => ({ id: 'gen-1', model: 'exemple/modele', choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.00001 } }) }; } });
    const r = await client.completer({ modele: 'exemple/modele', messages: [] });
    assert.deepEqual(corps.provider, { data_collection: 'deny' });
    assert.deepEqual([r.id, r.modele], ['gen-1', 'exemple/modele']);
    assert.match(texteEuros(0.00001), /^moins de 0,0001 €/);
    const t = tableauCandidat({ libelle: 'X', modele: 'm' }, [{ fichier: 'a.pdf', format: 'pdf_texte', erreur: null, champs_justes: 1, champs_total: 1, lignes_justes: 0, lignes_total: 0, temps_ms: 1000, cout_dollars: 0.5 }, { fichier: 'b.pdf', format: 'pdf_texte', erreur: null, champs_justes: 1, champs_total: 1, lignes_justes: 0, lignes_total: 0, temps_ms: 1000, cout_dollars: null }]);
    assert.match(t, /connu pour 1 factures sur 2/);
  });

  test('fast-xml-parser : une seule copie, version 5.12.1', () => {
    assert.match(lire('functions/package.json'), /"fast-xml-parser": "5\.12\.1"/);
    const verrou = JSON.parse(lire('functions/package-lock.json'));
    assert.deepEqual(Object.keys(verrou.packages).filter((k) => k.endsWith('node_modules/fast-xml-parser')), ['node_modules/fast-xml-parser']);
    assert.equal(verrou.packages['node_modules/fast-xml-parser'].version, '5.12.1');
  });
});

describe('PR 7b : mise en forme de la lecture', () => {
  test('7b.1 une lecture donne un scan et des lignes valides pour la base ; un montant négatif fait un avoir ; rien n\'est inventé', () => {
    const f = mettreEnForme({ fournisseur: 'Fournisseur Exemple', numero: 'FA-1', date: '2026-02-30', total_ht: -100, total_tva: -20, total_ttc: -120, siret: '123 456 782 00010',
      lignes: [{ designation: 'Tube', quantite: '10', unite: 'm', total_ht: 60 }, { designation: '   ' }, { quantite: 1 }] });
    assert.equal(f.scan.type_document, 'avoir');
    assert.equal(f.scan.montant_ttc, 120);
    assert.equal(f.scan.date_facture, null, 'date impossible : null, jamais inventée');
    assert.equal(f.scan.extraction.fournisseur.siret, '12345678200010');
    assert.equal(f.scan.extraction.fournisseur.siren, '123456782');
    assert.equal(f.lignes.length, 1);
    assert.equal(f.lignes[0].quantite, 10);
  });
});

describe('Le fournisseur n\'est jamais l\'entreprise de l\'espace', () => {
  const ESPACE = { siren: '123456782', siret: '12345678200010', noms: ['Atelier Fictif'] };
  const base = { numero: 'E-1', date: '2026-11-03', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Abonnement', total_ht: 100 }] };
  const BON = { ...base, fournisseur: 'Energie Exemple', siret: '55210055400013', destinataire: { nom: 'Atelier Fictif' } };
  const FAUX = { ...BON, fournisseur: 'SARL ATELIER FICTIF', adresse_fournisseur: '1 rue Inventée' };

  const SANS_NUMERO = { ...FAUX, siret: null };

  test('nom de l\'espace ou du destinataire : rien n\'est enregistré comme fournisseur, ce qui a été lu est gardé à part', () => {
    for (const [lu, espace] of [[SANS_NUMERO, ESPACE], [{ ...SANS_NUMERO, destinataire: null }, ESPACE], [SANS_NUMERO, null], [{ ...SANS_NUMERO, total_ttc: -120, total_ht: -100, total_tva: -20 }, ESPACE]]) {
      const f = mettreEnForme(lu, { espace });
      assert.equal(f.scan.fournisseur, null);
      assert.deepEqual(f.scan.extraction.fournisseur, { nom: null, siret: null, siren: null, adresse: null });
      assert.deepEqual(f.scan.extraction.fournisseur_ecarte, { nom: 'SARL ATELIER FICTIF', siret: null, adresse: '1 rue Inventée' });
      assert.equal(f.scan.numero, 'E-1');
      assert.ok(defautsLecture(f).includes('fournisseur'), 'le second modèle est essayé');
    }
  });

  test('R1 écarté : le numéro d\'une autre entreprise reste ; sans SIREN client connu, il part', () => {
    const f = mettreEnForme({ ...FAUX, siret: '55210055400014' }, { espace: ESPACE }); // clé fausse : le nom reste écarté
    assert.deepEqual(f.scan.extraction.fournisseur, { nom: null, siret: '55210055400014', siren: '552100554', adresse: null });
    assert.equal(mettreEnForme(FAUX).scan.extraction.fournisseur.siret, null);
  });

  test('nom du client + SIRET du vendeur : le nom est écarté, le numéro gardé', () => {
    const f = mettreEnForme({ ...BON, fournisseur: 'ATELIER FICTIF' }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, null);
    assert.deepEqual(f.scan.extraction.fournisseur, { nom: null, siret: '55210055400013', siren: '552100554', adresse: null });
    assert.equal(f.scan.extraction.fournisseur_doute, undefined);
  });

  test('R2 SIRET juste d\'une autre entreprise : le nom est gardé, avec un avertissement', () => {
    const f = mettreEnForme(FAUX, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'SARL ATELIER FICTIF');
    assert.equal(f.scan.extraction.fournisseur_doute, 'fournisseur_nom_du_client');
    assert.ok(defautsLecture(f).includes('fournisseur'));
  });

  test('R3 égal au seul destinataire alors que les noms de l\'espace sont connus : gardé, avertissement distinct', () => {
    const f = mettreEnForme({ ...BON, siret: null, destinataire: { nom: 'Energie Exemple' } }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
    assert.equal(f.scan.extraction.fournisseur_doute, 'fournisseur_egal_destinataire');
  });

  test('formes juridiques ajoutées', () => {
    for (const forme of ['EI', 'EIRL', 'SCEA', 'SCA', 'SCM', 'SCCV', 'SEL', 'SELAS', 'Association']) assert.equal(mettreEnForme({ ...SANS_NUMERO, fournisseur: `${forme} Atelier Fictif` }, { espace: ESPACE }).scan.fournisseur, null);
  });

  test('un fournisseur au nom seulement proche, ou d\'une autre forme juridique, est gardé ; le SIRET de l\'espace seul est écarté', () => {
    for (const nom of ['Atelier Fictif Matériaux', 'Fictif']) assert.equal(mettreEnForme({ ...BON, fournisseur: nom }, { espace: ESPACE }).scan.fournisseur, nom);
    assert.equal(mettreEnForme({ ...BON, fournisseur: 'SCI Exemple', destinataire: { nom: 'SARL Exemple' } }).scan.fournisseur, 'SCI Exemple');
    const f = mettreEnForme({ ...BON, siret: '12345678200010' }, { espace: ESPACE });
    assert.equal(f.scan.fournisseur, 'Energie Exemple');
    assert.equal(f.scan.extraction.fournisseur.siret, null);
    assert.equal(f.scan.extraction.fournisseur_ecarte, undefined);
  });

  const lireAvec = (reponses) => {
    const vus = [];
    const client = { completer: async ({ modele }) => { vus.push(modele); return { texte: JSON.stringify(reponses[vus.length - 1]) }; } };
    return lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture E-1 Total TTC 120,00 EUR Atelier Fictif' }) }, client, espace: ESPACE }).then((lu) => ({ lu, vus }));
  };

  test('le modèle de secours rattrape ; s\'il se trompe aussi, la fiche reste à compléter avec son avertissement', async () => {
    const rattrape = await lireAvec([SANS_NUMERO, BON]);
    assert.deepEqual(rattrape.vus, [MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES]);
    assert.equal(rattrape.lu.scan.fournisseur, 'Energie Exemple');
    assert.ok(!rattrape.lu.avertissements.includes('fournisseur_est_le_client'));
    const rate = await lireAvec([SANS_NUMERO, SANS_NUMERO]);
    assert.equal(rate.lu.ok, true);
    assert.equal(rate.lu.scan.fournisseur, null);
    assert.ok(rate.lu.avertissements.includes('fournisseur_est_le_client'));
    assert.ok(rate.lu.scan.extraction.avertissements.includes('fournisseur_est_le_client'));
  });
});

describe('Lecture : DeepSeek puis Haiku en secours (décision du 07/12/2026)', () => {
  const TEXTE_PDF = 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR';
  const fichier = (texte = TEXTE_PDF, joints) => ({ nom: 'f.pdf', octets: pdf({ texte, ...(joints ? { joints } : {}) }) });
  const BONNE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 60 }, { designation: 'Raccord (inventé)', total_ht: 40 }] });
  const erreur = (statut) => Object.assign(new Error(`OpenRouter a répondu ${statut}.`), { statut });
  /** Un faux client qui répond dans l'ordre : un objet (JSON), un texte, ou une Error (levée). */
  const faux = (...reponses) => {
    const vus = [];
    return { vus, completer: async (demande) => {
      const r = reponses[vus.push(demande) - 1];
      assert.ok(r !== undefined, 'appel IA de trop');
      if (r instanceof Error) throw r;
      return { texte: typeof r === 'string' ? r : JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: demande.modele };
    } };
  };
  const DELAIS = { principal: 1, secours: 2, seul: 3 };

  test('les identifiants et les moteurs : PDF texte = DeepSeek seul quand les comptes tombent juste (à 5 centimes près)', async () => {
    assert.deepEqual([MODELE_LECTURE_FACTURES, MODELE_SECOURS_FACTURES], ['deepseek/deepseek-v4.1-flash', 'anthropic/claude-haiku-5.5']);
    assert.equal(TOLERANCE_EUROS, 0.05);
    const c = faux({ ...BONNE, total_ttc: 120.05 });
    const lu = await lireFacture({ fichier: fichier(), client: c, delais: DELAIS });
    assert.equal(lu.ok, true); assert.equal(lu.secours, false);
    assert.deepEqual([c.vus.length, c.vus[0].modele, c.vus[0].moteurPdf, c.vus[0].delaiMs], [1, MODELE_LECTURE_FACTURES, MOTEUR_PDF_TEXTE, 1]);
    assert.deepEqual(lu.appels.map((a) => a.etape), ['lecture']);
  });

  test('chaque échec de DeepSeek passe à Haiku : erreur, 404, réponse illisible, donnée manquante, comptes faux ; deux lignes de coût quand les deux ont répondu', async () => {
    const echecs = [erreur(503), erreur(404), new Error('délai'), 'pas du JSON', {}, { ...BONNE, fournisseur: null }, { ...BONNE, numero: null }, { ...BONNE, date: null }, { ...BONNE, total_ttc: null },
      { ...BONNE, total_ttc: 120.06 }, { ...BONNE, lignes: [BONNE.lignes[0]] }, { ...BONNE, lignes: [] }, { ...BONNE, total_ht: null, total_tva: null, lignes: [] }];
    for (const [i, e] of echecs.entries()) {
      const c = faux(e, BONNE);
      const lu = await lireFacture({ fichier: fichier(), client: c, delais: DELAIS });
      assert.equal(lu.ok, true, `cas ${i}`); assert.equal(lu.secours, true);
      assert.deepEqual([c.vus[1].modele, c.vus[1].moteurPdf, c.vus[1].delaiMs, c.vus[1].extra.temperature], [MODELE_SECOURS_FACTURES, MOTEUR_PDF_NATIF, 2, undefined], `cas ${i}`);
      assert.deepEqual(lu.appels.map((a) => a.etape), e instanceof Error ? ['lecture_secours'] : ['lecture', 'lecture_secours'], `cas ${i}`);
    }
  });

  test('une donnée absente de la facture ne fait pas passer au secours : TVA non applicable, aucun HT', () => {
    assert.deepEqual(defautsLecture(mettreEnForme({ ...BONNE, total_tva: null, total_ttc: null })), []);
    assert.deepEqual(defautsLecture(mettreEnForme({ ...BONNE, total_tva: 0, total_ttc: 100 })), []);
    assert.deepEqual(defautsLecture(mettreEnForme({ ...BONNE, total_tva: null, total_ttc: 100 })), []);
    assert.deepEqual(defautsLecture(mettreEnForme({ ...BONNE, total_ht: null, total_tva: null })), []);
    assert.deepEqual(defautsLecture(mettreEnForme({ ...BONNE, total_ht: -100, total_tva: -20, total_ttc: -120, lignes: [{ designation: 'Retour (inventé)', total_ht: -100 }] })), [], 'avoir');
  });

  test('Haiku avec des comptes faux : sa lecture est gardée ; Haiku illisible : « Lecture impossible » ; Haiku en erreur : réessai, avec le coût de DeepSeek', async () => {
    const faussee = { ...BONNE, numero: 'H1', total_ttc: 999 };
    const garde = await lireFacture({ fichier: fichier(), client: faux({ ...BONNE, total_ttc: 1 }, faussee) });
    assert.deepEqual([garde.ok, garde.scan.numero, garde.scan.montant_ttc], [true, 'H1', 999]);
    const illisible = await lireFacture({ fichier: fichier(), client: faux('???', '???') });
    assert.equal(illisible.ok, false); assert.match(illisible.erreur, /illisible/); assert.equal(illisible.appels.length, 2);
    await assert.rejects(lireFacture({ fichier: fichier(), client: faux('???', erreur(503)) }), (e) => e.name === 'ErreurIaTransitoire' && e.statut === 503 && e.appels.length === 1);
  });

  test('clé ou solde refusé (401, 402) : un seul appel', async () => {
    for (const statut of [401, 402]) {
      const c = faux(erreur(statut));
      await assert.rejects(lireFacture({ fichier: fichier(), client: c }), (e) => e.statut === statut);
      assert.equal(c.vus.length, 1);
    }
  });

  test('PDF scanné : Haiku directement, qui lit le PDF lui-même ; un seul appel même si les comptes sont faux', async () => {
    const c = faux({ ...BONNE, total_ttc: 1 });
    const lu = await lireFacture({ fichier: fichier(''), client: c, delais: DELAIS });
    assert.deepEqual([lu.ok, lu.format, lu.secours], [true, FORMATS.PDF_SCANNE, false]);
    assert.deepEqual([c.vus.length, c.vus[0].modele, c.vus[0].moteurPdf, c.vus[0].delaiMs], [1, MODELE_SECOURS_FACTURES, MOTEUR_PDF_NATIF, 3]);
  });

  test('Factur-X : aucun appel avec des lignes ; sans lignes, même chaîne que le PDF texte', async () => {
    const joint = (profil) => fichier(TEXTE_PDF, [{ nom: 'factur-x.xml', contenu: xmlFacturX(profil) }]);
    const rien = faux();
    assert.equal((await lireFacture({ fichier: joint('en16931'), client: rien })).ok, true);
    assert.equal(rien.vus.length, 0);
    const juste = faux({ lignes: BONNE.lignes });
    assert.equal((await lireFacture({ fichier: joint('basicwl'), client: juste })).lignes.length, 2);
    assert.deepEqual(juste.vus.map((v) => v.modele), [MODELE_LECTURE_FACTURES]);
    const secours = faux({ lignes: [BONNE.lignes[0]] }, { lignes: BONNE.lignes });
    const lu = await lireFacture({ fichier: joint('minimum'), client: secours });
    assert.deepEqual(lu.appels.map((a) => a.etape), ['lignes', 'lignes_secours']);
    assert.equal(lu.lignes.length, 2);
  });

  test('le client IA : le délai se règle appel par appel ; un réglage « undefined » n\'est pas envoyé', async () => {
    let corps = null;
    const client = creerClientIA({ cle: 'cle-fausse', delaiMs: 60000, fetchImpl: (u, o) => new Promise((res, rej) => { corps = JSON.parse(o.body); o.signal.addEventListener('abort', () => rej(o.signal.reason)); }) });
    const garde = setTimeout(() => {}, 2000);
    await assert.rejects(client.completer({ modele: 'm', messages: [], delaiMs: 5, extra: { temperature: undefined } }), (e) => e.name === 'TimeoutError');
    clearTimeout(garde);
    assert.equal('temperature' in corps, false);
  });
});

describe('Relecture de la PR 1018', () => {
  const reponse = (corps, status = 200) => async () => ({ ok: status < 400, status, json: async () => corps });

  test('un refus dans une réponse HTTP 200 porte son statut ; le contrôle d\'avant lecture ne retient que les refus de configuration', async () => {
    const client = (fetchImpl) => creerClientIA({ cle: 'cle-fausse', fetchImpl });
    await assert.rejects(client(reponse({ error: { code: 402, message: 'crédit' } })).completer({ modele: 'm', messages: [] }), (e) => e.statut === 402);
    for (const s of [400, 401, 402, 403, 404]) {
      assert.equal((await client(reponse({}, s)).sonder({ modele: 'm' })).refus, s);
      assert.equal((await client(reponse({ error: { code: s } })).sonder({ modele: 'm' })).refus, s);
    }
    for (const s of [408, 502, 503]) assert.equal((await client(reponse({}, s)).sonder({ modele: 'm' })).refus, null);
    assert.equal((await client(reponse({}, 429)).sonder({ modele: 'm' })).refus, 429, '« trop de demandes » arrête le passage avant tout essai');
  });

  test('port, éco-participation et remise : une ligne chacun, sans quantité ni prix ; la somme retombe sur le HT ; un objet n\'est pas un nombre', () => {
    assert.match(readFileSync(new URL('functions/src/base/lecture-factures/moteur.js', racine), 'utf8'), /remise globale sont chacun une ligne/);
    const f = mettreEnForme({ fournisseur: 'F', numero: '1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [
      { designation: 'Tube', quantite: 10, unite: 'm', prix_unitaire_ht: 9.7, total_ht: 97 }, { designation: 'Port', frais: true, quantite: 1, unite: 'u', prix_unitaire_ht: 12, total_ht: 12 },
      { designation: 'Éco-participation', frais: true, quantite: 1, total_ht: 1 }, { designation: 'Remise', quantite: 1, prix_unitaire_ht: -10, total_ht: -10 }] });
    assert.deepEqual(defautsLecture(f), []);
    assert.deepEqual(f.lignes.map((x) => [x.quantite, x.unite, x.prix_unitaire_ht, x.montant_ht]), [[10, 'm', 9.7, 97], [null, null, null, 12], [null, null, null, 1], [null, null, null, -10]]);
    const avoir = mettreEnForme({ total_ht: -9, lignes: [{ designation: 'Retour', quantite: 1, total_ht: -9 }] });
    assert.equal(avoir.lignes[0].quantite, 1, 'un avoir garde ses quantités');
    assert.equal(mettreEnForme({ total_ht: [100], total_ttc: { v: 1 } }).scan.montant_ht, null);
  });

  test('Factur-X scanné sans lignes : le secours directement', async () => {
    const vus = [];
    await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '', joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('basicwl') }] }) }, client: { completer: async (d) => { vus.push(d.modele); return { texte: '{"lignes":[]}' }; } } });
    assert.deepEqual(vus, [MODELE_SECOURS_FACTURES]);
  });
});

describe('M16 : lignes corrigées à la main pendant la lecture', () => {
  const FACTURE = '22222222-2222-4222-8222-222222222222';
  const SCAN = Object.freeze({ id: '33333333-3333-4333-8333-333333333333', facture_id: FACTURE, fichier_path: 'courrier/exemple.pdf', piece_jointe: 'exemple' });
  const LU = Object.freeze({ ok: true, appels: [], lignes: [{ designation: 'Tube (inventé)', montant_ht: 100 }], scan: { fournisseur: 'Fournisseur Exemple', extraction: {} } });
  /** Un faux pg qui note chaque requête ; remplacer les lignes lève `erreur`. */
  function monter(erreur) {
    const sqls = [];
    const evenements = [];
    const ouvrir = async () => ({
      async interroger(sql) {
        sqls.push(sql);
        if (sql.includes('remplacer_lignes_facture($1')) { if (erreur) throw erreur; return { rows: [{ n: 1 }] }; }
        if (sql.includes('as lue')) return { rows: [{ lue: false }] };
        if (sql.includes('statut_de_facture($1)')) return { rows: [{ statut: 'a_valider' }] };
        return { rows: [] };
      },
      liberer() {},
    });
    const s = creerServiceLecture({ lireConfiguration: lireConfigurationInterdite, ouvrirConnexion: ouvrir, stockage: { lire: async () => null }, lireSecret: async () => 'x', modele: 'exemple/modele', journal: (e) => evenements.push(e) });
    return { sqls, evenements, ecrire: () => s.ecrire({ espace: 'espace-essai' }, SCAN, 1, LU, 'planifie') };
  }
  const apres = (sqls) => sqls.slice(sqls.indexOf('savepoint lignes_lues'));

  test('9 refus « corrigées à la main » : retour au point de reprise, le scan est gardé (commit), résultat « lue », la fiche est notée dans la trace', async () => {
    const e = monter(Object.assign(new Error('refus'), { code: 'P0001', detail: 'lignes_corrigees_a_la_main' }));
    assert.equal(await e.ecrire(), 'lue');
    const suite = apres(e.sqls);
    assert.deepEqual([suite[0], suite[2], suite[3], suite[4]], ['savepoint lignes_lues', 'rollback to savepoint lignes_lues', 'release savepoint lignes_lues', 'commit']);
    assert.ok(e.sqls.findIndex((q) => q.startsWith('insert into public.factures_scans')) < e.sqls.indexOf('savepoint lignes_lues'), 'le scan est écrit avant le point de reprise');
    const l = JSON.parse(ligneDeJournalLecture(e.evenements.at(-1)));
    assert.deepEqual([l.code, l.message, l.factureId], ['lignes_corrigees_a_la_main', 'lignes non remplacées : corrigées à la main', FACTURE]);
    assert.ok(!JSON.stringify(e.evenements).includes('Tube'));
    assert.ok(!('factureId' in JSON.parse(ligneDeJournalLecture({ factureId: 'pas un identifiant' }))));
  });

  test('9 AF1 refus « affectées une par une » (migration 100) : même traitement, la trace dit pourquoi', async () => {
    const e = monter(Object.assign(new Error('refus'), { code: 'P0001', detail: 'lignes_affectees_a_la_main' }));
    assert.equal(await e.ecrire(), 'lue');
    const suite = apres(e.sqls);
    assert.deepEqual([suite[0], suite[2], suite[3], suite[4]], ['savepoint lignes_lues', 'rollback to savepoint lignes_lues', 'release savepoint lignes_lues', 'commit']);
    const l = JSON.parse(ligneDeJournalLecture(e.evenements.at(-1)));
    assert.deepEqual([l.code, l.message, l.factureId], ['lignes_affectees_a_la_main', 'lignes non remplacées : ligne ou bon affecté à la main', FACTURE]);
  });

  test('9 sans refus : point de reprise relâché, aucune trace ; toute autre erreur est relancée et la transaction annulée', async () => {
    const bien = monter(null);
    assert.equal(await bien.ecrire(), 'lue');
    assert.deepEqual([apres(bien.sqls)[2], apres(bien.sqls)[3]], ['release savepoint lignes_lues', 'commit']);
    assert.equal(bien.evenements.length, 0);
    const autre = Object.assign(new Error('panne'), { code: 'P0001', detail: 'autre_refus' });
    const e = monter(autre);
    await assert.rejects(e.ecrire(), (x) => x === autre);
    assert.ok(e.sqls.includes('rollback') && !e.sqls.includes('commit') && !e.sqls.includes('rollback to savepoint lignes_lues'));
  });
});

describe('Lectures en parallèle (10/12/2026)', () => {
  const scans = Array.from({ length: 25 }, (_, i) => ({ id: `s${i + 1}`, facture_id: `f${i + 1}`, fichier_path: `courrier/${i + 1}`, piece_jointe: 'x' }));
  const octets = pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR' });
  const BONNE = JSON.stringify({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }] });
  const monter = ({ completer: repondre, panne = null }) => {
    const reserves = []; const ecrits = []; const compte = { ia: 0, maxIa: 0, ecritures: 0, maxEcritures: 0 };
    const ouvrirConnexion = async () => {
      let ecrit = false;
      return { liberer() {}, async interroger(sql, v = []) {
        if (sql.includes('order by s.rang limit $1')) return { rows: scans };
        if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
        if (sql.includes('pg_advisory_xact_lock(') && String(v[0]).startsWith('lecture_courrier:')) { ecrit = true; compte.maxEcritures = Math.max(compte.maxEcritures, ++compte.ecritures); await new Promise((f) => setTimeout(f, 2)); }
        if (sql === 'commit' && ecrit) { ecrit = false; compte.ecritures -= 1; }
        if (sql.includes('as lue')) return { rows: [{ lue: false }] };
        if (sql.includes('statut_de_facture')) return { rows: [{ statut: 'a_valider' }] };
        if (sql.includes("'commencee'")) reserves.push(v[0]);
        if (sql.includes("'lecture:courrier', $1")) ecrits.push(v[0]);
        return { rows: [] };
      } };
    };
    const client = { completer: async () => {
      compte.maxIa = Math.max(compte.maxIa, ++compte.ia);
      try { await new Promise((f) => setTimeout(f, 80)); return repondre(); } finally { compte.ia -= 1; }
    } };
    const stockage = { lire: async (b, nom) => { if (nom === panne) throw new Error('stockage en panne'); return { contenu: Buffer.from(octets) }; } };
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => 'x', creerClient: () => client, modele: 'exemple/m' });
    return { s, reserves, ecrits, compte };
  };

  test('10 lectures en même temps, jamais plus ; un scan qui échoue n\'arrête pas les autres ; les écritures passent une par une ; les plus anciens partent d\'abord', async () => {
    const m = monter({ completer: () => ({ texte: BONNE }), panne: 'factures/courrier/3' });
    const bilan = await m.s.routine();
    assert.deepEqual([bilan.lus, bilan.erreurs, bilan.restants], [24, 1, 0]);
    assert.equal(m.compte.maxIa, 10);
    assert.equal(m.compte.maxEcritures, 1);
    assert.equal(m.ecrits.length, 24);
    assert.deepEqual(m.reserves.slice(0, 10).sort(), scans.slice(0, 10).map((x) => x.id).sort());
  });

  test('le service d\'IA refuse (solde épuisé) : les lectures parties finissent, aucune autre n\'est démarrée', async () => {
    const m = monter({ completer: () => { throw Object.assign(new Error('refus'), { statut: 402 }); } });
    const bilan = await m.s.routine();
    assert.deepEqual([bilan.a_reessayer, bilan.restants, m.reserves.length], [10, 15, 10]);
  });

  test('budget de temps dépassé : plus aucun scan n\'est démarré', async () => {
    const m = monter({ completer: () => ({ texte: BONNE }) });
    const bilan = await m.s.routine({ budgetMs: -1 });
    assert.deepEqual([bilan.lus, bilan.restants, m.reserves.length], [0, 25, 0]);
  });
});

describe('Limite du jour, 429 et coupure de la base (11/12/2026)', () => {
  const scans = Array.from({ length: 25 }, (_, i) => ({ id: `s${i + 1}`, facture_id: `f${i + 1}`, fichier_path: `courrier/${i + 1}`, piece_jointe: 'x' }));
  const octets = pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR' });
  const BONNE = JSON.stringify({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }] });
  /** Une base simulée : les réservations comptent, le verrou du jour tient jusqu'au commit (la vraie base est jouée par outils/base/tester-lecture.mjs). */
  const monter = ({ repondre = () => ({ texte: BONNE }), lireLimiteJour = null, coupures = {}, horloge = { t: Date.parse('2026-12-11T09:00:00Z') } } = {}) => {
    const reserves = []; const ecrits = []; const couts = []; const modeles = []; const journal = []; const fichiers = new Map();
    let file = Promise.resolve();
    const ouvrirConnexion = async () => {
      let rendre = null;
      return { liberer() {}, async interroger(sql, v = []) {
        if (sql.includes('order by s.rang limit $1')) return { rows: scans.filter((x) => !reserves.includes(x.id) && !v[1].includes(x.id)).slice(0, v[0]) };
        if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
        if (sql.includes('pg_advisory_xact_lock(') && String(v[0]).startsWith('lecture_jour:')) { const avant = file; file = new Promise((f) => { rendre = f; }); await avant; }
        if ((sql === 'commit' || sql === 'rollback') && rendre) { rendre(); rendre = null; }
        if (sql.startsWith('with debut')) return { rows: [{ n: reserves.length, deja: reserves.includes(v[0]) }] };
        if (sql.includes('as lue')) return { rows: [{ lue: false }] };
        if (sql.includes('statut_de_facture')) return { rows: [{ statut: 'a_valider' }] };
        if (sql.includes("'commencee'")) { await new Promise((f) => setTimeout(f, 2)); reserves.push(v[0]); }
        for (const [quoi, marque] of [['cout', 'insert into public.couts_ia'], ['ecriture', "'lecture:courrier', $1"]]) {
          if (sql.includes(marque) && coupures[quoi] > 0) { coupures[quoi] -= 1; throw Object.assign(new Error('coupée'), { code: '57P01' }); }
        }
        if (sql.startsWith('insert into public.couts_ia')) couts.push(v[12]);
        if (sql.includes("'lecture:courrier', $1")) ecrits.push(v[0]);
        return { rows: [] };
      } };
    };
    const stockage = {
      lire: async (b, nom) => (nom.startsWith('lecture-factures/') ? (fichiers.has(nom) ? { contenu: fichiers.get(nom) } : null) : { contenu: Buffer.from(octets) }),
      ecrire: async (b, nom, contenu, { remplacer }) => { if (!remplacer && fichiers.has(nom)) throw new ErreurPorte(409, 'Duplicate', 'déjà là'); fichiers.set(nom, contenu); },
    };
    const client = { completer: async ({ modele }) => { modeles.push(modele); await new Promise((f) => setTimeout(f, 10)); return repondre(); } };
    const nouveau = () => creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => 'x', creerClient: () => client,
      modele: 'exemple/m', journal: (e) => journal.push(e), lireLimiteJour, delaiRepriseBaseMs: 1, maintenant: () => horloge.t });
    return { s: nouveau(), nouveau, reserves, ecrits, couts, modeles, journal, fichiers };
  };
  const alertes = (j) => j.filter((e) => e.message === MESSAGE_ALERTE_LIMITE);

  test('200 par jour par défaut ; réglage de la maison pris tel quel, mal formé ou illisible : 200', async () => {
    assert.equal(LECTURES_IA_PAR_JOUR, 200);
    const etat = (lireLimiteJour) => monter({ lireLimiteJour }).s.executer({ voie: 'navigateur', email: 'lea@exemple.test' }, { action: ACTION, etat: true });
    assert.equal((await etat(null)).limite, 200);
    assert.equal((await etat(async () => 800)).limite, 800);
    for (const v of [-1, 1.5, '800', 100000, undefined]) assert.equal((await etat(async () => v)).limite, 200, String(v));
    assert.equal((await etat(async () => { throw new Error('fiche illisible'); })).limite, 200);
    assert.equal(validerReglagesMaison({ lectures_ia_par_jour: 800 }).lectures_ia_par_jour, 800);
    assert.equal('lectures_ia_par_jour' in validerReglagesMaison({ lectures_ia_par_jour: 'beaucoup' }), false, 'mal formé : ignoré, jamais un refus d\'accès');
  });

  test('10 partent en même temps : jamais plus que la limite ; les autres attendent sans essai consommé ; un seul message par jour, même après redémarrage', async () => {
    const m = monter({ lireLimiteJour: async () => 7 });
    const bilan = await m.s.routine();
    assert.deepEqual([bilan.lus, bilan.restants, bilan.a_reessayer, m.reserves.length, m.modeles.length], [7, 18, 0, 7, 7]);
    await m.s.routine();
    await m.nouveau().routine();
    assert.equal(m.modeles.length, 7);
    assert.equal(alertes(m.journal).length, 1);
    assert.equal(JSON.parse(ligneDeJournalLecture(alertes(m.journal)[0])).message, MESSAGE_ALERTE_LIMITE);
    assert.equal(JSON.parse(ligneDeJournalLecture(alertes(m.journal)[0])).severity, 'WARNING');
  });

  test('limite relevée puis atteinte de nouveau : un second message ; la marque en panne ne le retient pas', async () => {
    let limite = 3;
    const m = monter({ lireLimiteJour: async () => limite });
    await m.s.routine();
    limite = 5;
    await m.s.routine();
    assert.deepEqual([m.modeles.length, alertes(m.journal).map((e) => e.limite)], [5, [3, 5]]);
    assert.deepEqual([...m.fichiers.keys()].filter((k) => k.includes('limite-atteinte')).sort(), ['lecture-factures/limite-atteinte/2026-12-11-3', 'lecture-factures/limite-atteinte/2026-12-11-5']);
  });

  test('limite atteinte : le passage suivant regarde les factures d\'après, pas les mêmes', async () => {
    const m = monter({ lireLimiteJour: async () => 0 });
    const vus = async () => (await m.s.routine()).restants;
    assert.deepEqual([await vus(), await vus()], [25, 0]);
  });

  test('429 : le passage s\'arrête, aucun modèle de secours, l\'essai est rendu', async () => {
    const m = monter({ repondre: () => { throw Object.assign(new Error('trop'), { statut: 429 }); } });
    const bilan = await m.s.routine();
    assert.deepEqual([bilan.restants, bilan.a_reessayer, bilan.lus_en_erreur], [25, 0, 0]);
    assert.equal(m.modeles.length, 10, 'les 10 parties, aucune autre');
    assert.ok(m.modeles.every((x) => x === 'exemple/m'), 'jamais le secours');
    assert.equal([...m.fichiers.keys()].filter((k) => k.startsWith('lecture-factures/essais-rendus/')).length, 10);
    assert.ok(m.journal.some((e) => e.code === 'ia_trop_de_demandes'));
    assert.equal(m.ecrits.length, 0);
  });

  /** Une facture seule, un service d'IA qui répond `statut` PENDANT la lecture, dix passages de la routine. */
  const dixPassages = async (statut) => {
      const essais = []; const journal = []; const fichiers = new Map(); const horloge = { t: Date.parse('2026-12-11T09:00:00Z') }; let appels = 0;
      const ouvrirConnexion = async () => ({ liberer() {}, async interroger(sql, v = []) {
        if (sql.includes('order by s.rang limit $1')) return { rows: [scans[0]] };
        if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
        if (sql.includes('order by l.essai desc limit 1')) return { rows: essais.length ? [{ essai: essais.at(-1), recent: false }] : [] };
        if (sql.includes('as lue')) return { rows: [{ lue: false }] };
        if (sql.includes('statut_de_facture')) return { rows: [{ statut: 'a_valider' }] };
        if (sql.includes("'commencee'")) essais.push(v[1]);
        return { rows: [] };
      } });
      const stockage = {
        lire: async (b, nom) => (nom.startsWith('lecture-factures/') ? (fichiers.has(nom) ? { contenu: fichiers.get(nom) } : null) : { contenu: Buffer.from(octets) }),
        ecrire: async (b, nom, contenu) => { fichiers.set(nom, contenu); },
      };
      const client = { completer: async () => { appels += 1; throw Object.assign(new Error('refus'), { statut }); } };
      const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => 'x', creerClient: () => client,
        modele: 'exemple/m', journal: (e) => journal.push(e), delaiRepriseBaseMs: 1, maintenant: () => horloge.t });
      for (let i = 0; i < 10; i += 1) { await s.routine(); horloge.t += 9 * 60_000; }
      const brut = fichiers.get('lecture-factures/essais-rendus/s1-1');
      return { essais, journal, appels, marque: brut ? JSON.parse(String(brut)) : null };
  };

  test('RN8N-2 dix refus de suite (clé 401, crédit 402) reçus pendant la lecture : l’essai est rendu à chaque fois, la facture garde ses trois essais', async () => {
    for (const statut of [401, 402]) {
      const { essais, journal, appels, marque } = await dixPassages(statut);
      assert.deepEqual(essais, [1], `${statut} : un seul essai réservé, toujours rendu`);
      assert.ok(appels >= 10 && appels % 10 === 0, `${statut} : chaque passage rappelle le service (${appels})`);
      assert.deepEqual([marque.etat, marque.limites], ['rendu', 0], String(statut));
      assert.ok(journal.some((e) => e.code === 'lecture_impossible' && e.motif === `ia_refuse_${statut}`), String(statut));
    }
  });

  test('RN8N-2b un 400, 403 ou 404 reçu pendant la lecture compte : après trois essais, plus aucun appel (jamais « en attente » pour toujours)', async () => {
    for (const statut of [400, 403, 404]) {
      const { essais, appels, marque } = await dixPassages(statut);
      assert.deepEqual(essais, [1, 2, 3], `${statut} : trois essais, pas un de plus`);
      assert.equal(marque, null, `${statut} : aucun essai rendu`);
      assert.ok(appels > 0 && appels % 3 === 0, `${statut} : le service n'est plus appelé après le troisième essai (${appels})`);
    }
  });

  test('la base coupe en notant le coût ou en écrivant le résultat : réessayé une fois, aucun second appel payant', async () => {
    const m = monter({ lireLimiteJour: async () => 1, coupures: { cout: 1, ecriture: 1 } });
    const bilan = await m.s.routine();
    assert.deepEqual([bilan.lus, bilan.erreurs, m.modeles.length, m.couts.length, m.ecrits.length], [1, 0, 1, 1, 1]);
  });

  test('l\'alerte e-mail : essai à blanc sans écriture, puis un canal et une politique sur la ligne exacte du serveur', async () => {
    const ecrits = [];
    const requete = async ({ methode, url, corps }) => {
      if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
      if (methode === 'GET') return { statut: 200, json: {} };
      ecrits.push(corps);
      return { statut: 200, json: { name: 'projects/p/notificationChannels/1' } };
    };
    const args = ['--projet', 'projet-essai', '--espace', 'esp-a', '--courriel', 'a@exemple.test'];
    const options = { lireJeton: () => 'j', requete, afficher: () => {} };
    assert.equal(await creerAlerte(args, options), 'essai');
    assert.equal(ecrits.length, 0);
    assert.equal(await creerAlerte([...args, '--oui'], options), 'ecrit');
    assert.equal(ecrits[1].conditions[0].conditionMatchedLog.filter, `jsonPayload.message="${MESSAGE_ALERTE_LIMITE}"`);
    assert.deepEqual(ecrits[1].notificationChannels, ['projects/p/notificationChannels/1']);
  });
});

describe('Facture déjà décidée, PDF à plusieurs documents : la seule recherche n\'est pas gâchée par une panne de la réserve de fichiers', () => {
  const doc = (siren, numero) => [['SAS MATERIAUX | SIMC SAS', `RCS VILLE | ${siren} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
    '1001 SAC INVENTE | 10 U | 10,00 | 100,00 | 1', `TOTAL HT = 100,00`, '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`]];

  test('la réserve lâche au premier passage : rien n\'est réservé, l\'erreur est journalisée ; au passage suivant le second document est créé', async () => {
    const SIREN = (await import('../functions/src/base/lecture-factures/fournisseurs/simc.js')).default.sirens[0];
    const deux = pdf({ rangees: [...doc(SIREN, '900000001'), ...doc(SIREN, '900000002')] });
    const scan = { id: 's1', facture_id: FICHE, fichier_path: 'courrier/1', piece_jointe: 'x' };
    const reserves = []; const suivants = []; const journal = [];
    const ouvrirConnexion = async () => ({ liberer() {}, async interroger(sql, v = []) {
      // Comme la base (SQL_A_LIRE) : une facture décidée n'est reprise que tant qu'aucun essai n'est noté.
      if (sql.includes('order by s.rang limit $1')) return { rows: reserves.length ? [] : [scan] };
      if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
      if (sql.includes('as lue')) return { rows: [{ lue: false }] };
      if (sql.startsWith('select public.statut_de_facture')) return { rows: [{ statut: 'accepter' }] };
      if (sql.includes('as ok')) return { rows: [{ ok: true }] };
      if (sql.includes("'commencee'")) reserves.push(v[0]);
      if (sql.includes('returning facture_id')) { suivants.push(v[0]); return { rows: [{ facture_id: '22222222-2222-4222-8222-222222222222' }] }; }
      return { rows: [] };
    } });
    let pannes = 1;
    let heure = Date.parse('2026-12-27T08:00:00Z');
    const stockage = {
      lire: async (b, nom) => {
        if (!nom.startsWith('factures/')) return null;
        if (pannes > 0) { pannes -= 1; throw Object.assign(new Error('panne'), { code: 503 }); }
        return { contenu: Buffer.from(deux) };
      },
      ecrire: async () => {},
    };
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => '', modele: 'exemple/m', journal: (e) => journal.push(e), maintenant: () => heure });
    const premier = await s.routine();
    assert.equal(reserves.length, 0, 'la seule chance n\'est pas consommée');
    assert.equal(premier.erreurs, 1);
    assert.ok(journal.some((e) => e.code === 'scan:503'), 'la panne est dite');
    heure += 9 * 60_000;
    await s.routine();
    assert.deepEqual([reserves.length, suivants], [1, ['s1/1/2']]);
  });

  test('une panne durable (403) : 3 essais espacés comme ceux d\'une facture « À valider », puis abandon dit au journal ; le scan ne prend plus de place', async () => {
    const scan = { id: 's1', facture_id: FICHE, fichier_path: 'courrier/1', piece_jointe: 'x' };
    const reserves = []; const exclus = []; const journal = []; const marques = new Map(); let lectures = 0;
    let heure = Date.parse('2026-12-27T08:00:00Z');
    const ouvrirConnexion = async () => ({ liberer() {}, async interroger(sql, v = []) {
      if (sql.includes('order by s.rang limit $1')) { exclus.push(v[1]); return { rows: reserves.length || v[1].includes(scan.id) ? [] : [scan] }; }
      if (sql.includes('pg_try_advisory')) return { rows: [{ pris: true }] };
      if (sql.includes('as lue')) return { rows: [{ lue: false }] };
      if (sql.startsWith('select public.statut_de_facture')) return { rows: [{ statut: 'accepter' }] };
      if (sql.includes('as ok')) return { rows: [{ ok: true }] };
      if (sql.includes("'commencee'")) reserves.push(v[0]);
      return { rows: [] };
    } });
    const stockage = {
      lire: async (b, nom) => {
        if (!nom.startsWith('factures/')) return marques.has(nom) ? { contenu: marques.get(nom) } : null;
        lectures += 1;
        throw Object.assign(new Error('refus'), { code: 403 });
      },
      ecrire: async (b, nom, contenu) => { marques.set(nom, contenu); },
    };
    const neuf = () => creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion, stockage, lireSecret: async () => '', modele: 'exemple/m', journal: (e) => journal.push(e), maintenant: () => heure });
    const s = neuf();
    await s.routine();
    await s.routine();
    assert.equal(lectures, 1, 'pas de nouvel essai avant le délai');
    assert.deepEqual(exclus.at(-1), [scan.id], 'en attente : il ne prend pas une des 30 places');
    await neuf().routine();
    assert.equal(lectures, 1, 'une instance neuve respecte aussi le délai');
    for (let i = 0; i < 5; i += 1) { heure += 7 * 3_600_000; await s.routine(); }
    assert.equal(lectures, ESSAIS_MAX);
    assert.equal(reserves.length, 1, 'abandon noté en base : plus jamais repris');
    assert.equal(journal.filter((e) => e.code === 'decidee_abandonnee').length, 1);
  });
});
