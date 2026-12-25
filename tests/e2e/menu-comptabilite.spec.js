// Module « Comptabilité » (25/12/2026) : un bouton dans la colonne des modules, deux fiches dans son menu (Trésorerie, Prévisionnel). Un test par critère (C1 à C4). Aucun réseau réel. Données inventées.
// Captures : dossier DOSSIER_CAPTURES (sinon tests/e2e/captures/menu-comptabilite/, jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/menu-comptabilite/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const menu = (page) => page.locator('.menu-groupe[data-bloc="comptabilite"]');
const bouton = (page) => page.locator('.menu-module[data-colonne-module="comptabilite"]');
const TRESO = ['tresorerie/tableau', 'tresorerie/historique', 'tresorerie/prevision', 'tresorerie/societes', 'tresorerie/repetitions'];
const chemins = (page) => menu(page).locator('a.menu-entree').evaluateAll((l) => l.map((a) => a.dataset.chemin));

async function ouvrir(page, { modules, compte = JEROME, extra = {}, route = 'tresorerie/tableau' }) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['affaires', ...modules], ...extra } });
  await poserFauxTresorerie(page, { lignes: LIGNES() });
  await connecter(page, compte, { route });
  await expect(page.locator('.coquille')).toBeVisible();
}

test('C1 les deux modules : « Comptabilité » dans la colonne, la fiche Trésorerie (ses pages inchangées) puis la fiche Prévisionnel ; les adresses marchent toujours', async ({ page }) => {
  await ouvrir(page, { modules: ['previsionnel', 'tresorerie'] });
  await expect(page.locator('[data-module="tresorerie"] table').first()).toBeVisible();
  await page.screenshot({ path: `${DOSSIER}comptabilite-deux-fiches.png`, animations: 'disabled' });
  await expect(bouton(page).locator('.menu-module-nom')).toHaveText('Comptabilité');
  await expect(bouton(page)).toHaveAttribute('aria-current', 'true');
  expect(await bouton(page).locator('.menu-module-nom').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'le nom tient dans la colonne').toBe(true);
  await expect(menu(page).locator('.menu-titre-fiche')).toHaveText(['Trésorerie', 'Prévisionnel']);
  await expect(menu(page).locator('.menu-titre-rubrique')).toHaveText(['Suivre l’argent', 'Prévoir', 'Références']);
  expect(await chemins(page)).toEqual([...TRESO, 'previsionnel/tableau']);
  await page.evaluate(() => { location.hash = '#/previsionnel/tableau'; });
  await expect(menu(page).locator('a.menu-entree.actif')).toHaveAttribute('data-chemin', 'previsionnel/tableau');
  await expect(bouton(page)).toHaveAttribute('aria-current', 'true');
});

test('C1 le Prévisionnel seul : « Comptabilité » ne montre que sa fiche', async ({ page }) => {
  await ouvrir(page, { modules: ['previsionnel'], route: 'previsionnel/tableau' });
  await expect(menu(page).locator('.menu-titre-fiche')).toHaveText(['Prévisionnel']);
  expect(await chemins(page)).toEqual(['previsionnel/tableau']);
});

test('C2 aucun des deux modules : pas d’entrée « Comptabilité »', async ({ page }) => {
  await ouvrir(page, { modules: [], route: 'crm/personnes' });
  await expect(bouton(page)).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
});

test('C2 compte autorisé à rien : pas d’entrée « Comptabilité », même avec les deux modules', async ({ page }) => {
  await ouvrir(page, { modules: ['tresorerie', 'previsionnel'], compte: CHARLES, extra: { comptes_tresorerie: [JEROME], comptes_previsionnel: [JEROME] }, route: 'crm/personnes' });
  await expect(bouton(page)).toHaveCount(0);
  await expect(menu(page)).toHaveCount(0);
});

test('C3 les Réglages gardent « Trésorerie » et « Prévisionnel », à leurs adresses', async ({ page }) => {
  await ouvrir(page, { modules: ['tresorerie', 'previsionnel'], route: 'reglages/tresorerie' });
  await expect(page.locator('[data-reglages="module:tresorerie"]')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/reglages/previsionnel'; });
  await expect(page.locator('[data-reglages="module:previsionnel"]')).toBeVisible();
});

test('C4 compte non autorisé à la Trésorerie : « Comptabilité » ne montre que le Prévisionnel', async ({ page }) => {
  await ouvrir(page, { modules: ['tresorerie', 'previsionnel'], compte: CHARLES, extra: { comptes_tresorerie: [JEROME], comptes_previsionnel: [CHARLES] }, route: 'crm/personnes' });
  await bouton(page).hover();
  await expect(menu(page).locator('.menu-titre-fiche')).toHaveText(['Prévisionnel']);
  expect(await chemins(page)).toEqual(['previsionnel/tableau']);
  await expect(page.locator('.menu a.menu-entree[data-chemin^="tresorerie/"]')).toHaveCount(0);
});
