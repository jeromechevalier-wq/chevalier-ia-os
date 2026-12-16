// Onglets PRINCIPAUX des listes (16/12/2026) chez un client de la plateforme : OP11 (module absent : aucun onglet principal ne mène à une page absente du menu de l'espace).
// Les modules d'achats ne sont pas au menu d'un espace de la plateforme de test : le cas « seulement Fournisseurs » (Factures absent) et le préfixe espace/<client> de l'adresse (OP12)
// sont verrouillés par tests/onglets-principaux-logique.test.js (même fonction pure que la coque). Fichier à part : règles de la plateforme chargées le temps du fichier. Données inventées.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, ecrireDocument, PROJET, FIRESTORE, URL_APP, connecterCompte } from './outils.js';

const EDITEUR = 'alice@exemple.test';
const PRINC = '[data-role="onglets-principaux"]';
const principaux = (page) => page.locator(`${PRINC} [role="tab"]`);

async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }),
  });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}
test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
test.afterAll(() => chargerRegles('firestore.rules'));

test.beforeEach(async ({ page }) => {
  await ecrireDocument('marques/seul', { actif: true, nom: 'Cabinet Seul', couleur: '#336699', accueil: 'Bienvenue.' });
  await ecrireDocument(`clients/seul/membres/${EDITEUR}`, { role: 'editeur' });
  await ecrireDocument('clients/seul', { modules: { affaires: true, projets: false }, equipe: [{ email: EDITEUR, role: 'editeur' }] });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('about:blank');
  await page.goto(`${URL_APP}#/espace/seul`);
  await page.waitForFunction(() => !!window.__chevalierTest);
  await connecterCompte(page, EDITEUR);
  await expect(page.locator('.coquille')).toBeVisible();
});

test('OP11 chez un client sans les modules d’achats : une adresse de liste ou de chose d’achats n’affiche AUCUN onglet principal (aucun ne mène à une page absente du menu)', async ({ page }) => {
  await expect(page.locator('.menu a.menu-entree[data-chemin^="achats"]')).toHaveCount(0);
  for (const route of ['achatsfactures/liste', 'achatsfournisseurs/liste', 'achatschantiers/liste', 'achatsarticles/liste', 'achatschantiers/chantier/c1']) {
    await page.evaluate((r) => { location.hash = `#/espace/seul/${r}`; }, route);
    await expect.poll(() => page.evaluate(() => location.hash)).toContain('#/espace/seul/');
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(principaux(page)).toHaveCount(0);
  }
});
