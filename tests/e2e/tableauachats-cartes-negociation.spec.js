// N5 (11/12/2026) : ce que l'ancien écran « Négociations » prouvait sur les CARTES de Prix et hausses et qui reste en place : la pastille de l'état de la négociation, la note de suivi, le pied de carte
// (« Ouvrir la facture », « Fiche du fournisseur » : plus de « Voir dans les négociations »), « Résultat enregistré » et la relecture en panne, l'avertissement « prix plus haut » depuis la carte.
// Repris des anciens tests B1/B3/C1-C3/NS3b/R6 sur le faux réseau de la page à vues. Ordinateur seulement ; aucun prénom, données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats-cartes-negociation/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const boutonVue = (page) => prix(page).locator('[data-action="ouvrir-vues"]');
const choisirVue = async (page, nom) => { await boutonVue(page).click(); await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}(\\s*(\\d+|…))?$`) }).click(); };

async function ouvrirCarteVis(page, modes = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const base = modesDeLaPageAVues();
  if (modes.note) base.discussions = base.discussions.map((d) => ({ ...d, note_suivi: modes.note }));
  await poserBase(page, { ...base, ...(modes.autres ?? {}) });
  await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page);
  await page.evaluate(() => { location.hash = '#/tableauachats/tableau/hausses'; });
  await expect(prix(page)).toBeVisible();
  await choisirVue(page, 'En discussion');
  await page.locator('tr[data-groupe="art:art-vis"]').click();
  const carte = prix(page).locator('.ta-prix-carte[data-article="art-vis"]');
  await expect(carte).toBeVisible();
  return carte;
}

test('CN1 la pastille de la négociation sur la carte : « En discussion · contacté par toi le … » (bleue) ; la note de suivi ne s’affiche plus sur la carte (elle se lit sur l’écran Négociations)', async ({ page }) => {
  const carte = await ouvrirCarteVis(page, { note: 'Rappeler le commercial jeudi' });
  await expect(carte).toContainText(/En discussion · contacté par toi le \d\d\/\d\d/);
  await expect(carte.locator('[data-role="hausse-note"]')).toHaveCount(0);
  await capture(page, 'CN1-pastille');
});

test('CN2 le pied de carte : « Fiche du fournisseur » (jamais « Voir dans les négociations ») et « Ouvrir la facture » ou « Facture : – ⓘ »', async ({ page }) => {
  const carte = await ouvrirCarteVis(page);
  const pied = carte.locator('[data-role="carte-pied"]');
  await expect(pied).toBeVisible();
  await expect(pied.locator('[data-role="fiche-fournisseur"], [data-role="fiche-absente"]')).toHaveCount(1);
  await expect(pied.locator('[data-role="ouvrir-facture"], [data-role="facture-absente"]')).toHaveCount(1);
  await expect(carte).not.toContainText('Voir dans les négociations');
  await capture(page, 'CN2-pied-de-carte');
});

test('CN3 lot 2 de SIMPLIF-FICHE : la carte n’a plus « Noter le résultat » ni « Contacter le fournisseur » ; « Voir la négociation → » mène à l’écran Négociations', async ({ page }) => {
  const carte = await ouvrirCarteVis(page);
  await expect(carte.locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await expect(carte.getByRole('button', { name: /Contacter le fournisseur/ })).toHaveCount(0);
  await expect(carte.locator('[data-role="voir-negociation"]')).toHaveText('Voir la négociation →');
  await expect(carte.locator('[data-role="voir-negociation"]')).toHaveAttribute('href', /^#\/achatsfournisseurs\/liste\/negociations\/[^/]+\/en-cours$/);
  await capture(page, 'CN3-lien-negociation');
});
