// A2a : à l'ouverture, la liste des Factures demande le recalcul des contrôles, sans rien changer à l'écran. Captures dans captures/achatsfactures-recalcul-ouverture/ (non commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau, appelsPorte } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-recalcul-ouverture/', import.meta.url));
const demandes = async (page) => (await appelsPorte(page)).filter((a) => a.nom === 'recalculer_controles');
const lignes = (page) => page.locator('tbody tr[data-facture]');

async function ouvrir(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
/** Ce qu'on voit : la liste, la bulle d'une pastille, le groupe « Contrôles » des filtres. */
async function etatVu(page, nom) {
  await expect(lignes(page).first()).toBeVisible();
  await page.mouse.move(0, 0);
  const capturer = (quoi) => page.screenshot({ path: `${DOSSIER}${nom}-${quoi}.png`, animations: 'disabled' });
  await capturer('1-liste');
  const liste = await page.locator('[data-role="factures-zone"]').innerHTML();
  await page.locator('tbody tr[data-facture] td.col-pastille [data-pastille], tbody tr[data-facture] td.col-pastille > *').first().hover();
  await capturer('2-bulle');
  const bulle = await page.locator('[role="tooltip"]:visible').allTextContents();
  await page.mouse.move(0, 0);
  await page.locator('thead th[data-colonne="controles"] button').last().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await capturer('3-filtre');
  const filtre = await page.getByRole('dialog').innerText();
  return { liste, bulle, filtre };
}

test('A2a-8 et A2a-9 un seul POST à l’ouverture ; liste, bulle et filtre « Contrôles » identiques avec et sans', async ({ page }) => {
  await ouvrir(page);
  const sans = await etatVu(page, 'avant');
  expect(await demandes(page)).toHaveLength(0); // garde fermé : l'écran d'avant
  await page.keyboard.press('Escape');
  // Le garde s'ouvre, puis on revient sur la liste : une nouvelle ouverture de l'écran.
  await page.evaluate(() => { window.__accesBase.recalculControles = true; });
  await page.goto('/?emulateurs=1#/achatsfactures/liste/a-examiner');
  await page.goto('/?emulateurs=1#/achatsfactures/liste');
  const avec = await etatVu(page, 'apres');
  expect((await demandes(page)).map((x) => x.corps)).toEqual([{}]);
  expect(avec).toEqual(sans);
});

test('A2a-2 et A2a-3 la porte ne répond jamais : la liste s’affiche ; quitter puis revenir dans les 30 s ne redemande rien', async ({ page }) => {
  await ouvrir(page, { recalculControles: 'muet' });
  await expect(lignes(page).first()).toBeVisible();
  const nombre = await lignes(page).count();
  await page.goto('/?emulateurs=1#/achatsfactures/liste/a-examiner');
  await page.goto('/?emulateurs=1#/achatsfactures/liste');
  await expect(lignes(page)).toHaveCount(nombre);
  expect(await demandes(page)).toHaveLength(1);
});

test('A2a cas vide : écran inchangé, une seule demande', async ({ page }) => {
  await ouvrir(page, { recalculControles: true, factures: [] });
  await expect(lignes(page)).toHaveCount(0);
  await expect.poll(async () => (await demandes(page)).length).toBe(1);
});

test('A2a lecture de la liste en échec : même message, une seule demande', async ({ page }) => {
  await ouvrir(page, { recalculControles: true, lectureEnPanne: true });
  await expect(page.locator('[data-role="factures-zone"]')).toContainText('Impossible de charger les factures.');
  expect(await demandes(page)).toHaveLength(1);
});
