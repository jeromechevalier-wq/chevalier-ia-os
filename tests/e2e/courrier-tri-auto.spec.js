// Courrier, classement automatique (071), à l'écran : « classé automatiquement » en petit, sans nouveau cadre ; le détail dit la règle. Faux réseau, données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, PIECES } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier-tri-auto/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
const auto = () => PIECES().map((p) => (['p7', 'p8', 'p10'].includes(p.piece_id) ? { ...p, tri_par: 'robot:courrier', proposition_regle_numero: 3,
  ...(p.piece_id === 'p10' ? { rangement_erreur: 'Achats ne lit pour l’instant que les PDF : choisis une autre étiquette.' } : {}) } : p));

async function ouvrir(page, route, options = {}) {
  await page.setViewportSize({ width: 900, height: 760 });
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['courrier', 'achatsfactures'] } });
  await poserFauxCourrier(page, { pieces: auto(), ...options });
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
}

test('4 liste : « classé automatiquement » sous l’état des seules pièces classées par une règle', async ({ page }) => {
  await ouvrir(page, 'courrier/liste');
  await page.getByRole('button', { name: /^Rangés/ }).click();
  await expect(page.locator('tr[data-piece="p7"] [data-role="classe-auto"]')).toHaveText('classé automatiquement');
  await expect(page.locator('tr[data-piece="p8"] [data-role="classe-auto"]')).toBeVisible();
  await expect(page.locator('tr[data-piece="p9"] [data-role="classe-auto"]')).toHaveCount(0);
  await capturer(page, '4-liste');
});

test('4 tri : la mention sous le nom de la pièce, la règle dans « Détail », « Corriger » grisé avec sa bulle', async ({ page }) => {
  await ouvrir(page, 'courrier/tri/p7');
  await expect(page.locator('[data-role="classe-auto"]')).toHaveText('classé automatiquement');
  await page.locator('[data-role="detail"] summary').click();
  await expect(page.locator('[data-role="detail"]')).toContainText('automatiquement par la règle n° 3');
  await expect(page.locator('[data-role="detail"]')).not.toContainText('robot:courrier');
  await page.locator('[data-role="detail"]').scrollIntoViewIfNeeded();
  await capturer(page, '4-tri');
});

test('3 tri : un classement automatique en échec reste à valider, avec sa raison, sans « classé automatiquement »', async ({ page }) => {
  await ouvrir(page, 'courrier/tri/p10');
  await expect(page.locator('.page-courrier-tri')).toContainText('Achats ne lit pour l’instant que les PDF');
  await expect(page.locator('[data-role="classe-auto"]')).toHaveCount(0);
  await capturer(page, '3-echec');
});

test('A liste et tri : « expéditeur pas encore autorisé » sous l’état de la seule pièce concernée', async ({ page }) => {
  await ouvrir(page, 'courrier/liste', { inconnus: ['p1'] });
  await expect(page.locator('tr[data-piece="p1"] [data-role="expediteur-inconnu"]')).toHaveText('expéditeur pas encore autorisé');
  await expect(page.locator('[data-role="expediteur-inconnu"]')).toHaveCount(1);
  await capturer(page, 'A-liste');
});
