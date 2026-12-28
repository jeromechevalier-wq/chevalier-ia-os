// Onglet « Documents » : le nom ou la note d'un lien en cours de modification reste quand la fiche est refaite (donnée arrivée d'ailleurs). Données fictives.
import { test, expect, attendreCalme, ouvrirDocumentsSiPresent, connecter, creerProjet, lireDocument, ecrireDocument } from './outils.js';

const DOCS = [{ libelle: 'Contrat', url: 'https://exemple.fr/contrat' }, { libelle: 'Plan', url: 'https://exemple.fr/plan' }];
const AJOUT = { libelle: 'Ajout', url: 'https://exemple.fr/ajout' };
const ligne = (page, url) => page.locator(`.ligne-lien[data-lien="${url}"]`);

async function ouvrir(page) {
  await creerProjet('pr1', { titre: 'Refonte site', documents: DOCS });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/projets/projets/pr1'; });
  await attendreCalme(page);
  await ouvrirDocumentsSiPresent(page);
  await expect(ligne(page, DOCS[0].url)).toBeVisible();
}
/** Quelqu'un d'autre ajoute un lien pendant qu'on ne tape plus dans un champ : la fiche est refaite. */
async function changerAilleurs(page, documents = DOCS) {
  await page.evaluate(() => document.activeElement?.blur());
  await creerProjet('pr1', { titre: 'Refonte site', documents: [...documents, AJOUT] });
  await ouvrirDocumentsSiPresent(page);
  await expect(ligne(page, AJOUT.url)).toBeVisible();
}

test('LS1 le nom et la note en cours de modification restent quand la fiche est refaite, et « Enregistrer » les écrit', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Modifier Contrat' }).click();
  await page.getByLabel('Note de Contrat').fill('Signé le 3');
  await page.getByLabel('Nom de Contrat').fill('Contrat signé');
  await changerAilleurs(page);
  await expect(page.getByLabel('Nom de Contrat')).toHaveValue('Contrat signé');
  await expect(page.getByLabel('Note de Contrat')).toHaveValue('Signé le 3');
  await ligne(page, DOCS[0].url).locator('[data-action="enregistrer-lien"]').click();
  await expect.poll(async () => (await lireDocument('projets_projets/pr1')).documents[0]).toEqual({ libelle: 'Contrat signé', url: DOCS[0].url, note: 'Signé le 3' });
  await expect(ligne(page, DOCS[0].url).locator('a')).toHaveText('Contrat signé');
  await expect(page.getByLabel('Nom de Contrat signé')).toHaveCount(0);
});

test('LS2 un champ pas touché suit ce qui a été changé ailleurs, et « Enregistrer » ne le remet pas à l’ancienne valeur', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Modifier Contrat' }).click();
  await page.getByLabel('Note de Contrat').fill('À relire');
  await changerAilleurs(page, [{ ...DOCS[0], libelle: 'Contrat v2' }, DOCS[1]]);
  await expect(page.getByLabel('Nom de Contrat v2')).toHaveValue('Contrat v2');
  await expect(page.getByLabel('Note de Contrat v2')).toHaveValue('À relire');
  await ligne(page, DOCS[0].url).locator('[data-action="enregistrer-lien"]').click();
  await expect.poll(async () => (await lireDocument('projets_projets/pr1')).documents[0]).toEqual({ libelle: 'Contrat v2', url: DOCS[0].url, note: 'À relire' });
});

test('LS3 après « Annuler », la fiche refaite ne rouvre pas la modification', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Modifier Contrat' }).click();
  await page.getByLabel('Note de Contrat').fill('Brouillon');
  await ligne(page, DOCS[0].url).locator('[data-action="annuler-modification-lien"]').click();
  await changerAilleurs(page);
  await expect(ligne(page, DOCS[0].url).locator('a')).toHaveText('Contrat');
  await expect(page.locator('.ligne-lien-edition')).toHaveCount(0);
});
