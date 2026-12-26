// Disposition « façon Gmail » (23/12/2026) : colonne fixe des modules (nom, nombre jaune), menu du module affiché que ☰ masque, survol en surimpression, « + Nouveau » en haut du menu.
// Un test par point (le nom commence par le numéro), captures dans tests/e2e/captures/menu-colonne-modules/ (jamais commitées, données fictives).
// Cas vide : nombre à 0 ou inconnu = rien (test 2). Cas d'erreur : un compteur dont la lecture échoue reste inconnu, donc rien (test 2).
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/menu-colonne-modules/', import.meta.url));
const capture = async (page, nom) => { await mkdir(DOSSIER, { recursive: true }); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };
const colonne = (page) => page.locator('.menu-modules');
const moduleDe = (page, id) => page.locator(`.menu-module[data-colonne-module="${id}"]`);
const nombre = (page, id) => moduleDe(page, id).locator('[data-role="nombre-module"]');
const panneau = (page) => page.locator('.menu-panneau');
const bascule = (page) => page.locator('[data-role="bascule-menu"]');
const annoncer = (page, cle, n) => page.evaluate(async ([c, v]) => { (await import('/js/os/badges.js')).annoncerCompteur(c, v); }, [cle, n]);
const clair = (page) => page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });

const HOTE = new URL(FIRESTORE).host;
const MODULES = ['affaires', 'projets', 'achatsfactures', 'achatsfournisseurs', 'achatsarticles', 'achatschantiers', 'devis', 'tresorerie', 'previsionnel', 'courrier'];
/** Un espace avec tous les modules du dessin, allumés par la fiche `ecran` de l'émulateur. */
async function ouvrir(page, options = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: MODULES } });
  await connecter(page, JEROME, options);
}

test('1 la colonne aligne les modules actifs avec leur nom, dans l’ordre du dessin ; un seul menu de module est montré, celui où l’on est ; un clic change de module', async ({ page }) => {
  await ouvrir(page);
  const noms = await colonne(page).locator('.menu-module-nom').allTextContents();
  expect(noms.slice(0, 5)).toEqual(['Prospection', 'Achats', 'Chantier', 'Devis', 'Comptabilité']); // L6 : « Chantier » juste après « Achats » ; un module que le dessin ne montre pas vient après
  expect(noms).toContain('Courrier');
  // chaque bloc du menu a son bouton, et l'inverse : aucune entrée n'est perdue
  const ids = (s, cle) => page.locator(s).evaluateAll((l, c) => l.map((x) => x.dataset[c]).sort(), cle);
  expect(await ids('.menu-module', 'colonneModule')).toEqual(await ids('.menu-groupe', 'bloc'));
  await expect(page.locator('[data-role="titre-module"]')).toHaveText('Prospection');
  await expect(moduleDe(page, 'crm')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.menu-groupe:visible')).toHaveCount(1);
  await moduleDe(page, 'achats').click();
  await expect(page.locator('[data-role="titre-module"]')).toHaveText('Achats');
  await expect(moduleDe(page, 'achats')).toHaveClass(/actif/);
  await expect(moduleDe(page, 'crm')).not.toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.menu-groupe:visible')).toHaveCount(1);
  await expect(page.locator('.menu-groupe[data-bloc="achats"] .menu-entree[aria-current="page"]')).toHaveCount(1);
  // aucun nom coupé dans la colonne, à la largeur par défaut
  expect(await page.locator('.menu-module-nom').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))).toEqual([]);
});

test('2 le nombre d’un module est jaune, jamais rouge ; « 99+ » au-delà de 99 ; rien à 0 ou inconnu ; il est lu par les lecteurs d’écran', async ({ page }) => {
  await ouvrir(page);
  await expect(nombre(page, 'devis')).toBeHidden();
  await annoncer(page, 'achats.factures-a-examiner', 0);
  await annoncer(page, 'courrier.pieces-a-valider', 6);
  await expect(nombre(page, 'courrier')).toHaveText('6');
  await annoncer(page, 'achats.factures-a-examiner', 12);
  await expect(nombre(page, 'achats')).toHaveText('12');
  await expect(moduleDe(page, 'achats')).toHaveAccessibleName(/^Achats 12 /);
  await capture(page, '2-nombres');
  await annoncer(page, 'achats.factures-a-examiner', 240);
  await expect(nombre(page, 'achats')).toHaveText('99+');
  const couleurs = await page.evaluate(() => {
    const lire = (e) => getComputedStyle(e).backgroundColor;
    const temoin = document.createElement('i'); temoin.style.background = 'var(--accent)'; document.body.append(temoin);
    const r = { attendu: lire(temoin), lu: lire(document.querySelector('.menu-module[data-colonne-module="achats"] .menu-module-nombre')) };
    temoin.remove();
    return r;
  });
  expect(couleurs.lu).toBe(couleurs.attendu);
  await annoncer(page, 'achats.factures-a-examiner', 0);
  await expect(nombre(page, 'achats')).toBeHidden();
});

