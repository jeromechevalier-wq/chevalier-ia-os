// L'aide de l'appli (25/12/2026) : bouton « Aide », sommaire, articles. Format ordinateur. Captures dans tests/e2e/captures/aide/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/aide/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const aide = (page) => page.locator('[data-role="aide"]');
const bouton = (page) => page.locator('[data-role="ouvrir-aide"]');

test('@smoke aide : le bouton « Aide » ouvre la partie de l’écran, un article a ses étapes et ses images, rien n’est chargé avant', async ({ page }) => {
  await semerModules(['tresorerie']);
  await poserFauxTresorerie(page, {});
  const demandes = [];
  page.on('request', (r) => demandes.push(r.url()));
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(bouton(page)).toHaveText('Aide');
  expect(demandes.filter((u) => /\/js\/aide\/|\/css\/aide\.css|\/assets\/aide\//.test(u))).toEqual([]);
  await bouton(page).click();
  await expect(page).toHaveURL(/#\/aide\/tresorerie$/);
  await expect(aide(page).locator('[data-section]')).toHaveCount(1);
  await aide(page).getByRole('link', { name: 'Lire l’échéancier' }).click();
  await expect(aide(page).getByRole('heading', { level: 1 })).toHaveText('Lire l’échéancier');
  await expect(aide(page)).toContainText('Dans cet article');
  await expect(aide(page)).toContainText('À savoir');
  await expect(aide(page)).toContainText('Articles liés');
  await expect.poll(() => aide(page).locator('img').evaluateAll((im) => im.every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
  await page.screenshot({ path: `${DOSSIER}article-echeancier.png` });
});

test('aide : les mots entre ** de l’introduction d’un article sont en gras', async ({ page }) => {
  await semerModules(['tresorerie']);
  // Aucun article n'a de gras dans son introduction : on en pose un à la volée, dans le fichier servi.
  await page.route('**/js/aide/articles.js', async (route) => {
    const reponse = await route.fetch();
    await route.fulfill({ response: reponse, body: (await reponse.text()).replace('Un tableau comme Excel,', 'Un tableau comme **Excel**,') });
  });
  await connecter(page, JEROME, { route: 'aide/echeancier' });
  const intro = aide(page).locator('.aide-intro');
  await expect(intro).toHaveText('Un tableau comme Excel, avec un onglet par mois.');
  await expect(intro.locator('strong')).toHaveText('Excel');
  await page.screenshot({ path: `${DOSSIER}intro-gras.png` });
});

test('aide : sommaire des trois parties, article des Achats, l’article « Supprimer » présent avec sa fonction, partie d’un module absent invisible', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // les Achats n'ont pas de base dans les émulateurs
  await semerModules(['achatsfactures', 'achatschantiers', 'tresorerie', 'previsionnel']);
  await connecter(page, JEROME, { route: 'aide' });
  await expect(aide(page).locator('[data-section]')).toHaveCount(3);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await page.screenshot({ path: `${DOSSIER}sommaire.png`, animations: 'disabled' });
  await aide(page).getByRole('link', { name: 'Vérifier une facture et choisir l’agence' }).click();
  await expect.poll(() => aide(page).locator('img').first().evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  await aide(page).getByRole('button', { name: 'Choisir l’agence du fournisseur' }).click();
  await expect(aide(page).getByRole('heading', { name: 'Choisir l’agence du fournisseur' })).toBeFocused();
  await expect.poll(() => aide(page).locator('img').nth(1).evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  await page.screenshot({ path: `${DOSSIER}article-facture.png` });
  await page.evaluate(() => { location.hash = '#/aide'; });
  await expect(aide(page).getByRole('link', { name: 'Supprimer une facture ou un bon de livraison' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#/aide/previsionnel'; });
  await expect(aide(page).locator('[data-section]')).toHaveCount(1);
});

test('aide : sans aucun des trois modules, pas de bouton « Aide »', async ({ page }) => {
  await semerModules(['affaires']);
  await connecter(page, JEROME);
  await expect(bouton(page)).toHaveCount(0);
});

test('aide : Fournisseurs, Articles et Tableau de bord ont leurs articles et leurs images ; « Aide » depuis le tableau de bord ouvre les Achats', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // les Achats n'ont pas de base dans les émulateurs
  await semerModules(['achatsfournisseurs', 'achatsarticles', 'tableauachats']);
  await connecter(page, JEROME, { route: 'tableauachats/tableau' });
  await bouton(page).click();
  await expect(page).toHaveURL(/#\/aide\/achats$/);
  await expect(aide(page).getByRole('link', { name: 'Retrouver ou ajouter un fournisseur' })).toBeVisible();
  await expect(aide(page).getByRole('link', { name: 'Ajouter une facture d’achat' })).toHaveCount(0);
  await aide(page).getByRole('link', { name: 'Rapprocher des articles' }).click();
  const images = aide(page).locator('img');
  await expect(images).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    await images.nth(i).scrollIntoViewIfNeeded();
    await expect.poll(() => images.nth(i).evaluate((im) => im.complete && im.naturalWidth > 0)).toBe(true);
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await page.screenshot({ path: `${DOSSIER}article-rapprocher.png`, fullPage: true, animations: 'disabled' });
});

test('aide : « Envoyer un e-mail au fournisseur » et « Brancher la boîte d’envoi » ont leurs étapes et leurs images', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues' }); // les Achats n'ont pas de base dans les émulateurs
  await semerModules(['achatsfournisseurs']);
  await connecter(page, JEROME, { route: 'aide/achats' });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  for (const [titre, nombre, nom] of [['Envoyer un e-mail au fournisseur sur une hausse', 5, 'article-envoyer-email'], ['Brancher la boîte d’envoi des e-mails', 2, 'article-brancher-boite']]) {
    await page.evaluate(() => { location.hash = '#/aide/achats'; });
    await aide(page).getByRole('link', { name: titre }).click();
    await expect(aide(page).getByRole('heading', { level: 1 })).toHaveText(titre);
    const images = aide(page).locator('img');
    await expect(images).toHaveCount(nombre);
    for (let i = 0; i < nombre; i += 1) {
      await images.nth(i).scrollIntoViewIfNeeded();
      await expect.poll(() => images.nth(i).evaluate((im) => im.complete && im.naturalWidth > 0)).toBe(true);
    }
    await page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: true, animations: 'disabled' });
  }
});
