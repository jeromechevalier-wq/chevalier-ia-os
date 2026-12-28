// Console > Conformité (28/11/2026) : tableau du robot mensuel, vu dans un navigateur. Un test par critère visible (K6, K7, K10, K11, K12), une capture chacun.
// Captures : dossier DOSSIER_CAPTURES s'il est donné (hors du dépôt), sinon tests/test-results/ (ignoré par git). Jamais commitées.
// Pas d'émulateur de fonctions : la réponse de `consoleConformite` est simulée (protocole « callable », CORS compris). Noms inventés (dépôt public).
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, allerA, ouvrirSectionReglages } from './outils.js';

const DOSSIER = process.env.DOSSIER_CAPTURES || fileURLToPath(new URL('../test-results/captures-console-conformite/', import.meta.url));
const capturer = (page, info, nom, options = {}) => page.screenshot({ path: join(DOSSIER, `${nom}-${info.project.name}.png`), fullPage: false, animations: 'disabled', ...options });

const OK = { statut: 'ok', defauts: [] };
const PLEIN = {
  passage: { le: '2026-12-01T03:00:00.000Z', declencheur: 'mensuel', version_robot: '1.0.0', test_portes: 'absent', defauts: 4 },
  lignes: [
    { cle: 'os', espace: 'Chevalier IA OS', genre: 'os', module: 'veille', version: null, portes_en_double: null, le: '2026-12-01T03:00:00.000Z', n8n: OK, base: { statut: 'sans_base', defauts: [] }, alerte: { statut: 'non_verifie', defauts: [] }, defauts: [] },
    { cle: 'immeuble', espace: 'Immeuble', genre: 'immeuble', module: null, version: null, portes_en_double: null, le: '2026-12-01T03:00:00.000Z', n8n: { statut: 'partage', defauts: [] }, base: { statut: 'sans_base', defauts: [] }, alerte: { statut: 'non_verifie', defauts: [] }, defauts: [] },
    ...['achatsfactures', 'veille'].map((module) => ({
      cle: 'maisonexemple', espace: 'Maison Exemple', genre: 'maison', module, version: null, portes_en_double: null, le: '2026-12-01T03:00:00.000Z',
      n8n: { statut: 'defaut', defauts: [{ element: 'Workflow essai : nœud A', detail: 'écrit dans la table factures' }, { element: 'Workflow essai : nœud B', detail: 'écrit dans la table articles' }] },
      base: { statut: 'defaut', defauts: [{ element: 'table factures', detail: 'écriture possible pour le compte de n8n' }] },
      alerte: OK,
      defauts: [{ categorie: 'n8n', element: 'Workflow essai : nœud A', detail: 'écrit dans la table factures' }, { categorie: 'n8n', element: 'Workflow essai : nœud B', detail: 'écrit dans la table articles' }, { categorie: 'base', element: 'table factures', detail: 'écriture possible pour le compte de n8n' }],
    })),
    { cle: 'atelierdupont', espace: 'Atelier Dupont', genre: 'appartement', module: 'devis', version: null, portes_en_double: null, le: '2026-12-01T03:00:00.000Z',
      n8n: { statut: 'a_verifier', defauts: [{ element: 'Workflow essai C', detail: 'requête SQL à relire' }] }, base: { statut: 'sans_base', defauts: [] }, alerte: { statut: 'non_verifie', defauts: [] },
      defauts: [{ categorie: 'n8n', element: 'Workflow essai C', detail: 'requête SQL à relire' }] },
  ],
  motifs: [],
};

