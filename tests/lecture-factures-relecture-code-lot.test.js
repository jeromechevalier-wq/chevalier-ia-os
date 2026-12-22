// Relire PAR LE CODE toute facture, EN LOT (brief B6b, migration 140) : le lot (relecture-code-lot.js), le lanceur sans écran (outils/base/relire-par-code-lot.mjs) et la porte de l'écran.
// Critères R15, R16 (curseur, 25 au plus) et R20 (rien sur les négociations dans le rapport). Mécanique seulement : la lecture du PDF est DONNÉE (fonction injectée).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ErreurPorte } from '../functions/src/base/porte-requetes.js';
import {
  relireLotParCode, texteRapportCode, totauxVides, lireIdsCode, creerServiceRelectureCode, ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER, ACTION_RELIRE_CODE_LIRE, PAR_APPEL_MAX,
} from '../functions/src/base/relecture-code-lot.js';
import { CONFIG, JEROME, F1, F2, F3, ligne, facture, lecture, fauxMonde } from './faux-relecture-code.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(path.join(racine, f), 'utf8');
const bilan = (factureId, resultat, plus = {}) => ({ factureId, resultat, mots: resultat.split('+'), raisons: [], signalements: [], ecrit: resultat !== 'identique' && resultat !== 'gardee', fiche: true,
  lignes: { avant: 1, apres: 1 }, liens: { reportes: 0, reliees: 0, articles_crees: 0, sans_article: 0 }, liens_a_refaire: false, ...plus });

