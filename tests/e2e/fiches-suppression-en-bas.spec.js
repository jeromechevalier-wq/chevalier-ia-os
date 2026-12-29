// Spec « Menus « … », Supprimer et Exporter » du 29/12/2026, lot A : les fiches. Un test par critère (le nom commence par SB- puis son numéro). Données fictives.
// Captures dans tests/e2e/captures/fiches-suppression/ (jamais committées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, creerPersonne, creerOrganisation, creerAffaire, creerProjet, ecrireDocument, JEROME } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiches-suppression/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', fullPage: true });
const modeTest = (page, allume) => page.evaluate(async (v) => { (await import('/js/os/mode-test.js')).definirModeTest(v); }, allume);

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

const FICHES = [
  ['affaire', 'crm/affaires/a1', () => creerAffaire('a1', { titre: 'Audit des Lilas', etape: 'rdv_fixe' })],
  ['personne', 'crm/personnes/x1', () => creerPersonne('x1', { nom: 'Mme Lilas' })],
  ['organisation', 'crm/organisations/o1', () => creerOrganisation('o1', { nom: 'Lilas SARL' })],
  ['projet', 'projets/projets/p1', () => creerProjet('p1', { titre: 'Chantier des Lilas' })],
];

for (const [nom, route, semer] of FICHES) {
  test(`SB-1 SB-2 SB-4 fiche ${nom} : « Archiver » en haut, suppression tout en bas, aucun « … » ; « Marquer comme test » seulement en Mode test`, async ({ page }) => {
    await semer();
    await connecter(page, JEROME, { route, attendreAccueil: false });
    const tete = page.locator('.fiche-tete');
    await expect(tete.locator('[data-action="basculer-archive"]')).toHaveText('Archiver');
    await expect(tete.locator('[data-action="menu-fiche"]')).toHaveCount(0);
    await expect(page.locator('.page.fiche > .zone-suppression:last-child button')).toHaveText('Supprimer définitivement');
    await expect(page.locator('[data-action="marquer-test"]')).toHaveCount(0);
    await expect(page.locator('[data-action="exporter-contact"]')).toHaveCount(0); // SB-5
    await capturer(page, `fiche-${nom}`);
    await modeTest(page, true); // l'écran suit tout de suite
    await expect(tete.locator('[data-action="marquer-test"]')).toHaveText('Marquer comme test');
    await capturer(page, `fiche-${nom}-mode-test`);
    await modeTest(page, false);
    await expect(page.locator('[data-action="marquer-test"]')).toHaveCount(0);
    await tete.locator('[data-action="basculer-archive"]').click();
    const confirmation = page.getByRole('dialog'); // affaire et projet peuvent demander confirmation
    if (await confirmation.count()) await confirmation.getByRole('button', { name: 'Archiver' }).click();
    await expect(tete.locator('[data-action="basculer-archive"]')).toHaveText('Désarchiver');
  });
}

test('SB-2 modèle de projet : suppression tout en bas, plus de « … »', async ({ page }) => {
  await ecrireDocument('projets_modeles/m1', { nom: 'Modèle essai', ordre: 1, actif: true, taches: [] });
  await connecter(page, JEROME, { route: 'projets/modeles/m1', attendreAccueil: false });
  await expect(page.locator('[data-action="basculer-actif"]')).toHaveText('Désactiver');
  await expect(page.locator('.fiche-tete [data-action="menu-fiche"]')).toHaveCount(0);
  await expect(page.locator('.page.fiche > .zone-suppression:last-child button')).toHaveText('Supprimer définitivement');
  await capturer(page, 'fiche-modele');
  await page.locator('[data-action="supprimer-fiche"]').click();
  await expect(page.getByRole('dialog')).toContainText('Supprimer ce modèle ?');
});

test('SB-15 menus des listes : « Marquer comme test » absent hors Mode test, présent en Mode test', async ({ page }) => {
  await creerPersonne('x1', { nom: 'Mme Lilas' });
  await connecter(page, JEROME, { route: 'crm/personnes', attendreAccueil: false });
  const ouvrir = async () => { await page.locator('tr', { hasText: 'Mme Lilas' }).getByRole('button', { name: /^Actions/ }).click(); await expect(page.locator('.menu-pop')).toBeVisible(); };
  await ouvrir();
  await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Marquer comme test' })).toHaveCount(0);
  await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Archiver' })).toBeVisible();
  await page.keyboard.press('Escape');
  await modeTest(page, true);
  await ouvrir();
  await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Marquer comme test' })).toBeVisible();
});
