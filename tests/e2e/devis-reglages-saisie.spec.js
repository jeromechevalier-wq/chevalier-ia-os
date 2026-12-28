// Réglages > Devis : ce qu'on tape pendant qu'un enregistrement est en cours reste à l'écran. L'écriture est retenue sur le réseau, puis lâchée. Données fictives.
import { test, expect, allerA, connecter, ouvrirSectionReglages, attendreCalme, lireDocument } from './outils.js';

/** Retient les écritures Firestore jusqu'à l'appel de la fonction rendue. */
async function retenirEcritures(page) {
  let lacher;
  const verrou = new Promise((ok) => { lacher = ok; });
  await page.route(/google\.firestore\.v1\.Firestore\/Write\//, async (route) => { await verrou; await route.continue(); });
  return lacher;
}

test('1 ce qu’on tape pendant l’enregistrement n’est pas effacé par la réponse, et s’enregistre ensuite', async ({ page }) => {
  await connecter(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Devis');
  await attendreCalme(page);
  const delai = page.locator('#devis-delaiRelanceJours');
  const nom = page.locator('[id="devis-entreprise.nom"]');
  const enregistrer = page.locator('[data-action="enregistrer-reglages-devis"]');
  const reussite = page.locator('.toast', { hasText: 'Réglages des devis enregistrés' });

  const lacher = await retenirEcritures(page);
  await delai.fill('15');
  await enregistrer.click();
  await expect(enregistrer).toBeDisabled();
  await nom.fill('Atelier Exemple'); // tapé pendant que la réponse se fait attendre
  lacher();

  await expect(reussite).toBeVisible();
  await expect(nom).toHaveValue('Atelier Exemple');
  await expect(nom).toBeFocused();
  await expect(delai).toHaveValue('15');
  await expect(enregistrer).toBeEnabled();
  await enregistrer.click();
  await expect(enregistrer).toBeDisabled();
  await expect.poll(async () => (await lireDocument('devis_parametres/reglages'))?.entreprise?.nom).toBe('Atelier Exemple');
});
