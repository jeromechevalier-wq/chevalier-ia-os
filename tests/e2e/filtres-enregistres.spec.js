// A39b (29/11/2026) : filtres enregistrés des vues table (règle 5 de « Sortes de vues », docs/consignes-ui.md).
// Un test par point, le nom commence par son numéro. Captures dans tests/e2e/captures/filtres-enregistres/ (ordinateur ET téléphone).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, allerA, allerAuxReglagesCrm, creerAffaire, creerProjet, ecrireDocument, lireDocument, attendreCalme, JEROME, cocherFiltre } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/filtres-enregistres/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });
const dialogue = (page) => page.getByRole('dialog');
const choix = (page) => page.locator('[data-action="filtres-enregistres"]');
const menu = (page) => page.locator('.menu-pop');
const items = async () => ((await lireDocument('crm_parametres/filtres'))?.items ?? []);

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

async function jeu() {
  await creerAffaire('a1', { titre: 'Toiture chaude', etape: 'rdv_fixe', priorite: 'chaud' });
  await creerAffaire('a2', { titre: 'Façade tiède', etape: 'rdv_fixe', priorite: 'tiede' });
  await creerAffaire('a3', { titre: 'Terrasse froide', etape: 'rdv_fixe', priorite: 'froid' });
}

async function cocherPriorite(page, valeur) {
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(dialogue(page).locator(`input[data-cle="priorites"][data-valeur="${valeur}"]`));
}

async function enListe(page) {
  await page.locator('.bascule-vue[data-vue="liste"]').click();
}

test('A39b-1 Affaires : la liste « Filtre : aucun ▾ » est à côté de « Trier par » et propose « Aucun filtre », les filtres, puis « Enregistrer le filtre actuel… »', async ({ page }, info) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [{ id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 }] });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(choix(page)).toContainText('Filtre : aucun');
  await expect(page.locator('.barre-choix [data-action="filtres-enregistres"] + .selecteur-tri')).toHaveCount(1);
  // le signet sans texte n'existe plus dans la ligne de recherche
  await expect(page.locator('.barre-filtres-ligne [data-action="filtres-enregistres"]')).toHaveCount(0);
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('menuitem')).toHaveText(['Aucun filtre', 'Chaudes', 'Enregistrer le filtre actuel…'], { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(menu(page).getByRole('menuitem', { name: 'Aucun filtre' })).toBeDisabled();
  await expect(menu(page).getByRole('menuitem', { name: 'Enregistrer le filtre actuel…' })).toBeDisabled();
  await expect(menu(page).getByRole('button', { name: 'Options du filtre Chaudes' })).toBeVisible();
  await capturer(page, info, '1-liste-ouverte');
  await menu(page).getByRole('menuitem', { name: 'Chaudes' }).click();
  await expect(choix(page)).toContainText('Filtre : Chaudes');
  await enListe(page);
  await expect(page.locator('.tableau-affaires tbody tr')).toHaveCount(1);
  // le filtre suit en Kanban
  await page.locator('.bascule-vue[data-vue="kanban"]').click();
  await expect(page.locator('.carte-affaire')).toHaveCount(1);
  await expect(choix(page)).toContainText('Filtre : Chaudes');
  await capturer(page, info, '1-filtre-applique');
  // « Aucun filtre » retire tout
  await choix(page).click();
  await menu(page).getByRole('menuitem', { name: 'Aucun filtre' }).click();
  await expect(page.locator('.carte-affaire')).toHaveCount(3);
  await expect(choix(page)).toContainText('Filtre : aucun');
});

