// H2 (18/12/2026) : la porte de lecture `historique_achats` (écran « Historique » des Achats) et la règle « défaisable » écrite UNE fois (etatsAchats).
// Faux PostgreSQL, aucune base réelle, aucun réseau. Données INVENTÉES (exemple.test, « Fournisseur A », 100 €). Le cloisonnement entre espaces (H2-21) ne se prouve que sur une vraie base :
// un testeur réel reste à écrire et à lancer (PostgreSQL est absent du Mac de la PR : voir .github/A-FAIRE.md).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerGestionnaireBasePorte, validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_NAVIGATEUR } from '../functions/src/base/porte-base.js';
import {
  creerServiceHistoriqueAchats, ACTION_HISTORIQUE_ACHATS, PREFIXE_HISTORIQUE_ACHATS, SQL_AUJOURDHUI_ACHATS, SQL_HISTORIQUE_ACHATS, SQL_DECISIONS_DES_FACTURES, SQL_CORRECTIONS_DES_FACTURES, sqlHistoriquePour, TABLE_SUPPRESSIONS,
  validerHistoriqueAchats, construireHistoriqueAchats, etatsAchats, morceauxDuCurseur,
} from '../functions/src/base/historique-achats.js';
import { JOURS_MAX_HISTORIQUE, LIGNES_MAX_HISTORIQUE, bornesParis } from '../functions/src/base/historique-commun.js';
import { estEcriture } from '../js/os/supabase.js';

const ADRESSE = 'gestion@exemple.test';
const NAV = (email = ADRESSE) => ({ voie: 'navigateur', email });
const DEMANDE = { du: '2026-12-18', au: '2026-12-18' };
const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';

/** Une ligne brute de la lecture 1 (forme de la base). */
const brute = (source, id, rang, quand, sur = {}) => ({
  cle: `${source}:${id}`, source, quand: `2026-12-18 ${quand}`, quand_us: String(Date.UTC(2026, 11, 18, ...quand.split(':').map(Number)) * 1000), rang: String(rang), facture_id: F1, qui: ADRESSE, par_ou: 'ecran',
  action: source === 'decision' ? 'refuser' : source === 'correction' ? 'correction' : 'affecter',
  motif_type: null, motif: null, malgre_alerte: null, original_id: null, champ: null, ligne_id: null, lot_id: null, valeur_lue: null, valeur: null, question: null, niveau: null, bon_numero: null,
  ligne_position: null, reponse: null, chantier_id: null, categorie: null, parts: null, origine: null, fournisseur: 'Fournisseur A', numero: 'FA-100', montant_ttc: '100.00', type_document: 'facture', facture_trouvee: true, chantier: null, original_numero: null,
  ...sur,
});

function fausseBase({ page = [], decisions = [], corrections = [], echec = null } = {}) {
  const journal = [];
  let ouvertures = 0;
  const ouvrir = async () => {
    ouvertures += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (sql === SQL_AUJOURDHUI_ACHATS) return { rows: [{ aujourdhui: '2026-12-18' }] };
        if (echec) throw echec;
        if (sql === SQL_HISTORIQUE_ACHATS) return { rows: page.slice(0, valeurs[5]) };
        if (sql === SQL_DECISIONS_DES_FACTURES) return { rows: decisions.filter((d) => valeurs[0].includes(d.facture_id)) };
        if (sql === SQL_CORRECTIONS_DES_FACTURES) return { rows: corrections.filter((d) => valeurs[0].includes(d.facture_id)) };
        throw new Error(`requête inattendue : ${sql.slice(0, 60)}`);
      },
      liberer() {},
    };
  };
  return { ouvrir, journal, ouvertures: () => ouvertures, sqls: () => journal.map((j) => j.sql) };
}
function service({ base = fausseBase() } = {}) {
  const evenements = [];
  let lectures = 0;
  const s = creerServiceHistoriqueAchats({ lireConfiguration: async () => { lectures += 1; return { espace: 'espace-essai' }; }, ouvrirConnexion: base.ouvrir, journal: (e) => evenements.push(e) });
  return { s, base, evenements, lectures: () => lectures };
}
const dec = (id, facture, decision, rang) => ({ id, facture_id: facture, decision, rang: String(rang) });
const cor = (id, facture, rang, sur = {}) => ({ correction_id: id, facture_id: facture, ligne_id: null, champ: 'montant_ttc', genre: 'correction', en_vigueur: true, lot_id: null, rang: String(rang), ...sur });

