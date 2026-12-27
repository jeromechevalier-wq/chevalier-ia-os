// Création lente d'un modèle de projet : la personne partie sur une autre page avant la réponse y reste, un message dit le succès.
import { test, expect, connecter, attendreCalme } from './outils.js';

test('modèle de projet : parti pendant la création, on n’est pas ramené sur sa fiche', async ({ page }) => {
  await connecter(page, undefined, { route: 'projets/modeles' });
  await expect(page.locator('[data-action="nouveau-modele"]')).toBeVisible();
  await attendreCalme(page);
  let relacher;
  const retenue = new Promise((ok) => { relacher = ok; });
  let retenues = 0;
  await page.route(/Firestore\/Write/, async (route) => {
    if (decodeURIComponent(route.request().postData() || '').includes('projets_modeles/')) { retenues += 1; await retenue; }
    await route.continue();
  });
  await page.locator('[data-action="nouveau-modele"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('textbox').fill('Modèle lent');
  await fenetre.getByRole('textbox').press('Enter');
  await expect.poll(() => retenues).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/crm/organisations'; });
  await expect(page).toHaveURL(/#\/crm\/organisations$/);
  relacher();
  const toast = page.locator('.toast').filter({ hasText: 'Modèle créé' });
  await expect(toast).toBeVisible();
  await expect(page).toHaveURL(/#\/crm\/organisations$/);
  await expect(toast.getByRole('link', { name: 'Ouvrir le modèle' })).toHaveAttribute('href', /#\/projets\/modeles\/[^/]+$/);
});
