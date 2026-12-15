// Module Prévisionnel, PR 11 : lire une balance PDF. Un test par critère visible (le nom commence par 11.<n>), une capture par critère, en thème sombre ET clair. Ordinateur seulement.
// Aucun réseau réel, aucun vrai PDF, aucune vraie IA : la porte est le VRAI service du serveur sur une fausse base (tests/e2e/_previsionnel-faux.js) ; le service du navigateur n'a pas de clé d'IA,
// le code lit seul (le repli IA est essayé dans tests/previsionnel-balance-pdf-porte.test.js). Données inventées (comptes 6xxxxx / 7xxxxx, montants de 100 €).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { balancePdf, pdfPositions } from '../_previsionnel-balance-pdf.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel-balance-pdf/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};
const E = 100;
const pdf = (fin, lignes, extra = {}) => Buffer.from(balancePdf({ lignes, tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: `du 01/01/2026 au ${fin}`, ...extra }).octets);
const JANVIER = () => pdf('31/01/2026', [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]]);
const FEVRIER = (extra) => pdf('28/02/2026', [['601000', 'Achats 1', 3400 * E, 200 * E], ['700000', 'Produit 1', 150 * E, 9000 * E]], extra);
const PDF = 'application/pdf';

async function ouvrir(page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Février/).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Février');
  return faux;
}
const fenetre = (page) => page.locator('.dialogue');
const envoyer = async (page, fichiers) => {
  await tout(page).locator('[data-action="documents"]').click();
  await expect(fenetre(page).locator('[data-role="documents"]')).toBeVisible();
  await fenetre(page).locator('[data-action="ajouter-documents"]').click();
  const ajout = page.locator('.dialogue').last();
  await ajout.locator('input[data-champ="documents-previsionnel"]').setInputFiles(fichiers);
  await expect(ajout.locator('[data-role="fichiers-choisis"] li')).toHaveCount(fichiers.length);
  return ajout;
};

test('11.1 par le code : deux balances PDF déposées sont lues (état « lu »), la case de février est calculée (cumul de février moins cumul de janvier)', async ({ page }) => {
  await ouvrir(page);
  const ajout = await envoyer(page, [{ name: 'Balance fevrier.pdf', mimeType: PDF, buffer: FEVRIER() }, { name: 'Balance janvier.pdf', mimeType: PDF, buffer: JANVIER() }]);
  const choisis = ajout.locator('[data-role="fichiers-choisis"] li');
  await expect(choisis.nth(0).locator('select')).toHaveValue('balance');
  await choisis.nth(1).locator('select').selectOption('balance_precedente');
  await capturer(page, '11.1-ajout-pdf');
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.locator('.dialogue')).toHaveCount(1);
  const docs = fenetre(page).locator('[data-role="utilises"] .previsionnel-document');
  await expect(docs).toHaveCount(2);
  for (const nom of ['Balance fevrier.pdf', 'Balance janvier.pdf']) await expect(docs.filter({ hasText: nom }).locator('[data-role="etat-lecture"]')).toHaveText(/^lu$/);   // l'état de lecture lui-même, pas le nom du fichier
  await expect(docs.filter({ hasText: 'gardé' })).toHaveCount(0);
  await capturer(page, '11.1-documents-lus');
  await fenetre(page).last().locator('.dialogue-pied').getByRole('button', { name: 'Fermer', exact: true }).click();
  const produit = tout(page).locator('tr.previsionnel-ligne').filter({ hasText: 'Produit 1' }).first().locator('td[data-mois="2"]');
  await expect(produit).toContainText('950');   // (9 000 − 150) − (8 000 − 100) = 950 €
  await capturer(page, '11.1-case-calculee');
});

test('11.3 total : un total imprimé qui ne tombe pas juste est dit en une phrase, la balance est quand même lue', async ({ page }) => {
  await ouvrir(page);
  const ajout = await envoyer(page, [{ name: 'Balance janvier.pdf', mimeType: PDF, buffer: pdf('31/01/2026', [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]], { totalFaux: 12345 }) }]);
  await ajout.locator('[data-role="fichiers-choisis"] li').nth(0).locator('select').selectOption('balance_precedente');
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  const note = page.locator('#toasts .toast').filter({ hasText: 'ne correspond pas au total imprimé' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('Balance janvier.pdf');
  await capturer(page, '11.3-total-different');
  await expect(fenetre(page).locator('[data-role="utilises"] .previsionnel-document').filter({ hasText: 'Balance janvier.pdf' }).locator('[data-role="etat-lecture"]')).toHaveText(/^lu$/);
});

test('11.1 scan : un PDF sans texte est gardé, avec la phrase « Lecture impossible : demande la balance en Excel ou saisis les montants. »', async ({ page }) => {
  await ouvrir(page);
  const ajout = await envoyer(page, [{ name: 'Balance scan.pdf', mimeType: PDF, buffer: Buffer.from(pdfPositions([[], []])) }]);
  await ajout.getByRole('button', { name: 'Envoyer' }).click();
  const note = page.locator('#toasts .toast').filter({ hasText: 'Lecture impossible : demande la balance en Excel ou saisis les montants.' });
  await expect(note).toBeVisible();
  await capturer(page, '11.1-scan');
  await expect(fenetre(page).locator('.previsionnel-document').filter({ hasText: 'Balance scan.pdf' })).toContainText('gardé');
});
