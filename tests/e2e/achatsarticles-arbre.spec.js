// « Tous les articles » en tableau à déplier. Un test par critère (le nom commence par son numéro). Base simulée, articles et montants inventés ; ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, cocherFiltre } from './outils.js';
import { FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { premiereLigneVisible } from './_premiere-ligne.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-arbre/', import.meta.url));
const capturer = (page, nom) => page.locator('.page-rapprochements').screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

/** r1 « Planche sapin 27 » : a1 (10 €, le moins cher) et a2 (12 €, ≈ 250 € en trop) ; r3 « Vis inox 4x40 » : a3 et a4 ; r4 : a7 « Sans équivalent » ; a5 et a6 : suggestion de l'IA. */
const TABLES = () => {
  const t = DONNEES();
  t.articles_reference.push({ id: 'r3', nom: 'Vis inox 4x40', unite_reference: 'u', actif: true }, { id: 'r4', nom: 'Pointe', unite_reference: 'kg', actif: true });
  const lien = (a, r) => ({ article_fournisseur_id: a, article_reference_id: r, coefficient: 1, valide_le: T0, valide_par: 'Essai', suggere_par_ia: false });
  t.rapprochements_articles.push(lien('a3', 'r3'), lien('a4', 'r3'), lien('a7', 'r4'));
  const carte = (id, ref, prix, moins = null, surcout = null) => ({ article_fournisseur_id: id, periode_mois: 12, article_reference_id: ref, article_moins_cher_id: moins, surcout_an: surcout, prix_dernier: prix });
  t.v_hausses_cartes = [carte('a1', 'r1', 10), carte('a2', 'r1', 12, 'a1', 247), carte('a3', 'r3', 30, 'a4', 40), carte('a4', 'r3', 25)];
  const poids = (id, ht, p) => ({ article_fournisseur_id: id, achete_ht_12_mois: ht, nb_factures_12_mois: ht ? 1 : 0, poids: p });
  t.v_td_articles_poids = [poids('a1', 1000, 'A'), poids('a2', 600, 'A'), poids('a3', 300, 'A'), poids('a4', 200, 'A'), poids('a5', 150, 'A'), poids('a6', 100, 'A'), poids('a7', 5000, 'A')];
  return t;
};

