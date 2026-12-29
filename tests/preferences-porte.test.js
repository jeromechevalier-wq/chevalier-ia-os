// Préférences par personne (migration 059, PR P8 de la spec « vues, listes et onglets de travail ») : ce que GARDE le code, sans base.
// Les appels de la porte (n8n refusé avant la base, personne du jeton, 503, erreur non avalée) sont dans base-porte.test.js (« P8 préférences par personne : la porte ») ;
// la table, les fonctions et les droits sont prouvés contre un vrai PostgreSQL par outils/base/tests/61_preferences_personnes.sql et outils/base/tester-porte.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_ASSISTANT, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, creerGestionnaireBasePorte, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { deplierRejeu } from './_rejeu-base.js';

const RACINE = new URL('..', import.meta.url).pathname;
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');
const TROIS = ['lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne'];
const fichiers = (dossier, ext) => readdirSync(dossier).flatMap((n) => {
  if (n === 'node_modules') return [];
  const c = join(dossier, n);
  return statSync(c).isDirectory() ? fichiers(c, ext) : (n.endsWith(ext) ? [c] : []);
});

describe('P8 préférences par personne : les listes de la porte', () => {
  test('P8.12 les trois fonctions sont dans RPC_NAVIGATEUR et dans RPC_INTERDITES_N8N, chacune une seule fois', () => {
    for (const f of TROIS) {
      assert.equal(RPC_NAVIGATEUR.filter((n) => n === f).length, 1, `${f} : écran`);
      assert.equal(RPC_INTERDITES_N8N.filter((n) => n === f).length, 1, `${f} : jamais n8n`);
    }
  });
  test('P8.12 seules les trois fonctions sont ouvertes : les deux aides internes de la base ne le sont pas', () => {
    for (const interne of ['preference_personne_acces', 'preference_personne_verifier']) assert.ok(!RPC_NAVIGATEUR.includes(interne), interne);
  });
  test('P8.13 la table n\'est dans aucune liste de lecture, aucune fonction n\'est pour l\'assistant', () => {
    for (const liste of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) assert.ok(!liste.includes('preferences_personnes'));
    for (const f of TROIS) assert.ok(!RPC_ASSISTANT.includes(f), f);
  });
  test('P8.13 aucun outil MCP ne porte un nom de préférence (aucun fichier du serveur, hors la liste de la porte, ne cite « preference »)', () => {
    const dossier = join(RACINE, 'functions/src');
    // La sauvegarde du client classe chaque colonne « clé » (sauvegarde-client/secrets.js) : ce nom de colonne-là, et lui seul, y est permis.
    const lu = (c) => (c.endsWith('sauvegarde-client/secrets.js') ? readFileSync(c, 'utf8').replace("'preferences_personnes.cle'", '') : readFileSync(c, 'utf8'));
    const cites = fichiers(dossier, '.js').filter((c) => !c.endsWith('base/porte-base.js') && /preference/i.test(lu(c)));
    assert.deepEqual(cites.map((c) => c.slice(RACINE.length)), []);
  });
  test('P8.13 aucun service /action ne porte un nom de préférence (le code de la porte n\'en a aucun)', () => {
    for (const c of ['functions/src/base/achats-base.js', 'functions/src/base/courrier-actions.js']) assert.ok(!/preference/i.test(lire(c)), c);
  });
});

