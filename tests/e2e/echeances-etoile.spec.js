// Module Échéances (E6) : l'étoile à l'écran, sur le faux réseau, un test par critère (E6-1 à E6-8). Données inventées.
// Captures dans CAPTURES_ECHEANCES, sinon tests/e2e/captures/echeances/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxEcheances, uid, FICHES, CIBLES } from './_faux-echeances.js';
import { poserFauxPreferences } from './_faux-preferences.js';

const DOSSIER = process.env.CAPTURES_ECHEANCES || fileURLToPath(new URL('./captures/echeances/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
test.use({ viewport: { width: 1280, height: 800 } });

async function ouvrir(page, route = 'echeances/liste', options = {}, modules = ['echeances']) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
  await poserFauxPreferences(page);
  await poserFauxEcheances(page, options);
  await connecter(page, JEROME, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await attendreCalme(page);
}
const nu = (id) => id.replace(/-/g, '');
const SALARIES = () => ({ ...CIBLES(), salarie: [{ id: uid(201), nom: 'Salarié A' }, { id: uid(205), nom: 'Salarié B' }] });
const lignes = (page, tableau = 'echeances') => page.locator(`.tableau-${tableau} tbody tr`);
const etoile = (zone) => zone.locator('[data-role="etoile-favori"]');
const basculements = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/rpc/basculer_favori_os').map((a) => a.corps));
const lectures = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/rpc/lister_favoris_os').length);
const fenetre = (page) => page.getByRole('dialog').last();
async function seulementFavoris(page) {
  await page.locator('[data-action="filtres"], button:has-text("Filtres")').first().click();
  await expect(fenetre(page).locator('[data-groupe]').first()).toHaveAttribute('data-groupe', 'favoris');
  await fenetre(page).getByRole('checkbox', { name: 'Mes favoris seulement' }).check();
  await fenetre(page).getByRole('button', { name: /Appliquer/ }).click();
}

test('E6-1 E6-2 la liste : une étoile par ligne, la clé de la base, favoris en haut avec un trait fin, un second clic retire', async ({ page }) => {
  await ouvrir(page);
  await expect(etoile(lignes(page))).toHaveCount(3);
  await expect(lignes(page).first()).toContainText('Attestation A');
  const cible = lignes(page).filter({ hasText: 'Attestation F' });
  await etoile(cible).click();
  await expect(lignes(page).first()).toContainText('Attestation F');
  await expect(etoile(lignes(page).first())).toHaveAttribute('aria-pressed', 'true');
  await expect(etoile(lignes(page).first())).toBeFocused();
  await expect(page).toHaveURL(/echeances\/liste($|\?)/); // le clic sur l'étoile n'ouvre pas la fiche
  await expect.poll(() => basculements(page)).toEqual([{ p_genre: 'echeance', p_cle: nu(uid(107)) + nu(uid(202)) }]);
  await expect(page.locator('.tableau-echeances tr.ech-fin-favoris')).toHaveCount(1);
  await expect(page.locator('.tableau-echeances tr.ech-fin-favoris')).toContainText('Attestation F');
  await etoile(lignes(page).filter({ hasText: 'Attestation A' })).click(); // l'entreprise : le document seul
  await expect.poll(async () => (await basculements(page)).at(-1)).toEqual({ p_genre: 'echeance', p_cle: nu(uid(101)) });
  await expect(lignes(page).nth(0)).toContainText('Attestation A'); // le tri reste dans le groupe
  await expect(lignes(page).nth(1)).toContainText('Attestation F');
  await capturer(page, 'E6-liste-sombre');
  await theme(page, 'clair');
  await capturer(page, 'E6-liste-clair');
  await etoile(lignes(page).nth(0)).click();
  await etoile(lignes(page).filter({ hasText: 'Attestation F' })).click();
  await expect(page.locator('.tableau-echeances [aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('tr.ech-fin-favoris')).toHaveCount(0);
});

test('E6-1 une ligne « Manque » n’a pas d’étoile', async ({ page }) => {
  await ouvrir(page, 'echeances/liste/manquantes', { cibles: SALARIES(), fiches: FICHES().slice(1) });
  await expect(lignes(page).first()).toBeVisible();
  await expect(etoile(lignes(page))).toHaveCount(0);
});

test('E6-3 « Filtres » : « Mes favoris seulement », gardé dans l’adresse', async ({ page }) => {
  await ouvrir(page, 'echeances/liste', { favoris: [{ genre: 'echeance', cle: nu(uid(104)) + nu(uid(301)) }] });
  await seulementFavoris(page);
  await expect(lignes(page)).toHaveCount(1);
  await expect(lignes(page)).toContainText('Contrôle technique');
  await expect(page).toHaveURL(/favoris=oui/);
  await capturer(page, 'E6-filtre-favoris');
  await page.reload();
  await page.waitForFunction(() => !!window.__chevalierTest);
  await expect(page).toHaveURL(/favoris=oui/);
});

test('E6-4 la fiche : étoile à droite de l’en-tête, la même que dans la liste, gardée après « Renouveler »', async ({ page }) => {
  await ouvrir(page, `echeances/fiche/${uid(402)}`);
  const tete = page.locator('.ff-tete');
  await etoile(tete).click();
  await expect(etoile(tete)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => basculements(page)).toEqual([{ p_genre: 'echeance', p_cle: nu(uid(104)) + nu(uid(301)) }]);
  const droite = await tete.evaluate((t) => t.getBoundingClientRect().right - t.querySelector('[data-role="etoile-favori"]').getBoundingClientRect().right);
  expect(droite).toBeLessThan(4);
  await capturer(page, 'E6-fiche');
  await page.locator('[data-action="renouveler"]').click();
  await fenetre(page).getByLabel('Date de fin', { exact: true }).fill('15/06/2031');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('[data-bloc="resume"]')).toContainText('15/06/2031');
  await expect(etoile(page.locator('.ff-tete'))).toHaveAttribute('aria-pressed', 'true');
});

test('E6-5 salariés : étoile dans la liste et sur la fiche, favoris en haut, filtre', async ({ page }) => {
  await ouvrir(page, 'echeances/salaries', { cibles: SALARIES() });
  await expect(etoile(lignes(page, 'salaries'))).toHaveCount(2);
  await etoile(lignes(page, 'salaries').filter({ hasText: 'Salarié B' })).click();
  await expect(lignes(page, 'salaries').first()).toContainText('Salarié B');
  await expect(page.locator('tr.ech-fin-favoris')).toContainText('Salarié B');
  await expect.poll(() => basculements(page)).toEqual([{ p_genre: 'echeance_salarie', p_cle: uid(205) }]);
  await capturer(page, 'E6-salaries');
  await seulementFavoris(page);
  await expect(lignes(page, 'salaries')).toHaveCount(1);
  await lignes(page, 'salaries').getByRole('link', { name: 'Salarié B' }).click();
  await expect(etoile(page.locator('.page-salarie .ff-tete'))).toHaveAttribute('aria-pressed', 'true');
  await capturer(page, 'E6-fiche-salarie');
});

test('E6-6 véhicules et matériel : étoile dans la liste, favoris en haut, filtre', async ({ page }) => {
  await ouvrir(page, 'echeances/materiel');
  await expect(etoile(lignes(page, 'materiel'))).toHaveCount(2);
  await etoile(lignes(page, 'materiel').filter({ hasText: 'Dépôt 1' })).click();
  await expect(lignes(page, 'materiel').first()).toContainText('Dépôt 1');
  await expect(page.getByRole('dialog')).toHaveCount(0); // le clic sur l'étoile n'ouvre pas la fenêtre
  await expect.poll(() => basculements(page)).toEqual([{ p_genre: 'echeance_objet', p_cle: uid(302) }]);
  await capturer(page, 'E6-materiel');
  await seulementFavoris(page);
  await expect(lignes(page, 'materiel')).toHaveCount(1);
});

test('E6-7 favoris illisibles : aucune étoile, la liste entière, et le filtre le dit', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' });
  await ouvrir(page, 'echeances/liste?favoris=oui', { panne: ['favoris'] });
  await expect(lignes(page)).toHaveCount(3);
  await expect(page.locator('.tableau-echeances [data-role="etoile-favori"]:visible')).toHaveCount(0);
  await expect(page.locator('.page-echeances')).toContainText('favoris pas lus pour l’instant');
});

test('E6-7 base sans la mise à jour : l’étoile revient et le message le dit', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur refuse' });
  await ouvrir(page, 'echeances/liste', { favoriSans216: true });
  const premiere = etoile(lignes(page).first());
  await premiere.click();
  await expect(page.getByText('Les favoris des échéances seront disponibles après la mise à jour de la base.')).toBeVisible();
  await expect(premiere).toHaveAttribute('aria-pressed', 'false');
});

test('E6-8 module éteint : aucune étoile, aucune lecture des favoris par les Échéances', async ({ page }) => {
  await ouvrir(page, 'echeances/liste', {}, []);
  await expect(page.locator('.page-echeances')).toHaveCount(0);
  await expect(page.locator('[data-role="etoile-favori"]')).toHaveCount(0);
  expect(await lectures(page)).toBe(0);
});