describe('H2-17 droits : la voie, la personne, puis la base', () => {
  test('H2-17 la porte est un service d\'écran : préfixe = nom entier, écran seulement, une seule action, liste gelée', () => {
    const { s } = service();
    assert.deepEqual([s.prefixe, s.ecranSeulement, [...s.actions]], [PREFIXE_HISTORIQUE_ACHATS, true, [ACTION_HISTORIQUE_ACHATS]]);
    assert.equal(ACTION_HISTORIQUE_ACHATS, PREFIXE_HISTORIQUE_ACHATS, 'le préfixe est le nom ENTIER de l\'action (jamais « historique_ »)');
    assert.ok(Object.isFrozen(s.actions));
  });
  for (const voie of ['n8n', 'robot_courrier', 'assistant', 'assistant_claude', 'robot_lecture']) {
    test(`H2-17 la voie « ${voie} » : voie_refusee avant la configuration et la base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer({ voie, email: ADRESSE }, { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'voie_refusee');
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('H2-17 un compte sans adresse : acces_refuse avant la configuration et la base', async () => {
    for (const email of [undefined, '', 'sans-arobase']) {
      const p = service();
      await assert.rejects(p.s.executer({ voie: 'navigateur', email }, { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE }), (e) => e.statut === 403 && e.code === 'acces_refuse');
      assert.equal(p.base.ouvertures(), 0);
    }
  });
  test('H2-17 par la porte HTTP : n8n refusé (403) sans ouvrir la base ; l\'écran est servi ; un nom voisin n\'est pas servi', async () => {
    const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
    const base = fausseBase({ page: [brute('decision', 'd1', 1, '10:00', { action: 'refuser' })], decisions: [dec('d1', F1, 'refuser', 1)] });
    const s = creerServiceHistoriqueAchats({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir });
    const reponse = () => ({ statut: null, entetes: {}, corps: undefined, status(x) { this.statut = x; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); } });
    const g = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64), ouvrirConnexion: base.ouvrir, originesParDefaut: () => ['https://site-essai.web.app'], stockage: {},
      verifierJeton: async () => ({ email: ADRESSE, email_verified: true, role: 'authenticated', espace_base: 'espace-essai' }), estCompteAutorise: async () => true, servicesEcran: [s],
    });
    const appeler = async (methode, url, entetes, corps) => { const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v])); const res = reponse(); await g({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res); return res; };
    const NAVH = { Authorization: 'Bearer bon', Origin: 'https://site-essai.web.app' };
    const ok = await appeler('POST', '/action/historique_achats', NAVH, DEMANDE);
    assert.equal(ok.statut, 200);
    assert.equal(ok.json().ok, true);
    const avant = base.ouvertures();
    const n8n = await appeler('POST', '/action/historique_achats', { 'X-Porte-Cle': 'n'.repeat(64) }, DEMANDE);
    assert.equal(n8n.statut, 403);
    assert.equal(base.ouvertures(), avant, 'n8n : la base n\'est pas ouverte');
    assert.equal((await appeler('POST', '/action/historique_achats_autre', NAVH, DEMANDE)).statut, 404);
    // H2-28 : la lecture directe du nom du service est refusée ; les vues du bloc « Historique » de la fiche restent lisibles (« voie_refusee » seulement pour le nom du service)
    const direct = await appeler('GET', '/rest/v1/historique_achats?select=id', NAVH, undefined);
    assert.equal(direct.statut, 403);
    assert.equal(direct.json().code, 'voie_refusee');
    for (const vue of ['v_historique_facture', 'v_historique_facture_total']) {
      const r = await appeler('GET', `/rest/v1/${vue}?select=facture_id`, NAVH, undefined);
      assert.notEqual(r.statut, 403, `${vue} n'est pas refusée comme un nom de service (la base de l'essai est vide : 404 attendu, jamais 403)`);
    }
  });
});

describe('H2-18 journal et listes : rien de sensible, aucun outil MCP, aucune lecture directe', () => {
  test('H2-18 le journal ne reçoit que { evenement, action, statut, code, dureeMs } : aucun fournisseur, numéro, montant, adresse, motif', async () => {
    const p = service({ base: fausseBase({ page: [brute('decision', 'd1', 1, '10:00', { motif: 'Doublon : reçue deux fois' })], decisions: [dec('d1', F1, 'refuser', 1)] }) });
    await p.s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, du: 'x', au: 'y' }));
    await assert.rejects(p.s.executer({ voie: 'n8n', email: ADRESSE }, { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE }));
    assert.equal(p.evenements.length, 3);
    for (const e of p.evenements) {
      assert.deepEqual(Object.keys(e).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), []);
      assert.equal(e.evenement, 'historique_achats');
      assert.doesNotMatch(JSON.stringify(e), /Fournisseur A|FA-100|gestion@|Doublon|100/);
    }
    assert.deepEqual(p.evenements.map((e) => e.statut), ['ok', 'refus', 'refus']);
  });
  test('H2-18 historique_achats n\'est dans AUCUNE liste de lecture directe, de fonction ou d\'assistant ; aucun outil MCP ; le journal commun n\'est lu QUE pour les changements d\'agence (143)', () => {
    assert.ok(!LECTURES_NAVIGATEUR.includes('historique_achats') && !LECTURES_ASSISTANT.includes('historique_achats') && !RPC_NAVIGATEUR.includes('historique_achats'));
    const racine = new URL('..', import.meta.url);
    const source = readFileSync(new URL('functions/src/base/historique-achats.js', racine), 'utf8');
    // 143 (garde-fou G4) : le journal commun est lu à UN seul endroit, la source « agence », filtrée sur les changements d'agence d'une facture (S15 de achats-corriger-sans-rouvrir.test.js).
    assert.equal((source.match(/table: 'public\.journal_modifications'/g) ?? []).length, 1);
    assert.match(source, /x\.table_nom = 'factures' and x\.action = 'modification' and x\.apres ->> 'quoi' = 'changement d''agence'/);
    for (const f of ['functions/src/mcp', 'functions-plateforme/src']) {
      if (!existsSync(new URL(f, racine))) continue;
    }
    const index = readFileSync(new URL('functions/src/index.js', racine), 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceHistoriqueAchatsPorte/);
    assert.ok(!existsSync(new URL('functions-plateforme/src/base', racine)), 'absent chez les clients de la plateforme');
  });
  test('H2-18 `historique_achats` est une lecture : le client de la base ne vide pas ses instantanés pour elle', () => {
    assert.equal(estEcriture('/action/historique_achats', { ...DEMANDE }), false);
    assert.equal(estEcriture('/action/historique_achats_autre', {}), true, 'une autre action reste une écriture');
  });
});

describe('H2-19 une demande invalide est refusée avant la base', () => {
  const mauvaises = [
    ['du manquant', { au: '2026-12-18' }], ['au manquant', { du: '2026-12-18' }], ['une date qui n\'existe pas (31 février)', { du: '2026-02-31', au: '2026-03-01' }],
    ['une date mal écrite', { du: '18/12/2026', au: '2026-12-18' }], ['du après au', { du: '2026-12-19', au: '2026-12-18' }], ['93 jours d\'écart', { du: '2026-09-16', au: '2026-12-18' }],
    ['un an entier', { du: '2025-12-19', au: '2026-12-18' }], ['curseur illisible', { ...DEMANDE, avant: 'abc' }], ['curseur d\'un autre journal', { ...DEMANDE, avant: '1|inconnu|1' }],
    ['curseur en nombre', { ...DEMANDE, avant: 51 }], ['limite 0', { ...DEMANDE, limite: 0 }], ['limite 201', { ...DEMANDE, limite: 201 }], ['limite à virgule', { ...DEMANDE, limite: 10.5 }],
    ['une clé inconnue', { ...DEMANDE, facture_id: 'x' }],
  ];
  for (const [libelle, demande] of mauvaises) {
    test(`H2-19 ${libelle} : 400 demande_invalide, ni configuration ni base`, async () => {
      const p = service();
      await assert.rejects(p.s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...demande }), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.lectures(), 0);
      assert.equal(p.base.ouvertures(), 0);
    });
  }
  test('H2-19 92 jours d\'écart acceptés, 93 refusés ; limite 1 et 200 acceptées, défaut 100 ; curseur valide accepté', () => {
    assert.deepEqual(validerHistoriqueAchats({ du: '2026-09-17', au: '2026-12-18' }), { du: '2026-09-17', au: '2026-12-18', avant: null, limite: 100 });
    assert.throws(() => validerHistoriqueAchats({ du: '2026-09-16', au: '2026-12-18' }));
    assert.equal(validerHistoriqueAchats({ ...DEMANDE, limite: 1 }).limite, 1);
    assert.equal(validerHistoriqueAchats({ ...DEMANDE, limite: 200 }).limite, 200);
    assert.equal(validerHistoriqueAchats({ ...DEMANDE, avant: '1766000000000000|correction|42' }).avant, '1766000000000000|correction|42');
    assert.equal(JOURS_MAX_HISTORIQUE, 92);
  });
});

describe('H2-20 « défaisable » : calculé sur TOUT l\'historique de la facture, pas sur la page', () => {
  test('H2-20 un rejet d\'hier annulé aujourd\'hui sort defait: true ; le rejet le plus récent se défait ; les autres décisions : pas_ici', () => {
    const e = etatsAchats({ decisions: [dec('d3', F1, 'rejet_annule', 30), dec('d2', F1, 'refuser', 20), dec('d1', F1, 'accepter', 10), dec('e2', F2, 'refuser', 21), dec('e1', F2, 'rouverte', 11)] });
    assert.deepEqual(e.get('decision:d2'), { defait: true, defaisable: false, raison: 'deja_defait', geste: null });
    assert.deepEqual(e.get('decision:d3'), { defait: false, defaisable: false, raison: 'pas_ici', geste: null });
    assert.deepEqual(e.get('decision:d1'), { defait: false, defaisable: false, raison: 'pas_ici', geste: null });
    assert.deepEqual(e.get('decision:e2'), { defait: false, defaisable: true, raison: null, geste: 'annuler_rejet' });
  });
  test('H2-20 une correction en vigueur se défait ; recorrigée : remplacee ; remise à la valeur lue : defait ; un lot : une ligne à la fois', () => {
    const e = etatsAchats({ corrections: [
      cor('c3', F1, 30, { en_vigueur: true }), cor('c2', F1, 20, { en_vigueur: false }), cor('c1', F1, 10, { en_vigueur: false }),
      cor('r2', F2, 30, { genre: 'retour_lue', en_vigueur: true }), cor('r1', F2, 20, { en_vigueur: false }),
      cor('l1', F2, 25, { ligne_id: 'L1', champ: 'ligne_quantite', lot_id: 'LOT' }), cor('l2', F2, 26, { ligne_id: 'L2', champ: 'ligne_quantite', lot_id: 'LOT' }),
    ] });
    assert.deepEqual(e.get('correction:c3'), { defait: false, defaisable: true, raison: null, geste: 'revenir_valeur_lue' });
    assert.equal(e.get('correction:c2').raison, 'remplacee');
    assert.equal(e.get('correction:c1').raison, 'remplacee');
    assert.deepEqual(e.get('correction:r1'), { defait: true, defaisable: false, raison: 'deja_defait', geste: null });
    assert.equal(e.get('correction:r2').raison, 'pas_ici');
    assert.equal(e.get('correction:l1').defaisable && e.get('correction:l2').defaisable, true, 'chaque ligne d\'un lot se défait à son tour');
  });
  test('H2-20 par la porte : la page n\'a que le rejet d\'hier ; l\'annulation d\'aujourd\'hui est hors page mais le rejet sort defait', async () => {
    const page = [brute('decision', 'd2', 20, '09:00', { action: 'refuser', motif: 'Doublon' }), brute('correction', 'c1', 10, '08:00', { action: 'correction', champ: 'montant_ttc', valeur_lue: '205', valeur: '250' })];
    const base = fausseBase({ page, decisions: [dec('d3', F1, 'rejet_annule', 30), dec('d2', F1, 'refuser', 20)], corrections: [cor('c1', F1, 10, { en_vigueur: false }), cor('c9', F1, 40, { en_vigueur: true })] });
    const r = await service({ base }).s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE });
    assert.deepEqual(r.entrees.map((e) => [e.id, e.defait, e.defaisable, e.raison, e.geste]), [['decision:d2', true, false, 'deja_defait', null], ['correction:c1', false, false, 'remplacee', null]]);
    assert.equal(r.aujourdhui, '2026-12-18');
    assert.equal(r.entrees[1].montant, 10000);
  });
  test('H2-20 plus de 20 000 lignes d\'historique : refus clair `trop_de_lignes` (500), jamais une coupe silencieuse', () => {
    const trop = Array.from({ length: LIGNES_MAX_HISTORIQUE + 1 }, (_, i) => dec(`d${i}`, F1, 'accepter', i + 1));
    assert.throws(() => construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [], decisions: trop, corrections: [] }), (e) => e.statut === 500 && e.code === 'trop_de_lignes');
  });
});

describe('H2-12 pages et curseur : fabriqué en SQL, un ordre total, jamais un trou ni un doublon', () => {
  test('H2-12 le SQL : trois journaux (+ les changements d’agence de 143), bornes de Paris indexables, tri quand/source/rang, curseur en microsecondes fabriqué en SQL, page choisie AVANT les jointures', () => {
    const sql = SQL_HISTORIQUE_ACHATS;
    assert.ok(!/select \*\s+from public\./.test(sql) && !/\.\*/.test(sql));
    for (const t of ['public.factures_decisions', 'public.factures_corrections', 'public.affectations_achats']) assert.ok(sql.includes(`from ${t} x`), t);
    // 143 (G4) : le journal général n'est lu QUE pour les changements d'agence d'une facture (filtre complet).
    assert.equal((sql.match(/journal_modifications/g) ?? []).length, 1);
    assert.ok(sql.includes("from public.journal_modifications x where " + bornesParis('x.quand') + " and x.table_nom = 'factures' and x.action = 'modification' and x.apres ->> 'quoi' = 'changement d''agence'"));
    const fin = sql.indexOf(') select ');
    assert.ok(sql.startsWith('with page as (select * from (') && fin > 0);
    const page = sql.slice(0, fin);
    const suite = sql.slice(fin);
    assert.ok(!/left join/.test(page), 'aucune jointure dans le choix de la page');
    assert.equal(page.split('union all').length, 4);
    assert.ok(page.includes(bornesParis('x.decide_le')) && page.includes(bornesParis('x.cree_le')) && page.includes(bornesParis('coalesce(x.corrige_le, x.cree_le)')));
    assert.ok(page.includes('x.archive_le is null'), 'les corrections archivées sont ignorées (même règle que v_corrections_facture)');
    assert.ok(page.endsWith('order by u.quand desc, u.source collate "C" desc, u.rang desc limit $6::int'));
    assert.ok(suite.includes('(extract(epoch from p.quand) * 1000000)::bigint::text as quand_us'));
    assert.ok(suite.includes('left join public.factures f on f.id = p.facture_id') && suite.includes('left join public.chantiers c on c.id = p.chantier_id'));
    assert.ok(!/\$[1-5]/.test(suite) && !/\$6/.test(suite), 'les paramètres ne servent qu\'au choix de la page');
    assert.ok(!/[^$]\$7/.test(sql));
  });
  test('H2-12 la demande lit limite + 1 lignes ; trois entrées au MÊME instant, limite 2 : la page 2 rend la 3e, sans doublon', async () => {
    const memeInstant = (source, id, rang) => brute(source, id, rang, '10:00', { action: source === 'decision' ? 'accepter' : source === 'correction' ? 'correction' : 'affecter' });
    const toutes = [memeInstant('decision', 'a', 7), memeInstant('correction', 'b', 5), memeInstant('correction', 'c', 4), memeInstant('affectation', 'd', 9)];
    // Le faux « tri + curseur » de la base : quand desc, source desc (C), rang desc ; strictement avant le curseur.
    const ordre = [...toutes].sort((x, y) => (y.quand_us > x.quand_us ? 1 : y.quand_us < x.quand_us ? -1 : (y.source > x.source ? 1 : y.source < x.source ? -1 : Number(BigInt(y.rang) - BigInt(x.rang)))));
    const apres = (curseur) => { if (!curseur) return ordre; const [us, source, rang] = morceauxDuCurseur(curseur); const i = ordre.findIndex((r) => r.quand_us === us && r.source === source && r.rang === rang); return ordre.slice(i + 1); };
    let vu = [];
    let curseur = null;
    for (let tour = 0; tour < 5; tour += 1) {
      const base = fausseBase({ page: apres(curseur) });
      const r = await service({ base }).s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE, limite: 2, ...(curseur ? { avant: curseur } : {}) });
      assert.deepEqual(base.journal.find((j) => j.sql === SQL_HISTORIQUE_ACHATS).valeurs.slice(5), [3], 'limite + 1');
      vu = [...vu, ...r.entrees.map((e) => e.id)];
      curseur = r.curseur;
      if (r.fini) break;
    }
    assert.deepEqual(vu, ['decision:a', 'correction:b', 'correction:c', 'affectation:d'].sort((x, y) => ordre.findIndex((r) => r.cle === x) - ordre.findIndex((r) => r.cle === y)));
    assert.equal(new Set(vu).size, 4, 'aucun doublon, aucun trou');
    assert.ok(/^\d{1,20}\|(decision|correction|affectation)\|\d{1,18}$/.test('1766000000000000|decision|7'));
  });
  test('H2-12 le curseur est fabriqué en SQL (microsecondes), le rang comparé en BigInt, jamais converti en nombre à virgule', () => {
    const source = readFileSync(new URL('../functions/src/base/historique-achats.js', import.meta.url), 'utf8');
    assert.ok(!/toISOString|new Date\(/.test(source));
    assert.deepEqual(morceauxDuCurseur('1766|decision|7'), ['1766', 'decision', '7']);
    assert.deepEqual(morceauxDuCurseur(null), [null, null, null]);
    const grand = ['9007199254740993', '9007199254740992'];
    const e = etatsAchats({ decisions: [dec('x', F1, 'refuser', grand[0]), dec('y', F1, 'rejet_annule', grand[1])] });
    assert.equal(e.get('decision:x').defaisable, true, 'le rang 9007199254740993 est plus grand que …992 (BigInt)');
  });
});

describe('H2-22 les bornes du jour en heure de Paris (heure d\'été et d\'hiver)', () => {
  test('H2-22 les bornes sont `>= minuit de Paris du premier jour` et `< minuit de Paris du lendemain du dernier jour`', () => {
    assert.equal(bornesParis('h.quand'), "h.quand >= ($1::date)::timestamp at time zone 'Europe/Paris' and h.quand < (($2::date + 1)::timestamp at time zone 'Europe/Paris')");
    for (const sql of [SQL_HISTORIQUE_ACHATS]) assert.doesNotMatch(sql, /at time zone 'Europe\/Paris'\)::date between/);
  });
  test('H2-22 modèle des bornes : mêmes entrées que « le jour de Paris entre du et au » aux changements d\'heure (29/03 et 25/10/2026) et à minuit', () => {
    const parisEn = (t) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));
    const minuitParis = (jour) => { // minuit à Paris d'un jour AAAA-MM-JJ, en millisecondes UTC (heure d'hiver : UTC+1, heure d'été : UTC+2)
      const [a, m, j] = jour.split('-').map(Number);
      return [1, 2].map((decalage) => Date.UTC(a, m - 1, j, 0, 0, 0) - decalage * 3600_000).find((t) => parisEn(t) === `${jour} 00 h 00`) ?? null;
    };
    const jourParis = (t) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
    const lendemain = (jour) => { const d = new Date(`${jour}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
    for (const [du, au] of [['2026-03-28', '2026-03-29'], ['2026-03-29', '2026-03-29'], ['2026-10-24', '2026-10-25'], ['2026-10-25', '2026-10-25'], ['2026-12-18', '2026-12-18']]) {
      const debut = minuitParis(du);
      const fin = minuitParis(lendemain(au));
      assert.ok(debut !== null && fin !== null, `minuit de Paris trouvé pour ${du} / ${lendemain(au)}`);
      for (let t = debut - 7200_000; t < fin + 7200_000; t += 1800_000) {
        const ancien = jourParis(t) >= du && jourParis(t) <= au;
        const nouveau = t >= debut && t < fin;
        assert.equal(nouveau, ancien, `${du}..${au} à ${new Date(t).toISOString()}`);
      }
    }
  });
});

