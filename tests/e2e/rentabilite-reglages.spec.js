// Réglages « Rentabilité chantier » (25/12/2026) : RC4-C1 à RC4-C12. Aucun réseau réel : tests/e2e/_faux-rentabilite.js, données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, jour } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, rallumerChangementDeMode, couleurTheme } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const RESERVE = 'Seul l’administrateur de l’appli change le mode.';
const PAS_POSSIBLE = 'Le mode « Outil tiers : Suivi Chantier » n\'est pas encore possible.';
const SANS_CONNEXION = 'Le mode « Outil tiers : Suivi Chantier » est noté dans cet espace, mais la connexion au logiciel de chantier n\'est pas encore faite : les chiffres ne peuvent pas arriver.';
test.use({ viewport: { width: 1400, height: 900 } });

async function ouvrir(page, options = {}, { compte = JEROME, modules = ['achatsfactures', 'rentabilite'], theme = 'clair', ouvert = true } = {}) {
  if (ouvert) await rallumerChangementDeMode(page); // `ouvert: false` : l'appli telle qu'elle est livrée
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxRentabilite(page, options);
  await connecter(page, compte, { route: 'reglages/rentabilite', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}
const carte = (page) => page.locator('#reglages-rentabilite-mode');
const bloc = (page, mode) => carte(page).locator(`[data-mode="${mode}"]`);
const bouton = (page) => carte(page).locator('[data-action="changer-mode"]');
const appels = (page, motif) => page.evaluate((m) => window.__appels.filter((a) => a.chemin.includes(m)), motif);
const ouvrirFenetre = async (page) => { await bouton(page).click(); return page.getByRole('dialog', { name: 'Revenir au mode autonome ?' }); };
const oui = (fenetre) => fenetre.getByRole('button', { name: 'Oui, passer en autonome' });

test('RC4-C1 module allumé : la section et sa carte, feuille du module chargée en arrivant par les Réglages', async ({ page }) => {
  await ouvrir(page);
  await expect(page.getByRole('heading', { name: 'Chantier', exact: true, level: 2 })).toBeVisible();
  await expect(carte(page).getByRole('heading', { level: 2 })).toHaveText('D\'où viennent les chiffres');
  await expect(page.locator('link[data-rentabilite]')).toHaveCount(1);
  await expect(page.locator('[data-role="aucun-reglage"]')).toHaveCount(0);
});

test('RC4-C1 module éteint : rien', async ({ page }) => {
  await ouvrir(page, {}, { modules: ['achatsfactures'] });
  await attendreCalme(page);
  await expect(carte(page)).toHaveCount(0);
  expect(await appels(page, 'rentabilite_mode')).toHaveLength(0);
});

test('RC4-C2, C3, C4 et C5 mode autonome, administrateur : « Autonome » en service, « Relié » grisé et sans effet, phrase, aucun bouton', async ({ page }) => {
  await ouvrir(page);
  await expect(bloc(page, 'autonome')).toHaveAttribute('aria-current', 'true');
  await expect(bloc(page, 'relie')).not.toHaveAttribute('aria-current', /.*/);
  await expect(bloc(page, 'autonome')).toContainText('Tout se saisit ici : les chantiers, le vendu, les heures de chaque personne.');
  await expect(bloc(page, 'autonome').locator('strong')).toHaveText('Autonome');
  await expect(bloc(page, 'relie').locator('strong')).toHaveText('Outil tiers : Suivi Chantier');
  await expect(bloc(page, 'relie')).toContainText('Les chantiers, le vendu, les tâches et les heures arrivent du logiciel de chantier. Les achats partent d\'ici.');
  await expect(bloc(page, 'relie').locator('[data-role="pas-possible"]')).toHaveText('Pas encore possible');
  await expect(carte(page).locator('[data-role="mode-reserve"]')).toHaveText(PAS_POSSIBLE);
  await expect(carte(page).locator('input')).toHaveCount(0);
  await expect(bouton(page)).toHaveCount(0);
  await capturer(page, 'r1-autonome-administrateur');
  const avant = (await page.evaluate(() => window.__appels.length));
  await bloc(page, 'relie').click({ position: { x: 300, y: 40 } });
  await bloc(page, 'autonome').click();
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
  expect(await appels(page, 'rentabilite_mode')).toHaveLength(1);
  await bloc(page, 'relie').locator('.bouton-info').click();
  await expect(bloc(page, 'relie').locator('.bulle-info')).toHaveText('La connexion au logiciel de chantier n\'est pas encore faite.');
  await expect(bloc(page, 'relie').locator('.bulle-info')).toBeVisible();
  await page.screenshot({ path: join(DOSSIER, 'r2-bulle-pas-possible.png') });
});

test('223-9 la date de départ du mode, en lecture seule', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', depuisLe: '2025-01-01' }, { compte: CHARLES });
  await expect(carte(page).locator('[data-role="mode-depuis"]')).toHaveText('Mode « Outil tiers : Suivi Chantier » en service depuis le 01/01/2025.');
  await expect(carte(page).locator('input')).toHaveCount(0);
  await expect(bouton(page)).toHaveCount(0);
  await capturer(page, '223-reglages-date');
});

test('RC4-C4 et C5 mode autonome, autre compte : la phrase, aucun bouton', async ({ page }) => {
  await ouvrir(page, {}, { compte: CHARLES });
  await expect(carte(page).locator('[data-role="mode-reserve"]')).toHaveText(RESERVE);
  await expect(bloc(page, 'autonome')).toHaveAttribute('aria-current', 'true');
  await expect(bouton(page)).toHaveCount(0);
  await capturer(page, 'r3-autonome-autre-compte');
});

test('RC4-C6 mode relié, administrateur : « Relié » en service, la phrase et le bouton', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  await expect(bloc(page, 'relie')).toHaveAttribute('aria-current', 'true');
  await expect(bloc(page, 'autonome')).not.toHaveAttribute('aria-current', /.*/);
  await expect(carte(page).locator('[data-role="relie-sans-connexion"]')).toHaveText(SANS_CONNEXION);
  await expect(carte(page).locator('[data-role="pas-possible"]')).toHaveCount(0);
  await expect(bouton(page)).toHaveText('Changer de mode…');
  await capturer(page, 'r4-relie-administrateur');
});

