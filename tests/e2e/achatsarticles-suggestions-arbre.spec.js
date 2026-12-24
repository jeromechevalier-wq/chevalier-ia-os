// Les suggestions de l'IA dans l'arbre « Tous les articles » (brief du 14/12/2026) : un article interne PROPOSÉ (aucun article validé) est une ligne parent dépliable, ses articles
// fournisseurs dessous (texte atténué, « À valider », Accepter / Refuser) ; une suggestion d'un article interne déjà validé est rangée DANS son groupe (dessin du 06/12/2026).
// Un test par point (le nom commence par son numéro), une capture par point. Base simulée, articles et montants inventés ; ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, masquerMenu } from './outils.js';
import { FICHE, DONNEES, T0, installerFausseBase } from './_faux-base-articles.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { AN, coutArticle } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsarticles-suggestions-arbre/', import.meta.url));
const capturer = (page, nom) => page.locator('.page-rapprochements').screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

/**
 * r1 « Planche sapin 27 » : a1 (10 €) et a2 (12 €) validés + a8 (9 €, suggestion de l'IA) ; r2 « Colle à bois » : a5 et a6, deux suggestions ;
 * r5 « Peinture façade » : a9 (40 €), a10 (44 €), a11 (38 €, le moins cher), trois suggestions, aucun article validé.
 */
const TABLES = ({ nomR5 = 'Peinture façade', prixA8 = 9 } = {}) => {
  const t = DONNEES();
  const f = (id, fournisseur_id, designation, reference = null) => ({ id, fournisseur_id, reference, designation, unite: 'u', created_at: T0 });
  t.articles_fournisseur.push(f('a8', 'f3', 'Planche sapin brut 27 mm', 'MP27B'), f('a9', 'f1', 'Peinture façade blanche 10 L', 'PF10'), f('a10', 'f2', 'Peinture façade mate 10 L'), f('a11', 'f3', 'Peinture extérieure 10 L', 'PE10'));
  t.articles_reference.push({ id: 'r5', nom: nomR5, unite_reference: 'u', actif: true });
  const sugg = (a, r, c = 1) => ({ article_fournisseur_id: a, article_reference_id: r, coefficient: c, valide_le: null, valide_par: null, suggere_par_ia: true });
  t.rapprochements_articles.push(sugg('a8', 'r1'), sugg('a9', 'r5'), sugg('a10', 'r5'), sugg('a11', 'r5'));
  const ligne = (id, a, ht) => ({ id, article_fournisseur_id: a, quantite: 1, montant_ht: ht, facture_id: 'fa1' });
  t.lignes_facture.push(ligne('l8', 'a8', prixA8), ligne('l9', 'a9', 40), ligne('l10', 'a10', 44), ligne('l11', 'a11', 38));
  const carte = (id, ref, prix, moins = null, surcout = null) => ({ article_fournisseur_id: id, periode_mois: 12, article_reference_id: ref, article_moins_cher_id: moins, surcout_an: surcout, prix_dernier: prix });
  t.v_hausses_cartes = [carte('a1', 'r1', 10), carte('a2', 'r1', 12, 'a1', 247)];
  t.v_carnets_hausses = [coutArticle('a1', AN, 0, 0), coutArticle('a2', AN, 250, 10), coutArticle('a8', AN, null, null), ...['a9', 'a10', 'a11'].map((a) => coutArticle(a, AN, null, null, { etat: 'un_seul_achat' }))];
  const poids = (id, ht, p) => ({ article_fournisseur_id: id, achete_ht_12_mois: ht, nb_factures_12_mois: ht ? 1 : 0, poids: p });
  t.v_td_articles_poids = [poids('a1', 1000, 'A'), poids('a2', 600, 'A'), poids('a5', 150, 'A'), poids('a6', 100, 'A'), poids('a8', 90, 'A'), poids('a9', 400, 'A'), poids('a10', 440, 'A'), poids('a11', 380, 'A')];
  return t;
};

