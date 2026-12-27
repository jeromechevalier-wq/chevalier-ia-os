// Réglages > Indicateurs : l'indicateur choisi et la cible tapée dans « Ajouter un indicateur calculé » restent quand un changement arrive d'ailleurs. Données fictives.
import { test, expect, connecter, ecrireDocument, listerDocuments, allerAuxReglagesCrm, JEROME } from './outils.js';

const FLYERS = { id: 'flyers', libelle: 'Flyers distribués', type: 'manuel', calcul: null, cible: 100, unite: '', couleur: '#ffe56c', ordre: 1, actif: true };
const zone = (page) => page.locator('[data-role="ajout-calcule"]');
const choix = (page) => page.getByLabel('Indicateur calculé à ajouter');
const cible = (page) => page.getByLabel('Cible du nouvel indicateur');

async function ouvrir(page) {
  await ecrireDocument('os_kpi/flyers', FLYERS);
  await connecter(page, JEROME, { attendreAccueil: false });
  await allerAuxReglagesCrm(page);
  await expect(choix(page)).toBeVisible();
}
async function changerAilleurs(page, libelle) {
  await page.evaluate(() => document.activeElement?.blur());
  await ecrireDocument('os_kpi/flyers', { ...FLYERS, libelle });
  await expect(page.locator('.ligne-objectif[data-objectif="flyers"]').getByLabel('Libellé')).toHaveValue(libelle);
}

test('OC1 l’indicateur choisi et la cible tapée restent après un changement venu d’ailleurs, et sont ceux ajoutés', async ({ page }) => {
  await ouvrir(page);
  const valeurs = await choix(page).locator('option').evaluateAll((o) => o.map((x) => x.value));
  const voulu = valeurs.at(-1);
  await choix(page).selectOption(voulu);
  await cible(page).fill('42');
  await changerAilleurs(page, 'Flyers posés');
  await expect(choix(page)).toHaveValue(voulu);
  await expect(cible(page)).toHaveValue('42');
  await zone(page).locator('[data-action="ajouter-calcule"]').click();
  await expect.poll(async () => (await listerDocuments('os_kpi')).filter((o) => o.calcul === voulu && o.cible === 42).length).toBe(1);
});

test('OC2 après un ajout, la cible repart de la valeur de départ', async ({ page }) => {
  await ouvrir(page);
  await cible(page).fill('42');
  await zone(page).locator('[data-action="ajouter-calcule"]').click();
  await expect.poll(async () => (await listerDocuments('os_kpi')).length).toBeGreaterThan(1);
  await changerAilleurs(page, 'Flyers posés');
  await expect(cible(page)).not.toHaveValue('42');
});