test('3 ☰ masque le menu du module, la colonne reste, la page s’élargit ; le choix est retenu après rechargement', async ({ page }) => {
  await ouvrir(page);
  await expect(panneau(page)).toBeVisible();
  await expect(bascule(page)).toHaveAttribute('aria-expanded', 'true');
  const avant = (await page.locator('.zone').boundingBox()).x;
  await bascule(page).click();
  await expect(panneau(page)).toBeHidden();
  await expect(colonne(page)).toBeVisible();
  await expect(bascule(page)).toHaveAttribute('aria-label', 'Afficher le menu');
  await expect.poll(async () => (await page.locator('.zone').boundingBox()).x).toBeLessThan(avant - 100);
  await page.mouse.move(900, 500);
  await capture(page, '3-menu-masque');
  await page.reload();
  await expect(colonne(page)).toBeVisible();
  await expect(panneau(page)).toBeHidden();
  await bascule(page).click();
  await expect(panneau(page)).toBeVisible();
  await page.reload();
  await expect(panneau(page)).toBeVisible();
});

test('4 menu masqué : survoler un module montre son menu par-dessus la page, sans la décaler ; quitter le referme ; cliquer une entrée y va', async ({ page }) => {
  await ouvrir(page);
  await bascule(page).click();
  await page.mouse.move(900, 500);
  await expect(panneau(page)).toBeHidden();
  await expect.poll(async () => Math.round((await page.locator('.zone').boundingBox()).x)).toBe(76); // la largeur de la colonne (--menu-replie)
  await moduleDe(page, 'achats').hover();
  await expect(panneau(page)).toBeVisible();
  await expect(page.locator('[data-role="titre-module"]')).toHaveText('Achats');
  expect((await page.locator('.zone').boundingBox()).x).toBe(76);
  await expect(moduleDe(page, 'crm')).toHaveClass(/actif/); // on n'a pas changé de page
  await annoncer(page, 'achats.factures-a-examiner', 12);
  await capture(page, '4-survol');
  await moduleDe(page, 'comptabilite').hover();
  await expect(page.locator('[data-role="titre-module"]')).toHaveText('Comptabilité');
  await page.mouse.move(900, 500);
  await expect(panneau(page)).toBeHidden();
  await moduleDe(page, 'crm').hover();
  await page.locator('.menu-entree[data-chemin="crm/personnes"]').click();
  await expect(page).toHaveURL(/#\/crm\/personnes/);
  await expect(panneau(page)).toBeHidden();
  await expect(page.locator('.coquille')).toHaveAttribute('data-menu', 'replie'); // le choix ne change pas
});

test('5 au clavier, menu masqué : flèche droite ouvre le menu du module, Échap le referme et revient au module', async ({ page }) => {
  await ouvrir(page);
  await bascule(page).click();
  await page.mouse.move(900, 500);
  await moduleDe(page, 'achats').focus();
  await page.keyboard.press('ArrowRight');
  await expect(panneau(page)).toBeVisible();
  await expect(page.locator('.menu-groupe[data-bloc="achats"] .menu-entree').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panneau(page)).toBeHidden();
  await expect(moduleDe(page, 'achats')).toBeFocused();
});

test('6 « + Nouveau » en haut du menu : dans Achats, Facture et Bon de livraison (grisé, bientôt disponible) ; ailleurs, les mêmes choix que l’ancien « + » ; plus de « + » à droite', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('.barre-outils .bouton-plus')).toHaveCount(0);
  const plus = page.getByRole('button', { name: 'Nouveau', exact: true });
  await plus.click();
  const choix = page.locator('.menu-pop').getByRole('menuitem');
  for (const nom of ['Personne', 'Affaire']) await expect(choix.filter({ hasText: nom }).first()).toBeVisible();
  await capture(page, '6-nouveau-relations');
  await page.keyboard.press('Escape');
  await moduleDe(page, 'achats').click();
  await plus.click();
  await expect(choix).toHaveText(['Facture', 'Bon de livraison (bientôt disponible)', 'Chantier', 'Fournisseur']);
  await expect(choix.nth(1)).toBeDisabled();
  await capture(page, '6-nouveau-achats');
});

test('7 « + Nouveau › Facture » ouvre la fenêtre d’envoi sans quitter la page', async ({ page }) => {
  await poserFauxCourrier(page);
  await ouvrir(page, { route: 'courrier/liste' });
  await moduleDe(page, 'achats').click();
  const adresse = page.url();
  await page.getByRole('button', { name: 'Nouveau', exact: true }).click();
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'Facture', exact: true }).click();
  await expect(page.locator('.voile-dialogue')).toBeVisible();
  await expect(page.locator('.voile-dialogue')).toContainText('PDF');
  expect(page.url()).toBe(adresse);
  await capture(page, '7-facture-depuis-le-menu');
  await page.keyboard.press('Escape');
  await expect(page.locator('.voile-dialogue')).toHaveCount(0);
});

test('8 thème clair, et fenêtre basse : le ☰ et le rond du compte restent visibles', async ({ page }) => {
  await ouvrir(page, { route: 'achatsfactures/liste' });
  await annoncer(page, 'achats.factures-a-examiner', 12);
  await clair(page);
  await capture(page, '8-clair');
  await page.setViewportSize({ width: 1280, height: 560 });
  await expect(bascule(page)).toBeInViewport();
  await expect(page.locator('.menu-compte')).toBeInViewport();
  await capture(page, '8-fenetre-basse');
});
