// La vue « Négociations » de « Prix et hausses » (= « À négocier » + « En discussion »). Un test par critère (le nom commence par le numéro), captures dans captures/vue-negociations/. Ordinateur seulement. Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url));
const ADRESSE = 'tableauachats/tableau/hausses/negociations';
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const phrase = (page) => prix(page).locator('[data-role="phrase-liste"]');
const boutonVue = (page) => prix(page).locator('[data-action="ouvrir-vues"]');
const menuVues = (page) => page.locator('#menu-vues');
const cles = (page) => prix(page).locator('tr[data-groupe]').evaluateAll((els) => els.map((e) => e.dataset.groupe).sort());
const etatDe = (page, groupe) => prix(page).locator(`tr[data-groupe="${groupe}"] td[data-role="etat"]`);
const hash = (page) => page.evaluate(() => location.hash);
const entreeAllumee = (page) => page.locator('.menu .menu-entree[aria-current="page"]');
const compteurNeg = (page) => page.locator('.menu a.menu-entree[data-chemin="achatsfournisseurs/liste/negociations"] [data-role="compteur-menu"]');
const chiffreMenu = (page, n) => expect(compteurNeg(page)).toHaveText(new RegExp(`^${n}${n} `));

async function capture(page, nom, { bas = 40 } = {}) {
  const b = await prix(page).boundingBox();
  const x = Math.max(0, b.x - 8), y = Math.max(0, b.y - 8);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', fullPage: true, clip: { x, y, width: Math.min(page.viewportSize().width - x, b.width + 16), height: b.height + 16 + bas } });
}
async function ouvrir(page, { modes = {}, route = ADRESSE } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await poserBase(page, modes);
  await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page, undefined, { route });
  await expect(prix(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(phrase(page)).toBeVisible();
}
const choisirVue = async (page, nom) => { await boutonVue(page).click(); await menuVues(page).getByRole('menuitem', { name: new RegExp(`^${nom}(\\s*(\\d+|…))?$`) }).click(); };

test('N19 la vue « Négociations » réunit « À négocier » et « En discussion » ; l’étape est lisible sur chaque ligne', async ({ page }) => {
  await ouvrir(page);
  await expect(boutonVue(page)).toContainText('Négociations');
  expect(await hash(page)).toBe(`#/${ADRESSE}`);
  expect(await cles(page)).toEqual(['art:art-treillis', 'art:art-vis']);
  await expect(etatDe(page, 'art:art-treillis')).toHaveText('À négocier');
  await expect(etatDe(page, 'art:art-vis')).toHaveText('En discussion');
  await expect(phrase(page)).toHaveText('2 articles fournisseurs dans 2 articles internes · trié par Dépense ↓ · vue : négociations à traiter (fournisseur pas encore contacté, ou contacté et réponse attendue)', { useInnerText: true });
  await capture(page, 'N19-vue-table');
});

const entetes = (page) => prix(page).locator('table.ta-prix-tableau thead th > button:not(.bouton-info)').evaluateAll((ths) => ths.map((th) => th.textContent.replace(/[\u00a0 ▲▼]/g, '').trim()));
const CONNUES = ['nom', 'depense', 'prix_min', 'prix_max', 'ecart_pct', 'variation_pct', 'etat_rang'];
const TOUTES = ['Articleinterne', 'Dépense', 'Moinscher', 'Pluscher', 'Écart', 'Var.', 'État'];
const ancienChoix = { preferences: { preferences: [{ genre: 'colonnes', type_liste: 'hausse', cle: 'defaut', contenu: { colonnes: ['nom', 'depense'], connues: CONNUES } }] } };

test('N19 ancien choix de colonnes : la vue « Négociations » le montre complété d’« État », comme avant ; les autres vues le montrent tel quel', async ({ page }) => {
  await ouvrir(page, { modes: ancienChoix });
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense', 'État']);
  await expect(etatDe(page, 'art:art-vis')).toHaveText('En discussion');
  await capture(page, 'N19-colonnes-par-defaut-negociations');
  await choisirVue(page, 'Tous les prix');
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense']);
  await capture(page, 'N19-ancien-choix-conserve');
});

test('N19 « État » se masque dans la vue « Négociations » sans changer les autres vues ; « Revenir aux colonnes par défaut » la remet', async ({ page }) => {
  await ouvrir(page, { modes: ancienChoix });
  const colonnes = prix(page).locator('[data-action="colonnes"]');
  const fenetre = page.getByRole('dialog');
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense', 'État']);
  await colonnes.click();
  await fenetre.locator('li[data-colonne="etat_rang"] input').uncheck();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense']);
  await capture(page, 'N19-etat-masquee');
  await choisirVue(page, 'Tous les prix');
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense']);
  await choisirVue(page, 'Négociations');
  await expect.poll(() => entetes(page)).toEqual(['Articleinterne', 'Dépense']);
  await colonnes.click();
  await fenetre.getByRole('button', { name: 'Revenir aux colonnes par défaut' }).click();
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => entetes(page)).toEqual(TOUTES);
});

