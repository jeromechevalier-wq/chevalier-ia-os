// Fiche d'un modèle de projet : ce qui est tapé dans « Ajouter un livrable type » survit quand la fiche est refaite.
import { test, expect, connecter, lireDocument, ecrireDocument, listerDocuments, attendreCalme } from './outils.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

async function ouvrirModele(page) {
  await connecter(page);
  await expect.poll(async () => (await listerDocuments('projets_modeles')).length, { timeout: 15_000 }).toBe(2);
  await page.evaluate(() => { location.hash = '#/projets/modeles/audit'; });
  await expect(page.locator('[data-tache-modele="audit-interview"]')).toBeVisible();
  await attendreCalme(page);
}
async function taper(page) {
  await page.getByLabel('Nouveau livrable type').fill('Envoyer la facture');
  await page.getByLabel('Phase du livrable type').selectOption('cloture');
  await page.getByLabel('Délai en jours (vide = sans date)').fill('5');
}
async function verifierSaisie(page) {
  await expect(page.getByLabel('Nouveau livrable type')).toHaveValue('Envoyer la facture');
  await expect(page.getByLabel('Phase du livrable type')).toHaveValue('cloture');
  await expect(page.getByLabel('Délai en jours (vide = sans date)')).toHaveValue('5');
  await expect(page.locator('[data-action="ajouter-tache-modele"]')).toBeEnabled();
}

test('1 le livrable type en cours de saisie reste quand on désactive le modèle, puis s’ajoute', async ({ page }) => {
  await ouvrirModele(page);
  await taper(page);
  await page.locator('[data-action="basculer-actif"]').click();
  await expect(page.locator('.fiche-sous .badge-pause')).toBeVisible();
  await attendreCalme(page);
  await verifierSaisie(page);
  await page.locator('[data-action="ajouter-tache-modele"]').click();
  await expect.poll(async () => (await lireDocument('projets_modeles/audit')).taches.length).toBe(4);
  expect((await lireDocument('projets_modeles/audit')).taches.find((t) => t.titre === 'Envoyer la facture')).toMatchObject({ phase: 'cloture', delaiJours: 5 });
  await expect(page.getByLabel('Nouveau livrable type')).toHaveValue('');
});

test('2 il reste quand le modèle change ailleurs pendant que le curseur n’est plus dans un champ', async ({ page }) => {
  await ouvrirModele(page);
  await taper(page);
  await page.getByLabel('Délai en jours (vide = sans date)').blur();
  await ecrireDocument('projets_modeles/audit', { ...(await lireDocument('projets_modeles/audit')), nom: 'Audit revu' });
  await expect(page.locator('.titre-editable')).toHaveValue('Audit revu');
  await attendreCalme(page);
  await verifierSaisie(page);
});
