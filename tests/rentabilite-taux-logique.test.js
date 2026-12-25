// L2-B : la carte « Personnes et taux horaires » (logique) et ce que l'écran envoie au répertoire. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/rentabilite/taux-logique.js';
import { TEXTES_HEURES } from '../js/modules/rentabilite/heures-logique.js';
import { ouvrier } from './e2e/_faux-rentabilite-donnees.js';

const simple = (t) => t.replace(/\s/g, ' ');

test('L2-B3 la ligne d’une personne : le taux, « depuis le » et « avant … jusqu’au » viennent de la vue', () => {
  const r = L.rangeeTaux(ouvrier(2, 'Ouvrier B', 38, { taux_depuis_le: '2026-11-01', taux_avant_ht: '36.00', taux_avant_jusqu_au: '2026-10-31' }));
  assert.deepEqual([simple(r.tauxFr), r.depuis, simple(r.avant)], ['38,00 € de l\'heure', '01/11/2026', '36,00 € jusqu\'au 31/10/2026']);
  const sans = L.rangeeTaux(ouvrier(4, 'Ouvrier D', null));
  assert.deepEqual([sans.taux, sans.tauxFr, sans.depuis, sans.avant], [null, '', '', '']);
});

test('L2-B4 le taux tapé : virgule ou point, plus grand que 0, plus petit que 1 000, au centime', () => {
  assert.deepEqual(['38', '38,5', '38.25', '38,', '38.'].map(L.lireTaux), [38, 38.5, 38.25, 38, 38]);
  for (const v of ['', '0', '-1', '1000', '38,255', 'abc']) assert.equal(L.lireTaux(v), null, v);
});

test('L2-B25 seules `choix_avec_qui` et `creer_personne` partent vers le répertoire ; le type vient de la réponse ; introuvable : rien n’est créé', async () => {
  assert.deepEqual([...L.ACTIONS_REPERTOIRE], ['choix_avec_qui', 'creer_personne']);
  const appels = [];
  const appeler = async (d) => { appels.push(d); return d.action === 'choix_avec_qui' ? { etiquettes: [{ id: 'et-1', code: 'fournisseur' }, { id: 'et-2', code: 'salarie' }] } : { ok: true }; };
  await assert.rejects(() => L.appelerRepertoire({ action: 'modifier_fiche' }, appeler), /refusée/);
  assert.equal(appels.length, 0);
  await L.creerSalarie('  Ouvrier E ', { appeler });
  await L.creerSalarie('Ouvrier E', { confirmer: true, appeler });
  assert.deepEqual(appels.filter((a) => a.action === 'creer_personne'), [{ action: 'creer_personne', nom: 'Ouvrier E', etiquettes: ['et-2'] }, { action: 'creer_personne', nom: 'Ouvrier E', etiquettes: ['et-2'], confirmer_doublon: true }]);
  const sansType = [];
  await assert.rejects(() => L.creerSalarie('X', { appeler: async (d) => { sansType.push(d.action); return { etiquettes: [] }; } }), { message: L.TEXTES_TAUX.typeIntrouvable });
  assert.deepEqual(sansType, ['choix_avec_qui']);
  assert.equal(L.estDoublon({ code: 'functions/already-exists' }), true);
  assert.equal(L.estDoublon({ code: 'functions/internal' }), false);
});

test('L2-B20 et B23 la phrase « pas encore comptée » a disparu ; aucun nom de logiciel ou d’outil dans les sources et les textes du module', () => {
  const dossier = new URL('../js/modules/rentabilite/', import.meta.url);
  for (const f of readdirSync(dossier).filter((n) => n.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(f, dossier), 'utf8'), /suivi ?chantier(?!s)\.com|batappli|obat\b|\bebp\b/i, f);
  for (const f of readdirSync(dossier).filter((n) => n.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(f, dossier), 'utf8'), /œuvre n\\?['’]est pas encore comptée/, f);
  assert.doesNotMatch([...Object.values(L.TEXTES_TAUX), ...Object.values(TEXTES_HEURES)].join('\n'), /suivi ?chantier|\bCRM\b|Supabase|n8n/i);
});