test('N20 menu « Vue ▾ » : ordre des 5 vues, le chiffre de la vue est celui de la phrase ; aucune entrée de menu ne mène à la vue', async ({ page }) => {
  await ouvrir(page, { route: 'tableauachats/tableau/hausses' });
  await boutonVue(page).click();
  await expect(menuVues(page).getByRole('menuitem')).toHaveText(['À décider2', 'Négociations2', 'À négocier1', 'En discussion1', 'Tous les prix', 'Enregistrer comme nouvelle vue…']);
  await capture(page, 'N20-menu-vue', { bas: 120 });
  await menuVues(page).getByRole('menuitem', { name: /^Négociations/ }).click();
  await expect(phrase(page)).toContainText('2 articles fournisseurs dans 2 articles internes');
  expect(await hash(page)).toBe(`#/${ADRESSE}`);
  await expect(entreeAllumee(page)).toHaveCount(1);
  await expect(entreeAllumee(page)).toHaveAttribute('data-chemin', 'tableauachats/tableau'); // l'onglet du tableau de bord (le menu « Prix en hausse » a sa propre liste)
});

test('N20 vue vide : « Aucune négociation en cours. »', async ({ page }) => {
  const m = modesDeLaPageAVues();
  await ouvrir(page, { modes: { hausses: m.hausses.filter((x) => !x.decision), negociations: [], discussions: [] } });
  await expect(phrase(page)).toContainText('0 ✓ · Aucune négociation en cours.');
  await expect(prix(page).locator('tr[data-groupe]')).toHaveCount(0);
  await capture(page, 'N20-vide');
});

test('N20 vue illisible (M8) : « Tous les prix » est affichée avec un avis', async ({ page }) => {
  await ouvrir(page, { modes: { sansHausses: true, hausses: undefined } });
  await expect(boutonVue(page)).toContainText('Tous les prix');
  await expect(prix(page).locator('[data-role="vue-avis"]')).toHaveText('La vue « Négociations » ne peut pas s’afficher pour le moment : la vue « Tous les prix » est affichée.', { useInnerText: true });
  await capture(page, 'N20-illisible');
});

test('N20 négociations pas encore lues (M7) : « … » dans le menu, jamais « 0 ✓ »', async ({ page }) => {
  const m = modesDeLaPageAVues();
  await ouvrir(page, { route: 'tableauachats/tableau/hausses', modes: { negociationsLentes: true, hausses: m.hausses } });
  await boutonVue(page).click();
  await expect(menuVues(page).getByRole('menuitem', { name: /^Négociations/ })).toHaveText('Négociations…');
  await capture(page, 'N20-lecture-en-cours', { bas: 120 });
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__libererNegociations());
});

