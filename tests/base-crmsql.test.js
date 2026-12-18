// Migration 120 (répertoire cœur « crmsql_ », brief C1) : contrôles de TEXTE du fichier, sans base (la coche « Tests » n'a pas de PostgreSQL).
// La preuve dans la base elle-même vit dans outils/base/tests/120_crmsql.sql (catalogue et essais réels, sur le Mac : node outils/base/tester.js, puis --comme-cloudsql).
// Aucun réseau, aucune base, aucun secret, aucune donnée réelle.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { contientNomClientEssai } from './_nom-client-essai.js';

const DOSSIER = new URL('../outils/base/', import.meta.url);
const lire = (f) => readFileSync(new URL(f, DOSSIER), 'utf8');
const MIGRATION = lire('migrations/120_crmsql.sql');
const REVENIR = lire('scripts/120-revenir.sql');
// Le texte sans ses commentaires (« -- … » jusqu'à la fin de la ligne).
const code = (t) => t.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
const CODE = code(MIGRATION);
const TABLES = ['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'];
const CODES_PERMIS = ['qui_obligatoire', 'nom_obligatoire', 'nom_invalide', 'texte_trop_long', 'siren_invalide', 'siren_en_double', 'tva_invalide', 'email_invalide', 'telephone_invalide',
  'doublon_nom', 'organisation_introuvable', 'fiche_introuvable', 'fiche_archivee', 'champ_inconnu', 'champs_invalides', 'modifie_entre_temps', 'etiquette_introuvable', 'nom_deja_pris',
  'fiche_par_bouton', 'etiquette_protegee', 'cle_metier_figee'];

