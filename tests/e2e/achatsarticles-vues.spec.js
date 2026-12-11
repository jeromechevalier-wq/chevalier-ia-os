// Écran « Articles » en page à vues : bouton « Vue », « Colonnes », vue « Négociations ». Base simulée (données inventées), ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { deplierTout } from './_deplier.js';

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
  await deplierTout(page);
  await expect(page.locator('tr[data-article]').first()).toBeVisible();
}
const choisirVue = async (page, nom) => { await page.locator('[data-action="ouvrir-vues"]').click(); await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}\\s*\\d*$`) }).click(); };
const entetes = (page) => page.locator('.tableau-articles thead th[data-colonne]').evaluateAll((l) => l.map((x) => x.dataset.colonne));
const lignes = (page) => page.locator('tr[data-article]').evaluateAll((l) => l.map((x) => x.dataset.article));

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('V1 le menu « Vue » : deux vues fournies, le nombre de la vue « Négociations », « Colonnes »', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', 'surcout', 'rapprochement']);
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
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles', 'hausse']);
  await expect.poll(() => lignes(page)).toEqual(['a1', 'a4', 'a3']);
  await expect(page.locator('[data-role="phrase-liste"]')).toContainText('3 articles · trié par Sans nouvelles depuis ↓ · vue : à décider, à négocier ou en négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="statut-article"]')).toHaveText('En négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="nouvelles-jours"]')).toHaveText('⚠ 37 jours · à relancer');
  await expect(page.locator('tr[data-article="a4"] [data-role="nouvelles-jours"]')).toHaveText('⚠ 20 jours · à relancer'); // N2 : à relancer à partir de 7 jours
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

test('V5 « Colonnes » d’une vue ne change pas l’autre ; « Rapprochés » garde les colonnes choisies', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'Négociations');
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="rapprochement"]').check();
  await page.locator('.dialogue-colonnes input[data-colonne="prix"]').uncheck();
  await capturer(page, 'V5-colonnes');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'negociation', 'nouvelles', 'hausse', 'rapprochement']);
  await choisirVue(page, 'Articles');
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', 'surcout', 'rapprochement']);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', 'surcout', 'rapprochement']);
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
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles', 'hausse']);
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

/** Dans « Articles » : affiche la colonne « État » puis coche « Terminé » dans « Filtres ». */
async function filtrerTermine(page) {
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="negociation"]').check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await page.locator('[data-action="ouvrir-filtres"]').click();
  await page.locator('.dialogue-filtres [data-groupe="negociation"]').getByLabel('Terminé').check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
}

test('V10 « Rapprochés » : le filtre d’état s’y applique comme ailleurs (mêmes colonnes), et l’export suit l’écran', async ({ page }) => {
  await ouvrir(page);
  await filtrerTermine(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(1);
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await expect(page.locator('[data-action="ouvrir-filtres"] .compteur-filtres')).toHaveText('2');
  await expect(page.getByText('Aucun article ne correspond à ta recherche ou à tes filtres.')).toBeVisible();
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(page.locator('[data-action="ouvrir-filtres"] .compteur-filtres')).toHaveCount(0);
  await page.locator('[data-filtre="valide"]').click();
  const attente = page.waitForEvent('download');
  await page.locator('[data-action="exporter-articles"]').click();
  await attente;
  await expect(page.getByText('2 articles exportés')).toBeVisible();
});

for (const [cas, options, texte] of [
  ['en lecture', { retardsLecture: { v_negociations: 'tenue' } }, 'Lecture des négociations…'],
  ['illisibles', { pannes: ['v_negociations'] }, 'les négociations n’ont pas pu être lues'],
]) {
  test(`V11 filtre d’état posé, négociations ${cas} : le bandeau l’explique`, async ({ page }) => {
    test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée peut répondre une erreur exprès' });
    await ouvrir(page, options);
    await filtrerTermine(page);
    await page.locator('[data-action="colonnes"]').click();
    await page.locator('.dialogue-colonnes input[data-colonne="negociation"]').uncheck();
    await page.getByRole('button', { name: 'Appliquer' }).click();
    const bandeau = page.locator('[data-role="negociations-panne"]');
    await expect(bandeau).toContainText(texte);
    await expect(bandeau).toContainText('Le filtre d’état n’est pas appliqué.');
    await expect(page.locator('tr[data-article]')).toHaveCount(7);
  });
}

test('V12 quitter une de mes vues remet le tri de la vue fournie choisie', async ({ page }) => {
  await ouvrir(page);
  await choisirVue(page, 'Négociations');
  await page.locator('.tableau-articles thead th[data-colonne="fournisseur"] button').first().click();
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Par fournisseur');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Par fournisseur', level: 1 })).toBeVisible();
  const phrase = page.locator('[data-role="phrase-liste"]');
  await expect(phrase).toContainText('trié par Fournisseur');
  await choisirVue(page, 'Négociations');
  await expect(phrase).toContainText('trié par Sans nouvelles depuis ↓');
});

// « Avoir envisageable » (PR 4) : le montant est lu dans la base (v_avoirs_envisageables, rang 1), jamais calculé à l'écran.
const avoirLu = (decision, article, total, raison = null) => ({ decision_id: decision, article_fournisseur_id: article, fournisseur_id: 'f1', unite_prix: 'u', prix_reference: raison ? null : 10, reference_source: 'enregistree', depuis: jour(-60), raison, total, nb_factures: total ? 2 : null, rang: 1 });
const caseAvoir = (page, id) => page.locator(`tr[data-article="${id}"] [data-role="avoir-liste-article"]`);
const bulleAvoir = (page, id) => caseAvoir(page, id).locator('[data-role="donnee-manquante"] [role="tooltip"]');
/** « Avoir envisageable » est masquée par défaut : on la remet par « Colonnes ». */
async function montrerAvoir(page) {
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles', 'hausse']);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="avoir"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
}

test('AVL-1 « Avoir envisageable » dans « Négociations » : le montant lu ; « À décider » = « – ⓘ » ; tri par l’en-tête ; absente de la vue « Articles » ; export', async ({ page }) => {
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_avoirs_envisageables: [avoirLu('d1', 'a1', 100), avoirLu('d2', 'a4', 250)] } });
  await expect(page.locator('.tableau-articles th[data-colonne="avoir"]')).toHaveCount(0);
  await choisirVue(page, 'Négociations');
  await montrerAvoir(page);
  await expect(caseAvoir(page, 'a1')).toHaveText(/^100\s€$/);
  await expect(caseAvoir(page, 'a4')).toHaveText(/^250\s€$/);
  await expect(bulleAvoir(page, 'a3')).toHaveText('Rien à calculer : aucune décision de négocier n’a été prise.');
  await capturer(page, 'AVL-1-articles');
  await page.locator('.tableau-articles [data-tri="avoir"]').click();
  await expect.poll(() => lignes(page)).toEqual(['a4', 'a1', 'a3']);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const texte = (await readFile(await fichier.path())).toString('utf8');
  expect(texte.split('\r\n')[0].endsWith(';Avoir envisageable (€);Remarque avoir')).toBe(true);
  expect(texte).toContain(';250;');
});

test('AVL-2 base sans le calcul : « – ⓘ » sur chaque négociation, la liste reste entière', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée n’a pas la vue' });
  await ouvrir(page);
  await choisirVue(page, 'Négociations');
  await montrerAvoir(page);
  await expect(bulleAvoir(page, 'a1')).toHaveText('Ce calcul n’est pas encore disponible dans cet espace.');
  await expect(page.locator('tr[data-article]')).toHaveCount(3);
});

test('HA-1 « Hausse sur un an » dans « Négociations » : visible par défaut, (110 − 100) × 10 = 100 €, triable et exportée', async ({ page }) => {
  const prix = (article_fournisseur_id) => ({ article_fournisseur_id, en_hausse: true, a_traiter: true, nb_dates: 2, prix_premier: 100, prix_dernier: 110 });
  const tables = AVEC_NEGOCIATIONS();
  tables.v_hausses_etat = ['a1', 'a3', 'a4'].map(prix);
  tables.v_hausses_cartes = ['a1', 'a3', 'a4'].map((article_fournisseur_id) => ({ article_fournisseur_id, quantite_periode: 10 }));
  tables.v_negociations = tables.v_negociations.map((n) => ({ ...n, quantite_an: 10 }));
  tables.v_td_prix_lignes = [{ date_prix: '2024-01-15' }];
  await ouvrir(page, { tables });
  await choisirVue(page, 'Négociations');
  const hausse = page.locator('tr[data-article="a1"] [data-role="hausse-liste-article"]');
  await expect(hausse).toHaveText(/^≈ 100\s€$/);
  await capturer(page, 'HA-1-articles');
  await page.locator('.tableau-articles [data-tri="hausse"]').click();
  await expect(page.locator('.tableau-articles th[data-colonne="hausse"]')).toHaveAttribute('aria-sort', 'descending');
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const texte = (await readFile(await fichier.path())).toString('utf8');
  expect(texte.split('\r\n')[0]).toContain(';Hausse sur un an (€);Remarque hausse');
  expect(texte).toContain(';100;');
});

test('F16 bis « Voir ces articles » de la fiche d’un fournisseur : la vue « Négociations », filtrée sur « À décider » et ce fournisseur, deux filtres qu’on peut retirer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables: AVEC_NEGOCIATIONS() });
  await connecter(page, undefined, { route: 'achatsarticles/liste/negociations/f1' });
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect.poll(() => lignes(page)).toEqual(['a3']); // a1 (f1) est en négociation, a4 est chez un autre fournisseur
  await expect(page.locator('tr[data-article="a3"] [data-role="statut-article"]')).toHaveText('À décider');
  await expect.poll(() => page.url()).toMatch(/achatsarticles\/liste$/);
  await capturer(page, 'F16-articles-a-decider');
  await page.locator('[data-action="ouvrir-filtres"]').click();
  await expect(page.locator('.dialogue-filtres [data-groupe="negociation"] input:checked')).toHaveCount(1);
});

test('F16 ter fournisseur sans article dans la liste : rien n’est montré, jamais les articles de tous les fournisseurs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables: AVEC_NEGOCIATIONS() });
  await connecter(page, undefined, { route: 'achatsarticles/liste/negociations/f-inconnu' });
  await expect(page.getByRole('heading', { name: 'Négociations', level: 1 })).toBeVisible();
  await expect(page.getByText('Fournisseur non retrouvé').first()).toBeVisible();
  await expect(page.locator('tr[data-article]')).toHaveCount(0);
  await capturer(page, 'F16-fournisseur-non-retrouve');
});

