// Trésorerie PR 2 : le pont des Achats (functions/src/base/pont-tresorerie.js, migration 083). Ce fichier prouve ce qui se joue SANS base : le fichier ne fait qu'appeler des fonctions de la base,
// une facture en échec ne bloque pas les suivantes, le contrôle de nuit écrit une ligne au format fixe, la voie « routine » est neutre. Ce qui touche la vraie base (cloisonnement, courses, lecture seule)
// se prouve par outils/base/tests/83_tresorerie_pont.sql et outils/base/tester-pont.mjs. Aucun appel réseau, données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerServicePont, ligneDeJournalPont, MESSAGE_ALERTE_CONTROLE, TAILLE_PAGE } from '../functions/src/base/pont-tresorerie.js';
import { ConfigurationAbsente, ROLES, PAR_OU, UTILISATEUR_ROUTINE } from '../functions/src/base/porte-base.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const CONFIG = { espace: 'espace-a' };
const uuid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

/** Une fausse base : répond selon le texte de la requête ; `regles` fournit les réponses, `appels` garde tout ce qui a été demandé. */
function fausseBase({ depart = '2026-12-01', listes = {}, geste = () => ({ ok: true, fait: true }), controle = null, echecListe = null, echecDepart = null } = {}) {
  const appels = [];
  const ouvrir = async () => ({
    liberer() {},
    async interroger(sql, valeurs = []) {
      appels.push({ sql, valeurs });
      if (/^(begin|commit|rollback|set constraints)/.test(sql)) return { rows: [] };
      if (/set_config|select set_config/.test(sql)) return { rows: [] };
      if (/tresorerie_pont_depart/.test(sql)) { if (echecDepart) throw echecDepart; return { rows: [{ depart }] }; }
      if (/tresorerie_pont_controle/.test(sql)) return { rows: [{ controle }] };
      const liste = /from public\.(tresorerie_pont_a_\w+)\(/.exec(sql);
      if (liste) { if (echecListe) throw echecListe; const f = listes[liste[1]]; return { rows: f ? f(valeurs) : [] }; }
      const g = /select public\.(tresorerie_pont_\w+)\(\$1/.exec(sql);
      if (g) return { rows: [{ resultat: geste(g[1], valeurs[0]) }] };
      return { rows: [] };
    },
  });
  return { ouvrir, appels };
}
const service = (base, extra = {}) => {
  const journal = [];
  const s = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, journal: (e) => journal.push(e), ...extra });
  return { s, journal };
};