describe('R15 : le lot et son rapport', () => {
  test('R15 une facture après l\'autre ; totaux par mot, par raison, par signalement ; un refus attendu est compté et le lot continue', async () => {
    const vus = [];
    const r = await relireLotParCode({ ids: [F1, F2, F3], essai: false, relireUne: async (id) => {
      vus.push(id);
      if (id === F2) throw new ErreurPorte(409, 'facture_changee', 'changée');
      return id === F1 ? bilan(id, 'lignes_remplacees+type_change', { liens: { reportes: 1, reliees: 2, articles_crees: 1, sans_article: 0 } })
        : bilan(id, 'gardee', { raisons: ['geste_sur_ligne'], signalements: ['a_reprendre_a_la_main'] });
    } });
    assert.deepEqual(vus, [F1, F2, F3], 'dans l\'ordre, une après l\'autre');
    assert.equal(r.arret, 'fin');
    assert.equal(r.totaux.resultats.lignes_remplacees, 1);
    assert.equal(r.totaux.resultats.type_change, 1);
    assert.equal(r.totaux.resultats.gardee, 1);
    assert.equal(r.totaux.raisons.geste_sur_ligne, 1);
    assert.equal(r.totaux.signalements.a_reprendre_a_la_main, 1);
    assert.deepEqual(r.totaux.refus, { facture_changee: 1 });
    assert.deepEqual([r.totaux.liens_reportes, r.totaux.lignes_reliees, r.totaux.articles_crees], [1, 2, 1]);
  });
  test('R15 arrêt à la PREMIÈRE erreur inattendue : les factures restantes ne sont pas relues', async () => {
    const vus = [];
    const r = await relireLotParCode({ ids: [F1, F2, F3], relireUne: async (id) => { vus.push(id); if (id === F2) throw new Error('panne'); return bilan(id, 'identique'); } });
    assert.deepEqual([r.arret, r.non_relues, vus], ['erreur', 2, [F1, F2]]);
  });
  test('C5 arrêt à la PREMIÈRE facture dont les liens et les carnets n\'ont pas pu être refaits (croisement 137 × 140) ; le rapport dit laquelle et le code', async () => {
    const vus = [];
    const r = await relireLotParCode({ ids: [F1, F2, F3], essai: false, relireUne: async (id) => {
      vus.push(id);
      return id === F1 ? bilan(id, 'lignes_remplacees', { signalements: ['liens_a_refaire'], liens_a_refaire: true, liens_erreur: '40P01' }) : bilan(id, 'identique');
    } });
    assert.deepEqual([r.arret, r.non_relues, vus], ['liens_a_refaire', 2, [F1]]);
    assert.equal(r.totaux.liens_a_refaire, 1);
    assert.deepEqual([r.factures[0].liens_a_refaire, r.factures[0].liens_erreur], [true, '40P01']);
    const texte = texteRapportCode(r);
    assert.match(texte, /fin : liens_a_refaire/);
    assert.match(texte, /liens à refaire : 1/);
    assert.match(texte, new RegExp(`${F1}\tlignes_remplacees\t\tliens_a_refaire\tliens pas refaits : 40P01`));
    assert.match(texte, /Factures : 1 relue\(s\), 2 non relue\(s\)/);
  });
  test('R15 le rapport : totaux et une ligne par facture ; jamais un numéro, un nom ni un montant ; RIEN sur les négociations (R20)', async () => {
    const r = await relireLotParCode({ ids: [F1], relireUne: async (id) => bilan(id, 'completee') });
    const texte = texteRapportCode(r, { versionRegles: 'abcdef012345' });
    assert.match(texte, /ESSAI/);
    assert.match(texte, /Résultats : completee 1/);
    assert.match(texte, /abcdef012345/);
    assert.doesNotMatch(texte, /N-1|Fournisseur essai|100|120/, 'aucune valeur de facture');
    assert.doesNotMatch(texte, /n[ée]goci|contest|hausse/i);
    assert.doesNotMatch(JSON.stringify(totauxVides()), /n[ée]goci/i);
  });
  test('R15 le fichier des ids : uuid seulement, doublons retirés ; une ligne fausse = rien n\'est lancé', () => {
    assert.deepEqual(lireIdsCode(`${F1}\n\n${F1.toUpperCase()}\n${F2}\n`), { ids: [F1, F2] });
    assert.match(lireIdsCode(`${F1}\nN-1\n`).erreur, /1 ligne/);
  });
  test('R15 le lanceur : essai par défaut, --pour-de-bon exige --confirmer <base>, une seule portée, rapport hors du dépôt (0600), aucune IA', () => {
    const s = lire('outils/base/relire-par-code-lot.mjs');
    assert.match(s, /pourDeBon = args\.includes\('--pour-de-bon'\)/);
    assert.match(s, /--pour-de-bon exige --confirmer/);
    assert.match(s, /confirmer !== config\.base/);
    assert.match(s, /--ids <fichier> OU --fournisseur <uuid> OU --tout-l-espace/);
    assert.match(s, /mode: 0o600/);
    assert.match(s, /ne s\\'écrit jamais dans le dépôt/);
    assert.match(s, /ecrire: pourDeBon/);
    assert.doesNotMatch(s, /client-ia|creerClientIA|lireSecret\(nomSecret/);
  });
});

describe('R16 : la porte, 25 factures au plus et le curseur', () => {
  const service = (m) => creerServiceRelectureCode({ lireConfiguration: async () => CONFIG, ouvrirConnexion: m.ouvrirConnexion, stockage: m.stockage, lireFacture: m.lireFacture,
    comptesJerome: [JEROME], versionRegles: async () => 'abcdef012345' });
  test('R16 tout l\'espace : 25 factures par appel, puis suite ; une liste : celles de CET espace seulement (les autres « introuvables »)', async () => {
    const ids = Array.from({ length: 27 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const m = fauxMonde({ factures: Object.fromEntries(ids.map((id) => [id, facture()])) });
    const s = service(m);
    const un = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, tout_l_espace: true });
    assert.equal(un.factures.length, PAR_APPEL_MAX);
    assert.equal(un.suite, ids[24]);
    const deux = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, tout_l_espace: true, suite: un.suite });
    assert.deepEqual([deux.factures.length, deux.suite], [2, null]);
    const liste = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [ids[0], F3] });
    assert.deepEqual(liste.factures.find((f) => f.factureId === F3), { factureId: F3, refus: 'fiche_introuvable' });
    assert.equal(m.ecritures.fiches.length + m.ecritures.scans.length, 0, 'essai : rien d\'écrit');
  });
  test('R16 lancer pour de bon puis lire la fiche ; portée invalide refusée ; R20 la réponse ne dit rien d\'une négociation', async () => {
    const m = fauxMonde({ factures: { [F1]: facture({ negociations: 1 }) }, lu: { [F1]: lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }) } });
    const s = service(m);
    const r = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1] });
    assert.equal(r.factures[0].resultat, 'lignes_remplacees');
    assert.doesNotMatch(JSON.stringify(r), /n[ée]goci|contest|hausse/i);
    const fiches = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, facture_id: F1 });
    assert.equal(fiches.fiches.length, 2, 'la fiche de la relecture (avec la marque « liens à refaire ») puis la fiche courte qui la lève');
    assert.equal(fiches.detail, false, 'par défaut : un résumé par fiche');
    assert.ok(m.requetes.some((q) => q.sql.includes('nb_lignes_avant') && !q.sql.includes('v.lignes_avant, v.lignes_apres')), 'le résumé ne rend pas les lignes');
    const une = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, facture_id: F1, journal_id: '7' });
    assert.equal(une.detail, true);
    assert.ok(Array.isArray(une.fiches[0].lignes_avant), 'le détail d\'UNE fiche rend toutes les lignes');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, a_reprendre: true, journal_id: '7' }), (e) => e.code === 'demande_invalide');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 3 }), (e) => e.code === 'essai_perime');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1], tout_l_espace: true }), (e) => e.code === 'portee_invalide');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: Array.from({ length: 26 }, () => F1) }), (e) => e.code === 'portee_invalide');
    await assert.rejects(s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, facture_id: F1, a_reprendre: true }), (e) => e.code === 'demande_invalide');
  });
  test('R16 sans la migration 140 : « pas encore installée », rien d\'écrit', async () => {
    const m = fauxMonde({ factures: { [F1]: facture() }, installee: false });
    await assert.rejects(service(m).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }), (e) => e.code === 'non_installe' && e.statut === 503);
  });
  test('R15 absent chez les clients : functions-plateforme n\'a ni le service ni le lanceur ; noté dans .github/A-FAIRE.md', () => {
    assert.doesNotMatch(lire('functions-plateforme/src/index.js'), /creerServiceRelectureCode/);
    assert.match(lire('.github/A-FAIRE.md'), /relecture-code-lot\.js/);
  });
});
