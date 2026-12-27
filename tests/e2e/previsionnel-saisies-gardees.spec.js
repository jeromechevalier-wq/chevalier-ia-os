// Prévisionnel : ce qui est saisi ou choisi n'est pas perdu (défauts relevés le 27/12/2026). Porte : le vrai service du serveur sur une fausse base (_previsionnel-faux.js). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { balance, HAUT } from '../_previsionnel-balance.js';
import { fabriquerClasseur } from '../_previsionnel-classeur.js';

const HOTE = new URL(FIRESTORE).host;
const E = 100;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin.endsWith(a)).map((x) => x.corps), action);
const LIGNES = [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E]];
const balanceJanvier = (...enPlus) => balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [...LIGNES, ...enPlus] }).toString('base64');

async function ouvrir(page, { comptesEnPlus = [] } = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME });
  await faux.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: balanceJanvier(...comptesEnPlus), annee: 2026, mois: 1 });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Janvier/).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Janvier');
  return faux;
}

test('questions : répondre à l’une garde le choix déjà fait pour l’autre', async ({ page }) => {
  await ouvrir(page, { comptesEnPlus: [[655000, 'Divers 1', 500 * E, 0], [656000, 'Divers 2', 300 * E, 0]] });
  const cadre = tout(page).locator('[data-role="questions-mois"]');
  await cadre.locator('.cadre-suspects-resume').click();
  const question = (compte) => cadre.locator('li[data-type="compte"]').filter({ hasText: `compte ${compte}` });
  await question(656000).locator('select').selectOption({ label: 'Frais 1 (606000)' });
  const choisi = await question(656000).locator('select').inputValue();
  await question(655000).locator('select').selectOption({ label: 'Frais 1 (606000)' });
  await question(655000).locator('[data-action="ranger-compte"]').click();
  await expect(question(655000)).toHaveCount(0);
  await expect(question(656000).locator('select')).toHaveValue(choisi);
  await expect(question(656000).locator('[data-action="ranger-compte"]')).toBeEnabled();
});

test('saisie : quitter l’écran avec la valeur lue tapée la remet, sans en faire une correction à la main', async ({ page }) => {
  await ouvrir(page);
  const cellule = tout(page).locator('tr.previsionnel-ligne').filter({ hasText: 'Produit 1' }).first().locator('td[data-mois="1"]');
  const champ = cellule.locator('input[data-saisie="montant"]');
  const lu = (await cellule.innerText()).replace(/\s/g, '');
  await cellule.locator('[data-action="corriger"]').click();
  await champ.fill('1500');
  await champ.press('Enter');
  await expect(champ).toHaveCount(0);
  await cellule.locator('[data-action="corriger"]').click();
  await champ.fill(lu);
  await page.evaluate(() => { window.location.hash = '#/reglages'; });
  await expect(tout(page)).toHaveCount(0);
  await expect.poll(async () => (await appels(page, 'previsionnel_revenir_valeur_lue')).length).toBe(1);
  expect((await appels(page, 'previsionnel_changer_montant')).length).toBe(1);   // la première correction seulement
});

test('ajout de documents : pendant l’envoi, la liste des fichiers ne se change plus (rien n’est abandonné à la fermeture)', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('[data-action="documents"]').click();
  await page.locator('.dialogue [data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  const entree = ajout.locator('input[data-champ="documents-previsionnel"]');
  await entree.setInputFiles([{ name: 'balance-fevrier.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: balance({ haut: HAUT('01/01/2026', '28/02/2026'), lignes: LIGNES }) }]);
  // La porte ne répond qu'au signal du test.
  await page.evaluate(() => { const porte = window.__porte; window.__porte = async (nom, corps) => { if (nom === 'previsionnel_deposer_document') await new Promise((suite) => { window.__suite = suite; }); return porte(nom, corps); }; });
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__suite)).toBe('function');
  await expect(entree).toBeDisabled();
  await expect(ajout.locator('[data-action="enlever-fichier"]')).toBeDisabled();
  await expect(ajout.locator('select[data-champ="role-document"]')).toBeDisabled();
  await page.evaluate(() => window.__suite());
  await expect(page.locator('.dialogue')).toHaveCount(1);
});

test('dépôt du fichier : pendant l’envoi, on ne change pas de fichier', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  await poserFauxPrevisionnel(page, { email: JEROME, classeur: null });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await tout(page).locator('[data-action="ajouter-fichier"]').click();
  const entree = page.locator('.dialogue input[data-champ="fichier-previsionnel"]');
  await entree.setInputFiles({ name: 'previsionnel.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(fabriquerClasseur().octets) });
  await page.evaluate(() => { const porte = window.__porte; window.__porte = async (nom, corps) => { if (nom === 'previsionnel_deposer_fichier') await new Promise((suite) => { window.__suite = suite; }); return porte(nom, corps); }; });
  await page.locator('.dialogue').getByRole('button', { name: 'Envoyer' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__suite)).toBe('function');
  await expect(entree).toBeDisabled();
  await page.evaluate(() => window.__suite());
  await expect(page.locator('.dialogue')).toHaveCount(0);
});
