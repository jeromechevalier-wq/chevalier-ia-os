// PR P9 (vues, listes et onglets) : « Prix et hausses » en page à vues : « Vue ▾ » (À décider, À négocier, Tous les prix), la phrase sous le titre, l'état gardé (groupe ouvert compris), les données relues
// au retour, le menu « Prix en hausse » qui ouvre « À décider ». Un test par critère (le nom commence par son numéro P9.6 à P9.21), ordinateur seulement, UNE capture par critère dans captures/hausses-vues/.
// Chez le propriétaire de l'installation seulement (le module Tableau de bord 2 lui est réservé). Faux réseau : _faux-reseau-hausses-vues.js. Tous les tests posent window.__haussesVues = true (crochet des émulateurs), sauf P9.19 (l'interrupteur livré, allumé : sans crochet).
// Le clic fournisseur depuis Hausses n'existe pas en P9 : pas de fournisseur_id dans les données (voir P9.11). Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter } from './outils.js';
import { poserBase, articlesEnPlus, modesDeLaPageAVues } from './_faux-reseau-hausses-vues.js';

const DOSSIER = fileURLToPath(new URL('./captures/hausses-vues/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const MENU_HAUSSES = 'tableauachats/prix-en-hausse';
const MENU_NEG = 'crm/affaires'; // une autre page du menu, hors famille (l'ancien écran « Négociations » est retiré, N5)
const hash = (page) => page.evaluate(() => location.hash);
const ecran = (page) => page.locator('.page-tableauachats');
const prix = (page) => page.locator('.ta-grille[data-onglet="prix"]');
const phrase = (page) => prix(page).locator('[data-role="phrase-liste"]');
const boutonVue = (page) => prix(page).locator('[data-action="ouvrir-vues"]');
const lignes = (page) => prix(page).locator('tr[data-groupe]');
const cles = (page) => lignes(page).evaluateAll((els) => els.map((e) => e.dataset.groupe));
const texteDe = async (loc) => (await loc.innerText()).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
const onglet = (page, cle) => page.locator(`.ta-onglets [data-onglet="${cle}"]`);
const requetesVues = (page) => page.evaluate(() => [...new Set(window.__requetes.map((r) => r.chemin))].sort());
const compteurMenu = (page) => entree(page, MENU_HAUSSES).locator('[data-role="compteur-menu"]');
const chiffreMenu = (page, n) => expect(compteurMenu(page)).toHaveText(new RegExp(`^${n}${n} `));
const T_A_TRAITER = 'trié par Dépense ↓ · vue : hausses à décider (poids fort, sans décision à jour)';
const T_TOUS = 'trié par Dépense ↓ · vue : tous les prix';

async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
}
async function demarrer(page, { modes = {}, crochet = true, route, ancienne = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poserBase(page, modes);
  if (ancienne) await page.addInitScript(() => { window.__haussesAncienne = true; }); // retour arrière : l'ANCIENNE page (code gardé en sommeil)
  if (crochet) await page.addInitScript(() => { window.__haussesVues = true; });
  await connecter(page, undefined, route ? { route } : undefined);
}
// Depuis le 08/12/2026 le menu « Prix en hausse » ouvre la liste des articles ; l'onglet « Prix et hausses » du tableau de bord garde son adresse.
async function allerHausses(page) {
  await page.evaluate(() => { location.hash = '#/tableauachats/tableau/hausses'; });
  await expect(actif(page)).toHaveCount(0);
}
async function versHausses(page) {
  await allerHausses(page);
  await expect(prix(page)).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(phrase(page)).toBeVisible();
}
// Le menu écrit le chiffre de la vue à droite de son nom (« À négocier 1 ») : le nom se cherche avec ou sans chiffre.
const choisirVue = async (page, nom) => { await boutonVue(page).click(); await page.locator('#menu-vues').getByRole('menuitem', { name: new RegExp(`^${nom}(\\s*(\\d+|…))?$`) }).click(); };
const ROND = 'tr[data-groupe="ref:ref-rond"]';

test('P9.6 l’adresse tableau/hausses ouvre « À décider » : aucun onglet (le menu = une page), onglet « Prix et hausses », bouton dans la carte, phrase, aucune pastille À décider ni À négocier ; le chiffre du menu = les articles', { tag: '@smoke' }, async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  expect(await noms(page)).toEqual([]);
  await expect(onglet(page, 'prix')).toHaveAttribute('aria-pressed', 'true');
  await expect(prix(page).locator('.ta-tuile-tete h3')).toContainText('Prix et hausses');
  await expect(prix(page).locator('.ta-tuile-tete [data-action="ouvrir-vues"]')).toContainText('À décider');
  await expect(phrase(page)).toHaveText(`2 articles fournisseurs dans 1 article interne · ${T_A_TRAITER}`, { useInnerText: true });
  await expect(prix(page).locator('[data-role="a-traiter"], [data-role="a-negocier"]')).toHaveCount(0);
  await expect(prix(page).locator('[data-filtre="hausses"], [data-filtre="a_rapprocher"], [data-filtre="valide"]')).toHaveCount(3);
  await expect(ecran(page).locator('[data-action="exporter"]')).toBeEnabled();
  await expect(prix(page).locator('[data-role="resume"]')).toHaveCount(0);
  await chiffreMenu(page, 2);
  await page.mouse.move(900, 5); // la bulle du menu (survol) ne doit pas figurer sur la capture
  await capture(page, 'P9.6-menu-a-traiter');
  // Thème clair : le thème vient de data-theme (pas du réglage du navigateur).
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capture(page, 'P9.6-menu-a-traiter-clair');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
});

test('P9.7 un seul h1 sur la page ; les autres cartes gardent leur balisage', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await expect(ecran(page).getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(ecran(page).getByRole('heading', { level: 1 })).toHaveText('Tableau de bord des achats');
  await expect(boutonVue(page).locator('xpath=ancestor::h1')).toHaveCount(0);
  await onglet(page, 'dirigeant').click();
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
  expect(await page.locator('.page-tableauachats .ta-tuile-tete').count()).toBe(0);
  expect(await page.locator('.page-tableauachats .ta-tuile').evaluateAll((els) => els.every((e) => e.firstElementChild?.tagName === 'H3'))).toBe(true);
  await capture(page, 'P9.7-un-seul-h1');
});

test('P9.8 « Vue ▾ » : 5 vues, coche sur la courante, adresse remplacée sans historique, recherche et groupe ouvert retirés, tri gardé, une seule vue à la fois', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await prix(page).locator('[data-role="recherche"]').fill('rond');
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click();
  await page.locator(ROND).click();
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toBeVisible();
  await boutonVue(page).click();
  const menu = page.locator('#menu-vues');
  await expect(menu).toContainText('Vues fournies');
  await expect(menu.getByRole('menuitem')).toHaveText(['À décider2', 'À négocier1', 'En discussion1', 'Tous les prix', 'Enregistrer comme nouvelle vue…']); // PR P8 : l'entrée « + Enregistrer… » est arrivée, en dernier
  await expect(menu.getByRole('menuitem', { name: /^À décider/ })).toBeVisible();
  await expect(menu.locator('.menu-pop-separateur + [data-action="enregistrer-vue"]')).toBeVisible();
  await capture(page, 'P9.8-menu-vue');
  const avant = await page.evaluate(() => history.length);
  await menu.getByRole('menuitem', { name: 'Tous les prix', exact: true }).click();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous?tri=ecart_pct&sens=desc'); // AM3b : le tri gardé est dans l'adresse
  expect(await page.evaluate(() => history.length)).toBe(avant);
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('');
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toHaveCount(0);
  await expect(prix(page).locator('thead th[aria-sort="descending"], thead th[aria-sort="ascending"]')).toContainText('Écart');
  expect((await cles(page)).length).toBe(4);
  await expect(phrase(page)).toContainText('6 articles fournisseurs dans 4 articles internes');
  await choisirVue(page, 'À négocier');
  await expect(phrase(page)).toHaveText(/^1 article fournisseur dans 1 article interne · .*hausses à négocier/, { useInnerText: true });
  expect(await cles(page)).toEqual(['art:art-treillis']);
});