test('RC4-C7 mode relié, autre compte : pas de bouton', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' }, { compte: CHARLES });
  await expect(carte(page).locator('[data-role="relie-sans-connexion"]')).toBeVisible();
  await expect(bouton(page)).toHaveCount(0);
});

test('RC4-C8 et C9 la fenêtre : aujourd’hui par défaut, un seul envoi exact après deux clics, mode relu', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  const fenetre = await ouvrirFenetre(page);
  await expect(fenetre.locator('[data-champ="depuis-le"]')).toHaveValue(jour(0));
  await expect(fenetre).toContainText('Changer de mode n\'efface rien : on choisit une date, les chiffres d\'avant gardent leur origine.');
  await fenetre.locator('[data-champ="depuis-le"]').fill('');
  await expect(oui(fenetre)).toBeDisabled();
  await fenetre.locator('[data-champ="depuis-le"]').fill(jour(0));
  await capturer(page, 'r5-fenetre');
  await oui(fenetre).evaluate((b) => { b.click(); b.click(); });
  await expect(fenetre).toHaveCount(0);
  await expect(page.getByText('Mode autonome en service.')).toBeVisible();
  await expect(bloc(page, 'autonome')).toHaveAttribute('aria-current', 'true');
  await expect(bouton(page)).toHaveCount(0);
  const envois = await appels(page, 'regler_mode_rentabilite');
  expect(envois).toHaveLength(1);
  expect(envois[0].corps).toEqual({ mode: 'autonome', depuis_le: jour(0) });
  expect(await appels(page, 'rentabilite_mode')).toHaveLength(2);
});

test('RC4-C9 date future : le mode relu reste relié, le message dit la date', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  const fenetre = await ouvrirFenetre(page);
  await fenetre.locator('[data-champ="depuis-le"]').fill(jour(10));
  await oui(fenetre).click();
  await expect(page.getByText(`Le mode autonome vaudra à partir du ${jour(10).split('-').reverse().join('/')}.`)).toBeVisible();
  await expect(bloc(page, 'relie')).toHaveAttribute('aria-current', 'true');
});

test('RC4-C9 réponse inchangée', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', modeInchange: true });
  await oui(await ouvrirFenetre(page)).click();
  await expect(page.getByText('Rien n\'a changé : c\'était déjà ce réglage.')).toBeVisible();
});

test('RC4-C10 refus du serveur : sa phrase dans la fenêtre, qui reste ouverte ; rien ne change', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { mode: 'relie', refusMode: { statut: 403, code: 'mode_rentabilite_reserve', message: RESERVE } });
  const fenetre = await ouvrirFenetre(page);
  await oui(fenetre).click();
  await expect(fenetre.getByRole('alert')).toHaveText(RESERVE);
  await expect(oui(fenetre)).toBeEnabled();
  await expect(fenetre.getByRole('alert')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, 'r6-refus');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(bloc(page, 'relie')).toHaveAttribute('aria-current', 'true');
  expect(await appels(page, 'rentabilite_mode')).toHaveLength(1);
});