describe('PR 2 de la Trésorerie : le pont', () => {
  test('T-PR2.5 jour J non réglé : une seule requête, aucun geste, sortie sans erreur', async () => {
    const base = fausseBase({ depart: null });
    const { s, journal } = service(base);
    const r = await s.passage();
    assert.equal(r.rien, 'jour_j_non_regle');
    assert.equal(base.appels.filter((a) => /tresorerie_pont_/.test(a.sql)).length, 1, 'une seule requête métier');
    assert.equal(journal.length, 0, 'C4 : la passe de 5 minutes n\'écrit aucune ligne de journal quand le jour J n\'est pas réglé');
  });

  test('T-PR2.7 (3)(4) 40 factures en échec ne bloquent pas la 41e ; les erreurs sont comptées, journalisées avec le code et l\'uuid seulement', async () => {
    const cibles = Array.from({ length: 41 }, (_, i) => ({ cible_id: uuid(i + 1), arrivee: '2026-12-02T10:00:00.000000Z' }));
    const base = fausseBase({
      listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? cibles.slice(0, TAILLE_PAGE) : []) },
      geste: (nom, id) => { if (Number(id.slice(-12)) <= 40) { const e = new Error('texte secret de facture'); e.code = '23505'; throw e; } return { ok: true, fait: true }; },
    });
    const { s, journal } = service(base);
    const r = await s.passage();
    assert.equal(r.ajoutees, 1, 'la 41e est ajoutée');
    assert.equal(r.erreurs, 40);
    const erreurs = journal.filter((e) => e.action === 'pont_geste');
    assert.equal(erreurs.length, 40);
    for (const e of erreurs) { assert.equal(e.code, '23505'); const l = ligneDeJournalPont(e); assert.ok(!/secret/.test(l), 'aucun texte de facture dans le journal'); assert.ok(UUID_OU_RIEN(l)); }
    assert.equal(journal.at(-1).severity, 'ERROR');
  });

  test('T-PR5.10 la création à l\'avance des dépenses qui reviennent : indépendante du jour J, un échec ne bloque pas les suivantes, journal sans valeur', async () => {
    const cibles = Array.from({ length: 3 }, (_, i) => ({ cible_id: uuid(i + 1), arrivee: '2026-12-02T10:00:00.000000Z' }));
    const base = fausseBase({
      depart: null,
      listes: { tresorerie_pont_a_generer: (v) => (v[0] === null ? cibles : []) },
      geste: (nom, id) => { if (id === uuid(1)) { const e = new Error('texte secret 100 €'); e.code = '23505'; throw e; } return { ok: true, fait: true, creees: 3 }; },
    });
    const { s, journal } = service(base);
    const r = await s.generation();
    assert.equal(r.repetitions, 2);
    assert.equal(r.creees, 6);
    assert.equal(r.erreurs, 1);
    assert.ok(!base.appels.some((a) => /tresorerie_pont_depart/.test(a.sql)), 'la création ne regarde pas le jour J');
    assert.ok(base.appels.every((a) => !/tresorerie_pont_(a_ajouter|ajouter|retirer|remettre|dater)/.test(a.sql)), 'elle n\'appelle que ses deux fonctions');
    for (const e of journal) assert.ok(!/secret|100/.test(JSON.stringify(e)), 'aucune valeur dans le journal');
    assert.equal(journal.at(-1).severity, 'ERROR');
  });
  test('T-PR5.10 la création à l\'avance : sans configuration ou sans migration, fin silencieuse', async () => {
    const sans = creerServicePont({ lireConfiguration: async () => { throw new ConfigurationAbsente(); }, ouvrirConnexion: fausseBase().ouvrir, journal: () => { throw new Error('rien à écrire'); } });
    assert.equal((await sans.generation()).motif, 'pas_branchee');
    const e = new Error('absente'); e.code = '42883';
    const { s } = service(fausseBase({ echecListe: e }));
    assert.equal((await s.generation()).motif, 'pas_installe');
  });

  test('reprise : une connexion perdue est réessayée au plus 3 fois, une autre erreur jamais', async () => {
    let n = 0;
    const base = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [{ cible_id: uuid(1), arrivee: '2026-12-02T10:00:00.000000Z' }] : []) },
      geste: () => { n += 1; const e = new Error('coupure'); e.code = '57P01'; throw e; } });
    const { s } = service(base);
    const r = await s.passage();
    assert.equal(n, 3, 'trois essais');
    assert.equal(r.erreurs, 1);
    let m = 0;
    const base2 = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [{ cible_id: uuid(1), arrivee: '2026-12-02T10:00:00.000000Z' }] : []) },
      geste: () => { m += 1; const e = new Error('x'); e.code = '23505'; throw e; } });
    await service(base2).s.passage();
    assert.equal(m, 1, 'un seul essai');
  });

  test('sorties silencieuses : migration absente ; refus = ERREUR ; configuration absente = silence', async () => {
    for (const code of ['42883', '42P01', '3F000']) {
      const e = new Error('absent'); e.code = code;
      const { s, journal } = service(fausseBase({ echecDepart: e }));
      assert.equal((await s.passage()).rien, 'pas_installe');
      assert.equal(journal.length, 0, 'C4 : migration absente : aucune ligne de journal');
    }
    for (const e of [Object.assign(new Error('refus'), { code: '42501' }), Object.assign(new Error('refus'), { code: 'P0001', detail: 'acces_refuse' })]) {
      const { s, journal } = service(fausseBase({ echecDepart: e }));
      assert.equal((await s.passage()).rien, 'acces_refuse');
      assert.equal(journal.at(-1).severity, 'ERROR', 'un refus de la base n\'est jamais silencieux');
    }
    const j2 = [];
    const s2 = creerServicePont({ lireConfiguration: async () => { throw new ConfigurationAbsente('x'); }, ouvrirConnexion: async () => { throw new Error('jamais'); }, journal: (e) => j2.push(e) });
    assert.equal((await s2.passage()).rien, 'pas_branchee');
    assert.equal(j2.length, 0, 'C4 : pas branchée : aucune ligne de journal');
    const e3 = Object.assign(new Error('inattendue'), { code: 'XX000' });
    const { s: s3, journal: j3 } = service(fausseBase({ echecDepart: e3 }));
    assert.equal((await s3.passage()).rien, 'panne', 'M2 : une panne inattendue est rendue, pas relancée');
    assert.equal(j3.at(-1).severity, 'ERROR');
  });

  test('budget : au-delà de la durée, le passage s\'arrête proprement', async () => {
    let t = 0;
    const base = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [{ cible_id: uuid(1), arrivee: 'a' }, { cible_id: uuid(2), arrivee: 'b' }] : []) },
      geste: () => { t += 200_000; return { ok: true, fait: true }; } });
    const { s } = service(base, { maintenant: () => t });
    const r = await s.passage({ budgetMs: 120_000 });
    assert.equal(r.rien, 'budget_epuise');
    assert.equal(r.ajoutees, 1);
  });

  test('pages : le curseur (heure à la microseconde en texte, puis identifiant) est rendu tel quel à la page suivante', async () => {
    const page1 = Array.from({ length: TAILLE_PAGE }, (_, i) => ({ cible_id: uuid(i + 1), arrivee: `2026-12-02T10:00:00.${String(i).padStart(6, '0')}Z` }));
    const vus = [];
    const base = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => { vus.push(v.slice(0, 2)); return v[0] === null ? page1 : []; } } });
    const { s } = service(base);
    const r = await s.passage();
    assert.equal(r.ajoutees, TAILLE_PAGE);
    assert.deepEqual(vus[1], [page1.at(-1).arrivee, page1.at(-1).cible_id]);
  });

  test('T-PR2.10 contrôle de nuit : jour J non réglé = INFO dédiée ; écart = ERREUR au message fixe ; sans écart = INFO ; une réparation qui échoue n\'empêche pas le contrôle', async () => {
    let base = fausseBase({ controle: { jour_j: false } });
    let { s, journal } = service(base);
    await s.controleDeNuit({ reparer: async () => ({}) });
    assert.equal(journal.at(-1).severity, 'INFO'); assert.match(journal.at(-1).message, /jour J non réglé/);
    base = fausseBase({ controle: { jour_j: true, a: 1, c: 0, d: 0, g: 0, f: 2 } });
    ({ s, journal } = service(base));
    let r = await s.controleDeNuit({ reparer: async () => { throw new Error('réparation coupée'); } });
    assert.equal(r.ecart, true);
    assert.equal(journal.at(-1).severity, 'ERROR'); assert.equal(journal.at(-1).message, MESSAGE_ALERTE_CONTROLE);
    assert.deepEqual([journal.at(-1).a, journal.at(-1).c, journal.at(-1).d, journal.at(-1).g, journal.at(-1).f], [1, 0, 0, 0, 2]);
    base = fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 3 } });
    ({ s, journal } = service(base));
    r = await s.controleDeNuit({ reparer: async () => ({ ajoutees: 2 }) });
    assert.equal(r.ecart, false, '(f) est une information, jamais une erreur');
    assert.equal(journal.at(-1).severity, 'INFO'); assert.equal(journal.at(-1).reparees, 2);
    for (const e of [{ ...journal.at(-1) }]) assert.ok(Object.keys(JSON.parse(ligneDeJournalPont(e))).every((k) => ['severity', 'message', 'action', 'a', 'c', 'd', 'e', 'g', 'f', 'erreurs', 'reparees', 'figees', 'figees_corrigees', 'dureeMs'].includes(k)));
  });

  test('C5 toute ERREUR du contrôle de nuit porte le message fixe de l\'alerte (refus, configuration illisible, réparation en échec)', async () => {
    const refus = Object.assign(new Error('refus'), { code: '42501' });
    let { s, journal } = service(fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 0 } }), {});
    ({ s, journal } = service({ ...fausseBase({}), ouvrir: fausseBase({ echecDepart: refus }).ouvrir }));
    // contrôle refusé par la base : l'ouverture échoue sur la requête de contrôle
    const baseRefus = { appels: [], ouvrir: async () => ({ liberer() {}, async interroger(sql) { if (/tresorerie_pont_controle/.test(sql)) throw refus; return { rows: [] }; } }) };
    ({ s, journal } = service(baseRefus));
    await s.controleDeNuit({ reparer: async () => ({}) });
    assert.equal(journal.at(-1).severity, 'ERROR'); assert.equal(journal.at(-1).message, MESSAGE_ALERTE_CONTROLE);
    const j2 = [];
    const s2 = creerServicePont({ lireConfiguration: async () => { throw new Error('illisible'); }, ouvrirConnexion: async () => { throw new Error('jamais'); }, journal: (e) => j2.push(e) });
    await s2.controleDeNuit();
    assert.ok(j2.length > 0 && j2.every((e) => e.severity !== 'ERROR' || e.message === MESSAGE_ALERTE_CONTROLE));
    const baseOk = fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 0 } });
    ({ s, journal } = service(baseOk));
    const r = await s.controleDeNuit({ reparer: async () => ({ erreurs: 2 }) });
    assert.equal(r.ecart, true, 'une réparation en échec est un écart');
    assert.equal(journal.at(-1).message, MESSAGE_ALERTE_CONTROLE);
    // le passage de réparation du contrôle n'écrit aucune ligne de journal à lui
    const base3 = fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 0 }, listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [{ cible_id: uuid(1), arrivee: 'a' }] : []) },
      geste: () => { throw Object.assign(new Error('x'), { code: '23505' }); } });
    ({ s, journal } = service(base3));
    await s.controleDeNuit();
    assert.ok(journal.filter((e) => e.severity === 'ERROR').every((e) => e.message === MESSAGE_ALERTE_CONTROLE), 'C5 : aucune autre ERREUR dans le contrôle');
  });

  test('le contrôle de nuit se joue en lecture seule', async () => {
    const base = fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 0 } });
    await service(base).s.controleDeNuit({ reparer: async () => ({}) });
    const i = base.appels.findIndex((a) => /tresorerie_pont_controle/.test(a.sql));
    const debut = base.appels.slice(0, i).reverse().find((a) => /^begin/.test(a.sql));
    assert.equal(debut.sql, 'begin read only');
  });
});

