// Fenêtre « Ajouter une affaire » : le titre proposé suit ce qui est choisi à l'écran, pas ce qui était prérempli à l'ouverture.
import { test, expect, attendreCalme, connecter, creerPersonne, creerOrganisation } from './outils.js';

test('une personne et une organisation retirées de la fenêtre ne restent pas dans le titre proposé', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'Boulangerie Test' });
  await creerPersonne('p1', { nom: 'Alice Test', organisationId: 'o1' });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/crm/personnes/p1'; });
  await attendreCalme(page);
  await page.evaluate(async () => { (await import('/js/modules/crm/affaires.js')).ouvrirCreationAffaire({ personneId: 'p1' }); });
  const fenetre = page.getByRole('dialog');
  const titre = fenetre.getByLabel('Titre', { exact: true });
  await expect(titre).toHaveAttribute('placeholder', /Boulangerie Test/);
  await fenetre.getByRole('button', { name: 'Effacer' }).nth(1).click(); // croix de l'organisation
  await expect(titre).not.toHaveAttribute('placeholder', /Boulangerie Test/);
  await fenetre.getByRole('button', { name: 'Effacer' }).first().click(); // croix de la personne
  await expect(titre).toHaveAttribute('placeholder', 'Titre');
});
