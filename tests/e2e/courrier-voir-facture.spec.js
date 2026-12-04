// Module Courrier, PR « Examiner » (04/12/2026) : VERROUILLAGE du geste « Voir la facture → » (de l'écran de tri de Courrier jusqu'à l'écran Examiner de la fiche créée au tri).
// Rien n'est changé dans l'écran Examiner : les tests cliquent sur le lien et vérifient qu'on arrive sur l'Examiner de la bonne fiche, le retour arrière, la pièce déjà rangée,
// la fiche retirée et le module Factures éteint. Un test par critère (le nom commence par EX.n ; EX.7 est statique : tests/courrier-examiner-lien.test.js ; EX.8 est une vérification manuelle citée dans la PR).
// Faux réseau : tests/e2e/_courrier-faux.js avec l'option `examinerAchats` (lectures de l'Examiner pour les fiches f-nouvelle et f-rg). Captures dans tests/e2e/captures/courrier/ (ordinateur seulement).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, appelsVers } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });

async function ouvrirTri(page, id, options = {}, { modules = ['courrier', 'achatsfactures'] } = {}) {
  await semerModules(modules);
  await poserFauxCourrier(page, { examinerAchats: true, ...options });
  await connecter(page, JEROME, { route: `courrier/tri/${id}` });
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-proposition"], [data-role="de-resultat"]').first()).toBeVisible();
}
const valider = (page) => page.locator('[data-action="valider"]');
const lienFacture = (page) => page.locator('[data-role="de-resultat-lien"]');
const examiner = (page) => page.locator('[data-role="examiner"]');

test('EX.1 « Valider » puis « Voir la facture → » : l’Examiner de la fiche créée s’ouvre dans le même onglet, la facture est affichée, aucune erreur', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await valider(page).click();
  await expect(lienFacture(page)).toContainText('Voir la facture');
  const pagesAvant = page.context().pages().length;
  await lienFacture(page).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/f-nouvelle$/);
  await expect(examiner(page)).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(examiner(page)).toContainText('Fournisseur Exemple');
  await expect(examiner(page)).toContainText('FA-2026-118');
  await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-etat="erreur"], [data-etat="vide"], [data-etat="pdf-indisponible"], [data-etat="lignes-illisibles"], [data-etat="listes-illisibles"], [data-role="probleme-lecture"]')).toHaveCount(0);
  expect(page.context().pages().length).toBe(pagesAvant); // même onglet
  await capturer(page, 'EX.1-examiner-a-larrivee');
});

