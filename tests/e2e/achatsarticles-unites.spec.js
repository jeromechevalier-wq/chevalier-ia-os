// C2 (15/12/2026) : « Unité de l'article interne » (fenêtre d'un groupe de l'écran Articles) se CHOISIT dans la liste de la base (liste_unites, « planche » par 095).
//  C2.8 le menu (liste de la base, mots de la table unique, le code part) ; C2.9 unité lue hors liste : « Choisis une unité », Enregistrer grisé et la phrase ;
//  C2.10 un seul article en « MTR » : le menu, sans choix ; C2.12 refus de la base : « Unité inconnue : choisis-la dans la liste. » ; C2.13 liste illisible : le champ texte et la ligne d'info.
// Réseau et badge SIMULÉS (_faux-base-articles.js) : jamais la vraie base. Captures dans tests/e2e/captures/achatsarticles-unites/ (non commitées), format ordinateur.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, LISTE_UNITES, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-unites/', import.meta.url));
const capturer = (page, info, nom) => page.locator('.dialogue-association').screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });

/** Les articles a3 et a4 (libres) avec les unités voulues, puis la fenêtre « Nouvel article interne » ouverte sur eux. */
async function ouvrirFenetre(page, unites, options = {}) {
  const tables = DONNEES();
  for (const [id, u] of Object.entries(unites)) tables.articles_fournisseur.find((a) => a.id === id).unite = u;
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, { tables, ...options });
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
  for (const id of Object.keys(unites)) await page.locator(`tr[data-article="${id}"]`).locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
}
const champUnite = (page) => page.locator('[data-role="assoc-unite"]');
const enregistrer = (page) => page.locator('[data-action="assoc-enregistrer"]');
const creations = (page) => page.evaluate(() => window.__appels.filter((a) => a.action === 'creer_article_reference').map((a) => a.unite_reference));

test('C2.8 le menu : la liste de la base (planche comprise), les mots de la table unique ; « Sacs » lu → sac choisi ; le code part', async ({ page }, info) => {
  await ouvrirFenetre(page, { a3: 'Sacs', a4: 'kg' });
  const menu = champUnite(page);
  await expect(menu).toHaveJSProperty('tagName', 'SELECT');
  await expect(menu).toHaveValue('sac');
  await expect(menu.locator('option:checked')).toHaveText('sac');
  const options = await menu.locator('option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
  // UNITES (19/12/2026) : les mêmes codes que la base (une fois chacun), rangés par familles, avec les noms complets.
  const codes = options.map(([v]) => v).filter((v) => v !== '');
  expect([...codes].sort()).toEqual([...LISTE_UNITES].sort());
  expect(await menu.locator('optgroup').evaluateAll((gs) => gs.map((g) => g.label))).toEqual(['Poids', 'Longueur', 'Surface', 'Volume', 'Emballages et comptage', 'Temps']);
  expect(codes.slice(0, 3)).toEqual(['g', 'kg', 't']);
  const mot = Object.fromEntries(options);
  expect([mot.u, mot.m2, mot.ml, mot.l, mot.t, mot.kg, mot.boite, mot.planche]).toEqual(['unité', 'mètre carré (m²)', 'mètre linéaire (ml)', 'litre (L)', 'tonne (t)', 'kilogramme (kg)', 'boîte', 'planche']);
  expect(await page.evaluate(() => window.__lecturesUnites)).toBe(1);
  await capturer(page, info, 'C2-8-articles-menu-unites');
  // U1 U2 : la liste native ouverte ne se photographie pas ; le menu est déplié (size) le temps de la capture.
  await menu.evaluate((m) => { m.size = m.options.length + m.querySelectorAll('optgroup').length; });
  await capturer(page, info, 'U1-groupe-liste-depliee');
  await menu.evaluate((m) => { m.size = 0; m.removeAttribute('size'); });
  // U7 : la recherche au clavier (taper le début du nom) atteint « tonne » ; la liste native garde son comportement.
  await menu.focus();
  await page.keyboard.type('tonne');
  await expect(menu).toHaveValue('t');
  await expect(menu.locator('option:checked')).toHaveText('tonne (t)');
  await menu.selectOption('sac');
  await menu.selectOption('planche');
  await page.locator('[data-role="assoc-coef"]').nth(0).fill('1');
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('1');
  await enregistrer(page).click();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  expect(await creations(page)).toEqual(['planche']);
});

test('C2.9 unité lue hors liste : « Choisis une unité », « Enregistrer » grisé avec la phrase ; un choix débloque', async ({ page }, info) => {
  await ouvrirFenetre(page, { a3: 'MTR', a4: 'kg' });
  const menu = champUnite(page);
  await expect(menu).toHaveValue('');
  await expect(menu.locator('option:checked')).toHaveText('Choisis une unité');
  await expect(menu.locator('option', { hasText: 'MTR' })).toHaveCount(0);
  await expect(page.locator('.dialogue-association')).toContainText('Choisis l’unité dans la liste.');
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, info, 'C2-9-unite-a-choisir');
  await menu.evaluate((m) => { m.size = m.options.length + m.querySelectorAll('optgroup').length; });
  await capturer(page, info, 'U5-U6-placeholder-liste-depliee');
  await menu.evaluate((m) => { m.size = 0; m.removeAttribute('size'); });
  await menu.selectOption('m');
  await expect(page.locator('.dialogue-association')).not.toContainText('Choisis l’unité dans la liste.');
  await expect(page.locator('.dialogue-association')).toContainText('Unité : m.');
  // Point 8 de la relecture : le mot du menu partout dans la fenêtre (« ml », jamais « m » pour ml).
  await menu.selectOption('ml');
  await expect(page.locator('.dialogue-association')).toContainText('Unité : ml.');
});

