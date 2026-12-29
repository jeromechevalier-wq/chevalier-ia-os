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
const poubelles = (page) => page.locator('[data-action="supprimer-facture"]');

test('SUP-ecran-1 « Supprimer » avec une raison : la ligne part, « Supprimés » apparaît, « Remettre » la rend', async ({ page }, info) => {
  await ouvrir(page, { supprimes: [] });
  await expect(page.locator('[data-action="voir-supprimes"]')).toBeHidden();
  await expect(poubelles(page).first()).toBeVisible(); // toujours visible, sans survol
  await expect(poubelles(page).first()).toHaveAttribute('aria-label', /^Supprimer « .+ n° .+ du \d{2}\/\d{2}\/\d{4} »$/);
  await expect(poubelles(page).first()).toHaveAttribute('title', 'Supprimer');
  await expect(page.locator('[data-action="menu-facture"]')).toHaveCount(0);
  const avant = await poubelles(page).count();
  await poubelles(page).first().click();
  await expect(page.getByRole('dialog', { name: 'Supprimer la facture ?' })).toBeVisible();
  await page.locator('[data-champ="raison-suppression"]').fill('Essai');
  await page.screenshot({ path: `${DOSSIER}supprimer-confirmation-${info.project.name}.png`, animations: 'disabled' });
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(poubelles(page)).toHaveCount(avant - 1);
  await page.locator('[data-action="voir-supprimes"]').click();
  await expect(page.locator('[data-role="piece-supprimee"]')).toHaveCount(1);
  await expect(page.locator('[data-role="piece-supprimee"]')).toContainText('Essai');
  await page.screenshot({ path: `${DOSSIER}supprimer-liste-${info.project.name}.png`, animations: 'disabled' });
  await page.locator('[data-action="remettre"]').click();
  await expect(page.locator('[data-role="piece-supprimee"]')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).last().click();
  await expect(poubelles(page)).toHaveCount(avant);
  const noms = (await appelsPorte(page)).map((a) => a.nom).filter((n) => /supprimer|remettre/.test(n));
  expect(noms).toEqual(['supprimer_facture', 'remettre_facture']);
});

test('SUP-ecran-2 base sans 206 : ni poubelle ni « Supprimés »', async ({ page }) => {
  await ouvrir(page, {});
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  await expect(poubelles(page)).toHaveCount(0);
  await expect(page.locator('[data-action="voir-supprimes"]')).toBeHidden();
});

test('SUP-ecran-3 compte lecteur : aucune poubelle', async ({ page }) => {
  await ouvrir(page, { supprimes: [] });
  await expect(poubelles(page).first()).toBeVisible();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await page.getByLabel('Rechercher une facture').fill('a'); // la liste se redessine avec le rôle
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  await expect(poubelles(page)).toHaveCount(0);
});
