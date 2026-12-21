// UN SEUL onglet principal à la fois (seconde décision de Jérôme du 16/12/2026) : le menu « Factures » ne montre que l'onglet principal « Factures », le menu « Fournisseurs » que
// « Fournisseurs ». Les onglets de fournisseurs et leurs sous-onglets de factures ne changent pas (3 factures sous 2 fournisseurs). Chantiers et Articles ne changent pas.
// Règle (js/os/postes-coque.js, `ongletsPrincipaux`) : sans onglet de chose actif, l'onglet dont le début d'adresse correspond à la page ; avec un onglet de chose actif, celui de la dernière
// liste affichée, à défaut celui de l'entrée du menu de la chose. Ordinateur seulement ; captures à 900 px, menu de gauche rogné, rangées hors du dépôt (CAPTURES_ONGLET_PRINCIPAL) ou dans
// captures/onglet-principal-seul/ (jamais commitées). Faux réseau : celui de Factures. Noms inventés ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.CAPTURES_ONGLET_PRINCIPAL ? `${process.env.CAPTURES_ONGLET_PRINCIPAL.replace(/\/$/, '')}/` : fileURLToPath(new URL('./captures/onglet-principal-seul/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
/** Capture à 900 px de large, menu de gauche rogné. */
async function capture(page, nom) {
  const droiteMenu = await page.locator('.menu').evaluate((e) => Math.round(e.getBoundingClientRect().right)).catch(() => 0);
  const v = page.viewportSize();
  await page.mouse.move(v.width - 1, v.height - 1); // pas de bulle du menu sur la capture
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x: droiteMenu, y: 0, width: v.width - droiteMenu, height: v.height } });
}

const BARRE = '[data-role="barre-postes"]';
const PRINC = '[data-role="onglets-principaux"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const principaux = (page) => page.locator(`${PRINC} [role="tab"]`);
const principal = (page, nom) => principaux(page).filter({ hasText: nom });
const sousVisibles = (page) => page.locator(`${SOUS} [role="tab"]:visible`);
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const hash = (page) => page.evaluate(() => decodeURIComponent(location.hash));
const aller = (page, route) => page.evaluate((r) => { location.hash = `#/${r}`; }, route);
const attendreFacture = (page) => expect(page.locator('[data-action="accepter"]')).toBeVisible();

async function clicMenu(page, chemin) {
  const lien = entree(page, chemin);
  const href = await lien.getAttribute('href');
  await lien.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(href);
  await expect(lien).toHaveAttribute('aria-current', 'page');
}
async function versLaListe(page, chemin = 'achatsfactures/liste') {
  await clicMenu(page, chemin);
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
}
async function ouvrirLigne(page, id) {
  await page.locator(`tr[data-facture="${id}"] td[data-role="date"]`).click();
  await attendreFacture(page);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page);
});

test('OP1 clic sur « Factures » dans le menu : un seul onglet principal, « Factures », surligné', async ({ page }) => {
  await clicMenu(page, 'achatsfournisseurs/liste'); // la liste d'avant ne compte pas
  await versLaListe(page);
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'true');
  await expect(principal(page, 'Factures')).toHaveAttribute('href', /achatsfactures\/liste$/);
  await clicMenu(page, 'achatsfactures/liste/a-examiner'); // « Nouvelles factures » : la même liste
  await expect(principaux(page)).toHaveText(['Factures']);
  await capture(page, 'OP1-menu-factures-un-seul-onglet');
});

test('OP2 clic sur « Fournisseurs » dans le menu : un seul onglet principal, « Fournisseurs », surligné', async ({ page }) => {
  await versLaListe(page);
  await clicMenu(page, 'achatsfournisseurs/liste');
  await expect(principaux(page)).toHaveText(['Fournisseurs']);
  await expect(principal(page, 'Fournisseurs')).toHaveAttribute('aria-selected', 'true');
  await expect(principal(page, 'Fournisseurs')).toHaveAttribute('href', /achatsfournisseurs\/liste$/);
  await capture(page, 'OP2-menu-fournisseurs-un-seul-onglet');
});

