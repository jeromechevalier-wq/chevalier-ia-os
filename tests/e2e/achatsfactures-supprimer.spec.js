// 206 (25/12/2026) : « Supprimer » une facture d'achat avec une trace, puis la remettre. Faux réseau (données inventées) ; base sans 206 = aucun bouton.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { poserFauxReseau, FICHE, appelsPorte } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures/', import.meta.url));
async function ouvrir(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const menu = (page) => page.locator('[data-action="menu-facture"]').first().click();
const entree = (page) => page.getByRole('menuitem', { name: 'Supprimer' });

test('SUP-ecran-1 « Supprimer » avec une raison : la ligne part, « Supprimés » apparaît, « Remettre » la rend', async ({ page }, info) => {
  await ouvrir(page, { supprimes: [] });
  await expect(page.locator('[data-action="voir-supprimes"]')).toBeHidden();
  const avant = await page.locator('[data-action="menu-facture"]').count();
  await menu(page);
  await entree(page).click();
  await expect(page.getByRole('dialog', { name: 'Supprimer la facture ?' })).toBeVisible();
  await page.locator('[data-champ="raison-suppression"]').fill('Essai');
  await page.screenshot({ path: `${DOSSIER}supprimer-confirmation-${info.project.name}.png`, animations: 'disabled' });
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.locator('[data-action="menu-facture"]')).toHaveCount(avant - 1);
  await page.locator('[data-action="voir-supprimes"]').click();
  await expect(page.locator('[data-role="piece-supprimee"]')).toHaveCount(1);
  await expect(page.locator('[data-role="piece-supprimee"]')).toContainText('Essai');
  await page.screenshot({ path: `${DOSSIER}supprimer-liste-${info.project.name}.png`, animations: 'disabled' });
  await page.locator('[data-action="remettre"]').click();
  await expect(page.locator('[data-role="piece-supprimee"]')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).last().click();
  await expect(page.locator('[data-action="menu-facture"]')).toHaveCount(avant);
  const noms = (await appelsPorte(page)).map((a) => a.nom).filter((n) => /supprimer|remettre/.test(n));
  expect(noms).toEqual(['supprimer_facture', 'remettre_facture']);
});

test('SUP-ecran-2 base sans 206 : ni « Supprimer » ni « Supprimés »', async ({ page }) => {
  await ouvrir(page, {});
  await menu(page);
  await expect(page.getByRole('menuitem', { name: 'Examiner' })).toBeVisible();
  await expect(entree(page)).toHaveCount(0);
  await expect(page.locator('[data-action="voir-supprimes"]')).toBeHidden();
});

test('SUP-ecran-3 compte lecteur : le menu « … » ne garde que « Examiner »', async ({ page }) => {
  await ouvrir(page, { supprimes: [] });
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await menu(page);
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner']);
});