describe('H2-28 le préfixe du service ne cache pas les vues du bloc « Historique » de la fiche', () => {
  test('H2-28 aucun service n\'a le préfixe « historique_ » ; le préfixe est le nom entier ; v_historique_facture reste dans les lectures de l\'écran', () => {
    const { s } = service();
    assert.notEqual(s.prefixe, 'historique_');
    assert.ok(!'v_historique_facture'.startsWith(s.prefixe) && !'v_historique_facture'.startsWith(`v_${s.prefixe}`));
    assert.ok(!'v_historique_facture_total'.startsWith(`v_${s.prefixe}`));
    for (const v of ['v_historique_facture', 'v_historique_facture_total']) assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
  });
});

describe('H2-3 à H2-6 la réponse de la porte : texte brut, aucun mot français, montant en centimes', () => {
  test('H2-6 un avoir : montant en centimes positifs + avoir: true (le signe vient du type) ; un montant absent : null', () => {
    const r = construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [brute('decision', 'd1', 1, '10:00', { type_document: 'avoir' }), brute('decision', 'd2', 2, '11:00', { montant_ttc: null, fournisseur: null, numero: null })], decisions: [], corrections: [] }, { limite: 100 });
    assert.deepEqual(r.entrees.map((e) => [e.montant, e.avoir, e.fournisseur, e.numero]), [[10000, true, 'Fournisseur A', 'FA-100'], [null, false, null, null]]);
    assert.equal(r.fini, true);
    assert.equal(r.curseur, null);
  });
  test('H2-5 une affectation : question, niveau, réponse, chantier, catégorie, nombre de parts, origine ; aucun texte en français côté serveur', () => {
    const [a] = construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [brute('affectation', 'a1', 1, '10:00', { question: 'ou', niveau: 'ligne', ligne_position: 2, reponse: 'partage', chantier: 'Chantier 1', parts: [{}, {}, {}], origine: 'cadre_chantier' })], decisions: [], corrections: [] }).entrees;
    assert.deepEqual([a.action, a.question, a.niveau, a.ligne_position, a.reponse, a.chantier, a.parts, a.origine, a.defaisable, a.raison], ['affecter', 'ou', 'ligne', 2, 'partage', 'Chantier 1', 3, 'cadre_chantier', false, 'pas_ici']);
    assert.ok(!/[à-ÿ]/.test(Object.keys(a).join('')));
  });
  test('H2-3 un seul champ « motif » : celui du refus pour une facture rejetée', () => {
    const [a] = construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [brute('decision', 'd1', 1, '10:00', { motif: 'Doublon : reçue deux fois', original_id: F2, original_numero: 'FA-99' })], decisions: [dec('d1', F1, 'refuser', 1)], corrections: [] }).entrees;
    assert.deepEqual([a.motif, a.original_numero, a.defaisable, a.geste], ['Doublon : reçue deux fois', 'FA-99', true, 'annuler_rejet']);
    const sql = SQL_HISTORIQUE_ACHATS;
    assert.ok(sql.includes("case x.decision when 'refuser' then x.motif_refus when 'accepter' then x.motif_acceptation else x.motif end"));
  });
  test('H2-19 deux lectures du MÊME état : une transaction en lecture seule (repeatable read), le rôle porte, l\'espace posé par le serveur', async () => {
    const p = service({ base: fausseBase({ page: [brute('decision', 'd1', 1, '10:00')], decisions: [dec('d1', F1, 'refuser', 1)] }) });
    await p.s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE });
    const sqls = p.base.sqls();
    assert.equal(sqls[0], 'begin isolation level repeatable read read only');
    assert.ok(sqls.some((s) => s === 'set local role porte'));
    assert.ok(sqls.includes('commit'));
    assert.equal(sqls.filter((s) => s === SQL_HISTORIQUE_ACHATS).length, 1);
    const set = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(set.valeurs[0], 'espace-essai');
  });
  test('H2-19 base en panne : 503 base_injoignable / erreur_base, message sans aucun détail', async () => {
    const p = service({ base: fausseBase({ echec: Object.assign(new Error('relation "factures_decisions" n\'existe pas, mdp-essai'), { code: '42P01' }) }) });
    await assert.rejects(p.s.executer(NAV(), { action: ACTION_HISTORIQUE_ACHATS, ...DEMANDE }), (e) => e.statut === 503 && !/factures_decisions|mdp-essai/.test(e.message));
  });
});