async function ouvrir(page, { route = 'achatsarticles/liste', tables = TABLES(), apresBase = null, ...options } = {}) {
  await page.setViewportSize({ width: 1180, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxPreferences(page, { preferences: [] });
  await installerFausseBase(page, { tables, ...options });
  if (apresBase) await apresBase(page); // après la fausse base : son script d'initialisation passe avant
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Articles', level: 1 })).toBeVisible();
  await expect(page.locator('.tableau-arbre, .etat-vide:not([hidden])').first()).toBeVisible();
}
const groupe = (page, id) => page.locator(`tr.ligne-association[data-association="${id}"]`);
const article = (page, id) => page.locator(`tr[data-article="${id}"]`);
const triangle = (page, id) => page.locator(`[data-deplier="${id}"]`);
const ordre = (page) => page.locator('.tableau-arbre tbody tr').evaluateAll((l) => l.map((t) => (t.classList.contains('ligne-association') ? `g:${t.dataset.association}` : `${t.dataset.parent ? 'e' : 'a'}:${t.dataset.article}`)));
const sansDefilementLateral = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 && [...document.querySelectorAll('.zone-tableau')].every((z) => z.scrollWidth <= z.clientWidth + 1));
const espaces = (t) => t.replace(/\s+/g, ' ').trim();

test.beforeEach(({}, info) => { test.skip(info.project.name === 'telephone', 'ordinateur seulement'); });

test('S1 le filtre « Suggestions IA à valider » montre les articles internes proposés en lignes parents, repliées, dépliables (pas une ligne à plat par article)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  expect((await ordre(page)).sort()).toEqual(['g:r1', 'g:r2', 'g:r5']); // 3 parents, pas 6 lignes à plat
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('6'); // le compteur compte toujours les articles fournisseurs
  await expect(triangle(page, 'r5')).toHaveAttribute('aria-expanded', 'false');
  await expect(groupe(page, 'r5').locator('td[data-libelle="Fournisseurs"]')).toHaveText('3 fournisseurs');
  // Aucun article validé : la seule pastille est « ✨ 3 suggestions » (pas de « Article interne · N » : rien n'est validé).
  await expect(groupe(page, 'r5').locator('.pastilles-ligne > button')).toHaveText(['3 suggestions']);
  await expect(article(page, 'a9')).toHaveCount(0);
  await triangle(page, 'r5').click();
  expect((await ordre(page)).filter((l) => l.startsWith('e:')).sort()).toEqual(['e:a10', 'e:a11', 'e:a9']);
  for (const id of ['a9', 'a10', 'a11']) {
    await expect(article(page, id)).toHaveClass(/ligne-suggestion/);
    await expect(article(page, id).locator('td[data-libelle="Rapprochement"]')).toContainText('À valider');
  }
  await page.setViewportSize({ width: 1400, height: 900 }); // menu affiché (au premier lancement) : tout tient dès 1400 px (24/12/2026)
  expect(await sansDefilementLateral(page)).toBe(true);
  await masquerMenu(page);
  await page.setViewportSize({ width: 1280, height: 900 }); // deux colonnes « Coût de la hausse » (23/12/2026) : menu masqué, tout tient dès 1280 px ; en dessous, le cadre du tableau défile (règle du 08/12)
  expect(await sansDefilementLateral(page)).toBe(true); // la sous-ligne (pastille + 2 boutons) tient dans sa colonne
  await capturer(page, 'S1-parent-deplie');
});

