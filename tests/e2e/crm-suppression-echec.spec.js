// Suppression définitive qui échoue (affaire, projet) : un message le dit. Avant, rien ne s'affichait et la personne pouvait croire la fiche supprimée. Données fictives.
import { test, expect, connecter, creerAffaire, creerProjet, lireDocument } from './outils.js';

test.beforeEach(async ({ page }, info) => {
  // La base coupée exprès fait écrire « client terminé » dans la console par les écoutes encore ouvertes : ces erreurs sont attendues ici.
  info.annotations.push({ type: 'erreurs-reseau-attendues' });
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

// La base est coupée dans la page juste avant de valider : toute lecture ou écriture qui suit échoue.
const couperLaBase = (page) => page.evaluate(async () => {
  const source = await (await fetch('/js/os/firebase.js')).text();
  const adresse = source.match(/['"]([^'"]*firebase-firestore[^'"]*)['"]/)[1];
  const { terminate } = await import(adresse);
  const { db } = await import('/js/os/firebase.js');
  await terminate(db);
});

async function supprimer(page, titre) {
  await page.locator('[data-action="menu-fiche"]').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Supprimer définitivement…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill(titre);
  await couperLaBase(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
}

test('une affaire dont la suppression échoue : « Suppression impossible »', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Audit des Lilas', etape: 'rdv_fixe' });
  await connecter(page, undefined, { route: 'crm/affaires/a1', attendreAccueil: false });
  await supprimer(page, 'Audit des Lilas');
  await expect(page.locator('.toast-erreur')).toContainText('Suppression impossible');
  expect((await lireDocument('crm_affaires/a1'))?.titre).toBe('Audit des Lilas');
});

test('un projet dont la suppression échoue : « Suppression impossible »', async ({ page }) => {
  await creerProjet('p1', { titre: 'Chantier des Lilas' });
  await connecter(page, undefined, { route: 'projets/projets/p1', attendreAccueil: false });
  await supprimer(page, 'Chantier des Lilas');
  await expect(page.locator('.toast-erreur')).toContainText('Suppression impossible');
  expect((await lireDocument('projets_projets/p1'))?.titre).toBe('Chantier des Lilas');
});
