// Réglages > Affaires et projets : ce qu'on tape pendant qu'un enregistrement est en cours n'est ni effacé ni compté comme enregistré. L'écriture est retenue sur le réseau, puis lâchée. Données fictives.
import { test, expect, connecter, allerAuxReglagesCrm, attendreCalme, lireDocument } from './outils.js';

/** Retient les écritures Firestore jusqu'à l'appel de la fonction rendue. */
async function retenirEcritures(page) {
  let lacher;
  const verrou = new Promise((ok) => { lacher = ok; });
  await page.route(/google\.firestore\.v1\.Firestore\/Write\//, async (route) => { await verrou; await route.continue(); });
  return lacher;
}

async function ouvrir(page) {
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await attendreCalme(page);
}

test('1 étapes : un nom retapé pendant l’enregistrement reste à enregistrer', async ({ page }) => {
  await ouvrir(page);
  const noms = page.locator('#reglages-etapes .emplacement input[type=text][aria-label^="Nom de"]');
  const enregistrer = page.locator('[data-action="enregistrer-etape"]');
  const reussite = page.locator('.toast', { hasText: 'Étapes enregistrées' });

  const lacher = await retenirEcritures(page);
  await noms.nth(0).fill('Premier appel');
  await enregistrer.click();
  await expect(enregistrer).toBeDisabled();
  await noms.nth(1).fill('Visite prévue'); // tapé pendant que la réponse se fait attendre
  lacher();

  await expect(reussite).toBeVisible();
  await expect(noms.nth(1)).toHaveValue('Visite prévue');
  await expect(enregistrer).toBeEnabled();
  await enregistrer.click();
  await expect.poll(async () => (await lireDocument('crm_parametres/etapes'))?.items?.[1]?.libelle).toBe('Visite prévue');
});

test('2 ajout dans une liste : la valeur suivante tapée pendant l’enregistrement reste dans la case', async ({ page }) => {
  await ouvrir(page);
  const champ = page.locator('#reglages-secteurs .ligne-ajout input');

  const lacher = await retenirEcritures(page);
  await champ.fill('Secteur Alpha');
  await champ.press('Enter');
  await expect.poll(() => page.locator('#reglages-secteurs .ligne-reglage input').evaluateAll((els) => els.map((e) => e.value))).toContain('Secteur Alpha');
  await champ.fill('Secteur Bravo');
  lacher();

  await expect.poll(async () => (await lireDocument('crm_parametres/listes'))?.secteurs ?? []).toContain('Secteur Alpha');
  await attendreCalme(page);
  await expect(champ).toHaveValue('Secteur Bravo');
  await champ.press('Enter');
  await expect.poll(async () => (await lireDocument('crm_parametres/listes'))?.secteurs ?? []).toContain('Secteur Bravo');
  await expect(champ).toHaveValue('');
});
