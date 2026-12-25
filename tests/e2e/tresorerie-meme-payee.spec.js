// Module Trésorerie, T60 lot B (migration 200) : la même facture sur deux lignes, dont celle en trop est payée. Critères B8 et B17 à l'écran. Porte : le faux réseau de _tresorerie-faux.js. Données inventées.
// Captures dans tests/e2e/captures/tresorerie-meme-payee/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, attendreCalme } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne } from './_tresorerie-faux.js';

const HOTE = new URL(FIRESTORE).host;
const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-meme-payee/', import.meta.url));
const ligneDe = (page, texte) => page.locator('tr[data-echeance]', { hasText: texte });
const plat = (s) => s.replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();

const COMMUN = { payee_le: '2026-12-12', deux_payees: false, report_possible: true, echeance_gardee: '2026-12-30', montant: 120000, moyen: 'cheque' };
const M = { role: 'gardee', autre_ligne_id: 'la', ...COMMUN };
const A = { role: 'payee', autre_ligne_id: 'lm', ...COMMUN };
const gardee = (meme = M) => ligne({ ligne_id: 'lm', nom: 'Société A', numero: 'FA-M', origine: 'achats', montant_signe: -120000, date_echeance: '2026-12-30', date_saisie: '2026-12-30', meme_payee: meme });
const payee = (meme = A) => ligne({ ligne_id: 'la', nom: 'Société A', numero: 'FA-A', origine: 'achats', montant_signe: -120000, date_echeance: '2026-12-10', date_saisie: '2026-12-10', regle_le: '2026-12-12', moyen: 'cheque', meme_payee: meme });
const LIGNES = () => [gardee(), payee(), ligne({ nom: 'Société C', numero: 'FA-303' })];

async function ouvrir(page, { theme = 'clair', lignes = LIGNES(), ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes, ...options });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(page.locator('[data-module="tresorerie"] table')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  await attendreCalme(page);
}
const fond = (el) => el.evaluate((n) => getComputedStyle(n).backgroundColor);
const appels = (page) => page.evaluate(() => (window.__ecritures ?? []).filter((e) => e.nom === 'tresorerie_reporter_paiement'));

for (const theme of ['clair', 'sombre']) {
  test(`B17 le tableau : alerte jaune des deux côtés, bouton sur la ligne gardée seulement (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    const m = ligneDe(page, 'FA-M').locator('td[data-role="etat"]');
    const a = ligneDe(page, 'FA-A').locator('td[data-role="etat"]');
    expect(plat(await m.locator('[data-role="meme-payee"]').innerText())).toBe('⚠ même facture que la ligne payée le 12/12/2026 : ne pas payer deux fois');
    expect(plat(await a.locator('[data-role="meme-payee"]').innerText())).toBe('⚠ même facture que la ligne à payer le 30/12/2026 : ne pas payer deux fois');
    await expect(m.locator('[data-role="reporter-paiement"]')).toHaveText('Reporter le paiement ici');
    await expect(page.locator('[data-role="reporter-paiement"]')).toHaveCount(1);
    expect(await fond(m.locator('[data-role="meme-payee"]')), 'jaune, jamais rouge').toBe('rgb(255, 216, 77)');
    const [caseEtat, etiquette] = [await m.boundingBox(), await m.locator('[data-role="meme-payee"]').boundingBox()];
    expect(etiquette.x).toBeGreaterThanOrEqual(caseEtat.x - 1);
    expect(etiquette.x + etiquette.width).toBeLessThanOrEqual(caseEtat.x + caseEtat.width + 1);
    await page.screenshot({ path: `${DOSSIER}tableau-${theme}.png` });
  });

  test(`B17 la fenêtre de la ligne gardée : le bandeau et le bouton (${theme})`, async ({ page }) => {
    await ouvrir(page, { theme });
    await ligneDe(page, 'FA-M').locator('td[data-role="montant"]').click();
    const bandeau = page.locator('.dialogue-tresorerie [data-role="bandeau-meme"]');
    expect(plat(await bandeau.locator('strong').innerText())).toBe('⚠ Même facture que la ligne payée le 12/12/2026 : ne pas payer deux fois.');
    expect(plat(await bandeau.locator('p').innerText())).toContain('(1 200,00 €, chèque)');
    await expect(bandeau.locator('[data-role="reporter-paiement"]')).toBeVisible();
    const style = await bandeau.locator('[data-role="reporter-paiement"]').evaluate((n) => { const s = getComputedStyle(n); return [s.backgroundColor, s.borderTopStyle, s.borderTopWidth, s.borderTopColor]; });
    expect(style, 'comme au tableau : fond blanc, bord gris').toEqual(['rgb(255, 255, 255)', 'solid', '1px', 'rgb(154, 154, 154)']);
    await page.waitForTimeout(600);   // la fenêtre apparaît en fondu
    await page.screenshot({ path: `${DOSSIER}fenetre-${theme}.png`, animations: 'disabled' });
  });
}

test('B17 la fenêtre de la ligne payée : le même bandeau, sans bouton', async ({ page }) => {
  await ouvrir(page);
  await ligneDe(page, 'FA-A').locator('td[data-role="montant"]').click();
  const bandeau = page.locator('.dialogue-tresorerie [data-role="bandeau-meme"]');
  await expect(bandeau.locator('strong')).toContainText('ligne à payer');
  await expect(bandeau.locator('[data-role="reporter-paiement"]')).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DOSSIER}fenetre-payee.png`, animations: 'disabled' });
});