async function ouvrir(page, options = {}) {
  await page.setViewportSize({ width: 1180, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables: TABLES(), ...options });
  await connecter(page, undefined, { route: options.route ?? 'achatsarticles/liste' });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await expect(page.locator('.tableau-arbre')).toBeVisible();
}
const groupe = (page, id) => page.locator(`tr.ligne-association[data-association="${id}"]`);
const article = (page, id) => page.locator(`tr[data-article="${id}"]`);
const triangle = (page, id) => page.locator(`[data-deplier="${id}"]`);
/** Les lignes dans l'ordre : « g:r1 » (article interne), « e:a1 » (dépliée), « a:a5 » (simple). */
const ordre = (page) => page.locator('.tableau-arbre tbody tr').evaluateAll((l) => l.map((t) => (t.classList.contains('ligne-association') ? `g:${t.dataset.association}` : `${t.dataset.parent ? 'e' : 'a'}:${t.dataset.article}`)));
const espaces = (t) => t.replace(/\s+/g, ' ').trim();
const entete = (page, colonne) => page.locator(`th[data-colonne="${colonne}"] button.tri`);

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('1 un article interne de 2 = une seule ligne repliée : « 2 fournisseurs », total acheté, prix du moins cher au plus cher', async ({ page }) => {
  await ouvrir(page);
  const r1 = groupe(page, 'r1');
  await expect(r1.locator('td[data-libelle="Fournisseurs"]')).toHaveText('2 fournisseurs');
  await expect(r1.locator('td[data-libelle="Fournisseurs"]')).toHaveAttribute('title', 'Bois du Sud, Fer et Fils');
  expect(espaces(await r1.locator('.texte-achete').innerText())).toBe('1 600,00 €');
  expect(espaces(await r1.locator('[data-role="prix-association"]').innerText())).toBe('10,00 € – 12,00 € / unité');
  await expect(r1.locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(article(page, 'a1')).toHaveCount(0);
  await expect(article(page, 'a2')).toHaveCount(0);
  await expect(page.locator('.tableau-arbre thead th[data-colonne="article"] .tri')).toHaveText('Article');
  await premiereLigneVisible(page, page.locator('.tableau-arbre'), 'Tous les articles');
  await capturer(page, '1-replie');
});

test('2 le triangle seul déplie et replie, au clavier aussi ; « le moins cher » et le surcoût sur les lignes dépliées', async ({ page }) => {
  await ouvrir(page);
  await expect(triangle(page, 'r1')).toHaveAttribute('aria-expanded', 'false');
  await triangle(page, 'r1').focus();
  await page.keyboard.press('Enter');
  await expect(triangle(page, 'r1')).toHaveAttribute('aria-expanded', 'true');
  await expect(triangle(page, 'r1')).toBeFocused();
  await expect(article(page, 'a1').locator('[data-role="moins-cher"]')).toHaveText('le moins cher');
  await expect(article(page, 'a2').locator('[data-role="moins-cher"]')).toHaveCount(0);
  await expect(article(page, 'a2').locator('[data-role="surcout-montant"]')).toContainText('250');
  await expect(article(page, 'a1').locator('td[data-libelle="Rapprochement"]')).toHaveText('');
  await expect(page.locator('.dialogue-association')).toHaveCount(0);
  await capturer(page, '2-deplie');
  await page.keyboard.press('Space');
  await expect(article(page, 'a1')).toHaveCount(0);
});

test('3 un article non regroupé a sa ligne sans triangle ; « Sans équivalent » porte le nom de l’article interne ; une suggestion n’est jamais rangée sous un parent', async ({ page }) => {
  await ouvrir(page);
  await expect(article(page, 'a5').locator('[data-deplier]')).toHaveCount(0);
  await expect(article(page, 'a5').locator('.pastille-rapprochement')).toContainText('À valider');
  await expect(article(page, 'a7').locator('.cellule-nom')).toHaveText('Pointe');
  await expect(article(page, 'a7')).toContainText('Pointe tête plate');
  await expect(article(page, 'a7').locator('.pastille-rapprochement')).toHaveText('Sans équivalent');
  await expect(article(page, 'a7').locator('td.col-surcout [data-role="info"]')).toHaveAttribute('aria-label', /n’a qu’un article validé/);
});

test('4 cocher l’article interne coche tous ses articles ; la barre dit le bon nombre ; case partielle', async ({ page }) => {
  await ouvrir(page);
  const parent = groupe(page, 'r1').locator('input[type=checkbox]');
  await parent.check();
  await expect(page.locator('.baa-texte')).toHaveText('2 articles cochés : 2 déjà dans un article interne');
  await triangle(page, 'r1').click();
  await expect(article(page, 'a1').locator('input[type=checkbox]')).toBeChecked();
  await article(page, 'a2').locator('input[type=checkbox]').uncheck();
  expect(await parent.evaluate((c) => [c.checked, c.indeterminate])).toEqual([false, true]);
  await article(page, 'a5').locator('input[type=checkbox]').check();
  await expect(page.locator('[data-action="ouvrir-association"]')).toContainText('Ajouter à l’article interne');
  await capturer(page, '4-coche-partielle');
  await groupe(page, 'r3').locator('input[type=checkbox]').check();
  await expect(page.locator('.baa-aide')).toContainText('Tu as coché plusieurs articles internes');
});

test('5 tri par prix, acheté et surcoût : les lignes dépliées restent sous leur article interne, triées entre elles', async ({ page }) => {
  await ouvrir(page);
  await expect(groupe(page, 'r1').locator('[data-role="surcout-montant"]')).toBeVisible();
  await triangle(page, 'r1').click();
  const sousR1 = async (attendu) => { const o = await ordre(page); const i = o.indexOf('g:r1'); expect(o.slice(i + 1, i + 3)).toEqual(attendu); };
  await entete(page, 'achete').click(); // départ « Poids € » : Acheté décroissant ; un clic = croissant
  await sousR1(['e:a2', 'e:a1']);
  await entete(page, 'prix').click();
  await sousR1(['e:a2', 'e:a1']);
  await entete(page, 'prix').click();
  await sousR1(['e:a1', 'e:a2']);
  await entete(page, 'surcout').click();
  await sousR1(['e:a2', 'e:a1']);
  expect((await ordre(page))[0]).toBe('g:r1');
});

test('6 filtre « Fournisseur » et recherche : l’article interne est montré, ouvert, avec tous ses articles (hors filtre grisés) ; ses totaux restent entiers', async ({ page }) => {
  await ouvrir(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un article' });
  await recherche.fill('27x200');
  await expect(triangle(page, 'r1')).toHaveAttribute('aria-expanded', 'true');
  expect(await ordre(page)).toEqual(['g:r1', 'e:a1', 'e:a2']);
  await expect(article(page, 'a1').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a2').locator('[data-role="hors-filtre"]')).toHaveCount(0);
  expect(espaces(await groupe(page, 'r1').locator('.texte-achete').innerText())).toBe('1 600,00 €');
  await capturer(page, '6-recherche');
  await triangle(page, 'r1').click(); // la personne peut refermer
  await expect(article(page, 'a2')).toHaveCount(0);
  await recherche.fill('');
  await expect(triangle(page, 'r3')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('[data-action="ouvrir-filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Fer et Fils' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  expect(await ordre(page)).toEqual(['g:r1', 'e:a1', 'e:a2', 'g:r3', 'e:a3', 'e:a4']);
  await expect(page.locator('.ligne-hors-filtre')).toHaveCount(2);
});

test('7 « Rapprochés » : les articles internes à déplier et les « Sans équivalent », même nombre sur la pastille, filtre « Article interne / Sans équivalent »', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-filtre="valide"] .filtre-rapide-nombre')).toHaveText('5');
  await page.locator('[data-filtre="valide"]').click();
  expect((await ordre(page)).sort()).toEqual(['a:a7', 'g:r1', 'g:r3']);
  await expect(page.locator('[data-action="colonnes"]')).toBeEnabled();
  await capturer(page, '7-rapproches');
  await page.locator('th[data-colonne="rapprochement"] button:not(.tri)').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Sans équivalent' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  expect(await ordre(page)).toEqual(['a:a7']);
});

test('8 et 9 clic sur l’article interne ou sur un article : le bon onglet ; au retour, les mêmes lignes sont dépliées', async ({ page }) => {
  await ouvrir(page, { ancienne: false });
  await triangle(page, 'r1').click();
  await article(page, 'a2').locator('.lien-ligne').click();
  await expect(page).toHaveURL(/achatsarticles\/article\/r1/);
  await page.goBack();
  await expect(triangle(page, 'r1')).toHaveAttribute('aria-expanded', 'true');
  await expect(triangle(page, 'r3')).toHaveAttribute('aria-expanded', 'false');
  await groupe(page, 'r3').locator('.lien-ligne').click();
  await expect(page).toHaveURL(/achatsarticles\/article\/r3/);
});

test('10 export : une ligne par article fournisseur, que les articles internes soient repliés ou non', async ({ page }) => {
  await ouvrir(page);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const lignes = (await readFile(await fichier.path(), 'utf8')).trim().split('\r\n');
  expect(lignes.length).toBe(8);
  expect(lignes[0]).toContain('Fournisseur;Référence;Désignation');
  expect(lignes.join('\n')).toContain('Planche sapin 27x200');
});

test('11 une colonne cachée par « Colonnes » l’est aux deux niveaux, aussi avec « Rapprochés »', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  await page.locator('[data-action="colonnes"]').click();
  await page.locator('.dialogue-colonnes input[data-colonne="fournisseur"]').uncheck();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  const sans = async () => {
    await expect(page.locator('.tableau-arbre th[data-colonne="fournisseur"]')).toHaveCount(0);
    await expect(groupe(page, 'r1').locator('td[data-libelle="Fournisseurs"]')).toHaveCount(0);
    await expect(article(page, 'a1').locator('td[data-libelle="Fournisseur"]')).toHaveCount(0);
  };
  await sans();
  await page.locator('[data-filtre="valide"]').click();
  await sans();
  await capturer(page, '11-colonne-cachee');
});

test('I9 adresse d’un seul article : son article interne ouvert avec la seule ligne voulue', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/a2' });
  expect(await ordre(page)).toEqual(['g:r1', 'e:a2']);
  await capturer(page, 'I9-un-seul-article');
});

test('cas d’erreur : surcoûts illisibles : le bandeau, « – ⓘ » partout, « le moins cher » reste dit, il vient des prix affichés', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond une erreur exprès' });
  await ouvrir(page, { pannes: ['v_hausses_cartes'] });
  await expect(page.locator('[data-role="surcout-panne"]')).toBeVisible();
  await triangle(page, 'r1').click();
  await expect(article(page, 'a1').locator('[data-role="moins-cher"]')).toHaveCount(1);
  await capturer(page, 'E-surcouts-illisibles');
});

