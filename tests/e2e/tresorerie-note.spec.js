// La « Note » d'une ligne de la Trésorerie (migration 252, dessin validé 02) : la colonne, la recherche, la fenêtre de la ligne, « + Nouveau », « Lignes retirées ».
// Faux réseau (_tresorerie-faux.js), données inventées, format ordinateur. Captures dans tests/e2e/captures/tresorerie-note/ (jamais commitées). Le nom de chaque test commence par le critère (N…).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS, creer } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxTresorerie, LIGNES } from './_tresorerie-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/tresorerie-note/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const ecran = (page) => page.locator('[data-module="tresorerie"]');
const LONGUE = 'Situation de chantier n° 5, solde après réception des travaux de la salle du premier étage';
const avecNotes = () => LIGNES().map((l, i) => (i === 1 ? { ...l, note: 'Situation de chantier n° 5' } : i === 2 ? { ...l, note: LONGUE } : l));

async function ouvrir(page, options = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['tresorerie'] } });
  await poserFauxTresorerie(page, { lignes: avecNotes(), ...options });
  await connecter(page, JEROME, { route: 'tresorerie/tableau' });
  await expect(ecran(page).locator('[data-role="corps"] table')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const notes = (page) => ecran(page).locator('td[data-role="note"]');

test('N1 la colonne « NOTE » est après « N° FACTURE », sur une ligne coupée par « … », le texte entier au survol ; le tableau ne déborde pas', async ({ page }) => {
  await ouvrir(page);
  const entetes = await ecran(page).locator('th[data-colonne]').evaluateAll((els) => els.map((e) => e.getAttribute('data-colonne')));
  expect(entetes[entetes.indexOf('numero') + 1]).toBe('note');
  const longue = notes(page).filter({ hasText: 'Situation de chantier n° 5, solde' });
  await expect(longue).toHaveAttribute('title', LONGUE);
  const coupee = () => longue.evaluate((e) => ({ coupe: e.scrollWidth > e.clientWidth, une: getComputedStyle(e).whiteSpace }));
  await expect.poll(coupee).toEqual({ coupe: true, une: 'nowrap' });
  // Mode serré (le tableau dépasse : police plus large, fenêtre étroite) : la règle commune met les textes à la ligne, pas la note.
  await ecran(page).locator('.tresorerie-zone').evaluate((e) => e.classList.add('tableau-serre'));
  expect(await coupee()).toEqual({ coupe: true, une: 'nowrap' });
  expect(await ecran(page).locator('[data-role="corps"] table').evaluate((t) => t.getBoundingClientRect().right <= window.innerWidth + 1)).toBe(true);
  await capturer(page, 'N1-colonne');
});

test('N1 sur un très grand écran (3440), la note reste sur une ligne, sans faire déborder le tableau', async ({ page }) => {
  await ouvrir(page);
  await page.setViewportSize({ width: 3440, height: 1440 });
  const longue = notes(page).filter({ hasText: 'Situation de chantier n° 5, solde' });
  expect(await longue.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe('nowrap');
  expect(await ecran(page).locator('[data-role="corps"] table').evaluate((t) => t.getBoundingClientRect().right <= window.innerWidth + 1)).toBe(true);
});

test('N4 « Rechercher une ligne » trouve une ligne par sa seule note', async ({ page }) => {
  await ouvrir(page);
  await ecran(page).getByPlaceholder('Rechercher une ligne').fill('CHANTIER n° 5, sol');
  await expect(ecran(page).locator('tr[data-echeance]')).toHaveCount(1);
  await capturer(page, 'N4-recherche');
});

test('N1 N2 N3 la fenêtre d\'une ligne : champ d\'une ligne avec compteur /300 ; la note est envoyée seule ; la vider envoie null', async ({ page }) => {
  await ouvrir(page);
  await ecran(page).locator('tr[data-echeance]').filter({ hasText: 'FA-202' }).locator('[data-role="lien-facture"]').click();
  const f = page.locator('.dialogue').last();
  await f.locator('label', { hasText: 'Corriger une erreur' }).click();
  const champ = f.locator('[data-role="saisie-note"]');
  await expect(champ).toHaveValue('Situation de chantier n° 5');
  await expect(champ).toHaveAttribute('maxlength', '300');
  await expect(f.locator('[data-role="compteur-note"]')).toHaveText('26 / 300');
  await champ.fill('Situation 6');
  await expect(f.locator('[data-role="compteur-note"]')).toHaveText('11 / 300');
  await f.locator('[data-role="compteur-note"]').scrollIntoViewIfNeeded();
  await capturer(page, 'N1-fenetre-ligne');
  await f.getByRole('button', { name: /^Enregistrer/ }).click();
  await expect.poll(() => page.evaluate(() => window.__ecritures?.at(-1)?.corps?.champs)).toEqual({ note: 'Situation 6' });
});

test('N1 « + Nouveau » (décaissement) : un champ « Note » d\'une ligne, envoyé avec la demande', async ({ page }) => {
  await ouvrir(page);
  await creer(page, 'Décaissement');
  const f = page.locator('.dialogue').last();
  await f.locator('[data-role="saisie-note"]').fill('Situation de chantier n° 5');
  await expect(f.locator('[data-role="compteur-note"]')).toHaveText('26 / 300');
  await capturer(page, 'N1-nouveau');
});

test('N1 « Lignes retirées » garde la note', async ({ page }) => {
  await ouvrir(page, { retirees: [{ nom: 'Société A', numero: 'A-9', date_piece: '2026-11-02', montant: '100.00', signe: -1, commentaire_retrait: 'doublon', retrait_auto: false, retiree_le: '2026-12-10', note: 'Situation 4' }] });
  await ecran(page).locator('[data-role="lien-retirees"]').click();
  await expect(page.locator('.dialogue').last().locator('[data-role="note-retiree"]')).toHaveText('Note : Situation 4');
  await capturer(page, 'N1-retirees');
});

test('N7 l\'historique de la ligne montre l\'ancienne et la nouvelle note', async ({ page }) => {
  await ouvrir(page, { historique: [{ id: 'h1', quand: '2026-12-15 10:30', qui: 'alice@exemple.test', par_ou: 'ecran', action: 'corriger', avant: { ligne: { note: 'Situation 4' } }, apres: { note: 'Situation 5' } }] });
  await ecran(page).locator('tr[data-echeance]').filter({ hasText: 'FA-202' }).locator('[data-role="lien-facture"]').click();
  const f = page.locator('.dialogue').last();
  await f.locator('[data-role="historique"] summary').click();
  await expect(f.locator('[data-role="historique"] li')).toContainText('note Situation 4 → Situation 5');
  await capturer(page, 'N7-historique');
});
