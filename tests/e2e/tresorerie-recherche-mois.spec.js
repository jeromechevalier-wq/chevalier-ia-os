// Trésorerie : « la recherche signale les autres mois » (dessin validé 01). Faux réseau (_tresorerie-faux.js), données inventées, 1280×800.
// Captures dans tests/e2e/captures/tresorerie-recherche-mois/ (jamais commitées). Le nom de chaque test commence par le point de la spec (1 à 5).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, ligne, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-recherche-mois/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ecran = (page) => page.locator('[data-module="tresorerie"]');
const champ = (page) => ecran(page).getByPlaceholder('Rechercher une ligne');
const zone = (page) => ecran(page).locator('[data-role="ailleurs"]');
const phrase = (page) => zone(page).locator('[data-role="phrase-ailleurs"]');
const pastilles = (page) => zone(page).locator('[data-role="mois-trouve"]');
const rangees = (page) => ecran(page).locator('tr[data-echeance]');
const lecturesTous = (page) => page.evaluate(() => window.__lecturesTous ?? 0);
const onglet = (page, mois) => ecran(page).locator(`.tresorerie-onglet[data-mois="${mois}"]`);

const E = (sur) => ligne({ nom: 'Société Exemple', ...sur });
const JEU = () => [
  ...LIGNES(),
  E({ numero: 'FA-901', date_echeance: '2027-01-15', date_saisie: '2027-01-15', montant_signe: -120000 }),
  E({ numero: 'FA-902', date_echeance: '2027-01-30', date_saisie: '2027-01-30', montant_signe: -45000 }),
  E({ numero: 'FA-800', date_echeance: '2026-10-10', date_saisie: '2026-10-10', regle_le: '2026-10-11', moyen: 'cheque' }),
];

/** `pret` : ce qui dit que le tableau est lu (un mois sans aucune facture n'a pas de tableau, seulement le champ). */
async function ouvrir(page, options = {}, route = 'tresorerie/tableau', pret = '[data-role="corps"] table') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: JEU(), ...options });
  await connecter(page, JEROME, { route });
  await expect(ecran(page).locator(pret)).toBeVisible();
}
const theme = (page, t) => page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t);
/** La feuille et la barre d'état tiennent dans la fenêtre, la page ne défile pas. */
async function toutTient(page) {
  await expect.poll(() => page.evaluate(() => {
    const b = document.querySelector('.tresorerie-barre-etat').getBoundingClientRect();
    const d = document.scrollingElement;
    return b.bottom <= window.innerHeight && d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth;
  })).toBe(true);
}

test('1 dès qu\'un mot est tapé, les autres mois qui ont des résultats sont en pastilles avec leur nombre', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('exemple');
  await expect(pastilles(page)).toHaveText(['Janvier 27 (2)', 'Octobre 26 (1)']);
  await toutTient(page);
  await capturer(page, '1-pastilles-sombre');
  await theme(page, 'clair');
  await capturer(page, '1-pastilles-clair');
});

test('2 rien dans le mois ouvert : la phrase le dit ; rien nulle part : « Aucune ligne, dans aucun mois. »', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('exemple');
  await expect(phrase(page)).toHaveText('Rien en décembre 26. Trouvé ailleurs :');
  await expect(ecran(page).locator('[data-etat="vide"]')).toHaveText(/Rien ici\./);
  await capturer(page, '2-rien-ce-mois');
  await champ(page).fill('introuvable');
  await expect(phrase(page)).toHaveText('Aucune ligne, dans aucun mois.');
  await expect(pastilles(page)).toHaveCount(0);
  await capturer(page, '2-rien-nulle-part');
});

test('3 un clic sur une pastille ouvre le mois ; le mot reste, dans le champ et dans l\'adresse, même après rechargement', async ({ page }) => {
  await ouvrir(page);
  await champ(page).fill('exemple');
  await pastilles(page).filter({ hasText: 'Janvier 27' }).click();
  await expect(onglet(page, '2027-01')).toHaveAttribute('aria-selected', 'true');
  await expect(champ(page)).toHaveValue('exemple');
  await expect(rangees(page)).toHaveCount(2);
  await expect(phrase(page)).toHaveText('2 lignes en janvier 27. Aussi dans :');
  await expect(pastilles(page)).toHaveText(['Octobre 26 (1)']);
  await expect.poll(() => page.url()).toMatch(/mois=2027-01/);
  expect(page.url()).toMatch(/q=exemple/);
  await capturer(page, '3-apres-clic');
  await page.reload();
  await expect(champ(page)).toHaveValue('exemple');
  await expect(phrase(page)).toHaveText('2 lignes en janvier 27. Aussi dans :');
  // Retour au mois courant : il n'est pas écrit dans l'adresse.
  await onglet(page, '2026-12').click();
  await expect(phrase(page)).toHaveText('Rien en décembre 26. Trouvé ailleurs :');
  expect(page.url()).not.toMatch(/mois=/);
});

