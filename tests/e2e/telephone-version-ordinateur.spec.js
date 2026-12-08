// Pas de version téléphone (décision du 01/12/2026) : sur un téléphone, l'appli montre la version ordinateur rétrécie (index.html : viewport de 1280 px),
// avec un bandeau fermable « Prévu pour un ordinateur : zoome avec deux doigts. » (js/os/bandeau-ordinateur.js). Projet « ordinateur » ; le format téléphone
// est imposé par test.use dans le premier groupe. N'utilise pas les aides de outils.js qui se branchent sur estTelephone(page) (connecter n'en dépend pas).
//  1 téléphone (390 × 844, isMobile, tactile) : page de 1280 px, menu latéral sans tiroir, bandeau visible, la croix le ferme, il reste fermé après rechargement
//  2 ordinateur 1440 px : pas de bandeau, appli normale · 3 fenêtre d'ordinateur de 600 px (sans isMobile) : pas de bandeau, le tiroir du menu marche comme avant.
// Cas vide : sans bandeau (ordinateur ou bandeau déjà fermé), rien ne change. Cas d'erreur : stockage du navigateur illisible = le bandeau revient au prochain chargement (rien en base).
import { mkdir } from 'node:fs/promises';
import { test, expect, connecter } from './outils.js';

const CAPTURES = 'e2e/captures/telephone-version-ordinateur'; // jamais commitées
const TEXTE = 'Prévu pour un ordinateur : zoome avec deux doigts.';
const bandeau = (page) => page.locator('.bandeau-ordinateur');
async function capture(page, nom) {
  await mkdir(CAPTURES, { recursive: true });
  await page.screenshot({ path: `${CAPTURES}/${nom}.png`, animations: 'disabled' });
}

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('1 téléphone : version ordinateur rétrécie, menu sans tiroir, bandeau fermable qui reste fermé', async ({ page }) => {
    await connecter(page);
    // Le navigateur de test émule bien un petit écran tactile (condition du bandeau, jamais la largeur de la fenêtre).
    const ecran = await page.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, cote: Math.min(screen.width, screen.height), largeur: document.documentElement.clientWidth }));
    expect(ecran).toEqual({ coarse: true, cote: 390, largeur: 1280 });
    // Menu latéral de l'ordinateur, visible sans tiroir.
    await expect(page.locator('.menu')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toBeHidden();
    await expect(page.locator('.menu-repli')).toBeVisible();
    // Bandeau : texte exact, lisible (≈ 44 px), croix d'au moins 150 px nommée « Fermer », qui ne recouvre ni le menu ni la page.
    await expect(bandeau(page)).toBeVisible();
    await expect(bandeau(page)).toContainText(TEXTE);
    const taille = await page.locator('.bandeau-ordinateur-texte').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(taille).toBeGreaterThanOrEqual(40);
    const croix = page.getByRole('button', { name: 'Fermer' });
    const boite = await croix.boundingBox();
    expect(Math.min(boite.width, boite.height)).toBeGreaterThanOrEqual(150);
    const basBandeau = (await bandeau(page).boundingBox()).y + (await bandeau(page).boundingBox()).height;
    expect((await page.locator('.menu').boundingBox()).y).toBeGreaterThanOrEqual(basBandeau - 1);
    expect((await page.locator('.zone').boundingBox()).y).toBeGreaterThanOrEqual(basBandeau - 1);
    await capture(page, '1-telephone-bandeau');
    // Au défilement, le conteneur collant des onglets (vide sur l'accueil ; la recherche, elle, part avec la page : A13) s'arrête sous le bandeau (jamais dessous). L'accueil vide tient dans la page rétrécie (≈ 2 770 px de haut) :
    // une cale ajoutée par le test (pas par l'appli) le rend assez long pour défiler.
    await page.evaluate(() => { const cale = document.createElement('div'); cale.id = 'cale-test'; cale.style.height = '4000px'; document.querySelector('.contenu').append(cale); window.scrollTo(0, 1500); });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const barre = await page.locator('.barres-collantes').evaluate((e) => e.getBoundingClientRect());
    expect(barre.y).toBeGreaterThanOrEqual(basBandeau - 1);
    await capture(page, '1-telephone-bandeau-defilement');
    await page.evaluate(() => window.scrollTo(0, 0));
    // La croix ferme le bandeau ; il reste fermé après rechargement (localStorage), la page remonte.
    await croix.click();
    await expect(bandeau(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('chevalier-os.bandeauOrdinateur'))).toBe('ferme');
    expect((await page.locator('.menu').boundingBox()).y).toBe(0);
    await page.reload();
    await expect(page.locator('.coquille')).toBeVisible();
    await expect(bandeau(page)).toHaveCount(0);
  });
});

test('2 ordinateur 1440 px : pas de bandeau, appli normale', async ({ page }) => {
  await connecter(page);
  await expect(page.locator('.menu')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ouvrir le menu' })).toBeHidden();
  await expect(bandeau(page)).toHaveCount(0);
  expect((await page.locator('.menu').boundingBox()).y).toBe(0);
  await capture(page, '2-ordinateur-1440');
});

test.describe('fenêtre étroite', () => {
  test.use({ viewport: { width: 600, height: 900 } });

  test('3 fenêtre d\'ordinateur de 600 px : pas de bandeau, le tiroir du menu marche comme avant', async ({ page }) => {
    await connecter(page);
    await expect(bandeau(page)).toHaveCount(0);
    const ouvrir = page.getByRole('button', { name: 'Ouvrir le menu' });
    await expect(ouvrir).toBeVisible();
    await ouvrir.click();
    await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.coquille.menu-ouvert')).toHaveCount(0);
  });
});