describe('PR 2 de la Trésorerie : la voie « routine » et le fichier du pont', () => {
  test('T-PR2.11 la voie est neutre : rôle porte, « par où » robot:routine, aucune entrée HTTP, aucun mot du module dans porte-base.js', () => {
    assert.equal(ROLES.routine, 'porte');
    assert.equal(PAR_OU.routine, 'robot:routine');
    assert.equal(UTILISATEUR_ROUTINE, 'robot:routine');
    const porte = lire('functions/src/base/porte-base.js');
    assert.ok(!/tresorerie|trésorerie/i.test(porte), 'porte-base.js ne cite pas le module');
    const ident = porte.slice(porte.indexOf('async function identifier'), porte.indexOf('async function identifier') + 2500);
    assert.ok(!/routine/.test(ident), 'identifier ne rend jamais la voie routine');
  });

  test('T-PR2.8 le fichier ne fait qu\'appeler les fonctions de la base : aucun insert ni update, aucune table des Achats, aucun import d\'écriture des Achats ni du MCP', () => {
    const f = lire('functions/src/base/pont-tresorerie.js');
    const code = f.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!/\b(insert|update|delete)\b/i.test(code), 'aucun ordre d\'écriture');
    assert.ok(!/factures_identite|factures_scans|factures_decisions|lignes_facture/.test(code), 'aucune table des Achats');
    assert.ok(!/from '\.\/(achats-base|ajout-facture|lecture-courrier|courrier-)/.test(code), 'aucun fichier d\'écriture des Achats');
    assert.ok(!/mcp\//.test(code), 'aucun import du MCP');
    assert.ok(!/defineSecret/.test(code));
    for (const m of code.matchAll(/public\.(tresorerie_\w+)/g)) assert.match(m[1], /^tresorerie_pont_/, 'seules les fonctions du pont sont appelées');
  });

  test('T-PR2.12 les deux déclencheurs : toutes les 5 minutes et la nuit, sur le compte du serveur de la porte, sans secret déclaré, un seul exemplaire', () => {
    const idx = lire('functions/src/index.js');
    for (const [nom, cron] of [['pontTresorerieRoutine', '\\*/5 \\* \\* \\* \\*'], ['pontTresorerieGeneration', '17 4 \\* \\* \\*'], ['pontTresorerieControle', '7 3 \\* \\* \\*']]) {
      const m = new RegExp(`export const ${nom} = onSchedule\\(\\s*\\{([^}]*)\\}`).exec(idx);
      assert.ok(m, nom);
      assert.match(m[1], new RegExp(`schedule: '${cron}'`));
      assert.match(m[1], /region: 'europe-west9'/); assert.match(m[1], /timeZone: 'Europe\/Paris'/);
      assert.match(m[1], /maxInstances: 1/); assert.match(m[1], /concurrency: 1/); assert.match(m[1], /timeoutSeconds: 300/); assert.match(m[1], /memory: '256MiB'/);
      assert.match(m[1], /compteDeService\('porte-serveur'\)/); assert.ok(!/secrets/.test(m[1]));
    }
  });
});

