// Colonne « Détail des contrôles » de la liste des Factures (page à vues #/achatsfactures/dev) : masquée par défaut, visible par « Colonnes », une ligne par alerte (« Anomalie » avant « À vérifier »),
// « – » + ⓘ quand il n'y a rien à dire. Ordinateur seulement ; UNE capture par critère dans captures/achatsfactures-pourquoi/ (non commitées). Faux réseau : _faux-reseau-factures.js ; aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-pourquoi/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });

async function ouvrir(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, {});
  await connecter(page, undefined, { route: 'achatsfactures/dev' });
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const colonnes = (page) => page.locator('table.tableau-factures thead th[data-colonne]').evaluateAll((ths) => ths.map((th) => th.dataset.colonne));
const fenetre = (page) => page.getByRole('dialog');
async function montrerPourquoi(page) {
  await page.locator('[data-action="colonnes"]').click();
  await fenetre(page).getByRole('checkbox', { name: 'Détail des contrôles' }).check();
  await fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('th[data-colonne="pourquoi"]')).toBeVisible();
}
const caseDe = (page, id) => page.locator(`tr[data-facture="${id}"] td[data-role="pourquoi"]`);

test('1-pourquoi : la colonne « Détail des contrôles » est absente par défaut', async ({ page }) => {
  await ouvrir(page);
  expect(await colonnes(page)).not.toContain('pourquoi');
  await expect(page.locator('td[data-role="pourquoi"]')).toHaveCount(0);
  await capturer(page, '1-absente-par-defaut');
});

test('2-pourquoi : elle devient visible par « Colonnes », sans tri ni entonnoir', async ({ page }) => {
  await ouvrir(page);
  await montrerPourquoi(page);
  expect(await colonnes(page)).toEqual(['fournisseur', 'numero', 'date', 'chantier', 'montant', 'avbl', 'avchantiers', 'avcategories', 'controles', 'pourquoi']);   // 20/12/2026 : avancement à la place de « Statut » ; « Décidée le/par » masquée
  await expect(page.locator('th[data-colonne="pourquoi"] button')).toHaveCount(0);
  await capturer(page, '2-visible-apres-colonnes');
});

test('3-pourquoi : une alerte rouge est écrite en toutes lettres avec le mot « Anomalie » devant', async ({ page }) => {
  await ouvrir(page);
  await montrerPourquoi(page);
  const c = caseDe(page, 'a14');
  await expect(c.locator('[data-niveau="rouge"]').first()).toContainText(/^Anomalie · .*Doublon/);
  await capturer(page, '3-alerte-rouge');
});

test('4-pourquoi : une alerte orange porte « À vérifier » ; le rouge passe avant l\'orange', async ({ page }) => {
  await ouvrir(page);
  await montrerPourquoi(page);
  const orange = page.locator('td[data-role="pourquoi"] [data-niveau="orange"]').first();
  await expect(orange).toContainText(/^À vérifier · /);
  const niveaux = await caseDe(page, 'a14').locator('[data-niveau]').evaluateAll((els) => els.map((e) => e.dataset.niveau));
  expect(niveaux.join(',')).toBe([...niveaux].sort((a, b) => (a === 'rouge' ? -1 : 1) - (b === 'rouge' ? -1 : 1)).join(','));
  await capturer(page, '4-alerte-orange');
});

test('5-pourquoi : facture décidée ou sans alerte : « – » et son ⓘ qui dit pourquoi', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText('Toutes les factures', { exact: true }).first().click();
  await montrerPourquoi(page);
  const decidee = caseDe(page, 'h1');
  await expect(decidee).toContainText('–');
  await decidee.getByRole('button').click();
  await expect(decidee.getByText('Facture déjà décidée : plus de contrôle.')).toBeVisible();
  await capturer(page, '5-tiret-et-bulle');
});
