// Module Trésorerie, T60 lot A (migration 199) : la facture des Achats ne dit plus ce qui a été payé. Critères C3, C8 et C19 à l'écran. Porte : le faux réseau de _tresorerie-faux.js. Données inventées.
// Captures dans tests/e2e/captures/tresorerie-ecart-paye/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne } from './_tresorerie-faux.js';

const HOTE = new URL(FIRESTORE).host;
const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-ecart-paye/', import.meta.url));
const ligneDe = (page, texte) => page.locator('tr[data-echeance]', { hasText: texte });
const plat = (s) => s.replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();

const UNE_PART = { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false };
const PARTS = { paye: 100000, total: 100000, facture: 115000, ecart: 15000, parts: 2, sens_change: false };
const payee = (sur) => ligne({ montant_signe: -120000, date_echeance: '2026-12-10', date_saisie: '2026-12-10', regle_le: '2026-12-10', ...sur });
const LIGNES = () => [
  payee({ nom: 'Société A', numero: 'FA-101', ecart_paye: UNE_PART }),
  payee({ nom: 'Société B', numero: 'FA-202', ligne_id: 'lp', montant_signe: -50000, rang: 1, nb_parts: 2, ecart_paye: PARTS }),
  payee({ nom: 'Société B', numero: 'FA-202', ligne_id: 'lp', montant_signe: -50000, rang: 2, nb_parts: 2, date_echeance: '2026-12-12', date_saisie: '2026-12-12', regle_le: '2026-12-12', ecart_paye: PARTS }),
  payee({ nom: 'Société C', numero: 'FA-303' }),
];

async function ouvrir(page, { theme = 'clair', lignes = LIGNES() } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await attendreCalme(page);
}
/** Contraste WCAG du texte d'un élément sur son propre fond (opaque). */
const contraste = (el) => el.evaluate((n) => {
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const s = getComputedStyle(n);
  const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((p, q) => q - p);
  return { rapport: (a + 0.05) / (b + 0.05), fond: s.backgroundColor };
});

for (const theme of ['clair', 'sombre']) {
  test(`C3 C8 le tableau : l'étiquette jaune sous le montant payé, une part et plusieurs parts (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    const a = ligneDe(page, 'FA-101');
    const montant = a.locator('td[data-role="montant"]');
    expect(plat(await montant.innerText())).toContain('1 200');
    expect(plat(await a.locator('[data-role="ecart-paye"]').innerText())).toBe('⚠ facture à 1 100,00 € : écart de 100,00 €');
    const parts = ligneDe(page, 'FA-202').locator('[data-role="ecart-paye"]');
    await expect(parts).toHaveCount(2);
    expect(plat(await parts.first().innerText())).toBe('⚠ parts : 1 000,00 € · facture à 1 150,00 € : écart de 150,00 €');
    const c = await contraste(a.locator('[data-role="ecart-paye"]'));
    expect(c.fond, 'jaune, jamais rouge').toBe('rgb(255, 216, 77)');
    expect(c.rapport).toBeGreaterThanOrEqual(4.5);
    // L'étiquette reste dans sa case (elle ne déborde pas sur la colonne voisine).
    const [case_, etiquette] = [await montant.boundingBox(), await a.locator('[data-role="ecart-paye"]').boundingBox()];
    expect(etiquette.x).toBeGreaterThanOrEqual(case_.x - 1);
    expect(etiquette.x + etiquette.width).toBeLessThanOrEqual(case_.x + case_.width + 1);
    // La phrase d'une part tient sur deux lignes au plus, et la feuille ne déborde pas en travers.
    expect(etiquette.height).toBeLessThan(40);
    expect(await page.locator('.tresorerie-zone').evaluate((n) => n.scrollWidth - n.clientWidth), 'pas de défilement en travers').toBeLessThanOrEqual(1);
    await page.locator('[data-role="bulle-ecart-paye"]').first().evaluate((n) => n.closest('.tresorerie-ecart-zone').querySelector('button')?.focus());
    await page.screenshot({ path: `${DOSSIER}tableau-${theme}.png` });
  });

  test(`C3 la fenêtre : le bandeau, « Montant payé » et « Facture aujourd’hui », aucun bouton neuf (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    await ligneDe(page, 'FA-101').locator('td[data-role="montant"]').click();
    const f = page.locator('.dialogue-tresorerie');
    const bandeau = f.locator('[data-role="bandeau-ecart"]');
    expect(plat(await bandeau.locator('strong').innerText())).toBe('⚠ Payé 1 200,00 €, facture à 1 100,00 € : écart de 100,00 €.');
    expect(plat(await f.locator('[data-role="montant-paye"]').innerText())).toContain('1 200,00 € le 10/12/2026');
    expect(plat(await f.locator('[data-role="facture-aujourdhui"]').innerText())).toContain('1 100,00 €');
    expect((await contraste(bandeau)).rapport).toBeGreaterThanOrEqual(4.5);
    await page.waitForTimeout(600);   // la fenêtre apparaît en fondu
    await page.screenshot({ path: `${DOSSIER}fenetre-${theme}.png`, animations: 'disabled' });
  });
}

test('C19 une ligne sans écart : aucun signe, et la même case qu’avec un serveur d’avant (sans la clé)', async ({ page }) => {
  const lignes = [payee({ nom: 'Société C', numero: 'FA-303' })];
  await ouvrir(page, { lignes });
  const caseDe = (p) => ligneDe(p, 'FA-303').locator('td[data-role="montant"]').evaluate((n) => n.outerHTML);
  await expect(page.locator('[data-role="ecart-paye"]')).toHaveCount(0);
  const avecNul = await caseDe(page);
  await page.screenshot({ path: `${DOSSIER}sans-ecart.png` });
  await ligneDe(page, 'FA-303').locator('td[data-role="montant"]').click();
  await expect(page.locator('.dialogue-tresorerie [data-role="apercu"]')).toBeVisible();
  await expect(page.locator('.dialogue-tresorerie [data-role="bandeau-ecart"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Le même écran relu avec la réponse d'un serveur d'avant (aucune clé) : la case est la même, au caractère près.
  const lecturesAvant = await page.evaluate(() => { window.__sansCleEcart = true; return window.__lectures; });
  await page.evaluate(() => { location.hash = '#/tresorerie/historique'; });
  await expect(ligneDe(page, 'FA-303')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/tresorerie/tableau'; });
  await expect(ligneDe(page, 'FA-303')).toBeVisible();
  expect(await page.evaluate(() => window.__lectures)).toBeGreaterThan(lecturesAvant);
  await attendreCalme(page);
  expect(await caseDe(page)).toBe(avecNul);
});
