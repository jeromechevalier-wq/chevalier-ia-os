// A1b (statut des contrôles des factures, brief STATUT-CONTROLES-FACTURES §3.3) : ce qui se prouve SANS base : quelles factures chaque demande touche (A1-4), le plan et la limite (A1-15),
// la comparaison de la nuit (A1-14), les refus de `recalculer_controles` (A1-11), l'identité (A1-6), la suite d'une écriture (A1-3, A1-5, A1-7) et la base sans 138 (A1-12, A1-13).
// Le chemin entier contre un vrai PostgreSQL, avec les vrais rôles : outils/base/tester-controles-recalcul.mjs. Données inventées, exemples à 100 €.
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planifierRecalcul, comparerStatuts, statutDiffere, creerServiceRecalculControles, ligneDeJournalRecalcul, ACTION_RECALCULER, LIMITE_ECRITURES,
  SQL_ATTENTE, SQL_DEMANDES, SQL_RANGEES, SQL_ESSAI_VERROU, SQL_DELAI_INACTIVE, SEUIL_APRES_ECRITURE, PAUSE_MS, PAUSE_ECHEC_MS, PAUSE_MAX_MS } from '../functions/src/base/controles-recalcul.js';
import { SQL_PRENDRE, SQL_ECRIRE, SQL_CLORE, SQL_RETIRER, SQL_NOTER_EMPREINTE, SQL_VERROU_CALCUL } from '../functions/src/base/controles-factures.js';
import { creerAccesBase, brancherApresEcriture, ConfigurationAbsente } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { MARQUE_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';

const facture = (id, plus = {}) => ({ id, statut: 'a_valider', fournisseur: 'Fournisseur Essai', fournisseur_siren: '732829320', numero: `F-${id}`, ...plus });
const ligne = (id, plus = {}) => ({ facture_id: id, cle: 's:732829320', etat: 'aucun', nb_anomalies: 0, nb_a_verifier: 0, pastille: { niveau: 'ok', rouge: false, texte: 'tout va bien' }, version_regle: 13, ...plus });
const demande = (n, portee, plus = {}) => ({ id: `d${n}`, numero: n, portee, ...plus });

describe('A1-4 les factures que touche une demande', () => {
  const liste = [facture('a'), facture('b'), facture('c', { fournisseur_siren: '552100554' }), facture('z', { fournisseur_siren: null, fournisseur: 'Sans Siren', numero: 'F-a', montant_ht: 100 })];
  const lignes = liste.map((f) => ligne(f.id, { cle: f.fournisseur_siren ? `s:${f.fournisseur_siren}` : 'n:sans siren' }));
  const neuf = (d) => planifierRecalcul({ demandes: [d], liste, lignes, rangees: [] }).aRanger.map((l) => l.facture_id).sort();
  test('A1-4 « facture » : son groupe et les factures sans SIREN du même numéro, pas les autres fournisseurs', () => {
    assert.deepEqual(neuf(demande(1, 'facture', { facture_id: 'a' })), ['a', 'b', 'z']);
  });
  test('A1-4 « fournisseur » : sa clé seulement ; « toutes » : toutes', () => {
    assert.deepEqual(neuf(demande(1, 'fournisseur', { cle: 's:552100554' })), ['c']);
    assert.deepEqual(neuf(demande(1, 'toutes')), ['a', 'b', 'c', 'z']);
  });
  test('A1-4 ancienne clé du statut rangé : le groupe quitté est recalculé aussi', () => {
    const rangees = [ligne('a', { cle: 's:552100554' }), ligne('c', { cle: 's:552100554', pastille: { texte: 'ancien' } })];
    const p = planifierRecalcul({ demandes: [demande(1, 'facture', { facture_id: 'a' })], liste, lignes, rangees });
    assert.ok(p.aRanger.some((l) => l.facture_id === 'c'));
  });
  test('A1-4 la pastille qui cite la facture est recalculée', () => {
    const rangees = lignes.map((l) => (l.facture_id === 'c' ? { ...l, pastille: { points: [{ autre: 'a' }] } } : l));
    const p = planifierRecalcul({ demandes: [demande(1, 'facture', { facture_id: 'a' })], liste, lignes, rangees });
    assert.ok(p.aRanger.some((l) => l.facture_id === 'c'));
  });
});

describe('A1-15 le plan : limite, progrès, rien à changer', () => {
  const liste = Array.from({ length: 450 }, (_, i) => facture(`f${i}`));
  const lignes = liste.map((f) => ligne(f.id));
  test(`A1-15 au plus ${LIMITE_ECRITURES} factures par passage ; la demande reste tant que tout n’est pas écrit ; trois passages finissent`, () => {
    assert.equal(LIMITE_ECRITURES, 200);
    let rangees = [];
    const tailles = [];
    for (let i = 0; i < 3; i += 1) {
      const p = planifierRecalcul({ demandes: [demande(1, 'toutes')], liste, lignes, rangees });
      tailles.push([p.traitees, p.restantes, p.closes.length]);
      assert.ok(p.aRanger.length <= LIMITE_ECRITURES);
      rangees = [...rangees, ...p.aRanger.filter((l) => !rangees.some((r) => r.facture_id === l.facture_id))];
    }
    assert.deepEqual(tailles, [[200, 250, 0], [200, 50, 0], [50, 0, 1]]);
  });
  test('A1-15 rien n’a changé : zéro traitée, demande close', () => {
    const p = planifierRecalcul({ demandes: [demande(1, 'toutes')], liste: liste.slice(0, 2), lignes: lignes.slice(0, 2), rangees: lignes.slice(0, 2) });
    assert.deepEqual([p.traitees, p.restantes, p.closes], [0, 0, ['d1']]);
  });
  test('A1-4 une facture décidée perd son statut ; une facture absente de la liste lue n’est jamais retirée par déduction', () => {
    const l = [facture('a', { statut: 'acceptee' })];
    const p = planifierRecalcul({ demandes: [demande(1, 'toutes')], liste: l, lignes: [], rangees: [ligne('a'), ligne('inconnue')] });
    assert.deepEqual(p.aRetirer, ['a']);
  });
  test('A1-15 le même JSON avec les clés dans un autre ordre n’est pas un changement', () => {
    const r = ligne('a', { pastille: { texte: 'tout va bien', rouge: false, niveau: 'ok' } });
    assert.equal(statutDiffere(r, ligne('a')), false);
    assert.equal(statutDiffere({ ...r, version_regle: 12 }, ligne('a')), true);
  });
});

describe('A1-14 la comparaison de la nuit', () => {
  const liste = [facture('a'), facture('b'), facture('c'), facture('d', { statut: 'acceptee' }), facture('e', { extraction_erreur: MARQUE_LECTURE_DIFFEREE })];
  const lignes = ['a', 'b', 'c', 'e'].map((id) => ligne(id));
  const maintenant = Date.parse('2032-03-02T12:00:00Z');
  test('A1-14 écart, manquant, en trop ; la lecture différée est laissée de côté', () => {
    const rangees = [ligne('a', { etat: 'anomalie' }), ligne('c'), ligne('d'), ligne('e', { etat: 'anomalie' })];
    const n = comparerStatuts({ demandes: [], liste, lignes, rangees, maintenant });
    assert.deepEqual([n.controlees, n.ecarts, n.manquants, n.en_trop, n.demandes_anciennes], [4, 1, 1, 1, 0]);
  });
  test('A1-14 un écart qu’une demande en attente explique n’est pas compté ; une demande de plus de 24 h est signalée', () => {
    const n = comparerStatuts({ demandes: [demande(1, 'toutes', { demande_le: '2032-03-01T00:00:00Z' })], liste, lignes, rangees: [], maintenant });
    assert.deepEqual([n.ecarts, n.manquants, n.en_attente, n.demandes_anciennes], [0, 0, 4, 1]);
  });
});

// ---------------------------------------------------------------- le service, avec une base simulée
const CONFIG = { instance: 'p:r:i', base: 'b', espace: 'espace-essai' };
function fausseBase({ installee = true, attente = true, demandes = [demande(1, 'toutes')], rangees = [], panneSur = null, lente = 0, relations = [], factures = 1, verrouPris = true } = {}) {
  const sql = [];
  const ouvrir = async () => ({
    async interroger(q, v = []) {
      sql.push([q, v]);
      if (panneSur && panneSur.test(q)) throw Object.assign(new Error('panne'), { code: 'XX000' });
      if (q === SQL_CATALOGUE_RELATIONS) return { rows: installee ? [{ relation: 'factures_controles_etat', colonne: 'facture_id', type: 'uuid' }, ...relations] : [] };
      if (q === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (q === SQL_ATTENTE) return { rows: [{ oui: attente, factures: Math.min(factures, v[0]) }] };
      if (q === SQL_ESSAI_VERROU) return { rows: [{ pris: verrouPris }] };
      if (q === SQL_PRENDRE) { if (lente) await new Promise((f) => setTimeout(f, lente)); return { rows: [{ r: { demandes } }] }; }
      if (q === SQL_DEMANDES) return { rows: demandes };
      if (q === SQL_RANGEES) return { rows: rangees };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, sql, requetes: () => sql.map(([q]) => q) };
}
const calculFaux = async () => ({ liste: [facture('a')], pastilles: { a: { niveau: 'ok', rouge: false, texte: 'tout va bien' } } });
function monter({ base = fausseBase(), calculer = calculFaux, lireIdentite, modules = null, budgetMs, pauseMs, maintenant, config = async () => CONFIG } = {}) {
  const journal = [];
  const service = creerServiceRecalculControles({ lireConfiguration: config, ouvrirConnexion: base.ouvrir, calculer, budgetMs, pauseMs, maintenant, journal: (e) => journal.push(e),
    lireIdentite: lireIdentite ?? (async () => ({ fiche: { raison_sociale: 'Entreprise Essai', siren: '552100554' }, ancien: null, incomplet: false })),
    lireModulesActifs: modules ? async () => modules : null });
  return { service, base, journal };
}
const ecran = { voie: 'navigateur', email: 'lecteur@exemple.test' };
const appel = { action: ACTION_RECALCULER };

describe('A1-11 recalculer_controles', () => {
  test('A1-11 refusé AVANT la base à n8n, aux robots, aux assistants, sans e-mail, ou avec une clé en plus', async () => {
    const { service, base } = monter();
    for (const voie of ['n8n', 'robot_courrier', 'robot_lecture', 'routine', 'assistant', 'assistant_claude', 'assistant_chatgpt']) {
      await assert.rejects(service.executer({ voie, email: 'a@exemple.test' }, appel), (e) => e.statut === 403, voie);
    }
    await assert.rejects(service.executer({ voie: 'navigateur' }, appel), (e) => e.statut === 403);
    await assert.rejects(service.executer(ecran, { ...appel, espace: 'autre' }), (e) => e.statut === 400);
    assert.equal(base.sql.length, 0);
  });
  test('A1-11 un membre lecteur : réponse faite de nombres seulement, calcul rangé avec la raison « ouverture », demande close', async () => {
    const { service, base } = monter();
    assert.deepEqual(await service.executer(ecran, appel), { traitees: 1, restantes: 0 });
    assert.equal(base.sql.find(([q]) => q === SQL_ECRIRE)[1][1], 'ouverture');
    const q = base.requetes();
    assert.ok(q.indexOf(SQL_VERROU_CALCUL) < q.indexOf(SQL_PRENDRE) && q.indexOf(SQL_NOTER_EMPREINTE) < q.indexOf(SQL_PRENDRE), 'verrou puis empreinte, avant de prendre la file');
    assert.ok(q.includes(SQL_CLORE) && !q.includes(SQL_RETIRER));
  });
  test('A1-6 identité illisible ou incomplète : 503, rien n’est rangé', async () => {
    for (const lireIdentite of [async () => { throw new Error('x'); }, async () => ({ incomplet: true })]) {
      const { service, base } = monter({ lireIdentite });
      await assert.rejects(service.executer(ecran, appel), (e) => e.statut === 503 && e.code === 'identite_illisible');
      assert.equal(base.sql.length, 0);
    }
  });
  test('A1-7 lecture en panne avalée par l’écran : 503, ni statut ni demande close, transaction annulée', async () => {
    const base = fausseBase({ panneSur: /v_factures_test/, relations: [{ relation: 'v_factures_test', colonne: 'id', type: 'uuid' }] });
    const calculer = async (client) => { try { await client.lire('v_factures_test', { colonnes: ['id'] }); } catch { /* l'écran avale */ } return calculFaux(); };
    await assert.rejects(monter({ base, calculer }).service.executer(ecran, appel), (e) => e.statut === 503);
    assert.ok(!base.requetes().includes(SQL_CLORE));
    assert.equal(base.requetes().at(-1), 'rollback');
  });
});

describe('A1-3, A1-5, A1-7, A1-12 la suite d’une écriture', () => {
  afterEach(() => brancherApresEcriture(null));
  const ecrire = async (base, { lecture = false, options } = {}) => creerAccesBase({ ouvrirConnexion: base.ouvrir }).dansTransaction(CONFIG, { voie: 'navigateur', utilisateur: 'a@exemple.test' }, lecture, async () => 'réponse', null, options);
  test('A1-3 après une écriture : demande traitée en voie routine, raison « apres_ecriture » ; la réponse est la même', async () => {
    const { service, base } = monter();
    brancherApresEcriture(service.apresEcriture);
    assert.equal(await ecrire(base), 'réponse');
    assert.equal(base.sql.find(([q]) => q === SQL_ECRIRE)[1][1], 'apres_ecriture');
  });
  test('A1-5 jamais après une lecture ni après sa propre écriture (pas de boucle) ; rien en attente : rien n’est calculé', async () => {
    let appels = 0;
    brancherApresEcriture(async () => { appels += 1; });
    await ecrire(fausseBase(), { lecture: true });
    await ecrire(fausseBase(), { options: { sansSuite: true } });
    assert.equal(appels, 0);
    const { service, base } = monter({ base: fausseBase({ attente: false }) });
    brancherApresEcriture(service.apresEcriture);
    await ecrire(base);
    assert.ok(!base.requetes().includes(SQL_PRENDRE));
  });
  test('A1-7 le recalcul en panne ne change ni la réponse ni l’écriture ; la demande reste ; le journal ne porte que des codes', async () => {
    const { service, base, journal } = monter({ base: fausseBase({ panneSur: /factures_controles_file_prendre/ }) });
    brancherApresEcriture(service.apresEcriture);
    assert.equal(await ecrire(base), 'réponse');
    assert.ok(!base.requetes().includes(SQL_CLORE));
    assert.deepEqual(journal.map((e) => [e.action, e.motif, e.code]), [['apres_ecriture', 'echec', 'XX000']]);
  });
  test('A1-7 rien ne continue après la réponse : même lent, le calcul est fini et sa transaction fermée quand l’écriture rend la main', async () => {
    const { service, base } = monter({ base: fausseBase({ lente: 100 }), budgetMs: 20 });
    brancherApresEcriture(service.apresEcriture);
    await ecrire(base);
    const q = base.requetes();
    assert.ok(q.includes(SQL_CLORE));
    assert.equal(q.at(-1), 'commit');
    assert.ok(q.indexOf(SQL_DELAI_INACTIVE) < q.indexOf(SQL_ESSAI_VERROU), 'délai d’inactivité posé avant de prendre le verrou');
    await new Promise((f) => setTimeout(f, 50));
    assert.equal(base.requetes().length, q.length);
  });
  test('A1-7 au-delà du seuil de factures, l’écriture ne calcule pas : la demande reste, l’ouverture la traite', async () => {
    const { service, base, journal } = monter({ base: fausseBase({ factures: SEUIL_APRES_ECRITURE + 1000 }) });
    brancherApresEcriture(service.apresEcriture);
    await ecrire(base);
    assert.ok(!base.requetes().includes(SQL_PRENDRE));
    assert.deepEqual(journal.map((e) => e.motif), ['differe']);
    assert.deepEqual(await service.executer(ecran, appel), { traitees: 1, restantes: 0 });
  });
  test('A1-7 verrou tenu ailleurs : on passe son tour sans attendre, ni prise de la file ni erreur', async () => {
    const { service, base, journal } = monter({ base: fausseBase({ verrouPris: false }) });
    brancherApresEcriture(service.apresEcriture);
    await ecrire(base);
    assert.ok(!base.requetes().includes(SQL_VERROU_CALCUL) && !base.requetes().includes(SQL_PRENDRE));
    assert.deepEqual(journal, []);
  });
  test('A1-7 seule une écriture de l’écran calcule : jamais n8n, un robot, une routine ou un assistant', async () => {
    const { service, base } = monter();
    brancherApresEcriture(service.apresEcriture);
    for (const voie of ['n8n', 'robot_courrier', 'robot_lecture', 'routine', 'assistant_claude']) {
      await creerAccesBase({ ouvrirConnexion: base.ouvrir }).dansTransaction(CONFIG, { voie, utilisateur: 'a@exemple.test' }, false, async () => 'ok');
    }
    assert.ok(!base.requetes().includes(SQL_ATTENTE));
  });
  test('A1-5 un lot d’écritures ne paie qu’un calcul par période ; durée et nombre traité au journal', async () => {
    let t = 1_000_000;
    const { service, base, journal } = monter({ maintenant: () => t });
    brancherApresEcriture(service.apresEcriture);
    for (let i = 0; i < 30; i += 1) await ecrire(base);
    assert.equal(base.requetes().filter((q) => q === SQL_PRENDRE).length, 1);
    assert.deepEqual(journal.map((e) => [e.action, e.motif, e.traitees, e.restantes, e.dureeMs]), [['apres_ecriture', 'ok', 1, 0, 0]]);
    assert.equal(JSON.parse(ligneDeJournalRecalcul(journal[0])).traitees, 1);
    t += PAUSE_MS + 1;
    await ecrire(base);
    assert.equal(base.requetes().filter((q) => q === SQL_PRENDRE).length, 2);
  });
  test('A1-7 échec durable : pause doublée à chaque échec, sans dépasser le maximum', async () => {
    let t = 1_000_000;
    const { service, base } = monter({ base: fausseBase({ panneSur: /factures_controles_file_prendre/ }), maintenant: () => t });
    brancherApresEcriture(service.apresEcriture);
    const essais = () => base.requetes().filter((q) => q === SQL_PRENDRE).length;
    let pause = PAUSE_ECHEC_MS;
    for (let n = 1; n <= 9; n += 1) {
      await ecrire(base);
      assert.equal(essais(), n);
      t += pause - 1;
      await ecrire(base);
      assert.equal(essais(), n, `pause ${n}`);
      t += 1;
      pause = Math.min(pause * 2, PAUSE_MAX_MS);
    }
  });
  test('A1-7 le recalcul d’après écriture n’est branché que sur la porte de l’écran, à 512 Mo', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /if \(process\.env\.FUNCTION_TARGET === 'basePorte'\) brancherApresEcriture\(/);
    assert.match(index, /export const basePorte = onRequest\(\s*\{[^}]*memory: '512MiB'/);
  });
  test('A1-12 base sans 138, ou module Achats éteint : l’écriture réussit, rien n’est calculé, aucune erreur', async () => {
    for (const cas of [{ base: fausseBase({ installee: false }) }, { modules: ['crm'] }]) {
      const { service, base, journal } = monter(cas);
      brancherApresEcriture(service.apresEcriture);
      assert.equal(await ecrire(base), 'réponse');
      assert.ok(!base.requetes().includes(SQL_PRENDRE));
      assert.deepEqual(journal, []);
      assert.deepEqual(await service.executer(ecran, appel), { traitees: 0, restantes: 0 });
      assert.ok(['pas_installe', 'module_absent'].includes((await service.controleDeNuit()).motif));
    }
  });
});

describe('A1-13, A1-14 le contrôle de nuit', () => {
  test('A1-13 espace vide : 0 contrôlée, 0 écart, une ligne sans erreur', async () => {
    const { service, journal } = monter({ base: fausseBase({ demandes: [] }), calculer: async () => ({ liste: [], pastilles: {} }) });
    const n = await service.controleDeNuit();
    assert.deepEqual([n.motif, n.controlees, n.ecarts, n.manquants], ['ok', 0, 0, 0]);
    assert.deepEqual(journal.map((e) => e.severity), ['INFO']);
  });
  test('A1-14 un écart : journal en ERREUR, des nombres seulement ; aucun statut écrit, file non prise', async () => {
    const { service, base, journal } = monter({ base: fausseBase({ demandes: [] }) });
    const n = await service.controleDeNuit();
    assert.deepEqual([n.motif, n.manquants], ['ecart', 1]);
    assert.ok(!base.requetes().some((q) => [SQL_ECRIRE, SQL_CLORE, SQL_RETIRER, SQL_PRENDRE].includes(q)));
    const texte = ligneDeJournalRecalcul({ ...journal.at(-1), fournisseur: 'Nom', montant: '100 €' });
    assert.equal(JSON.parse(texte).severity, 'ERROR');
    assert.ok(!texte.includes('Nom') && !texte.includes('€'));
  });
  test('A1-12 porte pas branchée : la nuit finit sans erreur ; base en panne : une ligne en ERREUR, jamais d’exception', async () => {
    const absente = monter({ config: async () => { throw new ConfigurationAbsente('x'); } });
    assert.equal((await absente.service.controleDeNuit()).motif, 'pas_branchee');
    assert.deepEqual(absente.journal, []);
    const panne = monter({ base: fausseBase({ panneSur: /factures_controles_noter_empreinte/ }) });
    assert.equal((await panne.service.controleDeNuit()).motif, 'panne');
    assert.equal(panne.journal.at(-1).severity, 'ERROR');
  });
});