describe('P8 préférences par personne : la migration 059', () => {
  const sql = lire('outils/base/migrations/059_preferences_personnes.sql');
  test('P8.11 059 est dans les listes de rejeu complet des tests 51 et 56 (une fois dans le 51, deux fois dans le 56), après la 057', () => {
    const ligne = '\\ir ../migrations/059_preferences_personnes.sql';
    const apres57 = (t) => t.split('\n').map((l, i, a) => (l === '\\ir ../migrations/057_pont_achats_courrier.sql' ? a[i + 1] : null)).filter((x) => x !== null);
    const t51 = deplierRejeu(lire('outils/base/tests/51_espace_id_partout.sql'));
    const t56 = deplierRejeu(lire('outils/base/tests/56_rejeu_robot_courrier.sql'));
    assert.equal(t51.split('\n').filter((l) => l === ligne).length, 1, 'test 51');
    assert.equal(t56.split('\n').filter((l) => l === ligne).length, 2, 'test 56 (rejeu complet et rejeu refusé avec email_jerome)');
    for (const t of [t51, t56]) for (const suivante of apres57(t)) assert.ok(suivante === ligne || suivante.startsWith('\\ir ../migrations/058_'), `la 059 suit la 057 (ou la 058) : ${suivante}`);
  });
  test('P8.9 la migration retire tout aux quatre rôles puis ne redonne que lecture, ajout et archive_le à porte ; aucun delete ni truncate', () => {
    assert.match(sql, /revoke all on public\.preferences_personnes from public, porte, robot_reflets, indicateurs, robot_courrier;/);
    assert.match(sql, /grant select, insert on public\.preferences_personnes to porte;/);
    assert.match(sql, /grant update \(archive_le\) on public\.preferences_personnes to porte;/);
    assert.ok(!/\bgrant\b[^;]*\b(delete|truncate)\b/i.test(sql), 'aucun droit de suppression');
    assert.ok(!/\b(delete from|truncate)\b/i.test(sql.replace(/--.*$/gm, '')), 'aucune suppression écrite dans la migration');
    assert.match(sql, /rolname = 'robot_lecture'/);
  });
  test('P8.1 trois fonctions, ni « security definer » ni « strict », « search_path » fixé', () => {
    for (const f of TROIS) assert.match(sql, new RegExp(`create or replace function public\\.${f}\\(`));
    const code = sql.replace(/--.*$/gm, '');
    assert.ok(!/security definer/i.test(code));
    assert.ok(!/\bstrict\b/i.test(code));
    assert.equal((code.match(/set search_path = public, pg_temp/g) ?? []).length, 5, 'les cinq fonctions fixent leur chemin de recherche');
  });
  test('P8.1 la table est écrite en dernier avant preparer_espaces, sans poser_listes_fermees, avec le verrou du journal pris d\'abord', () => {
    const code = sql.replace(/--.*$/gm, '');
    assert.ok(code.indexOf('lock table public.journal_modifications') < code.indexOf('create table'));
    assert.ok(code.trim().endsWith('select public.preparer_espaces();'));
    assert.ok(!/poser_listes_fermees\(\)/.test(code));
    assert.match(code, /select public\.structure_debut\(\);[\s\S]*select public\.remplir_mode_emploi\(\);\s*select public\.structure_fin\(\);/);
  });
  test('P8.1 empreinte-schema.sql et porte-requetes.js ne sont pas touchés par cette migration', () => {
    assert.ok(!/empreinte/.test(sql.replace(/--.*$/gm, '')));
  });
});

