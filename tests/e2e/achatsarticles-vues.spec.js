// Écran « Articles » en page à vues : bouton « Vue », « Colonnes », colonnes et filtres de négociation (la vue « Négociations » est retirée, N5). Base simulée (données inventées), ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, jour, exporterDepuisReglages } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { deplierTout } from './_deplier.js';
import { AN, AVANT, avoirNegociation, colonneCout, coutArticle } from './_couts-hausses.js';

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

/** Dans « Articles » : affiche les colonnes de négociation (masquées par défaut) par « Colonnes ». */
async function montrerNegociation(page, colonnes = ['negociation', 'nouvelles']) {
  await page.locator('[data-action="colonnes"]').click();
  for (const c of colonnes) await page.locator(`.dialogue-colonnes input[data-colonne="${c}"]`).check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
}
/** Coche des cases du groupe « État de la négociation » de « Filtres » (par leur nom), puis « Appliquer ». */
async function filtrerEtats(page, noms, { aRelancer = false } = {}) {
  if (!(await page.locator('.tableau-articles th[data-colonne="negociation"]').count())) await montrerNegociation(page, ['negociation']); // le filtre d'état existe quand la colonne est affichée
  await page.locator('[data-action="ouvrir-filtres"]').click();
  const groupe = page.locator('.dialogue-filtres [data-groupe="negociation"]');
  for (const n of noms) await groupe.getByLabel(n).check();
  if (aRelancer) await page.locator('.dialogue-filtres').getByLabel('À relancer').check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
}

test('V1 N5-05 le menu « Vue » : une seule vue fournie « Articles » ; la vue « Négociations » n’existe plus ; « Colonnes » reste', async ({ page }) => {
  await ouvrir(page);
  await expect.poll(() => entetes(page)).toEqual(['article', 'fournisseur', 'prix', 'achete', 'poids', colonneCout(AN), colonneCout(AVANT), 'rapprochement']);
  await expect(page.locator('.compteur-liste')).toHaveText('7 articles · 3 à rapprocher · 2 suggestions IA à valider · 2 rapprochés');
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await page.locator('[data-action="ouvrir-vues"]').click();
  await expect(page.locator('#menu-vues')).toContainText('Articles');
  await expect(page.locator('#menu-vues')).not.toContainText('Négociations');
  await capturer(page, 'V1-menu-vue');
});

test('V2 N5-05 les colonnes « État de la négociation » et « Sans nouvelles depuis » de la vue « Articles » ; le plus long silence d’abord par tri', async ({ page }) => {
  await ouvrir(page);
  await montrerNegociation(page);
  await expect.poll(() => entetes(page)).toEqual(expect.arrayContaining(['negociation', 'nouvelles']));
  await expect(page.locator('.tableau-articles th[data-colonne="negociation"]')).toContainText('État de la négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="statut-article"]')).toHaveText('En négociation');
  await expect(page.locator('tr[data-article="a1"] [data-role="nouvelles-jours"]')).toHaveText('⚠ 37 jours · à relancer');
  await expect(page.locator('tr[data-article="a4"] [data-role="nouvelles-jours"]')).toHaveText('⚠ 20 jours · à relancer'); // à relancer à partir de 7 jours
  await expect(page.locator('tr[data-article="a3"] [data-role="statut-article"]')).toHaveText('À décider');
  await expect(page.locator('tr[data-article]')).toHaveCount(7); // aucun filtre d'état : toute la liste
  await page.locator('.tableau-articles [data-tri="nouvelles"]').click();
  await expect(page.locator('.tableau-articles th[data-colonne="nouvelles"]')).toHaveAttribute('aria-sort', 'descending'); // le plus long silence d'abord
  await capturer(page, 'V2-negociations');
  await page.locator('tr[data-article="a3"] [data-role="sans-nouvelles"] button').click();
  await expect(page.getByText('Rien à relancer : aucune décision prise.')).toBeVisible();
  await capturer(page, 'V3-bulle');
});