test('S2 le moins cher d’un article interne proposé est marqué « à valider », sur la sous-ligne ET sur la ligne parent repliée ; l’écart du prix compte la suggestion', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  // Ligne parent REPLIÉE : l'écart annoncé « 38 – 44 € » (38 € = la suggestion la moins chère) et le signe « à valider » sont lisibles sans déplier.
  await expect(triangle(page, 'r5')).toHaveAttribute('aria-expanded', 'false');
  expect(espaces(await groupe(page, 'r5').locator('[data-role="prix-association"]').innerText())).toContain('38,00 € – 44,00 €');
  await expect(groupe(page, 'r5').locator('[data-role="moins-cher-a-valider-parent"]')).toHaveText('à valider');
  expect(espaces(await groupe(page, 'r5').locator('.texte-achete').innerText())).toBe('1 220,00 €');
  await triangle(page, 'r5').click();
  await expect(article(page, 'a11').locator('[data-role="moins-cher"]')).toHaveText('le moins cher');
  await expect(article(page, 'a11').locator('[data-role="moins-cher-a-valider"]')).toHaveText('à valider');
  await expect(article(page, 'a9').locator('[data-role="moins-cher"]')).toHaveCount(0);
  // Un seul achat de chaque article : pas de hausse à mesurer : « – ⓘ » et la raison, jamais un faux chiffre.
  await expect(groupe(page, 'r5').locator(`td.col-cout[data-annee="${AN}"] [data-role="info"]`)).toHaveAttribute('aria-label', /Coût de la hausse/);
  await expect(article(page, 'a9').locator(`td.col-cout[data-annee="${AN}"] [data-role="info"]`)).toHaveAttribute('aria-label', /Un seul achat depuis le/);
  await capturer(page, 'S2-moins-cher-a-valider');
});

test('S3 un article interne validé reçoit sa suggestion DANS son groupe : suggestion la moins chère = « à valider » sur le parent, coût des hausses : la somme, la suggestion dite « sans calcul » ; texte atténué, Accepter / Refuser', async ({ page }) => {
  await ouvrir(page);
  const r1 = groupe(page, 'r1');
  await expect(r1.locator('td[data-libelle="Fournisseurs"]')).toHaveText('3 fournisseurs');
  await expect(r1.locator('.pastille-rapprochement')).toHaveText('Article interne · 2');
  await expect(r1.locator('.pastille-suggestions')).toHaveText('1 suggestion');
  expect(espaces(await r1.locator('[data-role="prix-association"]').innerText())).toContain('9,00 € – 12,00 €');
  await expect(r1.locator('[data-role="moins-cher-a-valider-parent"]')).toHaveText('à valider');
  // Le coût des hausses ne dépend pas du moins cher : la somme des articles calculés, et ce qui n'est pas compté.
  expect(espaces(await r1.locator(`td.col-cout[data-annee="${AN}"]`).innerText())).toMatch(/^250 € · .* 1 sans calcul/);
  await triangle(page, 'r1').click();
  const sousR1 = async () => { const o = await ordre(page); const i = o.indexOf('g:r1'); return o.slice(i + 1, i + 4); };
  expect(await sousR1()).toEqual(['e:a1', 'e:a2', 'e:a8']); // les validés d'abord, le bloc des suggestions à la suite
  await expect(article(page, 'a2').locator(`td.col-cout[data-annee="${AN}"]`)).toContainText('250');
  await expect(article(page, 'a8')).toHaveClass(/ligne-suggestion/);
  await expect(article(page, 'a1')).not.toHaveClass(/ligne-suggestion/);
  await expect(article(page, 'a8').locator('[data-role="moins-cher-a-valider"]')).toHaveText('à valider');
  await expect(article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ })).toBeVisible();
  await expect(article(page, 'a8').getByRole('button', { name: /Refuser la suggestion/ })).toBeVisible();
  await expect(article(page, 'a1').getByRole('button', { name: /Accepter/ })).toHaveCount(0);
  await capturer(page, 'S3-groupe-mixte');
  // Mode clair : la même ligne, lisible sur fond clair (couleurs par variables).
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await capturer(page, 'S3-groupe-mixte-mode-clair');
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
});

