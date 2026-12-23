// Colonnes « Coût de la hausse depuis le 01/01/.. » de « Tous les articles » (#/achatsarticles/liste), à la place de « Surcoût sur un an » (étape 6 de la machine à calculer les hausses, 23/12/2026). Un test par point, une capture par point.
//  SU1 les deux colonnes : « … » pendant la lecture, le montant et le pourcentage, une baisse en vert avec son signe et son mot ; la liste s'affiche avant ; l'ordre d'avant ne change pas tant qu'on ne clique pas ;
//  SU2 tri par l'en-tête (plus grand d'abord, puis l'inverse), les valeurs absentes toujours en dernier ; SU3 donnée manquante : « – ⓘ » et sa raison, aucune ligne ne disparaît ;
//  SU4 lecture en échec : « – ⓘ » partout, bouton « Réessayer » qui relit ; SU5 vue « Rapprochés » : la somme de l'article interne, sa moyenne pondérée, l'ordre réel de deux articles internes ; SU6 le fichier exporté ;
//  SU7 vrai zéro : « 0 € · 0 % », jamais « – » ; SU8 rapprocher puis enregistrer : le nouvel article interne a sa somme sans recharger, sans « … » partout ; SU9 un ancien lien (tri « surcout ») s'ouvre sans erreur ;
//  SU10 base sans les carnets : chaque case le dit, sans bandeau ; SU11 une date plus ancienne se coche dans « Colonnes ».
// Réseau SIMULÉ (fausse base du dossier e2e), aucun appel réel. Articles et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { deplierTout } from './_deplier.js';
import { AN, AVANT, colonneCout, coutArticle, jourCourt, libelleCout, texteCase } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles/', import.meta.url));
async function capturer(page, info, nom) { await page.screenshot({ path: `${DOSSIER}SU-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); }
const ROUTE = 'achatsarticles/liste';

/**
 * Article interne r1 : a1 a baissé (−12 €), a2 coûte 250 € de plus ; r3 (« Vis inox ») : a3 et a4 n'ont pas bougé (0 €). a5 : un seul achat ; a6 : premier achat dans l'année ; a7 : aucun achat.
 * Depuis l'année d'avant : a2 seul a un montant (520 €). `sansA2` : a2 n'a aucun achat depuis le 1er janvier.
 */
const CARTES = ({ sansA2 = false } = {}) => {
  const t = DONNEES();
  t.articles_reference.push({ id: 'r3', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true });
  t.rapprochements_articles.push({ article_fournisseur_id: 'a3', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false },
    { article_fournisseur_id: 'a4', article_reference_id: 'r3', coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.v_carnets_hausses = [coutArticle('a1', AN, -12, -2, { depense_ht: 600 }), sansA2 ? coutArticle('a2', AN, null, null) : coutArticle('a2', AN, 250, 10, { depense_ht: 2500 }), coutArticle('a3', AN, 0, 0), coutArticle('a4', AN, 0, 0),
    coutArticle('a5', AN, null, null, { etat: 'un_seul_achat' }), coutArticle('a6', AN, 40, 4, { etat: 'premier_achat', reference_date: `${AN}-03-05` }), coutArticle('a7', AN, null, null),
    coutArticle('a2', AVANT, 520, 21)];
  return t;
};

async function ouvrir(page, options = {}, route = ROUTE) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await installerFausseBase(page, options);
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await deplierTout(page);
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
}
const ligne = (page, id) => page.locator(`tr[data-article="${id}"]`);
const caseCout = (page, id, annee = AN) => ligne(page, id).locator(`td.col-cout[data-annee="${annee}"]`);
const caseInterne = (page, id, annee = AN) => page.locator(`tr[data-association="${id}"] [data-role="cout-association"][data-annee="${annee}"]`);
const ordre = (page) => page.locator('tr[data-article]').evaluateAll((trs) => trs.map((t) => t.dataset.article));
const entete = (page, annee = AN) => page.locator(`th[data-colonne="${colonneCout(annee)}"]`);
const cliquerEntete = (page, annee = AN) => entete(page, annee).locator('button.tri').click();
const montantVisible = (page, id) => expect(caseCout(page, id).locator('[data-role="cout-montant"]')).toBeVisible();
const lecturesDe = (page, nom) => page.evaluate((n) => window.__base.etat.lectures.filter((x) => x === n).length, nom);
const raison = (loc) => loc.locator('button[data-role="info"] [role="tooltip"]');

test('SU1 les colonnes « Coût de la hausse » : « … » pendant la lecture, puis « 250 € · +10 % » et la baisse en vert « −12 € · −2 % (baisse) » ; la liste et son ordre sont ceux d’avant', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES(), retardsLecture: { v_carnets_hausses: 'tenue' } });
  for (const annee of [AN, AVANT]) {
    await expect(entete(page, annee).locator('button.tri')).toContainText('Coût de la hausse');
    await expect(entete(page, annee).locator('[data-role="cout-sous-titre"]')).toHaveText(`depuis le ${jourCourt(annee)}`);
  }
  await expect(caseCout(page, 'a2').locator('[data-role="cout-lecture"]')).toBeVisible(); // la liste est déjà là, le coût se lit à part
  await expect(page.locator('th', { hasText: /Surcoût|Hausse sur un an/ })).toHaveCount(0);
  const avant = await ordre(page);
  await page.evaluate(() => window.__liberer('v_carnets_hausses'));
  await montantVisible(page, 'a2');
  expect(await texteCase(caseCout(page, 'a2'))).toBe('250 € · +10 %');
  expect(await texteCase(caseCout(page, 'a2', AVANT))).toBe('520 € · +21 %');
  expect(await texteCase(caseCout(page, 'a1'))).toBe('−12 € · −2 % (baisse)');
  await expect(caseCout(page, 'a1').locator('.cout-baisse')).toHaveCount(1);
  await expect(caseCout(page, 'a2').locator('.cout-baisse')).toHaveCount(0);
  expect(await ordre(page)).toEqual(avant); // lire le coût ne bouge aucune ligne
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, '1-colonne');
});

test('SU2 tri : un clic = du plus grand au plus petit, un second clic = l’inverse ; les valeurs absentes restent en dernier', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a2');
  await cliquerEntete(page);
  await expect(entete(page)).toHaveAttribute('aria-sort', 'descending');
  await expect(entete(page, AVANT)).toHaveAttribute('aria-sort', 'none');
  const desc = await ordre(page);
  expect(desc.slice(0, 3)).toEqual(['a2', 'a1', 'a6']); // article interne r1 (238 €) : 250 € puis −12 € ; puis r2 (40 €)
  expect(desc[3]).toBe('a5'); // le second de r2, sans chiffre
  expect(desc.slice(4, 6).sort()).toEqual(['a3', 'a4']); // les deux à 0 €
  expect(desc[6]).toBe('a7'); // sans chiffre : en dernier
  await capturer(page, info, '2-tri-decroissant');
  await cliquerEntete(page);
  await expect(entete(page)).toHaveAttribute('aria-sort', 'ascending');
  const asc = await ordre(page);
  expect(asc).toHaveLength(7); // aucune ligne perdue
  expect(asc.slice(0, 2).sort()).toEqual(['a3', 'a4']);
  expect(asc.slice(2)).toEqual(['a6', 'a5', 'a1', 'a2', 'a7']); // sans chiffre : toujours en dernier, dans l'article interne comme dans la liste
});

test('SU3 donnée manquante : « – ⓘ » avec sa raison (un seul achat, aucun achat) ; premier achat : le montant et l’explication ; aucune ligne ne disparaît', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES({ sansA2: true }) });
  await montantVisible(page, 'a1');
  await expect(caseCout(page, 'a5').locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(raison(caseCout(page, 'a5'))).toHaveText(`Un seul achat depuis le ${jourCourt(AN)} : pas de hausse à mesurer`);
  await expect(raison(caseCout(page, 'a7'))).toHaveText(`Aucun achat depuis le ${jourCourt(AN)} : rien à compter.`);
  expect(await texteCase(caseCout(page, 'a6'))).toMatch(/^40 € · \+4 %/);
  await expect(raison(caseCout(page, 'a6'))).toHaveText(`Premier achat le 05/03/${String(AN).slice(2)} : pas de prix avant cette date.`);
  const a2 = caseCout(page, 'a2').locator('[data-role="donnee-manquante"]');
  await expect(a2).toHaveText('–', { useInnerText: true });
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await a2.locator('button[data-role="info"]').click();
  await capturer(page, info, '3-donnee-manquante');
});

test('SU4 lecture en échec : « – ⓘ » partout, la liste reste, « Réessayer » relit seulement le coût des hausses', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la vue des coûts répond une erreur exprès' });
  await ouvrir(page, { tables: CARTES(), pannes: ['v_carnets_hausses'] });
  await expect(page.locator('[data-role="bandeau-cout"]')).toContainText('Le coût des hausses n\'a pas pu être lu. Réessaie.');
  await expect(page.locator(`td.col-cout[data-annee="${AN}"] [data-role="donnee-manquante"]`)).toHaveCount(10); // 7 articles + les 3 articles internes
  await expect(raison(caseCout(page, 'a1'))).toHaveText('Le coût des hausses n\'a pas pu être lu. Réessaie.');
  await expect(page.locator('tr[data-article]')).toHaveCount(7);
  await capturer(page, info, '4-couts-non-lus');
  const articles = await lecturesDe(page, 'articles_fournisseur');
  await page.evaluate(() => window.__corrigerPannes());
  await page.locator('[data-action="reessayer-cout"]').click();
  await montantVisible(page, 'a2');
  await expect(page.locator('[data-role="bandeau-cout"]')).toHaveCount(0);
  expect(await lecturesDe(page, 'articles_fournisseur')).toBe(articles);
});

test('SU5 vue « Rapprochés » : la ligne de l’article interne porte la somme et la moyenne pondérée, deux articles internes se trient dans l’ordre réel du tri', async ({ page }, info) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a2');
  await page.locator('[data-filtre="valide"]').click();
  await expect(caseInterne(page, 'r1').locator('[data-role="cout-montant"]')).toBeVisible();
  expect(await texteCase(caseInterne(page, 'r1'))).toBe('238 € · +7,7 %'); // 250 − 12 ; (2500 × 10 − 600 × 2) / 3100
  expect(await texteCase(caseInterne(page, 'r1', AVANT))).toMatch(/^520 € · \+21 % · 1 sans calcul/);
  expect(await texteCase(caseInterne(page, 'r3'))).toBe('0 € · 0 %');
  const internes = () => page.locator('tr[data-association]').evaluateAll((trs) => trs.map((t) => t.dataset.association));
  await cliquerEntete(page);
  await expect(entete(page)).toHaveAttribute('aria-sort', 'descending');
  expect(await internes()).toEqual(['r1', 'r3']);
  await capturer(page, info, '5-groupe-total');
  await cliquerEntete(page);
  expect(await internes()).toEqual(['r3', 'r1']); // l'inverse
});

test('SU6 le fichier exporté porte les deux dates (montant et pourcentage exacts) et la raison quand elles manquent', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a2');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu).toContain(`;${[AN, AVANT].flatMap((a) => [`${libelleCout(a)} (€)`, `${libelleCout(a)} (%)`]).join(';')};Remarque coût de la hausse`);
  expect(contenu).toMatch(/Planche sapin 27x200;[^\r\n]*;250;10;520;21;;[^\r\n]*\r?\n/);
  expect(contenu).toMatch(/Colle bois;[^\r\n]*;;;;;[^\r\n]*Un seul achat depuis le/);
  expect(contenu).not.toMatch(/Surcoût|Hausse sur un an/);
});

test('SU7 vrai zéro (prix qui n’a pas bougé) : « 0 € · 0 % » pour chaque article et pour l’article interne, jamais « – »', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() });
  await montantVisible(page, 'a3');
  for (const id of ['a3', 'a4']) expect(await texteCase(caseCout(page, id))).toBe('0 € · 0 %');
  await page.locator('[data-filtre="valide"]').click();
  expect(await texteCase(caseInterne(page, 'r3'))).toBe('0 € · 0 %');
});

test('SU8 rapprocher puis enregistrer : le nouvel article interne a sa somme sans recharger la page, aucun « … » ne revient', async ({ page }) => {
  await ouvrir(page, { tables: { ...DONNEES(), v_carnets_hausses: [coutArticle('a2', AN, 250, 10), coutArticle('a3', AN, 300, 10), coutArticle('a4', AN, 100, 10)] } });
  await montantVisible(page, 'a2');
  await page.evaluate(() => {
    window.__vuLecture = false;
    new MutationObserver(() => { if (document.querySelector('[data-role="cout-lecture"]')) window.__vuLecture = true; }).observe(document.body, { childList: true, subtree: true });
  });
  await ligne(page, 'a3').locator('input[type=checkbox]').check();
  await ligne(page, 'a4').locator('input[type=checkbox]').check();
  await page.locator('[data-action="ouvrir-association"]').click();
  await expect(page.locator('.dialogue-association')).toBeVisible();
  await page.locator('[data-role="assoc-coef"]').nth(1).fill('2'); // C3-2b : contenu 2 → coefficient 0,5
  await page.locator('[data-action="assoc-enregistrer"]').click();
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await deplierTout(page); // le nouvel article interne arrive replié
  await montantVisible(page, 'a3');
  expect(await texteCase(caseInterne(page, 'r101'))).toBe('400 € · +10 %');
  expect(await texteCase(caseCout(page, 'a2'))).toBe('250 € · +10 %'); // les autres chiffres n'ont pas bougé
  expect(await page.evaluate(() => window.__vuLecture)).toBe(false);
});

test('SU9 un ancien lien (tri « surcout » ou « hausse ») s’ouvre sans erreur, avec le tri de départ', async ({ page }) => {
  await ouvrir(page, { tables: CARTES() }, `${ROUTE}?tri=surcout&sens=desc`);
  await montantVisible(page, 'a2');
  for (const annee of [AN, AVANT]) await expect(entete(page, annee)).toHaveAttribute('aria-sort', 'none');
});

test('SU10 base sans les carnets : chaque case dit que le calcul n’est pas installé, la liste reste entière, pas de « Réessayer »', async ({ page }) => {
  await ouvrir(page, { tables: DONNEES() });
  await expect(caseCout(page, 'a1').locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(page.locator('[data-action="reessayer-cout"]')).toHaveCount(0);
});

test('SU11 une date plus ancienne calculée dans la base s’ajoute au menu « Colonnes », décochée ; cochée, elle s’affiche', async ({ page }, info) => {
  const t = CARTES(); t.v_carnets_hausses.push(coutArticle('a2', AN - 2, 900, 30));
  await ouvrir(page, { tables: t });
  await montantVisible(page, 'a2');
  await expect(entete(page, AN - 2)).toHaveCount(0);
  // Seules les dates affichées sont lues ; le fichier exporté porte quand même la date cachée.
  const lues = () => page.evaluate(() => window.__base.etat.lectures.filter((x) => x === 'v_carnets_hausses').length);
  expect(await lues()).toBe(3);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  expect(await readFile(await fichier.path(), 'utf8')).toMatch(/Planche sapin 27x200;[^\r\n]*;250;10;520;21;900;30;/);
  await page.locator('[data-action="colonnes"]').click();
  await page.getByRole('dialog').locator(`input[data-colonne="${colonneCout(AN - 2)}"]`).check();
  await capturer(page, info, '11-menu-colonnes');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(entete(page, AN - 2)).toBeVisible();
  await expect(caseCout(page, 'a2', AN - 2).locator('[data-role="cout-montant"]')).toBeVisible(); // lue quand on la coche
  expect(await texteCase(caseCout(page, 'a2', AN - 2))).toBe('900 € · +30 %');
});
