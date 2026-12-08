// Menu « Prix en hausse » (08/12/2026) : la liste des articles au gabarit à vues, lignes à déplier, un clic ouvre l'article en onglet (courbe, factures, décision).
// Un test par critère (PH1…), ordinateur seulement. Données inventées (dépôt public).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, jour } from './outils.js';
import { poserBase } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/prix-en-hausse/', import.meta.url));
// Captures de recette : toujours à 900 px de large (la taille de l'écran du test est rendue ensuite).
const capture = async (page, nom, options = {}) => {
  const avant = page.viewportSize();
  await page.setViewportSize({ width: 900, height: avant.height });
  await page.screenshot({ path: `${DOSSIER}${nom.replace(/-(900|1280)$/, '')}.png`, animations: 'disabled', ...options });
  await page.setViewportSize(avant);
};
const MENU = 'tableauachats/prix-en-hausse';
const entree = (page) => page.locator(`.menu a.menu-entree[data-chemin="${MENU}"]`);
const hash = (page) => page.evaluate(() => location.hash);
const liste = (page) => page.locator('.ta-liste-prix');
const lignes = (page) => liste(page).locator('tr[data-groupe]');
const ROND = 'tr[data-groupe="ref:ref-rond"]';
const entetes = (page) => liste(page).locator('table[data-role="articles"] thead th > button').allInnerTexts().then((t) => t.map((x) => x.replace(/[▲▼]/g, '').trim()).filter(Boolean));
const fiche = (page) => page.locator('[data-role="onglet-article"]');

function tables() {
  const art = (id, f, designation) => ({ id, fournisseur_id: f, reference: id.toUpperCase(), designation, unite: 'barre', created_at: `${jour(-300)}T00:00:00Z` });
  const rap = (id) => ({ article_fournisseur_id: id, article_reference_id: 'ref-rond', coefficient: 0.62, valide_le: `${jour(-30)}T09:00:00Z`, valide_par: 'achats@exemple.test', suggere_par_ia: false });
  return {
    articles_fournisseur: [art('art-rond', 'f-a', 'Rond HA 10 barre 6 m'), art('art-rond-negoce', 'f-n', 'Rond béton 10')],
    fournisseurs: [{ id: 'f-a', nom: 'Aciers Fictifs' }, { id: 'f-n', nom: 'Négoce Inventé' }],
    articles_reference: [{ id: 'ref-rond', nom: 'Rond à béton 10 mm', unite_reference: 'kg', actif: true }],
    rapprochements_articles: [rap('art-rond'), rap('art-rond-negoce')],
    lignes_facture: [], factures: [],
  };
}

