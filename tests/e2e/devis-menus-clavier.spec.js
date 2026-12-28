// Menus de l'éditeur de devis : un menu REMPLACÉ par un autre (au clavier, donc sans clic ailleurs) ne laisse aucune écoute derrière lui (27/12/2026).
import { test, expect, connecter, attendreCalme } from './outils.js';

test('MC1 menu remplacé au clavier : plus d’écoute restée, Échap et les flèches ne sont plus captés, le focus ne saute pas à l’ancien bouton', async ({ page }) => {
  await connecter(page);
  await attendreCalme(page);
  await page.evaluate(async () => {
    const { ouvrirFenetreMenu, contenuMenu } = await import('/js/modules/devis/menu-devis.js');
    const bouton = (id) => Object.assign(document.body.appendChild(document.createElement('button')), { id, textContent: id, type: 'button' });
    for (const id of ['ancre-1', 'ancre-2']) {
      const ancre = bouton(id);
      ancre.onclick = () => ouvrirFenetreMenu(ancre, (fermer) => contenuMenu([{ libelle: `Choix ${id}` }], fermer));
    }
    bouton('temoin');
  });

  // « Entrée » sur un bouton ne produit aucun appui de souris : le premier menu n'est pas fermé par « clic extérieur ».
  await page.locator('#ancre-1').focus();
  await page.keyboard.press('Enter');
  await page.locator('#ancre-2').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.menu-pop')).toHaveCount(1);
  await expect(page.locator('#ancre-1')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#ancre-2')).toHaveAttribute('aria-expanded', 'true');

  await page.getByRole('menuitem', { name: 'Choix ancre-2' }).press('Enter');
  await expect(page.locator('.menu-pop')).toHaveCount(0);

  // Plus aucun menu ouvert : Échap et flèche arrivent intacts à la page, le focus reste où il est.
  await page.evaluate(() => {
    window.__touches = [];
    document.getElementById('temoin').addEventListener('keydown', (e) => window.__touches.push(`${e.key}:${e.defaultPrevented}`));
  });
  await page.locator('#temoin').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__touches)).toEqual(['ArrowDown:false', 'Escape:false']);
  await expect(page.locator('#temoin')).toBeFocused();
});
