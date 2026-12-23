// Portail devis DÉBRANCHÉ le 30/11/2026 (décision de Jérôme : un seul type d'affichage, le menu habituel, les listes et les fiches). Code gardé (js/os/portail.js, PORTAIL_DEVIS_ACTIF).
// Un test par critère (le nom commence par son numéro), SANS le crochet de test window.__portailDevis : c'est ce que voient Jérôme et ses clients.
//  1 plus d'entrée « Portail devis » dans le menu du compte ;
//  2 une ancienne adresse du portail ouvre le même écran dans l'espace habituel (menu complet), sans « Page introuvable » ;
//  3 « Relances » et « Statistiques » sont au menu habituel, après « Devis », et s'ouvrent ;
//  4 chez un client qui a Devis sans Affaires : mêmes adresses réécrites, même menu (avec « Clients »), et une fiche Organisation s'ouvre hors portail ;
//  Q2 (question 2 de la PR 885, 01/12/2026 : aucune fonction perdue) : un espace Devis sans Affaires garde l'entrée « Clients » du portail au menu habituel, juste après « Devis »,
//     visible menu replié comme élargi ; elle ouvre l'écran « Clients » (crm/personnes) et son « + Client » crée une fiche. Elle dépend des modules, pas de l'identité :
//     Jérôme, qui a Affaires, a « Personnes » et jamais « Clients » (test 2).
// Captures dans tests/e2e/captures/portail-debranche/ (non commitées), nommées avec le projet (ordinateur ou telephone).
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, ouvrirMenuUtilisateur, attendreCalme, JEROME, PROJET, FIRESTORE, URL_APP, connecterCompte, montrerEntree } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/portail-debranche/', import.meta.url));
const capturer = async (page, info, nom) => { mkdirSync(DOSSIER, { recursive: true }); await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' }); };
const ALICE = 'alice@exemple.test';
async function chargerRegles(fichier) {
  const contenu = await readFile(fileURLToPath(new URL(`../../${fichier}`, import.meta.url)), 'utf8');
  const r = await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJET}:securityRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: fichier, content: contenu }] } }) });
  if (!r.ok) throw new Error(`Règles non chargées (${fichier}) : ${await r.text()}`);
}
const ouvrirMenu = async (page) => { if (estTelephone(page) && !(await page.locator('.coquille.menu-ouvert').count())) await page.getByRole('button', { name: 'Ouvrir le menu' }).click(); };
/** Ordinateur : menu élargi (Relances et Statistiques sont cachées menu replié, l'icône « Devis » y suffit). Téléphone : le tiroir. */
const elargir = async (page) => { if (estTelephone(page)) return ouvrirMenu(page); const b = page.getByRole('button', { name: 'Afficher le menu' }); if (await b.count()) await b.click(); };
const fermerMenu = async (page) => { if (estTelephone(page) && (await page.locator('.coquille.menu-ouvert').count())) await page.keyboard.press('Escape'); };
const blocDevis = (page) => page.locator('.menu .menu-groupe[data-bloc="devis"] .menu-entree');
const sansDebordement = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.beforeEach(async ({ page }) => {
  await page.route('https://apis.google.com/js/api.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
});

test('1 chez Jérôme, le menu du compte n\'a plus « Portail devis » ; « Réglages » reste en tête', async ({ page }, info) => {
  await connecter(page, JEROME);
  await ouvrirMenuUtilisateur(page);
  const noms = (await page.locator('.menu-pop').getByRole('menuitem').allTextContents()).map((t) => t.trim());
  expect(noms[0]).toBe('Réglages');
  expect(noms).not.toContain('Portail devis');
  await capturer(page, info, '1-menu-compte-sans-portail');
});

test('2 les anciennes adresses du portail ouvrent le même écran dans l\'espace habituel : #/portail-devis → liste des devis, #/portail-devis/devis/relances → Relances', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await connecter(page, JEROME, { attendreAccueil: false, route: 'portail-devis' });
  await expect(page).toHaveURL(/#\/devis\/liste$/);
  await expect(page.locator('.page-liste-devis')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Page introuvable' })).toHaveCount(0);
  await ouvrirMenu(page);
  await expect(page.locator('.menu .menu-entree[data-chemin="crm/accueil"]')).toHaveCount(1); // menu complet, pas celui du portail
  await expect(page.locator('.menu .menu-entree', { hasText: 'Clients' })).toHaveCount(0); // Jérôme a Affaires : « Personnes » est au menu, « Clients » (espace Devis sans Affaires, test Q2) n'y est pas
  await expect(page.locator('.menu .menu-entree[data-chemin="crm/personnes"]')).toHaveText('Personnes');
  await fermerMenu(page);
  await page.goto(`${URL_APP}#/portail-devis/devis/relances`);
  await expect(page).toHaveURL(/#\/devis\/relances$/);
  await expect(page.getByRole('heading', { name: 'Relances', level: 1 })).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('3 le menu habituel de Devis (élargi, et tiroir du téléphone) : « Devis », « Relances », « Statistiques » dans cet ordre ; chacune s\'ouvre et s\'allume seule ; menu replié : les mêmes icônes que l\'élargi (Relances et Statistiques comprises, décision du 02/12/2026) et le bouton du compte reste à l\'écran', async ({ page }, info) => {
  await connecter(page, JEROME, { attendreAccueil: false, route: 'devis/liste' });
  await expect(page.locator('.page-liste-devis')).toBeVisible();
  await attendreCalme(page);
  if (!estTelephone(page)) { // menu replié (ordinateur) : Relances et Statistiques sont là aussi (même entrées que le menu élargi, 02/12/2026) ; le bouton du compte reste à l'écran
    await expect(page.locator('.menu .menu-entree[data-chemin="devis/relances"]')).toBeVisible();
    await expect(page.locator('.menu .menu-entree[data-chemin="devis/statistiques"]')).toBeVisible();
    await expect(page.locator('.menu-compte')).toBeInViewport();
  }
  await elargir(page);
  await expect(blocDevis(page)).toHaveText(['Devis', 'Relances', 'Statistiques']);
  await expect(page.locator('.menu .menu-entree[data-chemin="devis/relances"]')).toBeVisible();
  await expect(page.locator('.menu .menu-entree[data-chemin="devis/relances"] svg :is(path, circle, line, polyline, rect)').first()).toBeAttached();
  await expect(page.locator('.menu .menu-entree[data-chemin="devis/statistiques"] svg :is(path, circle, line, polyline, rect)').first()).toBeAttached();
  await capturer(page, info, '3-menu-devis-relances-statistiques');
  await montrerEntree(page, 'devis/relances'); await page.locator('.menu .menu-entree[data-chemin="devis/relances"]').click();
  await expect(page).toHaveURL(/#\/devis\/relances$/);
  await expect(page.getByRole('heading', { name: 'Relances', level: 1 })).toBeVisible();
  await ouvrirMenu(page);
  await expect(page.locator('.menu [aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('.menu [aria-current="page"]')).toHaveAttribute('data-chemin', 'devis/relances');
  await montrerEntree(page, 'devis/statistiques'); await page.locator('.menu .menu-entree[data-chemin="devis/statistiques"]').click();
  await expect(page).toHaveURL(/#\/devis\/statistiques$/);
  await expect(page.getByRole('heading', { name: 'Statistiques', level: 1 })).toBeVisible();
  await ouvrirMenu(page);
  await expect(page.locator('.menu [aria-current="page"]')).toHaveAttribute('data-chemin', 'devis/statistiques');
  await fermerMenu(page);
  expect(await sansDebordement(page)).toBe(true);
  await capturer(page, info, '3-statistiques-hors-portail');
});

test.describe('4 chez un client qui a Devis sans Affaires (règles de la plateforme)', () => {
  test.beforeAll(() => chargerRegles('firestore.plateforme.rules'));
  test.afterAll(() => chargerRegles('firestore.rules'));
  test.beforeEach(async () => {
    await ecrireDocument('marques/devisseul', { actif: true, nom: 'Devis Seul', couleur: '#336699', accueil: 'Bienvenue.' });
    await ecrireDocument('clients/devisseul', { modules: { devis: true } });
    await ecrireDocument(`clients/devisseul/membres/${ALICE}`, { role: 'editeur' });
  });

  test('4 l\'adresse du portail ouvre l\'espace habituel du client ; menu Devis, Relances, Statistiques ; pas de « Portail devis » ; une fiche Organisation s\'ouvre hors portail', async ({ page }, info) => {
    const t = new Date();
    await ecrireDocument('clients/devisseul/crm_organisations/o1', { nom: 'Atelier Martin', telephones: [], emails: [], emailsNormalises: [], etiquettes: [], archive: false, proprietaire: ALICE, creeLe: t, modifieLe: t, creePar: ALICE, modifiePar: ALICE });
    await page.goto('about:blank');
    await page.goto(`${URL_APP}#/espace/devisseul/portail-devis`);
    await page.waitForFunction(() => !!window.__chevalierTest);
    await connecterCompte(page, ALICE);
    await expect(page).toHaveURL(/#\/espace\/devisseul\/devis\/liste$/);
    await expect(page.locator('.page-liste-devis')).toBeVisible();
    await attendreCalme(page);
    await elargir(page);
    await expect(blocDevis(page)).toHaveText(['Devis', 'Clients', 'Relances', 'Statistiques']); // « Clients » : espace Devis sans Affaires (test Q2)
    await expect(page.locator('.menu .menu-entree[data-chemin="devis/statistiques"]')).toBeVisible();
    await capturer(page, info, '4-client-menu-devis');
    await fermerMenu(page);
    await ouvrirMenuUtilisateur(page);
    await expect(page.locator('.menu-pop').getByRole('menuitem', { name: 'Portail devis', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.goto(`${URL_APP}#/espace/devisseul/portail-devis/crm/organisations/o1`);
    await expect(page).toHaveURL(/#\/espace\/devisseul\/crm\/organisations\/o1$/);
    await expect(page.getByRole('textbox', { name: 'Nom' })).toHaveValue('Atelier Martin');
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toHaveCount(0);
  });

  test('Q2 espace Devis sans Affaires : « Clients » au menu habituel après « Devis » (menu replié et élargi, tiroir du téléphone), ouvre la liste « Clients » et « + Client » crée une fiche', async ({ page }, info) => {
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(String(e)));
    await page.goto('about:blank');
    await page.goto(`${URL_APP}#/espace/devisseul/devis/liste`);
    await page.waitForFunction(() => !!window.__chevalierTest);
    await connecterCompte(page, ALICE);
    await expect(page.locator('.page-liste-devis')).toBeVisible();
    await attendreCalme(page);
    const clients = page.locator('.menu .menu-entree[data-chemin="crm/personnes"]');
    if (!estTelephone(page)) { // menu replié (ordinateur) : l'icône « Clients » est là (le menu replié a les mêmes entrées que l'élargi, décision du 02/12/2026), le bouton du compte reste à l'écran
      await expect(clients).toBeVisible();
      await expect(page.locator('.menu-compte')).toBeInViewport();
      const bas = await page.locator('.menu-compte').evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bas).toBeLessThanOrEqual(900);
      await capturer(page, info, 'Q2-menu-replie-clients');
    }
    await elargir(page);
    await expect(blocDevis(page)).toHaveText(['Devis', 'Clients', 'Relances', 'Statistiques']);
    await expect(page.locator('.menu .menu-entree', { hasText: 'Personnes' })).toHaveCount(0); // un seul mot pour les fiches : « Clients »
    await expect(clients.locator('svg :is(path, circle, line, polyline, rect)').first()).toBeAttached(); // icône réellement dessinée
    await capturer(page, info, 'Q2-menu-clients');
    await clients.click();
    await expect(page).toHaveURL(/#\/espace\/devisseul\/crm\/personnes$/);
    await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toHaveCount(0);
    await expect(page.getByText('Ajoute ton premier client, il suffit de son nom.')).toBeVisible(); // cas vide
    await ouvrirMenu(page);
    await expect(page.locator('.menu [aria-current="page"]')).toHaveAttribute('data-chemin', 'crm/personnes'); // « Clients » s'allume, pas « Devis »
    await fermerMenu(page);
    await page.locator('[data-action="nouvelle-personne"]').first().click();
    await expect(page.getByRole('dialog').getByText('Ajouter un client')).toBeVisible();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Nom' }).fill('Marie Durand');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Client ajouté')).toBeVisible();
    await expect(page.getByText('Marie Durand').first()).toBeVisible();
    expect(await sansDebordement(page)).toBe(true);
    await capturer(page, info, 'Q2-liste-clients');
    expect(erreurs).toEqual([]);
  });
});
