// PR 7b du Courrier : la lecture des factures venues de Courrier (functions/src/base/lecture-courrier.js, migration 058). Ce fichier prouve ce qui se joue SANS base : refus avant la base,
// planificateur, routine inerte, interrupteur réservé à Jérôme, et les corrections de la relecture de la PR 927 (PDF piégé, entités, devises). Les courses (7b.14, 7b.15), la lecture de bout en
// bout et l'écriture se prouvent contre un vrai PostgreSQL par outils/base/tester-lecture.mjs et outils/base/tests/60_lecture_courrier.sql. Aucun appel réseau, exemples inventés.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { creerServiceLecture, ligneDeJournalLecture, nomSecretLecture, ACTIONS_LECTURE, ESSAIS_MAX, LECTURES_PAR_PASSAGE } from '../functions/src/base/lecture-courrier.js';
import { creerServiceAchatsBase, MESSAGE_MOTEUR_LECTURE_RESERVE } from '../functions/src/base/achats-base.js';
import { ROLES, PAR_OU, UTILISATEUR_ROBOT_LECTURE, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { decoderEntites } from '../functions/src/base/lecture-factures/xml-sur.js';
import { analyserFichier, FORMATS } from '../functions/src/base/lecture-factures/format.js';
import { creerClientIA } from '../functions/src/base/lecture-factures/client-ia.js';
import { lireFacture, MODELE_LECTURE_FACTURES, MOTEUR_PDF_SCANNE, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { texteEuros } from '../functions/src/base/lecture-factures/conversion.js';
import { tableauCandidat } from '../outils/lecture-factures/banc.js';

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
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', undefined]) {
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

  test('7b.11 la routine est réglée sur une heure, un seul exemplaire, déclarée réservée à Jérôme ; au plus 10 scans, 3 essais', () => {
    const index = lire('functions/src/index.js');
    const m = /export const achatsLireFacturesCourrier = onSchedule\(\s*\{([^}]*)\}/.exec(index);
    assert.ok(m, 'la fonction planifiée existe');
    assert.match(m[1], /schedule: '0 \* \* \* \*'/);
    assert.match(m[1], /maxInstances: 1/);
    assert.match(lire('tests/ecarts-fonctions.test.js'), /achatsLireFacturesCourrier:/);
    assert.match(lire('.github/A-FAIRE.md'), /achatsLireFacturesCourrier|Courrier V1, PR 7b/);
    assert.equal(LECTURES_PAR_PASSAGE, 10);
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

  test('MODELE_LECTURE_FACTURES est vide par défaut (aucune valeur inventée) : la lecture est refusée avec une erreur claire', async () => {
    assert.equal(MODELE_LECTURE_FACTURES, '');
    assert.equal(MOTEUR_PDF_SCANNE, null);
    await assert.rejects(lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'x'.repeat(60) }) }, client: { completer: async () => { throw new Error('ne doit pas être appelé'); } } }), /Modèle de lecture non choisi/);
  });
});

describe('PR 7b : l\'interrupteur lecture_factures_moteur (7b.6)', () => {
  const service = (comptesEssai = ['jerome@exemple.test']) => creerServiceAchatsBase({ lireConfiguration: lireConfigurationInterdite, ouvrirConnexion: ouvrirInterdite, estCompteAutorise: async () => true, comptesEssai });
  const demande = { action: 'regler_lecture_factures_moteur', moteur: 'notre_code' };

  test('7b.6 refusé AVANT la base : éditeur client, lecteur, jeton de bot (n8n), assistants (même celui de Jérôme)', async () => {
    const s = service();
    interdite.touche = 0;
    await assert.rejects(s.executer({ voie: 'navigateur', email: 'editeur-client@exemple.test' }, demande), (e) => e.statut === 403 && e.code === 'moteur_lecture_reserve' && e.message === MESSAGE_MOTEUR_LECTURE_RESERVE, 'éditeur client');
    await assert.rejects(s.executer({ voie: 'navigateur', email: 'lecteur@exemple.test' }, demande), (e) => e.code === 'moteur_lecture_reserve', 'lecteur');
    await assert.rejects(s.executer({ voie: 'n8n' }, demande), (e) => e.statut === 403, 'jeton de bot');
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      await assert.rejects(s.executer({ voie, email: 'jerome@exemple.test' }, demande), (e) => e.statut === 403, `assistant ${voie}`);
    }
    await assert.rejects(service([]).executer({ voie: 'navigateur', email: 'jerome@exemple.test' }, demande), (e) => e.code === 'moteur_lecture_reserve', 'liste vide : personne');
    assert.equal(interdite.touche, 0, 'aucun refus n\'a ouvert la base');
  });

  test('7b.6 valeur hors liste refusée avant la base ; l\'action existe dans la liste fermée et est interdite à n8n par /rpc', async () => {
    await assert.rejects(service().executer({ voie: 'navigateur', email: 'jerome@exemple.test' }, { action: 'regler_lecture_factures_moteur', moteur: 'autre' }), (e) => e.statut === 400);
    await assert.rejects(service().executer({ voie: 'navigateur', email: 'jerome@exemple.test' }, { action: 'regler_lecture_factures_moteur' }), (e) => e.statut === 400);
    assert.match(lire('functions/src/base/porte-base.js'), /'regler_lecture_factures_moteur'\]\)/);
  });

  test('7b.6 « + Facture » n\'est PAS câblé sur l\'interrupteur (bascule non câblée) : rien ne le lit, l\'écran d\'envoi est inchangé', () => {
    assert.ok(!/lecture_factures_moteur|reglages_lecture_factures|moteur_lecture/.test(lire('js/modules/achatsfactures/upload.js')));
    const dossier = fileURLToPath(new URL('functions/src', racine));
    const lecteurs = [];
    const parcourir = (c) => { for (const e of readdirSync(c, { withFileTypes: true })) { const p = join(c, e.name); if (e.isDirectory()) parcourir(p); else if (e.name.endsWith('.js') && /lecture_factures_moteur|moteur_lecture_factures|reglages_lecture_factures/.test(readFileSync(p, 'utf8'))) lecteurs.push(p.slice(dossier.length + 1)); } };
    parcourir(dossier);
    assert.deepEqual(lecteurs.sort(), ['base/achats-base.js', 'base/porte-base.js'], 'seule l\'action d\'écriture de l\'interrupteur le mentionne côté serveur (rien ne le lit)');
    assert.ok(!/lecture_factures_moteur/.test(lire('functions/src/base/lecture-courrier.js').replace(/\/\/.*$/gm, '')), 'la lecture venue de Courrier ne dépend pas de l\'interrupteur (7b.7)');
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