test('V4 N5-05 le filtre « État de la négociation » (À décider, À négocier, En négociation, Terminé) et « À relancer » à 7 jours ; la recherche se combine', async ({ page }) => {
  await ouvrir(page);
  await montrerNegociation(page, ['negociation']);
  await page.locator('[data-action="ouvrir-filtres"]').click();
  const groupe = page.locator('.dialogue-filtres [data-groupe="negociation"]');
  await expect(groupe.getByLabel('À décider')).toBeVisible();
  await expect(groupe.getByLabel('À négocier')).toBeVisible();
  await expect(groupe.getByLabel('En négociation')).toBeVisible();
  await expect(groupe.getByLabel('Terminé')).toBeVisible();
  await capturer(page, 'V4-filtres');
  for (const n of ['À décider', 'À négocier', 'En négociation']) await groupe.getByLabel(n).check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => lignes(page)).toEqual(expect.arrayContaining(['a1', 'a3', 'a4'])); // les groupes dont un article est en négociation
  await expect.poll(() => lignes(page)).toHaveLength(4);
  await page.locator('[data-action="ouvrir-filtres"]').click();
  await page.locator('.dialogue-filtres').getByLabel('À relancer').check();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => lignes(page)).toEqual(expect.arrayContaining(['a1', 'a4']));
  await expect.poll(() => lignes(page)).not.toContain('a3');
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('vis');
  await expect.poll(() => lignes(page)).toContain('a4');
});

test('V5 « Colonnes » de la vue « Articles » : le choix se garde ; « Rapprochés » garde les colonnes choisies', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="rapprochement"]').uncheck();
  await page.locator('.dialogue-colonnes input[data-colonne="negociation"]').check();
  await capturer(page, 'V5-colonnes');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(expect.arrayContaining(['negociation']));
  await expect.poll(() => entetes(page)).not.toContain('rapprochement');
  await page.locator('[data-filtre="valide"]').click();
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await expect.poll(() => entetes(page)).toContain('negociation');
  await capturer(page, 'V6-rapproches');
});

test('V7 « Enregistrer comme nouvelle vue » : elle part des colonnes et filtres affichés (dont l’état de négociation) et revient par « Mes vues »', async ({ page }) => {
  await ouvrir(page);
  await montrerNegociation(page);
  await filtrerEtats(page, ['À décider', 'À négocier', 'En négociation']);
  await expect.poll(() => lignes(page)).toHaveLength(4);
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Mes relances');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Mes relances', level: 1 })).toBeVisible();
  await choisirVue(page, 'Articles');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await choisirVue(page, 'Mes relances');
  await expect.poll(() => entetes(page)).toEqual(expect.arrayContaining(['negociation', 'nouvelles']));
  await expect(page.locator('tr[data-article]')).toHaveCount(4);
});

test('V8 aucun article ne correspond au filtre d’état : la phrase vide et le retour à tous les articles', async ({ page }) => {
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_negociations: [], v_discussions: [], v_hausses_a_traiter: [] } });
  await filtrerEtats(page, ['En négociation']);
  await expect(page.getByText('Aucun article ne correspond à ta recherche ou à tes filtres.')).toBeVisible();
  await capturer(page, 'V8-vide');
  await page.getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
});

test('V9 négociations illisibles : « Le filtre d’état n’est pas appliqué. » et « Réessayer » ; la vue « Articles » reste entière', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });
  await ouvrir(page, { pannes: ['v_negociations'] });
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await filtrerEtats(page, ['Terminé']);
  await expect(page.locator('[data-role="negociations-panne"]')).toContainText('les négociations n’ont pas pu être lues');
  await expect(page.locator('[data-role="negociations-panne"]')).toContainText('Le filtre d’état n’est pas appliqué.');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await capturer(page, 'V9-illisible');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-action="reessayer-negociations"]').click();
  await expect(page.locator('tr[data-article]')).toHaveCount(1);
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

