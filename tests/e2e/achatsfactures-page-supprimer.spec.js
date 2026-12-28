// Spec « Menus « … », Supprimer et Exporter » du 29/12/2026, lot A, critères 9 et 10 : « Supprimer » tout en bas de la page d'une facture, « Marquer comme test » en haut (Mode test).
// Faux réseau (données inventées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { poserFauxReseau, FICHE, appelsPorte } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiches-suppression/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', fullPage: true });
const modeTest = (page, allume) => page.evaluate(async (v) => { (await import('/js/os/mode-test.js')).definirModeTest(v); }, allume);

async function ouvrirPremiere(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.locator('[data-action="menu-facture"]').first()).toBeVisible();
  const id = await page.locator('tr[data-facture]').first().getAttribute('data-facture');
  await page.goto(`/?emulateurs=1#/achatsfactures/examiner/${id}`);
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  return id;
}

test('SB-9 « Supprimer » tout en bas : confirmation, retour à la liste avec « Annuler » qui la remet', async ({ page }) => {
  await ouvrirPremiere(page, { supprimes: [] });
  const bouton = page.locator('.page-examiner [data-action="supprimer-facture"]');
  await expect(bouton).toHaveText('Supprimer');
  await capturer(page, 'facture');
  await bouton.click();
  await expect(page.getByRole('dialog', { name: 'Supprimer la facture ?' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste/);
  await expect(page.locator('.toast').last()).toContainText('Facture supprimée');
  await page.locator('[data-action="toast-action"]').last().click();
  await expect.poll(async () => (await appelsPorte(page)).map((a) => a.nom).filter((n) => /supprimer|remettre/.test(n))).toEqual(['supprimer_facture', 'remettre_facture']);
});

test('SB-9 base sans les pièces supprimées : pas de bouton', async ({ page }) => {
  await ouvrirPremiere(page, {});
  await expect(page.locator('[data-action="supprimer-facture"]')).toHaveCount(0);
});

const allerA = (page, route) => page.evaluate((r) => { location.hash = r; }, route);

test('SB-10 « Marquer comme test » seulement en Mode test ; confirmation d’une facture acceptée ; grisé avec sa raison pour un fournisseur de test', async ({ page }) => {
  await ouvrirPremiere(page, { testsFactures: [] });
  await expect(page.locator('[data-action="marquer-test"]')).toHaveCount(0);
  const acceptee = await page.evaluate(() => window.__faux.factures.find((f) => f.statut === 'acceptee').id);
  await allerA(page, `#/achatsfactures/examiner/${acceptee}`);
  await modeTest(page, true); // l'écran suit tout de suite
  const bouton = page.locator('[data-action="marquer-test"]');
  await expect(bouton).toHaveText('Marquer comme test');
  await capturer(page, 'facture-mode-test');
  await bouton.click();
  await expect(page.getByRole('dialog')).toContainText('ne comptera plus dans les chiffres');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await page.evaluate((i) => { window.__faux.tests = [{ facture_id: i, marquee: false, par_fournisseur: true }]; }, acceptee);
  await allerA(page, '#/achatsfactures/liste');
  await expect(page.locator('[data-action="menu-facture"]').first()).toBeVisible();
  await allerA(page, `#/achatsfactures/examiner/${acceptee}`);
  await expect(bouton).toBeDisabled();
  await expect(page.locator('[data-role="raison-test"]')).toContainText('fournisseur de test');
  await capturer(page, 'facture-fournisseur-test');
});