test('S3b la suggestion est PLUS CHÈRE que le moins cher validé : les validés gardent leur coût des hausses, le parent dit « 1 sans calcul », pas de « à valider » sur le parent', async ({ page }) => {
  await ouvrir(page, { tables: TABLES({ prixA8: 15 }) });
  const r1 = groupe(page, 'r1');
  await expect(r1.locator('[data-role="moins-cher-a-valider-parent"]')).toHaveCount(0);
  await expect(r1.locator(`td.col-cout[data-annee="${AN}"]`)).toContainText('1 sans calcul');
  await triangle(page, 'r1').click();
  await expect(article(page, 'a2').locator(`td.col-cout[data-annee="${AN}"]`)).toContainText('250');
  await expect(article(page, 'a8').locator(`td.col-cout[data-annee="${AN}"] [data-role="info"]`)).toHaveAttribute('aria-label', /Aucun achat depuis le/);
});

test('S3c un seul trait en pointillés, au-dessus du BLOC des suggestions (pas un par suggestion)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  await triangle(page, 'r5').click();
  await expect(page.locator('tr.ligne-suggestion-debut')).toHaveCount(1);
  const trait = (id) => article(page, id).locator('td').first().evaluate((td) => getComputedStyle(td).borderTopStyle);
  const o = (await ordre(page)); const i = o.indexOf('g:r5');
  const [premier, deuxieme] = o.slice(i + 1, i + 3).map((l) => l.slice(2));
  expect(await trait(premier)).toBe('dashed');
  expect(await trait(deuxieme)).not.toBe('dashed');
});

test('S4 le filtre « Suggestions IA à valider » montre le groupe mixte entier (validés grisés « hors filtre ») ; la phrase du haut, le bouton et le compteur du menu comptent les articles fournisseurs', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  await expect(page.locator('[data-filtre="suggere"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-filtre="suggere"] .filtre-rapide-nombre')).toHaveText('6');
  await expect(page.locator('[data-filtre="valide"] .filtre-rapide-nombre')).toHaveText('2');
  await expect(page.locator('.page-rapprochements').first()).toContainText('6 suggestions IA à valider'); // la phrase du haut
  const menu = page.locator('.menu-entree[data-chemin="achatsarticles/liste/suggestions"]');
  await expect(menu).toHaveAttribute('data-compteur', '6'); // le compteur du menu : 6 articles fournisseurs, pas 3 parents
  await triangle(page, 'r1').click();
  const o4 = await ordre(page); const i4 = o4.indexOf('g:r1');
  expect(o4.slice(i4 + 1, i4 + 4)).toEqual(['e:a1', 'e:a2', 'e:a8']);
  await expect(article(page, 'a1').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a8').locator('[data-role="hors-filtre"]')).toHaveCount(0);
  await capturer(page, 'S4-filtre-suggestions');
});