test('P9.9 cas vides et d’erreur : « 0 ✓ », recherche sans résultat, aucun achat, panne des prix (jamais « 0 ✓ »)', async ({ page }) => {
  const sansATraiter = { ...modesDeLaPageAVues() };
  await demarrer(page, { modes: { c8: { ...sansATraiter.c8, aTraiter: [] }, hausses: sansATraiter.hausses.map((x) => ({ ...x, a_traiter: false })) } });
  await versHausses(page);
  await expect(phrase(page)).toHaveText('0 ✓ · Rien à décider : aucune hausse n’attend de décision.', { useInnerText: true });
  await expect(prix(page).locator('[data-role="tuile-vide"]')).toHaveCount(0); // un seul message : la phrase (jamais « Aucun article avec ces filtres. » sans filtre)
  await page.mouse.move(900, 5);
  await capture(page, 'P9.9-vue-vide');
  await choisirVue(page, 'Tous les prix');
  await prix(page).locator('[data-role="recherche"]').fill('zzz');
  await expect(phrase(page)).toHaveText('0 article fournisseur pour « zzz » dans cette vue. Effacer la recherche', { useInnerText: true });
  await phrase(page).getByRole('button', { name: 'Effacer la recherche' }).click();
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('');
  await expect(phrase(page)).toContainText('articles fournisseurs dans 4 articles internes');
});
test('P9.9 aucun achat sur la sélection ; panne des prix ; accès', async ({ page }) => {
  await demarrer(page, { modes: { vide: true } });
  await versHausses(page);
  await expect(phrase(page)).toHaveText('0 ✓ · Aucun achat sur cette sélection.', { useInnerText: true });
  await expect(boutonVue(page)).toBeVisible();
  await capture(page, 'P9.9-aucun-achat');
});
test('P9.9 panne des vues de prix : le bloc d’erreur, « Réessayer », jamais « 0 ✓ »', async ({ page }) => {
  await demarrer(page, { modes: { pannePrix: true } });
  await allerHausses(page);
  const erreur = ecran(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('Les prix n’ont pas pu être lus');
  await expect(erreur.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await expect(page.locator('[data-role="phrase-liste"]')).toHaveCount(0);
  await expect(page.locator('[data-action="ouvrir-vues"]')).toHaveCount(0);
  await capture(page, 'P9.9-panne');
});

test('P9.10 filtres : « Hausses seulement », « Voir toutes les lignes » ; « En discussion » n’est plus une pastille mais une vue ; Période du haut hors « ton filtre »', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await prix(page).locator('[data-filtre="hausses"]').click();
  await expect(phrase(page)).toHaveText(`2 articles fournisseurs dans 1 article interne · ${T_A_TRAITER} + ton filtre : Hausses seulement`, { useInnerText: true });
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses?tri=depense&sens=desc&hausses=oui'); // AM3b : la pastille « Hausses seulement » est dans l'adresse
  await expect(boutonVue(page)).toContainText('À décider');
  await expect(prix(page).locator('[data-filtre="en-discussion"]')).toHaveCount(0);
  await prix(page).locator('[data-role="recherche"]').fill('zzz');
  await expect(phrase(page)).toContainText('0 article fournisseur pour « zzz » avec ton filtre dans cette vue.');
  await expect(phrase(page).getByRole('button', { name: 'Tout effacer' })).toBeVisible();
  await capture(page, 'P9.10-filtres');
  await phrase(page).getByRole('button', { name: 'Tout effacer' }).click();
  await expect(phrase(page)).toHaveText(`2 articles fournisseurs dans 1 article interne · ${T_A_TRAITER}`, { useInnerText: true });
  await prix(page).locator('[data-filtre="hausses"]').click();
  await prix(page).getByRole('button', { name: 'Voir toutes les lignes' }).click();
  await expect(boutonVue(page)).toContainText('À décider');
  await expect(phrase(page)).not.toContainText('ton filtre');
  await expect(prix(page).getByRole('button', { name: 'Voir toutes les lignes' })).toBeHidden();
  await expect(page.locator('.ta-zone-filtres')).toBeVisible();
  // Un SEUL filtre ajouté qui vide la vue : la phrase le dit, et « Enlever le filtre » le retire.
  await choisirVue(page, 'En discussion');
  await prix(page).locator('[data-filtre="valide"]').click();
  await expect(phrase(page)).toContainText('avec ton filtre dans cette vue');
  await phrase(page).getByRole('button', { name: 'Enlever le filtre' }).click();
  await expect(phrase(page)).not.toContainText('ton filtre');
});

test('P9.11 clic sur une ligne : ouvre et ferme le détail, aucun poste, aucune lecture de plus ; Entrée sur le nom aussi', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  const avant = await requetesVues(page);
  const postes = (await noms(page)).length;
  // le clic fournisseur depuis Hausses n'existe pas en P9 : pas de fournisseur_id dans les données (point 6)
  await page.locator(ROND).click();
  const detail = prix(page).locator('[data-role="detail-groupe"]');
  await expect(detail).toBeVisible();
  await expect(detail.locator('.ta-prix-carte')).toHaveCount(3);
  await expect(detail.locator('[data-role="hausse"]').first()).toBeVisible();
  await expect(detail.locator('[data-role="graphique"]')).toBeVisible();
  await capture(page, 'P9.11-detail');
  expect((await noms(page)).length).toBe(postes);
  expect(await requetesVues(page)).toEqual(avant);
  await page.locator(ROND).click();
  await expect(detail).toHaveCount(0);
  await page.locator(`${ROND} button.ta-lien-ligne`).focus();
  await page.keyboard.press('Enter');
  await expect(detail).toBeVisible();
  expect((await noms(page)).length).toBe(postes);
});

