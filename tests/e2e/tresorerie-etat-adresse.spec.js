// AM3e (19/12/2026) : l'état du tableau de la Trésorerie (vue, mois, tri, recherche, filtres de colonne) vit dans l'adresse du navigateur. Ouvrir une adresse montre l'état, un geste réécrit
// l'adresse (sans entrée d'historique), Retour revient sur la page d'avant. Ordinateur seulement. Faux réseau de _tresorerie-faux.js, données inventées. Aucune capture (l'écran ne change pas).
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const HOTE = new URL(FIRESTORE).host;
const hash = (page) => page.evaluate(() => location.hash);
const JEU = () => [...LIGNES(), ligne({ nom: 'Société A', numero: 'FA-606', date_echeance: '2026-12-08', date_saisie: '2026-12-08', montant_signe: -20000 })];

async function ouvrir(page, route = 'tresorerie/tableau') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: JEU() });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('table.feuille-excel tbody tr').first()).toBeVisible();
  await attendreCalme(page);
}

test('AM3e-1 une adresse avec tri, filtre et recherche : l\'écran les montre', async ({ page }) => {
  await ouvrir(page, 'tresorerie/tableau?tri=montant&sens=desc&nom_sauf=societe%20c&mois=2026-11');
  await expect(page.locator('th[data-colonne="montant"] [data-role="tri-colonne"]')).toHaveText('↓');
  await expect(page.locator('tr[data-echeance] [data-role="lien-societe"]', { hasText: /^Société C$/ })).toHaveCount(0);
  await expect(page.locator('tr[data-echeance] [data-role="lien-societe"]', { hasText: /^Société A$/ })).not.toHaveCount(0);
  await expect(page.locator('.tresorerie-onglet.actif')).toHaveAttribute('data-mois', '2026-11');
});

test('AM3e-2 changer le tri et la recherche change l\'adresse sans entrée d\'historique ; Retour revient sur la page d\'avant', async ({ page }) => {
  await ouvrir(page);
  expect(await hash(page)).toBe('#/tresorerie/tableau');
  const avant = await page.evaluate(() => history.length);
  await page.locator('th[data-colonne="echeance"] .feuille-excel-filtre').click();
  await page.locator('[data-role="fenetre-colonne"] [data-role="trier-desc"]').click();
  await expect.poll(() => hash(page)).toBe('#/tresorerie/tableau?tri=echeance&sens=desc');
  await page.locator('.page-tresorerie input[type="search"]').fill('FA-6');
  await page.locator('.page-tresorerie input[type="search"]').press('Enter');
  await expect.poll(() => hash(page)).toBe('#/tresorerie/tableau?tri=echeance&sens=desc&q=FA-6');
  expect(await page.evaluate(() => history.length)).toBe(avant);
  // Aller ailleurs puis Retour : le tableau revient réglé comme l'adresse le dit.
  await page.evaluate(() => { location.hash = '#/tresorerie/prevision'; });
  await expect(page.locator('.page-tresorerie')).toBeVisible();
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#/tresorerie/tableau?tri=echeance&sens=desc&q=FA-6');
  await expect(page.locator('.page-tresorerie input[type="search"]')).toHaveValue('FA-6');
  await expect(page.locator('th[data-colonne="echeance"] [data-role="tri-colonne"]')).toHaveText('↓');
});