test('A39b-2 enregistrer depuis la liste puis depuis la fenêtre Filtres : le filtre porte son nom et sa propriétaire', async ({ page }, info) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [] }); // cas vide : aucun filtre enregistré (pas même ceux de départ)
  await connecter(page);
  await allerA(page, 'Affaires');
  await cocherPriorite(page, 'chaud');
  await dialogue(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(choix(page)).toContainText('Filtre : non enregistré');
  await choix(page).click();
  await menu(page).getByRole('menuitem', { name: 'Enregistrer le filtre actuel…' }).click();
  await dialogue(page).getByLabel('Nom du filtre').fill('Chaudes');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await items()).find((f) => f.nom === 'Chaudes')?.proprietaire).toBe(JEROME);
  await expect(choix(page)).toContainText('Filtre : Chaudes');
  // depuis la fenêtre : « Enregistrer ce filtre » enregistre et applique
  await cocherPriorite(page, 'tiede');
  await dialogue(page).getByRole('button', { name: 'Enregistrer ce filtre' }).click();
  await dialogue(page).last().getByLabel('Nom du filtre').fill('Chaudes et tièdes');
  await capturer(page, info, '2-nom-depuis-fenetre');
  await dialogue(page).last().getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialogue(page)).toHaveCount(0);
  await expect.poll(async () => (await items()).find((f) => f.nom === 'Chaudes et tièdes')?.criteres?.priorites?.sort()).toEqual(['chaud', 'tiede']);
  await expect(choix(page)).toContainText('Filtre : Chaudes et tièdes');
  await expect(page.locator('.carte-affaire')).toHaveCount(2);
});

test('A39b-3 « ⋯ » > Modifier les critères : la fenêtre s’ouvre remplie avec « Mettre à jour ce filtre »', async ({ page }, info) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [{ id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 }] });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('button', { name: 'Options du filtre Chaudes' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await menu(page).getByRole('button', { name: 'Options du filtre Chaudes' }).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Modifier les critères', 'Renommer', 'Supprimer']);
  await menu(page).getByRole('menuitem', { name: 'Modifier les critères' }).click();
  await expect(dialogue(page).locator('input[data-cle="priorites"][data-valeur="chaud"]')).toBeChecked();
  await expect(dialogue(page).getByRole('button', { name: 'Mettre à jour ce filtre' })).toBeEnabled();
  await expect(dialogue(page).getByRole('button', { name: 'Enregistrer ce filtre' })).toHaveCount(0);
  await cocherFiltre(dialogue(page).locator('input[data-cle="priorites"][data-valeur="froid"]'));
  await capturer(page, info, '3-modifier-criteres');
  await dialogue(page).getByRole('button', { name: 'Mettre à jour ce filtre' }).click();
  await expect.poll(async () => (await items())[0]?.criteres?.priorites?.sort()).toEqual(['chaud', 'froid']);
  await expect(choix(page)).toContainText('Filtre : Chaudes');
  await expect(page.locator('.carte-affaire')).toHaveCount(2);
});

test('A39b-4 « ⋯ » > Renommer : le nouveau nom s’affiche dans la liste et se garde', async ({ page }) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [{ id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 }] });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('button', { name: 'Options du filtre Chaudes' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await menu(page).getByRole('button', { name: 'Options du filtre Chaudes' }).click();
  await menu(page).getByRole('menuitem', { name: 'Renommer' }).click();
  await dialogue(page).getByLabel('Nom du filtre').fill('Très chaudes');
  await dialogue(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await items())[0]?.nom).toBe('Très chaudes');
  await choix(page).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Aucun filtre', 'Très chaudes', 'Enregistrer le filtre actuel…']);
});

test('A39b-5 « ⋯ » > Supprimer : confirmation « Tu confirmes ? » et bouton « Supprimer le filtre »', async ({ page }, info) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [{ id: 'chaudes_1', nom: 'Chaudes', liste: 'affaires', criteres: { priorites: ['chaud'] }, ordre: 1 }] });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('button', { name: 'Options du filtre Chaudes' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await menu(page).getByRole('button', { name: 'Options du filtre Chaudes' }).click();
  await menu(page).getByRole('menuitem', { name: 'Supprimer' }).click();
  await expect(dialogue(page)).toContainText(/Tu confirmes\s\?/);
  await expect(dialogue(page).locator('.dialogue-corps')).not.toContainText('Annuler');
  await capturer(page, info, '5-confirmation');
  await dialogue(page).getByRole('button', { name: 'Supprimer le filtre' }).click();
  await expect.poll(async () => (await items()).length).toBe(0);
  await choix(page).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Aucun filtre', 'Enregistrer le filtre actuel…']);
  await expect(menu(page)).toContainText('Aucun filtre enregistré pour l’instant.');
});