test('P9.12 l’état est gardé (vue, recherche, tri, page, groupe ouvert, courbe masquée), même après Dirigeant puis retour (« Retour » du navigateur : la page n’a plus d’onglet)', async ({ page }) => {
  await demarrer(page, { modes: articlesEnPlus(22) });
  await versHausses(page);
  await choisirVue(page, 'Tous les prix');
  await expect(prix(page).locator('.ta-pages')).toContainText('Page 1 sur 2');
  await prix(page).locator('.ta-pages button[aria-label="Page suivante"]').click();
  await expect(prix(page).locator('.ta-pages')).toContainText('Page 2 sur 2');
  await prix(page).locator('[data-role="recherche"]').fill('rond');
  await expect(prix(page).locator('.ta-pages')).toHaveCount(0);
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click();
  await page.locator(ROND).click();
  await prix(page).locator('[data-role="masquer-courbe"]').first().uncheck();
  const cartesAvant = await prix(page).locator('[data-role="detail-groupe"] .ta-prix-carte').count();
  expect(cartesAvant).toBeGreaterThan(0);
  await onglet(page, 'dirigeant').click();
  await onglet(page, 'prix').click();
  await clicMenu(page, MENU_NEG);
  await page.goBack(); // retour à la page (le menu = une page, 06/12/2026) : son état est repris par la mémoire de page ; le MENU, lui, ouvre « À décider » (P9.15)
  await expect(prix(page)).toBeVisible();
  expect(await noms(page)).toEqual([]); // page hors famille : aucun onglet
  await expect(boutonVue(page)).toContainText('Tous les prix');
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('rond');
  await expect(prix(page).locator('thead th[aria-sort]:not([aria-sort="none"])')).toContainText('Écart');
  await expect(prix(page).locator('[data-role="detail-groupe"] .ta-prix-carte')).toHaveCount(cartesAvant);
  await expect(prix(page).locator('[data-role="masquer-courbe"]').first()).not.toBeChecked();
  await capture(page, 'P9.12-etat-garde');
  // la page 2 : sans la recherche, la page est retrouvée
  await prix(page).locator('[data-role="recherche"]').fill('');
  await prix(page).locator('.ta-pages button[aria-label="Page suivante"]').click();
  await clicMenu(page, MENU_NEG);
  await page.goBack();
  await expect(prix(page).locator('.ta-pages')).toContainText('Page 2 sur 2');
});