test('classes mélangées : « Poids € : A » de départ montre l’article interne entier, la classe B grisée « hors filtre » ; le cocher la montre ; l’export ne la prend pas', async ({ page }) => {
  const tables = TABLES();
  tables.v_td_articles_poids.find((p) => p.article_fournisseur_id === 'a2').poids = 'B';
  await ouvrir(page, { tables });
  await expect(page.locator('[data-filtre="poids"], .filtre-rapide, button', { hasText: 'Poids € : A' }).first()).toBeVisible();
  await expect(article(page, 'a2')).toHaveCount(0); // replié
  await groupe(page, 'r1').locator('input[type=checkbox]').check();
  await expect(article(page, 'a2')).toBeVisible(); // jamais cochée sans être vue
  await expect(article(page, 'a2').locator('input[type=checkbox]')).toBeChecked();
  await expect(article(page, 'a2')).toHaveClass(/ligne-hors-filtre/);
  await expect(article(page, 'a2').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a1')).not.toHaveClass(/ligne-hors-filtre/);
  await expect(page.locator('.baa-texte')).toContainText('2 articles cochés');
  await capturer(page, 'H-hors-filtre');
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-articles"]').click()]);
  const texte = await readFile(await fichier.path(), 'utf8');
  expect(texte).toContain('Planche sapin 27 mm');
  expect(texte).not.toContain('27x200');
});

test('« Rapprochés » : le filtre « Prix » porte sur le prix affiché (ramené), et le tri « Rapprochement » sur le nombre d’articles', async ({ page }) => {
  const tables = TABLES();
  tables.rapprochements_articles.find((r) => r.article_fournisseur_id === 'a2').coefficient = 0.5; // 12 € facturés, 6 € ramenés
  await ouvrir(page, { tables });
  await page.locator('[data-filtre="valide"]').click();
  await page.locator('th[data-colonne="prix"] button:not(.tri)').click();
  await page.getByRole('dialog').locator('[data-groupe="prix"] input').nth(1).fill('7');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await triangle(page, 'r1').click();
  expect((await ordre(page)).filter((l) => l !== 'g:r3' && l !== 'a:a7')).toEqual(['g:r1', 'e:a1', 'e:a2']);
  await expect(article(page, 'a1')).toHaveClass(/ligne-hors-filtre/);
  await expect(article(page, 'a2')).not.toHaveClass(/ligne-hors-filtre/);
  await expect(article(page, 'a2').locator('[data-role="prix-article"]')).toContainText('6,00 €');
  await expect(article(page, 'a2').locator('[data-role="prix-facture"]')).toContainText('12,00');
  await expect(article(page, 'a2').locator('[data-role="moins-cher"]')).toHaveCount(1);
});

test('U6 un prix dit son unité : « 10,00 € / unité » sur un article validé', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  const prixA1 = article(page, 'a1').locator('[data-role="prix-article"]');
  await expect(prixA1).toBeVisible();
  expect(espaces(await prixA1.innerText())).toContain('10,00 € / unité');
  await expect(prixA1.locator('[data-role="prix-unite"]').first()).toBeVisible();
  await capturer(page, 'U6-prix-unite');
});

test('U7 un ⓘ sur l’en-tête « Acheté » explique les pastilles A, B, C', async ({ page }) => {
  await ouvrir(page);
  const info = page.locator('th[data-colonne="achete"] button.bouton-info');
  await expect(info).toHaveCount(1);
  await info.click();
  await expect(page.locator('th[data-colonne="achete"] [data-role="info-poids"]')).toHaveText('A : les articles qui font ensemble 80 % de tes achats. B : les 15 % suivants. C : le reste.');
  await expect(page.locator('th[data-colonne="achete"] button[data-action="filtrer-colonne"]')).toHaveCount(1); // l'entonnoir reste là
  await capturer(page, 'U7-info-poids');
});