test('V10 « Rapprochés » : le filtre d’état s’y applique comme ailleurs (mêmes colonnes), et la sauvegarde des Réglages prend tout', async ({ page }) => {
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
  const fichier = await exporterDepuisReglages(page, 'Achats', 'exporter-achatsarticles'); // lot C : la sauvegarde prend tout, pas seulement les 2 articles de l'écran
  const lignes = (await readFile(await fichier.path(), 'utf8')).trim().split('\r\n');
  await expect(page.getByText(`${lignes.length - 1} articles exportés`)).toBeVisible();
  expect(lignes.length - 1).toBeGreaterThan(2);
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

test('V12 quitter une de mes vues remet le tri de la vue fournie', async ({ page }) => {
  await ouvrir(page);
  await page.locator('.tableau-articles thead th[data-colonne="fournisseur"] button').first().click();
  await page.locator('[data-action="ouvrir-vues"]').click();
  await page.locator('[data-action="enregistrer-vue"]').click();
  await page.locator('[data-role="nom-vue"]').fill('Par fournisseur');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Par fournisseur', level: 1 })).toBeVisible();
  await expect(page.locator('.tableau-articles th[data-colonne="fournisseur"]')).toHaveAttribute('aria-sort', /ascending|descending/);
  await choisirVue(page, 'Articles');
  await expect(page.locator('.tableau-articles th[data-colonne="fournisseur"]')).not.toHaveAttribute('aria-sort', /ascending|descending/);
});

// « Avoir envisageable » (PR 4) : le montant est lu dans la base (v_avoirs_envisageables, rang 1), jamais calculé à l'écran.
const avoirLu = (decision, article, total, raison = null) => ({ decision_id: decision, article_fournisseur_id: article, fournisseur_id: 'f1', unite_prix: 'u', prix_reference: raison ? null : 10, reference_source: 'enregistree', depuis: jour(-60), raison, total, nb_factures: total ? 2 : null, rang: 1 });
const caseAvoir = (page, id) => page.locator(`tr[data-article="${id}"] [data-role="avoir-liste-article"]`);
const bulleAvoir = (page, id) => caseAvoir(page, id).locator('[data-role="donnee-manquante"] [role="tooltip"]');
/** « Avoir envisageable » est masquée par défaut : on la remet par « Colonnes ». */
async function montrerAvoir(page) {
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="negociation"]').check();
  await page.locator('.dialogue-colonnes input[data-colonne="avoir"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
}

test('AVL-1 « Avoir envisageable » dans « Articles » (colonne à afficher) : le montant lu ; « À décider » = « – ⓘ » ; tri par l’en-tête ; export', async ({ page }) => {
  // Les carnets (900 €) ne sont pas sa source : ils servent à « Coût de la hausse récente ».
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_avoirs_envisageables: [avoirLu('d1', 'a1', 100), avoirLu('d2', 'a4', 250)], v_carnets_negociations: [avoirNegociation('d1', 'a1', 'f1', 900)] } });
  await expect(page.locator('.tableau-articles th[data-colonne="avoir"]')).toHaveCount(0);
  await montrerAvoir(page);
  await filtrerEtats(page, ['À décider', 'À négocier', 'En négociation']);
  await expect(caseAvoir(page, 'a1')).toHaveText(/^100\s€$/);
  await expect(caseAvoir(page, 'a4')).toHaveText(/^250\s€$/);
  await expect(bulleAvoir(page, 'a3')).toHaveText('Rien à calculer : aucune décision de négocier n’a été prise.');
  await capturer(page, 'AVL-1-articles');
  await page.locator('.tableau-articles [data-tri="avoir"]').click();
  await expect(page.locator('.tableau-articles th[data-colonne="avoir"]')).toHaveAttribute('aria-sort', 'descending');
  const fichier = await exporterDepuisReglages(page, 'Achats', 'exporter-achatsarticles');
  const texte = (await readFile(await fichier.path())).toString('utf8');
  expect(texte.split('\r\n')[0].includes(';Avoir envisageable (€);Remarque avoir;')).toBe(true);
  expect(texte).toContain(';250;');
});

