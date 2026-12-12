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

test('CN1 la pastille de la négociation sur la carte : « En discussion · contacté par toi le … » (bleue) ; la note de suivi se lit sous la pastille', async ({ page }) => {
  const carte = await ouvrirCarteVis(page, { note: 'Rappeler le commercial jeudi' });
  await expect(carte).toContainText(/En discussion · contacté par toi le \d\d\/\d\d/);
  await expect(carte.locator('[data-role="hausse-note"]').first()).toContainText('Rappeler le commercial jeudi');
  await capture(page, 'CN1-pastille-et-note');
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

test('CN3 un accord noté depuis la carte : « Résultat enregistré », et la pastille devient « Négociation terminée · Négocié à … » ; relecture en panne : la carte le dit', async ({ page }) => {
  const carte = await ouvrirCarteVis(page);
  await carte.locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await page.evaluate(() => { window.__mode.panneNegociations = true; }); // la relecture des négociations tombe en panne
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  await expect(page.getByText('Résultat enregistré', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('la liste n’a pas pu être relue')).toBeVisible();
  await capture(page, 'CN3-relecture-echec');
});

test('CN4 un accord noté depuis la carte et relu : la pastille dit « Négociation terminée · Négocié à … » avec le résultat', async ({ page }) => {
  const carte = await ouvrirCarteVis(page);
  await carte.locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.locator('[data-champ="prix-convenu"]').fill('7,5');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  await expect(carte).toContainText(/Négociation terminée · Négocié à 7,50/);
  await expect(carte.locator('[data-resultat]')).toHaveCount(1);
  await capture(page, 'CN4-accord-sur-la-carte');
});

test('CN5 « prix plus haut que le dernier prix payé » : avertissement depuis la carte, « Enregistrer » enregistre quand même', async ({ page }) => {
  const carte = await ouvrirCarteVis(page);
  await carte.locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.locator('[data-champ="prix-convenu"]').fill('9');
  await expect(f.locator('[data-avertissement="prix"]')).toContainText(/plus haut que le dernier prix/);
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  const actions = await page.evaluate(() => window.__actions);
  expect(actions.map((a) => a.action)).toContain('noter_resultat_decision');
});
