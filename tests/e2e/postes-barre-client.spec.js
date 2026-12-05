// P5.13 : la barre des onglets de travail chez un client de la plateforme (js/os/espace-modules.js, même coque) : elle est là, ouvre et retrouve par le menu, ferme,
// et le préfixe « espace/<client> » reste dans chaque adresse. Fichier à part : les règles de la plateforme sont chargées le temps du fichier (comme menu-coque-client.spec.js),
// ce qui ferait échouer les tests « chez Jérôme » de postes-barre.spec.js. Données inventées (exemple.test). Capture dans tests/e2e/captures/postes-barre/.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, ecrireDocument, PROJET, FIRESTORE, URL_APP, connecterCompte } from './outils.js';

const ALICE = 'alice@exemple.test';
const DOSSIER = fileURLToPath(new URL('./captures/postes-barre/', import.meta.url));

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}
test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
test.afterAll(() => chargerRegles('firestore.rules'));

test.beforeEach(async () => {
  await ecrireDocument('marques/seul', { actif: true, nom: 'Cabinet Seul', couleur: '#336699', accueil: 'Bienvenue.' });
  await ecrireDocument(`clients/seul/membres/${ALICE}`, { role: 'editeur' });
  await ecrireDocument('clients/seul', { modules: { affaires: true, projets: false }, equipe: [{ email: ALICE, role: 'editeur' }] });
});

const BARRE = '[data-role="barre-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);

test('P5.13 chez un client : la barre est là, ouvre et retrouve par le menu, ferme, et garde le préfixe espace/<client> dans chaque adresse', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('about:blank');
  await page.goto(`${URL_APP}#/espace/seul`);
  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, ALICE);
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator(BARRE)).toBeVisible();
  await expect(actif(page)).toHaveText('Accueil');
  await expect(page.locator(`${BARRE} [data-role="fermer-poste"]`)).toHaveCount(0);
  const clic = async (chemin) => {
    const l = page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
    const href = await l.getAttribute('href');
    await l.click();
    await expect(actif(page)).toHaveAttribute('href', href);
  };
  await clic('crm/personnes');
  await clic('crm/affaires');
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Affaires']);
  await clic('crm/personnes'); // retrouve, sans doublon
  expect(await noms(page)).toEqual(['Accueil', 'Personnes', 'Affaires']);
  for (const href of await onglets(page).evaluateAll((els) => els.map((e) => e.getAttribute('href')))) expect(href).toMatch(/^#\/espace\/seul\//);
  expect(await page.evaluate(() => location.hash)).toBe('#/espace/seul/crm/personnes');
  // fermer l'actif : le voisin de gauche, avec son préfixe
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet Personnes"]`).click();
  await expect(actif(page)).toHaveText('Accueil');
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/espace\/seul\/crm\/accueil$/);
  expect(await noms(page)).toEqual(['Accueil', 'Affaires']);
  await page.screenshot({ path: `${DOSSIER}P5.13-chez-un-client.png`, animations: 'disabled' });
});
