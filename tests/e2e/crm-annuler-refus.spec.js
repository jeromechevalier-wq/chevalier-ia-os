// Deux défauts des fiches : une opposition à la prospection refusée sans message, et « Annuler » (dossier de travail) qui écrase un dossier lié entre-temps. Données fictives.
import { test, expect, attendreCalme, connecter, creerPersonne, creerAffaire, creerProjet, lireDocument, ecrireDocument, ouvrirDocuments } from './outils.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

// La base est coupée dans la page : toute écriture qui suit échoue.
const couperLaBase = (page) => page.evaluate(async () => {
  const source = await (await fetch('/js/os/firebase.js')).text();
  const adresse = source.match(/['"]([^'"]*firebase-firestore[^'"]*)['"]/)[1];
  const { terminate } = await import(adresse);
  const { db } = await import('/js/os/firebase.js');
  await terminate(db);
});

test('1 opposition à la prospection refusée : un message le dit et la case revient à ce qui est enregistré', async ({ page }, info) => {
  info.annotations.push({ type: 'erreurs-reseau-attendues' });
  await creerPersonne('p1', { nom: 'Alice Test' });
  await connecter(page, undefined, { route: 'crm/personnes/p1', attendreAccueil: false });
  const boite = page.locator('[data-role="opposition"]');
  await expect(boite).toBeVisible();
  await attendreCalme(page);
  await couperLaBase(page);
  await boite.click();
  await expect(page.locator('.toast-erreur')).toContainText('Opposition non enregistrée');
  await expect(boite).not.toBeChecked();
  expect((await lireDocument('crm_personnes/p1')).oppositionProspection).toBe(false);
});

const ANCIEN = 'https://drive.google.com/drive/folders/ancienDossier123456';
const NOUVEAU = 'https://drive.google.com/drive/folders/nouveauDossier654321';
for (const f of [
  { nom: 'l’affaire', creer: creerAffaire, id: 'a1', chemin: 'crm_affaires/a1', route: 'crm/affaires/a1', champs: { titre: 'Audit des Lilas', etape: 'rdv_fixe' } },
  { nom: 'le projet', creer: creerProjet, id: 'pr1', chemin: 'projets_projets/pr1', route: 'projets/projets/pr1', champs: { titre: 'Chantier des Lilas' } },
]) {
  test(`2 dossier de travail, ${f.nom} : « Annuler » ne remplace pas un dossier lié entre-temps`, async ({ page }) => {
    await f.creer(f.id, { ...f.champs, urlDossier: ANCIEN });
    await connecter(page, undefined, { route: f.route, attendreAccueil: false });
    await ouvrirDocuments(page);
    await page.locator('[data-action="retirer-dossier"]').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();
    await expect.poll(async () => (await lireDocument(f.chemin)).urlDossier).toBe('');
    await ecrireDocument(f.chemin, { ...(await lireDocument(f.chemin)), urlDossier: NOUVEAU });
    await attendreCalme(page);
    await page.locator('.toast', { hasText: 'Dossier de travail retiré' }).getByRole('button', { name: 'Annuler' }).click();
    await expect(page.locator('.toast-erreur')).toContainText('Impossible d’annuler');
    expect((await lireDocument(f.chemin)).urlDossier).toBe(NOUVEAU);
  });
}
