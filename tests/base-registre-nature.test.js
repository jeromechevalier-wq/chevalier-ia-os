// Le registre des tables (règle 2 de outils/base/REGLES.md) : une table créée par une migration est inscrite dans le MÊME fichier, avec son étiquette (source, reflet, calcul).
// Contrôle de TEXTE, dit tout de suite par la coche « Tests » ; la preuve dans la base est outils/base/tests/01_structure.sql. Aucun réseau, aucune base.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

const DOSSIER = new URL('../outils/base/migrations/', import.meta.url);
const code = (f) => readFileSync(new URL(f, DOSSIER), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
const FICHIERS = readdirSync(DOSSIER).filter((f) => f.endsWith('.sql')).sort();
const creees = (c) => [...c.matchAll(/create table (?:if not exists )?public\.([a-z_0-9]+)/g)].map((m) => m[1]);
// Les lignes « ('table', 'étiquette', » des insertions du registre.
const inscrites = (c) => new Map([...c.matchAll(/insert into public\.registre_tables\b[\s\S]*?;\s*$/gm)]
  .flatMap((m) => [...m[0].matchAll(/\(\s*'([a-z_0-9]+)',\s*'([a-z]+)'\s*,/g)].map((x) => [x[1], x[2]])));

describe('registre des tables : une table, une étiquette', () => {
  test('RN-1 après 007 (qui inscrit les tables du socle), toute table créée est inscrite dans le même fichier', () => {
    let vues = 0;
    for (const f of FICHIERS.filter((x) => x.slice(0, 3) > '007' && !x.startsWith('018_'))) {
      const c = code(f); const la = inscrites(c);
      for (const t of creees(c)) { vues += 1; assert.ok(la.has(t), `${f} crée ${t} sans l'inscrire dans registre_tables (étiquette source, reflet ou calcul)`); }
    }
    assert.ok(vues >= 80, `${vues} tables vues : la lecture des fichiers ne marche plus`);
  });
  test('RN-2 seulement les trois étiquettes', () => {
    for (const f of FICHIERS) for (const [t, e] of inscrites(code(f))) assert.ok(['source', 'reflet', 'calcul'].includes(e), `${f} : ${t} a l'étiquette « ${e} »`);
  });
});
