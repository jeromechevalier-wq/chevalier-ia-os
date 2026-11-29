// Modules cachés (A51, 29/11/2026) : champ facultatif `modules_masques` de reglages_maison/ecran (js/os/maison-modules.js, js/main.js, js/os/reglages.js).
// Un module caché reste allumé (monté, démarré, route servie par l'adresse) mais sort du menu et des Réglages des modules ; « Modules actifs » le montre « Caché ».
// Un test par critère (le nom commence par son numéro). Captures dans tests/e2e/captures/modules-caches/ (nommées avec le projet : ordinateur ou telephone).
// Logique sans navigateur : tests/modules-caches.test.js. Exemple générique : le module `devisbase` (réponse du service simulée, modèle tests/e2e/devisbase-catalogue.spec.js).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, estTelephone, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/modules-caches/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const ENTETES = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };

/** Faux service `devisBase` : catalogue vide (le module caché s'ouvre quand même par son adresse). */
async function simulerServeur(page) {
  await page.route('**/devisBase', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const corps = route.request().postDataJSON()?.data ?? {};
    const result = corps.action === 'lister_familles' ? { ok: true, familles: [] } : { ok: true, articles: [], total: 0 };
    return route.fulfill({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result }) });
  });
  await page.addInitScript(() => { window.__accesBase = { jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } }; });
}
async function ouvrirMenu(page) {
  if (estTelephone(page) && !(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
}
async function fermerMenu(page) {
  if (estTelephone(page) && (await page.locator('.coquille.menu-ouvert').count())) await page.keyboard.press('Escape');
}
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);

test('A51 devisbase caché : hors du menu (et jamais l’accueil), route toujours ouverte, pastille « Caché » dans Modules actifs, « Dans le menu » pour les autres', async ({ page }, info) => {
  await simulerServeur(page);
  // devisbase en PREMIER dans `modules` : sans le cache, ce serait l'accueil ; caché, on arrive sur le premier module non caché (Factures).
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['devisbase', ...ACHATS], modules_masques: ['devisbase'] } });
  await connecter(page, CHARLES, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);

  // 1 menu : pas de bloc devisbase ; le bloc Achats reste.
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-groupe[data-bloc="achats"]')).toHaveCount(1);
  await expect(page.locator('.menu-groupe[data-bloc="devisbase"]')).toHaveCount(0);
  await expect(page.locator('.menu .menu-entree[data-chemin^="devisbase"]')).toHaveCount(0);
  await capturer(page, info, 'A51-1-menu-sans-devisbase');
  await fermerMenu(page);

  // 2 la route s'ouvre toujours par l'adresse.
  await aller(page, 'devisbase/catalogue');
  await expect(page).toHaveURL(/#\/devisbase\/catalogue$/);
  await expect(page.getByRole('heading', { name: 'Catalogue', level: 1 })).toBeVisible();
  await expect(page.locator('[data-role="page-introuvable"]')).toHaveCount(0);
  await capturer(page, info, 'A51-2-route-ouverte');

  // 3 Réglages > Modules actifs : devisbase « Caché » (pastille affichée, non cliquable), Achats « Dans le menu » ; plus de bloc devisbase dans les Réglages.
  await aller(page, 'reglages/modules');
  await expect(page.locator('[data-reglages="espace:modules"]')).toBeVisible();
  const cache = page.locator('.reglages-module-ligne[data-module="devisbase"] [data-role="pastille-menu"]');
  await expect(cache).toBeVisible();
  await expect(cache).toHaveText('Caché');
  await expect(cache).toHaveAttribute('data-etat', 'cache');
  await expect(cache.locator('svg')).toHaveCount(1);
  expect(await cache.evaluate((el) => el.closest('button, a') === null && getComputedStyle(el).borderStyle)).toBe('dashed');
  const autres = page.locator('.reglages-module-ligne:not([data-module="devisbase"]) [data-role="pastille-menu"]');
  await expect(autres).not.toHaveCount(0);
  for (const t of await autres.allTextContents()) expect(t.trim()).toBe('Dans le menu');
  await expect(page.locator('.reglages-module-ligne[data-module="achats"] [data-role="pastille-menu"]')).toHaveText('Dans le menu');
  await expect(page.locator('.reglages-menu-lien[data-reglage="devisbase"]')).toHaveCount(0);
  await expect(page.locator('.reglages-menu-lien[data-reglage="achats"]')).toHaveCount(1);
  await page.locator('#reglages-modules').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A51-3-modules-actifs-pastilles');
});

test('A51 champ absent : aucune pastille dans Modules actifs (rien ne change à l’écran)', async ({ page }) => {
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ACHATS } });
  await connecter(page, CHARLES, { attendreAccueil: false, route: 'reglages/modules' });
  await expect(page.locator('[data-reglages="espace:modules"]')).toBeVisible();
  await expect(page.locator('.reglages-module-ligne[data-module="achats"]')).toBeVisible();
  await expect(page.locator('[data-role="pastille-menu"]')).toHaveCount(0);
});

test('A51 sans champ `modules` (maison de Jérôme), CRM caché : l’adresse vide n’ouvre pas crm/accueil, le menu n’a pas de bloc CRM, crm/accueil s’ouvre toujours', async ({ page }) => {
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules_masques: ['affaires'] } });
  await connecter(page, JEROME, { attendreAccueil: false, route: '' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page).not.toHaveURL(/#\/?$/);
  await expect(page).not.toHaveURL(/#\/crm\//);
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-entree[data-chemin="crm/accueil"]')).toHaveCount(0);
  await fermerMenu(page);
  await aller(page, 'crm/accueil');
  await expect(page.locator('.grille-objectifs')).toBeVisible();
});
