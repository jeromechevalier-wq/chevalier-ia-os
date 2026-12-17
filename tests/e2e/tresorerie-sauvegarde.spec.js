// Module Trésorerie, T1a : la SAUVEGARDE COMPLÈTE depuis Réglages > Trésorerie > Sauvegarde. Un test par critère (T1.E1), captures en thème clair ET sombre, ordinateur seulement (1280 px).
// Aucun réseau réel : la porte est le faux réseau de _tresorerie-faux.js, dont les deux fichiers (sauvegarde complète et fichier du bouton « Excel ») sont fabriqués par le VRAI fabricant du serveur.
// Captures dans tests/e2e/captures/tresorerie-sauvegarde/ (jamais commitées), rognées à 900 px sans la barre latérale. Aucun dessin n'existe pour cette section (écarts : aucun dessin à comparer).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';
import { ouvrirClasseur } from '../../functions/src/excel-commun/classeur.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-sauvegarde/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const ONGLETS_DE_PLUS = ['Retirées', 'Historique', 'Sociétés', 'Dépenses qui reviennent', 'Soldes saisis'];

async function ouvrir(page, { sombre = false, route = 'reglages', ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: sombre ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: LIGNES(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, sombre ? 'sombre' : 'clair');
}
/** Capture de 900 px de large qui commence au bord gauche de la section (la barre latérale est rognée). */
async function capturer(page, section, nom) {
  await section.scrollIntoViewIfNeeded();
  const b = await section.boundingBox();
  const x = Math.max(0, Math.floor(b.x) - 16);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: Math.min(900, 1280 - x), height: 900 } });
}
const noms = async (download) => ouvrirClasseur(await readFile(await download.path())).feuilles.map((f) => f.nom);

for (const sombre of [false, true]) {
  const theme = sombre ? 'sombre' : 'clair';
  test(`T1.E1 (${theme}) le bouton de la section « Sauvegarde » télécharge le classeur COMPLET (cinq onglets de plus) ; le bouton « Excel » du tableau, l'ancien`, async ({ page }) => {
    await ouvrir(page, { sombre });
    await attendreCalme(page);
    await ouvrirSectionReglages(page, 'Trésorerie');
    const section = page.locator('#reglages-export-tresorerie');
    await expect(section).toBeVisible();
    await expect(section).toContainText('les lignes retirées, l’historique des modifications, les sociétés, les dépenses qui reviennent et les soldes saisis');
    await expect(section).not.toContainText('n’y sont pas');
    await capturer(page, section, `T1.E1-section-sauvegarde-${theme}`);
    const [complet] = await Promise.all([page.waitForEvent('download'), section.locator('[data-action="exporter-excel"]').click()]);
    expect(complet.suggestedFilename()).toBe('2026-12-15 tresorerie (sauvegarde complète).xlsx');
    expect((await noms(complet)).slice(-6)).toEqual(['Solde à venir', ...ONGLETS_DE_PLUS]);
    await expect(page.locator('.toast').filter({ hasText: 'Fichier Excel téléchargé' })).toBeVisible();
    await capturer(page, section, `T1.E1-sauvegarde-telechargee-${theme}`);
    // Le bouton « Excel » du tableau : toujours l'ancien fichier, sans `complet`.
    await page.evaluate(() => { location.hash = '#/tresorerie/tableau'; });
    const excel = page.locator('[data-role="excel"]');
    await expect(excel).toBeEnabled();
    const [ancien] = await Promise.all([page.waitForEvent('download'), excel.click()]);
    expect(ancien.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
    expect((await noms(ancien)).at(-1)).toBe('Solde à venir');
    const appels = await page.evaluate(() => window.__appels.filter((a) => a.chemin.includes('exporter_excel')).map((a) => a.corps));
    expect(appels).toEqual([{ complet: true }, {}]);
    expect(await page.evaluate(() => window.__ecritures ?? [])).toEqual([]);
  });

  test(`T1.E1 (${theme}) base sans la migration 099 : le message « pas encore installée », aucun téléchargement ; le bouton « Excel » du tableau marche toujours`, async ({ page }) => {
    await ouvrir(page, { sombre, refusSauvegarde: { statut: 503, code: 'sauvegarde_pas_installee', message: 'pas installée' } });
    await attendreCalme(page);
    await ouvrirSectionReglages(page, 'Trésorerie');
    const section = page.locator('#reglages-export-tresorerie');
    let telechargements = 0;
    page.on('download', () => { telechargements += 1; });
    await section.locator('[data-action="exporter-excel"]').click();
    await expect(page.locator('.toast').filter({ hasText: 'La sauvegarde complète n’est pas encore installée sur la base : le bouton « Excel » du tableau marche toujours.' })).toBeVisible();
    expect(telechargements).toBe(0);
    await expect(section.locator('[data-action="exporter-excel"]')).toBeEnabled();
    await capturer(page, section, `T1.E1-pas-installee-${theme}`);
    await page.evaluate(() => { location.hash = '#/tresorerie/tableau'; });
    const [ancien] = await Promise.all([page.waitForEvent('download'), page.locator('[data-role="excel"]').click()]);
    expect(ancien.suggestedFilename()).toBe('2026-12-15 tresorerie.xlsx');
  }, ATTENDUES);
}
