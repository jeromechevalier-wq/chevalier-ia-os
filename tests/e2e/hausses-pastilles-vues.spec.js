// PR « pastilles en vues » (06/12/2026, dessin validé dessins-pastilles/pastilles-avant-apres.png, décisions de Jérôme du 06/12) : « Prix et hausses », page à vues.
// 1 le bouton « À décider ▾ » donne trois vues (À décider, À négocier, En discussion) + « Tous les prix », chacune avec son chiffre ; 2 une seule vue à la fois, jamais de retrait en silence ;
// 3 la phrase dit la vue ; 4 les pastilles tiennent sur UNE ligne, le trop-plein va dans « Plus de filtres ▾ » (liste à cocher) ; 5 donnée manquante : « – ⓘ » avec sa bulle ; 6 une vue enregistrée avec l'ancienne
// pastille « En discussion » s'ouvre sur la vue. Un test par point (le nom commence par le numéro), UNE capture par point dans captures/hausses-pastilles-vues/. Ordinateur seulement. Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, jour, masquerMenu } from './outils.js';
import { poserBase, articlesEnPlus } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/hausses-pastilles-vues/', import.meta.url));
/** La carte « Prix et hausses » (avec de la place dessous pour un menu ouvert) : de quoi comparer au dessin, élément par élément. */
async function capture(page, nom, { bas = 120 } = {}) {
  const b = await prix(page).boundingBox();
  const x = Math.max(0, b.x - 8), y = Math.max(0, b.y - 8);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y, width: Math.min(page.viewportSize().width - x, b.width + 16), height: Math.min(page.viewportSize().height - y, b.height + 16 + bas) } });
}
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const phrase = (page) => prix(page).locator('[data-role="phrase-liste"]');
const boutonVue = (page) => prix(page).locator('[data-action="ouvrir-vues"]');
const pastilles = (page) => prix(page).locator('[data-role="pastilles-prix"]');
const plus = (page) => prix(page).locator('[data-role="plus-de-filtres"]');
const cles = (page) => prix(page).locator('tr[data-groupe]').evaluateAll((els) => els.map((e) => e.dataset.groupe));
const texte = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