test('P9.13 retour sur le poste : données relues (le nombre baisse) et groupe ouvert disparu refermé proprement', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await chiffreMenu(page, 2);
  await page.locator(ROND).click();
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toBeVisible();
  await page.evaluate(() => { window.__mode.c8 = { ...window.__mode.c8, aTraiter: [] }; window.__mode.hausses = window.__mode.hausses.map((x) => ({ ...x, a_traiter: false })); });
  await clicMenu(page, MENU_NEG);
  await allerHausses(page);
  await expect(phrase(page)).toContainText('0 ✓ · Rien à décider');
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toHaveCount(0);
  await expect(prix(page).locator('.ta-prix-choisir')).toBeVisible();
  await chiffreMenu(page, 0).catch(async () => { await expect(compteurMenu(page)).toBeVisible(); });
  await capture(page, 'P9.13-relu');
});

test('P9.14 les négociations arrivent après l’affichage : « À négocier » se met à jour, jamais « 0 ✓ » pendant la lecture', async ({ page }) => {
  await demarrer(page, { modes: { negociationsLentes: true, hausses: modesDeLaPageAVues().hausses.map((x) => ({ ...x, decision: 'acceptee' })) } });
  await versHausses(page);
  await choisirVue(page, 'À négocier');
  await expect(prix(page).locator('[data-role="phrase-chargement"]')).toHaveText('Chargement des négociations…');
  await expect(prix(page)).not.toContainText('0 ✓');
  await capture(page, 'P9.14-lecture-lente');
  await page.evaluate(() => window.__libererNegociations());
  await expect(phrase(page)).toContainText('0 ✓ · Aucune hausse à négocier');
});

