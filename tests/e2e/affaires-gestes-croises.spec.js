// Deux gestes qui se suivaient ou se croisaient : revenir à l'étape d'avant sur la fiche affaire, et supprimer un filtre enregistré
// pendant qu'un autre filtre arrive.
import { test, expect, connecter, allerA, creerAffaire, ecrireDocument, lireDocument, attendreCalme } from './outils.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

test('fiche affaire : choisir une étape puis revenir à la précédente enregistre bien le retour', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture', etape: 'rdv_fixe' });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/crm/affaires/a1'; });
  await attendreCalme(page);
  const liste = page.locator('[data-action="choisir-etape"]');
  await expect(liste).toHaveValue('rdv_fixe');
  await liste.focus(); // la liste garde le focus d'un choix à l'autre : la fiche n'est pas refaite entre les deux
  await liste.selectOption('proposition_envoyee');
  await expect.poll(async () => (await lireDocument('crm_affaires/a1')).etape).toBe('proposition_envoyee');
  await liste.selectOption('rdv_fixe');
  await expect.poll(async () => (await lireDocument('crm_affaires/a1')).etape).toBe('rdv_fixe');
  await expect(liste).toHaveValue('rdv_fixe');
  await expect(page.locator('.barre-etapes-fiche .etape.courante')).toHaveAttribute('data-etape', 'rdv_fixe');
});

test('filtres enregistrés : un filtre arrivé pendant la confirmation de suppression est gardé', async ({ page }) => {
  const filtre = (id, nom, ordre) => ({ id, nom, liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre });
  await creerAffaire('a1', { titre: 'Toiture', etape: 'rdv_fixe' });
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [filtre('chaudes_1', 'Chaudes', 1)] });
  await connecter(page);
  await allerA(page, 'Affaires');
  const choix = page.locator('[data-action="filtres-enregistres"]');
  const menu = page.locator('.menu-pop');
  await expect(async () => {
    await choix.click();
    await menu.getByRole('button', { name: 'Options du filtre Chaudes' }).click({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await menu.getByRole('menuitem', { name: 'Supprimer' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // un autre écran (ou un autre membre de l'espace) enregistre un filtre pendant que la fenêtre est ouverte
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [filtre('chaudes_1', 'Chaudes', 1), filtre('autre_2', 'Autre', 2)] });
  await page.waitForTimeout(1500);
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer le filtre' }).click();
  await expect.poll(async () => (await lireDocument('crm_parametres/filtres')).items.map((f) => f.id)).toEqual(['autre_2']);
});
