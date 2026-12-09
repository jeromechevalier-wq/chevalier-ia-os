// Retouche : trier la liste des Factures (clic sur l'en-tête d'une colonne) ne ramène plus l'ascenseur horizontal à gauche.
// Ordinateur seulement ; une capture dans captures/achatsfactures-defilement-tri/ (non commitée). Faux réseau : noms inventés.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-defilement-tri/', import.meta.url));

async function ouvrir(page, route) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, {});
  await connecter(page, undefined, { route });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  if (!route.endsWith('dev')) await page.getByRole('button', { name: 'Liste' }).click(); // la page livrée s'ouvre en Kanban
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
  // des colonnes larges (nombreuses colonnes, texte long) : le tableau déborde de sa boîte et défile en travers
  await page.addStyleTag({ content: 'table.tableau-factures { min-width: 1900px !important; }' });
}
const boite = (page) => page.locator('.zone-tableau').first();
const defilement = (page) => boite(page).evaluate((b) => b.scrollLeft);

for (const [nom, route] of [['page des factures', 'achatsfactures'], ['page à vues', 'achatsfactures/dev']]) {
  test(`1-${nom} : trier par « Contrôles » garde le défilement horizontal`, { tag: '@smoke' }, async ({ page }) => {
    await ouvrir(page, route);
    const deborde = await boite(page).evaluate((b) => b.scrollWidth - b.clientWidth);
    expect(deborde).toBeGreaterThan(40);
    await boite(page).evaluate((b) => { b.scrollLeft = b.scrollWidth; });
    const avant = await defilement(page);
    expect(avant).toBeGreaterThan(40);
    await page.locator('table.tableau-factures [data-tri="controles"]').click();
    await expect(page.locator('table.tableau-factures th[data-colonne="controles"]')).toHaveAttribute('aria-sort', /ascending|descending/);
    await page.waitForTimeout(300); // laisse passer l'ajustement des tableaux
    expect(await defilement(page)).toBeGreaterThan(avant - 4);
    // un second clic (sens inverse) garde aussi la position
    await page.locator('table.tableau-factures [data-tri="controles"]').click();
    await page.waitForTimeout(300);
    expect(await defilement(page)).toBeGreaterThan(avant - 4);
    await page.screenshot({ path: `${DOSSIER}1-tri-controles-${route.endsWith('dev') ? 'vues' : 'page'}.png`, animations: 'disabled' });
  });
}