async function ouvrir(page, { modes = {}, largeur = 1280, route = 'tableauachats/tableau/hausses' } = {}) {
  await page.setViewportSize({ width: largeur, height: 800 });
  await poserBase(page, modes);
  await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page, undefined, { route });
  await expect(prix(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(phrase(page)).toBeVisible();
}
const choisirVue = async (page, nom) => { await boutonVue(page).click(); await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}(\\s*(\\d+|…))?$`) }).click(); };
/** Vrai si tous les éléments visibles de la rangée sont sur la même ligne (centres verticaux alignés). */
const surUneLigne = (loc) => loc.evaluate((z) => { const c = [...z.children].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }); return Math.max(...c) - Math.min(...c) < 10; });

test('1 le bouton « À décider ▾ » à côté du titre donne À décider 2, À négocier 1, En discussion 1 et Tous les prix ; la vue active est cochée ; « En discussion » n’est plus une pastille', async ({ page }) => {
  await ouvrir(page);
  await expect(prix(page).locator('h2, h3').first()).toContainText('Prix et hausses');
  await expect(boutonVue(page)).toContainText('À décider');
  await expect(prix(page).locator('[data-filtre="en-discussion"]')).toHaveCount(0);
  await expect(prix(page).locator('[data-filtre="a-negocier"], [data-filtre="a-traiter"]')).toHaveCount(0);
  await boutonVue(page).click();
  const menu = page.locator('#menu-vues');
  await expect(menu.getByRole('menuitem')).toHaveText(['À décider2', 'À négocier1', 'En discussion1', 'Tous les prix', 'Enregistrer comme nouvelle vue…']);
  await expect(menu.getByRole('menuitem', { name: /^À décider/ }).locator('svg')).toHaveCount(1); // la coche de la vue active
  await expect(menu.getByRole('menuitem', { name: /^À négocier/ }).locator('svg')).toHaveCount(0);
  await capture(page, '1-menu-des-vues');
  await menu.getByRole('menuitem', { name: /^En discussion/ }).click();
  await expect(boutonVue(page)).toContainText('En discussion');
  expect(await cles(page)).toEqual(['art:art-vis']);
});

test('2 une seule vue à la fois : en changer retire ce qui était ajouté et le dit (avis), jamais en silence ; la période ou le chantier du haut qui vide une vue est expliqué', async ({ page }) => {
  await ouvrir(page);
  await prix(page).locator('[data-filtre="hausses"]').click();
  await prix(page).locator('[data-role="recherche"]').fill('rond');
  await expect(phrase(page)).toContainText('+ ton filtre : Hausses seulement');
  await choisirVue(page, 'À négocier');
  const avis = prix(page).locator('[data-role="vue-avis"]');
  await expect(avis).toBeVisible();
  await expect(avis).toHaveText('Une seule vue à la fois : en changeant de vue, ce qui était ajouté a été retiré (Hausses seulement, recherche « rond »).');
  await expect(phrase(page)).not.toContainText('ton filtre');
  expect(await cles(page)).toEqual(['art:art-treillis']);
  await capture(page, '2-avis-changement-de-vue');
  // L'avis s'efface à la première action suivante (ici une recherche) ...
  await prix(page).locator('[data-role="recherche"]').fill('trei');
  await expect(avis).toBeHidden();
  await prix(page).locator('[data-role="recherche"]').fill('');
  // ... ou par sa croix.
  await prix(page).locator('[data-filtre="hausses"]').click();
  await choisirVue(page, 'En discussion');
  await expect(avis).toBeVisible();
  await avis.getByRole('button', { name: 'Fermer l’avis' }).click();
  await expect(avis).toBeHidden();
  expect(await cles(page)).toEqual(['art:art-vis']);
  await choisirVue(page, 'À décider');
  await expect(avis).toBeHidden(); // rien n'était ajouté : pas d'avis
  // La période du haut qui vide la vue (il n'y a là que la vis, achetée il y a 30 jours) est dite en toutes lettres (jamais « 0 ✓ rien à décider »).
  await page.locator('.ta-fb-item[data-filtre="periode"] .ta-fb-bouton').first().click();
  await page.locator('.ta-fb-menu').getByRole('button', { name: 'Plage de dates fixe…' }).click();
  await page.locator('.ta-fb-menu input[type="date"]').first().fill(jour(-35));
  await page.locator('.ta-fb-menu input[type="date"]').nth(1).fill(jour(-28));
  await page.locator('.ta-fb-menu .ta-fb-valider').click();
  await expect(phrase(page)).toHaveText('0 article fournisseur dans la vue « À décider » avec la période ou le chantier choisis en haut. Élargis-les : il y en a peut-être d’autres.', { useInnerText: true });
  await expect(phrase(page)).not.toContainText('rien à décider');
});

test('2b « Actualiser » efface l’avis de changement de vue', async ({ page }) => {
  await ouvrir(page);
  await prix(page).locator('[data-filtre="hausses"]').click();
  await choisirVue(page, 'À négocier');
  const avis = prix(page).locator('[data-role="vue-avis"]');
  await expect(avis).toBeVisible();
  await page.locator('[data-action="actualiser"]').click();
  await expect(avis).toBeHidden();
});

test('3 la phrase dit la vue, sans « dont N en hausse » : « N articles fournisseurs dans M articles internes · trié par … · vue : … »', async ({ page }) => {
  await ouvrir(page);
  await expect(phrase(page)).toHaveText('2 articles fournisseurs dans 1 article interne · trié par Dépense ↓ · vue : hausses à décider (poids fort, sans décision à jour)', { useInnerText: true });
  await choisirVue(page, 'En discussion');
  await expect(phrase(page)).toHaveText('1 article fournisseur dans 1 article interne · trié par Dépense ↓ · vue : hausses en discussion (fournisseur contacté, réponse attendue)', { useInnerText: true });
  expect(await texte(prix(page))).not.toMatch(/dont \d+ en hausse/);
  await capture(page, '3-phrase-de-la-vue');
});

test('4 les pastilles tiennent sur UNE ligne : à large, tout est visible ; à étroit, les pastilles d’état passent dans « Plus de filtres ▾ » (cases à cocher, compteur) et « Hausses seulement » reste visible', async ({ page }) => {
  await ouvrir(page, { largeur: 1440 });
  await masquerMenu(page);
  await expect(plus(page)).toBeHidden();
  const noms = await pastilles(page).locator('button.filtre-rapide:visible').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  expect(noms.join(' | ')).toMatch(/À rapprocher.*Suggestions IA à valider.*Rapprochés.*Hausses seulement/);
  expect(await surUneLigne(pastilles(page))).toBe(true);
  await capture(page, '4a-pastilles-large');
  // Plus étroit : le calcul se refait seul (largeur réelle, pas un nombre fixe).
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(plus(page)).toBeVisible();
  expect(await surUneLigne(pastilles(page))).toBe(true);
  await expect(prix(page).locator('[data-filtre="a_rapprocher"]')).toBeHidden();
  await expect(prix(page).locator('[data-filtre="valide"]')).toBeHidden();
  await expect(pastilles(page).locator('button.filtre-rapide:visible')).toHaveCount(2); // « Hausses seulement » et « Plus de filtres » : les trois pastilles d'état sont rentrées dans le menu
  expect(await pastilles(page).evaluate((z) => z.scrollWidth <= z.clientWidth)).toBe(true);
  await expect(prix(page).locator('[data-filtre="hausses"]')).toBeVisible();
  await plus(page).click();
  const menu = page.locator('#menu-plus-de-filtres');
  const lignes = menu.getByRole('menuitemradio');
  expect(await lignes.count()).toBeGreaterThan(0);
  await expect(lignes.first()).toHaveAttribute('aria-checked', 'false');
  await expect(plus(page).locator('[data-role="plus-nombre"]')).toHaveText('');
  await lignes.first().click();
  await expect(menu.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveCount(1);
  await expect(menu).toBeVisible(); // cocher une case ne ferme ni ne refait le menu : la case cliquée reste là, sous la souris
  await expect(lignes).toHaveCount(3);
  await expect(plus(page)).not.toHaveAttribute('aria-pressed', /.*/);
  await expect(plus(page).locator('[data-role="plus-nombre"]')).toHaveText('1');
  await capture(page, '4b-plus-de-filtres', { bas: 160 });
  // Mode clair (même menu ouvert).
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'clair'));
  await capture(page, '4c-plus-de-filtres-clair', { bas: 160 });
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await menu.locator('[role="menuitemradio"][aria-checked="true"]').click(); // la même case, décochée
  await expect(plus(page).locator('[data-role="plus-nombre"]')).toHaveText('');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(plus(page)).toBeHidden(); // la largeur revient : tout revient sur la rangée
});

test('5 donnée manquante : la ligne reste, « – ⓘ » avec sa bulle qui dit pourquoi (un seul prix : rien à comparer)', async ({ page }) => {
  await ouvrir(page, { modes: articlesEnPlus(3) });
  await choisirVue(page, 'Tous les prix');
  const ligne = prix(page).locator('tr[data-groupe="art:art-p-01"]');
  await expect(ligne).toHaveCount(1);
  for (const role of ['plus-cher', 'ecart']) {
    const cellule = ligne.locator(`td[data-role="${role}"]`);
    await expect(cellule.locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
    await expect(cellule.locator('button.bouton-info')).toHaveCount(1);
  }
  await ligne.locator('td[data-role="plus-cher"] button.bouton-info').click();
  await expect(ligne.locator('td[data-role="plus-cher"] .bulle-info')).toBeVisible();
  await expect(ligne.locator('td[data-role="plus-cher"] .bulle-info')).toHaveText('Un seul prix : rien à comparer.');
  await capture(page, '5-donnee-manquante');
});

test('6 rien ne se perd : un état gardé du poste (« Tous les prix » + ancienne pastille « En discussion ») s’ouvre sur la vue « En discussion » avec un avis, l’adresse la dit, et un rechargement y reste', async ({ page }) => {
  const ancien = { typeListe: 'hausse', vue: 'tous', filtresAjoutes: { fournisseurs: [], poids: [], etat: null, hausses: false, discussion: true }, recherche: '', tri: { critere: 'depense', sens: 'desc' }, page: 0, ligneOuverte: null, masques: {} };
  await page.addInitScript((e) => { if (!sessionStorage.getItem('__sans-crochet')) window.__etatGardeHausses = e; }, ancien); // crochet des émulateurs : l'état gardé du poste (retiré après le premier affichage : le rechargement ne le rejoue pas)
  await ouvrir(page, { route: 'tableauachats/tableau/hausses/tous' });
  await expect(boutonVue(page)).toContainText('En discussion');
  expect(await page.evaluate(() => location.hash)).toBe('#/tableauachats/tableau/hausses/en-discussion');
  await expect(prix(page).locator('[data-role="vue-avis"]')).toHaveText('Le filtre « En discussion » est devenu une vue : la vue « En discussion » est affichée.', { useInnerText: true });
  expect(await cles(page)).toEqual(['art:art-vis']);
  await capture(page, '6-ancien-etat-converti');
  await page.evaluate(() => sessionStorage.setItem('__sans-crochet', '1'));
  await page.reload();
  await expect(prix(page)).toBeVisible();
  await expect(phrase(page)).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('#/tableauachats/tableau/hausses/en-discussion');
  await expect(boutonVue(page)).toContainText('En discussion');
  await expect(prix(page).locator('[data-role="vue-avis"]')).toBeHidden(); // sans le crochet : plus d'ancienne pastille, donc plus d'avis
  expect(await cles(page)).toEqual(['art:art-vis']);
});

test('6b l’adresse gagne : un état gardé « Tous les prix » + ancienne pastille « En discussion », ouvert par l’adresse « À négocier », s’ouvre sur « À négocier » (pas de conversion)', async ({ page }) => {
  const ancien = { typeListe: 'hausse', vue: 'tous', filtresAjoutes: { fournisseurs: [], poids: [], etat: null, hausses: false, discussion: true }, recherche: '', tri: { critere: 'depense', sens: 'desc' }, page: 0, ligneOuverte: null, masques: {} };
  await page.addInitScript((e) => { window.__etatGardeHausses = e; }, ancien);
  await ouvrir(page, { route: 'tableauachats/tableau/hausses/a-negocier' });
  await expect(boutonVue(page)).toContainText('À négocier');
  expect(await page.evaluate(() => location.hash)).toBe('#/tableauachats/tableau/hausses/a-negocier');
  await expect(prix(page).locator('[data-role="vue-avis"]')).not.toHaveText(/est devenu une vue/);
  expect(await cles(page)).toEqual(['art:art-treillis']);
});
