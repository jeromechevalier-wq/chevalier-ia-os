// Machine à calculer les hausses, PR 1 (21/12/2026) : les carnets du coût des hausses (migration 137). La base fait foi
// (outils/base/tests/137_carnets_hausses.sql, outils/base/tester-carnets.mjs), mais ces tests SQL ne tournent pas sur GitHub ; ici, ce qui tient lieu de filet :
// CH-33 le texte de la migration (aucun « security definer », aucun DELETE, preparer_espaces() à la fin, pas de reprise dans la migration, le registre, les rejeux) ;
// CH-34 la porte (n8n : les trois tables et les cinq vues refusées, sans aucun SQL ; l'assistant : quatre vues depuis la PR 2b ; l'écran : cinq lectures ouvertes depuis la PR 2a, trois toujours refusées) ;
// CH-51 un déclencheur pour chaque couple (table, événement) du cahier des charges, aucun sur factures_scans, et le retour arrière les retire tous.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, RPC_NAVIGATEUR } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { deplierRejeu } from './_rejeu-base.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/137_carnets_hausses.sql');
const REVENIR = lire('outils/base/scripts/137-revenir.sql');
const REPRISE = lire('outils/base/scripts/137-reprise.sql');
const TABLES = ['carnets_hausses', 'carnets_hausses_lignes', 'negociations_references'];
const VUES = ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_carnets_hausses_ecarts'];
const NOUVELLES = [...TABLES, ...VUES];
// PR 2a (22/12/2026) : ouvertes à l'écran ; les trois autres (la table des carnets, les réglages, la vue de contrôle) ne se lisent par aucune voie de la porte.
const OUVERTES_A_L_ECRAN = ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'carnets_hausses_lignes'];
// PR 2b (22/12/2026) : l'assistant lit quatre vues, jamais les achats un par un (carnets_hausses_lignes) ni les trois autres.
const OUVERTES_A_L_ASSISTANT = ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations'];
const FERMEES_A_L_ECRAN = ['carnets_hausses', 'negociations_references', 'v_carnets_hausses_ecarts'];
const sansCommentaires = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
const CODE = sansCommentaires(MIGRATION);

