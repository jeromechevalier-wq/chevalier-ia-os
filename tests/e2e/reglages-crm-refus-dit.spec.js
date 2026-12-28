// Réglages > Affaires et projets : un enregistrement refusé par la base le dit (modèles d'affaires, prénom et image des célébrations). Données fictives.
import { test, expect, connecter, allerAuxReglagesCrm, attendreCalme, ecrireDocument } from './outils.js';

const MODELES = { items: [{ id: 'a', nom: 'Modèle A', actif: true, activites: [] }, { id: 'b', nom: 'Modèle B', actif: true, activites: [] }] };
const ligne = (page, id) => page.locator(`[data-modele-affaire="${id}"]`);

async function ouvrirPuisRefuser(page) {
  await ecrireDocument('crm_parametres/reglages', { celebrations: true });
  await ecrireDocument('crm_parametres/modeles_affaire', MODELES);
  await connecter(page);
  await allerAuxReglagesCrm(page);
  await attendreCalme(page);
  await expect(ligne(page, 'b')).toBeVisible();
  await ecrireDocument('reglages_maison/maison', { comptes_autorises: [] }); // à partir d'ici, la base refuse les écritures
}

const GESTES = {
  'prénom des célébrations': async (page) => { const c = page.getByLabel('Prénom dans les célébrations'); await c.fill('Alex'); await c.press('Tab'); },
  'image des célébrations': async (page) => { const c = page.getByLabel('Image des célébrations'); await c.fill('https://exemple.test/a.png'); await c.press('Tab'); },
  'modèle descendu': (page) => ligne(page, 'a').getByRole('button', { name: 'Descendre' }).click(),
  'modèle désactivé': (page) => ligne(page, 'a').getByRole('button', { name: 'Désactiver' }).click(),
  'modèle modifié': async (page) => {
    await ligne(page, 'a').locator('[data-action="modifier-modele-affaire"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  },
  'modèle ajouté': async (page) => {
    await page.locator('[data-action="nouveau-modele-affaire"]').click();
    await page.getByRole('dialog').getByLabel('Nom du modèle').fill('Modèle C');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  },
};

for (const [nom, geste] of Object.entries(GESTES)) {
  test(`refus dit : ${nom}`, async ({ page }) => {
    await ouvrirPuisRefuser(page);
    await geste(page);
    await expect(page.locator('#toasts')).toContainText('Enregistrement impossible');
  });
}
