// Trésorerie, tableau : il prend toute la largeur d'un écran très large (demande du 30/12/2026). Seul l'écran du tableau change ; « Solde à venir » garde sa largeur limitée.
// Données inventées, faux réseau (tests/e2e/_tresorerie-faux.js). Captures dans tests/e2e/captures/tresorerie/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;

async function ouvrir(page, largeur, hauteur) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page);
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}

const mesurer = (page) => page.evaluate(() => {
  const l = (el) => el.getBoundingClientRect().width;
  const pageEl = document.querySelector('.page-tresorerie');
  const cadre = pageEl.querySelector('.feuille-excel-cadre');
  const d = document.scrollingElement;
  return {
    page: l(pageEl), place: pageEl.parentElement.clientWidth, table: l(cadre.querySelector('table')), cadre: cadre.clientWidth,
    colonnes: Object.fromEntries([...pageEl.querySelectorAll('thead th[data-colonne]')].filter((th) => l(th) > 0).map((th) => [th.dataset.colonne, l(th)])),
    defileEnTravers: d.scrollWidth > d.clientWidth + 1,
  };
});

for (const [largeur, hauteur] of [[3440, 1440], [1440, 900], [1280, 800]]) {
  test(`LARGEUR-1 le tableau de la Trésorerie prend toute la largeur disponible à ${largeur} × ${hauteur}`, async ({ page }) => {
    await ouvrir(page, largeur, hauteur);
    await page.screenshot({ path: `${DOSSIER}pleine-largeur-${largeur}.png`, animations: 'disabled' });
    const m = await mesurer(page);
    expect(Math.abs(m.page - m.place), `page ${m.page} px pour ${m.place} px`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.table - m.cadre), `feuille ${m.table} px pour ${m.cadre} px`).toBeLessThanOrEqual(2);
    expect(m.defileEnTravers).toBe(false);
    if (largeur === 3440) {   // la place en plus va aux colonnes, en proportion ; celle des noms garde sa largeur fixe
      expect(m.page).toBeGreaterThan(3000);
      expect(Math.abs(m.colonnes.nom - 170)).toBeLessThanOrEqual(2);
      expect(m.colonnes.echeance / m.colonnes.date).toBeCloseTo(2, 1);
    }
  });
}

test('LARGEUR-2 « Solde à venir » garde sa largeur limitée sur un écran très large', async ({ page }) => {
  await ouvrir(page, 3440, 1440);
  await page.goto(page.url().replace('tresorerie/tableau', 'tresorerie/prevision'));
  const solde = page.locator('.page-tresorerie-solde');
  await expect(solde).toBeVisible();
  expect((await solde.boundingBox()).width).toBeLessThanOrEqual(1321);
});