test('A39b-6 fenêtre Filtres : « Enregistrer ce filtre » est grisé avec sa raison tant qu’aucun critère n’est choisi (Affaires et Projets)', async ({ page }, info) => {
  await jeu();
  await creerProjet('pr1', { titre: 'Audit Carrel', phase: 'lancement' });
  await connecter(page);
  await allerA(page, 'Affaires');
  await page.locator('[data-action="filtres"]').click();
  const bouton = dialogue(page).getByRole('button', { name: 'Enregistrer ce filtre' });
  await expect(bouton).toBeDisabled();
  await expect(bouton).toHaveAttribute('title', 'Choisis au moins un critère pour pouvoir enregistrer un filtre.');
  await expect(bouton).toHaveClass(/bouton-secondaire/);
  await expect(dialogue(page).locator('.dialogue-pied button')).toHaveText(['Tout effacer', 'Enregistrer ce filtre', 'Appliquer']);
  await capturer(page, info, '6-bouton-grise');
  await cocherFiltre(dialogue(page).locator('input[data-cle="priorites"][data-valeur="chaud"]'));
  await expect(bouton).toBeEnabled();
  await cocherFiltre(dialogue(page).locator('input[data-cle="priorites"][data-valeur="chaud"]'), false);
  await expect(bouton).toBeDisabled();
  await page.keyboard.press('Escape');
  await allerA(page, 'Projets');
  await page.locator('[data-action="filtres"]').click();
  await expect(dialogue(page).getByRole('button', { name: 'Enregistrer ce filtre' })).toBeDisabled();
  await cocherFiltre(dialogue(page).getByLabel('Lancement'));
  await expect(dialogue(page).getByRole('button', { name: 'Enregistrer ce filtre' })).toBeEnabled();
});

test('A39b-7 un filtre enregistré avant cette PR reste lisible (mêmes résultats) ; le filtre d’une autre personne n’est pas montré', async ({ page }, info) => {
  await jeu();
  await ecrireDocument('crm_parametres/filtres', { version: 2, items: [
    { id: 'ancien', nom: 'Ancien sans liste', criteres: { priorites: ['tiede'] }, ordre: 1 },
    { id: 'autre', nom: 'Filtre de Paul', liste: 'affaires', criteres: { priorites: ['froid'] }, ordre: 2, proprietaire: 'paul@exemple.fr' },
  ] });
  await connecter(page);
  await allerA(page, 'Affaires');
  await expect(async () => {
    await choix(page).click();
    await expect(menu(page).getByRole('menuitem', { name: 'Ancien sans liste' })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(menu(page).getByRole('menuitem', { name: 'Filtre de Paul' })).toHaveCount(0);
  await menu(page).getByRole('menuitem', { name: 'Ancien sans liste' }).click();
  await expect(page.locator('.carte-affaire')).toHaveCount(1);
  await expect(page.locator('.carte-affaire')).toContainText('Façade tiède');
  await expect(choix(page)).toContainText('Filtre : Ancien sans liste');
  await attendreCalme(page);
  await capturer(page, info, '7-ancien-filtre');
  // Réglages : seulement mes filtres ; le stockage n'a pas bougé (le filtre de Paul est toujours là)
  await allerAuxReglagesCrm(page);
  await expect(page.locator('.ligne-reglage[data-filtre="ancien"]')).toBeVisible();
  await expect(page.locator('.ligne-reglage[data-filtre="autre"]')).toHaveCount(0);
  expect((await items()).map((f) => f.id)).toEqual(['ancien', 'autre']);
});
