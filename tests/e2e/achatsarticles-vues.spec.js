// Écran « Articles » en page à vues : bouton « Vue », « Colonnes », vue « Négociations ». Base simulée (données inventées), ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-vues/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const ilYA = (n) => `${jour(-n)}T10:00:00Z`;
const nego = (id, article, fournisseur, depuis, etat = 'a_negocier') => ({ decision_id: id, article_fournisseur_id: article, fournisseur_id: fournisseur, etat, depuis: ilYA(depuis), decide_le: ilYA(depuis), decision_archivee_le: null, terminee_sans_resultat: false });
const AVEC_NEGOCIATIONS = () => ({
  ...DONNEES(),
  v_negociations: [nego('d1', 'a1', 'f1', 60), nego('d2', 'a4', 'f2', 20), nego('d3', 'a7', 'f3', 5, 'accord')],
  v_discussions: [{ decision_id: 'd1', article_fournisseur_id: 'a1', etat: 'en_discussion', decision_archivee_le: null }, { decision_id: 'd2', article_fournisseur_id: 'a4', etat: 'a_negocier', decision_archivee_le: null }, { decision_id: 'd3', article_fournisseur_id: 'a7', etat: 'accord', decision_archivee_le: null }],
  v_hausses_a_traiter: [{ article_fournisseur_id: 'a3' }],
  v_hausses_etat: [{ article_fournisseur_id: 'a3', en_hausse: true, a_traiter: true }],
  v_journal_negociation: [{ id: 'j1', decision_id: 'd1', type: 'suivi', ecrit_le: ilYA(37) }],
});

async function ouvrir(page, { tables = AVEC_NEGOCIATIONS(), preferences = [], ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences });
  await installerFausseBase(page, { tables, ...options });
  await connecter(page, undefined, { route: 'achatsarticles/liste' });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await expect(page.locator('tr[data-article]').first()).toBeVisible();
}
const choisirVue = async (page, nom) => { await page.locator('[data-action="ouvrir-vues"]').click(); await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}\\s*\\d*$`) }).click(); };
const entetes = (page) => page.locator('.tableau-articles thead th[data-colonne]').evaluateAll((l) => l.map((x) => x.dataset.colonne));
const lignes = (page) => page.locator('tr[data-article]').evaluateAll((l) => l.map((x) => x.dataset.article));

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('V1 le menu « Vue » : deux vues fournies, le nombre de la vue « Négociations », « Colonnes »', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'surcout', 'rapprochement']);
  await expect(page.locator('.compteur-liste')).toHaveText('7 articles · 3 à rapprocher · 2 suggestions IA à valider · 2 rapprochés');
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await page.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues')).toContainText('Négociations');
  await expect(page.locator('#menu-vues')).toContainText('3');
  await capturer(page, 'V1-menu-vue');
});

test('V2 « Négociations » : ses colonnes, les trois statuts, le plus long silence d’abord, ni cases ni pastilles ; au retour, tout revient', async ({ page }) => {
  await ouvrir(page);
  await page.locator('tr[data-article="a5"] input[type="checkbox"]').check();
  await choisirVue(page, 'Négociations');
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles']);
  await expect.poll(() => lignes(page)).toEqual(['a1', 'a4', 'a3']);
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('3 articles · trié par Sans nouvelles depuis ↓ · vue : à décider, à négocier ou en négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="statut-article"]')).toHaveText('En négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="nouvelles-jours"]')).toHaveText('⚠ 37 jours · à relancer');
  await expect(page.locator('tr[data-article="a4"] [data-role="nouvelles-jours"]')).toHaveText('20 jours');
  await expect(page.locator('tr[data-article="a3"] [data-role="statut-article"]')).toHaveText('À décider');
  await expect(page.locator('.tableau-articles input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('.barre-action-articles')).toBeHidden();
  await expect(page.locator('.vues-et-poids')).toBeHidden();
  await expect(page.locator('[data-action="exporter-articles"]')).toBeEnabled();
  await expect(page.locator('[data-action="demander-suggestions"]')).toBeEnabled();
  await capturer(page, 'V2-negociations');
  await page.locator('tr[data-article="a3"] [data-role="sans-nouvelles"] button').click();
  await expect(page.getByText('Rien à relancer : aucune décision prise.')).toBeVisible();
  await capturer(page, 'V3-bulle');
  await page.keyboard.press('Escape');
  await choisirVue(page, 'Articles');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await expect(page.locator('tr[data-article="a5"] input[type="checkbox"]')).toBeChecked();
});

test('V4 la recherche reste d’une vue à l’autre ; « Terminé » se coche dans « Filtres »', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('vis');
  await choisirVue(page, 'Négociations');
  await expect.poll(() => lignes(page)).toEqual(['a4', 'a3']);
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('');
  await page.locator('[data-action="ouvrir-filtres"]').click();
  const groupe = page.locator('.dialogue-filtres [data-groupe="negociation"]');
  await expect(groupe.locator('input:checked')).toHaveCount(3);
  await groupe.getByLabel('Terminé').check();
  await capturer(page, 'V4-filtres');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-article]')).toHaveCount(4);
  await expect(page.locator('tr[data-article="a7"] [data-role="statut-article"]')).toHaveText('Terminé');
});

test('V5 « Colonnes » d’une vue ne change pas l’autre ; le tableau « Rapprochés » grise le bouton avec sa raison', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'Négociations');
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="rapprochement"]').check();
  await page.locator('.dialogue-colonnes input[data-colonne="prix"]').uncheck();
  await capturer(page, 'V5-colonnes');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'negociation', 'nouvelles', 'rapprochement']);
  await choisirVue(page, 'Articles');
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'surcout', 'rapprochement']);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('[data-action="colonnes"]')).toBeDisabled();
  await expect(page.locator('[data-action="colonnes"]')).toHaveAttribute('title', /colonnes fixes/);
  await capturer(page, 'V6-rapproches');
});

test('V7 « Enregistrer comme nouvelle vue » : elle part des colonnes affichées et revient par « Mes vues »', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'Négociations');
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Mes relances');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Mes relances', level: 1 })).toBeVisible();
  await choisirVue(page, 'Articles');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await choisirVue(page, 'Mes relances');
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles']);
  await expect(page.locator('tr[data-article]')).toHaveCount(3);
});

test('V8 aucune négociation : « 0 ✓ » et le retour à tous les articles', async ({ page }) => {
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_negociations: [], v_discussions: [], v_hausses_a_traiter: [] } });
  await choisirVue(page, 'Négociations');
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('Aucune négociation en cours.');
  await capturer(page, 'V8-vide');
  await page.locator('[data-action="voir-tous-les-articles"]').click();
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
});

test('V9 négociations illisibles : la phrase et « Réessayer » ; la vue « Articles » reste entière', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });
  await ouvrir(page, { pannes: ['v_negociations'] });
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await choisirVue(page, 'Négociations');
  await expect(page.locator('[data-role="negociations-panne"]')).toContainText('les négociations n’ont pas pu être lues');
  await expect(page.locator('tr[data-article]')).toHaveCount(0);
  await capturer(page, 'V9-illisible');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-action="reessayer-negociations"]').click();
  await expect(page.locator('tr[data-article]')).toHaveCount(3);
});