// ------------------------------------------------------------------ CH-34 : la porte (harnais de tests/achats-repartition-rangee.test.js)
const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
// Le catalogue simulé CONNAÎT les huit relations (comme une vraie base où 137 est installée) : le refus ne vient pas de leur absence.
const RELATIONS = ['v_td_chantiers', ...NOUVELLES].flatMap((r) => [
  { relation: r, colonne: 'id', type: 'uuid' }, { relation: r, colonne: 'chantier_id', type: 'uuid' },
]);
function fausseBase() {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      return { rows: [] };
    },
    liberer() {},
  });
  return { ouvrir, journal };
}
const JETON = { email: 'personne-a@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE };
function porte() {
  const base = fausseBase();
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (j !== 'bon') throw new Error('jeton invalide'); return JETON; },
    estCompteAutorise: async (email) => email === 'personne-a@exemple.fr', ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE],
    stockage: { async ecrire() {}, async lire() { return null; } }, maintenant: () => 1_800_000_000_000, journal: () => {},
  });
  return { gestionnaire, base };
}
async function appeler(p, url, entetes) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
  };
  await p.gestionnaire({ method: 'GET', originalUrl: url, url, headers: h, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('CH-34 la porte et les carnets', () => {
  test('CH-34 listes : l\'écran en a cinq (PR 2a), jamais les trois autres ; l\'assistant les quatre vues, jamais carnets_hausses_lignes ni les trois autres ; n8n les a toutes dans sa liste de refus', () => {
    assert.deepEqual([...OUVERTES_A_L_ECRAN, ...FERMEES_A_L_ECRAN].sort(), [...NOUVELLES].sort(), 'chacune est rangée d\'un côté ou de l\'autre');
    for (const nom of NOUVELLES) {
      assert.equal(LECTURES_NAVIGATEUR.includes(nom), OUVERTES_A_L_ECRAN.includes(nom), `navigateur : ${nom}`);
      assert.equal(LECTURES_ASSISTANT.includes(nom), OUVERTES_A_L_ASSISTANT.includes(nom), `assistant : ${nom}`);
      assert.ok(LECTURES_INTERDITES_N8N.includes(nom), `n8n : ${nom}`);
    }
    assert.ok(Object.isFrozen(LECTURES_INTERDITES_N8N));
    // Le lecteur de l'assistant refuse toute table hors de sa liste fermée (lecture_refusee).
    assert.match(lire('functions/src/base/assistant-achats.js'), /if \(!LECTURES_ASSISTANT\.includes\(table\)\) throw new ErreurAchats\('Lecture refusée pour cette table\.', 'lecture_refusee'\)/);
  });
  test('CH-34 n8n : 403 lecture_refusee, sans aucun SQL', async () => {
    for (const nom of NOUVELLES) {
      const p = porte();
      const r = await appeler(p, `/rest/v1/${nom}?select=id`, N8N);
      assert.equal(r.statut, 403, nom);
      assert.equal(r.json().code, 'lecture_refusee', nom);
      assert.equal(p.base.journal.length, 0, `${nom} : la base n'est jamais ouverte`);
    }
  });
  test('CH-34 navigateur : les cinq ouvertes répondent 200 ; les trois autres 403 lecture_refusee, sans aucun SQL', async () => {
    for (const nom of OUVERTES_A_L_ECRAN) assert.equal((await appeler(porte(), `/rest/v1/${nom}?select=id`, NAV)).statut, 200, nom);
    for (const nom of FERMEES_A_L_ECRAN) {
      const p = porte();
      const r = await appeler(p, `/rest/v1/${nom}?select=id`, NAV);
      assert.equal(r.statut, 403, nom);
      assert.equal(r.json().code, 'lecture_refusee', nom);
      assert.equal(p.base.journal.length, 0, `${nom} : la base n'est jamais ouverte`);
    }
  });
  test('CH-34 n8n lit toujours v_td_chantiers (le refus vise seulement les relations nommées)', async () => {
    assert.equal((await appeler(porte(), '/rest/v1/v_td_chantiers?select=chantier_id', N8N)).statut, 200);
  });
  test('CH-34 les fonctions des carnets : jamais par /rpc (n8n ni écran) ; la reprise n\'est appelée par aucun fichier du serveur ; le passage du jour, par sa routine seule', () => {
    for (const f of ['regler_reference_negociation', 'carnets_passage_du_jour', 'refaire_carnets_article', 'carnets_refaire_tout']) {
      assert.ok(RPC_INTERDITES_N8N.includes(f), f);
      assert.ok(!RPC_PERMISES_N8N.includes(f) && !RPC_NAVIGATEUR.includes(f), f);
    }
    const fichiers = readdirSync(new URL('../functions/src/base/', import.meta.url)).filter((n) => n.endsWith('.js'));
    const qui = (mot) => fichiers.filter((n) => lire(`functions/src/base/${n}`).split('\n').some((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && l.includes(mot)));
    assert.deepEqual(qui('public.carnets_passage_du_jour('), ['carnets-passage.js']);
    assert.deepEqual(qui('carnets_reprendre'), []);
  });
});

// ------------------------------------------------------------------ CH-33 : le texte de la migration
describe('CH-33 le texte de 137', () => {
  test('CH-33 aucun « security definer », aucun DELETE ni TRUNCATE dans la migration', () => {
    assert.doesNotMatch(CODE, /security\s+definer/i);
    assert.doesNotMatch(CODE, /\bdelete\b/i);
    assert.doesNotMatch(CODE, /\btruncate\b/i);
  });
  test('CH-33 preparer_espaces() est la dernière instruction du fichier', () => {
    const instructions = CODE.split('\n').map((l) => l.trim()).filter(Boolean);
    assert.equal(instructions[instructions.length - 1], 'select public.preparer_espaces();');
  });
  test('CH-33 la reprise n\'est PAS dans la migration : ni appel à la procédure, ni « tout refaire »', () => {
    assert.doesNotMatch(CODE, /^\s*call\s+public\.carnets_reprendre/im);
    assert.doesNotMatch(CODE, /(select|perform)\s+public\.carnets_refaire_tout\s*\(/i);
    assert.doesNotMatch(CODE, /(select|perform)\s+public\.carnets_passage_du_jour\s*\(/i);
    // Elle est dans son script, hors transaction.
    assert.match(sansCommentaires(REPRISE), /call public\.carnets_reprendre\(200\);/);
    // La procédure valide après chaque lot : elle ne porte donc aucun réglage (« set search_path » l'interdirait).
    const procedure = CODE.slice(CODE.indexOf('create or replace procedure public.carnets_reprendre'), CODE.indexOf('create or replace function public.carnets_passage_du_jour'));
    assert.match(procedure, /\bcommit;/);
    assert.doesNotMatch(procedure, /set search_path/);
  });
  test('CH-33 les trois tables sont dans le registre, avec le socle ; les deux tables calculées n\'ont pas de journal automatique', () => {
    const registre = CODE.slice(CODE.indexOf('insert into public.registre_tables'));
    for (const t of TABLES) assert.ok(registre.includes(`('${t}', 'source'`), t);
    assert.match(CODE, /select public\.poser_socle\('carnets_hausses', true, false\);/);
    assert.match(CODE, /select public\.poser_socle\('carnets_hausses_lignes', true, false\);/);
    assert.match(CODE, /select public\.poser_socle\('negociations_references'\);/);   // SOURCE : journal automatique
  });
  test('CH-33 137 est rejouée par les tests 51 et 56 ; le test 60 (droits de la lecture IA) ne nomme rien de neuf', () => {
    for (const f of ['51_espace_id_partout.sql', '56_rejeu_robot_courrier.sql']) {
      const t = deplierRejeu(lire(`outils/base/tests/${f}`));
      assert.match(t, /\\ir \.\.\/migrations\/134_reperes_archivage_autre_voie\.sql\n(\\ir \.\.\/migrations\/13[56]_[a-z_]+\.sql\n)*\\ir \.\.\/migrations\/137_carnets_hausses\.sql\n/, f);
    }
    const t60 = lire('outils/base/tests/60_lecture_courrier.sql');
    for (const nom of [...NOUVELLES, 'refaire_carnets_article', 'regler_reference_negociation']) assert.ok(!t60.includes(nom), nom);
  });
  test('CH-33 aucune vue existante réécrite, aucune fonction existante redéfinie', () => {
    const vues = [...CODE.matchAll(/create (?:or replace )?view public\.([a-z0-9_]+)/g)].map((m) => m[1]);
    assert.deepEqual(vues.sort(), [...VUES].sort());
    const fonctions = [...CODE.matchAll(/create or replace (?:function|procedure) public\.([a-z0-9_]+)/g)].map((m) => m[1]);
    assert.equal(fonctions.length, 28);
    for (const f of fonctions) {
      assert.ok(/^carnets_/.test(f) || ['refaire_carnets_article', 'regler_reference_negociation', 'negociations_references_garde'].includes(f), f);
    }
    for (const v of VUES) assert.match(MIGRATION, new RegExp(`create or replace view public\\.${v} with \\(security_invoker = true\\) as`), v);
  });
  test('CH-33 les robots ne reçoivent aucun droit : aucun « grant » ne nomme un robot ni les indicateurs', () => {
    const grants = CODE.split(';').filter((i) => /\bgrant\b/i.test(i));
    assert.ok(grants.length >= 4);
    for (const g of grants) assert.doesNotMatch(g, /\bto\b[^;]*\b(robot_reflets|robot_lecture|robot_courrier|indicateurs|public)\b/i, g.trim().slice(0, 80));
  });
  test('CH-33 les règles T1 à T7 sont chacune à un seul endroit nommé', () => {
    for (const [regle, fonction] of [['T1', 'carnets_montant_ligne'], ['T2', 'carnets_date_arret'], ['T3', 'carnets_premiere_annee'], ['T4', 'carnets_etat_tout_hors_unite'],
      ['T5', 'carnets_suggestion_negociation'], ['T6', 'carnets_prix_facture'], ['T7', 'carnets_archiver_negociation']]) {
      const i = MIGRATION.indexOf(`-- Règle ${regle} (tranchée le 21/12/2026`);
      assert.ok(i > 0, `règle ${regle} annoncée`);
      assert.equal(MIGRATION.indexOf(`-- Règle ${regle} (tranchée le 21/12/2026`, i + 1), -1, `règle ${regle} annoncée une seule fois`);
      const suite = MIGRATION.slice(i, i + 1500);
      assert.match(suite, new RegExp(`create or replace function public\\.${fonction}\\(`), `${regle} : ${fonction}`);
      assert.equal((MIGRATION.match(new RegExp(`create or replace function public\\.${fonction}\\(`, 'g')) || []).length, 1, fonction);
    }
  });
  test('CH-33 aucun prénom dans les fichiers de 137', () => {
    const fichiers = [MIGRATION, REVENIR, REPRISE, lire('outils/base/scripts/137-volume.sql'), lire('outils/base/tests/137_carnets_hausses.sql'), lire('outils/base/tester-carnets.mjs')];
    for (const t of fichiers) {
      const texte = t.replaceAll('a_valider_par_jerome', '');   // colonne existante du registre des tables (002)
      for (const mot of ['alice', 'bob@', 'Jérôme', 'Jerome', 'jerome']) assert.ok(!texte.includes(mot), mot);
    }
  });
});

// ------------------------------------------------------------------ CH-51 : un déclencheur par couple (table, événement), et le retour arrière les retire tous
describe('CH-51 les déclencheurs de 137', () => {
  // Le tableau du cahier des charges (partie 7.2) : chaque écriture qui change un achat.
  const ATTENDUS = [
    ['factures_decisions', 'insert'],
    ['lignes_facture_lues', 'insert'], ['lignes_facture_lues', 'update'],
    ['lignes_facture_corrigees', 'insert'], ['lignes_facture_corrigees', 'update'],
    ['factures_corrections', 'insert'],
    ['lignes_facture_articles', 'insert'], ['lignes_facture_articles', 'update'],
    ['factures_identite', 'update'],
    ['fournisseurs', 'update'],
    ['resultats_decisions', 'insert'], ['resultats_decisions', 'update'],
    ['decisions_hausses', 'update'],
  ];
  const poses = [...CODE.matchAll(/create trigger (zz_carnets_[a-z_]+) after (insert|update) on public\.([a-z_]+) referencing ([^\n]*)\n\s*for each statement execute function public\.([a-z_]+)\(\);/g)]
    .map((m) => ({ nom: m[1], evenement: m[2], table: m[3], transition: m[4], fonction: m[5] }));
  test('CH-51 un déclencheur par couple (table, événement), par instruction, avec ses tables de transition', () => {
    assert.deepEqual(poses.map((p) => `${p.table}:${p.evenement}`).sort(), ATTENDUS.map(([t, e]) => `${t}:${e}`).sort());
    assert.equal((CODE.match(/create trigger zz_carnets_/g) || []).length, ATTENDUS.length, 'aucun déclencheur des carnets hors de cette forme');
    for (const p of poses) {
      assert.match(p.transition, /new table as nouvelles/, p.nom);
      assert.ok(CODE.includes(`drop trigger if exists ${p.nom} on public.${p.table};`), `${p.nom} : rejouable`);
      assert.ok(CODE.includes(`create or replace function public.${p.fonction}() returns trigger`), p.fonction);
    }
  });
  test('CH-51 aucun déclencheur sur factures_scans, ni sur l\'ajout d\'une décision de hausse', () => {
    assert.doesNotMatch(CODE, /create trigger [a-z_]+ [^;]* on public\.factures_scans/);
    assert.ok(!poses.some((p) => p.table === 'decisions_hausses' && p.evenement === 'insert'));
  });
  test('CH-51 bis la liste des rôles de robot recopiée dans 137 est exactement celle de facture_main_appelant_robot (migration 121)', () => {
    const m121 = lire('outils/base/migrations/121_facture_a_la_main.sql');
    const corps121 = m121.slice(m121.indexOf('function public.facture_main_appelant_robot()'));
    const listes121 = [...corps121.slice(0, corps121.indexOf('$$;')).matchAll(/array\[('robot_[^\]]*|'indicateurs'[^\]]*)\]/g)].map((m) => m[0]);
    assert.ok(listes121.length >= 2, 'la liste des robots de 121 est lue');
    const reference = listes121[0];
    for (const l of listes121) assert.equal(l, reference, 'une seule liste dans 121');
    const noms = (l) => [...l.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    const listes137 = [...CODE.matchAll(/=\s*any\s*\(array\[([^\]]*)\]\)/g)].map((m) => m[0]).filter((l) => /robot_|indicateurs/.test(l));
    assert.equal(listes137.length, 18, 'neuf fonctions de déclencheur, deux listes chacune');
    for (const l of listes137) assert.deepEqual(noms(l), noms(reference), 'liste des robots différente de celle de 121 : ' + l);
  });

  test('CH-51 chaque fonction de déclencheur sort d\'abord sous un rôle de robot (aucun droit neuf, aucune écriture de robot qui échoue)', () => {
    for (const f of new Set(poses.map((p) => p.fonction))) {
      const debut = CODE.indexOf(`create or replace function public.${f}() returns trigger`);
      const corps = CODE.slice(debut, CODE.indexOf('end $$;', debut));
      assert.match(corps, /array\['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'\]/, f);
    }
  });
  test('CH-51 137-revenir.sql retire chaque déclencheur, dans l\'ordre : tables existantes, cadenas, vues, fonctions', () => {
    const r = sansCommentaires(REVENIR);
    for (const p of poses) assert.ok(r.includes(`drop trigger if exists ${p.nom} on public.${p.table};`), p.nom);
    const retires = [...r.matchAll(/drop trigger if exists (zz_carnets_[a-z_]+) on/g)].map((m) => m[1]);
    assert.deepEqual(retires.sort(), poses.map((p) => p.nom).sort());
    const iDernierDeclencheur = r.lastIndexOf('drop trigger if exists zz_carnets_');
    const iCadenas = r.indexOf('drop trigger if exists ba_carnets_hausses_garde');
    const iVues = r.indexOf('drop view if exists');
    const iFonctions = r.search(/drop (function|procedure) if exists/);
    assert.ok(iDernierDeclencheur < iCadenas && iCadenas < iVues && iVues < iFonctions, 'ordre : déclencheurs, cadenas, vues, fonctions');
    for (const v of VUES) assert.ok(r.includes(`drop view if exists public.${v};`), v);
    const fonctions = [...CODE.matchAll(/create or replace (function|procedure) public\.([a-z0-9_]+)/g)].map((m) => `${m[1]} if exists public.${m[2]}(`);
    for (const f of fonctions) assert.ok(r.includes(`drop ${f}`), f);
    // Les tables et leurs lignes restent : aucun « drop table », aucun DELETE.
    assert.doesNotMatch(r, /drop table/i);
    assert.doesNotMatch(r, /\bdelete\b/i);
  });
});