function UUID_OU_RIEN(ligne) { const o = JSON.parse(ligne); return !o.cibleId || /^[0-9a-f-]{36}$/.test(o.cibleId); }

describe('T-PR5.34 le journal de la routine garde « creees » et « repetitions » (nombres seulement)', () => {
  test('T-PR5.34 liste blanche', async () => {
    const { ligneDeJournalPont } = await import('../functions/src/base/pont-tresorerie.js');
    const l = JSON.parse(ligneDeJournalPont({ message: 'generation', creees: 3, repetitions: 2, nom: 'Société A' }));
    assert.equal(l.creees, 3);
    assert.equal(l.repetitions, 2);
    assert.equal(l.nom, undefined);
  });
});

// 15/12/2026 : la Trésorerie n'existe que dans la maison qui a le module allumé (migrations 082 à 087 installées là seulement). Ailleurs, la routine ne touche pas la base.
describe('C6 la routine du pont ne travaille que dans une maison qui a le module Trésorerie', () => {
  test('C6.1 maison sans Trésorerie : aucun appel, aucune erreur', async () => {
    const base = fausseBase();
    let ouvertures = 0;
    const ouvrir = async () => { ouvertures += 1; return base.ouvrir(); };
    let configLue = 0;
    const journal = [];
    const s = creerServicePont({ lireConfiguration: async () => { configLue += 1; return CONFIG; }, ouvrirConnexion: ouvrir, journal: (e) => journal.push(e), lireModulesActifs: async () => ['achats', 'courrier'] });
    for (let i = 0; i < 3; i += 1) assert.equal((await s.passage()).rien, 'module_absent');
    assert.equal((await s.generation()).motif, 'module_absent');
    assert.equal((await s.controleDeNuit()).rien, 'module_absent');
    assert.equal(ouvertures, 0, 'la base n\'est jamais ouverte');
    assert.equal(base.appels.length, 0, 'aucune requête, donc aucune erreur « fonction absente » côté base');
    assert.equal(configLue, 0, 'la configuration n\'est même pas lue');
    assert.ok(journal.every((e) => e.severity === 'INFO'), 'aucune ERREUR');
    assert.equal(journal.length, 1, 'une seule ligne d\'info par vie d\'instance, pas une par passage');
    assert.equal(journal[0].motif, 'module_absent');
  });

  test('C6.2 maison avec Trésorerie : appel fait comme avant', async () => {
    const cible = { cible_id: uuid(1), arrivee: '2026-12-02T10:00:00.000000Z' };
    const base = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [cible] : []) } });
    const journal = [];
    const s = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, journal: (e) => journal.push(e), lireModulesActifs: async () => ['achats', 'tresorerie'] });
    const r = await s.passage();
    assert.equal(r.rien, 'ok');
    assert.equal(r.ajoutees, 1);
    assert.ok(base.appels.some((a) => /tresorerie_pont_depart/.test(a.sql)), 'tresorerie_pont_depart est appelée');
    assert.ok(!journal.some((e) => e.motif === 'module_absent'));
    const gen = fausseBase({ depart: null, listes: { tresorerie_pont_a_generer: (v) => (v[0] === null ? [cible] : []) }, geste: () => ({ ok: true, fait: true, creees: 2 }) });
    const sg = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: gen.ouvrir, journal: () => {}, lireModulesActifs: async () => ['tresorerie'] });
    const rg = await sg.generation();
    assert.equal(rg.motif, 'ok'); assert.equal(rg.creees, 2);
    const ctl = fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, e: 0, g: 0, f: 0 } });
    const sc = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: ctl.ouvrir, journal: () => {}, lireModulesActifs: async () => ['tresorerie'] });
    const rc = await sc.controleDeNuit({ reparer: async () => ({}) });
    assert.equal(rc.ecart, false);
    assert.ok(ctl.appels.some((x) => /tresorerie_pont_controle/.test(x.sql)), 'le contrôle de nuit interroge la base');
    // Le serveur branche bien le lecteur des modules sur le service du pont.
    const idx = lire('functions/src/index.js');
    const m = /const servicePontTresorerie = creerServicePont\(\{([\s\S]*?)\n\}\);/.exec(idx);
    assert.ok(m, 'servicePontTresorerie');
    assert.match(m[1], /lireModulesActifs: lireModulesActifsCourrier/);
  });

  test('C6.3 module allumé en cours de vie : le passage suivant appelle la base', async () => {
    const base = fausseBase({ depart: null });
    let modules = ['achats'];
    const s = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, journal: () => {}, lireModulesActifs: async () => modules });
    assert.equal((await s.passage()).rien, 'module_absent');
    assert.equal(base.appels.length, 0);
    modules = ['achats', 'tresorerie'];
    assert.equal((await s.passage()).rien, 'jour_j_non_regle');
    assert.ok(base.appels.some((a) => /tresorerie_pont_depart/.test(a.sql)), 'le 2e passage appelle tresorerie_pont_depart');
  });

  test('C6.4 fiche des modules illisible : passage, génération et contrôle de nuit continuent comme avant', async () => {
    const illisible = async () => { throw new Error('modules_illisibles'); };
    const cible = { cible_id: uuid(1), arrivee: '2026-12-02T10:00:00.000000Z' };
    const base = fausseBase({ listes: { tresorerie_pont_a_ajouter: (v) => (v[0] === null ? [cible] : []), tresorerie_pont_a_generer: (v) => (v[0] === null ? [cible] : []) },
      geste: () => ({ ok: true, fait: true, creees: 1 }), controle: { jour_j: true, a: 0, c: 0, d: 0, e: 0, g: 0, f: 0 } });
    const journal = [];
    const s = creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, journal: (e) => journal.push(e), lireModulesActifs: illisible });
    const r = await s.passage();
    assert.equal(r.rien, 'ok'); assert.equal(r.ajoutees, 1);
    assert.equal((await s.generation()).motif, 'ok');
    const rc = await s.controleDeNuit({ reparer: async () => ({}) });
    assert.equal(rc.ecart, false);
    assert.ok(base.appels.some((a) => /tresorerie_pont_depart/.test(a.sql)));
    assert.ok(base.appels.some((a) => /tresorerie_pont_controle/.test(a.sql)));
    assert.ok(!journal.some((e) => e.motif === 'module_absent' || e.motif === 'modules_illisibles'));
  });
});

