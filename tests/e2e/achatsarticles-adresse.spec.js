// AM3d (19/12/2026) : l'état de la liste « Articles » (tri, filtres, recherche) vit dans l'adresse du navigateur, comme pour les Factures et Prix et hausses. Ordinateur seulement, courts,
// une capture par test dans captures/achatsarticles-adresse/ (non commitées). Fausse base : _faux-base-articles.js (jeu inventé, aucune vraie donnée, aucun prénom).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { deplierTout } from './_deplier.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-adresse/', import.meta.url));
const capture = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const hash = (page) => page.evaluate(() => location.hash);
const historique = (page) => page.evaluate(() => history.length);
const recherche = (page) => page.getByRole('searchbox', { name: 'Rechercher un article' });
const lignes = (page) => page.locator('tr[data-article]').evaluateAll((l) => l.map((x) => x.dataset.article));
const triee = (page) => page.locator('thead th[aria-sort="ascending"], thead th[aria-sort="descending"]');

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

async function ouvrir(page, route = 'achatsarticles/liste', tables = DONNEES()) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables });
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
  await expect(page.locator('tr[data-article]').first()).toBeVisible();
}

test('AM3d-1 une adresse avec tri, filtre et recherche : l’écran les montre ; l’adresse est réécrite à l’identique, sans entrée d’historique', async ({ page }) => {
  await ouvrir(page, 'achatsarticles/liste?q=vis&tri=fournisseur&sens=desc&etat=a_rapprocher');
  await expect(recherche(page)).toHaveValue('vis');
  await expect(triee(page)).toContainText('Fournisseur');
  await expect(triee(page)).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('button.filtre-rapide[data-filtre="a_rapprocher"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => lignes(page)).toEqual(['a4', 'a3']); // « Fer et Fils » avant « Bois du Sud » (Z à A), seulement les « vis » à rapprocher
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=desc&etat=a_rapprocher&q=vis');
  await capture(page, '1-adresse-lue');
});

test('AM3d-2 gestes : trier, filtrer, chercher écrivent l’adresse ; adresse nue au départ ; history.length ne bouge jamais', async ({ page }) => {
  await ouvrir(page);
  expect(await hash(page)).toBe('#/achatsarticles/liste'); // rien n'a été touché : adresse nue
  const avant = await historique(page);
  await page.locator('thead button.tri[data-tri="fournisseur"]').click();
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=asc');
  await page.locator('thead button.tri[data-tri="fournisseur"]').click(); // même colonne : le sens s'inverse
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=desc');
  await page.locator('button.filtre-rapide[data-filtre="suggere"]').click();
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=desc&etat=suggere');
  await recherche(page).fill('colle');
  await recherche(page).press('Enter'); // Entrée : écriture immédiate
  expect(await hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=desc&etat=suggere&q=colle');
  await page.locator('button.filtre-rapide[data-filtre="suggere"]').click(); // un second clic éteint le filtre
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=fournisseur&sens=desc&q=colle');
  expect(await historique(page)).toBe(avant);
  await capture(page, '2-gestes');
});

test('AM3d-3 Retour : liste triée et filtrée, puis une autre page, puis Retour du navigateur : même liste, adresse comprise', async ({ page }) => {
  await ouvrir(page, 'achatsarticles/liste?tri=fournisseur&sens=desc&q=vis');
  const adresse = await hash(page);
  const lues = await lignes(page);
  expect(lues.length).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/crm/affaires'; });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('tr[data-article]').first()).toBeVisible();
  expect(await hash(page)).toBe(adresse);
  await expect(recherche(page)).toHaveValue('vis');
  await expect(triee(page)).toContainText('Fournisseur');
  expect(await lignes(page)).toEqual(lues);
  await capture(page, '3-retour');
});

test('AM3d-4 valeurs inconnues ignorées sans erreur : liste normale, adresse nettoyée', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, 'achatsarticles/liste?tri=zzz&sens=haut&poids=Z&etat=rien&inconnu=1');
  await expect(recherche(page)).toHaveValue('');
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  expect(await lignes(page)).toHaveLength(7);
  expect(await hash(page)).toMatch(/^#\/achatsarticles\/liste(\?|$)/);
  expect(erreurs).toEqual([]);
  await capture(page, '4-valeurs-inconnues');
});

test('AM3d-5 les adresses de passage ne changent pas : « liste/suggestions » garde son filtre sans requête', async ({ page }) => {
  await ouvrir(page, 'achatsarticles/liste/suggestions');
  await expect(page.locator('button.filtre-rapide[data-filtre="suggere"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await hash(page)).toBe('#/achatsarticles/liste/suggestions');
  await page.locator('button.filtre-rapide[data-filtre="suggere"]').click(); // l'éteindre : l'adresse redevient celle de la liste, sans filtre
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste');
});

// Poids inventés : a1, a3 et a4 en « Fort » (le départ « Poids € » de l'écran se pose alors).
const AVEC_POIDS = () => ({ ...DONNEES(), v_td_articles_poids: [['a1', 40, 'A'], ['a2', 12, 'B'], ['a3', 30, 'A'], ['a4', 50, 'A']]
  .map(([id, achete, poids]) => ({ article_fournisseur_id: id, achete_ht_12_mois: achete, nb_factures_12_mois: 1, poids })) });

test('AM3d-6 après le départ « Poids € », revenir à la liste standard (tri Désignation, aucun filtre) tient au rechargement', async ({ page }) => {
  const poids = page.locator('[data-role="poids-euros"] .poids-euros-texte');
  await ouvrir(page, 'achatsarticles/liste', AVEC_POIDS());
  await expect(poids).toHaveText('Poids : Fort');
  expect(await hash(page)).toBe('#/achatsarticles/liste'); // le départ n'est jamais écrit
  await page.locator('thead button.tri[data-tri="designation"]').click();
  await page.locator('[data-action="ouvrir-poids"]').click();
  await page.locator('input[data-classe="A"]').uncheck();
  await page.keyboard.press('Escape');
  await expect(poids).toHaveText('Poids : tous');
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/liste?tri=designation&sens=asc');
  const verifier = async () => {
    await expect(page.locator('tr[data-article]').first()).toBeVisible();
    await expect(poids).toHaveText('Poids : tous');
    await expect(triee(page)).toHaveAttribute('data-colonne', 'article'); // la colonne « Article » porte le tri par désignation
    await expect(triee(page)).toHaveAttribute('aria-sort', 'ascending');
    expect(await hash(page)).toBe('#/achatsarticles/liste?tri=designation&sens=asc');
  };
  await page.reload();
  await verifier();
  await page.reload(); // l'adresse tient encore au rechargement suivant
  await verifier();
  await capture(page, '6-standard-apres-rechargement');
});
