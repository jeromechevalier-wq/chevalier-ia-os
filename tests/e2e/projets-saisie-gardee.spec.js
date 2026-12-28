// Projets : un refus de la base se voit (« Terminer » depuis la carte ou la fiche, choix de la personne) et ce qui est tapé dans la fiche survit à un autre geste.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, creerPersonne, creerProjet, creerTacheProjet, lireDocument, attendreCalme, FIRESTORE, PROJET } from './outils.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

async function chargerRegles(contenu) {
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: contenu }] } }) });
  if (!r.ok) throw new Error(`Règles non chargées : ${await r.text()}`);
}
const refuserEcritures = () => chargerRegles("rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read: if request.auth != null; allow write: if false; } } }");
test.afterEach(async () => chargerRegles(await readFile(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8')));

async function ouvrir(page, hash, repere) {
  await connecter(page);
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect(page.locator(repere).first()).toBeVisible();
  await attendreCalme(page);
}
const attendreMessage = (page, texte) => expect(page.locator('.toast-erreur', { hasText: texte })).toBeVisible();

test('1 « Terminer » refusé depuis la carte : un message le dit', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture' });
  await ouvrir(page, '#/projets/projets', '.bascule-vue[data-vue="kanban"]');
  await page.locator('.bascule-vue[data-vue="kanban"]').click();
  await expect(page.locator('.carte-projet[data-projet="p1"]')).toBeVisible();
  await attendreCalme(page);
  await refuserEcritures();
  await page.locator('.carte-projet[data-projet="p1"] .carte-menu').click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Terminer', exact: true }).click();
  await attendreMessage(page, 'Changement impossible');
});

test('2 « Terminer » refusé depuis la fiche : le message est en français', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture' });
  await ouvrir(page, '#/projets/projets/p1', '[data-action="terminer"]');
  await refuserEcritures();
  await page.locator('[data-action="terminer"]').click();
  await attendreMessage(page, 'Changement impossible');
});

test('3 choix de la personne refusé : un message le dit et l’ancien choix revient', async ({ page }) => {
  await creerPersonne('pers1', { nom: 'Camille Durand' });
  await creerProjet('p1', { titre: 'Toiture' });
  await ouvrir(page, '#/projets/projets/p1', '[data-section="projet-resume"]');
  await refuserEcritures();
  const champ = page.locator('[data-section="projet-resume"]').getByLabel('Personne', { exact: true });
  await champ.fill('Camille');
  await page.locator('ul.suggestions[aria-label="Suggestions : Personne"] .suggestion').first().click();
  await attendreMessage(page, 'Modification impossible');
  await expect(champ).toHaveValue('');
  expect((await lireDocument('projets_projets/p1')).personneId).toBeNull();
});

test('4 la facture et le livrable en cours de saisie restent quand on coche un autre livrable', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture' });
  await creerTacheProjet('t1', { projetId: 'p1', titre: 'Poser les tuiles' });
  await ouvrir(page, '#/projets/projets/p1', '[data-tache="t1"]');
  await page.locator('[data-action="ouvrir-ajout-facture"]').click();
  await page.getByLabel('Libellé de la facture').fill('Acompte 30 %');
  await page.getByLabel('Montant de la facture en euros').fill('1500');
  await page.getByLabel('Nouveau livrable').fill('Nettoyer le chantier');
  await page.locator('[data-tache="t1"] [data-action="faire-tache"]').click();
  await expect(page.locator('[data-tache="t1"] [data-action="defaire-tache"]')).toBeVisible();
  await attendreCalme(page);
  await expect(page.getByLabel('Libellé de la facture')).toBeVisible();
  await expect(page.getByLabel('Libellé de la facture')).toHaveValue('Acompte 30 %');
  await expect(page.getByLabel('Montant de la facture en euros')).toHaveValue('1500');
  await expect(page.getByLabel('Nouveau livrable')).toHaveValue('Nettoyer le chantier');
  await expect(page.locator('[data-action="ajouter-tache"]')).toBeEnabled();
  // Une fois ajoutée, la facture ne reste pas dans le formulaire (pas de deuxième ajout).
  await page.locator('[data-action="ajouter-facture"]').click();
  await expect(page.locator('.ligne-facture')).toHaveCount(1);
  await attendreCalme(page);
  await expect(page.locator('.ligne-ajout-facture')).toBeHidden();
  await expect(page.locator('[data-action="ouvrir-ajout-facture"]')).toBeVisible();
});
