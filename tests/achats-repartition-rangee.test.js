// AF3a (16/12/2026) : la répartition rangée (migration 108). La base fait foi (outils/base/tests/AF3a_repartition_rangee.sql, outils/base/tester-repartition.mjs) ; ici :
// AF3a.14 la porte (la table et la vue de contrôle refusées au navigateur, à l'assistant et à n8n, 403 lecture_refusee, sans aucun SQL) et des contrôles du texte
// de la migration et de ses scripts (aucun DELETE, aucun « security definer », retour arrière mot pour mot au texte de 103). Exemple de 100 € : A 58, B 18, Stock 24.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/108_repartition_rangee.sql');
const M103 = lire('outils/base/migrations/103_chiffres_par_parts.sql');
const REVENIR = lire('outils/base/scripts/108-revenir.sql');
const NOUVELLES = ['affectations_reparties', 'v_affectations_reparties_ecarts'];

// ------------------------------------------------------------------ la porte (harnais de tests/achats-chiffres-parts.test.js)
const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
// Le catalogue simulé CONNAÎT les deux relations (comme une vraie base où 108 est installée) : le refus ne vient pas de leur absence.
const RELATIONS = ['v_td_chantiers', ...NOUVELLES].flatMap((r) => [
  { relation: r, colonne: 'facture_id', type: 'uuid' }, { relation: r, colonne: 'chantier_id', type: 'uuid' },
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

describe('AF3a.14 la porte', () => {
  test('AF3a.14 listes : ni l\'écran ni l\'assistant ne nomment la table ou la vue de contrôle ; n8n les a dans sa liste de refus', () => {
    for (const nom of NOUVELLES) {
      assert.ok(!LECTURES_NAVIGATEUR.includes(nom), `navigateur : ${nom}`);
      assert.ok(!LECTURES_ASSISTANT.includes(nom), `assistant : ${nom}`);
      assert.ok(LECTURES_INTERDITES_N8N.includes(nom), `n8n : ${nom}`);
    }
    assert.ok(Object.isFrozen(LECTURES_INTERDITES_N8N));
    // Le lecteur de l'assistant refuse toute table hors de sa liste fermée (lecture_refusee).
    assert.match(lire('functions/src/base/assistant-achats.js'), /if \(!LECTURES_ASSISTANT\.includes\(table\)\) throw new ErreurAchats\('Lecture refusée pour cette table\.', 'lecture_refusee'\)/);
  });
  test('AF3a.14 n8n : 403 lecture_refusee, sans aucun SQL', async () => {
    for (const nom of NOUVELLES) {
      const p = porte();
      const r = await appeler(p, `/rest/v1/${nom}?select=facture_id`, N8N);
      assert.equal(r.statut, 403, nom);
      assert.equal(r.json().code, 'lecture_refusee', nom);
      assert.equal(p.base.journal.length, 0, `${nom} : la base n'est jamais ouverte`);
    }
  });
  test('AF3a.14 navigateur : 403 lecture_refusee, sans aucun SQL', async () => {
    for (const nom of NOUVELLES) {
      const p = porte();
      const r = await appeler(p, `/rest/v1/${nom}?select=facture_id`, NAV);
      assert.equal(r.statut, 403, nom);
      assert.equal(r.json().code, 'lecture_refusee', nom);
      assert.equal(p.base.journal.length, 0, `${nom} : la base n'est jamais ouverte`);
    }
  });
  test('AF3a.14 n8n lit toujours v_td_chantiers (le refus vise seulement les relations nommées)', async () => {
    assert.equal((await appeler(porte(), '/rest/v1/v_td_chantiers?select=chantier_id', N8N)).statut, 200);
  });
});

// ------------------------------------------------------------------ le texte de la migration et de ses scripts
const sansCommentaires = (sql) => sql.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
describe('AF3a le texte de 108', () => {
  test('AF3a.9 aucun DELETE, aucun « security definer », aucun « for update » dans la migration', () => {
    const code = sansCommentaires(MIGRATION);
    assert.doesNotMatch(code, /\bdelete\b/i);
    assert.doesNotMatch(code, /security\s+definer/i);
    assert.doesNotMatch(code, /for\s+update/i);
  });
  test('AF3a.1 la table : sept colonnes de données, aucune autre (décision du 16/12/2026)', () => {
    const table = MIGRATION.match(/create table if not exists public\.affectations_reparties \(([\s\S]*?)\n\);/)[1];
    const colonnes = sansCommentaires(table).split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
    assert.deepEqual(colonnes, ['id', 'facture_id', 'rangee', 'ligne_id', 'ou', 'chantier_id', 'part_quantite', 'part_montant_ht']);
    assert.match(MIGRATION, /select public\.poser_socle\('affectations_reparties', true, false\);/, 'sans journal automatique');
  });
  test('AF3a la règle d\'héritage reste à un seul endroit : 108 lit v_affectation_lignes, sans recopier la règle', () => {
    const code = sansCommentaires(MIGRATION);
    assert.match(code, /from public\.v_affectation_lignes v/);
    assert.doesNotMatch(code, /create (or replace )?view public\.v_affectation_lignes/);
    for (const vue of ['v_td_factures', 'v_td_prix_lignes', 'v_prix_articles', 'v_td_fournisseurs_factures', 'v_affectation_endroits', 'v_factures_affectees']) {
      assert.doesNotMatch(code, new RegExp(`create (or replace )?view public\\.${vue}\\b`), `${vue} n'est pas réécrite`);
    }
  });
  test('AF3a.12 108-revenir.sql remet les deux vues au texte de 103, mot pour mot', () => {
    const vueDe = (texte, nom, fin) => {
      const debut = texte.indexOf(`create or replace view public.${nom}`);
      assert.ok(debut >= 0, nom);
      return texte.slice(debut, texte.indexOf(fin, debut) + fin.length);
    };
    for (const [nom, fin] of [['v_factures_destinations', 'n.facture_id = g.facture_id;'], ['v_depense_article_chantier', '        END;']]) {
      assert.equal(vueDe(REVENIR, nom, fin), vueDe(M103, nom, fin), nom);
    }
    // Et 108 marque chaque ligne changée.
    assert.ok((MIGRATION.match(/-- 108/g) || []).length >= 5);
  });
  test('AF3a.12 100-revenir.sql et 103-revenir.sql jouent 108-revenir.sql d\'abord quand 108 est installée', () => {
    for (const f of ['100-revenir.sql', '103-revenir.sql']) {
      const t = lire(`outils/base/scripts/${f}`);
      assert.match(t, /to_regprocedure\('public\.repartition_rangee\(\)'\) is not null\) as revenir_108_d_abord \\gset\n\\if :revenir_108_d_abord\n[^\n]*\n\\ir 108-revenir\.sql\n\\endif/, f);
    }
  });
  test('AF3a aucun prénom ni mot interdit dans les fichiers de 108', () => {
    const fichiers = [MIGRATION, REVENIR, lire('outils/base/scripts/108-avant.sql'), lire('outils/base/scripts/108-apres.sql'), lire('outils/base/scripts/108-volume.sql'),
      lire('outils/base/tests/AF3a_repartition_rangee.sql'), lire('outils/base/tester-repartition.mjs')];
    for (const t of fichiers) {
      for (const mot of ['à valider', 'Archiver', 'Archives', 'Kanban', 'Frais généraux', 'Pas de chantier', 'CRM', 'taux d\'erreur', 'alice', 'bob@']) {
        assert.ok(!t.includes(mot), mot);
      }
    }
  });
});