async function simulerConformite(page, { reponse = PLEIN, enPanne = false } = {}) {
  await page.unroute('**/consoleConformite').catch(() => {});
  await page.route('**/consoleConformite', (route) => {
    const entetes = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: entetes });
    if (enPanne) return route.fulfill({ status: 500, headers: entetes, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INTERNAL', message: 'x' } }) });
    return route.fulfill({ status: 200, headers: entetes, contentType: 'application/json', body: JSON.stringify({ result: reponse }) });
  });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const lignes = (page) => page.locator('tr.console-conformite-ligne');

test('K6 tableau : une ligne par espace et par module, noms résolus, couleurs vert / rouge / orange / gris, « — », « Non vérifié », « Immeuble » « Partagé »', async ({ page }, info) => {
  await simulerConformite(page);
  await connecter(page, undefined, { route: 'console/conformite' });
  await expect(page.locator('h1')).toHaveText('Conformité');
  await expect(page.locator('.onglets').getByRole('link', { name: 'Conformité' })).toBeVisible();
  await expect(lignes(page)).toHaveCount(5);
  await expect(page.locator('[data-passage]')).toHaveText('Dernier passage du robot le 01/12/2026 à 04:00 (mensuel), 4 défauts.');
  // Tri : défauts décroissants, puis nom d'espace.
  await expect(lignes(page).locator('td[data-titre="Espace"]')).toHaveText(['Maison Exemple', 'Maison Exemple', 'Atelier Dupont', 'Chevalier IA OS', 'Immeuble']);
  const premiere = lignes(page).first();
  await expect(premiere.locator('td[data-titre="Module"]')).toContainText('(achatsfactures)'); // libellé du registre des modules + identifiant
  await expect(premiere.locator('td[data-titre="Version"]')).toHaveText('—');
  await expect(premiere.locator('td[data-titre="Portes en double"]')).toHaveText('test absent');
  await expect(premiere.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveText('Oui : 2 nœuds');
  await expect(premiere.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveAttribute('data-couleur', 'rouge');
  await expect(premiere.locator('td[data-titre="Droits de la base"] .pastille-statut')).toHaveText('Écriture possible : 1');
  await expect(premiere.locator('td[data-titre="Alerte des refus"] .pastille-statut')).toHaveAttribute('data-couleur', 'vert');
  await expect(premiere.locator('td[data-titre="Défauts"] .console-conformite-nombre')).toHaveText('3');
  const atelier = lignes(page).nth(2);
  await expect(atelier.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveText('À vérifier : 1');
  await expect(atelier.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveAttribute('data-couleur', 'orange');
  await expect(atelier.locator('td[data-titre="Alerte des refus"] .pastille-statut')).toHaveText('Non vérifié');
  await expect(atelier.locator('td[data-titre="Alerte des refus"] .pastille-statut')).toHaveAttribute('data-couleur', 'gris');
  const immeuble = lignes(page).nth(4);
  await expect(immeuble.locator('td[data-titre="Module"]')).toHaveText('—');
  await expect(immeuble.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveText('Partagé');
  await expect(immeuble.locator('td[data-titre="n8n écrit dans la base"] .pastille-statut')).toHaveAttribute('title', 'n8n partagé : voir les appartements');
  await expect(immeuble.locator('[data-action="detail-conformite"]')).toHaveCount(0); // aucun défaut : pas de bouton « Détail »
  // Les couleurs viennent des variables du thème (vert = succès, rouge = retard, orange = attention).
  const couleurs = await page.evaluate(() => [...document.querySelectorAll('.console-conformite .pastille-statut')].map((p) => [p.dataset.couleur, p.style.getPropertyValue('--couleur')]));
  for (const [nom, v] of couleurs) expect(v).toBe({ vert: 'var(--succes)', rouge: 'var(--retard)', orange: 'var(--attention)', gris: 'var(--texte2)' }[nom]);
  expect(await page.locator('.page').first().textContent()).not.toContain('CRM');
  await capturer(page, info, 'k6-tableau', { fullPage: true });
});

test('K7 « Détail » déplie la liste des défauts (clic et touche Entrée), « Fermer » la replie', async ({ page }, info) => {
  await simulerConformite(page);
  await connecter(page, undefined, { route: 'console/conformite' });
  const bouton = lignes(page).first().locator('[data-action="detail-conformite"]');
  await expect(bouton).toHaveText('Détail');
  await bouton.click();
  const detail = page.locator('tr.console-conformite-detail:not([hidden])');
  await expect(detail).toHaveCount(1);
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  await expect(detail.locator('li')).toHaveText(['n8n : Workflow essai : nœud A — écrit dans la table factures', 'n8n : Workflow essai : nœud B — écrit dans la table articles', 'Base : table factures — écriture possible pour le compte de n8n']);
  await capturer(page, info, 'k7-detail-deplie', { fullPage: true });
  await detail.locator('[data-action="fermer-conformite"]').click();
  await expect(page.locator('tr.console-conformite-detail:not([hidden])')).toHaveCount(0);
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
  await expect(bouton).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('tr.console-conformite-detail:not([hidden])')).toHaveCount(1);
  await page.keyboard.press('Enter'); // le bouton garde le focus : Entrée replie aussi
  await expect(page.locator('tr.console-conformite-detail:not([hidden])')).toHaveCount(0);
});

test('K10 l\'onglet tient sur téléphone sans défilement horizontal (une carte par ligne)', async ({ page }, info) => {
  await simulerConformite(page);
  await connecter(page, undefined, { route: 'console/conformite' });
  await expect(lignes(page)).toHaveCount(5);
  await lignes(page).first().locator('[data-action="detail-conformite"]').click();
  await expect(page.locator('tr.console-conformite-detail:not([hidden])')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'k10-telephone', { fullPage: true });
});

test('K11 cas vide : « Aucun passage du robot pour l\'instant. » ; cas d\'erreur : message lisible et « Réessayer »', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur de la conformité répond en erreur (500) exprès' });
  await connecter(page, undefined, { route: 'console/conformite' }); // réponse par défaut de tests/e2e/outils.js : aucun passage
  await expect(page.locator('[data-vide]')).toHaveText('Aucun passage du robot pour l\'instant.');
  await expect(lignes(page)).toHaveCount(0);
  await capturer(page, info, 'k11-vide');
  await simulerConformite(page, { enPanne: true });
  await page.locator('.onglets').getByRole('link', { name: 'Filet de sécurité' }).click();
  await expect(page.locator('h1')).toHaveText('Filet de sécurité');
  await page.locator('.onglets').getByRole('link', { name: 'Conformité' }).click();
  await expect(page.locator('[data-erreur="conformite"]')).toContainText('Le tableau de conformité ne se lit pas pour l\'instant.');
  await capturer(page, info, 'k11-erreur');
  await simulerConformite(page);
  await page.locator('[data-action="reessayer-conformite"]').click();
  await expect(lignes(page)).toHaveCount(5);
});

test('K11b tableau illisible côté serveur : un message d\'erreur et « Réessayer », jamais « Aucun passage »', async ({ page }) => {
  await simulerConformite(page, { reponse: { passage: null, lignes: [], motifs: ['tableau de conformité illisible pour l\'instant'] } });
  await connecter(page, undefined, { route: 'console/conformite' });
  await expect(page.locator('[data-erreur="conformite"]')).toContainText('Le tableau de conformité ne se lit pas pour l\'instant.');
  await expect(page.locator('[data-vide]')).toHaveCount(0);
  await simulerConformite(page);
  await page.locator('[data-action="reessayer-conformite"]').click();
  await expect(lignes(page)).toHaveCount(5);
});

test('K12 l\'export ajoute la conformité (seulement ce que l\'écran montre) ; si consoleConformite échoue, l\'export part avec une liste vide', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'le faux serveur de la conformité répond en erreur (500) exprès (2e export) ; versions non simulées' });
  await simulerConformite(page, { reponse: { ...PLEIN, lignes: PLEIN.lignes.map((l) => ({ ...l, lecture_projet: 'projet-piege-1', n8n_url: 'https://piege.exemple.test' })) } });
  await connecter(page);
  await allerA(page, 'Réglages');
  await ouvrirSectionReglages(page, 'Console');
  const bouton = page.locator('#reglages-export-console [data-action="exporter-console"]');
  let [dl] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  let texte = await readFile(await dl.path(), 'utf8');
  const lignesExport = JSON.parse(texte).collections.console_conformite;
  expect(lignesExport).toHaveLength(5);
  expect(Object.keys(lignesExport[0])).toEqual(['espace', 'module', 'version', 'portes_en_double', 'n8n_ecrit_dans_la_base', 'droits_de_la_base', 'alerte_des_refus', 'derniere_verification', 'defauts', 'detail']);
  expect(lignesExport[0]).toMatchObject({ espace: 'Maison Exemple', version: '—', portes_en_double: 'test absent', n8n_ecrit_dans_la_base: 'Oui : 2 nœuds', defauts: 3 });
  expect(texte).not.toMatch(/projet-piege|piege\.exemple\.test|lecture_projet|n8n_url/);
  await capturer(page, info, 'k12-export');
  await simulerConformite(page, { enPanne: true });
  [dl] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  texte = await readFile(await dl.path(), 'utf8');
  expect(JSON.parse(texte).collections.console_conformite).toEqual([]);
});