test('C2.10 une seule unité lue, « MTR », hors de la liste : le menu s’affiche sans choix (avant : aucun champ, « MTR » partait)', async ({ page }, info) => {
  // Une sélection d'UN article libre ouvre « Sans équivalent », pas la fenêtre : deux articles de la même unité « MTR » (unité commune) font le même cas.
  await ouvrirFenetre(page, { a3: 'MTR', a4: 'mtr' });
  await expect(champUnite(page)).toBeVisible();
  await expect(champUnite(page)).toHaveValue('');
  await expect(enregistrer(page)).toBeDisabled();
  await capturer(page, info, 'C2-10-un-seul-article-unite-MTR');
});

test('C2.10 plusieurs articles en « PCE » : pas de champ, l’unité « u » part (le code, jamais « PCE »)', async ({ page }) => {
  await ouvrirFenetre(page, { a3: 'PCE', a4: 'pce' });
  await expect(champUnite(page)).toBeHidden();
  await expect(page.locator('.dialogue-association')).toContainText('Unité : unité.');
  await page.locator('[data-role="assoc-coef"]').nth(0).fill('1');
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('1');
  await enregistrer(page).click();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  expect(await creations(page)).toEqual(['u']);
});

test('C2.12 la base refuse l’unité : « Unité inconnue : choisis-la dans la liste. » (jamais « la base a un souci »), la fenêtre reste ouverte', async ({ page }, info) => {
  // Liste rendue plus large que ce que la base accepte (cas d'une base pas à jour) : « zorglub » est proposée, puis refusée à l'enregistrement.
  await ouvrirFenetre(page, { a3: 'Sacs', a4: 'kg' }, { unites: [...LISTE_UNITES, 'zorglub'] });
  await champUnite(page).selectOption('zorglub');
  await page.locator('[data-role="assoc-coef"]').nth(0).fill('1');
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('1');
  await enregistrer(page).click();
  await expect(page.locator('.dialogue-association')).toContainText('Unité inconnue : choisis-la dans la liste.');
  await expect(page.locator('.dialogue-association')).not.toContainText('souci');
  await expect(page.locator('.dialogue-association')).toBeVisible();
  await capturer(page, info, 'C2-12-unite-inconnue');
});

test('C2.13 liste des unités illisible : le champ texte d’avant et la ligne d’info ; l’unité tapée part', async ({ page }, info) => {
  await ouvrirFenetre(page, { a3: 'Sacs', a4: 'kg' }, { unites: 'panne' });
  const champ = champUnite(page);
  await expect(champ).toHaveJSProperty('tagName', 'INPUT');
  await expect(champ).toHaveValue('Sacs');
  await expect(page.locator('[data-role="unites-illisibles"]')).toHaveText('La liste des unités n’a pas pu être lue : écris l’unité (par exemple sac, kg, m2 ou u).');
  await capturer(page, info, 'C2-13-liste-illisible');
  await champ.fill('sac');
  await page.locator('[data-role="assoc-coef"]').nth(0).fill('1');
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('1');
  await enregistrer(page).click();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  expect(await creations(page)).toEqual(['sac']);
});

test('C2.9 liste des unités lente : à son arrivée, « Coef. » suit la même règle que si elle était déjà lue (« MTR » hors liste : pas de 1 pré-rempli)', async ({ page }) => {
  await ouvrirFenetre(page, { a3: 'MTR', a4: 'kg' }, { retardUnites: 6000 });
  await expect(page.locator('[data-role="assoc-coef"]').nth(0)).toHaveValue('1'); // liste pas encore là : l'unité lue « MTR » pré-remplit, comme avant
  await expect(champUnite(page)).toHaveValue('', { timeout: 12000 });
  await expect(page.locator('[data-role="assoc-coef"]').nth(0)).toHaveValue('');
  await expect(enregistrer(page)).toBeDisabled();
});
