// Un geste d'ajout répété trop vite (deux « Entrée » ou un double clic) ne crée qu'UNE chose. Données fictives.
import { test, expect, connecter, creerProjet, lireDocument, listerDocuments, allerAuxReglagesCrm, FIRESTORE } from './outils.js';

async function ouvrirAjoutFacture(page) {
  await creerProjet('pr1', { titre: 'Audit Lilas', phase: 'livraison' });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  await page.locator('[data-action="ouvrir-ajout-facture"]').click();
  await page.getByLabel('Libellé de la facture').fill('Acompte');
  await page.getByLabel('Montant de la facture en euros').fill('300');
}

async function uneSeuleFacture(page) {
  await expect.poll(async () => ((await lireDocument('projets_projets/pr1')).factures || []).length).toBeGreaterThan(0);
  await page.waitForTimeout(1000); // une deuxième écriture aurait le temps d'arriver
  expect((await lireDocument('projets_projets/pr1')).factures.map((f) => f.libelle)).toEqual(['Acompte']);
  await expect(page.locator('.ligne-facture')).toHaveCount(1);
  expect((await listerDocuments('crm_evenements')).filter((e) => e.type === 'facture_ajoutee')).toHaveLength(1);
}

test('D1 facture : deux « Entrée » de suite ne créent qu’une facture', async ({ page }) => {
  await ouvrirAjoutFacture(page);
  await page.getByLabel('Montant de la facture en euros').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await uneSeuleFacture(page);
});

test('D1 bis facture : réseau lent, un deuxième « Entrée » une fois la ligne déjà à l’écran ne crée pas de doublon', async ({ page }) => {
  await ouvrirAjoutFacture(page);
  // le serveur répond après 1,5 s : la facture est déjà à l'écran, le formulaire n'est pas encore refermé
  await page.route(`${FIRESTORE}/**`, async (route) => { await new Promise((ok) => setTimeout(ok, 1500)); await route.continue().catch(() => {}); });
  await page.getByLabel('Montant de la facture en euros').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ligne-facture')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  await uneSeuleFacture(page);
});

test('D2 facture : un double clic sur « Ajouter » ne crée qu’une facture', async ({ page }) => {
  await ouvrirAjoutFacture(page);
  await page.locator('[data-action="ajouter-facture"]').dblclick();
  await uneSeuleFacture(page);
});

for (const [geste, faire] of [
  ['deux « Entrée » de suite', async (page) => { await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }],
  ['un double clic sur le bouton', async (page) => { await page.getByRole('button', { name: 'Ajouter une offre' }).dblclick(); }],
]) {
  test(`D3 offre : ${geste} ne crée qu’une offre`, async ({ page }) => {
    await connecter(page);
    await allerAuxReglagesCrm(page);
    await page.getByLabel('Nom de la nouvelle offre').fill('Offre Zoulou');
    await faire(page);
    const offres = async () => ((await lireDocument('crm_parametres/offres'))?.items || []).filter((o) => o.nom === 'Offre Zoulou').map((o) => o.id);
    await expect.poll(async () => (await offres()).length).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    expect(await offres()).toEqual(['offre_zoulou']);
  });
}

test('D3 bis offre : réseau lent, un deuxième « Entrée » avant la réponse du serveur ne crée pas de doublon', async ({ page }) => {
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await page.getByLabel('Nom de la nouvelle offre').fill('Offre Zoulou');
  await page.route(`${FIRESTORE}/**`, async (route) => { await new Promise((ok) => setTimeout(ok, 1500)); await route.continue().catch(() => {}); });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(5000);
  const items = (await lireDocument('crm_parametres/offres'))?.items || [];
  expect(items.filter((o) => o.nom === 'Offre Zoulou').map((o) => o.id)).toEqual(['offre_zoulou']);
});
