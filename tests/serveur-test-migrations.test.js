// Serveur de test, PR 1 (06/12/2026), spec « environnement-test » C15 : les migrations ne touchent JAMAIS aux attributs d'INSTANCE.
// Une migration s'installe base par base ; ses rôles, ses réglages système et ses droits de connexion sont ceux de toute l'instance, donc de la production ET du test.
// LIMITE : ce test ne lit qu'une liste STATIQUE de motifs dans le texte des fichiers ; un `execute` qui construit son SQL par concaténation y échappe (relecture humaine nécessaire).
// Aucun cas aujourd'hui (001 à la dernière). Un geste d'instance se fait à la main, avec accord, jamais dans une migration.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const DOSSIER = new URL('../outils/base/migrations/', import.meta.url);

/** Retire les commentaires SQL (`-- …` et `/* … *​/`), mais PAS le contenu des textes ni des corps de fonction : une instruction cachée dans un corps `$$ … $$` doit être vue. */
export function sansCommentaires(sql) {
  return String(sql).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

/** Instructions d'instance interdites dans une migration (insensible à la casse, espaces et sauts de ligne compris). `alter user` et `drop user` sont des synonymes de `alter role` et `drop role`. */
export const INTERDITES = Object.freeze([
  ['alter role', /\balter\s+(role|user|group)\b/i],
  ['drop role', /\bdrop\s+(role|user|group|owned)\b/i],
  ['alter system', /\balter\s+system\b/i],
  ['alter database', /\balter\s+database\b/i],
  ['grant/revoke sur une base (droit de connexion, de création…)', /\b(grant|revoke)\b[^;]*\bon\s+database\b/i],
  ['appartenance à un rôle (grant <rôle> to <compte>) : seuls les rôles sans connexion robot_* et porte sont permis (058)', /\bgrant\s+(?!.*\bon\b)[\w", ]+\s+to\s+(?!"?(robot_\w+|porte)"?(\s|;|$))/i],
  ['create role/user avec login (compte de connexion)', /\bcreate\s+(role|user)\b[^;]*\blogin\b/i],
  ['reassign owned', /\breassign\s+owned\b/i],
]);

export const instructionsInterdites = (sql) => INTERDITES.filter(([, motif]) => motif.test(sansCommentaires(sql))).map(([nom]) => nom);

const fichiers = readdirSync(DOSSIER).filter((f) => f.endsWith('.sql')).sort();

describe('M1 · migrations : aucune instruction d\'instance', () => {
  test('M1.1 le test ne tourne pas à vide : les migrations sont trouvées (001 à la dernière)', () => {
    assert.ok(fichiers.length >= 59, `${fichiers.length} migrations trouvées`);
    assert.ok(fichiers[0].startsWith('001'));
  });
  test('M1.2 aucune migration ne contient alter/drop role, alter system, alter database, ni droit de connexion', () => {
    for (const f of fichiers) {
      assert.deepEqual(instructionsInterdites(readFileSync(new URL(f, DOSSIER), 'utf8')), [], `${f} : instruction d'instance interdite (voir spec « environnement-test » C15)`);
    }
  });
  test('M1.3 le détecteur voit bien chaque instruction, quelle que soit la casse ou la mise en page', () => {
    const cas = {
      'alter role': ['ALTER ROLE porte_fn SET x = 1;', 'alter\n  role  porte_fn nologin;', 'alter user porte_fn password \'x\';'],
      'drop role': ['DROP ROLE porte;', 'drop   role if exists porte;', 'drop user porte;', 'drop owned by porte;'],
      'alter system': ['alter system set max_connections = 10;', 'ALTER\tSYSTEM RESET ALL;'],
      'alter database': ['alter database achats set x = 1;', 'ALTER DATABASE "achats" OWNER TO porte;'],
      'grant/revoke sur une base (droit de connexion, de création…)': ['revoke connect on database achats from public;', 'GRANT CONNECT ON DATABASE achats TO porte;', 'grant all privileges\n on database achats to porte;', 'grant temporary, connect on database achats to porte;', 'grant create, connect on database achats to porte;', 'revoke temp on database achats from public;'],
      'appartenance à un rôle (grant <rôle> to <compte>) : seuls les rôles sans connexion robot_* et porte sont permis (058)': ['grant robot_lecture to porte_fn;', 'GRANT porte TO "porte_fn";'],
      'create role/user avec login (compte de connexion)': ['create role test_fn login password \'x\';', 'create user test_fn with login;'],
      'reassign owned': ['reassign owned by a to b;'],
    };
    for (const [nom, sqls] of Object.entries(cas)) for (const sql of sqls) assert.ok(instructionsInterdites(sql).includes(nom), `${nom} non vu dans : ${sql}`);
    // une instruction cachée dans un corps de fonction est vue aussi
    assert.ok(instructionsInterdites('create function f() returns void language plpgsql as $$ begin alter system set x = 1; end $$;').includes('alter system'));
  });
  test('M1.4 le détecteur ne s\'affole pas : les instructions permises et les commentaires passent', () => {
    for (const sql of ['create role porte nologin;', 'grant robot_reflets to robot_lecture with inherit false, set false;', 'alter default privileges in schema public grant select on tables to porte;', 'grant select on table factures to porte;', 'grant usage on schema public to porte;', 'create role robot nologin nobypassrls;',
      'grant execute on function f() to porte;', 'set local role porte;', 'create database x;', '-- alter role porte (commentaire)\nselect 1;', '/* drop role porte; */ select 1;', 'select 1 as alter_system_fake;']) {
      assert.deepEqual(instructionsInterdites(sql), [], sql);
    }
  });
});