test('OP3 trois factures sous deux fournisseurs : deux onglets fournisseurs, leurs sous-onglets de factures comme avant ; l’onglet principal suit la liste d’où l’on vient', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a1');
  await versLaListe(page);
  await ouvrirLigne(page, 'a14');
  await versLaListe(page);
  await ouvrirLigne(page, 'a12');
  // deux onglets pères (le fournisseur connu, le fournisseur sans fiche), l'actif est celui de la dernière facture ouverte
  await expect(onglets(page)).toHaveCount(2);
  await expect(actif(page)).toHaveCount(1);
  await expect(sousVisibles(page)).toHaveCount(2); // « Fiche fournisseur » + a12
  await expect(principaux(page)).toHaveText(['Factures']); // la liste d'où l'on vient, non surlignée
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'false');
  await capture(page, 'OP3-a-fournisseur-sans-fiche');
  // l'autre onglet père garde ses deux factures en sous-onglets
  await page.locator(`${BARRE} [role="tab"][aria-selected="false"]`).first().click();
  await attendreFacture(page);
  await expect(sousVisibles(page)).toHaveCount(3); // « Fiche fournisseur » + a1 + a14
  await expect(principaux(page)).toHaveText(['Factures']);
  await capture(page, 'OP3-b-fournisseur-deux-factures');
  // sur la liste des fournisseurs : les mêmes onglets, l'onglet principal devient « Fournisseurs »
  await clicMenu(page, 'achatsfournisseurs/liste');
  await expect(principaux(page)).toHaveText(['Fournisseurs']);
  await expect(onglets(page)).toHaveCount(2);
  // retour sur un onglet ouvert depuis « Factures » : « Factures », d'accord avec l'entrée allumée du menu
  await onglets(page).first().click();
  await expect(actif(page)).toHaveCount(1);
  await expect(principaux(page)).toHaveText(['Factures']);
  await expect(principal(page, 'Factures')).toHaveAttribute('aria-selected', 'false');
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('aria-current', 'page');
  await capture(page, 'OP3-c-retour-onglet-ouvert-depuis-factures');
  // un clic sur l'onglet principal ramène à sa liste sans fermer les onglets
  await principal(page, 'Factures').click();
  await expect.poll(() => hash(page)).toBe('#/achatsfactures/liste');
  await expect(onglets(page)).toHaveCount(2);
});

test('OP4 Articles et Chantiers ne changent pas : un seul onglet principal, surligné sur la liste, non surligné sur une chose', async ({ page }) => {
  await clicMenu(page, 'achatschantiers/liste');
  await expect(principaux(page)).toHaveText(['Chantiers']);
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'true');
  await aller(page, 'achatschantiers/chantier/c1');
  await expect(actif(page)).toHaveCount(1);
  await expect(principaux(page)).toHaveText(['Chantiers']);
  await expect(principal(page, 'Chantiers')).toHaveAttribute('aria-selected', 'false');
  await capture(page, 'OP4-a-chantiers');
  await clicMenu(page, 'achatsarticles/liste');
  await expect(principaux(page)).toHaveText(['Articles']);
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'true');
  await aller(page, 'achatsarticles/article/r1');
  await expect(actif(page)).toHaveCount(1);
  await expect(principaux(page)).toHaveText(['Articles']);
  await expect(principal(page, 'Articles')).toHaveAttribute('aria-selected', 'false');
  await capture(page, 'OP4-b-articles');
});

// Relecture Fable de la PR 1204 : l'onglet principal et l'entrée allumée du menu disent toujours la même chose (origine de l'onglet de chose, puis repli `entreeMenu`).
async function accordMenu(page, nom, chemin) {
  await expect(principaux(page)).toHaveText([nom]);
  await expect(entree(page, chemin)).toHaveAttribute('aria-current', 'page');
}

test('OP5 (accord avec le menu) Factures, une facture, menu Fournisseurs, puis retour arrière : « Factures » et l’entrée « Factures » allumée', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a1');
  const facture = await hash(page);
  await accordMenu(page, 'Factures', 'achatsfactures/liste');
  await clicMenu(page, 'achatsfournisseurs/liste');
  await accordMenu(page, 'Fournisseurs', 'achatsfournisseurs/liste');
  await page.goBack();
  await expect.poll(() => hash(page)).toBe(facture);
  await attendreFacture(page);
  await expect(actif(page)).toHaveCount(1);
  await accordMenu(page, 'Factures', 'achatsfactures/liste');
  await capture(page, 'OP5-retour-arriere');
});

test('OP6 (accord avec le menu) même chemin avec un détour par les devis : au retour sur la facture, « Factures » et l’entrée « Factures » allumée', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a1');
  const facture = await hash(page);
  await clicMenu(page, 'achatsfournisseurs/liste');
  await aller(page, 'devis/liste');
  await expect.poll(() => hash(page)).toBe('#/devis/liste');
  await expect(principaux(page)).toHaveCount(0);
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#/achatsfournisseurs/liste');
  await accordMenu(page, 'Fournisseurs', 'achatsfournisseurs/liste');
  await page.goBack();
  await expect.poll(() => hash(page)).toBe(facture);
  await attendreFacture(page);
  await accordMenu(page, 'Factures', 'achatsfactures/liste');
});

test('OP7 (accord avec le menu) adresse d’un fournisseur ouverte à froid (rechargement) : repli sur « Fournisseurs », l’entrée « Factures » allumée (écran où l’on est)', async ({ page }) => {
  await versLaListe(page);
  await ouvrirLigne(page, 'a1');
  const facture = await hash(page);
  await page.reload();
  await expect.poll(() => hash(page)).toBe(facture);
  await attendreFacture(page);
  await expect(actif(page)).toHaveCount(1);
  // Décision du 20/12/2026 : le menu montre l'écran où l'on est vraiment. Une facture ouverte à froid est l'écran « Factures » : l'entrée « Factures » est allumée, tandis que l'onglet principal (sans origine connue) se replie sur « Fournisseurs ».
  await accordMenu(page, 'Fournisseurs', 'achatsfactures/liste');
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
  await capture(page, 'OP7-a-froid');
});
