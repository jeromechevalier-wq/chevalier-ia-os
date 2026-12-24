// Module Trésorerie, PR 1 (base) : la trésorerie contient des salaires. Elle n'est lisible que par une liste de personnes tenue en base (migration 082),
// jamais par l'assistant IA du client (ChatGPT, Claude), ni par n8n. T6.1 : aucune table, vue ou fonction « tresorerie_ » n'apparaît dans les listes de la porte du serveur
// ni dans un outil MCP ou un service d'assistant. Contrôles de TEXTE et de LISTES (aucun réseau, aucune base) ; la preuve dans la base est dans
// outils/base/tests/82_tresorerie.sql (sur le Mac : node outils/base/tester.js, puis --comme-cloudsql).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import * as porte from '../functions/src/base/porte-base.js';
import { ACTIONS_TRESORERIE } from '../functions/src/base/tresorerie-base.js';

const LECTURES_PERMISES = ['tresorerie_lire_tableau', 'tresorerie_lire_prevision', 'tresorerie_lire_societes', 'tresorerie_lire_repetitions'];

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

  // Décision du 24/12/2026 : l'assistant LIT la trésorerie (4 lectures), il n'écrit rien. L'essai d'avant (« rien du tout ») devient une liste fermée de fichiers et d'actions.
  test('T6.1 M1.34 liste fermée : seuls les fichiers nommés citent la trésorerie, et aucun ne cite une action hors des 4 lectures', () => {
    const PERMIS = ['mcp/outils/tresorerie.js', 'mcp/outils-maison.js', 'mcp/gestionnaire.js'];
    const lus = [...fichiers('mcp/'), ...readdirSync(new URL('base/', RACINE)).filter((f) => /^assistant-.*\.js$/.test(f)).map((f) => `base/${f}`)];
    assert.ok(lus.some((f) => f.startsWith('mcp/')) && lus.some((f) => f.startsWith('base/assistant-')), 'des fichiers MCP et d\'assistant sont lus');
    for (const f of lus.filter((x) => !PERMIS.includes(x))) assert.ok(!/tresorerie/i.test(lire(f)), `${f} cite la trésorerie`);
    for (const f of [...PERMIS, 'base/tresorerie-assistant.js']) {
      const texte = lire(f);
      for (const action of ACTIONS_TRESORERIE.filter((a) => !LECTURES_PERMISES.includes(a))) assert.ok(!new RegExp(`\\b${action}\\b`).test(texte), `${f} cite l'action ${action}`);
      // Les quatre noms d'outils finissent par « _tresorerie » : tout autre nom « tresorerie_… » est une des 4 actions, ou une table, une vue ou la porte de l'assistant (base/ seulement).
      if (f.startsWith('mcp/')) for (const nom of texte.match(/\btresorerie_[a-z_]+/g) ?? []) assert.ok(LECTURES_PERMISES.includes(nom), `${f} cite ${nom}`);
    }
  });
});
