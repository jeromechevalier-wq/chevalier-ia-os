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

  test('RN8N-2 dix refus de suite (crédit, clé, modèle) reçus pendant la lecture : l’essai est rendu à chaque fois, la facture garde ses trois essais', async () => {
    for (const statut of [401, 402, 404]) {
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
      assert.deepEqual(essais, [1], `${statut} : un seul essai réservé, toujours rendu`);
      assert.ok(appels >= 10 && appels % 10 === 0, `${statut} : chaque passage rappelle le service (${appels})`);
      const marque = JSON.parse(String(fichiers.get('lecture-factures/essais-rendus/s1-1')));
      assert.deepEqual([marque.etat, marque.limites], ['rendu', 0], String(statut));
      assert.ok(journal.some((e) => e.code === 'lecture_impossible' && e.motif === `ia_refuse_${statut}`), String(statut));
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