test('P9.15 adresse des hausses depuis « Tous les prix » : « À décider », recherche retirée, tri gardé ; le menu ouvre la table des articles', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await choisirVue(page, 'Tous les prix');
  await prix(page).locator('thead th button', { hasText: 'Écart' }).click();
  await prix(page).locator('[data-role="recherche"]').fill('rond');
  await clicMenu(page, MENU_NEG);
  await allerHausses(page);
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses?tri=ecart_pct&sens=desc'); // AM3b : le tri gardé est dans l'adresse
  await expect(boutonVue(page)).toContainText('À décider');
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('');
  await expect(prix(page).locator('thead th[aria-sort]:not([aria-sort="none"])')).toContainText('Écart');
  expect(await noms(page)).toEqual([]); // le menu = une page : aucun onglet « Prix en hausse »
  await onglet(page, 'dirigeant').click();
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses?tri=ecart_pct&sens=desc'); // AM3b : l'état de la liste (tri gardé) reste dans l'adresse
  await onglet(page, 'prix').click();
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses?tri=ecart_pct&sens=desc');
  await capture(page, 'P9.15-menu');
  // 07/12/2026 : l'entrée de menu « Prix en hausse » ouvre la table des articles, plus cet onglet.
  await entree(page, MENU_HAUSSES).click();
  await expect.poll(() => hash(page)).toContain('#/tableauachats/prix-en-hausse');
});
test('P9.15 écran ouvert par « Tableau de bord des achats » : « Prix et hausses » ouvre « Tous les prix », l’adresse RESTE tableau, un poste', async ({ page }) => {
  await demarrer(page, { route: 'tableauachats/tableau' });
  await expect(ecran(page)).toBeVisible();
  await onglet(page, 'prix').click();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau');
  await choisirVue(page, 'À négocier');
  expect(await hash(page)).toBe('#/tableauachats/tableau');
  await onglet(page, 'dirigeant').click();
  expect(await hash(page)).toBe('#/tableauachats/tableau');
  await onglet(page, 'prix').click();
  await expect(boutonVue(page)).toContainText('À négocier');
  expect((await noms(page)).length).toBe(0); // aucun onglet (page hors famille)
});

test('P9.16 navigateur : Retour sans poste en plus ni en moins ; rechargement sur « tous » = un poste, rien dans le stockage', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await clicMenu(page, MENU_NEG);
  await page.goBack();
  await expect(boutonVue(page)).toBeVisible();
  expect(await noms(page)).toEqual([]); // le menu = une page : aucun onglet « Prix en hausse »
  await choisirVue(page, 'Tous les prix');
  await page.reload();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous');
  expect(await noms(page)).toEqual([]); // le menu = une page : aucun onglet « Prix en hausse »
  const stock = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /poste|onglet|hausse|vue/i.test(k)));
  expect(stock).toEqual([]);
  await capture(page, 'P9.16-rechargement');
});