// Relecture Fable de la PR C (Trésorerie, « Mes vues ») : un compte de `comptes_tresorerie` qui N'EST PAS le titulaire (ni Jérôme) range et relit SES vues de l'Échéancier
// (`p_type_liste: 'tresorerie'`) sous SON e-mail ; la porte ne demande aucun droit de titulaire pour les préférences et ne passe jamais une autre personne à la base.
describe('PR C Trésorerie : « Mes vues » d\'un compte de comptes_tresorerie qui n\'est pas le titulaire', () => {
  const ESPACE = 'espace-essai';
  const ORIGINE = 'https://site-essai.web.app';
  const CONFIG = validerConfiguration(JSON.stringify({
    instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
    bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
  }));
  const FONCTIONS = [
    { nom: 'lister_preferences_personnes', ensemble: true, composite: true, vide: false, noms: ['p_type_liste', 'genre', 'type_liste', 'cle', 'contenu'], modes: ['i', 't', 't', 't', 't'], types: ['text', 'text', 'text', 'text', 'jsonb'] },
    { nom: 'enregistrer_preference_personne', ensemble: false, composite: false, vide: false, noms: ['p_genre', 'p_type_liste', 'p_cle', 'p_contenu'], modes: [], types: ['text', 'text', 'text', 'jsonb'] },
    { nom: 'retirer_preference_personne', ensemble: false, composite: false, vide: false, noms: ['p_genre', 'p_type_liste', 'p_cle'], modes: [], types: ['text', 'text', 'text'] },
  ];
  const TITULAIRE = 'titulaire@exemple.fr';
  const COMPTABLE = 'comptable@exemple.fr';   // dans comptes_tresorerie (et comptes_autorises), pas titulaire
  function porte() {
    const journal = [];
    const ouvrir = async () => ({
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
        if (/^(begin|commit|rollback|set local role|savepoint|release savepoint|rollback to savepoint)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        if (/lister_preferences_personnes/.test(sql)) return { rows: [{ genre: 'vue', type_liste: 'tresorerie', cle: 'Mes retards', contenu: { vue: 'en_retard' } }] };
        return { rows: [{ valeur: true }] };
      },
      liberer() {},
    });
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG, lireCleN8n: async () => 'n'.repeat(64),
      verifierJeton: async (j) => ({ email: j === 'comptable' ? COMPTABLE : TITULAIRE, email_verified: true, role: 'authenticated', espace_base: ESPACE }),
      estCompteAutorise: async (email) => [TITULAIRE, COMPTABLE].includes(email),
      ouvrirConnexion: ouvrir, originesParDefaut: () => [ORIGINE], stockage: { async ecrire() {}, async lire() { return null; } },
      maintenant: () => 1_800_000_000_000, journal: () => {},
    });
    return { gestionnaire, journal };
  }
  async function appeler(p, f, corps) {
    const h = { authorization: 'Bearer comptable', origin: ORIGINE };
    const res = { statut: null, corps: undefined, status(s) { this.statut = s; return this; }, set() { return this; }, send(b) { this.corps = b; return this; }, end() { return this; } };
    await p.gestionnaire({ method: 'POST', originalUrl: `/rest/v1/rpc/${f}`, url: `/rest/v1/rpc/${f}`, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
    return res;
  }
  const CORPS = {
    lister_preferences_personnes: { p_type_liste: 'tresorerie' },
    enregistrer_preference_personne: { p_genre: 'vue', p_type_liste: 'tresorerie', p_cle: 'Mes retards', p_contenu: { vue: 'en_retard', colonnes: { par: { valeurs: ['VIR'] } }, tri: { colonne: 'montant', sens: 'desc' } } },
    retirer_preference_personne: { p_genre: 'vue', p_type_liste: 'tresorerie', p_cle: 'Mes retards' },
  };
  test('PR C les trois appels sont acceptés et la personne passée à la base est le compte appelant, jamais le titulaire', async () => {
    for (const f of TROIS) {
      const p = porte();
      const r = await appeler(p, f, CORPS[f]);
      assert.equal(r.statut, 200, `${f} : ${r.corps}`);
      const pose = p.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
      assert.equal(pose.valeurs[1], COMPTABLE, `${f} : la personne est celle du jeton`);
      assert.ok(!p.journal.some((j) => (j.valeurs ?? []).includes(TITULAIRE)), `${f} : l'e-mail du titulaire n'est jamais passé à la base`);
      assert.ok(p.journal.some((j) => j.sql.includes(f) && (j.valeurs ?? []).includes('tresorerie')), `${f} : appelée pour la liste « tresorerie »`);
    }
  });
  test('PR C un paramètre « personne » qui désignerait le titulaire est refusé avant la base', async () => {
    const p = porte();
    const r = await appeler(p, 'lister_preferences_personnes', { ...CORPS.lister_preferences_personnes, p_personne: TITULAIRE });
    assert.equal(r.statut, 400);
    assert.ok(!p.journal.some((j) => j.sql.includes('lister_preferences_personnes')));
  });
});