test('S5 EN PRODUCTION (onglets) : un clic sur le parent ou sa pastille ouvre le Rapprochement ; un clic sur une sous-ligne suggestion ouvre l’article lu', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', ancienne: false });
  await groupe(page, 'r5').locator('.lien-ligne').click();
  await expect(page).toHaveURL(/achatsarticles\/rapprochement\//);
  await page.screenshot({ path: `${DOSSIER}S5-clic-parent.png`, animations: 'disabled' });
  await page.goBack();
  await expect(triangle(page, 'r5')).toBeVisible();
  await groupe(page, 'r5').locator('.pastilles-ligne > button').click();
  await expect(page).toHaveURL(/achatsarticles\/rapprochement\//);
  await page.goBack();
  await triangle(page, 'r5').click();
  await article(page, 'a9').locator('.lien-ligne').click();
  await expect(page).toHaveURL(/achatsarticles\/seul\/a9/); // l'article lu, pas le Rapprochement
  await page.goBack();
  if ((await triangle(page, 'r5').getAttribute('aria-expanded')) === 'false') await triangle(page, 'r5').click(); // le dépli est gardé au retour
  await article(page, 'a9').locator('td.cellule-pastille button').first().click(); // la pastille « À valider » de la sous-ligne = le clic de la sous-ligne
  await expect(page).toHaveURL(/achatsarticles\/seul\/a9/);
});

test('S5b ancienne façon (fenêtre) : le parent ouvre la fenêtre de TOUT l’article interne, la sous-ligne ne montre que son article', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', ancienne: true });
  await groupe(page, 'r5').locator('.lien-ligne').click();
  await expect(page.locator('.dialogue-association tr[data-article]')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await triangle(page, 'r5').click();
  await article(page, 'a9').locator('.lien-ligne').click();
  await expect(page.locator('.dialogue-association tr[data-article]')).toHaveCount(1);
});

test('S6 cas vide : aucune suggestion, le filtre « Suggestions IA à valider » ne montre aucun parent et dit la phrase habituelle', async ({ page }) => {
  const tables = DONNEES();
  tables.rapprochements_articles = tables.rapprochements_articles.filter((r) => r.valide_le);
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', tables });
  await expect(page.locator('tr.ligne-association')).toHaveCount(0);
  await expect(page.locator('.page-rapprochements')).toContainText('Aucun article ne correspond à ta recherche ou à tes filtres.');
  await capturer(page, 'S6-cas-vide');
});

test('S7 nom proposé absent : « – ⓘ » avec la raison, la ligne reste là', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions', tables: TABLES({ nomR5: '' }) });
  const nom = groupe(page, 'r5').locator('td[data-libelle="Article interne"]');
  await expect(nom).toContainText('–');
  await expect(nom.locator('[data-role="info"]')).toHaveAttribute('aria-label', /Nom non renseigné/);
  await expect(triangle(page, 'r5')).toBeVisible();
  await capturer(page, 'S7-nom-absent');
});

test('S8 la recherche trouve un article interne proposé par un de ses articles et le garde entier ; le tri déplace les groupes entiers (plusieurs groupes), chaque parent suivi de ses enfants', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  // Plusieurs groupes : le tri par prix les range par leur prix, et chaque groupe reste d'un seul morceau (son parent, puis SES enfants).
  await page.locator('th[data-colonne="prix"] button.tri').click();
  const parGroupe = async () => { const o = await ordre(page); return o.filter((l) => l.startsWith('g:')); };
  const croissant = await parGroupe();
  expect(croissant.length).toBe(3);
  const bout = croissant.indexOf('g:r5'); // « Peinture façade » (38 – 44 €) : le plus cher, donc à un bout de la liste
  expect([0, 2]).toContain(bout);
  await page.locator('th[data-colonne="prix"] button.tri').click();
  expect((await parGroupe()).indexOf('g:r5')).toBe(2 - bout); // le sens inverse le met à l'autre bout
  await triangle(page, 'r5').click(); await triangle(page, 'r1').click();
  const o = await ordre(page);
  const parent = (e) => o.findIndex((l) => l === e);
  const enfantsDe = (g) => { const i = parent(g); const f = []; for (let k = i + 1; k < o.length && o[k].startsWith('e:'); k += 1) f.push(o[k]); return f.sort(); };
  expect(enfantsDe('g:r5')).toEqual(['e:a10', 'e:a11', 'e:a9']);
  expect(enfantsDe('g:r1')).toEqual(['e:a1', 'e:a2', 'e:a8']);
  // Recherche : un article trouvé garde son groupe entier, déplié.
  await page.getByRole('searchbox', { name: 'Rechercher un article' }).fill('mate');
  await expect(triangle(page, 'r5')).toHaveAttribute('aria-expanded', 'true');
  expect((await ordre(page)).filter((l) => l.startsWith('e:')).sort()).toEqual(['e:a10', 'e:a11', 'e:a9']);
  await expect(article(page, 'a9').locator('[data-role="hors-filtre"]')).toHaveText('hors filtre');
  await expect(article(page, 'a10').locator('[data-role="hors-filtre"]')).toHaveCount(0);
  await capturer(page, 'S8-recherche-et-tri');
});