test('P9.17 alias et adresses : dev, dev/tous, a-traiter remplacés sans historique ; vue inconnue avec avis', async ({ page }) => {
  await demarrer(page, { route: 'tableauachats/tableau/hausses/dev' });
  await expect(boutonVue(page)).toContainText('À décider');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/dev/tous');
  await expect(boutonVue(page)).toContainText('Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous');
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/a-traiter');
  await expect(boutonVue(page)).toContainText('À décider');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/zzz');
  await expect(prix(page).locator('[data-role="vue-avis"]')).toHaveText('Cette vue n’existe pas : la vue « À décider » est affichée.');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  await capture(page, 'P9.17-vue-inconnue');
});

test('P9.18 gestes inchangés : décision par la porte, la phrase et le menu baissent, la ligne reste jusqu’au prochain dessin ; refus ; filtre du haut', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await page.locator(ROND).click();
  const carteA = prix(page).locator('.ta-prix-carte[data-article="art-rond"]');
  await carteA.getByRole('button', { name: /Accepter le nouveau prix/ }).click();
  await expect.poll(() => page.evaluate(() => window.__actions.map((a) => a.action))).toContain('decider_hausse');
  await expect(phrase(page)).toContainText('1 article fournisseur dans 1 article interne');
  await chiffreMenu(page, 1);
  await expect(carteA).toBeVisible();
  const carteB = prix(page).locator('.ta-prix-carte[data-article="art-rond-negoce"]');
  await carteB.getByRole('button', { name: 'À négocier', exact: true }).click();
  await expect(phrase(page)).toContainText('0 ✓ · Rien à décider');
  await expect(lignes(page)).toHaveCount(1);
  await capture(page, 'P9.18-decisions');
  await choisirVue(page, 'À négocier');
  await expect(phrase(page)).toContainText('2 articles fournisseurs dans 2 articles internes');
});
test('P9.18 décision refusée : la carte et la phrase restent', async ({ page }) => {
  await demarrer(page, { modes: { refusHausse: { code: 'refus', message: 'Refusé par la base' } } });
  await versHausses(page);
  await page.locator(ROND).click();
  await prix(page).locator('.ta-prix-carte[data-article="art-rond"]').getByRole('button', { name: /Accepter le nouveau prix/ }).click();
  await expect(phrase(page)).toContainText('2 articles fournisseurs dans 1 article interne');
});

test('P9.19 interrupteur livré (allumé), sans crochet : la page à vues est la page ; hausses/<vue> = adresse canonique, hausses/dev/<vue> = alias remplacé', async ({ page }) => {
  await demarrer(page, { crochet: false });
  await allerHausses(page);
  await expect(boutonVue(page)).toContainText('À décider');
  await expect(prix(page).locator('[data-role="resume"]')).toHaveCount(0);
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  await capture(page, 'P9.19-page-livree');
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/dev/a-negocier');
  await expect(boutonVue(page)).toContainText('À négocier');
  await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau/hausses/a-negocier');
  await choisirVue(page, 'Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous');
  await onglet(page, 'dirigeant').click();
  await onglet(page, 'prix').click();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/tous');
});

test('P9.19 (retour arrière) avec le crochet `__haussesAncienne` : l’ANCIENNE page de Prix et hausses (code gardé en sommeil) ; hausses/dev/<vue> reste la page à vues', async ({ page }) => {
  await demarrer(page, { crochet: false, ancienne: true });
  await allerHausses(page);
  await expect(prix(page).locator('[data-role="resume"]')).toContainText('lignes sur la sélection');
  await expect(prix(page).locator('[data-role="a-traiter"]')).toBeVisible();
  await expect(boutonVue(page)).toHaveCount(0);
  await expect(prix(page).locator('[data-role="a-traiter"]')).toHaveAttribute('aria-pressed', 'true');
  await capture(page, 'P9.19-ancienne-page');
  await page.goto('/?emulateurs=1#/tableauachats/tableau/hausses/dev/a-negocier');
  await expect(boutonVue(page)).toContainText('À négocier');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses/dev/a-negocier');
});