describe('T60 (199) la routine note le montant des échéances payées', () => {
  const CIBLE = [{ cible_id: uuid(1), arrivee: '2026-12-02T10:00:00.000000Z' }];
  const une = (v) => (v[0] === null ? CIBLE : []);
  const QUATRE = { tresorerie_pont_a_ajouter: une, tresorerie_pont_a_retirer: une, tresorerie_pont_a_remettre: une, tresorerie_pont_a_dater: une };
  test('C13 `figer` est la DERNIÈRE liste ; le bilan compte des échéances (`figees`, `figees_corrigees`)', async () => {
    const base = fausseBase({ listes: { ...QUATRE, tresorerie_pont_a_figer: une }, geste: (nom) => ({ ok: true, fait: true, nb: nom === 'tresorerie_pont_figer' ? 2 : 1, corrigees_apres: nom === 'tresorerie_pont_figer' ? 1 : 0 }) });
    const { s } = service(base);
    const r = await s.passage();
    assert.deepEqual([r.ajoutees, r.retirees, r.remises, r.datees, r.figees, r.figees_corrigees], [1, 1, 1, 1, 2, 1]);
    const listes = base.appels.map((a) => /from public\.(tresorerie_pont_a_\w+)\(/.exec(a.sql)?.[1]).filter(Boolean);
    assert.equal(listes.at(-1), 'tresorerie_pont_a_figer');
  });
  test('C13 (ordre) sans 199 (liste « figer » en 42883) : les quatre autres gestes ont tourné, sortie normale avec leur bilan', async () => {
    const absente = () => { throw Object.assign(new Error('absente'), { code: '42883' }); };
    const base = fausseBase({ listes: { ...QUATRE, tresorerie_pont_a_figer: absente }, geste: () => ({ ok: true, fait: true }) });
    const { s, journal } = service(base);
    const r = await s.passage();
    for (const g of ['ajouter', 'retirer', 'remettre', 'dater']) assert.ok(base.appels.some((a) => new RegExp(`select public\\.tresorerie_pont_${g}\\(`).test(a.sql)), g);
    assert.ok(journal.every((e) => e.severity !== 'ERROR'), 'aucune erreur');
    assert.deepEqual([r.rien, r.ajoutees, r.retirees, r.remises, r.datees, r.figees, r.erreurs], ['ok', 1, 1, 1, 1, 0, 0]);
    const ligne = journal.at(-1);
    assert.deepEqual([ligne.motif, ligne.ajoutees, ligne.datees], ['ok', 1, 1], 'le bilan du passage est écrit');
  });
  test('C13 le contrôle de nuit écrit `figees` et `figees_corrigees` de son passage de réparation', async () => {
    const { s, journal } = service(fausseBase({ controle: { jour_j: true, a: 0, c: 0, d: 0, g: 0, f: 0 } }));
    await s.controleDeNuit({ reparer: async () => ({ figees: 3, figees_corrigees: 1 }) });
    const ligne = JSON.parse(ligneDeJournalPont(journal.at(-1)));
    assert.deepEqual([ligne.figees, ligne.figees_corrigees], [3, 1]);
  });
});