test('EX.2 la lecture automatique part UNE fois ; un clic immédiat sur le lien n’y change rien et n’affiche aucune erreur', async ({ page }) => {
  await ouvrirTri(page, 'p1', { lectureLente: true });
  await valider(page).click();
  await lienFacture(page).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/f-nouvelle$/);
  await expect(examiner(page)).toContainText('FA-2026-118');
  await expect.poll(async () => (await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  await page.waitForTimeout(300);
  expect((await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  // Aucune bulle ni message d'erreur : ni notification, ni zone d'erreur, ni alerte hors de la page Examiner (qui garde ses propres alertes d'analyse).
  await expect(page.locator('.toast, [data-etat="erreur"]')).toHaveCount(0);
  await expect(page.locator('[role="alert"]:not([data-role="examiner"] *)')).toHaveCount(0);
  await page.evaluate(() => window.__lectureResolve?.());
  await page.waitForTimeout(300);
  expect((await appelsVers(page, '/action/achats_lancer_lecture_courrier')).length).toBe(1);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('EX.3 bouton « Retour » du navigateur depuis l’Examiner : retour sur la pièce, rangée, avec le même lien ; « Valider » inactif, « Corriger » grisé, aucun « N sur M »', async ({ page }) => {
  await ouvrirTri(page, 'p1');
  await expect(page.locator('[data-role="de-navigation"]')).toBeVisible(); // avant « Valider » : le navigateur « N sur M » est là
  await valider(page).click();
  const adresse = await lienFacture(page).getAttribute('href');
  await lienFacture(page).click();
  await expect(examiner(page)).toContainText('FA-2026-118');
  await page.goBack();
  await expect(page).toHaveURL(/courrier\/tri\/p1$/);
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('Rangé dans Factures');
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures › À valider');
  await expect(lienFacture(page)).toHaveAttribute('href', adresse);
  await expect(lienFacture(page)).toContainText('Voir la facture');
  await expect(valider(page)).toBeDisabled(); // « Valider » n'a plus d'effet sur une pièce rangée (grisé : le gabarit ne le retire pas)
  await expect(page.locator('[data-action="corriger"]')).toBeDisabled();
  await expect(page.locator('[data-role="de-corriger-bloque"] [role="tooltip"]')).toHaveText(await page.evaluate(async () => (await import('/js/modules/courrier/logique.js')).TEXTES.corrigerAchatsFacture)) // le texte vient du code de Courrier, jamais recopié;
  await expect(page.locator('[data-role="de-navigation"]')).toBeHidden();
  await capturer(page, 'EX.3-retour-ecran-de-tri');
});

test('EX.4 depuis « Rangés » : une facture rangée montre son lien (clic = Examiner de sa fiche) ; « Sans suite » et un BL rangé n’ont aucun lien', async ({ page }) => {
  await semerModules(['courrier', 'achatsfactures']);
  await poserFauxCourrier(page, { examinerAchats: true });
  await connecter(page, JEROME, { route: 'courrier/liste' });
  await expect(page.locator('tr[data-piece]').first()).toBeVisible();
  await page.locator('[data-pastille="ranges"]').click();
  await expect(page.locator('tr[data-piece]')).toHaveCount(3);
  await page.locator('tr[data-piece="p7"]').click();
  await expect(page).toHaveURL(/courrier\/tri\/p7$/);
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Factures › À valider');
  await expect(lienFacture(page)).toContainText('Voir la facture');
  await expect(lienFacture(page)).toHaveAttribute('href', /achatsfactures\/examiner\/f-rg$/);
  await capturer(page, 'EX.4-piece-rangee-avec-son-lien');
  await lienFacture(page).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/f-rg$/);
  await expect(examiner(page)).toContainText('FA-2026-099');
  // « Sans suite » (p8) : aucun lien ; un BL rangé (p9) : le texte seul, aucun lien vide ni flèche seule.
  await page.goto(page.url().replace(/achatsfactures\/examiner\/f-rg$/, 'courrier/tri/p8'));
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé dans Sans suite');
  await expect(lienFacture(page)).toHaveCount(0);
  await page.goto(page.url().replace(/courrier\/tri\/p8$/, 'courrier/tri/p9'));
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await expect(page.locator('[data-role="de-resultat"]')).toContainText('Rangé comme BL');
  await expect(lienFacture(page)).toHaveCount(0);
  await expect(page.locator('[data-role="de-resultat"] a')).toHaveCount(0);
  expect((await page.locator('[data-role="de-resultat"]').innerText()).includes('→')).toBe(false);
});

test('EX.5 fiche retirée : l’Examiner affiche son message « introuvable » avec « Retour aux factures » ; Courrier n’ajoute aucun texte', async ({ page }) => {
  await ouvrirTri(page, 'p1', { fichePerdue: true });
  await valider(page).click();
  await lienFacture(page).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/f-nouvelle$/);
  const vide = page.locator('[data-etat="vide"]');
  await expect(vide).toContainText('introuvable');
  await expect(vide.getByRole('link', { name: 'Retour aux factures' })).toBeVisible();
  await expect(page.locator('[data-action="retour-liste"]')).toBeVisible();
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  expect(await examiner(page).innerText()).not.toMatch(/courrier/i); // l'écran d'une facture ne sait pas d'où elle vient (le menu de la coque, lui, a son entrée Courrier)
  await capturer(page, 'EX.5-fiche-retiree');
});

test('EX.6 module Factures éteint depuis : le lien d’une pièce rangée reste affiché ; son clic montre la « Page introuvable » de la coque avec « Retour à l’accueil »', async ({ page }) => {
  await ouvrirTri(page, 'p7', {}, { modules: ['courrier'] });
  await expect(lienFacture(page)).toContainText('Voir la facture');
  await lienFacture(page).click();
  await expect(page.locator('[data-role="page-introuvable"]')).toBeVisible();
  await expect(page.locator('[data-role="page-introuvable"] h1')).toHaveText('Page introuvable');
  await expect(examiner(page)).toHaveCount(0);
  await expect(page.locator('[data-role="page-introuvable"]').getByRole('link', { name: /Retour à l.accueil/ })).toBeVisible();
  await capturer(page, 'EX.6-module-factures-eteint');
});