describe('120 : le fichier de la migration', () => {
  test('C1-18 aucun « security definer », aucune suppression, aucun vidage, aucune table retirée', () => {
    for (const mot of [/security\s+definer/i, /delete\s+from/i, /drop\s+table/i, /truncate/i]) {
      assert.doesNotMatch(MIGRATION, mot, `120_crmsql.sql contient ${mot}`);
    }
  });

  test('C1-18 les cinq tables sont posées par poser_socle, avec le cadenas ab_crmsql_garde et le journal, le « par où » et l\'identifiant figé', () => {
    for (const t of TABLES) {
      assert.match(CODE, new RegExp(`create table if not exists public\\.${t} \\(`), `${t} créée`);
      assert.match(CODE, new RegExp(`select public\\.poser_socle\\('${t}'\\);`), `${t} : poser_socle`);
      assert.match(MIGRATION, new RegExp(`'${t}'`), `${t} citée`);
    }
    assert.match(CODE, /create trigger ab_crmsql_garde before insert or update on public\.%I for each row execute function public\.crmsql_garde\(\)/);
    assert.match(CODE, /select public\.poser_listes_socle\(t\) from unnest\(array\[[^\]]*\]\) t;/);
    assert.match(CODE, /select public\.poser_par_ou\(t\) from unnest/);
    assert.match(CODE, /select public\.poser_id_fige\(t\) from unnest/);
    assert.match(CODE, /select public\.poser_liste_tables_journal\(\);/);
  });

  test('C1-18 les droits sont ceux du brief : porte écrit, n8n et les indicateurs lisent, les robots de courrier et de lecture n\'ont rien, personne n\'efface', () => {
    for (const t of TABLES) {
      assert.match(CODE, new RegExp(`revoke all on public\\.${t} from public, porte, robot_reflets, indicateurs;`), `${t} : revoke all`);
      assert.match(CODE, new RegExp(`grant select, insert, update on public\\.${t} to porte;`), `${t} : porte`);
      assert.match(CODE, new RegExp(`grant select on public\\.${t} to robot_reflets, indicateurs;`), `${t} : n8n et indicateurs lisent seulement`);
    }
    assert.doesNotMatch(CODE, /grant[^;]*\b(delete|truncate|all)\b[^;]*;/i, 'aucun droit d\'effacer ni de vider');
    assert.doesNotMatch(CODE, /grant[^;]*to[^;]*(robot_courrier|robot_lecture)/i, 'rien pour les robots de courrier et de lecture');
    assert.match(CODE, /foreach r in array array\['robot_courrier', 'robot_lecture'\] loop\s+if exists \(select 1 from pg_roles where rolname = r\)/);
    assert.match(CODE, /revoke all on function public\.%s from public, indicateurs, robot_reflets/);
    assert.match(CODE, /grant execute on function public\.%s to porte/);
    // Les droits se posent APRÈS la dernière fonction et AVANT le registre (007 les redonne à chaque rejeu, 120 est la dernière migration jouée).
    const droits = CODE.indexOf('revoke all on public.crmsql_organisations');
    assert.ok(droits > CODE.lastIndexOf('create or replace function public.crmsql_'), 'les droits viennent après la dernière fonction');
    assert.ok(droits < CODE.indexOf('select public.structure_debut();'), 'les droits viennent avant le registre');
  });

  test('C1-18 chaque fonction du répertoire a ses droits (grant) et son retrait dans le retour arrière', () => {
    const noms = [...CODE.matchAll(/create or replace function public\.(crmsql_[a-z_]+)\(/g)].map((m) => m[1]);
    assert.ok(noms.length >= 19, `${noms.length} fonctions`);
    for (const n of noms) {
      assert.ok(CODE.includes(`'${n}(`), `${n} : absente de la liste des droits`);
      assert.ok(REVENIR.includes(`'${n}(`), `${n} : absente du retour arrière`);
    }
    assert.doesNotMatch(CODE, /create or replace function public\.crmsql_nom_simple/, 'pas de fonction crmsql_nom_simple : on réutilise tresorerie_reprise_nom (087)');
    assert.match(CODE, /public\.tresorerie_reprise_nom\(/);
    assert.match(MIGRATION, /120 demande luhn_valide \(002\), est_email et tresorerie_reprise_nom \(087\)/);
    assert.match(MIGRATION, /120 demande la migration 020/);
  });

  test('C1-18 les droits sont ceux de l\'appelant : verrou du nom, marque du cadenas posée puis retirée, un refus = errcode P0001 + un code connu', () => {
    assert.match(CODE, /pg_advisory_xact_lock\(hashtextextended\('crmsql_nom:' \|\| public\.espace_obligatoire\(\), 0\)\)/);
    assert.match(CODE, /set_config\('app\.crmsql_porte', '1', true\)/);
    assert.match(CODE, /set_config\('app\.crmsql_porte', '', true\)/);
    const details = new Set([...CODE.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]));
    for (const d of details) assert.ok(CODES_PERMIS.includes(d), `detail inconnu : ${d}`);
    const appels = new Set([...CODE.matchAll(/crmsql_refuser\([^;]*?, '([a-z_]+)'(?:, [^;]*?)?\);/g)].map((m) => m[1]));
    for (const d of appels) assert.ok(CODES_PERMIS.includes(d), `code de refus inconnu : ${d}`);
    for (const d of ['doublon_nom', 'siren_en_double', 'modifie_entre_temps', 'fiche_par_bouton', 'etiquette_protegee']) assert.ok(MIGRATION.includes(`'${d}'`), `${d} manque`);
    assert.match(CODE, /p_modifie_le \+ interval '1 millisecond'/);
  });

  test('C1-18 les six étiquettes protégées, leurs codes et leurs couleurs (palette de l\'appli) ; le registre et la boucle des espaces', () => {
    for (const c of ['client', 'prospect', 'salarie', 'tiers', 'cotisations', 'tva']) assert.ok(CODE.includes(`'${c}'`), `code ${c}`);
    for (const c of ['#b98ee0', '#fd6455', '#ecbc06', '#3fbf7f', '#8a9bb4', '#e3cdee']) assert.ok(CODE.includes(`'${c}'`), `couleur ${c}`);
    assert.match(CODE, /on conflict \(espace_id, code\) where code is not null do nothing/);
    assert.match(CODE, /foreach v_e in array public\.espaces_connus\(\) loop/);
    assert.match(CODE, /select public\.preparer_espaces\(\);/);
    assert.equal((CODE.match(/'source', null, null, false,/g) || []).length, 5, 'cinq lignes de registre « source »');
  });

  test('C1-18 C1-21 aucun prénom, aucun nom de client, aucune adresse réelle ; l\'en-tête ne dit pas « installée »', () => {
    const texte = MIGRATION.replace(/a_valider_par_jerome/g, '');
    for (const mot of [/installée/i, /@(gmail|outlook|hotmail)\./i]) {
      assert.doesNotMatch(texte, mot, `120_crmsql.sql contient ${mot}`);
      assert.doesNotMatch(REVENIR, mot, `120-revenir.sql contient ${mot}`);
    }
    // Le nom du client d'essai (et aucun prénom ni nom de client) n'est écrit nulle part : le contrôle se fait par empreinte, comme nom-client-essai.test.js.
    assert.equal(contientNomClientEssai(MIGRATION), false, '120_crmsql.sql : nom du client d\'essai');
    assert.equal(contientNomClientEssai(REVENIR), false, '120-revenir.sql : nom du client d\'essai');
    assert.match(MIGRATION.split('\n').slice(0, 40).join('\n'), /Après un rejeu de 007 \(qui redonne l'écriture à robot_reflets et l'exécution à tous\), REJOUER 120/);
  });

  test('les deux fonctions de nom (087 et 082) ne se retirent ni ne se redéfinissent ailleurs', () => {
    const scripts = readdirSync(new URL('scripts/', DOSSIER)).filter((f) => f.endsWith('.sql'));
    for (const f of scripts) {
      assert.doesNotMatch(code(lire('scripts/' + f)), /drop\s+function[^;]*tresorerie_(reprise_nom|nom_simple)\b/i, `${f} retire une fonction de nom dont dépend la 120`);
    }
    for (const f of readdirSync(new URL('migrations/', DOSSIER)).filter((x) => x.endsWith('.sql'))) {
      const t = code(lire('migrations/' + f));
      if (f.startsWith('082_') || f.startsWith('087_')) continue;
      assert.doesNotMatch(t, /create\s+(or\s+replace\s+)?function\s+public\.tresorerie_(nom_simple|reprise_nom)\b/i, `${f} redéfinit une fonction de nom dont dépend la 120`);
      assert.doesNotMatch(t, /drop\s+function[^;]*tresorerie_(nom_simple|reprise_nom)\b/i, `${f} retire une fonction de nom dont dépend la 120`);
    }
    assert.match(MIGRATION.split('\n').slice(0, 45).join('\n'), /tresorerie_nom_simple \(082\)/);
  });

  test('le retour arrière retire seulement les droits de porte (jamais de suppression)', () => {
    assert.match(code(REVENIR), /revoke all on public\.%I from porte/);
    assert.match(code(REVENIR), /revoke all on function public\.%s from porte/);
    assert.doesNotMatch(REVENIR, /drop\s+(trigger|table|function)|delete\s+from|truncate/i);
  });

  test('REGLES.md : la 120 est décrite (fichiers, sécurité par espace, répertoire cœur, nouvel espace) sans « installée »', () => {
    const regles = lire('REGLES.md');
    assert.match(regles, /migrations\/120_crmsql\.sql/);
    assert.match(regles, /scripts\/120-revenir\.sql/);
    assert.match(regles, /crmsql_poser_etiquettes_protegees\(\)/);
    const ligne = regles.split('\n').find((l) => l.startsWith('| `migrations/120_crmsql.sql`'));
    assert.ok(ligne, 'la ligne de 120 dans « Les fichiers »');
    assert.doesNotMatch(ligne, /Installée|INSTALLÉE/, 'l\'état vit dans la table de suivi');
  });
});