test('I2 vue « Rapprochés » : le parent d’un groupe mixte garde ses valeurs de VALIDÉS (prix, acheté, fournisseurs) et les filtres jugent sur ces mêmes valeurs', async ({ page }) => {
  await ouvrir(page);
  await page.locator('[data-filtre="valide"]').click();
  const r1 = groupe(page, 'r1');
  expect(espaces(await r1.locator('[data-role="prix-association"]').innerText())).toContain('10,00 € – 12,00 €'); // sans la suggestion à 9 €
  expect(espaces(await r1.locator('.texte-achete').innerText())).toBe('1 600,00 €');
  await expect(r1.locator('td[data-libelle="Fournisseurs"]')).toHaveText('2 fournisseurs');
  await expect(r1.locator('[data-role="moins-cher-a-valider-parent"]')).toHaveCount(0);
  await expect(r1.locator('.pastille-suggestions')).toHaveText('1 suggestion');
  // Coût des hausses : la somme des validés, sans « sans calcul ».
  await expect(r1.locator(`td.col-cout[data-annee="${AN}"]`)).toContainText('250');
  await expect(r1.locator(`td.col-cout[data-annee="${AN}"]`)).not.toContainText('sans calcul');
  await capturer(page, 'I2-rapproches-groupe-mixte');
  // Filtre « Acheté » : la ligne affiche 1 600 € (validés) ; 1 690 € (avec la suggestion) ne doit pas la faire passer.
  const filtrer = async (champs) => {
    await page.locator('[data-action="ouvrir-filtres"]').click();
    const f = page.locator('.dialogue-filtres');
    for (const [etiquette, valeur] of champs) await f.getByLabel(etiquette).fill(valeur);
    await f.getByRole('button', { name: 'Appliquer' }).click();
  };
  await filtrer([['Acheté (12 mois) : de', '1650']]);
  await expect(groupe(page, 'r1')).toHaveCount(0);
  await filtrer([['Acheté (12 mois) : de', '1500']]);
  await expect(groupe(page, 'r1')).toHaveCount(1);
  await filtrer([['Acheté (12 mois) : de', '']]);
  // Filtre « Prix » : la ligne affiche 10 – 12 € ; 9 € (la suggestion) ne doit pas la faire passer.
  await filtrer([['Dernier prix HT : de', '9'], ['Dernier prix HT : à', '9.5']]);
  await expect(groupe(page, 'r1')).toHaveCount(0);
});

test('I3 « Refuser » dans un article interne de 2 suggestions : même confirmation que la fenêtre, les DEUX sont refusées d’un geste (un seul « Annuler »), jamais une suggestion cachée en silence ; « Annuler » du dialogue ne change rien', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r2').click();
  await triangle(page, 'r1').click();
  await article(page, 'a1').locator('input[type=checkbox]').check(); // une case cochée ailleurs : le refus ne la vide pas
  await article(page, 'a5').getByRole('button', { name: /Refuser la suggestion/ }).click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('L’article interne sera défait : les 2 suggestions de l’IA sont refusées. Tu confirmes ?');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(groupe(page, 'r2').locator('.pastilles-ligne > button')).toHaveText(['2 suggestions']); // rien n'a changé
  await article(page, 'a5').getByRole('button', { name: /Refuser la suggestion/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser les 2' }).click();
  await expect(page.locator('tr.ligne-association[data-association="r2"]')).toHaveCount(0); // plus de parent
  for (const id of ['a5', 'a6']) await expect(article(page, id).locator('.pastille-rapprochement')).toHaveText('À rapprocher'); // les DEUX redeviennent libres
  await expect(page.locator('.toast .toast-action, .toast [data-action="toast-action"]')).toHaveCount(1); // UN seul « Annuler »
  await expect(article(page, 'a1')).toHaveClass(/ligne-cochee/); // M1 : la sélection d'ailleurs est gardée
  await capturer(page, 'I3-refuser-groupe-de-2');
});

test('I4 cas d’erreur : le serveur refuse « Accepter » : le message flottant est visible près de l’écran de la personne (pas seulement tout en haut), la ligne reste une suggestion', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée refuse la validation exprès' });
  await ouvrir(page, { refus: { valider_rapprochement: 'La base a refusé la demande.' } });
  await triangle(page, 'r1').click();
  await article(page, 'a8').scrollIntoViewIfNeeded();
  await article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ }).click();
  const message = page.locator('.toast-erreur');
  await expect(message).toContainText('refusé');
  await expect(message).toBeInViewport(); // visible là où est la personne, même en bas d'une longue liste
  await expect(page.locator('p.erreur[role="alert"]:not([hidden])')).toContainText('refusé');
  await expect(article(page, 'a8')).toHaveClass(/ligne-suggestion/);
  await expect(article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ })).toBeEnabled(); // les boutons se rouvrent
  await capturer(page, 'E-accepter-refuse');
});