test('N21 un geste fait dans la vue (« À négocier » décidé, résultat noté) met à jour le chiffre du menu et celui de la vue', async ({ page }) => {
  await ouvrir(page, { route: 'tableauachats/tableau/hausses' });
  // Ce jeu n'a pas la vue « À décider » : pas de chiffre au menu (jamais un nombre partiel). Elle répond à partir du geste.
  await expect(compteurNeg(page)).toBeHidden();
  await page.evaluate(() => { window.__mode.menuADecider = true; });
  await prix(page).locator('tr[data-groupe]').first().click();
  // La base, après la décision, a une négociation de plus.
  await page.evaluate(() => window.__mode.negociations.push({ ...window.__mode.negociations[0], decision_id: 'dec-1', article_fournisseur_id: 'art-rond-negoce', etat: 'a_negocier' }));
  await prix(page).locator('.ta-prix-carte[data-article="art-rond-negoce"]').getByRole('button', { name: 'À négocier', exact: true }).click();
  await chiffreMenu(page, 1);
  await boutonVue(page).click();
  await expect(menuVues(page).getByRole('menuitem', { name: /^Négociations/ })).toHaveText('Négociations3');
  await menuVues(page).getByRole('menuitem', { name: /^Négociations/ }).click();
  // La ligne mêlée (un article à négocier, un à décider) montre l'étape de négociation.
  await expect(prix(page).locator('tr[data-groupe] td[data-role="etat"]').filter({ hasText: 'À négocier +' })).toHaveCount(1);
  await capture(page, 'N21-recompte');
  // Résultat noté sur la vis : le nombre de la vue baisse, la ligne reste jusqu'au prochain dessin.
  await prix(page).locator('tr[data-groupe="art:art-vis"]').click();
  await prix(page).locator('.ta-prix-carte[data-article="art-vis"] [data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  const refus = f.locator('input[data-resultat="refuse"]');
  if (await refus.count()) await refus.check();
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  await expect(phrase(page)).toContainText('2 articles fournisseurs');
  await expect(prix(page).locator('tr[data-groupe="art:art-vis"]')).toHaveCount(1);
  await boutonVue(page).click();
  await expect(menuVues(page).getByRole('menuitem', { name: /^Négociations/ })).toHaveText('Négociations2');
  await capture(page, 'N21-resultat-note', { bas: 120 });
});

test('N22 mémoire d’onglet, vue enregistrée et adresses des autres vues intactes', async ({ page }) => {
  await ouvrir(page);
  await prix(page).locator('[data-role="recherche"]').fill('vis');
  await choisirVue(page, 'En discussion');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/en-discussion');
  await choisirVue(page, 'À négocier');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/a-negocier');
  await choisirVue(page, 'Négociations');
  await prix(page).locator('[data-role="recherche"]').fill('vis');
  // Aller sur une autre page du menu puis « Retour » : la vue et la recherche sont retrouvées.
  await page.locator('.menu a.menu-entree[data-chemin="achatsfournisseurs/liste/negociations"]').click();
  await expect(prix(page)).toHaveCount(0);
  await page.goBack();
  await expect(boutonVue(page)).toContainText('Négociations');
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('vis');
  expect(await hash(page)).toBe(`#/${ADRESSE}`);
  await capture(page, 'N22-979-intacte');
});

test('N22 une vue enregistrée à partir de « Négociations » la rouvre', async ({ page }) => {
  const etat = { typeListe: 'hausse', vue: 'negociations', filtresAjoutes: { fournisseurs: [], poids: [], etat: null, hausses: false, discussion: false }, recherche: 'vis', tri: { critere: 'depense', sens: 'desc' }, page: 0, ligneOuverte: null, masques: {} };
  const toutes = ['nom', 'depense', 'prix_min', 'prix_max', 'ecart_pct', 'variation_pct', 'etat_rang'];
  await ouvrir(page, { route: 'tableauachats/tableau/hausses/tous', modes: { preferences: { preferences: [{ genre: 'vue', type_liste: 'hausse', cle: 'Mes appels', contenu: { etat, colonnes: toutes, connues: toutes } }] } } });
  await boutonVue(page).click();
  await menuVues(page).getByRole('menuitem', { name: /^Mes appels/ }).click();
  await expect(boutonVue(page)).toContainText('Mes appels');
  expect(await hash(page)).toBe(`#/${ADRESSE}`);
  expect(await cles(page)).toEqual(['art:art-vis']);
  await capture(page, 'N22-vue-enregistree');
});

test('N16 mode sombre et clair lisibles', async ({ page }) => {
  await ouvrir(page);
  await capture(page, 'N16-table-sombre');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await capture(page, 'N16-table-clair');
});

test('M9 article en négociation sans achat sur la période de l’espace : la ligne reste, « – ⓘ » sur la carte', async ({ page }) => {
  const m = modesDeLaPageAVues();
  await ouvrir(page, { modes: { hausses: m.hausses.filter((x) => x.article_fournisseur_id !== 'art-vis') } });
  await expect(etatDe(page, 'art:art-vis')).toHaveText('En discussion');
  await prix(page).locator('tr[data-groupe="art:art-vis"]').click();
  await expect(prix(page).locator('.ta-prix-carte[data-article="art-vis"] [data-role="hausse-sans-achat"]')).toBeVisible();
  await capture(page, 'M9-sans-achat');
});