test('B17 un clic : bouton occupé, un seul appel, « Paiement reporté. », le tableau relu, la ligne ne s\'ouvre pas', async ({ page }) => {
  await ouvrir(page, { delaiEcriture: 1500 });
  const bouton = ligneDe(page, 'FA-M').locator('[data-role="reporter-paiement"]');
  await bouton.click();
  await expect(bouton).toBeDisabled();
  await expect(bouton).toHaveText('Report en cours…');
  await page.screenshot({ path: `${DOSSIER}en-cours.png` });
  await expect(page.locator('.toast')).toContainText('Paiement reporté.');
  await expect(ligneDe(page, 'FA-A')).toHaveCount(0);
  await expect(page.locator('.dialogue')).toHaveCount(0);
  const envoyes = await appels(page);
  expect(envoyes.map((e) => e.corps)).toEqual([{ ligne_gardee_id: 'lm', ligne_payee_id: 'la' }]);
  await page.screenshot({ path: `${DOSSIER}apres-le-clic.png` });
});

test('B17 refus : la phrase jaune et noire, le tableau relu, la page entière reste là', async ({ page }) => {
  await ouvrir(page, { refusEcriture: { statut: 409, code: 'reporter_deja_engagee', message: 'Report impossible : cette ligne a déjà un paiement. Rien n’a changé.' } });
  const lectures = await page.evaluate(() => window.__lectures);
  await ligneDe(page, 'FA-M').locator('[data-role="reporter-paiement"]').click();
  await expect(page.locator('.toast-attention')).toHaveText('⚠ Report impossible : cette ligne a déjà un paiement. Rien n’a changé.');
  await expect.poll(() => page.evaluate(() => window.__lectures)).toBeGreaterThan(lectures);
  await expect(ligneDe(page, 'FA-M')).toBeVisible();
  expect(await page.locator('.toast-attention .tresorerie-signe').evaluate((n) => getComputedStyle(n).color), 'signe jaune').toBe('rgb(255, 216, 77)');
  await page.waitForTimeout(600);   // le message apparaît en fondu
  await page.screenshot({ path: `${DOSSIER}refus.png`, animations: 'disabled' });
});

test('B8 les deux payées : « payée deux fois ? », aucun bouton', async ({ page }) => {
  const d = { deux_payees: true, report_possible: false };
  const m = gardee({ ...M, ...d });
  await ouvrir(page, { lignes: [{ ...m, regle_le: '2026-12-13', moyen: 'virement' }, payee({ ...A, ...d })] });
  await expect(page.locator('[data-role="meme-payee"]')).toHaveText(['⚠ payée deux fois ?', '⚠ payée deux fois ?']);
  await expect(page.locator('[data-role="reporter-paiement"]')).toHaveCount(0);
  await page.screenshot({ path: `${DOSSIER}deux-payees.png` });
});

test('B17 liste « Retirées » : la raison du report', async ({ page }) => {
  await ouvrir(page, { retirees: [{ ligne_id: 'la', nom: 'Société A', numero: 'FA-A', date_piece: '2026-12-01', montant: 120000, signe: -1, origine: 'achats', raison: 'Doublon : paiement reporté sur la facture gardée', auto: false, retiree_le: '2026-12-15' }] });
  await page.locator('[data-role="lien-retirees"]').click();
  await expect(page.locator('[data-role="retirees"]')).toContainText('Doublon : paiement reporté sur la facture gardée');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DOSSIER}retirees.png`, animations: 'disabled' });
});

test('B17 une ligne hors couple : la même case qu\'avec un serveur d\'avant (aucune clé)', async ({ page }) => {
  const caseDe = () => ligneDe(page, 'FA-303').evaluate((n) => n.outerHTML);
  await ouvrir(page, { lignes: [ligne({ nom: 'Société C', numero: 'FA-303' })] });
  await expect(page.locator('[data-role="meme-payee"]')).toHaveCount(0);
  const html = await caseDe();
  expect(html).not.toContain('meme');
  await page.screenshot({ path: `${DOSSIER}hors-couple.png` });
});
