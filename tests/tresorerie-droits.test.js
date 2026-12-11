// Module Trésorerie, PR 1 (base) : la trésorerie contient des salaires. Elle n'est lisible que par une liste de personnes tenue en base (migration 082),
// jamais par l'assistant IA du client (ChatGPT, Claude), ni par n8n. T6.1 : aucune table, vue ou fonction « tresorerie_ » n'apparaît dans les listes de la porte du serveur
// ni dans un outil MCP ou un service d'assistant. Contrôles de TEXTE et de LISTES (aucun réseau, aucune base) ; la preuve dans la base est dans
// outils/base/tests/82_tresorerie.sql (sur le Mac : node outils/base/tester.js, puis --comme-cloudsql).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import * as porte from '../functions/src/base/porte-base.js';

const RACINE = new URL('../functions/src/', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, RACINE), 'utf8');

// Tous les fichiers .js sous un dossier (récursif).
function fichiers(dossier) {
  const base = new URL(dossier, RACINE);
  const sortie = [];
  for (const nom of readdirSync(base)) {
    const url = new URL(nom + (statSync(new URL(nom, base)).isDirectory() ? '/' : ''), base);
    if (statSync(url).isDirectory()) sortie.push(...fichiers(`${dossier}${nom}/`));
    else if (nom.endsWith('.js')) sortie.push(`${dossier}${nom}`);
  }
  return sortie;
}

describe('Trésorerie : jamais ouverte à l\'assistant ni à n8n (T6.1)', () => {
  test('T6.1 des listes sont bien lues (sinon ce test ne prouverait rien)', () => {
    for (const nom of ['LECTURES_ASSISTANT', 'RPC_ASSISTANT', 'LECTURES_NAVIGATEUR', 'RPC_NAVIGATEUR', 'RPC_PERMISES_N8N', 'TABLES_ECRITES_PAR_N8N']) {
      assert.ok(Array.isArray(porte[nom]) && porte[nom].length > 0, `${nom} est une liste non vide`);
    }
  });

  test('T6.1 aucun nom « tresorerie_ » dans une liste exportée de porte-base.js (assistant, navigateur, n8n : toutes)', () => {
    for (const [nom, valeur] of Object.entries(porte)) {
      if (!Array.isArray(valeur)) continue;
      for (const element of valeur) {
        assert.ok(!/tresorerie/i.test(String(element)), `${nom} cite « ${element} »`);
      }
    }
  });

  test('T6.1 aucun nom « tresorerie_ » dans le texte de porte-base.js (une liste ajoutée plus tard ne contournerait pas le contrôle)', () => {
    assert.ok(!/tresorerie/i.test(lire('base/porte-base.js')), 'porte-base.js cite la trésorerie');
  });

  test('T6.1 aucun outil MCP ni service d\'assistant ne cite une table, une vue ou une fonction de la trésorerie', () => {
    const lus = [...fichiers('mcp/'), ...readdirSync(new URL('base/', RACINE)).filter((f) => /^assistant-.*\.js$/.test(f)).map((f) => `base/${f}`)];
    assert.ok(lus.some((f) => f.startsWith('mcp/')) && lus.some((f) => f.startsWith('base/assistant-')), 'des fichiers MCP et d\'assistant sont lus');
    for (const f of lus) assert.ok(!/tresorerie/i.test(lire(f)), `${f} cite la trésorerie`);
  });
});
