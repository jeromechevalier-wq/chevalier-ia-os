// Spec « Menus « … », Supprimer et Exporter » du 29/12/2026, lot A, critères 9 et 10 : « Supprimer » tout en bas de la page d'une facture, « Marquer comme test » en haut (Mode test).
// Faux réseau (données inventées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { poserFauxReseau, FICHE, LIGNES_TABLE, appelsPorte, avecRejetees } from './_faux-reseau-factures.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiches-suppression/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', fullPage: true });
const modeTest = (page, allume) => page.evaluate(async (v) => { (await import('/js/os/mode-test.js')).definirModeTest(v); }, allume);

async function ouvrirPremiere(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  const id = await page.locator('tr[data-facture]').first().getAttribute('data-facture');
  await page.goto(`/?emulateurs=1#/achatsfactures/examiner/${id}`);
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  return id;
}

test('SB-9 « Supprimer » tout en bas d’une facture rejetée : confirmation, retour à la liste avec « Annuler » qui la remet', async ({ page }) => {
  await ouvrirPremiere(page, { supprimes: [], factures: avecRejetees('a1').filter((f) => f.id === 'a1') });
  const bouton = page.locator('.page-examiner [data-action="supprimer-facture"]');
  await expect(bouton).toHaveText('Supprimer');
  await capturer(page, 'facture');
  await bouton.click();
  await expect(page.getByRole('dialog', { name: 'Supprimer la facture ?' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page).toHaveURL(/#\/achatsfactures\/liste/);
  await expect(page.locator('.toast').last()).toContainText('Facture supprimée');
  await page.locator('[data-action="toast-action"]').last().click();
  await expect.poll(async () => (await appelsPorte(page)).map((a) => a.nom).filter((n) => /supprimer|remettre/.test(n))).toEqual(['supprimer_facture', 'remettre_facture']);
});

for (const id of ['a1', 'h1']) {
  test(`SB-9 (251) facture pas rejetée (${id}) : pas de bouton « Supprimer »`, async ({ page }) => {
    await ouvrirPremiere(page, { supprimes: [], factures: LIGNES_TABLE().filter((f) => f.id === id) });
    await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
    await page.waitForTimeout(500); // la lecture « suppression installée ? » a répondu
    await expect(page.locator('[data-action="supprimer-facture"]')).toHaveCount(0);
    await capturer(page, `facture-pas-rejetee-${id}`);
  });
}

test('SB-9 base sans les pièces supprimées : pas de bouton', async ({ page }) => {
  await ouvrirPremiere(page, { factures: avecRejetees('a1').filter((f) => f.id === 'a1') });
  await expect(page.locator('[data-action="supprimer-facture"]')).toHaveCount(0);
});

const allerA = (page, route) => page.evaluate((r) => { location.hash = r; }, route);

test('SB-10 « Marquer comme test » seulement en Mode test ; confirmation d’une facture acceptée ; grisé avec sa raison pour un fournisseur de test', async ({ page }) => {
  // Une seule facture, acceptée : le faux réseau rend la première ligne quelle que soit la facture demandée.
  const acceptee = 'h1';
  await ouvrirPremiere(page, { testsFactures: [], factures: LIGNES_TABLE().filter((f) => f.id === acceptee) });
  await expect(page.locator('[data-action="marquer-test"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__faux.factures.map((f) => [f.id, f.statut]))).toEqual([[acceptee, 'acceptee']]);
  await modeTest(page, true); // l'écran suit tout de suite
  const bouton = page.locator('[data-action="marquer-test"]');
  await expect(bouton).toHaveText('Marquer comme test');
  await capturer(page, 'facture-mode-test');
  await bouton.click();
  await expect(page.getByRole('dialog')).toContainText('ne comptera plus dans les chiffres');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await page.evaluate((i) => { window.__faux.tests = [{ facture_id: i, marquee: false, par_fournisseur: true }]; }, acceptee);
  await allerA(page, '#/achatsfactures/liste');
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  await allerA(page, `#/achatsfactures/examiner/${acceptee}`);
  await expect(bouton).toBeDisabled();
  await expect(page.locator('[data-role="raison-test"]')).toContainText('fournisseur de test');
  await capturer(page, 'facture-fournisseur-test');
});

// Les essais A64-3 et A64-4, qui passaient par le menu « … » de la liste (retiré le 29/12/2026), sur la page de la facture, en Mode test.
const PHRASE_FOURNISSEUR = 'Facture d’un fournisseur de test : ce fournisseur se règle dans Réglages › Mes tests (administrateur seulement).';
const bouton = (page) => page.locator('[data-action="marquer-test"]');
const appelsTest = async (page) => (await appelsPorte(page)).filter((a) => a.nom.includes('marquer_test'));
/** La page d'UNE facture (le faux réseau rend la première ligne quelle que soit la facture demandée : on ne lui en donne qu'une), Mode test allumé. */
async function ouvrirEnModeTest(page, id, options = {}) {
  await ouvrirPremiere(page, { testsFactures: [], factures: LIGNES_TABLE().filter((f) => f.id === id), ...options });
  await modeTest(page, true);
}

test('A64-3 facture à valider : « Marquer comme test » sans fenêtre, puis « Ce n’est plus un test » la démarque', async ({ page }) => {
  await ouvrirEnModeTest(page, 'a1');
  await bouton(page).click();
  await expect(page.locator('.toast').last()).toContainText('Facture marquée « test »');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await capturer(page, 'A64-3-marquee');
  await expect(bouton(page)).toHaveText('Ce n’est plus un test');
  await bouton(page).click();
  await expect(bouton(page)).toHaveText('Marquer comme test');
  expect((await appelsTest(page)).map((a) => [a.nom, a.corps])).toEqual([['marquer_test_facture', { facture_id: 'a1' }], ['demarquer_test_facture', { facture_id: 'a1' }]]);
});

test('A64-3 facture acceptée : une fenêtre de confirmation d’abord ; « Annuler » n’envoie rien ; au retrait aussi', async ({ page }) => {
  await ouvrirEnModeTest(page, 'h1');
  await bouton(page).click();
  await expect(page.getByRole('dialog')).toContainText('Cette facture ne comptera plus dans les chiffres : tableau de bord, prix des articles, budget du chantier.');
  await capturer(page, 'A64-3-confirmation');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  expect(await appelsTest(page)).toEqual([]);
  await bouton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Marquer comme test' }).click();
  await expect(bouton(page)).toHaveText('Ce n’est plus un test');
  await bouton(page).click();
  await expect(page.getByRole('dialog')).toContainText('Cette facture comptera de nouveau dans les chiffres');
  await page.getByRole('dialog').getByRole('button', { name: 'Ce n’est plus un test' }).click();
  await expect(bouton(page)).toHaveText('Marquer comme test');
  expect((await appelsTest(page)).map((a) => a.nom)).toEqual(['marquer_test_facture', 'demarquer_test_facture']);
});

test('A64-3 refus du serveur : son message est dit, la facture n’est pas marquée', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur refuse exprès' });
  await ouvrirEnModeTest(page, 'a1', { refusTest: 'Refus fictif du serveur.' });
  await bouton(page).click();
  await expect(page.locator('.toast-erreur')).toContainText('Refus fictif du serveur.');
  await expect(bouton(page)).toHaveText('Marquer comme test');
  await capturer(page, 'A64-3-refus');
});

for (const [titre, marquee] of [['facture d’un fournisseur de test', false], ['facture marquée à la main ET d’un fournisseur de test', true]]) {
  test(`A64-4 ${titre} : « Ce n’est plus un test » grisé (jamais caché), raison en infobulle et en ligne grise ; aucun appel`, async ({ page }) => {
    await ouvrirEnModeTest(page, 'h1', { testsFactures: [{ facture_id: 'h1', marquee, par_fournisseur: true }] });
    await expect(bouton(page)).toHaveText('Ce n’est plus un test');
    await expect(bouton(page)).toBeDisabled();
    await expect(bouton(page)).toHaveAttribute('title', PHRASE_FOURNISSEUR);
    await expect(page.locator('[data-role="raison-test"]')).toHaveText(PHRASE_FOURNISSEUR);
    await bouton(page).click({ force: true });
    expect(await appelsTest(page)).toEqual([]);
  });
}

test('M23-1 compte lecteur : la page d’une facture ne propose pas « Marquer comme test »', async ({ page }) => {
  await ouvrirEnModeTest(page, 'a1');
  await expect(bouton(page)).toBeVisible();
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await modeTest(page, false);
  await modeTest(page, true); // la page se redessine avec le rôle
  await expect(bouton(page)).toHaveCount(0);
});