test('I5 pendant l’enregistrement, les boutons Accepter / Refuser sont grisés (aucun clic perdu en silence) ; ils se rouvrent à la fin', async ({ page }) => {
  await ouvrir(page, { apresBase: (p) => p.addInitScript(() => {
    const acces = window.__accesBase; const f = acces.fetchImpl;
    // Le service tarde à répondre tant que la page n'a pas appelé window.__libererEcriture().
    acces.fetchImpl = (u, i) => (String(u).includes('valider_rapprochement') ? new Promise((ok) => { window.__libererEcriture = () => ok(f(u, i)); }) : f(u, i));
  }) });
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ }).click();
  for (const b of await page.locator('[data-action="accepter-suggestion"], [data-action="refuser-suggestion"]').all()) await expect(b).toBeDisabled();
  await expect(article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ })).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => window.__libererEcriture());
  await expect(groupe(page, 'r1').locator('.pastille-rapprochement')).toHaveText('Article interne · 3');
});

test('M8 cocher le parent d’un article interne proposé coche ses 3 suggestions ; la barre dit « 3 suggestions de l’IA » (jamais « 3 libres »)', async ({ page }) => {
  await ouvrir(page, { route: 'achatsarticles/liste/suggestions' });
  await groupe(page, 'r5').locator('input[data-groupe="r5"]').check();
  await expect(page.locator('.barre-action-articles')).toContainText('3 articles cochés : 3 suggestions de l’IA');
  await expect(page.locator('.barre-action-articles')).not.toContainText('libre');
  await triangle(page, 'r5').click();
  for (const id of ['a9', 'a10', 'a11']) await expect(article(page, id)).toHaveClass(/ligne-cochee/);
});

test('Accepter une suggestion sur sa ligne : l’article devient validé, le groupe se met à jour (« Article interne · 3 »)', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Accepter la suggestion/ }).click();
  await expect(groupe(page, 'r1').locator('.pastille-rapprochement')).toHaveText('Article interne · 3');
  await expect(groupe(page, 'r1').locator('.pastille-suggestions')).toHaveCount(0);
  await expect(article(page, 'a8')).not.toHaveClass(/ligne-suggestion/);
});

test('Refuser une suggestion sur sa ligne (groupe mixte) : elle sort du groupe et redevient libre, avec le bandeau « Annuler », sans confirmation', async ({ page }) => {
  await ouvrir(page);
  await triangle(page, 'r1').click();
  await article(page, 'a8').getByRole('button', { name: /Refuser la suggestion/ }).click();
  await expect(groupe(page, 'r1').locator('td[data-libelle="Fournisseurs"]')).toHaveText('2 fournisseurs');
  await expect(groupe(page, 'r1').locator('.pastille-suggestions')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Annuler' })).toBeVisible();
});
