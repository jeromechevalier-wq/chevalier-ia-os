// La base refuse « Archiver », « Rouvrir », « Perdue » ou un glisser-déposer (projets et affaires) : un message le dit à l'écran.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, creerAffaire, creerProjet, lireDocument, attendreCalme, estTelephone, FIRESTORE, PROJET } from './outils.js';

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

async function chargerRegles(contenu) {
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: contenu }] } }) });
  if (!r.ok) throw new Error(`Règles non chargées : ${await r.text()}`);
}
// La base reste lisible mais refuse toute écriture de l'écran.
const refuserEcritures = () => chargerRegles("rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read: if request.auth != null; allow write: if false; } } }");
test.afterEach(async () => chargerRegles(await readFile(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8')));

async function ouvrir(page, hash, repere) {
  await connecter(page);
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect(page.locator(repere).first()).toBeVisible();
  await attendreCalme(page);
  await refuserEcritures();
}
const attendreMessage = (page, texte) => expect(page.locator('.toast-erreur', { hasText: texte })).toBeVisible();
const menuItem = (page, nom) => page.locator('.menu-pop').getByRole('menuitem', { name: nom, exact: true });

async function glisser(page, carte, colonne) {
  await page.evaluate(([c, k]) => {
    const dt = new DataTransfer();
    const a = document.querySelector(c);
    const b = document.querySelector(k);
    a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  }, [carte, colonne]);
}

async function kanbanProjets(page) {
  await ouvrir(page, '#/projets/projets', '.bascule-vue[data-vue="kanban"]');
  await page.locator('.bascule-vue[data-vue="kanban"]').click();
  await expect(page.locator('.carte-projet[data-projet="p1"]')).toBeVisible();
}

test('1 projet : glisser-déposer refusé, un message le dit', async ({ page }) => {
  test.skip(estTelephone(page), 'glisser-déposer : ordinateur');
  await creerProjet('p1', { titre: 'Toiture' });
  await kanbanProjets(page);
  await glisser(page, '.carte-projet[data-projet="p1"]', '.colonne[data-colonne="livraison"]');
  await attendreMessage(page, 'Changement impossible');
  expect((await lireDocument('projets_projets/p1')).phase).toBe('lancement');
});

test('2 projet : « Archiver » refusé depuis la carte, un message le dit', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture' });
  await kanbanProjets(page);
  await page.locator('.carte-projet[data-projet="p1"] .carte-menu').click();
  await menuItem(page, 'Archiver').click();
  await attendreMessage(page, 'Modification impossible');
});

test('3 projet : « Archiver » et « Phase » refusés depuis la fiche, un message le dit et la phase revient', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture' });
  await ouvrir(page, '#/projets/projets/p1', '[data-action="menu-fiche"]');
  await page.locator('[data-action="menu-fiche"]').click();
  await menuItem(page, 'Archiver').click();
  await attendreMessage(page, 'Modification impossible');
  await page.locator('[data-action="choisir-phase"]').selectOption('livraison');
  await attendreMessage(page, 'Changement impossible');
  await expect(page.locator('[data-action="choisir-phase"]')).toHaveValue('lancement');
});

test('4 projet : « Rouvrir » refusé, un message le dit et rien n’annonce « Projet rouvert »', async ({ page }) => {
  await creerProjet('p1', { titre: 'Toiture', phase: 'cloture', statut: 'termine' });
  await ouvrir(page, '#/projets/projets/p1', '[data-action="rouvrir"]');
  await page.locator('[data-action="rouvrir"]').click();
  await attendreMessage(page, 'Changement impossible');
  await expect(page.locator('.toast', { hasText: 'Projet rouvert' })).toHaveCount(0);
});

test('5 fiche affaire : « Archiver » refusé, un message le dit', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture' });
  await ouvrir(page, '#/crm/affaires/a1', '[data-action="menu-fiche"]');
  await page.locator('[data-action="menu-fiche"]').click();
  await menuItem(page, 'Archiver').click();
  await attendreMessage(page, 'Modification impossible');
});

test('6 fiche affaire : « Rouvrir » refusé, un message le dit', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture', statut: 'perdue', raisonPerdue: 'Prix' });
  await ouvrir(page, '#/crm/affaires/a1', '[data-action="rouvrir"]');
  await page.locator('[data-action="rouvrir"]').click();
  await attendreMessage(page, 'Changement impossible');
});

async function kanbanAffaires(page) {
  await ouvrir(page, '#/crm/affaires', '.bascule-vue[data-vue="kanban"]');
  await page.locator('.bascule-vue[data-vue="kanban"]').click();
  await expect(page.locator('.carte-affaire[data-affaire="a1"]')).toBeVisible();
}

test('7 affaire : glisser-déposer refusé, un message le dit', async ({ page }) => {
  test.skip(estTelephone(page), 'glisser-déposer : ordinateur');
  await creerAffaire('a1', { titre: 'Toiture' });
  await kanbanAffaires(page);
  await glisser(page, '.carte-affaire[data-affaire="a1"]', '.colonne[data-colonne="rdv_fixe"]');
  await attendreMessage(page, 'Changement impossible');
  expect((await lireDocument('crm_affaires/a1')).etape).toBe('premier_contact');
});

test('8 affaire : « Archiver » refusé depuis la carte, un message le dit', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture' });
  await kanbanAffaires(page);
  await page.locator('.carte-affaire[data-affaire="a1"] .carte-menu').click();
  await menuItem(page, 'Archiver').click();
  await attendreMessage(page, 'Modification impossible');
});

test('9 affaire : « Perdue » refusé, la fenêtre reste ouverte et le dit', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture' });
  await kanbanAffaires(page);
  await page.locator('.carte-affaire[data-affaire="a1"] .carte-menu').click();
  await menuItem(page, 'Perdue…').click();
  await page.getByRole('combobox', { name: 'Raison' }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Marquer comme perdue' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Enregistrement impossible, réessaie.');
  await expect(page.locator('.toast', { hasText: 'Affaire marquée comme perdue' })).toHaveCount(0);
});

test('10 affaire perdue : « Rouvrir » refusé depuis la liste, un message le dit', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Toiture', statut: 'perdue', raisonPerdue: 'Prix' });
  await ouvrir(page, '#/crm/affaires', '.bascule-vue[data-vue="liste"]');
  await page.locator('.bascule-vue[data-vue="liste"]').click();
  await page.locator('tr[data-id="a1"]').getByRole('button', { name: /Actions/ }).click();
  await menuItem(page, 'Rouvrir').click();
  await attendreMessage(page, 'Changement impossible');
});
