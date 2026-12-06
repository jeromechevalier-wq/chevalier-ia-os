// Colonne « Surcoût sur un an » de « Tous les articles » (#/achatsarticles/liste). Un test par point (le nom commence par son numéro), une capture par point.
//  SU1 la colonne : « … » pendant la lecture, « ≈ 250 € » pour l'article en trop, « 0 € » pour le moins cher du groupe ; la liste s'affiche avant ; l'ordre d'avant ne change pas tant qu'on ne clique pas ;
//  SU2 tri par l'en-tête (plus grand d'abord, puis l'inverse), les valeurs absentes toujours en dernier ; SU3 donnée manquante : « – ⓘ » et sa raison, aucune ligne ne disparaît ;
//  SU4 lecture en échec : « – ⓘ » partout, bouton « Réessayer » qui relit ; SU5 vue « Rapprochés » : la somme du groupe, ligne triable ; SU6 le fichier exporté porte la colonne et la remarque.
// Réseau SIMULÉ (fausse base du dossier e2e), aucun appel réel. Articles et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, installerFausseBase } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles/', import.meta.url));
async function capturer(page, info, nom) { await page.screenshot({ path: `${DOSSIER}SU-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); }
const ROUTE = 'achatsarticles/liste';
const espaces = (t) => t.replace(/\s/g, ' ');

/** a1 (Bois du Sud) coûte 250 € de plus que a2 (Fer et Fils, le moins cher du groupe « Planche sapin 27 ») ; les autres articles n'ont pas de chiffre (non groupés, ou groupe seulement suggéré). */
const CARTES = () => ({ ...DONNEES(), v_hausses_cartes: [
  { article_fournisseur_id: 'a1', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: 247 },
  { article_fournisseur_id: 'a2', periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: null, surcout_an: null },
] });

async function ouvrir(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
}
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const caseSurcout = (page, id) => ligne(page, id).locator('td.col-surcout');
const ordre = (page) => page.locator('tr[data-article]').evaluateAll((trs) => trs.map((t) => t.dataset.article));
const cliquerEntete = (page) => page.locator('th[data-colonne="surcout"] button.tri').click();

test('SU1 la colonne « Surcoût sur un an » : « … » pendant la lecture, puis « ≈ 250 € » et « 0 € » ; la liste et son ordre sont ceux d’avant', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES(), retardsLecture: { v_hausses_cartes: 'tenue' } });
  await expect(page.locator('th[data-colonne="surcout"] button.tri')).toHaveText('Surcoût sur un an');
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-lecture"]')).toBeVisible(); // la liste est déjà là, le surcoût se lit à part
  const avant = await ordre(page);
  await page.evaluate(() => window.__liberer('v_hausses_cartes'));
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  expect(espaces(await caseSurcout(page, 'a1').innerText())).toBe('≈ 250 €');
  expect(espaces(await caseSurcout(page, 'a2').innerText())).toBe('0 €'); // le moins cher du groupe ne coûte rien en trop
  expect(await ordre(page)).toEqual(avant); // lire le surcoût ne bouge aucune ligne
  await capturer(page, info, '1-colonne');
});

test('SU2 tri : un clic = du plus grand au plus petit, un second clic = l’inverse ; les valeurs absentes restent en dernier', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'descending');
  expect((await ordre(page)).slice(0, 2)).toEqual(['a1', 'a2']);
  await capturer(page, info, '2-tri-decroissant');
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'ascending');
  const asc = await ordre(page);
  expect(asc.slice(0, 2)).toEqual(['a2', 'a1']);
  expect(asc).toHaveLength(7); // aucune ligne perdue
  for (const id of asc.slice(2)) await expect(caseSurcout(page, id).locator('[data-role="donnee-manquante"]')).toHaveCount(1); // les cinq sans chiffre suivent
});

test('SU3 donnée manquante : « – ⓘ » avec sa raison (article non rapproché, article groupé sans chiffre) ; aucune ligne ne disparaît', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  const libre = caseSurcout(page, 'a3').locator('[data-role="donnee-manquante"]');
  await expect(libre).toHaveText('–', { useInnerText: true });
  await expect(libre.locator('button[data-role="info"] [role="tooltip"]')).toContainText('Pas de comparaison : cet article n’est pas rapproché d’un autre article.');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await libre.locator('button[data-role="info"]').click();
  await capturer(page, info, '3-donnee-manquante');
});

test('SU4 lecture en échec : « – ⓘ » partout, la liste reste, « Réessayer » relit seulement le surcoût', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue des surcoûts répond une erreur exprès' });
  await ouvrir(page, { tables: CARTES(), pannes: ['v_hausses_cartes'] });
  await expect(page.locator('[data-role="surcout-panne"]')).toContainText('Les surcoûts n’ont pas pu être lus.');
  await expect(page.locator('td.col-surcout [data-role="donnee-manquante"]')).toHaveCount(7);
  await expect(caseSurcout(page, 'a1').locator('button[data-role="info"] [role="tooltip"]')).toHaveText('Surcoût non lu : réessaie.');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await capturer(page, info, '4-surcouts-non-lus');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-action="reessayer-surcout"]').click();
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  await expect(page.locator('[data-role="surcout-panne"]')).toBeHidden();
});

test('SU5 vue « Rapprochés » : la ligne du groupe porte la somme de ses articles et se trie comme les autres', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await page.locator('[data-filtre="valide"]').click();
  const groupe = page.locator('tr[data-association="r1"]');
  await expect(groupe).toHaveCount(1);
  await expect(groupe.locator('[data-role="surcout-association"] [data-role="surcout-montant"]')).toBeVisible();
  expect(espaces(await groupe.locator('[data-role="surcout-association"]').innerText())).toBe('≈ 250 €'); // 247 (arrondi à la dizaine) + 0
  await cliquerEntete(page);
  await expect(page.locator('th[data-colonne="surcout"]')).toHaveAttribute('aria-sort', 'descending');
  await capturer(page, info, '5-groupe-somme');
});

test('SU6 le fichier exporté porte la colonne « Surcoût sur un an » et la raison quand elle manque', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() });
  await expect(caseSurcout(page, 'a1').locator('[data-role="surcout-montant"]')).toBeVisible();
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu).toContain(';Surcoût sur un an;Remarque surcoût');
  expect(contenu).toMatch(/Planche sapin 27 mm;[^\r\n]*;250;\r?\n/);
  expect(contenu).toMatch(/Colle bois;[^\r\n]*;;Pas de comparaison/);
});
