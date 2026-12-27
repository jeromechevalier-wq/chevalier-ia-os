// Champ intelligent (gabarit commun) : « Créer « … » » ne part qu'une fois tant que la création précédente n'est pas finie (double Entrée, double clic).
import { test, expect, connecter, attendreCalme } from './outils.js';

async function poser(page) {
  await connecter(page); await attendreCalme(page);
  await page.evaluate(async () => {
    const { champIntelligent } = await import('/js/os/ui.js');
    window.__crees = [];
    const c = champIntelligent({
      etiquette: 'Essai lent',
      fournir: (saisie) => ({ resultats: [], creer: saisie.trim() }),
      surCreation: (texte) => new Promise((finir) => { window.__crees.push(texte); window.__finir = () => finir({ id: texte, libelle: texte }); }),
    });
    document.body.prepend(c.element);
  });
}
const crees = (page) => page.evaluate(() => window.__crees);

test('1 Entrée deux fois pendant une création lente : une seule fiche créée', async ({ page }) => {
  await poser(page);
  const champ = page.getByRole('combobox', { name: 'Essai lent' });
  await champ.fill('Durand');
  await champ.press('ArrowDown');
  await champ.press('Enter');
  await champ.press('Enter');
  expect(await crees(page)).toEqual(['Durand']);
  await page.evaluate(() => window.__finir());
  await expect(champ).toHaveValue('Durand');
});

test('2 deux clics sur « Créer » : une seule fiche ; la création finie, un autre nom peut être créé', async ({ page }) => {
  await poser(page);
  const champ = page.getByRole('combobox', { name: 'Essai lent' });
  await champ.fill('Durand');
  const ligne = page.getByRole('option', { name: /Créer « Durand »/ });
  await ligne.click();
  await ligne.click();
  expect(await crees(page)).toEqual(['Durand']);
  await page.evaluate(() => window.__finir());
  await champ.fill('Martin');
  await page.getByRole('option', { name: /Créer « Martin »/ }).click();
  expect(await crees(page)).toEqual(['Durand', 'Martin']);
});
