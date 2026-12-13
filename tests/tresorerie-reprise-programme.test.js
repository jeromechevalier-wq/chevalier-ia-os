// Trésorerie, PR 10 : le programme de lecture du classeur (scripts/tresorerie-reprise.js). Classeur INVENTÉ, sorties dans un dossier temporaire hors dépôt. Aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, statSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fabriquerClasseurEssai, serie as d, PLAN_ESSAI, entete } from './_classeur-reprise.js';
import { executer, resume, lireArguments, dansLeDepot } from '../scripts/tresorerie-reprise.js';
import { validerLot } from '../functions/src/base/tresorerie-reprise.js';

const dossier = mkdtempSync(join(tmpdir(), 'reprise-essai-'));
const classeur = join(dossier, 'classeur.xlsx');
const plan = join(dossier, 'plan.json');
writeFileSync(classeur, fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(),
  ['Société A', 'FA-1', d('2026-01-02'), -100, d('2026-01-20')], ['Société C', 'FC-1', d('2026-01-03'), 1000, d('2026-02-01')], ['certificat de paiement', 'CP-1', d('2026-01-05'), 500]] }]));
writeFileSync(plan, JSON.stringify(PLAN_ESSAI()));
const sortie = join(dossier, 'sortie');
const base = ['--classeur', classeur, '--plan', plan, '--sortie', sortie, '--aujourdhui', '2026-12-15'];

test('T-PR10.C1 le programme écrit le lot (relisible et valide) et la liste à relire, en lecture privée, et rien d\'autre', () => {
  const r = executer(base);
  const lot = JSON.parse(readFileSync(r.fichierLot, 'utf8'));
  assert.equal(validerLot(lot).lignes.length, 2);
  assert.equal(statSync(r.fichierLot).mode & 0o077, 0, 'fichier privé');
  assert.equal(statSync(r.fichierListe).mode & 0o077, 0);
  assert.match(readFileSync(r.fichierListe, 'utf8'), /^﻿Gravité;/);
  assert.match(readFileSync(r.fichierListe, 'utf8'), /certificat/i);
});

test('T-PR10.C2 rejouable : le même classeur donne le même lot, à l\'octet près', () => {
  const a = executer(base); const b = executer(base);
  assert.equal(a.lot.empreinte, b.lot.empreinte);
  assert.equal(readFileSync(a.fichierLot, 'utf8'), readFileSync(b.fichierLot, 'utf8'));
});

test('T-PR10.C3 le résumé ne dit que des nombres (jamais un nom ni un numéro), avec la phrase de confirmation et la preuve', () => {
  const texte = resume(executer([...base, '--attendu-a-payer', '100,00', '--attendu-a-recevoir', '1000,00']));
  assert.match(texte, /Lignes reprises : 2/);
  assert.match(texte, /Reprise nommée [0-9a-f]{12}/);
  assert.ok(!/REPRENDRE/.test(texte));   // la phrase est donnée par l'écran (la base compte les lignes réellement nouvelles)
  assert.match(texte, /Preuve INCOMPLÈTE|Preuve : le total non payé repris/);
  assert.ok(!/Société|FA-1|FC-1|CP-1/.test(texte));
  assert.match(resume(executer(base)), /aucun total attendu/);
  assert.match(resume(executer([...base, '--attendu-a-payer', '1,00', '--attendu-a-recevoir', '1000,00'])), /ÉCART/);
});

test('T-PR10.C4 la sortie dans le dépôt est refusée, avant toute lecture ; un argument faux dit une phrase simple', () => {
  const racine = fileURLToPath(new URL('..', import.meta.url));
  assert.equal(dansLeDepot(join(racine, 'x')), true);
  assert.equal(dansLeDepot(join(racine, 'tests', 'nouveau-dossier')), true);
  assert.equal(dansLeDepot(join(dossier, 'ailleurs')), false);
  assert.throws(() => executer(['--classeur', classeur, '--plan', plan, '--sortie', join(racine, 'sortie-essai')]), (e) => e.code === 'sortie_dans_le_depot');
  assert.throws(() => lireArguments(['--classeur']), (e) => e.code === 'arguments');
  assert.throws(() => lireArguments(['--autre', 'x']), (e) => e.code === 'arguments');
  assert.throws(() => lireArguments(['--classeur', 'a', '--plan', 'b']), /sortie/);
  assert.throws(() => lireArguments([...base, '--attendu-a-payer', '1']), (e) => e.code === 'arguments');
  assert.throws(() => executer([...base, '--attendu-a-payer', 'douze', '--attendu-a-recevoir', '1']), (e) => e.code === 'arguments');
  assert.throws(() => executer(['--classeur', join(dossier, 'absent.xlsx'), '--plan', plan, '--sortie', sortie]), (e) => e.code === 'fichier_absent');
});

test('T-PR10.C5 un plan incomplet est refusé (jamais deviné), un classeur illisible aussi', () => {
  const sansSignes = join(dossier, 'plan-sans-signes.json');
  const p = PLAN_ESSAI(); delete p.signes;
  writeFileSync(sansSignes, JSON.stringify(p));
  assert.throws(() => executer(['--classeur', classeur, '--plan', sansSignes, '--sortie', sortie]), (e) => e.code === 'plan_invalide');
  const faux = join(dossier, 'faux.xlsx'); writeFileSync(faux, 'pas un classeur');
  assert.throws(() => executer(['--classeur', faux, '--plan', plan, '--sortie', sortie]), (e) => e.code === 'classeur_illisible');
  const cassé = join(dossier, 'plan-casse.json'); writeFileSync(cassé, '{');
  assert.throws(() => executer(['--classeur', classeur, '--plan', cassé, '--sortie', sortie]), (e) => e.code === 'plan_invalide');
});

test('T-PR10.C6 un lot que la porte refuserait n\'est pas écrit : le programme dit la RAISON (numéro trop long, lot vide) ; les droits 600 sont remis sur un fichier qui existait', () => {
  const long = join(dossier, 'long.xlsx');
  writeFileSync(long, fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(), ['Société A', 'N'.repeat(101), d('2026-01-02'), -100]] }]));
  assert.throws(() => executer(['--classeur', long, '--plan', plan, '--sortie', join(dossier, 'sortie-long'), '--aujourdhui', '2026-12-15']), (e) => e.code === 'lot_invalide' && /numéro de facture/.test(e.message));
  const vide = join(dossier, 'vide.xlsx');
  writeFileSync(vide, fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(), ['certificat de paiement', 'CP-1', d('2026-01-05'), 500]] }]));
  assert.throws(() => executer(['--classeur', vide, '--plan', plan, '--sortie', join(dossier, 'sortie-vide'), '--aujourdhui', '2026-12-15']), (e) => e.code === 'lot_invalide' && /vide/.test(e.message));
  // Un fichier déjà là, lisible par tous : il est refermé à 600.
  const s2 = join(dossier, 'sortie-existante'); mkdirSync(s2);
  writeFileSync(join(s2, 'reprise-lot.json'), 'ancien'); chmodSync(join(s2, 'reprise-lot.json'), 0o644);
  writeFileSync(join(s2, 'a-relire.csv'), 'ancien'); chmodSync(join(s2, 'a-relire.csv'), 0o644);
  const r = executer(['--classeur', classeur, '--plan', plan, '--sortie', s2, '--aujourdhui', '2026-12-15']);
  assert.equal(statSync(r.fichierLot).mode & 0o077, 0);
  assert.equal(statSync(r.fichierListe).mode & 0o077, 0);
});