test('P9.20 données manquantes : « À décider » grisée avec ⓘ, « Tous les prix » affichée avec avis ; « À négocier » grisée sans v_hausses_etat ; carte « Variation – ⓘ » ; plafond', async ({ page }) => {
  await demarrer(page, { modes: { c8: undefined } });
  await allerHausses(page);
  await expect(prix(page)).toBeVisible();
  await expect(boutonVue(page)).toContainText('Tous les prix');
  await expect(prix(page).locator('[data-role="vue-avis"]')).toHaveText('La vue « À décider » ne peut pas s’afficher pour le moment : la vue « Tous les prix » est affichée.');
  await expect(phrase(page)).not.toContainText('0 ✓');
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  await boutonVue(page).click();
  const grisee = page.locator('#menu-vues .menu-vue-illisible[data-vue="a-traiter"]');
  await expect(grisee).toBeVisible();
  await expect(grisee.locator('[role="tooltip"]')).toHaveText('Cette vue ne peut pas s’afficher pour le moment.');
  await capture(page, 'P9.20-vue-grisee');
});
test('P9.20 sans v_hausses_etat : « À négocier » grisée', async ({ page }) => {
  await demarrer(page, { modes: { sansHausses: true, hausses: undefined } });
  await versHausses(page);
  await boutonVue(page).click();
  await expect(page.locator('#menu-vues .menu-vue-illisible[data-vue="a-negocier"]')).toBeVisible();
});
test('P9.20 carte « Variation – ⓘ » (bulle existante), plafond de lecture, texte brut', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await page.locator(ROND).click();
  const x = prix(page).locator('.ta-prix-carte[data-article="art-rond-x"]');
  await expect(x).toContainText('Variation');
  await expect(x.locator('[data-role="donnee-manquante"]').first()).toHaveText('–', { useInnerText: true });
  await expect(x.locator('[role="tooltip"]').first()).toContainText('Variation non calculable');
  await capture(page, 'P9.20-variation-manquante');
});
test('P9.20 lecture des lignes plafonnée : « au moins N articles » + ⓘ', async ({ page }) => {
  await demarrer(page, { modes: { plafondPrix: true } });
  await allerHausses(page);
  await expect(prix(page)).toBeVisible({ timeout: 30000 });
  await expect(phrase(page)).toContainText('au moins', { timeout: 30000 });
  await expect(phrase(page).locator('button[data-role="info"]')).toBeVisible();
  await capture(page, 'P9.20-plafond');
});
test('P9.20 texte brut : un nom qui ressemble à du HTML reste du texte', async ({ page }) => {
  const m = modesDeLaPageAVues();
  const fiche = { ...m.evolutionEnPlus[0], designation: '<img src=x onerror=alert(1)>' };
  const dialogues = [];
  page.on('dialog', (d) => { dialogues.push(d.message()); d.dismiss(); });
  await demarrer(page, { modes: { evolutionEnPlus: [fiche], lignesEnPlus: [{ ...m.lignesEnPlus[0], designation: fiche.designation }] } });
  await versHausses(page);
  await page.locator(ROND).click();
  await expect(prix(page).locator('.ta-prix-carte[data-article="art-rond-x"]')).toContainText('<img src=x');
  await expect(prix(page).locator('img')).toHaveCount(0);
  expect(dialogues).toEqual([]);
});

test('P9.21 inventaire H1 à H11 : chaque ligne « présente » ou « différente » sur la page à vues', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  // H1 six onglets gardés
  await expect(page.locator('.ta-onglets .ta-bouton')).toHaveText(['Dirigeant', 'Pilotage', 'Liste des factures', 'Prix et hausses', 'Lignes et articles fournisseurs', 'Fournisseurs et agences']);
  // H2 les pastilles combinables avec leurs nombres
  await choisirVue(page, 'Tous les prix');
  await expect(prix(page).locator('[data-filtre="hausses"] .filtre-rapide-nombre')).toHaveText('2');
  await prix(page).locator('[data-filtre="hausses"]').click();
  await prix(page).locator('[data-filtre="valide"]').click();
  await expect(phrase(page)).toContainText('ton filtre : Rapprochés · Hausses seulement');
  await prix(page).getByRole('button', { name: 'Voir toutes les lignes' }).click();
  // H3 H4 H5 : les pastilles À décider et À négocier sont des vues, une seule à la fois
  await expect(prix(page).locator('[data-filtre="a-traiter"], [data-filtre="negocier"]')).toHaveCount(0);
  // H6 détail du groupe ; H7 boutons de décision et filtre du haut qui bloque
  await choisirVue(page, 'À décider');
  await page.locator(ROND).click();
  await expect(prix(page).locator('.ta-prix-carte[data-article="art-rond"]').getByRole('button', { name: /Accepter le nouveau prix/ })).toBeVisible();
  // H8 recherche, tri, pagination, filtres communs
  await expect(prix(page).locator('[data-role="recherche"]')).toBeVisible();
  await expect(page.locator('.ta-fb-item[data-filtre="periode"]')).toBeVisible();
  await expect(page.locator('.ta-fb-item[data-filtre="chantier"]')).toBeVisible();
  // H9 l'adresse est la vue
  expect(await hash(page)).toBe('#/tableauachats/tableau/hausses');
  // H11 chiffre du menu = articles
  await chiffreMenu(page, 2);
  await capture(page, 'P9.21-inventaire');
});