async function demarrer(page, { modes = {}, largeur = 1280, route } = {}) {
  await page.setViewportSize({ width: largeur, height: 800 });
  await poserBase(page, modes);
  await connecter(page, undefined, route ? { route } : undefined);
  if (!route) await entree(page).click();
  await expect(liste(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const sansDebordement = (page) => page.locator('.ta-liste-prix .ta-prix-table .ta-defile').evaluate((e) => e.scrollWidth - e.clientWidth);

test('PH1 le menu « Prix en hausse » ouvre la liste des articles, sans onglets du tableau de bord ; mêmes colonnes, filtres et export ; le chiffre du menu ne change pas', async ({ page }) => {
  await demarrer(page);
  expect(await hash(page)).toBe(`#/${MENU}`);
  await expect(entree(page)).toContainText('Prix en hausse');
  await expect(entree(page).locator('[data-role="compteur-menu"]')).toHaveText(/^22 /);
  await expect(entree(page)).toHaveAttribute('aria-current', 'page');
  await expect(liste(page).locator('.ta-onglets')).toHaveCount(0);
  await expect(liste(page).getByRole('heading', { level: 1 })).toContainText('À décider');
  expect(await entetes(page)).toEqual(['Article', 'Dépense', 'Moins cher', 'Plus cher', 'Écart', 'Var.', 'État']);
  for (const nom of ['Période', 'Chantier', 'Fournisseur']) await expect(liste(page).getByRole('button', { name: new RegExp(`^${nom}`) }).first()).toBeVisible();
  await expect(liste(page).locator('[data-filtre="hausses"]')).toBeVisible();
  await expect(liste(page).locator('[data-action="exporter"]')).toBeEnabled();
  await expect(liste(page).locator('[data-action="actualiser"]')).toBeVisible();
  await capture(page, 'PH1-liste-1280');
});

test('PH2 lettres avec légende, ▸ déplie les articles fournisseurs ; à 900 px la colonne « Article » n’est pas écrasée', async ({ page }) => {
  await demarrer(page, { largeur: 900 });
  const l = page.locator(ROND);
  await expect(l.locator('[data-role="legende"]')).toContainText(/A = .+ · B = /);
  await expect(l.locator('[data-role="lettre"]')).toHaveCount(2);
  await l.locator('[data-deplier]').click();
  await expect(liste(page).locator('tr[data-parent="ref:ref-rond"]')).toHaveCount(3);
  expect((await l.locator('td').first().boundingBox()).width).toBeGreaterThanOrEqual(180);
  expect(await hash(page)).toBe(`#/${MENU}`);
  await capture(page, 'PH2-depliee-900');
});

test('PH3 un clic ouvre l’article en onglet : courbe en euros, détail des achats, « Accepter le nouveau prix », « À négocier », « Contacter le fournisseur » grisé avec sa raison', async ({ page }) => {
  await demarrer(page, { modes: { tables: tables() } });
  await page.locator(ROND).locator('td').nth(1).click();
  await expect.poll(() => hash(page)).toBe('#/achatsarticles/article/ref-rond');
  await expect(fiche(page).locator('[data-role="bloc-courbe"]')).toBeVisible();
  await expect(fiche(page).locator('table[data-role="achats-article-interne"] tbody tr').first()).toBeVisible();
  const zone = fiche(page).locator('[data-role="decision-prix"] section[data-article="art-rond"]');
  await expect(zone.locator('[data-decision="acceptee"]')).toBeEnabled();
  await expect(zone.locator('[data-decision="a_negocier"]')).toBeEnabled();
  await expect(zone.getByRole('button', { name: /Contacter le fournisseur/ })).toBeDisabled();
  await expect(zone.locator('[data-role="carte-raison"]')).toBeVisible();
  await zone.scrollIntoViewIfNeeded();
  await capture(page, 'PH3-fiche-decision-1280');
  await fiche(page).locator('[data-role="bloc-achats"]').scrollIntoViewIfNeeded();
  await capture(page, 'PH3-fiche-achats-1280');
});

test('PH4 « À négocier » sur la fiche passe par la porte existante decider_hausse', async ({ page }) => {
  await demarrer(page, { modes: { tables: tables() } });
  await page.locator(ROND).locator('td').nth(1).click();
  const zone = fiche(page).locator('[data-role="decision-prix"] section[data-article="art-rond"]');
  await zone.locator('[data-decision="a_negocier"]').click();
  await expect.poll(() => page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['decider_hausse']);
  await expect(zone.locator('[data-role="hausse-pastille"]')).toContainText('À négocier');
  await zone.scrollIntoViewIfNeeded();
  await capture(page, 'PH4-a-negocier-1280');
});

test('PH5 donnée manquante « – ⓘ » (un article sans article interne : pas de « Plus cher ») ; il s’ouvre dans son onglet d’article seul', async ({ page }) => {
  await demarrer(page, { route: `${MENU}/tous` });
  const l = liste(page).locator('tr[data-groupe^="art:"]').first();
  await expect(l.locator('[data-role="plus-cher"] [data-role="info-aide"], [data-role="plus-cher"] button, [data-role="plus-cher"] summary').first()).toBeVisible();
  await capture(page, 'PH5-tous-les-prix-1280');
  const id = (await l.getAttribute('data-groupe')).slice(4);
  await l.locator('td').nth(1).click();
  await expect.poll(() => hash(page)).toBe(`#/achatsarticles/seul/${id}`);
});

test('PH6 cas vide : aucun achat, la page reste avec sa phrase et son titre de vue', async ({ page }) => {
  await demarrer(page, { modes: { vide: true }, largeur: 900 });
  await expect(liste(page).locator('[data-role="phrase-liste"]')).toBeVisible();
  await expect(lignes(page)).toHaveCount(0);
  await expect(liste(page).locator('h1')).toBeVisible();
  await expect(liste(page)).toContainText('Période');
  await capture(page, 'PH6-vide-900');
});

test('PH7 l’ancienne adresse tableau/hausses ouvre toujours l’onglet « Prix et hausses » avec son détail sous le tableau', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'tableauachats/tableau/hausses' });
  await expect(page.locator('.ta-onglets [data-onglet="prix"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator(ROND).click();
  await expect(page.locator('[data-role="detail-groupe"]')).toBeVisible();
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
});