test('CR-1 « Coût de la hausse récente » dans « Articles » (colonne à afficher) : à décider et en négociation, rien ailleurs ; tri ; export', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_carnets_negociations: [avoirNegociation('d1', 'a1', 'f1', 100), avoirNegociation('d2', 'a4', 'f2', 250)], v_carnets_hausses: [coutArticle('a3', AN, 120, 12)] } });
  await expect(page.locator('.tableau-articles th[data-colonne="recent"]')).toHaveCount(0);
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="recent"]').check();
  await page.locator('.dialogue-colonnes').getByRole('button', { name: 'Appliquer' }).click();
  await filtrerEtats(page, ['À décider', 'À négocier', 'En négociation']);
  const laCase = (id) => page.locator(`tr[data-article="${id}"] [data-role="recent-liste-article"]`);
  await expect(laCase('a1')).toHaveText(/^100,00\s€$/);
  await expect(laCase('a4')).toHaveText(/^250,00\s€$/);
  await expect(laCase('a3')).toHaveText(/^120,00\s€$/);
  await capturer(page, 'CR-1-articles');
  await page.locator('.tableau-articles [data-tri="recent"]').click();
  await expect(page.locator('tr[data-article]').first()).toHaveAttribute('data-article', 'a4');
  const fichier = await exporterDepuisReglages(page, 'Achats', 'exporter-achatsarticles');
  const texte = (await readFile(await fichier.path())).toString('utf8');
  expect(texte.split('\r\n')[0].endsWith(';Coût de la hausse récente (€);Remarque coût de la hausse récente')).toBe(true);
  expect(texte).toMatch(/;120;\r\n/);
});

test('AVL-2 base sans le calcul : « – ⓘ » sur chaque négociation, la liste reste entière', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée n’a pas la vue' });
  await ouvrir(page);
  await montrerAvoir(page);
  await filtrerEtats(page, ['À décider', 'À négocier', 'En négociation']);
  await expect(bulleAvoir(page, 'a1')).toHaveText('Ce calcul n’est pas encore disponible dans cet espace.');
  await expect(page.locator('tr[data-article]')).toHaveCount(4);
});

test('HA-1 l’ancienne colonne « Hausse sur un an » n’est plus proposée ; « Mes vues » enregistrées avec elle (et « Surcoût ») s’ouvrent sans erreur, avec les nouvelles colonnes', async ({ page }) => {
  await ouvrir(page, { tables: { ...AVEC_NEGOCIATIONS(), v_carnets_hausses: [coutArticle('a1', AN, 100, 10)] }, preferences: [{ genre: 'colonnes', type_liste: 'article', cle: 'colonnes', contenu: { colonnes: ['article', 'surcout', 'hausse', 'fournisseur'], connues: ['article', 'surcout', 'hausse', 'fournisseur'] } }] });
  await expect(page.locator(`tr[data-article="a1"] td.col-cout[data-annee="${AN}"] [data-role="cout-montant"]`)).toBeVisible();
  expect(await entetes(page)).not.toEqual(expect.arrayContaining(['hausse']));
  await page.locator('[data-action="colonnes"]').click();
  for (const id of ['hausse', 'surcout']) await expect(page.locator(`.dialogue-colonnes input[data-colonne="${id}"]`)).toHaveCount(0);
  for (const annee of [AN, AVANT]) await expect(page.locator(`.dialogue-colonnes input[data-colonne="${colonneCout(annee)}"]`)).toHaveCount(1);
  await capturer(page, 'HA-1-colonnes');
});