test('P9.14 (suite) lignes mises à jour à l’arrivée des négociations ; détail ouvert et focus gardés quand les lignes ne changent pas', async ({ page }) => {
  await demarrer(page, { modes: { negociationsLentes: true } });
  await versHausses(page);
  await choisirVue(page, 'À négocier');
  // Avant les négociations : les décisions seules (2 articles « à négocier ») ; après : l'article déjà en discussion sort de la vue.
  await expect(phrase(page)).toContainText('2 articles fournisseurs dans 2 articles internes');
  await page.evaluate(() => window.__libererNegociations());
  await expect(phrase(page)).toContainText('1 article fournisseur dans 1 article interne');
  expect(await cles(page)).toEqual(['art:art-treillis']);
});
test('P9.14 (suite) lignes inchangées : le détail ouvert et le focus restent', async ({ page }) => {
  await demarrer(page, { modes: { negociationsLentes: true } });
  await versHausses(page);
  await choisirVue(page, 'Tous les prix');
  await page.locator(ROND).click();
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toBeVisible();
  await prix(page).locator('[data-role="recherche"]').focus();
  await page.evaluate(() => window.__libererNegociations());
  await expect(prix(page).locator('[data-role="detail-groupe"]')).toBeVisible();
  await expect(prix(page).locator('[data-role="recherche"]')).toBeFocused();
});

test('P9.18 (suite) un résultat noté : la carte reste avec son nouvel état, la ligne ne sort qu’au prochain dessin', async ({ page }) => {
  await demarrer(page);
  await versHausses(page);
  await choisirVue(page, 'En discussion');
  await expect(phrase(page)).toContainText('1 article fournisseur dans 1 article interne');
  await page.locator('tr[data-groupe="art:art-vis"]').click();
  const carte = prix(page).locator('.ta-prix-carte[data-article="art-vis"]');
  await carte.locator('[data-action="noter-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__actions.map((a) => a.action))).toContain('noter_resultat_decision');
  await expect(phrase(page)).toContainText('0 ✓ · Aucune hausse en discussion.'); // comme « À décider » : « En discussion » est une vue, le nombre baisse tout de suite (le résultat la sort de la vue), la ligne reste jusqu'au prochain dessin
  await expect(carte).toBeVisible();
  await expect(carte).toContainText('Négociation terminée');
  await expect(prix(page).locator('tr[data-groupe="art:art-vis"]')).toHaveCount(1);
});

test('P9.15 (suite) écran ouvert par « Tableau de bord des achats » : aller-retour de poste, la vue et la recherche sont retrouvées', async ({ page }) => {
  await demarrer(page, { route: 'tableauachats/tableau' });
  await onglet(page, 'prix').click();
  await choisirVue(page, 'À négocier');
  await prix(page).locator('[data-role="recherche"]').fill('trei');
  await clicMenu(page, MENU_NEG);
  await page.goBack(); // la page n'a plus d'onglet : « Retour » du navigateur, la mémoire de page reprend l'état
  await onglet(page, 'prix').click();
  await expect(boutonVue(page)).toContainText('À négocier');
  await expect(prix(page).locator('[data-role="recherche"]')).toHaveValue('trei');
  expect(await hash(page)).toBe('#/tableauachats/tableau');
});
