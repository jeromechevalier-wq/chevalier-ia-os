// Fenêtre étroite (08/12/2026) : « Article » était écrasée à un caractère par ligne et les entonnoirs chevauchaient les en-têtes. Base simulée, ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles/', import.meta.url));
const LIBELLE = '12/03 - LIEU EXEMPLE À VILLE livraison chantier rue exemple 2'; // 60 caractères

for (const largeur of [900, 1000]) {
  for (const menu of ['replie', 'elargi']) {
    test(`LARGEUR-${largeur}-${menu} « Article » reste lisible : 220 px au moins, libellé long en 3 lignes au plus, en-têtes sans chevauchement, le tableau défile`, async ({ page }, info) => {
      await page.setViewportSize({ width: largeur, height: 700 });
      const tables = DONNEES();
      Object.assign(tables.articles_fournisseur.find((a) => a.id === 'a3'), { designation: LIBELLE, nom_court: null, reference: 'Z4821' });
      await ecrireDocument('base_parametres/connexion', FICHE());
      await installerFausseBase(page, { tables });
      await connecter(page, undefined, { route: 'achatsarticles/liste' });
      if (menu === 'replie') await page.getByRole('button', { name: 'Masquer le menu' }).click(); // le menu est montré au premier lancement (23/12/2026)
      const ligne = page.locator('tr[data-article="a3"]');
      await expect(ligne).toBeVisible();
      const nom = ligne.locator('.cellule-nom');
      await expect(nom).toHaveText(LIBELLE);
      await expect.poll(() => page.locator('th[data-colonne="article"]').evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThanOrEqual(220);
      expect(await nom.evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)))).toBeLessThanOrEqual(3);
      expect(await ligne.evaluate((e) => e.getBoundingClientRect().height)).toBeLessThanOrEqual(130);
      // Aucun mot, ⓘ ni entonnoir d'un en-tête ne sort de sa colonne.
      expect(await page.locator('.tableau-articles thead th[data-colonne]').evaluateAll((l) => l.filter((th) => {
        const bord = th.getBoundingClientRect().right;
        return [...th.querySelectorAll('.entete-colonne > *')].some((k) => !k.classList.contains('sr-only') && k.getBoundingClientRect().right > bord + 1);
      }).map((th) => th.dataset.colonne))).toEqual([]);
      // Aucune colonne retirée ; c'est le cadre du tableau qui défile, pas la page.
      await expect(page.locator('.tableau-articles thead th[data-colonne]')).toHaveCount(8);
      expect(await page.locator('.tableau-articles').evaluate((t) => getComputedStyle(t.parentElement).overflowX)).toBe('auto');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
      await ligne.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${DOSSIER}LARGEUR-${largeur}-${menu}-${info.project.name}.png`, animations: 'disabled' });
    });
  }
}

test('LARGEUR-1400-elargi menu affiché : le tableau tient sans défiler, chaque entonnoir est à côté de son titre, sur la même ligne, sans chevauchement', async ({ page }, info) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, { tables: DONNEES() });
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  await expect(page.locator('tr[data-article="a3"]')).toBeVisible();
  await expect(page.locator('.coquille[data-menu="elargi"]')).toHaveCount(1);
  await expect.poll(() => page.locator('.tableau-articles').evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth)).toBeLessThanOrEqual(1);
  const defauts = await page.locator('.tableau-articles thead th[data-colonne]').evaluateAll((l) => l.filter((th) => {
    const bord = th.getBoundingClientRect().right;
    const boites = [...th.querySelectorAll('.entete-colonne > *')].filter((k) => !k.classList.contains('sr-only')).map((k) => k.getBoundingClientRect());
    return boites.some((b, i) => b.right > bord + 1 || (i > 0 && (b.left < boites[i - 1].right - 1 || b.left - boites[i - 1].right > 12 || b.top >= boites[0].bottom)));
  }).map((th) => th.dataset.colonne));
  expect(defauts).toEqual([]);
  expect(await page.locator('.tableau-articles thead').evaluate((e) => e.getBoundingClientRect().height)).toBeLessThanOrEqual(75);
  await page.screenshot({ path: `${DOSSIER}LARGEUR-1400-elargi-${info.project.name}.png`, animations: 'disabled' });
});

// 24/12/2026 : dès 1600 px, les parts en % (81 % + cases et poids) ne laissaient à « Article » que le reste, quelques pixels : une lettre par ligne, lignes hautes de milliers de pixels.
const COLONNES_EN_PLUS = { base: [], toutes: ['negociation', 'nouvelles', 'recent', 'avoir'] };
for (const largeur of [1600, 1728, 1920, 2560]) {
  for (const [choix, enPlus] of Object.entries(COLONNES_EN_PLUS)) {
    test(`LARGEUR-GRAND-${largeur}-${choix} « Article » garde 220 px au moins dans chaque vue, la ligne reste basse, la page ne défile pas en travers`, async ({ page }, info) => {
      await page.setViewportSize({ width: largeur, height: 900 });
      const tables = DONNEES();
      for (const id of ['a3', 'a5', 'a7']) Object.assign(tables.articles_fournisseur.find((a) => a.id === id), { designation: LIBELLE, nom_court: null });
      await ecrireDocument('base_parametres/connexion', FICHE());
      await installerFausseBase(page, { tables });
      await connecter(page, undefined, { route: 'achatsarticles/liste' });
      await expect(page.locator('tr[data-article="a3"]')).toBeVisible();
      if (enPlus.length) {
        await page.getByRole('button', { name: 'Colonnes', exact: true }).click();
        for (const c of enPlus) await page.locator(`.dialogue-colonnes input[data-colonne="${c}"]`).check();
        await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
        for (const c of enPlus) await expect(page.locator(`th[data-colonne="${c}"]`)).toBeVisible();
      }
      const vues = [['liste', null, 'a3'], ['a-rapprocher', /^À rapprocher/, 'a3'], ['suggestions', /^Suggestions IA à valider/, null], ['rapproches', /^Rapprochés/, null]];
      for (const [vue, bouton, id] of vues) {
        if (bouton) await page.locator('.barre-filtres-ligne').getByRole('button', { name: bouton }).click();
        const ligne = id ? page.locator(`tr[data-article="${id}"]`) : page.locator('.tableau-articles tbody tr').first();
        await expect(ligne, vue).toBeVisible();
        await expect.poll(() => page.locator('th[data-colonne="article"]').evaluate((e) => e.getBoundingClientRect().width), { message: vue }).toBeGreaterThanOrEqual(220);
        expect(await ligne.evaluate((e) => e.getBoundingClientRect().height), vue).toBeLessThanOrEqual(150);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), vue).toBe(true);
        if (!enPlus.length) expect(await page.locator('.tableau-articles').evaluate((t) => t.parentElement.scrollWidth - t.parentElement.clientWidth), vue).toBeLessThanOrEqual(1);
        for (const theme of ['clair', 'sombre']) {
          await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
          await page.screenshot({ path: `${DOSSIER}LARGEUR-GRAND-${largeur}-${choix}-${vue}-${theme}-${info.project.name}.png`, animations: 'disabled' });
        }
      }
    });
  }
}