test('RC4-C11 lecture en panne : la phrase et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { panne: ['mode'] });
  await expect(carte(page).locator('[data-etat="erreur"]')).toContainText('Le mode n\'a pas pu être lu.');
  await capturer(page, 'r7-panne');
  await page.evaluate(() => { window.__faux.panne = []; });
  await carte(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(bloc(page, 'autonome')).toHaveAttribute('aria-current', 'true');
});

test('RC4-C11 accès à renouveler pendant la lecture du mode : « Reconnecte-toi » et « Réessayer »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusLecture: { statut: 401, code: 'jeton_refuse' } });
  await expect(carte(page).locator('[data-etat="acces"]')).toContainText('Reconnecte-toi');
  await page.evaluate(() => { window.__faux.refusLecture = null; });
  await carte(page).getByRole('button', { name: 'Réessayer' }).click();
  await expect(bloc(page, 'autonome')).toHaveAttribute('aria-current', 'true');
});

test('RC4-C11 serveur pas encore en ligne (fonction refusée) : « pas encore installée », jamais « Reconnecte-toi »', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { refusLecture: { statut: 403, code: 'fonction_refusee' } });
  await expect(carte(page).locator('[data-etat="pas-installe"]')).toHaveText('La rentabilité n\'est pas encore installée dans cet espace.');
  await expect(carte(page)).not.toContainText('Reconnecte-toi');
});

test('RC4-C11 base sans la migration 187 : la phrase, sans erreur dans la console', ATTENDUES, async ({ page }) => {
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') erreurs.push(m.text()); });
  await ouvrir(page, { sansMigration: true });
  await expect(carte(page).locator('[data-etat="pas-installe"]')).toHaveText('La rentabilité n\'est pas encore installée dans cet espace.');
  expect(erreurs.filter((t) => /rentabilit/i.test(t))).toEqual([]);
});

test('RC4-C12 aucun rouge, thème sombre, ni nom d’outil, 1 400 px sans défilement horizontal', async ({ page }) => {
  await ouvrir(page, { mode: 'relie' });
  await expect(bouton(page)).toBeVisible();
  // 26/12, propriétaire : le nom de l'outil ne paraît que dans le nom du mode.
  expect((await carte(page).textContent()).replaceAll('Outil tiers : Suivi Chantier', '')).not.toMatch(/suivi ?chantier|CRM/i);
  for (const [mode, theme] of [['relie', 'clair'], ['relie', 'sombre']]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const rouges = await page.locator('#reglages-rentabilite-mode, #reglages-rentabilite-mode *').evaluateAll((els) => els.flatMap((e) => {
      const s = getComputedStyle(e);
      return ['color', 'backgroundColor', 'borderTopColor'].map((p) => s[p]).filter((c) => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && Number(m[1]) > 140 && Number(m[2]) < 160 && Number(m[3]) < 160 && Number(m[1]) - Number(m[2]) > 60 && Number(m[1]) - Number(m[3]) > 60; });
    }));
    expect(rouges, `${mode} ${theme}`).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await capturer(page, 'r8-sombre');
});

// 26/12/2026 : le changement de mode est fermé dans l'appli (le fichier réel, sans retouche).
const AVEC_NOUS = 'Le changement de mode se fait avec Chevalier IA, pour vérifier les chiffres avant et après.';
for (const [nom, mode, compte] of [['relie-administrateur', 'relie', JEROME], ['relie-autre-compte', 'relie', CHARLES], ['autonome-administrateur', 'autonome', JEROME], ['autonome-autre-compte', 'autonome', CHARLES]]) {
  test(`grisé ${nom} : mode en service affiché, bouton visible et sans effet, la raison`, async ({ page }) => {
    await ouvrir(page, { mode }, { compte, ouvert: false });
    await expect(bloc(page, mode)).toHaveAttribute('aria-current', 'true');
    await expect(bouton(page)).toBeVisible();
    await expect(bouton(page)).toBeDisabled();
    await expect(bouton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(carte(page).locator('[data-role="mode-reserve"]')).toHaveText(AVEC_NOUS);
    await bouton(page).click({ force: true });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await appels(page, 'regler_mode_rentabilite')).toHaveLength(0);
    await capturer(page, `grise-${nom}`);
  });
}