describe('206 : les suppressions et les remises dans l\'Historique (29/12/2026)', () => {
  const avec = { relations: new Map([[TABLE_SUPPRESSIONS, new Map()]]) };
  test('206-H1 base sans 206 : le SQL d\'avant, sans la table ; avec 206 : une branche de plus, filtrée et bornée comme les autres', () => {
    assert.equal(sqlHistoriquePour({ relations: new Map() }), SQL_HISTORIQUE_ACHATS);
    assert.ok(!SQL_HISTORIQUE_ACHATS.includes('achats_suppressions'));
    const sql = sqlHistoriquePour(avec);
    const page = sql.slice(0, sql.indexOf(') select p.cle'));
    assert.equal(page.split('union all').length, SQL_HISTORIQUE_ACHATS.slice(0, SQL_HISTORIQUE_ACHATS.indexOf(') select p.cle')).split('union all').length + 1);
    assert.match(sql, /from public\.achats_suppressions x where x\.cree_le >= /);
    assert.match(sql, /r\.facture_id = x\.facture_id and r\.ordre > x\.ordre/);
    assert.match(sql, /r\.bl_recu_id = x\.bl_recu_id and r\.ordre > x\.ordre/);
  });
  const trace = (sur) => brute('suppression', 's1', 1, '10:00', { action: 'supprimer', motif: 'Essai', fournisseur: null, numero: null, montant_ttc: null, type_document: null, facture_trouvee: false,
    piece: 'facture', piece_fournisseur: 'Fournisseur A', piece_numero: 'FA-100', piece_montant: '100.00', piece_type: 'facture', piece_fichier: null, bl_recu_id: null, encore_supprimee: true, ...sur });
  const entree = (sur) => construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [trace(sur)] }).entrees[0];
  test('206-H2 une suppression en cours : la pièce vient de la trace, « remettre » est possible ; remise ensuite : defait', () => {
    const e = entree();
    assert.deepEqual([e.fournisseur, e.numero, e.montant, e.motif, e.qui, e.piece, e.geste, e.defaisable, e.defait], ['Fournisseur A', 'FA-100', 10000, 'Essai', ADRESSE, 'facture', 'remettre', true, false]);
    const apres = entree({ encore_supprimee: false, facture_trouvee: true });
    assert.deepEqual([apres.geste, apres.defaisable, apres.defait], [null, false, true]);
    assert.deepEqual([entree({ action: 'remettre', encore_supprimee: false }).geste, entree({ action: 'remettre', encore_supprimee: false }).defait], [null, false]);
  });
  test('206-H3 un bon de livraison supprimé : sans facture, avec son identifiant et son fichier', () => {
    const e = entree({ facture_id: null, piece: 'bl', bl_recu_id: F2, piece_numero: null, piece_montant: null, piece_fichier: 'bon.pdf' });
    assert.deepEqual([e.piece, e.bl_recu_id, e.fichier, e.facture_id, e.geste], ['bl', F2, 'bon.pdf', null, 'remettre']);
  });
  test('206-H4 le curseur d\'une page qui finit sur une suppression est accepté', () => {
    const r = construireHistoriqueAchats({ aujourdhui: '2026-12-18', rows: [trace(), trace({ cle: 'suppression:s2' })] }, { limite: 1 });
    assert.doesNotThrow(() => validerHistoriqueAchats({ ...DEMANDE, avant: r.curseur }));
  });
});
