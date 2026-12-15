// PERF1 · P1 (15/12/2026) : revenir à un écran déjà vu = affichage immédiat. La mémoire du module garde le dernier état lu ; au retour, la liste s'affiche tout de suite
// (aucun rond de chargement), puis elle est relue en arrière-plan ; une relecture ratée garde le dernier état, avec « Données de HH:MM, relecture impossible. ».
// Un test par critère (P1.1, P1.2), ordinateur seulement, sans chronomètre : le faux réseau est BLOQUÉ (ou en panne) au retour, la liste ne peut venir que de la mémoire.
// Captures : dans DOSSIER_CAPTURES s'il est donné (jamais commitées), sinon captures/instantanes/. Noms inventés, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = process.env.DOSSIER_CAPTURES ? `${process.env.DOSSIER_CAPTURES.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/instantanes/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: 0, y: 0, width: 1280, height: 900 } });

const ROUTE = 'achatsarticles/liste';
const lignes = (page) => page.locator('tr[data-article]');

async function ouvrirArticles(page) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
}

/** Quitte l'écran (l'accueil), puis remplace le faux réseau : `mode` = 'bloque' (les lectures ne répondent jamais) ou 'panne' (elles répondent 500). Les écritures et fonctions restent servies. */
async function quitterPuisCouperLeReseau(page, mode) {
  await page.evaluate(() => { location.hash = '#/crm/accueil'; });
  await expect(page.locator('.page-rapprochements')).toHaveCount(0);
  await page.evaluate((m) => {
    const vrai = window.__accesBase.fetchImpl;
    window.__lecturesCoupees = 0;
    window.__accesBase.fetchImpl = (url, init) => {
      const u = new URL(url);
      const lecture = u.pathname.startsWith('/rest/v1/') && !u.pathname.startsWith('/rest/v1/rpc/') && (!init?.method || init.method === 'GET');
      if (!lecture) return vrai(url, init);
      window.__lecturesCoupees += 1;
      if (m === 'bloque') return new Promise(() => {});
      return Promise.resolve(new Response(JSON.stringify({ message: 'panne' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    };
    // Tout rond de chargement qui apparaîtrait, même un instant, est noté.
    window.__rondVu = false;
    new MutationObserver(() => { if (document.querySelector('.page-rapprochements [data-etat="chargement"]')) window.__rondVu = true; }).observe(document.body, { childList: true, subtree: true });
  }, mode);
}

test('P1.1 retour à la liste des articles déjà vue : les lignes s’affichent tout de suite, sans rond de chargement, même si le réseau ne répond plus', async ({ page }) => {
  await ouvrirArticles(page);
  const avant = await lignes(page).count();
  expect(avant).toBeGreaterThan(0);
  await quitterPuisCouperLeReseau(page, 'bloque');
  await page.evaluate((r) => { location.hash = `#/${r}`; }, ROUTE);
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
  await expect(lignes(page)).toHaveCount(avant);
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__rondVu)).toBe(false);
  // La relecture d'arrière-plan est bien partie (elle reste bloquée) : la liste affichée vient de la mémoire.
  await expect.poll(() => page.evaluate(() => window.__lecturesCoupees)).toBeGreaterThan(0);
  await capturer(page, 'P1.1-retour-immediat-articles');
});

test('P1.2 relecture d’arrière-plan en échec : le dernier état reste affiché, avec « Données de HH:MM, relecture impossible. »', async ({ page }) => {
  await ouvrirArticles(page);
  const avant = await lignes(page).count();
  await quitterPuisCouperLeReseau(page, 'panne');
  await page.evaluate((r) => { location.hash = `#/${r}`; }, ROUTE);
  await deplierTout(page);
  const message = page.locator('[data-role="relecture-impossible"]');
  await expect(message).toBeVisible({ timeout: 10000 });
  await expect(message).toHaveText(/^Données de \d\d:\d\d, relecture impossible\.$/);
  await expect(lignes(page)).toHaveCount(avant);
  await expect(page.locator('.page-rapprochements [data-etat="erreur"]')).toHaveCount(0);
  await capturer(page, 'P1.2-relecture-impossible-articles');
});
