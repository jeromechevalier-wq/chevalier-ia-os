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