test('4 mêmes règles que le tableau : accents et majuscules, vue « À payer », filtre de colonne ; rien dans une vue « tous les mois »', async ({ page }) => {
  await ouvrir(page, {}, 'tresorerie/tableau?vue=a_payer');
  await champ(page).fill('ÉXÊMPLE');
  await expect(pastilles(page)).toHaveText(['Janvier 27 (2)']);   // la ligne payée d'octobre n'est pas « à payer »
  await page.goto(page.url().replace(/#.*$/, '#/tresorerie/tableau?numero=FA-901&q=exemple'));
  await expect(pastilles(page)).toHaveText(['Janvier 27 (1)']);
  await toutTient(page);
  await capturer(page, '4-avec-filtre');
  await pastilles(page).click();
  await expect(rangees(page)).toHaveCount(1);
  await expect(phrase(page)).toHaveText('1 ligne en janvier 27.');
  await toutTient(page);
  await page.goto(page.url().replace(/#.*$/, '#/tresorerie/tableau?vue=en_retard&q=exemple'));
  await expect(ecran(page).locator('[data-role="sous-titre"]')).toContainText('tous les mois');
  await expect(zone(page)).toBeHidden();
});

test('1 « Sans date » : pastille quand un autre mois que le courant est ouvert ; le clic ouvre la vue', async ({ page }) => {
  await ouvrir(page, { lignes: [...JEU(), E({ numero: 'FA-950', date_echeance: null, date_saisie: null })] });
  await champ(page).fill('exemple');
  await expect(pastilles(page)).toHaveText(['Janvier 27 (2)', 'Octobre 26 (1)']);
  await expect(rangees(page)).toHaveCount(1);
  await onglet(page, '2027-01').click();
  await expect(pastilles(page)).toHaveText(['Décembre 26 (1)', 'Octobre 26 (1)', 'Sans date (1)']);
  await pastilles(page).filter({ hasText: 'Sans date' }).click();
  await expect(ecran(page).locator('[data-role="sous-titre"]')).toContainText('tous les mois');
  await expect(champ(page)).toHaveValue('exemple');
  await expect(rangees(page)).toHaveCount(1);
  await expect(zone(page)).toBeHidden();
});

test('1 trop de mois pour une ligne : « + N mois ▾ » garde les autres', async ({ page }) => {
  const mois = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2027-01', '2027-02', '2027-03'];
  await ouvrir(page, { lignes: mois.map((m) => E({ date_echeance: `${m}-10`, date_saisie: `${m}-10`, ...(m < '2026-12' ? { regle_le: `${m}-11` } : {}) })) }, 'tresorerie/tableau', '[data-role="onglets"]');
  await champ(page).fill('exemple');
  const plus = zone(page).locator('[data-role="mois-trouve-plus"]');
  await expect(plus).toBeVisible();
  const vues = await pastilles(page).count();
  await expect(plus).toHaveText(`+ ${mois.length - vues} mois`);
  expect(await zone(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().height < 40)).toBe(true);
  await toutTient(page);
  await capturer(page, '1-debordement');
  await plus.click();
  const menu = page.locator('#menu-mois-trouves');
  await expect(menu.getByRole('menuitem').or(menu.locator('button'))).toHaveCount(mois.length - vues);
  await capturer(page, '1-debordement-menu');
  await menu.getByText('Janvier 26 (1)').click();
  await expect(onglet(page, '2026-01')).toHaveAttribute('aria-selected', 'true');
});

test('5 champ vide : rien ne s\'affiche et rien n\'est lu ; la frappe ne fait qu\'UNE lecture', async ({ page }) => {
  await ouvrir(page);
  await expect(zone(page)).toBeHidden();
  const haut = () => ecran(page).locator('[data-role="zone-feuille"]').evaluate((e) => e.getBoundingClientRect().top);
  const avant = await haut();
  expect(await lecturesTous(page)).toBe(0);
  await capturer(page, '5-champ-vide');
  await champ(page).pressSequentially('exemple', { delay: 30 });
  await expect(pastilles(page)).toHaveCount(2);
  await champ(page).pressSequentially(' x', { delay: 30 });
  await expect(phrase(page)).toHaveText('Aucune ligne, dans aucun mois.');
  expect(await lecturesTous(page)).toBe(1);
  await champ(page).fill('');
  await expect(zone(page)).toBeHidden();
  expect(await haut()).toBe(avant);
});

test('5 en attente : aucune phrase « Rien… » ; une réponse dépassée est ignorée', async ({ page }) => {
  await ouvrir(page, { tousEnAttente: true, tousPremiereVide: true });
  await champ(page).fill('exemple');
  await expect.poll(() => lecturesTous(page)).toBe(1);
  await expect(phrase(page)).toHaveCount(0);
  await capturer(page, '5-attente');
  await onglet(page, '2026-11').click();   // le tableau est relu : une seconde lecture de tous les mois remplace la première
  await expect.poll(() => lecturesTous(page)).toBe(2);
  await page.evaluate(() => window.__libererTous[1]());
  await expect(pastilles(page).filter({ hasText: 'Janvier 27 (2)' })).toBeVisible();
  await page.evaluate(() => window.__libererTous[0]());
  await page.waitForTimeout(300);
  await expect(pastilles(page).filter({ hasText: 'Janvier 27 (2)' })).toBeVisible();
});

test('5 la lecture échoue : aucune pastille ni phrase, le tableau reste cherché', async ({ page }) => {
  await ouvrir(page, { tousRefus: true });
  await champ(page).fill('exemple');
  await expect.poll(() => lecturesTous(page)).toBe(1);
  await expect(zone(page)).toBeHidden();
  await expect(ecran(page).locator('[data-etat="vide"]')).toBeVisible();
  await capturer(page, '5-erreur');
});
