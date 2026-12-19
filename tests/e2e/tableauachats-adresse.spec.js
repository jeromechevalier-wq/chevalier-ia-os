// AM3b (19/12/2026) : l'état de la liste « Prix et hausses » (tri, filtres, recherche) vit dans l'adresse du navigateur, comme pour les Factures. Ordinateur seulement, courts, une capture par test
// dans captures/tableauachats-adresse/ (non commitées). Faux réseau : _faux-reseau-hausses-vues.js (jeu inventé, aucune vraie donnée, aucun prénom).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats-adresse/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const hash = (page) => page.evaluate(() => location.hash);
const historique = (page) => page.evaluate(() => history.length);
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const liste = (page) => page.locator('.ta-liste-prix');
const recherche = (page) => page.locator('[data-role="recherche"]');
const lignes = (page) => page.locator('tr[data-groupe]');
const cles = (page) => lignes(page).evaluateAll((els) => els.map((e) => e.dataset.groupe));
const triee = (page) => page.locator('thead th[aria-sort="ascending"], thead th[aria-sort="descending"]');

async function ouvrir(page, route) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, {});
  await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page, undefined, { route });
  await expect(lignes(page).first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('AM3b-1 une adresse avec tri, filtre et recherche : l’écran les montre ; l’adresse est réécrite à l’identique (tri et sens écrits), sans entrée d’historique', async ({ page }) => {
  await ouvrir(page, 'tableauachats/tableau/hausses/tous?q=rond&tri=nom&sens=asc&hausses=oui');
  await expect(recherche(page)).toHaveValue('rond');
  await expect(triee(page)).toContainText('Article interne');
  await expect(triee(page)).toHaveAttribute('aria-sort', 'ascending');
  await expect(prix(page).locator('button.filtre-rapide[data-filtre="hausses"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=nom&sens=asc&hausses=oui&q=rond');
  await capture(page, '1-adresse-lue');
});

test('AM3b-2 gestes : trier, filtrer, chercher écrivent l’adresse ; la vue change le chemin et efface le reste ; history.length ne bouge jamais', async ({ page }) => {
  await ouvrir(page, 'tableauachats/tableau/hausses/tous');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous'); // état standard : adresse nue
  const avant = await historique(page);
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click();
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=desc');
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click(); // même colonne : le sens s'inverse
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=asc');
  await prix(page).locator('[data-filtre="hausses"]').click();
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=asc&hausses=oui');
  await recherche(page).fill('rond');
  await recherche(page).press('Enter'); // Entrée : écriture immédiate
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=asc&hausses=oui&q=rond');
  await prix(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByRole('menuitem', { name: /^À négocier/ }).click(); // une autre vue : filtres et recherche retirés, tri gardé
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/a-negocier?tri=ecart_pct&sens=asc');
  expect(await historique(page)).toBe(avant);
  await capture(page, '2-gestes');
});

test('AM3b-3 Retour : liste triée et filtrée, puis une autre page, puis Retour du navigateur : même liste, adresse comprise', async ({ page }) => {
  await ouvrir(page, 'tableauachats/tableau/hausses/tous?tri=prix_min&sens=asc&q=rond');
  const adresse = await hash(page);
  const lues = await cles(page);
  await page.evaluate(() => { location.hash = '#/crm/affaires'; });
  await expect(prix(page)).toHaveCount(0);
  await page.goBack();
  await expect(lignes(page).first()).toBeVisible();
  expect(await hash(page)).toBe(adresse);
  await expect(recherche(page)).toHaveValue('rond');
  await expect(triee(page)).toContainText('Moins cher');
  expect(await cles(page)).toEqual(lues);
  await capture(page, '3-retour');
});

test('AM3b-4 valeurs inconnues ignorées sans erreur : liste normale, adresse nettoyée ; un alias de vue garde la requête', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, 'tableauachats/tableau/hausses/tous?tri=zzz&sens=haut&poids=Z&etat=rien&inconnu=1');
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/tous');
  await expect(recherche(page)).toHaveValue('');
  await expect(prix(page).locator('[data-role="alerte"], [role="alert"]')).toHaveCount(0);
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/a-traiter?tri=nom');
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses?tri=nom&sens=asc');
  expect(erreurs).toEqual([]);
});

test('AM3b-5 le menu « Prix en hausse » (liste des articles) porte lui aussi l’état dans son adresse', async ({ page }) => {
  await ouvrir(page, 'tableauachats/prix-en-hausse/tous?tri=nom&sens=desc&q=rond');
  await expect(liste(page)).toBeVisible();
  await expect(recherche(page)).toHaveValue('rond');
  await expect.poll(() => hash(page)).toBe('#/tableauachats/prix-en-hausse/tous?tri=nom&sens=desc&q=rond');
  await liste(page).locator('thead th button', { hasText: 'Dépense' }).click();
  await expect.poll(() => hash(page)).toBe('#/tableauachats/prix-en-hausse/tous?tri=depense&sens=desc&q=rond');
  await capture(page, '5-menu-prix-en-hausse');
});
